import { AIRCRAFT_TYPES } from '../data/airlines.ts';
import {
  CARDINAL_DIRECTIONS,
  findRunwayEnd,
  type AirportConfig,
} from '../data/airports/types.ts';
import { computeTaxiRoute, findNearestNode } from './pathfinder.ts';
import type {
  AutocompleteOption,
  CommandParseResult,
  SimState,
} from './types.ts';

type HoldMod = {
  target: string;
  kind: 'hold' | 'give_way';
  stayOff: boolean;
  giveWayCallsign?: string;
};

function tokenize(raw: string): string[] {
  return raw
    .trim()
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
}

function normalizeAliases(tokens: string[]): string[] {
  const joined = tokens.join(' ');
  // Normalize multi-word phrases into canonical tokens
  const replaced = joined
    .replace(/\bPUSHBACK\b/g, 'PSHBK')
    .replace(/\bSTAND BY\b/g, 'STBY')
    .replace(/\bSTANDBY\b/g, 'STBY')
    .replace(/\bSTDBY\b/g, 'STBY')
    .replace(/\bSTART UP\b/g, 'START')
    .replace(/\bCLEARED FOR TAKEOFF\b/g, 'CLRD TAKEOFF')
    .replace(/\bCLEARED FOR TAKE-OFF\b/g, 'CLRD TAKEOFF')
    .replace(/\bCLEARED FOR TAKE OFF\b/g, 'CLRD TAKEOFF')
    .replace(/\bCLEARED TAKEOFF\b/g, 'CLRD TAKEOFF')
    .replace(/\bCLEARED TO LAND\b/g, 'CLRD LAND')
    .replace(/\bCLEARED LAND\b/g, 'CLRD LAND')
    .replace(/\bLINE UP AND WAIT BEHIND\b/g, 'LINE UP BHND')
    .replace(/\bLINEUP AND WAIT BEHIND\b/g, 'LINE UP BHND')
    .replace(/\bLINE UP AND WAIT\b/g, 'LINE UP')
    .replace(/\bLINEUP\b/g, 'LINE UP')
    .replace(/\bBEHIND\b/g, 'BHND')
    .replace(/\bEXPEDITE\b/g, 'EXPD')
    .replace(/\bVACATE\b/g, 'VCTE')
    .replace(/\bEXPECT LATE\b/g, 'EXPT LATE')
    .replace(/\bHOLD POSITION\b/g, 'HOLD')
    .replace(/\bSTOP IMMEDIATELY\b/g, 'ABORT')
    .replace(/\bCANCEL LAND\b/g, 'CNCL LAND')
    .replace(/\bRSME SPEED\b/g, 'RESUME SPEED')
    .replace(/\bCROSS RUNWAY\b/g, 'CROSS')
    .replace(/\bBACKTRACK\b/g, 'BKTRK');
  return replaced.split(/\s+/).filter(Boolean);
}

function getAllRunwayDesignators(airport: AirportConfig): string[] {
  const list: string[] = [];
  for (const r of airport.runways) {
    for (const e of r.ends) list.push(e.designator.toUpperCase());
  }
  return list;
}

function getAllTaxiwayNames(airport: AirportConfig): string[] {
  const set = new Set<string>();
  for (const e of airport.edges) {
    if (e.type !== 'runway') {
      const name = e.name.toUpperCase();
      set.add(name);
      const fam = name.match(/^([A-Z]+)\d+$/);
      if (fam) set.add(fam[1]);
    }
  }
  return Array.from(set).sort();
}

function compareStandNumbers(a: string, b: string): number {
  const pa = a.match(/^(\d+)([A-Z]*)$/i);
  const pb = b.match(/^(\d+)([A-Z]*)$/i);
  if (pa && pb) {
    const na = Number(pa[1]);
    const nb = Number(pb[1]);
    if (na !== nb) return na - nb;
    return pa[2].localeCompare(pb[2]);
  }
  return a.localeCompare(b);
}

function findStandNode(
  airport: AirportConfig,
  kind: 'GATE' | 'STAND',
  num: string
) {
  const normNum = num.trim().toUpperCase();
  const targetLabel = `${kind} ${normNum}`;
  return (
    airport.nodes.find(
      (n) => n.kind === 'stand' && n.standInfo?.label.toUpperCase() === targetLabel
    ) ??
    airport.nodes.find(
      (n) => n.kind === 'stand' && n.standInfo?.number.toUpperCase() === normNum
    ) ??
    null
  );
}

