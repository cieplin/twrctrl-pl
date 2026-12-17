import { describe, expect, it } from 'vitest';
import {
  callsignToSpoken,
  parseSpokenAtcToCommand,
  runwayToSpoken,
  spellDigits,
} from '../src/audio/phraseology.ts';
import { EPWA } from '../src/data/airports/epwa.ts';
import { createInitialSimState } from '../src/sim/engine.ts';

describe('ICAO / Polish Radio Phraseology & PTT Speech Parser', () => {
  it('formats callsigns, runways, and NATO taxiways accurately', () => {
    expect(callsignToSpoken('LOT285', 'LOT', 'en')).toBe('LOT two eight fife');
    expect(callsignToSpoken('LOT285', 'LOT', 'pl')).toBe('LOT dwa osiem pięć');
    expect(runwayToSpoken('29', 'en')).toBe('two niner');
    expect(runwayToSpoken('29', 'pl')).toBe('dwa dziewięć');
    expect(spellDigits('A4', 'en')).toBe('Alpha four');
    expect(spellDigits('S2', 'pl')).toBe('Siera dwa');
  });

  it('parses spoken English and Polish ATC instructions into canonical commands', () => {
    const sim = createInitialSimState({
      airport: EPWA,
      mode: 'sandbox',
      trafficLevel: 'normal',
      durationMin: 30,
      initialDepartures: 0,
      initialArrivals: 0,
    });
    sim.aircraft.push({
      id: 'd1',
      callsign: 'LOT285',
      airlineIcao: 'LOT',
      flightNumber: '285',
      typeIcao: 'E195',
      wtc: 'M',
      sizeClass: 'C',
      kind: 'DEP',
      phase: 'HOLDING_SHORT',
      x: 0, y: 0, headingDeg: 0, speedKts: 0, altitudeFt: 0, distanceNm: 0,
      assignedRunway: '29', standId: 'GATE_1', standLabel: 'GATE 1',
      pushbackRequired: true, currentNodeId: 'HS_29_E1', route: null, routeCursor: 0,
      activeHold: null, manualHold: false, expedite: false, clearedToLand: false,
      expectLateLanding: false, minSpeed: false, continueSent: false,
      lineUpBehindCallsign: null, vacateInstruction: null,
      spawnTimeSec: 0, scheduledTimeSec: 200, callWaitingSinceSec: null,
      lastCallReminderSec: null, pushTimerSec: 0, pushTargetHeadingDeg: null,
      pushStartPos: null, pushEndPos: null, startTimerSec: 0,
      lineUpWaitTimerSec: 0, landingRollDecel: 0, hardBrakingCooldownSec: 0,
      emergencyBraking: false, delayedByControllerSec: 0, unnecessaryStops: 0,
      proactiveBonus: 0, voicePitch: 1, voiceRate: 1.1, voiceSeed: 1,
      destinationOrOrigin: 'EDDF',
    });

    expect(parseSpokenAtcToCommand('LOT two eight five runway two niner cleared for takeoff', sim)).toBe(
      'LOT285 29 CLRD TAKEOFF'
    );
    expect(parseSpokenAtcToCommand('LOT dwa osiem pięć zezwalam na start pas dwa dziewięć', sim)).toBe(
      'LOT285 29 CLRD TAKEOFF'
    );
    expect(parseSpokenAtcToCommand('LOT two eight five pushback approved facing southeast', sim)).toBe(
      'LOT285 PSHBK SE'
    );
    expect(parseSpokenAtcToCommand('LOT two eight five taxi holding point 29 via echo two', sim)).toBe(
      'LOT285 29 E2'
    );
  });
});
