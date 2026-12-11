// Poinçon — a logo debossed or foil-stamped into a real object (a box lid on a studio backdrop),
// path traced like a product film: area lights, bounce light, real reflections, depth of field, motion blur. Everything that makes it look premium
// lives here. Users only change brief.json and add files.

// Used two ways: template/index.html calls boot() (the kit renders through it), and the web page imports
// createQM() to render a user's logo in their own browser. Both run the same code below.
const ROOT_DEFAULT = '../';

const FORMATS = { '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080] };

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeSine = t => -(Math.cos(Math.PI * t) - 1) / 2;
const rad = d => (d * Math.PI) / 180;

async function loadJSON(path) {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`cannot load ${path}`);
  return r.json();
}

// decoded plates are kept between renders (the web page rebuilds the renderer when the user changes a choice)
const imageCache = new Map();
function loadImageCached(src) {
  if (!imageCache.has(src)) imageCache.set(src, loadImage(src).catch(e => { imageCache.delete(src); throw e; }));
  return imageCache.get(src);
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(`cannot load image ${src}`));
    im.src = src;
  });
}

async function loadSVG(path) {
  if (!/\.svg$/i.test(path)) return loadImage(path); // PNG/WebP logos with transparency
  const txt = await (await fetch(path, { cache: 'no-store' })).text();
  const blob = new Blob([txt], { type: 'image/svg+xml' });
  return loadImage(URL.createObjectURL(blob));
}

// ---------- mask and height field (CPU, once) ----------

function boxBlur(src, w, h, r, passes = 3) {
  let a = src, b = new Float32Array(w * h);
  r = Math.max(1, Math.round(r));
  const norm = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += a[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc * norm;
        acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    const c = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        c[y * w + x] = acc * norm;
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
    a = c;
  }
  return a;
}

// The mark is rasterised only inside its own bounding box, at FS× the output density, so the camera can
// go macro on the mark without soft edges. Returns the mask and where it sits in frame space (0..1, y up).
const fontCache = new Map();
async function loadWordFont(url) {
  if (!fontCache.has(url)) {
    const fam = 'QMWord' + (fontCache.size + 1);
    const ff = new FontFace(fam, `url(${url})`, { weight: '100 900' });
    fontCache.set(url, ff.load().then(f => { document.fonts.add(f); return fam; }));
  }
  return fontCache.get(url);
}
async function buildMask(brief, W, H, src) {
  const logo = src.logoURL ? await loadImage(src.logoURL) : brief.logo ? await loadSVG(src.root + brief.logo) : null;
  const word = brief.uppercase ? (brief.wordmark || '').trim().toUpperCase() : (brief.wordmark || '').trim();
  const sub = (brief.subline || '').trim().toUpperCase();
  const layout = word ? (brief.layout || 'row') : 'mark';
  let FAM = 'sans-serif';
  if (word || sub || brief.pattern === 'letters') FAM = await loadWordFont(src.fontURL || `${src.root}assets/fonts/${brief.font || 'InterTight.ttf'}`);
  const mc = document.createElement('canvas').getContext('2d');
  const weight = brief.font_weight || 500;
  const measure = (txt, px, tracking, wt = weight) => {
    mc.font = `${wt} ${px}px ${FAM}`; mc.letterSpacing = `${tracking * px}px`;
    const m = mc.measureText(txt);
    return { w: m.width - tracking * px, cap: m.actualBoundingBoxAscent };
  };

  const groupW = W * clamp(brief.logo_width ?? 0.62, 0.15, 0.8);
  const markAR = logo ? (logo.naturalWidth || 200) / (logo.naturalHeight || 200) : 1;
  const cx = W / 2, cy = H * (brief.logo_y ?? 0.46);   // optical centre sits a touch above the middle
  const refPx = 100;
  const wm = word ? measure(word, refPx, brief.tracking ?? 0) : null;

  let mark = null, text = null;
  if (layout === 'mark' || !word) {
    const mw = groupW * 0.62;
    mark = { x: cx - mw / 2, y: cy - mw / markAR / 2, w: mw, h: mw / markAR };
  } else if (layout === 'row') {
    const k = 1.55, gapK = 0.32;
    const s = groupW / (k * wm.cap * markAR + gapK * k * wm.cap + wm.w);
    const markH = k * wm.cap * s, markW = markH * markAR, gap = gapK * markH;
    const x0 = cx - groupW / 2;
    mark = { x: x0, y: cy - markH / 2, w: markW, h: markH };
    text = { px: refPx * s, x: x0 + markW + gap, y: cy + (wm.cap * s) / 2, align: 'left', w: wm.w * s, cap: wm.cap * s };
  } else { // stack
    const mw = groupW * 0.42, mh = mw / markAR;
    const s = (groupW * 0.8) / wm.w;
    const gap = mh * 0.38;
    const top = cy - (mh + gap + wm.cap * s) / 2;
    mark = { x: cx - mw / 2, y: top, w: mw, h: mh };
    text = { px: refPx * s, x: cx, y: top + mh + gap + wm.cap * s, align: 'center', w: wm.w * s, cap: wm.cap * s };
  }
  // optional small second line in wide tracking under everything
  let subl = null;
  if (sub) {
    const bottom = text ? text.y : mark.y + mark.h;
    const px = (text ? text.px * 0.3 : mark.h * 0.085);
    const sm = measure(sub, px, 0.42, 500);
    subl = { px, x: cx, y: bottom + (text ? text.cap * 1.25 : mark.h * 0.22) + sm.cap, w: sm.w, cap: sm.cap };
  }

  // bounding box of everything, with margin for the blurs and the lip
  let x0 = mark.x, y0 = mark.y, x1 = mark.x + mark.w, y1 = mark.y + mark.h;
  for (const t of [text, subl]) {
    if (!t) continue;
    const tx0 = t.align === 'left' ? t.x : t.x - t.w / 2;
    x0 = Math.min(x0, tx0); x1 = Math.max(x1, tx0 + t.w);
    y0 = Math.min(y0, t.y - t.cap * 1.3); y1 = Math.max(y1, t.y + t.cap * 0.4);
  }
  const m = W * 0.05;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W, x1 + m); y1 = Math.min(H, y1 + m);
  let FS = brief.field_scale ?? 4;
  FS = Math.min(FS, 4096 / (x1 - x0), 4096 / (y1 - y0));
  const fw = Math.round((x1 - x0) * FS), fh = Math.round((y1 - y0) * FS);

  const cv = document.createElement('canvas');
  cv.width = fw; cv.height = fh;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.setTransform(FS, 0, 0, FS, -x0 * FS, -y0 * FS);
  g.clearRect(x0, y0, x1 - x0, y1 - y0);
  if (logo) g.drawImage(logo, mark.x, mark.y, mark.w, mark.h);
  g.fillStyle = '#000';
  g.textBaseline = 'alphabetic';
  if (text) {
    g.font = `${weight} ${text.px}px ${FAM}`;
    g.letterSpacing = `${(brief.tracking ?? 0) * text.px}px`;
    g.textAlign = text.align;
    // letterSpacing adds trailing space; shift centred text back by half of it
    g.fillText(word, text.x + (text.align === 'center' ? (brief.tracking ?? 0) * text.px / 2 : 0), text.y);
  }
  if (subl) {
    g.font = `${weight} ${subl.px}px ${FAM}`;
    g.letterSpacing = `${0.42 * subl.px}px`;
    g.textAlign = 'center';
    g.fillText(sub, subl.x + 0.21 * subl.px, subl.y);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const a = g.getImageData(0, 0, fw, fh).data;
  const M = new Float32Array(fw * fh);
  // Logos with an opaque background (black mark on a white square) use darkness, not alpha.
  let dark = brief.logo_mask === 'dark';
  if (brief.logo_mask == null && logo) {
    const px = g.getImageData(Math.round((mark.x - x0) * FS + 3), Math.round((mark.y - y0) * FS + 3), 1, 1).data;
    dark = px[3] > 200 && px[0] + px[1] + px[2] > 600;
  }
  for (let i = 0; i < fw * fh; i++) {
    const al = a[i * 4 + 3] / 255;
    M[i] = dark ? al * (1 - (a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2]) / 765) : al;
  }
  return { M, fw, fh, FS, rect: [x0 / W, 1 - y1 / H, (x1 - x0) / W, (y1 - y0) / H], FAM, word };
}

// A blind pattern pressed shallow into the whole surface behind the mark: giant letters of the name, or rings.
// Returns a height field over the frame (0..1), or null.
function buildPattern(brief, W, H, FAM, word) {
  const kind = brief.pattern;
  if (kind !== 'letters' && kind !== 'circles') return null;
  const pw = Math.round(W / 2), ph = Math.round(H / 2);
  const c = document.createElement('canvas'); c.width = pw; c.height = ph;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.strokeStyle = '#000';
  if (kind === 'letters') {
    const letters = (word || brief.wordmark || 'P').replace(/\s+/g, '').toUpperCase() || 'P';
    const size = ph * 0.3;
    g.font = `${brief.font_weight || 400} ${size}px ${FAM}`;
    g.textBaseline = 'alphabetic';
    // a loose grid of giant capitals running off every edge
    let i = 0;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) {
        const ch = letters[i++ % letters.length];
        const x = (col - 0.25 + (row % 2) * 0.5) * pw * 0.42;
        const y = (row + 0.85) * ph * 0.29 - ph * 0.05;
        g.fillText(ch, x, y);
      }
    }
  } else {
    const cx = pw * 0.5, cy = ph * (brief.logo_y ?? 0.46);
    g.lineWidth = pw * 0.006;
    for (const [dx, r] of [[-0.06, 0.36], [0.06, 0.4]]) { g.beginPath(); g.arc(cx + dx * pw, cy, r * pw, 0, Math.PI * 2); g.stroke(); }
  }
  const a = g.getImageData(0, 0, pw, ph).data;
  const M = new Float32Array(pw * ph);
  for (let i = 0; i < pw * ph; i++) M[i] = a[i * 4 + 3] / 255;
  const Hf = boxBlur(M, pw, ph, Math.max(1, pw * 0.0025), 2);
  const out = new Float32Array(pw * ph);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) out[y * pw + x] = Hf[(ph - 1 - y) * pw + x];
  return { data: out, w: pw, h: ph };
}

// ---------- WebGL: a small progressive path tracer ----------
// The set is tiny (one lid, one backdrop, four studio lights), so every frame is path traced:
// area-light soft shadows, one bounce of coloured light between lid and backdrop, GGX reflections
// that see the real set, thin-lens depth of field, and motion blur from sub-frames.

const VS = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;

const FS_TRACE = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 vUv; out vec4 o;
uniform sampler2D uAcc, uPlate, uField, uPattern;
uniform float uPatOn, uPatDepth;                 // blind pattern behind the mark
uniform int uGobo; uniform float uGoboK, uGoboT; // light through a window (1) or leaves (2)
uniform int uFirst, uSpp, uSampleBase, uSteps, uVisSteps, uTwo, uFour;   // loop limits come from uniforms so the D3D compiler can't unroll them
uniform vec2 uRes, uPlateSize, uFieldSize, uFMin, uFSpan;
uniform float uPlateK;   // tube: plate scale that makes the material close seamlessly around the back
uniform float uDepth, uDepthPx, uPress, uFloor, uAO, uShadowK, uPool, uPoolPos, uPoolW, uFoilMix, uFoilMetal, uFoilRough,
              uDetail, uSheen, uLip, uRag, uSpecF0, uRough, uProc, uThick, uObjOn, uFrameIn, uFrameW, uFrameD, uFlat,
              uKeyI, uBarI, uRimI, uCeilI, uTanH, uFocus, uLensR, uSideK, uClampL;
uniform vec3 uFillC, uFillU, uFillV; uniform float uFillI;   // a white reflector card opposite the key (0 = none)
uniform vec3 uTint, uFoilF0, uMetal, uBackdrop, uKeyC, uKeyU, uKeyV, uBarC, uBarU, uBarV, uRimC, uRimU, uRimV,
             uKeyCol, uRimCol, uL, uCamPos, uCamR, uCamU, uCamF;
