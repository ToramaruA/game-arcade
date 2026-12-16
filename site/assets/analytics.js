// Browser-local preference; not a login or access control.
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
