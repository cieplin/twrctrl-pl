/**
 * Lightweight 100% offline formant speech PCM synthesizer.
 * Renders raw 16kHz PCM audio buffers for any text so that speech can pass
 * directly through the Web Audio VHF 320-2950 Hz bandpass + AM saturation DSP chain,
 * even on systems or browsers without OS speech synthesis voices.
 */

interface FormantFrame {
  voiced: boolean;
  f1: number;
  f2: number;
  f3: number;
  durMs: number;
  fricativeFreq?: number;
  amp: number;
}

const VOWEL_FORMANTS: Record<string, [number, number, number]> = {
  a: [730, 1180, 2450],
  ą: [680, 1080, 2400],
  e: [530, 1840, 2480],
  ę: [540, 1780, 2460],
  i: [310, 2260, 2900],
  o: [570, 880, 2410],
  ó: [340, 840, 2250],
  u: [330, 860, 2240],
  y: [390, 1960, 2550],
};

function charToFrame(ch: string, prevChar: string): FormantFrame {
  const c = ch.toLowerCase();
  if (VOWEL_FORMANTS[c]) {
    const [f1, f2, f3] = VOWEL_FORMANTS[c];
    return { voiced: true, f1, f2, f3, durMs: 78, amp: 0.95 };
  }
  if ('lmnrjwłń'.includes(c)) {
    return { voiced: true, f1: 360, f2: 1320, f3: 2420, durMs: 54, amp: 0.65 };
  }
  if ('bdgzżź'.includes(c)) {
    return { voiced: true, f1: 280, f2: 1450, f3: 2350, durMs: 46, fricativeFreq: 2100, amp: 0.55 };
  }
  if ('sfhszcśźć'.includes(c)) {
    return { voiced: false, f1: 450, f2: 1700, f3: 2600, durMs: 56, fricativeFreq: c === 'f' ? 2400 : 3200, amp: 0.42 };
  }
  if ('ptk'.includes(c)) {
    return { voiced: false, f1: 400, f2: 1500, f3: 2500, durMs: prevChar === ' ' ? 48 : 38, fricativeFreq: 1900, amp: 0.48 };
  }
  if (c === ',' || c === '.') {
    return { voiced: false, f1: 0, f2: 0, f3: 0, durMs: c === '.' ? 130 : 85, amp: 0 };
  }
  if (c === ' ') {
    return { voiced: false, f1: 0, f2: 0, f3: 0, durMs: 42, amp: 0 };
  }
  return { voiced: true, f1: 500, f2: 1500, f3: 2400, durMs: 45, amp: 0.4 };
}

export function synthesizeOfflinePcmBuffer(
  ctx: AudioContext,
  text: string,
  basePitch = 1.0,
  rate = 1.12
): AudioBuffer {
  const sampleRate = 16000;
  const chars = text.trim().split('');
  const frames: FormantFrame[] = [];
  for (let i = 0; i < chars.length; i++) {
    frames.push(charToFrame(chars[i], chars[i - 1] ?? ' '));
  }

  const speedDiv = Math.max(0.75, Math.min(1.6, rate));
  const totalSamples = Math.max(
    1600,
    frames.reduce((sum, f) => sum + Math.floor(((f.durMs / speedDiv) / 1000) * sampleRate), 0)
  );

  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const out = buffer.getChannelData(0);

  const f0Base = 128 * basePitch;
  let phase = 0;
  let sampleIdx = 0;

  // 3 parallel biquad resonator states
  let y1a = 0, y2a = 0;
  let y1b = 0, y2b = 0;
  let y1c = 0, y2c = 0;

  for (let fIdx = 0; fIdx < frames.length; fIdx++) {
    const fr = frames[fIdx];
    const len = Math.floor(((fr.durMs / speedDiv) / 1000) * sampleRate);
    const progress = fIdx / Math.max(1, frames.length);
    const f0 = f0Base * (1.06 - progress * 0.14 + Math.sin(progress * Math.PI * 3) * 0.03);

    const calcCoeffs = (freq: number, bw: number) => {
      if (freq <= 0) return { a1: 0, a2: 0, b0: 0 };
      const r = Math.exp((-Math.PI * bw) / sampleRate);
      const cosW = Math.cos((2 * Math.PI * freq) / sampleRate);
      return { a1: 2 * r * cosW, a2: -(r * r), b0: 1 - r };
    };

    const c1 = calcCoeffs(fr.f1, 95);
    const c2 = calcCoeffs(fr.f2, 130);
    const c3 = calcCoeffs(fr.f3, 180);

    for (let i = 0; i < len && sampleIdx < totalSamples; i++) {
      const env = Math.sin((Math.PI * i) / Math.max(1, len));
      let excitation = 0;

      if (fr.amp > 0) {
        if (fr.voiced) {
          phase += f0 / sampleRate;
          if (phase >= 1) phase -= 1;
          // Soft glottal pulse (Rosenberg-like)
          const pulse = phase < 0.42 ? Math.sin((Math.PI * phase) / 0.42) : -0.18 * Math.sin((Math.PI * (phase - 0.42)) / 0.58);
          excitation += pulse * 0.72;
        }
        if (fr.fricativeFreq) {
          excitation += (Math.random() * 2 - 1) * 0.38;
        }
      }

      const o1 = c1.b0 * excitation + c1.a1 * y1a + c1.a2 * y2a;
      y2a = y1a;
      y1a = o1;

      const o2 = c2.b0 * excitation + c2.a1 * y1b + c2.a2 * y2b;
      y2b = y1b;
      y1b = o2;

      const o3 = c3.b0 * excitation + c3.a1 * y1c + c3.a2 * y2c;
      y2c = y1c;
      y1c = o3;

      const val = (o1 * 0.65 + o2 * 0.35 + o3 * 0.16) * fr.amp * (0.35 + 0.65 * env);
      out[sampleIdx++] = Math.max(-0.95, Math.min(0.95, val));
    }
  }

  return buffer;
}