uniform vec4 uObj;   // half width, half height, corner radius, edge radius (plate units: frame height = 1)
// object shape: 0 endless surface, 1 slab (box, card, booklet), 2 standing tube
uniform int uCards, uTrim;   // SHAPE and SLAB are compile-time defines (one program per object family)   // slab: 0 single, 1 box with lid, 2 booklet, 3 card stack; tube trim: 0 same, 1 silver, 2 gold, 3 gloss black, 4 matte black
uniform vec4 uLid;    // box lid: height, overhang
uniform vec4 uBook;   // booklet: cover thickness, page inset
uniform vec4 uTube;   // tube: radius, height, lid height, lid/base overhang
uniform vec4 uTube2;  // tube: base ring height, label centre height, groove ring offset
uniform vec3 uEdgeCol; uniform float uEdgeOn;   // painted card edges
uniform float uFloorZ, uTopZ, uCycY;            // floor height, top of the object, back wall of a seamless sweep (0 = none)

#define PI 3.14159265359
float lum(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }
vec3 lin(vec3 c){ return pow(max(c, 0.), vec3(2.2)); }
uint pcg(uint v){ uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
// low-discrepancy samples: an R2 sequence per pixel, rotated by a fixed per-pixel offset.
// The same pattern every frame, so leftover noise reads as fine static grain, never as crawling noise.
vec2 qmc(int dim, int i){
  uint h = pcg(uint(gl_FragCoord.x) + pcg(uint(gl_FragCoord.y) + pcg(uint(dim) * 7919u)));
  vec2 off = vec2(float(h >> 8) / 16777216., float(pcg(h) >> 8) / 16777216.);
  return fract(off + float(i) * vec2(0.7548776662, 0.5698402910));
}
float hash(vec2 p){ p = mod(p, 289.); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
}
float brushed(vec2 p, float fp){
  float acc = 0., amp = 0.5, tot = 0., fy = 800.;
  for (int k = 0; k < 5; k++) {
    float aa = smoothstep(0.9, 0.3, fy*fp);
    acc += amp*aa*(vnoise(vec2(p.x*fy*0.02 + float(k)*17.3, p.y*fy)) - 0.5);
    tot += amp; fy *= 2.13; amp *= 0.66;
  }
  return acc/tot;
}

// ---- geometry ----
float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.)) + min(max(q.x,q.y),0.) - r; }
// a rounded rectangle extruded between z0 and z1, with a rounded edge e
float sdSlab(vec3 p, vec2 hs, float r, float e, float z0, float z1){
  float hT = (z1 - z0) * 0.5;
  e = min(e, hT * 0.95);
  vec2 w = vec2(sdRR(p.xy, hs - e, max(r - e, 1e-4)), abs(p.z - (z0 + z1) * 0.5) - (hT - e));
  return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - e;
}
// an upright cylinder between z0 and z1 with a rounded edge e
float sdCyl(vec3 p, float r, float z0, float z1, float e){
  e = min(e, (z1 - z0) * 0.45);
  vec2 d = vec2(length(p.xy) - (r - e), abs(p.z - (z0 + z1) * 0.5) - ((z1 - z0) * 0.5 - e));
  return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - e;
}
mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// part: slab 0 = top section (carries the mark), 1 = base / pages / cards below, 2 = back cover;
//       tube 0 = body, 1 = lid, 2 = base ring
float sdObjP(vec3 p, out int part){
  part = 0;
  float e = uObj.w;
#if SHAPE == 2
  float r = uTube.x, H = uTube.y, lh = uTube.z, ov = uTube.w, bh = uTube2.x;
  float d = sdCyl(p, r, bh > 0. ? bh * 0.5 : 0., lh > 0. ? H - lh * 0.5 : H, e);
  if (lh > 0.) { float dl = sdCyl(p, r + ov, H - lh, H, e); if (dl < d) { d = dl; part = 1; } }
  if (bh > 0.) { float db = sdCyl(p, r + ov, 0., bh, e); if (db < d) { d = db; part = 2; } }
  return d;
#else
  float T = uThick;
#if SLAB == 1
  float lh = uLid.x, ov = uLid.y;
  float d = sdSlab(p, uObj.xy, uObj.z, e, -lh, 0.);
  float db = sdSlab(p, uObj.xy - ov, max(uObj.z - ov, 0.002), e, -T, -lh + 2. * e);
  if (db < d) { d = db; part = 1; }
  return d;
#elif SLAB == 2
  float bt = uBook.x, ins = uBook.y;
  float d = sdSlab(p, uObj.xy, uObj.z, e, -bt, 0.);
  float dp = sdSlab(p, uObj.xy - ins, max(uObj.z - ins, 0.002), e * 0.4, -T + bt - e, -bt + e);
  float db = sdSlab(p, uObj.xy, uObj.z, e, -T, -T + bt);
  if (dp < d) { d = dp; part = 1; }
  if (db < d) { d = db; part = 2; }
  return d;
#else
  float d = sdSlab(p, uObj.xy, uObj.z, e, -T, 0.);
#if SLAB == 3
  float d1 = sdSlab(vec3(rot2(0.13) * (p.xy - vec2(0.03, -0.045)), p.z), uObj.xy, uObj.z, e, -2. * T, -T);
  if (d1 < d) { d = d1; part = 1; }
  if (uCards > 2) {
    float d2 = sdSlab(vec3(rot2(-0.1) * (p.xy - vec2(-0.045, 0.028)), p.z), uObj.xy, uObj.z, e, -3. * T, -2. * T);
    if (d2 < d) { d = d2; part = 1; }
  }
#endif
  return d;
#endif
#endif
}
float sdObj(vec3 p){ int pt; return sdObjP(p, pt); }
// the floor, curving up into a back wall for standing objects (a seamless studio sweep)
float sdFloor(vec3 p){
  float f = p.z - uFloorZ;
#if SHAPE == 2
  float w = uCycY - p.y, k = 0.6;
  float h = clamp(0.5 + 0.5 * (w - f) / k, 0., 1.);
  return mix(w, f, h) - k * h * (1. - h);
#else
  return f;
#endif
}
float scene(vec3 p){ return min(sdObj(p), sdFloor(p)); }
// tetrahedral normal in a loop: one inlined copy of the object instead of six
vec3 objNormal(vec3 p){
  vec3 n = vec3(0.);
  for (int i = 0; i < uFour; i++) {
    vec3 e = 0.5773 * (2. * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.);
    n += e * sdObj(p + e * 2e-5);
  }
  return normalize(n);
}
vec3 floorNormal(vec3 p){
#if SHAPE != 2
  return vec3(0., 0., 1.);
#endif
  vec2 h = vec2(1e-4, 0.);
  return normalize(vec3(sdFloor(p+h.xyy)-sdFloor(p-h.xyy), sdFloor(p+h.yxy)-sdFloor(p-h.yxy), sdFloor(p+h.yyx)-sdFloor(p-h.yyx)));
}
// kind from trace: 0 hero face (fast path), 1 object (classified later), 2 floor / backdrop
float trace(vec3 ro, vec3 rd, out int kind, out int part){
  kind = -1; part = 0;
  if (uObjOn < 0.5) { if (rd.z >= 0.) return -1.; kind = 0; return -ro.z / rd.z; }
  float t = 0.;
#if SHAPE == 1
  if (ro.z > 1e-4) {
    if (rd.z >= 0.) return -1.;
    float t0 = -ro.z / rd.z;
    vec3 P0 = ro + rd * t0;
    if (sdRR(P0.xy, uObj.xy, uObj.z) < -uObj.w * 1.5) { kind = 0; return t0; }
    t = max(t0 - 3. * uObj.w / max(-rd.z, 0.05), 0.);
  }
#endif
  for (int i = 0; i < uSteps; i++) {
    vec3 p = ro + rd * t;
    int pt; float dob = sdObjP(p, pt), dfl = sdFloor(p);
    float d = min(dob, dfl);
    if (d < 1e-5 * (1. + t)) {
      if (dob < dfl) { kind = 1; part = pt; } else kind = 2;
      return t;
    }
    if (p.z > uTopZ + 1e-3 && rd.z > 0. && (uCycY <= 0. || rd.y < 0.)) return -1.;
    t += d;
    if (t > 20.) return -1.;
  }
  return -1.;
}
vec3 hitNormal(vec3 P, int kind){
  if (kind == 2) return floorNormal(P);
  if (kind == 0) return vec3(0., 0., 1.);
  return objNormal(P);
}
// final surface kind: 0 hero face (mark), 1 material without the mark, 2 backdrop, 3 page block, 4 tube trim
int classify(int kind, int part, vec3 N){
  if (kind != 1) return kind;
#if SHAPE == 2
  if (part == 0) return abs(N.z) < 0.02 ? 0 : 1;
  return uTrim > 0 ? 4 : 1;
#else
  if (part == 0) return N.z > 0.9995 ? 0 : 1;
#if SLAB == 2
  if (part == 1) return 3;
#endif
  return 1;
#endif
}
float visible(vec3 ro, vec3 rd, float maxT){
  if (uObjOn < 0.5) return 1.;
  float t = 0.;
  for (int i = 0; i < uVisSteps; i++) {
    vec3 p = ro + rd * t;
    if (p.z > uTopZ + 1e-3 && rd.z > 0. && (uCycY <= 0. || rd.y < 0.)) return 1.;
    float d = scene(p);
    if (d < 1e-5) return 0.;
    t += d;
    if (t > maxT) return 1.;
  }
  return 1.;
}

// ---- studio ----
vec3 rectN(vec3 C, vec3 U, vec3 V){ vec3 n = normalize(cross(U, V)); return dot(n, C) > 0. ? -n : n; }
// how much of a rectangular light a ray sees (soft profile across the short side)
float rectHit(vec3 ro, vec3 rd, vec3 C, vec3 U, vec3 V, float soft){
  vec3 n = rectN(C, U, V);
  float dn = dot(rd, n);
  if (dn >= 0.) return 0.;
  float t = dot(C - ro, n) / dn;
  if (t <= 0.) return 0.;
  vec3 p = ro + rd * t - C;
  float a = abs(dot(p, U) / dot(U, U)), b = abs(dot(p, V) / dot(V, V));
  return (1. - smoothstep(1. - soft, 1., a)) * (1. - smoothstep(1. - soft, 1., b));
}
vec3 ceiling(vec3 d){ return uKeyCol * uCeilI * smoothstep(0.25, 1.0, d.z) + vec3(0.004); }
// what a mirror-like ray sees: every light in the studio
vec3 envSpec(vec3 ro, vec3 d, float withKey){
  vec3 c = ceiling(d);
  c += withKey * uKeyCol * uKeyI * rectHit(ro, d, uKeyC, uKeyU, uKeyV, 0.25);
  c += vec3(1.0, 0.985, 0.96) * uBarI * rectHit(ro, d, uBarC, uBarU, uBarV, 0.6);
  c += uRimCol * uRimI * rectHit(ro, d, uRimC, uRimU, uRimV, 0.6);
  if (uFillI > 0.) c += vec3(1.0, 0.99, 0.97) * uFillI * rectHit(ro, d, uFillC, uFillU, uFillV, 0.7);
  return c;
}
float poolAt2(vec2 xy, vec2 l){
  vec2 ld = normalize(l + 1e-5);
  float along = dot(vec2(xy.x / (uRes.x / uRes.y), xy.y), -ld) + 0.5;
  float pool = exp(-pow((along - uPoolPos) / uPoolW, 2.));
  return mix(1.0 - uPool, 1.0 + uPool * 0.3, pool);
}
float poolAt(vec3 P){ return poolAt2(P.xy, uL.xy); }

// ---- materials ----
struct Mat { vec3 alb; vec3 n; vec3 F0; float ax; float ay; float spec; float metal; float occl; float fsh; float pool; vec3 tx; };

