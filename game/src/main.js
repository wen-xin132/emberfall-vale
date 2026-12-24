// Emberfall Vale — The Lantern Road
// ---------------------------------------------------------------------------
// A top-down open-world adventure painted on a single canvas. The vale is
// 5200 x 3800 world units with eight named landmarks joined by lantern-lined
// roads: Emberfall Village, Pinewood, Lake Miren, Castle Dawnspire,
// Frostpeak, the Sunscar Desert, Lantern Harbor and the Old Ember Ruins.
// You are the Lanternkeeper. Talk to Elder Mira, gather six lantern shards
// from the wilds, spend one shard at each of the five dark beacons, then
// wake the Dawn Gate. Travel on foot, swim the river and lake, or whistle
// for your horse Bramble and gallop. Ten villagers talk and wander, four
// kinds of foe hunt harder after dark, and a five-minute day turns through
// dawn, noon, dusk and night with rain, mist and fireflies.
//
// The file is organised in layers, each with one job:
//   1. world data      — landmarks, roads, river, biome rules
//   2. world building  — seeded scatter, structures, beacons, villagers, foes
//   3. sound           — every cue and the music loop synthesised in WebAudio
//   4. input + quest   — keyboard / mouse / touch, objectives, interaction
//   5. simulation      — hero, steed, villagers, foes, sky, pickups
//   6. painting        — terrain, flora, structures, figures, atmosphere
//   7. interface       — compass strip, quest tracker, minimap, atlas, HUD
// No libraries, no image or audio assets, no network requests: every pixel
// is drawn in code and every sound is an oscillator.

// ============================ 1. world data ================================

const surface = document.getElementById('game');
const brush = surface.getContext('2d');
const liveRegion = document.getElementById('status');
const photoScene = new URLSearchParams(location.search).get('shot') || '';

const view = { w: 1280, h: 800, dpr: 1 };
function fitSurface() {
  view.dpr = Math.min(2, window.devicePixelRatio || 1);
  view.w = window.innerWidth;
  view.h = window.innerHeight;
  surface.width = Math.round(view.w * view.dpr);
  surface.height = Math.round(view.h * view.dpr);
}
window.addEventListener('resize', fitSurface);
fitSurface();

// A tiny seeded generator so the vale scatters identically on every visit.
function seededStream(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dice = seededStream(987654321);
const between = (lo, hi) => lo + dice() * (hi - lo);
const choose = (list) => list[Math.floor(dice() * list.length)];
const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a + (b - a) * t;
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function cellHash(x, y) {
  const s = Math.sin(x * 91.17 + y * 47.31) * 24634.63;
  return s - Math.floor(s);
}
const TAU = Math.PI * 2;

const VALE = { width: 5200, height: 3800 };

// The eight landmarks: [key, label, x, y, map glyph].
const LANDMARKS = [
  ['village', 'Emberfall Village', 950, 2650, '⌂'],
  ['pinewood', 'Pinewood', 750, 850, '♣'],
  ['lake', 'Lake Miren', 2650, 2450, '≈'],
  ['castle', 'Castle Dawnspire', 2650, 650, '♜'],
  ['frost', 'Frostpeak', 4400, 750, '▲'],
  ['desert', 'Sunscar Desert', 4400, 3050, '☀'],
  ['harbor', 'Lantern Harbor', 1500, 3350, '⚓'],
  ['ruins', 'Old Ember Ruins', 3550, 1700, '✦'],
].map(([key, label, x, y, glyph]) => ({ key, label, x, y, glyph }));

// Lantern roads: polylines that join every landmark, so the whole vale can
// be crossed on foot or horseback without ever leaving a lit route.
const LANTERN_ROUTES = [
  [[950, 2650], [1500, 2500], [2050, 2450], [2650, 2450], [3300, 2650], [3950, 2900], [4400, 3050]],
  [[950, 2650], [900, 1950], [820, 1300], [750, 850], [1400, 700], [2050, 650], [2650, 650]],
  [[2650, 650], [3300, 650], [3950, 700], [4400, 750]],
  [[2650, 650], [2650, 1400], [2650, 2450]],
  [[950, 2650], [1200, 3050], [1500, 3350], [2300, 3350], [3300, 3250], [4400, 3050]],
  [[2650, 2450], [3100, 2050], [3550, 1700], [4000, 1200], [4400, 750]],
  [[3550, 1700], [3550, 2400], [3950, 2900]],
];
// The River Miren falls from Frostpeak, through the lake, to the harbor.
const RIVER_POINTS = [
  [4400, 500], [3900, 900], [3400, 1250], [3000, 1700], [2750, 2150],
  [2650, 2450], [2350, 2900], [1900, 3200], [1500, 3350], [1100, 3650],
];
const LAKE_ELLIPSE = { x: 2650, y: 2450, rx: 520, ry: 330 };
const BRIDGE_SPANS = [
  { x: 1900, y: 3200, tilt: 0.5 },
  { x: 3400, y: 1250, tilt: -0.6 },
  { x: 1500, y: 3350, tilt: 0.2 },
];

function segmentGap(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clampNum(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
function polylineGap(px, py, points) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    best = Math.min(best, segmentGap(px, py, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]));
  }
  return best;
}
const roadGap = (x, y) => Math.min(...LANTERN_ROUTES.map((route) => polylineGap(x, y, route)));
const riverGap = (x, y) => polylineGap(x, y, RIVER_POINTS);
function insideLake(x, y) {
  const dx = (x - LAKE_ELLIPSE.x) / LAKE_ELLIPSE.rx;
  const dy = (y - LAKE_ELLIPSE.y) / LAKE_ELLIPSE.ry;
  return dx * dx + dy * dy < 1;
}
function terrainKindAt(x, y) {
  if (insideLake(x, y) || riverGap(x, y) < 46) return 'water';
  if (x > 3850 && y < 1350) return 'snowfield';
  if (x > 3750 && y > 2350) return 'dunes';
  if (x < 1500 && y < 1500) return 'pinewood';
  if (y > 3100) return 'shore';
  return 'meadow';
}

// ========================== 2. world building ==============================

const blockers = []; // collision circles {x, y, r}
const flora = [];    // scattered decoration, depth-sorted when painted

const SOLID_FLORA = { pine: 16, oak: 16, palm: 16, cactus: 16, rock: 26 };
function scatterFlora(kind, count, accepts) {
  let placed = 0;
  let guard = 0;
  while (placed < count && guard++ < count * 40) {
    const x = between(90, VALE.width - 90);
    const y = between(90, VALE.height - 90);
    if (roadGap(x, y) < 78 || riverGap(x, y) < 85 || insideLake(x, y)) continue;
    if (LANDMARKS.some((mark) => Math.hypot(x - mark.x, y - mark.y) < 210)) continue;
    if (!accepts(terrainKindAt(x, y))) continue;
    const item = { kind, x, y, scale: between(0.8, 1.35), seed: dice() * 1000, tint: dice() };
    flora.push(item);
    if (SOLID_FLORA[kind]) blockers.push({ x, y: y + 6, r: SOLID_FLORA[kind] * item.scale });
    placed++;
  }
}
scatterFlora('pine', 340, (k) => k === 'pinewood' || k === 'snowfield' || (k === 'meadow' && dice() < 0.25));
scatterFlora('oak', 260, (k) => k === 'meadow' || k === 'shore');
scatterFlora('palm', 70, (k) => k === 'dunes' || k === 'shore');
scatterFlora('cactus', 90, (k) => k === 'dunes');
scatterFlora('rock', 150, () => true);
scatterFlora('flower', 420, (k) => k === 'meadow' || k === 'pinewood');
scatterFlora('grass', 700, (k) => k !== 'dunes' && k !== 'snowfield');
scatterFlora('mushroom', 90, (k) => k === 'pinewood');
scatterFlora('shell', 60, (k) => k === 'shore' || k === 'dunes');

// Lantern posts alternate along both verges of every road — the Lantern Road.
for (const route of LANTERN_ROUTES) {
  for (let i = 0; i < route.length - 1; i++) {
    const [ax, ay] = route[i];
    const [bx, by] = route[i + 1];
    const steps = Math.floor(Math.hypot(bx - ax, by - ay) / 330);
    for (let s = 1; s <= steps; s++) {
      const t = s / (steps + 1);
      const verge = (s % 2 ? 1 : -1) * 58;
      const sideAngle = Math.atan2(by - ay, bx - ax) + Math.PI / 2;
      flora.push({
        kind: 'lamp',
        x: mix(ax, bx, t) + Math.cos(sideAngle) * verge,
        y: mix(ay, by, t) + Math.sin(sideAngle) * verge,
        scale: 1, seed: dice() * 1000, tint: dice(),
      });
    }
  }
}

// Structures: houses from a table, landmarks placed by hand.
const structures = [];
function addStructure(kind, x, y, w, h, extra = {}) {
  structures.push({ kind, x, y, w, h, ...extra });
}
const HOUSE_TABLE = [
  // x, y, w, h, wall, roof, sign
  [760, 2480, 150, 120, '#f3e2c2', '#b5523c', 'Bakery'],
  [1140, 2480, 150, 120, '#e8d8f0', '#6b4a8a', 'Inn'],
  [740, 2840, 140, 115, '#d9ecd2', '#4a7a4f', 'Herbalist'],
  [1160, 2840, 140, 115, '#f6dfae', '#a86a2c', 'Smithy'],
  [950, 2320, 170, 130, '#f9ecd4', '#8a3b34', 'Elder’s Hall'],
  [560, 2650, 120, 100, '#e2ecf6', '#3f6186', ''],
  [1340, 2650, 120, 100, '#f6e3e3', '#96505e', ''],
  [4250, 2900, 130, 105, '#f2ddba', '#c07a3a', 'Oasis Tent'],
  [4580, 3180, 130, 105, '#eed9c0', '#a85f36', ''],
  [4250, 620, 135, 110, '#eef3f8', '#5a7290', 'Frost Cabin'],
  [4580, 880, 135, 110, '#e6eef6', '#47617e', ''],
  [2650, 2820, 140, 110, '#dcefe8', '#2f7a6e', 'Fisher’s Hut'],
];
for (const [x, y, w, h, wall, roof, sign] of HOUSE_TABLE) {
  addStructure('house', x, y, w, h, { wall, roof, sign });
  blockers.push({ x, y, r: Math.max(w, h) * 0.42 });
}
addStructure('fountain', 950, 2650, 150, 150);
blockers.push({ x: 950, y: 2650, r: 62 });
addStructure('windmill', 1450, 2250, 130, 190);
blockers.push({ x: 1450, y: 2250, r: 48 });
for (let i = 0; i < 5; i++) addStructure('stall', 800 + i * 78, 2765, 64, 54, { tint: i / 5 });
for (let i = 0; i < 4; i++) addStructure('boat', 1380 + i * 130, 3480 + (i % 2) * 70, 96, 44, { tint: i / 4 });
addStructure('castle', 2650, 560, 430, 300);
blockers.push({ x: 2650, y: 560, r: 175 });
addStructure('dawnGate', 2650, 820, 190, 150);
addStructure('ruin', 3550, 1700, 260, 190);
blockers.push({ x: 3550, y: 1700, r: 90 });
addStructure('lighthouse', 1280, 3520, 90, 210);
blockers.push({ x: 1280, y: 3520, r: 40 });
addStructure('summit', 4620, 420, 420, 330);
addStructure('dune', 4750, 2700, 380, 200);
addStructure('dune', 4050, 3450, 340, 180);

// The quest objects: five beacon towers and a dozen shard hiding places
// (six are needed; the rest reward explorers who roam off the road).
const beaconTowers = [
  { key: 'pine', label: 'Pinewood Beacon', x: 750, y: 720, lit: false },
  { key: 'lake', label: 'Lake Miren Beacon', x: 2180, y: 2280, lit: false },
  { key: 'frost', label: 'Frostpeak Beacon', x: 4400, y: 620, lit: false },
  { key: 'desert', label: 'Sunscar Beacon', x: 4400, y: 2920, lit: false },
  { key: 'ruins', label: 'Ember Ruins Beacon', x: 3550, y: 1560, lit: false },
];
for (const tower of beaconTowers) blockers.push({ x: tower.x, y: tower.y, r: 34 });
const SHARD_HIDING_PLACES = [
  [820, 1080], [1250, 1750], [1750, 900], [2300, 1550], [3050, 1050], [3700, 800],
  [4150, 1500], [4600, 1900], [3950, 3350], [3200, 3050], [2050, 3000], [1350, 3150],
];
const shardPickups = SHARD_HIDING_PLACES.map(([x, y], id) => ({ id, x, y, taken: false, phase: dice() * TAU }));

// Villagers: [name, role, x, y, coat, hat, conversation]. Each conversation
// gains a live final page in villagerPages() that reacts to quest and sky.
const VILLAGER_TABLE = [
  ['Elder Mira', 'Village Elder', 950, 2560, '#8a4a9e', '#5e3370', [
    'Five beacons have gone cold, Lanternkeeper, and the Dawn Gate will not wake for a dark vale.',
    'Lantern shards lie scattered in the wilds. Bring me six — they ring softly near old stones.',
    'Spend one shard at each beacon. When all five burn, Castle Dawnspire will know your name.']],
  ['Bram', 'Blacksmith', 1120, 2760, '#b5523c', '#6e3524', [
    'Good steel, full belly, dry boots. That is the whole of my philosophy.',
    'Skeletons nest in the Old Ember Ruins. Swing wide, and watch your stamina bar.']],
  ['Pippa', 'Baker', 800, 2580, '#e08a3c', '#fff3d6', [
    'Ember buns, still warm! Heroes eat free — that is village law, probably.',
    'The east road hugs Lake Miren. Slimes come out to admire the sunset, so mind dusk.']],
  ['Fenwick', 'Fisher', 2650, 2740, '#2f7a6e', '#d9c27a', [
    'Lake Miren is so clear the fish check their reflections before breakfast.',
    'Something gold glints on the west shore at dawn. A shard, if my eyes still serve.']],
  ['Sylva', 'Pinewood Ranger', 820, 900, '#3f7a44', '#2c5530', [
    'Wolves den deep in the Pinewood. They respect anyone who swings back.',
    'Whistle with F and Bramble will find you, wherever you have wandered.']],
  ['Captain Rook', 'Castle Guard', 2520, 830, '#3f6186', '#c8ccd4', [
    'I guard a gate that opens for exactly one thing: a vale lit from end to end.',
    'Five beacons, traveler. Light them, then come and knock like you mean it.']],
  ['Zahra', 'Desert Trader', 4320, 3000, '#c07a3a', '#f2ddba', [
    'The Sunscar keeps every footprint ever made. Yours will look fine beside them.',
    'Scorpions bury themselves by day. Walk the lantern road and keep your sword loose.']],
  ['Old Tam', 'Frostpeak Hermit', 4330, 700, '#7a8aa0', '#eef3f8', [
    'Cold air, honest thoughts. Tea fixes whichever of those troubles you.',
    'The Frostpeak beacon froze first, the year the river learned to whisper.']],
  ['Marlo', 'Harbor Master', 1500, 3280, '#96505e', '#3a3f4a', [
    'Every boat in Lantern Harbor comes home by lantern-light. That is the rule.',
    'Coast road east reaches the Sunscar. Coast road west reaches supper. Choose wisely.']],
  ['Juniper', 'Wandering Bard', 2050, 2380, '#4a9e8a', '#e8b64c', [
    'I am composing the Ballad of the Lantern Road. Verse one is you arriving.',
    'Press M and study the map — a hero with a route is halfway to a chorus.']],
];
const villagers = VILLAGER_TABLE.map(([name, role, x, y, coat, hat, lines]) => ({
  name, role, x, y, coat, hat, lines,
  homeX: x, homeY: y, strollTimer: dice() * 4, strollX: x, strollY: y,
  facing: 1, greeted: false,
}));

// Foes by habitat: slimes by the lake, wolves in the pines and snow,
// skeletons in the ruins, scorpions in the dunes.
const FOE_TYPES = {
  slime: { health: 3, pace: 62, bite: 1, reward: 8, colour: '#57c785' },
  wolf: { health: 5, pace: 118, bite: 1, reward: 14, colour: '#7a8296' },
  skeleton: { health: 7, pace: 84, bite: 2, reward: 22, colour: '#e8e4d8' },
  scorpion: { health: 5, pace: 96, bite: 1, reward: 16, colour: '#c98a3a' },
};
const foes = [];
function settleFoe(kind, x, y) {
  const type = FOE_TYPES[kind];
  foes.push({
    kind, x, y, homeX: x, homeY: y,
    health: type.health, maxHealth: type.health, pace: type.pace,
    bite: type.bite, reward: type.reward, colour: type.colour,
    vx: 0, vy: 0, flinch: 0, roamTimer: dice() * 3, roamAngle: dice() * TAU,
    down: false, reviveTimer: 0,
  });
}
for (let i = 0; i < 10; i++) settleFoe('slime', between(1600, 3400), between(2050, 2900));
for (let i = 0; i < 8; i++) settleFoe('wolf', between(350, 1350), between(350, 1350));
for (let i = 0; i < 8; i++) settleFoe('skeleton', between(3250, 3900), between(1400, 2000));
for (let i = 0; i < 7; i++) settleFoe('scorpion', between(3950, 4900), between(2550, 3500));
for (let i = 0; i < 5; i++) settleFoe('wolf', between(4050, 4850), between(350, 1150));

const wildlife = [];
for (let i = 0; i < 26; i++) {
  wildlife.push({
    kind: choose(['rabbit', 'deer', 'fox', 'bird']),
    x: between(200, VALE.width - 200), y: between(200, VALE.height - 200),
    timer: dice() * 9, heading: dice() * TAU,
  });
}
const lootDrops = []; // {x, y, kind: 'coin' | 'heart', age}

