import type { AircraftSizeClass, AirportConfig } from '../data/airports/types.ts';

export type TrafficLevel = 'calm' | 'normal' | 'peak';
export type GameMode = 'session' | 'scenario' | 'sandbox';
export type PhraseologyLang = 'en' | 'pl';
export type ViewMode = 'airport' | 'radar';
export type ThemeMode = 'dark' | 'light' | 'crt' | 'colorblind';

export type AircraftKind = 'DEP' | 'ARR';

export type AircraftPhase =
  | 'PARKED'
  | 'REQUEST_PUSH_OR_START'
  | 'PUSHING_BACK'
  | 'STARTING_ENGINES'
  | 'READY_TO_TAXI'
  | 'TAXIING_OUT'
  | 'HOLDING_SHORT'
  | 'LINING_UP'
  | 'LINED_UP'
  | 'TAKEOFF_ROLL'
  | 'AIRBORNE'
  | 'FINAL_APPROACH'
  | 'LANDING_ROLL'
  | 'VACATING'
  | 'TAXIING_IN'
  | 'ON_BLOCKS'
  | 'GO_AROUND';

export interface RouteHold {
  nodeId: string;
  reason: 'hold_short_twy' | 'hold_short_rwy' | 'give_way';
  taxiwayOrRunway: string;
  giveWayCallsign?: string;
  stayOff?: boolean;
}

export interface TaxiRoute {
  nodeIds: string[];
  edgeNames: string[];
  complete: boolean;
  holds: RouteHold[];
  allowedCrossings: string[];
  backtrackRunway?: string;
  blockedByRunway?: string;
  insufficientRunway?: {
    runwayEnd: string;
    availableM: number;
    requiredM: number;
  };
  targetRunwayEnd?: string;
  targetStandId?: string;
}

export interface Aircraft {
  id: string;
  callsign: string;
  airlineIcao: string;
  flightNumber: string;
  typeIcao: string;
  wtc: 'L' | 'M' | 'H';
  sizeClass: AircraftSizeClass;
  kind: AircraftKind;
  phase: AircraftPhase;
  x: number;
  y: number;
  headingDeg: number;
  speedKts: number;
  altitudeFt: number;
  distanceNm: number; // distance from threshold on final / airborne
  assignedRunway: string;
  standId: string;
  standLabel: string;
  pushbackRequired: boolean;
  currentNodeId: string | null;
  route: TaxiRoute | null;
  routeCursor: number;
  activeHold: RouteHold | null;
  manualHold: boolean;
  expedite: boolean;
  clearedToLand: boolean;
  expectLateLanding: boolean;
  minSpeed: boolean;
  continueSent: boolean;
  lineUpBehindCallsign: string | null;
  vacateInstruction: {
    exitName?: string;
    side?: 'LEFT' | 'RIGHT';
    expedite?: boolean;
  } | null;
  spawnTimeSec: number;
  scheduledTimeSec: number;
  callWaitingSinceSec: number | null;
  lastCallReminderSec: number | null;
  pushTimerSec: number;
  pushTargetHeadingDeg: number | null;
  pushTargetNodeId?: string | null;
  pushStartPos: { x: number; y: number } | null;
  pushEndPos: { x: number; y: number } | null;
  startTimerSec: number;
  lineUpWaitTimerSec: number;
  landingRollDecel: number;
  hardBrakingCooldownSec: number;
  emergencyBraking: boolean;
  delayedByControllerSec: number;
  unnecessaryStops: number;
  proactiveBonus: number;
  voicePitch: number;
  voiceRate: number;
  voiceSeed: number;
  destinationOrOrigin: string;
}