function parsePathTokens(
  tokens: string[],
  airport: AirportConfig,
  activeCallsigns: Set<string>
): {
  vias: string[];
  holds: HoldMod[];
  crossings: string[];
  backtrack?: string;
  error?: string;
} {
  const vias: string[] = [];
  const holds: HoldMod[] = [];
  const crossings: string[] = [];
  let backtrack: string | undefined;
  const knownTwys = new Set(getAllTaxiwayNames(airport));

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'CROSS') {
      const rwy = tokens[i + 1];
      if (!rwy || !findRunwayEnd(airport, rwy)) {
        return { vias, holds, crossings, backtrack, error: 'Podaj poprawny numer pasa po CROSS' };
      }
      crossings.push(rwy);
      i++;
      continue;
    }
    if (t === 'BKTRK') {
      const rwy = tokens[i + 1];
      if (!rwy || !findRunwayEnd(airport, rwy)) {
        return { vias, holds, crossings, backtrack, error: 'Podaj poprawny numer pasa po BKTRK' };
      }
      backtrack = rwy;
      crossings.push(rwy);
      i++;
      continue;
    }
    if (t.startsWith('--') || t.startsWith('-')) {
      const stayOff = t.startsWith('--');
      const target = t.replace(/^--+/, '');
      if (!target) {
        return { vias, holds, crossings, backtrack, error: 'Podaj drogę kołowania lub pas po -' };
      }
      holds.push({ target, kind: 'hold', stayOff });
      continue;
    }
    if (t.startsWith('..') || t.startsWith('.')) {
      const stayOff = t.startsWith('..');
      const target = t.replace(/^\.+/, '');
      if (!target) {
        return { vias, holds, crossings, backtrack, error: 'Podaj drogę kołowania po .' };
      }
      let giveWayCallsign: string | undefined;
      if (tokens[i + 1] && activeCallsigns.has(tokens[i + 1])) {
        giveWayCallsign = tokens[i + 1];
        i++;
      }
      holds.push({ target, kind: 'give_way', stayOff, giveWayCallsign });
      continue;
    }
    if (knownTwys.has(t)) {
      vias.push(t);
    } else {
      return {
        vias,
        holds,
        crossings,
        backtrack,
        error: `Nieznana droga kołowania lub modyfikator: ${t}`,
      };
    }
  }
  return { vias, holds, crossings, backtrack };
}

