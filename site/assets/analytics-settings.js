import { browserStorage, isExcluded, setExcluded } from './analytics.js';

const storage = browserStorage();
const status = document.getElementById('status');
const show = () => {
  status.textContent = isExcluded(storage) ? '登録済み：このブラウザは集計対象外です（切替完了後）。' : '未登録：このブラウザは通常の集計対象です。';
};
for (const [id, excluded] of [['exclude', true], ['include', false]]) {
  document.getElementById(id).addEventListener('click', () => {
    if (setExcluded(storage, excluded)) show();
    else status.textContent = '設定を保存できませんでした。ブラウザのストレージ設定を確認してください。';
  });
}
show();
