// Emberfall Vale — The Lantern Road
// A complete top-down open-world adventure in one canvas: a 5200x3800 vale with five
// regions (Emberfall Village, Pinewood, Lake Miren, Frostpeak, the Sunscar Desert and
// Castle Dawnspire), roads and a river with bridges, named NPCs with a quest chain,
// collectible lantern shards, five beacons to light, a horse to ride, sword combat
// against slimes/wolves/skeletons, a minimap plus a full world map with a quest route,
// a day/night cycle with weather, and a win state at the Dawn Gate.
// Every pixel is drawn in code and every sound is synthesised with WebAudio:
// no libraries, no image or audio assets, no network requests.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

let VW = 1280, VH = 800, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = Math.round(VW * DPR); canvas.height = Math.round(VH * DPR);
}
window.addEventListener('resize', resize); resize();

// ---------- deterministic random helpers ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rng = mulberry(20261224);
const rand = (lo, hi) => lo + rng() * (hi - lo);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;
function hash2(x, y) { let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }

// ---------- world layout ----------
const WORLD = { w: 5200, h: 3800 };
const PLACES = [
  { id: 'village', name: 'Emberfall Village', x: 950, y: 2650, icon: '⌂' },
  { id: 'pinewood', name: 'Pinewood', x: 750, y: 850, icon: '♣' },
  { id: 'lake', name: 'Lake Miren', x: 2650, y: 2450, icon: '≈' },
  { id: 'castle', name: 'Castle Dawnspire', x: 2650, y: 650, icon: '♜' },
  { id: 'frost', name: 'Frostpeak', x: 4400, y: 750, icon: '▲' },
  { id: 'desert', name: 'Sunscar Desert', x: 4400, y: 3050, icon: '☀' },
  { id: 'harbor', name: 'Lantern Harbor', x: 1500, y: 3350, icon: '⚓' },
  { id: 'ruins', name: 'Old Ember Ruins', x: 3550, y: 1700, icon: '✦' },
];
const place = (id) => PLACES.find((p) => p.id === id);

// Roads: polylines joining every landmark, so the whole vale can be crossed on foot or horseback.
const ROADS = [
  [[950, 2650], [1500, 2500], [2050, 2450], [2650, 2450], [3300, 2650], [3950, 2900], [4400, 3050]],
  [[950, 2650], [900, 1950], [820, 1300], [750, 850], [1400, 700], [2050, 650], [2650, 650]],
  [[2650, 650], [3300, 650], [3950, 700], [4400, 750]],
  [[2650, 650], [2650, 1400], [2650, 2450]],
  [[950, 2650], [1200, 3050], [1500, 3350], [2300, 3350], [3300, 3250], [4400, 3050]],
  [[2650, 2450], [3100, 2050], [3550, 1700], [4000, 1200], [4400, 750]],
  [[3550, 1700], [3550, 2400], [3950, 2900]],
];
// River Miren winds from Frostpeak down through the lake to the harbor.
const RIVER = [[4400, 500], [3900, 900], [3400, 1250], [3000, 1700], [2750, 2150], [2650, 2450], [2350, 2900], [1900, 3200], [1500, 3350], [1100, 3650]];
const LAKE = { x: 2650, y: 2450, rx: 520, ry: 330 };

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
function distToPath(px, py, path) {
  let m = 1e9;
  for (let i = 0; i < path.length - 1; i++) m = Math.min(m, distToSeg(px, py, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]));
  return m;
}
const roadDist = (x, y) => Math.min(...ROADS.map((r) => distToPath(x, y, r)));
const riverDist = (x, y) => distToPath(x, y, RIVER);
function inLake(x, y) { const dx = (x - LAKE.x) / LAKE.rx, dy = (y - LAKE.y) / LAKE.ry; return dx * dx + dy * dy < 1; }
function biomeAt(x, y) {
  if (inLake(x, y) || riverDist(x, y) < 46) return 'water';
  if (x > 3850 && y < 1350) return 'snow';
  if (x > 3750 && y > 2350) return 'desert';
  if (x < 1500 && y < 1500) return 'pine';
  if (y > 3100) return 'shore';
  return 'meadow';
}

// ---------- scatter: trees, rocks, flowers, lamps, fences ----------
const solids = [];   // {x,y,r} collision circles
const decor = [];    // drawn, sorted by y with entities
function scatter(kind, count, test) {
  let placed = 0, guard = 0;
  while (placed < count && guard++ < count * 40) {
    const x = rand(90, WORLD.w - 90), y = rand(90, WORLD.h - 90);
    if (roadDist(x, y) < 78 || riverDist(x, y) < 85 || inLake(x, y)) continue;
    if (PLACES.some((p) => Math.hypot(x - p.x, y - p.y) < 210)) continue;
    const b = biomeAt(x, y);
    if (!test(b, x, y)) continue;
    const o = { kind, x, y, s: rand(0.8, 1.35), seed: rng() * 1000, hue: rng() };
    decor.push(o);
    if (kind === 'pine' || kind === 'oak' || kind === 'palm' || kind === 'rock' || kind === 'cactus') solids.push({ x, y: y + 6, r: kind === 'rock' ? 26 * o.s : 16 * o.s });
    placed++;
  }
}
scatter('pine', 340, (b) => b === 'pine' || b === 'snow' || (b === 'meadow' && rng() < 0.25));
scatter('oak', 260, (b) => b === 'meadow' || b === 'shore');
scatter('palm', 70, (b) => b === 'desert' || b === 'shore');
scatter('cactus', 90, (b) => b === 'desert');
scatter('rock', 150, () => true);
scatter('flower', 420, (b) => b === 'meadow' || b === 'pine');
scatter('grass', 700, (b) => b !== 'desert' && b !== 'snow');
scatter('mushroom', 90, (b) => b === 'pine');
scatter('shell', 60, (b) => b === 'shore' || b === 'desert');
// Lantern posts line every road — the Lantern Road itself.
for (const road of ROADS) {
  for (let i = 0; i < road.length - 1; i++) {
    const [ax, ay] = road[i], [bx, by] = road[i + 1];
    const len = Math.hypot(bx - ax, by - ay), steps = Math.floor(len / 330);
    for (let sIdx = 1; sIdx <= steps; sIdx++) {
      const t = sIdx / (steps + 1), x = lerp(ax, bx, t), y = lerp(ay, by, t);
      const side = (sIdx % 2 ? 1 : -1) * 58, ang = Math.atan2(by - ay, bx - ax) + Math.PI / 2;
      decor.push({ kind: 'lamp', x: x + Math.cos(ang) * side, y: y + Math.sin(ang) * side, s: 1, seed: rng() * 1000, hue: rng() });
    }
  }
}

// ---------- buildings & landmarks ----------
const buildings = [];
function house(x, y, w, h, wall, roof, label) {
  buildings.push({ kind: 'house', x, y, w, h, wall, roof, label });
  solids.push({ x, y, r: Math.max(w, h) * 0.42 });
}
// Emberfall Village around its square and fountain
house(760, 2480, 150, 120, '#f3e2c2', '#b5523c', 'Bakery');
house(1140, 2480, 150, 120, '#e8d8f0', '#6b4a8a', 'Inn');
house(740, 2840, 140, 115, '#d9ecd2', '#4a7a4f', 'Herbalist');
house(1160, 2840, 140, 115, '#f6dfae', '#a86a2c', 'Smithy');
house(950, 2320, 170, 130, '#f9ecd4', '#8a3b34', 'Elder’s Hall');
house(560, 2650, 120, 100, '#e2ecf6', '#3f6186', '');
house(1340, 2650, 120, 100, '#f6e3e3', '#96505e', '');
buildings.push({ kind: 'fountain', x: 950, y: 2650, w: 150, h: 150 });
solids.push({ x: 950, y: 2650, r: 62 });
buildings.push({ kind: 'windmill', x: 1450, y: 2250, w: 130, h: 190 });
solids.push({ x: 1450, y: 2250, r: 48 });
// Market stalls, harbor docks and boats, desert tents, frost cabins
for (let i = 0; i < 5; i++) buildings.push({ kind: 'stall', x: 800 + i * 78, y: 2765, w: 64, h: 54, hue: i / 5 });
for (let i = 0; i < 4; i++) buildings.push({ kind: 'boat', x: 1380 + i * 130, y: 3480 + (i % 2) * 70, w: 96, h: 44, hue: i / 4 });
house(4250, 2900, 130, 105, '#f2ddba', '#c07a3a', 'Oasis Tent');
house(4580, 3180, 130, 105, '#eed9c0', '#a85f36', '');
house(4250, 620, 135, 110, '#eef3f8', '#5a7290', 'Frost Cabin');
house(4580, 880, 135, 110, '#e6eef6', '#47617e', '');
house(2650, 2820, 140, 110, '#dcefe8', '#2f7a6e', 'Fisher’s Hut');
buildings.push({ kind: 'castle', x: 2650, y: 560, w: 430, h: 300 });
solids.push({ x: 2650, y: 560, r: 175 });
buildings.push({ kind: 'gate', x: 2650, y: 820, w: 190, h: 150 });
buildings.push({ kind: 'ruin', x: 3550, y: 1700, w: 260, h: 190 });
solids.push({ x: 3550, y: 1700, r: 90 });
buildings.push({ kind: 'lighthouse', x: 1280, y: 3520, w: 90, h: 210 });
solids.push({ x: 1280, y: 3520, r: 40 });
buildings.push({ kind: 'peak', x: 4620, y: 420, w: 420, h: 330 });
buildings.push({ kind: 'dune', x: 4750, y: 2700, w: 380, h: 200 });
buildings.push({ kind: 'dune', x: 4050, y: 3450, w: 340, h: 180 });

// Bridges where roads cross the river
const BRIDGES = [ { x: 1900, y: 3200, a: 0.5 }, { x: 3400, y: 1250, a: -0.6 }, { x: 1500, y: 3350, a: 0.2 }];

// ---------- beacons & shards (the quest) ----------
const BEACONS = [
  { id: 'pine', name: 'Pinewood Beacon', x: 750, y: 720, lit: false },
  { id: 'lake', name: 'Lake Miren Beacon', x: 2180, y: 2280, lit: false },
  { id: 'frost', name: 'Frostpeak Beacon', x: 4400, y: 620, lit: false },
  { id: 'desert', name: 'Sunscar Beacon', x: 4400, y: 2920, lit: false },
  { id: 'ruins', name: 'Ember Ruins Beacon', x: 3550, y: 1560, lit: false },
];
for (const b of BEACONS) solids.push({ x: b.x, y: b.y, r: 34 });
const SHARD_SPOTS = [
  [820, 1080], [1250, 1750], [1750, 900], [2300, 1550], [3050, 1050], [3700, 800],
  [4150, 1500], [4600, 1900], [3950, 3350], [3200, 3050], [2050, 3000], [1350, 3150],
];
const shards = SHARD_SPOTS.map(([x, y], i) => ({ x, y, id: i, taken: false, bob: rng() * 6.28 }));

// ---------- people of the vale ----------
const NPCS = [
  { name: 'Elder Mira', role: 'Village Elder', x: 950, y: 2560, color: '#8a4a9e', hat: '#5e3370', lines: ['The five beacons have gone dark, and the Dawn Gate sleeps.', 'Gather 6 lantern shards from the wilds — they hum near old stones.', 'Then light every beacon and wake the Gate at Castle Dawnspire.'] },
  { name: 'Bram', role: 'Blacksmith', x: 1120, y: 2760, color: '#b5523c', hat: '#6e3524', lines: ['A sharp sword and a full belly. That is the whole secret.', 'Skeletons haunt the ruins. Swing with SPACE, mind your stamina.'] },
  { name: 'Pippa', role: 'Baker', x: 800, y: 2580, color: '#e08a3c', hat: '#fff3d6', lines: ['Fresh ember buns! Take one, hero — on the house.', 'The road east runs past Lake Miren. Mind the slimes at dusk.'] },
  { name: 'Fenwick', role: 'Fisher', x: 2650, y: 2740, color: '#2f7a6e', hat: '#d9c27a', lines: ['Lake Miren mirrors the sky so well, fish get dizzy.', 'A shard glints on the west shore. I saw it at dawn.'] },
  { name: 'Sylva', role: 'Pinewood Ranger', x: 820, y: 900, color: '#3f7a44', hat: '#2c5530', lines: ['Wolves den north of Pinewood. They respect a swung sword.', 'Press F and your horse Bramble will come at a gallop.'] },
  { name: 'Captain Rook', role: 'Castle Guard', x: 2520, y: 830, color: '#3f6186', hat: '#c8ccd4', lines: ['The Dawn Gate opens only for a vale lit end to end.', 'Five beacons, traveler. Then come back to me.'] },
  { name: 'Zahra', role: 'Desert Trader', x: 4320, y: 3000, color: '#c07a3a', hat: '#f2ddba', lines: ['Sunscar sand remembers every footstep. Yours too, soon.', 'Cactus fruit restores the heart. The desert provides.'] },
  { name: 'Old Tam', role: 'Frostpeak Hermit', x: 4330, y: 700, color: '#7a8aa0', hat: '#eef3f8', lines: ['Cold keeps the mind honest. Tea keeps it warm.', 'The Frostpeak beacon froze first. Light it last, if you like.'] },
  { name: 'Marlo', role: 'Harbor Master', x: 1500, y: 3280, color: '#96505e', hat: '#3a3f4a', lines: ['Lantern Harbor: every boat home by lantern-light.', 'Follow the coast road east and you will reach the Sunscar.'] },
  { name: 'Juniper', role: 'Wandering Bard', x: 2050, y: 2380, color: '#4a9e8a', hat: '#e8b64c', lines: ['I am writing the Ballad of the Lantern Road. Verse one: you.', 'Press M for the map — every bard should know the way.'] },
];
for (const n of NPCS) { n.homeX = n.x; n.homeY = n.y; n.wanderT = rng() * 4; n.dir = 1; n.talked = false; }