vec2 coverUV(vec2 f){
  float ra = uRes.x/uRes.y, pa = uPlateSize.x/uPlateSize.y;
  vec2 s = ra > pa ? vec2(1., pa/ra) : vec2(ra/pa, 1.);
  return (f-0.5)*s + 0.5;
}

Mat material(int kind, vec3 P, vec3 N, vec3 V, float fp, float pick, bool primary){
  Mat m;
  m.n = N; m.F0 = vec3(0.04); m.ax = 0.6; m.ay = 0.6; m.spec = 0.; m.metal = 0.; m.occl = 0.; m.fsh = 1.;
  m.pool = poolAt(P); m.tx = vec3(1., 0., 0.);
  float aspect = uRes.x / uRes.y;
  if (kind == 2) {
    // backdrop: seamless paper in a deeper tone of the lid's colour
    vec2 bq = uCycY > 0. ? vec2(P.x, P.y + P.z) : P.xy;
    float g = (vnoise(bq*700.) - 0.5) * smoothstep(1., 0.35, 700.*fp) + (vnoise(bq*1900.) - 0.5) * smoothstep(1., 0.35, 1900.*fp);
    m.alb = lin(uBackdrop) * (1. + 0.08 * g);
    return m;
  }
  // the surface's own frame: label coordinates (frame units) and tangents. Flat objects: the world axes.
  // A tube: the label wraps around it, x runs around the circumference, y up.
  vec3 Tt = vec3(1., 0., 0.), Bt = vec3(0., 1., 0.), Nt = vec3(0., 0., 1.);
  vec2 luv = P.xy;
#if SHAPE == 2
  vec2 rn = normalize(P.xy + vec2(1e-7, -1e-6));
  Tt = vec3(-rn.y, rn.x, 0.); Bt = vec3(0., 0., 1.); Nt = vec3(rn, 0.);
  luv = vec2(atan(P.x, -P.y) * uTube.x, P.z - uTube2.y);
  if (kind != 0 && abs(N.z) > 0.99) luv = P.xy;                 // flat tops and bottoms
  m.tx = Tt;
#endif
  vec3 lt = vec3(dot(uL, Tt), dot(uL, Bt), dot(uL, Nt));         // key direction in the surface frame
#if SHAPE == 2
  m.pool = poolAt2(luv, lt.xy);
#endif
#if SLAB == 2
  if (kind == 3) {
    // page block: fine stacked sheets, soft white
    float sh = 0.5 + 0.5 * sin(P.z * 5200.);
    float fade = 1. - smoothstep(0.25, 0.8, 5200. * fp / 6.2832);
    m.alb = lin(vec3(0.92, 0.905, 0.88)) * (0.9 + 0.1 * mix(0.5, sh, fade)) * (0.96 + 0.04 * vnoise(vec2(P.z * 3000., P.x * 40. + P.y * 40.)));
    return m;
  }
#endif
#if SHAPE == 2
  if (kind == 4) {
    // tube lid / base in a contrasting finish
    m.tx = Tt;
    if (uTrim <= 2) {
      float br = brushed(abs(N.z) > 0.9 ? vec2(atan(P.x, -P.y) * 0.3, length(P.xy)) : vec2(luv.x, P.z), fp);
      m.metal = 1.; m.alb = vec3(0.);
      m.F0 = (uTrim == 2 ? vec3(0.93, 0.7, 0.4) : vec3(0.64, 0.65, 0.68)) * (1. + 0.22 * br);
      m.ax = 0.025; m.ay = 0.12;
    } else {
      m.alb = vec3(uTrim == 3 ? 0.004 : 0.014); m.spec = 1.; m.F0 = vec3(uTrim == 3 ? 0.05 : 0.035);
      m.ax = m.ay = uTrim == 3 ? 0.035 : 0.42;
    }
    return m;
  }
#endif
  vec2 f = vec2(luv.x / aspect + 0.5, luv.y + 0.5);
  vec2 fs = f;
#if SHAPE == 2
  // the circumference spans an even number of mirrored plate widths, so the material meets itself at the back
  fs = vec2(luv.x * uPlateK / aspect + 0.5, luv.y * uPlateK + 0.5);
#endif
  if (kind == 1 && SHAPE != 2 && abs(N.z) <= 0.99) { vec2 n2 = normalize(N.xy + 1e-6); vec2 uf = P.xy + n2 * (-P.z); fs = vec2(uf.x/aspect + 0.5, uf.y + 0.5); }

  // mark field: R sharp mask, G depth profile, B lip bead, A wide blur
  vec2 fu = (f - uFMin) / uFSpan;
  vec2 tx = 1. / uFieldSize;
  vec4 F = vec4(0.);
  vec2 grad = vec2(0.);
  if (kind == 0) {
    F = textureLod(uField, fu, 0.);
    vec4 Fx1 = textureLod(uField, fu + vec2(tx.x, 0.), 0.), Fx0 = textureLod(uField, fu - vec2(tx.x, 0.), 0.);
    vec4 Fy1 = textureLod(uField, fu + vec2(0., tx.y), 0.), Fy0 = textureLod(uField, fu - vec2(0., tx.y), 0.);
    grad = vec2(Fx1.g - Fx0.g, Fy1.g - Fy0.g) * 0.5 - uLip * vec2(Fx1.b - Fx0.b, Fy1.b - Fy0.b) * 0.5;
    m.occl = clamp(F.g - F.a, 0., 1.);
    vec2 ld = normalize(lt.xy + 1e-5);
    float len = clamp(uDepthPx / max(tan(asin(clamp(lt.z, 0.05, 1.))), 0.3), 0., 120.);
    float Gs = textureLod(uField, fu + ld * len * tx, 0.).g;
    m.fsh = 1. - uShadowK * clamp((F.g - Gs) * 2.2, 0., 1.);
  }
  float G = F.g;
  vec2 frameN = vec2(0.);
  float Gfr = 0.;
  if (kind == 0 && uFrameW > 0.) {
    float d; vec2 gd;
#if SHAPE == 2
    // a tube gets two pressed rings, above and below the label
    d = abs(luv.y) - uTube2.z; gd = vec2(0., sign(luv.y));
#else
    vec2 b = uObj.xy - uFrameIn; float r = max(uObj.z - uFrameIn, 0.002);
    d = sdRR(P.xy, b, r);
    vec2 e = vec2(2e-5, 0.);
    gd = vec2(sdRR(P.xy + e.xy, b, r) - sdRR(P.xy - e.xy, b, r), sdRR(P.xy + e.yx, b, r) - sdRR(P.xy - e.yx, b, r)) / 4e-5;
#endif
    Gfr = exp(-d*d/(uFrameW*uFrameW));
    frameN = uFrameD * (-2.*d/(uFrameW*uFrameW)) * Gfr * gd;
  }

  vec2 patG = vec2(0.);
  float patH = 0.;
  if (kind == 0 && uPatOn > 0.5) {
    vec2 ps = 1. / vec2(textureSize(uPattern, 0));
    patH = textureLod(uPattern, f, 0.).r;
    patG = vec2(textureLod(uPattern, f + vec2(ps.x, 0.), 0.).r - textureLod(uPattern, f - vec2(ps.x, 0.), 0.).r,
                textureLod(uPattern, f + vec2(0., ps.y), 0.).r - textureLod(uPattern, f - vec2(0., ps.y), 0.).r) * 0.5 * uPatDepth;
  }
  if (uProc > 0.5) {
    // brushed titanium (procedural): anisotropic GGX, bead-blasted engraved floor
    float br = brushed(SHAPE == 2 ? vec2(abs(luv.x), luv.y) : luv, fp);   // tube: mirrored at the front so the back closes
    float Gf = smoothstep(0.55, 0.95, G);
    if (kind == 0) { vec2 g = uDepth*grad + frameN + patG; m.n = normalize(normalize(Tt*g.x + Bt*g.y + Nt) + Bt*br*0.14*(1.-Gf)); }
    m.metal = 1.; m.alb = vec3(0.);
    m.F0 = uMetal * mix(1. + 0.2*br, 0.8, Gf);
    m.ax = mix(0.02, 0.3, Gf); m.ay = mix(kind == 0 ? 0.11 : 0.06, 0.3, Gf);
    return m;
  }

  // plate texture → albedo with the photo's own light flattened, relief from its luminance
  vec2 pu = coverUV(fs);
  vec2 cs = coverUV(vec2(1.)) - coverUV(vec2(0.));
  float lod = primary ? clamp(log2(max(fp * uPlateSize.y * cs.y, 1e-4)) - 0.3, 0., 8.) : 4.5;
  vec3 b0 = textureLod(uPlate, pu, lod).rgb * uTint;
  vec3 lo = textureLod(uPlate, pu, max(lod, 5.5)).rgb * uTint;
  float hb = lum(b0), hl = max(lum(lo), 1e-3);
  vec3 albS = lo * pow(max(hb, 1e-3) / hl, 1. - uFlat);
  vec2 lxy = vec2(0.);
  if (primary) {
    vec2 pt = exp2(lod) / uPlateSize;
    lxy = vec2(lum(textureLod(uPlate, pu + vec2(pt.x, 0.), lod).rgb) - lum(textureLod(uPlate, pu - vec2(pt.x, 0.), lod).rgb),
               lum(textureLod(uPlate, pu + vec2(0., pt.y), lod).rgb) - lum(textureLod(uPlate, pu - vec2(0., pt.y), lod).rgb));
    vec2 pt3 = pt * 4.;
    lxy += 0.6 * vec2(lum(textureLod(uPlate, pu + vec2(pt3.x, 0.), lod + 2.).rgb) - lum(textureLod(uPlate, pu - vec2(pt3.x, 0.), lod + 2.).rgb),
                      lum(textureLod(uPlate, pu + vec2(0., pt3.y), lod + 2.).rgb) - lum(textureLod(uPlate, pu - vec2(0., pt3.y), lod + 2.).rgb));
  }
  float Gp = max(max(G, Gfr * 0.6), patH * 0.35);
  float press = uPress * smoothstep(0.15, 0.9, Gp);
  m.alb = lin(albS) * mix(1., uFloor, press);
  float keep = 1. - uPress * Gp;
  if (kind == 0) { vec2 g = uDepth*grad + frameN + patG + keep*uDetail*lxy; m.n = normalize(Tt*g.x + Bt*g.y + Nt); }
  else {
    m.alb *= uSideK;
    if (uEdgeOn > 0.5 && SHAPE == 1 && abs(N.z) < 0.9) m.alb = lin(uEdgeCol) * 0.9;   // painted card edges
  }
  // nap: soft materials brighten toward grazing views
  m.alb *= 1. + uSheen * 4. * pow(1. - max(dot(m.n, V), 0.), 4.);
  m.spec = uSpecF0 > 0. ? 1. : 0.; m.F0 = vec3(uSpecF0); m.ax = m.ay = uRough;

  if (kind == 0 && uFoilMix > 0.) {
    // foil coverage with an edge that breaks along the fibres; picked per sample, so edges stay smooth
    float rag = (hb - lum(textureLod(uPlate, pu, lod + 2.5).rgb * uTint)) * uRag;
    float cov = smoothstep(0.4, 0.6, F.r + rag);
    if (pick < cov) {
      vec2 g = uDepth*grad*0.55 + lxy*0.08; m.n = normalize(Tt*g.x + Bt*g.y + Nt);
      if (uFoilMetal > 0.5) { m.metal = 1.; m.alb = vec3(0.); m.F0 = uFoilF0; }
      else { m.metal = 0.; m.alb = uFoilF0 * 0.08; m.F0 = vec3(0.05); m.spec = 1.; }
      m.ax = m.ay = uFoilRough;
    }
  }
  return m;
}

