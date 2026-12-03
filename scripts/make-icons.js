'use strict';
// Draws the ARC reactor icon from code, so every size comes from one source.
//   node scripts/make-icons.js preview   writes build/arc-reactor.svg and build/arc-preview.png
// Geometry is computed here rather than hand-written, so the ten coils line up exactly.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const C = 256;                                  // centre of the 512 x 512 drawing
const f = n => +n.toFixed(2);

// One copper coil: a wedge between radii r1 and r2, `deg` wide, pointing up; rotated into place later.
function coil(r1 = 118, r2 = 182, deg = 26) {
  const a = (deg / 2) * Math.PI / 180;
  const pt = r => [f(r * Math.sin(a)), f(-r * Math.cos(a))];
  const [x1, y1] = pt(r1), [x2, y2] = pt(r2);
  const winds = [];
  for (let r = r1 + 5; r < r2 - 3; r += 3.6) {
    const [x, y] = pt(r);
    winds.push(`<path d="M${-x + 1.5},${y} Q0,${f(y - r * 0.012)} ${x - 1.5},${y}" class="wind"/>`);
  }
  return `<path d="M${-x1},${y1} L${-x2},${y2} Q0,${f(y2 - 6)} ${x2},${y2} L${x1},${y1} Q0,${f(y1 - 3)} ${-x1},${y1}Z" fill="url(#copper)" stroke="#3a1d08" stroke-width="1.5"/>
    ${winds.join('\n    ')}
    <path d="M${-x1 + 3},${y1 - 2} L${-x2 + 4},${y2 + 3}" stroke="#f2b27a" stroke-width="2" opacity="0.55"/>`;
}

function bolts(n = 12, r = 211) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * 2 * Math.PI + Math.PI / n;
    const x = f(Math.sin(t) * r), y = f(-Math.cos(t) * r);
    return `<g transform="translate(${x},${y}) rotate(${f(i * 360 / n + 40)})">
    <circle r="8.5" fill="url(#bolt)" stroke="#0c1118" stroke-width="1.5"/>
    <rect x="-5.5" y="-1.2" width="11" height="2.4" rx="1" fill="#1a222d"/>
  </g>`;
  }).join('\n  ');
}

