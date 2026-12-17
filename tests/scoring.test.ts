import { describe, expect, it } from 'vitest';
import { EPWA } from '../src/data/airports/epwa.ts';
import { createInitialSimState } from '../src/sim/engine.ts';
import { evaluateSafetyAndRecovery, gradeCompletedFlight } from '../src/sim/scoring.ts';
import { spawnArrival, spawnDeparture } from '../src/sim/trafficGenerator.ts';

describe('TWRSCORE & Safety Separation Engine', () => {
  it('starts at 80.0 and rewards timely completed flights', () => {
    const sim = createInitialSimState({
      airport: EPWA,
      mode: 'sandbox',
      trafficLevel: 'normal',
      durationMin: 30,
      initialDepartures: 0,
      initialArrivals: 0,
    });
    expect(sim.score.current).toBe(80.0);

    const dep = spawnDeparture(sim, () => 0.1, true)!;
    const delta = gradeCompletedFlight(sim, dep);
    expect(delta).toBeGreaterThan(0);
    expect(sim.score.current).toBeGreaterThan(80.0);
    expect(sim.score.departuresHandled).toBe(1);
  });

  it('detects simultaneous traffic in EPWA crossing-runway intersection and lowers score cap', () => {
    const sim = createInitialSimState({
      airport: EPWA,
      mode: 'sandbox',
      trafficLevel: 'normal',
      durationMin: 30,
      initialDepartures: 0,
      initialArrivals: 0,
    });
    const d1 = spawnDeparture(sim, () => 0.2, true)!;
    const a1 = spawnArrival(sim, () => 0.4, 1.0)!;

    // Place both aircraft right inside EPWA crossing-runway intersection zone
    const xz = EPWA.runways[0].intersectionZone!;
    d1.phase = 'TAKEOFF_ROLL';
    d1.x = xz.x;
    d1.y = xz.y;
    d1.altitudeFt = 0;

    a1.phase = 'LANDING_ROLL';
    a1.x = xz.x + 10;
    a1.y = xz.y + 10;
    a1.altitudeFt = 0;

    evaluateSafetyAndRecovery(sim, 0.1);
    expect(sim.score.incidents).toBeGreaterThanOrEqual(1);
    expect(sim.score.current).toBeLessThan(80.0);
    expect(sim.score.cap).toBeLessThan(105.0);
  });
});
