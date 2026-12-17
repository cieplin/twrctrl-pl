import {
  createProjector,
  dmsToDeg,
  lerp2D,
  lineIntersection2D,
  offsetAlongHeading,
  projectPointOntoSegment,
} from './geo.ts';
import { headingDeg, type AircraftSizeClass, type AirportConfig, type AirportEdge, type AirportNode } from './types.ts';

// Official AIP Polska (PAŻP AIRAC AMDT 11-26 / 12-26) EPWA ARP: 52°09'57" N, 020°58'02" E
const toEnu = createProjector(dmsToDeg(52, 9, 57, 'N'), dmsToDeg(20, 58, 2, 'E'));

// Exact Runway Centerline Endpoints from AIP AD 2 EPWA
const THR_15 = toEnu(`52°10'42.86"N`, `020°57'21.26"E`);
const THR_33 = toEnu(`52°08'57.71"N`, `020°58'53.18"E`);
const THR_11 = toEnu(`52°10'17.31"N`, `020°56'48.17"E`);
const THR_29 = toEnu(`52°09'39.69"N`, `020°59'02.18"E`);
const RWY_X_PT = lineIntersection2D(THR_15, THR_33, THR_11, THR_29) ?? [5.4, -30.5];

const HDG_15 = Math.round(headingDeg(THR_15[0], THR_15[1], THR_33[0], THR_33[1])); // 152°
const HDG_33 = (HDG_15 + 180) % 360; // 332°
const HDG_11 = Math.round(headingDeg(THR_11[0], THR_11[1], THR_29[0], THR_29[1])); // 115°
const HDG_29 = (HDG_11 + 180) % 360; // 295°

// Local Runway 15/33 Frame Helpers (u: along 15->33, n: perpendicular NE from 15/33)
const _len1533 = Math.hypot(THR_33[0] - THR_15[0], THR_33[1] - THR_15[1]);
const _ux = (THR_33[0] - THR_15[0]) / _len1533;
const _uy = (THR_33[1] - THR_15[1]) / _len1533;
const _nx = -_uy; // NE (~062°)
const _ny = _ux;

function un(u: number, n: number): [number, number] {
  return [
    Math.round((THR_15[0] + _ux * u + _nx * n) * 10) / 10,
    Math.round((THR_15[1] + _uy * u + _ny * n) * 10) / 10,
  ];
}