export function parseCommand(rawInput: string, sim: SimState): CommandParseResult {
  const rawTokens = tokenize(rawInput);
  if (rawTokens.length === 0) {
    return { ok: false, incomplete: true };
  }

  const tokens = normalizeAliases(rawTokens);
  const callsign = tokens[0];
  const ac = sim.aircraft.find((a) => a.callsign.toUpperCase() === callsign);

  if (!ac) {
    return {
      ok: false,
      incomplete: rawTokens.length === 1,
      error: `Nie znaleziono statku powietrznego: ${callsign}`,
    };
  }

  if (tokens.length === 1) {
    return { ok: false, incomplete: true };
  }

  const rest = tokens.slice(1);
  const cmd = rest[0];
  const activeCallsigns = new Set(sim.aircraft.map((a) => a.callsign.toUpperCase()));
  const startNodeId = ac.currentNodeId ?? findNearestNode(sim.airport, ac.x, ac.y).id;
  const spec = AIRCRAFT_TYPES[ac.typeIcao] ?? AIRCRAFT_TYPES.B738;

  // === PUSHBACK ===
  if (cmd === 'PSHBK') {
    if (rest.length < 2) {
      return { ok: false, incomplete: true, error: 'Wybierz kierunek wypychania (np. E, SE, W)' };
    }
    const dir = rest[1];
    if (dir === 'GATE') {
      if (ac.phase !== 'PUSHING_BACK' && !ac.manualHold) {
        return { ok: false, error: 'PSHBK GATE dostępne tylko po zatrzymaniu wypychania (HOLD)' };
      }
      return { ok: true, command: { kind: 'PSHBK_GATE', callsign } };
    }
    if (!CARDINAL_DIRECTIONS.includes(dir as (typeof CARDINAL_DIRECTIONS)[number])) {
      return { ok: false, error: `Nieprawidłowy kierunek wypychania: ${dir}` };
    }
    if (!ac.pushbackRequired) {
      return { ok: false, error: `${ac.standLabel} nie wymaga wypychania — użyj START` };
    }
    if (ac.phase !== 'PARKED' && ac.phase !== 'REQUEST_PUSH_OR_START') {
      return { ok: false, error: `${ac.callsign} już opuścił stanowisko` };
    }
    return { ok: true, command: { kind: 'PSHBK', callsign, facing: dir } };
  }

  // === START ===
  if (cmd === 'START') {
    if (ac.pushbackRequired) {
      return { ok: false, error: `${ac.standLabel} wymaga wypychania (PSHBK <kierunek>)` };
    }
    if (ac.phase !== 'PARKED' && ac.phase !== 'REQUEST_PUSH_OR_START') {
      return { ok: false, error: `${ac.callsign} już uruchomił silniki` };
    }
    return { ok: true, command: { kind: 'START', callsign } };
  }

  // === STANDBY ===
  if (cmd === 'STBY') {
    return { ok: true, command: { kind: 'STBY', callsign } };
  }

  // === SIMPLE TOWER / GROUND CLEARANCES ===
  if (cmd === 'HOLD') {
    return { ok: true, command: { kind: 'HOLD', callsign } };
  }
  if (cmd === 'RESUME' && rest[1] !== 'SPEED') {
    return { ok: true, command: { kind: 'RESUME', callsign } };
  }
  if (cmd === 'ABORT') {
    if (ac.phase !== 'TAKEOFF_ROLL' && ac.phase !== 'LINING_UP' && ac.phase !== 'LINED_UP') {
      return { ok: false, error: `${ac.callsign} nie wykonuje rozbiegu` };
    }
    return { ok: true, command: { kind: 'ABORT', callsign } };
  }
  if (cmd === 'CONTINUE') {
    if (ac.phase !== 'FINAL_APPROACH') {
      return { ok: false, error: `${ac.callsign} nie jest na podejściu` };
    }
    return { ok: true, command: { kind: 'CONTINUE', callsign } };
  }
  if (cmd === 'CNCL' && rest[1] === 'LAND') {
    return { ok: true, command: { kind: 'CNCL_LAND', callsign } };
  }
  if (cmd === 'EXPT' && rest[1] === 'LATE') {
    if (ac.phase !== 'FINAL_APPROACH') {
      return { ok: false, error: `${ac.callsign} nie jest na prostej` };
    }
    return { ok: true, command: { kind: 'EXPT_LATE', callsign } };
  }
  if (cmd === 'GO' && rest[1] === 'AROUND') {
    if (ac.phase !== 'FINAL_APPROACH' && ac.phase !== 'LANDING_ROLL') {
      return { ok: false, error: `${ac.callsign} nie wykonuje podejścia` };
    }
    return { ok: true, command: { kind: 'GO_AROUND', callsign } };
  }
  if (cmd === 'MIN' && rest[1] === 'SPEED') {
    return { ok: true, command: { kind: 'MIN_SPEED', callsign } };
  }
  if (cmd === 'RESUME' && rest[1] === 'SPEED') {
    return { ok: true, command: { kind: 'RESUME_SPEED', callsign } };
  }

  // === VACATE ===
  if (cmd === 'VCTE') {
    if (rest.length < 2) {
      return { ok: false, incomplete: true, error: 'Podaj drogę zjazdu lub LEFT / RIGHT' };
    }
    let exitName: string | undefined;
    let side: 'LEFT' | 'RIGHT' | undefined;
    let expedite = false;
    for (const tok of rest.slice(1)) {
      if (tok === 'EXPD') expedite = true;
      else if (tok === 'LEFT' || tok === 'RIGHT') side = tok;
      else exitName = tok;
    }
    return { ok: true, command: { kind: 'VCTE', callsign, exitName, side, expedite } };
  }

  // === ROUTE MODIFIERS MID-TAXI (-Q, .Q, CROSS 29) ===
  if (
    cmd.startsWith('-') ||
    cmd.startsWith('.') ||
    cmd === 'CROSS'
  ) {
    if (!ac.route) {
      return { ok: false, error: `${ac.callsign} nie ma aktywnej trasy kołowania` };
    }
    const parsed = parsePathTokens(rest, sim.airport, activeCallsigns);
    if (parsed.error) {
      return { ok: false, error: parsed.error };
    }
    return {
      ok: true,
      command: {
        kind: 'ROUTE_MOD',
        callsign,
        holds: parsed.holds,
        crossings: parsed.crossings,
      },
    };
  }

  // === TAXI TO GATE / STAND ===
  if (cmd === 'GATE' || cmd === 'STAND') {
    if (rest.length < 2) {
      return { ok: false, incomplete: true, error: `Podaj numer stanowiska po ${cmd}` };
    }
    const num = rest[1];
    const standNode = findStandNode(sim.airport, cmd, num);
    if (!standNode || !standNode.standInfo) {
      return { ok: false, error: `Nieznane stanowisko: ${cmd} ${num}` };
    }
    const pathTokens = rest.slice(2);
    const parsed = parsePathTokens(pathTokens, sim.airport, activeCallsigns);
    if (parsed.error) {
      return { ok: false, error: parsed.error };
    }
    const route = computeTaxiRoute(
      sim.airport,
      startNodeId,
      { kind: 'stand', nodeId: standNode.id },
      {
        vias: parsed.vias,
        holdModifiers: parsed.holds,
        allowedCrossings: parsed.crossings,
        backtrackRunwayEnd: parsed.backtrack,
      }
    );

    if (!route.complete) {
      return {
        ok: false,
        incomplete: true,
        previewRoute: route,
        error: route.blockedByRunway
          ? `Trasa przecina pas ${route.blockedByRunway} — dodaj CROSS lub -pas`
          : 'Nie można wyznaczyć kompletnej trasy do stanowiska',
      };
    }

    return {
      ok: true,
      previewRoute: route,
      command: {
        kind: 'TAXI_STAND',
        callsign,
        standLabel: standNode.standInfo.label,
        standNodeId: standNode.id,
        vias: parsed.vias,
        holds: parsed.holds,
        crossings: parsed.crossings,
        backtrack: parsed.backtrack,
      },
    };
  }

  // === RUNWAY-PREFIXED COMMANDS (<RWY> LINE UP | CLRD TAKEOFF | CLRD LAND | TAXI PATH) ===
  const rwyInfo = findRunwayEnd(sim.airport, cmd);
  if (rwyInfo) {
    const rwyDesignator = rwyInfo.end.designator.toUpperCase();
    const tail = rest.slice(1);

    // <RWY> LINE UP [BHND]
    if (tail[0] === 'LINE' && tail[1] === 'UP') {
      const behind = tail[2] === 'BHND';
      if (behind) {
        const hasTrafficAhead = sim.aircraft.some(
          (other) =>
            other.id !== ac.id &&
            (other.assignedRunway === rwyDesignator ||
              other.phase === 'LANDING_ROLL' ||
              other.phase === 'TAKEOFF_ROLL' ||
              other.phase === 'LINED_UP' ||
              other.phase === 'FINAL_APPROACH')
        );
        if (!hasTrafficAhead) {
          return {
            ok: false,
            error: 'LINE UP BHND wymaga ruchu poprzedzającego na tym pasie',
          };
        }
      }
      if (ac.phase !== 'HOLDING_SHORT' && ac.phase !== 'TAXIING_OUT') {
        return { ok: false, error: `${ac.callsign} nie jest na kołowaniu ani przed pasem` };
      }
      return {
        ok: true,
        command: { kind: 'LINE_UP', callsign, runwayEnd: rwyDesignator, behind },
      };
    }

    // <RWY> CLRD TAKEOFF [EXPD]
    if (tail[0] === 'CLRD' && tail[1] === 'TAKEOFF') {
      const expedite = tail[2] === 'EXPD';
      if (
        ac.phase !== 'HOLDING_SHORT' &&
        ac.phase !== 'LINED_UP' &&
        ac.phase !== 'LINING_UP' &&
        ac.phase !== 'TAXIING_OUT'
      ) {
        return { ok: false, error: `${ac.callsign} nie jest gotowy do startu` };
      }
      return {
        ok: true,
        command: { kind: 'CLRD_TAKEOFF', callsign, runwayEnd: rwyDesignator, expedite },
      };
    }

    // <RWY> CLRD LAND
    if (tail[0] === 'CLRD' && tail[1] === 'LAND') {
      if (ac.phase !== 'FINAL_APPROACH') {
        return { ok: false, error: `${ac.callsign} nie jest na podejściu` };
      }
      return {
        ok: true,
        command: { kind: 'CLRD_LAND', callsign, runwayEnd: rwyDesignator },
      };
    }

    // Otherwise: TAXI TO RUNWAY HOLDING POINT (<RWY> [VIA...])
    if (
      ac.phase === 'PARKED' ||
      ac.phase === 'REQUEST_PUSH_OR_START' ||
      ac.phase === 'PUSHING_BACK' ||
      ac.phase === 'STARTING_ENGINES'
    ) {
      return {
        ok: false,
        error: `${ac.callsign} musi najpierw zakończyć wypychanie / uruchomienie`,
      };
    }

    const parsed = parsePathTokens(tail, sim.airport, activeCallsigns);
    if (parsed.error) {
      return { ok: false, error: parsed.error };
    }

    const isLate = sim.simTimeSec > ac.scheduledTimeSec + 120;
    const route = computeTaxiRoute(
      sim.airport,
      startNodeId,
      { kind: 'runway_hold', designator: rwyDesignator },
      {
        vias: parsed.vias,
        holdModifiers: parsed.holds,
        allowedCrossings: parsed.crossings,
        backtrackRunwayEnd: parsed.backtrack,
        requiredTakeoffRunM: spec.takeoffRunM,
        lateDeparture: isLate,
      }
    );

    if (route.insufficientRunway) {
      return {
        ok: false,
        previewRoute: route,
        error: `Za krótki rozbieg z tego skrzyżowania (${route.insufficientRunway.availableM} m / potrzebne ${route.insufficientRunway.requiredM} m)`,
      };
    }

    if (!route.complete) {
      return {
        ok: false,
        incomplete: true,
        previewRoute: route,
        error: route.blockedByRunway
          ? `Trasa przecina pas ${route.blockedByRunway} — dodaj CROSS lub -pas`
          : 'Niepełna trasa kołowania',
      };
    }

    return {
      ok: true,
      previewRoute: route,
      command: {
        kind: 'TAXI_RWY',
        callsign,
        runwayEnd: rwyDesignator,
        vias: parsed.vias,
        holds: parsed.holds,
        crossings: parsed.crossings,
        backtrack: parsed.backtrack,
      },
    };
  }

  return {
    ok: false,
    error: `Nierozpoznana instrukcja: ${rest.join(' ')}`,
  };
}

