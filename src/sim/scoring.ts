import { distM } from '../data/airports/types.ts';
import type { Aircraft, ScoreRemark, SimState } from './types.ts';

let remarkSeq = 1;

export function addScoreRemark(
  sim: SimState,
  severity: ScoreRemark['severity'],
  delta: number,
  message: string,
  callsign?: string
): void {
  const prev = sim.score.current;
  if (delta < 0 && severity === 'incident') {
    sim.score.incidents += 1;
    // Serious incident lowers the ceiling and drops score immediately
    sim.score.cap = Math.max(55, Math.min(sim.score.cap, 96 + delta * 0.6));
  }
  const next = Math.max(0, Math.min(sim.score.cap, prev + delta));
  sim.score.current = Number(next.toFixed(1));
  if (sim.score.current > sim.score.best) {
    sim.score.best = sim.score.current;
  }
  sim.score.trend = Number((sim.score.current - prev).toFixed(2));
  sim.score.remarks.unshift({
    id: `rem_${remarkSeq++}`,
    simTimeSec: sim.simTimeSec,
    severity,
    delta: Number(delta.toFixed(1)),
    callsign,
    message,
  });
  if (sim.score.remarks.length > 60) {
    sim.score.remarks.length = 60;
  }
}

export function gradeCompletedFlight(sim: SimState, ac: Aircraft): number {
  const delaySec = Math.max(0, sim.simTimeSec - ac.scheduledTimeSec);
  let delta = 2.6;

  // Busy hour is slightly more forgiving of small queue delays
  const activeCount = sim.aircraft.length;
  const graceSec = activeCount >= 6 ? 180 : 90;
  if (delaySec > graceSec) {
    delta -= Math.min(3.0, ((delaySec - graceSec) / 120) * 1.1);
  }
  delta -= ac.unnecessaryStops * 0.45;
  delta += ac.proactiveBonus;

  if (ac.kind === 'DEP') {
    sim.score.departuresHandled += 1;
  } else {
    sim.score.arrivalsHandled += 1;
  }

  // Lift safety cap slightly on clean operations
  if (delta > 0.5 && sim.score.cap < 105) {
    sim.score.cap = Math.min(105, sim.score.cap + 0.8);
  }

  const label =
    delta >= 1.5
      ? `${ac.callsign} obsłużony sprawnie i punktualnie`
      : delta >= 0
        ? `${ac.callsign} zakończył operację`
        : `${ac.callsign} obsłużony z opóźnieniem`;

  addScoreRemark(
    sim,
    delta >= 1.5 ? 'bonus' : delta >= 0 ? 'info' : 'warning',
    delta,
    label,
    ac.callsign
  );

  sim.completedFlights.unshift({
    callsign: ac.callsign,
    kind: ac.kind,
    typeIcao: ac.typeIcao,
    deltaScore: Number(delta.toFixed(1)),
    completedAtSec: sim.simTimeSec,
  });
  if (sim.completedFlights.length > 40) {
    sim.completedFlights.length = 40;
  }

  return delta;
}

function isAircraftOnRunway(ac: Aircraft, runwayNodeIds: Set<string>, airportNodesMap: Map<string, { x: number; y: number }>, runwayWidthM: number): boolean {
  if (ac.phase === 'AIRBORNE' || ac.phase === 'ON_BLOCKS' || ac.phase === 'PARKED') {
    return false;
  }
  if (ac.phase === 'FINAL_APPROACH' || ac.phase === 'GO_AROUND') {
    return false;
  }
  const rwyPoints = Array.from(runwayNodeIds)
    .map((id) => airportNodesMap.get(id))
    .filter((p): p is { x: number; y: number } => Boolean(p));
  if (rwyPoints.length < 2) return false;
  const first = rwyPoints[0];
  const last = rwyPoints[rwyPoints.length - 1];
  // Distance from segment (first -> last)
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return false;
  const t = Math.max(0, Math.min(1, ((ac.x - first.x) * dx + (ac.y - first.y) * dy) / len2));
  const px = first.x + t * dx;
  const py = first.y + t * dy;
  return distM(ac.x, ac.y, px, py) <= runwayWidthM * 0.65;
}