function r11t(t: number, perpOffM = 0): [number, number] {
  const base = lerp2D(THR_11, THR_29, t);
  // Perpendicular NNE (~025°) is (-dirY, dirX)
  const dx = THR_29[0] - THR_11[0];
  const dy = THR_29[1] - THR_11[1];
  const l = Math.hypot(dx, dy);
  return [
    Math.round((base[0] + (-dy / l) * perpOffM) * 10) / 10,
    Math.round((base[1] + (dx / l) * perpOffM) * 10) / 10,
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
  options: { id?: string; bidirectional?: boolean; rapidExitFor?: string; widthM?: number } = {}
): void {
  edges.push({
    id: options.id ?? `e_${edgeSeq++}_${from}_${to}`,
    from,
    to,
    type,
    name,
    maxSpeedKts,
    bidirectional: options.bidirectional ?? true,
    rapidExitFor: options.rapidExitFor,
    widthM: options.widthM ?? (type === 'taxiway' ? 23 : type === 'apron' ? 16 : undefined),
  });
}

function getNode(id: string): AirportNode {
  const n = nodes.find((x) => x.id === id);
  if (!n) throw new Error(`EPWA missing node ${id}`);
  return n;
}

// === RUNWAY 15/33 CENTERLINE (3690 x 60 m) ===
// Nodes strictly ordered 15 -> 33
const p15_a1 = lerp2D(THR_15, THR_33, 210 / 3690);
const p15_d2 = lerp2D(THR_15, THR_33, 495 / 3690);
const p15_a2 = lerp2D(THR_15, THR_33, 560 / 3690);
const p15_d3 = lerp2D(THR_15, THR_33, 760 / 3690);
const p15_o1 = lerp2D(THR_15, THR_33, 1060 / 3690);
const p33_s3 = lerp2D(THR_15, THR_33, 2120 / 3690);
const p33_s2 = lerp2D(THR_15, THR_33, 2630 / 3690);
const p33_s1 = lerp2D(THR_15, THR_33, 3055 / 3690);
const p33_h2 = lerp2D(THR_15, THR_33, 3290 / 3690);
const p33_b7 = lerp2D(THR_15, THR_33, 3440 / 3690);

const rwy1533Nodes: [string, [number, number], string?, string?][] = [
  ['RWY15_THR', THR_15, '15', '15'],
  ['RWY15_A1', p15_a1, 'A1'],
  ['RWY15_D2', p15_d2, 'D2'],
  ['RWY15_A2', p15_a2, 'A2'],
  ['RWY15_D3', p15_d3, 'D3'],
  ['RWY15_O1', p15_o1, 'O1'],
  ['RWY_X', RWY_X_PT, 'RWY X'],
  ['RWY33_S3', p33_s3, 'S3'],
  ['RWY33_S2', p33_s2, 'S2'],
  ['RWY33_S1', p33_s1, 'S1'],
  ['RWY33_H2', p33_h2, 'H2'],
  ['RWY33_B7', p33_b7, 'B7'],
  ['RWY33_THR', THR_33, '33', '33'],
];

for (const [id, pt, label, runwayEnd] of rwy1533Nodes) {
  addNode({
    id,
    x: pt[0],
    y: pt[1],
    kind: id === 'RWY_X' ? 'runway_center' : 'runway_entry',
    label,
    runwayEnd,
  });
}
for (let i = 0; i < rwy1533Nodes.length - 1; i++) {
  addEdge(rwy1533Nodes[i][0], rwy1533Nodes[i + 1][0], 'runway', '15/33', 130);
}

// === RUNWAY 11/29 CENTERLINE (2800 x 50 m) ===
// Nodes strictly ordered 11 -> 29 (intersection RWY_X is at t ~ 0.546)
const t11_d4 = 0.08;
const t11_d3 = 0.25;
const t11_a4 = 0.672; // Where parallel TWY A crosses 11/29 (~n = 210)
const t29_n3 = 0.745;
const t29_n2 = 0.805;
const t29_n1 = 0.865;
const t29_r = 0.905;
const t29_e3 = 0.966; // 95m before THR 29

const rwy1129Nodes: [string, [number, number], string?, string?][] = [
  ['RWY11_THR', THR_11, '11', '11'],
  ['RWY11_D4', r11t(t11_d4), 'D4'],
  ['RWY11_D3', r11t(t11_d3), 'D3'],
  ['RWY_X', RWY_X_PT],
  ['RWY11_A4', r11t(t11_a4), 'A4/A5'],
  ['RWY29_N3', r11t(t29_n3), 'N3'],
  ['RWY29_N2', r11t(t29_n2), 'N2'],
  ['RWY29_N1', r11t(t29_n1), 'N1'],
  ['RWY29_R', r11t(t29_r), 'R'],
  ['RWY29_E3', r11t(t29_e3), 'E3'],
  ['RWY29_THR', THR_29, '29', '29'],
];

for (const [id, pt, label, runwayEnd] of rwy1129Nodes) {
  if (id === 'RWY_X') continue; // Already added above
  addNode({
    id,
    x: pt[0],
    y: pt[1],
    kind: id === 'RWY11_A4' ? 'runway_center' : 'runway_entry',
    label,
    runwayEnd,
  });
}
for (let i = 0; i < rwy1129Nodes.length - 1; i++) {
  addEdge(rwy1129Nodes[i][0], rwy1129Nodes[i + 1][0], 'runway', '11/29', 130);
}

// === PARALLEL TAXIWAY A SPINE (A0 .. A8, East of 15/33 at n = 210) ===
const twyANodes: [string, [number, number], string][] = [
  ['A_0', un(10, 210), 'A0'],
  ['A_1', un(210, 210), 'A1'],
  ['A_Z3', un(300, 210), 'A'],
  ['A_Z2', un(460, 210), 'A'],
  ['A_2', un(560, 210), 'A2'],
  ['A_Z1', un(670, 210), 'A'],
  ['A_3', un(1080, 210), 'A3'],
  ['A_4', un(1670, 210), 'A4'],
  ['A_5', un(2070, 210), 'A5'],
  ['A_S3', un(2300, 210), 'A'],
  ['A_S2', un(2810, 210), 'A'],
  ['A_6', un(2990, 210), 'A6'],
  ['A_S1', un(3235, 210), 'A'],
  ['A_7', un(3420, 210), 'A7'],
  ['A_8', un(3680, 210), 'A8'],
];
for (const [id, pt, label] of twyANodes) {
  addNode({ id, x: pt[0], y: pt[1], kind: 'intersection', label });
}
const twyASegNames = ['A1', 'A1', 'A1', 'A2', 'A2', 'A3', 'A3', 'A4', 'A5', 'A5', 'A6', 'A6', 'A7', 'A7'];
for (let i = 0; i < twyANodes.length - 1; i++) {
  if (twyANodes[i][0] === 'A_4' && twyANodes[i + 1][0] === 'A_5') {
    // A4 -> HS_1129_A4 -> RWY11_A4 -> HS_1129_A5 -> A5 (guarded RWY 11/29 crossing!)
    const hsN = addNode({
      id: 'HS_1129_A4',
      x: r11t(t11_a4, 72)[0],
      y: r11t(t11_a4, 72)[1],
      kind: 'hold_short',
      runwayGuard: '11/29',
      label: 'A4',
    });
    const hsS = addNode({
      id: 'HS_1129_A5',
      x: r11t(t11_a4, -72)[0],
      y: r11t(t11_a4, -72)[1],
      kind: 'hold_short',
      runwayGuard: '11/29',
      label: 'A5',
    });
    addEdge('A_4', hsN.id, 'taxiway', 'A4', 22);
    addEdge(hsN.id, 'RWY11_A4', 'taxiway', 'A4', 18);
    addEdge('RWY11_A4', hsS.id, 'taxiway', 'A5', 18);
    addEdge(hsS.id, 'A_5', 'taxiway', 'A5', 22);
  } else {
    addEdge(twyANodes[i][0], twyANodes[i + 1][0], 'taxiway', twyASegNames[i], 25);
  }
}

// === HOLD-SHORTS GUARDING RWY 15/33 (East & West) ===
function connectGuard1533(
  hsId: string,
  rwyNodeId: string,
  twyNodeId: string,
  twyName: string,
  sideSign: 1 | -1,
  rapidExitFor?: string
) {
  const rn = getNode(rwyNodeId);
  const hsPt: [number, number] = [
    Math.round((rn.x + _nx * 78 * sideSign) * 10) / 10,
    Math.round((rn.y + _ny * 78 * sideSign) * 10) / 10,
  ];
  addNode({
    id: hsId,
    x: hsPt[0],
    y: hsPt[1],
    kind: 'hold_short',
    runwayGuard: '15/33',
    label: twyName,
  });
  addEdge(twyNodeId, hsId, 'taxiway', twyName, 20);
  addEdge(hsId, rwyNodeId, 'taxiway', twyName, rapidExitFor ? 35 : 18, { rapidExitFor });
}

connectGuard1533('HS_15_A0', 'RWY15_THR', 'A_0', 'A0', 1);
connectGuard1533('HS_15_A1', 'RWY15_A1', 'A_1', 'A1', 1);
connectGuard1533('HS_15_A2', 'RWY15_A2', 'A_2', 'A2', 1);
connectGuard1533('HS_33_S3', 'RWY33_S3', 'A_S3', 'S3', 1, '33');
connectGuard1533('HS_33_S2', 'RWY33_S2', 'A_S2', 'S2', 1, '33');
connectGuard1533('HS_33_S1', 'RWY33_S1', 'A_S1', 'S1', 1, '33');
connectGuard1533('HS_33_A8', 'RWY33_THR', 'A_8', 'A8', 1);

// West side of RWY 15/33 (D2, D3, O1, B7, B8, APRON 2)
const d2W = addNode({ id: 'W_D2', x: un(495, -200)[0], y: un(495, -200)[1], kind: 'intersection', label: 'D2' });
const d3W = addNode({ id: 'W_D3', x: un(760, -210)[0], y: un(760, -210)[1], kind: 'intersection', label: 'D3' });
const o1W = addNode({ id: 'W_O1', x: un(1060, -210)[0], y: un(1060, -210)[1], kind: 'intersection', label: 'O1' });
const d4W = addNode({ id: 'W_D4', x: r11t(t11_d4, 185)[0], y: r11t(t11_d4, 185)[1], kind: 'intersection', label: 'D4' });
const c1W = addNode({ id: 'W_C1', x: r11t(t11_d3, 210)[0], y: r11t(t11_d3, 210)[1], kind: 'intersection', label: 'C1' });
addEdge(d2W.id, d3W.id, 'taxiway', 'D2', 22);
addEdge(d3W.id, o1W.id, 'taxiway', 'O2', 22);
addEdge(d3W.id, c1W.id, 'taxiway', 'D3', 22);
addEdge(c1W.id, d4W.id, 'taxiway', 'C1', 22);

connectGuard1533('HS_15_D2', 'RWY15_D2', d2W.id, 'D2', -1);
connectGuard1533('HS_15_O1', 'RWY15_O1', o1W.id, 'O1', -1);

// West holds on RWY 11/29 (D4, D3)
const hs11D4 = addNode({
  id: 'HS_11_D4',
  x: r11t(t11_d4, 72)[0],
  y: r11t(t11_d4, 72)[1],
  kind: 'hold_short',
  runwayGuard: '11/29',
  label: 'D4',
});
addEdge(d4W.id, hs11D4.id, 'taxiway', 'D4', 18);
addEdge(hs11D4.id, 'RWY11_D4', 'taxiway', 'D4', 16);

const hs11D3 = addNode({
  id: 'HS_11_D3',
  x: r11t(t11_d3, 72)[0],
  y: r11t(t11_d3, 72)[1],
  kind: 'hold_short',
  runwayGuard: '11/29',
  label: 'D3',
});
addEdge(c1W.id, hs11D3.id, 'taxiway', 'D3', 18);
addEdge(hs11D3.id, 'RWY11_D3', 'taxiway', 'D3', 16);

// South-West side of RWY 33 (B6, B7, B8)
const b6 = addNode({ id: 'B_6', x: un(3055, -180)[0], y: un(3055, -180)[1], kind: 'intersection', label: 'B6' });
const b7 = addNode({ id: 'B_7', x: un(3440, -180)[0], y: un(3440, -180)[1], kind: 'intersection', label: 'B7' });
const b8 = addNode({ id: 'B_8', x: un(3680, -180)[0], y: un(3680, -180)[1], kind: 'intersection', label: 'B8' });
addEdge(b6.id, b7.id, 'taxiway', 'B6', 20);
addEdge(b7.id, b8.id, 'taxiway', 'B8', 20);
connectGuard1533('HS_33_B7', 'RWY33_B7', b7.id, 'B7', -1);
connectGuard1533('HS_33_B8', 'RWY33_THR', b8.id, 'B8', -1);

// === NORTH-OF-11/29 CORRIDOR: TAXIWAYS E1, E2, E3, E4, R, N1, N2, N3, L, LINK3, LINK4, P ===
const eW = addNode({ id: 'E_1W', x: un(1750, 315)[0], y: un(1750, 315)[1], kind: 'intersection', label: 'E1' });
const e1 = addNode({ id: 'E_1', x: un(1880, 405)[0], y: un(1880, 405)[1], kind: 'intersection', label: 'E1' });
const eN3 = addNode({ id: 'E_N3', x: r11t(t29_n3, 185)[0], y: r11t(t29_n3, 185)[1], kind: 'intersection', label: 'E1' });
const eN2 = addNode({ id: 'E_N2', x: r11t(t29_n2, 185)[0], y: r11t(t29_n2, 185)[1], kind: 'intersection', label: 'E2' });
const e2 = addNode({ id: 'E_2', x: r11t(t29_n1, 185)[0], y: r11t(t29_n1, 185)[1], kind: 'intersection', label: 'E2' });
const eR = addNode({ id: 'E_R', x: r11t(t29_r, 185)[0], y: r11t(t29_r, 185)[1], kind: 'intersection', label: 'E3' });
const e3 = addNode({ id: 'E_3', x: r11t(t29_e3, 185)[0], y: r11t(t29_e3, 185)[1], kind: 'intersection', label: 'E3' });
const e4 = addNode({ id: 'E_4', x: r11t(1.0, 185)[0], y: r11t(1.0, 185)[1], kind: 'intersection', label: 'E4' });

addEdge(eW.id, e1.id, 'taxiway', 'E1', 22);
addEdge(e1.id, eN3.id, 'taxiway', 'E1', 22);
addEdge(eN3.id, eN2.id, 'taxiway', 'E2', 22);
addEdge(eN2.id, e2.id, 'taxiway', 'E2', 22);
addEdge(e2.id, eR.id, 'taxiway', 'E2', 22);
addEdge(eR.id, e3.id, 'taxiway', 'E3', 22);
addEdge(e3.id, e4.id, 'taxiway', 'E4', 22);

function connectGuard1129(
  hsId: string,
  rwyNodeId: string,
  twyNodeId: string,
  twyName: string,
  perpSign: 1 | -1,
  rapidExitFor?: string
) {
  const rn = getNode(rwyNodeId);
  const dx = THR_29[0] - THR_11[0];
  const dy = THR_29[1] - THR_11[1];
  const l = Math.hypot(dx, dy);
  const hsPt: [number, number] = [
    Math.round((rn.x + (-dy / l) * 72 * perpSign) * 10) / 10,
    Math.round((rn.y + (dx / l) * 72 * perpSign) * 10) / 10,
  ];
  addNode({
    id: hsId,
    x: hsPt[0],
    y: hsPt[1],
    kind: 'hold_short',
    runwayGuard: '11/29',
    label: twyName,
  });
  addEdge(twyNodeId, hsId, 'taxiway', twyName, 20);
  addEdge(hsId, rwyNodeId, 'taxiway', twyName, rapidExitFor ? 35 : 18, { rapidExitFor });
}

connectGuard1129('HS_1129_N3', 'RWY29_N3', eN3.id, 'N3', 1, '11');
connectGuard1129('HS_1129_N2', 'RWY29_N2', eN2.id, 'N2', 1, '11');
connectGuard1129('HS_1129_N1', 'RWY29_N1', e2.id, 'N1', 1, '11');
connectGuard1129('HS_29_R', 'RWY29_R', eR.id, 'R', 1);
connectGuard1129('HS_29_E3', 'RWY29_E3', e3.id, 'E3', 1);
connectGuard1129('HS_29_E4', 'RWY29_THR', e4.id, 'E4', 1);

// Connector M3 linking A_4 -> E1/E
addEdge('A_4', eW.id, 'taxiway', 'M3', 22);

// === SOUTH-OF-11/29 CONNECTORS (L, H1, H2) -> CARGO / APRON 12 / APRON 13 ===
const lW = addNode({ id: 'L_W', x: un(2160, 295)[0], y: un(2160, 295)[1], kind: 'intersection', label: 'L' });
const lM = addNode({ id: 'L_M', x: un(2470, 395)[0], y: un(2470, 395)[1], kind: 'intersection', label: 'L' });
const lE = addNode({ id: 'L_E', x: un(2675, 445)[0], y: un(2675, 445)[1], kind: 'intersection', label: 'L' });
const h1 = addNode({ id: 'H_1', x: un(2870, 360)[0], y: un(2870, 360)[1], kind: 'intersection', label: 'H1' });
const h2J = addNode({ id: 'H_2', x: un(3335, 295)[0], y: un(3335, 295)[1], kind: 'intersection', label: 'H2' });

addEdge('A_5', lW.id, 'taxiway', 'L', 20);
addEdge(lW.id, lM.id, 'taxiway', 'L', 20);
addEdge(lM.id, lE.id, 'taxiway', 'L', 20);
addEdge(lE.id, h1.id, 'taxiway', 'H1', 18);
addEdge(h1.id, 'A_6', 'taxiway', 'H1', 20);
addEdge('A_6', h2J.id, 'taxiway', 'A7', 22);
addEdge(h2J.id, 'A_7', 'taxiway', 'A7', 22);
connectGuard1533('HS_33_H2', 'RWY33_H2', 'A_S1', 'H2', 1);

// Connect L across 11/29 to E2/R? No, L is south of 11/29, connecting into A5 -> RWY11_A4 -> A4 -> E1 (authentic guard!)
// Plus connect Cargo / Apron 12 behind stands via Cargo/H2 apron lane
const cargoLaneS = addNode({ id: 'CRG_N', x: un(2990, 290)[0], y: un(2990, 290)[1], kind: 'intersection', label: 'H1' });
const cargoLaneE = addNode({ id: 'CRG_S', x: un(3560, 290)[0], y: un(3560, 290)[1], kind: 'intersection', label: 'H2' });
addEdge(h1.id, cargoLaneS.id, 'taxiway', 'H1', 18);
addEdge(cargoLaneE.id, h2J.id, 'taxiway', 'H2', 18);

// === TERMINAL A, APRON 5A/5B, APRON 9, APRON 7A/7B, APRON 1, APRON 10 TAXILANES ===
const z1N = addNode({ id: 'Z1_M', x: un(670, 385)[0], y: un(670, 385)[1], kind: 'intersection', label: 'Z1' });
const z1T = addNode({ id: 'Z1_T', x: un(670, 445)[0], y: un(670, 445)[1], kind: 'intersection', label: 'Z1' });
const z1U = addNode({ id: 'Z1_U', x: un(670, 565)[0], y: un(670, 565)[1], kind: 'intersection', label: 'U2' });

const m1N = addNode({ id: 'M1_N', x: un(735, 445)[0], y: un(735, 445)[1], kind: 'intersection', label: 'M1' });
const m1S = addNode({ id: 'M1_S', x: un(1690, 445)[0], y: un(1690, 445)[1], kind: 'intersection', label: 'M1' });
const m2S = addNode({ id: 'M2_S', x: un(1640, 385)[0], y: un(1640, 385)[1], kind: 'intersection', label: 'M2' });

addNode({ id: 'U1_S', x: un(1080, 675)[0], y: un(1080, 675)[1], kind: 'intersection', label: 'U1' });
const u1N = addNode({ id: 'U1_N', x: un(670, 675)[0], y: un(670, 675)[1], kind: 'intersection', label: 'U2' });
const u3S = addNode({ id: 'U3_S', x: un(640, 680)[0], y: un(640, 680)[1], kind: 'intersection', label: 'U3' });
const u3N = addNode({ id: 'U3_N', x: un(415, 675)[0], y: un(415, 675)[1], kind: 'intersection', label: 'U3' });

const z2A = addNode({ id: 'Z2_M', x: un(460, 415)[0], y: un(460, 415)[1], kind: 'intersection', label: 'Z2' });
const z2U = addNode({ id: 'Z2_U', x: un(455, 568)[0], y: un(455, 568)[1], kind: 'intersection', label: 'Z2' });
const z3W = addNode({ id: 'Z3_W', x: un(210, 415)[0], y: un(210, 415)[1], kind: 'intersection', label: 'Z3' });
addNode({ id: 'W_N', x: un(-30, 388)[0], y: un(-30, 388)[1], kind: 'intersection', label: 'W' });
const wS = addNode({ id: 'W_S', x: un(120, 388)[0], y: un(120, 388)[1], kind: 'intersection', label: 'W' });

// Apron 10 Taxilane (P + LINK3 + LINK4)
const link3 = addNode({ id: 'LINK3_J', x: un(2220, 815)[0], y: un(2220, 815)[1], kind: 'intersection', label: 'LINK3' });
const link4 = addNode({ id: 'LINK4_J', x: un(2350, 845)[0], y: un(2350, 845)[1], kind: 'intersection', label: 'LINK4' });
const pN = addNode({ id: 'P_N', x: un(2090, 925)[0], y: un(2090, 925)[1], kind: 'intersection', label: 'P' });
const pS = addNode({ id: 'P_S', x: un(2340, 855)[0], y: un(2340, 855)[1], kind: 'intersection', label: 'P' });

// Structural connections between spines
addEdge('A_Z1', z1N.id, 'taxiway', 'Z1', 20);
addEdge(z1N.id, z1T.id, 'taxiway', 'Z1', 18);
addEdge(z1T.id, m1N.id, 'apron', 'M1', 14);
addEdge(z1T.id, z1U.id, 'taxiway', 'U2', 18);
addEdge(z1U.id, u1N.id, 'taxiway', 'U2', 18);
addEdge(u1N.id, u3S.id, 'apron', 'U3', 14);
addEdge(u3N.id, z2U.id, 'taxiway', 'Z2', 16);
addEdge(z2U.id, z1U.id, 'apron', 'U2', 14);
addEdge('A_Z2', z2A.id, 'taxiway', 'Z2', 18);
addEdge(z2A.id, z1N.id, 'apron', 'Z4', 16);
addEdge(z2A.id, z2U.id, 'taxiway', 'Z2', 18);
addEdge('A_Z3', z3W.id, 'taxiway', 'Z3', 18);
addEdge(z3W.id, z2A.id, 'apron', 'Z5', 16);
addEdge(z3W.id, wS.id, 'taxiway', 'W', 15);
addEdge('A_1', z3W.id, 'taxiway', 'Z3', 18);
addEdge(m2S.id, eW.id, 'taxiway', 'M3', 18);
addEdge(m1S.id, eW.id, 'taxiway', 'M3', 18);
addEdge(m1S.id, m2S.id, 'apron', 'M2', 14);
addEdge(e2.id, link3.id, 'taxiway', 'LINK3', 20);
addEdge(eR.id, link4.id, 'taxiway', 'LINK4', 20);
addEdge(link3.id, pN.id, 'apron', 'P', 14);
addEdge(link4.id, pS.id, 'apron', 'P', 14);

// === STAND ATTACHMENT ENGINE (Straight lead-in perpendicular to taxilane segment) ===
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
  laneEdgeType: AirportEdge['type'];
  laneSpeed: number;
  apronName: string;
  hasJetway?: boolean;
  leadInDistanceM?: number;
}

