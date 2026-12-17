import { AIRCRAFT_TYPES } from '../data/airlines.ts';
import {
  angleDiffDeg,
  cardinalsToHeading,
  distM,
  findRunwayEnd,
  getLandingThresholdPos,
  headingDeg,
  type AirportConfig,
  type AirportNode,
} from '../data/airports/types.ts';
import { createClearanceAndReadback, createPilotInitialCall } from '../audio/phraseology.ts';
import { parseCommand } from './commandParser.ts';
import { buildAdjacency, computeTaxiRoute, findNearestNode, getGraph, matchesTaxiwayToken } from './pathfinder.ts';
import { addScoreRemark, evaluateSafetyAndRecovery, gradeCompletedFlight } from './scoring.ts';
import { spawnArrival, spawnDeparture } from './trafficGenerator.ts';
import type {
  Aircraft,
  GameMode,
  RadioMessage,
  SimState,
  TrafficLevel,
  WeatherState,
} from './types.ts';

const KTS_TO_MPS = 0.514444;

export interface SimEventHooks {
  onRadioMessage?: (msg: RadioMessage) => void;
  onRunwaySound?: (kind: 'takeoff' | 'touchdown') => void;
}

export function createWeather(
  icao: string,
  dirDeg: number,
  speedKt: number,
  gustKt: number
): WeatherState {
  const d = String(Math.round(dirDeg / 10) * 10 || 360).padStart(3, '0');
  const s = String(Math.round(speedKt)).padStart(2, '0');
  const g = gustKt > speedKt + 3 ? `G${String(Math.round(gustKt)).padStart(2, '0')}` : '';
  const qnh = 1016;
  const temp = 11;
  return {
    windDirDeg: dirDeg,
    windSpeedKt: speedKt,
    windGustKt: gustKt,
    tempC: temp,
    qnhHpa: qnh,
    visibilityM: 9999,
    metarRaw: `${icao} 171600Z ${d}${s}${g}KT 9999 FEW038 11/04 Q${qnh}`,
  };
}

export function createInitialSimState(params: {
  airport: AirportConfig;
  mode: GameMode;
  trafficLevel: TrafficLevel;
  durationMin: number;
  scenarioId?: string;
  windOverride?: { dirDeg: number; speedKt: number; gustKt: number };
  activeDep?: string;
  activeArr?: string;
  initialDepartures?: number;
  initialArrivals?: number;
  hooks?: SimEventHooks;
}): SimState {
  const scenario = params.scenarioId
    ? params.airport.scenarios.find((s) => s.id === params.scenarioId)
    : undefined;

  const wind = params.windOverride ?? {
    dirDeg: scenario?.windDirDeg ?? params.airport.defaultWind.dirDeg,
    speedKt: scenario?.windSpeedKt ?? params.airport.defaultWind.speedKt,
    gustKt: scenario?.windGustKt ?? params.airport.defaultWind.gustKt,
  };

  const sim: SimState = {
    airport: params.airport,
    mode: params.mode,
    scenarioId: params.scenarioId,
    trafficLevel: scenario?.trafficLevel ?? params.trafficLevel,
    durationSec: (scenario?.durationMin ?? params.durationMin) * 60,
    simTimeSec: 0,
    timeScale: 1,
    aircraft: [],
    completedFlights: [],
    radioLog: [],
    weather: createWeather(params.airport.icao, wind.dirDeg, wind.speedKt, wind.gustKt),
    activeDepRunway: params.activeDep ?? scenario?.activeDep ?? params.airport.defaultActiveDep,
    activeArrRunway: params.activeArr ?? scenario?.activeArr ?? params.airport.defaultActiveArr,
    score: {
      current: 80.0,
      best: 80.0,
      cap: 105.0,
      trend: 0,
      departuresHandled: 0,
      arrivalsHandled: 0,
      incidents: 0,
      remarks: [
        {
          id: 'init',
          simTimeSec: 0,
          severity: 'info',
          delta: 0,
          message: `Otwarto stanowisko ${params.airport.icao} Tower (${params.airport.towerFreq} MHz).`,
        },
      ],
      history: [{ timeSec: 0, score: 80.0 }],
    },
    lastDepartureByRunway: {},
    nextSpawnTimerSec: 40,
    nextArrivalTimerSec: 55,
    flightCounter: 0,
    sessionComplete: false,
    activeSafetyPairs: new Set(),
  };

  const depCount =
    params.initialDepartures ??
    scenario?.initialDepartures ??
    (params.mode === 'sandbox' ? 1 : params.trafficLevel === 'peak' ? 4 : 2);
  const arrCount =
    params.initialArrivals ??
    scenario?.initialArrivals ??
    (params.mode === 'sandbox' ? 1 : params.trafficLevel === 'peak' ? 3 : 2);

  for (let i = 0; i < depCount; i++) {
    const dep = spawnDeparture(sim, Math.random, i < 2);
    if (dep && dep.phase === 'REQUEST_PUSH_OR_START') {
      const msg = createPilotInitialCall(sim, dep, 'PUSH_OR_START');
      emitRadio(sim, msg, params.hooks);
    }
  }

  for (let i = 0; i < arrCount; i++) {
    const arr = spawnArrival(sim, Math.random, 6.8 + i * 4.2);
    if (arr && arr.distanceNm <= 8.5) {
      const msg = createPilotInitialCall(sim, arr, 'FINAL');
      emitRadio(sim, msg, params.hooks);
    }
  }

  return sim;
}

