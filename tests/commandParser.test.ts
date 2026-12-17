import { describe, expect, it } from 'vitest';
import { EPWA } from '../src/data/airports/epwa.ts';
import { EPGD } from '../src/data/airports/epgd.ts';
import { EPKK } from '../src/data/airports/epkk.ts';
import { getAutocompleteSuggestions, parseCommand } from '../src/sim/commandParser.ts';
import { createInitialSimState, executeCommand } from '../src/sim/engine.ts';

function setupTestSim(airport = EPWA) {
  const sim = createInitialSimState({
    airport,
    mode: 'sandbox',
    trafficLevel: 'normal',
    durationMin: 30,
    initialDepartures: 0,
    initialArrivals: 0,
  });
  const startStand = airport.nodes.find((n) => n.kind === 'stand' && n.id === 'GATE_14')
    ?? airport.nodes.find((n) => n.kind === 'stand')!;
  const arrStand = airport.nodes.find((n) => n.kind === 'stand' && n.id !== startStand.id)!;

  sim.aircraft.push({
    id: 'dep1',
    callsign: 'LOT285',
    airlineIcao: 'LOT',
    flightNumber: '285',
    typeIcao: 'E195',
    wtc: 'M',
    sizeClass: 'C',
    kind: 'DEP',
    phase: 'REQUEST_PUSH_OR_START',
    x: startStand.x,
    y: startStand.y,
    headingDeg: startStand.standInfo?.headingDeg ?? 62,
    speedKts: 0,
    altitudeFt: 0,
    distanceNm: 0,
    assignedRunway: airport.defaultActiveDep,
    standId: startStand.id,
    standLabel: startStand.standInfo?.label ?? 'GATE 14',
    pushbackRequired: true,
    currentNodeId: startStand.id,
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
    spawnTimeSec: 0,
    scheduledTimeSec: 300,
    callWaitingSinceSec: 0,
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
    voicePitch: 1,
    voiceRate: 1.1,
    voiceSeed: 1,
    destinationOrOrigin: 'EDDF',
  });
  sim.aircraft.push({
    id: 'arr1',
    callsign: 'WZZ412',
    airlineIcao: 'WZZ',
    flightNumber: '412',
    typeIcao: 'A321',
    wtc: 'M',
    sizeClass: 'C',
    kind: 'ARR',
    phase: 'FINAL_APPROACH',
    x: 0,
    y: -12000,
    headingDeg: 330,
    speedKts: 142,
    altitudeFt: 2000,
    distanceNm: 6.2,
    assignedRunway: airport.defaultActiveArr,
    standId: arrStand.id,
    standLabel: arrStand.standInfo?.label ?? 'GATE 1',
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
    spawnTimeSec: 0,
    scheduledTimeSec: 200,
    callWaitingSinceSec: 0,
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
    voicePitch: 1.05,
    voiceRate: 1.1,
    voiceSeed: 2,
    destinationOrOrigin: 'EPGD',
  });
  return sim;
}

