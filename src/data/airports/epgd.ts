import type { AirportConfig, AirportEdge, AirportNode } from './types.ts';

// EPGD Gdańsk Lech Wałęsa: single runway 11/29 (2800m x 45m, heading 111° / 291°)
// u(111°) = (0.93358, -0.35837), normal NNE = (0.35837, 0.93358)
const nodes: AirportNode[] = [
  // === RUNWAY 11/29 CENTERLINE ===
  { id: 'RWY11_THR', x: -1307, y: 502, kind: 'runway_entry', runwayEnd: '11', label: '11' },
  { id: 'RWY_G', x: -840, y: 323, kind: 'runway_entry', label: 'G' },
  { id: 'RWY_E', x: -327, y: 126, kind: 'runway_entry', label: 'E' },
  { id: 'RWY_D', x: 280, y: -107, kind: 'runway_entry', label: 'D' },
  { id: 'RWY_A1', x: 840, y: -322, kind: 'runway_entry', label: 'A1' },
  { id: 'RWY29_THR', x: 1307, y: -502, kind: 'runway_entry', runwayEnd: '29', label: '29' },

  // === HOLD SHORT NODES FOR RWY 11/29 ===
  { id: 'HS_11_H', x: -1278, y: 577, kind: 'hold_short', runwayGuard: '11/29', label: 'H' },
  { id: 'HS_G', x: -811, y: 398, kind: 'hold_short', runwayGuard: '11/29', label: 'G' },
  { id: 'HS_E', x: -298, y: 201, kind: 'hold_short', runwayGuard: '11/29', label: 'E' },
  { id: 'HS_D', x: 309, y: -32, kind: 'hold_short', runwayGuard: '11/29', label: 'D' },
  { id: 'HS_A1', x: 869, y: -247, kind: 'hold_short', runwayGuard: '11/29', label: 'A1' },
  { id: 'HS_29_B', x: 1336, y: -427, kind: 'hold_short', runwayGuard: '11/29', label: 'B' },

  // === PARALLEL TAXIWAY A (+210m NNE OF RUNWAY) ===
  { id: 'A_H', x: -1232, y: 698, kind: 'intersection', label: 'A' },
  { id: 'A_G', x: -765, y: 519, kind: 'intersection', label: 'A' },
  { id: 'A_E', x: -252, y: 322, kind: 'intersection', label: 'A' },
  { id: 'A_D', x: 355, y: 89, kind: 'intersection', label: 'A' },
  { id: 'A_A1', x: 915, y: -126, kind: 'intersection', label: 'A' },
  { id: 'A_B', x: 1382, y: -306, kind: 'intersection', label: 'A' },

  // === APRON TAXIWAYS L / M ===
  { id: 'L_W', x: -140, y: 505, kind: 'intersection', label: 'L' },
  { id: 'L_M', x: 240, y: 360, kind: 'intersection', label: 'L' },
  { id: 'L_E', x: 640, y: 210, kind: 'intersection', label: 'M' },

  // === TERMINAL GATES 1..6 (MANDATORY PUSHBACK) ===
  {
    id: 'GATE_1',
    x: -180,
    y: 660,
    kind: 'stand',
    label: 'GATE 1',
    standInfo: {
      label: 'GATE 1',
      kind: 'GATE',
      number: '1',
      headingDeg: 21,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'SE'],
      maxClass: 'C',
      apronTaxiway: 'L',
    },
  },
  {
    id: 'GATE_2',
    x: -55,
    y: 615,
    kind: 'stand',
    label: 'GATE 2',
    standInfo: {
      label: 'GATE 2',
      kind: 'GATE',
      number: '2',
      headingDeg: 21,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'SE'],
      maxClass: 'C',
      apronTaxiway: 'L',
    },
  },
  {
    id: 'GATE_3',
    x: 95,
    y: 555,
    kind: 'stand',
    label: 'GATE 3',
    standInfo: {
      label: 'GATE 3',
      kind: 'GATE',
      number: '3',
      headingDeg: 21,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'SE'],
      maxClass: 'C',
      apronTaxiway: 'L',
    },
  },
  {
    id: 'GATE_4',
    x: 225,
    y: 505,
    kind: 'stand',
    label: 'GATE 4',
    standInfo: {
      label: 'GATE 4',
      kind: 'GATE',
      number: '4',
      headingDeg: 21,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'SE'],
      maxClass: 'D',
      apronTaxiway: 'L',
    },
  },
  {
    id: 'GATE_5',
    x: 355,
    y: 455,
    kind: 'stand',
    label: 'GATE 5',
    standInfo: {
      label: 'GATE 5',
      kind: 'GATE',
      number: '5',
      headingDeg: 21,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'SE'],
      maxClass: 'C',
      apronTaxiway: 'L',
    },
  },

  // === STANDS 31..34 (SELF-MANEUVERING START — NO PUSHBACK, REAL EPGD PROCEDURE) ===
  {
    id: 'STAND_31',
    x: 560,
    y: 355,
    kind: 'stand',
    label: 'STAND 31',
    standInfo: {
      label: 'STAND 31',
      kind: 'STAND',
      number: '31',
      headingDeg: 201,
      pushbackRequired: false,
      maxClass: 'C',
      apronTaxiway: 'M',
    },
  },
  {
    id: 'STAND_32',
    x: 685,
    y: 310,
    kind: 'stand',
    label: 'STAND 32',
    standInfo: {
      label: 'STAND 32',
      kind: 'STAND',
      number: '32',
      headingDeg: 201,
      pushbackRequired: false,
      maxClass: 'C',
      apronTaxiway: 'M',
    },
  },
  {
    id: 'STAND_33',
    x: 810,
    y: 260,
    kind: 'stand',
    label: 'STAND 33',
    standInfo: {
      label: 'STAND 33',
      kind: 'STAND',
      number: '33',
      headingDeg: 201,
      pushbackRequired: false,
      maxClass: 'D',
      apronTaxiway: 'M',
    },
  },
];

