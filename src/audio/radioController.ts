import type { PhraseologyLang, RadioMessage } from '../sim/types.ts';
import { VhfRadioDsp } from './vhfDsp.ts';
import { synthesizeOfflinePcmBuffer } from './vhfFormantSynth.ts';

export type TtsBackendMode = 'auto' | 'system' | 'dsp-pcm';

export interface RadioSettings {
  muted: boolean;
  radioVolume: number; // 0..1
  staticVolume: number; // 0..1
  uiVolume: number; // 0..1
  aircraftVolume: number; // 0..1
  lang: PhraseologyLang;
  ttsBackend: TtsBackendMode;
}

export interface RadioStatus {
  activeTx: RadioMessage | null;
  queueLength: number;
  vuLevel: number;
  systemVoicesCount: number;
  activeEngine: 'system-vhf' | 'dsp-pcm' | 'muted';
}

export class RadioController {
  public readonly dsp = new VhfRadioDsp();
  private queue: RadioMessage[] = [];
  private activeTx: RadioMessage | null = null;
  private isSpeaking = false;
  private voices: SpeechSynthesisVoice[] = [];
  private settings: RadioSettings;
  private onStatusChange?: (status: RadioStatus) => void;

  constructor(settings: RadioSettings, onStatusChange?: (status: RadioStatus) => void) {
    this.settings = { ...settings };
    this.onStatusChange = onStatusChange;
    this.refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        this.refreshVoices();
      });
    }
  }

  public refreshVoices(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.voices = window.speechSynthesis.getVoices() ?? [];
    }
  }

  public unlockAudio(): void {
    this.dsp.unlock();
    this.refreshVoices();
  }

  public updateSettings(next: Partial<RadioSettings>): void {
    this.settings = { ...this.settings, ...next };
    if (this.settings.muted) {
      this.stopAll();
    }
    this.emitStatus();
  }

  public getSettings(): RadioSettings {
    return { ...this.settings };
  }

  public getStatus(): RadioStatus {
    const useDsp = this.shouldUseDspPcm();
    return {
      activeTx: this.activeTx,
      queueLength: this.queue.length,
      vuLevel: this.activeTx ? Math.max(0.18, this.dsp.getVuLevel()) : 0,
      systemVoicesCount: this.voices.length,
      activeEngine: this.settings.muted ? 'muted' : useDsp ? 'dsp-pcm' : 'system-vhf',
    };
  }

  public enqueue(msg: RadioMessage, timeScale = 1): void {
    if (this.settings.muted) return;
    // Prevent queue backlog when playing at 4x / 10x speed
    if (timeScale >= 4 && this.queue.length >= 2 && !msg.urgent) {
      return;
    }
    if (this.queue.length >= 8) {
      this.queue.shift();
    }
    this.queue.push(msg);
    this.emitStatus();
    if (!this.isSpeaking) {
      void this.processQueue();
    }
  }

  public replay(msg: RadioMessage): void {
    this.unlockAudio();
    this.stopAll();
    this.queue.unshift(msg);
    void this.processQueue();
  }

  public handlePttPressed(): void {
    this.unlockAudio();
    if (this.activeTx && this.activeTx.speaker === 'PILOT' && !this.settings.muted) {
      this.dsp.playHeterodyneBeep();
    }
  }

  public stopAll(): void {
    this.queue = [];
    this.activeTx = null;
    this.isSpeaking = false;
    this.dsp.stopCarrierBed();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.emitStatus();
  }

  private shouldUseDspPcm(): boolean {
    if (this.settings.ttsBackend === 'dsp-pcm') return true;
    if (this.settings.ttsBackend === 'system') return false;
    // In 'auto' mode, use system voices if offline voices exist for target lang, otherwise full DSP PCM
    const prefix = this.settings.lang === 'pl' ? 'pl' : 'en';
    const hasLangVoices = this.voices.some((v) => v.lang.toLowerCase().startsWith(prefix));
    return !hasLangVoices;
  }

  private pickVoice(msg: RadioMessage): SpeechSynthesisVoice | null {
    if (this.voices.length === 0) return null;
    const prefix = this.settings.lang === 'pl' ? 'pl' : 'en';
    const matching = this.voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    const localMatching = matching.filter((v) => v.localService);
    const pool = localMatching.length > 0 ? localMatching : matching.length > 0 ? matching : this.voices;
    return pool[msg.voiceSeed % pool.length] ?? null;
  }

  private async processQueue(): Promise<void> {
    if (this.isSpeaking) return;
    this.isSpeaking = true;

    while (this.queue.length > 0 && !this.settings.muted) {
      const msg = this.queue.shift()!;
      this.activeTx = msg;
      this.emitStatus();

      const text = this.settings.lang === 'pl' ? msg.spokenTextPl : msg.spokenTextEn;
      const useDsp = this.shouldUseDspPcm();

      if (useDsp) {
        const ctx = this.dsp.getContext();
        if (ctx) {
          const pcm = synthesizeOfflinePcmBuffer(ctx, text, msg.voicePitch, msg.voiceRate);
          await this.dsp.playPcmThroughVhfChain(
            pcm,
            msg.speaker,
            this.settings.radioVolume,
            this.settings.staticVolume
          );
        }
      } else {
        await this.speakWithSystemAndVhfOverlay(msg, text);
      }

      // Natural half-duplex gap between transmissions
      await new Promise((r) => setTimeout(r, msg.speaker === 'TOWER' ? 280 : 190));
    }

    this.activeTx = null;
    this.isSpeaking = false;
    this.emitStatus();
  }

  private speakWithSystemAndVhfOverlay(msg: RadioMessage, text: string): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(watchdog);
        this.dsp.stopCarrierBed();
        this.dsp.playSquelchClose(this.settings.staticVolume);
        setTimeout(resolve, 75);
      };

      // Guard against browser speechSynthesis implementations that hang without firing onend
      const estMs = Math.min(9000, Math.max(2200, text.length * 85));
      const watchdog = setTimeout(finish, estMs);

      this.dsp.playSquelchOpen(this.settings.staticVolume);
      this.dsp.startCarrierBed(msg.speaker, this.settings.staticVolume);

      try {
        const utt = new SpeechSynthesisUtterance(text);
        const voice = this.pickVoice(msg);
        if (voice) utt.voice = voice;
        utt.lang = this.settings.lang === 'pl' ? 'pl-PL' : 'en-US';
        utt.pitch = msg.voicePitch;
        utt.rate = msg.voiceRate;
        utt.volume = Math.max(0.05, Math.min(1, this.settings.radioVolume));
        utt.onend = finish;
        utt.onerror = finish;
        window.speechSynthesis.speak(utt);
      } catch {
        finish();
      }
    });
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatus());
  }
}