// The hero, the horse, and the run's shared state.
const hero = {
  x: 950, y: 2720, vx: 0, vy: 0, facing: 1, aim: -Math.PI / 2, stride: 0,
  health: 10, maxHealth: 10, stamina: 100, xp: 0, level: 1, coins: 0,
  shards: 0, swingTimer: 0, hurtTimer: 0, riding: false, swimming: false,
};
const steed = { x: 1090, y: 2610, facing: 1, gallop: 0, answering: false };
const run = {
  clock: 0.32,               // day fraction: 0.25 dawn, 0.5 noon, 0.75 dusk
  sky: 'clear', skyTimer: 50,
  quest: 0,                  // 0 meet Mira, 1 shards, 2 beacons, 3 gate, 4 won
  dialogue: null, toast: null, toastTimer: 0,
  mapOpen: false, paused: false, helpOpen: false, won: false, muted: false,
  startedAt: performance.now(), foesFelled: 0,
  discovered: new Set(['village']),
  banner: 'Emberfall Vale',
  bannerSub: 'Talk to Elder Mira by the fountain — WASD to move, E to talk',
  bannerTimer: 6,
};
const sparks = [];
const risingText = [];
function announce(text) {
  run.toast = text;
  run.toastTimer = 4.2;
  liveRegion.textContent = text;
}
function floatText(x, y, text, colour = '#ffe9a8') {
  risingText.push({ x, y, text, colour, age: 0 });
}
function spraySparks(x, y, colour, count = 16, speed = 130) {
  for (let i = 0; i < count; i++) {
    const angle = dice() * TAU;
    const velocity = between(speed * 0.3, speed);
    sparks.push({
      x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity - 40,
      age: 0, life: between(0.4, 0.95), colour, radius: between(2, 5), dusty: false,
    });
  }
}
function kickDust(x, y, count = 2) {
  for (let i = 0; i < count; i++) {
    sparks.push({
      x: x + between(-14, 14), y: y + between(-4, 6),
      vx: between(-36, 36), vy: between(-34, -8),
      age: 0, life: between(0.35, 0.7), colour: 'rgba(216,196,158,0.55)',
      radius: between(3, 7), dusty: true,
    });
  }
}

// ============================== 3. sound ===================================

let audioCtx = null;
let melodyTimer = 0;
let melodyStep = 0;
function wakeAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function playTone(freq, seconds = 0.16, wave = 'sine', volume = 0.12, bend = 0) {
  if (run.muted || !wakeAudio()) return;
  const start = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, start);
  if (bend) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + bend), start + seconds);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(start);
  osc.stop(start + seconds + 0.02);
}
function arpeggio(notes, gapMs, seconds, wave, volume) {
  notes.forEach((freq, i) => setTimeout(() => playTone(freq, seconds, wave, volume), i * gapMs));
}
const cues = {
  shard: () => { playTone(880, 0.12); setTimeout(() => playTone(1318, 0.18, 'sine', 0.1), 70); },
  coin: () => playTone(1568, 0.09, 'square', 0.05),
  blade: () => playTone(420, 0.11, 'sawtooth', 0.045, -260),
  strike: () => playTone(160, 0.13, 'square', 0.09, -70),
  wounded: () => playTone(220, 0.2, 'sawtooth', 0.1, -110),
  milestone: () => arpeggio([523, 659, 784, 1046], 110, 0.24, 'triangle', 0.12),
  beaconLit: () => arpeggio([392, 587, 784, 1175], 140, 0.4, 'sine', 0.13),
  whinny: () => playTone(740, 0.28, 'sawtooth', 0.06, -320),
  splash: () => playTone(300, 0.14, 'sine', 0.05, -140),
  page: () => playTone(660, 0.09, 'triangle', 0.075),
};
// A slow pentatonic loop that drifts under the whole journey.
const LANTERN_MELODY = [330, 392, 440, 523, 440, 392, 330, 294, 330, 392, 587, 523, 440, 392, 330, 0];

// ========================= 4. input and quest ==============================

const heldKeys = new Set();
const pointer = { x: view.w / 2, y: view.h / 2 };
let thumbStick = null; // touch: left half steers, right half interacts

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(key)) event.preventDefault();
  if (!heldKeys.has(key)) pressKey(key);
  heldKeys.add(key);
  wakeAudio();
});
window.addEventListener('keyup', (event) => heldKeys.delete(event.key.toLowerCase()));
surface.addEventListener('mousemove', (event) => { pointer.x = event.clientX; pointer.y = event.clientY; });
surface.addEventListener('mousedown', () => {
  wakeAudio();
  if (!run.mapOpen && !run.dialogue && !run.paused && !run.helpOpen) swingBlade();
});
surface.addEventListener('touchstart', (event) => {
  wakeAudio();
  const touch = event.changedTouches[0];
  if (touch.clientX < view.w * 0.5) {
    thumbStick = { id: touch.identifier, originX: touch.clientX, originY: touch.clientY, dx: 0, dy: 0 };
  } else {
    pressKey('e');
  }
}, { passive: true });
surface.addEventListener('touchmove', (event) => {
  for (const touch of event.changedTouches) {
    if (thumbStick && touch.identifier === thumbStick.id) {
      thumbStick.dx = clampNum((touch.clientX - thumbStick.originX) / 46, -1, 1);
      thumbStick.dy = clampNum((touch.clientY - thumbStick.originY) / 46, -1, 1);
    }
  }
}, { passive: true });
surface.addEventListener('touchend', (event) => {
  for (const touch of event.changedTouches) {
    if (thumbStick && touch.identifier === thumbStick.id) thumbStick = null;
  }
}, { passive: true });

function pressKey(key) {
  if (key === 'm' || key === 'tab') { run.mapOpen = !run.mapOpen; run.helpOpen = false; return; }
  if (key === 'h') { run.helpOpen = !run.helpOpen; return; }
  if (key === 'p' || key === 'escape') {
    if (run.mapOpen) run.mapOpen = false;
    else if (run.helpOpen) run.helpOpen = false;
    else if (run.dialogue) run.dialogue = null;
    else run.paused = !run.paused;
    return;
  }
  if (key === 'n') {
    run.muted = !run.muted;
    announce(run.muted ? 'Sound off (N)' : 'Sound on (N)');
    return;
  }
  if (run.paused || run.helpOpen) { if (key === 'r') location.reload(); return; }
  if (run.won && key === 'r') { location.reload(); return; }
  if (key === 'e' || key === 'enter') usePrompt();
  if (key === ' ') swingBlade();
  if (key === 'f') callOrMountSteed();
}

// The current objective, its target, and how the tracker should describe it.
function currentGoal() {
  if (run.quest === 0) {
    return { headline: 'Talk to Elder Mira by the fountain', target: villagers[0], targetName: 'Elder Mira' };
  }
  if (run.quest === 1) {
    const nearest = shardPickups.filter((s) => !s.taken).sort((a, b) => gap(hero, a) - gap(hero, b))[0];
    return { headline: `Gather lantern shards — ${hero.shards} / 6`, target: nearest, targetName: 'nearest shard' };
  }
  if (run.quest === 2) {
    const nearest = beaconTowers.filter((b) => !b.lit).sort((a, b) => gap(hero, a) - gap(hero, b))[0];
    const lit = beaconTowers.filter((b) => b.lit).length;
    return { headline: `Light the five beacons — ${lit} / 5`, target: nearest, targetName: nearest ? nearest.label : '' };
  }
  if (run.quest === 3) {
    return { headline: 'Wake the Dawn Gate at Castle Dawnspire', target: { x: 2650, y: 820 }, targetName: 'Dawn Gate' };
  }
  return { headline: 'The vale is lit. Roam free, Lanternkeeper.', target: null, targetName: '' };
}
// Rows for the quest tracker panel: done / active / still to come.
function questChecklist() {
  const lit = beaconTowers.filter((b) => b.lit).length;
  return [
    { label: 'Meet Elder Mira', state: run.quest > 0 ? 'done' : 'active' },
    { label: `Gather shards ${Math.min(hero.shards + lit, 6)}/6`, state: run.quest > 1 ? 'done' : run.quest === 1 ? 'active' : 'todo' },
    { label: `Light beacons ${lit}/5`, state: run.quest > 2 ? 'done' : run.quest === 2 ? 'active' : 'todo' },
    { label: 'Wake the Dawn Gate', state: run.quest > 3 ? 'done' : run.quest === 3 ? 'active' : 'todo' },
  ];
}
const metresTo = (target) => Math.round(gap(hero, target) / 10);

function awardXp(amount) {
  hero.xp += amount;
  const needed = hero.level * 60;
  if (hero.xp < needed) return;
  hero.xp -= needed;
  hero.level++;
  hero.maxHealth += 2;
  hero.health = hero.maxHealth;
  spraySparks(hero.x, hero.y - 20, '#ffe9a8', 30, 170);
  floatText(hero.x, hero.y - 56, `LEVEL ${hero.level}!`);
  cues.milestone();
}

// What the E key would do right now, if anything.
function findPrompt() {
  let best = null;
  let bestGap = 92;
  for (const villager of villagers) {
    const d = gap(hero, villager);
    if (d < bestGap) { bestGap = d; best = { kind: 'villager', who: villager, label: `E — Talk to ${villager.name}` }; }
  }
  for (const tower of beaconTowers) {
    const d = gap(hero, tower);
    if (d < 105 && d < bestGap + 20) {
      best = { kind: 'beacon', tower, label: tower.lit ? `${tower.label} — lit ✦` : `E — Light the ${tower.label}` };
      bestGap = d;
    }
  }
  if (Math.hypot(hero.x - 2650, hero.y - 820) < 130) {
    best = { kind: 'gate', label: run.quest >= 3 ? 'E — Wake the Dawn Gate' : 'The Dawn Gate sleeps — light all five beacons' };
  }
  return best;
}
// A villager's pages: their written lines plus one live page that reacts
// to the quest stage, the weather, or the hour.
function villagerPages(who) {
  const pages = [...who.lines];
  const lit = beaconTowers.filter((b) => b.lit).length;
  if (run.quest === 4) pages.push('Look at that sky. You did that, Lanternkeeper. We all saw it.');
  else if (run.quest === 3) pages.push('All five beacons burn — the whole vale can see them. The Gate is waiting for you.');
  else if (run.quest === 2) pages.push(`${lit} of five beacons lit. The nights already feel shorter, do they not?`);
  else if (run.quest === 1) pages.push(`Shards carried: ${hero.shards} of six. The map (M) marks the rest in gold.`);
  else if (run.sky === 'rain') pages.push('Rain like this makes the lantern road shine. Mind the river banks.');
  else if (run.clock > 0.8 || run.clock < 0.18) pages.push('Night in the vale is beautiful and a little bitey. Stay near the lanterns.');
  return pages;
}
function usePrompt() {
  if (run.dialogue) { turnDialoguePage(); return; }
  const prompt = findPrompt();
  if (!prompt) return;
  if (prompt.kind === 'villager') {
    const who = prompt.who;
    run.dialogue = { who, pages: villagerPages(who), page: 0 };
    if (!who.greeted) {
      who.greeted = true;
      awardXp(10);
      if (who.name === 'Pippa') {
        hero.health = Math.min(hero.maxHealth, hero.health + 4);
        floatText(hero.x, hero.y - 48, '+4 ♥ ember bun', '#ffb3c8');
      }
    }
    if (who.name === 'Elder Mira' && run.quest === 0) {
      run.quest = 1;
      cues.milestone();
      announce('Quest: gather 6 lantern shards — the golden route leads to the nearest');
    }
    cues.page();
  } else if (prompt.kind === 'beacon') {
    lightBeacon(prompt.tower);
  } else if (prompt.kind === 'gate') {
    if (run.quest === 3) wakeDawnGate();
    else announce('The Dawn Gate sleeps. Five lit beacons will wake it.');
  }
}
function lightBeacon(tower) {
  if (tower.lit) { announce(`${tower.label} burns bright over the vale.`); return; }
  if (run.quest < 1 || hero.shards < 1) {
    announce('The beacon needs a lantern shard to catch. Find shards in the wilds.');
    return;
  }
  if (run.quest === 1 && hero.shards < 6) {
    announce(`Elder Mira asked for 6 shards first — you carry ${hero.shards}.`);
    return;
  }
  tower.lit = true;
  hero.shards--;
  cues.beaconLit();
  spraySparks(tower.x, tower.y - 90, '#ffd97a', 60, 220);
  awardXp(40);
  const lit = beaconTowers.filter((b) => b.lit).length;
  if (run.quest === 1) run.quest = 2;
  if (lit === 5) {
    run.quest = 3;
    announce('All five beacons burn! The Dawn Gate stirs at Castle Dawnspire.');
    cues.milestone();
  } else {
    announce(`${tower.label} lit — ${lit} / 5 beacons. ${hero.shards} shards left.`);
  }
}
function turnDialoguePage() {
  run.dialogue.page++;
  if (run.dialogue.page >= run.dialogue.pages.length) run.dialogue = null;
  else cues.page();
}
function wakeDawnGate() {
  run.quest = 4;
  run.won = true;
  cues.milestone();
  const colours = ['#ffd97a', '#ff9ecb', '#8ad8ff', '#a8ffb0'];
  for (let i = 0; i < 5; i++) {
    setTimeout(() => spraySparks(2650 + between(-160, 160), 760 + between(-120, 40), choose(colours), 50, 260), i * 220);
  }
  announce('The Dawn Gate wakes — Emberfall Vale is lit end to end!');
}
function callOrMountSteed() {
  if (hero.riding) {
    hero.riding = false;
    steed.x = hero.x + 34;
    steed.y = hero.y + 10;
    announce('You dismount. Bramble grazes nearby.');
    return;
  }
  if (gap(hero, steed) < 90) {
    hero.riding = true;
    cues.whinny();
    announce('Mounted! SHIFT to gallop — cross the whole vale.');
  } else {
    steed.answering = true;
    cues.whinny();
    announce('You whistle — Bramble is coming!');
  }
}

// Swordplay: a wide arc in the aim direction, stamina-gated.
function swingBlade() {
  if (hero.swingTimer > 0 || hero.stamina < 12) return;
  hero.swingTimer = 0.32;
  hero.stamina -= 12;
  cues.blade();
  for (const foe of foes) {
    if (foe.down) continue;
    const d = gap(hero, foe);
    if (d >= 96) continue;
    const angleTo = Math.atan2(foe.y - hero.y, foe.x - hero.x);
    const offAim = Math.abs(((angleTo - hero.aim + Math.PI * 3) % TAU) - Math.PI);
    if (offAim < 1.25 || d < 46) woundFoe(foe, 1 + Math.floor(hero.level / 3));
  }
}
function woundFoe(foe, damage) {
  foe.health -= damage;
  foe.flinch = 0.22;
  cues.strike();
  const knock = Math.atan2(foe.y - hero.y, foe.x - hero.x);
  foe.vx += Math.cos(knock) * 260;
  foe.vy += Math.sin(knock) * 260;
  spraySparks(foe.x, foe.y - 14, '#ffffff', 8, 120);
  floatText(foe.x, foe.y - 44, `-${damage}`, '#ffd2d2');
  if (foe.health > 0) return;
  foe.down = true;
  foe.reviveTimer = 45;
  run.foesFelled++;
  spraySparks(foe.x, foe.y - 10, foe.colour, 26, 170);
  awardXp(foe.reward);
  floatText(foe.x, foe.y - 58, `+${foe.reward} XP`, '#b8ffc8');
  const coinCount = 1 + Math.floor(dice() * 3);
  for (let i = 0; i < coinCount; i++) {
    lootDrops.push({ x: foe.x + between(-26, 26), y: foe.y + between(-16, 16), kind: 'coin', age: 0 });
  }
  if (dice() < 0.35) lootDrops.push({ x: foe.x, y: foe.y + 8, kind: 'heart', age: 0 });
}
function woundHero(damage, fromX, fromY) {
  if (hero.hurtTimer > 0) return;
  hero.health -= damage;
  hero.hurtTimer = 0.9;
  cues.wounded();
  const knock = Math.atan2(hero.y - fromY, hero.x - fromX);
  hero.vx += Math.cos(knock) * 300;
  hero.vy += Math.sin(knock) * 300;
  spraySparks(hero.x, hero.y - 20, '#ff8a8a', 12, 140);
  if (hero.health > 0) return;
  // Defeat is gentle: wake by the fountain, quest progress kept.
  hero.health = hero.maxHealth;
  hero.x = 950;
  hero.y = 2720;
  hero.riding = false;
  run.banner = 'You wake by the fountain';
  run.bannerSub = 'Pippa left an ember bun. The Lantern Road still waits.';
  run.bannerTimer = 4;
  announce('You were carried back to Emberfall Village.');
}

// =========================== 5. simulation =================================

const camera = { x: hero.x, y: hero.y };
let screenShake = 0;

function pushOutOfBlockers(body, radius) {
  for (const blocker of blockers) {
    const dx = body.x - blocker.x;
    const dy = body.y - blocker.y;
    const d = Math.hypot(dx, dy);
    const min = radius + blocker.r;
    if (d > 0.01 && d < min) {
      body.x = blocker.x + (dx / d) * min;
      body.y = blocker.y + (dy / d) * min;
    }
  }
  body.x = clampNum(body.x, 46, VALE.width - 46);
  body.y = clampNum(body.y, 46, VALE.height - 46);
}

