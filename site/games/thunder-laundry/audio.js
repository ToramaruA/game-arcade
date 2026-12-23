// 音（Web Audio で合成。外部ファイルなし）。拍の時計もここ（音声時計）。
let ac = null;
let master = null;
let on = true;
try { on = localStorage.getItem('thunder-laundry.sound') !== 'off'; } catch { /* 保存できない環境 */ }

function ctx() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      master = ac.createGain(); master.gain.value = on ? 0.9 : 0; master.connect(ac.destination);
    } catch { ac = null; }
  }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}

// 時計：音声があれば音声時計、なければ performance
const perf0 = performance.now();
export function now() { return ac ? ac.currentTime : (performance.now() - perf0) / 1000; }
// イベントの timeStamp を、音声時計の時刻に直す
export function eventTime(e) {
  const lag = e && typeof e.timeStamp === 'number' && e.timeStamp > 0 ? Math.max(0, Math.min(0.1, (performance.now() - e.timeStamp) / 1000)) : 0;
  return now() - lag;
}
export function outputLatency() { return ac ? (ac.outputLatency || ac.baseLatency || 0) : 0; }

function tone(freq, dur, { type = 'sine', vol = 0.12, at = null, slide = 0, attack = 0.005 } = {}) {
  const a = ctx(); if (!a) return;
  const t = at == null ? a.currentTime : Math.max(a.currentTime, at);
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.03);
}
let noiseBuf = null;
function noise(dur, { vol = 0.06, at = null, freq = 1800, q = 1, type = 'bandpass', slide = 0 } = {}) {
  const a = ctx(); if (!a) return;
  const t = at == null ? a.currentTime : Math.max(a.currentTime, at);
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate); const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuf;
  const f = a.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (slide) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
  const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}

// 五音音階（ヨナ抜き風）
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const hz = (semi, base = 392) => base * Math.pow(2, semi / 12);

// 曲ごとの8小節主題（各小節4拍、音階の番号。-1 は休み）
const THEMES = {
  1: { base: 392, mel: [[4, 3, 2, -1], [3, 2, 0, -1], [2, 3, 4, 5], [4, -1, -1, -1], [5, 4, 3, -1], [2, 3, 2, -1], [1, 2, 3, 1], [0, -1, -1, -1]], bass: [0, 0, 3, 0, 4, 3, 1, 0] },
  2: { base: 349, mel: [[0, 2, 4, -1], [5, 4, 2, -1], [3, 2, 0, 1], [2, -1, -1, -1], [4, 5, 6, -1], [5, 4, 3, -1], [2, 1, 0, 1], [0, -1, -1, -1]], bass: [0, 3, 4, 0, 3, 4, 1, 0] },
};

export const sfx = {
  get on() { return on; },
  set on(v) { on = v; if (master) master.gain.value = v ? 0.9 : 0; try { localStorage.setItem('thunder-laundry.sound', v ? 'on' : 'off'); } catch { /* */ } },
  unlock() { return !!ctx(); },
  suspend() { if (ac && ac.state === 'running') ac.suspend(); },
  resume() { if (ac && ac.state !== 'running') ac.resume(); },
  // 太鼓：左は低音、右は高音
  drum(hand, at = null) {
    const f = hand === 'L' ? 98 : 175;
    tone(f * 1.9, 0.22, { type: 'sine', vol: 0.5, at, slide: 0.5 });
    tone(f, 0.3, { type: 'triangle', vol: 0.25, at, slide: 0.7 });
    noise(0.05, { vol: 0.12, at, freq: hand === 'L' ? 600 : 1300, q: 0.8 });
  },
  // 雷（離した瞬間）。n：ためた拍数
  thunder(n) {
    noise(0.12 + n * 0.08, { vol: 0.16 + n * 0.05, freq: 3200, q: 0.6, slide: 0.25 });
    noise(0.3 + n * 0.2, { vol: 0.12 + n * 0.05, freq: 180, q: 0.7, type: 'lowpass' });
    tone(70, 0.3 + n * 0.15, { type: 'sine', vol: 0.18, slide: 0.6 });
  },
  zap() { noise(0.06, { vol: 0.1, freq: 4200, q: 1.5 }); },
  // ため中の唸り（拍ごと）
  charge(level) { tone(260 + level * 130, 0.18, { type: 'triangle', vol: 0.05, slide: 1.5 }); },
  // 乾いた：布ごとに上昇する和音（k 枚目）
  dry(k) { const s = SCALE[Math.min(SCALE.length - 1, 2 + k)]; tone(hz(s, 523), 0.35, { type: 'triangle', vol: 0.09, at: ac ? ac.currentTime + k * 0.045 : null }); },
  steam() { noise(0.25, { vol: 0.03, freq: 5200, q: 0.5 }); },
  burn() { tone(330, 0.35, { type: 'sawtooth', vol: 0.06, slide: 0.35 }); noise(0.2, { vol: 0.05, freq: 900, q: 0.6 }); },
  blow() { noise(0.35, { vol: 0.07, freq: 800, q: 0.7, slide: 2.5 }); },
  collect(k) { tone(hz(SCALE[Math.min(10, k)], 784), 0.12, { type: 'sine', vol: 0.05, at: ac ? ac.currentTime + k * 0.03 : null }); },
  flag() { [0, 4, 7, 12].forEach((s, i) => tone(hz(s, 659), 0.25, { type: 'triangle', vol: 0.07, at: ac ? ac.currentTime + i * 0.05 : null })); },
  miss() { tone(220, 0.18, { type: 'square', vol: 0.025, slide: 0.8 }); },
  clap(at) { noise(0.07, { vol: 0.2, at, freq: 1500, q: 0.9 }); noise(0.05, { vol: 0.12, at: at + 0.012, freq: 2400, q: 1 }); },
  motif() { [0, 4, 7, 9, 12, 16].forEach((s, i) => tone(hz(s, 523), 0.4, { type: 'sine', vol: 0.07, at: ac ? ac.currentTime + i * 0.08 : null })); },
  // 伴奏の1拍（木鉦・笛・低音）。song：曲番号、mi：小節、b：拍（1〜4）、at：時刻、opts.noBass：低音を抜く
  beat(song, mi, b, at, { noBass = false, quiet = false } = {}) {
    const th = THEMES[song] || THEMES[1];
    // 木鉦（1拍目を強く）
    tone(b === 1 ? 1568 : 1175, 0.05, { type: 'square', vol: b === 1 ? 0.05 : 0.03, at });
    noise(0.03, { vol: 0.05, at, freq: 3000, q: 4 });
    if (quiet) return;
    const bar = ((mi % 8) + 8) % 8;
    const n = th.mel[bar][b - 1];
    if (n >= 0) {
      tone(hz(SCALE[n], th.base * 2), 0.5, { type: 'sine', vol: 0.045, at, attack: 0.04 });
      tone(hz(SCALE[n], th.base * 4), 0.35, { type: 'sine', vol: 0.012, at, attack: 0.05 });
    }
    if (!noBass && (b === 1 || b === 3)) tone(hz(SCALE[th.bass[bar]], th.base / 4), 0.45, { type: 'triangle', vol: 0.12, at, attack: 0.01 });
  },
};
