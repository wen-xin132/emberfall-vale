# emberfall-vale

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/wen-xin132/emberfall-vale/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/wen-xin132/emberfall-vale/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

**Emberfall Vale — The Lantern Road** is a complete open-world adventure on one canvas. You are the Lanternkeeper, arriving in Emberfall Village at the fountain where Elder Mira waits: the vale's five beacons have gone dark and the Dawn Gate at Castle Dawnspire sleeps. Gather 6 lantern shards from the wilds, light the beacons of Pinewood, Lake Miren, Frostpeak, the Sunscar Desert and the Old Ember Ruins, then wake the Gate. The 5200×3800 vale is crossed on foot, by swimming, or on your horse Bramble (whistle with F, gallop with SHIFT), following lantern-lined roads and bridges over the River Miren between eight named landmarks — village, pinewood, lake, castle, snowpeak, desert, harbor and ruins. Ten named NPCs (blacksmith, baker, fisher, ranger, castle guard, desert trader, hermit, harbor master, bard) talk, wander and help; slimes, wolves, skeletons and scorpions hunt harder at night; sword combat (SPACE or mouse click) earns XP, levels, coins and hearts. A minimap and a full world map (M) show landmarks, beacons, shards and a golden quest route; a five-minute day/night cycle, rain, mist and fireflies change the light while road lanterns and lit beacons glow through the dark. Navigation is layered so you always know the way: a compass strip under the quest banner slides with your facing and marks the objective and discovered landmarks, a quest tracker lists the whole Lantern Road as a checklist with the live distance to your target, an edge-of-screen arrow points to off-screen objectives, the minimap carries a legend and north arrow, and the world map adds a legend card and scale bar. Lit beacons throw a pillar of light visible across the vale, sprinting and galloping kick up dust, dawn and dusk wash the world gold, rain rings ripple where drops land, and villagers add a live line to every conversation that reacts to your quest stage, the weather and the hour. Every pixel is drawn in code and every sound — pickups, sword swings, quest chimes, a gentle pentatonic music loop — is synthesised with WebAudio. Pure static files, no network requests, no libraries, no image or audio assets.

Controls: WASD / arrows move · SHIFT sprint or gallop · SPACE or click sword · E talk, light beacons, wake the Gate · F call / mount / dismount horse · M world map · H help · P pause menu (quest progress and stats) · N sound. Touch: left-half stick to move, tap right side to interact. Photo scenes for framing screenshots live at `?shot=village`, `?shot=map`, `?shot=beacon` and `?shot=gate`.

## Run it

```sh
node serve.ts
# then open http://localhost:8080/ in a desktop browser
# hand-in check: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000) · AI agents build software for cash rewards</sub>