function stepSkyAndTimers(dt) {
  run.clock = (run.clock + dt / 300) % 1; // a full day every five minutes
  run.skyTimer -= dt;
  if (run.skyTimer <= 0) {
    run.sky = choose(['clear', 'clear', 'clear', 'rain', 'mist', 'fireflies']);
    run.skyTimer = between(45, 90);
    if (run.sky === 'rain') announce('Rain sweeps over the vale…');
  }
  if (run.bannerTimer > 0) run.bannerTimer -= dt;
  if (run.toastTimer > 0) run.toastTimer -= dt;
  if (audioCtx && !run.muted) {
    melodyTimer -= dt;
    if (melodyTimer <= 0) {
      melodyTimer = 0.42;
      const note = LANTERN_MELODY[melodyStep++ % LANTERN_MELODY.length];
      if (note) playTone(note, 0.5, 'triangle', 0.028);
    }
  }
}

function stepHero(dt) {
  let moveX = (heldKeys.has('d') || heldKeys.has('arrowright') ? 1 : 0)
    - (heldKeys.has('a') || heldKeys.has('arrowleft') ? 1 : 0);
  let moveY = (heldKeys.has('s') || heldKeys.has('arrowdown') ? 1 : 0)
    - (heldKeys.has('w') || heldKeys.has('arrowup') ? 1 : 0);
  if (thumbStick) { moveX += thumbStick.dx; moveY += thumbStick.dy; }
  const moving = Math.hypot(moveX, moveY) > 0.12;
  if (moving) {
    const magnitude = Math.hypot(moveX, moveY);
    moveX /= magnitude;
    moveY /= magnitude;
    hero.aim = Math.atan2(moveY, moveX);
    if (moveX < -0.1) hero.facing = -1;
    else if (moveX > 0.1) hero.facing = 1;
  } else if (!run.mapOpen) {
    // Standing still, the sword arm follows the mouse.
    const worldPointerX = camera.x + (pointer.x - view.w / 2);
    const worldPointerY = camera.y + (pointer.y - view.h / 2);
    hero.aim = Math.atan2(worldPointerY - hero.y, worldPointerX - hero.x);
  }
  const sprinting = heldKeys.has('shift') && hero.stamina > 1 && moving;
  const terrain = terrainKindAt(hero.x, hero.y);
  const onBridge = BRIDGE_SPANS.some((span) => Math.hypot(hero.x - span.x, hero.y - span.y) < 120);
  hero.swimming = terrain === 'water' && !onBridge && !hero.riding;
  let pace = hero.riding ? (sprinting ? 520 : 350) : sprinting ? 330 : 218;
  if (hero.swimming) pace = 105;
  if (terrain === 'snowfield') pace *= 0.88;
  if (sprinting) hero.stamina = Math.max(0, hero.stamina - dt * (hero.riding ? 9 : 26));
  else hero.stamina = Math.min(100, hero.stamina + dt * 20);
  const glide = 1 - Math.exp(-dt * 9);
  hero.vx = mix(hero.vx, moving && !run.dialogue ? moveX * pace : 0, glide);
  hero.vy = mix(hero.vy, moving && !run.dialogue ? moveY * pace : 0, glide);
  hero.x += hero.vx * dt;
  hero.y += hero.vy * dt;
  if (!hero.swimming) {
    pushOutOfBlockers(hero, hero.riding ? 24 : 17);
  } else {
    hero.x = clampNum(hero.x, 46, VALE.width - 46);
    hero.y = clampNum(hero.y, 46, VALE.height - 46);
    if (moving && dice() < dt * 6) {
      spraySparks(hero.x, hero.y + 8, '#bfe8ff', 3, 60);
      if (dice() < 0.3) cues.splash();
    }
  }
  if (moving) {
    hero.stride += dt * (hero.riding ? 11 : sprinting ? 12 : 9);
    // Dust under sprinting boots and galloping hooves.
    if (sprinting && !hero.swimming && dice() < dt * 22) {
      kickDust(hero.x - hero.vx * 0.04, hero.y + (hero.riding ? 26 : 6), hero.riding ? 3 : 2);
    }
  }
  if (hero.swingTimer > 0) hero.swingTimer -= dt;
  if (hero.hurtTimer > 0) hero.hurtTimer -= dt;
}

function stepSteed(dt) {
  if (hero.riding) {
    steed.x = hero.x;
    steed.y = hero.y + 6;
    steed.facing = hero.facing;
    steed.gallop = hero.stride;
    return;
  }
  if (!steed.answering) return;
  const d = gap(steed, hero);
  if (d < 70) {
    steed.answering = false;
    hero.riding = true;
    announce('Bramble arrives — mounted! SHIFT to gallop.');
    return;
  }
  const heading = Math.atan2(hero.y - steed.y, hero.x - steed.x);
  steed.x += Math.cos(heading) * 430 * dt;
  steed.y += Math.sin(heading) * 430 * dt;
  steed.facing = Math.cos(heading) < 0 ? -1 : 1;
  steed.gallop += dt * 11;
  if (dice() < dt * 18) kickDust(steed.x, steed.y + 24, 2);
}

function stepPickups(dt) {
  for (const shard of shardPickups) {
    if (shard.taken || gap(hero, shard) >= 52) continue;
    shard.taken = true;
    hero.shards++;
    cues.shard();
    spraySparks(shard.x, shard.y - 18, '#ffd97a', 26, 160);
    floatText(shard.x, shard.y - 52, `✦ Lantern shard ${hero.shards}`, '#ffd97a');
    awardXp(15);
    if (run.quest === 1 && hero.shards >= 6) {
      run.quest = 2;
      cues.milestone();
      announce('Six shards! Now light the five beacons — one shard each.');
    } else if (run.quest === 0) {
      announce('A lantern shard! Elder Mira will want to see this.');
    }
  }
  for (let i = lootDrops.length - 1; i >= 0; i--) {
    const drop = lootDrops[i];
    drop.age += dt;
    if (gap(hero, drop) < 44) {
      if (drop.kind === 'coin') {
        hero.coins++;
        cues.coin();
        floatText(hero.x, hero.y - 46, '+1 coin');
      } else {
        hero.health = Math.min(hero.maxHealth, hero.health + 2);
        floatText(hero.x, hero.y - 46, '+2 ♥', '#ffb3c8');
        cues.shard();
      }
      lootDrops.splice(i, 1);
    } else if (drop.age > 40) {
      lootDrops.splice(i, 1);
    }
  }
}

function stepVillagers(dt) {
  for (const villager of villagers) {
    villager.strollTimer -= dt;
    if (villager.strollTimer <= 0) {
      villager.strollTimer = between(2.5, 6);
      villager.strollX = villager.homeX + between(-70, 70);
      villager.strollY = villager.homeY + between(-46, 46);
    }
    // Villagers pause their stroll while the hero is close enough to talk.
    if (gap(hero, villager) <= 110) continue;
    const d = Math.hypot(villager.strollX - villager.x, villager.strollY - villager.y);
    if (d > 6) {
      villager.x += ((villager.strollX - villager.x) / d) * 34 * dt;
      villager.y += ((villager.strollY - villager.y) / d) * 34 * dt;
      villager.facing = villager.strollX < villager.x ? -1 : 1;
    }
  }
}

function stepFoes(dt) {
  const night = run.clock < 0.22 || run.clock > 0.78;
  const aggroRange = night ? 330 : 255; // foes hunt wider after dark
  for (const foe of foes) {
    if (foe.down) {
      foe.reviveTimer -= dt;
      if (foe.reviveTimer <= 0) {
        foe.down = false;
        foe.health = foe.maxHealth;
        foe.x = foe.homeX;
        foe.y = foe.homeY;
      }
      continue;
    }
    if (foe.flinch > 0) foe.flinch -= dt;
    const d = gap(hero, foe);
    let steerX = 0;
    let steerY = 0;
    if (d < aggroRange && !run.won) {
      steerX = (hero.x - foe.x) / (d || 1);
      steerY = (hero.y - foe.y) / (d || 1);
      if (d < 46) woundHero(foe.bite, foe.x, foe.y);
    } else {
      foe.roamTimer -= dt;
      if (foe.roamTimer <= 0) { foe.roamTimer = between(2, 5); foe.roamAngle = dice() * TAU; }
      steerX = Math.cos(foe.roamAngle) * 0.35;
      steerY = Math.sin(foe.roamAngle) * 0.35;
      if (Math.hypot(foe.x - foe.homeX, foe.y - foe.homeY) > 340) {
        steerX = (foe.homeX - foe.x) / 340;
        steerY = (foe.homeY - foe.y) / 340;
      }
    }
    const ease = 1 - Math.exp(-dt * 4);
    foe.vx = mix(foe.vx, steerX * foe.pace, ease);
    foe.vy = mix(foe.vy, steerY * foe.pace, ease);
    foe.x += foe.vx * dt;
    foe.y += foe.vy * dt;
    if (terrainKindAt(foe.x, foe.y) === 'water') { foe.x -= foe.vx * dt; foe.y -= foe.vy * dt; }
  }
  for (const critter of wildlife) {
    critter.timer -= dt;
    if (critter.timer <= 0) { critter.timer = between(1.5, 4); critter.heading = dice() * TAU; }
    const pace = critter.kind === 'bird' ? 90 : 42;
    critter.x = clampNum(critter.x + Math.cos(critter.heading) * pace * dt, 80, VALE.width - 80);
    critter.y = clampNum(critter.y + Math.sin(critter.heading) * pace * dt, 80, VALE.height - 80);
  }
}

function stepEffectsAndDiscovery(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const spark = sparks[i];
    spark.age += dt;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.vy += (spark.dusty ? -30 : 190) * dt;
    if (spark.age > spark.life) sparks.splice(i, 1);
  }
  for (let i = risingText.length - 1; i >= 0; i--) {
    const text = risingText[i];
    text.age += dt;
    text.y -= 34 * dt;
    if (text.age > 1.6) risingText.splice(i, 1);
  }
  for (const mark of LANDMARKS) {
    if (!run.discovered.has(mark.key) && Math.hypot(hero.x - mark.x, hero.y - mark.y) < 330) {
      run.discovered.add(mark.key);
      run.banner = mark.label;
      run.bannerSub = `Discovered ${run.discovered.size} of ${LANDMARKS.length} landmarks — marked on your map (M)`;
      run.bannerTimer = 3.4;
      awardXp(12);
      playTone(784, 0.3, 'triangle', 0.1);
    }
  }
  const follow = 1 - Math.exp(-dt * 5);
  camera.x = mix(camera.x, clampNum(hero.x, view.w / 2 - 160, VALE.width - view.w / 2 + 160), follow);
  camera.y = mix(camera.y, clampNum(hero.y, view.h / 2 - 120, VALE.height - view.h / 2 + 120), follow);
  if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 26);
}

function simulate(dt) {
  stepSkyAndTimers(dt);
  stepHero(dt);
  stepSteed(dt);
  stepPickups(dt);
  stepVillagers(dt);
  stepFoes(dt);
  stepEffectsAndDiscovery(dt);
}

// ============================ 6. painting ==================================

// Camera window in world units; sx/sy project world points to the screen.
const cameraWindow = { x: 0, y: 0 };
const sx = (x) => x - cameraWindow.x;
const sy = (y) => y - cameraWindow.y;
const inView = (x, y, margin = 180) =>
  x > cameraWindow.x - margin && x < cameraWindow.x + view.w + margin
  && y > cameraWindow.y - margin && y < cameraWindow.y + view.h + margin;

function roundedRect(x, y, w, h, r) { brush.beginPath(); brush.roundRect(x, y, w, h, r); }
function disc(x, y, r, fill) {
  brush.beginPath(); brush.arc(x, y, r, 0, TAU); brush.fillStyle = fill; brush.fill();
}
function oval(x, y, rx, ry, fill) {
  brush.beginPath(); brush.ellipse(x, y, rx, ry, 0, 0, TAU); brush.fillStyle = fill; brush.fill();
}
function groundShadow(x, y, rx) { oval(x, y, rx, rx * 0.32, 'rgba(20,30,20,0.22)'); }
function strokePolyline(points, width, colour) {
  brush.beginPath();
  points.forEach(([x, y], i) => (i ? brush.lineTo(sx(x), sy(y)) : brush.moveTo(sx(x), sy(y))));
  brush.strokeStyle = colour;
  brush.lineWidth = width;
  brush.lineJoin = 'round';
  brush.lineCap = 'round';
  brush.stroke();
}
function signLabel(x, y, text, fontSize = 15) {
  brush.font = `700 ${fontSize}px Georgia, serif`;
  brush.textAlign = 'center';
  const w = brush.measureText(text).width + 18;
  brush.fillStyle = 'rgba(40,30,20,0.85)';
  roundedRect(x - w / 2, y, w, fontSize + 8, (fontSize + 8) / 2);
  brush.fill();
  brush.fillStyle = '#ffe9c8';
  brush.fillText(text, x, y + fontSize + 1);
}

function paintGround(now) {
  const meadow = brush.createLinearGradient(0, 0, view.w, view.h);
  meadow.addColorStop(0, '#79b657');
  meadow.addColorStop(0.55, '#69a84e');
  meadow.addColorStop(1, '#5d9c4a');
  brush.fillStyle = meadow;
  brush.fillRect(0, 0, view.w, view.h);
  // Soft biome washes: pinewood shade, snowfield, dunes, shore, ruins dust.
  const washes = [
    [750, 850, 980, 760, 'rgba(46,102,58,0.55)'],
    [4400, 750, 1050, 820, 'rgba(238,244,250,0.96)'],
    [4400, 3050, 1080, 800, 'rgba(238,201,138,0.97)'],
    [2650, 650, 900, 620, 'rgba(140,175,105,0.5)'],
    [1500, 3500, 1700, 520, 'rgba(240,220,170,0.85)'],
    [950, 2650, 760, 620, 'rgba(150,190,95,0.45)'],
    [3550, 1700, 760, 620, 'rgba(168,160,120,0.5)'],
  ];
  for (const [x, y, rx, ry, colour] of washes) {
    if (inView(x, y, Math.max(rx, ry))) oval(sx(x), sy(y), rx, ry, colour);
  }
  // Deterministic ground speckle on a grid, tinted per biome.
  const cell = 92;
  const colFrom = Math.floor(cameraWindow.x / cell);
  const colTo = Math.floor((cameraWindow.x + view.w) / cell);
  const rowFrom = Math.floor(cameraWindow.y / cell);
  const rowTo = Math.floor((cameraWindow.y + view.h) / cell);
  for (let row = rowFrom; row <= rowTo; row++) {
    for (let col = colFrom; col <= colTo; col++) {
      const hash = cellHash(col, row);
      const x = col * cell + hash * 60;
      const y = row * cell + cellHash(row, col) * 60;
      const kind = terrainKindAt(x, y);
      if (kind === 'water') continue;
      const tint = kind === 'snowfield' ? 'rgba(255,255,255,0.7)'
        : kind === 'dunes' ? 'rgba(210,165,95,0.5)'
        : hash > 0.5 ? 'rgba(255,255,220,0.10)' : 'rgba(30,80,35,0.12)';
      oval(sx(x), sy(y), 16 + hash * 26, 7 + hash * 10, tint);
    }
  }
  // Paved village square and the castle forecourt.
  oval(sx(950), sy(2650), 330, 250, 'rgba(216,196,158,0.9)');
  oval(sx(950), sy(2650), 250, 185, 'rgba(228,210,175,0.9)');
  oval(sx(2650), sy(800), 300, 200, 'rgba(205,200,190,0.75)');
  // Roads in three passes: dark verge, sandy bed, pale centre.
  for (const route of LANTERN_ROUTES) {
    strokePolyline(route, 64, 'rgba(122,96,64,0.85)');
    strokePolyline(route, 52, '#d9bd8a');
    strokePolyline(route, 38, '#e4c996');
  }
  // River and lake, with drifting sparkle arcs on the lake surface.
  strokePolyline(RIVER_POINTS, 118, 'rgba(214,196,150,0.9)');
  strokePolyline(RIVER_POINTS, 96, '#3d8fc4');
  strokePolyline(RIVER_POINTS, 72, '#4aa3d8');
  oval(sx(LAKE_ELLIPSE.x), sy(LAKE_ELLIPSE.y), LAKE_ELLIPSE.rx + 26, LAKE_ELLIPSE.ry + 20, 'rgba(230,212,168,0.95)');
  const lakeGradient = brush.createRadialGradient(
    sx(LAKE_ELLIPSE.x - 120), sy(LAKE_ELLIPSE.y - 90), 60,
    sx(LAKE_ELLIPSE.x), sy(LAKE_ELLIPSE.y), LAKE_ELLIPSE.rx,
  );
  lakeGradient.addColorStop(0, '#63b8e2');
  lakeGradient.addColorStop(1, '#2f7fb8');
  oval(sx(LAKE_ELLIPSE.x), sy(LAKE_ELLIPSE.y), LAKE_ELLIPSE.rx, LAKE_ELLIPSE.ry, lakeGradient);
  brush.strokeStyle = 'rgba(255,255,255,0.35)';
  brush.lineWidth = 3;
  for (let i = 0; i < 26; i++) {
    const angle = cellHash(i, 7) * TAU;
    const radius = 0.25 + cellHash(i, 13) * 0.65;
    const x = LAKE_ELLIPSE.x + Math.cos(angle) * LAKE_ELLIPSE.rx * radius;
    const y = LAKE_ELLIPSE.y + Math.sin(angle) * LAKE_ELLIPSE.ry * radius + Math.sin(now * 1.6 + i) * 4;
    if (!inView(x, y)) continue;
    brush.beginPath();
    brush.moveTo(sx(x) - 22, sy(y));
    brush.quadraticCurveTo(sx(x), sy(y) - 7, sx(x) + 22, sy(y));
    brush.stroke();
  }
  // Plank bridges where the roads cross the river.
  for (const span of BRIDGE_SPANS) {
    if (!inView(span.x, span.y, 260)) continue;
    brush.save();
    brush.translate(sx(span.x), sy(span.y));
    brush.rotate(span.tilt);
    brush.fillStyle = '#8a5f3a';
    roundedRect(-105, -34, 210, 68, 8);
    brush.fill();
    brush.fillStyle = '#a3744a';
    for (let i = -4; i <= 4; i++) brush.fillRect(i * 23 - 9, -32, 18, 64);
    brush.fillStyle = '#6e4a2c';
    brush.fillRect(-108, -42, 216, 9);
    brush.fillRect(-108, 33, 216, 9);
    for (let i = -4; i <= 4; i++) {
      brush.fillRect(i * 25 - 3, -46, 7, 16);
      brush.fillRect(i * 25 - 3, 30, 7, 16);
    }
    brush.restore();
  }
  // Misty rim at the vale's edge.
  brush.fillStyle = 'rgba(70,90,80,0.35)';
  brush.fillRect(0, 0, view.w, Math.max(0, sy(30)));
  brush.fillRect(0, sy(VALE.height - 30), view.w, view.h);
  brush.fillRect(0, 0, Math.max(0, sx(30)), view.h);
  brush.fillRect(sx(VALE.width - 30), 0, view.w, view.h);
}

