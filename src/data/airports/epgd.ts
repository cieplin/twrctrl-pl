import {
  createProjector,
  dmsToDeg,
  lerp2D,
  projectPointOntoSegment,
} from './geo.ts';
import type { AircraftSizeClass, AirportConfig, AirportEdge, AirportNode } from './types.ts';

// Official AIP Polska (AD 2 EPGD 4-1, AIRAC 10-25 / 12-26) ARP: 54°22'39" N, 018°27'58" E
const toEnu = createProjector(dmsToDeg(54, 22, 39, 'N'), dmsToDeg(18, 27, 58, 'E'));

// Runway 11/29 (2800 x 45 m, 114° / 294° GEO, ARP is on centerline 1000m from THR 11, 1800m from THR 29)
const HDG_11 = 114;
const HDG_29 = 294;

const _rad = (HDG_11 * Math.PI) / 180;
const _ux = Math.sin(_rad);
const _uy = Math.cos(_rad);
const _nx = -_uy; // 024° NNE perpendicular to RWY
const _ny = _ux;

function un(u: number, n: number): [number, number] {
  // u measured from ARP (-1000 = THR 11, +1800 = THR 29)
  return [
    Math.round((_ux * u + _nx * n) * 10) / 10,
    Math.round((_uy * u + _ny * n) * 10) / 10,
  ];
}

const nodes: AirportNode[] = [];
const edges: AirportEdge[] = [];
let edgeSeq = 1;

function addNode(n: AirportNode): AirportNode {
  nodes.push(n);
  return n;
}

function addEdge(
  from: string,
  to: string,
  type: AirportEdge['type'],
  name: string,
  maxSpeedKts: number,
  options: { rapidExitFor?: string; widthM?: number } = {}
): void {
  edges.push({
    id: `gd_${edgeSeq++}_${from}_${to}`,
    from,
    to,
    type,
    name,
    maxSpeedKts,
    bidirectional: true,
    rapidExitFor: options.rapidExitFor,
    widthM: options.widthM ?? (type === 'taxiway' ? 23 : type === 'apron' ? 16 : undefined),
  });
}

// === RUNWAY 11/29 CENTERLINE (2800 x 45 m) ===
const rwyChain: [string, number, string?, string?][] = [
  ['RWY11_THR', -1000, '11', '11'],
  ['RWY_A7', -740, 'A7'],
  ['RWY_E', -440, 'E'],
  ['RWY_A6', -210, 'A6'],
  ['RWY_D', -40, 'D'],
  ['RWY_A5', 220, 'A5'],
  ['RWY_C', 470, 'C'],
  ['RWY_A4', 880, 'A4'],
  ['RWY_B', 1320, 'B'],
  ['RWY29_THR', 1800, '29', '29'],
];

for (const [id, u, label, runwayEnd] of rwyChain) {
  const pt = un(u, 0);
  addNode({ id, x: pt[0], y: pt[1], kind: 'runway_entry', label, runwayEnd });
}
for (let i = 0; i < rwyChain.length - 1; i++) {
  addEdge(rwyChain[i][0], rwyChain[i + 1][0], 'runway', '11/29', 130);
}

// === PARALLEL TAXIWAY A (n = 180 m NNE of RWY) & RUNWAY CONNECTORS (G, A7, E, A6, D, A5, C, A4, B, A1) ===
const twyANodes: [string, number, string, string, string, string?][] = [
  // [aNodeId, u, twyLabel, hsId, rwyNodeId, rapidExitFor]
  ['A_G', -980, 'G', 'HS_11_G', 'RWY11_THR'],
  ['A_7', -660, 'A7', 'HS_11_A7', 'RWY_A7', '29'],
  ['A_E', -440, 'E', 'HS_11_E', 'RWY_E'],
  ['A_6', -210, 'A6', 'HS_11_A6', 'RWY_A6'],
  ['A_D', -40, 'D', 'HS_11_D', 'RWY_D'],
  ['A_5', 220, 'A5', 'HS_11_A5', 'RWY_A5'],
  ['A_C', 470, 'C', 'HS_29_C', 'RWY_C'],
  ['A_4', 880, 'A4', 'HS_29_A4', 'RWY_A4', '11'],
  ['A_B', 1320, 'B', 'HS_29_B', 'RWY_B'],
  ['A_1', 1785, 'A1', 'HS_29_A1', 'RWY29_THR'],
];