export function evaluateSafetyAndRecovery(sim: SimState, dtSec: number): void {
  const nodeMap = new Map(sim.airport.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));

  // Gentle recovery over time when no active incident
  if (sim.score.current < 80) {
    sim.score.current = Math.min(sim.score.cap, sim.score.current + dtSec * 0.015);
  }

  // 1. Check unanswered pilot calls (> 90 sec)
  for (const ac of sim.aircraft) {
    if (ac.callWaitingSinceSec !== null) {
      const waitSec = sim.simTimeSec - ac.callWaitingSinceSec;
      if (waitSec > 90 && (ac.lastCallReminderSec === null || sim.simTimeSec - ac.lastCallReminderSec > 90)) {
        ac.lastCallReminderSec = sim.simTimeSec;
        addScoreRemark(
          sim,
          'warning',
          -0.6,
          `${ac.callsign} czeka ponad 90 s na odpowiedź kontrolera`,
          ac.callsign
        );
      }
    }
  }

  // 2. Check occupied runway on short final (< 1.2 NM)
  for (const arr of sim.aircraft) {
    if (arr.phase !== 'FINAL_APPROACH' || arr.distanceNm > 1.2) continue;
    const rwy = sim.airport.runways.find((r) =>
      r.ends.some((e) => e.designator === arr.assignedRunway)
    );
    if (!rwy) continue;
    const rwyNodes = new Set(rwy.nodeIds);
    for (const other of sim.aircraft) {
      if (other.id === arr.id) continue;
      if (isAircraftOnRunway(other, rwyNodes, nodeMap, rwy.widthM)) {
        const pairKey = `shortfinal:${arr.id}:${other.id}`;
        if (!sim.activeSafetyPairs.has(pairKey)) {
          sim.activeSafetyPairs.add(pairKey);
          addScoreRemark(
            sim,
            'incident',
            -7.5,
            `Naruszenie separacji na krótkiej prostej RWY ${arr.assignedRunway}: ${other.callsign} zajmuje pas przed ${arr.callsign}`,
            arr.callsign
          );
        }
      }
    }
  }

  // 3. Check crossing-runway intersection zone conflict (e.g. EPWA 15/33 x 11/29)
  const zone = sim.airport.runways.find((r) => r.intersectionZone)?.intersectionZone;
  if (zone) {
    const insideZone = sim.aircraft.filter(
      (a) =>
        a.phase !== 'PARKED' &&
        a.phase !== 'ON_BLOCKS' &&
        a.phase !== 'FINAL_APPROACH' &&
        distM(a.x, a.y, zone.x, zone.y) <= zone.radiusM &&
        a.altitudeFt < 400
    );
    if (insideZone.length >= 2) {
      const a = insideZone[0];
      const b = insideZone[1];
      const pairKey = `cross:${[a.id, b.id].sort().join(':')}`;
      if (!sim.activeSafetyPairs.has(pairKey)) {
        sim.activeSafetyPairs.add(pairKey);
        addScoreRemark(
          sim,
          'incident',
          -10.0,
          `Kolizyjny ruch na skrzyżowaniu pasów: ${a.callsign} oraz ${b.callsign}!`,
          a.callsign
        );
      }
    }
  }

  // 4. Ground near-collision check
  const groundAc = sim.aircraft.filter(
    (a) =>
      a.phase === 'TAXIING_OUT' ||
      a.phase === 'TAXIING_IN' ||
      a.phase === 'PUSHING_BACK' ||
      a.phase === 'VACATING'
  );
  for (let i = 0; i < groundAc.length; i++) {
    for (let j = i + 1; j < groundAc.length; j++) {
      const a = groundAc[i];
      const b = groundAc[j];
      const d = distM(a.x, a.y, b.x, b.y);
      if (d < 34) {
        const pairKey = `gnd:${[a.id, b.id].sort().join(':')}`;
        if (!sim.activeSafetyPairs.has(pairKey)) {
          sim.activeSafetyPairs.add(pairKey);
          addScoreRemark(
            sim,
            'incident',
            -4.5,
            `Zbyt mała separacja naziemna między ${a.callsign} i ${b.callsign}`,
            a.callsign
          );
        }
      }
    }
  }

  // Record history point every 30s
  const lastHist = sim.score.history[sim.score.history.length - 1];
  if (!lastHist || sim.simTimeSec - lastHist.timeSec >= 30) {
    sim.score.history.push({ timeSec: Math.round(sim.simTimeSec), score: sim.score.current });
    if (sim.score.history.length > 120) {
      sim.score.history.shift();
    }
  }
}

export function getScoreFeedback(sim: SimState): { attention: string[]; good: string[] } {
  const attention: string[] = [];
  const good: string[] = [];

  const waitingPush = sim.aircraft.filter((a) => a.phase === 'REQUEST_PUSH_OR_START');
  if (waitingPush.length > 0) {
    attention.push(
      `Oczekuje na wypychanie / uruchomienie: ${waitingPush.map((a) => a.callsign).join(', ')}`
    );
  }
  const waitingHold = sim.aircraft.filter((a) => a.phase === 'HOLDING_SHORT');
  if (waitingHold.length > 0) {
    attention.push(
      `Przed pasem / na punkcie oczekiwania: ${waitingHold.map((a) => a.callsign).join(', ')}`
    );
  }
  const unclearedFinal = sim.aircraft.filter(
    (a) => a.phase === 'FINAL_APPROACH' && !a.clearedToLand && a.distanceNm < 4.5
  );
  if (unclearedFinal.length > 0) {
    attention.push(
      `Na podejściu bez zgody na lądowanie: ${unclearedFinal.map((a) => a.callsign).join(', ')}`
    );
  }

  if (sim.score.incidents === 0 && (sim.score.departuresHandled + sim.score.arrivalsHandled) > 0) {
    good.push('Zero incydentów bezpieczeństwa na pasach i drogach kołowania.');
  }
  if (sim.score.current >= 95) {
    good.push('Wzrostowa wydajność wieży — płynna sekwencja startów i lądowań.');
  }
  if (attention.length === 0) {
    good.push('Wszystkie bieżące wywołania załóg zostały obsłużone na czas.');
  }

  return { attention, good };
}
