// 効果音（WebAudio で合成。外部ファイルなし）
let ac = null;
let on = true;
try { on = localStorage.getItem('sweets-sumo.sound') !== 'off'; } catch { /* 保存できない環境 */ }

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
function noise(dur, { vol = 0.06, at = 0, freq = 1800, q = 1 } = {}) {
  if (!on) return;
  const a = ctx(); if (!a) return;
  const t = a.currentTime + at;
  const len = Math.floor(a.sampleRate * dur); const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = a.createBufferSource(); s.buffer = buf; const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = a.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(a.destination); s.start(t);
}

export const sfx = {
  get on() { return on; },
  set on(v) { on = v; try { localStorage.setItem('sweets-sumo.sound', v ? 'on' : 'off'); } catch { /* */ } },
  unlock() { ctx(); },
  pick() { tone(660, 0.08, { type: 'triangle', vol: 0.1 }); },
  tick() { tone(1200, 0.04, { type: 'square', vol: 0.03 }); },
  eat(amount) { tone(300 + amount * 40, 0.12, { type: 'triangle', vol: 0.14, slide: 1.6 }); tone(520 + amount * 50, 0.1, { type: 'sine', vol: 0.1, at: 0.08 }); },
  miss() { tone(180, 0.22, { type: 'sawtooth', vol: 0.06, slide: 0.6 }); },
  charge() { tone(220, 0.5, { type: 'sine', vol: 0.04, slide: 2.2 }); },
  dash(q) { noise(0.16, { vol: 0.05 + q * 0.04, freq: 900 + q * 700 }); },
  hit(J, mass) { const f = Math.max(70, 220 / Math.sqrt(mass)); tone(f, 0.14, { type: 'sine', vol: Math.min(0.3, 0.08 + J / 1800) }); noise(0.06, { vol: 0.04, freq: 600 }); },
  dodge() { noise(0.12, { vol: 0.05, freq: 2200 }); },
  evade() { tone(880, 0.08, { type: 'triangle', vol: 0.08 }); tone(1320, 0.1, { type: 'triangle', vol: 0.06, at: 0.06 }); },
  out() { tone(500, 0.45, { type: 'triangle', vol: 0.1, slide: 0.35 }); },
  hakkeyoi() { tone(392, 0.12, { type: 'square', vol: 0.05 }); tone(523, 0.18, { type: 'square', vol: 0.05, at: 0.12 }); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.1, at: i * 0.09 })); },
  lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.22, { type: 'sine', vol: 0.08, at: i * 0.12 })); },
};