for (const [aId, u, twyLabel, hsId, rwyId, rapid] of twyANodes) {
  const aPt = un(u, 180);
  const hsPt = un((u + rwyChain.find((r) => r[0] === rwyId)![1]) / 2, 74);
  addNode({ id: aId, x: aPt[0], y: aPt[1], kind: 'intersection', label: 'A' });
  addNode({ id: hsId, x: hsPt[0], y: hsPt[1], kind: 'hold_short', runwayGuard: '11/29', label: twyLabel });
  addEdge(aId, hsId, 'taxiway', twyLabel, 22);
  addEdge(hsId, rwyId, 'taxiway', twyLabel, rapid ? 34 : 18, { rapidExitFor: rapid });
}
for (let i = 0; i < twyANodes.length - 1; i++) {
  addEdge(twyANodes[i][0], twyANodes[i + 1][0], 'taxiway', 'A', 25);
}

// === APRON TAXILANES: N (west into Apron 3), L (Apron 3), H (Apron 2/3 link), M (Apron 1/2), R (east connector) ===
const nTop = addNode({ id: 'L_N', x: un(-495, 330)[0], y: un(-495, 330)[1], kind: 'intersection', label: 'L' });
const lMid = addNode({ id: 'L_H', x: un(-95, 330)[0], y: un(-95, 330)[1], kind: 'intersection', label: 'L' });
const mW = addNode({ id: 'M_W', x: un(-90, 275)[0], y: un(-90, 275)[1], kind: 'intersection', label: 'M' });
const mBend = addNode({ id: 'M_BEND', x: un(125, 278)[0], y: un(125, 278)[1], kind: 'intersection', label: 'M' });
const mMainS = addNode({ id: 'M_1W', x: un(155, 344)[0], y: un(155, 344)[1], kind: 'intersection', label: 'M' });
const mMainE = addNode({ id: 'M_1E', x: un(455, 344)[0], y: un(455, 344)[1], kind: 'intersection', label: 'M' });

addEdge('A_E', nTop.id, 'taxiway', 'N', 20);
addEdge('A_D', lMid.id, 'taxiway', 'H', 20);
addEdge(lMid.id, mW.id, 'taxiway', 'H', 18);
addEdge(mBend.id, 'A_5', 'taxiway', 'R', 20);
addEdge(mMainE.id, 'A_C', 'taxiway', 'R', 20);
addEdge(mW.id, mBend.id, 'apron', 'M', 14);
addEdge(mBend.id, mMainS.id, 'apron', 'M', 14);

interface PendingStand {
  id: string;
  kind: 'GATE' | 'STAND';
  number: string;
  pos: [number, number];
  headingDeg: number;
  pushbackRequired: boolean;
  pushbackFacings?: string[];
  maxClass: AircraftSizeClass;
  laneName: string;
  laneStart: string;
  laneEnd: string;
  apronName: string;
  hasJetway?: boolean;
}

const pending: PendingStand[] = [];

