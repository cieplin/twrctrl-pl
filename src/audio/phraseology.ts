import { AIRLINES } from '../data/airlines.ts';
import { findRunwayEnd, type AirportConfig } from '../data/airports/types.ts';
import type { Aircraft, ParsedCommand, RadioMessage, SimState, WeatherState } from '../sim/types.ts';

const NATO_EN: Record<string, string> = {
  A: 'Alpha', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot',
  G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliet', K: 'Kilo', L: 'Lima',
  M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo',
  S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray',
  Y: 'Yankee', Z: 'Zulu',
};

const NATO_PL: Record<string, string> = {
  A: 'Alfa', B: 'Brawo', C: 'Czarli', D: 'Delta', E: 'Eko', F: 'Fokstrot',
  G: 'Golf', H: 'Hotel', I: 'India', J: 'Dżuliet', K: 'Kilo', L: 'Lima',
  M: 'Majk', N: 'Nowember', O: 'Oskar', P: 'Papa', Q: 'Kłebek', R: 'Romeo',
  S: 'Siera', T: 'Tango', U: 'Juniform', V: 'Wiktor', W: 'Łyski', X: 'Eksrej',
  Y: 'Janki', Z: 'Zulu',
};

const DIGITS_EN: Record<string, string> = {
  '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
  '5': 'fife', '6': 'six', '7': 'seven', '8': 'eight', '9': 'niner',
};

const DIGITS_PL: Record<string, string> = {
  '0': 'zero', '1': 'jeden', '2': 'dwa', '3': 'trzy', '4': 'cztery',
  '5': 'pięć', '6': 'sześć', '7': 'siedem', '8': 'osiem', '9': 'dziewięć',
};

export function spellDigits(text: string, lang: 'en' | 'pl'): string {
  const dict = lang === 'pl' ? DIGITS_PL : DIGITS_EN;
  const nato = lang === 'pl' ? NATO_PL : NATO_EN;
  return text
    .toUpperCase()
    .split('')
    .map((ch) => {
      if (dict[ch]) return dict[ch];
      if (nato[ch]) return nato[ch];
      return ch;
    })
    .join(' ');
}

export function callsignToSpoken(callsign: string, airlineIcao: string, lang: 'en' | 'pl'): string {
  const airline = AIRLINES[airlineIcao];
  if (callsign.startsWith('SP-')) {
    return spellDigits(callsign.replace('-', ''), lang);
  }
  const tel = airline
    ? lang === 'pl'
      ? airline.telephonyPl
      : airline.telephony
    : airlineIcao;
  const suffix = callsign.slice(airlineIcao.length);
  return `${tel} ${spellDigits(suffix, lang)}`.trim();
}

export function runwayToSpoken(rwy: string, lang: 'en' | 'pl'): string {
  const clean = rwy.toUpperCase().replace(/[^0-9LRC]/g, '');
  const parts: string[] = [];
  for (const ch of clean) {
    if (ch === 'L') parts.push(lang === 'pl' ? 'lewy' : 'left');
    else if (ch === 'R') parts.push(lang === 'pl' ? 'prawy' : 'right');
    else if (ch === 'C') parts.push(lang === 'pl' ? 'centralny' : 'center');
    else if (DIGITS_EN[ch]) parts.push((lang === 'pl' ? DIGITS_PL : DIGITS_EN)[ch]);
  }
  return parts.join(' ');
}

export function taxiwaysToSpoken(vias: string[], lang: 'en' | 'pl'): string {
  return vias.map((v) => spellDigits(v, lang)).join(', ');
}

export function cardinalToSpoken(dir: string, lang: 'en' | 'pl'): string {
  const enMap: Record<string, string> = {
    N: 'north', NE: 'northeast', E: 'east', SE: 'southeast',
    S: 'south', SW: 'southwest', W: 'west', NW: 'northwest',
  };
  const plMap: Record<string, string> = {
    N: 'północ', NE: 'północny wschód', E: 'wschód', SE: 'południowy wschód',
    S: 'południe', SW: 'południowy zachód', W: 'zachód', NW: 'północny zachód',
  };
  const u = dir.toUpperCase();
  return lang === 'pl' ? plMap[u] ?? u : enMap[u] ?? u;
}

let radioSeq = 1;

export function makeRadioMessage(
  simTimeSec: number,
  speaker: 'TOWER' | 'PILOT',
  ac: Aircraft,
  displayText: string,
  spokenTextEn: string,
  spokenTextPl: string,
  urgent = false
): RadioMessage {
  return {
    id: `rad_${radioSeq++}`,
    simTimeSec,
    speaker,
    callsign: ac.callsign,
    airlineIcao: ac.airlineIcao,
    displayText,
    spokenTextEn,
    spokenTextPl,
    urgent,
    voicePitch: speaker === 'TOWER' ? 0.98 : ac.voicePitch,
    voiceRate: speaker === 'TOWER' ? 1.12 : ac.voiceRate,
    voiceSeed: speaker === 'TOWER' ? 0 : ac.voiceSeed,
  };
}

