// Poinçon · web page. Everything runs in this tab: the logo is read locally, the film is rendered on the
// visitor's graphics card with the same renderer as the kit (../template/qm.js) and encoded to MP4 here.
import { createQM, SHOTS, resolveShape, LIGHTS, warmShaders } from '../template/qm.js';
import { Muxer, ArrayBufferTarget } from './vendor/mp4-muxer-5.1.3.mjs';
import { barLoader } from './bar-loader.js';

const ROOT = '../';
const SAMPLE_LOGO = ROOT + 'assets/logos/orrin.svg';
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const params = new URLSearchParams(location.search);

// ---------- looks ----------
const LOOKS = [
  { id: 'oxblood', l1: 'Oxblood suede', l2: 'Champagne foil', img: 'img/oxblood.webp',
    seq: [{ plate: 'oxblood-suede', finish: 'foil', foil_color: 'champagne' }] },
  { id: 'bone', l1: 'Bone paper', l2: 'Pressed, no ink', img: 'img/bone.webp',
    seq: [{ plate: 'bone-paper', finish: 'blind' }] },
  { id: 'black', l1: 'Black on black', l2: 'Gloss black foil', img: 'img/black.webp',
    seq: [{ plate: 'black-paper', finish: 'foil', foil_color: 'black' }] },
  { id: 'titanium', l1: 'Brushed titanium', l2: 'Engraved', img: 'img/titanium.webp',
    seq: [{ plate: 'titanium-brushed', finish: 'blind' }] },
  { id: 'all', l1: 'All four', l2: 'One video through every material', img: 'img/all-wide.webp', seq: null, wide: true },
];
LOOKS[4].seq = LOOKS.slice(0, 4).map(l => l.seq[0]);

// Draft: half the frames and a quarter of the light samples; Final: what the kit renders.
const QUALITY = {
  draft: { fps: 30, passes: 8, spp: 2, bitrate: 12e6 },
  final: { fps: 60, passes: 32, spp: 4, bitrate: 30e6 },
};

// One material gets the same shot language as the showcase, in one continuous move that ends on the poster.
const SINGLE_D = 11;
const LOOP_TAIL = 1.25;   // the wipe back to the first frame (1.1 s) plus a breath
function singleCameraKeys(loop) {
  const plan = [[0, SHOTS.hook.start], [1.8, SHOTS.hook.mid], [3.6, SHOTS.hook.end], [5.4, SHOTS.glide.mid],
    [7.2, SHOTS.glide.end], [9.0, SHOTS.macro.mid], [10.8, SHOTS.macro.end], [12.4, SHOTS.poster.mid], [14.15, SHOTS.poster.end]];
  // the poster holds still for the last 0.6 s, or the film wipes back to its first frame
  const k = (SINGLE_D - (loop ? LOOP_TAIL : 0.6)) / 14.15;
  const keys = plan.map(([t, s]) => ({ t: +(t * k).toFixed(3), ...s }));
  if (loop) keys.push({ t: SINGLE_D, ...SHOTS.hook.start });
  return keys;
}

// ---------- objects ----------
const ICON = {
  box: '<path d="M17 6 29 12 17 18 5 12Z"/><path d="M5 12v10l12 6V18"/><path d="M29 12v10l-12 6"/>',
  tube: '<ellipse cx="17" cy="7.5" rx="7" ry="2.6"/><path d="M10 7.5V26a7 2.6 0 0 0 14 0V7.5"/><path d="M10 12.5a7 2.6 0 0 0 14 0"/>',
  tin: '<ellipse cx="17" cy="12.5" rx="11" ry="4.2"/><path d="M6 12.5v8.5a11 4.2 0 0 0 22 0v-8.5"/><path d="M6 16.2a11 4.2 0 0 0 22 0"/>',
  coaster: '<ellipse cx="17" cy="15.5" rx="12" ry="5.6"/><path d="M5 15.5v2.2a12 5.6 0 0 0 24 0v-2.2"/><ellipse cx="17" cy="15.5" rx="8" ry="3.6"/>',
  card: '<path d="M5 17 19 10l10 5-14 7Z"/><path d="M5 17v1.8l10 5 14-7V15"/><path d="M8 13.6 20 7.6l7 3.4"/>',
  book: '<path d="M5 13 19 7l10 5-14 6Z"/><path d="M5 13v7l10 5 14-6v-7"/><path d="M7.5 16 15 19.8l12-5.2"/><path d="M7.5 18.4 15 22.2l12-5.2"/>',
  plane: '<rect x="5" y="7" width="24" height="20" rx="2"/><path d="M5 15l8-8M5 23 21 7M9 27 29 7M17 27l12-12"/>',
};
const SHAPES = [
  { id: 'box', label: 'Box' }, { id: 'tube', label: 'Tube' }, { id: 'tin', label: 'Tin' }, { id: 'card', label: 'Card' },
  { id: 'coaster', label: 'Coaster' }, { id: 'book', label: 'Booklet' }, { id: 'plane', label: 'Surface' },
];
const TRIM_SW = [['same', 'Same as the material', null], ['silver', 'Brushed silver', '#c9cbcf'], ['gold', 'Brushed gold', '#d8b06a'],
  ['gloss-black', 'Gloss black', '#111'], ['matte-black', 'Matte black', '#3a3a3c']];
const EDGE_SW = [[null, 'No painted edge', null], ['#141414', 'Black', '#141414'], ['#f2eee6', 'White', '#f2eee6'], ['#8e1c24', 'Red', '#8e1c24'],
  ['#1e2c4c', 'Navy', '#1e2c4c'], ['#c09045', 'Gold', '#c09045'], ['#24463b', 'Green', '#24463b']];
const CARD_SIZES = { business: 0.647, invitation: 0.709, square: 1 };
const CAMS = [['editorial', 'Editorial'], ['orbit', 'Orbit'], ['push', 'Push in'], ['rise', 'Rise'], ['slide', 'Slide'], ['static', 'Still']];
const LIGHT_CHIPS = [['studio', 'Studio'], ['window', 'North window'], ['garden', 'Garden'], ['raking', 'Raking'], ['soft', 'Soft'], ['spot', 'Spotlight'], ['golden', 'Late sun'], ['gallery', 'Gallery']];
const PATTERNS = [['none', 'None'], ['letters', 'Letters'], ['circles', 'Rings']];
// the page takes the tone of the material
const LOOK_GROUND = { oxblood: '#2a0d12', bone: '#4a4540', black: '#18171a', titanium: '#1b1c1e', all: '#201b1a' };
const LENS = { wide: 40, normal: 30, tele: 20 };
// finish and backdrop can be chosen apart from the material ('default' keeps the material's own pairing)
const FINISHES = [['default', 'As designed'], ['blind', 'Pressed'], ['champagne', 'Champagne'], ['gold', 'Gold'], ['silver', 'Silver'],
  ['copper', 'Copper'], ['rose', 'Rose gold'], ['black', 'Gloss black']];
const BACKDROPS = [[null, 'Matched to the material', null], ['#141416', 'Ink', '#141416'], ['#5f5a54', 'Stone', '#5f5a54'], ['#b9ad9a', 'Sand', '#b9ad9a'],
  ['#c8c9cb', 'Fog', '#c8c9cb'], ['#2a0c11', 'Oxblood', '#2a0c11'], ['#1d2b25', 'Forest', '#1d2b25'], ['#172033', 'Navy', '#172033']];

// ---------- scenes: one click to a finished look ----------
const SCENES = [
  { id: 'tube', label: 'Gift tube', apply: s => { s.obj.shape = 'tube'; Object.assign(s.obj.tube, { trim: 'gold', base: true, lid: true }); s.look = 'oxblood'; s.finish = 'default'; s.backdrop = null; s.light = { preset: 'studio', manual: {} }; s.cam.move = 'editorial'; } },
  { id: 'coasters', label: 'Coasters', apply: s => { s.obj.shape = 'coaster'; Object.assign(s.obj.coaster, { count: 3, edge: '#8e1c24', thick: true }); s.look = 'bone'; s.finish = 'default'; s.backdrop = null; s.light = { preset: 'studio', manual: {} }; s.cam.move = 'orbit'; } },
  { id: 'cards', label: 'Black cards', apply: s => { s.obj.shape = 'card'; Object.assign(s.obj.card, { count: 3, edge: '#c09045', thick: true, size: 'business' }); s.look = 'black'; s.finish = 'default'; s.backdrop = null; s.light = { preset: 'studio', manual: {} }; s.cam.move = 'editorial'; } },
  { id: 'tin', label: 'Titanium tin', apply: s => { s.obj.shape = 'tin'; Object.assign(s.obj.tin, { height: 0.14, lid: true }); s.look = 'titanium'; s.finish = 'default'; s.backdrop = null; s.light = { preset: 'gallery', manual: {} }; s.cam.move = 'orbit'; } },
  { id: 'ivory', label: 'Ivory box', apply: s => { s.obj.shape = 'box'; Object.assign(s.obj.box, { lid: true, height: 0.09, width: 1, lidPart: 0.4 }); s.look = 'bone'; s.finish = 'gold'; s.backdrop = '#172033'; s.light = { preset: 'studio', manual: {} }; s.cam.move = 'rise'; } },
  { id: 'showcase', label: 'Showcase', apply: s => { s.obj.shape = 'box'; Object.assign(s.obj.box, { lid: false, height: 0.05, width: 1 }); s.look = 'all'; s.finish = 'default'; s.backdrop = null; s.light = { preset: 'studio', manual: {} }; s.cam.move = 'editorial'; } },
];

