import { PttRecognizer } from '../audio/pttRecognizer.ts';
import { makeRadioMessage, parseSpokenAtcToCommand } from '../audio/phraseology.ts';
import { RadioController, type RadioSettings, type TtsBackendMode } from '../audio/radioController.ts';
import { AIRPORT_LIST, getAirport } from '../data/airports/index.ts';
import type { AirportNode } from '../data/airports/types.ts';
import { AirportCanvasRenderer, distToThresholdText, formatSimTime } from '../render/airportCanvas.ts';
import { getAutocompleteSuggestions, parseCommand } from '../sim/commandParser.ts';
import { createInitialSimState, executeCommand, stepSimulation } from '../sim/engine.ts';
import { getScoreFeedback } from '../sim/scoring.ts';
import { spawnArrival, spawnDeparture } from '../sim/trafficGenerator.ts';
import type {
  AutocompleteOption,
  GameMode,
  PhraseologyLang,
  SimState,
  ThemeMode,
  TrafficLevel,
} from '../sim/types.ts';

interface StoredPrefs {
  theme: ThemeMode;
  textSize: 'small' | 'normal' | 'big';
  lang: PhraseologyLang;
  ttsBackend: TtsBackendMode;
  radioVolume: number;
  staticVolume: number;
  aircraftVolume: number;
  muted: boolean;
  airportIcao: string;
}

const PREFS_KEY = 'twrctrl_pl_prefs_v1';

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      return {
        theme: 'dark',
        textSize: 'normal',
        lang: 'en',
        ttsBackend: 'auto',
        radioVolume: 0.85,
        staticVolume: 0.7,
        aircraftVolume: 0.5,
        muted: false,
        airportIcao: 'EPWA',
        ...JSON.parse(raw),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    theme: 'dark',
    textSize: 'normal',
    lang: 'en',
    ttsBackend: 'auto',
    radioVolume: 0.85,
    staticVolume: 0.7,
    aircraftVolume: 0.5,
    muted: false,
    airportIcao: 'EPWA',
  };
}

function savePrefs(p: StoredPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    // Ignore
  }
}

export class TwrCtrlApp {
  private prefs: StoredPrefs = loadPrefs();
  private sim: SimState;
  private renderer: AirportCanvasRenderer;
  private radio: RadioController;
  private ptt: PttRecognizer;

  private showTaxiways = false;
  private selectedCallsign: string | null = null;
  private acOptions: AutocompleteOption[] = [];
  private acIndex = -1;
  private lastLogRenderedCount = 0;
  private lastFrameMs = performance.now();
  private uiTickAccum = 0;
  private chosenAirportIcao: string;

  // DOM refs
  private cmdInput = document.getElementById('cmd-input') as HTMLInputElement;
  private cmdForm = document.getElementById('cmd-form') as HTMLFormElement;
  private cmdFeedback = document.getElementById('cmd-feedback') as HTMLDivElement;
  private acBox = document.getElementById('autocomplete-box') as HTMLDivElement;
  private pttBtn = document.getElementById('btn-ptt') as HTMLButtonElement;
  private pttStatusEl = document.getElementById('ptt-status-text') as HTMLSpanElement;
  private depStripsEl = document.getElementById('dep-strips') as HTMLDivElement;
  private arrStripsEl = document.getElementById('arr-strips') as HTMLDivElement;
  private radioLogEl = document.getElementById('radio-log-list') as HTMLDivElement;
  private vuMeterEl = document.getElementById('vu-meter') as HTMLDivElement;
  private activeTxBanner = document.getElementById('active-tx-banner') as HTMLDivElement;
  private txBannerDot = document.getElementById('tx-banner-dot') as HTMLSpanElement;
  private txBannerText = document.getElementById('tx-banner-text') as HTMLSpanElement;

  private dlgAirport = document.getElementById('dlg-airport') as HTMLDialogElement;
  private dlgSettings = document.getElementById('dlg-settings') as HTMLDialogElement;
  private dlgScore = document.getElementById('dlg-score') as HTMLDialogElement;
  private dlgHelp = document.getElementById('dlg-help') as HTMLDialogElement;

