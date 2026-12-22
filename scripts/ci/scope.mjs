// CI-only scope selection. Keep the default conservative: anything unrecognised
// (including shared scripts, dependencies, infrastructure and global headers) is full.
import { execFileSync } from 'node:child_process';

const SITE_FILES = new Set([
  'site/index.html', 'site/privacy.html', 'site/about.html', 'site/contact.html',
  'site/assets/contact.js', 'site/ads.txt', 'site/robots.txt',
  'site/sitemap.xml', 'site/games/games.json', 'site/assets/arcade.css',
  'site/googlee9c3fb058a6fe957.html',
]);
const GAME_DOCS = new Set(['docs/taste.md', 'docs/next-game-workflow.md']);
const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const GAME_PATHS = [
  new RegExp('^site/games/(' + SLUG + ')/.+$'),
  new RegExp('^tests/games/(' + SLUG + ')\\.test\\.js$'),
  new RegExp('^tests/autoplay/(' + SLUG + ')\\.mjs$'),
];
const full = (reason) => ({ mode: 'full', games: [], reason });

export function classifyPaths(paths, knownGames) {
  if (!Array.isArray(paths) || !paths.length) return full('empty or unavailable diff');
  const known = new Set(knownGames);
  const games = new Set();
  let site = false;
  let docs = false;
  for (const file of paths) {
    if (typeof file !== 'string' || !file || file.includes('\\') ||
        file.split('/').some(p => !p || p === '.' || p === '..')) return full('invalid path');
    if (SITE_FILES.has(file)) { site = true; continue; }
    if (GAME_DOCS.has(file)) { docs = true; continue; }
    const slug = GAME_PATHS.map(re => re.exec(file)?.[1]).find(Boolean);
    // A deleted game or an unrecognised game/test path needs full validation.
    if (!slug || !known.has(slug)) return full('shared or unknown: ' + file);
    games.add(slug);
  }
  if (games.size) return { mode: 'games', games: [...games].sort(), reason: 'known game paths (and optional site/list updates)' };
  if (site && !docs) return { mode: 'site', games: [], reason: 'known site-only files' };
  return full('documentation or unrecognised combination');
}

const isSha = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s) && !/^0+$/.test(s);
export function readChangedPaths(eventName, event, git, head) {
  if (!isSha(head)) throw Error('unverified checkout HEAD');
  let base;
  if (eventName === 'pull_request') {
    // actions/checkout checks out GitHub's synthetic merge of the PR with its
    // base. Verify both parents, then compare the tested tree with its base.
    base = event?.pull_request?.base?.sha;
    const prHead = event?.pull_request?.head?.sha;
    if (!isSha(base) || !isSha(prHead)) throw Error('missing PR SHAs');
    const parents = git(['show', '-s', '--format=%P', head]).trim().split(/\s+/);
    if (parents.length !== 2 || parents[0] !== base || parents[1] !== prHead) {
      throw Error('PR merge parents do not match the event');
    }
  } else if (eventName === 'push') {
    base = event?.before;
    if (!isSha(base) || event?.after !== head || event?.forced || event?.ref !== 'refs/heads/main') {
      throw Error('unverified push range');
    }
    git(['merge-base', '--is-ancestor', base, head]);
  } else {
    throw Error('scheduled, manual or unknown event');
  }
  // No rename detection: both old and new paths of renamed files are included.
  // NUL delimiters preserve spaces/newlines and never truncate at GitHub's
  // PR-files API limits.
  const raw = git(['diff', '--no-ext-diff', '--name-only', '--no-renames', '-z', base, head, '--']);
  if (!raw) return [];
  if (!raw.endsWith('\0')) throw Error('incomplete zero-delimited diff');
  return raw.slice(0, -1).split('\0');
}

export function chooseScope(eventName, event, knownGames, git = (args) =>
  new TextDecoder('utf-8', { fatal: true }).decode(execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024 }))) {
  if (eventName !== 'pull_request' && eventName !== 'push') return full('scheduled, manual or unknown event');
  try {
    const head = git(['rev-parse', 'HEAD']).trim();
    return classifyPaths(readChangedPaths(eventName, event, git, head), knownGames);
  } catch (e) {
    return full('cannot verify diff: ' + e.message);
  }
}