// ---------- state ----------
const state = {
  logo: null,          // { url, name, ar, mask, sample, w }
  word: '', sub: '',
  look: 'all', format: '9:16', quality: null,
  peek: 0,             // with "All four": which material the preview shows
  obj: {
    shape: 'box',
    box: { width: 1, height: 0.05, lid: false, lidPart: 0.4 },
    tube: { height: 0.92, radius: 0.15, lid: true, lidPart: 0.22, trim: 'same', base: false },
    card: { size: 'business', thick: false, edge: null, count: 1 },
    tin: { height: 0.12, lid: true, lidPart: 0.38 },
    coaster: { thick: false, edge: null, count: 1 },
    book: { cover: 'hard', thickness: 0.045 },
  },
  cam: { move: 'editorial', lens: 'normal', blur: 1, loop: null },   // loop null = automatic (the showcase loops)
  finish: 'default', backdrop: null,
  mark: { scale: 0.8, y: 0 },
  font: 'Marcellus.woff2', pattern: 'none',
  multi: false,
  light: { preset: 'studio', manual: {} },
};
let plates, materials, FONTS = null;
const fontURL = () => ROOT + 'assets/fonts/' + state.font;
function fontInfo() {
  for (const c of FONTS?.categories || []) for (const f of c.fonts) if (f.file === state.font) return { ...f, cat: c.id };
  return { file: 'Marcellus.woff2', name: 'Marcellus', weight: 400, tracking: 0.2, cat: 'flared' };
}
let calib = null;      // { a: seconds per sample-pass, b: seconds per frame overhead, px } from the poster
let current = null;    // { r, canvas } renderer shown on the stage
let mode = 'setup';
let stopFlag = false;
let lastFilms = null;

// settings and the logo stay in this browser (localStorage), so a reload keeps the work
const SAVE_KEY = 'quietmark.settings.v1', LOGO_KEY = 'quietmark.logo.v1';
let saveTimer = 0;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { const { logo, ...rest } = state; localStorage.setItem(SAVE_KEY, JSON.stringify(rest)); } catch {}
  }, 300);
}
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    const merge = (dst, src) => { for (const k of Object.keys(src)) {
      if (!(k in dst)) continue;
      if (dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k]) && src[k] && typeof src[k] === 'object') merge(dst[k], src[k]);
      else dst[k] = src[k];
    } };
    merge(state, saved);
    state.multi = false;
    if (!state.light.manual || typeof state.light.manual !== 'object') state.light.manual = {};
  } catch {}
}
function saveLogo(file) {
  try {
    if (!file || file.size > 1.5e6) { localStorage.removeItem(LOGO_KEY); return; }
    const fr = new FileReader();
    fr.onload = () => { try { localStorage.setItem(LOGO_KEY, JSON.stringify({ name: file.name, type: file.type, data: fr.result })); } catch {} };
    fr.readAsDataURL(file);
  } catch {}
}
async function restoreLogo() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOGO_KEY) || 'null');
    if (!saved || !saved.data) return false;
    const blob = await (await fetch(saved.data)).blob();
    await setLogo(new File([blob], saved.name || 'logo', { type: saved.type || blob.type }));
    return !!state.logo;
  } catch { return false; }
}

function effectiveName() {
  const sample = state.logo?.sample;
  return {
    word: state.word.trim() || (sample ? 'Orrin' : ''),
    sub: state.sub.trim() || (sample && !state.word.trim() ? 'Atelier' : ''),
  };
}

const ASPECT = { '9:16': 1080 / 1920, '4:5': 1080 / 1350, '1:1': 1 };
function objectBrief(fmt = state.format) {
  const o = state.obj, sh = o.shape;
  if (sh === 'plane') return false;
  if (sh === 'box') {
    const b = o.box, auto = (0.86 * ASPECT[fmt]) / 0.8;
    return { shape: 'box', ratio: auto * b.width, size: 1, thickness: b.height, lid: b.lid ? b.height * b.lidPart : 0,
             corner: b.height > 0.15 ? 0.014 : 0.022 };
  }
  if (sh === 'tube') {
    const t = o.tube;
    return { shape: 'tube', height: t.height, radius: t.radius, lid: t.lid ? t.height * t.lidPart : 0, trim: t.trim, base: t.base ? 0.05 : 0 };
  }
  if (sh === 'card') {
    const c = o.card;
    return { shape: 'card', ratio: CARD_SIZES[c.size], size: c.size === 'business' ? 0.86 : 0.94, thickness: c.thick ? 0.011 : 0.0045,
             edge_color: c.edge, count: c.count, corner: c.size === 'square' ? 0.016 : 0.01 };
  }
  if (sh === 'tin') {
    const t = o.tin;
    return { shape: 'tin', thickness: t.height, lid: t.lid ? t.height * t.lidPart : 0 };
  }
  if (sh === 'coaster') {
    const c = o.coaster;
    return { shape: 'coaster', thickness: c.thick ? 0.02 : 0.012, edge_color: c.edge, count: c.count };
  }
  const k = o.book;
  return { shape: 'book', thickness: k.thickness, cover: k.cover === 'hard' ? 0.0075 : 0.0025, inset: k.cover === 'hard' ? 0.008 : 0.0015,
           corner: k.cover === 'hard' ? 0.007 : 0.004 };
}

function buildBrief(q, lookId = state.look, fmt = state.format) {
  const look = LOOKS.find(l => l.id === lookId);
  const { word, sub } = effectiveName();
  const ar = state.logo?.ar || 1;
  const fmtK = { '9:16': 1, '4:5': 0.9, '1:1': 0.82 }[fmt];
  const object = objectBrief(fmt);
  let lw = (word ? 0.56 : 0.64) * fmtK;
  // the mark scales with the face it sits on: a smaller card face, or the visible front of a tube
  if (object && object.shape === 'tube') lw = (word ? 1.15 : 1.6) * object.radius / ASPECT[fmt];
  else if (object && object.shape !== 'box') {
    const r = resolveShape(object, ASPECT[fmt]);
    const fit = Math.min(r.w / 0.86, r.h / 0.8);
    lw *= r.round ? Math.max(fit, 0.82) : fit;   // a round face is wide enough for the mark even when it is short
  }
  if (ar < 1) lw *= Math.max(0.55, ar);          // tall marks get narrower so the group stays on the lid
  if (ar > 2.2 && !word) lw = Math.min(0.72, lw * 1.12);
  const brief = {
    wordmark: word, subline: sub, uppercase: true, layout: 'stack',
    logo_width: +Math.min(0.8, lw * state.mark.scale).toFixed(3), logo_mask: state.logo?.mask || 'alpha',
    logo_y: +(0.46 - state.mark.y).toFixed(3),
    format: fmt, fps: q.fps, passes: q.passes, spp: q.spp,
    font: state.font, font_weight: fontInfo().weight, tracking: fontInfo().tracking,
    pattern: state.pattern !== 'none' ? state.pattern : undefined,
    sequence: look.seq.map(it => {
      const o = { ...it };
      if (state.finish === 'blind') { o.finish = 'blind'; delete o.foil_color; }
      else if (state.finish !== 'default') { o.finish = 'foil'; o.foil_color = state.finish; }
      if (state.backdrop) o.backdrop = state.backdrop;
      return o;
    }),
  };
  brief.object = object;
  if (object && object.shape === 'card' && !object.edge_color) brief.frame_line = false;
  // camera; a seamless loop needs the editorial move (it wipes back to the first frame)
  const c = state.cam;
  const loop = c.move === 'editorial' && (c.loop ?? look.id === 'all');
  if (look.id === 'all') Object.assign(brief, { duration: 4.6, loop });
  else Object.assign(brief, { duration: SINGLE_D, loop });
  if (c.move === 'editorial') {
    if (look.id !== 'all') { brief.camera_keys = singleCameraKeys(loop); if (loop) brief.poster_time = SINGLE_D - LOOP_TAIL; }
  } else brief.camera = c.move;
  brief.fov = LENS[c.lens];
  brief.aperture = +(0.03 * c.blur).toFixed(4);
  // light
  brief.light = { preset: state.light.preset, ...state.light.manual };
  return brief;
}