export function getAutocompleteSuggestions(
  rawInput: string,
  sim: SimState
): AutocompleteOption[] {
  const trimmed = rawInput.trimStart();
  const endsWithSpace = /\s$/.test(rawInput);
  const parts = trimmed.length === 0 ? [] : trimmed.toUpperCase().split(/\s+/).filter(Boolean);

  // Slot 0: Callsigns
  if (parts.length === 0 || (parts.length === 1 && !endsWithSpace)) {
    const prefix = parts[0] ?? '';
    return sim.aircraft
      .filter(
        (a) =>
          a.phase !== 'AIRBORNE' &&
          a.phase !== 'ON_BLOCKS' &&
          a.callsign.toUpperCase().startsWith(prefix)
      )
      .slice(0, 10)
      .map((a) => ({
        token: a.callsign,
        insertText: `${a.callsign} `,
        label: a.callsign,
        description: `${a.kind} · ${a.typeIcao} · ${a.phase.replace(/_/g, ' ')}`,
        category: 'callsign',
      }));
  }

  const callsign = parts[0];
  const ac = sim.aircraft.find((a) => a.callsign.toUpperCase() === callsign);
  if (!ac) return [];

  const rest = parts.slice(1);
  const currentFragment = endsWithSpace ? '' : rest[rest.length - 1] ?? '';
  const completedRest = endsWithSpace ? rest : rest.slice(0, -1);

  const options: AutocompleteOption[] = [];
  const rwys = getAllRunwayDesignators(sim.airport);
  const twys = getAllTaxiwayNames(sim.airport);

  if (completedRest.length === 0) {
    // Primary action suggestions based on aircraft phase
    if (ac.phase === 'REQUEST_PUSH_OR_START' || ac.phase === 'PARKED') {
      if (ac.pushbackRequired) {
        options.push(
          { token: 'PSHBK', insertText: 'PSHBK ', label: 'PSHBK <kierunek>', description: 'Wypychanie + uruchomienie silników', category: 'clearance' },
          { token: 'STBY', insertText: 'STBY', label: 'STBY', description: 'Czekaj na wypychanie', category: 'clearance' }
        );
      } else {
        options.push(
          { token: 'START', insertText: 'START', label: 'START', description: 'Zgoda na uruchomienie silników (kołowanie własne)', category: 'clearance' },
          { token: 'STBY', insertText: 'STBY', label: 'STBY', description: 'Czekaj na uruchomienie', category: 'clearance' }
        );
      }
    } else if (ac.phase === 'READY_TO_TAXI' || (ac.phase === 'TAXIING_OUT' && ac.kind === 'DEP')) {
      const depRwy = ac.assignedRunway || sim.activeDepRunway;
      options.push({
        token: depRwy,
        insertText: `${depRwy} `,
        label: `${depRwy} [trasa]`,
        description: `Kołowanie do punktu oczekiwania pasa ${depRwy}`,
        category: 'target',
      });
      for (const r of rwys) {
        if (r !== depRwy) {
          options.push({
            token: r,
            insertText: `${r} `,
            label: `${r} [trasa]`,
            description: `Kołowanie do pasa ${r}`,
            category: 'target',
          });
        }
      }
      if (ac.phase === 'TAXIING_OUT') {
        options.push(
          { token: 'HOLD', insertText: 'HOLD', label: 'HOLD', description: 'Zatrzymaj kołowanie', category: 'clearance' },
          { token: 'RESUME', insertText: 'RESUME', label: 'RESUME', description: 'Wznów kołowanie / przetnij pas', category: 'clearance' }
        );
      }
    } else if (ac.phase === 'HOLDING_SHORT') {
      const rwy = ac.assignedRunway || sim.activeDepRunway;
      options.push(
        { token: `${rwy} CLRD TAKEOFF`, insertText: `${rwy} CLRD TAKEOFF`, label: `${rwy} CLRD TAKEOFF`, description: 'Zezwolenie na start', category: 'clearance' },
        { token: `${rwy} LINE UP`, insertText: `${rwy} LINE UP`, label: `${rwy} LINE UP`, description: 'Zajmij pas i czekaj', category: 'clearance' },
        { token: `${rwy} LINE UP BHND`, insertText: `${rwy} LINE UP BHND`, label: `${rwy} LINE UP BHND`, description: 'Zajmij pas za poprzedzającym ruchem', category: 'clearance' },
        { token: 'RESUME', insertText: 'RESUME', label: 'RESUME', description: 'Kontynuuj po zatrzymaniu / przetnij pas', category: 'clearance' }
      );
    } else if (ac.phase === 'LINED_UP' || ac.phase === 'LINING_UP') {
      const rwy = ac.assignedRunway || sim.activeDepRunway;
      options.push(
        { token: `${rwy} CLRD TAKEOFF`, insertText: `${rwy} CLRD TAKEOFF`, label: `${rwy} CLRD TAKEOFF`, description: 'Zezwolenie na start', category: 'clearance' },
        { token: 'HOLD', insertText: 'HOLD', label: 'HOLD', description: 'Wstrzymaj ruch na pasie', category: 'clearance' }
      );
    } else if (ac.phase === 'TAKEOFF_ROLL') {
      options.push({
        token: 'ABORT',
        insertText: 'ABORT',
        label: 'ABORT',
        description: 'Przerwij rozbieg natychmiast',
        category: 'clearance',
      });
    } else if (ac.phase === 'FINAL_APPROACH') {
      const rwy = ac.assignedRunway || sim.activeArrRunway;
      options.push(
        { token: `${rwy} CLRD LAND`, insertText: `${rwy} CLRD LAND`, label: `${rwy} CLRD LAND`, description: 'Zezwolenie na lądowanie', category: 'clearance' },
        { token: 'CONTINUE', insertText: 'CONTINUE', label: 'CONTINUE', description: 'Kontynuuj podejście + numer w kolejce', category: 'clearance' },
        { token: 'EXPT LATE', insertText: 'EXPT LATE', label: 'EXPT LATE', description: 'Spodziewaj się późnego zezwolenia', category: 'clearance' },
        { token: 'MIN SPEED', insertText: 'MIN SPEED', label: 'MIN SPEED', description: 'Minimalna prędkość podejścia', category: 'clearance' },
        { token: 'RESUME SPEED', insertText: 'RESUME SPEED', label: 'RESUME SPEED', description: 'Przywróć normalną prędkość', category: 'clearance' },
        { token: 'GO AROUND', insertText: 'GO AROUND', label: 'GO AROUND', description: 'Odejdź na drugi krąg', category: 'clearance' },
        { token: 'CNCL LAND', insertText: 'CNCL LAND', label: 'CNCL LAND', description: 'Anuluj zezwolenie na lądowanie', category: 'clearance' }
      );
    } else if (ac.phase === 'LANDING_ROLL') {
      options.push(
        { token: 'VCTE LEFT', insertText: 'VCTE LEFT', label: 'VCTE LEFT', description: 'Zwolnij pas w pierwszą wolną w lewo', category: 'clearance' },
        { token: 'VCTE RIGHT', insertText: 'VCTE RIGHT', label: 'VCTE RIGHT', description: 'Zwolnij pas w pierwszą wolną w prawo', category: 'clearance' }
      );
      for (const t of twys.filter((n) => n.length <= 2)) {
        options.push({
          token: `VCTE ${t}`,
          insertText: `VCTE ${t}`,
          label: `VCTE ${t}`,
          description: `Zwolnij pas przez ${t}`,
          category: 'clearance',
        });
      }
    } else if (ac.phase === 'VACATING' || ac.phase === 'TAXIING_IN') {
      options.push(
        {
          token: ac.standLabel,
          insertText: `${ac.standLabel} `,
          label: `${ac.standLabel} [trasa]`,
          description: 'Kołowanie do przydzielonego stanowiska',
          category: 'target',
        },
        {
          token: 'GATE',
          insertText: 'GATE ',
          label: 'GATE <nr>',
          description: 'Przypisz inny gate z rękawem / terminalem',
          category: 'target',
        },
        {
          token: 'STAND',
          insertText: 'STAND ',
          label: 'STAND <nr>',
          description: 'Przypisz inne stanowisko oddalone',
          category: 'target',
        },
        { token: 'HOLD', insertText: 'HOLD', label: 'HOLD', description: 'Zatrzymaj kołowanie', category: 'clearance' },
        { token: 'RESUME', insertText: 'RESUME', label: 'RESUME', description: 'Wznów kołowanie', category: 'clearance' }
      );
    } else if (ac.phase === 'PUSHING_BACK') {
      options.push(
        { token: 'HOLD', insertText: 'HOLD', label: 'HOLD', description: 'Zatrzymaj wypychanie', category: 'clearance' },
        { token: 'PSHBK GATE', insertText: 'PSHBK GATE', label: 'PSHBK GATE', description: 'Wypchnij z powrotem na stanowisko', category: 'clearance' }
      );
    }
  } else {
    const first = completedRest[0];
    if (first === 'PSHBK') {
      for (const dir of CARDINAL_DIRECTIONS) {
        options.push({
          token: dir,
          insertText: dir,
          label: dir,
          description: `Dziobem na ${dir}`,
          category: 'clearance',
        });
      }
    } else if (findRunwayEnd(sim.airport, first)) {
      if (completedRest.length === 1) {
        if (ac.phase === 'FINAL_APPROACH') {
          options.push({
            token: 'CLRD LAND',
            insertText: 'CLRD LAND',
            label: 'CLRD LAND',
            description: `Zezwolenie na lądowanie na pasie ${first}`,
            category: 'clearance',
          });
        } else if (ac.phase === 'HOLDING_SHORT' || ac.phase === 'LINED_UP' || ac.phase === 'TAXIING_OUT') {
          options.push(
            { token: 'CLRD TAKEOFF', insertText: 'CLRD TAKEOFF', label: 'CLRD TAKEOFF', description: 'Zezwolenie na start', category: 'clearance' },
            { token: 'LINE UP', insertText: 'LINE UP', label: 'LINE UP', description: 'Zajmij pas', category: 'clearance' },
            { token: 'LINE UP BHND', insertText: 'LINE UP BHND', label: 'LINE UP BHND', description: 'Zajmij pas za poprzedzającym', category: 'clearance' }
          );
        }
      }
      if (ac.phase === 'READY_TO_TAXI' || ac.phase === 'TAXIING_OUT' || ac.phase === 'HOLDING_SHORT') {
        for (const t of twys) {
          options.push({
            token: t,
            insertText: `${t} `,
            label: t,
            description: `Przez drogę kołowania ${t}`,
            category: 'taxiway',
          });
        }
        for (const r of rwys) {
          options.push({
            token: `CROSS ${r}`,
            insertText: `CROSS ${r} `,
            label: `CROSS ${r}`,
            description: `Przetnij pas ${r}`,
            category: 'modifier',
          });
        }
      }
    } else if (first === 'GATE' || first === 'STAND') {
      if (completedRest.length === 1) {
        const occupiedMap = new Map<string, string>();
        for (const other of sim.aircraft) {
          if (other.id !== ac.id && other.phase !== 'AIRBORNE' && other.phase !== 'ON_BLOCKS') {
            occupiedMap.set(other.standId, other.callsign);
          }
        }
        const matchingStands = sim.airport.nodes
          .filter((n) => n.kind === 'stand' && n.standInfo?.kind === first)
          .sort((a, b) => {
            const aAssigned = a.id === ac.standId ? 0 : 1;
            const bAssigned = b.id === ac.standId ? 0 : 1;
            if (aAssigned !== bAssigned) return aAssigned - bAssigned;
            const aOcc = occupiedMap.has(a.id) ? 1 : 0;
            const bOcc = occupiedMap.has(b.id) ? 1 : 0;
            if (aOcc !== bOcc) return aOcc - bOcc;
            return compareStandNumbers(a.standInfo!.number, b.standInfo!.number);
          });

        for (const s of matchingStands) {
          const info = s.standInfo!;
          const num = info.number;
          const occBy = occupiedMap.get(s.id);
          const status =
            s.id === ac.standId
              ? ' · przydzielone'
              : occBy
                ? ` · zajęte (${occBy})`
                : ' · wolne';
          options.push({
            token: num,
            insertText: `${num} `,
            label: `${first} ${num}`,
            description: `${info.apronName ?? 'APRON'} · Klasa ${info.maxClass}${info.hasJetway ? ' · Rękaw' : ''}${status}`,
            category: 'target',
          });
        }
      } else {
        for (const t of twys) {
          options.push({
            token: t,
            insertText: `${t} `,
            label: t,
            description: `Przez drogę kołowania ${t}`,
            category: 'taxiway',
          });
        }
        for (const r of rwys) {
          options.push({
            token: `CROSS ${r}`,
            insertText: `CROSS ${r} `,
            label: `CROSS ${r}`,
            description: `Przetnij pas ${r}`,
            category: 'modifier',
          });
        }
      }
    } else if (completedRest[completedRest.length - 1] === 'CLRD' && currentFragment === '') {
      options.push(
        { token: 'TAKEOFF', insertText: 'TAKEOFF', label: 'TAKEOFF', description: 'Start', category: 'clearance' },
        { token: 'LAND', insertText: 'LAND', label: 'LAND', description: 'Lądowanie', category: 'clearance' }
      );
    } else if (completedRest[completedRest.length - 1] === 'TAKEOFF' || first === 'VCTE') {
      options.push({
        token: 'EXPD',
        insertText: 'EXPD',
        label: 'EXPD',
        description: 'Przyspiesz wykonanie manewru',
        category: 'modifier',
      });
    }
  }

  return options
    .filter((o) => o.token.toUpperCase().startsWith(currentFragment))
    .slice(0, 10);
}
