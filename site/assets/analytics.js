// Cloudflare Web Analytics の公開ビーコントークン。API 認証用の秘密鍵は絶対に入れない。
// 切替準備ができるまでは空にしておき、既存の自動挿入を維持する。
export const SITE_TOKEN = '';
export const PRODUCTION_ORIGIN = 'https://game-arcade-bdt.pages.dev';
export const EXCLUSION_KEY = 'game-arcade:analytics-excluded';

export function browserStorage() {
  try { return window.localStorage; } catch { return null; }
}

export function isExcluded(storage) {
  try { return storage?.getItem(EXCLUSION_KEY) === '1'; } catch { return false; }
}

// 登録はこのブラウザ・オリジンだけ。ゲームのセーブ等は変更しない。
export function setExcluded(storage, excluded) {
  try {
    if (!storage) return false;
    if (excluded) storage.setItem(EXCLUSION_KEY, '1');
    else storage.removeItem(EXCLUSION_KEY);
    return isExcluded(storage) === excluded;
  } catch { return false; }
}

export function installAnalytics({ doc, origin, storage, token = SITE_TOKEN }) {
  if (origin !== PRODUCTION_ORIGIN || !token || isExcluded(storage)) return false;
  // 移行中に自動挿入タグが残っていれば、二重計測を避ける。
  if (doc.querySelector('script[data-cf-beacon]')) return false;
  const script = doc.createElement('script');
  script.type = 'module';
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.setAttribute('data-cf-beacon', JSON.stringify({ token }));
  doc.head.appendChild(script);
  return true;
}