export function createPilotInitialCall(
  sim: SimState,
  ac: Aircraft,
  event: 'PUSH_OR_START' | 'READY_TAXI' | 'HOLDING_SHORT' | 'FINAL' | 'VACATING' | 'GO_AROUND'
): RadioMessage {
  const csEn = callsignToSpoken(ac.callsign, ac.airlineIcao, 'en');
  const csPl = callsignToSpoken(ac.callsign, ac.airlineIcao, 'pl');
  const twrEn = sim.airport.towerCallsignEn;
  const twrPl = sim.airport.towerCallsignPl;
  const rwyEn = runwayToSpoken(ac.assignedRunway, 'en');
  const rwyPl = runwayToSpoken(ac.assignedRunway, 'pl');

  switch (event) {
    case 'PUSH_OR_START':
      if (ac.pushbackRequired) {
        return makeRadioMessage(
          sim.simTimeSec,
          'PILOT',
          ac,
          `${twrEn}, ${ac.callsign}, ${ac.standLabel}, request pushback and start-up.`,
          `${twrEn}, ${csEn}, ${ac.standLabel.toLowerCase()}, request pushback and start up.`,
          `${twrPl}, ${csPl}, stanowisko ${spellDigits(ac.standLabel.replace(/\D+/g, ''), 'pl')}, proszę o zgodę na wypychanie i uruchomienie.`
        );
      }
      return makeRadioMessage(
        sim.simTimeSec,
        'PILOT',
        ac,
        `${twrEn}, ${ac.callsign}, ${ac.standLabel}, request start-up.`,
        `${twrEn}, ${csEn}, ${ac.standLabel.toLowerCase()}, request start up.`,
        `${twrPl}, ${csPl}, stanowisko ${spellDigits(ac.standLabel.replace(/\D+/g, ''), 'pl')}, proszę o uruchomienie silników.`
      );

    case 'READY_TAXI':
      return makeRadioMessage(
        sim.simTimeSec,
        'PILOT',
        ac,
        `${ac.callsign}, ready to taxi.`,
        `${twrEn}, ${csEn}, ready to taxi.`,
        `${twrPl}, ${csPl}, gotowy do kołowania.`
      );

    case 'HOLDING_SHORT':
      return makeRadioMessage(
        sim.simTimeSec,
        'PILOT',
        ac,
        `${ac.callsign}, holding short runway ${ac.assignedRunway}, ready for departure.`,
        `${twrEn}, ${csEn}, holding short runway ${rwyEn}, ready for departure.`,
        `${twrPl}, ${csPl}, przed pasem ${rwyPl}, gotowy do odlotu.`
      );

    case 'FINAL':
      return makeRadioMessage(
        sim.simTimeSec,
        'PILOT',
        ac,
        `${twrEn}, ${ac.callsign}, established ILS runway ${ac.assignedRunway}, ${ac.distanceNm.toFixed(0)} miles.`,
        `${twrEn}, ${csEn}, established final runway ${rwyEn}, ${spellDigits(ac.distanceNm.toFixed(0), 'en')} miles.`,
        `${twrPl}, ${csPl}, na prostej do pasa ${rwyPl}, ${spellDigits(ac.distanceNm.toFixed(0), 'pl')} mile.`
      );

    case 'VACATING':
      return makeRadioMessage(
        sim.simTimeSec,
        'PILOT',
        ac,
        `${ac.callsign}, runway ${ac.assignedRunway} vacated.`,
        `${csEn}, runway ${rwyEn} vacated, request taxi to ${ac.standLabel.toLowerCase()}.`,
        `${csPl}, pas ${rwyPl} zwolniony, proszę kołowanie do ${ac.standLabel.toLowerCase()}.`
      );

    case 'GO_AROUND':
      return makeRadioMessage(
        sim.simTimeSec,
        'PILOT',
        ac,
        `${ac.callsign}, going around!`,
        `${twrEn}, ${csEn}, going around!`,
        `${twrPl}, ${csPl}, odchodzimy na drugi krąg!`,
        true
      );
  }
}

