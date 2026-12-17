import { AIRCRAFT_TYPES, AIRLINES } from '../data/airlines.ts';
import {
  distM,
  findRunwayEnd,
  type AirportConfig,
  type AirportNode,
  type RunwayDef,
} from '../data/airports/types.ts';
import { getGraph } from '../sim/pathfinder.ts';
import type { Aircraft, SimState, TaxiRoute, ViewMode } from '../sim/types.ts';

export interface CameraState {
  cx: number; // world meters
  cy: number; // world meters
  zoom: number; // pixels per meter
  followingId: string | null;
}

interface ThemeColors {
  bg: string;
  turf: string;
  grid: string;
  apron: string;
  building: string;
  buildingStroke: string;
  taxiway: string;
  shoulder: string;
  taxiwayLine: string;
  runway: string;
  runwayEdge: string;
  holdShort: string;
  jetway: string;
  standBox: string;
  labelBg: string;
  radarRing: string;
  text: string;
  muted: string;
  dep: string;
  arr: string;
  amber: string;
  danger: string;
}

interface AirportRenderCache {
  holdShortHeadingRad: Map<string, number>;
  standLeadInDist: Map<string, number>;
}

const renderCache = new WeakMap<AirportConfig, AirportRenderCache>();

function getAirportRenderCache(airport: AirportConfig): AirportRenderCache {
  const existing = renderCache.get(airport);
  if (existing) return existing;

  const { adj, nodeMap } = getGraph(airport);
  const holdShortHeadingRad = new Map<string, number>();
  const standLeadInDist = new Map<string, number>();

  for (const n of airport.nodes) {
    if (n.kind === 'hold_short') {
      const nbrs = adj.get(n.id) ?? [];
      const rwyNbr = nbrs.find((e) => {
        const tn = nodeMap.get(e.to);
        return tn && (tn.kind === 'runway_entry' || tn.kind === 'runway_center');
      });
      const target = rwyNbr ? nodeMap.get(rwyNbr.to) : null;
      if (target) {
        // Angle in screen coords: screen X = +dx, screen Y = -dy
        holdShortHeadingRad.set(n.id, Math.atan2(-(target.y - n.y), target.x - n.x));
      } else {
        holdShortHeadingRad.set(n.id, 0);
      }
    } else if (n.kind === 'stand') {
      const nbrs = adj.get(n.id) ?? [];
      if (nbrs.length > 0) {
        standLeadInDist.set(n.id, Math.max(24, Math.min(68, nbrs[0].lengthM)));
      } else {
        standLeadInDist.set(n.id, n.standInfo?.leadInDistanceM ?? 42);
      }
    }
  }

  const entry = { holdShortHeadingRad, standLeadInDist };
  renderCache.set(airport, entry);
  return entry;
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
  private pointerScreen: { x: number; y: number } | null = null;
  private hoveredStand: AirportNode | null = null;
  private hitBoxes: { callsign: string; x: number; y: number; r: number }[] = [];
  private standHitBoxes: { node: AirportNode; x: number; y: number; r: number }[] = [];
  private onSelectAircraft?: (callsign: string, track: boolean) => void;
  private onSelectStand?: (stand: AirportNode) => void;

  constructor(
    canvas: HTMLCanvasElement,
    onSelectAircraft?: (callsign: string, track: boolean) => void,
    onSelectStand?: (stand: AirportNode) => void
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.onSelectAircraft = onSelectAircraft;
    this.onSelectStand = onSelectStand;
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

  public resetCamera(boundsRadiusM: number, center?: [number, number]): void {
    const rect = this.canvas.getBoundingClientRect();
    const minDim = Math.max(300, Math.min(rect.width, rect.height));
    this.camera.cx = center ? center[0] : 0;
    this.camera.cy = center ? center[1] : 120;
    this.camera.followingId = null;
    if (this.viewMode === 'radar') {
      this.camera.zoom = minDim / 32000;
    } else {
      this.camera.zoom = (minDim * 0.85) / (boundsRadiusM * 2);
    }
  }

  public zoomBy(factor: number): void {
    const next = Math.max(0.012, Math.min(4.5, this.camera.zoom * factor));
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
      this.canvas.style.cursor = 'grabbing';
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.pointerScreen = { x: sx, y: sy };

      if (!this.dragging) {
        const acHit = this.hitTest(sx, sy);
        const standHit = !acHit && this.viewMode === 'airport' ? this.hitTestStand(sx, sy) : null;
        this.hoveredStand = standHit ? standHit.node : null;
        this.canvas.style.cursor = acHit || standHit ? 'pointer' : 'grab';
        return;
      }

      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        this.dragMoved = true;
        this.camera.followingId = null;
        this.hoveredStand = null;
      }
      this.camera.cx -= dx / this.camera.zoom;
      this.camera.cy += dy / this.camera.zoom;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.pointerScreen = null;
      this.hoveredStand = null;
    });

    this.canvas.addEventListener('pointerup', (e) => {
      this.dragging = false;
      this.canvas.style.cursor = 'grab';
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
          return;
        }
        if (this.viewMode === 'airport') {
          const standHit = this.hitTestStand(sx, sy);
          if (standHit) {
            this.onSelectStand?.(standHit.node);
          }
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

  private hitTestStand(sx: number, sy: number) {
    let best: { node: AirportNode; x: number; y: number; r: number } | null = null;
    let bestD = Infinity;
    for (const h of this.standHitBoxes) {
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
      turf: get('--canvas-turf', '#0c141d'),
      grid: get('--canvas-grid', 'rgba(148,163,184,0.06)'),
      apron: get('--canvas-apron', '#161f2b'),
      building: get('--canvas-building', '#222e3d'),
      buildingStroke: get('--canvas-building-stroke', '#3b4f68'),
      taxiway: get('--canvas-taxiway', '#1c2735'),
      shoulder: get('--canvas-shoulder', '#101720'),
      taxiwayLine: get('--canvas-taxiway-line', '#d49b35'),
      runway: get('--canvas-runway', '#252f3d'),
      runwayEdge: get('--canvas-runway-edge', '#cbd5e1'),
      holdShort: get('--canvas-hold-short', '#ef4444'),
      jetway: get('--canvas-jetway', '#64748b'),
      standBox: get('--canvas-stand-box', 'rgba(212, 155, 53, 0.34)'),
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
    const { nodeMap } = getGraph(sim.airport);
    const apCache = getAirportRenderCache(sim.airport);
    const zoom = this.camera.zoom;

    // World viewport bounds for fast culling
    const [minWx, maxWy] = this.screenToWorld(-100, -100, w, h);
    const [maxWx, minWy] = this.screenToWorld(w + 100, h + 100, w, h);
    const inView = (x: number, y: number, padM = 80) =>
      x >= minWx - padM && x <= maxWx + padM && y >= minWy - padM && y <= maxWy + padM;

    // Background
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, w, h);

    if (this.viewMode === 'radar') {
      this.renderRadarUnderlay(ctx, sim, w, h, colors, nodeMap);
    } else {
      // Layer 1: Airfield Perimeter
      if (sim.airport.fieldBoundary && sim.airport.fieldBoundary.length >= 3) {
        this.drawPolygon(ctx, sim.airport.fieldBoundary, w, h, colors.turf, 'rgba(148,163,184,0.14)', true);
      }
      this.renderCoordinateGrid(ctx, w, h, colors);

      // Layer 2: Concrete Aprons
      for (const apron of sim.airport.aprons) {
        this.drawPolygon(ctx, apron.polygon, w, h, colors.apron, 'rgba(148,163,184,0.18)');
        if (zoom >= 0.08 && zoom < 0.24) {
          let cx = 0;
          let cy = 0;
          for (const [px, py] of apron.polygon) {
            cx += px;
            cy += py;
          }
          cx /= apron.polygon.length;
          cy /= apron.polygon.length;
          if (inView(cx, cy, 200)) {
            const [sx, sy] = this.worldToScreen(cx, cy, w, h);
            ctx.font = '700 10px "JetBrains Mono", monospace';
            ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(apron.name, sx, sy);
          }
        }
      }
    }

    // Layer 3: Taxiway Pavement (Shoulders + Asphalt + Markings)
    if (this.viewMode === 'airport') {
      // Pass A: Shoulders
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = colors.shoulder;
      for (const edge of sim.airport.edges) {
        if (edge.type === 'runway') continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        if (!inView((a.x + b.x) / 2, (a.y + b.y) / 2, 400)) continue;
        const baseW = edge.widthM ?? (edge.type === 'apron' ? 15 : 23);
        const [ax, ay] = this.worldToScreen(a.x, a.y, w, h);
        const [bx, by] = this.worldToScreen(b.x, b.y, w, h);
        ctx.lineWidth = Math.max(3, (baseW + 5) * zoom);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }

      // Pass B: Taxiway Asphalt
      ctx.strokeStyle = colors.taxiway;
      for (const edge of sim.airport.edges) {
        if (edge.type === 'runway') continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        if (!inView((a.x + b.x) / 2, (a.y + b.y) / 2, 400)) continue;
        const baseW = edge.widthM ?? (edge.type === 'apron' ? 15 : 23);
        const [ax, ay] = this.worldToScreen(a.x, a.y, w, h);
        const [bx, by] = this.worldToScreen(b.x, b.y, w, h);
        ctx.lineWidth = Math.max(2, baseW * zoom);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }

      // Pass C: Taxiway Yellow Centerlines + High-Zoom Green Centerline Lights
      ctx.strokeStyle = colors.taxiwayLine;
      ctx.lineWidth = Math.max(0.9, Math.min(2.2, 1.4 * zoom * 2.5));
      for (const edge of sim.airport.edges) {
        if (edge.type === 'runway') continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        if (!inView((a.x + b.x) / 2, (a.y + b.y) / 2, 400)) continue;
        const [ax, ay] = this.worldToScreen(a.x, a.y, w, h);
        const [bx, by] = this.worldToScreen(b.x, b.y, w, h);
        ctx.setLineDash(edge.type === 'apron' ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        // Green centerline LED lights along real taxiways when zoomed in
        if (zoom >= 0.45 && edge.type === 'taxiway') {
          const segLen = distM(a.x, a.y, b.x, b.y);
          const steps = Math.floor(segLen / 28);
          if (steps >= 1) {
            ctx.fillStyle = 'rgba(52, 211, 153, 0.78)';
            for (let k = 1; k < steps; k++) {
              const t = k / steps;
              const lx = ax + (bx - ax) * t;
              const ly = ay + (by - ay) * t;
              ctx.beginPath();
              ctx.arc(lx, ly, Math.min(2.2, 1.2 + zoom * 0.7), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = 'rgba(148,163,184,0.22)';
      ctx.lineWidth = 1;
      for (const edge of sim.airport.edges) {
        if (edge.type === 'runway') continue;
        const a = nodeMap.get(edge.from);
        const b = nodeMap.get(edge.to);
        if (!a || !b) continue;
        const [ax, ay] = this.worldToScreen(a.x, a.y, w, h);
        const [bx, by] = this.worldToScreen(b.x, b.y, w, h);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }

    // Track stand occupancy for stand markings & badges
    const selectedAc = sim.aircraft.find((a) => a.callsign === this.selectedCallsign);
    const standState = new Map<string, { occupiedBy?: Aircraft; assignedTo?: Aircraft }>();
    for (const ac of sim.aircraft) {
      if (ac.phase === 'AIRBORNE' || ac.phase === 'ON_BLOCKS') continue;
      const entry = standState.get(ac.standId) ?? {};
      if (ac.kind === 'DEP' && ac.currentNodeId === ac.standId) {
        entry.occupiedBy = ac;
      } else {
        entry.assignedTo = ac;
      }
      standState.set(ac.standId, entry);
    }

    // Layer 4: Individual Stand Lead-in Lines, T-Stop Bars, Envelopes & Jetways
    this.standHitBoxes = [];
    if (this.viewMode === 'airport') {
      for (const n of sim.airport.nodes) {
        if (n.kind !== 'stand' || !n.standInfo) continue;
        const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
        const hitR = Math.max(11, Math.min(26, 17 * zoom));
        if (sx >= -40 && sx <= w + 40 && sy >= -40 && sy <= h + 40) {
          this.standHitBoxes.push({ node: n, x: sx, y: sy, r: hitR });
        } else {
          continue;
        }

        if (zoom < 0.15) continue;
        const info = n.standInfo;
        const isHovered = this.hoveredStand?.id === n.id;
        const isSelectedTarget = selectedAc?.standId === n.id;
        const st = standState.get(n.id);

        // Local orientation: screen rotation so -Y points along stand headingDeg
        const rad = (info.headingDeg * Math.PI) / 180;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rad);

        // Safety envelope box at close zoom
        if (zoom >= 0.30 || isHovered || isSelectedTarget) {
          const spanM = info.maxClass === 'E' ? 58 : info.maxClass === 'D' ? 46 : 34;
          const lenM = info.maxClass === 'E' ? 64 : info.maxClass === 'D' ? 52 : 38;
          const boxW = spanM * zoom;
          const boxH = lenM * zoom;
          ctx.strokeStyle = isHovered
            ? colors.amber
            : isSelectedTarget
              ? colors.arr
              : st?.occupiedBy
                ? 'rgba(242, 184, 75, 0.45)'
                : colors.standBox;
          ctx.lineWidth = isHovered || isSelectedTarget ? 1.8 : 1;
          ctx.setLineDash(isHovered || isSelectedTarget ? [] : [4, 4]);
          ctx.strokeRect(-boxW / 2, -6 * zoom, boxW, boxH);
          ctx.setLineDash([]);
        }

        // Yellow Lead-in Line + Perpendicular Nose Stop T-Bar
        if (zoom >= 0.18) {
          const leadM = apCache.standLeadInDist.get(n.id) ?? 40;
          ctx.strokeStyle = isHovered ? colors.amber : colors.taxiwayLine;
          ctx.lineWidth = Math.max(1.2, 2.2 * zoom);
          ctx.beginPath();
          // From tail behind nose (+Y) forward to nose (0,0)
          ctx.moveTo(0, Math.min(leadM * zoom, 32 * zoom));
          ctx.lineTo(0, -4 * zoom);
          // Nose-wheel T stop bar at (0,0)
          const tHalf = 4.5 * zoom;
          ctx.moveTo(-tHalf, 0);
          ctx.lineTo(tHalf, 0);
          ctx.stroke();
        }

        // Jetway (Passenger Boarding Bridge connecting terminal facade ahead to L1 door)
        if (info.hasJetway && zoom >= 0.15) {
          const rotX = -7 * zoom;
          const rotY = -36 * zoom; // Ahead of nose into Terminal A / T2 / Balice
          const doorX = -5 * zoom;
          const doorY = -5 * zoom;
          ctx.strokeStyle = colors.jetway;
          ctx.lineWidth = Math.max(2.2, 3.6 * zoom);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(rotX, rotY);
          ctx.lineTo(doorX, doorY);
          ctx.stroke();

          ctx.fillStyle = colors.buildingStroke;
          ctx.beginPath();
          ctx.arc(rotX, rotY, Math.max(2, 3.2 * zoom), 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    }

    // Layer 5: ICAO Annex 14 Runways
    for (const rwy of sim.airport.runways) {
      this.drawRunwayIcao(ctx, rwy, nodeMap, w, h, colors);
    }

    // Layer 6: Hold-Short ICAO Ladders & Stop-Bar LEDs
    if (this.viewMode === 'airport' && zoom > 0.08) {
      for (const n of sim.airport.nodes) {
        if (n.kind !== 'hold_short') continue;
        if (!inView(n.x, n.y, 40)) continue;
        const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
        const angleRad = apCache.holdShortHeadingRad.get(n.id) ?? 0;

        ctx.save();
        ctx.translate(sx, sy);
        // Rotate so local +X points across taxiway (perpendicular to runway entry), -Y points into runway
        ctx.rotate(angleRad + Math.PI / 2);

        if (zoom >= 0.20) {
          const halfW = 12 * zoom;
          const offset = Math.max(1.6, 2.2 * zoom);
          ctx.strokeStyle = colors.taxiwayLine;
          ctx.lineWidth = Math.max(1.2, 1.8 * zoom);
          // 2 Solid lines on taxiway side (+Y)
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(-halfW, offset);
          ctx.lineTo(halfW, offset);
          ctx.moveTo(-halfW, offset * 2.1);
          ctx.lineTo(halfW, offset * 2.1);
          ctx.stroke();

          // 2 Dashed lines on runway side (-Y)
          ctx.setLineDash([Math.max(3, 3.2 * zoom), Math.max(2.5, 2.8 * zoom)]);
          ctx.beginPath();
          ctx.moveTo(-halfW, -offset * 0.4);
          ctx.lineTo(halfW, -offset * 0.4);
          ctx.moveTo(-halfW, -offset * 1.6);
          ctx.lineTo(halfW, -offset * 1.6);
          ctx.stroke();
          ctx.setLineDash([]);

          // Red Stop-Bar LEDs
          if (zoom >= 0.28) {
            ctx.fillStyle = colors.holdShort;
            for (const f of [-0.7, -0.35, 0, 0.35, 0.7]) {
              ctx.beginPath();
              ctx.arc(halfW * f, 0, Math.max(1.3, 1.6 * zoom), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else {
          ctx.strokeStyle = colors.holdShort;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-5, 0);
          ctx.lineTo(5, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Layer 7: Terminal Buildings & Control Tower
    if (this.viewMode === 'airport') {
      for (const bld of sim.airport.buildings) {
        // Subtle shadow
        ctx.save();
        ctx.translate(3, 3);
        this.drawPolygon(ctx, bld.polygon, w, h, 'rgba(0, 0, 0, 0.32)');
        ctx.restore();
        this.drawPolygon(ctx, bld.polygon, w, h, colors.building, colors.buildingStroke);

        if (zoom >= 0.14 && bld.polygon.length >= 3) {
          let cx = 0;
          let cy = 0;
          for (const [px, py] of bld.polygon) {
            cx += px;
            cy += py;
          }
          cx /= bld.polygon.length;
          cy /= bld.polygon.length;
          const [sx, sy] = this.worldToScreen(cx, cy, w, h);

          // Fit & rotate building label along longer side of rectangle
          const [p0x, p0y] = this.worldToScreen(bld.polygon[0][0], bld.polygon[0][1], w, h);
          const [p1x, p1y] = this.worldToScreen(bld.polygon[1][0], bld.polygon[1][1], w, h);
          const [p2x, p2y] = this.worldToScreen(bld.polygon[2][0], bld.polygon[2][1], w, h);
          const len01 = Math.hypot(p1x - p0x, p1y - p0y);
          const len12 = Math.hypot(p2x - p1x, p2y - p1y);
          const longSidePx = Math.max(len01, len12);
          const shortSidePx = Math.min(len01, len12);
          let angle = len01 >= len12 ? Math.atan2(p1y - p0y, p1x - p0x) : Math.atan2(p2y - p1y, p2x - p1x);
          if (angle > Math.PI / 2) angle -= Math.PI;
          if (angle <= -Math.PI / 2) angle += Math.PI;

          ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
          const txtW = ctx.measureText(bld.name).width;
          if (txtW <= longSidePx * 0.92 && shortSidePx >= 11) {
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(angle);
            ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(bld.name, 0, 0);
            ctx.restore();
          }
        }
      }

      if (sim.airport.towerPosition && zoom >= 0.12) {
        const [tx, ty] = this.worldToScreen(
          sim.airport.towerPosition[0],
          sim.airport.towerPosition[1],
          w,
          h
        );
        ctx.fillStyle = colors.amber;
        ctx.beginPath();
        ctx.arc(tx, ty, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#070b10';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.font = '700 9px "JetBrains Mono", monospace';
        ctx.fillStyle = colors.amber;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('TWR', tx + 7, ty);
      }
    }

    // Layer 8: Zoom-Aware Stand Labels (Screen-Space De-cluttered)
    let standBoxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
    if (this.viewMode === 'airport') {
      standBoxes = this.renderStandBadges(
        ctx,
        sim,
        w,
        h,
        colors,
        selectedAc?.standId ?? null,
        standState,
        inView
      );
    }

    // Layer 9: Taxiway Badges (manual TWY toggle OR close zoom)
    if ((this.showTaxiways || zoom >= 0.52) && this.viewMode === 'airport') {
      this.renderTaxiwayBadges(ctx, sim, w, h, colors, nodeMap, standBoxes);
    }

    // Layer 10: Active & Preview Taxi Routes
    if (selectedAc?.route && !this.previewRoute) {
      this.drawRoutePath(ctx, selectedAc.route, nodeMap, w, h, colors, nowMs, false);
    }
    if (this.previewRoute) {
      this.drawRoutePath(ctx, this.previewRoute, nodeMap, w, h, colors, nowMs, true);
    }

    // Aircraft Silhouettes & Datablocks
    this.hitBoxes = [];
    for (const ac of sim.aircraft) {
      this.drawAircraft(ctx, ac, w, h, colors, nowMs);
    }

    // Stand Hover Tooltip (topmost layer)
    if (this.viewMode === 'airport' && this.hoveredStand && !this.dragging && this.pointerScreen) {
      this.drawStandTooltip(ctx, this.hoveredStand, standState.get(this.hoveredStand.id), w, h, colors);
    }

    ctx.restore();
  }

  private drawRunwayIcao(
    ctx: CanvasRenderingContext2D,
    rwy: RunwayDef,
    nodeMap: Map<string, AirportNode>,
    w: number,
    h: number,
    colors: ThemeColors
  ): void {
    const end0 = rwy.ends[0];
    const end1 = rwy.ends[1];
    const n0 = nodeMap.get(end0.thresholdNodeId);
    const n1 = nodeMap.get(end1.thresholdNodeId);
    if (!n0 || !n1) return;

    const [x0, y0] = this.worldToScreen(n0.x, n0.y, w, h);
    const [x1, y1] = this.worldToScreen(n1.x, n1.y, w, h);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const pxLen = Math.hypot(dx, dy);
    if (pxLen < 2) return;

    const zoom = this.camera.zoom;
    const pxWidth = Math.max(6, rwy.widthM * zoom);
    const angle = Math.atan2(dy, dx);
    const worldLen = Math.max(1, distM(n0.x, n0.y, n1.x, n1.y));
    const pxPerM = pxLen / worldLen;

    ctx.save();
    ctx.translate(x0, y0);
    ctx.rotate(angle);

    // Stopways / Blast Pads
    const sw0 = (end0.stopwayM ?? 0) * pxPerM;
    const sw1 = (end1.stopwayM ?? 0) * pxPerM;
    if (sw0 > 2) {
      ctx.fillStyle = colors.shoulder;
      ctx.fillRect(-sw0, -pxWidth / 2, sw0, pxWidth);
      if (zoom >= 0.14) {
        ctx.strokeStyle = colors.taxiwayLine;
        ctx.lineWidth = Math.max(1, 1.5 * zoom);
        const step = 28 * zoom;
        for (let cx = -sw0 + step * 0.5; cx < -step * 0.4; cx += step) {
          ctx.beginPath();
          ctx.moveTo(cx - pxWidth * 0.25, -pxWidth * 0.35);
          ctx.lineTo(cx, 0);
          ctx.lineTo(cx - pxWidth * 0.25, pxWidth * 0.35);
          ctx.stroke();
        }
      }
    }
    if (sw1 > 2) {
      ctx.fillStyle = colors.shoulder;
      ctx.fillRect(pxLen, -pxWidth / 2, sw1, pxWidth);
      if (zoom >= 0.14) {
        ctx.strokeStyle = colors.taxiwayLine;
        ctx.lineWidth = Math.max(1, 1.5 * zoom);
        const step = 28 * zoom;
        for (let cx = pxLen + step * 0.5; cx < pxLen + sw1 - step * 0.4; cx += step) {
          ctx.beginPath();
          ctx.moveTo(cx + pxWidth * 0.25, -pxWidth * 0.35);
          ctx.lineTo(cx, 0);
          ctx.lineTo(cx + pxWidth * 0.25, pxWidth * 0.35);
          ctx.stroke();
        }
      }
    }

    // Runway Shoulders & Main Asphalt
    ctx.fillStyle = colors.shoulder;
    ctx.fillRect(0, -pxWidth * 0.58, pxLen, pxWidth * 1.16);
    ctx.fillStyle = colors.runway;
    ctx.fillRect(0, -pxWidth / 2, pxLen, pxWidth);

    // Side Edge Stripes
    ctx.strokeStyle = colors.runwayEdge;
    ctx.lineWidth = Math.max(0.8, 1.4 * zoom);
    const edgeInset = pxWidth * 0.46;
    ctx.beginPath();
    ctx.moveTo(0, -edgeInset);
    ctx.lineTo(pxLen, -edgeInset);
    ctx.moveTo(0, edgeInset);
    ctx.lineTo(pxLen, edgeInset);
    ctx.stroke();

    // Displaced thresholds in px along local runway axis
    const dthr0 = (end0.displacedThresholdM ?? 0) * pxPerM;
    const dthr1 = (end1.displacedThresholdM ?? 0) * pxPerM;

    // Displaced Threshold Arrows
    const drawDthrSection = (startX: number, dLen: number, dir: 1 | -1) => {
      if (dLen <= 6) return;
      // Transverse white threshold bar
      const barX = dir === 1 ? dLen : startX - dLen;
      ctx.fillStyle = colors.runwayEdge;
      ctx.fillRect(barX - Math.max(1.2, 2.5 * zoom), -pxWidth * 0.46, Math.max(2.4, 5 * zoom), pxWidth * 0.92);

      if (zoom >= 0.14) {
        ctx.strokeStyle = colors.runwayEdge;
        ctx.lineWidth = Math.max(1, 1.8 * zoom);
        const step = Math.max(18, 60 * zoom);
        const xFrom = dir === 1 ? 18 * zoom : startX - 18 * zoom;
        const xTo = barX;
        for (let t = 0.15; t < 0.9; t += Math.max(0.18, step / dLen)) {
          const ax = xFrom + (xTo - xFrom) * t;
          const tail = -dir * Math.min(18, 22 * zoom);
          ctx.beginPath();
          ctx.moveTo(ax + tail, 0);
          ctx.lineTo(ax, 0);
          ctx.moveTo(ax + tail * 0.35, -pxWidth * 0.14);
          ctx.lineTo(ax, 0);
          ctx.lineTo(ax + tail * 0.35, pxWidth * 0.14);
          ctx.stroke();
        }
      }
    };
    drawDthrSection(0, dthr0, 1);
    drawDthrSection(pxLen, dthr1, -1);

    // Threshold "Piano Keys" & Touchdown Zone / Aiming Points
    const drawEndMarkings = (thrOffsetPx: number, dir: 1 | -1, designator: string) => {
      if (zoom >= 0.10) {
        const keyLen = Math.max(3, 28 * zoom);
        const keyStart = thrOffsetPx + dir * (6 * zoom);
        const drawKeyX = dir === 1 ? keyStart : keyStart - keyLen;
        ctx.fillStyle = colors.runwayEdge;
        const stripes = 10;
        const bandH = pxWidth * 0.84;
        const gap = bandH / (stripes + 1);
        const keyH = Math.max(1, gap * 0.56);
        for (let i = 0; i < stripes; i++) {
          if (i === 4 || i === 5) continue; // Center gap
          const yCenter = -bandH / 2 + gap * (i + 1);
          ctx.fillRect(drawKeyX, yCenter - keyH / 2, keyLen, keyH);
        }
      }

      // Rotated Runway Designator Text (inside pavement)
      if (zoom >= 0.13) {
        const numX = thrOffsetPx + dir * Math.max(16, 62 * zoom);
        ctx.save();
        ctx.translate(numX, 0);
        // Orient bottom of number toward approach end
        ctx.rotate(dir === 1 ? Math.PI / 2 : -Math.PI / 2);
        const fontPx = Math.max(9, Math.min(26, pxWidth * 0.52));
        ctx.font = `800 ${fontPx}px "JetBrains Mono", monospace`;
        ctx.fillStyle = colors.runwayEdge;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(designator, 0, 0);
        ctx.restore();
      }

      // Aiming Point Blocks & TDZ Bars
      if (zoom >= 0.16) {
        ctx.fillStyle = colors.runwayEdge;
        const aimX = thrOffsetPx + dir * (300 * pxPerM);
        const aimLen = 42 * pxPerM;
        const aimW = pxWidth * 0.14;
        const aimOff = pxWidth * 0.24;
        const ax = dir === 1 ? aimX : aimX - aimLen;
        ctx.fillRect(ax, -aimOff - aimW / 2, aimLen, aimW);
        ctx.fillRect(ax, aimOff - aimW / 2, aimLen, aimW);

        for (const distAlong of [150, 450, 600]) {
          const tx = thrOffsetPx + dir * (distAlong * pxPerM);
          const tLen = 22 * pxPerM;
          const drawTx = dir === 1 ? tx : tx - tLen;
          const barW = pxWidth * 0.06;
          for (const side of [-1, 1]) {
            ctx.fillRect(drawTx, side * pxWidth * 0.22 - barW / 2, tLen, barW);
            ctx.fillRect(drawTx, side * pxWidth * 0.31 - barW / 2, tLen, barW);
          }
        }
      }

      // PAPI Lights (left of runway ~15 m off shoulder at dthr + 290 m)
      if (zoom >= 0.22) {
        const papiX = thrOffsetPx + dir * (290 * pxPerM);
        const papiY = dir === 1 ? -pxWidth * 0.85 : pxWidth * 0.85;
        const spacing = 5 * zoom;
        for (let i = 0; i < 4; i++) {
          ctx.fillStyle = i < 2 ? '#ffffff' : '#ef4444';
          ctx.beginPath();
          ctx.arc(papiX, papiY + (i - 1.5) * spacing * -dir, Math.max(1.3, 2 * zoom), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    drawEndMarkings(dthr0, 1, end0.designator);
    drawEndMarkings(pxLen - dthr1, -1, end1.designator);

    // Centerline Dash
    ctx.strokeStyle = colors.runwayEdge;
    ctx.lineWidth = Math.max(1, 2.2 * zoom);
    ctx.setLineDash([Math.max(4, 30 * pxPerM), Math.max(4, 22 * pxPerM)]);
    ctx.beginPath();
    ctx.moveTo(dthr0 + 95 * zoom, 0);
    ctx.lineTo(pxLen - dthr1 - 95 * zoom, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();

    // Overview high-contrast end pills at low zoom (< 0.13)
    if (zoom < 0.13) {
      for (const end of rwy.ends) {
        const tn = nodeMap.get(end.thresholdNodeId);
        if (!tn) continue;
        const [tx, ty] = this.worldToScreen(tn.x, tn.y, w, h);
        ctx.font = '700 11px "JetBrains Mono", monospace';
        const tw = ctx.measureText(end.designator).width + 8;
        ctx.fillStyle = colors.labelBg;
        ctx.strokeStyle = colors.runwayEdge;
        ctx.lineWidth = 1;
        ctx.fillRect(tx - tw / 2, ty - 8, tw, 16);
        ctx.strokeRect(tx - tw / 2, ty - 8, tw, 16);
        ctx.fillStyle = colors.runwayEdge;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(end.designator, tx, ty);
      }
    }
  }

  private renderStandBadges(
    ctx: CanvasRenderingContext2D,
    sim: SimState,
    w: number,
    h: number,
    colors: ThemeColors,
    selectedStandId: string | null,
    standState: Map<string, { occupiedBy?: Aircraft; assignedTo?: Aircraft }>,
    inView: (x: number, y: number, padM?: number) => boolean
  ): { x1: number; y1: number; x2: number; y2: number }[] {
    const zoom = this.camera.zoom;
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = [];

    const overlaps = (x1: number, y1: number, x2: number, y2: number) => {
      for (const b of placed) {
        if (!(x2 < b.x1 || x1 > b.x2 || y2 < b.y1 || y1 > b.y2)) return true;
      }
      return false;
    };

    const stands = sim.airport.nodes.filter((n) => n.kind === 'stand' && n.standInfo);
    // Prioritize hovered, selected stand, and occupied/assigned stands
    stands.sort((a, b) => {
      const score = (n: AirportNode) => {
        if (this.hoveredStand?.id === n.id) return 0;
        if (selectedStandId === n.id) return 1;
        if (standState.has(n.id)) return 2;
        return 3;
      };
      return score(a) - score(b);
    });

    for (const n of stands) {
      if (!inView(n.x, n.y, 60)) continue;
      const info = n.standInfo!;
      const [sx, sy] = this.worldToScreen(n.x, n.y, w, h);
      const isHovered = this.hoveredStand?.id === n.id;
      const isSelected = selectedStandId === n.id;
      const st = standState.get(n.id);
      const priority = isHovered || isSelected || Boolean(st?.assignedTo);

      if (zoom < 0.22 && !priority) {
        ctx.fillStyle = st?.occupiedBy ? colors.amber : 'rgba(212, 155, 53, 0.45)';
        ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
        continue;
      }

      const fontSize = zoom >= 0.42 ? 10 : 8.5;
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      const text = info.number;
      const padW = zoom >= 0.42 ? 8 : 2;
      const tw = ctx.measureText(text).width + padW;
      const th = zoom >= 0.42 ? 14 : 10;
      const bx = sx - tw / 2;
      const by = sy - th / 2 - (zoom >= 0.42 ? 0 : 8);
      const margin = zoom >= 0.42 ? 2 : 1;

      if (!priority && overlaps(bx - margin, by - margin, bx + tw + margin, by + th + margin)) {
        continue;
      }
      placed.push({ x1: bx, y1: by, x2: bx + tw, y2: by + th });

      if (zoom >= 0.42 || priority) {
        ctx.fillStyle = isHovered
          ? '#2a220b'
          : isSelected
            ? 'rgba(16, 48, 36, 0.92)'
            : 'rgba(14, 18, 24, 0.88)';
        ctx.strokeStyle = isHovered
          ? colors.amber
          : isSelected
            ? colors.arr
            : st?.occupiedBy
              ? colors.amber
              : 'rgba(212, 155, 53, 0.72)';
        ctx.lineWidth = isHovered || isSelected ? 1.5 : 1;
        ctx.fillRect(bx, by, tw, th);
        ctx.strokeRect(bx, by, tw, th);
        ctx.fillStyle = isSelected ? colors.arr : '#fde68a';
      } else {
        ctx.fillStyle = 'rgba(253, 230, 138, 0.88)';
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, sx, by + th / 2 + 0.5);
    }

    return placed;
  }

  private drawStandTooltip(
    ctx: CanvasRenderingContext2D,
    stand: AirportNode,
    occ: { occupiedBy?: Aircraft; assignedTo?: Aircraft } | undefined,
    w: number,
    h: number,
    colors: ThemeColors
  ): void {
    const info = stand.standInfo;
    if (!info || !this.pointerScreen) return;
    const line1 = `${info.label} · ${info.apronName ?? 'APRON'}`;
    const line2 = `Max ${info.maxClass} · ${info.pushbackRequired ? 'Pushback' : 'Self-maneuvering'}${info.hasJetway ? ' · Rękaw' : ''}`;
    const line3 = occ?.occupiedBy
      ? `ZAJĘTE: ${occ.occupiedBy.callsign}`
      : occ?.assignedTo
        ? `PRZYDZIELONE: ${occ.assignedTo.callsign}`
        : 'WOLNE · Kliknij dla przylotu';

    ctx.font = '700 11px "JetBrains Mono", monospace';
    const w1 = ctx.measureText(line1).width;
    ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
    const w2 = ctx.measureText(line2).width;
    const w3 = ctx.measureText(line3).width;
    const boxW = Math.max(w1, w2, w3) + 18;
    const boxH = 54;

    const tx = Math.min(w - boxW - 10, Math.max(10, this.pointerScreen.x + 14));
    const ty = Math.min(h - boxH - 10, Math.max(10, this.pointerScreen.y - boxH - 10));

    ctx.fillStyle = colors.labelBg;
    ctx.strokeStyle = colors.amber;
    ctx.lineWidth = 1.4;
    ctx.fillRect(tx, ty, boxW, boxH);
    ctx.strokeRect(tx, ty, boxW, boxH);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = colors.amber;
    ctx.fillText(line1, tx + 9, ty + 7);

    ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = colors.muted;
    ctx.fillText(line2, tx + 9, ty + 23);

    ctx.fillStyle = occ?.occupiedBy
      ? colors.amber
      : occ?.assignedTo
        ? colors.dep
        : colors.arr;
    ctx.fillText(line3, tx + 9, ty + 37);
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
    stroke?: string,
    dashed = false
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
      if (dashed) ctx.setLineDash([6, 6]);
      ctx.stroke();
      if (dashed) ctx.setLineDash([]);
    }
  }

  private renderTaxiwayBadges(
    ctx: CanvasRenderingContext2D,
    sim: SimState,
    w: number,
    h: number,
    colors: ThemeColors,
    nodeMap: Map<string, AirportNode>,
    standBoxes: { x1: number; y1: number; x2: number; y2: number }[]
  ): void {
    const placedScreen: { x: number; y: number; name: string }[] = [];
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const overlapsStand = (bx1: number, by1: number, bx2: number, by2: number) => {
      for (const b of standBoxes) {
        if (!(bx2 < b.x1 || bx1 > b.x2 || by2 < b.y1 || by1 > b.y2)) return true;
      }
      return false;
    };

    // Draw main taxiway badges before apron spine badges; skip stand spurs completely
    const sortedEdges = sim.airport.edges
      .filter((e) => e.type !== 'runway')
      .sort((a, b) => (a.type === b.type ? 0 : a.type === 'taxiway' ? -1 : 1));

    for (const edge of sortedEdges) {
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      if (a.kind === 'stand' || b.kind === 'stand') continue;

      const textW = ctx.measureText(edge.name).width + 8;
      let chosen: [number, number] | null = null;

      for (const t of [0.5, 0.28, 0.72]) {
        const mx = a.x + (b.x - a.x) * t;
        const my = a.y + (b.y - a.y) * t;
        const [sx, sy] = this.worldToScreen(mx, my, w, h);
        if (sx < 12 || sx > w - 12 || sy < 12 || sy > h - 12) continue;
        if (
          placedScreen.some(
            (p) => Math.hypot(p.x - sx, p.y - sy) < (p.name === edge.name ? 145 : 58)
          )
        ) {
          continue;
        }
        if (overlapsStand(sx - textW / 2 - 3, sy - 10, sx + textW / 2 + 3, sy + 10)) {
          continue;
        }
        chosen = [sx, sy];
        break;
      }

      if (!chosen) continue;
      const [sx, sy] = chosen;
      placedScreen.push({ x: sx, y: sy, name: edge.name });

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