// ---------- creatures ----------
const enemies = [];
function spawnEnemy(kind, x, y) {
  const base = { slime: { hp: 3, spd: 62, dmg: 1, xp: 8, color: '#57c785' }, wolf: { hp: 5, spd: 118, dmg: 1, xp: 14, color: '#7a8296' }, skeleton: { hp: 7, spd: 84, dmg: 2, xp: 22, color: '#e8e4d8' }, scorpion: { hp: 5, spd: 96, dmg: 1, xp: 16, color: '#c98a3a' } }[kind];
  enemies.push({ kind, x, y, homeX: x, homeY: y, ...base, maxHp: base.hp, vx: 0, vy: 0, hitT: 0, wanderT: rng() * 3, dead: false, respawnT: 0 });
}
for (let i = 0; i < 10; i++) spawnEnemy('slime', rand(1600, 3400), rand(2050, 2900));
for (let i = 0; i < 8; i++) spawnEnemy('wolf', rand(350, 1350), rand(350, 1350));
for (let i = 0; i < 8; i++) spawnEnemy('skeleton', rand(3250, 3900), rand(1400, 2000));
for (let i = 0; i < 7; i++) spawnEnemy('scorpion', rand(3950, 4900), rand(2550, 3500));
for (let i = 0; i < 5; i++) spawnEnemy('wolf', rand(4050, 4850), rand(350, 1150));
const critters = [];
for (let i = 0; i < 26; i++) critters.push({ kind: pick(['rabbit', 'deer', 'fox', 'bird']), x: rand(200, WORLD.w - 200), y: rand(200, WORLD.h - 200), t: rng() * 9, dir: rng() * 6.28 });
const drops = []; // {x,y,kind:'coin'|'heart',t}

// ---------- player & game state ----------
const player = {
  x: 950, y: 2720, vx: 0, vy: 0, dir: 1, face: -Math.PI / 2, walkT: 0,
  hp: 10, maxHp: 10, stamina: 100, xp: 0, level: 1, coins: 0,
  shards: 0, swingT: 0, hurtT: 0, mounted: false, swimming: false,
};
const horse = { x: 1090, y: 2610, dir: 1, gallopT: 0, coming: false };
const game = {
  time: 0.32,            // day fraction: 0.25 dawn, 0.5 noon, 0.75 dusk, 0/1 midnight
  weather: 'clear', weatherT: 50,
  quest: 0,              // 0 talk to Mira, 1 gather shards, 2 light beacons, 3 wake the Gate, 4 won
  dialogue: null, toast: null, toastT: 0, mapOpen: false, paused: false, won: false,
  muted: false, startedAt: performance.now(), kills: 0, discovered: new Set(['village']),
  banner: 'Emberfall Vale', bannerSub: 'Talk to Elder Mira by the fountain — WASD to move, E to talk', bannerT: 6,
};
const particles = [], floaters = [];
function toast(text) { game.toast = text; game.toastT = 4.2; statusEl.textContent = text; }
function floater(x, y, text, color = '#ffe9a8') { floaters.push({ x, y, text, color, t: 0 }); }
function burst(x, y, color, n = 16, spd = 130) {
  for (let i = 0; i < n; i++) { const a = rng() * 6.28, v = rand(spd * 0.3, spd); particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, t: 0, life: rand(0.4, 0.95), color, r: rand(2, 5) }); }
}

// ---------- audio: everything synthesised ----------
let AC = null, musicT = 0, noteIdx = 0;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { AC = null; } } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function tone(freq, dur = 0.16, type = 'sine', vol = 0.12, slide = 0) {
  if (game.muted || !audio()) return;
  const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  pickup: () => { tone(880, 0.12, 'sine', 0.12); setTimeout(() => tone(1318, 0.18, 'sine', 0.1), 70); },
  coin: () => tone(1568, 0.09, 'square', 0.05),
  swing: () => tone(420, 0.11, 'sawtooth', 0.045, -260),
  hit: () => tone(160, 0.13, 'square', 0.09, -70),
  hurt: () => tone(220, 0.2, 'sawtooth', 0.1, -110),
  quest: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.24, 'triangle', 0.12), i * 110)),
  beacon: () => [392, 587, 784, 1175].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'sine', 0.13), i * 140)),
  neigh: () => tone(740, 0.28, 'sawtooth', 0.06, -320),
  splash: () => tone(300, 0.14, 'sine', 0.05, -140),
};
const MELODY = [392, 440, 523, 587, 659, 587, 523, 440, 392, 330, 392, 440, 494, 440, 392, 0];

// ---------- input ----------
const keys = new Set();
let mouse = { x: VW / 2, y: VH / 2, down: false };
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (!keys.has(k)) handlePress(k);
  keys.add(k); audio();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', (e) => { mouse.down = true; audio(); if (!game.mapOpen && !game.dialogue) swing(); });
window.addEventListener('mouseup', () => { mouse.down = false; });
// Touch: left half is a virtual stick, right side buttons are drawn on the HUD.
let touchStick = null;
canvas.addEventListener('touchstart', (e) => { audio(); const t = e.changedTouches[0]; if (t.clientX < VW * 0.5) touchStick = { id: t.identifier, ox: t.clientX, oy: t.clientY, dx: 0, dy: 0 }; else handlePress('e'); }, { passive: true });
canvas.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) if (touchStick && t.identifier === touchStick.id) { touchStick.dx = clamp((t.clientX - touchStick.ox) / 46, -1, 1); touchStick.dy = clamp((t.clientY - touchStick.oy) / 46, -1, 1); } }, { passive: true });
canvas.addEventListener('touchend', (e) => { for (const t of e.changedTouches) if (touchStick && t.identifier === touchStick.id) touchStick = null; }, { passive: true });

function handlePress(k) {
  if (k === 'm' || k === 'tab') { game.mapOpen = !game.mapOpen; return; }
  if (k === 'p' || k === 'escape') { if (game.mapOpen) game.mapOpen = false; else if (game.dialogue) game.dialogue = null; else game.paused = !game.paused; return; }
  if (k === 'n') { game.muted = !game.muted; toast(game.muted ? 'Sound off (N)' : 'Sound on (N)'); return; }
  if (game.paused || game.won) { if (k === 'r') location.reload(); return; }
  if (k === 'e' || k === 'enter') interact();
  if (k === ' ') swing();
  if (k === 'f') toggleHorse();
  if (k === 'r' && game.won) location.reload();
}

