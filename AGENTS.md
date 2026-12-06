# Poinçon — playbook for the agent

The user wants their logo debossed (or foil-stamped) into a premium object (a box lid on a studio backdrop), path traced like a luxury product film: area-light soft shadows, bounce light between lid and backdrop, real reflections on foil and metal, a bar light sweeping across them, thin-lens depth of field, motion blur, AgX filmic colour and a seamless loop. Your job is to fill `brief.json`, check the inputs and render. **Do not edit `template/`**: the look lives there and is tuned.

## 0. Machine

```
node kit.mjs doctor
```
Needs Node 22+, Google Chrome (or Edge) with a working GPU and ffmpeg. If something is missing, tell the user what it is and where it comes from, install it only after their yes, then run `doctor` again.

## 1. Brief — ask one question at a time

| Field | Ask | Rules |
|---|---|---|
| `logo` | "Send your logo as SVG." | Put it in `assets/logos/`. A simple, solid mark works best. Thin hairlines under ~1% of the frame width disappear. PNG with transparency also works, at least 1500 px wide. |
| `logo_mask` | rarely | `alpha` (transparent SVG/PNG) or `dark` (black mark on a white background). Detected automatically. |
| `wordmark` | "Should the brand name sit next to the mark? Up to 12 characters." | Empty = mark only. |
| `layout` | `row` (mark + name side by side), `stack` (name under the mark), `mark` (mark only) | Default `row`. |
| `plate` | Show `node kit.mjs plates` and ask for a mood. | Bundled: `oxblood-suede`, `bone-paper`, `black-paper`, `titanium-brushed` (procedural, any resolution). |
| `finish` | `blind` (pressed only) or `foil` (gold foil in the pressed area) | Foil looks best on felt, suede and leather. |
| `foil_color` | only for foil | `champagne`, `gold`, `black` (gloss black, best on black card), `silver`, `copper`, or any hex. |
| `logo_width` | rarely | 0.15–0.8 of the frame width, default 0.62. |
| `format` | `9:16`, `4:5` or `1:1` | Default `9:16`. |
| `duration` | 3–14 s | Length of the last material, including the loop wipe. Default 4.6. |
| `subline` | rarely | A small second line in wide tracking under the name, e.g. `Atelier`. |
| `logo_y` | rarely | Vertical position, default 0.46 (optical centre, slightly above the middle). |

Write only the fields that differ from defaults into `brief.json`.

**Showcase (several materials in one video).** If the user wants to show the mark on 2–4 materials, use `sequence` instead of `plate`/`finish`:

```json
{ "sequence": [ {"plate":"oxblood-suede","finish":"foil","foil_color":"champagne"}, {"plate":"bone-paper","finish":"blind"}, {"plate":"black-paper","finish":"foil","foil_color":"black"}, {"plate":"titanium-brushed","finish":"blind"} ] }
```

**Object** (`"object"`). Ask "What should the mark be pressed into?" only if the user hasn't said. Sizes are in frame heights (the frame is 1 tall); flat objects can also take `ratio` (width / height) and `size` (1 = fills the frame like the default box). Every object stands on a tone-on-tone backdrop (`backdrop` hex per plate or per sequence item).