// ---------- GPU ----------
function gpuInfo() {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  if (!gl) return null;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  let name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const ok = !!gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const m = /ANGLE \(([^,]+),\s*([^,(]+?)(?:\s*\(0x[0-9a-f]+\))?\s*(?:Direct3D|D3D|OpenGL|Vulkan|Metal|,|\))/i.exec(name);
  const pretty = (m ? m[2] : name).replace(/\(R\)|\(TM\)/g, '').replace(/\s+/g, ' ').trim();
  const integrated = /intel|iris|uhd graphics|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe|microsoft basic/i.test(name);
  return { name: pretty, raw: name, integrated, floatOK: ok, software: /swiftshader|llvmpipe|basic render/i.test(name) };
}

// ---------- logo ----------
async function readLogo(file, sample = false) {
  const isSVG = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
  const isRaster = /image\/(png|webp)/i.test(file.type) || /\.(png|webp)$/i.test(file.name);
  if (!isSVG && !isRaster) throw new Error('Please use an SVG or a PNG with a transparent background.');
  if (file.size > 25e6) throw new Error('This file is too large. Please use one under 25 MB.');

  let url, svgDoc = null, notes = [];
  if (isSVG) {
    const txt = await file.text();
    svgDoc = new DOMParser().parseFromString(txt, 'image/svg+xml');
    const svg = svgDoc.documentElement;
    if (svg.nodeName.toLowerCase() !== 'svg' || svgDoc.querySelector('parsererror')) throw new Error('This SVG could not be read. Try exporting it again.');
    svg.querySelectorAll('script, foreignObject').forEach(n => n.remove());
    let vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || vb.some(isNaN) || vb[2] <= 0 || vb[3] <= 0) {
      const w = parseFloat(svg.getAttribute('width')) || 1000, h = parseFloat(svg.getAttribute('height')) || 1000;
      vb = [0, 0, w, h]; svg.setAttribute('viewBox', vb.join(' '));
    }
    const s = 2000 / Math.max(vb[2], vb[3]);
    svg.setAttribute('width', vb[2] * s); svg.setAttribute('height', vb[3] * s);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  } else {
    url = URL.createObjectURL(file);
  }
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This image could not be opened.')); i.src = url; });
  const nw = img.naturalWidth || 1000, nh = img.naturalHeight || 1000;

  // find the drawn area and decide how to read the mark: by transparency, or by darkness on a light background
  const S = 1024, k = S / Math.max(nw, nh);
  const cw = Math.max(1, Math.round(nw * k)), ch = Math.max(1, Math.round(nh * k));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, cw, ch);
  const d = g.getImageData(0, 0, cw, ch).data;
  let transparent = 0;
  for (let i = 3; i < d.length; i += 16) if (d[i] < 250) transparent++;
  const opaque = transparent / (d.length / 16) < 0.02;
  let mask = 'alpha';
  if (opaque) {
    const corner = (x, y) => { const i = (y * cw + x) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 3; };
    const bg = (corner(1, 1) + corner(cw - 2, 1) + corner(1, ch - 2) + corner(cw - 2, ch - 2)) / 4;
    if (bg > 200) { mask = 'dark'; notes.push('Your logo has a white background, so the dark parts are pressed.'); }
    else throw new Error('This logo has a solid background. Please use a version with a transparent background (or a dark logo on white).');
  }
  const cov = i => mask === 'dark' ? (d[i + 3] / 255) * (1 - (d[i] + d[i + 1] + d[i + 2]) / 765) : d[i + 3] / 255;
  let x0 = cw, y0 = ch, x1 = -1, y1 = -1;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    if (cov((y * cw + x) * 4) > 0.06) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('This logo looks empty. Please check the file.');
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.02) + 1;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(cw - 1, x1 + pad); y1 = Math.min(ch - 1, y1 + pad);
  const fx = x0 / cw, fy = y0 / ch, fw = (x1 - x0 + 1) / cw, fh = (y1 - y0 + 1) / ch;

  // trim empty margins so the mark fills its slot
  if (fw < 0.97 || fh < 0.97) {
    URL.revokeObjectURL(url);
    if (svgDoc) {
      const svg = svgDoc.documentElement;
      const vb = svg.getAttribute('viewBox').split(/[\s,]+/).map(Number);
      const nvb = [vb[0] + fx * vb[2], vb[1] + fy * vb[3], fw * vb[2], fh * vb[3]];
      svg.setAttribute('viewBox', nvb.join(' '));
      const s = 2000 / Math.max(nvb[2], nvb[3]);
      svg.setAttribute('width', nvb[2] * s); svg.setAttribute('height', nvb[3] * s);
      url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    } else {
      const sx = Math.round(fx * nw), sy = Math.round(fy * nh), sw = Math.round(fw * nw), sh = Math.round(fh * nh);
      const t = document.createElement('canvas'); t.width = sw; t.height = sh;
      t.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      url = URL.createObjectURL(await new Promise(r => t.toBlob(r, 'image/png')));
    }
  }
  const ar = (fw * nw) / (fh * nh);
  if (!isSVG && fw * nw < 900) notes.push('This logo is a little small, so its edges may look soft. A larger PNG or an SVG gives the crispest press.');
  return { url, name: sample ? 'Sample mark' : file.name, ar, mask, sample, notes };
}

async function setLogo(file, sample = false) {
  try {
    const lg = await readLogo(file, sample);
    if (state.logo && !state.logo.sample) URL.revokeObjectURL(state.logo.url);
    state.logo = lg;
    if (sample) { try { localStorage.removeItem(LOGO_KEY); } catch {} } else saveLogo(file);
    $('logoThumb').style.backgroundImage = `url("${lg.url}")`;
    $('logoT1').textContent = sample ? 'Sample logo' : lg.name;
    $('logoT2').textContent = 'SVG or transparent PNG';
    $('pickBtn').textContent = sample ? 'Upload' : 'Replace';
    setNote(lg.notes.join(' '), false);
    if (!sample) {
      $('logoNote').insertAdjacentHTML('beforeend', `${lg.notes.length ? ' ' : ''}<button class="link-s" id="useSample">Use the sample</button>`);
      $('useSample').onclick = e => { e.preventDefault(); loadSample(); };
    }
    syncNamePlaceholders();
    schedulePoster();
  } catch (e) {
    setNote(e.message, true);
  }
}
function setNote(msg, warn) { const n = $('logoNote'); n.textContent = msg; n.classList.toggle('warn', !!warn); }
async function loadSample() {
  const txt = await (await fetch(SAMPLE_LOGO)).text();
  await setLogo(new File([txt], 'orrin.svg', { type: 'image/svg+xml' }), true);
}

function syncNamePlaceholders() {
  const sample = state.logo?.sample;
  $('word').placeholder = sample ? 'Orrin' : 'Brand name';
  $('sub').placeholder = sample ? 'Atelier' : 'Small line';
}

// ---------- stage ----------
function setPill(text, working) {
  if (typeof pillTimer !== 'undefined') clearTimeout(pillTimer);
  $('pillText').textContent = text;
  $('pill').classList.toggle('working', !!working);
  $('pill').classList.remove('hidden');
}
// The film renders at full size off-screen; the stage shows a smoothly downscaled copy (a plain CSS shrink aliases
// fine textures like brushed metal into grain).
let view = null, lastSrc = null;
function present(src) {
  lastSrc = src;
  if (!view) return;
  const rc = view.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rc.width * dpr)), h = Math.max(1, Math.round(rc.height * dpr));
  if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
  const g = view.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
}
function mountCanvas(canvas) {
  const frame = $('frame');
  frame.querySelectorAll('video').forEach(n => n.remove());
  if (!view) { view = document.createElement('canvas'); view.id = 'view'; frame.prepend(view); new ResizeObserver(() => lastSrc && present(lastSrc)).observe(view); }
  view.hidden = false;
  lastSrc = canvas;
}
function dropRenderer(cur) {
  if (!cur) return;
  try { cur.r.dispose(); } catch {}
  cur.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
}
const syncGL = gl => { const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };

// ---------- loaders ----------
// Anything that may take over a second shows the bar loader: on the proof, and on the opening screen.
let stageLd = null, pageLd = null, nextLabel = '';
const STAGE_P = { plates: 0.3, mask: 0.45, field: 0.6, shaders: 0.85 };
function busy(on, label) {
  $('frame').classList.toggle('busy', on);
  stageLd ||= barLoader($('frame'));
  if (on) stageLd.show(label || 'Loading'); else stageLd.hide();
}
function stageProgress(k, label) {
  const p = STAGE_P[k];
  if (p == null) return;
  stageLd?.progress(p, label);
  if (!revealed) pageLd?.progress(p, 'Loading');
}
// what the next proof is waiting for, shown on the loader
function loading(label) { nextLabel = label; }

// ---------- poster ----------
let posterReq = 0, posterChain = Promise.resolve(), posterTimer = 0;
function schedulePoster(delay = 0) {
  clearTimeout(posterTimer);
  saveState();
  if (preview) preview.stop = true;
  const id = ++posterReq;
  $('renderBtn').disabled = true;
  const label = nextLabel || 'Updating'; nextLabel = '';
  busy(true, label);
  $('pill').classList.add('hidden');
  setGround();
  posterTimer = setTimeout(() => { posterChain = posterChain.then(() => makePoster(id)).catch(err => showError(err)); }, delay);
}