// ---------- quest logic ----------
function objective() {
  if (game.quest === 0) return { text: 'Talk to Elder Mira by the fountain', target: NPCS[0] };
  if (game.quest === 1) {
    const left = shards.filter((s) => !s.taken).sort((a, b) => dist(player, a) - dist(player, b))[0];
    return { text: `Gather lantern shards — ${player.shards} / 6`, target: left };
  }
  if (game.quest === 2) {
    const left = BEACONS.filter((b) => !b.lit).sort((a, b) => dist(player, a) - dist(player, b))[0];
    return { text: `Light the five beacons — ${BEACONS.filter((b) => b.lit).length} / 5`, target: left };
  }
  if (game.quest === 3) return { text: 'Wake the Dawn Gate at Castle Dawnspire', target: { x: 2650, y: 820 } };
  return { text: 'The vale is lit. Roam free, Lanternkeeper.', target: null };
}
function gainXp(n) {
  player.xp += n;
  const need = player.level * 60;
  if (player.xp >= need) { player.xp -= need; player.level++; player.maxHp += 2; player.hp = player.maxHp; burst(player.x, player.y - 20, '#ffe9a8', 30, 170); floater(player.x, player.y - 56, `LEVEL ${player.level}!`, '#ffe9a8'); sfx.quest(); }
}
function nearestInteract() {
  let best = null, bestD = 92;
  for (const n of NPCS) { const d = dist(player, n); if (d < bestD) { bestD = d; best = { kind: 'npc', npc: n, label: `E — Talk to ${n.name}` }; } }
  for (const b of BEACONS) { const d = dist(player, b); if (d < 105 && d < bestD + 20) { best = { kind: 'beacon', beacon: b, label: b.lit ? `${b.name} — lit ✦` : `E — Light the ${b.name}` }; bestD = d; } }
  const gateD = Math.hypot(player.x - 2650, player.y - 820);
  if (gateD < 130) best = { kind: 'gate', label: game.quest >= 3 ? 'E — Wake the Dawn Gate' : 'The Dawn Gate sleeps — light all five beacons' };
  return best;
}
function interact() {
  if (game.dialogue) { advanceDialogue(); return; }
  const it = nearestInteract();
  if (!it) return;
  if (it.kind === 'npc') {
    const n = it.npc;
    game.dialogue = { npc: n, page: 0 };
    if (!n.talked) { n.talked = true; gainXp(10); if (n.name === 'Pippa') { player.hp = Math.min(player.maxHp, player.hp + 4); floater(player.x, player.y - 48, '+4 ♥ ember bun', '#ffb3c8'); } }
    if (n.name === 'Elder Mira' && game.quest === 0) { game.quest = 1; sfx.quest(); toast('Quest: gather 6 lantern shards — follow the golden route on your map (M)'); }
    tone(660, 0.1, 'triangle', 0.08);
  } else if (it.kind === 'beacon') {
    const b = it.beacon;
    if (b.lit) { toast(`${b.name} burns bright over the vale.`); return; }
    if (game.quest < 1 || player.shards < 1) { toast('The beacon needs a lantern shard to catch. Find shards in the wilds.'); return; }
    if (game.quest === 1 && player.shards < 6) { toast(`Elder Mira asked for 6 shards first — you carry ${player.shards}.`); return; }
    b.lit = true; player.shards--; sfx.beacon(); burst(b.x, b.y - 90, '#ffd97a', 60, 220);
    gainXp(40);
    const lit = BEACONS.filter((x) => x.lit).length;
    if (game.quest === 1) game.quest = 2;
    if (lit === 5) { game.quest = 3; toast('All five beacons burn! The Dawn Gate stirs at Castle Dawnspire.'); sfx.quest(); }
    else toast(`${b.name} lit — ${lit} / 5 beacons. ${player.shards} shards left.`);
  } else if (it.kind === 'gate') {
    if (game.quest === 3) winGame();
    else toast('The Dawn Gate sleeps. Five lit beacons will wake it.');
  }
}
function advanceDialogue() {
  const d = game.dialogue;
  d.page++;
  if (d.page >= d.npc.lines.length) game.dialogue = null;
  else tone(660, 0.08, 'triangle', 0.07);
}
function winGame() {
  game.quest = 4; game.won = true; sfx.quest();
  for (let i = 0; i < 5; i++) setTimeout(() => burst(2650 + rand(-160, 160), 760 + rand(-120, 40), pick(['#ffd97a', '#ff9ecb', '#8ad8ff', '#a8ffb0']), 50, 260), i * 220);
  toast('The Dawn Gate wakes — Emberfall Vale is lit end to end!');
}
function toggleHorse() {
  if (player.mounted) { player.mounted = false; horse.x = player.x + 34; horse.y = player.y + 10; toast('You dismount. Bramble grazes nearby.'); return; }
  if (dist(player, horse) < 90) { player.mounted = true; sfx.neigh(); toast('Mounted! SHIFT to gallop — cross the whole vale.'); }
  else { horse.coming = true; sfx.neigh(); toast('You whistle — Bramble is coming!'); }
}
function swing() {
  if (player.swingT > 0 || player.stamina < 12) return;
  player.swingT = 0.32; player.stamina -= 12; sfx.swing();
  const reach = 96;
  for (const e of enemies) {
    if (e.dead) continue;
    const d = dist(player, e);
    if (d < reach) {
      const ang = Math.atan2(e.y - player.y, e.x - player.x);
      let diff = Math.abs(((ang - player.face + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (diff < 1.25 || d < 46) damageEnemy(e, 1 + Math.floor(player.level / 3));
    }
  }
}
function damageEnemy(e, dmg) {
  e.hp -= dmg; e.hitT = 0.22; sfx.hit();
  const a = Math.atan2(e.y - player.y, e.x - player.x);
  e.vx += Math.cos(a) * 260; e.vy += Math.sin(a) * 260;
  burst(e.x, e.y - 14, '#ffffff', 8, 120);
  floater(e.x, e.y - 44, `-${dmg}`, '#ffd2d2');
  if (e.hp <= 0) {
    e.dead = true; e.respawnT = 45; game.kills++;
    burst(e.x, e.y - 10, e.color, 26, 170); gainXp(e.xp);
    floater(e.x, e.y - 58, `+${e.xp} XP`, '#b8ffc8');
    const coins = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < coins; i++) drops.push({ x: e.x + rand(-26, 26), y: e.y + rand(-16, 16), kind: 'coin', t: 0 });
    if (rng() < 0.35) drops.push({ x: e.x, y: e.y + 8, kind: 'heart', t: 0 });
  }
}
function hurtPlayer(dmg, fromX, fromY) {
  if (player.hurtT > 0) return;
  player.hp -= dmg; player.hurtT = 0.9; sfx.hurt();
  const a = Math.atan2(player.y - fromY, player.x - fromX);
  player.vx += Math.cos(a) * 300; player.vy += Math.sin(a) * 300;
  burst(player.x, player.y - 20, '#ff8a8a', 12, 140);
  if (player.hp <= 0) {
    player.hp = player.maxHp; player.x = 950; player.y = 2720; player.mounted = false;
    game.banner = 'You wake by the fountain'; game.bannerSub = 'Pippa left an ember bun. The Lantern Road still waits.'; game.bannerT = 4;
    toast('You were carried back to Emberfall Village.');
  }
}

// ---------- simulation ----------
let cam = { x: player.x, y: player.y }, shake = 0;
function collide(o, r) {
  for (const s of solids) {
    const dx = o.x - s.x, dy = o.y - s.y, d = Math.hypot(dx, dy), min = r + s.r;
    if (d > 0.01 && d < min) { o.x = s.x + (dx / d) * min; o.y = s.y + (dy / d) * min; }
  }
  o.x = clamp(o.x, 46, WORLD.w - 46); o.y = clamp(o.y, 46, WORLD.h - 46);
}
function update(dt) {
  game.time = (game.time + dt / 300) % 1; // a full day every five minutes
  game.weatherT -= dt;
  if (game.weatherT <= 0) { game.weather = pick(['clear', 'clear', 'clear', 'rain', 'mist', 'fireflies']); game.weatherT = rand(45, 90); if (game.weather === 'rain') toast('Rain sweeps over the vale…'); }
  if (game.bannerT > 0) game.bannerT -= dt;
  if (game.toastT > 0) game.toastT -= dt;
  if (AC && !game.muted) { musicT -= dt; if (musicT <= 0) { musicT = 0.42; const f = MELODY[noteIdx++ % MELODY.length]; if (f) tone(f, 0.5, 'triangle', 0.028); } }

  // movement: WASD / arrows / touch stick; SHIFT sprints or gallops
  let mx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  let my = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  if (touchStick) { mx += touchStick.dx; my += touchStick.dy; }
  const moving = Math.hypot(mx, my) > 0.12;
  if (moving) { const m = Math.hypot(mx, my); mx /= m; my /= m; player.face = Math.atan2(my, mx); player.dir = mx < -0.1 ? -1 : mx > 0.1 ? 1 : player.dir; }
  else if (!game.mapOpen) { const wx = cam.x + (mouse.x - VW / 2), wy = cam.y + (mouse.y - VH / 2); player.face = Math.atan2(wy - player.y, wx - player.x); }
  const sprint = keys.has('shift') && player.stamina > 1 && moving;
  const biome = biomeAt(player.x, player.y);
  const onBridge = BRIDGES.some((b) => Math.hypot(player.x - b.x, player.y - b.y) < 120);
  player.swimming = biome === 'water' && !onBridge && !player.mounted;
  let speed = player.mounted ? (sprint ? 520 : 350) : sprint ? 330 : 218;
  if (player.swimming) speed = 105;
  if (biome === 'snow') speed *= 0.88;
  if (sprint) player.stamina = Math.max(0, player.stamina - dt * (player.mounted ? 9 : 26));
  else player.stamina = Math.min(100, player.stamina + dt * 20);
  player.vx = lerp(player.vx, moving && !game.dialogue ? mx * speed : 0, 1 - Math.exp(-dt * 9));
  player.vy = lerp(player.vy, moving && !game.dialogue ? my * speed : 0, 1 - Math.exp(-dt * 9));
  player.x += player.vx * dt; player.y += player.vy * dt;
  if (!player.swimming) collide(player, player.mounted ? 24 : 17);
  else { player.x = clamp(player.x, 46, WORLD.w - 46); player.y = clamp(player.y, 46, WORLD.h - 46); if (moving && rng() < dt * 6) { burst(player.x, player.y + 8, '#bfe8ff', 3, 60); if (rng() < 0.3) sfx.splash(); } }
  if (moving) player.walkT += dt * (player.mounted ? 11 : sprint ? 12 : 9);
  if (player.swingT > 0) player.swingT -= dt;
  if (player.hurtT > 0) player.hurtT -= dt;
  if (player.mounted) { horse.x = player.x; horse.y = player.y + 6; horse.dir = player.dir; horse.gallopT = player.walkT; }
  else if (horse.coming) {
    const d = dist(horse, player);
    if (d < 70) { horse.coming = false; player.mounted = true; toast('Bramble arrives — mounted! SHIFT to gallop.'); }
    else { const a = Math.atan2(player.y - horse.y, player.x - horse.x); horse.x += Math.cos(a) * 430 * dt; horse.y += Math.sin(a) * 430 * dt; horse.dir = Math.cos(a) < 0 ? -1 : 1; horse.gallopT += dt * 11; }
  }

  // shards
  for (const s of shards) {
    if (s.taken) continue;
    if (dist(player, s) < 52) {
      s.taken = true; player.shards++; sfx.pickup(); burst(s.x, s.y - 18, '#ffd97a', 26, 160);
      floater(s.x, s.y - 52, `✦ Lantern shard ${player.shards}`, '#ffd97a'); gainXp(15);
      if (game.quest === 1 && player.shards >= 6) { game.quest = 2; sfx.quest(); toast('Six shards! Now light the five beacons — one shard each.'); }
      else if (game.quest === 0) toast('A lantern shard! Elder Mira will want to see this.');
    }
  }
  // drops
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i]; d.t += dt;
    if (dist(player, d) < 44) {
      if (d.kind === 'coin') { player.coins++; sfx.coin(); floater(player.x, player.y - 46, '+1 coin', '#ffe9a8'); }
      else { player.hp = Math.min(player.maxHp, player.hp + 2); floater(player.x, player.y - 46, '+2 ♥', '#ffb3c8'); sfx.pickup(); }
      drops.splice(i, 1);
    } else if (d.t > 40) drops.splice(i, 1);
  }
  // NPCs amble around home
  for (const n of NPCS) {
    n.wanderT -= dt;
    if (n.wanderT <= 0) { n.wanderT = rand(2.5, 6); n.tx = n.homeX + rand(-70, 70); n.ty = n.homeY + rand(-46, 46); }
    if (n.tx !== undefined && dist(player, n) > 110) { const d = Math.hypot(n.tx - n.x, n.ty - n.y); if (d > 6) { n.x += ((n.tx - n.x) / d) * 34 * dt; n.y += ((n.ty - n.y) / d) * 34 * dt; n.dir = n.tx < n.x ? -1 : 1; } }
  }
  // enemies: wander, chase in range, bite on contact
  const night = game.time < 0.22 || game.time > 0.78;
  for (const e of enemies) {
    if (e.dead) { e.respawnT -= dt; if (e.respawnT <= 0) { e.dead = false; e.hp = e.maxHp; e.x = e.homeX; e.y = e.homeY; } continue; }
    if (e.hitT > 0) e.hitT -= dt;
    const d = dist(player, e), aggro = night ? 330 : 255;
    let tx = 0, ty = 0;
    if (d < aggro && !game.won) { tx = (player.x - e.x) / (d || 1); ty = (player.y - e.y) / (d || 1); if (d < 46) hurtPlayer(e.dmg, e.x, e.y); }
    else { e.wanderT -= dt; if (e.wanderT <= 0) { e.wanderT = rand(2, 5); e.wa = rng() * 6.28; } tx = Math.cos(e.wa || 0) * 0.35; ty = Math.sin(e.wa || 0) * 0.35; if (Math.hypot(e.x - e.homeX, e.y - e.homeY) > 340) { tx = (e.homeX - e.x) / 340; ty = (e.homeY - e.y) / 340; } }
    e.vx = lerp(e.vx, tx * e.spd, 1 - Math.exp(-dt * 4)); e.vy = lerp(e.vy, ty * e.spd, 1 - Math.exp(-dt * 4));
    e.x += e.vx * dt; e.y += e.vy * dt;
    if (biomeAt(e.x, e.y) === 'water') { e.x -= e.vx * dt; e.y -= e.vy * dt; }
  }
  for (const c of critters) { c.t -= dt; if (c.t <= 0) { c.t = rand(1.5, 4); c.dir = rng() * 6.28; } const sp = c.kind === 'bird' ? 90 : 42; c.x = clamp(c.x + Math.cos(c.dir) * sp * dt, 80, WORLD.w - 80); c.y = clamp(c.y + Math.sin(c.dir) * sp * dt, 80, WORLD.h - 80); }
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; if (p.t > p.life) particles.splice(i, 1); }
  for (let i = floaters.length - 1; i >= 0; i--) { const f = floaters[i]; f.t += dt; f.y -= 34 * dt; if (f.t > 1.6) floaters.splice(i, 1); }
  // place discovery banners
  for (const p of PLACES) {
    if (!game.discovered.has(p.id) && Math.hypot(player.x - p.x, player.y - p.y) < 330) {
      game.discovered.add(p.id); game.banner = p.name; game.bannerSub = 'Discovered — marked on your map (M)'; game.bannerT = 3.4; gainXp(12); tone(784, 0.3, 'triangle', 0.1);
    }
  }
  cam.x = lerp(cam.x, clamp(player.x, VW / 2 - 160, WORLD.w - VW / 2 + 160), 1 - Math.exp(-dt * 5));
  cam.y = lerp(cam.y, clamp(player.y, VH / 2 - 120, WORLD.h - VH / 2 + 120), 1 - Math.exp(-dt * 5));
  if (shake > 0) shake = Math.max(0, shake - dt * 26);
}

// ---------- rendering ----------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function circle(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fillStyle = fill; ctx.fill(); }
function ellipse(x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.29); ctx.fillStyle = fill; ctx.fill(); }
function shadow(x, y, rx) { ellipse(x, y, rx, rx * 0.32, 'rgba(20,30,20,0.22)'); }
let view = { x: 0, y: 0 };
const sx = (x) => x - view.x, sy = (y) => y - view.y;
const onScreen = (x, y, m = 180) => x > view.x - m && x < view.x + VW + m && y > view.y - m && y < view.y + VH + m;