const pendingStands: PendingStand[] = [];

function registerStand(s: PendingStand) {
  pendingStands.push(s);
}

// 1. APRON 3 — Terminal A North Pier East (GATE 1..8, face 242° SW into pier, push onto U1)
const northPierEast: [string, string, string, AircraftSizeClass][] = [
  ['1', `52°10'23.07"N`, `020°58'15.28"E`, 'C'],
  ['2', `52°10'24.16"N`, `020°58'14.19"E`, 'C'],
  ['3', `52°10'25.35"N`, `020°58'13.28"E`, 'C'],
  ['4', `52°10'26.51"N`, `020°58'12.29"E`, 'C'],
  ['5', `52°10'27.80"N`, `020°58'10.77"E`, 'C'],
  ['6', `52°10'28.98"N`, `020°58'09.83"E`, 'C'],
  ['7', `52°10'30.12"N`, `020°58'08.77"E`, 'C'],
  ['8', `52°10'31.35"N`, `020°58'08.00"E`, 'C'],
];
for (const [num, lat, lon, cls] of northPierEast) {
  registerStand({
    id: `GATE_${num}`,
    kind: 'GATE',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: HDG_33 - 90, // 242° facing WSW into Terminal A North Pier
    pushbackRequired: true,
    pushbackFacings: ['NW', 'SE', 'N'],
    maxClass: cls,
    laneName: 'U1',
    laneStart: 'U1_N',
    laneEnd: 'U1_S',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 3',
    hasJetway: true,
    leadInDistanceM: 48,
  });
}

