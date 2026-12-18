import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GAMES_DIR = path.join(ROOT, 'site', 'games');

export function readManifest() {
  return JSON.parse(fs.readFileSync(path.join(GAMES_DIR, 'games.json'), 'utf8'));
}

export function gameDirs() {
  return fs.readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

// Only publication CI sets this environment variable for its selected-game
// subprocess. Without it, game creation's npm test still checks every game.
export function selectGameDirs(all, raw) {
  if (raw === undefined) return all;
  const requested = JSON.parse(raw);
  if (!Array.isArray(requested) || !requested.length ||
      new Set(requested).size !== requested.length ||
      requested.some(slug => typeof slug !== 'string' || !all.includes(slug))) {
    throw Error('Invalid ARCADE_CI_GAMES selection');
  }
  return all.filter(slug => requested.includes(slug));
}

export function gameDirsForCI() {
  return selectGameDirs(gameDirs(), process.env.ARCADE_CI_GAMES);
}