  constructor() {
    this.chosenAirportIcao = this.prefs.airportIcao;
    this.applyVisualPrefs();

    const radioSettings: RadioSettings = {
      muted: this.prefs.muted,
      radioVolume: this.prefs.radioVolume,
      staticVolume: this.prefs.staticVolume,
      uiVolume: 0.6,
      aircraftVolume: this.prefs.aircraftVolume,
      lang: this.prefs.lang,
      ttsBackend: this.prefs.ttsBackend,
    };

    this.radio = new RadioController(radioSettings, (status) => {
      const badge = document.getElementById('radio-engine-badge');
      if (badge) {
        badge.textContent =
          status.activeEngine === 'muted'
            ? 'TTS: WYCISZONE'
            : status.activeEngine === 'dsp-pcm'
              ? 'TTS: DSP VHF 320-2950Hz'
              : `TTS: SYSTEM (${status.systemVoicesCount}) + VHF`;
      }
      const label = document.getElementById('vhf-tx-label');
      if (label) {
        if (status.activeTx) {
          label.textContent =
            status.activeTx.speaker === 'TOWER'
              ? `TX WIEŻA → ${status.activeTx.callsign}`
              : `RX ${status.activeTx.callsign} · PASMO VHF`;
        } else {
          label.textContent = `RX GOTOWY · ${this.sim.airport.towerFreq} MHz`;
        }
      }
    });

    this.ptt = new PttRecognizer({
      onStateChange: (active, statusText) => {
        this.pttBtn.classList.toggle('transmitting', active);
        this.pttStatusEl.textContent = statusText;
        if (active) this.radio.handlePttPressed();
      },
      onTranscript: (raw, isFinal) => {
        const parsedCmd = parseSpokenAtcToCommand(raw, this.sim);
        if (parsedCmd) {
          this.cmdInput.value = parsedCmd;
          this.updateCommandPreview();
          if (isFinal) {
            this.submitCommandString(parsedCmd);
          }
        } else {
          this.setFeedback(`Usłyszano: "${raw}"`, 'warn');
        }
      },
      onError: (msg) => {
        this.setFeedback(msg, 'error');
      },
    });
    this.ptt.setLanguage(this.prefs.lang);

    const canvas = document.getElementById('airport-canvas') as HTMLCanvasElement;
    this.renderer = new AirportCanvasRenderer(
      canvas,
      (callsign, track) => {
        this.selectAircraft(callsign, track);
      },
      (stand) => {
        this.handleStandClick(stand);
      }
    );

    // Start initial paused session behind welcome dialog
    this.sim = createInitialSimState({
      airport: getAirport(this.prefs.airportIcao),
      mode: 'session',
      trafficLevel: 'normal',
      durationMin: 30,
    });
    this.sim.timeScale = 0;

    this.installDialogLightDismissFallback();
    this.bindUiEvents();
    this.populateAirportSelector();
    this.syncSettingsInputs();
    this.syncAirportHeader();
    this.renderer.resetCamera(this.sim.airport.boundsRadiusM, this.sim.airport.defaultCenter);
    this.renderRadioLog(true);
    this.renderStrips();

    // Open Airport / Start dialog on initial launch
    this.dlgAirport.showModal();
    requestAnimationFrame((t) => this.loop(t));
  }

  private applyVisualPrefs(): void {
    document.documentElement.setAttribute('data-theme', this.prefs.theme);
    document.documentElement.setAttribute('data-text-size', this.prefs.textSize);
  }