// North Pier NW Tip (GATE 9)
registerStand({
  id: 'GATE_9',
  kind: 'GATE',
  number: '9',
  pos: toEnu(`52°10'29.21"N`, `020°58'05.96"E`),
  headingDeg: HDG_15, // 152° facing SSE into Pier tip
  pushbackRequired: true,
  pushbackFacings: ['SW', 'NE', 'W'],
  maxClass: 'C',
  laneName: 'U2',
  laneStart: 'Z1_T',
  laneEnd: 'Z1_U',
  laneEdgeType: 'taxiway',
  laneSpeed: 14,
  apronName: 'APRON 3',
  hasJetway: true,
  leadInDistanceM: 42,
});

// 2. APRON 3 — Terminal A Main West Face (GATE 10, 11, 13..25, face 062° NE into terminal, push onto M1)
const mainTerminalWest: [string, string, string, AircraftSizeClass][] = [
  ['10', `52°10'28.21"N`, `020°58'04.02"E`, 'E'],
  ['11', `52°10'25.94"N`, `020°58'05.82"E`, 'D'],
  ['13', `52°10'24.30"N`, `020°58'07.45"E`, 'E'],
  ['14', `52°10'22.06"N`, `020°58'09.40"E`, 'E'],
  ['15', `52°10'19.81"N`, `020°58'11.37"E`, 'E'],
  ['16', `52°10'17.42"N`, `020°58'12.76"E`, 'D'],
  ['17', `52°10'15.48"N`, `020°58'15.06"E`, 'C'],
  ['18', `52°10'13.83"N`, `020°58'16.49"E`, 'C'],
  ['19', `52°10'12.14"N`, `020°58'17.95"E`, 'C'],
  ['20', `52°10'10.58"N`, `020°58'19.51"E`, 'C'],
  ['21', `52°10'08.97"N`, `020°58'20.86"E`, 'C'],
  ['22', `52°10'07.81"N`, `020°58'21.86"E`, 'C'],
  ['23', `52°10'06.62"N`, `020°58'22.80"E`, 'C'],
  ['24', `52°10'05.46"N`, `020°58'23.90"E`, 'C'],
  ['25', `52°10'03.49"N`, `020°58'25.53"E`, 'E'],
];
for (const [num, lat, lon, cls] of mainTerminalWest) {
  registerStand({
    id: `GATE_${num}`,
    kind: 'GATE',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_15 + 270) % 360, // 062° facing NE into Terminal A
    pushbackRequired: true,
    pushbackFacings: ['NW', 'SE', 'S'],
    maxClass: cls,
    laneName: 'M1',
    laneStart: 'M1_N',
    laneEnd: 'M1_S',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 3',
    hasJetway: true,
    leadInDistanceM: 48,
  });
}

