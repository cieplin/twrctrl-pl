import { describe, expect, it } from 'vitest';
import { AIRPORT_LIST, getAirport } from '../src/data/airports/index.ts';
import { distM } from '../src/data/airports/types.ts';
import { buildAdjacency } from '../src/sim/pathfinder.ts';

describe('Polish Airports Graph Integrity & AIP Geodesy (EPWA, EPGD, EPKK)', () => {
  it('contains realistic AIP stand counts and unique IDs / stand labels', () => {
    const epwa = getAirport('EPWA');
    const epgd = getAirport('EPGD');
    const epkk = getAirport('EPKK');

    expect(epwa.nodes.filter((n) => n.kind === 'stand').length).toBeGreaterThanOrEqual(75);
    expect(epgd.nodes.filter((n) => n.kind === 'stand').length).toBeGreaterThanOrEqual(32);
    expect(epkk.nodes.filter((n) => n.kind === 'stand').length).toBeGreaterThanOrEqual(32);

    for (const ap of AIRPORT_LIST) {
      const nodeIds = new Set<string>();
      const standLabels = new Set<string>();
      for (const n of ap.nodes) {
        expect(nodeIds.has(n.id), `${ap.icao} duplicate node id ${n.id}`).toBe(false);
        nodeIds.add(n.id);
        if (n.kind === 'stand' && n.standInfo) {
          const lbl = n.standInfo.label.toUpperCase();
          expect(standLabels.has(lbl), `${ap.icao} duplicate stand label ${lbl}`).toBe(false);
          standLabels.add(lbl);
        }
      }
    }
  });

  it('maintains non-overlapping physical spacing (>= 18m) between stands and valid lane links', () => {
    for (const ap of AIRPORT_LIST) {
      const adj = buildAdjacency(ap);
      const nodeMap = new Map(ap.nodes.map((n) => [n.id, n]));
      const stands = ap.nodes.filter((n) => n.kind === 'stand');

      for (let i = 0; i < stands.length; i++) {
        const s1 = stands[i];
        const nbrs = adj.get(s1.id) ?? [];
        const hasLane = nbrs.some((nbr) => nodeMap.get(nbr.to)?.kind !== 'stand');
        expect(hasLane, `${ap.icao} ${s1.id} missing non-stand lane connection`).toBe(true);

        for (let j = i + 1; j < stands.length; j++) {
          const s2 = stands[j];
          const sep = distM(s1.x, s1.y, s2.x, s2.y);
          expect(
            sep,
            `${ap.icao} stands ${s1.id} and ${s2.id} too close (${sep.toFixed(1)}m)`
          ).toBeGreaterThanOrEqual(18);
        }
      }
    }
  });

  it('projects runway lengths accurately from WGS-84 AIP Polska coordinates', () => {
    const epwa = getAirport('EPWA');
    const waNodes = new Map(epwa.nodes.map((n) => [n.id, n]));
    const wa11 = waNodes.get('RWY11_THR')!;
    const wa29 = waNodes.get('RWY29_THR')!;
    const wa15 = waNodes.get('RWY15_THR')!;
    const wa33 = waNodes.get('RWY33_THR')!;
    expect(Math.abs(distM(wa11.x, wa11.y, wa29.x, wa29.y) - 2800)).toBeLessThanOrEqual(15);
    expect(Math.abs(distM(wa15.x, wa15.y, wa33.x, wa33.y) - 3690)).toBeLessThanOrEqual(15);

    const epkk = getAirport('EPKK');
    const kkNodes = new Map(epkk.nodes.map((n) => [n.id, n]));
    const kk07 = kkNodes.get('RWY07_THR')!;
    const kk25 = kkNodes.get('RWY25_THR')!;
    expect(Math.abs(distM(kk07.x, kk07.y, kk25.x, kk25.y) - 2550)).toBeLessThanOrEqual(15);
  });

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
      expect(holdShorts.length).toBeGreaterThanOrEqual(4);

      for (const stand of stands) {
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