function emitRadio(sim: SimState, msg: RadioMessage, hooks?: SimEventHooks): void {
  sim.radioLog.push(msg);
  if (sim.radioLog.length > 150) {
    sim.radioLog.shift();
  }
  hooks?.onRadioMessage?.(msg);
}

export function executeCommand(
  sim: SimState,
  rawInput: string,
  hooks?: SimEventHooks
): { ok: boolean; error?: string } {
  const parsed = parseCommand(rawInput, sim);
  if (!parsed.ok || !parsed.command) {
    return { ok: false, error: parsed.error ?? 'Niekompletna lub błędna komenda' };
  }

  const cmd = parsed.command;
  const ac = sim.aircraft.find((a) => a.callsign === cmd.callsign);
  if (!ac) return { ok: false, error: 'Nie znaleziono samolotu' };

  const { nodeMap } = getGraph(sim.airport);
  const startNodeId = ac.currentNodeId ?? findNearestNode(sim.airport, ac.x, ac.y).id;

  let seqNumber: number | undefined;
  let routeEdges: string[] | undefined;

  switch (cmd.kind) {
    case 'PSHBK': {
      const targetDeg = cardinalsToHeading(cmd.facing) ?? 90;
      const apronNode = sim.airport.edges
        .filter((e) => e.from === ac.standId || e.to === ac.standId)
        .map((e) => nodeMap.get(e.from === ac.standId ? e.to : e.from))
        .find((n): n is AirportNode => Boolean(n));

      ac.phase = 'PUSHING_BACK';
      ac.callWaitingSinceSec = null;
      ac.lastCallReminderSec = null;
      ac.manualHold = false;
      ac.pushTargetHeadingDeg = targetDeg;
      ac.pushTargetNodeId = apronNode?.id ?? null;
      ac.pushStartPos = { x: ac.x, y: ac.y };
      ac.pushEndPos = apronNode ? { x: apronNode.x, y: apronNode.y } : { x: ac.x, y: ac.y - 45 };
      ac.pushTimerSec = 0;
      break;
    }

    case 'PSHBK_GATE': {
      const stand = nodeMap.get(ac.standId);
      if (stand) {
        ac.phase = 'PUSHING_BACK';
        ac.manualHold = false;
        ac.pushStartPos = { x: ac.x, y: ac.y };
        ac.pushEndPos = { x: stand.x, y: stand.y };
        ac.pushTargetHeadingDeg = stand.standInfo?.headingDeg ?? ac.headingDeg;
        ac.pushTargetNodeId = ac.standId;
        ac.pushTimerSec = 0;
      }
      break;
    }

    case 'START': {
      ac.phase = 'STARTING_ENGINES';
      ac.callWaitingSinceSec = null;
      ac.lastCallReminderSec = null;
      ac.startTimerSec = 10;
      break;
    }

    case 'STBY': {
      ac.callWaitingSinceSec = null;
      ac.lastCallReminderSec = null;
      break;
    }

    case 'TAXI_RWY': {
      if (!parsed.previewRoute || !parsed.previewRoute.complete) {
        return { ok: false, error: 'Niepełna trasa kołowania' };
      }
      ac.assignedRunway = cmd.runwayEnd;
      ac.route = parsed.previewRoute;
      ac.routeCursor = 0;
      ac.activeHold = null;
      ac.manualHold = false;
      ac.callWaitingSinceSec = null;
      ac.phase = 'TAXIING_OUT';
      routeEdges = parsed.previewRoute.edgeNames;
      if (ac.speedKts > 2) ac.proactiveBonus += 0.25;
      break;
    }

    case 'TAXI_STAND': {
      if (!parsed.previewRoute || !parsed.previewRoute.complete) {
        return { ok: false, error: 'Niepełna trasa do stanowiska' };
      }
      ac.standId = cmd.standNodeId;
      ac.standLabel = cmd.standLabel;
      ac.route = parsed.previewRoute;
      ac.routeCursor = 0;
      ac.activeHold = null;
      ac.manualHold = false;
      ac.callWaitingSinceSec = null;
      ac.phase = 'TAXIING_IN';
      routeEdges = parsed.previewRoute.edgeNames;
      break;
    }

    case 'ROUTE_MOD': {
      if (!ac.route) break;
      const crossings = new Set([...ac.route.allowedCrossings, ...cmd.crossings]);
      const target = ac.route.targetRunwayEnd
        ? ({ kind: 'runway_hold', designator: ac.route.targetRunwayEnd } as const)
        : ({ kind: 'stand', nodeId: ac.standId } as const);
      const updated = computeTaxiRoute(sim.airport, startNodeId, target, {
        allowedCrossings: Array.from(crossings),
        holdModifiers: cmd.holds,
      });
      if (updated.complete) {
        ac.route = updated;
        ac.routeCursor = 0;
        ac.activeHold = null;
      }
      break;
    }

    case 'LINE_UP': {
      const rwyInfo = findRunwayEnd(sim.airport, cmd.runwayEnd);
      if (!rwyInfo) break;
      ac.assignedRunway = cmd.runwayEnd;
      ac.manualHold = false;
      ac.activeHold = null;
      ac.callWaitingSinceSec = null;

      if (cmd.behind) {
        const trafficAhead = sim.aircraft.find(
          (other) =>
            other.id !== ac.id &&
            (other.phase === 'LANDING_ROLL' ||
              other.phase === 'TAKEOFF_ROLL' ||
              other.phase === 'LINED_UP' ||
              other.phase === 'FINAL_APPROACH') &&
            other.assignedRunway === cmd.runwayEnd
        );
        ac.lineUpBehindCallsign = trafficAhead?.callsign ?? null;
        ac.proactiveBonus += 0.35;
      } else {
        ac.lineUpBehindCallsign = null;
      }

      if (!cmd.behind || !ac.lineUpBehindCallsign) {
        startLineUp(sim, ac, cmd.runwayEnd);
      }
      break;
    }

    case 'CLRD_TAKEOFF': {
      ac.assignedRunway = cmd.runwayEnd;
      ac.expedite = cmd.expedite;
      ac.manualHold = false;
      ac.activeHold = null;
      ac.callWaitingSinceSec = null;
      if (ac.phase === 'LINED_UP') {
        ac.phase = 'TAKEOFF_ROLL';
        hooks?.onRunwaySound?.('takeoff');
        recordDepartureWake(sim, ac);
      } else {
        if (ac.phase === 'HOLDING_SHORT' || ac.phase === 'TAXIING_OUT') {
          startLineUp(sim, ac, cmd.runwayEnd);
          ac.proactiveBonus += 0.3;
        }
        ac.lineUpWaitTimerSec = -1; // signal immediate takeoff roll upon lining up
      }
      break;
    }

    case 'ABORT': {
      ac.phase = 'HOLDING_SHORT';
      ac.speedKts = 0;
      ac.manualHold = true;
      ac.lineUpWaitTimerSec = 0;
      addScoreRemark(sim, 'warning', -0.5, `${ac.callsign} przerwał rozbieg na rozkaz wieży`, ac.callsign);
      break;
    }

    case 'CONTINUE': {
      ac.continueSent = true;
      ac.callWaitingSinceSec = null;
      const inbounds = sim.aircraft
        .filter((a) => a.phase === 'FINAL_APPROACH' && a.assignedRunway === ac.assignedRunway)
        .sort((a, b) => a.distanceNm - b.distanceNm);
      seqNumber = Math.max(1, inbounds.findIndex((a) => a.id === ac.id) + 1);
      break;
    }

    case 'CLRD_LAND': {
      ac.clearedToLand = true;
      ac.expectLateLanding = false;
      ac.callWaitingSinceSec = null;
      break;
    }

    case 'CNCL_LAND': {
      ac.clearedToLand = false;
      break;
    }

    case 'EXPT_LATE': {
      ac.expectLateLanding = true;
      ac.callWaitingSinceSec = null;
      ac.proactiveBonus += 0.25;
      break;
    }

    case 'GO_AROUND': {
      triggerGoAround(ac);
      break;
    }

    case 'VCTE': {
      ac.vacateInstruction = {
        exitName: cmd.exitName,
        side: cmd.side,
        expedite: cmd.expedite,
      };
      if (cmd.expedite) ac.expedite = true;
      break;
    }

    case 'MIN_SPEED': {
      ac.minSpeed = true;
      break;
    }

    case 'RESUME_SPEED': {
      ac.minSpeed = false;
      break;
    }

    case 'HOLD': {
      ac.manualHold = true;
      if (ac.phase === 'TAKEOFF_ROLL' && ac.speedKts < 25) {
        ac.phase = 'LINED_UP';
        ac.speedKts = 0;
      } else if (ac.phase === 'TAXIING_OUT' || ac.phase === 'TAXIING_IN') {
        ac.unnecessaryStops += 1;
      }
      break;
    }

    case 'RESUME': {
      ac.manualHold = false;
      ac.activeHold = null;
      ac.callWaitingSinceSec = null;
      if (ac.phase === 'HOLDING_SHORT' && ac.route) {
        const currentNode = nodeMap.get(ac.currentNodeId ?? '');
        const allowed = new Set(ac.route.allowedCrossings);
        if (currentNode?.runwayGuard) {
          allowed.add(currentNode.runwayGuard);
        }
        const target = ac.route.targetRunwayEnd
          ? ({ kind: 'runway_hold', designator: ac.route.targetRunwayEnd } as const)
          : ({ kind: 'stand', nodeId: ac.standId } as const);
        const resumed = computeTaxiRoute(sim.airport, startNodeId, target, {
          allowedCrossings: Array.from(allowed),
        });
        if (resumed.nodeIds.length > 1) {
          ac.route = resumed;
          ac.routeCursor = 0;
          ac.phase = ac.kind === 'DEP' ? 'TAXIING_OUT' : 'TAXIING_IN';
        }
      }
      break;
    }
  }

  const pair = createClearanceAndReadback(sim, ac, cmd, sim.weather, { seqNumber, routeEdges });
  emitRadio(sim, pair.atc, hooks);
  emitRadio(sim, pair.readback, hooks);

  return { ok: true };
}

