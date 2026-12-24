// Emberfall Vale hand-in program.
//
// Copies the playable bundle and its screenshots into the output folder,
// then asks the vendored builder to seal everything into dossier.json.
// Nothing here talks to the network; it only shuffles local files around.
//
// Local check:  MAKEFUN_OUTPUT_DIR=out node main.ts
// (Node 22 runs this TypeScript entry directly, standard library only.)

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

// Where this script lives, and where the sealed parcel should land.
const bundleRoot = fileURLToPath(new URL('.', import.meta.url));
const dropDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// --- Preflight -----------------------------------------------------------
// Fail loudly and early if the bundle is incomplete, rather than sealing
// a parcel that the reviewers cannot open.

const entryPage = join(bundleRoot, 'game', 'index.html');
if (!existsSync(entryPage)) {
  console.error(`hand-in aborted: missing game entry page at ${entryPage}`);
  process.exit(1);
}

const shotDir = join(bundleRoot, 'screenshots');
const shotNames = existsSync(shotDir)
  ? readdirSync(shotDir).filter((name) => /\.(png|jpe?g|webp|gif)$/i.test(name))
  : [];
if (shotNames.length < 3 || shotNames.length > 4) {
  console.error(
    `hand-in aborted: expected 3 to 4 screenshots, found ${shotNames.length} in ${shotDir}`,
  );
  process.exit(1);
}

const builderModule = join(bundleRoot, 'vendor', 'makefun-game.ts');
if (!existsSync(builderModule)) {
  console.error(`hand-in aborted: vendored builder not found at ${builderModule}`);
  process.exit(1);
}

// --- Stage the parcel ------------------------------------------------------
// Mirror game/ and screenshots/ into the output folder under the same
// names, so the dossier builder sees exactly the layout it expects.

mkdirSync(dropDir, { recursive: true });
cpSync(join(bundleRoot, 'game'), join(dropDir, 'game'), { recursive: true });
cpSync(shotDir, join(dropDir, 'screenshots'), { recursive: true });

// --- Seal it ---------------------------------------------------------------
// Size ceilings handed to the builder; anything over budget is rejected
// there with a DossierError instead of producing a broken dossier.

const limits: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const sealed = buildDossier(dropDir, limits);
  writeFileSync(join(dropDir, 'dossier.json'), sealed);
  const sealedBytes = Buffer.byteLength(sealed);
  console.log(
    `Emberfall Vale sealed: dossier.json ${sealedBytes} bytes ` +
      `(${shotNames.length} screenshots) -> ${dropDir}`,
  );
} catch (problem) {
  if (problem instanceof DossierError) {
    console.error(`hand-in rejected by dossier builder: ${problem.message}`);
    process.exit(1);
  }
  throw problem;
}
