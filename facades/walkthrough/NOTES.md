# MIDEX walkthrough — build notes (for the next run)

Live: https://ahmed-fox873.github.io/seoul-midex/facades/walkthrough/
Repo path: `facades/walkthrough/` in `ahmed-fox873/seoul-midex`. The old demo at
`/facades/` must stay untouched.

## Build
```
cd /workspace/build
cat src/00_core.js src/05_world.js src/10_furniture.js src/20_buildingA.js \
    src/22_stairsA.js src/24_groundA.js src/26_firstA.js src/30_buildingB.js \
    src/35_garden.js src/60_controls.js > app.js
```
The `src/` files are concatenated in that order and share one module scope; only
`00_core.js` has an import. Textures live in `build/tex/` (sources in `/workspace/tex/`).

## Deploy
```
tools vault write-file --key password --name "GitHub deploy token — seoul-midex" \
  --return-channel app_chat --json      # gives /home/sandbox/.vault/.../password
cd /workspace && python3 deploy.py      # blobs -> tree -> commit -> ref, one commit
```
Pages takes ~60-90 s to serve a new commit; poll the URL until 200.

## Screenshots
```
/workspace/shot2.sh "390x844|shot=1&w=390&h=844&x=6.9&z=-7.2&yaw=0.9&pitch=-0.03|/tmp/a.png"
```
The page grabs its own canvas with `toDataURL` into `#png` and the script decodes it;
Chrome's own `--screenshot` does not capture this WebGL canvas. Query params:
`w,h` force size, `x,z,yaw,pitch,eye,lvl` place the camera, `shot=1` hides the HUD,
`noshadow=1` and `dbg=1` are diagnostics. One 1280x800 frame takes ~25-35 s under swiftshader.

## Geometry facts taken from the CAD
Both DXF files are **elevations, not plans**. FACE_R2000 = building A front,
FACADE2_R2000 = building B front. No dimensions, no units in either file.
Scale assumed 1 unit = 1/3 m (gives a 2.96 m door head).

Building A: 40.11 units wide = 13.37 m; storeys 13.4 / 9.53 / 9.53 / 9.53 units
(4.47 m then 3.18 m); parapet to 50.4. Two arcade arches 5.95 m wide, crown 4.05 m.
Per bay per floor: wide window 2.07 m (sill 0.95) + narrow arched window 1.02 m
(sill 0.63). Flank balconies 1.35 m deep with mashrabiya screens.
Building B: 74.83 units = 24.94 m, two storeys, central 5.6 m tower, hipped roof.

## Next (in the reference's order)
1. Dollhouse cutaway as the opening view: hide the upper-storey volume and roof,
   clip the wall materials at ~1.3 m, orbit camera above the courtyard at 45°.
   The upper storeys are currently built inline in `20_buildingA.js` (the `STOREYS`
   loop and the roof/balcony blocks) and are not in a group — collect them into a
   `UPPER` group first, then `.visible = false` for the dollhouse.
2. Room buttons that fly the camera: named anchors per room, eased position+yaw
   interpolation, then hand control back to the walker on first input.
3. Realism pass: sun patches through the arches, real AO instead of the blob decals,
   sky-reflecting glass (the upper windows currently read black), better foliage.