function startLineUp(sim: SimState, ac: Aircraft, runwayEnd: string): void {
  const rwyInfo = findRunwayEnd(sim.airport, runwayEnd);
  if (!rwyInfo) return;
  const startNodeId = ac.currentNodeId ?? findNearestNode(sim.airport, ac.x, ac.y).id;
  const adj = buildAdjacency(sim.airport);
  const rwySet = new Set(rwyInfo.runway.nodeIds);

  // Check if current hold_short already leads onto this runway
  const directEntry = (adj.get(startNodeId) ?? []).find((n) => rwySet.has(n.to));
  if (directEntry) {
    ac.route = {
      nodeIds: [startNodeId, directEntry.to],
      edgeNames: [directEntry.edge.name],
      complete: true,
      holds: [],
      allowedCrossings: [rwyInfo.runway.id],
      targetRunwayEnd: runwayEnd,
    };
    ac.routeCursor = 0;
    ac.phase = 'LINING_UP';
    return;
  }

  // Otherwise route to threshold hold_short + entry
  const r = computeTaxiRoute(
    sim.airport,
    startNodeId,
    { kind: 'runway_hold', designator: runwayEnd },
    { allowRunwayEntryFor: runwayEnd, allowedCrossings: [rwyInfo.runway.id] }
  );
  if (r.nodeIds.length > 0) {
    const lastHold = r.nodeIds[r.nodeIds.length - 1];
    const entry = (adj.get(lastHold) ?? []).find((n) => rwySet.has(n.to));
    if (entry) {
      r.nodeIds.push(entry.to);
      r.edgeNames.push(entry.edge.name);
    }
    ac.route = r;
    ac.routeCursor = 0;
    ac.phase = 'LINING_UP';
  }
}

