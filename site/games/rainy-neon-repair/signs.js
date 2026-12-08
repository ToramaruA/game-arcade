// 看板の絵。企画側の絵の素材がある4店（喫茶店・花屋・書店・時計店）はその絵を使い、
// 残りの12店と日替わりは、同じ画風（錆びた金属の枠・鎖・網点の地・ネオン管）で SVG を描く。
const ART = { cafe: 'art/prop-cafe.webp', flower: 'art/prop-flower.webp', book: 'art/prop-book.webp', clock: 'art/prop-clock.webp' };

const RED = '#ff3b4e'; const TEAL = '#27e3e0'; const VIOLET = '#c45bff'; const YELLOW = '#ffd23a'; const GREEN = '#6dff6a';
export const SIGN_COLOR = {
  cafe: RED, flower: TEAL, book: VIOLET, clock: TEAL,
  bus: YELLOW, market: GREEN, tools: RED, bread: YELLOW, theater: VIOLET, camera: TEAL,
  toy: RED, music: VIOLET, film: RED, tram: TEAL, hotel: VIOLET, fountain: TEAL, daily: YELLOW,
};

// 板の形（枠）と、ネオン管の絵（中身）。座標は 200×220。
const PLATES = {
  rect: 'M28 70 Q28 60 38 60 H162 Q172 60 172 70 V190 Q172 200 162 200 H38 Q28 200 28 190 Z',
  circle: 'M100 58 A72 72 0 1 1 99.9 58 Z',
  arch: 'M28 200 V110 Q28 56 100 56 Q172 56 172 110 V200 Z',
  shield: 'M30 64 H170 V140 Q170 188 100 206 Q30 188 30 140 Z',
  wide: 'M18 82 Q18 72 28 72 H172 Q182 72 182 82 V178 Q182 188 172 188 H28 Q18 188 18 178 Z',
};
// fill：網点の地の色／tube：ネオン管の線（path の d の配列）／dots：小さな灯（[x,y,色]）
const ICONS = {
  bus: { plate: 'rect', fill: '#3b6b8a', tube: YELLOW, d: [
    'M52 96 Q52 84 64 84 H136 Q148 84 148 96 V160 H52 Z', 'M60 96 H140 V122 H60 Z', 'M100 96 V122',
    'M52 140 H148', 'M70 170 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0', 'M130 170 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0'],
    dots: [[62, 150, RED], [138, 150, RED]] },
  market: { plate: 'arch', fill: '#2f6a3a', tube: GREEN, d: [
    'M50 128 H150 L138 186 H62 Z', 'M58 128 Q100 100 142 128', 'M74 150 H126', 'M80 170 H120'],
    dots: [[78, 112, RED], [100, 104, YELLOW], [122, 112, RED], [90, 120, GREEN]] },
  tools: { plate: 'shield', fill: '#7a2a2a', tube: RED, d: [
    'M64 168 L120 104', 'M110 92 L136 118 L128 126 L102 100 Z', 'M136 168 L80 104',
    'M72 90 a14 14 0 1 0 18 20 l-6 -6 l4 -10 l10 -4 l6 6 a14 14 0 0 0 -32 -6'], dots: [] },
  bread: { plate: 'circle', fill: '#8a5a2a', tube: YELLOW, d: [
    'M48 150 Q48 108 100 104 Q152 108 152 150 Q152 166 136 166 H64 Q48 166 48 150 Z',
    'M76 122 Q84 134 80 150', 'M100 116 Q108 130 104 150', 'M124 122 Q132 134 128 150'], dots: [] },
  theater: { plate: 'arch', fill: '#4a2a6a', tube: VIOLET, d: [
    'M44 80 Q60 150 44 196', 'M156 80 Q140 150 156 196', 'M44 80 Q100 98 156 80',
    'M62 120 Q62 100 82 100 Q100 100 100 120 Q100 150 81 160 Q62 150 62 120 Z',
    'M100 128 Q100 108 120 108 Q138 108 138 128 Q138 158 119 168 Q100 158 100 128 Z',
    'M72 140 Q81 132 90 140', 'M110 154 Q119 162 128 154'], dots: [[74, 118, YELLOW], [90, 118, YELLOW], [112, 126, YELLOW], [128, 126, YELLOW]] },
  camera: { plate: 'rect', fill: '#1f5a66', tube: TEAL, d: [
    'M48 104 H80 L88 92 H116 L124 104 H152 V178 H48 Z', 'M100 140 m-24 0 a24 24 0 1 0 48 0 a24 24 0 1 0 -48 0',
    'M100 140 m-11 0 a11 11 0 1 0 22 0 a11 11 0 1 0 -22 0'], dots: [[140, 114, RED]] },
  toy: { plate: 'shield', fill: '#6a2a36', tube: RED, d: [
    'M70 104 H130 V150 H70 Z', 'M100 104 V88', 'M78 160 H122 V188 H78 Z', 'M70 120 L52 136', 'M130 120 L148 136',
    'M86 138 H114'], dots: [[100, 84, YELLOW], [86, 122, TEAL], [114, 122, TEAL]] },
  music: { plate: 'circle', fill: '#3a2a6a', tube: VIOLET, d: [
    'M84 170 m-14 0 a14 11 -20 1 0 28 0 a14 11 -20 1 0 -28 0', 'M97 166 V96 L136 86 V152',
    'M136 152 m-14 0 a14 11 -20 1 0 28 0 a14 11 -20 1 0 -28 0', 'M97 112 L136 102'], dots: [] },
  film: { plate: 'wide', fill: '#6a2230', tube: RED, d: [
    'M76 130 m-34 0 a34 34 0 1 0 68 0 a34 34 0 1 0 -68 0', 'M76 130 m-6 0 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0',
    'M110 156 H172', 'M110 130 Q140 130 150 104 H172 V156'], dots: [[76, 110, YELLOW], [96, 130, YELLOW], [76, 150, YELLOW], [56, 130, YELLOW]] },
  tram: { plate: 'rect', fill: '#1f5a5a', tube: TEAL, d: [
    'M54 100 Q54 92 62 92 H138 Q146 92 146 100 V164 H54 Z', 'M62 104 H90 V128 H62 Z', 'M110 104 H138 V128 H110 Z',
    'M100 92 L86 70 M100 92 L114 70', 'M40 178 H160', 'M74 170 v8 M126 170 v8'], dots: [[64, 150, YELLOW], [136, 150, YELLOW]] },
  hotel: { plate: 'arch', fill: '#3a2a5a', tube: VIOLET, d: [
    'M60 164 H140', 'M68 164 Q68 120 100 118 Q132 120 132 164', 'M100 118 V108', 'M100 104 m-5 0 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0',
    'M62 186 H138'], dots: [[80, 88, YELLOW], [100, 80, YELLOW], [120, 88, YELLOW]] },
  fountain: { plate: 'circle', fill: '#1f4a6a', tube: TEAL, d: [
    'M54 168 Q100 184 146 168', 'M54 168 V160 H146 V168', 'M82 160 V136 H118 V160',
    'M100 136 V96', 'M100 100 Q80 100 72 128', 'M100 100 Q120 100 128 128', 'M100 96 Q92 84 100 74 Q108 84 100 96'],
    dots: [[70, 140, VIOLET], [130, 140, RED], [100, 70, YELLOW]] },
  daily: { plate: 'circle', fill: '#5a4a1f', tube: YELLOW, d: [
    'M100 130 m-44 0 a44 44 0 1 0 88 0 a44 44 0 1 0 -88 0', 'M100 98 V130 L124 144', 'M100 74 V82 M100 178 V186 M44 130 H52 M148 130 H156'],
    dots: [[100, 130, RED]] },
};

