import { AIRCRAFT_TYPES, AIRLINES } from '../data/airlines.ts';
import { distM, findRunwayEnd, type AirportNode } from '../data/airports/types.ts';
import type { Aircraft, SimState, TaxiRoute, ViewMode } from '../sim/types.ts';

export interface CameraState {
  cx: number; // world meters
  cy: number; // world meters
  zoom: number; // pixels per meter
  followingId: string | null;
}

interface ThemeColors {
  bg: string;
  grid: string;
  apron: string;
  building: string;
  buildingStroke: string;
  taxiway: string;
  taxiwayLine: string;
  runway: string;
  runwayEdge: string;
  holdShort: string;
  labelBg: string;
  radarRing: string;
  text: string;
  muted: string;
  dep: string;
  arr: string;
  amber: string;
  danger: string;
}

export class AirportCanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public camera: CameraState = { cx: 0, cy: 100, zoom: 0.25, followingId: null };
  private showTaxiways = false;
  private viewMode: ViewMode = 'airport';
  private selectedCallsign: string | null = null;
  private previewRoute: TaxiRoute | null = null;
  private dragging = false;
  private dragMoved = false;
  private lastPointer = { x: 0, y: 0 };
  private hitBoxes: { callsign: string; x: number; y: number; r: number }[] = [];
  private onSelectAircraft?: (callsign: string, track: boolean) => void;

  constructor(
    canvas: HTMLCanvasElement,
    onSelectAircraft?: (callsign: string, track: boolean) => void
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.onSelectAircraft = onSelectAircraft;
    this.bindPointerEvents();
  }

  public setShowTaxiways(val: boolean): void {
    this.showTaxiways = val;
  }

  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    if (mode === 'radar') {
      this.camera.zoom = Math.min(this.camera.zoom, 0.045);
    } else {
      this.camera.zoom = Math.max(this.camera.zoom, 0.22);
    }
  }

  public setSelection(callsign: string | null, preview: TaxiRoute | null): void {
    this.selectedCallsign = callsign;
    this.previewRoute = preview;
  }

  public resetCamera(boundsRadiusM: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const minDim = Math.max(300, Math.min(rect.width, rect.height));
    this.camera.cx = 0;
    this.camera.cy = 120;
    this.camera.followingId = null;
    if (this.viewMode === 'radar') {
      this.camera.zoom = minDim / 32000;
    } else {
      this.camera.zoom = (minDim * 0.85) / (boundsRadiusM * 2);
    }
  }

  public zoomBy(factor: number): void {
    const next = Math.max(0.012, Math.min(2.2, this.camera.zoom * factor));
    this.camera.zoom = next;
  }

  public followAircraft(ac: Aircraft | null): void {
    this.camera.followingId = ac?.id ?? null;
  }

  private worldToScreen(wx: number, wy: number, w: number, h: number): [number, number] {
    const sx = w / 2 + (wx - this.camera.cx) * this.camera.zoom;
    const sy = h / 2 - (wy - this.camera.cy) * this.camera.zoom;
    return [sx, sy];
  }

  private screenToWorld(sx: number, sy: number, w: number, h: number): [number, number] {
    const wx = this.camera.cx + (sx - w / 2) / this.camera.zoom;
    const wy = this.camera.cy - (sy - h / 2) / this.camera.zoom;
    return [wx, wy];
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragMoved = false;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        this.dragMoved = true;
        this.camera.followingId = null;
      }
      this.camera.cx -= dx / this.camera.zoom;
      this.camera.cy += dy / this.camera.zoom;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    this.canvas.addEventListener('pointerup', (e) => {
      this.dragging = false;
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      if (!this.dragMoved) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const hit = this.hitTest(sx, sy);
        if (hit) {
          this.onSelectAircraft?.(hit.callsign, false);
        }
      }
    });

    this.canvas.addEventListener('dblclick', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = this.hitTest(sx, sy);
      if (hit) {
        this.onSelectAircraft?.(hit.callsign, true);
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const [wxBefore, wyBefore] = this.screenToWorld(sx, sy, rect.width, rect.height);
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        this.zoomBy(factor);
        const [wxAfter, wyAfter] = this.screenToWorld(sx, sy, rect.width, rect.height);
        this.camera.cx += wxBefore - wxAfter;
        this.camera.cy += wyBefore - wyAfter;
      },
      { passive: false }
    );
  }

  private hitTest(sx: number, sy: number) {
    let best: { callsign: string; x: number; y: number; r: number } | null = null;
    let bestD = Infinity;
    for (const h of this.hitBoxes) {
      const d = Math.hypot(sx - h.x, sy - h.y);
      if (d <= h.r && d < bestD) {
        bestD = d;
        best = h;
      }
    }
    return best;
  }

  private readThemeColors(): ThemeColors {
    const s = getComputedStyle(document.documentElement);
    const get = (k: string, fb: string) => s.getPropertyValue(k).trim() || fb;
    return {
      bg: get('--canvas-bg', '#090e14'),
      grid: get('--canvas-grid', 'rgba(148,163,184,0.06)'),
      apron: get('--canvas-apron', '#161f2b'),
      building: get('--canvas-building', '#222e3d'),
      buildingStroke: get('--canvas-building-stroke', '#3b4f68'),
      taxiway: get('--canvas-taxiway', '#1c2735'),
      taxiwayLine: get('--canvas-taxiway-line', '#d49b35'),
      runway: get('--canvas-runway', '#252f3d'),
      runwayEdge: get('--canvas-runway-edge', '#cbd5e1'),
      holdShort: get('--canvas-hold-short', '#ef4444'),
      labelBg: get('--canvas-label-bg', 'rgba(11,17,24,0.86)'),
      radarRing: get('--canvas-radar-ring', 'rgba(56,189,248,0.16)'),
      text: get('--color-text', '#e6edf5'),
      muted: get('--color-text-muted', '#93a4b8'),
      dep: get('--color-dep', '#38bdf8'),
      arr: get('--color-arr', '#34d399'),
      amber: get('--color-amber', '#f2b84b'),
      danger: get('--color-danger', '#f43f5e'),
    };
  }

  public render(sim: SimState, nowMs: number): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(100, rect.width);
    const h = Math.max(100, rect.height);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Follow camera target if locked
    if (this.camera.followingId) {
      const target = sim.aircraft.find((a) => a.id === this.camera.followingId);
      if (target) {
        this.camera.cx += (target.x - this.camera.cx) * 0.14;
        this.camera.cy += (target.y - this.camera.cy) * 0.14;
      } else {
        this.camera.followingId = null;
      }
    }

    const colors = this.readThemeColors();
    const nodeMap = new Map<string, AirportNode>(sim.airport.nodes.map((n) => [n.id, n]));

    // Background
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, w, h);

    if (this.viewMode === 'radar') {
      this.renderRadarUnderlay(ctx, sim, w, h, colors, nodeMap);
    } else {
      this.renderCoordinateGrid(ctx, w, h, colors);
    }

    // Aprons & Buildings
    if (this.viewMode === 'airport') {
      for (const apron of sim.airport.aprons) {
        this.drawPolygon(ctx, apron.polygon, w, h, colors.apron);
      }
      for (const bld of sim.airport.buildings) {
        this.drawPolygon(ctx, bld.polygon, w, h, colors.building, colors.buildingStroke);
      }
    }

    // Taxiway Pavement & Centerlines
    for (const edge of sim.airport.edges) {
      if (edge.type === 'runway') continue;
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      const [ax, ay] = this.worldToScreen(a.x, a.y, w, h);
      const [bx, by] = this.worldToScreen(b.x, b.y, w, h);

      if (this.viewMode === 'airport') {
        ctx.strokeStyle = colors.taxiway;
        ctx.lineWidth = Math.max(2, (edge.type === 'apron' ? 14 : 22) * this.camera.zoom);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.strokeStyle = colors.taxiwayLine;
        ctx.lineWidth = Math.max(1, 1.5 * Math.min(1.5, this.camera.zoom * 3));
        ctx.setLineDash(edge.type === 'apron' ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = 'rgba(148,163,184,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }

    // Runways
    for (const rwy of sim.airport.runways) {
      const n0 = nodeMap.get(rwy.nodeIds[0]);
      const n1 = nodeMap.get(rwy.nodeIds[rwy.nodeIds.length - 1]);
      if (!n0 || !n1) continue;
      const [x0, y0] = this.worldToScreen(n0.x, n0.y, w, h);
      const [x1, y1] = this.worldToScreen(n1.x, n1.y, w, h);

      ctx.strokeStyle = colors.runway;
      ctx.lineWidth = Math.max(5, rwy.widthM * this.camera.zoom);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      // Centerline
      ctx.strokeStyle = colors.runwayEdge;
      ctx.lineWidth = Math.max(1, 2 * this.camera.zoom);
      ctx.setLineDash([12 * Math.max(0.4, this.camera.zoom), 10 * Math.max(0.4, this.camera.zoom)]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);

      // Designator labels at ends
      for (const end of rwy.ends) {
        const tn = nodeMap.get(end.thresholdNodeId);
        if (!tn) continue;
        const [tx, ty] = this.worldToScreen(tn.x, tn.y, w, h);
        ctx.font = '700 12px "JetBrains Mono", monospace';
        ctx.fillStyle = colors.runwayEdge;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(end.designator, tx, ty);
      }
    }

    // Hold-short guard bars
    if (this.viewMode === 'airport' && this.camera.zoom > 0.08) {
      for (const n of sim.airport.nodes) {
        if (n.kind !== 'hold_short') continue;
        const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
        ctx.fillStyle = colors.holdShort;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2.6, 5 * this.camera.zoom), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Stand labels & Taxiway labels
    if (this.viewMode === 'airport' && this.camera.zoom > 0.14) {
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const n of sim.airport.nodes) {
        if (n.kind === 'stand' && n.standInfo) {
          const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
          ctx.fillStyle = colors.muted;
          ctx.fillText(n.standInfo.label.replace('GATE ', 'G').replace('STAND ', 'S'), sx, sy - 11);
        }
      }
    }

    if (this.showTaxiways && this.viewMode === 'airport') {
      this.renderTaxiwayBadges(ctx, sim, w, h, colors, nodeMap);
    }

    // Active aircraft assigned route (selected) + Command Preview Route
    const selectedAc = sim.aircraft.find((a) => a.callsign === this.selectedCallsign);
    if (selectedAc?.route && !this.previewRoute) {
      this.drawRoutePath(ctx, selectedAc.route, nodeMap, w, h, colors, nowMs, false);
    }
    if (this.previewRoute) {
      this.drawRoutePath(ctx, this.previewRoute, nodeMap, w, h, colors, nowMs, true);
    }

    // Aircraft
    this.hitBoxes = [];
    for (const ac of sim.aircraft) {
      this.drawAircraft(ctx, ac, w, h, colors, nowMs);
    }

    ctx.restore();
  }

  private renderCoordinateGrid(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    colors: ThemeColors
  ): void {
    const stepM = 500;
    const [minX, maxY] = this.screenToWorld(0, 0, w, h);
    const [maxX, minY] = this.screenToWorld(w, h, w, h);
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    const startX = Math.floor(minX / stepM) * stepM;
    for (let x = startX; x <= maxX; x += stepM) {
      const [sx] = this.worldToScreen(x, 0, w, h);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    const startY = Math.floor(minY / stepM) * stepM;
    for (let y = startY; y <= maxY; y += stepM) {
      const [, sy] = this.worldToScreen(0, y, w, h);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }
  }

  private renderRadarUnderlay(
    ctx: CanvasRenderingContext2D,
    sim: SimState,
    w: number,
    h: number,
    colors: ThemeColors,
    nodeMap: Map<string, AirportNode>
  ): void {
    const [cx, cy] = this.worldToScreen(0, 0, w, h);
    ctx.strokeStyle = colors.radarRing;
    ctx.lineWidth = 1;
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = colors.muted;

    for (const nm of [2, 4, 6, 8, 10]) {
      const rPx = nm * 1852 * this.camera.zoom;
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(`${nm} NM`, cx + 6, cy - rPx + 12);
    }

    // Extended approach centerline for active arrival runway
    const arrRwy = findRunwayEnd(sim.airport, sim.activeArrRunway);
    if (arrRwy) {
      const thr = nodeMap.get(arrRwy.end.thresholdNodeId);
      if (thr) {
        const rad = (arrRwy.end.headingDeg * Math.PI) / 180;
        const farX = thr.x - Math.sin(rad) * 1852 * 10;
        const farY = thr.y - Math.cos(rad) * 1852 * 10;
        const [x0, y0] = this.worldToScreen(thr.x, thr.y, w, h);
        const [x1, y1] = this.worldToScreen(farX, farY, w, h);
        ctx.strokeStyle = colors.arr;
        ctx.globalAlpha = 0.35;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawPolygon(
    ctx: CanvasRenderingContext2D,
    poly: [number, number][],
    w: number,
    h: number,
    fill: string,
    stroke?: string
  ): void {
    if (poly.length < 3) return;
    ctx.beginPath();
    poly.forEach(([x, y], i) => {
      const [sx, sy] = this.worldToScreen(x, y, w, h);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  private renderTaxiwayBadges(
    ctx: CanvasRenderingContext2D,
    sim: SimState,
    w: number,
    h: number,
    colors: ThemeColors,
    nodeMap: Map<string, AirportNode>
  ): void {
    const placed = new Set<string>();
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const edge of sim.airport.edges) {
      if (edge.type === 'runway') continue;
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const cellKey = `${edge.name}_${Math.round(mx / 320)}_${Math.round(my / 320)}`;
      if (placed.has(cellKey)) continue;
      placed.add(cellKey);

      const [sx, sy] = this.worldToScreen(mx, my, w, h);
      const textW = ctx.measureText(edge.name).width + 8;
      ctx.fillStyle = colors.labelBg;
      ctx.strokeStyle = colors.amber;
      ctx.lineWidth = 1;
      ctx.fillRect(sx - textW / 2, sy - 8, textW, 16);
      ctx.strokeRect(sx - textW / 2, sy - 8, textW, 16);
      ctx.fillStyle = colors.amber;
      ctx.fillText(edge.name, sx, sy);
    }
  }

  private drawRoutePath(
    ctx: CanvasRenderingContext2D,
    route: TaxiRoute,
    nodeMap: Map<string, AirportNode>,
    w: number,
    h: number,
    colors: ThemeColors,
    nowMs: number,
    isPreview: boolean
  ): void {
    if (route.nodeIds.length < 2) return;

    const flash = isPreview && !route.complete ? 0.35 + 0.65 * Math.abs(Math.sin(nowMs / 210)) : 0.92;
    let strokeColor = colors.dep;
    if (route.insufficientRunway) strokeColor = colors.danger;
    else if (!route.complete) strokeColor = colors.amber;

    ctx.save();
    ctx.globalAlpha = flash;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 3.5;
    ctx.setLineDash(route.complete ? [] : [8, 6]);
    ctx.beginPath();
    route.nodeIds.forEach((nid, i) => {
      const n = nodeMap.get(nid);
      if (!n) return;
      const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw hold markers
    for (const hold of route.holds) {
      const n = nodeMap.get(hold.nodeId);
      if (!n) continue;
      const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
      ctx.fillStyle = hold.reason === 'give_way' ? colors.amber : colors.danger;
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw red insufficient runway warning label if applicable
    if (route.insufficientRunway) {
      const last = nodeMap.get(route.nodeIds[route.nodeIds.length - 1]);
      if (last) {
        const [sx, sy] = this.worldToScreen(last.x, last.y, w, h);
        const msg = `${route.insufficientRunway.availableM}m / ${route.insufficientRunway.requiredM}m`;
        ctx.fillStyle = colors.danger;
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.fillText(msg, sx, sy - 16);
      }
    }

    ctx.restore();
  }

  private drawAircraft(
    ctx: CanvasRenderingContext2D,
    ac: Aircraft,
    w: number,
    h: number,
    colors: ThemeColors,
    nowMs: number
  ): void {
    const [sx, sy] = this.worldToScreen(ac.x, ac.y, w, h);
    if (sx < -80 || sx > w + 80 || sy < -80 || sy > h + 80) return;

    const spec = AIRCRAFT_TYPES[ac.typeIcao] ?? AIRCRAFT_TYPES.B738;
    const isSelected = ac.callsign === this.selectedCallsign;
    const airlineColor = AIRLINES[ac.airlineIcao]?.color;
    const baseColor = ac.kind === 'ARR' ? colors.arr : colors.dep;
    const accent = isSelected ? colors.amber : baseColor;

    // Waiting call pulse halo
    if (ac.callWaitingSinceSec !== null) {
      const pulseR = 14 + 5 * Math.sin(nowMs / 240);
      ctx.strokeStyle = colors.amber;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Selection ring
    if (isSelected) {
      ctx.strokeStyle = colors.amber;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 18, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw scaled aircraft silhouette or radar target
    ctx.save();
    ctx.translate(sx, sy);
    const rad = (ac.headingDeg * Math.PI) / 180;
    ctx.rotate(rad);

    if (this.viewMode === 'radar') {
      // Radar diamond + velocity vector
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-4, -4, 8, 8);
      const vecLen = Math.min(48, Math.max(8, ac.speedKts * 0.25));
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(0, -4 - vecLen);
      ctx.stroke();
    } else {
      const halfSpan = Math.max(7, (spec.wingspanM / 2) * this.camera.zoom);
      const halfLen = Math.max(8, (spec.lengthM / 2) * this.camera.zoom);
      ctx.fillStyle = isSelected ? colors.amber : airlineColor ?? accent;
      ctx.strokeStyle = '#070b10';
      ctx.lineWidth = 1;

      ctx.beginPath();
      // Fuselage + swept wings + tailplane
      ctx.moveTo(0, -halfLen);
      ctx.lineTo(halfLen * 0.14, -halfLen * 0.3);
      ctx.lineTo(halfSpan, halfLen * 0.15);
      ctx.lineTo(halfSpan, halfLen * 0.32);
      ctx.lineTo(halfLen * 0.14, halfLen * 0.15);
      ctx.lineTo(halfLen * 0.12, halfLen * 0.68);
      ctx.lineTo(halfSpan * 0.38, halfLen * 0.92);
      ctx.lineTo(halfSpan * 0.38, halfLen);
      ctx.lineTo(0, halfLen * 0.84);
      ctx.lineTo(-halfSpan * 0.38, halfLen);
      ctx.lineTo(-halfSpan * 0.38, halfLen * 0.92);
      ctx.lineTo(-halfLen * 0.12, halfLen * 0.68);
      ctx.lineTo(-halfLen * 0.14, halfLen * 0.15);
      ctx.lineTo(-halfSpan, halfLen * 0.32);
      ctx.lineTo(-halfSpan, halfLen * 0.15);
      ctx.lineTo(-halfLen * 0.14, -halfLen * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Datablock tag (stagger parked stand labels vertically so side-by-side stands remain readable)
    const parkedStagger =
      ac.phase === 'PARKED' || ac.phase === 'REQUEST_PUSH_OR_START' || ac.phase === 'READY_TO_TAXI'
        ? ac.voiceSeed % 2 === 0
          ? -22
          : 12
        : -12;
    const tagX = sx + 14;
    const tagY = sy + parkedStagger;
    const line1 = ac.callsign;
    const line2 =
      ac.phase === 'FINAL_APPROACH' || ac.phase === 'GO_AROUND'
        ? `${ac.typeIcao} ${Math.round(ac.altitudeFt / 100)
            .toString()
            .padStart(2, '0')} ${Math.round(ac.speedKts)}kt`
        : `${ac.typeIcao} ${ac.assignedRunway}`;

    ctx.font = '700 11px "JetBrains Mono", monospace';
    const w1 = ctx.measureText(line1).width;
    ctx.font = '500 10px "JetBrains Mono", monospace';
    const w2 = ctx.measureText(line2).width;
    const boxW = Math.max(w1, w2) + 10;

    ctx.fillStyle = colors.labelBg;
    ctx.strokeStyle = isSelected ? colors.amber : ac.emergencyBraking ? colors.danger : accent;
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.fillRect(tagX, tagY - 10, boxW, 27);
    ctx.strokeRect(tagX, tagY - 10, boxW, 27);

    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = isSelected ? colors.amber : colors.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(line1, tagX + 5, tagY - 8);

    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = colors.muted;
    ctx.fillText(line2, tagX + 5, tagY + 4);

    this.hitBoxes.push({ callsign: ac.callsign, x: sx, y: sy, r: 22 });
    // Also allow clicking datablock
    this.hitBoxes.push({
      callsign: ac.callsign,
      x: tagX + boxW / 2,
      y: tagY + 3,
      r: Math.max(18, boxW / 2),
    });
  }
}

export function formatSimTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function distToThresholdText(ac: Aircraft): string {
  if (ac.phase === 'FINAL_APPROACH') return `${ac.distanceNm.toFixed(1)} NM`;
  if (ac.phase === 'HOLDING_SHORT') return `HOLD ${ac.assignedRunway}`;
  return ac.phase.replace(/_/g, ' ');
}

export { distM };
