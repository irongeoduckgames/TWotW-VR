# TWotW-VR

A survival game for 1 to 8 players, in the browser or in VR. Search the town for supplies, hide from the tripods and hold out until the last dawn, or play as a tripod and hunt the others. Made with three.js; there is nothing to install or build.

## Run it

Serve this folder and open http://localhost:8000 (opening `index.html` directly will not work, because browsers block modules on `file://`):

```bash
python3 -m http.server
```

VR and multiplayer need an `https://` page (such as GitHub Pages) or `localhost`.

## Play with friends

One player presses **Host a game** and shares the invite link or the 5-letter code. The others open the link or type the code. In a headset you can do this before pressing **Enter VR**, or in the VR menu: B hosts, Y lets you spell a code with the left stick, A joins. Friends can also join after the game has started.

The host's browser runs the game, so it ends if the host leaves. Browsers find each other through the free [PeerJS](https://peerjs.com) service and then connect directly, which means players' browsers can see each other's IP addresses. Some strict networks block direct connections.

## Rules

- A day lasts 4.5 minutes. Survive 2, 3 or 5 days and the tripods fall sick and die.
- Houses hold food, water and medkits. Barns and army posts hold grenades, axes and rockets. About once a day a crate with more comes down by parachute, marked with red smoke. Tripods notice it too.
- Tripods find you more easily when you run, stand in the open or carry a light at night. Indoors, crouching or in a bush you are harder to find, but a tripod may send its probe in.
- At no health you fall. A friend can help you up; if nobody does, you die and come back at the next dawn, if anyone is still alive then.
- Hit a probe with an axe to free whoever it holds. In the cage, hold the take button to break out, or use a grenade to bring the whole tripod down.
- A tripod has a shield and a hull. Two rockets wear the shield out; a grenade close to a foot drops it at once and stuns the tripod. Two more rockets on the hull bring it down.
- Walk up to a wreck within about 40 seconds and hold the take button to climb in. The tripod gets up and is yours: its rays do not hurt people, but they do hurt other tripods, and those will come for you. Hold the take button again to climb out, which leaves the tripod as a wreck. If it is destroyed you are thrown out. Another tripod replaces the one you took.
- Buildings break piece by piece where rays, feet, rockets and grenades hit them, and fall down once too much wall is gone. Falling pieces hurt. An axe gets through a wall in a few swings. Trees and poles fall over.

## Controls

| Survivor | Keyboard and mouse | VR |
| --- | --- | --- |
| Walk, run | W A S D, Shift | Left stick, hold it in |
| Look | Mouse | Head, right stick |
| Jump, crouch | Space, C | A, click the right stick or duck |
| Take, help up, break out | E | Right grip |
| Use what you hold | Click | Right trigger; swing and let go to throw |
| Choose an item | 1 to 7, scroll | B or Y |
| Torch | F | X |
| First or third person | V | |

| Tripod | Keyboard and mouse | VR |
| --- | --- | --- |
| Walk, run | W A S D, Shift | Left stick, hold it in |
| Look, zoom | Drag, scroll | Head, right stick |
| Heat rays | Hold G or right mouse button | Triggers |
| Crouch | C or Space | A or X |
| Launch probe, return | F | Right grip, right trigger |
| Grab, let go (probe) | G | Left trigger |
| Probe lights | L | A or X |
| Harvest | H | Left grip |
| Climb out (a tripod you took) | Hold E | Hold B or Y |

For seated VR, tick **Play VR seated** in the menu, press X in the VR menu, or hold the right stick in for a second while playing. You then see from standing height while sitting, and only the right stick crouches.

M mutes the sound. Touch screens get an on-screen stick and buttons.

## Test map (`sandbox.html`)

The original blank map, where you walk around as the tripod or a person.

| Input | Action |
| --- | --- |
| W A S D / arrows | Walk, relative to the camera |
| Shift | Run |
| C or Space | Crouch / stand |
| G or right mouse button | Fire the heat rays at the mouse |
| F | Launch the probe |
| H | Harvest a captive |
| P | Swap between the tripod and a person |
| Drag, Q / E | Look around |
| Scroll / pinch | Zoom |
| R | Reset |

Flying the probe:

| Input | Action |
| --- | --- |
| W A S D | Fly |
| Space / C | Up / down |
| G | Grab a person, crate, barrel or car; press again to let go |
| L | Probe lights |
| F | Return to the tripod. A person you are holding goes into the chamber; objects are dropped |