// 3. APRON 5A (STAND 31..35) & APRON 5B (STAND 36..42) -> M2
const apron5Stands: [string, string, string, AircraftSizeClass, string][] = [
  ['31', `52°10'26.46"N`, `020°57'54.98"E`, 'D', 'APRON 5A'],
  ['32', `52°10'24.94"N`, `020°57'56.30"E`, 'C', 'APRON 5A'],
  ['33', `52°10'22.65"N`, `020°57'58.30"E`, 'D', 'APRON 5A'],
  ['34', `52°10'21.14"N`, `020°57'59.62"E`, 'C', 'APRON 5A'],
  ['35', `52°10'19.62"N`, `020°58'00.94"E`, 'C', 'APRON 5A'],
  ['36', `52°10'15.00"N`, `020°58'04.98"E`, 'D', 'APRON 5B'],
  ['37', `52°10'13.48"N`, `020°58'06.30"E`, 'C', 'APRON 5B'],
  ['38', `52°10'11.97"N`, `020°58'07.62"E`, 'C', 'APRON 5B'],
  ['39', `52°10'09.60"N`, `020°58'09.69"E`, 'D', 'APRON 5B'],
  ['40', `52°10'08.09"N`, `020°58'11.01"E`, 'C', 'APRON 5B'],
  ['41', `52°10'05.72"N`, `020°58'13.07"E`, 'D', 'APRON 5B'],
  ['42', `52°10'04.21"N`, `020°58'14.40"E`, 'C', 'APRON 5B'],
];
for (const [num, lat, lon, cls, ap] of apron5Stands) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: HDG_33 - 90, // 242° facing SW toward A, push NE onto M2
    pushbackRequired: true,
    pushbackFacings: ['NW', 'SE', 'S'],
    maxClass: cls,
    laneName: 'M2',
    laneStart: 'Z1_M',
    laneEnd: 'M2_S',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: ap,
    leadInDistanceM: 45,
  });
}

