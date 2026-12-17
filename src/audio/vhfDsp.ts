export class VhfRadioDsp {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeBed: {
    noiseSrc: AudioBufferSourceNode;
    bedGain: GainNode;
    humOsc?: OscillatorNode;
    humGain?: GainNode;
  } | null = null;

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.noiseBuffer = this.buildPinkNoiseBuffer(this.ctx, 2.5);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return true;
  }

  public getContext(): AudioContext | null {
    if (!this.ctx) this.unlock();
    return this.ctx;
  }

  private buildPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + b3 + white * 0.1848) * 0.12;
      b3 = white * 0.115926;
    }
    return buffer;
  }

  private buildAmSaturationCurve(amount = 14): Float32Array<ArrayBuffer> {
    const n = 512;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  public playSquelchOpen(staticGain = 0.7): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1850;
    hp.Q.value = 1.4;

    const gain = ctx.createGain();
    const peak = Math.max(0.02, 0.26 * staticGain);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.8, 0.032);
  }

  public playSquelchClose(staticGain = 0.7): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 0.9;

    const gain = ctx.createGain();
    const peak = Math.max(0.02, 0.22 * staticGain);
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.8, 0.065);
  }

  public startCarrierBed(speaker: 'TOWER' | 'PILOT', staticVolume: number): void {
    this.stopCarrierBed();
    const ctx = this.getContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer || staticVolume <= 0.01) return;

    const now = ctx.currentTime;
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;
    noiseSrc.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 340;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2850;

    const bedGain = ctx.createGain();
    const targetLevel = (speaker === 'PILOT' ? 0.14 : 0.08) * staticVolume;
    bedGain.gain.setValueAtTime(0.001, now);
    bedGain.gain.linearRampToValueAtTime(targetLevel, now + 0.025);

    noiseSrc.connect(hp);
    hp.connect(lp);
    lp.connect(bedGain);
    bedGain.connect(this.masterGain);
    noiseSrc.start(now, Math.random());

    let humOsc: OscillatorNode | undefined;
    let humGain: GainNode | undefined;
    if (speaker === 'PILOT') {
      humOsc = ctx.createOscillator();
      humOsc.type = 'triangle';
      humOsc.frequency.value = 148;
      humGain = ctx.createGain();
      humGain.gain.value = 0.014 * staticVolume;
      humOsc.connect(humGain);
      humGain.connect(this.masterGain);
      humOsc.start(now);
    }

    this.activeBed = { noiseSrc, bedGain, humOsc, humGain };
  }

  public stopCarrierBed(): void {
    if (!this.activeBed || !this.ctx) return;
    const { noiseSrc, bedGain, humOsc } = this.activeBed;
    this.activeBed = null;
    try {
      const now = this.ctx.currentTime;
      bedGain.gain.setTargetAtTime(0.0001, now, 0.012);
      noiseSrc.stop(now + 0.05);
      if (humOsc) humOsc.stop(now + 0.05);
    } catch {
      // Ignore already-stopped nodes
    }
  }

  public playHeterodyneBeep(): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1040, now);
    osc.frequency.linearRampToValueAtTime(1180, now + 0.12);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playPcmThroughVhfChain(
    buffer: AudioBuffer,
    speaker: 'TOWER' | 'PILOT',
    radioVolume: number,
    staticVolume: number
  ): Promise<void> {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain) return Promise.resolve();

    return new Promise((resolve) => {
      this.playSquelchOpen(staticVolume);
      this.startCarrierBed(speaker, staticVolume);

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 320;
      hp.Q.value = 0.8;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2950;
      lp.Q.value = 0.8;

      const peak = ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.value = 1180;
      peak.Q.value = 1.1;
      peak.gain.value = 4.5;

      const shaper = ctx.createWaveShaper();
      shaper.curve = this.buildAmSaturationCurve(speaker === 'PILOT' ? 18 : 10);
      shaper.oversample = '2x';

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;

      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.05, radioVolume * 1.15);

      src.connect(hp);
      hp.connect(lp);
      lp.connect(peak);
      peak.connect(shaper);
      shaper.connect(comp);
      comp.connect(gain);
      gain.connect(this.masterGain!);

      src.onended = () => {
        this.stopCarrierBed();
        this.playSquelchClose(staticVolume);
        setTimeout(resolve, 65);
      };

      src.start(ctx.currentTime + 0.025);
    });
  }

  public playUiTone(kind: 'click' | 'alert' | 'warning'): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === 'click') {
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.04);
    } else if (kind === 'alert') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.setValueAtTime(840, now + 0.07);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.setValueAtTime(340, now + 0.11);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  }

  public playJetRumble(kind: 'takeoff' | 'touchdown', volume = 0.4): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer || volume <= 0.02) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(kind === 'takeoff' ? 240 : 180, now);
    if (kind === 'takeoff') {
      lp.frequency.linearRampToValueAtTime(380, now + 1.4);
    }

    const gain = ctx.createGain();
    const dur = kind === 'takeoff' ? 2.2 : 0.7;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18 * volume, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.05);
  }

  public getVuLevel(): number {
    if (!this.analyser || !this.freqBins) return 0;
    this.analyser.getByteTimeDomainData(this.freqBins);
    let sum = 0;
    for (let i = 0; i < this.freqBins.length; i++) {
      const v = (this.freqBins[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.freqBins.length);
    return Math.min(1, rms * 5.5);
  }
}
