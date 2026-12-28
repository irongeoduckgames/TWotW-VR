# TWotW-VR

A blank test map where you play as a tripod, seen in third person, or as a person on the ground. Runs in a web browser with three.js; there is nothing to install or build.

## Run it

Serve this folder and open http://localhost:8000 (opening `index.html` directly will not work, because browsers block modules on `file://`):

```bash
python3 -m http.server
```

## Controls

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

## VR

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

- `src/locomotion.js`: the procedural walking. Speeds, heights and step timing are in `TUNE` at the top.
- `src/world.js`: the map. Add a `box(...)` or `ramp(...)` line and the legs will walk on it.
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
- `src/main.js`: camera, input, lighting.
- `lib/`: three.js r180 (MIT).

## Credit

The tripod is a lightweight rebuild based on [Tripod 2005 Remake](https://sketchfab.com/3d-models/tripod-2005-remake-dbe63b2ce6444b0a8b7ea1cce6a68d4b) by [rwarxdbiches](https://sketchfab.com/rwarxdbiches), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/).

People use [Prisma 3D default human rig](https://sketchfab.com/3d-models/prisma-3d-default-human-rig-2bd4f1331ebf4ab989c9a9253184c71e) by [blackGuy](https://sketchfab.com/antoninabertolino40), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). Clothing colours and movement were added here.