// APRON 3 — Terminal T2 Gates 20..28 (nose 024° into Terminal T2, push onto L)
const gates2028: [string, string, string, AircraftSizeClass, boolean][] = [
  ['20', `54°22'52.09"N`, `018°28'00.59"E`, 'D', true],
  ['21', `54°22'52.61"N`, `018°27'58.48"E`, 'C', true],
  ['22', `54°22'53.13"N`, `018°27'56.37"E`, 'C', false],
  ['23', `54°22'53.65"N`, `018°27'54.27"E`, 'C', false],
  ['24', `54°22'54.17"N`, `018°27'52.16"E`, 'C', false],
  ['25', `54°22'54.74"N`, `018°27'49.87"E`, 'C', false],
  ['26', `54°22'55.31"N`, `018°27'47.57"E`, 'C', false],
  ['27', `54°22'55.87"N`, `018°27'45.28"E`, 'C', false],
  ['28', `54°22'56.44"N`, `018°27'42.98"E`, 'C', false],
];
for (const [num, lat, lon, cls, jet] of gates2028) {
  pending.push({
    id: `GATE_${num}`,
    kind: 'GATE',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_11 + 270) % 360, // 024°
    pushbackRequired: true,
    pushbackFacings: ['E', 'W', 'SE'],
    maxClass: cls,
    laneName: 'L',
    laneStart: 'L_N',
    laneEnd: 'L_H',
    apronName: 'APRON 3',
    hasJetway: jet,
  });
}

// APRON 3 — Outer Row START Stands 40..45 (self-maneuvering, connected to L)
const stands4045: [string, string, string][] = [
  ['40', `54°22'49.68"N`, `018°27'55.12"E`],
  ['41', `54°22'50.37"N`, `018°27'52.33"E`],
  ['42', `54°22'50.93"N`, `018°27'50.04"E`],
  ['43', `54°22'51.63"N`, `018°27'47.23"E`],
  ['44', `54°22'52.20"N`, `018°27'44.94"E`],
  ['45', `54°22'52.88"N`, `018°27'42.09"E`],
];
for (const [num, lat, lon] of stands4045) {
  pending.push({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_11 + 90) % 360, // 204° SSW
    pushbackRequired: false,
    maxClass: 'C',
    laneName: 'L',
    laneStart: 'L_N',
    laneEnd: 'L_H',
    apronName: 'APRON 3',
  });
}

// APRON 2 — GATE 8..11 (pushback onto M west leg)
const gates811: [string, string, string, AircraftSizeClass][] = [
  ['8', `54°22'48.13"N`, `018°28'09.35"E`, 'E'],
  ['9', `54°22'48.70"N`, `018°28'07.05"E`, 'C'],
  ['10', `54°22'49.26"N`, `018°28'04.77"E`, 'E'],
  ['11', `54°22'49.83"N`, `018°28'02.48"E`, 'C'],
];
for (const [num, lat, lon, cls] of gates811) {
  pending.push({
    id: `GATE_${num}`,
    kind: 'GATE',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_11 + 270) % 360,
    pushbackRequired: true,
    pushbackFacings: ['E', 'W', 'SE'],
    maxClass: cls,
    laneName: 'M',
    laneStart: 'M_W',
    laneEnd: 'M_BEND',
    apronName: 'APRON 2',
  });
}

// APRON 1 North — STAND 3..7 (3–4 self, 5–7 pushback onto M east leg)
const stands37: [string, string, string, boolean][] = [
  ['3', `54°22'47.44"N`, `018°28'22.05"E`, false],
  ['4', `54°22'48.09"N`, `018°28'19.41"E`, false],
  ['5', `54°22'48.77"N`, `018°28'16.77"E`, true],
  ['6', `54°22'48.82"N`, `018°28'14.50"E`, true],
  ['7', `54°22'48.71"N`, `018°28'12.25"E`, true],
];
for (const [num, lat, lon, psh] of stands37) {
  pending.push({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_11 + 270) % 360,
    pushbackRequired: psh,
    pushbackFacings: psh ? ['E', 'W'] : undefined,
    maxClass: 'C',
    laneName: 'M',
    laneStart: 'M_1W',
    laneEnd: 'M_1E',
    apronName: 'APRON 1',
  });
}