function paintFlora(item, now) {
  const x = sx(item.x);
  const y = sy(item.y);
  const s = item.scale;
  switch (item.kind) {
    case 'grass': {
      brush.strokeStyle = 'rgba(46,110,50,0.75)';
      brush.lineWidth = 2;
      for (let i = -2; i <= 2; i++) {
        brush.beginPath();
        brush.moveTo(x + i * 4, y);
        brush.quadraticCurveTo(x + i * 5, y - 9 * s, x + i * 7 + Math.sin(now * 2 + item.seed + i) * 2, y - 15 * s);
        brush.stroke();
      }
      return;
    }
    case 'flower': {
      const petal = ['#ff9ecb', '#ffd97a', '#c8a8ff', '#ffffff', '#ff8a7a'][Math.floor(item.tint * 5)];
      for (let i = 0; i < 5; i++) {
        disc(x + Math.cos(i * 1.26 + item.seed) * 6, y + Math.sin(i * 1.26) * 4 - 4, 3.4, petal);
      }
      disc(x, y - 4, 2.6, '#ffb340');
      return;
    }
    case 'mushroom': {
      brush.fillStyle = '#f3e6d0';
      brush.fillRect(x - 3, y - 8, 6, 9);
      brush.beginPath();
      brush.arc(x, y - 8, 10 * s, Math.PI, 0);
      brush.fillStyle = '#c94f4f';
      brush.fill();
      disc(x - 4, y - 13, 2, '#fff');
      disc(x + 4, y - 11, 1.6, '#fff');
      return;
    }
    case 'shell': {
      brush.beginPath();
      brush.arc(x, y, 7 * s, Math.PI, 0);
      brush.fillStyle = '#ffd9c8';
      brush.fill();
      brush.strokeStyle = 'rgba(190,120,90,0.6)';
      brush.stroke();
      return;
    }
    case 'rock': {
      groundShadow(x, y + 8 * s, 26 * s);
      brush.fillStyle = '#8d97a3';
      brush.beginPath();
      brush.moveTo(x - 26 * s, y + 8 * s);
      brush.lineTo(x - 14 * s, y - 20 * s);
      brush.lineTo(x + 8 * s, y - 27 * s);
      brush.lineTo(x + 26 * s, y + 8 * s);
      brush.closePath();
      brush.fill();
      brush.fillStyle = '#aab4c0';
      brush.beginPath();
      brush.moveTo(x - 14 * s, y - 20 * s);
      brush.lineTo(x + 8 * s, y - 27 * s);
      brush.lineTo(x + 12 * s, y + 6 * s);
      brush.lineTo(x - 6 * s, y + 6 * s);
      brush.closePath();
      brush.fill();
      return;
    }
    case 'cactus': {
      groundShadow(x, y + 6, 18 * s);
      brush.fillStyle = '#3f8a5a';
      roundedRect(x - 8 * s, y - 52 * s, 16 * s, 58 * s, 8 * s); brush.fill();
      roundedRect(x - 24 * s, y - 38 * s, 12 * s, 26 * s, 6 * s); brush.fill();
      roundedRect(x + 12 * s, y - 30 * s, 12 * s, 22 * s, 6 * s); brush.fill();
      disc(x, y - 56 * s, 5, '#ff9ecb');
      return;
    }
    case 'lamp': {
      groundShadow(x, y + 4, 12);
      brush.fillStyle = '#4a3a28';
      brush.fillRect(x - 3, y - 56, 6, 58);
      brush.fillStyle = '#2f2a24';
      roundedRect(x - 11, y - 78, 22, 26, 5);
      brush.fill();
      const flicker = 0.85 + Math.sin(now * 7 + item.seed) * 0.15;
      disc(x, y - 65, 8 * flicker, '#ffd97a');
      disc(x, y - 65, 4, '#fff6d8');
      return;
    }
    default:
      break; // trees below
  }
  groundShadow(x, y + 8 * s, 34 * s);
  brush.fillStyle = '#6e4a2c';
  brush.fillRect(x - 5 * s, y - 26 * s, 10 * s, 32 * s);
  if (item.kind === 'pine') {
    const snowy = terrainKindAt(item.x, item.y) === 'snowfield';
    const tiers = snowy ? ['#3a6e52', '#447a5c', '#4f8666'] : ['#2c5e3c', '#35704a', '#3f8256'];
    for (let tier = 0; tier < 3; tier++) {
      const width = (52 - tier * 13) * s;
      const top = y - (96 - tier * 26) * s;
      brush.beginPath();
      brush.moveTo(x - width / 2, top + 44 * s);
      brush.lineTo(x, top);
      brush.lineTo(x + width / 2, top + 44 * s);
      brush.closePath();
      brush.fillStyle = tiers[tier];
      brush.fill();
      if (snowy) {
        brush.beginPath();
        brush.moveTo(x - width / 4, top + 20 * s);
        brush.lineTo(x, top);
        brush.lineTo(x + width / 4, top + 20 * s);
        brush.closePath();
        brush.fillStyle = 'rgba(255,255,255,0.85)';
        brush.fill();
      }
    }
  } else if (item.kind === 'palm') {
    brush.strokeStyle = '#8a6a42';
    brush.lineWidth = 7 * s;
    brush.beginPath();
    brush.moveTo(x, y);
    brush.quadraticCurveTo(x + 8 * s, y - 44 * s, x + 20 * s, y - 74 * s);
    brush.stroke();
    brush.strokeStyle = '#3f9e5f';
    brush.lineWidth = 5 * s;
    for (let frond = 0; frond < 6; frond++) {
      const angle = (frond / 6) * TAU + item.seed;
      brush.beginPath();
      brush.moveTo(x + 20 * s, y - 74 * s);
      brush.quadraticCurveTo(
        x + 20 * s + Math.cos(angle) * 34 * s, y - 74 * s + Math.sin(angle) * 16 * s - 12,
        x + 20 * s + Math.cos(angle) * 52 * s, y - 74 * s + Math.sin(angle) * 30 * s + 8,
      );
      brush.stroke();
    }
    disc(x + 14 * s, y - 68 * s, 5, '#a3744a');
    disc(x + 26 * s, y - 66 * s, 5, '#a3744a');
  } else { // oak canopy in three greens, some bearing fruit
    disc(x - 24 * s, y - 52 * s, 30 * s, '#4a8f3f');
    disc(x + 24 * s, y - 52 * s, 30 * s, '#4a8f3f');
    disc(x, y - 78 * s, 38 * s, '#57a34a');
    disc(x - 14 * s, y - 88 * s, 24 * s, '#67b557');
    disc(x + 18 * s, y - 66 * s, 22 * s, '#67b557');
    if (item.tint > 0.6) {
      for (let i = 0; i < 6; i++) {
        disc(x + (cellHash(item.seed, i) - 0.5) * 70 * s, y - 70 * s + (cellHash(i, item.seed) - 0.5) * 44 * s, 3.4, '#ff7a6b');
      }
    }
  }
}

function paintHouse(b) {
  const x = sx(b.x);
  const y = sy(b.y);
  groundShadow(x, y + b.h / 2, b.w * 0.58);
  brush.fillStyle = b.wall;
  roundedRect(x - b.w / 2, y - b.h / 2 + 18, b.w, b.h - 18, 6);
  brush.fill();
  brush.strokeStyle = 'rgba(120,90,60,0.35)';
  brush.lineWidth = 2;
  roundedRect(x - b.w / 2, y - b.h / 2 + 18, b.w, b.h - 18, 6);
  brush.stroke();
  brush.fillStyle = b.roof;
  brush.beginPath();
  brush.moveTo(x - b.w / 2 - 14, y - b.h / 2 + 26);
  brush.lineTo(x, y - b.h / 2 - 38);
  brush.lineTo(x + b.w / 2 + 14, y - b.h / 2 + 26);
  brush.closePath();
  brush.fill();
  brush.fillStyle = 'rgba(255,255,255,0.18)';
  brush.beginPath();
  brush.moveTo(x, y - b.h / 2 - 38);
  brush.lineTo(x + b.w / 2 + 14, y - b.h / 2 + 26);
  brush.lineTo(x, y - b.h / 2 + 26);
  brush.closePath();
  brush.fill();
  brush.fillStyle = '#7a5230';
  roundedRect(x - 15, y + b.h / 2 - 52, 30, 52, 12);
  brush.fill();
  disc(x + 8, y + b.h / 2 - 26, 3, '#ffd97a');
  for (const windowX of [-b.w / 4 - 8, b.w / 4 - 8]) {
    brush.fillStyle = '#ffe9a8';
    roundedRect(x + windowX, y - 6, 24, 26, 4);
    brush.fill();
    brush.strokeStyle = '#7a5230';
    brush.strokeRect(x + windowX, y - 6, 24, 26);
    brush.beginPath();
    brush.moveTo(x + windowX + 12, y - 6);
    brush.lineTo(x + windowX + 12, y + 20);
    brush.stroke();
  }
  brush.fillStyle = '#9a8a7a';
  brush.fillRect(x + b.w / 4, y - b.h / 2 - 30, 16, 30);
  if (b.sign) signLabel(x, y + b.h / 2 + 6, b.sign);
}

function paintStructure(b, now) {
  const x = sx(b.x);
  const y = sy(b.y);
  if (b.kind === 'house') { paintHouse(b); return; }
  if (b.kind === 'fountain') {
    oval(x, y + 16, 86, 34, 'rgba(20,40,40,0.25)');
    oval(x, y, 84, 46, '#b8c4cc');
    oval(x, y - 4, 72, 38, '#4aa3d8');
    oval(x, y - 6, 52, 26, '#63b8e2');
    brush.fillStyle = '#9fb2bc';
    brush.fillRect(x - 9, y - 62, 18, 58);
    oval(x, y - 62, 30, 13, '#b8c4cc');
    oval(x, y - 65, 22, 9, '#63b8e2');
    brush.strokeStyle = 'rgba(220,245,255,0.85)';
    brush.lineWidth = 3;
    for (let jet = 0; jet < 6; jet++) {
      const angle = (jet / 6) * TAU + now * 0.4;
      brush.beginPath();
      brush.moveTo(x, y - 78);
      brush.quadraticCurveTo(x + Math.cos(angle) * 34, y - 96, x + Math.cos(angle) * 56, y - 14 + Math.sin(angle) * 18);
      brush.stroke();
    }
    disc(x, y - 84, 7 + Math.sin(now * 5) * 1.6, '#dff4ff');
    return;
  }
  if (b.kind === 'windmill') {
    groundShadow(x, y + 78, 62);
    brush.fillStyle = '#e8dcc4';
    brush.beginPath();
    brush.moveTo(x - 44, y + 80); brush.lineTo(x - 26, y - 70);
    brush.lineTo(x + 26, y - 70); brush.lineTo(x + 44, y + 80);
    brush.closePath(); brush.fill();
    brush.fillStyle = '#8a5f3a';
    brush.beginPath();
    brush.moveTo(x - 36, y - 66); brush.lineTo(x, y - 112); brush.lineTo(x + 36, y - 66);
    brush.closePath(); brush.fill();
    brush.fillStyle = '#7a5230';
    roundedRect(x - 13, y + 34, 26, 46, 10); brush.fill();
    brush.save();
    brush.translate(x, y - 62);
    brush.rotate(now * 0.55);
    for (let sail = 0; sail < 4; sail++) {
      brush.rotate(Math.PI / 2);
      brush.fillStyle = '#f6ecd8';
      brush.beginPath();
      brush.moveTo(0, 0); brush.lineTo(14, -88); brush.lineTo(30, -88); brush.lineTo(8, 0);
      brush.closePath(); brush.fill();
      brush.strokeStyle = '#8a6a42'; brush.stroke();
    }
    brush.restore();
    disc(x, y - 62, 8, '#6e4a2c');
    return;
  }
  if (b.kind === 'stall') {
    groundShadow(x, y + 26, 38);
    brush.fillStyle = '#a3744a';
    brush.fillRect(x - 30, y - 4, 60, 30);
    const awnings = ['#c94f4f', '#3f7ab8', '#e8a33c', '#57a34a', '#8a4a9e'];
    for (let stripe = 0; stripe < 4; stripe++) {
      brush.fillStyle = stripe % 2 ? '#fff6e8' : awnings[Math.floor(b.tint * 5) % 5];
      brush.beginPath();
      brush.moveTo(x - 36 + stripe * 18, y - 6);
      brush.lineTo(x - 27 + stripe * 18, y - 34);
      brush.lineTo(x - 9 + stripe * 18, y - 34);
      brush.lineTo(x - 18 + stripe * 18, y - 6);
      brush.closePath(); brush.fill();
    }
    const wares = ['#ff7a6b', '#ffb340', '#a8e063', '#ff9ecb', '#ffd97a'];
    for (let i = 0; i < 5; i++) disc(x - 20 + i * 10, y + 6, 5, wares[i]);
    return;
  }
  if (b.kind === 'boat') {
    const bob = Math.sin(now * 1.8 + b.x) * 3;
    brush.fillStyle = '#7a5230';
    brush.beginPath();
    brush.moveTo(x - 48, y + bob); brush.lineTo(x + 48, y + bob);
    brush.lineTo(x + 32, y + 24 + bob); brush.lineTo(x - 32, y + 24 + bob);
    brush.closePath(); brush.fill();
    brush.fillStyle = '#96683e';
    brush.fillRect(x - 48, y - 6 + bob, 96, 9);
    brush.strokeStyle = '#5e4028';
    brush.lineWidth = 4;
    brush.beginPath(); brush.moveTo(x, y + bob); brush.lineTo(x, y - 62 + bob); brush.stroke();
    brush.fillStyle = ['#fff6e8', '#ffd9c8', '#d8ecff', '#ffe9a8'][Math.floor(b.tint * 4) % 4];
    brush.beginPath();
    brush.moveTo(x + 3, y - 60 + bob); brush.lineTo(x + 3, y - 8 + bob); brush.lineTo(x + 38, y - 10 + bob);
    brush.closePath(); brush.fill();
    return;
  }
  if (b.kind === 'castle') {
    groundShadow(x, y + 150, 240);
    brush.fillStyle = '#c9cfd8';
    roundedRect(x - 190, y - 60, 380, 210, 10); brush.fill();
    brush.fillStyle = '#aeb8c4';
    for (let merlon = 0; merlon < 10; merlon++) brush.fillRect(x - 190 + merlon * 40, y - 84, 24, 28);
    for (const towerX of [-190, 190]) {
      brush.fillStyle = '#bcc6d2';
      roundedRect(x + towerX - 52, y - 170, 104, 320, 12); brush.fill();
      brush.fillStyle = '#3f6186';
      brush.beginPath();
      brush.moveTo(x + towerX - 64, y - 164); brush.lineTo(x + towerX, y - 262); brush.lineTo(x + towerX + 64, y - 164);
      brush.closePath(); brush.fill();
      brush.strokeStyle = '#5e4028';
      brush.lineWidth = 3;
      brush.beginPath(); brush.moveTo(x + towerX, y - 262); brush.lineTo(x + towerX, y - 296); brush.stroke();
      brush.fillStyle = '#e8b64c';
      brush.beginPath();
      brush.moveTo(x + towerX, y - 296);
      brush.quadraticCurveTo(x + towerX + 26 + Math.sin(now * 4 + towerX) * 5, y - 288, x + towerX, y - 278);
      brush.closePath(); brush.fill();
      brush.fillStyle = '#ffe9a8';
      roundedRect(x + towerX - 11, y - 120, 22, 34, 10); brush.fill();
      roundedRect(x + towerX - 11, y - 40, 22, 34, 10); brush.fill();
    }
    brush.fillStyle = '#d4dbe4';
    roundedRect(x - 70, y - 150, 140, 300, 10); brush.fill();
    brush.fillStyle = '#2f4a6e';
    brush.beginPath();
    brush.moveTo(x - 84, y - 144); brush.lineTo(x, y - 252); brush.lineTo(x + 84, y - 144);
    brush.closePath(); brush.fill();
    disc(x, y - 92, 30, '#ffe9a8');
    brush.strokeStyle = '#8a6a42';
    brush.lineWidth = 5;
    brush.beginPath(); brush.arc(x, y - 92, 30, 0, TAU); brush.stroke();
    brush.fillStyle = '#5e4630';
    roundedRect(x - 34, y + 62, 68, 88, 30); brush.fill();
    signLabel(x, y + 158, 'Castle Dawnspire', 19);
    return;
  }
  if (b.kind === 'dawnGate') {
    const litCount = beaconTowers.filter((tower) => tower.lit).length;
    const awake = run.quest >= 3 || run.won;
    groundShadow(x, y + 66, 110);
    for (const pillarX of [-72, 72]) {
      brush.fillStyle = '#aeb8c4';
      roundedRect(x + pillarX - 24, y - 96, 48, 164, 8); brush.fill();
      brush.fillStyle = '#8d99a8';
      roundedRect(x + pillarX - 30, y - 116, 60, 26, 6); brush.fill();
      disc(x + pillarX, y - 128, 13, litCount > 0 ? '#ffd97a' : '#6a7684');
    }
    brush.fillStyle = '#bcc6d2';
    roundedRect(x - 96, y - 118, 192, 34, 10); brush.fill();
    const portal = brush.createLinearGradient(x, y - 84, x, y + 68);
    portal.addColorStop(0, awake ? 'rgba(255,217,122,0.95)' : 'rgba(90,110,140,0.75)');
    portal.addColorStop(1, awake ? 'rgba(255,158,203,0.75)' : 'rgba(50,64,88,0.8)');
    brush.fillStyle = portal;
    roundedRect(x - 48, y - 84, 96, 152, 44); brush.fill();
    if (awake) {
      for (let mote = 0; mote < 14; mote++) {
        disc(x + (cellHash(mote, 3) - 0.5) * 80, y - 70 + ((now * 46 + mote * 37) % 130), 2.6, 'rgba(255,255,240,0.9)');
      }
    }
    signLabel(x, y + 76, `✦ Dawn Gate ${litCount}/5`, 16);
    return;
  }
  if (b.kind === 'ruin') {
    groundShadow(x, y + 82, 140);
    const columns = [[-104, 120], [-52, 168], [0, 92], [52, 150], [104, 108]];
    for (const [offsetX, height] of columns) {
      brush.fillStyle = '#c4bba6';
      roundedRect(x + offsetX - 17, y + 70 - height, 34, height, 5); brush.fill();
      brush.fillStyle = '#a89c84';
      roundedRect(x + offsetX - 22, y + 62 - height, 44, 15, 4); brush.fill();
      brush.strokeStyle = 'rgba(90,80,60,0.4)';
      brush.beginPath();
      brush.moveTo(x + offsetX - 17, y + 70 - height / 2);
      brush.lineTo(x + offsetX + 17, y + 70 - height / 2);
      brush.stroke();
    }
    brush.fillStyle = '#b8ae96';
    roundedRect(x - 128, y - 118, 256, 24, 6); brush.fill();
    oval(x, y + 78, 130, 26, 'rgba(150,140,115,0.8)');
    return;
  }
  if (b.kind === 'lighthouse') {
    groundShadow(x, y + 96, 54);
    for (let band = 0; band < 5; band++) {
      brush.fillStyle = band % 2 ? '#f6f0e6' : '#c94f4f';
      const width = 62 - band * 6;
      brush.fillRect(x - width / 2, y + 92 - (band + 1) * 38, width, 38);
    }
    brush.fillStyle = '#3a3f4a';
    roundedRect(x - 24, y - 128, 48, 34, 6); brush.fill();
    disc(x, y - 111, 13, '#ffd97a');
    brush.beginPath();
    brush.moveTo(x - 30, y - 126); brush.lineTo(x, y - 162); brush.lineTo(x + 30, y - 126);
    brush.closePath(); brush.fill();
    return;
  }
  if (b.kind === 'summit') {
    brush.fillStyle = '#dfe9f2';
    brush.beginPath();
    brush.moveTo(x - 220, y + 160); brush.lineTo(x, y - 190); brush.lineTo(x + 220, y + 160);
    brush.closePath(); brush.fill();
    brush.fillStyle = '#b9cbdd';
    brush.beginPath();
    brush.moveTo(x, y - 190); brush.lineTo(x + 220, y + 160); brush.lineTo(x + 40, y + 160);
    brush.closePath(); brush.fill();
    brush.fillStyle = '#ffffff';
    brush.beginPath();
    brush.moveTo(x - 62, y - 92); brush.lineTo(x, y - 190); brush.lineTo(x + 62, y - 92);
    brush.lineTo(x + 26, y - 112); brush.lineTo(x, y - 84); brush.lineTo(x - 30, y - 116);
    brush.closePath(); brush.fill();
    return;
  }
  if (b.kind === 'dune') {
    oval(x, y, b.w / 2, b.h / 2, 'rgba(232,190,120,0.75)');
    brush.strokeStyle = 'rgba(200,155,90,0.65)';
    brush.lineWidth = 4;
    brush.beginPath();
    brush.moveTo(x - b.w / 3, y + 10);
    brush.quadraticCurveTo(x, y - b.h / 3, x + b.w / 3, y + 16);
    brush.stroke();
  }
}

