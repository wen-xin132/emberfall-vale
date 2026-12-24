// Emberfall Vale — The Lantern Road (hand-in program, Node 22, standard library only).
//
// The game itself is the static site in game/: one canvas open-world adventure
// (game/index.html + game/src/main.js, no libraries, no assets, no network requests)
// that runs offline in a desktop browser. This program hands it in: it preflights the
// entry (game present, index.html present, 3–4 screenshots within the size cap,
// vendor library present), copies game/ and screenshots/ to the output directory
// (/output in the grader, MAKEFUN_OUTPUT_DIR locally), builds dossier.json with the
// vendored make.fun library, and prints a one-line summary of what was handed in.
//
//   node serve.ts                                  # play it at http://localhost:8080
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # local hand-in check

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const GAME_TITLE = 'Emberfall Vale — The Lantern Road';

// ---- preflight: fail loudly here, where the entrant can read it, not in the grader ----
const problems: string[] = [];
const gameDir = join(here, 'game');
const shotsDir = join(here, 'screenshots');
if (!existsSync(join(gameDir, 'index.html'))) problems.push('game/index.html is missing');
if (!existsSync(join(here, 'vendor', 'makefun-game.ts'))) problems.push('vendor/makefun-game.ts is missing');
const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort()
  : [];
if (shots.length < 3 || shots.length > 4) problems.push(`screenshots/ holds ${shots.length} images, want 3 or 4`);
for (const shot of shots) {
  const bytes = statSync(join(shotsDir, shot)).size;
  if (bytes > 262144) problems.push(`screenshots/${shot} is ${bytes} bytes, over the 256 KiB cap`);
}
if (problems.length) {
  console.error(`${GAME_TITLE}: hand-in preflight failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

// ---- copy the entry into the output directory ----
mkdirSync(out, { recursive: true });
cpSync(gameDir, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

// The scorer's caps: text_max_bytes shapes the dossier bytes; the rest refuse an entry
// the scorer would refuse (screenshot count/size, game file count/bytes/path length).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  const gameBytes = readdirSync(gameDir, { recursive: true })
    .filter((f): f is string => typeof f === 'string')
    .reduce((sum, f) => { try { return sum + statSync(join(gameDir, f)).size; } catch { return sum; } }, 0);
  console.log(
    `${GAME_TITLE}: handed in game/ (${gameBytes} bytes), ${shots.length} screenshots ` +
    `(${shots.join(', ')}), dossier.json (${dossier.length} bytes) -> ${out}`,
  );
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`${GAME_TITLE}: dossier refused: ${err.message}`);
    process.exit(1);
  }
  throw err;
}