export function createClearanceAndReadback(
  sim: SimState,
  ac: Aircraft,
  cmd: ParsedCommand,
  weather: WeatherState,
  extraInfo?: { seqNumber?: number; routeEdges?: string[] }
): { atc: RadioMessage; readback: RadioMessage } {
  const csEn = callsignToSpoken(ac.callsign, ac.airlineIcao, 'en');
  const csPl = callsignToSpoken(ac.callsign, ac.airlineIcao, 'pl');
  const twrEn = sim.airport.towerCallsignEn;
  const twrPl = sim.airport.towerCallsignPl;
  const windDirEn = spellDigits(String(Math.round(weather.windDirDeg / 10) * 10).padStart(3, '0'), 'en');
  const windDirPl = spellDigits(String(Math.round(weather.windDirDeg / 10) * 10).padStart(3, '0'), 'pl');
  const windSpdEn = spellDigits(String(weather.windSpeedKt), 'en');
  const windSpdPl = spellDigits(String(weather.windSpeedKt), 'pl');

  let dispAtc = '';
  let enAtc = '';
  let plAtc = '';
  let dispRb = '';
  let enRb = '';
  let plRb = '';

  switch (cmd.kind) {
    case 'PSHBK': {
      const dirEn = cardinalToSpoken(cmd.facing, 'en');
      const dirPl = cardinalToSpoken(cmd.facing, 'pl');
      dispAtc = `${ac.callsign}, pushback approved facing ${cmd.facing}, QNH ${weather.qnhHpa}.`;
      enAtc = `${csEn}, ${twrEn}, pushback and start approved facing ${dirEn}.`;
      plAtc = `${csPl}, ${twrPl}, zgoda na wypychanie i uruchomienie dziobem na ${dirPl}.`;
      dispRb = `Pushback approved facing ${cmd.facing}, ${ac.callsign}.`;
      enRb = `Pushback approved facing ${dirEn}, ${csEn}.`;
      plRb = `Wypychanie dziobem na ${dirPl}, ${csPl}.`;
      break;
    }
    case 'PSHBK_GATE': {
      dispAtc = `${ac.callsign}, push back into ${ac.standLabel}.`;
      enAtc = `${csEn}, pull back to ${ac.standLabel.toLowerCase()}.`;
      plAtc = `${csPl}, powrót na stanowisko.`;
      dispRb = `Pulling back to stand, ${ac.callsign}.`;
      enRb = `Pulling back to stand, ${csEn}.`;
      plRb = `Wracamy na stanowisko, ${csPl}.`;
      break;
    }
    case 'START': {
      dispAtc = `${ac.callsign}, start-up approved, report ready to taxi.`;
      enAtc = `${csEn}, start up approved, report ready to taxi.`;
      plAtc = `${csPl}, zgoda na uruchomienie silników, zgłoś gotowość do kołowania.`;
      dispRb = `Start-up approved, ${ac.callsign}.`;
      enRb = `Start up approved, ${csEn}.`;
      plRb = `Zgoda na uruchomienie, ${csPl}.`;
      break;
    }
    case 'STBY': {
      dispAtc = `${ac.callsign}, stand by.`;
      enAtc = `${csEn}, stand by.`;
      plAtc = `${csPl}, czekaj.`;
      dispRb = `Standing by, ${ac.callsign}.`;
      enRb = `Standing by, ${csEn}.`;
      plRb = `Czekam, ${csPl}.`;
      break;
    }
    case 'TAXI_RWY': {
      const rwyEn = runwayToSpoken(cmd.runwayEnd, 'en');
      const rwyPl = runwayToSpoken(cmd.runwayEnd, 'pl');
      const vias = cmd.vias.length > 0 ? cmd.vias : (extraInfo?.routeEdges ?? []);
      const uniqueVias = vias.filter((v, idx, arr) => v !== arr[idx - 1]);
      const viaStr = uniqueVias.join(' ');
      const viaEn = taxiwaysToSpoken(uniqueVias, 'en');
      const viaPl = taxiwaysToSpoken(uniqueVias, 'pl');
      const crossText = cmd.crossings.length > 0 ? ` cross RWY ${cmd.crossings.join(' ')}` : '';
      const crossEn = cmd.crossings.length > 0 ? `, cross runway ${cmd.crossings.map((c) => runwayToSpoken(c, 'en')).join(' ')}` : '';
      const crossPl = cmd.crossings.length > 0 ? `, przetnij pas ${cmd.crossings.map((c) => runwayToSpoken(c, 'pl')).join(' ')}` : '';

      dispAtc = `${ac.callsign}, taxi holding point RWY ${cmd.runwayEnd} via ${viaStr}${crossText}.`;
      enAtc = `${csEn}, taxi to holding point runway ${rwyEn} via ${viaEn}${crossEn}.`;
      plAtc = `${csPl}, kołuj do punktu oczekiwania pasa ${rwyPl} przez ${viaPl}${crossPl}.`;
      dispRb = `Taxi holding point RWY ${cmd.runwayEnd} via ${viaStr}${crossText}, ${ac.callsign}.`;
      enRb = `Holding point runway ${rwyEn} via ${viaEn}${crossEn}, ${csEn}.`;
      plRb = `Do pasa ${rwyPl} przez ${viaPl}${crossPl}, ${csPl}.`;
      break;
    }
    case 'TAXI_STAND': {
      const vias = cmd.vias.length > 0 ? cmd.vias : (extraInfo?.routeEdges ?? []);
      const uniqueVias = vias.filter((v, idx, arr) => v !== arr[idx - 1]);
      const viaStr = uniqueVias.join(' ');
      const viaEn = taxiwaysToSpoken(uniqueVias, 'en');
      const viaPl = taxiwaysToSpoken(uniqueVias, 'pl');
      const crossEn = cmd.crossings.length > 0 ? `, cross runway ${cmd.crossings.map((c) => runwayToSpoken(c, 'en')).join(' ')}` : '';
      const crossPl = cmd.crossings.length > 0 ? `, przetnij pas ${cmd.crossings.map((c) => runwayToSpoken(c, 'pl')).join(' ')}` : '';

      dispAtc = `${ac.callsign}, taxi to ${cmd.standLabel} via ${viaStr}.`;
      enAtc = `${csEn}, taxi to ${cmd.standLabel.toLowerCase()} via ${viaEn}${crossEn}.`;
      plAtc = `${csPl}, kołuj na stanowisko ${spellDigits(cmd.standLabel.replace(/\D+/g, ''), 'pl')} przez ${viaPl}${crossPl}.`;
      dispRb = `Taxi ${cmd.standLabel} via ${viaStr}, ${ac.callsign}.`;
      enRb = `Taxi ${cmd.standLabel.toLowerCase()} via ${viaEn}${crossEn}, ${csEn}.`;
      plRb = `Na stanowisko przez ${viaPl}${crossPl}, ${csPl}.`;
      break;
    }
    case 'LINE_UP': {
      const rwyEn = runwayToSpoken(cmd.runwayEnd, 'en');
      const rwyPl = runwayToSpoken(cmd.runwayEnd, 'pl');
      if (cmd.behind) {
        dispAtc = `${ac.callsign}, behind traffic, line up and wait RWY ${cmd.runwayEnd}, behind.`;
        enAtc = `${csEn}, behind traffic, line up and wait runway ${rwyEn}, behind.`;
        plAtc = `${csPl}, za poprzedzającym ruchem zajmij pas ${rwyPl} i czekaj, za.`;
        dispRb = `Behind traffic, lining up RWY ${cmd.runwayEnd}, ${ac.callsign}.`;
        enRb = `Behind traffic, lining up runway ${rwyEn}, ${csEn}.`;
        plRb = `Za ruchem zajmujemy pas ${rwyPl}, ${csPl}.`;
      } else {
        dispAtc = `${ac.callsign}, line up and wait RWY ${cmd.runwayEnd}.`;
        enAtc = `${csEn}, line up and wait runway ${rwyEn}.`;
        plAtc = `${csPl}, zajmij pas ${rwyPl} i czekaj.`;
        dispRb = `Line up and wait RWY ${cmd.runwayEnd}, ${ac.callsign}.`;
        enRb = `Line up and wait runway ${rwyEn}, ${csEn}.`;
        plRb = `Zajmujemy pas ${rwyPl}, ${csPl}.`;
      }
      break;
    }
    case 'CLRD_TAKEOFF': {
      const rwyEn = runwayToSpoken(cmd.runwayEnd, 'en');
      const rwyPl = runwayToSpoken(cmd.runwayEnd, 'pl');
      const expdStr = cmd.expedite ? ' expedite' : '';
      const expdEn = cmd.expedite ? ', expedite' : '';
      const expdPl = cmd.expedite ? ', przyspiesz' : '';
      dispAtc = `${ac.callsign}, wind ${weather.windDirDeg}°/${weather.windSpeedKt} kt, RWY ${cmd.runwayEnd} cleared for takeoff${expdStr}.`;
      enAtc = `${csEn}, wind ${windDirEn} degrees ${windSpdEn} knots, runway ${rwyEn}, cleared for takeoff${expdEn}.`;
      plAtc = `${csPl}, wiatr ${windDirPl} stopni ${windSpdPl} węzłów, pas ${rwyPl}, zezwalam na start${expdPl}.`;
      dispRb = `Cleared for takeoff RWY ${cmd.runwayEnd}, ${ac.callsign}.`;
      enRb = `Cleared for takeoff runway ${rwyEn}, ${csEn}.`;
      plRb = `Zezwolenie na start pas ${rwyPl}, ${csPl}.`;
      break;
    }
    case 'ABORT': {
      dispAtc = `${ac.callsign}, STOP IMMEDIATELY, cancel takeoff clearance!`;
      enAtc = `${csEn}, stop immediately, cancel takeoff!`;
      plAtc = `${csPl}, zatrzymaj się natychmiast, przerywam start!`;
      dispRb = `Stopping, ${ac.callsign}!`;
      enRb = `Stopping, ${csEn}!`;
      plRb = `Hamujemy, ${csPl}!`;
      break;
    }
    case 'CONTINUE': {
      const num = extraInfo?.seqNumber ?? 1;
      dispAtc = `${ac.callsign}, continue approach RWY ${ac.assignedRunway}, number ${num}.`;
      enAtc = `${csEn}, continue approach, number ${spellDigits(String(num), 'en')}.`;
      plAtc = `${csPl}, kontynuuj podejście, numer ${spellDigits(String(num), 'pl')} do lądowania.`;
      dispRb = `Continue approach, number ${num}, ${ac.callsign}.`;
      enRb = `Continue approach, ${csEn}.`;
      plRb = `Kontynuujemy podejście, ${csPl}.`;
      break;
    }
    case 'CLRD_LAND': {
      const rwyEn = runwayToSpoken(cmd.runwayEnd, 'en');
      const rwyPl = runwayToSpoken(cmd.runwayEnd, 'pl');
      dispAtc = `${ac.callsign}, wind ${weather.windDirDeg}°/${weather.windSpeedKt} kt, RWY ${cmd.runwayEnd} cleared to land.`;
      enAtc = `${csEn}, wind ${windDirEn} degrees ${windSpdEn} knots, runway ${rwyEn}, cleared to land.`;
      plAtc = `${csPl}, wiatr ${windDirPl} stopni ${windSpdPl} węzłów, pas ${rwyPl}, zezwalam na lądowanie.`;
      dispRb = `Cleared to land RWY ${cmd.runwayEnd}, ${ac.callsign}.`;
      enRb = `Cleared to land runway ${rwyEn}, ${csEn}.`;
      plRb = `Zezwolenie na lądowanie pas ${rwyPl}, ${csPl}.`;
      break;
    }
    case 'CNCL_LAND': {
      dispAtc = `${ac.callsign}, cancel landing clearance, continue approach.`;
      enAtc = `${csEn}, cancel landing clearance, continue approach.`;
      plAtc = `${csPl}, anuluję zezwolenie na lądowanie, kontynuuj podejście.`;
      dispRb = `Continue approach, ${ac.callsign}.`;
      enRb = `Continuing approach, ${csEn}.`;
      plRb = `Kontynuujemy podejście, ${csPl}.`;
      break;
    }
    case 'EXPT_LATE': {
      dispAtc = `${ac.callsign}, continue approach, expect late landing clearance.`;
      enAtc = `${csEn}, continue approach, expect late landing clearance.`;
      plAtc = `${csPl}, kontynuuj podejście, spodziewaj się późnego zezwolenia na lądowanie.`;
      dispRb = `Expect late landing clearance, ${ac.callsign}.`;
      enRb = `Roger, ${csEn}.`;
      plRb = `Zrozumiałem, ${csPl}.`;
      break;
    }
    case 'GO_AROUND': {
      dispAtc = `${ac.callsign}, go around, climb straight ahead 2500 ft.`;
      enAtc = `${csEn}, go around, climb straight ahead.`;
      plAtc = `${csPl}, odejdź na drugi krąg, wznoszenie po prostej.`;
      dispRb = `Going around, ${ac.callsign}!`;
      enRb = `Going around, ${csEn}!`;
      plRb = `Odchodzimy na drugi krąg, ${csPl}!`;
      break;
    }
    case 'VCTE': {
      const targetDisp = cmd.exitName ? `via ${cmd.exitName}` : `first ${cmd.side?.toLowerCase() ?? 'convenient'}`;
      const targetEn = cmd.exitName ? `via ${spellDigits(cmd.exitName, 'en')}` : `first ${cmd.side?.toLowerCase() ?? 'convenient'}`;
      const targetPl = cmd.exitName ? `przez ${spellDigits(cmd.exitName, 'pl')}` : `pierwszą w ${cmd.side === 'LEFT' ? 'lewo' : 'prawo'}`;
      dispAtc = `${ac.callsign}, vacate ${targetDisp}${cmd.expedite ? ' expedite' : ''}.`;
      enAtc = `${csEn}, vacate ${targetEn}${cmd.expedite ? ', expedite' : ''}.`;
      plAtc = `${csPl}, zwolnij pas ${targetPl}${cmd.expedite ? ', przyspiesz' : ''}.`;
      dispRb = `Vacating ${targetDisp}, ${ac.callsign}.`;
      enRb = `Vacating ${targetEn}, ${csEn}.`;
      plRb = `Zwalniamy pas ${targetPl}, ${csPl}.`;
      break;
    }
    case 'MIN_SPEED': {
      dispAtc = `${ac.callsign}, reduce to minimum approach speed.`;
      enAtc = `${csEn}, reduce to minimum approach speed.`;
      plAtc = `${csPl}, zmniejsz prędkość do minimalnej podejścia.`;
      dispRb = `Minimum approach speed, ${ac.callsign}.`;
      enRb = `Minimum approach speed, ${csEn}.`;
      plRb = `Minimalna prędkość podejścia, ${csPl}.`;
      break;
    }
    case 'RESUME_SPEED': {
      dispAtc = `${ac.callsign}, resume normal approach speed.`;
      enAtc = `${csEn}, resume normal speed.`;
      plAtc = `${csPl}, przywróć normalną prędkość.`;
      dispRb = `Resuming normal speed, ${ac.callsign}.`;
      enRb = `Normal speed, ${csEn}.`;
      plRb = `Normalna prędkość, ${csPl}.`;
      break;
    }
    case 'HOLD': {
      dispAtc = `${ac.callsign}, hold position.`;
      enAtc = `${csEn}, hold position.`;
      plAtc = `${csPl}, zatrzymaj się w miejscu.`;
      dispRb = `Holding position, ${ac.callsign}.`;
      enRb = `Holding position, ${csEn}.`;
      plRb = `Zatrzymujemy się, ${csPl}.`;
      break;
    }
    case 'RESUME': {
      dispAtc = `${ac.callsign}, continue taxi / cross as cleared.`;
      enAtc = `${csEn}, resume taxi.`;
      plAtc = `${csPl}, wznów kołowanie.`;
      dispRb = `Resuming taxi, ${ac.callsign}.`;
      enRb = `Resuming, ${csEn}.`;
      plRb = `Wznawiamy, ${csPl}.`;
      break;
    }
    case 'ROUTE_MOD': {
      const cText = cmd.crossings.length > 0 ? `cross RWY ${cmd.crossings.join(' ')}` : 'hold short updated';
      dispAtc = `${ac.callsign}, ${cText}.`;
      enAtc = `${csEn}, ${cmd.crossings.length > 0 ? `cross runway ${cmd.crossings.map((c) => runwayToSpoken(c, 'en')).join(' ')}` : 'hold short as instructed'}.`;
      plAtc = `${csPl}, ${cmd.crossings.length > 0 ? `przetnij pas ${cmd.crossings.map((c) => runwayToSpoken(c, 'pl')).join(' ')}` : 'zatrzymaj się przed punktem'}.`;
      dispRb = `Roger, ${ac.callsign}.`;
      enRb = `Roger, ${csEn}.`;
      plRb = `Zrozumiałem, ${csPl}.`;
      break;
    }
  }

  return {
    atc: makeRadioMessage(sim.simTimeSec, 'TOWER', ac, dispAtc, enAtc, plAtc, cmd.kind === 'ABORT' || cmd.kind === 'GO_AROUND'),
    readback: makeRadioMessage(sim.simTimeSec, 'PILOT', ac, dispRb, enRb, plRb),
  };
}

