# TWotW-VR

A blank test map where you play as a tripod, seen in third person. Runs in a web browser with three.js; there is nothing to install or build.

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
| Drag, Q / E | Look around |
| Scroll / pinch | Zoom |
| R | Reset |

Flying the probe:

| Input | Action |
| --- | --- |
| W A S D | Fly |
| Space / C | Up / down |
| Hold G | Grab a person, crate, barrel or car; let go to drop it |
| L | Probe lights |
| F | Return to the tripod |

There is a mirror ahead of the starting point to see the probe in.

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
| Grip | Launch the probe |
| A or X | Crouch / stand |
| B or Y | Reset |

| Flying the probe | Action |
| --- | --- |
| Left stick | Fly, towards where you look |
| Right stick | Smooth turn, up / down |
| Left trigger, held | Grab; let go to drop |
| Right trigger | Return to the tripod |
| A or X | Probe lights |

Browsers only allow VR on `https://` pages or `localhost`, so a standalone headset needs the game hosted online, for example on GitHub Pages. `SCALE` in `src/vr.js` sets how big the tripod feels: smaller is bigger.

## Files

- `src/locomotion.js`: the procedural walking. Speeds, heights and step timing are in `TUNE` at the top.
- `src/world.js`: the map. Add a `box(...)` or `ramp(...)` line and the legs will walk on it.
- `src/tripod.js`: the tripod model, built from code.
- `src/shell-profile.js`: head shell proportions, measured from the reference.
- `src/probe.js`: the probe model, flying, grabbing and the blue static. Speeds and ranges are in `PROBE` at the top.
- `src/heatray.js`: the heat rays, sparks and scorch marks.
- `src/props.js`: people and objects to grab.
- `src/mirror.js`: the mirror.
- `src/shapes.js`: shared model-building helpers.
- `src/vr.js`: VR mode and controllers.
- `src/main.js`: camera, input, lighting.
- `lib/`: three.js r180 (MIT).

## Credit

The tripod is a lightweight rebuild based on [Tripod 2005 Remake](https://sketchfab.com/3d-models/tripod-2005-remake-dbe63b2ce6444b0a8b7ea1cce6a68d4b) by [rwarxdbiches](https://sketchfab.com/rwarxdbiches), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/).