function drawTerrain(t) {
  const g = ctx.createLinearGradient(0, 0, VW, VH);
  g.addColorStop(0, '#79b657'); g.addColorStop(0.55, '#69a84e'); g.addColorStop(1, '#5d9c4a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
  // soft biome washes
  const washes = [
    [750, 850, 980, 760, 'rgba(46,102,58,0.55)'], [4400, 750, 1050, 820, 'rgba(238,244,250,0.96)'],
    [4400, 3050, 1080, 800, 'rgba(238,201,138,0.97)'], [2650, 650, 900, 620, 'rgba(140,175,105,0.5)'],
    [1500, 3500, 1700, 520, 'rgba(240,220,170,0.85)'], [950, 2650, 760, 620, 'rgba(150,190,95,0.45)'],
    [3550, 1700, 760, 620, 'rgba(168,160,120,0.5)'],
  ];
  for (const [x, y, rx, ry, c] of washes) if (onScreen(x, y, Math.max(rx, ry))) ellipse(sx(x), sy(y), rx, ry, c);
  // meadow texture: deterministic speckles on a grid
  const cell = 92, x0 = Math.floor(view.x / cell), x1 = Math.floor((view.x + VW) / cell), y0 = Math.floor(view.y / cell), y1 = Math.floor((view.y + VH) / cell);
  for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
    const h = hash2(gx, gy), x = gx * cell + h * 60, y = gy * cell + hash2(gy, gx) * 60;
    const b = biomeAt(x, y);
    if (b === 'water') continue;
    ctx.fillStyle = b === 'snow' ? 'rgba(255,255,255,0.7)' : b === 'desert' ? 'rgba(210,165,95,0.5)' : h > 0.5 ? 'rgba(255,255,220,0.10)' : 'rgba(30,80,35,0.12)';
    ellipse(sx(x), sy(y), 16 + h * 26, 7 + h * 10, ctx.fillStyle);
  }
  // village square paving + plaza rings at landmarks
  ellipse(sx(950), sy(2650), 330, 250, 'rgba(216,196,158,0.9)');
  ellipse(sx(950), sy(2650), 250, 185, 'rgba(228,210,175,0.9)');
  ellipse(sx(2650), sy(800), 300, 200, 'rgba(205,200,190,0.75)');
  // roads: dark edge, sandy bed, centre stones
  for (const road of ROADS) {
    for (const [w, c] of [[64, 'rgba(122,96,64,0.85)'], [52, '#d9bd8a'], [38, '#e4c996']]) {
      ctx.beginPath(); road.forEach(([x, y], i) => i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)));
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    }
  }
  // river + lake with animated sparkle
  for (const [w, c] of [[118, 'rgba(214,196,150,0.9)'], [96, '#3d8fc4'], [72, '#4aa3d8']]) {
    ctx.beginPath(); RIVER.forEach(([x, y], i) => i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)));
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }
  ellipse(sx(LAKE.x), sy(LAKE.y), LAKE.rx + 26, LAKE.ry + 20, 'rgba(230,212,168,0.95)');
  const lg = ctx.createRadialGradient(sx(LAKE.x - 120), sy(LAKE.y - 90), 60, sx(LAKE.x), sy(LAKE.y), LAKE.rx);
  lg.addColorStop(0, '#63b8e2'); lg.addColorStop(1, '#2f7fb8');
  ellipse(sx(LAKE.x), sy(LAKE.y), LAKE.rx, LAKE.ry, lg);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
  for (let i = 0; i < 26; i++) {
    const a = hash2(i, 7) * 6.28, r = 0.25 + hash2(i, 13) * 0.65;
    const x = LAKE.x + Math.cos(a) * LAKE.rx * r, y = LAKE.y + Math.sin(a) * LAKE.ry * r + Math.sin(t * 1.6 + i) * 4;
    if (!onScreen(x, y)) continue;
    ctx.beginPath(); ctx.moveTo(sx(x) - 22, sy(y)); ctx.quadraticCurveTo(sx(x), sy(y) - 7, sx(x) + 22, sy(y)); ctx.stroke();
  }
  // bridges: planks and rails
  for (const b of BRIDGES) {
    if (!onScreen(b.x, b.y, 260)) continue;
    ctx.save(); ctx.translate(sx(b.x), sy(b.y)); ctx.rotate(b.a);
    ctx.fillStyle = '#8a5f3a'; rr(-105, -34, 210, 68, 8); ctx.fill();
    ctx.fillStyle = '#a3744a';
    for (let i = -4; i <= 4; i++) ctx.fillRect(i * 23 - 9, -32, 18, 64);
    ctx.fillStyle = '#6e4a2c'; ctx.fillRect(-108, -42, 216, 9); ctx.fillRect(-108, 33, 216, 9);
    for (let i = -4; i <= 4; i++) { ctx.fillRect(i * 25 - 3, -46, 7, 16); ctx.fillRect(i * 25 - 3, 30, 7, 16); }
    ctx.restore();
  }
  // world edge: misty mountains ring hint
  ctx.fillStyle = 'rgba(70,90,80,0.35)';
  ctx.fillRect(0, 0, VW, Math.max(0, sy(30))); ctx.fillRect(0, sy(WORLD.h - 30), VW, VH);
  ctx.fillRect(0, 0, Math.max(0, sx(30)), VH); ctx.fillRect(sx(WORLD.w - 30), 0, VW, VH);
}

function drawDecor(o, t) {
  const x = sx(o.x), y = sy(o.y), s = o.s;
  if (o.kind === 'grass') { ctx.strokeStyle = 'rgba(46,110,50,0.75)'; ctx.lineWidth = 2; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * 4, y); ctx.quadraticCurveTo(x + i * 5, y - 9 * s, x + i * 7 + Math.sin(t * 2 + o.seed + i) * 2, y - 15 * s); ctx.stroke(); } return; }
  if (o.kind === 'flower') { const c = ['#ff9ecb', '#ffd97a', '#c8a8ff', '#ffffff', '#ff8a7a'][Math.floor(o.hue * 5)]; for (let i = 0; i < 5; i++) circle(x + Math.cos(i * 1.26 + o.seed) * 6, y + Math.sin(i * 1.26) * 4 - 4, 3.4, c); circle(x, y - 4, 2.6, '#ffb340'); return; }
  if (o.kind === 'mushroom') { ctx.fillStyle = '#f3e6d0'; ctx.fillRect(x - 3, y - 8, 6, 9); ctx.beginPath(); ctx.arc(x, y - 8, 10 * s, Math.PI, 0); ctx.fillStyle = '#c94f4f'; ctx.fill(); circle(x - 4, y - 13, 2, '#fff'); circle(x + 4, y - 11, 1.6, '#fff'); return; }
  if (o.kind === 'shell') { ctx.beginPath(); ctx.arc(x, y, 7 * s, Math.PI, 0); ctx.fillStyle = '#ffd9c8'; ctx.fill(); ctx.strokeStyle = 'rgba(190,120,90,0.6)'; ctx.stroke(); return; }
  if (o.kind === 'rock') { shadow(x, y + 8 * s, 26 * s); ctx.fillStyle = '#8d97a3'; ctx.beginPath(); ctx.moveTo(x - 26 * s, y + 8 * s); ctx.lineTo(x - 14 * s, y - 20 * s); ctx.lineTo(x + 8 * s, y - 27 * s); ctx.lineTo(x + 26 * s, y + 8 * s); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#aab4c0'; ctx.beginPath(); ctx.moveTo(x - 14 * s, y - 20 * s); ctx.lineTo(x + 8 * s, y - 27 * s); ctx.lineTo(x + 12 * s, y + 6 * s); ctx.lineTo(x - 6 * s, y + 6 * s); ctx.closePath(); ctx.fill(); return; }
  if (o.kind === 'cactus') { shadow(x, y + 6, 18 * s); ctx.fillStyle = '#3f8a5a'; rr(x - 8 * s, y - 52 * s, 16 * s, 58 * s, 8 * s); ctx.fill(); rr(x - 24 * s, y - 38 * s, 12 * s, 26 * s, 6 * s); ctx.fill(); rr(x + 12 * s, y - 30 * s, 12 * s, 22 * s, 6 * s); ctx.fill(); circle(x, y - 56 * s, 5, '#ff9ecb'); return; }
  if (o.kind === 'lamp') {
    shadow(x, y + 4, 12); ctx.fillStyle = '#4a3a28'; ctx.fillRect(x - 3, y - 56, 6, 58);
    ctx.fillStyle = '#2f2a24'; rr(x - 11, y - 78, 22, 26, 5); ctx.fill();
    const flick = 0.85 + Math.sin(t * 7 + o.seed) * 0.15;
    circle(x, y - 65, 8 * flick, '#ffd97a'); circle(x, y - 65, 4, '#fff6d8');
    return;
  }
  // trees
  shadow(x, y + 8 * s, 34 * s);
  ctx.fillStyle = '#6e4a2c'; ctx.fillRect(x - 5 * s, y - 26 * s, 10 * s, 32 * s);
  if (o.kind === 'pine') {
    const snow = biomeAt(o.x, o.y) === 'snow';
    for (let i = 0; i < 3; i++) { const w = (52 - i * 13) * s, top = y - (96 - i * 26) * s; ctx.beginPath(); ctx.moveTo(x - w / 2, top + 44 * s); ctx.lineTo(x, top); ctx.lineTo(x + w / 2, top + 44 * s); ctx.closePath(); ctx.fillStyle = snow ? ['#3a6e52', '#447a5c', '#4f8666'][i] : ['#2c5e3c', '#35704a', '#3f8256'][i]; ctx.fill(); if (snow) { ctx.beginPath(); ctx.moveTo(x - w / 4, top + 20 * s); ctx.lineTo(x, top); ctx.lineTo(x + w / 4, top + 20 * s); ctx.closePath(); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill(); } }
  } else if (o.kind === 'palm') {
    ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 7 * s; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 8 * s, y - 44 * s, x + 20 * s, y - 74 * s); ctx.stroke();
    ctx.strokeStyle = '#3f9e5f'; ctx.lineWidth = 5 * s;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + o.seed; ctx.beginPath(); ctx.moveTo(x + 20 * s, y - 74 * s); ctx.quadraticCurveTo(x + 20 * s + Math.cos(a) * 34 * s, y - 74 * s + Math.sin(a) * 16 * s - 12, x + 20 * s + Math.cos(a) * 52 * s, y - 74 * s + Math.sin(a) * 30 * s + 8); ctx.stroke(); }
    circle(x + 14 * s, y - 68 * s, 5, '#a3744a'); circle(x + 26 * s, y - 66 * s, 5, '#a3744a');
  } else { // oak
    const cols = ['#4a8f3f', '#57a34a', '#67b557'];
    circle(x - 24 * s, y - 52 * s, 30 * s, cols[0]); circle(x + 24 * s, y - 52 * s, 30 * s, cols[0]);
    circle(x, y - 78 * s, 38 * s, cols[1]); circle(x - 14 * s, y - 88 * s, 24 * s, cols[2]); circle(x + 18 * s, y - 66 * s, 22 * s, cols[2]);
    if (o.hue > 0.6) for (let i = 0; i < 6; i++) circle(x + (hash2(o.seed, i) - 0.5) * 70 * s, y - 70 * s + (hash2(i, o.seed) - 0.5) * 44 * s, 3.4, '#ff7a6b');
  }
}