// =====================================================================
// REVERSE SPOKEN-ATC PARSER (Push-To-Talk STT -> Canonical Command)
// =====================================================================

const SPOKEN_DIGITS_MAP: Record<string, string> = {
  zero: '0', zeroo: '0',
  one: '1', won: '1', jeden: '1', raz: '1',
  two: '2', to: '2', too: '2', dwa: '2', dwie: '2',
  three: '3', tree: '3', trzy: '3',
  four: '4', fower: '4', cztery: '4',
  five: '5', fife: '5', pięć: '5', piec: '5',
  six: '6', sześć: '6', szesc: '6',
  seven: '7', siedem: '7',
  eight: '8', osiem: '8',
  nine: '9', niner: '9', dziewięć: '9', dziewiec: '9',
};

const SPOKEN_TWY_LETTERS: Record<string, string> = {
  alpha: 'A', alfa: 'A',
  bravo: 'B', brawo: 'B',
  charlie: 'C', czarli: 'C',
  delta: 'D',
  echo: 'E', eko: 'E',
  foxtrot: 'F', fokstrot: 'F',
  golf: 'G',
  hotel: 'H',
  india: 'I',
  juliet: 'J', juliett: 'J',
  kilo: 'K',
  lima: 'L',
  mike: 'M', majk: 'M',
  november: 'N', nowember: 'N',
  oscar: 'O', oskar: 'O',
  papa: 'P',
  quebec: 'Q',
  romeo: 'R',
  sierra: 'S', siera: 'S',
  tango: 'T',
  uniform: 'U',
  victor: 'V', wiktor: 'V',
  whiskey: 'W',
  xray: 'X', 'x-ray': 'X',
  yankee: 'Y',
  zulu: 'Z',
};

