import type { AircraftSizeClass } from './airports/types.ts';

export interface AirlineDef {
  icao: string;
  name: string;
  telephony: string;
  telephonyPl: string;
  fleet: string[];
  color: string;
  voiceRegion: 'pl' | 'en' | 'de' | 'eu' | 'intl';
}

export interface AircraftTypeSpec {
  icao: string;
  name: string;
  wtc: 'L' | 'M' | 'H';
  sizeClass: AircraftSizeClass;
  wingspanM: number;
  lengthM: number;
  approachKts: number;
  minApproachKts: number;
  takeoffRunM: number;
  landingRollM: number;
  taxiKts: number;
  accelerationMps2: number;
  decelerationMps2: number;
}

export const AIRCRAFT_TYPES: Record<string, AircraftTypeSpec> = {
  C172: {
    icao: 'C172',
    name: 'Cessna 172 Skyhawk',
    wtc: 'L',
    sizeClass: 'C',
    wingspanM: 11,
    lengthM: 8.3,
    approachKts: 75,
    minApproachKts: 65,
    takeoffRunM: 480,
    landingRollM: 420,
    taxiKts: 15,
    accelerationMps2: 1.8,
    decelerationMps2: 2.4,
  },
  AT76: {
    icao: 'AT76',
    name: 'ATR 72-600',
    wtc: 'M',
    sizeClass: 'C',
    wingspanM: 27,
    lengthM: 27.2,
    approachKts: 116,
    minApproachKts: 105,
    takeoffRunM: 1150,
    landingRollM: 950,
    taxiKts: 20,
    accelerationMps2: 1.9,
    decelerationMps2: 2.3,
  },
  E195: {
    icao: 'E195',
    name: 'Embraer E195',
    wtc: 'M',
    sizeClass: 'C',
    wingspanM: 28.7,
    lengthM: 38.6,
    approachKts: 132,
    minApproachKts: 120,
    takeoffRunM: 1550,
    landingRollM: 1250,
    taxiKts: 22,
    accelerationMps2: 2.2,
    decelerationMps2: 2.5,
  },
  A320: {
    icao: 'A320',
    name: 'Airbus A320neo',
    wtc: 'M',
    sizeClass: 'C',
    wingspanM: 35.8,
    lengthM: 37.6,
    approachKts: 136,
    minApproachKts: 124,
    takeoffRunM: 1750,
    landingRollM: 1380,
    taxiKts: 22,
    accelerationMps2: 2.1,
    decelerationMps2: 2.4,
  },
  A321: {
    icao: 'A321',
    name: 'Airbus A321neo',
    wtc: 'M',
    sizeClass: 'C',
    wingspanM: 35.8,
    lengthM: 44.5,
    approachKts: 142,
    minApproachKts: 129,
    takeoffRunM: 1980,
    landingRollM: 1520,
    taxiKts: 21,
    accelerationMps2: 2.0,
    decelerationMps2: 2.3,
  },
  B738: {
    icao: 'B738',
    name: 'Boeing 737-800',
    wtc: 'M',
    sizeClass: 'C',
    wingspanM: 35.8,
    lengthM: 39.5,
    approachKts: 140,
    minApproachKts: 127,
    takeoffRunM: 1920,
    landingRollM: 1480,
    taxiKts: 22,
    accelerationMps2: 2.1,
    decelerationMps2: 2.4,
  },
  B788: {
    icao: 'B788',
    name: 'Boeing 787-8 Dreamliner',
    wtc: 'H',
    sizeClass: 'E',
    wingspanM: 60.1,
    lengthM: 56.7,
    approachKts: 146,
    minApproachKts: 133,
    takeoffRunM: 2450,
    landingRollM: 1750,
    taxiKts: 19,
    accelerationMps2: 1.9,
    decelerationMps2: 2.1,
  },
  B77W: {
    icao: 'B77W',
    name: 'Boeing 777-300ER',
    wtc: 'H',
    sizeClass: 'E',
    wingspanM: 64.8,
    lengthM: 73.9,
    approachKts: 150,
    minApproachKts: 136,
    takeoffRunM: 2780,
    landingRollM: 1920,
    taxiKts: 18,
    accelerationMps2: 1.85,
    decelerationMps2: 2.0,
  },
};