function drawBuilding(b, t) {
  const x = sx(b.x), y = sy(b.y);
  if (b.kind === 'house') {
    shadow(x, y + b.h / 2, b.w * 0.58);
    ctx.fillStyle = b.wall; rr(x - b.w / 2, y - b.h / 2 + 18, b.w, b.h - 18, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,60,0.35)'; ctx.lineWidth = 2; rr(x - b.w / 2, y - b.h / 2 + 18, b.w, b.h - 18, 6); ctx.stroke();
    ctx.fillStyle = b.roof; ctx.beginPath(); ctx.moveTo(x - b.w / 2 - 14, y - b.h / 2 + 26); ctx.lineTo(x, y - b.h / 2 - 38); ctx.lineTo(x + b.w / 2 + 14, y - b.h / 2 + 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.moveTo(x, y - b.h / 2 - 38); ctx.lineTo(x + b.w / 2 + 14, y - b.h / 2 + 26); ctx.lineTo(x, y - b.h / 2 + 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7a5230'; rr(x - 15, y + b.h / 2 - 52, 30, 52, 12); ctx.fill(); circle(x + 8, y + b.h / 2 - 26, 3, '#ffd97a');
    for (const wx of [-b.w / 4 - 8, b.w / 4 - 8]) { ctx.fillStyle = '#ffe9a8'; rr(x + wx, y - 6, 24, 26, 4); ctx.fill(); ctx.strokeStyle = '#7a5230'; ctx.strokeRect(x + wx, y - 6, 24, 26); ctx.beginPath(); ctx.moveTo(x + wx + 12, y - 6); ctx.lineTo(x + wx + 12, y + 20); ctx.stroke(); }
    ctx.fillStyle = '#9a8a7a'; ctx.fillRect(x + b.w / 4, y - b.h / 2 - 30, 16, 30);
    if (b.label) { ctx.font = '700 15px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(40,30,20,0.85)'; const w = ctx.measureText(b.label).width + 18; rr(x - w / 2, y + b.h / 2 + 6, w, 22, 11); ctx.fill(); ctx.fillStyle = '#ffe9c8'; ctx.fillText(b.label, x, y + b.h / 2 + 21); }
    return;
  }
  if (b.kind === 'fountain') {
    ellipse(x, y + 16, 86, 34, 'rgba(20,40,40,0.25)');
    ellipse(x, y, 84, 46, '#b8c4cc'); ellipse(x, y - 4, 72, 38, '#4aa3d8'); ellipse(x, y - 6, 52, 26, '#63b8e2');
    ctx.fillStyle = '#9fb2bc'; ctx.fillRect(x - 9, y - 62, 18, 58); ellipse(x, y - 62, 30, 13, '#b8c4cc'); ellipse(x, y - 65, 22, 9, '#63b8e2');
    ctx.strokeStyle = 'rgba(220,245,255,0.85)'; ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28 + t * 0.4; ctx.beginPath(); ctx.moveTo(x, y - 78); ctx.quadraticCurveTo(x + Math.cos(a) * 34, y - 96, x + Math.cos(a) * 56, y - 14 + Math.sin(a) * 18); ctx.stroke(); }
    circle(x, y - 84, 7 + Math.sin(t * 5) * 1.6, '#dff4ff');
    return;
  }
  if (b.kind === 'windmill') {
    shadow(x, y + 78, 62); ctx.fillStyle = '#e8dcc4'; ctx.beginPath(); ctx.moveTo(x - 44, y + 80); ctx.lineTo(x - 26, y - 70); ctx.lineTo(x + 26, y - 70); ctx.lineTo(x + 44, y + 80); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a5f3a'; ctx.beginPath(); ctx.moveTo(x - 36, y - 66); ctx.lineTo(x, y - 112); ctx.lineTo(x + 36, y - 66); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7a5230'; rr(x - 13, y + 34, 26, 46, 10); ctx.fill();
    ctx.save(); ctx.translate(x, y - 62); ctx.rotate(t * 0.55);
    for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.fillStyle = '#f6ecd8'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(14, -88); ctx.lineTo(30, -88); ctx.lineTo(8, 0); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#8a6a42'; ctx.stroke(); }
    ctx.restore(); circle(x, y - 62, 8, '#6e4a2c');
    return;
  }
  if (b.kind === 'stall') {
    shadow(x, y + 26, 38); ctx.fillStyle = '#a3744a'; ctx.fillRect(x - 30, y - 4, 60, 30);
    const cols = ['#c94f4f', '#3f7ab8', '#e8a33c', '#57a34a', '#8a4a9e'];
    for (let i = 0; i < 4; i++) { ctx.fillStyle = i % 2 ? '#fff6e8' : cols[Math.floor(b.hue * 5) % 5]; ctx.beginPath(); ctx.moveTo(x - 36 + i * 18, y - 6); ctx.lineTo(x - 27 + i * 18, y - 34); ctx.lineTo(x - 9 + i * 18, y - 34); ctx.lineTo(x - 18 + i * 18, y - 6); ctx.closePath(); ctx.fill(); }
    for (let i = 0; i < 5; i++) circle(x - 20 + i * 10, y + 6, 5, ['#ff7a6b', '#ffb340', '#a8e063', '#ff9ecb', '#ffd97a'][i]);
    return;
  }
  if (b.kind === 'boat') {
    const bob = Math.sin(t * 1.8 + b.x) * 3;
    ctx.fillStyle = '#7a5230'; ctx.beginPath(); ctx.moveTo(x - 48, y + bob); ctx.lineTo(x + 48, y + bob); ctx.lineTo(x + 32, y + 24 + bob); ctx.lineTo(x - 32, y + 24 + bob); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#96683e'; ctx.fillRect(x - 48, y - 6 + bob, 96, 9);
    ctx.strokeStyle = '#5e4028'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y + bob); ctx.lineTo(x, y - 62 + bob); ctx.stroke();
    ctx.fillStyle = ['#fff6e8', '#ffd9c8', '#d8ecff', '#ffe9a8'][Math.floor(b.hue * 4) % 4];
    ctx.beginPath(); ctx.moveTo(x + 3, y - 60 + bob); ctx.lineTo(x + 3, y - 8 + bob); ctx.lineTo(x + 38, y - 10 + bob); ctx.closePath(); ctx.fill();
    return;
  }
  if (b.kind === 'castle') {
    shadow(x, y + 150, 240);
    ctx.fillStyle = '#c9cfd8'; rr(x - 190, y - 60, 380, 210, 10); ctx.fill();
    ctx.fillStyle = '#aeb8c4'; for (let i = 0; i < 10; i++) ctx.fillRect(x - 190 + i * 40, y - 84, 24, 28);
    for (const tx of [-190, 190]) {
      ctx.fillStyle = '#bcc6d2'; rr(x + tx - 52, y - 170, 104, 320, 12); ctx.fill();
      ctx.fillStyle = '#3f6186'; ctx.beginPath(); ctx.moveTo(x + tx - 64, y - 164); ctx.lineTo(x + tx, y - 262); ctx.lineTo(x + tx + 64, y - 164); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#5e4028'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + tx, y - 262); ctx.lineTo(x + tx, y - 296); ctx.stroke();
      ctx.fillStyle = '#e8b64c'; ctx.beginPath(); ctx.moveTo(x + tx, y - 296); ctx.quadraticCurveTo(x + tx + 26 + Math.sin(t * 4 + tx) * 5, y - 288, x + tx, y - 278); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffe9a8'; rr(x + tx - 11, y - 120, 22, 34, 10); ctx.fill(); rr(x + tx - 11, y - 40, 22, 34, 10); ctx.fill();
    }
    ctx.fillStyle = '#d4dbe4'; rr(x - 70, y - 150, 140, 300, 10); ctx.fill();
    ctx.fillStyle = '#2f4a6e'; ctx.beginPath(); ctx.moveTo(x - 84, y - 144); ctx.lineTo(x, y - 252); ctx.lineTo(x + 84, y - 144); ctx.closePath(); ctx.fill();
    circle(x, y - 92, 30, '#ffe9a8'); ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y - 92, 30, 0, 6.29); ctx.stroke();
    ctx.fillStyle = '#5e4630'; rr(x - 34, y + 62, 68, 88, 30); ctx.fill();
    ctx.font = '700 19px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(40,30,20,0.85)'; rr(x - 104, y + 158, 208, 27, 13); ctx.fill(); ctx.fillStyle = '#ffe9c8'; ctx.fillText('Castle Dawnspire', x, y + 177);
    return;
  }
  if (b.kind === 'gate') {
    const lit = BEACONS.filter((z) => z.lit).length, glow = game.quest >= 3 || game.won;
    shadow(x, y + 66, 110);
    for (const gx of [-72, 72]) { ctx.fillStyle = '#aeb8c4'; rr(x + gx - 24, y - 96, 48, 164, 8); ctx.fill(); ctx.fillStyle = '#8d99a8'; rr(x + gx - 30, y - 116, 60, 26, 6); ctx.fill(); circle(x + gx, y - 128, 13, lit > 0 ? '#ffd97a' : '#6a7684'); }
    ctx.fillStyle = '#bcc6d2'; rr(x - 96, y - 118, 192, 34, 10); ctx.fill();
    const gg = ctx.createLinearGradient(x, y - 84, x, y + 68);
    gg.addColorStop(0, glow ? 'rgba(255,217,122,0.95)' : 'rgba(90,110,140,0.75)'); gg.addColorStop(1, glow ? 'rgba(255,158,203,0.75)' : 'rgba(50,64,88,0.8)');
    ctx.fillStyle = gg; rr(x - 48, y - 84, 96, 152, 44); ctx.fill();
    if (glow) for (let i = 0; i < 14; i++) circle(x + (hash2(i, 3) - 0.5) * 80, y - 70 + ((t * 46 + i * 37) % 130), 2.6, 'rgba(255,255,240,0.9)');
    ctx.font = '700 16px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(40,30,20,0.85)'; rr(x - 74, y + 76, 148, 25, 12); ctx.fill(); ctx.fillStyle = '#ffe9c8'; ctx.fillText(`✦ Dawn Gate ${lit}/5`, x, y + 93);
    return;
  }
  if (b.kind === 'ruin') {
    shadow(x, y + 82, 140);
    for (const [cx, ch] of [[-104, 120], [-52, 168], [0, 92], [52, 150], [104, 108]]) {
      ctx.fillStyle = '#c4bba6'; rr(x + cx - 17, y + 70 - ch, 34, ch, 5); ctx.fill();
      ctx.fillStyle = '#a89c84'; rr(x + cx - 22, y + 62 - ch, 44, 15, 4); ctx.fill();
      ctx.strokeStyle = 'rgba(90,80,60,0.4)'; ctx.beginPath(); ctx.moveTo(x + cx - 17, y + 70 - ch / 2); ctx.lineTo(x + cx + 17, y + 70 - ch / 2); ctx.stroke();
    }
    ctx.fillStyle = '#b8ae96'; rr(x - 128, y - 118, 256, 24, 6); ctx.fill();
    ellipse(x, y + 78, 130, 26, 'rgba(150,140,115,0.8)');
    return;
  }
  if (b.kind === 'lighthouse') {
    shadow(x, y + 96, 54);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#f6f0e6' : '#c94f4f'; const w = 62 - i * 6; ctx.fillRect(x - w / 2, y + 92 - (i + 1) * 38, w, 38); }
    ctx.fillStyle = '#3a3f4a'; rr(x - 24, y - 128, 48, 34, 6); ctx.fill(); circle(x, y - 111, 13, '#ffd97a');
    ctx.beginPath(); ctx.moveTo(x - 30, y - 126); ctx.lineTo(x, y - 162); ctx.lineTo(x + 30, y - 126); ctx.closePath(); ctx.fill();
    return;
  }
  if (b.kind === 'peak') {
    ctx.fillStyle = '#dfe9f2'; ctx.beginPath(); ctx.moveTo(x - 220, y + 160); ctx.lineTo(x, y - 190); ctx.lineTo(x + 220, y + 160); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b9cbdd'; ctx.beginPath(); ctx.moveTo(x, y - 190); ctx.lineTo(x + 220, y + 160); ctx.lineTo(x + 40, y + 160); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(x - 62, y - 92); ctx.lineTo(x, y - 190); ctx.lineTo(x + 62, y - 92); ctx.lineTo(x + 26, y - 112); ctx.lineTo(x, y - 84); ctx.lineTo(x - 30, y - 116); ctx.closePath(); ctx.fill();
    return;
  }
  if (b.kind === 'dune') { ellipse(x, y, b.w / 2, b.h / 2, 'rgba(232,190,120,0.75)'); ctx.strokeStyle = 'rgba(200,155,90,0.65)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x - b.w / 3, y + 10); ctx.quadraticCurveTo(x, y - b.h / 3, x + b.w / 3, y + 16); ctx.stroke(); return; }
}

