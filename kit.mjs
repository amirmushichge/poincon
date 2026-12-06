#!/usr/bin/env node
// Poinçon kit — no npm dependencies. Needs Node 22+, Google Chrome (or Edge) and ffmpeg.
//
//   node kit.mjs doctor                 check the machine
//   node kit.mjs plates                 list bundled plates
//   node kit.mjs check-plate <file>     check a new plate against the contract
//   node kit.mjs preview                open a live preview server
//   node kit.mjs web [--port 5381]      the zero-install web page (web/), served locally
//   node kit.mjs stills [--brief '{…}'] 6 frames as one contact sheet → out/stills.jpg
//   node kit.mjs frame [--t 5] [--brief '{…}']   one full-size frame → out/frame.png
//   node kit.mjs render [--brief '{…}'] [--out out/poincon.mp4]
//
// --brief takes JSON that overrides brief.json for one run, e.g. --brief '{"plate":"titanium"}'

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.css': 'text/css', '.txt': 'text/plain' };

let SINK = null; // directory that receives frames posted by the page

function serve(port = 0) {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (req.method === 'POST' && p.startsWith('/__frame/') && SINK) {
        const name = path.basename(p);
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => { fs.writeFileSync(path.join(SINK, name), Buffer.concat(chunks)); rsp.writeHead(204, { Connection: 'close' }); rsp.end(); });
        return;
      }
      if (p === '/') { rsp.writeHead(302, { Location: '/web/' }); return rsp.end(); }
      let f = path.join(ROOT, p);
      if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(port, '127.0.0.1', () => res(srv));
  });
}

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return c.find(p => fs.existsSync(p));
}
const has = bin => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;

async function withPage(briefOverride, fn) {
  const chrome = findChrome();
  if (!chrome) throw new Error('Chrome not found. Set CHROME_PATH.');
  const srv = await serve();
  const port = srv.address().port;
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'qm-'));
  const dbg = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${dbg}`, `--user-data-dir=${prof}`,
    '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=default', '--window-size=1200,2000',
    '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
  try {
    let wsUrl;
    for (let i = 0; i < 100 && !wsUrl; i++) {
      await new Promise(r => setTimeout(r, 100));
      try { wsUrl = (await (await fetch(`http://127.0.0.1:${dbg}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch {}
    }
    if (!wsUrl) throw new Error('Chrome did not start');
    const ws = new WebSocket(wsUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'page error');
      return r.result?.result?.value;
    };
    const q = new URLSearchParams({ render: '1', brief: JSON.stringify(briefOverride || {}) });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/template/index.html?${q}` });
    for (let i = 0; i < 300; i++) {
      const st = await evaluate('window.qm ? (window.qm.error || (window.qm.ready ? "ok" : "")) : ""').catch(() => '');
      if (st === 'ok') break;
      if (st) throw new Error(st);
      await new Promise(r => setTimeout(r, 100));
    }
    const info = await evaluate('({W:qm.W,H:qm.H,fps:qm.fps,frames:qm.frames})');
    const result = await fn({ evaluate, info });
    ws.close();
    return result;
  } finally {
    proc.kill(); srv.close();
    setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {} }, 800);
  }
}

// the page draws the frame and posts the PNG to our server (large CDP return values stall)
const capture = (evaluate, i, name) => evaluate(`qm.capture(${i}, ${JSON.stringify(name)})`);

async function render() {
  const override = JSON.parse(opt('--brief', '{}'));
  const out = path.resolve(ROOT, opt('--out', 'out/poincon.mp4'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qm-frames-'));
  SINK = tmp;
  const t0 = Date.now();
  await withPage(override, async ({ evaluate, info }) => {
    console.log(`rendering ${info.frames} frames at ${info.W}×${info.H}, ${info.fps} fps`);
    for (let i = 0; i < info.frames; i++) {
      await capture(evaluate, i, `f_${String(i).padStart(4, '0')}.png`);
      if (i % 30 === 0) process.stdout.write(`  frame ${i}/${info.frames}\r`);
    }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const ff = spawnSync('ffmpeg', ['-y', '-v', 'error', '-framerate', String(info.fps), '-i', path.join(tmp, 'f_%04d.png'),
      '-c:v', 'libx264', '-preset', 'slow', '-tune', 'grain', '-crf', String(opt('--crf', '12')), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: 'inherit' });
    if (ff.status !== 0) throw new Error('ffmpeg failed');
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\ndone in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${path.relative(ROOT, out)}`);
}