// 4. APRON 5C (STAND 47, 48 -> E1)
for (const [num, lat, lon] of [
  ['47', `52°09'58.74"N`, `020°58'28.77"E`],
  ['48', `52°09'58.34"N`, `020°58'30.82"E`],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_15 + 270) % 360,
    pushbackRequired: true,
    pushbackFacings: ['E', 'W', 'SE'],
    maxClass: 'C',
    laneName: 'E1',
    laneStart: 'E_1',
    laneEnd: 'E_N3',
    laneEdgeType: 'taxiway',
    laneSpeed: 16,
    apronName: 'APRON 5C',
    leadInDistanceM: 42,
  });
}

// 5. APRON 10 (STAND 55..59 -> P)
for (const [num, lat, lon, cls] of [
  ['55', `52°09'50.81"N`, `020°58'59.78"E`, 'D'],
  ['56', `52°09'54.20"N`, `020°58'59.82"E`, 'D'],
  ['57', `52°09'55.59"N`, `020°59'00.54"E`, 'C'],
  ['58', `52°09'56.98"N`, `020°59'01.25"E`, 'C'],
  ['59', `52°09'58.36"N`, `020°59'01.96"E`, 'C'],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: HDG_11 - 45, // 070° facing ENE toward Maintenance/De-icing edge
    pushbackRequired: true,
    pushbackFacings: ['W', 'NW', 'S'],
    maxClass: cls,
    laneName: 'P',
    laneStart: 'P_N',
    laneEnd: 'P_S',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 10',
    leadInDistanceM: 44,
  });
}

// 6. CARGO APRON (61..63) & APRON 12 (64..66) -> H1 / H2 Cargo Taxilane
for (const [num, lat, lon, ap] of [
  ['61', `52°09'20.98"N`, `020°58'53.76"E`, 'CARGO'],
  ['62', `52°09'18.88"N`, `020°58'55.59"E`, 'CARGO'],
  ['63', `52°09'17.15"N`, `020°58'57.10"E`, 'CARGO'],
  ['64', `52°09'12.59"N`, `020°59'01.60"E`, 'APRON 12'],
  ['65', `52°09'10.10"N`, `020°59'03.77"E`, 'APRON 12'],
  ['66', `52°09'07.61"N`, `020°59'05.94"E`, 'APRON 12'],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: (HDG_15 + 270) % 360,
    pushbackRequired: true,
    pushbackFacings: ['NW', 'SE'],
    maxClass: 'E',
    laneName: 'H2',
    laneStart: 'CRG_N',
    laneEnd: 'CRG_S',
    laneEdgeType: 'taxiway',
    laneSpeed: 14,
    apronName: ap,
    leadInDistanceM: 52,
  });
}

// 7. APRON 13 (STAND 101..105 -> L, self-maneuvering)
for (const [num, lat, lon, hdg] of [
  ['101', `52°09'29.41"N`, `020°58'50.54"E`, 152],
  ['102', `52°09'27.16"N`, `020°58'48.88"E`, 200],
  ['103', `52°09'26.93"N`, `020°58'45.81"E`, 242],
  ['104', `52°09'31.89"N`, `020°58'52.56"E`, 62],
  ['105', `52°09'33.20"N`, `020°58'53.53"E`, 62],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: hdg,
    pushbackRequired: false,
    maxClass: 'C',
    laneName: 'L',
    laneStart: 'L_M',
    laneEnd: 'H_1',
    laneEdgeType: 'taxiway',
    laneSpeed: 14,
    apronName: 'APRON 13',
    leadInDistanceM: 36,
  });
}

// 8. APRON 7A (STAND 71..74 -> Z4) & APRON 7B (STAND 708..712 -> Z3/Z5)
for (const [num, lat, lon] of [
  ['71', `52°10'32.19"N`, `020°57'52.06"E`],
  ['72', `52°10'34.36"N`, `020°57'50.17"E`],
  ['73', `52°10'36.70"N`, `020°57'48.13"E`],
  ['74', `52°10'39.08"N`, `020°57'46.05"E`],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: HDG_33 - 90,
    pushbackRequired: true,
    pushbackFacings: ['NW', 'SE'],
    maxClass: 'E',
    laneName: 'Z4',
    laneStart: 'Z3_W',
    laneEnd: 'Z1_M',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 7A',
    leadInDistanceM: 48,
  });
}

const p708 = toEnu(`52°10'43.54"N`, `020°57'39.35"E`);
const p712 = toEnu(`52°10'46.02"N`, `020°57'46.82"E`);
for (let idx = 0; idx < 5; idx++) {
  const num = String(708 + idx);
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: lerp2D(p708, p712, idx / 4),
    headingDeg: HDG_33, // 332° nose NNW
    pushbackRequired: true,
    pushbackFacings: ['W', 'E', 'S'],
    maxClass: 'C',
    laneName: 'Z5',
    laneStart: 'Z3_W',
    laneEnd: 'Z2_M',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 7B',
    leadInDistanceM: 40,
  });
}

// 9. APRON 1 General Aviation (STAND 80..88 -> W, self-maneuvering)
for (const [num, lat, lon, hdg] of [
  ['80', `52°10'49.66"N`, `020°57'42.24"E`, 62],
  ['81', `52°10'46.78"N`, `020°57'45.69"E`, 242],
  ['82', `52°10'49.47"N`, `020°57'40.77"E`, 62],
  ['83', `52°10'46.48"N`, `020°57'43.37"E`, 242],
  ['84', `52°10'49.28"N`, `020°57'39.31"E`, 62],
  ['85', `52°10'46.17"N`, `020°57'41.05"E`, 242],
  ['86', `52°10'49.77"N`, `020°57'37.30"E`, 62],
  ['87', `52°10'45.87"N`, `020°57'38.74"E`, 242],
  ['88', `52°10'45.64"N`, `020°57'36.46"E`, 242],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: hdg,
    pushbackRequired: false,
    maxClass: 'C',
    laneName: 'W',
    laneStart: 'W_N',
    laneEnd: 'W_S',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 1 (GA)',
    leadInDistanceM: 32,
  });
}