function recordDepartureWake(sim: SimState, ac: Aircraft): void {
  const rwyInfo = findRunwayEnd(sim.airport, ac.assignedRunway);
  if (!rwyInfo) return;
  const prev = sim.lastDepartureByRunway[rwyInfo.runway.id];
  if (prev && prev.callsign !== ac.callsign) {
    const elapsed = sim.simTimeSec - prev.timeSec;
    const reqSec = prev.wtc === 'H' ? 90 : 50;
    if (elapsed < reqSec) {
      addScoreRemark(
        sim,
        'incident',
        -5.0,
        `Zbyt mała separacja startowa na RWY ${ac.assignedRunway} (${Math.round(elapsed)} s po ${prev.callsign})`,
        ac.callsign
      );
    }
  }
  sim.lastDepartureByRunway[rwyInfo.runway.id] = {
    runwayId: rwyInfo.runway.id,
    timeSec: sim.simTimeSec,
    wtc: ac.wtc,
    callsign: ac.callsign,
  };
}

function triggerGoAround(ac: Aircraft): void {
  ac.phase = 'GO_AROUND';
  ac.clearedToLand = false;
  ac.callWaitingSinceSec = null;
  ac.speedKts = Math.max(ac.speedKts, 145);
  ac.altitudeFt = Math.max(ac.altitudeFt, 250);
}

