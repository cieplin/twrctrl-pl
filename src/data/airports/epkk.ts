import { createProjector, dmsToDeg, lerp2D, projectPointOntoSegment } from './geo.ts';
import { headingDeg, type AircraftSizeClass, type AirportConfig, type AirportEdge, type AirportNode } from './types.ts';

// Official AIP Polska (AD 2 EPKK 1 / 4-3, AIRAC 11-26) ARP: 50°04'40" N, 019°47'05" E
const toEnu = createProjector(dmsToDeg(50, 4, 40, 'N'), dmsToDeg(19, 47, 5, 'E'));

// Exact Runway 07/25 WGS-84 Thresholds (2550 x 60 m, DTHR 25 = 238 m)
const THR_07 = toEnu(`50°04'31.43"N`, `019°46'05.14"E`);
const THR_25 = toEnu(`50°04'48.88"N`, `019°48'10.41"E`);

const HDG_07 = Math.round(headingDeg(THR_07[0], THR_07[1], THR_25[0], THR_25[1])); // 078°
const HDG_25 = (HDG_07 + 180) % 360; // 258°

// Local Runway 07/25 Frame (u: 0..2550 along 07->25, n: perpendicular NNW ~348° toward Terminal)
const _len = Math.hypot(THR_25[0] - THR_07[0], THR_25[1] - THR_07[1]);
const _ux = (THR_25[0] - THR_07[0]) / _len;
const _uy = (THR_25[1] - THR_07[1]) / _len;
// Verify NNW: u ~ (+0.977, +0.211), so (-uy, ux) = (-0.211, +0.977) = NNW (348°)
const _nx = -_uy;
const _ny = _ux;