// APRON 1 South — Self-maneuvering STAND 30..38 (connected to M east leg)
const stands3038: [string, string, string][] = [
  ['30', `54°22'42.52"N`, `018°28'25.05"E`],
  ['31', `54°22'43.02"N`, `018°28'24.20"E`],
  ['32', `54°22'43.02"N`, `018°28'23.04"E`],
  ['33', `54°22'43.60"N`, `018°28'20.69"E`],
  ['34', `54°22'44.07"N`, `018°28'19.98"E`],
  ['35', `54°22'44.13"N`, `018°28'18.53"E`],
  ['36', `54°22'44.76"N`, `018°28'16.00"E`],
  ['37', `54°22'45.31"N`, `018°28'14.93"E`],
  ['38', `54°22'45.33"N`, `018°28'13.70"E`],
];
for (const [num, lat, lon] of stands3038) {
  pending.push({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_11 + 90) % 360,
    pushbackRequired: false,
    maxClass: 'C',
    laneName: 'M',
    laneStart: 'M_1W',
    laneEnd: 'M_1E',
    apronName: 'APRON 1',
  });
}

// Materialize EPGD taxilane joints cleanly behind every stand
function materializeGdStands() {
  const byLane = new Map<string, PendingStand[]>();
  for (const s of pending) {
    const k = `${s.laneStart}|${s.laneEnd}|${s.laneName}`;
    const arr = byLane.get(k) ?? [];
    arr.push(s);
    byLane.set(k, arr);
  }
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  for (const [k, list] of byLane.entries()) {
    const [startId, endId, laneName] = k.split('|');
    const sn = nodeMap.get(startId)!;
    const en = nodeMap.get(endId)!;
    const projList = list
      .map((s) => ({
        stand: s,
        ...projectPointOntoSegment(s.pos, [sn.x, sn.y], [en.x, en.y]),
      }))
      .sort((a, b) => a.t - b.t);

    let prevId = startId;
    let prevPt: [number, number] = [sn.x, sn.y];
    let lastJoint = startId;
    for (const item of projList) {
      let jointId: string;
      const dPrev = Math.hypot(item.point[0] - prevPt[0], item.point[1] - prevPt[1]);
      const dEnd = Math.hypot(item.point[0] - en.x, item.point[1] - en.y);
      if (dPrev < 3.5) {
        jointId = lastJoint;
      } else if (dEnd < 3.5) {
        jointId = endId;
        if (prevId !== endId) {
          addEdge(prevId, endId, 'apron', laneName, 14);
          prevId = endId;
          prevPt = [en.x, en.y];
        }
      } else {
        jointId = `LN_${item.stand.id}`;
        const jn = addNode({
          id: jointId,
          x: item.point[0],
          y: item.point[1],
          kind: 'intersection',
          label: laneName,
        });
        nodeMap.set(jointId, jn);
        addEdge(prevId, jointId, 'apron', laneName, 14);
        prevId = jointId;
        prevPt = item.point;
      }
      lastJoint = jointId;

      const s = item.stand;
      addNode({
        id: s.id,
        x: s.pos[0],
        y: s.pos[1],
        kind: 'stand',
        label: `${s.kind} ${s.number}`,
        standInfo: {
          label: `${s.kind} ${s.number}`,
          kind: s.kind,
          number: s.number,
          headingDeg: s.headingDeg,
          pushbackRequired: s.pushbackRequired,
          pushbackFacings: s.pushbackFacings,
          maxClass: s.maxClass,
          apronTaxiway: s.laneName,
          apronName: s.apronName,
          hasJetway: s.hasJetway,
          leadInDistanceM: 42,
        },
      });
      addEdge(s.id, jointId, 'apron', laneName, 10);
    }
    if (prevId !== endId) {
      addEdge(prevId, endId, 'apron', laneName, 14);
    }
  }
}

materializeGdStands();

void lerp2D;