function drawPerson(x, y, opts) {
  const { color, hat, dir = 1, walkT = 0, scale = 1, name = '', role = '', hurt = false } = opts;
  const bob = Math.abs(Math.sin(walkT)) * 3, legSwing = Math.sin(walkT) * 9;
  shadow(x, y + 4, 19 * scale);
  ctx.save(); ctx.translate(x, y); ctx.scale(dir * scale, scale);
  ctx.strokeStyle = '#4a3a30'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, -16 - bob); ctx.lineTo(-4 + legSwing, 0); ctx.moveTo(5, -16 - bob); ctx.lineTo(5 - legSwing, 0); ctx.stroke();
  ctx.fillStyle = hurt ? '#ff8a8a' : color;
  ctx.beginPath(); ctx.moveTo(-14, -14 - bob); ctx.quadraticCurveTo(-16, -46 - bob, 0, -50 - bob); ctx.quadraticCurveTo(16, -46 - bob, 14, -14 - bob); ctx.quadraticCurveTo(0, -6 - bob, -14, -14 - bob); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(-3, -48 - bob, 6, 34);
  ctx.strokeStyle = hurt ? '#ff8a8a' : color; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(10, -42 - bob); ctx.lineTo(20, -24 - bob + Math.sin(walkT) * 4); ctx.stroke();
  circle(0, -60 - bob, 13, '#f2c49b');
  ctx.fillStyle = hat; ctx.beginPath(); ctx.arc(0, -64 - bob, 14, Math.PI, 0); ctx.fill(); ctx.fillRect(-17, -66 - bob, 34, 5);
  circle(5, -60 - bob, 2, '#2a2118'); circle(11, -60 - bob, 2, '#2a2118');
  ctx.strokeStyle = 'rgba(120,70,50,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(7, -54 - bob, 4, 0.2, 2.4); ctx.stroke();
  ctx.restore();
  if (name) {
    ctx.font = '700 14px Georgia, serif'; ctx.textAlign = 'center';
    const label = role ? `${name} · ${role}` : name, w = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(24,28,38,0.72)'; rr(x - w / 2, y - 104 * scale, w, 21, 10); ctx.fill();
    ctx.fillStyle = '#fff3d6'; ctx.fillText(label, x, y - 104 * scale + 15);
  }
}
function drawHorse(x, y, dir, gallopT, ridden) {
  const bob = Math.abs(Math.sin(gallopT)) * (ridden ? 5 : 2);
  shadow(x, y + 8, 44);
  ctx.save(); ctx.translate(x, y - bob); ctx.scale(dir, 1);
  ctx.strokeStyle = '#5e4028'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  const ls = Math.sin(gallopT) * 16;
  ctx.beginPath();
  ctx.moveTo(-26, 2); ctx.lineTo(-30 + ls, 30); ctx.moveTo(-16, 4); ctx.lineTo(-12 - ls, 30);
  ctx.moveTo(24, 2); ctx.lineTo(28 - ls, 30); ctx.moveTo(33, 0); ctx.lineTo(38 + ls, 30); ctx.stroke();
  ctx.fillStyle = '#8a5a36'; ellipse(0, -12, 46, 24, '#8a5a36');
  ctx.fillStyle = '#9c6a42'; ellipse(-4, -18, 38, 18, '#9c6a42');
  ctx.save(); ctx.translate(38, -26); ctx.rotate(0.55); ellipse(0, 0, 26, 13, '#8a5a36'); ctx.restore();
  ellipse(58, -42, 19, 11, '#9c6a42');
  ctx.fillStyle = '#6e4526'; ctx.beginPath(); ctx.moveTo(44, -52); ctx.lineTo(50, -70); ctx.lineTo(56, -50); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#4a2f1c'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(30, -48); ctx.quadraticCurveTo(14, -34, 16, -8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-44, -22); ctx.quadraticCurveTo(-62, -6, -56, 22); ctx.stroke();
  circle(64, -45, 2.6, '#1c140e'); circle(74, -38, 2.2, '#5e4028');
  ctx.fillStyle = '#b5523c'; rr(-20, -38, 42, 18, 6); ctx.fill();
  ctx.fillStyle = '#e8b64c'; ctx.fillRect(-20, -24, 42, 5);
  ctx.restore();
}
function drawPlayer(t) {
  const x = sx(player.x), y = sy(player.y);
  if (player.mounted) {
    drawHorse(x, y + 16, player.dir, horse.gallopT, true);
    drawPerson(x, y - 34, { color: '#2f7a6e', hat: '#e8b64c', dir: player.dir, walkT: 0, hurt: player.hurtT > 0.55 });
  } else if (player.swimming) {
    ellipse(x, y + 4, 30, 12, 'rgba(220,245,255,0.55)');
    drawPerson(x, y + 16, { color: '#2f7a6e', hat: '#e8b64c', dir: player.dir, walkT: player.walkT, hurt: player.hurtT > 0.55 });
    ellipse(x, y + 8, 34, 13, 'rgba(99,184,226,0.55)');
  } else {
    const moving = Math.hypot(player.vx, player.vy) > 24;
    drawPerson(x, y, { color: '#2f7a6e', hat: '#e8b64c', dir: player.dir, walkT: moving ? player.walkT : t * 1.4, hurt: player.hurtT > 0.55 });
  }
  // sword: idle at side, sweeping arc while swinging
  const baseY = player.mounted ? y - 74 : y - 42;
  ctx.save(); ctx.translate(x + player.dir * 16, baseY);
  if (player.swingT > 0) {
    const p = 1 - player.swingT / 0.32, a = player.face - 1.5 + p * 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(-player.dir * 16, 0, 74, player.face - 1.5, a); ctx.stroke();
    ctx.rotate(a);
  } else ctx.rotate(player.dir > 0 ? 0.7 : Math.PI - 0.7);
  ctx.fillStyle = '#dfe7ee'; ctx.beginPath(); ctx.moveTo(10, -3); ctx.lineTo(52, 0); ctx.lineTo(10, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8a6a42'; ctx.fillRect(-8, -3, 18, 6); circle(-10, 0, 4, '#e8b64c');
  ctx.restore();
  // carried lantern glow marker
  circle(x - player.dir * 20, baseY + 16, 5 + Math.sin(t * 6) * 0.8, '#ffd97a');
}
function drawEnemy(e, t) {
  const x = sx(e.x), y = sy(e.y), flash = e.hitT > 0;
  shadow(x, y + 4, 24);
  if (e.kind === 'slime') {
    const sq = 1 + Math.sin(t * 7 + e.homeX) * 0.14;
    ctx.fillStyle = flash ? '#ffffff' : e.color;
    ctx.beginPath(); ctx.ellipse(x, y - 14, 27 * sq, 22 / sq, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ellipse(x - 9, y - 26, 10, 6, 'rgba(255,255,255,0.45)');
    circle(x - 8, y - 16, 3.4, '#17301f'); circle(x + 8, y - 16, 3.4, '#17301f');
    ctx.strokeStyle = '#17301f'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(x, y - 9, 6, 0.3, 2.8); ctx.stroke();
  } else if (e.kind === 'wolf') {
    const dir = e.vx < 0 ? -1 : 1, run = Math.sin(t * 13 + e.homeY) * 10;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ctx.strokeStyle = flash ? '#fff' : '#5d6577'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-18, -8); ctx.lineTo(-22 + run, 8); ctx.moveTo(18, -8); ctx.lineTo(22 - run, 8); ctx.stroke();
    ellipse(0, -20, 34, 17, flash ? '#ffffff' : e.color);
    ellipse(34, -32, 17, 11, flash ? '#ffffff' : '#8a93a6');
    ctx.fillStyle = flash ? '#fff' : '#5d6577';
    ctx.beginPath(); ctx.moveTo(24, -40); ctx.lineTo(28, -54); ctx.lineTo(34, -40); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-32, -28); ctx.quadraticCurveTo(-52, -20, -48, -2); ctx.lineTo(-34, -14); ctx.closePath(); ctx.fill();
    circle(40, -34, 2.6, '#c94f4f'); ellipse(50, -28, 6, 4, '#3a3f4a');
    ctx.restore();
  } else if (e.kind === 'skeleton') {
    const c = flash ? '#ffffff' : e.color;
    ctx.strokeStyle = c; ctx.lineWidth = 6; ctx.lineCap = 'round';
    const ls = Math.sin(t * 8 + e.homeX) * 8;
    ctx.beginPath(); ctx.moveTo(x - 4, y - 24); ctx.lineTo(x - 6 + ls, y); ctx.moveTo(x + 5, y - 24); ctx.lineTo(x + 7 - ls, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y - 58); ctx.lineTo(x, y - 24); ctx.stroke();
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x, y - 52 + i * 9, 13, 0.25, Math.PI - 0.25); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(x + 8, y - 52); ctx.lineTo(x + 26, y - 34); ctx.stroke();
    circle(x, y - 72, 15, c);
    circle(x - 6, y - 74, 4, '#221d18'); circle(x + 6, y - 74, 4, '#221d18');
    circle(x - 6, y - 74, 1.8, '#8ad8ff'); circle(x + 6, y - 74, 1.8, '#8ad8ff');
    ctx.fillStyle = '#221d18'; for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * 6 - 1.6, y - 62, 3.2, 6);
    ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 26, y - 34); ctx.lineTo(x + 48, y - 52); ctx.stroke();
  } else { // scorpion
    const dir = e.vx < 0 ? -1 : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ctx.strokeStyle = flash ? '#fff' : '#a86a2c'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-8 + i * 10, -8); ctx.lineTo(-16 + i * 12, 6); ctx.stroke(); }
    ellipse(0, -16, 30, 15, flash ? '#ffffff' : e.color);
    circle(34, -18, 11, flash ? '#fff' : '#d99a44'); circle(-34, -14, 9, flash ? '#fff' : '#d99a44');
    ctx.strokeStyle = flash ? '#fff' : '#a86a2c'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-26, -22); ctx.quadraticCurveTo(-48, -52, -22, -64); ctx.stroke();
    ctx.fillStyle = '#7a4a20'; ctx.beginPath(); ctx.moveTo(-22, -64); ctx.lineTo(-12, -78); ctx.lineTo(-8, -60); ctx.closePath(); ctx.fill();
    circle(6, -20, 2.6, '#2a1a0c');
    ctx.restore();
  }
  if (e.hp < e.maxHp) { ctx.fillStyle = 'rgba(20,20,26,0.65)'; rr(x - 24, y - 96, 48, 7, 3); ctx.fill(); ctx.fillStyle = '#ff7a6b'; rr(x - 23, y - 95, 46 * (e.hp / e.maxHp), 5, 2); ctx.fill(); }
}
function drawCritter(c, t) {
  const x = sx(c.x), y = sy(c.y);
  if (c.kind === 'bird') { const flap = Math.sin(t * 16 + c.x) * 8; ctx.strokeStyle = '#3a4a5e'; ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - 15, y - flap); ctx.quadraticCurveTo(x, y + 4, x, y); ctx.quadraticCurveTo(x, y + 4, x + 15, y - flap); ctx.stroke(); return; }
  shadow(x, y + 3, 15);
  const col = c.kind === 'deer' ? '#b58552' : c.kind === 'fox' ? '#d97a3c' : '#e8e2d6';
  ellipse(x, y - 12, c.kind === 'rabbit' ? 14 : 22, c.kind === 'rabbit' ? 10 : 13, col);
  circle(x + 16, y - 20, 9, col);
  if (c.kind === 'rabbit') { ctx.fillStyle = col; ellipse(x + 13, y - 36, 4, 12, col); ellipse(x + 20, y - 36, 4, 12, col); }
  if (c.kind === 'deer') { ctx.strokeStyle = '#7a5a38'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 14, y - 28); ctx.lineTo(x + 8, y - 44); ctx.moveTo(x + 20, y - 28); ctx.lineTo(x + 28, y - 42); ctx.stroke(); }
  circle(x + 19, y - 21, 1.8, '#241a12');
}
function drawBeacon(b, t) {
  const x = sx(b.x), y = sy(b.y);
  shadow(x, y + 10, 52);
  ctx.fillStyle = '#8d99a8'; ctx.beginPath(); ctx.moveTo(x - 40, y + 12); ctx.lineTo(x - 22, y - 96); ctx.lineTo(x + 22, y - 96); ctx.lineTo(x + 40, y + 12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#aeb8c4'; ctx.beginPath(); ctx.moveTo(x - 22, y - 96); ctx.lineTo(x + 22, y - 96); ctx.lineTo(x + 30, y + 12); ctx.lineTo(x, y + 12); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(70,84,100,0.5)'; ctx.lineWidth = 3;
  for (const yy of [-64, -32, 0]) { ctx.beginPath(); ctx.moveTo(x - 34, y + yy); ctx.lineTo(x + 34, y + yy); ctx.stroke(); }
  ctx.fillStyle = '#5e4630'; rr(x - 30, y - 122, 60, 30, 7); ctx.fill();
  if (b.lit) {
    const fl = 1 + Math.sin(t * 9 + b.x) * 0.14;
    const g = ctx.createRadialGradient(x, y - 132, 4, x, y - 132, 120);
    g.addColorStop(0, 'rgba(255,217,122,0.75)'); g.addColorStop(1, 'rgba(255,217,122,0)');
    circle(x, y - 132, 120, g);
    ctx.fillStyle = '#ff9e3c'; ctx.beginPath(); ctx.moveTo(x - 17, y - 118); ctx.quadraticCurveTo(x - 20, y - 156 * fl, x, y - 178 * fl); ctx.quadraticCurveTo(x + 20, y - 156 * fl, x + 17, y - 118); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd97a'; ctx.beginPath(); ctx.moveTo(x - 9, y - 118); ctx.quadraticCurveTo(x - 9, y - 142 * fl, x, y - 156 * fl); ctx.quadraticCurveTo(x + 9, y - 142 * fl, x + 9, y - 118); ctx.closePath(); ctx.fill();
    if (rng() < 0.25) particles.push({ x: b.x + rand(-12, 12), y: b.y - 150, vx: rand(-16, 16), vy: rand(-90, -50), t: 0, life: rand(0.7, 1.4), color: '#ffb340', r: rand(2, 4) });
  } else {
    ctx.fillStyle = '#4a4238'; ellipse(x, y - 116, 20, 8, '#4a4238');
    circle(x, y - 140 + Math.sin(t * 2.4 + b.x) * 4, 6, 'rgba(255,217,122,0.55)');
  }
  ctx.font = '700 14px Georgia, serif'; ctx.textAlign = 'center';
  const label = `${b.lit ? '✦' : '◇'} ${b.name}`, w = ctx.measureText(label).width + 18;
  ctx.fillStyle = 'rgba(24,28,38,0.72)'; rr(x - w / 2, y + 20, w, 22, 11); ctx.fill();
  ctx.fillStyle = b.lit ? '#ffd97a' : '#d8e2ee'; ctx.fillText(label, x, y + 35);
}
function drawShard(s, t) {
  const x = sx(s.x), y = sy(s.y) - 26 + Math.sin(t * 2.6 + s.bob) * 7;
  const g = ctx.createRadialGradient(x, y, 2, x, y, 56);
  g.addColorStop(0, 'rgba(255,217,122,0.8)'); g.addColorStop(1, 'rgba(255,217,122,0)');
  circle(x, y, 56, g);
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 1.8 + s.bob) * 0.24);
  ctx.fillStyle = '#ffd97a'; ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(15, 0); ctx.lineTo(0, 26); ctx.lineTo(-15, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff3c8'; ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(15, 0); ctx.lineTo(0, 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c98a2c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(15, 0); ctx.lineTo(0, 26); ctx.lineTo(-15, 0); ctx.closePath(); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,243,200,0.8)'; ctx.lineWidth = 2.4;
  for (let i = 0; i < 4; i++) { const a = t * 1.6 + i * 1.57 + s.bob; const px = x + Math.cos(a) * 34, py = y + Math.sin(a) * 16; ctx.beginPath(); ctx.moveTo(px - 5, py); ctx.lineTo(px + 5, py); ctx.moveTo(px, py - 5); ctx.lineTo(px, py + 5); ctx.stroke(); }
}