// `animated`: the core breathes and light flickers between the coils (in-app only; launchers are static).
function svg({ animated = true, tile = false } = {}) {
  const pulse = animated ? `
  <style>
    .glow { animation: breathe 2.6s ease-in-out infinite; transform-origin: ${C}px ${C}px; }
    .leak { animation: leak 2.6s ease-in-out infinite; }
    @keyframes breathe { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.72; transform: scale(0.94); } }
    @keyframes leak { 0%, 100% { opacity: 0.9; } 50% { opacity: 0.55; } }
    @media (prefers-reduced-motion: reduce) { .glow, .leak { animation: none; } }
  </style>` : '';
  const coils = Array.from({ length: 10 }, (_, i) => `<g transform="rotate(${i * 36})">\n    ${coil()}\n  </g>`).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="ARC reactor">${pulse}
  <defs>
    <linearGradient id="gunmetal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8a96a6"/><stop offset="0.35" stop-color="#3b4655"/>
      <stop offset="0.65" stop-color="#1c2430"/><stop offset="1" stop-color="#5d6978"/>
    </linearGradient>
    <linearGradient id="silver" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#e9eef4"/><stop offset="0.5" stop-color="#7d8896"/><stop offset="1" stop-color="#cfd7e0"/>
    </linearGradient>
    <linearGradient id="copper" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7a3f14"/><stop offset="0.45" stop-color="#c8783a"/><stop offset="1" stop-color="#6b3510"/>
    </linearGradient>
    <radialGradient id="bolt" cx="0.35" cy="0.35" r="0.75">
      <stop offset="0" stop-color="#d5dce5"/><stop offset="1" stop-color="#3a4452"/>
    </radialGradient>
    <radialGradient id="core" r="0.5">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.5" stop-color="#e6fbff"/>
      <stop offset="0.8" stop-color="#7fe9ff"/><stop offset="1" stop-color="#2fb8e0"/>
    </radialGradient>
    <radialGradient id="leak" r="0.5">
      <stop offset="0.55" stop-color="#ffffff"/><stop offset="0.66" stop-color="#c9f6ff"/>
      <stop offset="0.82" stop-color="#43c9ee"/><stop offset="1" stop-color="#0a3a52"/>
    </radialGradient>
    <radialGradient id="lens" r="0.5">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.7" stop-color="#d4f7ff"/><stop offset="1" stop-color="#8fe9ff"/>
    </radialGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
    <style>.wind { fill: none; stroke: #3b1a06; stroke-width: 1; opacity: 0.8; } .wind:nth-of-type(even) { stroke: #f0a868; opacity: 0.35; }</style>
  </defs>
  ${tile ? '<rect width="512" height="512" fill="#050B14"/>' : ''}
  <g transform="translate(${C},${C})">
  <circle r="246" fill="#5fe3ff" opacity="0.10" filter="url(#blur)"/>
  <circle r="232" fill="url(#gunmetal)" stroke="#0a0f16" stroke-width="3"/>
  <circle r="222" fill="none" stroke="#a9b4c2" stroke-width="1.2" opacity="0.6"/>
  <circle r="196" fill="#0a1018" stroke="#05080c" stroke-width="3"/>
  <circle r="194" fill="url(#leak)" class="leak"/>
  ${bolts()}
  ${coils}
  <circle r="112" fill="none" stroke="url(#silver)" stroke-width="16"/>
  <circle r="104" fill="none" stroke="#0a0f16" stroke-width="2"/>
  <circle r="104" fill="#0b2a3a"/>
  <g class="glow">
    <circle r="104" fill="url(#core)"/>
    <circle r="80" fill="#bff6ff" opacity="0.55" filter="url(#soft)"/>
    <circle r="62" fill="url(#lens)"/>
    <circle r="62" fill="none" stroke="#ffffff" stroke-width="2" opacity="0.8"/>
    <circle r="46" fill="none" stroke="#9fefff" stroke-width="1.5" opacity="0.7"/>
    <circle r="30" fill="none" stroke="#9fefff" stroke-width="1.2" opacity="0.6"/>
    <ellipse cx="-20" cy="-24" rx="18" ry="10" fill="#ffffff" opacity="0.7" transform="rotate(-35 -20 -24)"/>
  </g>
  </g>
</svg>
`;
}

// Every raster the apps need, as [file, width, height, look]. look: tile (dark square),
// round (dark circle), fg (adaptive-icon foreground, inside Android's 66/108 safe zone), splash, desktop.
const RES = 'android/app/src/main/res';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const SPLASH = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
function targets() {
  const out = [['build/icon.png', 1024, 1024, 'desktop'], [`${RES}/drawable/splash.png`, 480, 320, 'splash']];
  for (const [d, k] of Object.entries(DENSITIES)) {
    out.push([`${RES}/mipmap-${d}/ic_launcher.png`, 48 * k, 48 * k, 'tile']);
    out.push([`${RES}/mipmap-${d}/ic_launcher_round.png`, 48 * k, 48 * k, 'round']);
    out.push([`${RES}/mipmap-${d}/ic_launcher_foreground.png`, 108 * k, 108 * k, 'fg']);
    const [w, h] = SPLASH[d];
    out.push([`${RES}/drawable-port-${d}/splash.png`, w, h, 'splash']);
    out.push([`${RES}/drawable-land-${d}/splash.png`, h, w, 'splash']);
  }
  return out;
}

function page(look, w, h) {
  const img = 'data:image/svg+xml;base64,' + Buffer.from(svg({ animated: false })).toString('base64');
  const m = Math.min(w, h);
  const [bg, radius, scale] = {
    tile: ['#050B14', '0', 0.9], round: ['#050B14', '50%', 0.92], fg: ['transparent', '0', 0.6],
    splash: ['#050B14', '0', 0.32], desktop: ['#050B14', '18%', 0.86]
  }[look];
  const size = Math.round(m * scale);
  return `<body style="margin:0;background:transparent"><div style="width:${w}px;height:${h}px;background:${bg};border-radius:${radius};display:grid;place-items:center;overflow:hidden"><img src="${img}" width="${size}" height="${size}"></div></body>`;
}

async function renderAll() {
  const { chromium } = require('@playwright/test');
  const browser = await chromium.launch();
  const tab = await browser.newPage();
  for (const [file, w, h, look] of targets()) {
    await tab.setViewportSize({ width: Math.round(w), height: Math.round(h) });
    await tab.setContent(page(look, Math.round(w), Math.round(h)));
    await tab.locator('img').evaluate(i => i.decode());
    await tab.screenshot({ path: path.join(ROOT, file), omitBackground: true });
  }
  await browser.close();
  fs.writeFileSync(path.join(ROOT, `${RES}/values/ic_launcher_background.xml`),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#050B14</color>\n</resources>\n');
  console.log(`rendered ${targets().length} images`);
}

module.exports = { svg, targets };

if (require.main === module) {
  fs.writeFileSync(path.join(ROOT, 'arc-reactor.svg'), svg({ animated: true }));   // the page loads this one
  renderAll().catch(err => { console.error(err); process.exit(1); });
}