const edges: AirportEdge[] = [
  // === RUNWAY 11/29 ===
  { id: 'r_1', from: 'RWY11_THR', to: 'RWY_G', type: 'runway', name: '11/29', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_2', from: 'RWY_G', to: 'RWY_E', type: 'runway', name: '11/29', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_3', from: 'RWY_E', to: 'RWY_D', type: 'runway', name: '11/29', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_4', from: 'RWY_D', to: 'RWY_A1', type: 'runway', name: '11/29', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_5', from: 'RWY_A1', to: 'RWY29_THR', type: 'runway', name: '11/29', maxSpeedKts: 165, bidirectional: true },

  // === CONNECTORS & RAPID EXITS ===
  { id: 'c_h_r', from: 'RWY11_THR', to: 'HS_11_H', type: 'taxiway', name: 'H', maxSpeedKts: 22, bidirectional: true },
  { id: 'c_h_t', from: 'HS_11_H', to: 'A_H', type: 'taxiway', name: 'H', maxSpeedKts: 25, bidirectional: true },

  { id: 'c_g_r', from: 'RWY_G', to: 'HS_G', type: 'taxiway', name: 'G', maxSpeedKts: 44, bidirectional: true, rapidExitFor: '29' },
  { id: 'c_g_t', from: 'HS_G', to: 'A_G', type: 'taxiway', name: 'G', maxSpeedKts: 28, bidirectional: true },

  { id: 'c_e_r', from: 'RWY_E', to: 'HS_E', type: 'taxiway', name: 'E', maxSpeedKts: 44, bidirectional: true, rapidExitFor: '29' },
  { id: 'c_e_t', from: 'HS_E', to: 'A_E', type: 'taxiway', name: 'E', maxSpeedKts: 28, bidirectional: true },

  { id: 'c_d_r', from: 'RWY_D', to: 'HS_D', type: 'taxiway', name: 'D', maxSpeedKts: 44, bidirectional: true, rapidExitFor: '11' },
  { id: 'c_d_t', from: 'HS_D', to: 'A_D', type: 'taxiway', name: 'D', maxSpeedKts: 28, bidirectional: true },

  { id: 'c_a1_r', from: 'RWY_A1', to: 'HS_A1', type: 'taxiway', name: 'A1', maxSpeedKts: 42, bidirectional: true, rapidExitFor: '11' },
  { id: 'c_a1_t', from: 'HS_A1', to: 'A_A1', type: 'taxiway', name: 'A1', maxSpeedKts: 28, bidirectional: true },

  { id: 'c_b_r', from: 'RWY29_THR', to: 'HS_29_B', type: 'taxiway', name: 'B', maxSpeedKts: 22, bidirectional: true },
  { id: 'c_b_t', from: 'HS_29_B', to: 'A_B', type: 'taxiway', name: 'B', maxSpeedKts: 25, bidirectional: true },

  // === PARALLEL TAXIWAY A ===
  { id: 'a_1', from: 'A_H', to: 'A_G', type: 'taxiway', name: 'A', maxSpeedKts: 28, bidirectional: true },
  { id: 'a_2', from: 'A_G', to: 'A_E', type: 'taxiway', name: 'A', maxSpeedKts: 28, bidirectional: true },
  { id: 'a_3', from: 'A_E', to: 'A_D', type: 'taxiway', name: 'A', maxSpeedKts: 28, bidirectional: true },
  { id: 'a_4', from: 'A_D', to: 'A_A1', type: 'taxiway', name: 'A', maxSpeedKts: 28, bidirectional: true },
  { id: 'a_5', from: 'A_A1', to: 'A_B', type: 'taxiway', name: 'A', maxSpeedKts: 28, bidirectional: true },

  // === APRON LANES L & M ===
  { id: 'l_ae', from: 'A_E', to: 'L_W', type: 'taxiway', name: 'L', maxSpeedKts: 20, bidirectional: true },
  { id: 'l_ad', from: 'A_D', to: 'L_M', type: 'taxiway', name: 'L', maxSpeedKts: 20, bidirectional: true },
  { id: 'm_aa1', from: 'A_A1', to: 'L_E', type: 'taxiway', name: 'M', maxSpeedKts: 20, bidirectional: true },
  { id: 'l_wm', from: 'L_W', to: 'L_M', type: 'apron', name: 'L', maxSpeedKts: 16, bidirectional: true },
  { id: 'l_me', from: 'L_M', to: 'L_E', type: 'apron', name: 'M', maxSpeedKts: 16, bidirectional: true },

  // === GATES & STANDS ===
  { id: 'g1', from: 'GATE_1', to: 'L_W', type: 'apron', name: 'L', maxSpeedKts: 10, bidirectional: true },
  { id: 'g2', from: 'GATE_2', to: 'L_W', type: 'apron', name: 'L', maxSpeedKts: 10, bidirectional: true },
  { id: 'g3', from: 'GATE_3', to: 'L_M', type: 'apron', name: 'L', maxSpeedKts: 10, bidirectional: true },
  { id: 'g4', from: 'GATE_4', to: 'L_M', type: 'apron', name: 'L', maxSpeedKts: 10, bidirectional: true },
  { id: 'g5', from: 'GATE_5', to: 'L_M', type: 'apron', name: 'L', maxSpeedKts: 10, bidirectional: true },
  { id: 's31', from: 'STAND_31', to: 'L_E', type: 'apron', name: 'M', maxSpeedKts: 12, bidirectional: true },
  { id: 's32', from: 'STAND_32', to: 'L_E', type: 'apron', name: 'M', maxSpeedKts: 12, bidirectional: true },
  { id: 's33', from: 'STAND_33', to: 'L_E', type: 'apron', name: 'M', maxSpeedKts: 12, bidirectional: true },
];

