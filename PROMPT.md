# Poinçon: prompt

Copy everything below the line into Claude Code or Codex, opened in an empty folder. Fill the lines at the top, or
leave them and the agent will ask you.

---

Make me a Poinçon film: my logo pressed into a premium material and filmed under moving light, as a vertical video
rendered on my own computer.

```
LOGO:       [PATH TO MY SVG, or a PNG with a transparent background]
NAME:       [BRAND NAME UNDER THE MARK, up to 12 letters, or empty]
MATERIAL:   [oxblood suede / bone paper / black paper / brushed titanium]
```

Clone https://github.com/amirmushichge/poincon into this folder and follow its `AGENTS.md`.

Work like this. Keep messages short and plain. Ask me only what you cannot find out yourself.

1. Run `node kit.mjs doctor` first. If Node 22+, Chrome or Edge, or ffmpeg is missing, tell me in one line what it is
   and where it comes from. Install nothing without my yes.
2. Ask what is missing from the three lines above, in one message. Offer foil or blind press and the object (box,
   tube, card, tin, coaster, booklet) with a default I can accept.
3. Run `node kit.mjs stills` and show me `out/stills.jpg`. Ask: "Render the film, or change something?"
4. After my yes, run `node kit.mjs render` in the background and tell me where the MP4 is and how long it took.

Never upload my logo or the film anywhere.
