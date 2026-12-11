// 効果音（WebAudio で合成。外部ファイルなし）
let ac = null;
let on = true;
try { on = localStorage.getItem('rnr.sound') !== 'off'; } catch { /* 保存できない環境 */ }

function ctx() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { ac = null; } }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur, { type = 'sine', vol = 0.12, at = 0, slide = 0 } = {}) {
  if (!on) return;
  const a = ctx(); if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function buzz(dur, vol = 0.05, at = 0) {
  if (!on) return;
  const a = ctx(); if (!a) return;
  const t = a.currentTime + at;
  const len = Math.floor(a.sampleRate * dur); const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = a.createBufferSource(); s.buffer = buf; const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400;
  const g = a.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(a.destination); s.start(t);
}

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
export const sfx = {
  get on() { return on; },
  set on(v) { on = v; try { localStorage.setItem('rnr.sound', v ? 'on' : 'off'); } catch { /* */ } },
  unlock() { ctx(); },
  move() { tone(420, 0.04, { type: 'square', vol: 0.03 }); },
  cycle() { tone(660, 0.05, { type: 'triangle', vol: 0.06 }); tone(990, 0.05, { type: 'triangle', vol: 0.04, at: 0.03 }); },
  land() { tone(150, 0.12, { type: 'sine', vol: 0.12, slide: 0.6 }); },
  clear(chain) {
    const base = Math.min(SCALE.length - 3, chain - 1);
    tone(SCALE[base], 0.16, { type: 'triangle', vol: 0.09 });
    tone(SCALE[base + 2], 0.2, { type: 'triangle', vol: 0.08, at: 0.05 });
    buzz(0.12, 0.04);
  },
  spark() { buzz(0.08, 0.03); },
  win() { [0, 2, 4, 5, 7].forEach((k, i) => tone(SCALE[k], 0.3, { type: 'triangle', vol: 0.08, at: i * 0.09 })); buzz(0.4, 0.03, 0.1); },
  lose() { tone(330, 0.3, { type: 'sawtooth', vol: 0.05, slide: 0.5 }); tone(220, 0.5, { type: 'sawtooth', vol: 0.04, at: 0.2, slide: 0.5 }); },
};