export function stepSimulation(
  sim: SimState,
  rawDtSec: number,
  hooks?: SimEventHooks
): void {
  if (sim.timeScale === 0 || sim.sessionComplete) return;

  const dtSec = Math.min(rawDtSec * sim.timeScale, 2.0);
  sim.simTimeSec += dtSec;

  if (sim.mode !== 'sandbox' && sim.simTimeSec >= sim.durationSec) {
    sim.sessionComplete = true;
    return;
  }

  const { nodeMap, adj } = getGraph(sim.airport);

  // Automatic traffic spawning (non-sandbox)
  if (sim.mode !== 'sandbox') {
    const activeCount = sim.aircraft.filter((a) => a.phase !== 'AIRBORNE' && a.phase !== 'ON_BLOCKS').length;
    const maxConcurrent = sim.trafficLevel === 'peak' ? 11 : sim.trafficLevel === 'normal' ? 8 : 5;
    const depInterval = sim.trafficLevel === 'peak' ? 68 : sim.trafficLevel === 'normal' ? 95 : 135;
    const arrInterval = sim.trafficLevel === 'peak' ? 75 : sim.trafficLevel === 'normal' ? 105 : 150;

    sim.nextSpawnTimerSec -= dtSec;
    if (sim.nextSpawnTimerSec <= 0 && activeCount < maxConcurrent) {
      const dep = spawnDeparture(sim, Math.random, true);
      if (dep) {
        emitRadio(sim, createPilotInitialCall(sim, dep, 'PUSH_OR_START'), hooks);
      }
      sim.nextSpawnTimerSec = depInterval * (0.85 + Math.random() * 0.3);
    }

    sim.nextArrivalTimerSec -= dtSec;
    if (sim.nextArrivalTimerSec <= 0 && activeCount < maxConcurrent) {
      const arr = spawnArrival(sim, Math.random, 9.2);
      if (arr) {
        emitRadio(sim, createPilotInitialCall(sim, arr, 'FINAL'), hooks);
      }
      sim.nextArrivalTimerSec = arrInterval * (0.85 + Math.random() * 0.3);
    }
  }

  // Update each aircraft
  for (const ac of sim.aircraft) {
    const spec = AIRCRAFT_TYPES[ac.typeIcao] ?? AIRCRAFT_TYPES.B738;
    if (ac.hardBrakingCooldownSec > 0) {
      ac.hardBrakingCooldownSec = Math.max(0, ac.hardBrakingCooldownSec - dtSec);
    }

    switch (ac.phase) {
      case 'PARKED': {
        if (sim.simTimeSec - ac.spawnTimeSec > 18) {
          ac.phase = 'REQUEST_PUSH_OR_START';
          ac.callWaitingSinceSec = sim.simTimeSec;
          emitRadio(sim, createPilotInitialCall(sim, ac, 'PUSH_OR_START'), hooks);
        }
        break;
      }

      case 'PUSHING_BACK': {
        if (ac.manualHold) {
          ac.speedKts = 0;
          break;
        }
        if (ac.pushStartPos && ac.pushEndPos && ac.pushTargetHeadingDeg !== null) {
          const totalDur = 14;
          ac.pushTimerSec += dtSec;
          const t = Math.min(1, ac.pushTimerSec / totalDur);
          const smooth = t * t * (3 - 2 * t);
          ac.x = ac.pushStartPos.x + (ac.pushEndPos.x - ac.pushStartPos.x) * smooth;
          ac.y = ac.pushStartPos.y + (ac.pushEndPos.y - ac.pushStartPos.y) * smooth;
          const diff = angleDiffDeg(ac.headingDeg, ac.pushTargetHeadingDeg);
          ac.headingDeg = (ac.headingDeg + diff * Math.min(1, dtSec * 1.4) + 360) % 360;
          ac.speedKts = t < 1 ? 4 : 0;

          if (t >= 1) {
            const targetId = ac.pushTargetNodeId ?? findNearestNode(sim.airport, ac.x, ac.y).id;
            ac.currentNodeId = targetId;
            ac.pushTargetNodeId = null;
            ac.headingDeg = ac.pushTargetHeadingDeg;
            ac.speedKts = 0;
            if (targetId === ac.standId) {
              ac.phase = 'REQUEST_PUSH_OR_START';
              ac.callWaitingSinceSec = sim.simTimeSec;
            } else {
              ac.phase = 'READY_TO_TAXI';
              ac.callWaitingSinceSec = sim.simTimeSec;
              emitRadio(sim, createPilotInitialCall(sim, ac, 'READY_TAXI'), hooks);
            }
          }
        }
        break;
      }

      case 'STARTING_ENGINES': {
        ac.startTimerSec -= dtSec;
        if (ac.startTimerSec <= 0) {
          ac.phase = 'READY_TO_TAXI';
          ac.callWaitingSinceSec = sim.simTimeSec;
          emitRadio(sim, createPilotInitialCall(sim, ac, 'READY_TAXI'), hooks);
        }
        break;
      }

      case 'TAXIING_OUT':
      case 'TAXIING_IN':
      case 'VACATING':
      case 'LINING_UP': {
        stepGroundMovement(sim, ac, spec.taxiKts, dtSec, nodeMap, adj, hooks);
        break;
      }

      case 'HOLDING_SHORT': {
        ac.speedKts = 0;
        // Check conditional LINE UP BHND trigger
        if (ac.lineUpBehindCallsign) {
          const target = sim.aircraft.find((a) => a.callsign === ac.lineUpBehindCallsign);
          const clearToLineUp =
            !target ||
            target.phase === 'AIRBORNE' ||
            target.phase === 'VACATING' ||
            target.phase === 'TAXIING_IN' ||
            target.phase === 'ON_BLOCKS' ||
            (target.phase === 'TAKEOFF_ROLL' && target.speedKts > 60) ||
            (target.phase === 'LANDING_ROLL' && distM(ac.x, ac.y, target.x, target.y) > 220);
          if (clearToLineUp) {
            ac.lineUpBehindCallsign = null;
            startLineUp(sim, ac, ac.assignedRunway);
          }
        }
        break;
      }

      case 'LINED_UP': {
        ac.speedKts = 0;
        if (ac.lineUpWaitTimerSec < 0 && !ac.manualHold) {
          // Cleared for takeoff already!
          const waitDelay = ac.expedite ? 0.5 : 3.0;
          ac.lineUpWaitTimerSec -= dtSec;
          if (ac.lineUpWaitTimerSec <= -1 - waitDelay) {
            ac.phase = 'TAKEOFF_ROLL';
            hooks?.onRunwaySound?.('takeoff');
            recordDepartureWake(sim, ac);
          }
        }
        break;
      }

      case 'TAKEOFF_ROLL': {
        const rwyInfo = findRunwayEnd(sim.airport, ac.assignedRunway);
        if (!rwyInfo) break;
        const hdg = rwyInfo.end.headingDeg;
        ac.headingDeg = hdg;
        const accel = spec.accelerationMps2 * (ac.expedite ? 1.08 : 1.0);
        const speedMps = ac.speedKts * KTS_TO_MPS + accel * dtSec;
        ac.speedKts = speedMps / KTS_TO_MPS;
        const rad = (hdg * Math.PI) / 180;
        ac.x += Math.sin(rad) * speedMps * dtSec;
        ac.y += Math.cos(rad) * speedMps * dtSec;

        if (ac.speedKts >= spec.approachKts * 1.02) {
          ac.altitudeFt += 28 * dtSec;
          if (ac.altitudeFt >= 2500) {
            ac.phase = 'AIRBORNE';
            gradeCompletedFlight(sim, ac);
          }
        }
        break;
      }

      case 'FINAL_APPROACH': {
        const rwyInfo = findRunwayEnd(sim.airport, ac.assignedRunway);
        if (!rwyInfo) break;
        const ldgThr = getLandingThresholdPos(sim.airport, rwyInfo.end, nodeMap);
        if (!ldgThr) break;

        const targetKts = ac.minSpeed ? spec.minApproachKts : spec.approachKts;
        ac.speedKts += (targetKts - ac.speedKts) * Math.min(1, dtSec * 0.8);
        const mps = ac.speedKts * KTS_TO_MPS;
        const rad = (rwyInfo.end.headingDeg * Math.PI) / 180;
        ac.x += Math.sin(rad) * mps * dtSec;
        ac.y += Math.cos(rad) * mps * dtSec;
        ac.headingDeg = rwyInfo.end.headingDeg;

        // Remaining distance along approach axis to landing threshold (accounting for DTHR)
        const dx = ldgThr.x - ac.x;
        const dy = ldgThr.y - ac.y;
        const alongM = dx * Math.sin(rad) + dy * Math.cos(rad);
        ac.distanceNm = Math.max(0, alongM / 1852);
        ac.altitudeFt = Math.max(0, Math.round(ac.distanceNm * 318));

        // Automatic go-around check at minimums (200 ft ~ 0.63 NM or 50 ft if EXPT LATE)
        const minAlt = ac.expectLateLanding ? 50 : 200;
        if (!ac.clearedToLand && ac.altitudeFt <= minAlt) {
          triggerGoAround(ac);
          emitRadio(sim, createPilotInitialCall(sim, ac, 'GO_AROUND'), hooks);
          break;
        }

        // Touchdown past displaced threshold!
        if (alongM <= 120) {
          ac.phase = 'LANDING_ROLL';
          ac.altitudeFt = 0;
          ac.distanceNm = 0;
          ac.callWaitingSinceSec = null;
          hooks?.onRunwaySound?.('touchdown');
        }
        break;
      }

      case 'LANDING_ROLL': {
        const rwyInfo = findRunwayEnd(sim.airport, ac.assignedRunway);
        if (!rwyInfo) break;
        const decel = spec.decelerationMps2 * (ac.expedite ? 1.25 : 1.0);
        const nextMps = Math.max(18 * KTS_TO_MPS, ac.speedKts * KTS_TO_MPS - decel * dtSec);
        ac.speedKts = nextMps / KTS_TO_MPS;
        const rad = (rwyInfo.end.headingDeg * Math.PI) / 180;
        ac.x += Math.sin(rad) * nextMps * dtSec;
        ac.y += Math.cos(rad) * nextMps * dtSec;
        ac.headingDeg = rwyInfo.end.headingDeg;

        // Pick an exit once slow enough (< 48 kts)
        if (ac.speedKts <= 48) {
          const exitRoute = pickLandingExitRoute(sim, ac, rwyInfo.runway.nodeIds, nodeMap, adj);
          if (exitRoute) {
            ac.route = exitRoute;
            ac.routeCursor = 0;
            ac.phase = 'VACATING';
          }
        }
        break;
      }

      case 'GO_AROUND': {
        const rad = (ac.headingDeg * Math.PI) / 180;
        const mps = 165 * KTS_TO_MPS;
        ac.x += Math.sin(rad) * mps * dtSec;
        ac.y += Math.cos(rad) * mps * dtSec;
        ac.altitudeFt += 35 * dtSec;
        if (ac.altitudeFt >= 2500) {
          ac.phase = 'AIRBORNE';
        }
        break;
      }
    }
  }

  // Cleanup completed aircraft
  sim.aircraft = sim.aircraft.filter((a) => a.phase !== 'AIRBORNE' && a.phase !== 'ON_BLOCKS');

  evaluateSafetyAndRecovery(sim, dtSec);
}

