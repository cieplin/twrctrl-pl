import type { AirportConfig, AirportEdge, AirportNode } from './types.ts';

// EPKK Kraków-Balice: single runway 07/25 (2550m x 60m, heading 072° / 252°)
// u(072°) = (0.95106, 0.30902), normal NNW = (-0.30902, 0.95106)
const nodes: AirportNode[] = [
  // === RUNWAY 07/25 CENTERLINE ===
  { id: 'RWY07_THR', x: -1212, y: -394, kind: 'runway_entry', runwayEnd: '07', label: '07' },
  { id: 'RWY_D', x: -737, y: -239, kind: 'runway_entry', label: 'D' },
  { id: 'RWY_C', x: -261, y: -85, kind: 'runway_entry', label: 'C' },
  { id: 'RWY_B2', x: 262, y: 85, kind: 'runway_entry', label: 'B2' },
  { id: 'RWY_G', x: 785, y: 255, kind: 'runway_entry', label: 'G' },
  { id: 'RWY25_THR', x: 1213, y: 394, kind: 'runway_entry', runwayEnd: '25', label: '25' },

  // === HOLD SHORT NODES FOR RWY 07/25 ===
  { id: 'HS_07_E', x: -1238, y: -313, kind: 'hold_short', runwayGuard: '07/25', label: 'E' },
  { id: 'HS_07_D', x: -763, y: -158, kind: 'hold_short', runwayGuard: '07/25', label: 'D' },
  { id: 'HS_C', x: -287, y: -4, kind: 'hold_short', runwayGuard: '07/25', label: 'C' },
  { id: 'HS_B2', x: 236, y: 166, kind: 'hold_short', runwayGuard: '07/25', label: 'B2' },
  { id: 'HS_25_G', x: 759, y: 336, kind: 'hold_short', runwayGuard: '07/25', label: 'G' },
  { id: 'HS_25_F', x: 1187, y: 475, kind: 'hold_short', runwayGuard: '07/25', label: 'F' },

  // === PARALLEL TAXIWAY A (NORTH OF RUNWAY, +200m NNW) ===
  { id: 'A_E', x: -1274, y: -204, kind: 'intersection', label: 'A' },
  { id: 'A_D', x: -799, y: -49, kind: 'intersection', label: 'A' },
  { id: 'A_C', x: -323, y: 105, kind: 'intersection', label: 'A' },
  { id: 'A_B2', x: 200, y: 275, kind: 'intersection', label: 'A' },
  { id: 'A_G', x: 723, y: 445, kind: 'intersection', label: 'A' },
  { id: 'A_F', x: 1151, y: 584, kind: 'intersection', label: 'A' },

  // === APRON TAXIWAYS Z1 / Z2 / T ===
  { id: 'Z_W', x: -150, y: 315, kind: 'intersection', label: 'Z1' },
  { id: 'Z_M', x: 220, y: 435, kind: 'intersection', label: 'Z2' },
  { id: 'Z_E', x: 580, y: 550, kind: 'intersection', label: 'Z3' },
  { id: 'T_W', x: -580, y: 165, kind: 'intersection', label: 'T' },

  // === PASSENGER GATES 1..6 (PUSHBACK REQUIRED) ===
  {
    id: 'GATE_1',
    x: -185,
    y: 445,
    kind: 'stand',
    label: 'GATE 1',
    standInfo: {
      label: 'GATE 1',
      kind: 'GATE',
      number: '1',
      headingDeg: 342,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'S'],
      maxClass: 'C',
      apronTaxiway: 'Z1',
    },
  },
  {
    id: 'GATE_2',
    x: -75,
    y: 480,
    kind: 'stand',
    label: 'GATE 2',
    standInfo: {
      label: 'GATE 2',
      kind: 'GATE',
      number: '2',
      headingDeg: 342,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'S'],
      maxClass: 'C',
      apronTaxiway: 'Z1',
    },
  },
  {
    id: 'GATE_3',
    x: 110,
    y: 540,
    kind: 'stand',
    label: 'GATE 3',
    standInfo: {
      label: 'GATE 3',
      kind: 'GATE',
      number: '3',
      headingDeg: 342,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'S'],
      maxClass: 'C',
      apronTaxiway: 'Z2',
    },
  },
  {
    id: 'GATE_4',
    x: 230,
    y: 580,
    kind: 'stand',
    label: 'GATE 4',
    standInfo: {
      label: 'GATE 4',
      kind: 'GATE',
      number: '4',
      headingDeg: 342,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'S'],
      maxClass: 'D',
      apronTaxiway: 'Z2',
    },
  },
  {
    id: 'GATE_5',
    x: 420,
    y: 640,
    kind: 'stand',
    label: 'GATE 5',
    standInfo: {
      label: 'GATE 5',
      kind: 'GATE',
      number: '5',
      headingDeg: 342,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'S'],
      maxClass: 'C',
      apronTaxiway: 'Z3',
    },
  },
  {
    id: 'GATE_6',
    x: 545,
    y: 680,
    kind: 'stand',
    label: 'GATE 6',
    standInfo: {
      label: 'GATE 6',
      kind: 'GATE',
      number: '6',
      headingDeg: 342,
      pushbackRequired: true,
      pushbackFacings: ['E', 'W', 'S'],
      maxClass: 'C',
      apronTaxiway: 'Z3',
    },
  },

  // === REMOTE / MILITARY STANDS (SELF-MANEUVERING START) ===
  {
    id: 'STAND_11',
    x: -690,
    y: 280,
    kind: 'stand',
    label: 'STAND 11',
    standInfo: {
      label: 'STAND 11',
      kind: 'STAND',
      number: '11',
      headingDeg: 162,
      pushbackRequired: false,
      maxClass: 'C',
      apronTaxiway: 'T',
    },
  },
  {
    id: 'STAND_12',
    x: -560,
    y: 320,
    kind: 'stand',
    label: 'STAND 12',
    standInfo: {
      label: 'STAND 12',
      kind: 'STAND',
      number: '12',
      headingDeg: 162,
      pushbackRequired: false,
      maxClass: 'C',
      apronTaxiway: 'T',
    },
  },
];