async function makePoster(id) {
  if (id !== posterReq || mode !== 'setup' || !state.logo) return;
  orbit.token++;
  while (orbit.running || orbit.refining || preview) await sleep(10);
  if (id !== posterReq) return;
  posterBusy = true;
  try { await makePosterInner(id); } finally { posterBusy = false; }
  if (orbit.dirty) runOrbit();
}
async function makePosterInner(id) {
  const q = QUALITY.final;
  // "All four" previews one material at a time (picked on the stage); the film still has all four
  const brief = buildBrief(q, state.look === 'all' ? LOOKS[state.peek].id : state.look);
  // let the loader paint before the heavy setup starts
  await sleep(40);
  if (id !== posterReq) return;
  const canvas = document.createElement('canvas');
  const t0 = performance.now();
  const label = stageLd?.el.querySelector('.bl-label')?.textContent || 'Loading';
  const r = await createQM({ canvas, brief: { ...brief, field_scale: 2.5 }, plates, materials, root: ROOT, logoURL: state.logo.url, fontURL: fontURL(),
                             onStage: k => { if (id === posterReq) stageProgress(k, label); } });
  if (id !== posterReq) { dropRenderer({ r, canvas }); return; }
  const gl = r.gl;
  // first draw compiles the shaders; then a quick look, then the full-quality poster
  const tBuilt = performance.now() - t0;
  await r.draw(r.posterTime, 1, 1, orbit.view); syncGL(gl);
  const setupS = (performance.now() - t0) / 1000;
  (window.__qmSetup ||= []).push({ fmt: brief.format, shape: brief.object?.shape || 'plane', ...r.timings, built: Math.round(tBuilt), firstDraw: Math.round(setupS * 1000 - tBuilt) });
  const old = current; current = { r, canvas, T: r.posterTime };
  mountCanvas(canvas); dropRenderer(old);
  $('frame').dataset.format = state.format;

  let t1 = performance.now();
  await r.draw(r.posterTime, 2, 2, orbit.view); syncGL(gl); present(canvas);
  const tFast = (performance.now() - t1) / 1000;
  if (id !== posterReq) return;
  // the proof is usable now; the full-quality pass refines it in the background and stops as soon as something changes
  busy(false);
  $('renderBtn').disabled = false;
  revealPage();
  // a first estimate from the quick look, so the render time shows at once
  if (!calib || calib.px !== r.W * r.H) { const a0 = Math.max(1e-5, tFast / 4); calib = { a: a0, b: 0.004, px: r.W * r.H, setupS, rough: true }; updateEstimates(); }

  // on slow graphics the refine gets a budget of about 8 s instead of the full 32 passes
  const passes = Math.max(4, Math.min(q.passes, Math.round(8 / Math.max(1e-4, tFast / 4) / q.spp)));
  t1 = performance.now();
  const ok = await r.draw(r.posterTime, passes, q.spp, orbit.view, () => id !== posterReq); syncGL(gl);
  if (ok === false || id !== posterReq) return;
  present(canvas);
  const tFull = (performance.now() - t1) / 1000;

  const a = Math.max(1e-5, (tFull - tFast) / Math.max(1, passes * q.spp - 4));
  const b = Math.max(0.004, tFast - 4 * a);
  calib = { a, b, px: r.W * r.H, setupS };
  window.__quietMarkCalib = { ...calib, tFast, tFull, passes, strips: r.strips };
  posterPill();
  updateEstimates();
  $('renderBtn').disabled = false;
  window.__qmPoster = canvas;   // for local checks
  warmOnce(r.variant);
}
// after the first proof, compile the other objects' shaders in the background so switching objects is quick
let warmed = false;
function warmOnce(variant) {
  if (warmed) return;
  warmed = true;
  setTimeout(() => warmShaders(variant, () => mode === 'rendering').catch(() => {}), 600);
}
function syncEndNote() {
  const n = $('endNote');
  if (orbit.view) {
    n.innerHTML = 'End angle: set on the preview · <button id="endReset">Reset</button>';
    $('endReset').onclick = () => resetView();
  } else n.textContent = '';
}
let pillTimer = 0;
function posterPill() {
  syncEndNote();
  clearTimeout(pillTimer);
  $('pill').classList.add('hidden');
  revealPage();
}

// ---------- drag to turn ----------
// While dragging, quick low-sample frames; when the hand stops, the same view is lit at full quality.
let posterBusy = false;
const orbit = { view: null, dirty: false, running: false, refining: false, spp: 2, res: 1, token: 0, timer: 0, drag: null };
// keep quick frames near 30 fps: first fewer samples, then fewer pixels (slow laptop graphics), and back up when there is room
// a single sample per pixel shows foil and paper as white and grey speckles, so pixels go first and samples stay at 2 or more
function adapt(o, dt) {
  if (dt > 40) { if (o.res > 0.5) o.res = Math.max(0.5, o.res * 0.8); else if (o.spp > 2) o.spp--; else o.res = Math.max(0.25, o.res * 0.8); }
  else if (dt < 14) { if (o.res < 1) o.res = Math.min(1, o.res * 1.15); else o.spp = Math.min(8, o.spp + 1); }
}
window.__qmOrbit = orbit;   // for local checks
// after the hand stops, the sharp version can take seconds on laptop graphics: a bar at the foot of the proof says so
let orbitLd = null, orbitLdTimer = 0;
function orbitBar(p) {
  if (p == null) { clearTimeout(orbitLdTimer); orbitLdTimer = 0; orbitLd?.hide(); return; }
  if (!orbitLd) {
    orbitLd = barLoader($('frame'));
    Object.assign(orbitLd.el.style, { top: 'auto', bottom: '26px', height: 'auto' });
    orbitLd.el.style.setProperty('--bl-veil', 'transparent');
  }
  if (orbitLd.on) orbitLd.progress(p, 'Sharpening');
  else if (!orbitLdTimer) orbitLdTimer = setTimeout(() => { orbitLdTimer = -1; orbitLd.progress(p, 'Sharpening'); }, 500);
  else if (orbitLdTimer === -1) orbitLd.progress(p, 'Sharpening');
}
const nextFrame = () => new Promise(r => { requestAnimationFrame(() => r()); setTimeout(r, 50); });
function baseView() { return orbit.view || current.r.viewAt(current.T); }
function setView(v) {
  orbit.view = { ...v, tilt: Math.min(72, Math.max(0, v.tilt)), yaw: Math.min(75, Math.max(-75, v.yaw)), dist: Math.min(1.35, Math.max(0.42, v.dist)) };
  orbit.dirty = true; orbit.token++;
  clearTimeout(orbit.timer);
  if (!orbit.running && !orbit.refining && !posterBusy) runOrbit();
}
async function runOrbit() {
  if (!current || mode !== 'setup') return;
  orbit.running = true;
  $('pill').classList.add('hidden');
  while (orbit.dirty && !posterBusy && current && mode === 'setup') {
    orbit.dirty = false;
    const t0 = performance.now();
    await current.r.draw(current.T, 1, orbit.spp, orbit.view, null, orbit.res); syncGL(current.r.gl); present(current.canvas);
    const dt = performance.now() - t0;
    adapt(orbit, dt);
    await nextFrame();
  }
  orbit.running = false;
  clearTimeout(orbit.timer);
  orbit.timer = setTimeout(refineOrbit, 140);
}
async function refineOrbit() {
  if (orbit.running || orbit.refining || orbit.dirty || posterBusy || !current || mode !== 'setup') return;
  const tok = orbit.token, cur = current;
  const stale = () => tok !== orbit.token || cur !== current;
  orbit.refining = true;
  try {
    // a quick clean look first, then the full one; on slow graphics the full one gets a budget of about 8 s
    const t0 = performance.now();
    let ok = await cur.r.draw(cur.T, 4, 4, orbit.view, f => { orbitBar(f * 0.15); return stale(); }); syncGL(cur.r.gl);
    if (ok === false || stale()) return;
    present(cur.canvas);
    const perPass = (performance.now() - t0) / 4000;
    const passes = Math.max(6, Math.min(32, Math.round(8 / Math.max(1e-4, perPass))));
    ok = await cur.r.draw(cur.T, passes, 4, orbit.view, f => { orbitBar(0.15 + f * 0.85); return stale(); }); syncGL(cur.r.gl);
    if (ok === false || stale()) return;
    present(cur.canvas);
    posterPill();
  } finally { orbit.refining = false; orbitBar(null); if (orbit.dirty && !posterBusy) runOrbit(); }
}
function resetView() {
  if (!orbit.view || !current) return;
  orbit.view = null; orbit.token++;
  refineOrbit();
}
function wireOrbit() {
  const fr = $('frame');
  fr.addEventListener('pointerdown', e => {
    if (mode !== 'setup' || !current || e.button !== 0 || e.target.closest('.peek')) return;
    try { fr.setPointerCapture(e.pointerId); } catch {}
    orbit.drag = { x: e.clientX, y: e.clientY, v: baseView(), id: e.pointerId };
    fr.classList.add('dragging');
  });
  fr.addEventListener('pointermove', e => {
    const d = orbit.drag; if (!d || d.id !== e.pointerId) return;
    const k = 180 / Math.max(300, fr.clientHeight);   // a full-height drag turns about 180°
    setView({ ...d.v, yaw: d.v.yaw - (e.clientX - d.x) * k, tilt: d.v.tilt + (e.clientY - d.y) * k * 0.6 });
  });
  const end = e => { if (orbit.drag && orbit.drag.id === e.pointerId) { orbit.drag = null; fr.classList.remove('dragging'); } };
  fr.addEventListener('pointerup', end); fr.addEventListener('pointercancel', end);
  fr.addEventListener('wheel', e => {
    if (mode !== 'setup' || !current) return;
    e.preventDefault();
    const v = baseView();
    setView({ ...v, dist: v.dist * Math.exp(e.deltaY * 0.0012) });
  }, { passive: false });
  fr.addEventListener('dblclick', () => { if (mode === 'setup') resetView(); });
}