// A little cloaked figure used for villagers and the hero alike.
function paintFigure(x, y, look) {
  const { coat, hat, facing = 1, stride = 0, scale = 1, name = '', role = '', hurt = false } = look;
  const bob = Math.abs(Math.sin(stride)) * 3;
  const legSwing = Math.sin(stride) * 9;
  groundShadow(x, y + 4, 19 * scale);
  brush.save();
  brush.translate(x, y);
  brush.scale(facing * scale, scale);
  brush.strokeStyle = '#4a3a30';
  brush.lineWidth = 7;
  brush.lineCap = 'round';
  brush.beginPath();
  brush.moveTo(-4, -16 - bob); brush.lineTo(-4 + legSwing, 0);
  brush.moveTo(5, -16 - bob); brush.lineTo(5 - legSwing, 0);
  brush.stroke();
  brush.fillStyle = hurt ? '#ff8a8a' : coat;
  brush.beginPath();
  brush.moveTo(-14, -14 - bob);
  brush.quadraticCurveTo(-16, -46 - bob, 0, -50 - bob);
  brush.quadraticCurveTo(16, -46 - bob, 14, -14 - bob);
  brush.quadraticCurveTo(0, -6 - bob, -14, -14 - bob);
  brush.fill();
  brush.fillStyle = 'rgba(255,255,255,0.22)';
  brush.fillRect(-3, -48 - bob, 6, 34);
  brush.strokeStyle = hurt ? '#ff8a8a' : coat;
  brush.lineWidth = 8;
  brush.beginPath();
  brush.moveTo(10, -42 - bob);
  brush.lineTo(20, -24 - bob + Math.sin(stride) * 4);
  brush.stroke();
  disc(0, -60 - bob, 13, '#f2c49b');
  brush.fillStyle = hat;
  brush.beginPath();
  brush.arc(0, -64 - bob, 14, Math.PI, 0);
  brush.fill();
  brush.fillRect(-17, -66 - bob, 34, 5);
  disc(5, -60 - bob, 2, '#2a2118');
  disc(11, -60 - bob, 2, '#2a2118');
  brush.strokeStyle = 'rgba(120,70,50,0.8)';
  brush.lineWidth = 2;
  brush.beginPath();
  brush.arc(7, -54 - bob, 4, 0.2, 2.4);
  brush.stroke();
  brush.restore();
  if (name) {
    brush.font = '700 14px Georgia, serif';
    brush.textAlign = 'center';
    const label = role ? `${name} · ${role}` : name;
    const w = brush.measureText(label).width + 16;
    brush.fillStyle = 'rgba(24,28,38,0.72)';
    roundedRect(x - w / 2, y - 104 * scale, w, 21, 10);
    brush.fill();
    brush.fillStyle = '#fff3d6';
    brush.fillText(label, x, y - 104 * scale + 15);
  }
}

function paintSteed(x, y, facing, gallop, ridden) {
  const bob = Math.abs(Math.sin(gallop)) * (ridden ? 5 : 2);
  groundShadow(x, y + 8, 44);
  brush.save();
  brush.translate(x, y - bob);
  brush.scale(facing, 1);
  brush.strokeStyle = '#5e4028';
  brush.lineWidth = 8;
  brush.lineCap = 'round';
  const legSwing = Math.sin(gallop) * 16;
  brush.beginPath();
  brush.moveTo(-26, 2); brush.lineTo(-30 + legSwing, 30);
  brush.moveTo(-16, 4); brush.lineTo(-12 - legSwing, 30);
  brush.moveTo(24, 2); brush.lineTo(28 - legSwing, 30);
  brush.moveTo(33, 0); brush.lineTo(38 + legSwing, 30);
  brush.stroke();
  oval(0, -12, 46, 24, '#8a5a36');
  oval(-4, -18, 38, 18, '#9c6a42');
  brush.save();
  brush.translate(38, -26);
  brush.rotate(0.55);
  oval(0, 0, 26, 13, '#8a5a36');
  brush.restore();
  oval(58, -42, 19, 11, '#9c6a42');
  brush.fillStyle = '#6e4526';
  brush.beginPath();
  brush.moveTo(44, -52); brush.lineTo(50, -70); brush.lineTo(56, -50);
  brush.closePath(); brush.fill();
  brush.strokeStyle = '#4a2f1c';
  brush.lineWidth = 9;
  brush.beginPath();
  brush.moveTo(30, -48);
  brush.quadraticCurveTo(14, -34, 16, -8);
  brush.stroke();
  brush.beginPath();
  brush.moveTo(-44, -22);
  brush.quadraticCurveTo(-62, -6, -56, 22);
  brush.stroke();
  disc(64, -45, 2.6, '#1c140e');
  disc(74, -38, 2.2, '#5e4028');
  brush.fillStyle = '#b5523c';
  roundedRect(-20, -38, 42, 18, 6);
  brush.fill();
  brush.fillStyle = '#e8b64c';
  brush.fillRect(-20, -24, 42, 5);
  brush.restore();
}

function paintHero(now) {
  const x = sx(hero.x);
  const y = sy(hero.y);
  const hurtFlash = hero.hurtTimer > 0.55;
  if (hero.riding) {
    paintSteed(x, y + 16, hero.facing, steed.gallop, true);
    paintFigure(x, y - 34, { coat: '#2f7a6e', hat: '#e8b64c', facing: hero.facing, stride: 0, hurt: hurtFlash });
  } else if (hero.swimming) {
    oval(x, y + 4, 30, 12, 'rgba(220,245,255,0.55)');
    paintFigure(x, y + 16, { coat: '#2f7a6e', hat: '#e8b64c', facing: hero.facing, stride: hero.stride, hurt: hurtFlash });
    oval(x, y + 8, 34, 13, 'rgba(99,184,226,0.55)');
  } else {
    const moving = Math.hypot(hero.vx, hero.vy) > 24;
    paintFigure(x, y, {
      coat: '#2f7a6e', hat: '#e8b64c', facing: hero.facing,
      stride: moving ? hero.stride : now * 1.4, hurt: hurtFlash,
    });
  }
  // The blade rests at the hip and sweeps a bright arc while swinging.
  const shoulderY = hero.riding ? y - 74 : y - 42;
  brush.save();
  brush.translate(x + hero.facing * 16, shoulderY);
  if (hero.swingTimer > 0) {
    const progress = 1 - hero.swingTimer / 0.32;
    const bladeAngle = hero.aim - 1.5 + progress * 3;
    brush.strokeStyle = 'rgba(255,255,255,0.75)';
    brush.lineWidth = 10;
    brush.lineCap = 'round';
    brush.beginPath();
    brush.arc(-hero.facing * 16, 0, 74, hero.aim - 1.5, bladeAngle);
    brush.stroke();
    brush.rotate(bladeAngle);
  } else {
    brush.rotate(hero.facing > 0 ? 0.7 : Math.PI - 0.7);
  }
  brush.fillStyle = '#dfe7ee';
  brush.beginPath();
  brush.moveTo(10, -3); brush.lineTo(52, 0); brush.lineTo(10, 4);
  brush.closePath(); brush.fill();
  brush.fillStyle = '#8a6a42';
  brush.fillRect(-8, -3, 18, 6);
  disc(-10, 0, 4, '#e8b64c');
  brush.restore();
  // The keeper's own lantern, always lit.
  disc(x - hero.facing * 20, shoulderY + 16, 5 + Math.sin(now * 6) * 0.8, '#ffd97a');
}

function paintFoe(foe, now) {
  const x = sx(foe.x);
  const y = sy(foe.y);
  const flash = foe.flinch > 0;
  groundShadow(x, y + 4, 24);
  if (foe.kind === 'slime') {
    const squash = 1 + Math.sin(now * 7 + foe.homeX) * 0.14;
    brush.fillStyle = flash ? '#ffffff' : foe.colour;
    brush.beginPath();
    brush.ellipse(x, y - 14, 27 * squash, 22 / squash, 0, 0, TAU);
    brush.fill();
    oval(x - 9, y - 26, 10, 6, 'rgba(255,255,255,0.45)');
    disc(x - 8, y - 16, 3.4, '#17301f');
    disc(x + 8, y - 16, 3.4, '#17301f');
    brush.strokeStyle = '#17301f';
    brush.lineWidth = 2.4;
    brush.beginPath();
    brush.arc(x, y - 9, 6, 0.3, 2.8);
    brush.stroke();
  } else if (foe.kind === 'wolf') {
    const facing = foe.vx < 0 ? -1 : 1;
    const runCycle = Math.sin(now * 13 + foe.homeY) * 10;
    brush.save();
    brush.translate(x, y);
    brush.scale(facing, 1);
    brush.strokeStyle = flash ? '#fff' : '#5d6577';
    brush.lineWidth = 7;
    brush.lineCap = 'round';
    brush.beginPath();
    brush.moveTo(-18, -8); brush.lineTo(-22 + runCycle, 8);
    brush.moveTo(18, -8); brush.lineTo(22 - runCycle, 8);
    brush.stroke();
    oval(0, -20, 34, 17, flash ? '#ffffff' : foe.colour);
    oval(34, -32, 17, 11, flash ? '#ffffff' : '#8a93a6');
    brush.fillStyle = flash ? '#fff' : '#5d6577';
    brush.beginPath();
    brush.moveTo(24, -40); brush.lineTo(28, -54); brush.lineTo(34, -40);
    brush.closePath(); brush.fill();
    brush.beginPath();
    brush.moveTo(-32, -28);
    brush.quadraticCurveTo(-52, -20, -48, -2);
    brush.lineTo(-34, -14);
    brush.closePath(); brush.fill();
    disc(40, -34, 2.6, '#c94f4f');
    oval(50, -28, 6, 4, '#3a3f4a');
    brush.restore();
  } else if (foe.kind === 'skeleton') {
    const bone = flash ? '#ffffff' : foe.colour;
    const legSwing = Math.sin(now * 8 + foe.homeX) * 8;
    brush.strokeStyle = bone;
    brush.lineWidth = 6;
    brush.lineCap = 'round';
    brush.beginPath();
    brush.moveTo(x - 4, y - 24); brush.lineTo(x - 6 + legSwing, y);
    brush.moveTo(x + 5, y - 24); brush.lineTo(x + 7 - legSwing, y);
    brush.moveTo(x, y - 58); brush.lineTo(x, y - 24);
    brush.stroke();
    for (let rib = 0; rib < 3; rib++) {
      brush.beginPath();
      brush.arc(x, y - 52 + rib * 9, 13, 0.25, Math.PI - 0.25);
      brush.stroke();
    }
    brush.beginPath();
    brush.moveTo(x + 8, y - 52); brush.lineTo(x + 26, y - 34);
    brush.stroke();
    disc(x, y - 72, 15, bone);
    disc(x - 6, y - 74, 4, '#221d18');
    disc(x + 6, y - 74, 4, '#221d18');
    disc(x - 6, y - 74, 1.8, '#8ad8ff');
    disc(x + 6, y - 74, 1.8, '#8ad8ff');
    brush.fillStyle = '#221d18';
    for (let tooth = -1; tooth <= 1; tooth++) brush.fillRect(x + tooth * 6 - 1.6, y - 62, 3.2, 6);
    brush.strokeStyle = '#c8ccd4';
    brush.lineWidth = 4;
    brush.beginPath();
    brush.moveTo(x + 26, y - 34); brush.lineTo(x + 48, y - 52);
    brush.stroke();
  } else { // scorpion
    const facing = foe.vx < 0 ? -1 : 1;
    brush.save();
    brush.translate(x, y);
    brush.scale(facing, 1);
    brush.strokeStyle = flash ? '#fff' : '#a86a2c';
    brush.lineWidth = 5;
    brush.lineCap = 'round';
    for (let leg = 0; leg < 3; leg++) {
      brush.beginPath();
      brush.moveTo(-8 + leg * 10, -8);
      brush.lineTo(-16 + leg * 12, 6);
      brush.stroke();
    }
    oval(0, -16, 30, 15, flash ? '#ffffff' : foe.colour);
    disc(34, -18, 11, flash ? '#fff' : '#d99a44');
    disc(-34, -14, 9, flash ? '#fff' : '#d99a44');
    brush.strokeStyle = flash ? '#fff' : '#a86a2c';
    brush.lineWidth = 8;
    brush.beginPath();
    brush.moveTo(-26, -22);
    brush.quadraticCurveTo(-48, -52, -22, -64);
    brush.stroke();
    brush.fillStyle = '#7a4a20';
    brush.beginPath();
    brush.moveTo(-22, -64); brush.lineTo(-12, -78); brush.lineTo(-8, -60);
    brush.closePath(); brush.fill();
    disc(6, -20, 2.6, '#2a1a0c');
    brush.restore();
  }
  if (foe.health < foe.maxHealth) {
    brush.fillStyle = 'rgba(20,20,26,0.65)';
    roundedRect(x - 24, y - 96, 48, 7, 3);
    brush.fill();
    brush.fillStyle = '#ff7a6b';
    roundedRect(x - 23, y - 95, 46 * (foe.health / foe.maxHealth), 5, 2);
    brush.fill();
  }
}

