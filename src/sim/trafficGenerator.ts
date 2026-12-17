import { AIRCRAFT_TYPES, AIRLINES } from '../data/airlines.ts';
import {
  findRunwayEnd,
  getLandingThresholdPos,
  type AirportConfig,
  type AirportNode,
} from '../data/airports/types.ts';
import type { Aircraft, SimState } from './types.ts';

const DESTINATIONS_EX_PL = [
  'EDDF', 'EGLL', 'EHAM', 'LFPG', 'ESSA', 'EKCH', 'LOWW', 'LSZH', 'LIMC', 'LEMD', 'EBBR', 'ENGM', 'EPKK', 'EPGD', 'EPWR',
];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickWeightedAirline(airport: AirportConfig, rng: () => number): string {
  const total = airport.operators.reduce((sum, op) => sum + op.weight, 0);
  let r = rng() * total;
  for (const op of airport.operators) {
    r -= op.weight;
    if (r <= 0) return op.icao;
  }
  return airport.operators[0].icao;
}

function generateCallsign(
  airlineIcao: string,
  existing: Set<string>,
  rng: () => number
): { callsign: string; flightNumber: string } {
  for (let attempt = 0; attempt < 30; attempt++) {
    const num = String(100 + Math.floor(rng() * 899));
    const cs = `${airlineIcao}${num}`;
    if (!existing.has(cs)) {
      return { callsign: cs, flightNumber: num };
    }
  }
  const fallback = String(1000 + Math.floor(rng() * 8999));
  return { callsign: `${airlineIcao}${fallback}`, flightNumber: fallback };
}

function pickFreeStand(
  airport: AirportConfig,
  aircraft: Aircraft[],
  sizeClass: 'C' | 'D' | 'E',
  rng: () => number
): AirportNode | null {
  const occupied = new Set(
    aircraft
      .filter((a) => a.phase !== 'AIRBORNE' && a.phase !== 'ON_BLOCKS')
      .map((a) => a.standId)
  );
  const classRank: Record<'C' | 'D' | 'E', number> = { C: 1, D: 2, E: 3 };
  const candidates = airport.nodes.filter(
    (n) =>
      n.kind === 'stand' &&
      n.standInfo &&
      !occupied.has(n.id) &&
      classRank[n.standInfo.maxClass] >= classRank[sizeClass]
  );
  if (candidates.length === 0) return null;
  return candidates[Math.floor(rng() * candidates.length)];
}

export function spawnDeparture(
  sim: SimState,
  rng: () => number = Math.random,
  immediateRequest = false
): Aircraft | null {
  const existing = new Set(sim.aircraft.map((a) => a.callsign));
  const airlineIcao = pickWeightedAirline(sim.airport, rng);
  const airline = AIRLINES[airlineIcao] ?? AIRLINES.LOT;
  const typeIcao = airline.fleet[Math.floor(rng() * airline.fleet.length)];
  const spec = AIRCRAFT_TYPES[typeIcao] ?? AIRCRAFT_TYPES.B738;

  const stand = pickFreeStand(sim.airport, sim.aircraft, spec.sizeClass, rng);
  if (!stand || !stand.standInfo) return null;

  const { callsign, flightNumber } = generateCallsign(airlineIcao, existing, rng);
  const seed = hashString(callsign);

  sim.flightCounter += 1;
  const ac: Aircraft = {
    id: `ac_${sim.flightCounter}_${callsign}`,
    callsign,
    airlineIcao,
    flightNumber,
    typeIcao,
    wtc: spec.wtc,
    sizeClass: spec.sizeClass,
    kind: 'DEP',
    phase: immediateRequest ? 'REQUEST_PUSH_OR_START' : 'PARKED',
    x: stand.x,
    y: stand.y,
    headingDeg: stand.standInfo.headingDeg,
    speedKts: 0,
    altitudeFt: 0,
    distanceNm: 0,
    assignedRunway: sim.activeDepRunway,
    standId: stand.id,
    standLabel: stand.standInfo.label,
    pushbackRequired: stand.standInfo.pushbackRequired,
    currentNodeId: stand.id,
    route: null,
    routeCursor: 0,
    activeHold: null,
    manualHold: false,
    expedite: false,
    clearedToLand: false,
    expectLateLanding: false,
    minSpeed: false,
    continueSent: false,
    lineUpBehindCallsign: null,
    vacateInstruction: null,
    spawnTimeSec: sim.simTimeSec,
    scheduledTimeSec: sim.simTimeSec + (immediateRequest ? 220 : 280),
    callWaitingSinceSec: immediateRequest ? sim.simTimeSec : null,
    lastCallReminderSec: null,
    pushTimerSec: 0,
    pushTargetHeadingDeg: null,
    pushTargetNodeId: null,
    pushStartPos: null,
    pushEndPos: null,
    startTimerSec: 0,
    lineUpWaitTimerSec: 0,
    landingRollDecel: 0,
    hardBrakingCooldownSec: 0,
    emergencyBraking: false,
    delayedByControllerSec: 0,
    unnecessaryStops: 0,
    proactiveBonus: 0,
    voicePitch: 0.85 + ((seed % 34) / 100),
    voiceRate: 1.05 + (((seed >> 4) % 18) / 100),
    voiceSeed: seed,
    destinationOrOrigin: DESTINATIONS_EX_PL[seed % DESTINATIONS_EX_PL.length],
  };

  sim.aircraft.push(ac);
  return ac;
}