// ---------- object, camera and light controls ----------
const pct = el => el.style.setProperty('--p', `${((el.value - el.min) / (el.max - el.min)) * 100}%`);
function range(label, min, max, step, value, onInput, fmt) {
  const row = document.createElement('label'); row.className = 'opt';
  row.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}">`;
  const inp = row.querySelector('input'); pct(inp);
  inp.addEventListener('input', () => { pct(inp); onInput(+inp.value); schedulePoster(220); });
  return row;
}
function toggle(label, on, onChange) {
  const row = document.createElement('div'); row.className = 'opt';
  row.innerHTML = `<span>${label}</span><button class="switch" role="switch" aria-checked="${on}" aria-label="${label}"></button>`;
  const b = row.querySelector('button');
  b.addEventListener('click', () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); onChange(v); renderOpts(); schedulePoster(); });
  return row;
}
function segRow(label, items, value, onPick) {
  const row = document.createElement('div'); row.className = 'opt';
  row.innerHTML = `<span>${label}</span><div class="seg" role="radiogroup" aria-label="${label}">${items.map(([v, t]) => `<button role="radio" data-v="${v}">${t}</button>`).join('')}</div>`;
  requestAnimationFrame(() => segment(row.querySelector('.seg'), String(value), v => { onPick(v); schedulePoster(); }));
  return row;
}
function swatchRow(label, items, value, onPick) {
  const row = document.createElement('div'); row.className = 'opt';
  row.innerHTML = `<span>${label}</span><div class="swatches" role="radiogroup" aria-label="${label}"></div>`;
  const box = row.querySelector('.swatches');
  for (const [v, tip, col] of items) {
    const b = document.createElement('button'); b.className = 'sw' + (col ? '' : ' none'); b.setAttribute('role', 'radio');
    b.dataset.tip = tip; b.setAttribute('aria-label', tip); if (col) b.style.background = col;
    b.setAttribute('aria-checked', String(v === value));
    b.addEventListener('click', () => { box.querySelectorAll('.sw').forEach(x => x.setAttribute('aria-checked', String(x === b))); onPick(v); schedulePoster(); });
    box.append(b);
  }
  return row;
}
let moreOpen = false;
const BOX_STYLES = [['flat', 'Flat lid'], ['gift', 'Gift box'], ['deep', 'Deep box'], ['cube', 'Cube']];
function boxStyle(id) {
  const auto = (0.86 * ASPECT[state.format]) / 0.8;
  return { flat: { width: 1, height: 0.05, lid: false, lidPart: 0.4 }, gift: { width: 1, height: 0.09, lid: true, lidPart: 0.4 },
           deep: { width: 1, height: 0.2, lid: true, lidPart: 0.35 }, cube: { width: +(1 / auto).toFixed(3), height: 0.42, lid: true, lidPart: 0.3 } }[id];
}
function currentBoxStyle() {
  const b = state.obj.box;
  return BOX_STYLES.map(x => x[0]).find(id => { const st = boxStyle(id); return Math.abs(st.width - b.width) < 0.02 && Math.abs(st.height - b.height) < 0.005 && st.lid === b.lid; }) || '';
}
function renderOpts() {
  const box = $('opts'); box.innerHTML = '';
  const o = state.obj;
  const main = [], more = [];
  if (o.shape === 'box') {
    const b = o.box;
    const row = document.createElement('div'); row.className = 'opt';
    row.innerHTML = '<span>Style</span><div class="chips small" role="radiogroup" aria-label="Box style"></div>';
    chipRow(row.querySelector('.chips'), BOX_STYLES, currentBoxStyle(), v => { Object.assign(state.obj.box, boxStyle(v)); renderOpts(); schedulePoster(); });
    main.push(row);
    more.push(range('Proportions', 0.6, 1.5, 0.01, b.width, v => { b.width = v; }),
      range('Height', 0.015, 0.45, 0.005, b.height, v => { b.height = v; }),
      toggle('Lid', b.lid, v => { b.lid = v; }));
    if (b.lid) more.push(range('Lid depth', 0.2, 0.7, 0.01, b.lidPart, v => { b.lidPart = v; }));
  } else if (o.shape === 'tube') {
    const t = o.tube;
    main.push(toggle('Lid', t.lid, v => { t.lid = v; }));
    if (t.lid || t.base) main.push(swatchRow('Lid and base', TRIM_SW, t.trim, v => { t.trim = v; }));
    more.push(range('Height', 0.55, 0.95, 0.01, t.height, v => { t.height = v; }),
      range('Width', 0.08, 0.26, 0.005, t.radius, v => { t.radius = v; }));
    if (t.lid) more.push(range('Lid height', 0.1, 0.45, 0.01, t.lidPart, v => { t.lidPart = v; }));
    more.push(toggle('Base ring', t.base, v => { t.base = v; }));
  } else if (o.shape === 'card') {
    const c = o.card;
    main.push(segRow('Size', [['business', 'Business'], ['invitation', 'Invitation'], ['square', 'Square']], c.size, v => { c.size = v; }),
      swatchRow('Painted edge', EDGE_SW, c.edge, v => { c.edge = v; }));
    more.push(segRow('Thickness', [['0', 'Standard'], ['1', 'Thick']], c.thick ? '1' : '0', v => { c.thick = v === '1'; }),
      segRow('Cards', [['1', '1'], ['2', '2'], ['3', '3']], String(c.count), v => { c.count = +v; }));
  } else if (o.shape === 'tin') {
    const t = o.tin;
    main.push(toggle('Lid', t.lid, v => { t.lid = v; }));
    more.push(range('Height', 0.03, 0.3, 0.005, t.height, v => { t.height = v; }));
    if (t.lid) more.push(range('Lid depth', 0.2, 0.7, 0.01, t.lidPart, v => { t.lidPart = v; }));
  } else if (o.shape === 'coaster') {
    const c = o.coaster;
    main.push(segRow('Coasters', [['1', '1'], ['2', '2'], ['3', '3']], String(c.count), v => { c.count = +v; }),
      swatchRow('Painted edge', EDGE_SW, c.edge, v => { c.edge = v; }));
    more.push(segRow('Thickness', [['0', 'Standard'], ['1', 'Thick']], c.thick ? '1' : '0', v => { c.thick = v === '1'; }));
  } else if (o.shape === 'book') {
    const k = o.book;
    main.push(segRow('Cover', [['soft', 'Soft'], ['hard', 'Hard']], k.cover, v => { k.cover = v; }));
    more.push(range('Thickness', 0.015, 0.11, 0.005, k.thickness, v => { k.thickness = v; }));
  } else {
  }
  box.append(...main);
  if (more.length) {
    const d = document.createElement('details'); d.className = 'more-opts'; d.open = moreOpen;
    d.innerHTML = '<summary>Shape details</summary>';
    const inner = document.createElement('div'); inner.className = 'opts';
    inner.append(...more); d.append(inner);
    d.addEventListener('toggle', () => { moreOpen = d.open; });
    box.append(d);
  }
}

function buildShapes() {
  const box = $('shapes');
  for (const sh of SHAPES) {
    const b = document.createElement('button'); b.className = 'shape'; b.setAttribute('role', 'radio'); b.dataset.v = sh.id;
    b.setAttribute('aria-checked', String(sh.id === state.obj.shape));
    b.innerHTML = `<img src="img/obj-${sh.id}.webp" alt=""><span>${sh.label}</span>`;
    b.addEventListener('click', () => {
      if (state.obj.shape === sh.id || mode !== 'setup') return;
      state.obj.shape = sh.id;
      box.querySelectorAll('.shape').forEach(x => x.setAttribute('aria-checked', String(x === b)));
      orbit.view = null; orbit.token++;
      loading('Loading ' + sh.label.toLowerCase());
      renderOpts(); schedulePoster();
    });
    box.append(b);
  }
  renderOpts();
}

const MOVE_PATH = { editorial: 'M2 10 L6 3 L11 9 L16 2', orbit: 'M9 2 C15 2 15 10 9 10 C3 10 3 2 9 2', push: 'M1 6 L13 6',
  rise: 'M2 10 C7 10 11 8 16 2', slide: 'M1 6 L17 6', static: 'M9 6 L9.01 6' };