// 10. APRON 9 (STAND 91..98 + 812..818 -> U2 / U3)
for (const [num, lat, lon, hdg, psh, laneStart, laneEnd, laneName] of [
  ['91', `52°10'35.74"N`, `020°58'04.81"E`, 62, true, 'Z1_U', 'Z2_U', 'U2'],
  ['92', `52°10'37.22"N`, `020°58'03.17"E`, 62, true, 'Z1_U', 'Z2_U', 'U2'],
  ['93', `52°10'38.31"N`, `020°58'02.02"E`, 62, true, 'Z1_U', 'Z2_U', 'U2'],
  ['94', `52°10'39.40"N`, `020°58'00.86"E`, 62, true, 'Z1_U', 'Z2_U', 'U2'],
  ['95', `52°10'36.29"N`, `020°57'58.25"E`, 242, true, 'Z1_U', 'Z2_U', 'U2'],
  ['96', `52°10'35.01"N`, `020°57'58.90"E`, 242, true, 'Z1_U', 'Z2_U', 'U2'],
  ['97', `52°10'33.92"N`, `020°58'00.06"E`, 242, true, 'Z1_U', 'Z2_U', 'U2'],
  ['98', `52°10'38.89"N`, `020°57'58.88"E`, 242, false, 'Z1_U', 'Z2_U', 'U2'],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: hdg,
    pushbackRequired: psh,
    pushbackFacings: psh ? ['NW', 'SE'] : undefined,
    maxClass: 'D',
    laneName,
    laneStart,
    laneEnd,
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 9',
    leadInDistanceM: 40,
  });
}

const p812 = toEnu(`52°10'37.72"N`, `020°58'11.33"E`);
const p818 = toEnu(`52°10'41.18"N`, `020°58'06.28"E`);
for (let idx = 0; idx < 7; idx++) {
  const num = String(812 + idx);
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: lerp2D(p812, p818, idx / 6),
    headingDeg: (HDG_15 + 270) % 360,
    pushbackRequired: false,
    maxClass: 'C',
    laneName: 'U3',
    laneStart: 'U3_S',
    laneEnd: 'U3_N',
    laneEdgeType: 'apron',
    laneSpeed: 12,
    apronName: 'APRON 9',
    leadInDistanceM: 34,
  });
}

// 11. APRON 2 (STAND 201..203 West near D3/C1)
for (const [num, lat, lon] of [
  ['201', `52°10'00.12"N`, `020°57'13.54"E`],
  ['202', `52°09'59.19"N`, `020°57'12.81"E`],
  ['203', `52°09'58.12"N`, `020°57'11.51"E`],
] as const) {
  registerStand({
    id: `STAND_${num}`,
    kind: 'STAND',
    number: num,
    pos: toEnu(lat, lon),
    headingDeg: HDG_33 - 90,
    pushbackRequired: false,
    maxClass: 'C',
    laneName: 'C1',
    laneStart: 'W_D3',
    laneEnd: 'W_C1',
    laneEdgeType: 'taxiway',
    laneSpeed: 14,
    apronName: 'APRON 2',
    leadInDistanceM: 40,
  });
}

// Group stands by laneStart->laneEnd, insert ordered junction nodes along each straight taxilane, and connect perpendicular lead-ins
function materializeStands() {
  const byLane = new Map<string, PendingStand[]>();
  for (const s of pendingStands) {
    const key = `${s.laneStart}|${s.laneEnd}|${s.laneName}|${s.laneEdgeType}|${s.laneSpeed}`;
    const list = byLane.get(key) ?? [];
    list.push(s);
    byLane.set(key, list);
  }

  for (const [key, list] of byLane.entries()) {
    const [startId, endId, laneName, edgeTypeStr, speedStr] = key.split('|');
    const edgeType = edgeTypeStr as AirportEdge['type'];
    const speed = Number(speedStr);
    const startNode = getNode(startId);
    const endNode = getNode(endId);

    const projected = list
      .map((s) => {
        const proj = projectPointOntoSegment(
          s.pos,
          [startNode.x, startNode.y],
          [endNode.x, endNode.y]
        );
        return { stand: s, pt: proj.point, t: proj.t };
      })
      .sort((a, b) => a.t - b.t);

    let prevId = startId;
    let lastPos: [number, number] = [startNode.x, startNode.y];
    let lastJointId = startId;

    for (const item of projected) {
      let jointId: string;
      const distFromPrev = Math.hypot(item.pt[0] - lastPos[0], item.pt[1] - lastPos[1]);
      const distToEnd = Math.hypot(item.pt[0] - endNode.x, item.pt[1] - endNode.y);
      if (distFromPrev < 4) {
        jointId = lastJointId;
      } else if (distToEnd < 4) {
        jointId = endId;
        if (prevId !== endId) {
          addEdge(prevId, endId, edgeType, laneName, speed);
          prevId = endId;
          lastPos = [endNode.x, endNode.y];
        }
      } else {
        jointId = `LN_${item.stand.id}`;
        addNode({
          id: jointId,
          x: item.pt[0],
          y: item.pt[1],
          kind: 'intersection',
          label: laneName,
        });
        addEdge(prevId, jointId, edgeType, laneName, speed);
        prevId = jointId;
        lastPos = item.pt;
      }
      lastJointId = jointId;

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
          headingDeg: (s.headingDeg + 360) % 360,
          pushbackRequired: s.pushbackRequired,
          pushbackFacings: s.pushbackFacings,
          maxClass: s.maxClass,
          apronTaxiway: s.laneName,
          apronName: s.apronName,
          hasJetway: s.hasJetway,
          leadInDistanceM: s.leadInDistanceM,
        },
      });
      addEdge(s.id, jointId, 'apron', laneName, 10);
    }

    if (prevId !== endId) {
      addEdge(prevId, endId, edgeType, laneName, speed);
    }
  }
}

materializeStands();