async function stills() {
  const override = JSON.parse(opt('--brief', '{}'));
  const out = path.resolve(ROOT, opt('--out', 'out/stills.jpg'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qm-stills-'));
  SINK = tmp;
  await withPage(override, async ({ evaluate, info }) => {
    const n = 6;
    for (let k = 0; k < n; k++) {
      const i = Math.round((k / (n - 1)) * (info.frames - 1));
      await capture(evaluate, i, `s_${k}.png`);
    }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const ff = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(tmp, 's_%d.png'),
      '-vf', 'scale=540:-1,tile=6x1:padding=8:color=white', '-frames:v', '1', '-q:v', '3', out], { stdio: 'inherit' });
    if (ff.status !== 0) throw new Error('ffmpeg failed');
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`stills → ${path.relative(ROOT, out)}`);
}

async function frame() {
  const override = JSON.parse(opt('--brief', '{}'));
  // --t 5 or --t 0.5,2,7.2 (several frames from one page load: out/frame.png → out/frame-0.5.png …)
  const ts = opt('--t', '5').split(',').map(Number);
  const out = path.resolve(ROOT, opt('--out', 'out/frame.png'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  SINK = path.dirname(out);
  const name = t => (ts.length === 1 ? path.basename(out) : path.basename(out).replace(/\.png$/, `-${t}.png`));
  await withPage(override, async ({ evaluate, info }) => {
    for (const t of ts) await capture(evaluate, Math.round(t * info.fps), name(t));
  });
  for (const t of ts) console.log(`frame at ${t}s → ${path.relative(ROOT, path.join(SINK, name(t)))}`);
}

function checkPlate(file) {
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (p.status !== 0) return console.log('cannot read image');
  const [w, h] = p.stdout.trim().split(',').map(Number);
  const issues = [];
  if (Math.min(w, h) < 1080) issues.push(`short side ${Math.min(w, h)} px, needs at least 1080 (upscale it in your generator)`);
  if (Math.abs(w / h - 9 / 16) > 0.03) issues.push(`aspect ${(w / h).toFixed(3)}, expected 9:16 (0.5625); other aspects get cropped`);
  console.log(`${w}×${h}`);
  console.log(issues.length ? 'issues:\n- ' + issues.join('\n- ') : 'size and aspect OK. Now look at it: flat surface, no text or logos, calm centre, no yellow cast.');
}

async function main() {
  if (cmd === 'doctor') {
    console.log('node   ', process.version, Number(process.versions.node.split('.')[0]) >= 22 ? 'OK' : 'needs 22+');
    console.log('chrome ', findChrome() || 'MISSING (set CHROME_PATH)');
    console.log('ffmpeg ', has('ffmpeg') ? 'OK' : 'MISSING');
  } else if (cmd === 'plates') {
    const p = JSON.parse(fs.readFileSync(path.join(ROOT, 'plates/plates.json'), 'utf8'));
    for (const [k, v] of Object.entries(p)) console.log(`${k.padEnd(16)} ${v.material.padEnd(8)} ${v.note}`);
  } else if (cmd === 'check-plate') {
    checkPlate(args[1]);
  } else if (cmd === 'preview') {
    const srv = await serve(Number(opt('--port', 0)));
    console.log(`preview: http://127.0.0.1:${srv.address().port}/template/index.html  (Ctrl+C to stop)`);
  } else if (cmd === 'web') {
    // films made on the page with ?keep in the URL are also saved to out/web/ (local checks only)
    SINK = path.join(ROOT, 'out', 'web');
    fs.mkdirSync(SINK, { recursive: true });
    const srv = await serve(Number(opt('--port', 5381)));
    console.log(`web page: http://127.0.0.1:${srv.address().port}/web/  (Ctrl+C to stop)`);
  } else if (cmd === 'render') {
    await render();
  } else if (cmd === 'frame') {
    await frame();
  } else if (cmd === 'stills') {
    await stills();
  } else {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 13).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  }
}
main().catch(e => { console.error('error:', e.message); process.exit(1); });
