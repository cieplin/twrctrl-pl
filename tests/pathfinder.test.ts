import { describe, expect, it } from 'vitest';
import { EPWA } from '../src/data/airports/epwa.ts';
import { EPGD } from '../src/data/airports/epgd.ts';
import { computeTaxiRoute } from '../src/sim/pathfinder.ts';

describe('A* Taxiway Pathfinder & Runway Crossing Guards', () => {
  it('routes cleanly from GATE_1 to EPWA RWY 29 without crossing RWY 11/29', () => {
    const route = computeTaxiRoute(EPWA, 'GATE_1', { kind: 'runway_hold', designator: '29' }, {
      vias: ['M1', 'O', 'E', 'E1'],
    });
    expect(route.complete).toBe(true);
    expect(route.nodeIds[route.nodeIds.length - 1]).toBe('HS_29_E1');
    expect(route.blockedByRunway).toBeUndefined();
  });

  it('blocks route from GATE_1 to EPWA RWY 33 at hold_short 11/29 unless CROSS 29/11 is given', () => {
    const blocked = computeTaxiRoute(EPWA, 'GATE_1', { kind: 'runway_hold', designator: '33' }, {
      vias: ['M1', 'O', 'A', 'A8'],
    });
    expect(blocked.complete).toBe(false);
    expect(blocked.blockedByRunway).toBe('11/29');
    expect(blocked.nodeIds[blocked.nodeIds.length - 1]).toBe('HS_1129_A_N');

    const cleared = computeTaxiRoute(EPWA, 'GATE_1', { kind: 'runway_hold', designator: '33' }, {
      vias: ['M1', 'O', 'A', 'A8'],
      allowedCrossings: ['29'],
    });
    expect(cleared.complete).toBe(true);
    expect(cleared.nodeIds).toContain('RWY11_A4');
    expect(cleared.nodeIds[cleared.nodeIds.length - 1]).toBe('HS_33_A8');
  });

  it('rejects intersection takeoff with insufficient TORA', () => {
    // B77W needs ~2780m * 1.45 from intersection -> should fail from E2 (~278m from THR 29)
    const route = computeTaxiRoute(EPWA, 'GATE_4', { kind: 'runway_hold', designator: '29' }, {
      vias: ['M1', 'O', 'D', 'E', 'E2'],
      requiredTakeoffRunM: 2780,
    });
    expect(route.insufficientRunway).toBeDefined();
    expect(route.complete).toBe(false);
  });

  it('supports hold short (-E) and give-way (.A) modifiers on EPGD', () => {
    const route = computeTaxiRoute(EPGD, 'GATE_1', { kind: 'runway_hold', designator: '29' }, {
      vias: ['L', 'A', 'B'],
      holdModifiers: [{ target: 'A', kind: 'give_way', stayOff: false, giveWayCallsign: 'WZZ101' }],
    });
    expect(route.complete).toBe(true);
    expect(route.holds.length).toBe(1);
    expect(route.holds[0].reason).toBe('give_way');
    expect(route.holds[0].giveWayCallsign).toBe('WZZ101');
  });
});
