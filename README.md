# Poinçon

Your logo pressed into paper, suede or metal, and filmed under moving light. Blind embossing or foil, as a 3D mockup
video for your brand.

<p>
  <a href="docs/demo.mp4"><img src="docs/cover.jpg" width="540" alt="The Orrin logo as a flat file, then pressed in gold into oxblood suede and into letterpress paper"></a>
</p>

▶ [Watch the demo](docs/demo.mp4)

You give it an SVG. The mark keeps its exact edges because it comes from your file, not from an image model. Every
frame is path traced on your graphics card: soft shadows, light bouncing between the object and the backdrop, real
reflections on foil and metal. It all runs on your computer. Your logo is never uploaded and there is no account.

## Use it in the browser

You need [Node.js](https://nodejs.org) 22 or newer and Chrome or Edge.

```
git clone https://github.com/amirmushichge/poincon
cd poincon
node kit.mjs web
```

Open http://127.0.0.1:5381 and drop your logo. Pick the material, the object, the light and the camera, then press
the film. On a laptop with an RTX 4070, a 15-second draft takes about 10 seconds and the final cut at 60 frames a
second about 2 minutes. You save an MP4 in 9:16, 4:5 or 1:1 and a poster PNG.

## Or ask your coding agent

Poinçon is an agentic motion template (AMT): the agent builds the film for you. Open Claude Code, Codex or any coding
agent in an empty folder and say:

> Clone https://github.com/amirmushichge/poincon and make a Poinçon film with my logo ./logo.svg

The repo has a playbook for the agent ([AGENTS.md](AGENTS.md)). The agent:

1. checks your machine (Node, Chrome or Edge, ffmpeg) and asks before installing anything;
2. asks you up to three things: your logo, an optional brand name, the material;
3. shows six still frames as a contact sheet;
4. renders the film into `out/`.

[PROMPT.md](PROMPT.md) has the same request as a longer prompt you can paste.

## What you can change

| | |
|---|---|
| **Mark** | SVG, or PNG with a transparent background |
| **Name** | up to 12 letters under or next to the mark, in one of 14 bundled typefaces, plus a small second line |
| **Material** | oxblood suede, bone paper, black paper, brushed titanium, or your own (below) |
| **Finish** | blind press, or foil in champagne, gold, black, silver, copper, rose or any colour |
| **Object** | box, gift tube, business card, round tin, coaster, booklet, or a flat surface |
| **Light** | studio, raking, soft, spot, golden, gallery, window or garden shadows |
| **Camera** | editorial, orbit, push, rise, slide, still; drag the preview to set the last frame |
| **Format** | 9:16, 4:5 or 1:1, 3–14 seconds; several materials in one film with a white-line wipe |

## Your own material

Generate a flat, top-down photo of any fine material with an image model. The prompt is in
[prompts/plates.md](prompts/plates.md). Put the image in `plates/` and the agent adds it and checks it. Fine grain
works best: felt and cotton papers, suede, nubuck, brushed metal, fine leather.

## You'll need

- Node 22 or newer, Chrome or Edge. The agent's renders also need ffmpeg.
- A graphics card. Laptops with only built-in graphics work, several times slower.
- Nothing from npm. The kit has no dependencies.

## License

Code: GPL-3.0-or-later ([LICENSE](LICENSE)).
Typefaces: SIL Open Font License 1.1 ([assets/fonts/FONTS.md](assets/fonts/FONTS.md)).
[mp4-muxer](https://github.com/Vanilagy/mp4-muxer): MIT ([web/vendor](web/vendor)).
The bundled material images are free to use in your own films. The house Orrin is fictional.

Built by [Amir Mushich](https://amirmushich.com/lab/).
