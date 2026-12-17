import type { PhraseologyLang } from '../sim/types.ts';

export interface PttCallbacks {
  onStateChange: (active: boolean, statusText: string) => void;
  onTranscript: (rawTranscript: string, isFinal: boolean) => void;
  onError: (message: string) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export class PttRecognizer {
  private recognition: SpeechRecognitionLike | null = null;
  private isListening = false;
  private lang: PhraseologyLang = 'en';
  private callbacks: PttCallbacks;

  constructor(callbacks: PttCallbacks) {
    this.callbacks = callbacks;
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  public setLanguage(lang: PhraseologyLang): void {
    this.lang = lang;
  }

  public start(): void {
    if (this.isListening) return;
    if (!this.isSupported()) {
      this.callbacks.onError(
        'Twoja przeglądarka nie obsługuje rozpoznawania mowy SpeechRecognition. Użyj komend z klawiatury.'
      );
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;

    try {
      const rec = new Ctor();
      rec.lang = this.lang === 'pl' ? 'pl-PL' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      // Enable offline on-device speech recognition when supported (Chrome 139+)
      if ('processLocally' in rec) {
        rec.processLocally = true;
      }

      rec.onresult = (ev) => {
        let combined = '';
        let anyFinal = false;
        for (let i = 0; i < ev.results.length; i++) {
          const res = ev.results[i];
          combined += `${res[0]?.transcript ?? ''} `;
          if (res.isFinal) anyFinal = true;
        }
        this.callbacks.onTranscript(combined.trim(), anyFinal);
      };

      rec.onerror = (ev) => {
        this.isListening = false;
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          this.callbacks.onError('Brak uprawnień do mikrofonu dla trybu Push-To-Talk.');
        } else if (ev.error === 'network') {
          this.callbacks.onError(
            'Rozpoznawanie mowy w tej przeglądarce wymaga modelu lokalnego lub połączenia. Klawiatura działa w 100% offline.'
          );
        } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
          this.callbacks.onError(`Błąd mikrofonu PTT: ${ev.error}`);
        }
        this.callbacks.onStateChange(false, 'PTT gotowe');
      };

      rec.onend = () => {
        this.isListening = false;
        this.callbacks.onStateChange(false, 'PTT gotowe');
      };

      this.recognition = rec;
      this.isListening = true;
      this.callbacks.onStateChange(true, 'NADAJĘ (PTT)...');
      rec.start();
    } catch {
      this.isListening = false;
      this.callbacks.onError('Nie udało się uruchomić mikrofonu PTT.');
      this.callbacks.onStateChange(false, 'PTT niedostępne');
    }
  }

  public stop(): void {
    if (!this.isListening || !this.recognition) return;
    this.isListening = false;
    try {
      this.recognition.stop();
    } catch {
      // Ignore
    }
    this.callbacks.onStateChange(false, 'Przetwarzanie komendy...');
  }
}