export const AIRLINES: Record<string, AirlineDef> = {
  LOT: {
    icao: 'LOT',
    name: 'LOT Polish Airlines',
    telephony: 'LOT',
    telephonyPl: 'LOT',
    fleet: ['E195', 'B738', 'B788'],
    color: '#38bdf8',
    voiceRegion: 'pl',
  },
  RYR: {
    icao: 'RYR',
    name: 'Ryanair / Buzz',
    telephony: 'Ryanair',
    telephonyPl: 'Ryanair',
    fleet: ['B738'],
    color: '#fbbf24',
    voiceRegion: 'eu',
  },
  WZZ: {
    icao: 'WZZ',
    name: 'Wizz Air',
    telephony: 'Wizzair',
    telephonyPl: 'Wizz Air',
    fleet: ['A320', 'A321'],
    color: '#f472b6',
    voiceRegion: 'eu',
  },
  ENT: {
    icao: 'ENT',
    name: 'Enter Air',
    telephony: 'Enterair',
    telephonyPl: 'Enter Air',
    fleet: ['B738'],
    color: '#fb923c',
    voiceRegion: 'pl',
  },
  DLH: {
    icao: 'DLH',
    name: 'Lufthansa',
    telephony: 'Lufthansa',
    telephonyPl: 'Lufthansa',
    fleet: ['A320', 'A321'],
    color: '#facc15',
    voiceRegion: 'de',
  },
  SAS: {
    icao: 'SAS',
    name: 'Scandinavian Airlines',
    telephony: 'Scandinavian',
    telephonyPl: 'Scandinavian',
    fleet: ['A320', 'E195'],
    color: '#93c5fd',
    voiceRegion: 'eu',
  },
  KLM: {
    icao: 'KLM',
    name: 'KLM Royal Dutch',
    telephony: 'KLM',
    telephonyPl: 'KLM',
    fleet: ['E195', 'B738'],
    color: '#22d3ee',
    voiceRegion: 'eu',
  },
  AFR: {
    icao: 'AFR',
    name: 'Air France',
    telephony: 'Air France',
    telephonyPl: 'Air France',
    fleet: ['A320', 'A321'],
    color: '#60a5fa',
    voiceRegion: 'eu',
  },
  BAW: {
    icao: 'BAW',
    name: 'British Airways',
    telephony: 'Speedbird',
    telephonyPl: 'Speedbird',
    fleet: ['A320', 'A321'],
    color: '#38bdf8',
    voiceRegion: 'en',
  },
  EZY: {
    icao: 'EZY',
    name: 'easyJet',
    telephony: 'Easy',
    telephonyPl: 'Easy',
    fleet: ['A320'],
    color: '#fb923c',
    voiceRegion: 'en',
  },
  NOR: {
    icao: 'NOR',
    name: 'Norwegian',
    telephony: 'Nor Shuttle',
    telephonyPl: 'Nor Shuttle',
    fleet: ['B738'],
    color: '#f87171',
    voiceRegion: 'eu',
  },
  FIN: {
    icao: 'FIN',
    name: 'Finnair',
    telephony: 'Finnair',
    telephonyPl: 'Finnair',
    fleet: ['AT76', 'E195', 'A320'],
    color: '#bae6fd',
    voiceRegion: 'eu',
  },
  UAE: {
    icao: 'UAE',
    name: 'Emirates',
    telephony: 'Emirates',
    telephonyPl: 'Emirates',
    fleet: ['B77W'],
    color: '#fcd34d',
    voiceRegion: 'intl',
  },
  QTR: {
    icao: 'QTR',
    name: 'Qatar Airways',
    telephony: 'Qatari',
    telephonyPl: 'Qatari',
    fleet: ['B788', 'A320'],
    color: '#c084fc',
    voiceRegion: 'intl',
  },
  PLF: {
    icao: 'PLF',
    name: 'Polish Air Force',
    telephony: 'Polish Airforce',
    telephonyPl: 'Polish Airforce',
    fleet: ['AT76', 'B738'],
    color: '#94a3b8',
    voiceRegion: 'pl',
  },
  SP: {
    icao: 'SP',
    name: 'General Aviation PL',
    telephony: 'Sierra Papa',
    telephonyPl: 'Sierra Papa',
    fleet: ['C172'],
    color: '#a3e635',
    voiceRegion: 'pl',
  },
};

export const WAKE_SEPARATION_SEC: Record<'L' | 'M' | 'H', Record<'L' | 'M' | 'H', number>> = {
  H: { H: 90, M: 120, L: 150 },
  M: { H: 60, M: 60, L: 120 },
  L: { H: 60, M: 60, L: 60 },
};

export const RADAR_WAKE_SEPARATION_NM: Record<'L' | 'M' | 'H', Record<'L' | 'M' | 'H', number>> = {
  H: { H: 4, M: 5, L: 6 },
  M: { H: 3, M: 3, L: 5 },
  L: { H: 3, M: 3, L: 3 },
};