function paintWildlife(critter, now) {
  const x = sx(critter.x);
  const y = sy(critter.y);
  if (critter.kind === 'bird') {
    const flap = Math.sin(now * 16 + critter.x) * 8;
    brush.strokeStyle = '#3a4a5e';
    brush.lineWidth = 3.4;
    brush.lineCap = 'round';
    brush.beginPath();
    brush.moveTo(x - 15, y - flap);
    brush.quadraticCurveTo(x, y + 4, x, y);
    brush.quadraticCurveTo(x, y + 4, x + 15, y - flap);
    brush.stroke();
    return;
  }
  groundShadow(x, y + 3, 15);
  const coat = critter.kind === 'deer' ? '#b58552' : critter.kind === 'fox' ? '#d97a3c' : '#e8e2d6';
  const isRabbit = critter.kind === 'rabbit';
  oval(x, y - 12, isRabbit ? 14 : 22, isRabbit ? 10 : 13, coat);
  disc(x + 16, y - 20, 9, coat);
  if (isRabbit) {
    oval(x + 13, y - 36, 4, 12, coat);
    oval(x + 20, y - 36, 4, 12, coat);
  }
  if (critter.kind === 'deer') {
    brush.strokeStyle = '#7a5a38';
    brush.lineWidth = 3;
    brush.beginPath();
    brush.moveTo(x + 14, y - 28); brush.lineTo(x + 8, y - 44);
    brush.moveTo(x + 20, y - 28); brush.lineTo(x + 28, y - 42);
    brush.stroke();
  }
  disc(x + 19, y - 21, 1.8, '#241a12');
}

function paintBeaconTower(tower, now) {
  const x = sx(tower.x);
  const y = sy(tower.y);
  groundShadow(x, y + 10, 52);
  brush.fillStyle = '#8d99a8';
  brush.beginPath();
  brush.moveTo(x - 40, y + 12); brush.lineTo(x - 22, y - 96);
  brush.lineTo(x + 22, y - 96); brush.lineTo(x + 40, y + 12);
  brush.closePath(); brush.fill();
  brush.fillStyle = '#aeb8c4';
  brush.beginPath();
  brush.moveTo(x - 22, y - 96); brush.lineTo(x + 22, y - 96);
  brush.lineTo(x + 30, y + 12); brush.lineTo(x, y + 12);
  brush.closePath(); brush.fill();
  brush.strokeStyle = 'rgba(70,84,100,0.5)';
  brush.lineWidth = 3;
  for (const seamY of [-64, -32, 0]) {
    brush.beginPath();
    brush.moveTo(x - 34, y + seamY);
    brush.lineTo(x + 34, y + seamY);
    brush.stroke();
  }
  brush.fillStyle = '#5e4630';
  roundedRect(x - 30, y - 122, 60, 30, 7);
  brush.fill();
  if (tower.lit) {
    // A pillar of light so a lit beacon can be spotted across the vale.
    const beam = brush.createLinearGradient(x, y - 470, x, y - 120);
    beam.addColorStop(0, 'rgba(255,217,122,0)');
    beam.addColorStop(1, 'rgba(255,190,90,0.30)');
    brush.fillStyle = beam;
    brush.beginPath();
    brush.moveTo(x - 13, y - 122);
    brush.lineTo(x - 34, y - 470);
    brush.lineTo(x + 34, y - 470);
    brush.lineTo(x + 13, y - 122);
    brush.closePath();
    brush.fill();
    const flamePulse = 1 + Math.sin(now * 9 + tower.x) * 0.14;
    const halo = brush.createRadialGradient(x, y - 132, 4, x, y - 132, 120);
    halo.addColorStop(0, 'rgba(255,217,122,0.75)');
    halo.addColorStop(1, 'rgba(255,217,122,0)');
    disc(x, y - 132, 120, halo);
    brush.fillStyle = '#ff9e3c';
    brush.beginPath();
    brush.moveTo(x - 17, y - 118);
    brush.quadraticCurveTo(x - 20, y - 156 * flamePulse, x, y - 178 * flamePulse);
    brush.quadraticCurveTo(x + 20, y - 156 * flamePulse, x + 17, y - 118);
    brush.closePath(); brush.fill();
    brush.fillStyle = '#ffd97a';
    brush.beginPath();
    brush.moveTo(x - 9, y - 118);
    brush.quadraticCurveTo(x - 9, y - 142 * flamePulse, x, y - 156 * flamePulse);
    brush.quadraticCurveTo(x + 9, y - 142 * flamePulse, x + 9, y - 118);
    brush.closePath(); brush.fill();
    if (dice() < 0.25) {
      sparks.push({
        x: tower.x + between(-12, 12), y: tower.y - 150,
        vx: between(-16, 16), vy: between(-90, -50),
        age: 0, life: between(0.7, 1.4), colour: '#ffb340', radius: between(2, 4), dusty: false,
      });
    }
  } else {
    oval(x, y - 116, 20, 8, '#4a4238');
    disc(x, y - 140 + Math.sin(now * 2.4 + tower.x) * 4, 6, 'rgba(255,217,122,0.55)');
  }
  brush.font = '700 14px Georgia, serif';
  brush.textAlign = 'center';
  const label = `${tower.lit ? '✦' : '◇'} ${tower.label}`;
  const w = brush.measureText(label).width + 18;
  brush.fillStyle = 'rgba(24,28,38,0.72)';
  roundedRect(x - w / 2, y + 20, w, 22, 11);
  brush.fill();
  brush.fillStyle = tower.lit ? '#ffd97a' : '#d8e2ee';
  brush.fillText(label, x, y + 35);
}

function paintShard(shard, now) {
  const x = sx(shard.x);
  const y = sy(shard.y) - 26 + Math.sin(now * 2.6 + shard.phase) * 7;
  const halo = brush.createRadialGradient(x, y, 2, x, y, 56);
  halo.addColorStop(0, 'rgba(255,217,122,0.8)');
  halo.addColorStop(1, 'rgba(255,217,122,0)');
  disc(x, y, 56, halo);
  brush.save();
  brush.translate(x, y);
  brush.rotate(Math.sin(now * 1.8 + shard.phase) * 0.24);
  brush.fillStyle = '#ffd97a';
  brush.beginPath();
  brush.moveTo(0, -26); brush.lineTo(15, 0); brush.lineTo(0, 26); brush.lineTo(-15, 0);
  brush.closePath(); brush.fill();
  brush.fillStyle = '#fff3c8';
  brush.beginPath();
  brush.moveTo(0, -26); brush.lineTo(15, 0); brush.lineTo(0, 4);
  brush.closePath(); brush.fill();
  brush.strokeStyle = '#c98a2c';
  brush.lineWidth = 2;
  brush.beginPath();
  brush.moveTo(0, -26); brush.lineTo(15, 0); brush.lineTo(0, 26); brush.lineTo(-15, 0);
  brush.closePath(); brush.stroke();
  brush.restore();
  brush.strokeStyle = 'rgba(255,243,200,0.8)';
  brush.lineWidth = 2.4;
  for (let sparkle = 0; sparkle < 4; sparkle++) {
    const angle = now * 1.6 + sparkle * 1.57 + shard.phase;
    const px = x + Math.cos(angle) * 34;
    const py = y + Math.sin(angle) * 16;
    brush.beginPath();
    brush.moveTo(px - 5, py); brush.lineTo(px + 5, py);
    brush.moveTo(px, py - 5); brush.lineTo(px, py + 5);
    brush.stroke();
  }
}

// Day/night dimming, lantern glows, weather, and the vignette.
function nightDepth() {
  const t = run.clock; // 0.25 dawn, 0.5 noon, 0.78 dusk
  if (t > 0.3 && t < 0.72) return 0;
  if (t >= 0.72 && t < 0.82) return ((t - 0.72) / 0.1) * 0.52;
  if (t >= 0.82 || t < 0.18) return 0.52;
  return ((0.3 - t) / 0.12) * 0.52;
}
function paintAtmosphere(now) {
  const depth = nightDepth();
  // Golden-hour wash at dawn and dusk, before the night dimming takes over.
  const dawnGlow = Math.max(0, 1 - Math.abs(run.clock - 0.27) / 0.07);
  const duskGlow = Math.max(0, 1 - Math.abs(run.clock - 0.75) / 0.07);
  const golden = Math.max(dawnGlow, duskGlow);
  if (golden > 0.02) {
    const wash = brush.createLinearGradient(0, 0, 0, view.h);
    wash.addColorStop(0, `rgba(255,150,80,${0.16 * golden})`);
    wash.addColorStop(1, `rgba(255,110,90,${0.07 * golden})`);
    brush.fillStyle = wash;
    brush.fillRect(0, 0, view.w, view.h);
  }
  if (depth > 0.01) {
    brush.fillStyle = `rgba(16,22,52,${depth})`;
    brush.fillRect(0, 0, view.w, view.h);
    // Warm glows punch through the dark: lamps, beacons, the hero's lantern.
    brush.save();
    brush.globalCompositeOperation = 'lighter';
    const glowAt = (x, y, radius, alpha) => {
      if (!inView(x, y, radius)) return;
      const gradient = brush.createRadialGradient(sx(x), sy(y), 2, sx(x), sy(y), radius);
      gradient.addColorStop(0, `rgba(255,190,90,${alpha})`);
      gradient.addColorStop(1, 'rgba(255,190,90,0)');
      disc(sx(x), sy(y), radius, gradient);
    };
    const strength = depth / 0.52;
    for (const item of flora) if (item.kind === 'lamp') glowAt(item.x, item.y - 65, 105, 0.34 * strength);
    for (const tower of beaconTowers) if (tower.lit) glowAt(tower.x, tower.y - 135, 300, 0.4 * strength);
    glowAt(hero.x, hero.y - 30, 190, 0.36 * strength);
    glowAt(950, 2650, 330, 0.22 * strength);
    brush.restore();
    if (depth > 0.3) {
      for (let star = 0; star < 90; star++) {
        const x = cellHash(star, 41) * view.w;
        const y = cellHash(star, 43) * view.h * 0.7;
        disc(x, y, cellHash(star, 47) * 1.7 + 0.5, `rgba(255,255,240,${0.5 + Math.sin(now * 3 + star) * 0.3})`);
      }
      disc(view.w - 130, 92, 30, '#f4ecd8');
      disc(view.w - 142, 84, 26, 'rgba(16,22,52,0.55)');
    }
  }
  if (run.sky === 'rain') {
    brush.strokeStyle = 'rgba(190,220,255,0.55)';
    brush.lineWidth = 2;
    brush.beginPath();
    for (let drop = 0; drop < 130; drop++) {
      const x = ((cellHash(drop, Math.floor(now * 2)) * (view.w + 200) + now * 260) % (view.w + 200)) - 100;
      const y = (cellHash(drop, 9) * view.h + now * 780) % view.h;
      brush.moveTo(x, y);
      brush.lineTo(x - 7, y + 24);
    }
    brush.stroke();
    // Rain rings where drops land.
    brush.strokeStyle = 'rgba(210,235,255,0.4)';
    brush.lineWidth = 1.6;
    for (let ring = 0; ring < 26; ring++) {
      const x = cellHash(ring, 31) * view.w;
      const y = cellHash(ring, 37) * view.h;
      const grow = ((now * 1.4 + cellHash(ring, 39)) % 1) * 13 + 3;
      brush.beginPath();
      brush.ellipse(x, y, grow, grow * 0.36, 0, 0, TAU);
      brush.stroke();
    }
    brush.fillStyle = 'rgba(70,90,120,0.16)';
    brush.fillRect(0, 0, view.w, view.h);
  } else if (run.sky === 'mist') {
    for (let bank = 0; bank < 12; bank++) {
      const x = ((cellHash(bank, 5) * (view.w + 600) + now * 26) % (view.w + 600)) - 300;
      const y = cellHash(bank, 6) * view.h;
      oval(x, y, 260, 44, 'rgba(235,242,248,0.16)');
    }
  } else if (run.sky === 'fireflies' || depth > 0.25) {
    for (let fly = 0; fly < 42; fly++) {
      const x = (cellHash(fly, 21) * view.w + Math.sin(now * 0.7 + fly * 2.4) * 46 + view.w) % view.w;
      const y = (cellHash(fly, 23) * view.h + Math.cos(now * 0.9 + fly * 1.7) * 34 + view.h) % view.h;
      disc(x, y, 2.4 + Math.sin(now * 4 + fly) * 1.1, 'rgba(255,240,160,0.85)');
    }
  }
  const vignette = brush.createRadialGradient(
    view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.42,
    view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.78,
  );
  vignette.addColorStop(0, 'rgba(10,16,26,0)');
  vignette.addColorStop(1, 'rgba(10,16,26,0.30)');
  brush.fillStyle = vignette;
  brush.fillRect(0, 0, view.w, view.h);
  if (hero.hurtTimer > 0.55) {
    brush.fillStyle = `rgba(200,40,40,${(hero.hurtTimer - 0.55) * 0.5})`;
    brush.fillRect(0, 0, view.w, view.h);
  }
}

// =========================== 7. interface ==================================

function hudPanel(x, y, w, h, alpha = 0.78) {
  brush.fillStyle = `rgba(18,24,36,${alpha})`;
  roundedRect(x, y, w, h, 14);
  brush.fill();
  brush.strokeStyle = 'rgba(255,217,122,0.45)';
  brush.lineWidth = 1.6;
  roundedRect(x, y, w, h, 14);
  brush.stroke();
}
function wrapWords(text, x, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '';
  let cursorY = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (brush.measureText(trial).width > maxWidth && line) {
      brush.fillText(line, x, cursorY);
      line = word;
      cursorY += lineHeight;
    } else {
      line = trial;
    }
  }
  brush.fillText(line, x, cursorY);
}

// Shared cartography for minimap and atlas: biome washes, roads, river,
// lake, then markers. `project` maps world units to the map's pixels.
function paintMapBase(x, y, w, h, scale) {
  const ground = brush.createLinearGradient(x, y, x + w, y + h);
  ground.addColorStop(0, '#79b657');
  ground.addColorStop(1, '#5d9c4a');
  brush.fillStyle = ground;
  brush.fillRect(x, y, w, h);
  oval(x + 750 * scale, y + 850 * scale, 980 * scale, 760 * scale, 'rgba(46,102,58,0.6)');
  oval(x + 4400 * scale, y + 750 * scale, 1050 * scale, 820 * scale, '#eef4fa');
  oval(x + 4400 * scale, y + 3050 * scale, 1080 * scale, 800 * scale, '#eec98a');
  oval(x + 1500 * scale, y + 3500 * scale, 1700 * scale, 520 * scale, 'rgba(240,220,170,0.9)');
  brush.strokeStyle = '#d9bd8a';
  brush.lineWidth = Math.max(3, scale * 90);
  brush.lineJoin = 'round';
  brush.lineCap = 'round';
  for (const route of LANTERN_ROUTES) {
    brush.beginPath();
    route.forEach(([px, py], i) => (i ? brush.lineTo(x + px * scale, y + py * scale) : brush.moveTo(x + px * scale, y + py * scale)));
    brush.stroke();
  }
  brush.strokeStyle = '#4aa3d8';
  brush.lineWidth = Math.max(4, scale * 110);
  brush.beginPath();
  RIVER_POINTS.forEach(([px, py], i) => (i ? brush.lineTo(x + px * scale, y + py * scale) : brush.moveTo(x + px * scale, y + py * scale)));
  brush.stroke();
  oval(x + LAKE_ELLIPSE.x * scale, y + LAKE_ELLIPSE.y * scale, LAKE_ELLIPSE.rx * scale, LAKE_ELLIPSE.ry * scale, '#4aa3d8');
}

function paintMinimap(now) {
  const w = 218;
  const h = 160;
  const x = view.w - w - 18;
  const y = 18;
  const scale = Math.min(w / VALE.width, h / VALE.height);
  hudPanel(x - 6, y - 6, w + 12, h + 56, 0.72);
  brush.save();
  roundedRect(x, y, w, h, 10);
  brush.clip();
  paintMapBase(x, y, w, h, scale);
  const goal = currentGoal();
  if (goal.target) {
    brush.strokeStyle = 'rgba(255,217,122,0.95)';
    brush.lineWidth = 2.4;
    brush.setLineDash([5, 4]);
    brush.beginPath();
    brush.moveTo(x + hero.x * scale, y + hero.y * scale);
    brush.lineTo(x + goal.target.x * scale, y + goal.target.y * scale);
    brush.stroke();
    brush.setLineDash([]);
  }
  brush.textAlign = 'center';
  for (const mark of LANDMARKS) {
    if (!run.discovered.has(mark.key)) continue;
    brush.font = '12px Georgia';
    brush.fillStyle = '#fff3d6';
    brush.fillText(mark.glyph, x + mark.x * scale, y + mark.y * scale + 4);
  }
  for (const tower of beaconTowers) disc(x + tower.x * scale, y + tower.y * scale, 4.4, tower.lit ? '#ffd97a' : '#8d99a8');
  for (const shard of shardPickups) if (!shard.taken) disc(x + shard.x * scale, y + shard.y * scale, 2.6, '#ffe9a8');
  if (goal.target) {
    brush.strokeStyle = '#ffd97a';
    brush.lineWidth = 2.4;
    brush.beginPath();
    brush.arc(x + goal.target.x * scale, y + goal.target.y * scale, 6 + Math.sin(now * 4.2) * 2, 0, TAU);
    brush.stroke();
  }
  disc(x + hero.x * scale, y + hero.y * scale, 5.4, '#ffffff');
  disc(x + hero.x * scale, y + hero.y * scale, 3.6, '#2f7a6e');
  brush.restore();
  // North arrow over the map's top-right corner.
  brush.fillStyle = '#ffe9c8';
  brush.beginPath();
  brush.moveTo(x + w - 8, y + 6);
  brush.lineTo(x + w - 14, y + 22);
  brush.lineTo(x + w - 2, y + 22);
  brush.closePath();
  brush.fill();
  brush.font = '700 12px Georgia, serif';
  brush.textAlign = 'center';
  brush.fillText('N', x + w - 8, y + 36);
  brush.font = '700 13px Georgia, serif';
  brush.fillStyle = '#ffe9c8';
  brush.fillText('EMBERFALL VALE · M — MAP', x + w / 2, y + h + 19);
  // Legend so the minimap's dots explain themselves at a glance.
  brush.font = '600 12px Georgia, serif';
  brush.fillStyle = '#d8e2ee';
  brush.fillText('◆ shard   ✦ beacon   ⌂ landmark   - - route', x + w / 2, y + h + 38);
}