function chipRow(el, items, value, onPick) {
  for (const [v, t] of items) {
    const b = document.createElement('button'); b.className = 'chip'; b.setAttribute('role', 'radio'); b.dataset.v = v; b.textContent = t;
    if (el.id === 'camChips' && MOVE_PATH[v]) {
      const ic = document.createElement('span'); ic.className = 'mv'; ic.setAttribute('aria-hidden', 'true');
      ic.innerHTML = `<svg viewBox="0 0 18 12"><path d="${MOVE_PATH[v]}"/>${v === 'push' ? '<rect x="13.5" y="3" width="3.5" height="6" rx="0.8"/>' : ''}</svg><i style="offset-path: path('${MOVE_PATH[v]}')"></i>`;
      b.prepend(ic);
    }
    b.setAttribute('aria-checked', String(v === value));
    b.addEventListener('click', () => { el.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-checked', String(x === b))); onPick(v); });
    el.append(b);
  }
}
function buildFinishBackdrop() {
  chipRow($('finishes'), FINISHES, state.finish, v => { state.finish = v; schedulePoster(); });
  chipRow($('patterns'), PATTERNS, state.pattern, v => { state.pattern = v; schedulePoster(); });
  const box = $('backdrops');
  const mark = b => box.querySelectorAll('.sw').forEach(x => x.setAttribute('aria-checked', String(x === b)));
  for (const [v, tip, col] of BACKDROPS) {
    const b = document.createElement('button'); b.className = 'sw' + (col ? '' : ' none'); b.setAttribute('role', 'radio');
    b.dataset.tip = tip; b.setAttribute('aria-label', tip); if (col) b.style.background = col; b.dataset.v = v || '';
    b.setAttribute('aria-checked', String(v === state.backdrop));
    b.addEventListener('click', () => { mark(b); state.backdrop = v; schedulePoster(); });
    box.append(b);
  }
  const c = document.createElement('label'); c.className = 'sw custom'; c.dataset.tip = 'Your colour'; c.setAttribute('role', 'radio');
  c.innerHTML = '<input type="color" value="#3a3430" aria-label="Your backdrop colour">';
  const inp = c.querySelector('input');
  inp.addEventListener('input', () => { mark(c); c.style.background = inp.value; state.backdrop = inp.value; schedulePoster(260); });
  box.append(c);
}
function syncLoop() {
  const ed = state.cam.move === 'editorial';
  const on = ed && (state.cam.loop ?? state.look === 'all');
  $('loopSw').setAttribute('aria-checked', String(on));
  $('loopSw').disabled = !ed;
  $('loopRow').classList.toggle('off', !ed);
}
function buildScenes() {
  const box = $('scenes');
  if (!box) return;
  for (const sc of SCENES) {
    const b = document.createElement('button'); b.className = 'scene'; b.dataset.v = sc.id;
    b.innerHTML = `<img src="img/scene-${sc.id}.webp" alt=""><span class="n">N° ${String(SCENES.indexOf(sc) + 1).padStart(2, '0')}</span><span class="t">${sc.label}</span>`;
    b.addEventListener('click', () => {
      if (mode !== 'setup') return;
      sc.apply(state);
      orbit.view = null; orbit.token++;
      syncAll(); updateEstimates(); schedulePoster();
    });
    box.append(b);
  }
}
// bring every control in line with the state (after a scene or a restore)
function syncAll() {
  const check = (sel, v) => document.querySelectorAll(sel).forEach(x => x.setAttribute('aria-checked', String(x.dataset.v === v)));
  check('#shapes .shape', state.obj.shape); renderOpts();
  check('#looks .look', state.look); syncPeek();
  check('#finishes .chip', state.finish); check('#patterns .chip', state.pattern);
  if (FONTS) { setFaceCat?.(fontInfo().cat); renderFaces(); }
  setGround();
  document.querySelectorAll('#backdrops .sw').forEach(x => x.setAttribute('aria-checked', String((x.dataset.v || null) === state.backdrop)));
  check('#camChips .chip', state.cam.move); check('#lightChips .chip', state.light.preset);
  setLensSeg?.(state.cam.lens); setFormatSeg?.(state.format);
  $('frame').dataset.format = state.format;
  const blur = $('blur'); blur.value = state.cam.blur; pct(blur);
  for (const [id, key] of [['markSize', 'scale'], ['markY', 'y']]) { const el = $(id); el.value = state.mark[key]; pct(el); }
  syncManual(); syncLoop(); dirSummary();
}
// the page takes the tone of the material (or of the chosen backdrop); a light ground flips the ink
function setGround() {
  const hex = state.backdrop || LOOK_GROUND[state.look] || '#221d1c';
  const v = parseInt(hex.slice(1), 16), r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  const lumi = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const dark = c => Math.round(c * (lumi > 0.55 ? 1 : 0.86));
  const ground = `rgb(${dark(r)}, ${dark(g)}, ${dark(b)})`;
  document.documentElement.style.setProperty('--ground', ground);
  document.body.classList.toggle('light-ground', lumi > 0.55);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ground);
  const { word } = effectiveName();
  $('groundMark').textContent = (word || 'P').trim().charAt(0).toUpperCase() || 'P';
}
let revealed = false;
const pageStart = performance.now();
function revealPage() {
  if (revealed) return;
  revealed = true;
  setTimeout(() => { $('loader').classList.add('gone'); pageLd?.hide(); }, Math.max(0, 1600 - (performance.now() - pageStart)));
}
function wireCursor() {
  const fr = $('frame'), c = $('turnCursor');
  if (matchMedia('(pointer: coarse)').matches) return;
  fr.addEventListener('pointermove', e => { c.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; c.classList.toggle('on', mode === 'setup' && !!current); });
  fr.addEventListener('pointerleave', () => c.classList.remove('on'));
  fr.addEventListener('pointerdown', () => c.classList.add('dragging'));
  window.addEventListener('pointerup', () => c.classList.remove('dragging'));
}
function buildFaces() {
  // one @font-face per typeface, so each option is shown in its own letters
  const css = FONTS.categories.flatMap(c => c.fonts).map(f => `@font-face { font-family: 'QM ${f.name}'; src: url('${ROOT}assets/fonts/${f.file}'); font-display: swap; }`).join('\n');
  const st = document.createElement('style'); st.textContent = css; document.head.append(st);
  const cats = $('faceCats');
  for (const c of FONTS.categories) {
    const b = document.createElement('button'); b.setAttribute('role', 'radio'); b.dataset.v = c.id; b.textContent = c.label; b.title = c.hint || '';
    cats.append(b);
  }
  setFaceCat = segment(cats, fontInfo().cat, v => { const c = FONTS.categories.find(x => x.id === v); state.font = c.fonts[0].file; renderFaces(); schedulePoster(); });
  renderFaces();
}
let setFaceCat;
function renderFaces() {
  const box = $('faces'); box.innerHTML = '';
  const cat = FONTS.categories.find(c => c.fonts.some(f => f.file === state.font)) || FONTS.categories[0];
  for (const f of cat.fonts) {
    const b = document.createElement('button'); b.className = 'chip font'; b.setAttribute('role', 'radio'); b.dataset.v = f.file;
    b.style.setProperty('--fam', `'QM ${f.name}'`); b.textContent = f.name;
    b.setAttribute('aria-checked', String(f.file === state.font));
    b.addEventListener('click', () => { state.font = f.file; box.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-checked', String(x === b))); schedulePoster(); });
    box.append(b);
  }
}
function dirSummary() {
  const cam = CAMS.find(c => c[0] === state.cam.move)[1];
  const li = LIGHT_CHIPS.find(c => c[0] === state.light.preset)[1];
  $('dirSummary').textContent = `${cam} · ${li}${Object.keys(state.light.manual).length ? ', adjusted' : ''}`;
}
// the manual sliders start from what the chosen preset does
function lightDefaults() {
  const L = { ...(LIGHTS[state.light.preset] || {}), ...state.light.manual };
  const tube = state.obj.shape === 'tube';
  return { az: L.az ?? (tube ? 156 : 175), el1: L.el1 ?? 17, size: L.size ?? 0.45, key: L.key ?? 1, temp: L.temp ?? 4300,
           bar: L.bar ?? 9, ceiling: L.ceiling ?? 0.06, travel: L.travel ?? (tube ? 32 : 50), fill: L.fill ?? (tube ? 10 : 0) };
}
function syncManual() {
  const d = lightDefaults();
  const set = (id, v) => { const el = $(id); el.value = v; pct(el); };
  set('lAz', d.az); set('lEl', d.el1); set('lSize', d.size); set('lKey', d.key); set('lTemp', d.temp); set('lBar', d.bar); set('lFill', d.ceiling); set('lRefl', d.fill);
  $('lMove').setAttribute('aria-checked', String(d.travel !== 0));
}
function wireDirection() {
  chipRow($('camChips'), CAMS, state.cam.move, v => { state.cam.move = v; syncLoop(); dirSummary(); schedulePoster(); });
  setLensSeg = segment($('lensSeg'), state.cam.lens, v => { state.cam.lens = v; schedulePoster(); });
  const blur = $('blur'); blur.value = state.cam.blur; pct(blur);
  const lp = $('loopSw');
  lp.addEventListener('click', () => { state.cam.loop = lp.getAttribute('aria-checked') !== 'true'; syncLoop(); schedulePoster(); });
  syncLoop();
  blur.addEventListener('input', () => { pct(blur); state.cam.blur = +blur.value; schedulePoster(220); });
  chipRow($('lightChips'), LIGHT_CHIPS, state.light.preset, v => { state.light.preset = v; state.light.manual = {}; syncManual(); dirSummary(); schedulePoster(); });
  $('manualToggle').addEventListener('click', () => {
    const m = $('manual'); m.hidden = !m.hidden; $('manualToggle').setAttribute('aria-expanded', String(!m.hidden));
    $('manualToggle').textContent = m.hidden ? 'Adjust by hand' : 'Hide manual controls';
    if (!m.hidden) syncManual();
  });
  const bind = (id, key) => { const el = $(id); el.addEventListener('input', () => { pct(el); state.light.manual[key] = +el.value; dirSummary(); schedulePoster(220); }); };
  bind('lAz', 'az'); bind('lEl', 'el1'); bind('lSize', 'size'); bind('lKey', 'key'); bind('lTemp', 'temp'); bind('lBar', 'bar'); bind('lFill', 'ceiling'); bind('lRefl', 'fill');
  $('lightReset').addEventListener('click', () => { state.light.manual = {}; syncManual(); dirSummary(); schedulePoster(); });
  $('lMove').addEventListener('click', () => {
    const on = $('lMove').getAttribute('aria-checked') !== 'true';
    $('lMove').setAttribute('aria-checked', String(on));
    if (on) delete state.light.manual.travel; else state.light.manual.travel = 0;
    dirSummary(); schedulePoster();
  });
  dirSummary();
}

// "All four": choose which material the preview shows
function buildPeek() {
  const box = $('peek');
  LOOKS.slice(0, 4).forEach((l, i) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio'); b.setAttribute('aria-label', l.l1); b.dataset.tip = l.l1;
    b.style.backgroundImage = `url('${l.img}')`;
    b.addEventListener('click', e => {
      e.stopPropagation();
      if (state.peek === i || mode !== 'setup') return;
      state.peek = i; syncPeek(); schedulePoster();
    });
    box.append(b);
  });
  syncPeek();
}
function syncPeek() {
  $('peek').hidden = state.look !== 'all';
  [...$('peek').children].forEach((b, i) => b.setAttribute('aria-checked', String(i === state.peek)));
}

// time for a film at a quality, from the poster's measurements. The frontal poster is the most expensive shot
// (the whole lid in view); measured over a full film, the average frame costs about 0.6 of it.
function estimate(qk) {
  if (!calib) return null;
  const q = QUALITY[qk];
  const D = state.look === 'all' ? 15.4 : SINGLE_D;
  const frames = Math.round(D * q.fps);
  const perFrame = 0.6 * calib.a * q.passes * q.spp + calib.b + 0.006;
  // the other formats have fewer pixels: 4:5 is 0.7 of 9:16, 1:1 is 0.56
  const PX = { '9:16': 1, '4:5': 0.703, '1:1': 0.5625 };
  const k = state.multi ? (PX['9:16'] + PX['4:5'] + PX['1:1']) / PX[state.format] : 1;
  return (frames * perFrame + Math.min(calib.setupS, 8)) * k;
}
const fmtDur = s => s < 75 ? `${Math.max(1, Math.round(s / 10) * 10)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
// the estimate comes from one poster frame, so show a range rather than a false precision
function fmtRange(s) {
  const lo = s * 0.8, hi = s * 1.35;
  if (hi < 75) { const a = Math.max(10, Math.round(lo / 10) * 10), b = Math.max(a + 10, Math.round(hi / 10) * 10); return `${a}–${b} s`; }
  if (hi < 3600) { const a = Math.max(1, Math.round(lo / 60)), b = Math.max(a + 1, Math.round(hi / 60)); return `${a}–${b} min`; }
  return `${(lo / 3600).toFixed(1)}–${(hi / 3600).toFixed(1)} h`;
}

function updateEstimates() {
  const ef = estimate('final');
  if (!state.quality && ef) setQuality(ef <= 12 * 60 ? 'final' : 'draft');
  const e = estimate(state.quality || 'draft');
  $('qualityHint').textContent = e ? `Renders in about ${fmtRange(e)}` : '';
}

// ---------- film ----------
async function pickCodec(W, H, fps, bitrate) {
  for (const codec of ['avc1.64002A', 'avc1.640033', 'avc1.4D402A', 'avc1.42E02A']) {
    for (const hw of ['prefer-hardware', 'no-preference']) {
      const cfg = { codec, width: W, height: H, bitrate, framerate: fps, bitrateMode: 'variable', latencyMode: 'quality', hardwareAcceleration: hw, avc: { format: 'avc' } };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch {}
    }
  }
  throw new Error('This browser cannot make MP4 video. Please use the latest Chrome or Edge.');
}

async function makeFilm() {
  if (mode !== 'setup' || !state.logo) return;
  $('bgNote').hidden = true;
  const qk = state.quality || 'draft';
  const q = QUALITY[qk];
  setMode('rendering');
  stopFlag = false;
  $('barFill').style.width = '0%';
  $('progLeft').innerHTML = '<b>Preparing</b>';
  $('progRight').textContent = '';
  let wake = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}

  // wait for any poster or preview work, then build the film renderer at full detail
  posterReq++; clearTimeout(posterTimer);
  if (preview) preview.stop = true;
  await posterChain;
  orbit.token++; clearTimeout(orbit.timer);
  while (orbit.running || orbit.refining || preview) await sleep(10);

  const formats = state.multi ? [state.format, ...['9:16', '4:5', '1:1'].filter(f => f !== state.format)] : [state.format];
  const films = [];
  try {
    for (let k = 0; k < formats.length; k++) {
      const film = await renderOne(q, qk, formats[k], k, formats.length);
      if (!film) break;
      films.push(film);
    }
  } finally {
    try { wake?.release(); } catch {}
    $('frame').dataset.format = state.format;
  }
  if (stopFlag || !films.length) { setMode('setup'); schedulePoster(); return; }
  if (lastFilms) lastFilms.forEach(f => URL.revokeObjectURL(f.url));
  lastFilms = films;
  showFilms();
}

async function renderOne(q, qk, fmt, idx, total) {
  const brief = buildBrief(q, state.look, fmt);
  if (orbit.view) brief.poster_view = { ...orbit.view };
  const canvas = document.createElement('canvas');
  $('frame').dataset.format = fmt;
  busy(true, 'Starting render');
  const r = await createQM({ canvas, brief, plates, materials, root: ROOT, logoURL: state.logo.url, fontURL: fontURL(),
                             onStage: k => stageProgress(k, 'Starting render') });
  const old = current; current = { r, canvas, T: r.posterTime };
  mountCanvas(canvas); dropRenderer(old);

  const { W, H, fps } = r;
  const frames = r.frames;
  const cfg = await pickCodec(W, H, fps, q.bitrate);
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
  let encErr = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { encErr = e; } });
  enc.configure(cfg);
  const lead = total > 1 ? `${fmt} · ` : '';

  const t0 = performance.now();
  let ema = null, last = t0;
  try { for (let i = 0; i < frames; i++) {
    if (stopFlag || encErr) break;
    await r.draw(i / fps);
    present(canvas);
    if (i === 0) busy(false);
    const vf = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    enc.encode(vf, { keyFrame: i % (fps * 2) === 0 });
    vf.close();
    while (enc.encodeQueueSize > 4 && !encErr) await sleep(4);
    const now = performance.now(), dt = (now - last) / 1000; last = now;
    ema = ema == null ? dt : ema * 0.92 + dt * 0.08;
    const done = i + 1, all = (idx + done / frames) / total;
    $('barFill').style.width = `${all * 100}%`;
    const left = (frames - done) * ema;
    $('progLeft').innerHTML = `<b>${Math.floor(all * 100)}%</b> · ${lead}frame ${done} of ${frames}`;
    $('progRight').textContent = done < 6 ? 'measuring…' : left < 5 ? 'almost done' : `about ${fmtDur(left)} left${total > 1 && idx < total - 1 ? ' for this one' : ''}`;
    setPill(`Rendering · ${Math.floor(all * 100)}%`, true);
  } } catch (e) { encErr = e; }
  if (encErr) { try { enc.close(); } catch {} throw encErr; }
  if (stopFlag) { try { enc.close(); } catch {} return null; }
  $('progLeft').innerHTML = `<b>Saving the file</b>${total > 1 ? ` · ${fmt}` : ''}`;
  await enc.flush(); enc.close();
  muxer.finalize();
  const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
  const secs = (performance.now() - t0) / 1000;
  const name = `poincon-${slugName()}-${state.obj.shape}-${state.look}-${fmt.replace(':', 'x')}${qk === 'draft' ? '-draft' : ''}.mp4`;
  const film = { url: URL.createObjectURL(blob), name, size: blob.size, secs, frames, fps, W, H, fmt };
  if (idx === 0) {
    // the poster frame as a still, for the post cover or a thumbnail
    await r.draw(r.posterTime); syncGL(r.gl);
    film.poster = await new Promise(res => canvas.toBlob(res, 'image/png'));
    film.posterName = name.replace(/\.mp4$/, '-poster.png');
  }
  window.__quietMarkLast = { name, size: blob.size, secs, frames, fps, W, H, codec: cfg.codec };
  if (params.has('keep')) { try { await fetch('/__frame/' + encodeURIComponent(name), { method: 'POST', body: blob }); } catch {} }
  return film;
}
function slugName() {
  const { word } = effectiveName();
  return (word || 'mark').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mark';
}
const mb = n => `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB`;

function showFilms() {
  const films = lastFilms, f = films[0];
  dropRenderer(current); current = null;
  const v = document.createElement('video');
  v.src = f.url; v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.controls = false;
  v.addEventListener('click', () => (v.paused ? v.play() : v.pause()));
  const frame = $('frame');
  frame.dataset.format = f.fmt;
  frame.querySelectorAll('video').forEach(n => n.remove());
  if (view) view.hidden = true;
  frame.prepend(v);
  v.play().catch(() => {});
  $('pill').classList.add('hidden');
  $('downloadBtn').href = f.url;
  $('downloadBtn').download = f.name;
  $('downloadBtn').textContent = `Video ${f.fmt} · MP4, ${mb(f.size)}`;
  const more = $('moreDownloads'); more.innerHTML = '';
  for (const g of films.slice(1)) {
    const a = document.createElement('a'); a.className = 'btn ghost'; a.href = g.url; a.download = g.name;
    a.textContent = `Video ${g.fmt} · MP4, ${mb(g.size)}`;
    more.append(a);
  }
  if (f.poster) {
    const a = document.createElement('a'); a.className = 'btn ghost'; a.href = URL.createObjectURL(f.poster); a.download = f.posterName;
    a.textContent = 'Last frame · PNG';
    more.append(a);
  }
  const again = $('againAs'); again.innerHTML = '';
  const made = new Set(films.map(g => g.fmt));
  const left = ['9:16', '4:5', '1:1'].filter(x => !made.has(x));
  again.hidden = !left.length;
  if (left.length) {
    again.innerHTML = '<span>Also as</span>';
    for (const fm of left) {
      const b = document.createElement('button'); b.className = 'chip'; b.textContent = fm;
      b.addEventListener('click', () => { state.format = fm; state.multi = false; setFormatSeg?.(fm); saveState(); setMode('setup'); makeFilm().catch(e => { if (mode === 'rendering') setMode('setup'); showError(e); }); });
      again.append(b);
    }
  }
  const secs = films.reduce((t, g) => t + g.secs, 0);
  $('doneMeta').textContent = `${(f.frames / f.fps).toFixed(1)} s · ${f.fps} fps · ${films.map(g => `${g.W}×${g.H}`).join(', ')} · rendered in ${fmtDur(secs)}`;
  setMode('done');
}

// ---------- motion preview: the film's move with rough frames, in real time ----------
let preview = null;
async function playPreview() {
  if (preview) { preview.stop = true; return; }
  if (mode !== 'setup' || !current || !state.logo) return;
  const p = preview = { stop: false };
  $('playBtn').querySelector('span').textContent = 'Stop';
  $('playBtn').classList.add('on');
  $('draftTag').hidden = false;
  orbit.token++; clearTimeout(orbit.timer);
  while (orbit.running || orbit.refining || posterBusy) await sleep(10);
  posterBusy = true;
  const canvas = document.createElement('canvas');
  let r = null;
  try {
    const brief = buildBrief(QUALITY.draft);
    if (orbit.view) brief.poster_view = { ...orbit.view };
    busy(true, 'Preparing motion');
    r = await createQM({ canvas, brief: { ...brief, field_scale: 2.5 }, plates, materials, root: ROOT, logoURL: state.logo.url, fontURL: fontURL(),
                         onStage: k => stageProgress(k, 'Preparing motion') });
    busy(false);
    $('pill').classList.add('hidden');
    const t0 = performance.now(), q = { spp: 4, res: 0.5 };
    while (!p.stop) {
      const t = (performance.now() - t0) / 1000;
      if (t > r.duration) break;
      const f0 = performance.now();
      await r.draw(t, 1, q.spp, null, null, q.res); syncGL(r.gl); present(canvas);
      adapt(q, performance.now() - f0);
      q.spp = Math.min(q.spp, 4); q.res = Math.min(q.res, 0.5);
      await nextFrame();
    }
  } catch (e) { console.error(e); }
  finally {
    busy(false);
    if (r) { try { r.dispose(); } catch {} }
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    posterBusy = false; preview = null;
    $('playBtn').querySelector('span').textContent = 'Play motion';
    $('playBtn').classList.remove('on');
    $('draftTag').hidden = true;
    if (current) { present(current.canvas); posterPill(); }
  }
}

async function savePoster() {
  if (!current) return;
  const blob = await new Promise(r => current.canvas.toBlob(r, 'image/png'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `poincon-${slugName()}-${state.obj.shape}-poster.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function setMode(m) {
  mode = m;
  document.body.dataset.mode = m;
  document.querySelectorAll('.setup input, .setup button').forEach(el => { el.disabled = m !== 'setup'; });
}

function showError(err) {
  console.error(err);
  revealPage();
  busy(false);
  setPill('Something went wrong', false);
  setNote(String(err?.message || err), true);
}

// ---------- controls ----------
function segment(el, value, onPick) {
  const thumb = document.createElement('i'); thumb.className = 'thumb'; el.prepend(thumb);
  const btns = [...el.querySelectorAll('button')];
  const set = v => {
    btns.forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === v)));
    const b = btns.find(x => x.dataset.v === v);
    if (b) { thumb.style.width = `${b.offsetWidth}px`; thumb.style.transform = `translateX(${b.offsetLeft - 2}px)`; }
  };
  btns.forEach(b => b.addEventListener('click', () => { if (b.getAttribute('aria-checked') !== 'true') { set(b.dataset.v); onPick(b.dataset.v); } }));
  if (value) requestAnimationFrame(() => set(value));
  new ResizeObserver(() => set(btns.find(b => b.getAttribute('aria-checked') === 'true')?.dataset.v)).observe(el);
  return set;
}
let setQualitySeg, setFormatSeg, setLensSeg;
function setQuality(v) { state.quality = v; setQualitySeg?.(v); }

