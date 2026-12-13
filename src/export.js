// Grabación en tiempo real del canvas + audio con MediaRecorder.
const CANDIDATES = [
  { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4', label: 'MP4 (H.264 + AAC) · recomendado TikTok' },
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 (H.264 básico + AAC)' },
  { mime: 'video/mp4', ext: 'mp4', label: 'MP4 genérico' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9 + Opus) · solo reserva' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM genérico · solo reserva' }
];

export function supportedFormats() {
  if (typeof MediaRecorder === 'undefined') return [];
  const out = [], seen = new Set();
  for (const c of CANDIDATES) {
    if (!MediaRecorder.isTypeSupported(c.mime)) continue;
    // evita ofrecer dos MP4 / dos WebM equivalentes cuando el genérico ya basta
    const key = c.ext + (c.mime.includes('codecs') ? 'c' : 'g');
    if (seen.has(key) && c.ext === 'mp4') continue;
    seen.add(key); out.push(c);
  }
  return out;
}

export class Recorder {
  constructor() { this.active = false; this.mr = null; this.chunks = []; this.t0 = 0; }
  get elapsed() { return this.active ? (performance.now() - this.t0) / 1000 : 0; }

  start(canvas, audioStream, fps, fmt) {
    const stream = new MediaStream();
    // fotograma a petición: cada dibujo se envía una sola vez al codificador (sin muestreo por temporizador)
    const vt = canvas.captureStream(0).getVideoTracks()[0];
    this.track = vt; stream.addTrack(vt);
    // clones: al terminar se detienen solo las copias, no la pista del motor de audio (si no, la 2.ª exportación sale muda)
    audioStream.getAudioTracks().forEach((t) => stream.addTrack(t.clone()));
    this.chunks = [];
    this.mr = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 192_000 });
    this.mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) this.chunks.push(e.data); };
    this.fmt = fmt;
    this.mr.start(500);
    this.t0 = performance.now();
    this.active = true;
  }

  requestFrame() { if (this.track && this.track.requestFrame) this.track.requestFrame(); }

  stop() {
    return new Promise((resolve, reject) => {
      if (!this.active) return reject(new Error('No se está grabando'));
      const seconds = this.elapsed;
      this.active = false;
      this.mr.onstop = () => {
        this.mr.stream.getTracks().forEach((t) => t.stop());
        const type = (this.mr.mimeType || this.fmt.mime).split(';')[0];
        resolve({ blob: new Blob(this.chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', seconds });
        this.chunks = [];
      };
      this.mr.onerror = (e) => reject(e.error || new Error('Error de grabación'));
      if (this.mr.state !== 'inactive') this.mr.stop();
    });
  }
}