function normalizeSpokenTokens(raw: string): string[] {
  const cleaned = raw
    .toLowerCase()
    .replace(/[.,!?;:]/g, ' ')
    .replace(/[-/]/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/);
}

function matchAircraftFromSpeech(tokens: string[], aircraft: Aircraft[]): { callsign: string; restTokens: string[] } | null {
  const active = aircraft.filter((a) => a.phase !== 'AIRBORNE' && a.phase !== 'ON_BLOCKS');
  const joined = tokens.join(' ');

  // 1. Direct callsign match (e.g. "lot285" or "lot 285")
  for (const ac of active) {
    const csLower = ac.callsign.toLowerCase();
    const noDash = csLower.replace('-', '');
    if (joined.includes(csLower) || joined.includes(noDash)) {
      const idx = tokens.findIndex((t) => csLower.startsWith(t) || t.includes(noDash));
      return { callsign: ac.callsign, restTokens: tokens.slice(Math.max(0, idx + 1)) };
    }
  }

  // 2. Airline telephony + spoken digits (e.g. "lot two eight five" or "ryanair cztery zero jeden")
  const converted = tokens.map((t) => SPOKEN_DIGITS_MAP[t] ?? SPOKEN_TWY_LETTERS[t] ?? t);
  const convertedStr = converted.join(' ');

  for (const ac of active) {
    const airline = AIRLINES[ac.airlineIcao];
    const keywords = [
      ac.airlineIcao.toLowerCase(),
      airline?.telephony.toLowerCase() ?? '',
      airline?.telephonyPl.toLowerCase() ?? '',
    ].filter(Boolean);

    const numDigits = ac.flightNumber.toLowerCase();
    const spacedDigits = numDigits.split('').join(' ');

    for (const kw of keywords) {
      if (convertedStr.includes(kw) && (convertedStr.includes(numDigits) || convertedStr.includes(spacedDigits))) {
        const idx = convertedStr.indexOf(spacedDigits) >= 0
          ? convertedStr.indexOf(spacedDigits) + spacedDigits.length
          : convertedStr.indexOf(numDigits) + numDigits.length;
        const tail = convertedStr.slice(idx).trim().split(/\s+/).filter(Boolean);
        return { callsign: ac.callsign, restTokens: tail };
      }
    }
  }

  // 3. Match digits alone if unambiguous
  const compactDigits = converted.join('').replace(/[^a-z0-9]/g, '');
  for (const ac of active) {
    if (ac.flightNumber.length >= 2 && compactDigits.includes(ac.flightNumber.toLowerCase())) {
      return { callsign: ac.callsign, restTokens: tokens };
    }
  }

  return null;
}