function stepGroundMovement(
  sim: SimState,
  ac: Aircraft,
  defaultTaxiKts: number,
  dtSec: number,
  nodeMap: Map<string, AirportNode>,
  adj: ReturnType<typeof buildAdjacency>,
  hooks?: SimEventHooks
): void {
  if (ac.manualHold || !ac.route || ac.route.nodeIds.length === 0) {
    ac.speedKts = 0;
    return;
  }

  // Check active hold condition at current node
  if (ac.activeHold) {
    if (ac.activeHold.reason === 'give_way') {
      const blocking = sim.aircraft.find((other) => {
        if (other.id === ac.id) return false;
        if (ac.activeHold?.giveWayCallsign && other.callsign !== ac.activeHold.giveWayCallsign) {
          return false;
        }
        return (
          (other.phase === 'TAXIING_OUT' || other.phase === 'TAXIING_IN' || other.phase === 'VACATING') &&
          distM(ac.x, ac.y, other.x, other.y) < 220
        );
      });
      if (!blocking) {
        ac.activeHold = null;
      } else {
        ac.speedKts = 0;
        return;
      }
    } else {
      ac.speedKts = 0;
      return;
    }
  }

  const nextIdx = Math.min(ac.routeCursor + 1, ac.route.nodeIds.length - 1);
  const targetNode = nodeMap.get(ac.route.nodeIds[nextIdx]);
  if (!targetNode) return;

  const d = distM(ac.x, ac.y, targetNode.x, targetNode.y);
  const targetHdg = headingDeg(ac.x, ac.y, targetNode.x, targetNode.y);

  // Check forward traffic separation on ground
  let blockedAhead = false;
  const rad = (targetHdg * Math.PI) / 180;
  for (const other of sim.aircraft) {
    if (other.id === ac.id) continue;
    if (
      other.phase === 'AIRBORNE' ||
      other.phase === 'ON_BLOCKS' ||
      other.phase === 'FINAL_APPROACH' ||
      other.phase === 'PARKED'
    ) {
      continue;
    }
    // Aircraft cleanly parked inside a bay do not block traffic moving along parallel taxilanes
    if (
      (other.phase === 'REQUEST_PUSH_OR_START' ||
        other.phase === 'STARTING_ENGINES' ||
        other.phase === 'READY_TO_TAXI') &&
      other.currentNodeId === other.standId &&
      targetNode.id !== other.standId
    ) {
      continue;
    }
    const sep = distM(ac.x, ac.y, other.x, other.y);
    if (sep < 75) {
      const dot =
        ((other.x - ac.x) * Math.sin(rad) + (other.y - ac.y) * Math.cos(rad)) /
        Math.max(1, sep);
      if (dot > 0.65) {
        blockedAhead = true;
        if (sep < 48 && ac.speedKts > 12 && ac.hardBrakingCooldownSec === 0) {
          ac.hardBrakingCooldownSec = 15;
          ac.emergencyBraking = true;
          addScoreRemark(sim, 'warning', -1.2, `${ac.callsign} gwałtownie hamował przed ${other.callsign}`, ac.callsign);
        }
        break;
      }
    }
  }

  if (blockedAhead) {
    ac.speedKts = Math.max(0, ac.speedKts - 18 * dtSec);
    if (ac.speedKts < 0.5) ac.speedKts = 0;
    return;
  }
  ac.emergencyBraking = false;

  // Determine edge speed
  const curId = ac.route.nodeIds[ac.routeCursor];
  const edge = (adj.get(curId) ?? []).find((e) => e.to === targetNode.id)?.edge;
  const desiredKts = Math.min(defaultTaxiKts, edge?.maxSpeedKts ?? defaultTaxiKts) * (ac.expedite ? 1.2 : 1.0);

  if (ac.speedKts < desiredKts) {
    ac.speedKts = Math.min(desiredKts, ac.speedKts + 8 * dtSec);
  } else {
    ac.speedKts = Math.max(desiredKts, ac.speedKts - 10 * dtSec);
  }

  const hDiff = angleDiffDeg(ac.headingDeg, targetHdg);
  ac.headingDeg = (ac.headingDeg + hDiff * Math.min(1, dtSec * 3.5) + 360) % 360;

  const stepDist = ac.speedKts * KTS_TO_MPS * dtSec;
  if (d <= stepDist + 4) {
    ac.x = targetNode.x;
    ac.y = targetNode.y;
    ac.currentNodeId = targetNode.id;
    ac.routeCursor = nextIdx;

    // Check if there is a scheduled hold at this node
    const holdHere = ac.route.holds.find((h) => h.nodeId === targetNode.id);
    if (holdHere) {
      ac.activeHold = holdHere;
      ac.speedKts = 0;
      return;
    }

    // Reached final node of route?
    if (ac.routeCursor >= ac.route.nodeIds.length - 1) {
      ac.speedKts = 0;
      if (ac.phase === 'TAXIING_OUT') {
        ac.phase = 'HOLDING_SHORT';
        ac.callWaitingSinceSec = sim.simTimeSec;
        emitRadio(sim, createPilotInitialCall(sim, ac, 'HOLDING_SHORT'), hooks);
      } else if (ac.phase === 'LINING_UP') {
        const rwyInfo = findRunwayEnd(sim.airport, ac.assignedRunway);
        if (rwyInfo) ac.headingDeg = rwyInfo.end.headingDeg;
        ac.phase = 'LINED_UP';
      } else if (ac.phase === 'VACATING') {
        ac.phase = 'TAXIING_IN';
        ac.callWaitingSinceSec = sim.simTimeSec;
        emitRadio(sim, createPilotInitialCall(sim, ac, 'VACATING'), hooks);
      } else if (ac.phase === 'TAXIING_IN') {
        const stand = nodeMap.get(ac.standId);
        if (stand?.standInfo) ac.headingDeg = stand.standInfo.headingDeg;
        ac.phase = 'ON_BLOCKS';
        gradeCompletedFlight(sim, ac);
      }
    }
  } else {
    ac.x += Math.sin(rad) * stepDist;
    ac.y += Math.cos(rad) * stepDist;
  }
}

