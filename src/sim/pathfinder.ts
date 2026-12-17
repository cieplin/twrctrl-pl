import {
  distM,
  findRunwayEnd,
  type AirportConfig,
  type AirportEdge,
  type AirportNode,
} from '../data/airports/types.ts';
import type { RouteHold, TaxiRoute } from './types.ts';

export interface RouteOptions {
  vias?: string[];
  holdModifiers?: {
    target: string;
    kind: 'hold' | 'give_way';
    stayOff: boolean;
    giveWayCallsign?: string;
  }[];
  allowedCrossings?: string[]; // runway ids e.g. '11/29' or designators e.g. '29'
  backtrackRunwayEnd?: string;
  allowRunwayEntryFor?: string; // runway designator when lining up / taking off
  requiredTakeoffRunM?: number;
  lateDeparture?: boolean;
}

interface AdjacencyItem {
  to: string;
  edge: AirportEdge;
  lengthM: number;
}

interface CachedGraph {
  adj: Map<string, AdjacencyItem[]>;
  nodeMap: Map<string, AirportNode>;
}

const graphCache = new WeakMap<AirportConfig, CachedGraph>();

export function getGraph(airport: AirportConfig): CachedGraph {
  const cached = graphCache.get(airport);
  if (cached) return cached;

  const nodeMap = new Map<string, AirportNode>(airport.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, AdjacencyItem[]>();
  for (const n of airport.nodes) {
    adj.set(n.id, []);
  }
  for (const edge of airport.edges) {
    const a = nodeMap.get(edge.from);
    const b = nodeMap.get(edge.to);
    if (!a || !b) continue;
    const len = distM(a.x, a.y, b.x, b.y);
    adj.get(edge.from)?.push({ to: edge.to, edge, lengthM: len });
    if (edge.bidirectional) {
      adj.get(edge.to)?.push({ to: edge.from, edge, lengthM: len });
    }
  }
  const entry = { adj, nodeMap };
  graphCache.set(airport, entry);
  return entry;
}

export function buildAdjacency(airport: AirportConfig): Map<string, AdjacencyItem[]> {
  return getGraph(airport).adj;
}

export function findNearestNode(airport: AirportConfig, x: number, y: number): AirportNode {
  let best = airport.nodes[0];
  let bestD = Infinity;
  for (const n of airport.nodes) {
    const d = distM(x, y, n.x, n.y);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

function normalizeRunwayCrossings(airport: AirportConfig, tokens: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of tokens) {
    const found = findRunwayEnd(airport, t);
    if (found) {
      set.add(found.runway.id);
    } else {
      for (const r of airport.runways) {
        if (r.id === t) set.add(r.id);
      }
    }
  }
  return set;
}

export function matchesTaxiwayToken(edgeOrLabel: string, token: string): boolean {
  const v = token.trim().toUpperCase();
  const e = edgeOrLabel.trim().toUpperCase();
  if (!v || !e) return false;
  if (e === v) return true;
  if (/^[A-Z]+$/.test(v) && e.startsWith(v)) {
    const rest = e.slice(v.length);
    return /^\d/.test(rest);
  }
  return false;
}

function edgeMatchesVia(edge: AirportEdge, toNode: AirportNode, viaName: string): boolean {
  if (matchesTaxiwayToken(edge.name, viaName)) return true;
  if (toNode.label && matchesTaxiwayToken(toNode.label, viaName)) return true;
  return false;
}

function getRunwayRemainingTora(
  airport: AirportConfig,
  entryNodeId: string,
  runwayEndDesignator: string
): { availableM: number; isFullLength: boolean } {
  const found = findRunwayEnd(airport, runwayEndDesignator);
  if (!found) return { availableM: 0, isFullLength: false };
  const { runway, end } = found;
  if (entryNodeId === end.thresholdNodeId) {
    return { availableM: end.toraM, isFullLength: true };
  }
  const otherEnd = runway.ends.find((e) => e.designator !== end.designator);
  if (!otherEnd) return { availableM: end.toraM, isFullLength: false };
  const { nodeMap } = getGraph(airport);
  const entryNode = nodeMap.get(entryNodeId);
  const farNode = nodeMap.get(otherEnd.thresholdNodeId);
  if (!entryNode || !farNode) return { availableM: end.toraM, isFullLength: false };
  return {
    availableM: Math.round(distM(entryNode.x, entryNode.y, farNode.x, farNode.y)),
    isFullLength: false,
  };
}

export function computeTaxiRoute(
  airport: AirportConfig,
  startNodeId: string,
  target:
    | { kind: 'runway_hold'; designator: string }
    | { kind: 'stand'; nodeId: string },
  options: RouteOptions = {}
): TaxiRoute {
  const { nodeMap, adj } = getGraph(airport);
  const vias = (options.vias ?? []).map((v) => v.toUpperCase());
  const allowedCrossings = normalizeRunwayCrossings(airport, options.allowedCrossings ?? []);
  let backtrackRunwayId: string | undefined;
  if (options.backtrackRunwayEnd) {
    const b = findRunwayEnd(airport, options.backtrackRunwayEnd);
    if (b) {
      backtrackRunwayId = b.runway.id;
      allowedCrossings.add(b.runway.id);
    }
  }
  const runwayEntryAllowedId = options.allowRunwayEntryFor
    ? findRunwayEnd(airport, options.allowRunwayEntryFor)?.runway.id
    : undefined;

  // Determine valid goal node IDs
  const goalNodeIds = new Set<string>();
  let preferredGoalId: string | null = null;
  let targetRunwayEnd: string | undefined;
  let targetStandId: string | undefined;

  if (target.kind === 'stand') {
    goalNodeIds.add(target.nodeId);
    preferredGoalId = target.nodeId;
    targetStandId = target.nodeId;
  } else {
    targetRunwayEnd = target.designator.toUpperCase();
    const rwyInfo = findRunwayEnd(airport, targetRunwayEnd);
    if (!rwyInfo) {
      return {
        nodeIds: [startNodeId],
        edgeNames: [],
        complete: false,
        holds: [],
        allowedCrossings: Array.from(allowedCrossings),
        targetRunwayEnd,
      };
    }
    const { runway, end } = rwyInfo;
    const rwyNodeSet = new Set(runway.nodeIds);
    // Find all hold_short nodes guarding this runway
    for (const n of airport.nodes) {
      if (n.kind === 'hold_short' && n.runwayGuard === runway.id) {
        // Must have an edge connecting into this runway
        const nbrs = adj.get(n.id) ?? [];
        const rwyEntryNeighbor = nbrs.find((it) => rwyNodeSet.has(it.to));
        if (rwyEntryNeighbor) {
          goalNodeIds.add(n.id);
          if (rwyEntryNeighbor.to === end.thresholdNodeId) {
            preferredGoalId = n.id;
          }
        }
      }
    }
    // If no vias provided, lock strictly to preferred full-length threshold hold_short
    if (vias.length === 0 && preferredGoalId) {
      goalNodeIds.clear();
      goalNodeIds.add(preferredGoalId);
    }
  }

  if (goalNodeIds.size === 0) {
    return {
      nodeIds: [startNodeId],
      edgeNames: [],
      complete: false,
      holds: [],
      allowedCrossings: Array.from(allowedCrossings),
      targetRunwayEnd,
      targetStandId,
    };
  }

  const goalNodes = Array.from(goalNodeIds)
    .map((id) => nodeMap.get(id))
    .filter((n): n is AirportNode => Boolean(n));

  const heuristic = (nodeId: string, viaIdx: number): number => {
    const n = nodeMap.get(nodeId);
    if (!n) return 0;
    let minD = Infinity;
    for (const g of goalNodes) {
      const d = distM(n.x, n.y, g.x, g.y);
      if (d < minD) minD = d;
    }
    return minD + (vias.length - viaIdx) * 180;
  };

  interface SearchState {
    key: string;
    nodeId: string;
    viaIdx: number;
    gCost: number;
    fCost: number;
    parentKey: string | null;
    viaEdge: AirportEdge | null;
    blockedByRunway?: string;
  }

  const runSearch = (ignoreCrossingGuard: boolean) => {
    const states = new Map<string, SearchState>();
    const open: SearchState[] = [];
    const closed = new Set<string>();

    const startKey = `${startNodeId}|0`;
    const startState: SearchState = {
      key: startKey,
      nodeId: startNodeId,
      viaIdx: 0,
      gCost: 0,
      fCost: heuristic(startNodeId, 0),
      parentKey: null,
      viaEdge: null,
    };
    states.set(startKey, startState);
    open.push(startState);

    let bestGoal: SearchState | null = null;

    while (open.length > 0) {
      open.sort((a, b) => a.fCost - b.fCost);
      const curr = open.shift()!;
      if (closed.has(curr.key)) continue;
      closed.add(curr.key);

      if (goalNodeIds.has(curr.nodeId) && curr.viaIdx === vias.length) {
        bestGoal = curr;
        break;
      }

      const currNode = nodeMap.get(curr.nodeId)!;
      const neighbors = adj.get(curr.nodeId) ?? [];

      for (const { to, edge, lengthM } of neighbors) {
        const toNode = nodeMap.get(to);
        if (!toNode) continue;

        // Prevent leaving runway / entering runway illegally unless allowed
        const isCrossingIntoRunway =
          currNode.kind === 'hold_short' &&
          Boolean(currNode.runwayGuard) &&
          (toNode.kind === 'runway_center' || toNode.kind === 'runway_entry');

        if (isCrossingIntoRunway && currNode.runwayGuard) {
          const guard = currNode.runwayGuard;
          const permitted =
            ignoreCrossingGuard ||
            allowedCrossings.has(guard) ||
            runwayEntryAllowedId === guard;
          if (!permitted) {
            continue;
          }
        }

        // Prevent travelling along runway centerline edges unless backtracking that runway
        if (edge.type === 'runway') {
          const rwyAllowed = ignoreCrossingGuard || backtrackRunwayId === edge.name;
          if (!rwyAllowed) {
            continue;
          }
        }

        // Determine if this edge advances viaIdx
        let nextViaIdx = curr.viaIdx;
        let stepCost = lengthM;
        if (edge.type === 'runway') {
          stepCost *= 1.15;
        }

        if (curr.viaIdx < vias.length && edgeMatchesVia(edge, toNode, vias[curr.viaIdx])) {
          nextViaIdx = curr.viaIdx + 1;
          stepCost *= 0.85;
        } else if (curr.viaIdx > 0 && edgeMatchesVia(edge, toNode, vias[curr.viaIdx - 1])) {
          stepCost *= 0.98;
        } else if (vias.length > 0 && curr.viaIdx < vias.length) {
          // Slight penalty for off-via wandering so A* reaches the named taxiway quickly
          stepCost *= 1.45;
        }

        // Avoid passing through other stands
        if (
          toNode.kind === 'stand' &&
          toNode.id !== startNodeId &&
          !goalNodeIds.has(toNode.id)
        ) {
          continue;
        }

        const nextKey = `${to}|${nextViaIdx}`;
        if (closed.has(nextKey)) continue;

        const gCost = curr.gCost + stepCost;
        const existing = states.get(nextKey);
        if (!existing || gCost < existing.gCost) {
          const nextState: SearchState = {
            key: nextKey,
            nodeId: to,
            viaIdx: nextViaIdx,
            gCost,
            fCost: gCost + heuristic(to, nextViaIdx),
            parentKey: curr.key,
            viaEdge: edge,
          };
          states.set(nextKey, nextState);
          open.push(nextState);
        }
      }
    }

    if (!bestGoal) return null;

    const nodeIds: string[] = [];
    const edgeNames: string[] = [];
    let p: SearchState | null = bestGoal;
    while (p) {
      nodeIds.unshift(p.nodeId);
      if (p.viaEdge) {
        edgeNames.unshift(p.viaEdge.name);
      }
      p = p.parentKey ? states.get(p.parentKey) ?? null : null;
    }
    return { nodeIds, edgeNames };
  };

  // First try respecting runway crossing guards
  const validPath = runSearch(false);

  if (!validPath) {
    // Try ignoring crossing guard to see WHERE the route gets blocked and whether it's an incomplete preview
    const previewPath = runSearch(true);
    if (!previewPath) {
      return {
        nodeIds: [startNodeId],
        edgeNames: [],
        complete: false,
        holds: [],
        allowedCrossings: Array.from(allowedCrossings),
        targetRunwayEnd,
        targetStandId,
      };
    }

    // Truncate at first unpermitted hold_short
    let blockedAtIdx = -1;
    let blockedByRunway: string | undefined;
    for (let i = 0; i < previewPath.nodeIds.length - 1; i++) {
      const u = nodeMap.get(previewPath.nodeIds[i]);
      const v = nodeMap.get(previewPath.nodeIds[i + 1]);
      if (
        u?.kind === 'hold_short' &&
        u.runwayGuard &&
        (v?.kind === 'runway_center' || v?.kind === 'runway_entry') &&
        !allowedCrossings.has(u.runwayGuard)
      ) {
        blockedAtIdx = i;
        blockedByRunway = u.runwayGuard;
        break;
      }
    }

    const truncatedNodes =
      blockedAtIdx >= 0
        ? previewPath.nodeIds.slice(0, blockedAtIdx + 1)
        : previewPath.nodeIds;
    const truncatedEdges =
      blockedAtIdx >= 0
        ? previewPath.edgeNames.slice(0, blockedAtIdx)
        : previewPath.edgeNames;

    // Check if the user explicitly asked to hold short of that runway (e.g. -29 or -11)
    const explicitRunwayHold = options.holdModifiers?.some((m) => {
      const found = findRunwayEnd(airport, m.target);
      return found?.runway.id === blockedByRunway;
    });

    const holds = extractRouteHolds(airport, truncatedNodes, truncatedEdges, options.holdModifiers);
    if (blockedAtIdx >= 0 && blockedByRunway && explicitRunwayHold) {
      holds.push({
        nodeId: truncatedNodes[truncatedNodes.length - 1],
        reason: 'hold_short_rwy',
        taxiwayOrRunway: blockedByRunway,
      });
    }

    return {
      nodeIds: truncatedNodes,
      edgeNames: truncatedEdges,
      complete: Boolean(explicitRunwayHold),
      holds,
      allowedCrossings: Array.from(allowedCrossings),
      backtrackRunway: backtrackRunwayId,
      blockedByRunway: explicitRunwayHold ? undefined : blockedByRunway,
      targetRunwayEnd,
      targetStandId,
    };
  }

  // Valid complete path found!
  const holds = extractRouteHolds(
    airport,
    validPath.nodeIds,
    validPath.edgeNames,
    options.holdModifiers
  );

  // Check intersection takeoff distance if departing from a runway hold_short
  let insufficientRunway: TaxiRoute['insufficientRunway'];
  if (target.kind === 'runway_hold' && options.requiredTakeoffRunM) {
    const goalHoldId = validPath.nodeIds[validPath.nodeIds.length - 1];
    const rwyInfo = findRunwayEnd(airport, target.designator);
    if (rwyInfo) {
      const rwyNodeSet = new Set(rwyInfo.runway.nodeIds);
      const entryNbr = (adj.get(goalHoldId) ?? []).find((n) => rwyNodeSet.has(n.to));
      if (entryNbr) {
        const { availableM, isFullLength } = getRunwayRemainingTora(
          airport,
          entryNbr.to,
          target.designator
        );
        const factor = isFullLength ? 1.0 : options.lateDeparture ? 1.2 : 1.45;
        const requiredM = Math.round(options.requiredTakeoffRunM * factor);
        if (availableM < requiredM) {
          insufficientRunway = {
            runwayEnd: target.designator.toUpperCase(),
            availableM,
            requiredM,
          };
        }
      }
    }
  }

  return {
    nodeIds: validPath.nodeIds,
    edgeNames: validPath.edgeNames,
    complete: !insufficientRunway,
    holds,
    allowedCrossings: Array.from(allowedCrossings),
    backtrackRunway: backtrackRunwayId,
    insufficientRunway,
    targetRunwayEnd,
    targetStandId,
  };
}

export function extractRouteHolds(
  airport: AirportConfig,
  nodeIds: string[],
  edgeNames: string[],
  holdModifiers: RouteOptions['holdModifiers'] = []
): RouteHold[] {
  if (!holdModifiers || holdModifiers.length === 0) return [];
  const { nodeMap } = getGraph(airport);
  const holds: RouteHold[] = [];

  for (const mod of holdModifiers) {
    const targetUpper = mod.target.toUpperCase();
    const rwyMatch = findRunwayEnd(airport, targetUpper);

    if (rwyMatch) {
      // Hold short at first hold_short guarding that runway
      for (const nid of nodeIds) {
        const n = nodeMap.get(nid);
        if (n?.kind === 'hold_short' && n.runwayGuard === rwyMatch.runway.id) {
          holds.push({
            nodeId: nid,
            reason: 'hold_short_rwy',
            taxiwayOrRunway: rwyMatch.runway.id,
          });
          break;
        }
      }
    } else {
      // Hold short or give way before entering an edge named targetUpper (supports taxiway families & -- prefix)
      for (let i = 0; i < edgeNames.length; i++) {
        const eName = edgeNames[i].toUpperCase();
        const match = mod.stayOff
          ? matchesTaxiwayToken(eName, targetUpper) || eName.startsWith(targetUpper)
          : matchesTaxiwayToken(eName, targetUpper);
        if (match) {
          holds.push({
            nodeId: nodeIds[i],
            reason: mod.kind === 'give_way' ? 'give_way' : 'hold_short_twy',
            taxiwayOrRunway: targetUpper,
            giveWayCallsign: mod.giveWayCallsign,
            stayOff: mod.stayOff,
          });
          break;
        }
      }
    }
  }
  return holds;
}