Playing as a person:

| Input | Action |
| --- | --- |
| W A S D | Walk |
| Shift | Run |
| Space | Jump |
| Hold C | Crouch |
| P | Back to the tripod |

The tripod wanders around on its own while you are on the ground.

There is a mirror ahead of the starting point to see the probe and yourself in.

Touch screens get an on-screen stick and buttons.

### Test map in VR

Open the game in a headset's browser (or in Chrome on a PC with a headset connected) and press **Enter VR**. The button only appears when a headset is available. You float behind the tripod and look around with your head.

| Controller | Action |
| --- | --- |
| Left stick | Walk, towards where you look |
| Left stick held in | Run |
| Right stick | Smooth turn, zoom |
| Right hand | Aim the tripod's head and heat rays |
| Triggers | Fire the left and right heat ray |
| Right grip | Launch the probe |
| Left grip | Harvest a captive |
| Right stick clicked | Swap between the tripod and a person |
| A or X | Crouch / stand |
| B or Y | Reset |

| Flying the probe | Action |
| --- | --- |
| Left stick | Fly, towards where you look |
| Right stick | Smooth turn, up / down |
| Left trigger | Grab; press again to let go |
| Right trigger | Return to the tripod |
| A or X | Probe lights |

| Playing as a person | Action |
| --- | --- |
| Left stick | Walk; hold it in to run |
| Right stick | Smooth turn |
| Your own hands and steps | Move the arms and body |
| Duck | Crouch |
| A or X | Jump |
| Right stick clicked | Back to the tripod |

Browsers only allow VR on `https://` pages or `localhost`, so a standalone headset needs the game hosted online, for example on GitHub Pages. `SCALE` in `src/vr.js` sets how big the tripod feels: smaller is bigger.

## Files

The game, in `src/game/`:

- `main.js`: starts everything; input, camera, network messages and drawing.
- `rules.js`: day and night, damage, supplies, winning and losing. Only the host runs it. Difficulty is in `LEVELS`.
- `brain.js`: how the computer's tripods search and attack.
- `machine.js`: one tripod in the game: walking, rays, probe, cages, shield and hull, getting back up.
- `crowd.js`: players, townspeople and cars.
- `survivor.js`: your own health, hunger and items.
- `town.js`: the town, and which pieces of a building hold up which. `debris.js`: flying and falling pieces. `supply.js`: parachute crates. `items.js`: supplies. `sky.js`: time of day and storms. `smoke.js`: smoke and dust. `sound.js`: all sounds, made in code. `hud.js`: on-screen text.
- `net.js`: rooms and connections.

Shared with the test map:

- `src/locomotion.js`: the procedural walking. Speeds, heights and step timing are in `TUNE` at the top.
- `src/world.js`: the test map. Add a `box(...)` or `ramp(...)` line and the legs will walk on it.
- `src/tripod.js`: the tripod model, built from code.
- `src/shell-profile.js`: head shell proportions, measured from the reference.
- `src/probe.js`: the probe model, flying, grabbing and the blue static. Speeds and ranges are in `PROBE` at the top.
- `src/heatray.js`: the heat rays, sparks and scorch marks.
- `src/chamber.js`: the baskets for captives, harvesting and the red weed.
- `src/human.js`: loads the human rig and works out its poses.
- `src/car.js`: the car models, built from code.
- `src/props.js`: how people and objects behave, including the playable person.
- `assets/human.glb`: the human rig.
- `src/mirror.js`: the mirror.
- `src/shapes.js`: shared model-building helpers.
- `src/vr.js`: VR mode and controllers.
- `src/main.js`: the test map's camera, input and lighting.
- `lib/`: three.js r180 and PeerJS 1.5.5 (both MIT).

## Credit

The tripod is a lightweight rebuild based on [Tripod 2005 Remake](https://sketchfab.com/3d-models/tripod-2005-remake-dbe63b2ce6444b0a8b7ea1cce6a68d4b) by [rwarxdbiches](https://sketchfab.com/rwarxdbiches), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/).

People use [Prisma 3D default human rig](https://sketchfab.com/3d-models/prisma-3d-default-human-rig-2bd4f1331ebf4ab989c9a9253184c71e) by [blackGuy](https://sketchfab.com/antoninabertolino40), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). Clothing colours and movement were added here.