  private installDialogLightDismissFallback(): void {
    // Fallback per Modern Web Guidance for Safari where closedby="any" is unsupported
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close();
        });
      }
    }
  }

  private bindUiEvents(): void {
    // View switch
    const btnAirport = document.getElementById('btn-view-airport')!;
    const btnRadar = document.getElementById('btn-view-radar')!;
    btnAirport.addEventListener('click', () => {
      btnAirport.classList.add('active');
      btnRadar.classList.remove('active');
      this.renderer.setViewMode('airport');
      this.renderer.resetCamera(this.sim.airport.boundsRadiusM, this.sim.airport.defaultCenter);
    });
    btnRadar.addEventListener('click', () => {
      btnRadar.classList.add('active');
      btnAirport.classList.remove('active');
      this.renderer.setViewMode('radar');
      this.renderer.resetCamera(this.sim.airport.boundsRadiusM, this.sim.airport.defaultCenter);
    });

    // Speed buttons
    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spd = Number(btn.dataset.speed) as 0 | 1 | 2 | 4 | 10;
        this.setTimeScale(spd);
      });
    });

    // Taxiway toggle
    const btnTwy = document.getElementById('btn-toggle-twy')!;
    btnTwy.addEventListener('click', () => {
      this.showTaxiways = !this.showTaxiways;
      btnTwy.classList.toggle('active', this.showTaxiways);
      this.renderer.setShowTaxiways(this.showTaxiways);
    });

    // Radio mute toggle
    const btnRadio = document.getElementById('btn-toggle-radio')!;
    btnRadio.textContent = this.prefs.muted ? 'RADIO: WYŁ' : 'RADIO: WŁ';
    btnRadio.classList.toggle('active', !this.prefs.muted);
    btnRadio.addEventListener('click', () => {
      this.radio.unlockAudio();
      this.prefs.muted = !this.prefs.muted;
      savePrefs(this.prefs);
      this.radio.updateSettings({ muted: this.prefs.muted });
      btnRadio.textContent = this.prefs.muted ? 'RADIO: WYŁ' : 'RADIO: WŁ';
      btnRadio.classList.toggle('active', !this.prefs.muted);
    });

    // Map zoom/center controls
    document.getElementById('btn-zoom-in')!.addEventListener('click', () => this.renderer.zoomBy(1.25));
    document.getElementById('btn-zoom-out')!.addEventListener('click', () => this.renderer.zoomBy(0.8));
    document.getElementById('btn-center-map')!.addEventListener('click', () =>
      this.renderer.resetCamera(this.sim.airport.boundsRadiusM, this.sim.airport.defaultCenter)
    );

    // Active runway selectors
    const selDep = document.getElementById('sel-dep-rwy') as HTMLSelectElement;
    const selArr = document.getElementById('sel-arr-rwy') as HTMLSelectElement;
    selDep.addEventListener('change', () => {
      this.sim.activeDepRunway = selDep.value;
    });
    selArr.addEventListener('change', () => {
      this.sim.activeArrRunway = selArr.value;
    });

    // Sandbox spawns
    document.getElementById('btn-spawn-dep')!.addEventListener('click', () => {
      const dep = spawnDeparture(this.sim, Math.random, true);
      if (dep) {
        this.selectAircraft(dep.callsign, false);
        this.renderStrips();
      }
    });
    document.getElementById('btn-spawn-arr')!.addEventListener('click', () => {
      const arr = spawnArrival(this.sim, Math.random, 8.2);
      if (arr) {
        this.selectAircraft(arr.callsign, false);
        this.renderStrips();
      }
    });

    // Dialog openers
    document.getElementById('btn-open-airports')!.addEventListener('click', () => this.dlgAirport.showModal());
    document.getElementById('btn-open-settings')!.addEventListener('click', () => this.dlgSettings.showModal());
    document.getElementById('btn-open-help')!.addEventListener('click', () => this.dlgHelp.showModal());
    document.getElementById('btn-twrscore')!.addEventListener('click', () => {
      this.renderScoreDialog();
      this.dlgScore.showModal();
    });

    // Start Session
    document.getElementById('sel-game-mode')!.addEventListener('change', () => this.updateStartDialogVisibility());
    document.getElementById('btn-start-session')!.addEventListener('click', () => {
      this.startNewSessionFromDialog();
    });

    // Test Radio buttons
    const triggerRadioTest = () => {
      this.radio.unlockAudio();
      const sampleAc = this.sim.aircraft[0];
      const msg = makeRadioMessage(
        this.sim.simTimeSec,
        'PILOT',
        sampleAc ?? {
          id: 'test',
          callsign: 'LOT285',
          airlineIcao: 'LOT',
          flightNumber: '285',
          typeIcao: 'E195',
          wtc: 'M',
          sizeClass: 'C',
          kind: 'DEP',
          phase: 'REQUEST_PUSH_OR_START',
          x: 0, y: 0, headingDeg: 0, speedKts: 0, altitudeFt: 0, distanceNm: 0,
          assignedRunway: '29', standId: 'GATE_1', standLabel: 'GATE 1',
          pushbackRequired: true, currentNodeId: null, route: null, routeCursor: 0,
          activeHold: null, manualHold: false, expedite: false, clearedToLand: false,
          expectLateLanding: false, minSpeed: false, continueSent: false,
          lineUpBehindCallsign: null, vacateInstruction: null,
          spawnTimeSec: 0, scheduledTimeSec: 0, callWaitingSinceSec: null,
          lastCallReminderSec: null, pushTimerSec: 0, pushTargetHeadingDeg: null,
          pushStartPos: null, pushEndPos: null, startTimerSec: 0,
          lineUpWaitTimerSec: 0, landingRollDecel: 0, hardBrakingCooldownSec: 0,
          emergencyBraking: false, delayedByControllerSec: 0, unnecessaryStops: 0,
          proactiveBonus: 0, voicePitch: 0.96, voiceRate: 1.12, voiceSeed: 42,
          destinationOrOrigin: 'EDDF',
        },
        `${this.sim.airport.towerCallsignEn}, LOT285, radio check 5/5.`,
        `${this.sim.airport.towerCallsignEn}, LOT two eight fife, radio check.`,
        `${this.sim.airport.towerCallsignPl}, LOT dwa osiem pięć, próba radia.`
      );
      this.radio.replay(msg);
      this.setFeedback('Odtwarzanie testowej transmisji VHF...', 'ready');
    };
    document.getElementById('btn-test-radio')!.addEventListener('click', triggerRadioTest);
    document.getElementById('btn-test-radio-start')!.addEventListener('click', triggerRadioTest);

    // Settings controls
    document.getElementById('sel-theme')!.addEventListener('change', (e) => {
      this.prefs.theme = (e.target as HTMLSelectElement).value as ThemeMode;
      this.applyVisualPrefs();
      savePrefs(this.prefs);
    });
    document.getElementById('sel-text-size')!.addEventListener('change', (e) => {
      this.prefs.textSize = (e.target as HTMLSelectElement).value as StoredPrefs['textSize'];
      this.applyVisualPrefs();
      savePrefs(this.prefs);
    });
    document.getElementById('sel-phrase-lang')!.addEventListener('change', (e) => {
      this.prefs.lang = (e.target as HTMLSelectElement).value as PhraseologyLang;
      savePrefs(this.prefs);
      this.radio.updateSettings({ lang: this.prefs.lang });
      this.ptt.setLanguage(this.prefs.lang);
      (document.getElementById('sel-start-lang') as HTMLSelectElement).value = this.prefs.lang;
    });
    document.getElementById('sel-tts-backend')!.addEventListener('change', (e) => {
      this.prefs.ttsBackend = (e.target as HTMLSelectElement).value as TtsBackendMode;
      savePrefs(this.prefs);
      this.radio.updateSettings({ ttsBackend: this.prefs.ttsBackend });
    });

    const bindRange = (id: string, lblId: string, onVal: (v: number) => void) => {
      const inp = document.getElementById(id) as HTMLInputElement;
      const lbl = document.getElementById(lblId) as HTMLSpanElement;
      inp.addEventListener('input', () => {
        lbl.textContent = `${inp.value}%`;
        onVal(Number(inp.value) / 100);
      });
    };
    bindRange('rng-radio-vol', 'lbl-radio-vol', (v) => {
      this.prefs.radioVolume = v;
      savePrefs(this.prefs);
      this.radio.updateSettings({ radioVolume: v });
    });
    bindRange('rng-static-vol', 'lbl-static-vol', (v) => {
      this.prefs.staticVolume = v;
      savePrefs(this.prefs);
      this.radio.updateSettings({ staticVolume: v });
    });
    bindRange('rng-aircraft-vol', 'lbl-aircraft-vol', (v) => {
      this.prefs.aircraftVolume = v;
      savePrefs(this.prefs);
      this.radio.updateSettings({ aircraftVolume: v });
    });

    // IME-safe Command Input & Autocomplete
    this.cmdInput.addEventListener('input', () => {
      this.acIndex = -1;
      this.updateCommandPreview();
    });

    this.cmdInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' && this.acOptions.length > 0) {
        event.preventDefault();
        this.acIndex = (this.acIndex + 1) % this.acOptions.length;
        this.renderAutocomplete();
        return;
      }
      if (event.key === 'ArrowUp' && this.acOptions.length > 0) {
        event.preventDefault();
        this.acIndex = this.acIndex <= 0 ? this.acOptions.length - 1 : this.acIndex - 1;
        this.renderAutocomplete();
        return;
      }
      if (event.key === 'Tab' && this.acOptions.length > 0) {
        event.preventDefault();
        const pick = this.acOptions[this.acIndex >= 0 ? this.acIndex : 0];
        this.applyAutocompleteOption(pick);
        return;
      }
      if (event.key === 'Escape') {
        this.acBox.classList.remove('open');
        this.acIndex = -1;
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        // IME composition safety check per Modern Web Guidance
        if (event.isComposing || event.keyCode === 229) return;
        if (this.acIndex >= 0 && this.acOptions[this.acIndex]) {
          this.applyAutocompleteOption(this.acOptions[this.acIndex]);
          this.acIndex = -1;
          // If the completed command is already valid & has no trailing space, submit immediately
          if (!this.cmdInput.value.endsWith(' ')) {
            this.cmdForm.requestSubmit();
          }
          return;
        }
        this.cmdForm.requestSubmit();
      }
    });

    this.cmdForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitCommandString(this.cmdInput.value);
    });

    // Push-To-Talk pointer & keyboard hold
    this.pttBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.radio.unlockAudio();
      this.ptt.start();
    });
    const stopPtt = () => this.ptt.stop();
    this.pttBtn.addEventListener('pointerup', stopPtt);
    this.pttBtn.addEventListener('pointercancel', stopPtt);
    this.pttBtn.addEventListener('pointerleave', stopPtt);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'ControlRight' && !e.repeat) {
        this.radio.unlockAudio();
        this.ptt.start();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ControlRight') {
        this.ptt.stop();
      }
    });
  }

  private populateAirportSelector(): void {
    const container = document.getElementById('airport-cards')!;
    container.innerHTML = '';
    for (const ap of AIRPORT_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `airport-card${ap.icao === this.chosenAirportIcao ? ' selected' : ''}`;
      btn.dataset.icao = ap.icao;
      const rwys = ap.runways.map((r) => `${r.id} (${r.lengthM}m)`).join(' · ');
      const standCount = ap.nodes.filter((n) => n.kind === 'stand').length;
      btn.innerHTML = `
        <span class="airport-icao">${ap.icao} / ${ap.iata}</span>
        <strong>${ap.shortName}</strong>
        <span style="font-size:0.82em;color:var(--color-text-muted)">${rwys}</span>
        <span style="font-size:0.78em;color:var(--color-dep)">${standCount} stanowisk · TWR ${ap.towerFreq} MHz</span>
      `;
      btn.addEventListener('click', () => {
        this.chosenAirportIcao = ap.icao;
        container.querySelectorAll('.airport-card').forEach((el) => {
          el.classList.toggle('selected', (el as HTMLElement).dataset.icao === ap.icao);
        });
        this.populateScenarioDropdown(ap.icao);
      });
      container.appendChild(btn);
    }
    this.populateScenarioDropdown(this.chosenAirportIcao);
    this.updateStartDialogVisibility();
  }

  private populateScenarioDropdown(icao: string): void {
    const ap = getAirport(icao);
    const sel = document.getElementById('sel-scenario') as HTMLSelectElement;
    sel.innerHTML = '';
    for (const sc of ap.scenarios) {
      const opt = document.createElement('option');
      opt.value = sc.id;
      opt.textContent = sc.title;
      sel.appendChild(opt);
    }
  }

  private updateStartDialogVisibility(): void {
    const mode = (document.getElementById('sel-game-mode') as HTMLSelectElement).value as GameMode;
    document.getElementById('group-scenario')!.style.display = mode === 'scenario' ? 'flex' : 'none';
    document.getElementById('group-traffic')!.style.display = mode === 'session' ? 'flex' : 'none';
  }

  private startNewSessionFromDialog(): void {
    this.radio.unlockAudio();
    const ap = getAirport(this.chosenAirportIcao);
    const mode = (document.getElementById('sel-game-mode') as HTMLSelectElement).value as GameMode;
    const scenarioId = (document.getElementById('sel-scenario') as HTMLSelectElement).value;
    const trafficLevel = (document.getElementById('sel-traffic') as HTMLSelectElement).value as TrafficLevel;
    const lang = (document.getElementById('sel-start-lang') as HTMLSelectElement).value as PhraseologyLang;

    this.prefs.airportIcao = ap.icao;
    this.prefs.lang = lang;
    savePrefs(this.prefs);
    this.radio.updateSettings({ lang });
    this.ptt.setLanguage(lang);
    (document.getElementById('sel-phrase-lang') as HTMLSelectElement).value = lang;

    this.radio.stopAll();
    this.selectedCallsign = null;
    this.cmdInput.value = '';
    this.acOptions = [];
    this.acIndex = -1;
    this.renderAutocomplete();
    this.renderer.setSelection(null, null);
    this.lastLogRenderedCount = 0;
    this.radioLogEl.innerHTML = '';

    this.sim = createInitialSimState({
      airport: ap,
      mode,
      scenarioId: mode === 'scenario' ? scenarioId : undefined,
      trafficLevel,
      durationMin: 30,
      hooks: this.getSimHooks(),
    });

    // Read out initial waiting calls gently on frequency
    for (const msg of this.sim.radioLog.slice(0, 2)) {
      this.radio.enqueue(msg, 1);
    }

    this.dlgAirport.close();
    this.syncAirportHeader();
    this.setTimeScale(1);
    this.renderer.resetCamera(ap.boundsRadiusM, ap.defaultCenter);
    this.renderRadioLog(true);
    this.renderStrips();
    this.setFeedback(`Rozpoczęto kontrolę na ${ap.icao} (${ap.towerFreq} MHz).`, 'ready');
  }

  private getSimHooks() {
    return {
      onRadioMessage: (msg: SimState['radioLog'][number]) => {
        this.radio.enqueue(msg, this.sim.timeScale);
      },
      onRunwaySound: (kind: 'takeoff' | 'touchdown') => {
        if (!this.prefs.muted) {
          this.radio.dsp.playJetRumble(kind, this.prefs.aircraftVolume);
        }
      },
    };
  }

  private syncSettingsInputs(): void {
    (document.getElementById('sel-theme') as HTMLSelectElement).value = this.prefs.theme;
    (document.getElementById('sel-text-size') as HTMLSelectElement).value = this.prefs.textSize;
    (document.getElementById('sel-phrase-lang') as HTMLSelectElement).value = this.prefs.lang;
    (document.getElementById('sel-start-lang') as HTMLSelectElement).value = this.prefs.lang;
    (document.getElementById('sel-tts-backend') as HTMLSelectElement).value = this.prefs.ttsBackend;
    const r = Math.round(this.prefs.radioVolume * 100);
    const s = Math.round(this.prefs.staticVolume * 100);
    const a = Math.round(this.prefs.aircraftVolume * 100);
    (document.getElementById('rng-radio-vol') as HTMLInputElement).value = String(r);
    (document.getElementById('lbl-radio-vol') as HTMLSpanElement).textContent = `${r}%`;
    (document.getElementById('rng-static-vol') as HTMLInputElement).value = String(s);
    (document.getElementById('lbl-static-vol') as HTMLSpanElement).textContent = `${s}%`;
    (document.getElementById('rng-aircraft-vol') as HTMLInputElement).value = String(a);
    (document.getElementById('lbl-aircraft-vol') as HTMLSpanElement).textContent = `${a}%`;
  }

  private syncAirportHeader(): void {
    const ap = this.sim.airport;
    document.getElementById('hdr-icao')!.textContent = ap.icao;
    document.getElementById('hdr-iata')!.textContent = ap.iata;
    document.getElementById('hdr-freq')!.textContent = `TWR ${ap.towerFreq}`;
    document.getElementById('hud-wind-info')!.textContent =
      `${this.sim.weather.metarRaw} · WIATR ${String(this.sim.weather.windDirDeg).padStart(3, '0')}°/${this.sim.weather.windSpeedKt}G${this.sim.weather.windGustKt} KT`;

    const selDep = document.getElementById('sel-dep-rwy') as HTMLSelectElement;
    const selArr = document.getElementById('sel-arr-rwy') as HTMLSelectElement;
    selDep.innerHTML = '';
    selArr.innerHTML = '';
    for (const rwy of ap.runways) {
      for (const end of rwy.ends) {
        const o1 = document.createElement('option');
        o1.value = end.designator;
        o1.textContent = end.designator;
        selDep.appendChild(o1);
        const o2 = document.createElement('option');
        o2.value = end.designator;
        o2.textContent = end.designator;
        selArr.appendChild(o2);
      }
    }
    selDep.value = this.sim.activeDepRunway;
    selArr.value = this.sim.activeArrRunway;

    document.getElementById('sandbox-bar')!.classList.toggle('visible', this.sim.mode === 'sandbox');
  }

  private setTimeScale(speed: 0 | 1 | 2 | 4 | 10): void {
    this.sim.timeScale = speed;
    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.speed) === speed);
    });
  }

  private selectAircraft(callsign: string, track: boolean): void {
    this.selectedCallsign = callsign;
    const ac = this.sim.aircraft.find((a) => a.callsign === callsign) ?? null;
    if (track) {
      this.renderer.followAircraft(ac);
    }
    this.cmdInput.value = `${callsign} `;
    this.cmdInput.focus();
    this.acIndex = -1;
    this.updateCommandPreview();
    this.renderStrips();
  }

  private handleStandClick(stand: AirportNode): void {
    const info = stand.standInfo;
    if (!info) return;
    const selectedAc = this.selectedCallsign
      ? this.sim.aircraft.find((a) => a.callsign === this.selectedCallsign)
      : null;

    if (
      selectedAc &&
      selectedAc.kind === 'ARR' &&
      (selectedAc.phase === 'VACATING' ||
        selectedAc.phase === 'TAXIING_IN' ||
        selectedAc.phase === 'LANDING_ROLL' ||
        selectedAc.phase === 'FINAL_APPROACH')
    ) {
      this.cmdInput.value = `${selectedAc.callsign} ${info.label} `;
      this.cmdInput.focus();
      this.acIndex = -1;
      this.updateCommandPreview();
      return;
    }

    const modeTxt = info.pushbackRequired ? 'PSHBK' : 'START';
    const jetTxt = info.hasJetway ? ' · Rękaw' : '';
    this.setFeedback(
      `${info.label} (${info.apronName ?? 'APRON'}, max ${info.maxClass}, ${modeTxt}${jetTxt}) — wybierz przylot, aby wyznaczyć kołowanie.`,
      'neutral'
    );
  }

  private updateCommandPreview(): void {
    const raw = this.cmdInput.value;
    const tokens = raw.trim().toUpperCase().split(/\s+/).filter(Boolean);
    if (tokens.length > 0) {
      const match = this.sim.aircraft.find((a) => a.callsign.toUpperCase() === tokens[0]);
      if (match) {
        this.selectedCallsign = match.callsign;
      }
    }

    const parsed = parseCommand(raw, this.sim);
    this.renderer.setSelection(this.selectedCallsign, parsed.previewRoute ?? null);

    if (raw.trim().length === 0) {
      this.setFeedback('Kliknij samolot lub wpisz komendę (np. LOT285 PSHBK E).', 'neutral');
    } else if (parsed.ok) {
      this.setFeedback('Komenda gotowa — naciśnij Enter, aby nadać przez radio.', 'ready');
    } else if (parsed.previewRoute?.insufficientRunway) {
      this.setFeedback(parsed.error ?? 'Za krótki rozbieg!', 'error');
    } else if (parsed.previewRoute?.blockedByRunway) {
      this.setFeedback(parsed.error ?? 'Trasa przecina pas — dodaj CROSS lub -pas.', 'warn');
    } else if (parsed.error && !parsed.incomplete) {
      this.setFeedback(parsed.error, 'error');
    } else {
      this.setFeedback('Wpisuj dalej lub wybierz podpowiedź (Tab / ↑↓)...', 'neutral');
    }

    this.acOptions = getAutocompleteSuggestions(raw, this.sim);
    this.renderAutocomplete();
  }

  private renderAutocomplete(): void {
    if (this.acOptions.length === 0 || document.activeElement !== this.cmdInput) {
      this.acBox.classList.remove('open');
      this.acBox.innerHTML = '';
      return;
    }

    this.acBox.classList.add('open');
    this.acBox.innerHTML = '';
    this.acOptions.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ac-item${i === this.acIndex ? ' active' : ''}`;
      btn.innerHTML = `
        <span class="ac-token">${opt.label}</span>
        <span class="ac-desc">${opt.description}</span>
      `;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.applyAutocompleteOption(opt);
      });
      this.acBox.appendChild(btn);
    });
  }

  private applyAutocompleteOption(opt: AutocompleteOption): void {
    const raw = this.cmdInput.value;
    const endsWithSpace = /\s$/.test(raw);
    const trimmed = raw.trimStart();
    if (!trimmed) {
      this.cmdInput.value = opt.insertText;
    } else if (endsWithSpace) {
      this.cmdInput.value = `${raw}${opt.insertText}`;
    } else {
      const parts = trimmed.split(/\s+/);
      parts[parts.length - 1] = opt.insertText;
      this.cmdInput.value = parts.join(' ');
    }
    this.cmdInput.focus();
    this.updateCommandPreview();
  }

  private submitCommandString(raw: string): void {
    if (!raw.trim()) {
      return;
    }
    this.radio.unlockAudio();
    const res = executeCommand(this.sim, raw, this.getSimHooks());
    if (!res.ok) {
      this.setFeedback(res.error ?? 'Niepoprawna komenda', 'error');
      this.radio.dsp.playUiTone('warning');
      return;
    }
    this.radio.dsp.playUiTone('click');
    this.cmdInput.value = '';
    this.acOptions = [];
    this.acIndex = -1;
    this.acBox.classList.remove('open');
    this.renderer.setSelection(this.selectedCallsign, null);
    this.setFeedback('Instrukcja nadana na częstotliwości wieży.', 'ready');
    this.renderRadioLog();
    this.renderStrips();
  }

  private setFeedback(text: string, state: 'neutral' | 'ready' | 'warn' | 'error'): void {
    this.cmdFeedback.textContent = text;
    this.cmdFeedback.className = `cmd-feedback ${state === 'neutral' ? '' : state}`;
  }

  private renderStrips(): void {
    const deps = this.sim.aircraft.filter((a) => a.kind === 'DEP');
    const arrs = this.sim.aircraft
      .filter((a) => a.kind === 'ARR')
      .sort((a, b) => a.distanceNm - b.distanceNm);

    document.getElementById('strips-counter')!.textContent = `${this.sim.aircraft.length} RUCHÓW`;
    document.getElementById('dep-count')!.textContent = String(deps.length);
    document.getElementById('arr-count')!.textContent = String(arrs.length);

    const renderGroup = (container: HTMLDivElement, list: typeof deps, cls: 'dep' | 'arr') => {
      container.innerHTML = '';
      for (const ac of list) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `flight-strip ${cls}${ac.callsign === this.selectedCallsign ? ' selected' : ''}`;
        el.innerHTML = `
          <div class="strip-bar"></div>
          <div class="strip-main">
            <div class="strip-top">
              <span>${ac.callsign}</span>
              <span class="strip-type">${ac.typeIcao} · ${ac.wtc}</span>
              ${ac.callWaitingSinceSec !== null ? '<span class="call-waiting-badge">● RADIO</span>' : ''}
            </div>
            <div class="strip-sub">${ac.standLabel} → ${ac.destinationOrOrigin} · ${distToThresholdText(ac)}</div>
          </div>
          <div class="strip-right">
            <span class="strip-rwy">${ac.assignedRunway}</span>
            <span>${Math.round(ac.speedKts)} KT</span>
          </div>
        `;
        el.addEventListener('click', () => this.selectAircraft(ac.callsign, false));
        el.addEventListener('dblclick', () => this.selectAircraft(ac.callsign, true));
        container.appendChild(el);
      }
    };

    renderGroup(this.depStripsEl, deps, 'dep');
    renderGroup(this.arrStripsEl, arrs, 'arr');
  }

  private renderRadioLog(force = false): void {
    if (!force && this.lastLogRenderedCount === this.sim.radioLog.length) return;
    const startIdx = force ? 0 : this.lastLogRenderedCount;
    for (let i = startIdx; i < this.sim.radioLog.length; i++) {
      const msg = this.sim.radioLog[i];
      const row = document.createElement('div');
      row.className = 'radio-entry';
      const timeSpan = document.createElement('span');
      timeSpan.className = 'radio-time';
      timeSpan.textContent = formatSimTime(msg.simTimeSec);

      const spkSpan = document.createElement('span');
      spkSpan.className = `radio-spk ${msg.speaker === 'TOWER' ? 'tower' : 'pilot'}`;
      spkSpan.textContent = msg.speaker === 'TOWER' ? 'WIEŻA' : msg.callsign;

      const txtSpan = document.createElement('span');
      txtSpan.className = 'radio-txt';
      txtSpan.textContent = msg.displayText;

      const replay = document.createElement('button');
      replay.type = 'button';
      replay.className = 'replay-btn';
      replay.textContent = '🔊';
      replay.setAttribute('aria-label', `Odtwórz komunikat ${msg.callsign}`);
      replay.addEventListener('click', () => this.radio.replay(msg));

      row.append(timeSpan, spkSpan, txtSpan, replay);
      this.radioLogEl.appendChild(row);
    }
    this.lastLogRenderedCount = this.sim.radioLog.length;
    this.radioLogEl.scrollTop = this.radioLogEl.scrollHeight;
  }

  private renderScoreDialog(): void {
    const body = document.getElementById('score-dialog-body')!;
    const fb = getScoreFeedback(this.sim);
    const s = this.sim.score;

    body.innerHTML = `
      <div class="form-grid">
        <div class="cmd-ref-card">
          <div>Aktualny TWRSCORE</div>
          <strong style="font-size:1.7em;font-family:var(--font-mono)">${s.current.toFixed(1)}</strong>
          <div style="font-size:0.8em;color:var(--color-text-muted)">Limit bezpieczeństwa: ${s.cap.toFixed(1)} · Rekord: ${s.best.toFixed(1)}</div>
        </div>
        <div class="cmd-ref-card">
          <div>Obsłużony ruch</div>
          <strong style="font-size:1.4em;font-family:var(--font-mono)">DEP ${s.departuresHandled} / ARR ${s.arrivalsHandled}</strong>
          <div style="font-size:0.8em;color:var(--color-text-muted)">Incydenty bezpieczeństwa: ${s.incidents}</div>
        </div>
      </div>

      <div class="cmd-ref-card">
        <strong>Wymaga uwagi teraz:</strong>
        <ul style="margin:6px 0 0 18px;padding:0">
          ${(fb.attention.length ? fb.attention : ['Brak pilnych zaległości.']).map((t) => `<li>${t}</li>`).join('')}
        </ul>
      </div>

      <div class="cmd-ref-card">
        <strong>Co idzie dobrze:</strong>
        <ul style="margin:6px 0 0 18px;padding:0">
          ${fb.good.map((t) => `<li>${t}</li>`).join('')}
        </ul>
      </div>

      <div style="display:flex;flex-direction:column;gap:5px">
        <strong>Ostatnie zdarzenia i uwagi:</strong>
        ${s.remarks
          .slice(0, 14)
          .map(
            (r) => `
          <div class="remark-row">
            <span>${formatSimTime(r.simTimeSec)} · ${r.message}</span>
            <span style="font-weight:700;color:${r.delta > 0 ? 'var(--color-arr)' : r.delta < 0 ? 'var(--color-danger)' : 'var(--color-text-muted)'}">
              ${r.delta > 0 ? '+' : ''}${r.delta.toFixed(1)}
            </span>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  private updateHudAndVu(): void {
    document.getElementById('hdr-clock')!.textContent = formatSimTime(this.sim.simTimeSec);
    const scoreEl = document.getElementById('hdr-score')!;
    scoreEl.textContent = this.sim.score.current.toFixed(1);
    scoreEl.className =
      this.sim.score.current >= 90
        ? 'score-good'
        : this.sim.score.current >= 65
          ? 'score-warn'
          : 'score-bad';
    document.getElementById('hdr-score-trend')!.textContent =
      this.sim.score.trend > 0.05 ? '▲' : this.sim.score.trend < -0.05 ? '▼' : '→';

    const status = this.radio.getStatus();
    const bars = this.vuMeterEl.querySelectorAll<HTMLElement>('.vu-bar');
    const level = status.vuLevel;
    bars.forEach((bar, idx) => {
      const thresh = (idx + 1) / bars.length;
      const lit = level >= thresh * 0.85;
      bar.classList.toggle('lit', lit);
      bar.classList.toggle('hot', lit && idx >= 5);
      bar.style.height = lit ? `${4 + Math.min(8, Math.round(level * 10))}px` : '4px';
    });

    if (status.activeTx) {
      this.activeTxBanner.classList.add('visible');
      this.txBannerDot.className = `tx-dot${status.activeTx.speaker === 'PILOT' ? ' pilot' : ''}`;
      this.txBannerText.textContent = `${status.activeTx.speaker === 'TOWER' ? 'WIEŻA' : status.activeTx.callsign}: ${status.activeTx.displayText}`;
    } else {
      this.activeTxBanner.classList.remove('visible');
    }
  }

  private loop(nowMs: number): void {
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    stepSimulation(this.sim, dtSec, this.getSimHooks());
    this.renderer.render(this.sim, nowMs);
    this.updateHudAndVu();

    this.uiTickAccum += dtSec;
    if (this.uiTickAccum >= 0.35) {
      this.uiTickAccum = 0;
      this.renderStrips();
      this.renderRadioLog();
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}