export type ParsedCommand =
  | { kind: 'PSHBK'; callsign: string; facing: string }
  | { kind: 'PSHBK_GATE'; callsign: string }
  | { kind: 'START'; callsign: string }
  | { kind: 'STBY'; callsign: string }
  | {
      kind: 'TAXI_RWY';
      callsign: string;
      runwayEnd: string;
      vias: string[];
      holds: { target: string; kind: 'hold' | 'give_way'; stayOff: boolean; giveWayCallsign?: string }[];
      crossings: string[];
      backtrack?: string;
    }
  | {
      kind: 'TAXI_STAND';
      callsign: string;
      standLabel: string;
      standNodeId: string;
      vias: string[];
      holds: { target: string; kind: 'hold' | 'give_way'; stayOff: boolean; giveWayCallsign?: string }[];
      crossings: string[];
      backtrack?: string;
    }
  | {
      kind: 'ROUTE_MOD';
      callsign: string;
      holds: { target: string; kind: 'hold' | 'give_way'; stayOff: boolean; giveWayCallsign?: string }[];
      crossings: string[];
    }
  | { kind: 'LINE_UP'; callsign: string; runwayEnd: string; behind: boolean }
  | { kind: 'CLRD_TAKEOFF'; callsign: string; runwayEnd: string; expedite: boolean }
  | { kind: 'ABORT'; callsign: string }
  | { kind: 'CONTINUE'; callsign: string }
  | { kind: 'CLRD_LAND'; callsign: string; runwayEnd: string }
  | { kind: 'CNCL_LAND'; callsign: string }
  | { kind: 'EXPT_LATE'; callsign: string }
  | { kind: 'GO_AROUND'; callsign: string }
  | { kind: 'VCTE'; callsign: string; exitName?: string; side?: 'LEFT' | 'RIGHT'; expedite: boolean }
  | { kind: 'MIN_SPEED'; callsign: string }
  | { kind: 'RESUME_SPEED'; callsign: string }
  | { kind: 'HOLD'; callsign: string }
  | { kind: 'RESUME'; callsign: string };

export interface CommandParseResult {
  ok: boolean;
  command?: ParsedCommand;
  previewRoute?: TaxiRoute;
  error?: string;
  incomplete?: boolean;
}

export interface AutocompleteOption {
  token: string;
  insertText: string;
  label: string;
  description: string;
  category: 'callsign' | 'target' | 'taxiway' | 'clearance' | 'modifier';
}

export interface RadioMessage {
  id: string;
  simTimeSec: number;
  speaker: 'TOWER' | 'PILOT';
  callsign: string;
  airlineIcao?: string;
  displayText: string;
  spokenTextEn: string;
  spokenTextPl: string;
  urgent?: boolean;
  voicePitch: number;
  voiceRate: number;
  voiceSeed: number;
}

export interface ScoreRemark {
  id: string;
  simTimeSec: number;
  severity: 'info' | 'warning' | 'incident' | 'bonus';
  delta: number;
  callsign?: string;
  message: string;
}

export interface ScoreState {
  current: number;
  best: number;
  cap: number;
  trend: number; // positive, zero, negative
  departuresHandled: number;
  arrivalsHandled: number;
  incidents: number;
  remarks: ScoreRemark[];
  history: { timeSec: number; score: number }[];
}

export interface WeatherState {
  windDirDeg: number;
  windSpeedKt: number;
  windGustKt: number;
  tempC: number;
  qnhHpa: number;
  visibilityM: number;
  metarRaw: string;
}

export interface ActiveRunwayDepartureRecord {
  runwayId: string;
  timeSec: number;
  wtc: 'L' | 'M' | 'H';
  callsign: string;
}

export interface SimState {
  airport: AirportConfig;
  mode: GameMode;
  scenarioId?: string;
  trafficLevel: TrafficLevel;
  durationSec: number;
  simTimeSec: number;
  timeScale: 0 | 1 | 2 | 4 | 10;
  aircraft: Aircraft[];
  completedFlights: {
    callsign: string;
    kind: AircraftKind;
    typeIcao: string;
    deltaScore: number;
    completedAtSec: number;
  }[];
  radioLog: RadioMessage[];
  weather: WeatherState;
  activeDepRunway: string;
  activeArrRunway: string;
  score: ScoreState;
  lastDepartureByRunway: Record<string, ActiveRunwayDepartureRecord>;
  nextSpawnTimerSec: number;
  nextArrivalTimerSec: number;
  flightCounter: number;
  sessionComplete: boolean;
  activeSafetyPairs: Set<string>;
}
