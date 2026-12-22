// The v1 metadata line is an explicit, stable contract for a future inbox importer.
// The visitor chooses all classifications; no analytics, API, or automatic mail sending.
const MAILBOX = 'gamearcade.contact@gmail.com';
const SCHEMA = 'game-arcade-feedback/v1';
const TARGETS = { game: 'ゲーム', site: 'サイト全体', other: 'その他' };
const KINDS = { bug: '不具合・エラー', suggestion: '改善の提案・要望', impression: '感想', question: '質問', other: 'その他' };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Keep stable IDs separate from the visitor's free text. Unknown games use null.
export function buildDraft({ target, gameSlug, gameTitle, kind, message }) {
  if (!Object.hasOwn(TARGETS, target) || !Object.hasOwn(KINDS, kind) || typeof message !== 'string' || !message.trim()) {
    throw new Error('Incomplete feedback');
  }
  const slug = target === 'game' && typeof gameSlug === 'string' && SLUG.test(gameSlug) && typeof gameTitle === 'string' && gameTitle.trim() ? gameSlug : null;
  const subject = '[Game Arcade Feedback v1] ' + KINDS[kind] + ' / ' +
    (target === 'game' ? (slug ? gameTitle : 'ゲーム（不明）') : TARGETS[target]);
  const metadata = { schema: SCHEMA, target, game_slug: slug, kind };
  const body = JSON.stringify(metadata) + '\r\n\r\n' + message.trim().replace(/\r?\n/g, '\r\n');
  const subjectLink = 'mailto:' + MAILBOX + '?subject=' + encodeURIComponent(subject);
  const fullLink = subjectLink + '&body=' + encodeURIComponent(body);
  // Mailto length varies by OS and mail application. Keep long drafts intact
  // in the copyable textarea instead of silently truncating the message.
  const includeBody = fullLink.length <= 1800;
  return { subject, body, href: includeBody ? fullLink : subjectLink, includeBody };
}

function start() {
  const $ = id => document.getElementById(id);
  const form = $('feedback-form');
  const target = $('feedback-target');
  const game = $('feedback-game');
  const gameField = $('game-field');
  const kind = $('feedback-kind');
  const message = $('feedback-message');
  const draft = $('feedback-draft');
  const body = $('draft-body');
  const status = $('copy-status');
  const knownGames = new Map();

  function updateTarget() {
    const isGame = target.value === 'game';
    gameField.hidden = !isGame;
    game.disabled = !isGame;
    game.required = isGame;
  }

  function invalidateDraft() {
    draft.hidden = true;
    status.textContent = '';
  }

  function validateMessage() {
    message.setCustomValidity(message.value.trim() ? '' : '内容を入力してください。');
  }

  form.addEventListener('input', () => {
    validateMessage();
    invalidateDraft();
  });
  form.addEventListener('change', () => {
    updateTarget();
    invalidateDraft();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    validateMessage();
    if (!form.reportValidity()) return;
    const known = knownGames.get(game.value);
    const prepared = buildDraft({
      target: target.value, kind: kind.value,
      gameSlug: known ? game.value : '', gameTitle: known || '',
      message: message.value,
    });
    $('draft-subject').textContent = prepared.subject;
    body.value = prepared.body;
    $('draft-mail').href = prepared.href;
    $('draft-hint').textContent = prepared.includeBody
      ? '本文の先頭には集計用の情報が入っています。そのままメールアプリで送信してください。'
      : '本文が長いため、先に「本文をコピー」し、メールアプリで開いた下書きに貼り付けてください。';
    status.textContent = '';
    draft.hidden = false;
    $('draft-heading').focus();
  });

  $('copy-draft').addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(body.value);
      status.textContent = '本文をコピーしました。';
    } catch {
      body.focus();
      body.select();
      status.textContent = '本文を選択しました。端末のコピー操作でコピーしてください。';
    }
  });

  updateTarget();
  form.hidden = false;
  const hint = $('game-hint');
  hint.textContent = '選択肢を読み込み中です。';
  fetch('/games/games.json')
    .then(response => {
      if (!response.ok) throw new Error('Game list unavailable');
      return response.json();
    })
    .then(games => {
      if (!Array.isArray(games)) throw new Error('Invalid game list');
      for (const entry of games) {
        if (!entry || entry.listed === false || typeof entry.slug !== 'string' ||
            !SLUG.test(entry.slug) || typeof entry.title !== 'string' || !entry.title.trim() ||
            knownGames.has(entry.slug)) continue;
        knownGames.set(entry.slug, entry.title);
        const option = new Option(entry.title, entry.slug);
        game.add(option, game.querySelector('option[value="__unknown__"]'));
      }
      hint.textContent = '一覧にない場合は、内容欄にゲーム名を書いてください。';
      // Future game-specific links can provide a known slug without touching this page.
      const requestedGame = new URLSearchParams(location.search).get('game');
      if (knownGames.has(requestedGame) && !target.value) {
        target.value = 'game';
        game.value = requestedGame;
        updateTarget();
      }
    })
    .catch(() => {
      hint.textContent = 'ゲーム一覧を読み込めませんでした。「一覧にない／わからない」を選び、内容欄にゲーム名を書いてください。';
    });
}

if (typeof document !== 'undefined') start();
