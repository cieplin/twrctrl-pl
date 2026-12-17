import { describe, expect, it } from 'vitest';
import { EPWA } from '../src/data/airports/epwa.ts';
import { EPGD } from '../src/data/airports/epgd.ts';
import { EPKK } from '../src/data/airports/epkk.ts';
import { computeTaxiRoute } from '../src/sim/pathfinder.ts';

describe('A* Taxiway Pathfinder & Runway Crossing Guards (v2 AIP Layouts)', () => {
  it('routes cleanly from GATE_14 to EPWA RWY 29 via family E without crossing RWY 11/29', () => {
    const route = computeTaxiRoute(EPWA, 'GATE_14', { kind: 'runway_hold', designator: '29' }, {
      vias: ['M1', 'M3', 'E', 'E4'],
    });
    expect(route.complete).toBe(true);
    expect(route.nodeIds[route.nodeIds.length - 1]).toBe('HS_29_E4');
    expect(route.blockedByRunway).toBeUndefined();
  });

  it('blocks route from GATE_14 to EPWA RWY 33 at hold_short 11/29 unless CROSS 29/11 is given', () => {
    const blocked = computeTaxiRoute(EPWA, 'GATE_14', { kind: 'runway_hold', designator: '33' }, {
      vias: ['M1', 'A', 'A8'],
    });
    expect(blocked.complete).toBe(false);
    expect(blocked.blockedByRunway).toBe('11/29');
    expect(blocked.nodeIds[blocked.nodeIds.length - 1]).toBe('HS_1129_A4');

    const cleared = computeTaxiRoute(EPWA, 'GATE_14', { kind: 'runway_hold', designator: '33' }, {
      vias: ['M1', 'A', 'A8'],
      allowedCrossings: ['29'],
    });
    expect(cleared.complete).toBe(true);
    expect(cleared.nodeIds).toContain('RWY11_A4');
    expect(cleared.nodeIds[cleared.nodeIds.length - 1]).toBe('HS_33_A8');
  });

  it('rejects intersection takeoff with insufficient TORA from N2 on EPWA RWY 29', () => {
    // B77W needs ~2780m * 1.45 from intersection -> should fail from N2 (~546m remaining to THR 11)
    const route = computeTaxiRoute(EPWA, 'GATE_14', { kind: 'runway_hold', designator: '29' }, {
      vias: ['M1', 'M3', 'E', 'N2'],
      requiredTakeoffRunM: 2780,
    });
    expect(route.insufficientRunway).toBeDefined();
    expect(route.complete).toBe(false);
  });

  it('supports hold short (-E) and give-way (.A) modifiers on real EPGD layout', () => {
    const route = computeTaxiRoute(EPGD, 'GATE_20', { kind: 'runway_hold', designator: '29' }, {
      vias: ['L', 'A', 'A1'],
      holdModifiers: [{ target: 'A', kind: 'give_way', stayOff: false, giveWayCallsign: 'WZZ101' }],
    });
    expect(route.complete).toBe(true);
    expect(route.nodeIds[route.nodeIds.length - 1]).toBe('HS_29_A1');
    expect(route.holds.length).toBe(1);
    expect(route.holds[0].reason).toBe('give_way');
    expect(route.holds[0].giveWayCallsign).toBe('WZZ101');
  });

  it('routes alphanumeric STAND_1R on EPKK to RWY 25 via Z family prefix and A', () => {
    const route = computeTaxiRoute(EPKK, 'STAND_1R', { kind: 'runway_hold', designator: '25' }, {
      vias: ['Z', 'A'],
    });
    expect(route.complete).toBe(true);
    expect(route.nodeIds[route.nodeIds.length - 1]).toBe('HS_25_A');
  });
});