function buildLooks() {
  const box = $('looks');
  for (const l of LOOKS) {
    const b = document.createElement('button');
    b.className = l.wide ? 'look wide' : 'look'; b.setAttribute('role', 'radio'); b.dataset.v = l.id;
    b.setAttribute('aria-checked', String(l.id === state.look));
    const cap = `<span class="l1">${l.l1}</span><span class="l2">${l.l2}</span>`;
    b.innerHTML = `<span class="img" style="background-image:url('${l.img}')"></span>${l.wide ? `<span class="cap">${cap}</span>` : cap}`;
    b.addEventListener('click', () => {
      if (state.look === l.id) return;
      state.look = l.id;
      box.querySelectorAll('.look').forEach(x => x.setAttribute('aria-checked', String(x.dataset.v === l.id)));
      loading('Loading material');
      syncPeek();
      updateEstimates();
      schedulePoster();
    });
    box.append(b);
  }
}

function wire() {
  const drop = $('drop'), file = $('file');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer?.files?.[0]; if (f && mode === 'setup') setLogo(f); });
  // a drop anywhere on the page counts, so a near miss doesn't open the file in the tab
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f && mode === 'setup' && !drop.contains(e.target)) setLogo(f); });
  file.addEventListener('change', () => { if (file.files[0]) setLogo(file.files[0]); file.value = ''; });

  const bindCount = (inp, out, max, key) => inp.addEventListener('input', () => {
    out.textContent = String(max - inp.value.length);
    state[key] = inp.value;
    schedulePoster(450);
  });
  bindCount($('word'), $('wordCount'), 12, 'word');
  bindCount($('sub'), $('subCount'), 18, 'sub');

  setFormatSeg = segment($('formatSeg'), state.format, v => { state.format = v; $('frame').dataset.format = v; loading('Changing to ' + v); schedulePoster(); });
  setQualitySeg = segment($('qualitySeg'), state.quality, v => { state.quality = v; updateEstimates(); saveState(); });
  $('word').value = state.word; $('sub').value = state.sub;
  $('wordCount').textContent = String(12 - state.word.length); $('subCount').textContent = String(18 - state.sub.length);
  $('playBtn').addEventListener('click', () => playPreview());
  $('posterBtn').addEventListener('click', () => savePoster());
  $('forget').addEventListener('click', e => { e.preventDefault(); try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(LOGO_KEY); } catch {} location.reload(); });
  for (const [id, key, fmt] of [['markSize', 'scale'], ['markY', 'y']]) {
    const el = $(id); el.value = state.mark[key]; pct(el);
    el.addEventListener('input', () => { pct(el); state.mark[key] = +el.value; schedulePoster(220); });
  }

  $('renderBtn').addEventListener('click', () => makeFilm().catch(e => { if (mode === 'rendering') setMode('setup'); showError(e); }));
  $('stopBtn').addEventListener('click', () => { stopFlag = true; $('progLeft').innerHTML = '<b>Stopping</b>'; });
  $('againBtn').addEventListener('click', () => { setMode('setup'); $('frame').dataset.format = state.format; loading('Loading'); schedulePoster(); });
  document.addEventListener('visibilitychange', () => {
    if (mode === 'rendering' && document.hidden) $('bgNote').hidden = false;
    if (document.hidden && preview) preview.stop = true;
  });
  new IntersectionObserver(([e]) => { if (!e.isIntersecting && preview) preview.stop = true; }).observe($('frame'));
  window.addEventListener('keydown', e => { if (e.key === 'Escape') resetView(); });
  window.addEventListener('beforeunload', e => { if (mode === 'rendering') { e.preventDefault(); e.returnValue = ''; } });
}