export const EPGD: AirportConfig = {
  icao: 'EPGD',
  iata: 'GDN',
  name: 'Port Lotniczy Gdańsk im. Lecha Wałęsy',
  shortName: 'Gdańsk-Rębiechowo',
  city: 'Gdańsk',
  elevationFt: 489,
  towerFreq: '118.100',
  groundFreq: '121.650',
  atisFreq: '129.625',
  towerCallsignEn: 'Gdansk Tower',
  towerCallsignPl: 'Gdańsk Wieża',
  procedureStyle: 'EU',
  defaultWind: { dirDeg: 295, speedKt: 14, gustKt: 21 },
  defaultActiveDep: '29',
  defaultActiveArr: '29',
  boundsRadiusM: 1950,
  runways: [
    {
      id: '11/29',
      widthM: 45,
      lengthM: 2800,
      nodeIds: ['RWY11_THR', 'RWY_G', 'RWY_E', 'RWY_D', 'RWY_A1', 'RWY29_THR'],
      ends: [
        {
          designator: '11',
          headingDeg: 111,
          thresholdNodeId: 'RWY11_THR',
          toraM: 2800,
          ldaM: 2800,
          ilsAvailable: false,
          preferredOps: 'BOTH',
        },
        {
          designator: '29',
          headingDeg: 291,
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
      name: 'APRON 1 / TERMINAL T2',
      polygon: [
        [-275, 535],
        [900, 80],
        [950, 320],
        [-225, 755],
      ],
    },
  ],
  buildings: [
    {
      name: 'TERMINAL T2',
      polygon: [
        [-225, 710],
        [450, 450],
        [490, 560],
        [-185, 820],
      ],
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
      description: 'Silniejszy wiatr zachodni i mieszane stanowiska: bramki 1–5 wymagają PSHBK, a stanowiska 31–33 ruszają na komendę START.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 295,
      windSpeedKt: 16,
      windGustKt: 24,
      activeDep: '29',
      activeArr: '29',
      initialDepartures: 3,
      initialArrivals: 2,
    },
    {
      id: 'epgd_rwy11_rapid',
      title: 'Wiatr wschodni — podejście na RWY 11',
      description: 'Lądowania na pas 11 z szybkimi zjazdami D i A1 oraz kołowaniem przez A/L/M.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 110,
      windSpeedKt: 13,
      windGustKt: 19,
      activeDep: '11',
      activeArr: '11',
      initialDepartures: 2,
      initialArrivals: 2,
    },
  ],
};