export function spawnArrival(
  sim: SimState,
  rng: () => number = Math.random,
  distanceNm = 8.5
): Aircraft | null {
  const existing = new Set(sim.aircraft.map((a) => a.callsign));
  const airlineIcao = pickWeightedAirline(sim.airport, rng);
  const airline = AIRLINES[airlineIcao] ?? AIRLINES.LOT;
  const typeIcao = airline.fleet[Math.floor(rng() * airline.fleet.length)];
  const spec = AIRCRAFT_TYPES[typeIcao] ?? AIRCRAFT_TYPES.B738;

  // Pick a free stand (or fallback to any compatible stand so arrival can always spawn)
  const freeStand = pickFreeStand(sim.airport, sim.aircraft, spec.sizeClass, rng);
  const anyStand =
    freeStand ??
    sim.airport.nodes.find((n) => n.kind === 'stand' && n.standInfo) ??
    null;
  if (!anyStand || !anyStand.standInfo) return null;

  const rwyInfo = findRunwayEnd(sim.airport, sim.activeArrRunway);
  if (!rwyInfo) return null;
  const { end } = rwyInfo;
  const ldgThr = getLandingThresholdPos(sim.airport, end);
  if (!ldgThr) return null;

  // Avoid spawning on top of another inbound on final
  const tooClose = sim.aircraft.some(
    (a) =>
      a.phase === 'FINAL_APPROACH' &&
      a.assignedRunway === sim.activeArrRunway &&
      Math.abs(a.distanceNm - distanceNm) < 3.0
  );
  const actualDistNm = tooClose ? distanceNm + 3.8 : distanceNm;

  const distMeters = actualDistNm * 1852;
  const rad = (end.headingDeg * Math.PI) / 180;
  // Inbound approaches from behind the landing threshold (opposite of runway heading)
  const x = ldgThr.x - Math.sin(rad) * distMeters;
  const y = ldgThr.y - Math.cos(rad) * distMeters;
  const altFt = Math.round(actualDistNm * 318); // ~3° ILS glideslope

  const { callsign, flightNumber } = generateCallsign(airlineIcao, existing, rng);
  const seed = hashString(callsign);

  sim.flightCounter += 1;
  const ac: Aircraft = {
    id: `ac_${sim.flightCounter}_${callsign}`,
    callsign,
    airlineIcao,
    flightNumber,
    typeIcao,
    wtc: spec.wtc,
    sizeClass: spec.sizeClass,
    kind: 'ARR',
    phase: 'FINAL_APPROACH',
    x,
    y,
    headingDeg: end.headingDeg,
    speedKts: spec.approachKts,
    altitudeFt: altFt,
    distanceNm: actualDistNm,
    assignedRunway: end.designator,
    standId: anyStand.id,
    standLabel: anyStand.standInfo.label,
    pushbackRequired: false,
    currentNodeId: null,
    route: null,
    routeCursor: 0,
    activeHold: null,
    manualHold: false,
    expedite: false,
    clearedToLand: false,
    expectLateLanding: false,
    minSpeed: false,
    continueSent: false,
    lineUpBehindCallsign: null,
    vacateInstruction: null,
    spawnTimeSec: sim.simTimeSec,
    scheduledTimeSec: sim.simTimeSec + Math.round((actualDistNm / (spec.approachKts / 3600)) + 160),
    callWaitingSinceSec: actualDistNm <= 8.5 ? sim.simTimeSec : null,
    lastCallReminderSec: null,
    pushTimerSec: 0,
    pushTargetHeadingDeg: null,
    pushTargetNodeId: null,
    pushStartPos: null,
    pushEndPos: null,
    startTimerSec: 0,
    lineUpWaitTimerSec: 0,
    landingRollDecel: 0,
    hardBrakingCooldownSec: 0,
    emergencyBraking: false,
    delayedByControllerSec: 0,
    unnecessaryStops: 0,
    proactiveBonus: 0,
    voicePitch: 0.85 + ((seed % 34) / 100),
    voiceRate: 1.05 + (((seed >> 4) % 18) / 100),
    voiceSeed: seed,
    destinationOrOrigin: DESTINATIONS_EX_PL[seed % DESTINATIONS_EX_PL.length],
  };

  sim.aircraft.push(ac);
  return ac;
}
