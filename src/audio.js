import { binRange, clamp } from './config.js';

export const NBANDS = 32;
const F_MIN = 40, F_MAX = 14000;

// Motor de audio único: un AudioContext, un <audio> persistente y un sintetizador con planificador.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.source = 'none';          // 'none' | 'file' | 'synth'
    this.playing = false;
    this.fileName = '';
    this.onChange = () => {};
    this.onEnded = () => {};
    this.bands = new Float32Array(NBANDS);
    this.bass = 0; this.mids = 0; this.treble = 0;
    this.kick = false; this.kickAt = -1e9;
    this._bassAvg = 0; this._bassPrev = 0;
    this._ranges = [];
    this._u8 = null;
    this._synthTimer = null;
    this._objectUrl = null;
    this.fftSize = 2048;
    this.startAt = 0;      // punto de la canción donde empieza la grabación
    this.peaks = null;     // resumen de la onda para dibujarla
  }

  init() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext;
    this.ctx = new C();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.smoothingTimeConstant = 0.5;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -10;
    this.dest = this.ctx.createMediaStreamDestination();
    this.el = new Audio();
    this.el.preload = 'auto';
    this.el.addEventListener('ended', () => { this.playing = false; this.onChange(); this.onEnded(); });
    this.el.addEventListener('loadedmetadata', () => this.onChange());
    this.mediaNode = this.ctx.createMediaElementSource(this.el);
    this.fileGain = this.ctx.createGain();
    this.synthGain = this.ctx.createGain();
    this.synthGain.gain.value = 0;
    this.mediaNode.connect(this.fileGain).connect(this.master);
    this.synthGain.connect(this.master);
    this.master.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    this.master.connect(this.dest);
    // ruido para hi-hat y clap
    const len = this.ctx.sampleRate;
    this._noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this._noise.getChannelData(0);
    let s = 1234567;
    for (let i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = (s / 4294967296) * 2 - 1; }
    this.setFft(this.fftSize);
  }

  setFft(n) {
    this.fftSize = n;
    if (!this.ctx) return;
    this.analyser.fftSize = n;
    const bc = this.analyser.frequencyBinCount, sr = this.ctx.sampleRate;
    this._u8 = new Uint8Array(bc);
    this._ranges = [];
    for (let i = 0; i < NBANDS; i++) {
      const f0 = F_MIN * Math.pow(F_MAX / F_MIN, i / NBANDS);
      const f1 = F_MIN * Math.pow(F_MAX / F_MIN, (i + 1) / NBANDS);
      this._ranges.push(binRange(f0, f1, sr, n, bc));
    }
    this._bassR = binRange(30, 150, sr, n, bc);
    this._midR = binRange(150, 2000, sr, n, bc);
    this._trebR = binRange(2000, 14000, sr, n, bc);
  }

  get hasSource() { return this.source !== 'none'; }
  get currentTime() { return this.source === 'file' && this.el ? this.el.currentTime : 0; }
  get duration() { return this.source === 'file' && this.el && isFinite(this.el.duration) ? this.el.duration : 0; }
  seek(t) { if (this.source === 'file') this.el.currentTime = clamp(t, 0, this.duration); }

  // Salta y espera a que el elemento termine de buscar (para empezar a grabar justo ahí).
  seekTo(t) {
    return new Promise((res) => {
      if (this.source !== 'file') return res();
      const el = this.el, target = clamp(t, 0, this.duration || 0);
      if (Math.abs(el.currentTime - target) < 0.02) return res();
      const done = () => { el.removeEventListener('seeked', done); clearTimeout(to); res(); };
      const to = setTimeout(done, 2000);
      el.addEventListener('seeked', done); el.currentTime = target;
    });
  }

  // Resumen de la onda (picos por tramo). Se omite en archivos muy grandes para no gastar memoria.
  async computePeaks(file, buckets = 900) {
    this.peaks = null;
    if (file.size > 60 * 1024 * 1024) return;
    try {
      const ab = await file.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(ab);
      const n = buf.length, step = Math.max(1, Math.floor(n / buckets)), out = new Float32Array(buckets);
      const chs = [];
      for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
      for (let i = 0; i < buckets; i++) { let m = 0; const a0 = i * step, a1 = Math.min(n, a0 + step); for (const d of chs) for (let k = a0; k < a1; k += 8) { const v = d[k] < 0 ? -d[k] : d[k]; if (v > m) m = v; } out[i] = m; }
      let mx = 0; for (let i = 0; i < buckets; i++) if (out[i] > mx) mx = out[i];
      if (mx > 0) for (let i = 0; i < buckets; i++) out[i] /= mx;
      this.peaks = out;
    } catch { this.peaks = null; }
    this.onChange();
  }

  async loadFile(file) {
    this.init();
    await this.ctx.resume();
    this._stopSynth();
    this.el.pause();
    if (this._objectUrl) URL.revokeObjectURL(this._objectUrl);
    this._objectUrl = URL.createObjectURL(file);
    this.el.src = this._objectUrl;
    this.source = 'file';
    this.fileName = file.name;
    this.playing = false;
    this.startAt = 0;
    this.fileGain.gain.value = 1;
    this.synthGain.gain.value = 0;
    await new Promise((res, rej) => {
      const ok = () => { cleanup(); res(); };
      const bad = () => { cleanup(); rej(new Error('No se pudo leer el audio')); };
      const cleanup = () => { this.el.removeEventListener('loadedmetadata', ok); this.el.removeEventListener('error', bad); };
      this.el.addEventListener('loadedmetadata', ok); this.el.addEventListener('error', bad);
    });
    this.onChange();
    this.computePeaks(file);
  }

  async play(fromStart = false) {
    if (!this.hasSource) return;
    await this.ctx.resume();
    if (this.source === 'file') {
      if (fromStart || this.el.ended) this.el.currentTime = 0;
      await this.el.play();
      this.playing = true;
    } else {
      this._startSynth();
      this.playing = true;
    }
    this.onChange();
  }

  pause() {
    if (this.source === 'file') this.el.pause();
    else if (this.source === 'synth') this._stopSynth(true);
    this.playing = false;
    this.onChange();
  }

  async toggle() { if (this.playing) this.pause(); else await this.play(); }

  async useSynth() {
    this.init();
    await this.ctx.resume();
    if (this.source === 'file') this.el.pause();
    this.source = 'synth';
    this.fileName = 'Beat Synth';
    this.fileGain.gain.value = 0;
    this.synthGain.gain.value = 0.7;
    this._startSynth();
    this.playing = true;
    this.onChange();
  }

  // ---- sintetizador con planificación por adelantado (preciso, sin setInterval por nota) ----
  _startSynth() {
    if (this._synthTimer) return;
    this.synthGain.gain.value = 0.7;
    this._step = 0;
    this._next = this.ctx.currentTime + 0.05;
    const tick = () => {
      const stepDur = 60 / 128 / 4;
      while (this._next < this.ctx.currentTime + 0.15) { this._schedule(this._step, this._next); this._step = (this._step + 1) % 32; this._next += stepDur; }
    };
    tick();
    this._synthTimer = setInterval(tick, 30);
  }
  _stopSynth(keep) {
    if (this._synthTimer) { clearInterval(this._synthTimer); this._synthTimer = null; }
    if (!keep) this.synthGain.gain.value = 0;
  }
  _schedule(step, t) {
    const c = this.ctx, g = this.synthGain, s16 = step % 16;
    if (s16 % 4 === 0) { // bombo
      const o = c.createOscillator(), a = c.createGain();
      o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      a.gain.setValueAtTime(1, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.connect(a).connect(g); o.start(t); o.stop(t + 0.42);
    }
    if (s16 === 4 || s16 === 12) this._noiseHit(t, 1800, 'bandpass', 0.35, 0.16);
    if (s16 % 2 === 0 && s16 % 4 !== 0 || s16 % 4 === 3) this._noiseHit(t, 6000, 'highpass', 0.55, 0.07);
    const bass = [55, 0, 55, 82.4, 0, 55, 0, 73.4, 55, 0, 55, 98, 0, 82.4, 73.4, 0][s16];
    if (bass) {
      const o = c.createOscillator(), f = c.createBiquadFilter(), a = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = bass;
      f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(180, t + 0.18);
      a.gain.setValueAtTime(0.35, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(f).connect(a).connect(g); o.start(t); o.stop(t + 0.22);
    }
    if (step % 8 === 0) { // arpegio agudo para llenar medios/agudos
      const lead = [440, 523.25, 659.25, 587.33][((step / 8) | 0) % 4] || 440;
      const o = c.createOscillator(), a = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = lead * 2;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      a.gain.setValueAtTime(0.12, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(lp).connect(a).connect(g); o.start(t); o.stop(t + 0.37);
    }
  }
  _noiseHit(t, freq, type, vol, dur) {
    const c = this.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
    n.buffer = this._noise; f.type = type; f.frequency.value = freq;
    a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f).connect(a).connect(this.synthGain); n.start(t); n.stop(t + dur + 0.02);
  }

  // ---- análisis (llamar una vez por fotograma; sin asignaciones) ----
  analyze(dt, nowMs) {
    const decay = Math.pow(0.82, dt * 60);
    const live = this.ctx && this.playing;
    let braw = 0;
    if (live) {
      const u = this._u8;
      this.analyser.getByteFrequencyData(u);
      for (let i = 0; i < NBANDS; i++) {
        const [a, b] = this._ranges[i];
        let s = 0; for (let k = a; k < b; k++) s += u[k];
        const v = norm(s / (b - a) / 255, i / (NBANDS - 1));
        this.bands[i] = v > this.bands[i] ? v : this.bands[i] * decay;
      }
      braw = norm(mean(u, this._bassR) / 255, 0);
      const mr = norm(mean(u, this._midR) / 255, 0.45), tr = norm(mean(u, this._trebR) / 255, 0.85);
      this.bass = braw > this.bass ? braw : this.bass * decay;
      this.mids = mr > this.mids ? mr : this.mids * decay;
      this.treble = tr > this.treble ? tr : this.treble * decay;
    } else {
      for (let i = 0; i < NBANDS; i++) this.bands[i] *= decay;
      this.bass *= decay; this.mids *= decay; this.treble *= decay;
    }
    // bombo: subida brusca del grave respecto a su media reciente
    this._bassAvg += (braw - this._bassAvg) * (1 - Math.exp(-dt / 0.5));
    this.kick = false;
    if (live && braw > 0.4 && braw > this._bassAvg * 1.25 + 0.04 && braw > this._bassPrev && nowMs - this.kickAt > 200) {
      this.kick = true; this.kickAt = nowMs;
    }
    this._bassPrev = braw;
  }
}

// El espectro de la música cae con la frecuencia: se compensa la inclinación para que agudos y barras altas no queden muertos.
function norm(v, f) { return clamp((v - (0.2 - 0.14 * f)) / (0.75 - 0.25 * f), 0, 1); }
function mean(u, r) { let s = 0; for (let k = r[0]; k < r[1]; k++) s += u[k]; return s / (r[1] - r[0]); }