function extractRunwayFromSpeech(tokens: string[], airport: AirportConfig, fallbackRunway: string): string {
  const mapped = tokens.map((t) => SPOKEN_DIGITS_MAP[t] ?? t);
  for (let i = 0; i < mapped.length; i++) {
    const t = mapped[i];
    if (/^\d{2}[LRC]?$/i.test(t) && findRunwayEnd(airport, t)) {
      return t.toUpperCase();
    }
    if (/^\d$/.test(t) && /^\d$/.test(mapped[i + 1] ?? '')) {
      const pair = `${t}${mapped[i + 1]}`;
      if (findRunwayEnd(airport, pair)) return pair;
    }
  }
  return fallbackRunway;
}

function extractTaxiwaysFromSpeech(tokens: string[], airport: AirportConfig): string[] {
  const known = new Set<string>();
  for (const e of airport.edges) {
    if (e.type !== 'runway') {
      const u = e.name.toUpperCase();
      known.add(u);
      const fam = u.match(/^([A-Z]+)\d+$/);
      if (fam) known.add(fam[1]);
    }
  }
  const mapped = tokens.map((t) => SPOKEN_TWY_LETTERS[t] ?? SPOKEN_DIGITS_MAP[t] ?? t.toUpperCase());
  const result: string[] = [];

  for (let i = 0; i < mapped.length; i++) {
    const cur = mapped[i];
    const next = mapped[i + 1];
    if (/^[A-Z]+$/.test(cur) && /^[0-9]+$/.test(next ?? '')) {
      const combo = `${cur}${next}`;
      if (known.has(combo)) {
        result.push(combo);
        i++;
        continue;
      }
    }
    if (known.has(cur) && cur.length <= 5) {
      result.push(cur);
    }
  }
  return result;
}