| `shape` | What it is | Options (defaults) |
|---|---|---|
| `box` (default) | A rigid box lying flat, mark on the lid | `w` 0.86, `h` 0.8 (fractions of the frame's width/height) or `ratio`; `thickness` 0.05 (a cube: `ratio` 1, `thickness` ≈ 0.45); `lid` 0 (height of a separate lid section, e.g. 0.02; the base sits slightly inside it); `overhang` 0.004; `corner` 0.022; `edge` 0.0035 |
| `tube` | A standing round tube, like a whisky gift tube; the mark wraps onto its side | `radius` 0.15, `height` 0.92, `lid` 0.2 (0 = no lid), `base` 0 (height of a ring at the bottom), `trim` `same` / `silver` / `gold` / `gloss-black` / `matte-black` (finish of the lid and base ring) |
| `card` | A business card, invitation or square card lying flat | `ratio` 0.647 (55 × 85), 0.709 (A6), 1; `thickness` 0.0045 (0.011 = thick duplex); `count` 1–3 (a small stack); `edge_color` hex (painted edges) |
| `tin` | A round tin or round box lying flat, mark on the lid | `thickness` 0.12, `lid` 0.045 (0 = no lid), `overhang` 0.005 |
| `coaster` | A round card (letterpress coaster) | `thickness` 0.012 (0.02 = thick), `count` 1–3, `edge_color` hex |
| `book` | A booklet or hardcover notebook: covers and a page block | `thickness` 0.05, `cover` 0.0065 (0.0025 = softcover), `inset` 0.007 (how far the pages sit inside the covers) |

`"object": false` = an endless surface: the material fills the frame and runs past its edges. Box, booklet and tube get a blind-debossed hairline (a frame on flat lids, two rings on a tube); `frame_line`: `false` removes it.

**Camera** (`"camera"`). Shots are defined around the face that carries the mark, so every preset works on every object:
- `editorial` (default): every material gets its own shot. Macro hook on the mark with a light flash → glide along the edge → macro across the mark → frontal poster, then a wipe back to the first frame so the video loops seamlessly (`"loop": false` to stop on the poster).
- `orbit` (a slow turn around the object), `push` (calm push from wide to close), `rise` (from a low macro up to the poster), `slide`, `static`, `flyover`, `flat` (top-down; flat objects only).
- `poster_view`: `{tilt, yaw, dist, tx, ty, roll, ap}` replaces the final frame of any preset (the web page sets it when the user turns the object on the preview).
- With `camera_keys`, `"loop": true` wipes back to the first frame too: end the keys with the first key again at `duration` and give `poster_time` (the poster key's time).

Advanced: `fov` (default 30; 40 = wide, 20 = long lens), `aperture` (default 0.03, higher = more blur), `camera_keys` (list of `{t, tilt, yaw, roll, dist, tx, ty, ap}`), `bloom` (0.3), `grain` (0.012).

**Light** (`"light"`): `{ "preset": "studio" }` (default), `raking` (low, deep shadows in the press), `soft` (big soft window), `spot` (a pool of light in the dark), `golden` (warm, low, cool rim), `gallery` (neutral daylight), `still` (no moving key). Any field overrides the preset: `az` (where the key comes from around the mark, degrees: 180 = left; default 175, tube 156), `travel` (how far it moves during a shot, 0 = still), `el0` / `el1` (height above the surface at the start / after the reveal), `size` (softness, 0.45), `key` (brightness ×1), `temp` (kelvin), `bar` (the white sweep, 9), `rim` (4), `ceiling` (fill, 0.06), `pool` / `pool_width` (spot strength / width ×1), `exposure`.

**Render quality.** Every frame is path traced: `passes` (default 32) × `spp` (default 4) samples per pixel, each pass a different instant inside the shutter (`shutter` 0.5 = 180°, gives motion blur). About 0.4 s per frame on a desktop GPU, so the 15.4 s showcase (924 frames at 60 fps) takes about 6 minutes; an integrated laptop GPU is several times slower. For quick checks use `node kit.mjs frame --t …` or lower `passes` to 8 in the brief, and go back to 32 for the final. Light: `key` (150), `key_size` (0.45, bigger = softer shadows), `bar` (9), `rim` (4), `ceiling` (0.06), `exposure` (1). Colour: `saturation` (1.12), `punch` (1.12).

Each next material is revealed from the left behind a thin white line, like a before/after slider, and its light reveal starts at that moment. `segment` (default 3.6 s) is the time between wipes, `wipe` (default 1.1 s) the wipe length, `line_width` (default 3 px at 1080) the line. `duration` is the length of the last material.

## 2. Own plate (optional, makes it theirs)

The user can generate their own material plate. Give them the prompt from `prompts/plates.md`, changing only `[MATERIAL]` and `[COLOUR]`. They put the image into `plates/`, you add an entry to `plates/plates.json` with the closest material type (`soft`, `paper`, `card`, `leather`, `metal`, `stone`, `snow`), a `backdrop` hex (a darker tone of the same colour reads most premium) and optionally `tint_plate` ([r,g,b] multiplier to deepen the colour), then run:

```
node kit.mjs check-plate plates/<file>.png
```

Then **look at the image yourself**:
- flat surface seen straight on, no folds, no perspective;
- no text, logos or objects;
- grain clearly finer than the logo's strokes. Big pebbles or coarse stone make the mark unreadable;
- clean and new, no dust, no yellow cast.

If it fails, say what to change in the prompt and ask them to regenerate.

## 3. Preview, then render

```
node kit.mjs stills            # 6 frames → out/stills.jpg, look at it
node kit.mjs render            # → out/poincon.mp4, 60 fps, path traced (~6 min for 15.4 s on a desktop GPU)
node kit.mjs frame --t 0.5,5,13   # chosen full-size frames → out/frame-<t>.png
```
One-off variants without editing the brief: `--brief '{"plate":"titanium","finish":"blind"}' --out out/titanium.mp4`.

Before you hand it over, open `out/stills.jpg` and check:
1. the mark is clearly readable from the third frame on;
2. no part of the mark is cut by the frame;
3. the poster frame (near the end) is lit and the whole lid is inside the frame.

If the mark is hard to read: raise `logo_width`, switch the plate to a finer one, or set `"depth": 1.3`.

## Rules

- No network calls besides installing missing tools the user agreed to. No keys or accounts. Never upload the user's logo.
- Never change files in `template/` unless the user explicitly asks for a code change. `web/` (the zero-install page, `node kit.mjs web`) imports `template/qm.js` too, so a change there changes both.
- The bundled plates are for the user's own work under the licence in `README.md`.
