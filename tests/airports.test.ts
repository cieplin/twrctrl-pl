import { describe, expect, it } from 'vitest';
import { AIRPORT_LIST } from '../src/data/airports/index.ts';
import { buildAdjacency } from '../src/sim/pathfinder.ts';

describe('Polish Airports Graph Integrity (EPWA, EPKK, EPGD)', () => {
  it('all edge endpoints exist as valid nodes', () => {
    for (const ap of AIRPORT_LIST) {
      const ids = new Set(ap.nodes.map((n) => n.id));
      for (const edge of ap.edges) {
        expect(ids.has(edge.from), `${ap.icao} missing edge.from ${edge.from}`).toBe(true);
        expect(ids.has(edge.to), `${ap.icao} missing edge.to ${edge.to}`).toBe(true);
      }
      for (const rwy of ap.runways) {
        for (const nid of rwy.nodeIds) {
          expect(ids.has(nid), `${ap.icao} missing runway node ${nid}`).toBe(true);
        }
        for (const end of rwy.ends) {
          expect(ids.has(end.thresholdNodeId), `${ap.icao} missing threshold ${end.thresholdNodeId}`).toBe(true);
        }
      }
    }
  });

  it('every stand can reach every runway threshold hold-short when crossings are allowed', () => {
    for (const ap of AIRPORT_LIST) {
      const adj = buildAdjacency(ap);
      const stands = ap.nodes.filter((n) => n.kind === 'stand');
      const holdShorts = ap.nodes.filter((n) => n.kind === 'hold_short');
      expect(stands.length).toBeGreaterThanOrEqual(6);
      expect(holdShorts.length).toBeGreaterThanOrEqual(4);

      for (const stand of stands) {
        // BFS over entire taxiway/runway graph
        const visited = new Set<string>([stand.id]);
        const q = [stand.id];
        while (q.length > 0) {
          const cur = q.shift()!;
          for (const nbr of adj.get(cur) ?? []) {
            if (!visited.has(nbr.to)) {
              visited.add(nbr.to);
              q.push(nbr.to);
            }
          }
        }
        for (const hs of holdShorts) {
          expect(visited.has(hs.id), `${ap.icao}: ${stand.id} cannot reach ${hs.id}`).toBe(true);
        }
      }
    }
  });

  it('every entry onto a runway node passes through a hold_short guard node', () => {
    for (const ap of AIRPORT_LIST) {
      const nodeMap = new Map(ap.nodes.map((n) => [n.id, n]));
      for (const edge of ap.edges) {
        if (edge.type === 'runway') continue;
        const a = nodeMap.get(edge.from)!;
        const b = nodeMap.get(edge.to)!;
        const aIsRwy = a.kind === 'runway_center' || a.kind === 'runway_entry';
        const bIsRwy = b.kind === 'runway_center' || b.kind === 'runway_entry';
        if (aIsRwy && !bIsRwy) {
          expect(b.kind, `${ap.icao} ${edge.id} needs hold_short`).toBe('hold_short');
          expect(b.runwayGuard).toBeTruthy();
        }
        if (bIsRwy && !aIsRwy) {
          expect(a.kind, `${ap.icao} ${edge.id} needs hold_short`).toBe('hold_short');
          expect(a.runwayGuard).toBeTruthy();
        }
      }
    }
  });
});