function isNonRunwayNode(n: AirportNode | undefined): boolean {
  return Boolean(n && n.kind !== 'runway_entry' && n.kind !== 'runway_center');
}

function pickLandingExitRoute(
  sim: SimState,
  ac: Aircraft,
  runwayNodeIds: string[],
  nodeMap: Map<string, AirportNode>,
  adj: ReturnType<typeof buildAdjacency>
) {
  const rwyInfo = findRunwayEnd(sim.airport, ac.assignedRunway);
  if (!rwyInfo) return null;
  const rad = (rwyInfo.end.headingDeg * Math.PI) / 180;
  const rwySet = new Set(runwayNodeIds);
  const standNode = nodeMap.get(ac.standId);

  // Pick closest runway node ahead of (or near) aircraft with an exit edge
  let bestNode: AirportNode | null = null;
  let bestExit: ReturnType<typeof buildAdjacency> extends Map<string, (infer U)[]> ? U | null : never = null;
  let bestScore = Infinity;

  for (const nid of runwayNodeIds) {
    const n = nodeMap.get(nid);
    if (!n) continue;
    const nbrs = adj.get(nid) ?? [];
    const exits = nbrs.filter((e) => !rwySet.has(e.to) && isNonRunwayNode(nodeMap.get(e.to)));
    if (exits.length === 0) continue;

    // Match explicit VCTE exit name if given
    if (ac.vacateInstruction?.exitName) {
      const targetExitName = ac.vacateInstruction.exitName;
      const match = exits.find((e) => matchesTaxiwayToken(e.edge.name, targetExitName));
      if (match) {
        const hs = nodeMap.get(match.to);
        const afterHs = hs
          ? (adj.get(hs.id) ?? []).find((x) => !rwySet.has(x.to) && isNonRunwayNode(nodeMap.get(x.to)))
          : undefined;
        return {
          nodeIds: afterHs ? [nid, match.to, afterHs.to] : [nid, match.to],
          edgeNames: afterHs ? [match.edge.name, afterHs.edge.name] : [match.edge.name],
          complete: true,
          holds: [],
          allowedCrossings: [rwyInfo.runway.id],
        };
      }
    }

    const along = (n.x - ac.x) * Math.sin(rad) + (n.y - ac.y) * Math.cos(rad);
    for (const ex of exits) {
      const exitTarget = nodeMap.get(ex.to);
      let score = along >= -80 ? Math.abs(along) : Math.abs(along) + 2000;
      if (ex.edge.rapidExitFor && ex.edge.rapidExitFor === rwyInfo.end.designator) {
        score -= 180;
      }
      if (standNode && exitTarget) {
        const dCur = distM(n.x, n.y, standNode.x, standNode.y);
        const dAfter = distM(exitTarget.x, exitTarget.y, standNode.x, standNode.y);
        if (dAfter < dCur) score -= 120;
      }
      if (score < bestScore) {
        bestScore = score;
        bestNode = n;
        bestExit = ex;
      }
    }
  }

  if (!bestNode || !bestExit) return null;
  const afterHs = (adj.get(bestExit.to) ?? []).find(
    (x) => !rwySet.has(x.to) && isNonRunwayNode(nodeMap.get(x.to))
  );
  return {
    nodeIds: afterHs ? [bestNode.id, bestExit.to, afterHs.to] : [bestNode.id, bestExit.to],
    edgeNames: afterHs ? [bestExit.edge.name, afterHs.edge.name] : [bestExit.edge.name],
    complete: true,
    holds: [],
    allowedCrossings: [rwyInfo.runway.id],
  };
}