function un(u: number, n: number): [number, number] {
  return [
    Math.round((THR_07[0] + _ux * u + _nx * n) * 10) / 10,
    Math.round((THR_07[1] + _uy * u + _ny * n) * 10) / 10,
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
    id: `kk_${edgeSeq++}_${from}_${to}`,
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

// === RUNWAY 07/25 CENTERLINE ===
const rwyChain: [string, number, string?, string?][] = [
  ['RWY07_THR', 0, '07', '07'],
  ['RWY_D', 680, 'D'],
  ['RWY_C', 1320, 'C'],
  ['RWY_B2', 1860, 'B2'],
  ['RWY25_THR', _len, '25', '25'],
];
for (const [id, u, label, runwayEnd] of rwyChain) {
  const pt = un(u, 0);
  addNode({ id, x: pt[0], y: pt[1], kind: 'runway_entry', label, runwayEnd });
}
for (let i = 0; i < rwyChain.length - 1; i++) {
  addEdge(rwyChain[i][0], rwyChain[i + 1][0], 'runway', '07/25', 130);
}

// === PARALLEL TAXIWAY CORRIDOR S / T (n = 185 m NNW of RWY) + HOLD-SHORT GUARDS (F, D, C, A) ===
// Note: TWY E is closed/unavailable per AIP
const pF = addNode({ id: 'TWY_F', x: un(35, 185)[0], y: un(35, 185)[1], kind: 'intersection', label: 'F' });
const pT = addNode({ id: 'TWY_T', x: un(680, 185)[0], y: un(680, 185)[1], kind: 'intersection', label: 'T' });
const pS = addNode({ id: 'TWY_S', x: un(1320, 185)[0], y: un(1320, 185)[1], kind: 'intersection', label: 'S' });
const pB2S = addNode({ id: 'TWY_B2S', x: un(1860, 185)[0], y: un(1860, 185)[1], kind: 'intersection', label: 'B1' });
const pA = addNode({ id: 'TWY_A', x: un(_len - 20, 185)[0], y: un(_len - 20, 185)[1], kind: 'intersection', label: 'A' });

addEdge(pF.id, pT.id, 'taxiway', 'T', 24);
addEdge(pT.id, pS.id, 'taxiway', 'T', 24);
addEdge(pS.id, pB2S.id, 'taxiway', 'S', 24);
addEdge(pB2S.id, pA.id, 'taxiway', 'A', 24);

function guard0725(hsId: string, rwyId: string, twyId: string, label: string, u: number, rapid?: string) {
  const hsPt = un(u, 78);
  addNode({ id: hsId, x: hsPt[0], y: hsPt[1], kind: 'hold_short', runwayGuard: '07/25', label });
  addEdge(twyId, hsId, 'taxiway', label, 20);
  addEdge(hsId, rwyId, 'taxiway', label, rapid ? 32 : 18, { rapidExitFor: rapid });
}
guard0725('HS_07_F', 'RWY07_THR', pF.id, 'F', 18);
guard0725('HS_07_D', 'RWY_D', pT.id, 'D', 680);
guard0725('HS_25_C', 'RWY_C', pS.id, 'C', 1320);
guard0725('HS_25_B2', 'RWY_B2', pB2S.id, 'B2', 1860, '25');
guard0725('HS_25_A', 'RWY25_THR', pA.id, 'A', _len - 10);

// === MAIN PASSENGER & CARGO APRON TAXILANE Z1..Z6 (n = 355, running u = 1190..1990) ===
const z1 = addNode({ id: 'Z_1', x: un(1220, 355)[0], y: un(1220, 355)[1], kind: 'intersection', label: 'Z1' });
const z3 = addNode({ id: 'Z_3', x: un(1500, 355)[0], y: un(1500, 355)[1], kind: 'intersection', label: 'Z3' });
const z5 = addNode({ id: 'Z_5', x: un(1760, 355)[0], y: un(1760, 355)[1], kind: 'intersection', label: 'Z5' });
const z6 = addNode({ id: 'Z_6', x: un(1995, 355)[0], y: un(1995, 355)[1], kind: 'intersection', label: 'Z6' });

// Outer Apron Service Lane B1..B4 (south of outer row 13..25, n = 235)
const b4J = addNode({ id: 'B_4', x: un(1240, 235)[0], y: un(1240, 235)[1], kind: 'intersection', label: 'B4' });
const b3J = addNode({ id: 'B_3', x: un(1500, 235)[0], y: un(1500, 235)[1], kind: 'intersection', label: 'B3' });
const b1J = addNode({ id: 'B_1', x: un(1860, 235)[0], y: un(1860, 235)[1], kind: 'intersection', label: 'B1' });

addEdge(pS.id, z1.id, 'taxiway', 'Z1', 18);
addEdge(pS.id, b4J.id, 'taxiway', 'B4', 18);
addEdge(b4J.id, z1.id, 'taxiway', 'Z1', 18);
addEdge(b4J.id, b3J.id, 'taxiway', 'S', 20);
addEdge(b3J.id, z3.id, 'taxiway', 'Z3', 18);
addEdge(pB2S.id, b1J.id, 'taxiway', 'B1', 18);
addEdge(b3J.id, b1J.id, 'taxiway', 'S', 20);
addEdge(b1J.id, z5.id, 'taxiway', 'Z4', 18);
addEdge(b1J.id, z6.id, 'taxiway', 'Z6', 18);
addEdge(z6.id, pA.id, 'taxiway', 'B1', 18);

// Segment connections along Z1..Z6 (Z1->Z2->Z3->Z4->Z5->Z6)
addEdge(z1.id, z3.id, 'apron', 'Z2', 14);
addEdge(z3.id, z5.id, 'apron', 'Z4', 14);
addEdge(z5.id, z6.id, 'apron', 'Z6', 14);

// === NW / DE-ICING APRON TAXILANES W1, W2, W3, G, B5, B6 (u = 330..850, n = 235 & 355) ===
const b6J = addNode({ id: 'B_6', x: un(355, 240)[0], y: un(355, 240)[1], kind: 'intersection', label: 'B6' });
const gJ = addNode({ id: 'TWY_G', x: un(680, 240)[0], y: un(680, 240)[1], kind: 'intersection', label: 'G' });
const b5J = addNode({ id: 'B_5', x: un(910, 240)[0], y: un(910, 240)[1], kind: 'intersection', label: 'B5' });

const w1W = addNode({ id: 'W1_W', x: un(355, 355)[0], y: un(355, 355)[1], kind: 'intersection', label: 'W1' });
const w2M = addNode({ id: 'W2_M', x: un(640, 355)[0], y: un(640, 355)[1], kind: 'intersection', label: 'W2' });
const w3E = addNode({ id: 'W3_E', x: un(870, 355)[0], y: un(870, 355)[1], kind: 'intersection', label: 'W3' });

addEdge(pF.id, b6J.id, 'taxiway', 'B6', 18);
addEdge(b6J.id, gJ.id, 'taxiway', 'G', 18);
addEdge(pT.id, gJ.id, 'taxiway', 'D', 18);
addEdge(gJ.id, b5J.id, 'taxiway', 'B5', 18);
addEdge(b5J.id, b4J.id, 'taxiway', 'T', 20);
addEdge(b6J.id, w1W.id, 'taxiway', 'W1', 16);
addEdge(gJ.id, w2M.id, 'taxiway', 'W2', 16);
addEdge(b5J.id, w3E.id, 'taxiway', 'W3', 16);
addEdge(w1W.id, w2M.id, 'apron', 'W2', 14);
addEdge(w2M.id, w3E.id, 'apron', 'W3', 14);
addEdge(w3E.id, z1.id, 'taxiway', 'T', 18);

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

// 1. Terminal North Row (1R, 2L, 2R, 3..11 + Cargo 12 -> Z2/Z4/Z6, facing 348° NNW into Terminal Balice)
const termRowDefs: [string, 'GATE' | 'STAND', number, AircraftSizeClass, boolean, string, string, string][] = [
  ['1R', 'STAND', 1245, 'C', false, 'Z2', 'Z_1', 'Z_3'],
  ['2L', 'STAND', 1295, 'C', false, 'Z2', 'Z_1', 'Z_3'],
  ['2R', 'STAND', 1345, 'C', false, 'Z2', 'Z_1', 'Z_3'],
  ['3', 'GATE', 1405, 'D', true, 'Z2', 'Z_1', 'Z_3'],
  ['4', 'GATE', 1465, 'D', true, 'Z2', 'Z_1', 'Z_3'],
  ['5', 'GATE', 1530, 'C', true, 'Z4', 'Z_3', 'Z_5'],
  ['6', 'GATE', 1590, 'C', true, 'Z4', 'Z_3', 'Z_5'],
  ['7', 'STAND', 1650, 'C', false, 'Z4', 'Z_3', 'Z_5'],
  ['8', 'STAND', 1705, 'C', false, 'Z4', 'Z_3', 'Z_5'],
  ['9', 'STAND', 1765, 'C', false, 'Z6', 'Z_5', 'Z_6'],
  ['10', 'STAND', 1825, 'D', false, 'Z6', 'Z_5', 'Z_6'],
  ['11', 'STAND', 1885, 'D', false, 'Z6', 'Z_5', 'Z_6'],
  ['12', 'STAND', 1965, 'E', false, 'Z6', 'Z_5', 'Z_6'],
];
for (const [num, kind, u, cls, jet, laneName, lStart, lEnd] of termRowDefs) {
  pending.push({
    id: `${kind}_${num}`,
    kind,
    number: num,
    pos: un(u, 420),
    headingDeg: (HDG_07 + 270) % 360, // 348° NNW facing Terminal
    pushbackRequired: true,
    pushbackFacings: ['E', 'W'],
    maxClass: cls,
    laneName,
    laneStart: lStart,
    laneEnd: lEnd,
    apronName: num === '12' ? 'CARGO' : 'APRON BALICE',
    hasJetway: jet,
  });
}

// 2. Outer Passenger Row (STAND 13..25, self-maneuvering south of Z1..Z6 at n = 290)
for (let i = 0; i < 13; i++) {
  const num = String(13 + i);
  const u = 1245 + i * 56;
  const seg =
    u <= 1500
      ? ['Z2', 'Z_1', 'Z_3']
      : u <= 1760
        ? ['Z4', 'Z_3', 'Z_5']
        : ['Z6', 'Z_5', 'Z_6'];
  pending.push({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: un(u, 290),
    headingDeg: (HDG_07 + 90) % 360, // 168° SSE facing RWY
    pushbackRequired: false,
    maxClass: i >= 10 ? 'D' : 'C',
    laneName: seg[0],
    laneStart: seg[1],
    laneEnd: seg[2],
    apronName: 'APRON BALICE',
  });
}

// 3. NW / De-icing Apron (STAND 26..35 in 2 rows: 26..30 north of W2/W3, 31..35 south of W2/W3)
for (let i = 0; i < 5; i++) {
  const numN = String(26 + i);
  const u = 390 + i * 112;
  const seg = u <= 640 ? ['W2', 'W1_W', 'W2_M'] : ['W3', 'W2_M', 'W3_E'];
  pending.push({
    id: `STAND_${numN}`,
    kind: 'STAND',
    number: numN,
    pos: un(u, 412),
    headingDeg: (HDG_07 + 270) % 360,
    pushbackRequired: false,
    maxClass: i >= 3 ? 'D' : 'C',
    laneName: seg[0],
    laneStart: seg[1],
    laneEnd: seg[2],
    apronName: 'APRON NW / DE-ICING',
  });
}
for (let i = 0; i < 5; i++) {
  const numS = String(31 + i);
  const u = 390 + i * 112;
  const seg = u <= 640 ? ['W2', 'W1_W', 'W2_M'] : ['W3', 'W2_M', 'W3_E'];
  pending.push({
    id: `STAND_${numS}`,
    kind: 'STAND',
    number: numS,
    pos: un(u, 295),
    headingDeg: (HDG_07 + 90) % 360,
    pushbackRequired: false,
    maxClass: 'C',
    laneName: seg[0],
    laneStart: seg[1],
    laneEnd: seg[2],
    apronName: 'APRON NW / DE-ICING',
  });
}

function materializeKkStands() {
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
          leadInDistanceM: 46,
        },
      });
      addEdge(s.id, jointId, 'apron', laneName, 10);
    }
    if (prevId !== endId) {
      addEdge(prevId, endId, 'apron', laneName, 14);
    }
  }
}