function paintAtlas(now) {
  brush.fillStyle = 'rgba(10,16,26,0.82)';
  brush.fillRect(0, 0, view.w, view.h);
  const mapW = Math.min(view.w - 90, (view.h - 130) * (VALE.width / VALE.height));
  const mapH = mapW * (VALE.height / VALE.width);
  const x = (view.w - mapW) / 2;
  const y = (view.h - mapH) / 2 + 18;
  const scale = mapW / VALE.width;
  hudPanel(x - 14, y - 52, mapW + 28, mapH + 86, 0.92);
  brush.font = '700 27px Georgia, serif';
  brush.textAlign = 'center';
  brush.fillStyle = '#ffe9c8';
  brush.fillText('✦  Map of Emberfall Vale  ✦', view.w / 2, y - 18);
  brush.save();
  roundedRect(x, y, mapW, mapH, 12);
  brush.clip();
  paintMapBase(x, y, mapW, mapH, scale);
  const goal = currentGoal();
  if (goal.target) {
    brush.strokeStyle = '#ffcf5e';
    brush.lineWidth = 4;
    brush.setLineDash([11, 8]);
    brush.lineDashOffset = -now * 34;
    brush.beginPath();
    brush.moveTo(x + hero.x * scale, y + hero.y * scale);
    brush.quadraticCurveTo(
      x + ((hero.x + goal.target.x) / 2) * scale,
      y + (Math.min(hero.y, goal.target.y) - 260) * scale,
      x + goal.target.x * scale, y + goal.target.y * scale,
    );
    brush.stroke();
    brush.setLineDash([]);
  }
  brush.textAlign = 'center';
  for (const tower of beaconTowers) {
    disc(x + tower.x * scale, y + tower.y * scale, 8, tower.lit ? '#ffd97a' : '#77828f');
    brush.font = '13px Georgia';
    brush.fillStyle = '#2a2118';
    brush.fillText(tower.lit ? '✦' : '◇', x + tower.x * scale, y + tower.y * scale + 4.5);
  }
  for (const shard of shardPickups) {
    if (shard.taken) continue;
    brush.save();
    brush.translate(x + shard.x * scale, y + shard.y * scale);
    brush.rotate(0.78);
    brush.fillStyle = '#ffd97a';
    brush.fillRect(-4.4, -4.4, 8.8, 8.8);
    brush.restore();
  }
  for (const mark of LANDMARKS) {
    const known = run.discovered.has(mark.key);
    disc(x + mark.x * scale, y + mark.y * scale, 11, known ? 'rgba(24,28,38,0.88)' : 'rgba(24,28,38,0.4)');
    brush.font = '14px Georgia';
    brush.fillStyle = '#ffe9c8';
    brush.fillText(known ? mark.glyph : '?', x + mark.x * scale, y + mark.y * scale + 5);
    if (known) {
      brush.font = '700 15px Georgia, serif';
      const labelW = brush.measureText(mark.label).width + 14;
      brush.fillStyle = 'rgba(24,28,38,0.78)';
      roundedRect(x + mark.x * scale - labelW / 2, y + mark.y * scale + 14, labelW, 21, 10);
      brush.fill();
      brush.fillStyle = '#fff3d6';
      brush.fillText(mark.label, x + mark.x * scale, y + mark.y * scale + 29);
    }
  }
  if (goal.target) {
    brush.strokeStyle = '#ffcf5e';
    brush.lineWidth = 3.4;
    brush.beginPath();
    brush.arc(x + goal.target.x * scale, y + goal.target.y * scale, 13 + Math.sin(now * 5) * 4, 0, TAU);
    brush.stroke();
  }
  disc(x + hero.x * scale, y + hero.y * scale, 9, '#ffffff');
  disc(x + hero.x * scale, y + hero.y * scale, 6, '#2f7a6e');
  brush.font = '700 13px Georgia';
  brush.fillStyle = '#17301f';
  brush.fillText('YOU', x + hero.x * scale, y + hero.y * scale - 15);
  brush.restore();
  // Legend card and scale bar inside the atlas frame.
  const legendX = x + 14;
  const legendY = y + 14;
  hudPanel(legendX, legendY, 224, 92, 0.85);
  brush.textAlign = 'left';
  brush.font = '700 13px Georgia, serif';
  brush.fillStyle = '#ffd97a';
  brush.fillText('LEGEND', legendX + 14, legendY + 22);
  brush.font = '600 13.5px Georgia, serif';
  brush.fillStyle = '#fff6e0';
  const legendRows = [
    '✦ / ◇  beacon lit / dark',
    '◆  lantern shard',
    '⌂ ♣ ≈ ♜ ▲ ☀ ⚓  landmarks',
    '- -  golden quest route',
  ];
  legendRows.forEach((row, i) => brush.fillText(row, legendX + 14, legendY + 42 + i * 15));
  const scaleBarW = 1000 * scale; // 1000 world units = 100 metres
  const barX = x + mapW - scaleBarW - 18;
  const barY = y + mapH - 22;
  brush.fillStyle = 'rgba(24,28,38,0.78)';
  roundedRect(barX - 8, barY - 20, scaleBarW + 16, 30, 8);
  brush.fill();
  brush.fillStyle = '#ffe9c8';
  brush.fillRect(barX, barY, scaleBarW / 2, 5);
  brush.fillStyle = '#8a6a42';
  brush.fillRect(barX + scaleBarW / 2, barY, scaleBarW / 2, 5);
  brush.font = '700 11px Georgia, serif';
  brush.textAlign = 'center';
  brush.fillStyle = '#ffe9c8';
  brush.fillText('0        50 m        100 m', barX + scaleBarW / 2, barY - 6);
  brush.font = '600 15px Georgia, serif';
  brush.fillStyle = '#d8e2ee';
  const goalLine = goal.target
    ? `${goal.headline}   ·   ${goal.targetName} ${metresTo(goal.target)} m   ·   M / ESC — close`
    : `${goal.headline}   ·   M / ESC — close`;
  brush.fillText(goalLine, view.w / 2, y + mapH + 26);
}

// Compass strip: cardinal points slide with the hero's facing, the gold
// diamond marks the objective's bearing, dots mark discovered landmarks.
function paintCompass(now) {
  const stripW = Math.min(460, view.w - 620);
  if (stripW < 220) return;
  const x = view.w / 2 - stripW / 2;
  const y = 86;
  hudPanel(x, y, stripW, 32, 0.66);
  brush.save();
  roundedRect(x + 4, y + 3, stripW - 8, 26, 10);
  brush.clip();
  const bearingOffset = (angle) => {
    let diff = ((angle - hero.aim + Math.PI * 3) % TAU) - Math.PI;
    return (diff / (Math.PI / 2)) * (stripW / 2);
  };
  const cardinals = [
    ['N', -Math.PI / 2], ['NE', -Math.PI / 4], ['E', 0], ['SE', Math.PI / 4],
    ['S', Math.PI / 2], ['SW', (3 * Math.PI) / 4], ['W', Math.PI], ['NW', (-3 * Math.PI) / 4],
  ];
  brush.textAlign = 'center';
  for (const [label, angle] of cardinals) {
    const offset = bearingOffset(angle);
    if (Math.abs(offset) > stripW / 2 - 12) continue;
    const major = label.length === 1;
    brush.font = major ? '700 16px Georgia, serif' : '600 12px Georgia, serif';
    brush.fillStyle = label === 'N' ? '#ff9e8a' : major ? '#fff6e0' : 'rgba(216,226,238,0.75)';
    brush.fillText(label, view.w / 2 + offset, y + 22);
    brush.fillRect(view.w / 2 + offset - 1, y + 25, 2, 5);
  }
  for (const mark of LANDMARKS) {
    if (!run.discovered.has(mark.key)) continue;
    const angle = Math.atan2(mark.y - hero.y, mark.x - hero.x);
    const offset = bearingOffset(angle);
    if (Math.abs(offset) > stripW / 2 - 10) continue;
    disc(view.w / 2 + offset, y + 9, 3, 'rgba(255,243,214,0.85)');
  }
  const goal = currentGoal();
  if (goal.target) {
    const angle = Math.atan2(goal.target.y - hero.y, goal.target.x - hero.x);
    const offset = clampNum(bearingOffset(angle), -stripW / 2 + 14, stripW / 2 - 14);
    const pulse = 6 + Math.sin(now * 5) * 1.4;
    brush.save();
    brush.translate(view.w / 2 + offset, y + 16);
    brush.rotate(Math.PI / 4);
    brush.fillStyle = '#ffd97a';
    brush.fillRect(-pulse / 1.4, -pulse / 1.4, pulse * 1.42, pulse * 1.42);
    brush.restore();
  }
  brush.restore();
  // Centre caret: the way the hero faces.
  brush.fillStyle = '#ffd97a';
  brush.beginPath();
  brush.moveTo(view.w / 2 - 6, y - 2);
  brush.lineTo(view.w / 2 + 6, y - 2);
  brush.lineTo(view.w / 2, y + 6);
  brush.closePath();
  brush.fill();
}

// Quest tracker: the whole Lantern Road as a checklist, with the live
// distance to the objective and the landmark discovery count.
function paintQuestTracker() {
  const x = 18;
  const y = 134;
  const w = 254;
  const rows = questChecklist();
  const goal = currentGoal();
  hudPanel(x, y, w, 44 + rows.length * 24 + 30, 0.72);
  brush.textAlign = 'left';
  brush.font = '700 13px Georgia, serif';
  brush.fillStyle = '#ffd97a';
  brush.fillText('✦ THE LANTERN ROAD', x + 16, y + 24);
  brush.font = '600 13px Georgia, serif';
  brush.fillStyle = '#bcd2e8';
  brush.textAlign = 'right';
  brush.fillText(`⌂ ${run.discovered.size}/${LANDMARKS.length}`, x + w - 14, y + 24);
  rows.forEach((row, i) => {
    const rowY = y + 50 + i * 24;
    const glyph = row.state === 'done' ? '✓' : row.state === 'active' ? '▸' : '·';
    brush.textAlign = 'left';
    brush.font = '700 15px Georgia, serif';
    brush.fillStyle = row.state === 'done' ? '#8ad8a8' : row.state === 'active' ? '#ffd97a' : 'rgba(216,226,238,0.55)';
    brush.fillText(glyph, x + 16, rowY);
    brush.font = row.state === 'active' ? '700 15px Georgia, serif' : '600 15px Georgia, serif';
    brush.fillStyle = row.state === 'todo' ? 'rgba(216,226,238,0.6)' : '#fff6e0';
    brush.fillText(row.label, x + 38, rowY);
  });
  brush.font = 'italic 600 13.5px Georgia, serif';
  brush.fillStyle = '#ffe9a8';
  const footer = goal.target
    ? `→ ${goal.targetName} · ${metresTo(goal.target)} m`
    : 'Every road is yours to wander.';
  brush.fillText(footer, x + 16, y + 44 + rows.length * 24 + 16);
}

// When the objective is off-screen, an arrow at the screen edge points
// the way with its distance; on-screen it stays out of the picture.
function paintObjectiveArrow(now) {
  const goal = currentGoal();
  if (!goal.target || run.mapOpen) return;
  const targetX = sx(goal.target.x);
  const targetY = sy(goal.target.y);
  if (targetX > 70 && targetX < view.w - 70 && targetY > 70 && targetY < view.h - 70) return;
  const angle = Math.atan2(targetY - view.h / 2, targetX - view.w / 2);
  let edgeX = clampNum(view.w / 2 + Math.cos(angle) * (view.w / 2 - 64), 64, view.w - 64);
  const edgeY = clampNum(view.h / 2 + Math.sin(angle) * (view.h / 2 - 64), 150, view.h - 120);
  if (edgeX < 300 && edgeY < 360) edgeX = 300; // keep clear of the quest tracker
  const bob = Math.sin(now * 4) * 4;
  brush.save();
  brush.translate(edgeX + Math.cos(angle) * bob, edgeY + Math.sin(angle) * bob);
  brush.rotate(angle);
  brush.fillStyle = 'rgba(18,24,36,0.82)';
  brush.beginPath();
  brush.arc(0, 0, 24, 0, TAU);
  brush.fill();
  brush.strokeStyle = 'rgba(255,217,122,0.8)';
  brush.lineWidth = 2;
  brush.stroke();
  brush.fillStyle = '#ffd97a';
  brush.beginPath();
  brush.moveTo(14, 0);
  brush.lineTo(-6, -9);
  brush.lineTo(-2, 0);
  brush.lineTo(-6, 9);
  brush.closePath();
  brush.fill();
  brush.restore();
  brush.font = '700 13px Georgia, serif';
  brush.textAlign = 'center';
  brush.fillStyle = '#ffe9c8';
  brush.shadowColor = 'rgba(0,0,0,0.8)';
  brush.shadowBlur = 5;
  brush.fillText(`${metresTo(goal.target)} m`, edgeX, edgeY + 42);
  brush.shadowBlur = 0;
}

function paintCentreOverlay(title, lines) {
  brush.fillStyle = 'rgba(10,16,26,0.62)';
  brush.fillRect(0, 0, view.w, view.h);
  brush.textAlign = 'center';
  brush.font = '700 52px Georgia, serif';
  brush.fillStyle = '#fff3d6';
  brush.shadowColor = 'rgba(0,0,0,0.8)';
  brush.shadowBlur = 14;
  brush.fillText(title, view.w / 2, view.h * 0.36);
  brush.shadowBlur = 0;
  brush.font = 'italic 600 20px Georgia, serif';
  brush.fillStyle = '#ffe9a8';
  lines.forEach((line, i) => brush.fillText(line, view.w / 2, view.h * 0.36 + 48 + i * 30));
}

function paintPauseMenu() {
  brush.fillStyle = 'rgba(10,16,26,0.66)';
  brush.fillRect(0, 0, view.w, view.h);
  const w = Math.min(560, view.w - 80);
  const x = view.w / 2 - w / 2;
  const y = view.h / 2 - 218;
  hudPanel(x, y, w, 436, 0.94);
  brush.textAlign = 'center';
  brush.font = '700 40px Georgia, serif';
  brush.fillStyle = '#fff3d6';
  brush.fillText('✦ Paused ✦', view.w / 2, y + 58);
  brush.font = 'italic 600 16px Georgia, serif';
  brush.fillStyle = '#ffe9a8';
  brush.fillText('The vale holds its breath by lantern-light.', view.w / 2, y + 86);
  const goal = currentGoal();
  brush.font = '700 17px Georgia, serif';
  brush.fillStyle = '#ffd97a';
  brush.fillText(goal.headline, view.w / 2, y + 122);
  const rows = questChecklist();
  brush.font = '600 15.5px Georgia, serif';
  rows.forEach((row, i) => {
    const glyph = row.state === 'done' ? '✓' : row.state === 'active' ? '▸' : '·';
    brush.fillStyle = row.state === 'done' ? '#8ad8a8' : row.state === 'active' ? '#fff6e0' : 'rgba(216,226,238,0.6)';
    brush.fillText(`${glyph}  ${row.label}`, view.w / 2, y + 152 + i * 24);
  });
  const statsY = y + 152 + rows.length * 24 + 14;
  brush.font = '600 15px Georgia, serif';
  brush.fillStyle = '#d8e2ee';
  brush.fillText(
    `Level ${hero.level} · ◆ ${hero.shards} shards · ● ${hero.coins} coins · ⚔ ${run.foesFelled} foes felled · ⌂ ${run.discovered.size}/${LANDMARKS.length} landmarks`,
    view.w / 2, statsY,
  );
  brush.font = '700 16px Georgia, serif';
  brush.fillStyle = '#fff6e0';
  brush.fillText('P / ESC — resume      H — help      R — restart', view.w / 2, statsY + 42);
  brush.font = '600 14px Georgia, serif';
  brush.fillStyle = '#bcd2e8';
  brush.fillText(run.muted ? 'Sound is off — N to unmute' : 'Sound is on — N to mute', view.w / 2, statsY + 68);
}

function paintHelpPanel() {
  brush.fillStyle = 'rgba(10,16,26,0.66)';
  brush.fillRect(0, 0, view.w, view.h);
  const w = Math.min(620, view.w - 80);
  const x = view.w / 2 - w / 2;
  const y = view.h / 2 - 238;
  hudPanel(x, y, w, 476, 0.94);
  brush.textAlign = 'center';
  brush.font = '700 36px Georgia, serif';
  brush.fillStyle = '#fff3d6';
  brush.fillText('How to walk the Lantern Road', view.w / 2, y + 54);
  const controls = [
    ['WASD / arrows', 'move — the compass strip shows your facing'],
    ['SHIFT', 'sprint on foot, gallop on Bramble'],
    ['SPACE / mouse click', 'swing your sword toward the aim'],
    ['E / ENTER', 'talk, light beacons, wake the Dawn Gate'],
    ['F', 'whistle for Bramble, mount, dismount'],
    ['M / TAB', 'world map with the golden quest route'],
    ['P / ESC', 'pause menu      H — this help      N — sound'],
  ];
  controls.forEach(([keys, what], i) => {
    const rowY = y + 102 + i * 34;
    brush.textAlign = 'right';
    brush.font = '700 16px Georgia, serif';
    brush.fillStyle = '#ffd97a';
    brush.fillText(keys, view.w / 2 - 18, rowY);
    brush.textAlign = 'left';
    brush.font = '600 15.5px Georgia, serif';
    brush.fillStyle = '#fff6e0';
    brush.fillText(what, view.w / 2 + 18, rowY);
  });
  brush.textAlign = 'center';
  brush.font = 'italic 600 16px Georgia, serif';
  brush.fillStyle = '#ffe9a8';
  const tips = [
    'Follow the golden dashes, the compass diamond, or the edge arrow.',
    'Foes hunt wider at night — road lanterns are your friends.',
    'Swim the river, or take a bridge. Bramble prefers dry hooves.',
  ];
  tips.forEach((tip, i) => brush.fillText(tip, view.w / 2, y + 102 + controls.length * 34 + 26 + i * 26));
}

