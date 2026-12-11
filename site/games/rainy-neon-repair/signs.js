// 看板の絵。全16店と日替わりの看板は、企画側の絵の素材（錆びた金属の枠・鎖・網点の地・ネオン管）を使う。
// 色は、看板のネオン管の色。点灯したときの光（--glow）に使う。
const RED = '#ff3b4e'; const TEAL = '#27e3e0'; const VIOLET = '#c45bff'; const YELLOW = '#ffd23a'; const GREEN = '#6dff6a';
export const SIGN_COLOR = {
  cafe: RED, flower: TEAL, book: VIOLET, clock: TEAL,
  bus: YELLOW, market: GREEN, tools: RED, bread: YELLOW, theater: VIOLET, camera: TEAL,
  toy: RED, music: VIOLET, film: RED, tram: TEAL, hotel: VIOLET, fountain: TEAL, daily: YELLOW,
};

export function signUrl(key) {
  return `art/prop-${key}.webp`;
}
export const signGlow = (key, a = 0.85) => {
  const n = parseInt(SIGN_COLOR[key].slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
export const SIGN_KEYS = Object.keys(SIGN_COLOR);