export function parseSpokenAtcToCommand(
  transcript: string,
  sim: SimState
): string | null {
  const tokens = normalizeSpokenTokens(transcript);
  if (tokens.length === 0) return null;

  const matched = matchAircraftFromSpeech(tokens, sim.aircraft);
  if (!matched) return null;

  const ac = sim.aircraft.find((a) => a.callsign === matched.callsign);
  if (!ac) return null;

  const text = tokens.join(' ');
  const restText = matched.restTokens.join(' ');

  // ABORT
  if (/\b(stop immediately|abort|przerwij start|zatrzymaj natychmiast)\b/.test(text)) {
    return `${ac.callsign} ABORT`;
  }
  // GO AROUND
  if (/\b(go around|odejd[zź]|drugi kr[aą]g)\b/.test(text)) {
    return `${ac.callsign} GO AROUND`;
  }
  // HOLD
  if (/\b(hold position|st[oó]j|zatrzymaj)\b/.test(text)) {
    return `${ac.callsign} HOLD`;
  }
  // RESUME
  if (/\b(resume speed|normal speed|normaln[aą] pr[eę]dko[sś][cć])\b/.test(text)) {
    return `${ac.callsign} RESUME SPEED`;
  }
  if (/\b(min speed|minimum speed|minimaln[aą] pr[eę]dko[sś][cć])\b/.test(text)) {
    return `${ac.callsign} MIN SPEED`;
  }
  if (/\b(expect late|p[oó][zź]nego zezwolenia)\b/.test(text)) {
    return `${ac.callsign} EXPT LATE`;
  }
  if (/\b(continue approach|continue|kontynuuj)\b/.test(text)) {
    return `${ac.callsign} CONTINUE`;
  }
  if (/\b(stand by|standby|czekaj)\b/.test(text)) {
    return `${ac.callsign} STBY`;
  }
  if (/\b(resume|wzn[oó]w)\b/.test(text)) {
    return `${ac.callsign} RESUME`;
  }
  // PUSHBACK
  if (/\b(pushback|push back|wypychanie)\b/.test(text)) {
    const dirMap: [RegExp, string][] = [
      [/\b(northeast|p[oó][lł]nocny wsch[oó]d)\b/, 'NE'],
      [/\b(northwest|p[oó][lł]nocny zach[oó]d)\b/, 'NW'],
      [/\b(southeast|po[lł]udniowy wsch[oó]d)\b/, 'SE'],
      [/\b(southwest|po[lł]udniowy zach[oó]d)\b/, 'SW'],
      [/\b(north|p[oó][lł]noc)\b/, 'N'],
      [/\b(south|po[lł]udnie)\b/, 'S'],
      [/\b(east|wsch[oó]d)\b/, 'E'],
      [/\b(west|zach[oó]d)\b/, 'W'],
    ];
    let facing = 'E';
    for (const [rx, code] of dirMap) {
      if (rx.test(text)) {
        facing = code;
        break;
      }
    }
    return `${ac.callsign} PSHBK ${facing}`;
  }
  // START
  if (/\b(start up|startup|uruchom|uruchomienie)\b/.test(text)) {
    return `${ac.callsign} START`;
  }
  // CLEARED FOR TAKEOFF
  if (/\b(cleared for takeoff|cleared takeoff|zezwalam na start|zgoda na start)\b/.test(text)) {
    const rwy = extractRunwayFromSpeech(matched.restTokens, sim.airport, ac.assignedRunway || sim.activeDepRunway);
    const expd = /\b(expedite|przyspiesz)\b/.test(text) ? ' EXPD' : '';
    return `${ac.callsign} ${rwy} CLRD TAKEOFF${expd}`;
  }
  // LINE UP
  if (/\b(line up|lineup|zajmij pas)\b/.test(text)) {
    const rwy = extractRunwayFromSpeech(matched.restTokens, sim.airport, ac.assignedRunway || sim.activeDepRunway);
    const bhnd = /\b(behind|za)\b/.test(text) ? ' BHND' : '';
    return `${ac.callsign} ${rwy} LINE UP${bhnd}`;
  }
  // CLEARED TO LAND
  if (/\b(cleared to land|cleared land|zezwalam na l[aą]dowanie|zgoda na l[aą]dowanie)\b/.test(text)) {
    const rwy = extractRunwayFromSpeech(matched.restTokens, sim.airport, ac.assignedRunway || sim.activeArrRunway);
    return `${ac.callsign} ${rwy} CLRD LAND`;
  }
  // VACATE
  if (/\b(vacate|zwolnij)\b/.test(text)) {
    const twys = extractTaxiwaysFromSpeech(matched.restTokens, sim.airport);
    const expd = /\b(expedite|przyspiesz)\b/.test(text) ? ' EXPD' : '';
    if (twys.length > 0) return `${ac.callsign} VCTE ${twys[0]}${expd}`;
    if (/\b(left|lewo|lewej)\b/.test(text)) return `${ac.callsign} VCTE LEFT${expd}`;
    if (/\b(right|prawo|prawej)\b/.test(text)) return `${ac.callsign} VCTE RIGHT${expd}`;
    return `${ac.callsign} VCTE LEFT${expd}`;
  }
  // TAXI TO GATE / STAND OR RUNWAY
  if (/\b(taxi|ko[lł]uj|cross|przetnij)\b/.test(text)) {
    const hasCross = /\b(cross|przetnij)\b/.test(text);
    const rwyTokens = matched.restTokens.length > 0 ? matched.restTokens : tokens;
    const crossClause = hasCross
      ? ` CROSS ${extractRunwayFromSpeech(rwyTokens, sim.airport, sim.activeDepRunway)}`
      : '';
    const twys = extractTaxiwaysFromSpeech(
      restText.split(/\b(?:via|przez)\b/).pop()?.trim().split(/\s+/) ?? matched.restTokens,
      sim.airport
    );
    const viaStr = twys.length > 0 ? ` ${twys.join(' ')}` : '';

    if (ac.kind === 'ARR' || /\b(gate|stand|stanowisko|bramk)\b/.test(text)) {
      return `${ac.callsign} ${ac.standLabel}${viaStr}${crossClause}`;
    }
    const rwy = extractRunwayFromSpeech(rwyTokens, sim.airport, ac.assignedRunway || sim.activeDepRunway);
    return `${ac.callsign} ${rwy}${viaStr}${crossClause}`;
  }

  return null;
}