function svg(key) {
  const ic = ICONS[key];
  const plate = PLATES[ic.plate];
  const top = ic.plate === 'circle' ? 58 : ic.plate === 'wide' ? 72 : 60;
  const tube = ic.d.map((d) => `<path d="${d}"/>`).join('');
  const dots = ic.dots.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${c}" filter="url(#g)"/><circle cx="${x}" cy="${y}" r="2" fill="#fff"/>`).join('');
  const rp = ic.plate === 'circle' ? [[100, 66], [100, 194], [36, 130], [164, 130]]
    : ic.plate === 'arch' ? [[40, 190], [160, 190], [48, 96], [152, 96]]
      : ic.plate === 'shield' ? [[40, top + 10], [160, top + 10], [100, 196], [100, top + 10]]
        : [[40, top + 10], [160, top + 10], [40, ic.plate === 'wide' ? 178 : 190], [160, ic.plate === 'wide' ? 178 : 190]];
  const link = (x1, y1, x2, y2) => {
    const n = 7; let o = '';
    const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n; const x = x1 + (x2 - x1) * t; const y = y1 + (y2 - y1) * t;
      o += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="5.2" ry="${i % 2 ? 1.6 : 3}" transform="rotate(${ang.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="none" stroke="#9a6a40" stroke-width="2.2"/>`;
    }
    return o;
  };
  const rivets = rp.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#2a1a12" stroke="#a36a3a" stroke-width="1.2"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220" width="400" height="440">
<defs>
<pattern id="h" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="1.1" fill="#000" opacity=".35"/></pattern>
<linearGradient id="rust" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6b4a32"/><stop offset=".5" stop-color="#3a2a22"/><stop offset="1" stop-color="#7a4a2a"/></linearGradient>
<filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
${link(100, 18, 58, top + 6)}${link(100, 18, 142, top + 6)}
<circle cx="100" cy="12" r="7" fill="none" stroke="#6b4a32" stroke-width="3.5"/>
<path d="${plate}" fill="url(#rust)" stroke="#1a110c" stroke-width="5" transform="translate(100 130) scale(1.06) translate(-100 -130)"/>
<path d="${plate}" fill="${ic.fill}"/>
<path d="${plate}" fill="url(#h)"/>
<path d="${plate}" fill="none" stroke="${ic.tube}" stroke-width="3" opacity=".55" transform="translate(100 130) scale(.93) translate(-100 -130)"/>
${rivets}
<g fill="none" stroke="${ic.tube}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" filter="url(#g)">${tube}</g>
<g fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".85">${tube}</g>
${dots}
</svg>`;
}

const urls = {};
export function signUrl(key) {
  if (ART[key]) return ART[key];
  if (!urls[key]) urls[key] = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(key))}`;
  return urls[key];
}
export const signGlow = (key, a = 0.85) => {
  const n = parseInt(SIGN_COLOR[key].slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
export const SIGN_KEYS = Object.keys(SIGN_COLOR);