// ---------- atmosphere: day/night, weather ----------
function darkness() {
  const t = game.time; // 0.25 dawn, 0.5 noon, 0.78 dusk
  if (t > 0.3 && t < 0.72) return 0;
  if (t >= 0.72 && t < 0.82) return (t - 0.72) / 0.1 * 0.52;
  if (t >= 0.82 || t < 0.18) return 0.52;
  return (0.3 - t) / 0.12 * 0.52;
}
function drawAtmosphere(t) {
  const d = darkness();
  if (d > 0.01) {
    ctx.fillStyle = `rgba(16,22,52,${d})`; ctx.fillRect(0, 0, VW, VH);
    // warm glows punch through the dark: lamps, beacons, player lantern, windows
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const glow = (x, y, r, a) => { if (!onScreen(x, y, r)) return; const g = ctx.createRadialGradient(sx(x), sy(y), 2, sx(x), sy(y), r); g.addColorStop(0, `rgba(255,190,90,${a})`); g.addColorStop(1, 'rgba(255,190,90,0)'); circle(sx(x), sy(y), r, g); };
    for (const o of decor) if (o.kind === 'lamp') glow(o.x, o.y - 65, 105, 0.34 * (d / 0.52));
    for (const b of BEACONS) if (b.lit) glow(b.x, b.y - 135, 300, 0.4 * (d / 0.52));
    glow(player.x, player.y - 30, 190, 0.36 * (d / 0.52));
    glow(950, 2650, 330, 0.22 * (d / 0.52));
    ctx.restore();
    // stars + moon
    if (d > 0.3) {
      for (let i = 0; i < 90; i++) { const x = hash2(i, 41) * VW, y = hash2(i, 43) * VH * 0.7; circle(x, y, hash2(i, 47) * 1.7 + 0.5, `rgba(255,255,240,${0.5 + Math.sin(t * 3 + i) * 0.3})`); }
      circle(VW - 130, 92, 30, '#f4ecd8'); circle(VW - 142, 84, 26, 'rgba(16,22,52,0.55)');
    }
  } else if (game.time > 0.68 && game.time < 0.8) { // dusk wash
    ctx.fillStyle = 'rgba(255,140,70,0.13)'; ctx.fillRect(0, 0, VW, VH);
  }
  if (game.weather === 'rain') {
    ctx.strokeStyle = 'rgba(190,220,255,0.55)'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < 130; i++) { const x = (hash2(i, Math.floor(t * 2)) * (VW + 200) + t * 260) % (VW + 200) - 100, y = (hash2(i, 9) * VH + t * 780) % VH; ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 24); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(70,90,120,0.16)'; ctx.fillRect(0, 0, VW, VH);
  } else if (game.weather === 'mist') {
    for (let i = 0; i < 12; i++) { const x = ((hash2(i, 5) * (VW + 600) + t * 26) % (VW + 600)) - 300, y = hash2(i, 6) * VH; ellipse(x, y, 260, 44, 'rgba(235,242,248,0.16)'); }
  } else if (game.weather === 'fireflies' || d > 0.25) {
    for (let i = 0; i < 42; i++) {
      const x = (hash2(i, 21) * VW + Math.sin(t * 0.7 + i * 2.4) * 46 + VW) % VW, y = (hash2(i, 23) * VH + Math.cos(t * 0.9 + i * 1.7) * 34 + VH) % VH;
      circle(x, y, 2.4 + Math.sin(t * 4 + i) * 1.1, 'rgba(255,240,160,0.85)');
    }
  }
  // soft vignette
  const vg = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.42, VW / 2, VH / 2, Math.max(VW, VH) * 0.78);
  vg.addColorStop(0, 'rgba(10,16,26,0)'); vg.addColorStop(1, 'rgba(10,16,26,0.30)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
  if (player.hurtT > 0.55) { ctx.fillStyle = `rgba(200,40,40,${(player.hurtT - 0.55) * 0.5})`; ctx.fillRect(0, 0, VW, VH); }
}

// ---------- HUD, minimap, world map ----------
function panel(x, y, w, h, alpha = 0.78) { ctx.fillStyle = `rgba(18,24,36,${alpha})`; rr(x, y, w, h, 14); ctx.fill(); ctx.strokeStyle = 'rgba(255,217,122,0.45)'; ctx.lineWidth = 1.6; rr(x, y, w, h, 14); ctx.stroke(); }
function drawMinimap() {
  const w = 218, h = 160, x = VW - w - 18, y = 18, sc = Math.min(w / WORLD.w, h / WORLD.h);
  panel(x - 6, y - 6, w + 12, h + 30, 0.72);
  ctx.save(); rr(x, y, w, h, 10); ctx.clip();
  ctx.fillStyle = '#5d9c4a'; ctx.fillRect(x, y, w, h);
  ellipse(x + 4400 * sc, y + 750 * sc, 1050 * sc, 820 * sc, '#eef4fa');
  ellipse(x + 4400 * sc, y + 3050 * sc, 1080 * sc, 800 * sc, '#eec98a');
  ellipse(x + 750 * sc, y + 850 * sc, 980 * sc, 760 * sc, 'rgba(46,102,58,0.65)');
  ctx.strokeStyle = '#d9bd8a'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  for (const road of ROADS) { ctx.beginPath(); road.forEach(([px, py], i) => i ? ctx.lineTo(x + px * sc, y + py * sc) : ctx.moveTo(x + px * sc, y + py * sc)); ctx.stroke(); }
  ctx.strokeStyle = '#4aa3d8'; ctx.lineWidth = 4; ctx.beginPath(); RIVER.forEach(([px, py], i) => i ? ctx.lineTo(x + px * sc, y + py * sc) : ctx.moveTo(x + px * sc, y + py * sc)); ctx.stroke();
  ellipse(x + LAKE.x * sc, y + LAKE.y * sc, LAKE.rx * sc, LAKE.ry * sc, '#4aa3d8');
  const obj = objective();
  if (obj.target) { ctx.strokeStyle = 'rgba(255,217,122,0.95)'; ctx.lineWidth = 2.4; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x + player.x * sc, y + player.y * sc); ctx.lineTo(x + obj.target.x * sc, y + obj.target.y * sc); ctx.stroke(); ctx.setLineDash([]); }
  for (const p of PLACES) if (game.discovered.has(p.id)) { ctx.font = '12px Georgia'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff3d6'; ctx.fillText(p.icon, x + p.x * sc, y + p.y * sc + 4); }
  for (const b of BEACONS) circle(x + b.x * sc, y + b.y * sc, 4.4, b.lit ? '#ffd97a' : '#8d99a8');
  for (const s of shards) if (!s.taken) circle(x + s.x * sc, y + s.y * sc, 2.6, '#ffe9a8');
  if (obj.target) { const pu = 6 + Math.sin(performance.now() / 240) * 2; ctx.strokeStyle = '#ffd97a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(x + obj.target.x * sc, y + obj.target.y * sc, pu, 0, 6.29); ctx.stroke(); }
  circle(x + player.x * sc, y + player.y * sc, 5.4, '#ffffff'); circle(x + player.x * sc, y + player.y * sc, 3.6, '#2f7a6e');
  ctx.restore();
  ctx.font = '700 13px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffe9c8';
  ctx.fillText('EMBERFALL VALE · M — MAP', x + w / 2, y + h + 19);
}
function drawWorldMap(t) {
  ctx.fillStyle = 'rgba(10,16,26,0.82)'; ctx.fillRect(0, 0, VW, VH);
  const mw = Math.min(VW - 90, (VH - 130) * (WORLD.w / WORLD.h)), mh = mw * (WORLD.h / WORLD.w);
  const x = (VW - mw) / 2, y = (VH - mh) / 2 + 18, sc = mw / WORLD.w;
  panel(x - 14, y - 52, mw + 28, mh + 86, 0.92);
  ctx.font = '700 27px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffe9c8';
  ctx.fillText('✦  Map of Emberfall Vale  ✦', VW / 2, y - 18);
  ctx.save(); rr(x, y, mw, mh, 12); ctx.clip();
  const g = ctx.createLinearGradient(x, y, x + mw, y + mh); g.addColorStop(0, '#79b657'); g.addColorStop(1, '#5d9c4a');
  ctx.fillStyle = g; ctx.fillRect(x, y, mw, mh);
  ellipse(x + 750 * sc, y + 850 * sc, 980 * sc, 760 * sc, 'rgba(46,102,58,0.6)');
  ellipse(x + 4400 * sc, y + 750 * sc, 1050 * sc, 820 * sc, '#eef4fa');
  ellipse(x + 4400 * sc, y + 3050 * sc, 1080 * sc, 800 * sc, '#eec98a');
  ellipse(x + 1500 * sc, y + 3500 * sc, 1700 * sc, 520 * sc, 'rgba(240,220,170,0.9)');
  ctx.strokeStyle = '#d9bd8a'; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const road of ROADS) { ctx.beginPath(); road.forEach(([px, py], i) => i ? ctx.lineTo(x + px * sc, y + py * sc) : ctx.moveTo(x + px * sc, y + py * sc)); ctx.stroke(); }
  ctx.strokeStyle = '#4aa3d8'; ctx.lineWidth = 9; ctx.beginPath(); RIVER.forEach(([px, py], i) => i ? ctx.lineTo(x + px * sc, y + py * sc) : ctx.moveTo(x + px * sc, y + py * sc)); ctx.stroke();
  ellipse(x + LAKE.x * sc, y + LAKE.y * sc, LAKE.rx * sc, LAKE.ry * sc, '#4aa3d8');
  const obj = objective();
  if (obj.target) {
    ctx.strokeStyle = '#ffcf5e'; ctx.lineWidth = 4; ctx.setLineDash([11, 8]); ctx.lineDashOffset = -t * 34;
    ctx.beginPath(); ctx.moveTo(x + player.x * sc, y + player.y * sc);
    ctx.quadraticCurveTo(x + (player.x + obj.target.x) / 2 * sc, y + (Math.min(player.y, obj.target.y) - 260) * sc, x + obj.target.x * sc, y + obj.target.y * sc);
    ctx.stroke(); ctx.setLineDash([]);
  }
  for (const b of BEACONS) { circle(x + b.x * sc, y + b.y * sc, 8, b.lit ? '#ffd97a' : '#77828f'); ctx.font = '13px Georgia'; ctx.fillStyle = '#2a2118'; ctx.fillText(b.lit ? '✦' : '◇', x + b.x * sc, y + b.y * sc + 4.5); }
  for (const s of shards) if (!s.taken) { ctx.save(); ctx.translate(x + s.x * sc, y + s.y * sc); ctx.rotate(0.78); ctx.fillStyle = '#ffd97a'; ctx.fillRect(-4.4, -4.4, 8.8, 8.8); ctx.restore(); }
  for (const p of PLACES) {
    const known = game.discovered.has(p.id);
    circle(x + p.x * sc, y + p.y * sc, 11, known ? 'rgba(24,28,38,0.88)' : 'rgba(24,28,38,0.4)');
    ctx.font = '14px Georgia'; ctx.fillStyle = '#ffe9c8'; ctx.fillText(known ? p.icon : '?', x + p.x * sc, y + p.y * sc + 5);
    if (known) { ctx.font = '700 15px Georgia, serif'; const w = ctx.measureText(p.name).width + 14; ctx.fillStyle = 'rgba(24,28,38,0.78)'; rr(x + p.x * sc - w / 2, y + p.y * sc + 14, w, 21, 10); ctx.fill(); ctx.fillStyle = '#fff3d6'; ctx.fillText(p.name, x + p.x * sc, y + p.y * sc + 29); }
  }
  if (obj.target) { const pu = 13 + Math.sin(t * 5) * 4; ctx.strokeStyle = '#ffcf5e'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.arc(x + obj.target.x * sc, y + obj.target.y * sc, pu, 0, 6.29); ctx.stroke(); }
  circle(x + player.x * sc, y + player.y * sc, 9, '#ffffff'); circle(x + player.x * sc, y + player.y * sc, 6, '#2f7a6e');
  ctx.font = '700 13px Georgia'; ctx.fillStyle = '#17301f'; ctx.fillText('YOU', x + player.x * sc, y + player.y * sc - 15);
  ctx.restore();
  ctx.font = '600 15px Georgia, serif'; ctx.fillStyle = '#d8e2ee';
  ctx.fillText(`${obj.text}   ·   ✦ beacon   ◆ shard   - - golden route   ·   M / ESC — close`, VW / 2, y + mh + 26);
}
function drawHUD(t) {
  // top-left: hearts, stamina, level, purse
  panel(18, 18, 318, 104);
  ctx.textAlign = 'left'; ctx.font = '700 19px Georgia, serif'; ctx.fillStyle = '#ffe9c8';
  ctx.fillText('✦ Emberfall Vale', 36, 46);
  ctx.font = '600 14px Georgia, serif'; ctx.fillStyle = '#bcd2e8';
  ctx.fillText(`Lanternkeeper · Level ${player.level}`, 36, 68);
  for (let i = 0; i < player.maxHp / 2; i++) {
    const hx = 40 + i * 26, hy = 92, filled = player.hp >= (i + 1) * 2, half = player.hp === i * 2 + 1;
    ctx.font = '21px Georgia'; ctx.fillStyle = filled || half ? '#ff7a8a' : 'rgba(255,255,255,0.25)';
    ctx.fillText(half ? '♥' : '♥', hx - 8, hy + 7);
    if (half) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillText('♥', hx + 1, hy + 7); }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(196, 84, 118, 11, 5); ctx.fill();
  ctx.fillStyle = '#8ad8a8'; rr(196, 84, 118 * (player.stamina / 100), 11, 5); ctx.fill();
  ctx.font = '600 12px Georgia'; ctx.fillStyle = '#d8e2ee'; ctx.fillText('stamina', 196, 80);
  // top-centre objective
  const obj = objective();
  ctx.font = '700 19px Georgia, serif';
  const ow = Math.min(VW - 560, ctx.measureText(obj.text).width + 130);
  if (ow > 240) {
    panel(VW / 2 - ow / 2, 18, ow, 58);
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffd97a'; ctx.font = '700 13px Georgia';
    ctx.fillText('✦  QUEST — THE LANTERN ROAD  ✦', VW / 2, 40);
    ctx.fillStyle = '#fff6e0'; ctx.font = '700 18px Georgia, serif'; ctx.fillText(obj.text, VW / 2, 64);
  }
  // bottom-left inventory chips
  const chips = [`◆ Shards ${player.shards}`, `✦ Beacons ${BEACONS.filter((b) => b.lit).length}/5`, `● Coins ${player.coins}`, `⚔ Foes felled ${game.kills}`];
  let cx = 18;
  ctx.font = '700 15px Georgia, serif';
  for (const c of chips) { const w = ctx.measureText(c).width + 30; panel(cx, VH - 58, w, 40, 0.72); ctx.fillStyle = '#ffe9c8'; ctx.textAlign = 'center'; ctx.fillText(c, cx + w / 2, VH - 32); cx += w + 10; }
  // clock + weather, bottom-right
  const hours = Math.floor(game.time * 24), mins = Math.floor((game.time * 24 - hours) * 60);
  const clock = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  const wIcon = game.weather === 'rain' ? '☂ rain' : game.weather === 'mist' ? '≈ mist' : game.weather === 'fireflies' ? '✧ fireflies' : darkness() > 0.3 ? '☾ night' : '☀ clear';
  panel(VW - 196, VH - 58, 178, 40, 0.72);
  ctx.textAlign = 'center'; ctx.font = '700 15px Georgia, serif'; ctx.fillStyle = '#ffe9c8';
  ctx.fillText(`${clock} · ${wIcon}`, VW - 107, VH - 32);
  // controls footer
  ctx.font = '600 14.5px Georgia, serif'; ctx.fillStyle = 'rgba(240,246,255,0.92)';
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 5;
  ctx.fillText('WASD move · SHIFT sprint · SPACE / click sword · E talk & light · F horse · M map · P pause · N sound', VW / 2, VH - 72);
  ctx.shadowBlur = 0;
  // interact prompt
  const it = !game.dialogue && !game.mapOpen ? nearestInteract() : null;
  if (it) {
    ctx.font = '700 17px Georgia, serif'; const w = ctx.measureText(it.label).width + 40;
    panel(VW / 2 - w / 2, VH - 138, w, 42, 0.85);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff6e0'; ctx.fillText(it.label, VW / 2, VH - 111);
  }
  if (game.toastT > 0 && game.toast) {
    ctx.font = '700 17px Georgia, serif'; const w = Math.min(VW - 80, ctx.measureText(game.toast).width + 48);
    panel(VW / 2 - w / 2, 92, w, 44, 0.86);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff6e0'; ctx.fillText(game.toast, VW / 2, 120);
  }
  if (game.bannerT > 0) {
    const a = clamp(game.bannerT, 0, 1);
    ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center';
    ctx.font = '700 46px Georgia, serif'; ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#fff3d6'; ctx.fillText(game.banner, VW / 2, VH * 0.24);
    ctx.font = 'italic 600 19px Georgia, serif'; ctx.fillStyle = '#ffe9a8'; ctx.fillText(game.bannerSub, VW / 2, VH * 0.24 + 36);
    ctx.restore();
  }
  if (game.dialogue) {
    const d = game.dialogue, w = Math.min(760, VW - 80), x = VW / 2 - w / 2, y = VH - 236;
    panel(x, y, w, 128, 0.92);
    drawPerson(x + 58, y + 104, { color: d.npc.color, hat: d.npc.hat, dir: 1, walkT: t * 1.4, scale: 0.92 });
    ctx.textAlign = 'left'; ctx.font = '700 20px Georgia, serif'; ctx.fillStyle = '#ffd97a';
    ctx.fillText(`${d.npc.name} · ${d.npc.role}`, x + 112, y + 38);
    ctx.font = 'italic 600 19px Georgia, serif'; ctx.fillStyle = '#fff6e0';
    wrapText(`“${d.npc.lines[d.page]}”`, x + 112, y + 70, w - 140, 25);
    ctx.font = '700 14px Georgia'; ctx.fillStyle = '#bcd2e8'; ctx.textAlign = 'right';
    ctx.fillText(d.page < d.npc.lines.length - 1 ? 'E — continue ▸' : 'E — farewell ▸', x + w - 22, y + 112);
  }
  if (game.paused) overlay('Paused', 'The vale holds its breath.  P — resume · R — restart');
  if (game.won) {
    const secs = Math.round((performance.now() - game.startedAt) / 1000);
    overlay('✦ The Dawn Gate Wakes ✦', `Every beacon burns and the Lantern Road shines end to end.\nLevel ${player.level} · ${game.kills} foes felled · ${player.coins} coins · ${Math.floor(secs / 60)}m ${secs % 60}s\nKeep roaming the vale, or press R to play again.`);
  }
}
function wrapText(text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '', yy = y;
  for (const word of words) { const test = line ? `${line} ${word}` : word; if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = word; yy += lh; } else line = test; }
  ctx.fillText(line, x, yy);
}
function overlay(title, sub) {
  ctx.fillStyle = 'rgba(10,16,26,0.62)'; ctx.fillRect(0, 0, VW, VH);
  ctx.textAlign = 'center'; ctx.font = '700 52px Georgia, serif'; ctx.fillStyle = '#fff3d6';
  ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 14; ctx.fillText(title, VW / 2, VH * 0.4); ctx.shadowBlur = 0;
  ctx.font = 'italic 600 20px Georgia, serif'; ctx.fillStyle = '#ffe9a8';
  sub.split('\n').forEach((line, i) => ctx.fillText(line, VW / 2, VH * 0.4 + 46 + i * 30));
}

