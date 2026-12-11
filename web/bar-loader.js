// Bar loader: a gold hairline with a travelling dot and a small-caps label. One file, no dependencies.
// Use it anywhere a wait may pass one second (first load, compiling, switching, render start).
//
//   import { barLoader } from './bar-loader.js';
//   const ld = barLoader(hostElement, { theme: 'dark' });   // host gets position:relative if it has none
//   ld.show('Loading');          // indeterminate: the dot runs along the line
//   ld.progress(0.4, 'Loading'); // determinate: the line fills to 40 %, the dot sits at its end
//   ld.hide();
//
// The motion is a CSS transform animation, so it keeps running while the page's script is busy.
// Colours come from CSS variables: --bl-ink (label), --bl-line (track), --bl-fill (bar and dot), --bl-veil (backdrop).

const CSS = `
.bl { position: absolute; inset: 0; z-index: 20; display: grid; place-content: center; pointer-events: none;
      background: var(--bl-veil, rgba(0, 0, 0, .46)); opacity: 0; visibility: hidden;
      transition: opacity .25s cubic-bezier(.22,.61,.2,1), visibility .25s; }
.bl[data-state="on"] { opacity: 1; visibility: visible; transition-delay: .12s; }
.bl-box { width: min(220px, 60%); min-width: 140px; display: grid; gap: 12px; justify-items: center; }
.bl-label { font: 500 9.5px/1.2 var(--bl-font, 'Inter Tight', -apple-system, 'Segoe UI', sans-serif); letter-spacing: .24em;
            text-transform: uppercase; color: var(--bl-ink, rgba(255, 245, 230, .86)); white-space: nowrap; }
.bl-track { position: relative; width: 100%; height: 1px; background: var(--bl-line, rgba(255, 245, 230, .22)); }
.bl-fill { position: absolute; left: 0; top: 0; height: 1px; width: 100%; background: var(--bl-fill, #cdae7f);
           transform-origin: left; transform: scaleX(0); transition: transform .4s linear; }
.bl-dot { position: absolute; top: -2px; left: 0; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%;
          background: var(--bl-fill, #cdae7f); box-shadow: 0 0 6px var(--bl-fill, #cdae7f); }
.bl-run { position: absolute; inset: 0; overflow: visible; }
.bl[data-mode="run"] .bl-run { animation: bl-run 1.4s cubic-bezier(.45,0,.55,1) infinite alternate; }
.bl[data-mode="run"] .bl-fill { transform: scaleX(1); opacity: .35; transition: none; }
.bl[data-mode="fill"] .bl-run { transition: transform .4s linear; }
.bl:not([data-state="on"]) .bl-run { animation: none; }
@keyframes bl-run { from { transform: translateX(0); } to { transform: translateX(100%); } }
@media (prefers-reduced-motion: reduce) { .bl[data-mode="run"] .bl-run { animation-duration: 3s; } }
`;

let styled = false;
function addStyle(doc) {
  if (styled) return;
  styled = true;
  const st = doc.createElement('style'); st.dataset.barLoader = ''; st.textContent = CSS; doc.head.append(st);
}

export function barLoader(host, { label = 'Loading' } = {}) {
  const doc = host.ownerDocument;
  addStyle(doc);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const el = doc.createElement('div');
  el.className = 'bl qm-loader'; el.dataset.state = 'off'; el.dataset.mode = 'run';
  el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<div class="bl-box"><div class="bl-label"></div><div class="bl-track"><i class="bl-fill"></i><span class="bl-run"><i class="bl-dot"></i></span></div></div>';
  host.append(el);
  const lab = el.querySelector('.bl-label'), fill = el.querySelector('.bl-fill'), run = el.querySelector('.bl-run');
  const api = {
    el,
    show(text = label) {
      lab.textContent = text; el.dataset.mode = 'run'; run.style.transform = ''; fill.style.transform = '';
      el.dataset.state = 'on'; return api;
    },
    progress(p, text) {
      if (text != null) lab.textContent = text;
      p = Math.max(0, Math.min(1, p));
      el.dataset.mode = 'fill'; fill.style.transform = `scaleX(${p})`; run.style.transform = `translateX(${p * 100}%)`;
      el.dataset.state = 'on'; return api;
    },
    hide() { el.dataset.state = 'off'; return api; },
    get on() { return el.dataset.state === 'on'; },
  };
  return api;
}