// ---- light transport ----
// the key light passing through a window frame or through leaves, projected along the light onto the set
float goboAt(vec3 P){
  if (uGobo == 0) return 1.;
  vec3 L = normalize(uKeyC);
  vec3 U = normalize(cross(L, vec3(0., 0., 1.) + vec3(0., 1e-4, 0.)));
  vec3 V = cross(U, L);
  vec2 q = vec2(dot(P, U), dot(P, V));
  float g;
  if (uGobo == 1) {
    vec2 w = abs(fract(q * vec2(1.6, 1.1) + vec2(uGoboT, 0.21)) - 0.5);
    g = smoothstep(0.47, 0.41, w.x) * smoothstep(0.48, 0.44, w.y);
  } else {
    vec2 r = q * 2.6 + vec2(uGoboT * 3., 0.);
    float n = 0.55 * vnoise(r) + 0.3 * vnoise(r * 2.3 + 7.1) + 0.15 * vnoise(r * 5.1 + 3.7);
    g = smoothstep(0.42, 0.62, n);
  }
  return mix(1. - uGoboK, 1., g);
}
vec3 keyDirect(vec3 P, vec3 n, vec3 ng, vec3 alb, vec2 u, float pool){
  vec3 Lp = uKeyC + (2.*u.x - 1.)*uKeyU + (2.*u.y - 1.)*uKeyV;
  vec3 wi = Lp - P; float d2 = dot(wi, wi); float d = sqrt(d2); wi /= d;
  float cs = dot(n, wi);
  if (cs <= 0. || dot(ng, wi) <= 0.) return vec3(0.);
  float cl = max(dot(rectN(uKeyC, uKeyU, uKeyV), -wi), 0.);
  float area = 4. * length(uKeyU) * length(uKeyV);
  float vis = visible(P + ng * 2e-4, wi, d);
  return uKeyCol * uKeyI * pool * goboAt(P) * alb / PI * cs * cl * area / d2 * vis;
}
vec3 cosineDir(vec3 n, vec2 u){
  float r = sqrt(u.x), ph = 2.*PI*u.y;
  vec3 t = normalize(abs(n.z) < 0.999 ? cross(n, vec3(0,0,1)) : cross(n, vec3(1,0,0)));
  vec3 b = cross(n, t);
  return normalize(t*r*cos(ph) + b*r*sin(ph) + n*sqrt(max(0., 1. - u.x)));
}
// light arriving at a point the camera doesn't see directly (one bounce): key + soft ceiling
vec3 shadeSecondary(int kind, vec3 P, vec3 N, vec2 u){
  Mat m = material(kind, P, N, vec3(0,0,1), 1e-3, 0.5, false);
  vec3 alb = m.metal > 0.5 ? m.F0 * 0.25 : m.alb;
  return keyDirect(P, m.n, N, alb, u, m.pool) + alb * uKeyCol * uCeilI * 0.45 * (0.5 + 0.5 * N.z);
}
// tangent along the brushing direction (x); on the box's left/right faces the normal *is* x, so fall back to y
// (without this the frame collapses to NaN and those faces render black)
vec3 tangentX(vec3 n){ return normalize(abs(n.x) < 0.999 ? vec3(1., 0., 0.) - n * n.x : vec3(0., 1., 0.) - n * n.y); }
vec3 tangentOf(vec3 n, vec3 t){ vec3 v = t - n * dot(t, n); float l = length(v); return l > 1e-3 ? v / l : tangentX(n); }
float lambdaGGX(vec3 w, float ax, float ay){
  float a2 = (ax*ax*w.x*w.x + ay*ay*w.y*w.y) / max(w.z*w.z, 1e-6);
  return (-1. + sqrt(1. + a2)) * 0.5;
}

vec3 sampleRadiance(int i){
  float aspect = uRes.x / uRes.y;
  vec2 j = qmc(0, i), lz = qmc(1, i);
  vec2 ndc = ((gl_FragCoord.xy + j) / uRes) * 2. - 1.;
  vec3 rd0 = normalize(uCamF + ndc.x*uTanH*aspect*uCamR + ndc.y*uTanH*uCamU);
  vec3 fpt = uCamPos + rd0 * (uFocus / dot(rd0, uCamF));
  float r = sqrt(lz.x) * uLensR, ph = 2.*PI*lz.y;
  vec3 ro = uCamPos + uCamR*cos(ph)*r + uCamU*sin(ph)*r;
  vec3 rd = normalize(fpt - ro);

  int kind, part; float t = trace(ro, rd, kind, part);
  if (t < 0.) return ceiling(rd);
  vec3 P = ro + rd * t;
  vec3 N = hitNormal(P, kind);
  kind = classify(kind, part, N);
  vec3 V = -rd;
  float fp = t * 2. * uTanH / uRes.y / max(abs(dot(rd, N)), 0.15);
  Mat m = material(kind, P, N, V, fp, qmc(6, i).x, true);
  float aoK = 1. - uAO * m.occl;
  vec3 Lo = vec3(0.);

  // 1. key light, sampled on its area: soft shadows with the right penumbra
  if (m.metal < 0.5) Lo += keyDirect(P, m.n, N, m.alb, qmc(2, i), m.pool) * m.fsh * aoK;
  // 1b. the reflector card: big and soft, so it is lit from its centre without a shadow test
  if (uFillI > 0. && m.metal < 0.5) {
    vec3 wf = uFillC - P; float df2 = dot(wf, wf); wf *= inversesqrt(df2);
    float area = 4. * length(uFillU) * length(uFillV);
    Lo += m.alb / PI * vec3(1.0, 0.99, 0.97) * uFillI * max(dot(m.n, wf), 0.) * max(dot(rectN(uFillC, uFillU, uFillV), -wf), 0.) * area / df2 * aoK;
  }

  // 2 + 3. secondary rays, in one loop so the D3D compiler keeps a single copy of the trace and the shading:
  //   r = 0: one diffuse bounce (colour bleeding between object and backdrop, soft fill from the ceiling)
  //   r = 1: GGX reflection (anisotropic for brushed metal) that sees the lights and the set itself
  for (int r = 0; r < uTwo; r++) {
    bool spec = r == 1;
    vec3 wi, wgt;
    if (!spec) {
      if (m.metal > 0.5) continue;
      wi = cosineDir(m.n, qmc(3, i));
      wgt = m.alb * aoK;
    } else {
      if (m.metal < 0.5 && m.spec <= 0.) continue;
      vec3 T = tangentOf(m.n, m.tx);
      vec3 B = cross(m.n, T);
      vec2 u = qmc(5, i);
      float rr = sqrt(u.x / max(1. - u.x, 1e-4)), pp = 2.*PI*u.y;
      vec3 hl = normalize(vec3(-rr*cos(pp)*m.ax, -rr*sin(pp)*m.ay, 1.));
      vec3 h = normalize(T*hl.x + B*hl.y + m.n*hl.z);
      wi = reflect(-V, h);
      float nv = dot(m.n, V), nl = dot(m.n, wi), nh = dot(m.n, h), vh = max(dot(V, h), 0.);
      if (nl <= 0. || nv <= 0.) continue;
      vec3 Fr = m.F0 + (1. - m.F0) * pow(1. - vh, 5.);
      vec3 vt = vec3(dot(V, T), dot(V, B), nv), lt = vec3(dot(wi, T), dot(wi, B), nl);
      float G2 = 1. / (1. + lambdaGGX(vt, m.ax, m.ay) + lambdaGGX(lt, m.ax, m.ay));
      wgt = Fr * G2 * vh / max(nv * nh, 1e-4) * mix(1., aoK, 0.6) * mix(1., m.fsh, 0.5);
    }
    if (dot(wi, N) <= 0.) continue;
    int k2, p2; vec3 o2 = P + N * 2e-4; float t2 = trace(o2, wi, k2, p2);
    vec3 Li;
    if (t2 < 0.) Li = spec ? envSpec(o2, wi, 0.) : ceiling(wi);   // the key in reflections is added by light sampling below
    else { vec3 P2 = o2 + wi * t2; vec3 N2 = hitNormal(P2, k2); Li = shadeSecondary(classify(k2, p2, N2), P2, N2, qmc(spec ? 7 : 4, i)); }
    Lo += wgt * Li;
  }
  // 4. the key softbox in reflections, sampled on the light itself (far less noise on foil and metal)
  if (m.metal > 0.5 || m.spec > 0.) {
    vec2 u = qmc(8, i);
    vec3 Lp = uKeyC + (2.*u.x - 1.)*uKeyU + (2.*u.y - 1.)*uKeyV;
    vec3 wi = Lp - P; float d2 = dot(wi, wi); float d = sqrt(d2); wi /= d;
    float nl = dot(m.n, wi), nv = dot(m.n, V);
    if (nl > 0. && nv > 0. && dot(N, wi) > 0.) {
      vec3 T = tangentOf(m.n, m.tx);
      vec3 B = cross(m.n, T);
      vec3 h = normalize(wi + V);
      vec3 ht = vec3(dot(h, T), dot(h, B), dot(h, m.n));
      float q = ht.x*ht.x/(m.ax*m.ax) + ht.y*ht.y/(m.ay*m.ay) + ht.z*ht.z;
      float Dh = 1. / (PI * m.ax * m.ay * q * q);
      vec3 vt = vec3(dot(V, T), dot(V, B), nv), lt = vec3(dot(wi, T), dot(wi, B), nl);
      float G2 = 1. / (1. + lambdaGGX(vt, m.ax, m.ay) + lambdaGGX(lt, m.ax, m.ay));
      vec3 Fr = m.F0 + (1. - m.F0) * pow(1. - max(dot(V, h), 0.), 5.);
      float cl = max(dot(rectN(uKeyC, uKeyU, uKeyV), -wi), 0.);
      float area = 4. * length(uKeyU) * length(uKeyV);
      float vis = visible(P + N * 2e-4, wi, d);
      Lo += uKeyCol * uKeyI * m.pool * goboAt(P) * Dh * G2 * Fr / (4. * nv) * cl * area / d2 * vis * mix(1., m.fsh, 0.5) * mix(1., aoK, 0.6);
    }
  }
  // tame the rare very bright path without dulling real highlights; a NaN sample would blacken the pixel for good
  if (any(isnan(Lo)) || any(isinf(Lo))) return vec3(0.);
  float l = lum(Lo);
  return l > uClampL ? Lo * (uClampL / l) : Lo;
}

void main(){
  vec3 acc = vec3(0.);
  for (int s = 0; s < uSpp; s++) acc += sampleRadiance(uSampleBase + s);
  vec4 prev = uFirst == 1 ? vec4(0.) : texelFetch(uAcc, ivec2(gl_FragCoord.xy), 0);
  o = prev + vec4(acc, float(uSpp));
}`;

// accumulated radiance → mean, ready for the glow pass
const FS_RESOLVE = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;
uniform sampler2D uAcc; uniform float uExposure;
void main(){ vec4 a = texelFetch(uAcc, ivec2(gl_FragCoord.xy), 0); o = vec4(a.rgb / max(a.a, 1.) * uExposure, 1.); }`;