export const EPGD: AirportConfig = {
  icao: 'EPGD',
  iata: 'GDN',
  name: 'Port Lotniczy Gdańsk im. Lecha Wałęsy',
  shortName: 'Gdańsk-Rębiechowo',
  city: 'Gdańsk',
  elevationFt: 489,
  towerFreq: '118.105',
  groundFreq: '131.330',
  atisFreq: '129.625',
  towerCallsignEn: 'Gdansk Tower',
  towerCallsignPl: 'Gdańsk Wieża',
  procedureStyle: 'EU',
  defaultWind: { dirDeg: 295, speedKt: 14, gustKt: 21 },
  defaultActiveDep: '29',
  defaultActiveArr: '29',
  boundsRadiusM: 1950,
  defaultCenter: un(120, 120),
  towerPosition: un(-50, 455),
  fieldBoundary: [
    un(-1120, -140),
    un(1920, -140),
    un(1920, 560),
    un(-1120, 560),
  ],
  runways: [
    {
      id: '11/29',
      widthM: 45,
      lengthM: 2800,
      nodeIds: rwyChain.map((r) => r[0]),
      ends: [
        {
          designator: '11',
          headingDeg: HDG_11,
          thresholdNodeId: 'RWY11_THR',
          toraM: 2800,
          ldaM: 2800,
          ilsAvailable: false,
          preferredOps: 'BOTH',
        },
        {
          designator: '29',
          headingDeg: HDG_29,
          thresholdNodeId: 'RWY29_THR',
          toraM: 2800,
          ldaM: 2800,
          ilsAvailable: true,
          preferredOps: 'BOTH',
        },
      ],
    },
  ],
  nodes,
  edges,
  aprons: [
    {
      name: 'APRON 3',
      polygon: [un(-510, 235), un(-100, 235), un(-100, 435), un(-510, 435)],
    },
    {
      name: 'APRON 2',
      polygon: [un(-95, 240), un(95, 240), un(95, 395), un(-95, 395)],
    },
    {
      name: 'APRON 1',
      polygon: [un(95, 250), un(460, 250), un(460, 455), un(95, 455)],
    },
  ],
  buildings: [
    {
      name: 'TERMINAL T2',
      polygon: [un(-485, 425), un(10, 425), un(10, 515), un(-485, 515)],
    },
    {
      name: 'TERMINAL T1',
      polygon: [un(12, 378), un(102, 378), un(102, 448), un(12, 448)],
    },
    {
      name: 'CARGO / HANGARY',
      polygon: [un(110, 455), un(435, 455), un(435, 520), un(110, 520)],
    },
  ],
  operators: [
    { icao: 'WZZ', weight: 32 },
    { icao: 'RYR', weight: 28 },
    { icao: 'LOT', weight: 16 },
    { icao: 'SAS', weight: 10 },
    { icao: 'NOR', weight: 6 },
    { icao: 'KLM', weight: 4 },
    { icao: 'DLH', weight: 4 },
  ],
  scenarios: [
    {
      id: 'epgd_baltic_wind',
      title: 'Bałtycka bryza na RWY 29',
      description:
        'Wszystkie 33 rzeczywistych stanowisk EPGD (APRON 1/2/3): bramki GATE 20–28 i 8–11 z wypychaniem PSHBK oraz stanowiska 30–38 i 40–45 ruszające na START.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 295,
      windSpeedKt: 14,
      windGustKt: 21,
      activeDep: '29',
      activeArr: '29',
      initialDepartures: 3,
      initialArrivals: 2,
    },
    {
      id: 'epgd_summer_rush',
      title: 'Letni szczyt wakacyjny',
      description: 'Częste rotacje LCC na RWY 29 i szybkie zjazdy w A7/A4.',
      trafficLevel: 'peak',
      durationMin: 30,
      windDirDeg: 280,
      windSpeedKt: 10,
      windGustKt: 14,
      activeDep: '29',
      activeArr: '29',
      initialDepartures: 4,
      initialArrivals: 3,
    },
  ],
};