describe('TWRCTRL Command Parser & Autocomplete (v2 AIP Layouts)', () => {
  it('parses pushback, taxi via family tokens, line-up, takeoff, and landing clearances on EPWA', () => {
    const sim = setupTestSim(EPWA);
    const p1 = parseCommand('LOT285 PSHBK SE', sim);
    expect(p1.ok).toBe(true);
    expect(p1.command).toEqual({ kind: 'PSHBK', callsign: 'LOT285', facing: 'SE' });

    sim.aircraft[0].phase = 'READY_TO_TAXI';
    // Accept both specific (M1, M3, E4) and taxiway family (E) tokens
    const p2 = parseCommand('LOT285 29 M1 M3 E E4', sim);
    expect(p2.ok).toBe(true);
    expect(p2.previewRoute?.complete).toBe(true);

    sim.aircraft[0].phase = 'HOLDING_SHORT';
    const p3 = parseCommand('LOT285 29 LINE UP BHND', sim);
    expect(p3.ok).toBe(true);

    const p4 = parseCommand('LOT285 29 CLRD TAKEOFF EXPD', sim);
    expect(p4.ok).toBe(true);

    const p5 = parseCommand('WZZ412 33 CLRD LAND', sim);
    expect(p5.ok).toBe(true);

    const p6 = parseCommand('WZZ412 EXPT LATE', sim);
    expect(p6.ok).toBe(true);
  });

  it('supports alphanumeric and real stand reassignment across EPWA, EPGD, and EPKK', () => {
    // EPWA STAND 708 via Z5
    const wa = setupTestSim(EPWA);
    const waVac = EPWA.nodes.find((n) => n.id === 'A_Z2')!;
    wa.aircraft[1].phase = 'TAXIING_IN';
    wa.aircraft[1].x = waVac.x;
    wa.aircraft[1].y = waVac.y;
    wa.aircraft[1].currentNodeId = waVac.id;
    const pWa = parseCommand('WZZ412 STAND 708 Z5', wa);
    expect(pWa.ok).toBe(true);
    const execWa = executeCommand(wa, 'WZZ412 STAND 708 Z5');
    expect(execWa.ok).toBe(true);
    expect(wa.aircraft[1].standId).toBe('STAND_708');
    expect(wa.aircraft[1].standLabel).toBe('STAND 708');

    // EPGD GATE 20 via L
    const gd = setupTestSim(EPGD);
    const gdVac = EPGD.nodes.find((n) => n.id === 'A_D')!;
    gd.aircraft[1].phase = 'TAXIING_IN';
    gd.aircraft[1].x = gdVac.x;
    gd.aircraft[1].y = gdVac.y;
    gd.aircraft[1].currentNodeId = gdVac.id;
    expect(parseCommand('WZZ412 GATE 20 L', gd).ok).toBe(true);

    // EPKK STAND 1R via Z2
    const kk = setupTestSim(EPKK);
    const kkVac = EPKK.nodes.find((n) => n.id === 'TWY_S')!;
    kk.aircraft[1].phase = 'TAXIING_IN';
    kk.aircraft[1].x = kkVac.x;
    kk.aircraft[1].y = kkVac.y;
    kk.aircraft[1].currentNodeId = kkVac.id;
    const pKk = parseCommand('WZZ412 STAND 1R Z2', kk);
    expect(pKk.ok).toBe(true);
    expect(pKk.command?.kind).toBe('TAXI_STAND');
    if (pKk.command?.kind === 'TAXI_STAND') {
      expect(pKk.command.standNodeId).toBe('STAND_1R');
    }
  });

  it('provides legal next-token autocomplete options including stand metadata', () => {
    const sim = setupTestSim(EPWA);
    const s0 = getAutocompleteSuggestions('LOT', sim);
    expect(s0.some((o) => o.token === 'LOT285')).toBe(true);

    const s1 = getAutocompleteSuggestions('LOT285 ', sim);
    expect(s1.some((o) => o.token === 'PSHBK')).toBe(true);

    const s2 = getAutocompleteSuggestions('WZZ412 ', sim);
    expect(s2.some((o) => o.token === '33 CLRD LAND')).toBe(true);
    expect(s2.some((o) => o.token === 'CONTINUE')).toBe(true);

    sim.aircraft[1].phase = 'TAXIING_IN';
    const s3 = getAutocompleteSuggestions('WZZ412 GATE ', sim);
    expect(s3.length).toBeGreaterThan(0);
    expect(s3[0].description).toContain('APRON');
  });

  it('executes commands and appends ATC + pilot readback to radio log', () => {
    const sim = setupTestSim(EPWA);
    const beforeLen = sim.radioLog.length;
    const res = executeCommand(sim, 'LOT285 PSHBK E');
    expect(res.ok).toBe(true);
    expect(sim.aircraft[0].phase).toBe('PUSHING_BACK');
    expect(sim.aircraft[0].pushTargetNodeId).toBe('LN_GATE_14');
    expect(sim.radioLog.length).toBe(beforeLen + 2);
  });
});