// glow, AgX filmic tone mapping with a gentle 'punchy' look, grain, the wipe line
const FS_FINAL = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uImg;
uniform vec2 uRes;
uniform float uWipe, uLineW, uBloom, uGrain, uSat, uPunch;
uniform float uSoft;     // > 0 for quick frames with few samples: clamp lone bright speckles and soften the grain of the trace
uniform vec2 uUvScale;   // < 1 when a quick preview was traced at lower resolution into the corner of the buffers
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 agxContrast(vec3 x){ vec3 x2 = x*x, x4 = x2*x2; return 15.5*x4*x2 - 40.14*x4*x + 31.96*x4 - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232; }
vec3 agx(vec3 c){
  const mat3 toRec2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 fromRec2020 = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  const mat3 inset = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 outset = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  c = inset * (toRec2020 * c);
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.);
  c = agxContrast(c);
  // look: a touch more contrast and colour, like a graded product film
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, 0.), vec3(uPunch));
  c = l + uSat * (c - l);
  c = outset * c;
  c = pow(max(c, 0.), vec3(2.2));
  c = clamp(fromRec2020 * c, 0., 1.);
  return mix(1.055 * pow(c, vec3(1./2.4)) - 0.055, 12.92 * c, step(c, vec3(0.0031308)));
}
void main(){
  vec2 uv = vUv * uUvScale;
  vec3 c = textureLod(uImg, uv, 0.).rgb;
  if (uSoft > 0.) {
    vec3 m1 = textureLod(uImg, uv, 1.).rgb, m2 = textureLod(uImg, uv, 2.).rgb;
    float lc = dot(c, vec3(0.2126, 0.7152, 0.0722)), lm = dot(m2, vec3(0.2126, 0.7152, 0.0722));
    c *= min(1., (lm * 2.2 + 0.04) / max(lc, 1e-4));
    c = mix(c, min(m1, c * 1.5 + 0.02), 0.55 * uSoft);
  }
  vec3 b = textureLod(uImg, uv, 2.).rgb * 0.4 + textureLod(uImg, uv, 3.5).rgb * 0.35 + textureLod(uImg, uv, 5.).rgb * 0.25;
  c += max(b - 1.2, 0.) * uBloom;
  c = agx(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (uWipe > -0.5) {
    float xpx = vUv.x * uRes.x, wpx = uWipe * uRes.x;
    float d = abs(xpx - wpx);
    float line = 1. - smoothstep(uLineW * 0.5 - 0.6, uLineW * 0.5 + 0.6, d);
    float glow = exp(-d * d / (2. * 9. * 9.)) * 0.10;
    c = mix(c, vec3(1.), clamp(line + glow, 0., 1.));
  }
  c += (hash(gl_FragCoord.xy) - 0.5) * uGrain * (0.35 + 0.65 * smoothstep(0.0, 0.25, l) * (1. - smoothstep(0.6, 1., l)));
  c += (hash(gl_FragCoord.yx + 17.) - 0.5) / 255.;
  o = vec4(c, 1.);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(gl, fs, defines = '') {
  if (defines) fs = fs.replace('#version 300 es\n', '#version 300 es\n' + defines);
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

// The same program without blocking the page: with KHR_parallel_shader_compile the driver compiles in the background
// and the page keeps animating; we poll until it is done, then check for errors.
async function programAsync(gl, fs, defines = '') {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  if (!ext) return program(gl, fs, defines);
  if (defines) fs = fs.replace('#version 300 es\n', '#version 300 es\n' + defines);
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const vs = mk(gl.VERTEX_SHADER, VS), fsh = mk(gl.FRAGMENT_SHADER, fs);
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fsh);
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  while (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 30));
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getShaderInfoLog(fsh) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(p));
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const GPU_COST = { msPerMU: 0 };
const tracerDefines = (shape, slab) => `#define SHAPE ${shape}\n#define SLAB ${shape === 1 ? slab : 0}\n`;
// Compile the tracer for the other object families in a throwaway context, so the browser's shader cache already has
// them when the visitor switches form (a cold compile takes seconds; a cached one a fraction of a second).
export async function warmShaders(skip = '', stop = () => false) {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const gl = c.getContext('webgl2');
  if (!gl || !gl.getExtension('KHR_parallel_shader_compile')) return;
  try {
    for (const [shape, slab] of [[1, 0], [1, 1], [2, 0], [1, 3], [1, 2], [0, 0]]) {
      if (stop()) break;
      if (`${shape}|${slab}` === skip) continue;
      try { const pr = await programAsync(gl, FS_TRACE, tracerDefines(shape, slab)); gl.deleteProgram(pr.p); } catch {}
    }
  } finally { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

function hex(h) {
  const v = parseInt(h.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

// foil: reflectance colour (linear) and whether it's a metal or a gloss-black lacquer
const FOILS = {
  champagne: { f0: [0.95, 0.63, 0.27], metal: true, rough: 0.1 },
  rose:      { f0: [0.96, 0.62, 0.50], metal: true, rough: 0.09 },
  gold:      { f0: [0.98, 0.62, 0.20], metal: true, rough: 0.08 },
  black:     { f0: [0.02, 0.02, 0.022], metal: false, rough: 0.045 },
  silver:    { f0: [0.92, 0.92, 0.93], metal: true, rough: 0.07 },
  copper:    { f0: [0.93, 0.58, 0.44], metal: true, rough: 0.08 },
};
function foilDef(f) {
  if (FOILS[f]) return FOILS[f];
  const c = hex(f || '#bb8d42').map(x => Math.pow(x, 2.2));
  const m = Math.max(...c);
  return { f0: c.map(x => x / Math.max(m, 1e-3) * 0.92), metal: true, rough: 0.08 };
}

// ---------- main ----------

function target(gl, w, h, fmt, mips) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const levels = mips ? 1 + Math.floor(Math.log2(Math.max(w, h))) : 1;
  gl.texStorage2D(gl.TEXTURE_2D, levels, fmt, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mips ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb };
}

function setLinear(gl, minFilter) {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter || gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function meanColor(img) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 16;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data; const m = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
  return m.map(x => x / (255 * 256));
}

// yield to the browser between passes; a MessageChannel isn't throttled like setTimeout in a background tab
const yieldNow = (() => {
  const ch = new MessageChannel(), q = [];
  ch.port1.onmessage = () => q.shift()?.();
  return () => new Promise(r => { q.push(r); ch.port2.postMessage(0); });
})();

// The camera language: hook macro → glide along the lid's edge → macro across the mark → frontal poster.
export const SHOTS = {
  hook:   { start: { tilt: 50, yaw: -30, roll: 5, dist: 0.36, tx: -0.07, ty: 0.07, ap: 1.5 },
            mid:   { tilt: 50, yaw: -12, roll: 2, dist: 0.56, tx: -0.01, ty: 0.05, ap: 1.25 },
            end:   { tilt: 60, yaw: 14, roll: -2, dist: 0.86, tx: 0.12, ty: -0.08, ap: 1.0 } },
  glide:  { mid:   { tilt: 64, yaw: 4, roll: 0, dist: 0.64, tx: 0.03, ty: -0.03, ap: 1.1 },
            end:   { tilt: 58, yaw: -18, roll: 1, dist: 0.66, tx: -0.1, ty: -0.02, ap: 1.15 } },
  macro:  { mid:   { tilt: 46, yaw: -26, roll: 3, dist: 0.5, tx: -0.06, ty: 0.06, ap: 1.6 },
            end:   { tilt: 40, yaw: -8, roll: 1, dist: 0.58, tx: 0.06, ty: 0.05, ap: 1.4 } },
  poster: { mid:   { tilt: 16, yaw: -5, roll: 0, dist: 1.0, tx: 0, ty: 0.01, ap: 0.8 },
            end:   { tilt: 7, yaw: 0, roll: 0, dist: 1.1, tx: 0, ty: 0, ap: 0.6 } },
};

// ---------- objects ----------
// `object` in the brief: false (an endless surface that runs past the frame), or { shape, ... }.
// Flat objects lie on the table with the mark on top; a tube stands with the mark on its side.
// Sizes are in frame heights (the frame is 1 tall); `w`/`h` of flat objects are fractions of the frame's width/height,
// or give `ratio` (width / height, e.g. 0.647 for a 55 × 85 card) and `size` (how much of the frame it fills, 1 = like the box).
export const SHAPE_DEFAULTS = {
  box:  { w: 0.86, h: 0.8, thickness: 0.05, corner: 0.022, edge: 0.0035, lid: 0, overhang: 0.004 },
  card: { ratio: 0.647, size: 0.92, thickness: 0.0045, corner: 0.01, edge: 0.0008, count: 1, edge_color: null },
  book: { ratio: 0.72, size: 0.94, thickness: 0.05, cover: 0.0065, inset: 0.007, corner: 0.006, edge: 0.0016 },
  tube: { radius: 0.15, height: 0.92, lid: 0.2, overhang: 0.0045, base: 0, trim: 'same', edge: 0.004 },
  // round objects lying flat, mark on top: a tin (round box) and a coaster (round card)
  tin:     { ratio: 1, size: 1, thickness: 0.12, lid: 0.045, overhang: 0.005, edge: 0.004, round: true },
  coaster: { ratio: 1, size: 0.96, thickness: 0.012, edge: 0.0016, count: 1, edge_color: null, round: true },
};
const TRIMS = { same: 0, silver: 1, gold: 2, 'gloss-black': 3, 'matte-black': 4 };

export function resolveShape(o, aspect) {
  if (o === false) return { shape: 'plane' };
  const shape = (o && o.shape) || 'box';
  const d = Object.assign({ shape }, SHAPE_DEFAULTS[shape] || SHAPE_DEFAULTS.box, o || {});
  if (shape !== 'tube' && d.ratio && !(o && o.w != null && o.h != null)) {
    // fit a width/height ratio into the lid's footprint (86 % of the frame's width, 80 % of its height)
    const maxW = 0.86 * aspect * (d.size ?? 1), maxH = 0.8 * (d.size ?? 1);
    let wu = maxW, hu = wu / d.ratio;
    if (hu > maxH) { hu = maxH; wu = hu * d.ratio; }
    d.w = wu / aspect; d.h = hu;
  }
  if (d.round) d.corner = Math.min(d.w * aspect, d.h) / 2;   // a full radius: the outline becomes a circle
  return d;
}

// ---------- light ----------
// `light` in the brief: { preset, az, travel, el0, el1, size, key, bar, rim, ceiling, temp, pool, pool_width, exposure }.
// az = where the key comes from around the mark (degrees, 180 = from the left), travel = how far it moves during a shot,
// el0/el1 = height above the surface at the start / after the reveal, size = softness, temp = colour in kelvin.
export const LIGHTS = {
  studio:  {},
  raking:  { el1: 8, size: 0.3, ceiling: 0.03, bar: 6, key: 1.15 },
  soft:    { el0: 34, el1: 26, size: 1.3, ceiling: 0.1, bar: 3, key: 0.4, pool: 0.4, fill: 6 },
  spot:    { size: 0.22, pool: 1.9, pool_width: 0.55, ceiling: 0.008, rim: 2, key: 1.2 },
  golden:  { temp: 3400, el1: 11, rim: 8, ceiling: 0.04 },
  gallery: { temp: 5600, ceiling: 0.1, rim: 3, travel: 30 },
  still:   { travel: 0, el0: null },
  window:  { gobo: 'window', gobo_k: 0.72, el1: 22, size: 0.28, ceiling: 0.035, key: 1.3, travel: 30 },
  garden:  { gobo: 'leaves', gobo_k: 0.68, el1: 26, size: 0.3, ceiling: 0.04, key: 1.3, temp: 4600, travel: 24 },
};
// colour of a light at a temperature (kelvin), normalised to the brightness of the default warm key
export function kelvin(K) {
  const t = K / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = [r, g, b].map(x => Math.pow(clamp(x / 255), 2.2));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const l0 = 0.2126 * 1 + 0.7152 * 0.93 + 0.0722 * 0.84;
  return c.map(x => x / Math.max(l, 1e-4) * l0);
}

/**
 * Build a renderer on `canvas`.
 *   brief      the brief object (same fields as brief.json)
 *   plates     plates.json contents; `file` paths resolve against `root`
 *   materials  materials.json contents
 *   root       base URL of the kit folder (default '../')
 *   logoURL    optional ready-to-load image URL for the mark (blob: URL from the web page); overrides brief.logo
 *   fontURL    optional URL of the wordmark font
 * Returns { W, H, fps, duration, frames, posterTime, canvas, gl, draw(t, passes, spp, view?), viewAt(t), dispose() }.
 */
export async function createQM({ canvas, brief, plates, materials, root = ROOT_DEFAULT, logoURL = null, fontURL = null, onStage = null }) {
  const ROOT = root;
  const T = { t0: performance.now() }, tmark = k => { T[k] = Math.round(performance.now() - T.t0); try { onStage?.(k); } catch {} };   // setup timings, read by the page
  const [W, H] = FORMATS[brief.format || '9:16'];
  const fps = brief.fps || 60;
  const aspect = W / H;
  // quality: passes × samples per pass = samples per pixel; each pass is its own moment inside the shutter
  const PASSES = clamp(brief.passes ?? 32, 1, 256), SPP = clamp(brief.spp ?? 4, 1, 16);
  const SHUTTER = clamp(brief.shutter ?? 0.5, 0, 1);   // fraction of a frame the shutter is open (0.5 = 180°)

  const seqDef = Array.isArray(brief.sequence) && brief.sequence.length
    ? brief.sequence
    : [{ plate: brief.plate, finish: brief.finish, foil_color: brief.foil_color }];
  const n = seqDef.length;
  const loop = brief.loop ?? true;
  const P = clamp(brief.segment ?? 3.6, 2.5, 14);
  const WIPE = clamp(brief.wipe ?? 1.1, 0.6, 3);
  const last = clamp(brief.duration || 4.6, 3, 14);
  const D = (n - 1) * P + last;

  const cv = canvas;
  cv.width = W; cv.height = H;
  const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error('WebGL2 is not available');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float is not available');
  gl.getExtension('OES_texture_float_linear');

  const shp = resolveShape(brief.object, aspect);
  const objDef = shp.shape === 'plane' ? null : shp;
  const isTube = shp.shape === 'tube';
  const obj = !objDef ? [9, 9, 0.01, 0.001] : isTube ? [0, 0, 0, shp.edge] : [shp.w * aspect / 2, shp.h / 2, shp.corner, shp.edge];
  const frameDefault = objDef && ['box', 'book', 'tin', 'coaster'].includes(shp.shape) || isTube;
  const frameLine = (brief.frame_line ?? shp.frame_line ?? frameDefault)
    ? Object.assign({ inset: 0.032, width: 0.0013, depth: 0.0011 }, typeof brief.frame_line === 'object' ? brief.frame_line : {})
    : null;
  // geometry uniforms
  const isCard = shp.shape === 'card' || shp.shape === 'coaster';
  const slabMode = (shp.shape === 'box' || shp.shape === 'tin') && shp.lid > 0 ? 1 : shp.shape === 'book' ? 2 : isCard && (shp.count ?? 1) > 1 ? 3 : 0;
  const cards = isCard ? clamp(Math.round(shp.count ?? 1), 1, 3) : 1;
  const tubeBodyLo = isTube ? (shp.base || 0) : 0, tubeBodyHi = isTube ? shp.height - (shp.lid || 0) : 0;
  const labelZ = (tubeBodyLo + tubeBodyHi) / 2;
  const geo = {
    shape: !objDef ? 0 : isTube ? 2 : 1, slabMode, cards, trim: isTube ? (TRIMS[shp.trim] ?? 0) : 0,
    thick: objDef && !isTube ? shp.thickness : 0.05,
    lid: [shp.lid || 0, shp.overhang ?? 0.004, 0, 0],
    book: [shp.cover ?? 0.0065, shp.inset ?? 0.007, 0, 0],
    tube: isTube ? [shp.radius, shp.height, shp.lid || 0, shp.overhang ?? 0.0045] : [0, 0, 0, 0],
    tube2: isTube ? [shp.base || 0, labelZ, Math.max(0.02, (tubeBodyHi - tubeBodyLo) / 2 - 0.035), 0] : [0, 0, 0, 0],
    edgeCol: shp.edge_color ? hex(shp.edge_color) : [0, 0, 0], edgeOn: shp.edge_color ? 1 : 0,
    floorZ: !objDef ? 0 : isTube ? 0 : -shp.thickness * cards,
    topZ: isTube ? shp.height : 0,
    cycY: isTube ? shp.radius + 0.95 : 0,
  };
  // the hero frame: where the mark sits and which way it faces. Camera moves and lights are designed for a flat lid
  // seen from above; for other shapes they are carried into this frame, so the same shot language works on a tube.
  // a tube: the camera looks at the middle of the whole tube (lid included); the mark sits on the label below it
  const HO = isTube ? [0, -shp.radius, shp.height / 2] : [0, 0, 0];
  const HX = [1, 0, 0], HY = isTube ? [0, 0, 1] : [0, 1, 0], HN = isTube ? [0, -1, 0] : [0, 0, 1];
  const toW = v => [0, 1, 2].map(i => HX[i] * v[0] + HY[i] * v[1] + HN[i] * v[2]);
  const toWp = v => toW(v).map((x, i) => x + HO[i]);
  // light rig: preset + overrides
  const lit = Object.assign({}, LIGHTS[(brief.light && brief.light.preset) || 'studio'] || {}, brief.light || {});
  const lightAz = lit.az ?? (isTube ? 156 : 175), lightTravel = lit.travel ?? (isTube ? 32 : 50);

  const segs = [];
  for (const sd of seqDef) {
    const key = sd.plate || 'oxblood-suede';
    const def = plates[key] || { file: key, material: sd.material || 'soft' };
    const mat = Object.assign({}, materials[def.material] || materials.soft, def.tweak || {}, brief.material_tweak || {}, sd.material_tweak || {});
    const proc = def.procedural === 'brushed';
    let img;
    if (proc) { const c = document.createElement('canvas'); c.width = c.height = 4; img = c; }
    else img = await loadImageCached(ROOT + (def.file.includes('/') ? def.file : 'plates/' + def.file));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    setLinear(gl, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    const mean = proc ? (def.tint || [0.6, 0.61, 0.63]) : meanColor(img);
    const backdrop = sd.backdrop || def.backdrop ? hex(sd.backdrop || def.backdrop) : mean.map(x => x * 0.32);
    const finish = sd.finish || brief.finish || 'blind';
    segs.push({
      tex, img, mat, proc, finish, idx: segs.length,
      foil: foilDef(sd.foil_color || brief.foil_color || def.foil || mat.foil || 'champagne'),
      metal: def.tint || [0.6, 0.61, 0.63],
      backdrop,
      tint: sd.tint || def.tint_plate || [1, 1, 1],
      size: proc ? [3264, 5824] : [img.naturalWidth, img.naturalHeight],
    });
  }

  tmark('plates');
  await yieldNow();
  const { M, fw, fh, FS, rect, FAM, word: WORD } = await buildMask(brief, W, H, { root: ROOT, logoURL, fontURL });
  const pat = buildPattern(brief, W, H, FAM, WORD);
  let patTex = null;
  {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    patTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, patTex);
    if (pat) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, pat.w, pat.h, 0, gl.RED, gl.FLOAT, pat.data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([0]));
    setLinear(gl);
  }
  const px = W * FS;
  const Bb = boxBlur(M, fw, fh, px * 0.012);
  const fields = new Map();
  function fieldFor(mat) {
    const shoulderW = mat.shoulder ?? 0.35;
    const bevel = clamp((brief.bevel ?? 1) * (mat.bevel ?? 1), 0.3, 2.5);
    const key = shoulderW + '|' + bevel;
    if (fields.has(key)) return fields.get(key);
    const wall = boxBlur(M, fw, fh, Math.max(1, px * 0.0011 * bevel), 2);
    const shoulder = boxBlur(M, fw, fh, px * 0.0045 * bevel, 3);
    const lipB = boxBlur(M, fw, fh, px * 0.006 * bevel, 3);
    const Gb = new Float32Array(fw * fh);
    for (let i = 0; i < Gb.length; i++) Gb[i] = (1 - shoulderW) * wall[i] + shoulderW * shoulder[i];
    let gmax = 1e-6;
    for (let y = 1; y < fh - 1; y += 2) for (let x = 1; x < fw - 1; x += 2) {
      const i = y * fw + x;
      gmax = Math.max(gmax, Math.hypot((Gb[i + 1] - Gb[i - 1]) * 0.5, (Gb[i + fw] - Gb[i - fw]) * 0.5));
    }
    const field = new Float32Array(fw * fh * 4);
    for (let y = 0; y < fh; y++) {
      const sy = fh - 1 - y;
      for (let x = 0; x < fw; x++) {
        const i = sy * fw + x, j = (y * fw + x) * 4;
        field[j] = M[i]; field[j + 1] = Gb[i];
        field[j + 2] = Math.max(0, lipB[i] - shoulder[i]) * (1 - wall[i]);
        field[j + 3] = Bb[i];
      }
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.FLOAT, field);
    setLinear(gl);
    const f = { tex, gmax };
    fields.set(key, f);
    return f;
  }
  tmark('mask');
  await yieldNow();
  for (const seg of segs) seg.field = fieldFor(seg.mat);
  tmark('field');

  // accumulation ping-pong (float32), resolved image with mips for the glow
  let accA = target(gl, W, H, gl.RGBA32F, false), accB = target(gl, W, H, gl.RGBA32F, false);
  const resolved = target(gl, W, H, gl.RGBA16F, true);
  const tracer = await programAsync(gl, FS_TRACE, tracerDefines(geo.shape, geo.slabMode)), resolve = program(gl, FS_RESOLVE), final = program(gl, FS_FINAL);
  tmark('shaders');
  const vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const KEY = lit.temp ? kelvin(lit.temp) : [1.0, 0.93, 0.84], RIM = [0.70, 0.82, 1.0];
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const scl = (a, s) => a.map(x => x * s);
  const nrm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
  const crs = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];

  // the studio at a variant's local time tl
  function studio(seg, tl, Dl) {
    const mat = seg.mat;
    const u = clamp(tl / Dl);
    // a round object needs the key higher in front of it, otherwise half of it falls into shadow
    const elEnd = lit.el1 ?? (mat.elevation ?? 17) + (isTube ? 20 : 0), elStart = lit.el0 ?? (lit.travel === 0 ? elEnd : 46);
    const el = rad(mix(elStart, elEnd, easeInOut(clamp((tl + 0.4) / 2.6))));
    const az = rad(mix(lightAz - lightTravel / 2, lightAz + lightTravel / 2, easeSine(u)));
    const L = [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
    // key: a 1.8 × 1.1 softbox three frame-heights away, aimed at the set
    const ks = lit.size ?? brief.key_size ?? 0.45;
    const kc = scl(L, 3.0);
    const kU = scl(nrm(crs([0, 0, 1], L)), ks), kV = scl(nrm(crs(L, kU)), ks * 0.6);
    // a white bar light travels over the set once per variant; the poster gets it late
    const sweepLen = seg.idx === n - 1 ? Math.max(2.4, Dl - 2.4) : Math.min(Dl * 0.8, 3.2);
    const sw0 = seg.idx === n - 1 ? -1.2 : 0.5;
    const beta = rad(mix(8, 89, easeInOut(clamp((tl + sw0) / sweepLen))));
    const bd = [0, Math.cos(beta), Math.sin(beta)];
    const bc = scl(bd, 2.5), bU = [2.2, 0, 0], bV = scl([0, -Math.sin(beta), Math.cos(beta)], 0.09);
    // reflector card: on the side opposite the key, tall, facing the mark
    const fd = nrm([-Math.sign(Math.cos(az)) * 0.82, 0.18, 0.55]);
    const fU = scl(nrm(crs(fd, [1, 0, 0])), 0.9), fV = scl(nrm(crs(fU, fd)), 0.5);
    const fc = scl(fd, 2.4);
    const ga = rad(13);
    const rdir = [0, Math.cos(ga), Math.sin(ga)];
    const rc = scl(rdir, 2.5), rU = [2.0, 0, 0], rV = scl([0, -Math.sin(ga), Math.cos(ga)], 0.12);
    const poolPos = mix(-0.2, 0.6, easeInOut(clamp(tl / (Dl * 0.6)))) - 0.08 * easeInOut(clamp((tl - Dl * 0.6) / (Dl * 0.3)));
    // everything above was built around a flat lid; carry it into the hero frame
    return { L: toW(L), kc: toWp(kc), kU: toW(kU), kV: toW(kV), bc: toWp(bc), bU: toW(bU), bV: toW(bV),
             rc: toWp(rc), rU: toW(rU), rV: toW(rV), fc: toWp(fc), fU: toW(fU), fV: toW(fV), poolPos };
  }

  let RW = W, RH = H;   // the size actually traced (smaller for quick previews)
  function tracePass(seg, tl, Dl, cam, first, sampleBase, spp, scissor) {
    const mat = seg.mat, st = studio(seg, tl, Dl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, accB.fb);
    gl.viewport(0, 0, RW, RH);
    if (scissor) { gl.enable(gl.SCISSOR_TEST); gl.scissor(scissor[0], 0, scissor[1] - scissor[0], RH); }
    gl.useProgram(tracer.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, accA.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, seg.tex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, seg.field.tex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, patTex);
    const U = tracer.u;
    const f1 = (k, v) => U[k] && gl.uniform1f(U[k], v);
    const f3 = (k, v) => U[k] && gl.uniform3fv(U[k], v);
    const i1 = (k, v) => U[k] && gl.uniform1i(U[k], v);
    i1('uAcc', 0); i1('uPlate', 1); i1('uField', 2); i1('uPattern', 3);
    f1('uPatOn', pat ? 1 : 0); f1('uPatDepth', (brief.pattern_depth ?? 1) * 0.9 * (mat.slope ?? 1.6) / 1.6);
    i1('uGobo', lit.gobo === 'window' ? 1 : lit.gobo === 'leaves' ? 2 : 0); f1('uGoboK', lit.gobo_k ?? 0.7); f1('uGoboT', tl * 0.025);
    i1('uFirst', first ? 1 : 0); i1('uSpp', spp); i1('uSampleBase', sampleBase); i1('uSteps', 128); i1('uVisSteps', 64); i1('uTwo', 2); i1('uFour', 4);
    gl.uniform2f(U.uRes, RW, RH);
    U.uPlateSize && gl.uniform2f(U.uPlateSize, seg.size[0], seg.size[1]);
    U.uFieldSize && gl.uniform2f(U.uFieldSize, fw, fh);
    U.uFMin && gl.uniform2f(U.uFMin, rect[0], rect[1]);
    U.uFSpan && gl.uniform2f(U.uFSpan, rect[2], rect[3]);
    f1('uDepth', (mat.slope ?? 1.6) * (brief.depth ?? 1) / seg.field.gmax);
    f1('uDepthPx', px * 0.004 * (mat.depth ?? 1) * (brief.depth ?? 1));
    f1('uPress', mat.press ?? 0); f1('uFloor', mat.floor ?? 0.85); f1('uAO', mat.ao ?? 0.3); f1('uShadowK', mat.shadow ?? 0.6);
    f1('uPool', Math.min(0.95, (mat.pool ?? 0.4) * (lit.pool ?? 1))); f1('uPoolPos', st.poolPos); f1('uPoolW', (mat.pool_width ?? 0.42) * (lit.pool_width ?? 1));
    f1('uFoilMix', seg.finish === 'foil' ? 1 : 0); f1('uFoilMetal', seg.foil.metal ? 1 : 0); f1('uFoilRough', seg.foil.rough);
    f3('uFoilF0', seg.foil.f0);
    f1('uDetail', mat.detail ?? 0.6); f1('uSheen', mat.sheen ?? 0); f1('uLip', mat.lip ?? 0.25); f1('uRag', mat.rag ?? 0.6);
    f1('uSpecF0', mat.spec_f0 ?? 0); f1('uRough', mat.rough ?? 0.4); f1('uFlat', mat.flatten ?? 0.5); f1('uSideK', mat.side ?? 0.85);
    f1('uProc', seg.proc ? 1 : 0);
    if (isTube) {
      const pa = seg.size[0] / seg.size[1], sx = aspect > pa ? 1 : aspect / pa;
      const S = (2 * Math.PI * shp.radius / aspect) * sx;   // circumference in plate widths
      f1('uPlateK', (2 * Math.max(1, Math.round(S / 2))) / S);
    } else f1('uPlateK', 1);
    f1('uThick', geo.thick); f1('uObjOn', objDef ? 1 : 0);
    U.uObj && gl.uniform4fv(U.uObj, obj);
    i1('uCards', geo.cards); i1('uTrim', geo.trim);
    U.uLid && gl.uniform4fv(U.uLid, geo.lid); U.uBook && gl.uniform4fv(U.uBook, geo.book);
    U.uTube && gl.uniform4fv(U.uTube, geo.tube); U.uTube2 && gl.uniform4fv(U.uTube2, geo.tube2);
    f3('uEdgeCol', geo.edgeCol); f1('uEdgeOn', geo.edgeOn);
    f1('uFloorZ', geo.floorZ); f1('uTopZ', geo.topZ); f1('uCycY', geo.cycY);
    f1('uFrameIn', frameLine ? frameLine.inset : 0); f1('uFrameW', frameLine ? frameLine.width : 0); f1('uFrameD', frameLine ? frameLine.depth : 0);
    f1('uKeyI', (mat.key ?? 1) * (brief.key ?? 150) * (lit.key ?? 1)); f1('uBarI', (mat.bar ?? 1) * (lit.bar ?? brief.bar ?? 9));
    f1('uRimI', lit.rim ?? brief.rim ?? 4); f1('uCeilI', (mat.ceiling ?? 1) * (lit.ceiling ?? brief.ceiling ?? 0.06));
    f1('uClampL', brief.clamp ?? 12);
    f3('uKeyC', st.kc); f3('uKeyU', st.kU); f3('uKeyV', st.kV);
    f3('uBarC', st.bc); f3('uBarU', st.bU); f3('uBarV', st.bV);
    f3('uRimC', st.rc); f3('uRimU', st.rU); f3('uRimV', st.rV);
    f3('uFillC', st.fc); f3('uFillU', st.fU); f3('uFillV', st.fV);
    f1('uFillI', lit.fill ?? (isTube ? 10 : 0));
    f3('uKeyCol', KEY); f3('uRimCol', RIM); f3('uL', st.L);
    f3('uTint', seg.tint); f3('uBackdrop', seg.backdrop); f3('uMetal', seg.metal);
    f3('uCamPos', cam.pos); f3('uCamR', cam.right); f3('uCamU', cam.up); f3('uCamF', cam.fwd);
    f1('uTanH', cam.tanH); f1('uFocus', cam.focus); f1('uLensR', cam.aperture * 2 * cam.focus * cam.tanH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }

  // ---- camera (same shot language as v7) ----
  const ends = segs.map((_, k) => (k === n - 1 ? D : (k + 1) * P));
  const starts = segs.map((_, k) => k * P);
  const PRESETS = {
    flyover: k => { const sg = k % 2 ? 1 : -1; return {
      start: { tilt: 46, yaw: 22 * sg, roll: 3 * sg, dist: 0.78, tx: 0.02 * sg, ty: 0.02 },
      mid:   { tilt: 40, yaw: -16 * sg, roll: -2 * sg, dist: 0.70, tx: -0.015 * sg, ty: 0.0 },
      end:   { tilt: 18, yaw: -4 * sg, roll: 0, dist: 0.86, tx: 0, ty: 0 } }; },
    slide: k => { const sg = k % 2 ? 1 : -1; return {
      start: { tilt: 38, yaw: 20 * sg, roll: 0, dist: 0.80, tx: 0.035 * sg, ty: 0 },
      mid:   { tilt: 38, yaw: 0, roll: 0, dist: 0.78, tx: 0, ty: 0 },
      end:   { tilt: 38, yaw: -20 * sg, roll: 0, dist: 0.80, tx: -0.035 * sg, ty: 0 } }; },
    static: () => ({
      start: { tilt: 32, yaw: -14, roll: 0, dist: 0.86, tx: 0, ty: 0 },
      mid:   { tilt: 32, yaw: -14, roll: 0, dist: 0.84, tx: 0, ty: 0 },
      end:   { tilt: 32, yaw: -14, roll: 0, dist: 0.82, tx: 0, ty: 0 } }),
    flat: () => ({
      start: { tilt: 0, yaw: 0, roll: 0, dist: 1.1, tx: 0, ty: 0 },
      mid:   { tilt: 0, yaw: 0, roll: 0, dist: 1.06, tx: 0, ty: 0 },
      end:   { tilt: 0, yaw: 0, roll: 0, dist: 1.02, tx: 0, ty: 0 } }),
    // a slow turn around the object, light sliding over the material
    orbit: k => { const sg = k % 2 ? -1 : 1; return {
      start: { tilt: 34, yaw: -48 * sg, roll: 0, dist: 0.96, tx: 0, ty: 0 },
      mid:   { tilt: 27, yaw: 0, roll: 0, dist: 0.9, tx: 0, ty: 0 },
      end:   { tilt: 22, yaw: 44 * sg, roll: 0, dist: 0.95, tx: 0, ty: 0 } }; },
    // a straight, calm push from wide to close
    push: () => ({
      start: { tilt: 24, yaw: -8, roll: 0, dist: 1.3, tx: 0, ty: 0.02 },
      mid:   { tilt: 17, yaw: -4, roll: 0, dist: 0.98, tx: 0, ty: 0.01 },
      end:   { tilt: 10, yaw: 0, roll: 0, dist: 0.74, tx: 0, ty: 0 } }),
    // from a low macro rising to the poster
    rise: () => ({
      start: { tilt: 66, yaw: -20, roll: 2, dist: 0.5, tx: -0.03, ty: -0.12, ap: 1.6 },
      mid:   { tilt: 40, yaw: -10, roll: 1, dist: 0.72, tx: 0, ty: -0.04, ap: 1.2 },
      end:   { tilt: 8, yaw: 0, roll: 0, dist: 1.05, tx: 0, ty: 0, ap: 0.7 } }),
  };
  const camMode = brief.camera || 'editorial';
  let keys = [];
  if (Array.isArray(brief.camera_keys)) keys = brief.camera_keys;
  else if (camMode === 'editorial') {
    const order = segs.map((_, k) => (k === 0 && n > 1 ? 'hook' : k === n - 1 ? 'poster' : ['glide', 'macro'][(k - 1) % 2]));
    keys.push({ t: 0, ...SHOTS.hook.start });
    segs.forEach((_, k) => {
      const s = SHOTS[order[k]];
      const end = k === n - 1 ? D - (loop ? WIPE + 0.15 : 0) : ends[k];
      if (k === n - 1) keys.push({ t: starts[k] + Math.min(1.6, (end - starts[k]) * 0.45), ...s.mid });
      else keys.push({ t: (starts[k] + ends[k]) / 2, ...s.mid });
      keys.push({ t: end, ...s.end });
    });
    if (loop) keys.push({ t: D, ...SHOTS.hook.start });
  } else {
    const preset = PRESETS[camMode] || PRESETS.flyover;
    segs.forEach((_, k) => {
      const c = preset(k);
      if (k === 0) keys.push({ t: 0, ...c.start });
      keys.push({ t: (starts[k] + ends[k]) / 2, ...c.mid });
      keys.push({ t: ends[k], ...c.end });
    });
  }
  const FIELDS = ['tilt', 'yaw', 'roll', 'dist', 'tx', 'ty', 'ap'];
  keys = keys.map(k => ({ ap: 1, ...k }));
  // the poster moment: where the frontal shot settles (before the loop wipe)
  const posterTime = Array.isArray(brief.camera_keys) ? Math.min(D, brief.poster_time ?? keys[keys.length - 1].t)
    : camMode === 'editorial' ? D - (loop ? WIPE + 0.15 : 0) : D;
  // poster_view: the end frame the user chose (e.g. by turning the object in the web preview)
  if (brief.poster_view) {
    let j = 0;
    keys.forEach((k, i) => { if (Math.abs(k.t - posterTime) < Math.abs(keys[j].t - posterTime)) j = i; });
    keys[j] = { ...keys[j], ...brief.poster_view, t: keys[j].t };
  }
  function camParams(t) {
    if (t <= keys[0].t) return keys[0];
    const nk = keys.length;
    if (t >= keys[nk - 1].t) return keys[nk - 1];
    let i = 0; while (keys[i + 1].t < t) i++;
    const a = keys[i], b = keys[i + 1], h = b.t - a.t, u = (t - a.t) / h;
    const h00 = 2*u*u*u - 3*u*u + 1, h10 = u*u*u - 2*u*u + u, h01 = -2*u*u*u + 3*u*u, h11 = u*u*u - u*u;
    const tan = (j, f) => (j <= 0 || j >= nk - 1) ? 0 : (keys[j + 1][f] - keys[j - 1][f]) / (keys[j + 1].t - keys[j - 1].t);
    const out = {};
    for (const f of FIELDS) out[f] = h00 * a[f] + h10 * h * tan(i, f) + h01 * b[f] + h11 * h * tan(i + 1, f);
    return out;
  }
  const FOV = rad(brief.fov ?? 30), tanH = Math.tan(FOV / 2);
  function camera(t) { return camFrom(camParams(t)); }
  // view: { tilt, yaw, roll, dist, tx, ty, ap } in the same units as camera_keys
  function camFrom(c) {
    const th = rad(c.tilt * (isTube ? 0.55 : 1)), yw = rad(c.yaw), rl = rad(c.roll);   // shots made for a lid look less steeply down at a standing object
    const tgt = [c.tx * aspect, c.ty, 0];
    const dist = (0.5 / tanH) * c.dist;
    // flat objects: tilt leans the camera toward the near edge, yaw turns it around the table's vertical.
    // A standing object: tilt raises the camera above the label, yaw walks around the object's vertical axis.
    const o = isTube ? [Math.sin(yw) * Math.cos(th), Math.sin(th), Math.cos(yw) * Math.cos(th)]
                     : [Math.sin(th) * Math.sin(yw), -Math.sin(th) * Math.cos(yw), Math.cos(th)];
    const pos = tgt.map((x, i) => x + o[i] * dist);
    const fwd = o.map(x => -x);
    const ref = isTube ? [0, 1, 0] : [-Math.sin(yw), Math.cos(yw), 0];
    const right = nrm(crs(fwd, ref));
    const up = crs(right, fwd);
    const cr = Math.cos(rl), sr = Math.sin(rl);
    const r2 = right.map((x, i) => x * cr + up[i] * sr), u2 = up.map((x, i) => -right[i] * sr + x * cr);
    return { pos: toWp(pos), fwd: toW(fwd), right: toW(r2), up: toW(u2), tanH, focus: dist, aperture: (brief.aperture ?? 0.03) * c.ap };
  }

  const local = (k, t) => t - k * P;
  const lightLen = k => (k === n - 1 ? last : P + WIPE);

  // which variants are on screen at time t, and where the wipe line is
  function layout(t) {
    // looping films wrap; others clamp (motion-blur samples of the first frame fall slightly before 0)
    t = loop ? ((t % D) + D) % D : clamp(t, 0, D);
    const k = Math.min(n - 1, Math.floor(t / P));
    if (loop && t > D - WIPE && (n > 1 || Array.isArray(brief.camera_keys))) {
      const w = mix(-0.01, 1.01, easeInOut(clamp((t - (D - WIPE)) / WIPE)));
      return { t, w, A: [segs[n - 1], local(n - 1, t), lightLen(n - 1)], B: [segs[0], t - D, lightLen(0)] };
    }
    if (k > 0 && local(k, t) < WIPE) {
      const w = mix(-0.01, 1.01, easeInOut(clamp(local(k, t) / WIPE)));
      return { t, w, A: [segs[k - 1], local(k - 1, t), lightLen(k - 1)], B: [segs[k], local(k, t), lightLen(k)] };
    }
    return { t, w: -1, A: [segs[k], local(k, t), lightLen(k)], B: null };
  }

  // view (optional): a fixed camera, e.g. the web page's drag-to-turn preview; the light still follows t
  // abort (optional): checked between passes; when it returns true the frame is dropped and draw resolves false
  // res (optional, 0.25–1): trace fewer pixels for quick previews on slow graphics; the frame is upscaled
  // GPU jobs are kept near 40 ms: a long job freezes the whole browser (no clicks, no painting) on slow graphics.
  // The cost is learned per million pixel-samples, so a small quick frame does not talk a big pass into one huge job.
  // Shared by every renderer on the page (GPU_COST), so a new object or format starts from what this GPU is known to do;
  // before the first measurement a pass is cut into 8 strips to be safe.
  let strips = 1;
  const STRIP_MS = 40;
  function tune(ms, mu) {
    if (mu <= 0) return;
    const k = ms / mu;
    GPU_COST.msPerMU = GPU_COST.msPerMU ? GPU_COST.msPerMU * 0.6 + k * 0.4 : k;
  }
  const planStrips = mu => (strips = GPU_COST.msPerMU ? Math.max(1, Math.min(64, Math.ceil(GPU_COST.msPerMU * mu / STRIP_MS))) : 16);
  // wait for the GPU without blocking the page: gl.finish() returns at once on some drivers (SwiftShader), so a fence is polled
  async function gpuDone() {
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!f) { gl.finish(); return; }
    try { while (gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise(r => setTimeout(r, 2)); }
    finally { gl.deleteSync(f); }
  }
  async function draw(t, passes = PASSES, spp = SPP, view = null, abort = null, res = 1) {
    res = clamp(res, 0.25, 1);
    RW = Math.max(1, Math.round(W * res)); RH = Math.max(1, Math.round(H * res));
    const fixed = view ? camFrom({ roll: 0, tx: 0, ty: 0, ap: 1, ...view }) : null;
    for (let p = 0; p < passes; p++) {
      // motion blur: every pass is a different instant while the shutter is open
      const tp = t + (passes > 1 ? ((p + 0.5) / passes - 0.5) * SHUTTER / fps : 0);
      const ly = layout(tp);
      const cam = fixed || camera(ly.t);
      const base = p * spp;
      // the parts of this pass: one per variant across the wipe line, each cut into vertical strips on a slow GPU
      const parts = [];
      if (ly.B) {
        const x = Math.round(clamp(ly.w) * RW);
        if (x > 0) parts.push([ly.B, 0, x]);
        if (x < RW) parts.push([ly.A, x, RW]);
      } else parts.push([ly.A, 0, RW]);
      const mu = RW * RH * spp / 1e6;
      if (planStrips(mu) === 1) {
        // fast GPU: one job per part; time the first pass of each call to keep the cost estimate current
        const t0 = p === 0 ? performance.now() : 0;
        for (const [V, x0, x1] of parts) tracePass(V[0], V[1], V[2], cam, p === 0, base, spp, ly.B ? [x0, x1] : null);
        [accA, accB] = [accB, accA];
        if (p === 0) { await gpuDone(); tune(performance.now() - t0, mu); if (abort && abort((p + 1) / passes)) return false; }
        else if (passes > 4 && p % 4 === 3) { await gpuDone(); if (abort && abort((p + 1) / passes)) return false; }
      } else {
        // slow GPU: small jobs, and the page gets a turn after each one, so clicks and the loader keep working
        for (let k = 0; k < strips; k++) {
          const s0 = Math.round(k * RW / strips), s1 = Math.round((k + 1) * RW / strips);
          const t0 = performance.now();
          for (const [V, x0, x1] of parts) {
            const a0 = Math.max(s0, x0), a1 = Math.min(s1, x1);
            if (a1 > a0) tracePass(V[0], V[1], V[2], cam, p === 0, base, spp, [a0, a1]);
          }
          await gpuDone(); const sm = performance.now() - t0; tune(sm, mu / strips);
          if (abort && abort((p + 1) / passes)) return false;
        }
        [accA, accB] = [accB, accA];
      }
    }
    // resolve → glow mips → AgX
    gl.bindFramebuffer(gl.FRAMEBUFFER, resolved.fb);
    gl.viewport(0, 0, RW, RH);
    gl.useProgram(resolve.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, accA.tex);
    gl.uniform1i(resolve.u.uAcc, 0);
    gl.uniform1f(resolve.u.uExposure, (brief.exposure ?? 1) * (lit.exposure ?? 1));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, resolved.tex);
    gl.generateMipmap(gl.TEXTURE_2D);

    const ly = layout(t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(final.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, resolved.tex);
    const F = final.u;
    gl.uniform1i(F.uImg, 0);
    gl.uniform2f(F.uRes, W, H);
    gl.uniform1f(F.uWipe, ly.w);
    gl.uniform1f(F.uLineW, (brief.line_width ?? 3) * W / 1080);
    gl.uniform1f(F.uBloom, res < 1 ? 0 : brief.bloom ?? 0.3);   // the glow mips would pick up stale pixels around a small frame
    F.uUvScale && gl.uniform2f(F.uUvScale, RW / W, RH / H);
    gl.uniform1f(F.uGrain, brief.grain ?? 0.012);
    gl.uniform1f(F.uSat, brief.saturation ?? 1.12);
    gl.uniform1f(F.uPunch, brief.punch ?? 1.12);
    F.uSoft && gl.uniform1f(F.uSoft, passes * spp < 4 ? 1 : passes * spp < 12 ? 0.5 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let disposed = false;
  return {
    W, H, fps, timings: T, get strips() { return strips; }, variant: `${geo.shape}|${geo.shape === 1 ? geo.slabMode : 0}`, duration: D, frames: Math.round(D * fps), posterTime, canvas: cv, gl,
    draw: (t, passes, spp, view, abort, res) => { if (disposed) throw new Error('renderer disposed'); return draw(t, passes, spp, view, abort, res); },
    viewAt: t => ({ ...camParams(t) }),
    dispose() {
      disposed = true;
      for (const s of segs) gl.deleteTexture(s.tex);
      for (const f of fields.values()) gl.deleteTexture(f.tex);
      for (const t of [accA, accB, resolved]) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
      if (patTex) gl.deleteTexture(patTex);
      for (const p of [tracer, resolve, final]) gl.deleteProgram(p.p);
      gl.deleteBuffer(vb);
    },
  };
}

// ---------- kit entry: template/index.html ----------

export async function boot() {
  const params = new URLSearchParams(location.search);
  const ROOT = ROOT_DEFAULT;
  const brief = Object.assign(await loadJSON(ROOT + 'brief.json'), JSON.parse(params.get('brief') || '{}'));
  const plates = await loadJSON(ROOT + 'plates/plates.json');
  const materials = await loadJSON(ROOT + 'template/materials.json');
  const cv = document.getElementById('c');
  const r = await createQM({ canvas: cv, brief, plates, materials, root: ROOT });
  const { W, H, fps, duration: D } = r;
  const draw = r.draw;

  window.qm = {
    ready: true, W, H, fps, duration: D, frames: r.frames,
    async frame(i) { await draw(i / fps); return cv.toDataURL('image/png'); },
    async capture(i, name) {
      await draw(i / fps);
      // bytes from a data URL, not a Blob: headless Chrome keeps Blobs alive and stalls after ~500 MB
      const b64 = cv.toDataURL('image/png').split(',')[1];
      const bin = atob(b64);
      const body = new Uint8Array(bin.length);
      for (let q = 0; q < bin.length; q++) body[q] = bin.charCodeAt(q);
      for (let attempt = 0; ; attempt++) {
        try {
          const rsp = await fetch('/__frame/' + encodeURIComponent(name), { method: 'POST', body });
          return rsp.status;
        } catch (e) {
          if (attempt >= 4) throw new Error(`frame ${i} upload failed: ${e.message}`);
          await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
        }
      }
    },
    async at(t, passes, spp) { await draw(t, passes, spp); },
  };

  if (!params.has('render')) {
    // live preview: a few samples per frame (noisy); renders use the full sample count
    const t0 = performance.now();
    const tick = async () => { await draw(((performance.now() - t0) / 1000) % D, 1, 2); requestAnimationFrame(tick); };
    tick();
  } else {
    await draw(0, 1, 1);
  }
}

export function bootWithErrors() {
  return boot().catch(e => {
    window.qm = { error: String(e && e.message || e) };
    document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;position:fixed;top:8px;left:8px">${window.qm.error}</pre>`);
  });
}