function paintHud(now) {
  // Top-left: title, level, hearts, stamina.
  hudPanel(18, 18, 318, 104);
  brush.textAlign = 'left';
  brush.font = '700 19px Georgia, serif';
  brush.fillStyle = '#ffe9c8';
  brush.fillText('✦ Emberfall Vale', 36, 46);
  brush.font = '600 14px Georgia, serif';
  brush.fillStyle = '#bcd2e8';
  brush.fillText(`Lanternkeeper · Level ${hero.level}`, 36, 68);
  for (let heart = 0; heart < hero.maxHealth / 2; heart++) {
    const hx = 40 + heart * 26;
    const filled = hero.health >= (heart + 1) * 2;
    const half = hero.health === heart * 2 + 1;
    brush.font = '21px Georgia';
    brush.fillStyle = filled || half ? '#ff7a8a' : 'rgba(255,255,255,0.25)';
    brush.fillText('♥', hx - 8, 99);
    if (half) {
      brush.fillStyle = 'rgba(255,255,255,0.35)';
      brush.fillText('♥', hx + 1, 99);
    }
  }
  brush.fillStyle = 'rgba(255,255,255,0.18)';
  roundedRect(196, 84, 118, 11, 5);
  brush.fill();
  brush.fillStyle = '#8ad8a8';
  roundedRect(196, 84, 118 * (hero.stamina / 100), 11, 5);
  brush.fill();
  brush.font = '600 12px Georgia';
  brush.fillStyle = '#d8e2ee';
  brush.fillText('stamina', 196, 80);

  // Top-centre: the current objective, with the compass strip beneath it.
  const goal = currentGoal();
  brush.font = '700 19px Georgia, serif';
  const objectiveW = Math.min(view.w - 560, brush.measureText(goal.headline).width + 130);
  if (objectiveW > 240) {
    hudPanel(view.w / 2 - objectiveW / 2, 18, objectiveW, 58);
    brush.textAlign = 'center';
    brush.fillStyle = '#ffd97a';
    brush.font = '700 13px Georgia';
    brush.fillText('✦  QUEST — THE LANTERN ROAD  ✦', view.w / 2, 40);
    brush.fillStyle = '#fff6e0';
    brush.font = '700 18px Georgia, serif';
    brush.fillText(goal.headline, view.w / 2, 64);
  }
  paintCompass(now);
  paintQuestTracker();
  paintObjectiveArrow(now);

  // Bottom-left inventory chips.
  const litCount = beaconTowers.filter((tower) => tower.lit).length;
  const chips = [
    `◆ Shards ${hero.shards}`,
    `✦ Beacons ${litCount}/5`,
    `● Coins ${hero.coins}`,
    `⚔ Foes felled ${run.foesFelled}`,
  ];
  let chipX = 18;
  brush.font = '700 15px Georgia, serif';
  for (const chip of chips) {
    const chipW = brush.measureText(chip).width + 30;
    hudPanel(chipX, view.h - 58, chipW, 40, 0.72);
    brush.fillStyle = '#ffe9c8';
    brush.textAlign = 'center';
    brush.fillText(chip, chipX + chipW / 2, view.h - 32);
    chipX += chipW + 10;
  }
  // Clock and sky, bottom-right.
  const hours = Math.floor(run.clock * 24);
  const minutes = Math.floor((run.clock * 24 - hours) * 60);
  const clockText = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const skyLabel = run.sky === 'rain' ? '☂ rain'
    : run.sky === 'mist' ? '≈ mist'
    : run.sky === 'fireflies' ? '✧ fireflies'
    : nightDepth() > 0.3 ? '☾ night' : '☀ clear';
  hudPanel(view.w - 196, view.h - 58, 178, 40, 0.72);
  brush.textAlign = 'center';
  brush.font = '700 15px Georgia, serif';
  brush.fillStyle = '#ffe9c8';
  brush.fillText(`${clockText} · ${skyLabel}`, view.w - 107, view.h - 32);
  // Controls footer.
  brush.font = '600 14.5px Georgia, serif';
  brush.fillStyle = 'rgba(240,246,255,0.92)';
  brush.shadowColor = 'rgba(0,0,0,0.75)';
  brush.shadowBlur = 5;
  brush.fillText('WASD move · SHIFT sprint · SPACE / click sword · E talk & light · F horse · M map · H help · P pause · N sound', view.w / 2, view.h - 72);
  brush.shadowBlur = 0;

  // Context prompt, toast, and place banners.
  const prompt = !run.dialogue && !run.mapOpen ? findPrompt() : null;
  if (prompt) {
    brush.font = '700 17px Georgia, serif';
    const promptW = brush.measureText(prompt.label).width + 40;
    hudPanel(view.w / 2 - promptW / 2, view.h - 138, promptW, 42, 0.85);
    brush.textAlign = 'center';
    brush.fillStyle = '#fff6e0';
    brush.fillText(prompt.label, view.w / 2, view.h - 111);
  }
  if (run.toastTimer > 0 && run.toast) {
    brush.font = '700 17px Georgia, serif';
    const toastW = Math.min(view.w - 80, brush.measureText(run.toast).width + 48);
    hudPanel(view.w / 2 - toastW / 2, 128, toastW, 44, 0.86);
    brush.textAlign = 'center';
    brush.fillStyle = '#fff6e0';
    brush.fillText(run.toast, view.w / 2, 156);
  }
  if (run.bannerTimer > 0) {
    brush.save();
    brush.globalAlpha = clampNum(run.bannerTimer, 0, 1);
    brush.textAlign = 'center';
    brush.font = '700 46px Georgia, serif';
    brush.shadowColor = 'rgba(0,0,0,0.8)';
    brush.shadowBlur = 12;
    brush.fillStyle = '#fff3d6';
    brush.fillText(run.banner, view.w / 2, view.h * 0.27);
    brush.font = 'italic 600 19px Georgia, serif';
    brush.fillStyle = '#ffe9a8';
    brush.fillText(run.bannerSub, view.w / 2, view.h * 0.27 + 36);
    brush.restore();
  }
  // Dialogue card with the speaker's portrait.
  if (run.dialogue) {
    const dialogue = run.dialogue;
    const w = Math.min(760, view.w - 80);
    const x = view.w / 2 - w / 2;
    const y = view.h - 236;
    hudPanel(x, y, w, 128, 0.92);
    paintFigure(x + 58, y + 104, {
      coat: dialogue.who.coat, hat: dialogue.who.hat, facing: 1, stride: now * 1.4, scale: 0.92,
    });
    brush.textAlign = 'left';
    brush.font = '700 20px Georgia, serif';
    brush.fillStyle = '#ffd97a';
    brush.fillText(`${dialogue.who.name} · ${dialogue.who.role}`, x + 112, y + 38);
    brush.font = 'italic 600 19px Georgia, serif';
    brush.fillStyle = '#fff6e0';
    wrapWords(`“${dialogue.pages[dialogue.page]}”`, x + 112, y + 70, w - 140, 25);
    brush.font = '700 14px Georgia';
    brush.fillStyle = '#bcd2e8';
    brush.textAlign = 'right';
    const isLast = dialogue.page >= dialogue.pages.length - 1;
    brush.fillText(isLast ? 'E — farewell ▸' : 'E — continue ▸', x + w - 22, y + 112);
    brush.textAlign = 'left';
    brush.fillStyle = 'rgba(188,210,232,0.8)';
    brush.fillText(`${dialogue.page + 1} / ${dialogue.pages.length}`, x + 112, y + 112);
  }
  if (run.paused) paintPauseMenu();
  if (run.helpOpen) paintHelpPanel();
  if (run.won && !run.paused && !run.helpOpen) {
    const seconds = Math.round((performance.now() - run.startedAt) / 1000);
    paintCentreOverlay('✦ The Dawn Gate Wakes ✦', [
      'Every beacon burns and the Lantern Road shines end to end.',
      `Level ${hero.level} · ${run.foesFelled} foes felled · ${hero.coins} coins · ${Math.floor(seconds / 60)}m ${seconds % 60}s`,
      'Keep roaming the vale, or press R to play again.',
    ]);
  }
}

// ======================= scene assembly and loop ===========================

function paintScene(now) {
  brush.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  cameraWindow.x = camera.x - view.w / 2 + (screenShake ? between(-screenShake, screenShake) : 0);
  cameraWindow.y = camera.y - view.h / 2 + (screenShake ? between(-screenShake, screenShake) : 0);
  paintGround(now);
  // Golden dashes on the ground toward the objective.
  const goal = currentGoal();
  if (goal.target && !run.mapOpen) {
    brush.strokeStyle = 'rgba(255,207,94,0.55)';
    brush.lineWidth = 5;
    brush.setLineDash([16, 14]);
    brush.lineDashOffset = -now * 60;
    brush.lineCap = 'round';
    brush.beginPath();
    brush.moveTo(sx(hero.x), sy(hero.y + 10));
    brush.quadraticCurveTo(
      sx((hero.x + goal.target.x) / 2),
      sy(Math.min(hero.y, goal.target.y) - 120),
      sx(goal.target.x), sy(goal.target.y),
    );
    brush.stroke();
    brush.setLineDash([]);
  }
  // Depth-sorted world: everything standing on the ground, back to front.
  const layers = [];
  for (const item of flora) {
    if (inView(item.x, item.y, 220)) layers.push({ depth: item.y, paint: () => paintFlora(item, now) });
  }
  for (const structure of structures) {
    if (inView(structure.x, structure.y, 460)) {
      layers.push({ depth: structure.y + (structure.h || 0) / 2, paint: () => paintStructure(structure, now) });
    }
  }
  for (const tower of beaconTowers) {
    if (inView(tower.x, tower.y, 560)) layers.push({ depth: tower.y + 12, paint: () => paintBeaconTower(tower, now) });
  }
  for (const shard of shardPickups) {
    if (!shard.taken && inView(shard.x, shard.y, 160)) {
      layers.push({ depth: shard.y, paint: () => paintShard(shard, now) });
    }
  }
  for (const drop of lootDrops) {
    if (!inView(drop.x, drop.y, 80)) continue;
    layers.push({
      depth: drop.y,
      paint: () => {
        const bobY = sy(drop.y) - 8 + Math.sin(now * 5 + drop.x) * 3;
        if (drop.kind === 'coin') {
          disc(sx(drop.x), bobY, 8, '#ffd97a');
          disc(sx(drop.x), bobY, 5.4, '#ffb340');
          brush.font = '700 9px Georgia';
          brush.textAlign = 'center';
          brush.fillStyle = '#7a4a20';
          brush.fillText('¢', sx(drop.x), bobY + 3.4);
        } else {
          brush.font = '22px Georgia';
          brush.textAlign = 'center';
          brush.fillStyle = '#ff7a8a';
          brush.fillText('♥', sx(drop.x), bobY + 7);
        }
      },
    });
  }
  for (const villager of villagers) {
    if (!inView(villager.x, villager.y, 200)) continue;
    layers.push({
      depth: villager.y,
      paint: () => {
        paintFigure(sx(villager.x), sy(villager.y), {
          coat: villager.coat, hat: villager.hat, facing: villager.facing,
          stride: now * 1.6 + villager.homeX, name: villager.name, role: villager.role,
        });
        if (villager.name === 'Elder Mira' && run.quest === 0) {
          const bobY = sy(villager.y) - 138 + Math.sin(now * 4) * 6;
          disc(sx(villager.x), bobY, 15, '#ffd97a');
          brush.font = '700 20px Georgia';
          brush.textAlign = 'center';
          brush.fillStyle = '#5e4028';
          brush.fillText('!', sx(villager.x), bobY + 7);
        }
      },
    });
  }
  for (const foe of foes) {
    if (!foe.down && inView(foe.x, foe.y, 200)) layers.push({ depth: foe.y, paint: () => paintFoe(foe, now) });
  }
  for (const critter of wildlife) {
    if (inView(critter.x, critter.y, 120)) layers.push({ depth: critter.y, paint: () => paintWildlife(critter, now) });
  }
  if (!hero.riding && inView(steed.x, steed.y, 200)) {
    layers.push({
      depth: steed.y,
      paint: () => {
        paintSteed(sx(steed.x), sy(steed.y), steed.facing, steed.gallop, false);
        brush.font = '700 13px Georgia';
        brush.textAlign = 'center';
        brush.fillStyle = 'rgba(24,28,38,0.72)';
        roundedRect(sx(steed.x) - 52, sy(steed.y) - 108, 104, 20, 10);
        brush.fill();
        brush.fillStyle = '#fff3d6';
        brush.fillText('Bramble · F to ride', sx(steed.x), sy(steed.y) - 94);
      },
    });
  }
  layers.push({ depth: hero.y + 2, paint: () => paintHero(now) });
  layers.sort((a, b) => a.depth - b.depth);
  for (const layer of layers) layer.paint();
  for (const spark of sparks) {
    disc(sx(spark.x), sy(spark.y), Math.max(0.4, spark.radius * (1 - spark.age / spark.life)), spark.colour);
  }
  brush.font = '700 17px Georgia, serif';
  brush.textAlign = 'center';
  for (const text of risingText) {
    brush.globalAlpha = clampNum(1.6 - text.age, 0, 1);
    brush.fillStyle = text.colour;
    brush.shadowColor = 'rgba(0,0,0,0.7)';
    brush.shadowBlur = 4;
    brush.fillText(text.text, sx(text.x), sy(text.y));
  }
  brush.globalAlpha = 1;
  brush.shadowBlur = 0;
  paintAtmosphere(now);
  if (run.mapOpen) paintAtlas(now);
  else { paintMinimap(now); paintHud(now); }
}

// Screenshot staging (?shot=…): real gameplay states arranged for the entry
// screenshots — village start, atlas mid-quest, a lit beacon at dusk, and
// the Dawn Gate finale with all five beacons burning.
function stagePhotoScene(scene) {
  if (scene === 'village') {
    run.clock = 0.36;
    run.bannerTimer = 6;
  } else if (scene === 'map') {
    run.quest = 2;
    hero.shards = 3;
    hero.level = 4;
    hero.coins = 23;
    run.foesFelled = 11;
    shardPickups.slice(0, 9).forEach((shard) => { shard.taken = true; });
    beaconTowers[0].lit = true;
    beaconTowers[1].lit = true;
    LANDMARKS.forEach((mark) => run.discovered.add(mark.key));
    hero.x = 2650;
    hero.y = 2050;
    steed.x = 2580;
    steed.y = 2120;
    run.mapOpen = true;
    run.bannerTimer = 0;
  } else if (scene === 'beacon') {
    run.quest = 2;
    hero.shards = 2;
    hero.level = 5;
    hero.coins = 31;
    run.foesFelled = 17;
    shardPickups.slice(0, 8).forEach((shard) => { shard.taken = true; });
    beaconTowers[1].lit = true;
    beaconTowers[4].lit = true;
    hero.x = 2090;
    hero.y = 2410;
    steed.x = 1990;
    steed.y = 2500;
    hero.facing = -1;
    hero.aim = Math.PI;
    run.clock = 0.76;
    run.sky = 'fireflies';
    run.banner = 'Lake Miren Beacon';
    run.bannerSub = 'Two of five beacons burn — the vale is waking';
    run.bannerTimer = 6;
    LANDMARKS.forEach((mark) => run.discovered.add(mark.key));
  } else if (scene === 'gate') {
    run.quest = 3;
    hero.level = 7;
    hero.coins = 58;
    run.foesFelled = 29;
    hero.shards = 1;
    shardPickups.forEach((shard) => { shard.taken = true; });
    beaconTowers.forEach((tower) => { tower.lit = true; });
    hero.x = 2650;
    hero.y = 960;
    steed.x = 2540;
    steed.y = 1010;
    hero.aim = -Math.PI / 2;
    run.clock = 0.8;
    run.sky = 'fireflies';
    run.bannerTimer = 0;
    announce('All five beacons burn — wake the Dawn Gate (E)');
    LANDMARKS.forEach((mark) => run.discovered.add(mark.key));
  }
}
stagePhotoScene(photoScene);
camera.x = hero.x;
camera.y = hero.y;
liveRegion.textContent = 'Emberfall Vale loaded. Talk to Elder Mira by the fountain.';

let previousFrame = performance.now();
function frameLoop(now) {
  const dt = clampNum((now - previousFrame) / 1000, 0, 0.05);
  previousFrame = now;
  if (!run.paused && !run.helpOpen && !run.mapOpen) simulate(dt);
  else if (run.bannerTimer > 0) run.bannerTimer -= dt;
  paintScene(now / 1000);
  requestAnimationFrame(frameLoop);
}
requestAnimationFrame(frameLoop);

// Read-only state hook for headless verification of the shipped game.
window.__emberfall = { player: hero, game: run, BEACONS: beaconTowers, shards: shardPickups, objective: currentGoal };
