import { describe, expect, it } from 'vitest';
import { EPWA } from '../src/data/airports/epwa.ts';
import { getAutocompleteSuggestions, parseCommand } from '../src/sim/commandParser.ts';
import { createInitialSimState, executeCommand } from '../src/sim/engine.ts';

function setupTestSim() {
  const sim = createInitialSimState({
    airport: EPWA,
    mode: 'sandbox',
    trafficLevel: 'normal',
    durationMin: 30,
    initialDepartures: 0,
    initialArrivals: 0,
  });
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
    x: 195,
    y: 910,
    headingDeg: 20,
    speedKts: 0,
    altitudeFt: 0,
    distanceNm: 0,
    assignedRunway: '29',
    standId: 'GATE_1',
    standLabel: 'GATE 1',
    pushbackRequired: true,
    currentNodeId: 'GATE_1',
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
    assignedRunway: '33',
    standId: 'GATE_3',
    standLabel: 'GATE 3',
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

describe('TWRCTRL Command Parser & Autocomplete', () => {
  it('parses pushback, taxi, line-up, takeoff, and landing clearances', () => {
    const sim = setupTestSim();
    const p1 = parseCommand('LOT285 PSHBK SE', sim);
    expect(p1.ok).toBe(true);
    expect(p1.command).toEqual({ kind: 'PSHBK', callsign: 'LOT285', facing: 'SE' });

    sim.aircraft[0].phase = 'READY_TO_TAXI';
    const p2 = parseCommand('LOT285 29 M1 O E E1', sim);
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

  it('provides legal next-token autocomplete options per phase', () => {
    const sim = setupTestSim();
    const s0 = getAutocompleteSuggestions('LOT', sim);
    expect(s0.some((o) => o.token === 'LOT285')).toBe(true);

    const s1 = getAutocompleteSuggestions('LOT285 ', sim);
    expect(s1.some((o) => o.token === 'PSHBK')).toBe(true);

    const s2 = getAutocompleteSuggestions('WZZ412 ', sim);
    expect(s2.some((o) => o.token === '33 CLRD LAND')).toBe(true);
    expect(s2.some((o) => o.token === 'CONTINUE')).toBe(true);
  });

  it('executes commands and appends ATC + pilot readback to radio log', () => {
    const sim = setupTestSim();
    const beforeLen = sim.radioLog.length;
    const res = executeCommand(sim, 'LOT285 PSHBK E');
    expect(res.ok).toBe(true);
    expect(sim.aircraft[0].phase).toBe('PUSHING_BACK');
    expect(sim.radioLog.length).toBe(beforeLen + 2);
  });
});
