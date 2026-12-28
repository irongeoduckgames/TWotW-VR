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
| Drag, Q / E | Look around |
| Scroll / pinch | Zoom |
| R | Reset |

Touch screens get an on-screen stick and buttons.

## Files

- `src/locomotion.js`: the procedural walking. Speeds, heights and step timing are in `TUNE` at the top.
- `src/world.js`: the map. Add a `box(...)` or `ramp(...)` line and the legs will walk on it.
- `src/tripod.js`: the tripod model, built from code.
- `src/shell-profile.js`: head shell proportions, measured from the reference.
- `src/main.js`: camera, input, lighting.
- `lib/`: three.js r180 (MIT).

## Credit

The tripod is a lightweight rebuild based on [Tripod 2005 Remake](https://sketchfab.com/3d-models/tripod-2005-remake-dbe63b2ce6444b0a8b7ea1cce6a68d4b) by [rwarxdbiches](https://sketchfab.com/rwarxdbiches), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/).
