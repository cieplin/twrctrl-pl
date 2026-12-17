import { EPWA } from './epwa.ts';
import { EPKK } from './epkk.ts';
import { EPGD } from './epgd.ts';
import type { AirportConfig } from './types.ts';

export const AIRPORTS: Record<string, AirportConfig> = {
  EPWA,
  EPKK,
  EPGD,
};

export const AIRPORT_LIST: AirportConfig[] = [EPWA, EPKK, EPGD];

export function getAirport(icao: string): AirportConfig {
  return AIRPORTS[icao.toUpperCase()] ?? EPWA;
}