materializeKkStands();

void lerp2D;

export const EPKK: AirportConfig = {
  icao: 'EPKK',
  iata: 'KRK',
  name: 'Kraków-Balice im. Jana Pawła II',
  shortName: 'Kraków-Balice',
  city: 'Kraków',
  elevationFt: 792,
  towerFreq: '123.255',
  groundFreq: '118.105',
  atisFreq: '126.130',
  towerCallsignEn: 'Krakow Tower',
  towerCallsignPl: 'Kraków Wieża',
  procedureStyle: 'EU',
  defaultWind: { dirDeg: 255, speedKt: 10, gustKt: 14 },
  defaultActiveDep: '25',
  defaultActiveArr: '25',
  boundsRadiusM: 1900,
  defaultCenter: un(1220, 140),
  towerPosition: un(1940, 485),
  fieldBoundary: [
    un(-140, -140),
    un(_len + 140, -140),
    un(_len + 140, 560),
    un(-140, 560),
  ],
  runways: [
    {
      id: '07/25',
      widthM: 60,
      lengthM: 2550,
      nodeIds: rwyChain.map((r) => r[0]),
      ends: [
        {
          designator: '07',
          headingDeg: HDG_07,
          thresholdNodeId: 'RWY07_THR',
          toraM: 2550,
          ldaM: 2550,
          ilsAvailable: false,
          preferredOps: 'BOTH',
        },
        {
          designator: '25',
          headingDeg: HDG_25,
          thresholdNodeId: 'RWY25_THR',
          toraM: 2550,
          ldaM: 2312,
          ilsAvailable: true,
          preferredOps: 'BOTH',
          displacedThresholdM: 238,
        },
      ],
    },
  ],
  nodes,
  edges,
  aprons: [
    {
      name: 'APRON BALICE',
      polygon: [un(1195, 225), un(2015, 225), un(2015, 455), un(1195, 455)],
    },
    {
      name: 'APRON NW / DE-ICING',
      polygon: [un(325, 225), un(925, 225), un(925, 450), un(325, 450)],
    },
  ],
  buildings: [
    {
      name: 'TERMINAL BALICE',
      polygon: [un(1210, 458), un(1915, 458), un(1915, 550), un(1210, 550)],
    },
    {
      name: 'TERMINAL CARGO',
      polygon: [un(1930, 458), un(2035, 458), un(2035, 535), un(1930, 535)],
    },
  ],
  operators: [
    { icao: 'RYR', weight: 40 },
    { icao: 'WZZ', weight: 20 },
    { icao: 'LOT', weight: 14 },
    { icao: 'DLH', weight: 8 },
    { icao: 'KLM', weight: 6 },
    { icao: 'EZY', weight: 6 },
    { icao: 'BAW', weight: 4 },
    { icao: 'AFR', weight: 2 },
  ],
  scenarios: [
    {
      id: 'epkk_single_rwy',
      title: 'Jednopasowy szczyt w Balicach (RWY 25)',
      description:
        'Wszystkie 36 stanowisk Balic (1R, 2L, 2R, GATE 3–6, STAND 7–25 i płyta NW 26–35) z przesuniętym progiem DTHR 25 (238 m) oraz drogami Z1–Z6 i W1–W3.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 255,
      windSpeedKt: 10,
      windGustKt: 14,
      activeDep: '25',
      activeArr: '25',
      initialDepartures: 3,
      initialArrivals: 2,
    },
    {
      id: 'epkk_rush_hour',
      title: 'Poranna fala odlotów (PEAK)',
      description: 'Wysoka presja na RWY 25: kontroluj odstępy i brak kolizji na drogach Z1–Z6 oraz S/T.',
      trafficLevel: 'peak',
      durationMin: 30,
      windDirDeg: 240,
      windSpeedKt: 13,
      windGustKt: 19,
      activeDep: '25',
      activeArr: '25',
      initialDepartures: 4,
      initialArrivals: 3,
    },
  ],
};