const edges: AirportEdge[] = [
  // === RUNWAY 07/25 ===
  { id: 'r_1', from: 'RWY07_THR', to: 'RWY_D', type: 'runway', name: '07/25', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_2', from: 'RWY_D', to: 'RWY_C', type: 'runway', name: '07/25', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_3', from: 'RWY_C', to: 'RWY_B2', type: 'runway', name: '07/25', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_4', from: 'RWY_B2', to: 'RWY_G', type: 'runway', name: '07/25', maxSpeedKts: 165, bidirectional: true },
  { id: 'r_5', from: 'RWY_G', to: 'RWY25_THR', type: 'runway', name: '07/25', maxSpeedKts: 165, bidirectional: true },

  // === CONNECTORS ===
  { id: 'c_e_r', from: 'RWY07_THR', to: 'HS_07_E', type: 'taxiway', name: 'E', maxSpeedKts: 20, bidirectional: true },
  { id: 'c_e_t', from: 'HS_07_E', to: 'A_E', type: 'taxiway', name: 'E', maxSpeedKts: 22, bidirectional: true },

  { id: 'c_d_r', from: 'RWY_D', to: 'HS_07_D', type: 'taxiway', name: 'D', maxSpeedKts: 35, bidirectional: true, rapidExitFor: '25' },
  { id: 'c_d_t', from: 'HS_07_D', to: 'A_D', type: 'taxiway', name: 'D', maxSpeedKts: 25, bidirectional: true },

  { id: 'c_c_r', from: 'RWY_C', to: 'HS_C', type: 'taxiway', name: 'C', maxSpeedKts: 30, bidirectional: true },
  { id: 'c_c_t', from: 'HS_C', to: 'A_C', type: 'taxiway', name: 'C', maxSpeedKts: 25, bidirectional: true },

  { id: 'c_b2_r', from: 'RWY_B2', to: 'HS_B2', type: 'taxiway', name: 'B2', maxSpeedKts: 40, bidirectional: true, rapidExitFor: '07' },
  { id: 'c_b2_t', from: 'HS_B2', to: 'A_B2', type: 'taxiway', name: 'B2', maxSpeedKts: 28, bidirectional: true },

  { id: 'c_g_r', from: 'RWY_G', to: 'HS_25_G', type: 'taxiway', name: 'G', maxSpeedKts: 25, bidirectional: true },
  { id: 'c_g_t', from: 'HS_25_G', to: 'A_G', type: 'taxiway', name: 'G', maxSpeedKts: 25, bidirectional: true },

  { id: 'c_f_r', from: 'RWY25_THR', to: 'HS_25_F', type: 'taxiway', name: 'F', maxSpeedKts: 22, bidirectional: true },
  { id: 'c_f_t', from: 'HS_25_F', to: 'A_F', type: 'taxiway', name: 'F', maxSpeedKts: 22, bidirectional: true },

  // === PARALLEL TAXIWAY A ===
  { id: 'a_1', from: 'A_E', to: 'A_D', type: 'taxiway', name: 'A', maxSpeedKts: 26, bidirectional: true },
  { id: 'a_2', from: 'A_D', to: 'A_C', type: 'taxiway', name: 'A', maxSpeedKts: 26, bidirectional: true },
  { id: 'a_3', from: 'A_C', to: 'A_B2', type: 'taxiway', name: 'A', maxSpeedKts: 26, bidirectional: true },
  { id: 'a_4', from: 'A_B2', to: 'A_G', type: 'taxiway', name: 'A', maxSpeedKts: 26, bidirectional: true },
  { id: 'a_5', from: 'A_G', to: 'A_F', type: 'taxiway', name: 'A', maxSpeedKts: 26, bidirectional: true },

  // === APRON LANES Z1 / Z2 / Z3 & T ===
  { id: 'z1_a', from: 'A_C', to: 'Z_W', type: 'taxiway', name: 'Z1', maxSpeedKts: 18, bidirectional: true },
  { id: 'z2_a', from: 'A_B2', to: 'Z_M', type: 'taxiway', name: 'Z2', maxSpeedKts: 18, bidirectional: true },
  { id: 'z3_a', from: 'A_G', to: 'Z_E', type: 'taxiway', name: 'Z3', maxSpeedKts: 18, bidirectional: true },
  { id: 'z_12', from: 'Z_W', to: 'Z_M', type: 'apron', name: 'Z2', maxSpeedKts: 16, bidirectional: true },
  { id: 'z_23', from: 'Z_M', to: 'Z_E', type: 'apron', name: 'Z3', maxSpeedKts: 16, bidirectional: true },

  { id: 't_ad', from: 'A_D', to: 'T_W', type: 'taxiway', name: 'T', maxSpeedKts: 18, bidirectional: true },
  { id: 't_ac', from: 'A_C', to: 'T_W', type: 'taxiway', name: 'T', maxSpeedKts: 18, bidirectional: true },

  // === GATES & STANDS ===
  { id: 'g1', from: 'GATE_1', to: 'Z_W', type: 'apron', name: 'Z1', maxSpeedKts: 10, bidirectional: true },
  { id: 'g2', from: 'GATE_2', to: 'Z_W', type: 'apron', name: 'Z1', maxSpeedKts: 10, bidirectional: true },
  { id: 'g3', from: 'GATE_3', to: 'Z_M', type: 'apron', name: 'Z2', maxSpeedKts: 10, bidirectional: true },
  { id: 'g4', from: 'GATE_4', to: 'Z_M', type: 'apron', name: 'Z2', maxSpeedKts: 10, bidirectional: true },
  { id: 'g5', from: 'GATE_5', to: 'Z_E', type: 'apron', name: 'Z3', maxSpeedKts: 10, bidirectional: true },
  { id: 'g6', from: 'GATE_6', to: 'Z_E', type: 'apron', name: 'Z3', maxSpeedKts: 10, bidirectional: true },
  { id: 's11', from: 'STAND_11', to: 'T_W', type: 'apron', name: 'T', maxSpeedKts: 12, bidirectional: true },
  { id: 's12', from: 'STAND_12', to: 'T_W', type: 'apron', name: 'T', maxSpeedKts: 12, bidirectional: true },
];

export const EPKK: AirportConfig = {
  icao: 'EPKK',
  iata: 'KRK',
  name: 'Kraków-Balice im. Jana Pawła II',
  shortName: 'Kraków-Balice',
  city: 'Kraków',
  elevationFt: 792,
  towerFreq: '123.255',
  groundFreq: '121.980',
  atisFreq: '126.130',
  towerCallsignEn: 'Krakow Tower',
  towerCallsignPl: 'Kraków Wieża',
  procedureStyle: 'EU',
  defaultWind: { dirDeg: 250, speedKt: 10, gustKt: 14 },
  defaultActiveDep: '25',
  defaultActiveArr: '25',
  boundsRadiusM: 1850,
  runways: [
    {
      id: '07/25',
      widthM: 60,
      lengthM: 2550,
      nodeIds: ['RWY07_THR', 'RWY_D', 'RWY_C', 'RWY_B2', 'RWY_G', 'RWY25_THR'],
      ends: [
        {
          designator: '07',
          headingDeg: 72,
          thresholdNodeId: 'RWY07_THR',
          toraM: 2550,
          ldaM: 2550,
          ilsAvailable: false,
          preferredOps: 'BOTH',
        },
        {
          designator: '25',
          headingDeg: 252,
          thresholdNodeId: 'RWY25_THR',
          toraM: 2550,
          ldaM: 2550,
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
      name: 'APRON BALICE',
      polygon: [
        [-280, 340],
        [660, 645],
        [620, 745],
        [-310, 445],
      ],
    },
    {
      name: 'APRON WEST',
      polygon: [
        [-760, 175],
        [-490, 260],
        [-525, 365],
        [-795, 280],
      ],
    },
  ],
  buildings: [
    {
      name: 'TERMINAL BALICE',
      polygon: [
        [-230, 520],
        [610, 790],
        [575, 895],
        [-265, 625],
      ],
    },
  ],
  operators: [
    { icao: 'RYR', weight: 40 },
    { icao: 'WZZ', weight: 20 },
    { icao: 'LOT', weight: 18 },
    { icao: 'DLH', weight: 8 },
    { icao: 'EZY', weight: 6 },
    { icao: 'FIN', weight: 4 },
    { icao: 'PLF', weight: 4 },
  ],
  scenarios: [
    {
      id: 'epkk_rwy25_rush',
      title: 'Popołudniowa fala na RWY 25',
      description: 'Jeden pas, szybkie odloty Ryanair/Wizz Air i podejścia ILS na pas 25. Sekwencjonuj starty między przylotami używając LINE UP BHND.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 250,
      windSpeedKt: 11,
      windGustKt: 16,
      activeDep: '25',
      activeArr: '25',
      initialDepartures: 3,
      initialArrivals: 2,
    },
    {
      id: 'epkk_rwy07_crosswind',
      title: 'Odwrócony kierunek RWY 07',
      description: 'Wiatr wschodni wymusza operacje na pas 07 bez pełnego ILS. Zarządzaj zjazdem B2 i ruchem wojskowym ze stanowisk 11/12.',
      trafficLevel: 'normal',
      durationMin: 30,
      windDirDeg: 85,
      windSpeedKt: 14,
      windGustKt: 21,
      activeDep: '07',
      activeArr: '07',
      initialDepartures: 2,
      initialArrivals: 2,
    },
  ],
};
