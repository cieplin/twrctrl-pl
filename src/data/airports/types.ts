export type AircraftSizeClass = 'C' | 'D' | 'E';

export type NodeKind =
  | 'intersection'
  | 'hold_short'
  | 'runway_entry'
  | 'runway_center'
  | 'stand';

export interface StandInfo {
  label: string;
  kind: 'GATE' | 'STAND';
  number: string;
  headingDeg: number;
  pushbackRequired: boolean;
  pushbackFacings?: string[];
  maxClass: AircraftSizeClass;
  apronTaxiway: string;
  apronName?: string;
  hasJetway?: boolean;
  leadInDistanceM?: number;
}

export interface AirportNode {
  id: string;
  x: number;
  y: number;
  kind: NodeKind;
  label?: string;
  runwayGuard?: string;
  runwayEnd?: string;
  standInfo?: StandInfo;
}

export interface AirportEdge {
  id: string;
  from: string;
  to: string;
  type: 'taxiway' | 'runway' | 'apron';
  name: string;
  maxSpeedKts: number;
  bidirectional: boolean;
  rapidExitFor?: string;
  widthM?: number;
}

export interface RunwayEnd {
  designator: string;
  headingDeg: number;
  thresholdNodeId: string;
  toraM: number;
  ldaM: number;
  ilsAvailable: boolean;
  preferredOps?: 'DEP' | 'ARR' | 'BOTH';
  displacedThresholdM?: number;
  stopwayM?: number;
}

export interface RunwayDef {
  id: string;
  ends: [RunwayEnd, RunwayEnd];
  widthM: number;
  lengthM: number;
  nodeIds: string[];
  intersectionZone?: {
    x: number;
    y: number;
    radiusM: number;
  };
}

export interface PolygonFeature {
  name: string;
  polygon: [number, number][];
}

export interface OperatorWeight {
  icao: string;
  weight: number;
}

export interface ScenarioPreset {
  id: string;
  title: string;
  description: string;
  trafficLevel: 'calm' | 'normal' | 'peak';
  durationMin: number;
  windDirDeg: number;
  windSpeedKt: number;
  windGustKt: number;
  activeDep: string;
  activeArr: string;
  initialDepartures: number;
  initialArrivals: number;
}

export interface AirportConfig {
  icao: string;
  iata: string;
  name: string;
  shortName: string;
  city: string;
  elevationFt: number;
  towerFreq: string;
  groundFreq: string;
  atisFreq: string;
  towerCallsignEn: string;
  towerCallsignPl: string;
  procedureStyle: 'EU';
  defaultWind: {
    dirDeg: number;
    speedKt: number;
    gustKt: number;
  };
  defaultActiveDep: string;
  defaultActiveArr: string;
  runways: RunwayDef[];
  nodes: AirportNode[];
  edges: AirportEdge[];
  aprons: PolygonFeature[];
  buildings: PolygonFeature[];
  operators: OperatorWeight[];
  scenarios: ScenarioPreset[];
  boundsRadiusM: number;
  fieldBoundary?: [number, number][];
  towerPosition?: [number, number];
  defaultCenter?: [number, number];
}

export function distM(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function headingDeg(ax: number, ay: number, bx: number, by: number): number {
  const rad = Math.atan2(bx - ax, by - ay);
  const deg = (rad * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

export function angleDiffDeg(a: number, b: number): number {
  let diff = ((b - a + 180) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

export function windComponents(
  windFromDeg: number,
  windSpeedKt: number,
  runwayHeadingDeg: number
): { headwindKt: number; crosswindKt: number } {
  const relRad = (angleDiffDeg(runwayHeadingDeg, windFromDeg) * Math.PI) / 180;
  return {
    headwindKt: windSpeedKt * Math.cos(relRad),
    crosswindKt: Math.abs(windSpeedKt * Math.sin(relRad)),
  };
}

export function findRunwayEnd(
  airport: AirportConfig,
  designator: string
): { runway: RunwayDef; end: RunwayEnd } | null {
  const norm = designator.trim().toUpperCase();
  for (const rwy of airport.runways) {
    for (const end of rwy.ends) {
      if (end.designator.toUpperCase() === norm) {
        return { runway: rwy, end };
      }
    }
  }
  return null;
}

export function cardinalsToHeading(facing: string): number | null {
  const map: Record<string, number> = {
    N: 0,
    NE: 45,
    E: 90,
    SE: 135,
    S: 180,
    SW: 225,
    W: 270,
    NW: 315,
  };
  return map[facing.toUpperCase()] ?? null;
}

export const CARDINAL_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type CardinalDirection = (typeof CARDINAL_DIRECTIONS)[number];

export function getLandingThresholdPos(
  airport: AirportConfig,
  end: RunwayEnd,
  nodeMap?: Map<string, AirportNode>
): { x: number; y: number } | null {
  const thrNode = nodeMap
    ? nodeMap.get(end.thresholdNodeId)
    : airport.nodes.find((n) => n.id === end.thresholdNodeId);
  if (!thrNode) return null;
  const dthr = end.displacedThresholdM ?? 0;
  if (dthr <= 0) return { x: thrNode.x, y: thrNode.y };
  const rad = (end.headingDeg * Math.PI) / 180;
  return {
    x: thrNode.x + Math.sin(rad) * dthr,
    y: thrNode.y + Math.cos(rad) * dthr,
  };
}
