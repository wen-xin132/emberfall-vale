// Emberfall Vale — The Lantern Road, hand-in courier.
//
// This small program is the whole delivery step for the entry: it mirrors the
// playable tree in game/ and the stills in screenshots/ into the drop zone,
// then asks the vendored make.fun library to describe that exact parcel as
// dossier.json. Nothing here talks to the network and nothing is built; the
// files that ship are the files already sitting in this repository.
//
// Checking it by hand from the repository root:
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// That leaves out/game/, out/screenshots/ and out/dossier.json to inspect.
// When MAKEFUN_OUTPUT_DIR is not set, the parcel goes to /output instead,
// which is where the scorer expects to pick it up.

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Where this file lives is the repository root, so every source path below is
// anchored here rather than to whatever directory the shell happens to be in.
const repoRoot = dirname(fileURLToPath(import.meta.url));
const dropZone = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const gameFolder = join(repoRoot, 'game');
const stillsFolder = join(repoRoot, 'screenshots');
const vendorLibrary = join(repoRoot, 'vendor', 'makefun-game.ts');

// The limits the gate grades against, spelled out so a parcel that would be
// refused later is refused here first, with the same numbers.
const gateLimits = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
};

const stillExtensions = new Set(['.png', '.jpg', '.jpeg']);

/** Stop the hand-in with a plain reason and a failing exit code. */
function bail(reason: string): never {
  console.error(`Emberfall Vale hand-in stopped: ${reason}`);
  process.exit(1);
}

/** Insist that `absolutePath` is present and is an ordinary file. */
function insistOnFile(absolutePath: string, description: string): void {
  if (!existsSync(absolutePath)) bail(`${description} is missing (${absolutePath})`);
  if (!statSync(absolutePath).isFile()) bail(`${description} is not a regular file (${absolutePath})`);
}

/** The screenshot file names in `folder`, in name order, images only. */
function stillNamesIn(folder: string): string[] {
  if (!existsSync(folder)) bail(`screenshots folder is missing (${folder})`);
  if (!statSync(folder).isDirectory()) bail(`screenshots path is not a folder (${folder})`);
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && stillExtensions.has(extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort();
}

interface MirrorTally {
  fileCount: number;
  byteCount: number;
}

/**
 * Copy a folder tree file by file, creating folders as needed, and report
 * how much was carried across. Anything that is neither a folder nor a
 * regular file (a link, a socket, ...) stops the hand-in instead of being
 * silently skipped.
 */
function mirrorFolder(sourceFolder: string, targetFolder: string): MirrorTally {
  mkdirSync(targetFolder, { recursive: true });
  const tally: MirrorTally = { fileCount: 0, byteCount: 0 };
  const entries = readdirSync(sourceFolder, { withFileTypes: true })
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(sourceFolder, entry.name);
    const to = join(targetFolder, entry.name);
    if (entry.isDirectory()) {
      const nested = mirrorFolder(from, to);
      tally.fileCount += nested.fileCount;
      tally.byteCount += nested.byteCount;
    } else if (entry.isFile()) {
      copyFileSync(from, to);
      tally.fileCount += 1;
      tally.byteCount += statSync(from).size;
    } else {
      bail(`refusing to copy non-regular entry ${from}`);
    }
  }
  return tally;
}

// --- Preflight: fail before copying anything if the parcel is incomplete. ---
insistOnFile(vendorLibrary, 'vendored make.fun library');
insistOnFile(join(gameFolder, 'index.html'), 'game entry page game/index.html');

const stillNames = stillNamesIn(stillsFolder);
if (stillNames.length < 3 || stillNames.length > 4) {
  bail(`screenshots/ must hold 3 or 4 images, found ${stillNames.length}: ${stillNames.join(', ') || '(none)'}`);
}

// --- Carry the two folders into the drop zone. ---
mkdirSync(dropZone, { recursive: true });
const gameTally = mirrorFolder(gameFolder, join(dropZone, 'game'));
const stillsTally = mirrorFolder(stillsFolder, join(dropZone, 'screenshots'));

// --- Describe the parcel exactly as delivered. ---
// Loaded only after the preflight above, so a missing library is reported by
// our own check rather than as a module-resolution stack trace.
const { buildDossier } = await import('./vendor/makefun-game.ts');
const dossierPayload: Uint8Array = buildDossier(dropZone, gateLimits);
writeFileSync(join(dropZone, 'dossier.json'), dossierPayload);

console.log(
  `Emberfall Vale parcel delivered to ${dropZone}: ` +
    `game/ ${gameTally.fileCount} files (${gameTally.byteCount} bytes), ` +
    `screenshots/ ${stillsTally.fileCount} files (${stillsTally.byteCount} bytes: ${stillNames.join(', ')}), ` +
    `dossier.json ${dossierPayload.byteLength} bytes`,
);