// ---------- start ----------
async function start() {
  pageLd = barLoader($('loader'));
  pageLd.el.style.setProperty('--bl-veil', 'transparent');
  pageLd.el.style.top = 'auto'; pageLd.el.style.bottom = '12vh';
  pageLd.show('Loading');
  busy(true, 'Loading');
  // inside the Lab page the page already carries the name, so the tool drops its own header
  if (window.self !== window.top) document.body.classList.add('embedded');
  loadState();
  buildScenes();
  buildLooks();
  buildShapes();
  buildFinishBackdrop();
  buildPeek();
  wire();
  wireOrbit();
  wireDirection();
  wireCursor();
  setGround();
  const gpu = gpuInfo();
  const canEncode = typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  if (!gpu || !gpu.floatOK || !canEncode) {
    document.body.classList.add('no-support');
    revealPage();
    setPill(gpu ? 'This browser can’t render video' : 'This browser can’t show 3D', false);
    busy(false);
    if (!gpu || !gpu.floatOK) return;
  }
  if (gpu) window.__quietMarkGPU = gpu;
  [plates, materials, FONTS] = await Promise.all([
    fetch('plates.json').then(r => r.json()),
    fetch(ROOT + 'template/materials.json').then(r => r.json()),
    fetch(ROOT + 'assets/fonts/fonts.json').then(r => r.json()),
  ]);
  buildFaces();
  syncAll();
  if (!(await restoreLogo())) await loadSample();
}
start().catch(showError);