// ---------- scene ----------
function drawScene(t) {
  view.x = cam.x - VW / 2 + (shake ? rand(-shake, shake) : 0);
  view.y = cam.y - VH / 2 + (shake ? rand(-shake, shake) : 0);
  drawTerrain(t);
  // quest route dashes on the ground toward the objective
  const obj = objective();
  if (obj.target && !game.mapOpen) {
    ctx.strokeStyle = 'rgba(255,207,94,0.55)'; ctx.lineWidth = 5; ctx.setLineDash([16, 14]); ctx.lineDashOffset = -t * 60; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx(player.x), sy(player.y + 10));
    ctx.quadraticCurveTo(sx((player.x + obj.target.x) / 2), sy(Math.min(player.y, obj.target.y) - 120), sx(obj.target.x), sy(obj.target.y));
    ctx.stroke(); ctx.setLineDash([]);
  }
  // y-sorted world: decor, buildings, beacons, shards, people, creatures
  const drawables = [];
  for (const o of decor) if (onScreen(o.x, o.y, 220)) drawables.push({ y: o.y, f: () => drawDecor(o, t) });
  for (const b of buildings) if (onScreen(b.x, b.y, 460)) drawables.push({ y: b.y + (b.h || 0) / 2, f: () => drawBuilding(b, t) });
  for (const b of BEACONS) if (onScreen(b.x, b.y, 320)) drawables.push({ y: b.y + 12, f: () => drawBeacon(b, t) });
  for (const s of shards) if (!s.taken && onScreen(s.x, s.y, 160)) drawables.push({ y: s.y, f: () => drawShard(s, t) });
  for (const d of drops) if (onScreen(d.x, d.y, 80)) drawables.push({ y: d.y, f: () => {
    const bobY = sy(d.y) - 8 + Math.sin(t * 5 + d.x) * 3;
    if (d.kind === 'coin') { circle(sx(d.x), bobY, 8, '#ffd97a'); circle(sx(d.x), bobY, 5.4, '#ffb340'); ctx.font = '700 9px Georgia'; ctx.textAlign = 'center'; ctx.fillStyle = '#7a4a20'; ctx.fillText('¢', sx(d.x), bobY + 3.4); }
    else { ctx.font = '22px Georgia'; ctx.textAlign = 'center'; ctx.fillStyle = '#ff7a8a'; ctx.fillText('♥', sx(d.x), bobY + 7); }
  } });
  for (const n of NPCS) if (onScreen(n.x, n.y, 200)) drawables.push({ y: n.y, f: () => {
    drawPerson(sx(n.x), sy(n.y), { color: n.color, hat: n.hat, dir: n.dir, walkT: t * 1.6 + n.homeX, name: n.name, role: n.role });
    if (n.name === 'Elder Mira' && game.quest === 0) { const bobY = sy(n.y) - 138 + Math.sin(t * 4) * 6; circle(sx(n.x), bobY, 15, '#ffd97a'); ctx.font = '700 20px Georgia'; ctx.textAlign = 'center'; ctx.fillStyle = '#5e4028'; ctx.fillText('!', sx(n.x), bobY + 7); }
  } });
  for (const e of enemies) if (!e.dead && onScreen(e.x, e.y, 200)) drawables.push({ y: e.y, f: () => drawEnemy(e, t) });
  for (const c of critters) if (onScreen(c.x, c.y, 120)) drawables.push({ y: c.y, f: () => drawCritter(c, t) });
  if (!player.mounted && onScreen(horse.x, horse.y, 200)) drawables.push({ y: horse.y, f: () => { drawHorse(sx(horse.x), sy(horse.y), horse.dir, horse.gallopT, false); ctx.font = '700 13px Georgia'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(24,28,38,0.72)'; rr(sx(horse.x) - 52, sy(horse.y) - 108, 104, 20, 10); ctx.fill(); ctx.fillStyle = '#fff3d6'; ctx.fillText('Bramble · F to ride', sx(horse.x), sy(horse.y) - 94); } });
  drawables.push({ y: player.y + 2, f: () => drawPlayer(t) });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.f();
  for (const p of particles) circle(sx(p.x), sy(p.y), p.r * (1 - p.t / p.life), p.color);
  ctx.font = '700 17px Georgia, serif'; ctx.textAlign = 'center';
  for (const f of floaters) { ctx.globalAlpha = clamp(1.6 - f.t, 0, 1); ctx.fillStyle = f.color; ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 4; ctx.fillText(f.text, sx(f.x), sy(f.y)); }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  drawAtmosphere(t);
  if (game.mapOpen) drawWorldMap(t);
  else { drawMinimap(); drawHUD(t); }
}

// ---------- screenshot staging (?shot=…) and main loop ----------
// Real gameplay states, staged for the entry screenshots: village start, the world
// map mid-quest, a beacon lit at dusk, and the Dawn Gate finale.
if (SHOT === 'village') { game.time = 0.36; game.bannerT = 6; }
if (SHOT === 'map') {
  game.quest = 2; player.shards = 3; player.level = 4; player.coins = 23; game.kills = 11;
  shards.slice(0, 9).forEach((s) => { s.taken = true; });
  BEACONS[0].lit = true; BEACONS[1].lit = true;
  PLACES.forEach((p) => game.discovered.add(p.id));
  player.x = 2650; player.y = 2050; horse.x = 2580; horse.y = 2120; game.mapOpen = true; game.bannerT = 0;
}
if (SHOT === 'beacon') {
  game.quest = 2; player.shards = 2; player.level = 5; player.coins = 31; game.kills = 17;
  shards.slice(0, 8).forEach((s) => { s.taken = true; });
  BEACONS[1].lit = true; BEACONS[4].lit = true;
  player.x = 2090; player.y = 2410; horse.x = 1990; horse.y = 2500; player.dir = -1;
  game.time = 0.76; game.weather = 'fireflies'; game.banner = 'Lake Miren Beacon'; game.bannerSub = 'Two of five beacons burn — the vale is waking'; game.bannerT = 6;
  PLACES.forEach((p) => game.discovered.add(p.id));
}
if (SHOT === 'gate') {
  game.quest = 3; player.level = 7; player.coins = 58; game.kills = 29; player.shards = 1;
  shards.forEach((s) => { s.taken = true; }); BEACONS.forEach((b) => { b.lit = true; });
  player.x = 2650; player.y = 960; horse.x = 2540; horse.y = 1010;
  game.time = 0.8; game.weather = 'fireflies'; game.bannerT = 0; toast('All five beacons burn — wake the Dawn Gate (E)');
  PLACES.forEach((p) => game.discovered.add(p.id));
}
cam.x = player.x; cam.y = player.y;
statusEl.textContent = 'Emberfall Vale loaded. Talk to Elder Mira by the fountain.';
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  if (!game.paused && !game.mapOpen) update(dt);
  else if (game.bannerT > 0) game.bannerT -= dt;
  drawScene(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// Test hook for headless verification (state only, no cheats in normal play).
window.__emberfall = { player, game, BEACONS, shards, objective };