export const EPWA: AirportConfig = {
  icao: 'EPWA',
  iata: 'WAW',
  name: 'Lotnisko Chopina w Warszawie',
  shortName: 'Warszawa-Chopin',
  city: 'Warszawa',
  elevationFt: 362,
  towerFreq: '118.305',
  groundFreq: '121.905',
  atisFreq: '120.455',
  towerCallsignEn: 'Warsaw Tower',
  towerCallsignPl: 'Warszawa Wieża',
  procedureStyle: 'EU',
  defaultWind: { dirDeg: 290, speedKt: 12, gustKt: 18 },
  defaultActiveDep: '29',
  defaultActiveArr: '33',
  boundsRadiusM: 2250,
  defaultCenter: un(1450, 260),
  towerPosition: toEnu(`52°09'55.0"N`, `020°58'54.0"E`),
  fieldBoundary: [
    un(-260, -300),
    un(1100, -1120),
    un(2820, 960),
    un(3860, 560),
    un(3860, -320),
    un(-260, 650),
  ],
  runways: [
    {
      id: '15/33',
      widthM: 60,
      lengthM: 3690,
      nodeIds: rwy1533Nodes.map((n) => n[0]),
      intersectionZone: { x: RWY_X_PT[0], y: RWY_X_PT[1], radiusM: 120 },
      ends: [
        {
          designator: '15',
          headingDeg: HDG_15,
          thresholdNodeId: 'RWY15_THR',
          toraM: 3690,
          ldaM: 3690,
          ilsAvailable: false,
          preferredOps: 'BOTH',
        },
        {
          designator: '33',
          headingDeg: HDG_33,
          thresholdNodeId: 'RWY33_THR',
          toraM: 3690,
          ldaM: 3029,
          ilsAvailable: true,
          preferredOps: 'BOTH',
          displacedThresholdM: 661,
        },
      ],
    },
    {
      id: '11/29',
      widthM: 50,
      lengthM: 2800,
      nodeIds: rwy1129Nodes.map((n) => n[0]),
      intersectionZone: { x: RWY_X_PT[0], y: RWY_X_PT[1], radiusM: 120 },
      ends: [
        {
          designator: '11',
          headingDeg: HDG_11,
          thresholdNodeId: 'RWY11_THR',
          toraM: 2299,
          ldaM: 2299,
          ilsAvailable: true,
          preferredOps: 'BOTH',
          stopwayM: 261,
        },
        {
          designator: '29',
          headingDeg: HDG_29,
          thresholdNodeId: 'RWY29_THR',
          toraM: 2800,
          ldaM: 2299,
          ilsAvailable: false,
          preferredOps: 'DEP',
          displacedThresholdM: 501,
        },
      ],
    },
  ],
  nodes,
  edges,
  aprons: [
    {
      name: 'APRON 3',
      polygon: [un(660, 415), un(1760, 415), un(1760, 695), un(660, 695)],
    },
    {
      name: 'APRON 5A / 5B',
      polygon: [un(660, 260), un(1660, 260), un(1660, 410), un(660, 410)],
    },
    {
      name: 'APRON 5C',
      polygon: [un(1765, 440), un(1905, 440), un(1905, 555), un(1765, 555)],
    },
    {
      name: 'APRON 7A / 7B',
      polygon: [un(85, 255), un(630, 255), un(630, 495), un(85, 495)],
    },
    {
      name: 'APRON 1 (GA)',
      polygon: [un(-65, 255), un(100, 255), un(100, 505), un(-65, 505)],
    },
    {
      name: 'APRON 9',
      polygon: [un(395, 505), un(645, 505), un(645, 815), un(395, 815)],
    },
    {
      name: 'APRON 10',
      polygon: [un(2050, 795), un(2400, 795), un(2400, 1085), un(2050, 1085)],
    },
    {
      name: 'CARGO / APRON 12',
      polygon: [un(2920, 245), un(3600, 245), un(3600, 420), un(2920, 420)],
    },
    {
      name: 'APRON 13',
      polygon: [un(2660, 265), un(2890, 265), un(2890, 565), un(2660, 565)],
    },
    {
      name: 'APRON 2',
      polygon: [un(1040, -830), un(1210, -830), un(1210, -685), un(1040, -685)],
    },
  ],
  buildings: [
    {
      name: 'TERMINAL A',
      polygon: [
        un(1070, 534),
        un(1715, 534),
        un(1715, 675),
        un(1070, 675),
      ],
    },
    {
      name: 'PIRS PŁN',
      polygon: [
        un(785, 534),
        un(1080, 534),
        un(1080, 578),
        un(785, 578),
      ],
    },
    {
      name: 'TERMINAL CARGO',
      polygon: [un(3010, 415), un(3490, 415), un(3490, 485), un(3010, 485)],
    },
    {
      name: 'LOT AMS',
      polygon: [un(2080, 1075), un(2350, 1075), un(2350, 1170), un(2080, 1170)],
    },
    {
      name: 'TERMINAL GA',
      polygon: [un(-55, 495), un(65, 495), un(65, 548), un(-55, 548)],
    },
  ],
  operators: [
    { icao: 'LOT', weight: 42 },
    { icao: 'WZZ', weight: 18 },
    { icao: 'RYR', weight: 12 },
    { icao: 'ENT', weight: 8 },
    { icao: 'DLH', weight: 6 },
    { icao: 'KLM', weight: 4 },
    { icao: 'AFR', weight: 3 },
    { icao: 'BAW', weight: 3 },
    { icao: 'UAE', weight: 2 },
    { icao: 'QTR', weight: 2 },
  ],
  scenarios: [
    {
      id: 'epwa_cross_ops',
      title: 'Operacje krzyżowe (29 DEP / 33 ARR)',
      description:
        'Rzeczywisty układ Chopina: odloty z pasa 29 (E3/E4), lądowania na 33 (DTHR 661 m). Chroń skrzyżowanie pasów i wydawaj CROSS 29 dla ruchu z Terminala A przez A.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 290,
      windSpeedKt: 12,
      windGustKt: 18,
      activeDep: '29',
      activeArr: '33',
      initialDepartures: 3,
      initialArrivals: 2,
    },
    {
      id: 'epwa_peak_33',
      title: 'Szczyt falowy na jednym pasie (33)',
      description:
        'Duży ruch mieszany na RWY 33 ze stanowiskami APRON 3 (GATE 1–25) i APRON 5A/5B (STAND 31–42). Wykorzystuj LINE UP BHND oraz szybkie zjazdy S1/S2/S3.',
      trafficLevel: 'peak',
      durationMin: 30,
      windDirDeg: 325,
      windSpeedKt: 15,
      windGustKt: 22,
      activeDep: '33',
      activeArr: '33',
      initialDepartures: 4,
      initialArrivals: 3,
    },
  ],
};

// Re-export helper only used internally if needed
void offsetAlongHeading;
