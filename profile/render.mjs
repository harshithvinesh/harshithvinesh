// Draws every profile card as an animated SVG (light + dark) into profile/cards/ and writes README.md.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import * as icons from 'simple-icons'
import subsetFont from 'subset-font'

const dir = import.meta.dirname
const root = join(dir, '..')
const cfg = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))
const dataFile = join(dir, 'data', 'github.json')
const REAL = existsSync(dataFile)
const gh = REAL ? JSON.parse(readFileSync(dataFile, 'utf8')) : sampleData()

const THEMES = {
  // Apple: white and graphite cards, Apple's greys, system blue
  light: { card: '#FFFFFF', border: '#E3E3E8', text: '#1D1D1F', muted: '#6E6E73', sq: ['#EFEFF4', '#CFE3FF', '#7DB8FF', '#007AFF', '#0058D0'] },
  dark: { card: '#161617', border: '#2C2C2E', text: '#F5F5F7', muted: '#98989D', sq: ['#232326', '#0D2D57', '#0B4E9E', '#0A84FF', '#5AB0FF'] },
}
// "full" end of the ramp: in light the darkest red, in dark the brightest
const full = (T) => T.sq[4]
const CYCLE = 12 // seconds: build, hold, clear, build again

/* ---------- small helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const d = (s) => `animation-delay:${s.toFixed(2)}s`
const cw = (size) => size * 0.6 // JetBrains Mono advance width
const text = (x, y, s, { size = 20, fill, weight = 400, anchor = 'start', cls = 'f', delay = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" class="${cls}" style="${d(delay)}">${esc(s)}</text>`
const sqr = (x, y, s, fill, delay, cls = 'p', r = 2) =>
  `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${r}" fill="${fill}" class="${cls}" style="${d(delay)}"/>`
const wrap = (s, n) => s.split(' ').reduce((lines, w) => {
  const last = lines[lines.length - 1]
  if (last && (last + ' ' + w).length <= n) lines[lines.length - 1] = last + ' ' + w
  else lines.push(w)
  return lines
}, [])
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')
const ramp = (T, n) => Array.from({ length: n }, (_, i) => { // n shades spread along the 5-stop ramp
  const p = (i / (n - 1)) * 4, k = Math.min(3, Math.floor(p))
  return mix(T.sq[k], T.sq[k + 1], p - k)
})
function rng(seed) { // mulberry32: same random graph on every render
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const fmtDate = (s) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function icon(slug, x, y, size, fill) {
  const ic = icons['si' + slug[0].toUpperCase() + slug.slice(1)]
  if (ic) return `<path transform="translate(${x} ${y}) scale(${size / 24})" d="${ic.path}" fill="${fill}"/>`
  // no logo: simple line icons drawn on a 24-unit box
  const k = size / 24, g = (inner) => `<g transform="translate(${x} ${y}) scale(${k})" fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`
  if (slug === 'pin') return g('<path d="M12 22s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>')
  if (slug === 'arrow') return g('<path d="M7 17L17 7M9 7h8v8"/>')
  if (slug === 'star') return `<path transform="translate(${x} ${y}) scale(${k})" d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" fill="${fill}"/>`
  return g('<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.5" ry="10"/><path d="M2 12h20"/>') // globe
}

/* ---------- SVG wrapper: font, animation CSS, reduced motion ---------- */
const FONTS = { 400: 'jetbrains-mono-latin-400-normal.woff2', 700: 'jetbrains-mono-latin-700-normal.woff2' }
const fontBufs = Object.fromEntries(Object.entries(FONTS).map(([w, f]) => [w, readFileSync(join(root, 'node_modules/@fontsource/jetbrains-mono/files', f))]))
async function fontCss(chars, weights) {
  let css = ''
  for (const w of weights) {
    const sub = await subsetFont(fontBufs[w], chars, { targetFormat: 'woff2' })
    css += `@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${sub.toString('base64')}) format("woff2")}`
  }
  return css
}
const KEYS = (a, b) => `0%{${a}}5%,86%{${b}}92%,100%{${a}}`
const CSS = `text{font-family:JBM,ui-monospace,monospace}
.p,.f,.d,.x,.l,.s,.g{animation-duration:${CYCLE}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.8,.3,1.15)}
.p,.x{transform-box:fill-box;transform-origin:center}
.g{transform-box:fill-box;transform-origin:left;animation-name:grow}@keyframes grow{${KEYS('opacity:0;transform:scaleX(0)', 'opacity:1;transform:scaleX(1)')}}
.p{animation-name:pop}@keyframes pop{${KEYS('opacity:0;transform:scale(0)', 'opacity:1;transform:scale(1)')}}
.f{animation-name:fade}@keyframes fade{${KEYS('opacity:0', 'opacity:1')}}
.d{animation-name:drop}@keyframes drop{0%{opacity:0;transform:translateY(-90px)}5%,86%{opacity:1;transform:translateY(0)}92%,100%{opacity:0;transform:translateY(0)}}
.x{animation-name:flip}@keyframes flip{${KEYS('opacity:0;transform:scaleX(0)', 'opacity:1;transform:scaleX(1)')}}
.l{animation-name:draw;animation-timing-function:linear}@keyframes draw{0%{stroke-dashoffset:1}22%,86%{stroke-dashoffset:0}92%,100%{stroke-dashoffset:1}}
.s{animation-name:sweep;animation-timing-function:ease-in-out}@keyframes sweep{0%{transform:translateX(0);opacity:0}3%{opacity:1}14%{transform:translateX(1000px);opacity:0}100%{transform:translateX(1000px);opacity:0}}
.glow{transform-box:view-box;transform-origin:center;animation:spin 7s linear infinite}@keyframes spin{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.s{opacity:0}}`

// Siri / Apple Intelligence style: a soft rainbow that keeps circling the card's edge
const GLOW = ['#BC82F3', '#F5B9EA', '#8D9FFF', '#AA6EEE', '#FF6778', '#FFBA71', '#C686FF', '#BC82F3']
function glow(w, h) {
  const s = Math.ceil(Math.hypot(w, h)), stops = GLOW.map((c, i) => `<stop offset="${i / (GLOW.length - 1)}" stop-color="${c}"/>`).join('')
  const ring = (sw, extra = '') => `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="23" fill="none" stroke="#fff" stroke-width="${sw}"${extra}/>`
  return `<defs><linearGradient id="gl">${stops}</linearGradient><filter id="soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="7"/></filter>
<mask id="ring" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">${ring(16, ' filter="url(#soft)"')}${ring(2.5)}</mask></defs>
<g mask="url(#ring)"><rect class="glow" x="${(w - s) / 2}" y="${(h - s) / 2}" width="${s}" height="${s}" fill="url(#gl)"/></g>`
}

async function svg(w, h, T, body, { sample = false, head: hd = null, bare = false, glowing = false } = {}) {
  let inner = bare ? '' : `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="24" fill="${T.card}" stroke="${T.border}"/>`
  if (glowing) inner += glow(w, h)
  if (hd) inner += badge(T, 32, 26, hd[2]) + text(96, 60, hd[0], { size: 26, weight: 700, fill: T.text, cls: '' }) + (sample ? '' : text(w - 32, 58, hd[1], { size: 18, fill: T.muted, anchor: 'end', cls: '' }))
  if (sample) inner += `<rect x="${w - 140}" y="22" width="116" height="28" rx="6" fill="none" stroke="${T.border}"/>` + text(w - 82, 41, 'Sample data', { size: 14, fill: T.muted, anchor: 'middle', cls: '' })
  inner += body
  const texts = [...inner.matchAll(/<text[^>]*font-weight="(\d+)"[^>]*>([^<]*)<\/text>/g)]
  const chars = [...new Set(texts.map((m) => unesc(m[2])).join(''))].join('')
  const weights = [...new Set(texts.map((m) => m[1]))]
  const font = chars ? await fontCss(chars, weights) : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><style>${font}${CSS}</style>${inner}</svg>`
}

/* ---------- the cards ---------- */
const GLYPHS = { // 5x7 pixel font
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111', ' ': '00000 00000 00000 00000 00000 00000 00000',
}

async function facePixels() {
  const { left, top, size } = cfg.photo.crop
  const px = await sharp(join(dir, cfg.photo.file)).extract({ left, top, width: size, height: size }).resize(40, 40).greyscale().raw().toBuffer()
  const sorted = [...px].sort((a, b) => a - b)
  const lo = sorted[Math.floor(sorted.length * 0.03)], hi = sorted[Math.floor(sorted.length * 0.97)]
  return [...px].map((v) => Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)))) // 0 = darkest, 1 = brightest
}

async function header(T, theme, face) {
  const shades = ramp(T, 7)
  let body = ''
  // face: light mode draws dark pixels strong, dark mode draws bright pixels strong, so it reads as a face in both
  face.forEach((v, i) => {
    const x = i % 40, y = Math.floor(i / 40), lvl = Math.round((theme === 'light' ? 1 - v : v) * 6)
    body += sqr(30 + x * 9, 30 + y * 9, 8, shades[lvl], 0.1 + (x + y) * 0.035, 'p', 1.5)
  })
  // name: pixel letters on a contribution-style grid
  const letters = cfg.name.toUpperCase().slice(0, 8).split('').map((c) => GLYPHS[c] ?? GLYPHS[' '])
  const cols = letters.length * 6 + 1, rows = 9, cell = Math.min(17, Math.floor(800 / cols)), gx = 440, gy = 48
  const on = new Set()
  letters.forEach((g, li) => g.split(' ').forEach((row, ry) => [...row].forEach((b, rx) => b === '1' && on.add(`${1 + li * 6 + rx},${1 + ry}`))))
  const rand = rng(7)
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const r = rand(), lvl = theme === 'dark' ? (r < 0.7 ? 0 : 1) : r < 0.62 ? 0 : r < 0.94 ? 1 : 2
    body += sqr(gx + x * cell, gy + y * cell, cell - 3, T.sq[lvl], 0.1 + x * 0.025, 'p', 2.5)
    if (on.has(`${x},${y}`)) body += sqr(gx + x * cell, gy + y * cell, cell - 3, full(T), 1.4 + x * 0.05, 'p', 2.5)
  }
  const gw = cols * cell
  body += `<defs><linearGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${theme === 'light' ? 0.55 : 0.3}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="c"><rect x="${gx}" y="${gy}" width="${gw}" height="${rows * cell}"/></clipPath></defs>`
  body += `<g clip-path="url(#c)"><rect x="${gx - 160}" y="${gy}" width="140" height="${rows * cell}" fill="url(#g)" class="s" style="${d(1.4 + cols * 0.05)}"/></g>`
  const roleLines = wrap(cfg.role, Math.floor(800 / cw(26)))
  roleLines.forEach((l, i) => (body += text(gx, gy + rows * cell + 56 + i * 36, l, { size: 26, fill: T.text, weight: 700, delay: 2.6 + i * 0.2 })))
  const chips = [[cfg.location, 'pin'], ...cfg.stack.main.slice(0, 3).map((s) => [s.name, s.icon])]
  chipRow(T, chips, gx, gy + rows * cell + 56 + (roleLines.length - 1) * 36 + 26, 1248, { h: 44, size: 18, delay: 3 }).forEach((c) => (body += c))
  return svg(1280, 420, T, body, { glowing: true })
}

// a 3x3 square badge: the section's icon, made of squares like everything else
function badge(T, x, y, bits, { size = 48, bg = full(T), fg = T.card, delay = 0.1 } = {}) {
  const c = (size - 12) / 3
  let s = `<g class="p" style="${d(delay)}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.3}" fill="${bg}"/>`
  ;[...bits].forEach((b, i) => (s += `<rect x="${x + 6 + (i % 3) * c + 1}" y="${y + 6 + Math.floor(i / 3) * c + 1}" width="${c - 2}" height="${c - 2}" rx="2" fill="${fg}" opacity="${b === '1' ? 1 : 0.25}"/>`))
  return s + '</g>'
}
const BITS = { about: '010111010', stack: '111101111', activity: '001011111', streak: '100110111', projects: '110110011' }

// a rounded pill with an optional logo; returns [svg, width]
function chip(T, x, y, label, ic, { h = 52, size = 20, fill = T.sq[0], color = T.text, delay = 0, weight = 400 } = {}) {
  const is = Math.round(h * 0.46), w = 18 + (ic ? is + 10 : 0) + cw(size) * label.length + 18
  let s = `<g class="x" style="${d(delay)}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}" stroke="${T.border}"/>`
  if (ic) s += icon(ic, x + 18, y + (h - is) / 2, is, color)
  s += `<text x="${x + 18 + (ic ? is + 10 : 0)}" y="${y + h / 2 + size * 0.35}" font-size="${size}" font-weight="${weight}" fill="${color}">${esc(label)}</text></g>`
  return [s, w]
}
// chips flowing left to right, wrapping at maxX; returns the svg pieces (and .bottom)
function chipRow(T, items, x0, y0, maxX, opts = {}) {
  const h = opts.h ?? 52, out = []
  let x = x0, y = y0
  items.forEach(([label, ic], i) => {
    let [s, w] = chip(T, x, y, label, ic, { ...opts, delay: (opts.delay ?? 0) + i * 0.1 })
    if (x + w > maxX && x > x0) { x = x0; y += h + 12; [s, w] = chip(T, x, y, label, ic, { ...opts, delay: (opts.delay ?? 0) + i * 0.1 }) }
    out.push(s); x += w + 12
  })
  out.bottom = y + h
  return out
}

async function about(T) {
  const items = cfg.about, top = 100, gap = 60, h = top + items.length * gap + 18
  let body = ''
  items.forEach((_, i) => (body += `<rect x="32" y="${top + i * gap}" width="1216" height="48" rx="14" fill="${T.sq[0]}" class="f" style="${d(0.2 + i * 0.5)}"/>`))
  body += `<path d="M62 ${top + 24} V ${top + (items.length - 1) * gap + 24}" stroke="${T.sq[3]}" stroke-width="3" fill="none" pathLength="1" stroke-dasharray="1" class="l" style="${d(0.2)}"/>`
  items.forEach((it, i) => {
    const y = top + i * gap, t = 0.3 + i * 0.5, by = y + 32
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7)
    body += `<circle cx="62" cy="${y + 24}" r="8" fill="${T.sq[3]}" stroke="${T.sq[0]}" stroke-width="3" class="p" style="${d(t)}"/>`
    let x = 88
    body += text(x, by, hash, { size: 21, fill: T.sq[3], weight: 700, delay: t }); x += cw(21) * 8
    if (i === 0) { body += text(x, by, '(HEAD -> main)', { size: 21, fill: full(T), weight: 700, delay: t }); x += cw(21) * 15 }
    body += text(x, by, it.message, { size: 21, fill: T.text, delay: t + 0.1 })
    body += text(1228, by, it.when, { size: 19, fill: T.muted, anchor: 'end', delay: t + 0.2 })
  })
  return svg(1280, h, T, body, { head: ['About me', 'git log --graph', BITS.about] })
}

async function stack(T) {
  let body = text(32, 120, 'MAIN', { size: 15, weight: 700, fill: T.muted, delay: 0.2 })
  const main = chipRow(T, cfg.stack.main.map((s) => [s.name, s.icon]), 32, 134, 1248, { delay: 0.3 })
  body += main.join('')
  const ty = main.bottom + 42
  body += text(32, ty, 'TOOLS', { size: 15, weight: 700, fill: T.muted, delay: 0.8 })
  const tools = chipRow(T, cfg.stack.tools.map((s) => [s.name, s.icon]), 32, ty + 14, 1248, { delay: 0.9 })
  body += tools.join('')
  return svg(1280, tools.bottom + 30, T, body, { head: ['Tech stack', '~/stack', BITS.stack] })
}

function streaks(cal) {
  let best = { len: 0, start: null, end: null }, run = 0, start = null
  cal.forEach((day, i) => {
    if (day.count > 0) { if (!run) start = i; run++; if (run > best.len) best = { len: run, start, end: i } } else run = 0
  })
  let end = cal.length - 1
  if (cal[end]?.count === 0) end-- // today may not have a contribution yet
  let cur = 0
  for (let i = end; i >= 0 && cal[i].count > 0; i--) cur++
  return { best, cur, curStart: end - cur + 1, curEnd: end }
}
const levelOf = (count, max) => (count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4)))

async function activity(T) {
  const s = gh.stats, cal = gh.calendar, max = Math.max(1, ...cal.map((c) => c.count))
  let body = ''
  const tiles = [s.stars > 0 ? ['stars earned', s.stars, '000010111'] : ['commits, last year', s.commits, '000010111'], ['contributions, last year', gh.totalContributions ?? s.commits, '001011111'], ['public repos', s.repos, '110110000'], ['followers', s.followers, '010111101']]
  tiles.forEach(([label, v, bits], i) => {
    const x = 32 + (i % 2) * 316, y = 96 + Math.floor(i / 2) * 124, t = 0.2 + i * 0.15
    body += `<rect x="${x}" y="${y}" width="300" height="112" rx="20" fill="${T.sq[0]}" class="p" style="${d(t)}"/>`
    body += badge(T, x + 20, y + 22, bits, { size: 32, delay: t + 0.1 })
    body += text(x + 66, y + 49, v.toLocaleString('en-US'), { size: 34, weight: 700, fill: T.text, delay: t + 0.2 })
    body += text(x + 20, y + 90, label, { size: 17, fill: T.muted, delay: t + 0.2 })
  })
  // the last 3 weeks as a little calendar, Sunday first
  const today = new Date(cal[cal.length - 1].date + 'T00:00:00Z'), dow = today.getUTCDay()
  const first = cal.length - 1 - dow - 14
  body += text(680, 116, 'Last 3 weeks', { size: 16, fill: T.muted, delay: 0.3 })
  'SMTWTFS'.split('').forEach((c, i) => (body += text(716 + i * 80, 146, c, { size: 15, weight: 700, fill: T.muted, anchor: 'middle', delay: 0.3 })))
  for (let k = 0; k < 21; k++) {
    const i = first + k, x = 680 + (k % 7) * 80, y = 160 + Math.floor(k / 7) * 46, day = cal[i]
    const t = 0.4 + k * 0.05
    if (!day || i >= cal.length) { body += `<rect x="${x}" y="${y}" width="72" height="38" rx="12" fill="none" stroke="${T.border}" class="p" style="${d(t)}"/>`; continue }
    const lvl = levelOf(day.count, max), isToday = i === cal.length - 1
    body += `<rect x="${x}" y="${y}" width="72" height="38" rx="12" fill="${T.sq[lvl]}" stroke="${isToday ? full(T) : T.border}" stroke-width="${isToday ? 3 : 1}" class="p" style="${d(t)}"/>`
    body += text(x + 36, y + 25, String(+day.date.slice(8)), { size: 16, weight: 700, fill: lvl >= 3 ? T.card : T.text, anchor: 'middle', delay: t })
  }
  // languages as one bar of segments, with a legend
  const total = gh.languages.reduce((a, l) => a + l.size, 0) || 1
  const langs = gh.languages.slice(0, 5).map((l) => ({ name: l.name.replace(' Notebook', ''), pct: (l.size / total) * 100 }))
  const rest = 100 - langs.reduce((a, l) => a + l.pct, 0)
  if (rest > 0.5) langs.push({ name: 'Other', pct: rest })
  const colors = [T.sq[4], T.sq[3], T.sq[2], T.sq[1], mix(T.muted, T.card, 0.3), T.muted]
  body += text(32, 376, 'Languages across my repos', { size: 16, fill: T.muted, delay: 0.5 })
  const gapW = 6, barW = 1216 - gapW * (langs.length - 1)
  let x = 32
  langs.forEach((l, i) => {
    const w = Math.max(10, (l.pct / 100) * barW)
    body += `<rect x="${x}" y="392" width="${w}" height="18" rx="9" fill="${colors[i]}" class="g" style="${d(0.6 + i * 0.15)}"/>`
    x += w + gapW
  })
  x = 32
  langs.forEach((l, i) => {
    const label = `${l.name} ${l.pct < 1 ? '<1' : Math.round(l.pct)}%`
    body += `<circle cx="${x + 7}" cy="${440}" r="7" fill="${colors[i]}" class="p" style="${d(0.8 + i * 0.1)}"/>` + text(x + 22, 446, label, { size: 16, fill: T.text, delay: 0.8 + i * 0.1 })
    x += 22 + cw(16) * label.length + 28
  })
  return svg(1280, 476, T, body, { sample: !REAL, head: ['GitHub activity', `@${cfg.username}`, BITS.activity] })
}

async function streak(T) {
  const cal = gh.calendar.slice(-371), max = Math.max(1, ...cal.map((c) => c.count))
  const firstDow = new Date(cal[0].date + 'T00:00:00Z').getUTCDay()
  const pos = (i) => [Math.floor((i + firstDow) / 7), (i + firstDow) % 7]
  const { best, cur, curStart, curEnd } = streaks(cal)
  const cell = 22.9, sz = 19
  let body = ''
  cal.forEach((c, i) => {
    const [wx, wy] = pos(i)
    body += sqr(32 + wx * cell, 96 + wy * cell, sz, T.sq[Math.min(levelOf(c.count, max), 3)], 0.1 + wx * 0.03, 'p', 4)
  })
  // the longest streak lights up one day at a time
  const step = best.len ? Math.min(0.12, 4 / best.len) : 0
  for (let k = 0; k < best.len; k++) {
    const [wx, wy] = pos(best.start + k)
    body += sqr(32 + wx * cell, 96 + wy * cell, sz, full(T), 2 + k * step, 'p', 4)
  }
  const range = (a, b) => (a <= b && cal[a] ? `${fmtDate(cal[a].date)} - ${fmtDate(cal[b].date)}` : 'none yet')
  const tiles = [[cur, 'Current streak', range(curStart, curEnd), true, '100110111'], [best.len, 'Longest this year', range(best.start, best.end), false, '111010010']]
  tiles.forEach(([n, label, sub, hot, bits], i) => {
    const x = 32 + i * 616, y = 272, t = 0.5 + i * 0.2, fg = hot ? T.card : T.text
    body += `<rect x="${x}" y="${y}" width="600" height="104" rx="22" fill="${hot ? full(T) : T.sq[0]}" class="p" style="${d(t)}"/>`
    body += badge(T, x + 24, y + 28, bits, { size: 48, bg: hot ? T.card : full(T), fg: hot ? full(T) : T.card, delay: t + 0.1 })
    const num = String(n)
    body += text(x + 92, y + 62, num, { size: 44, weight: 700, fill: fg, delay: t + 0.2 })
    body += text(x + 92 + cw(44) * num.length + 10, y + 62, n === 1 ? 'day' : 'days', { size: 20, fill: fg, delay: t + 0.2 })
    body += text(x + 92, y + 88, `${label}  ${sub}`, { size: 16, fill: hot ? T.card : T.muted, delay: t + 0.3 })
  })
  return svg(1280, 404, T, body, { sample: !REAL, head: ['Streak', 'git log --since="1 year ago"', BITS.streak] })
}

async function projectsHead(T) {
  return svg(1280, 100, T, '', { head: ['Projects', '~/projects', BITS.projects] })
}

const LANG_COLORS = { Python: '#3572A5', JavaScript: '#F1E05A', TypeScript: '#3178C6', HTML: '#E34C26', CSS: '#663399', 'C++': '#F34B7D', 'Jupyter Notebook': '#DA5B0B' }
const PROJECT_BITS = ['101010101', '111100100', '010111010', '110011110']
async function project(T, p, i) {
  let body = badge(T, 28, 28, PROJECT_BITS[i % 4], { size: 52, bg: T.sq[1], fg: full(T), delay: 0.2 })
  body += `<g class="p" style="${d(0.3)}"><circle cx="582" cy="54" r="22" fill="${T.sq[0]}" stroke="${T.border}"/>${icon('arrow', 570, 42, 24, T.text)}</g>`
  body += text(28, 124, p.name, { size: 28, weight: 700, fill: T.text, delay: 0.4 })
  wrap(p.description, Math.floor(574 / cw(17))).slice(0, 2).forEach((l, k) => (body += text(28, 156 + k * 24, l, { size: 17, fill: T.muted, delay: 0.5 + k * 0.1 })))
  const pills = [[p.language, null], ...p.tags.map((t) => [t, null])]
  let x = 28
  pills.forEach(([label], k) => {
    const [s, w] = chip(T, x, 200, label, null, { h: 30, size: 14, delay: 0.7 + k * 0.1, weight: k === 0 ? 700 : 400 })
    body += s
    x += w + 8
  })
  const stars = gh.repoStars?.[p.url.split('/').pop()]
  if (stars > 0) { // zero stars reads as sad, so leave it off
    const label = String(stars)
    body += `<g class="f" style="${d(0.9)}">${icon('star', 602 - cw(17) * label.length - 26, 203, 20, full(T))}</g>` + text(602, 220, label, { size: 17, weight: 700, fill: T.text, anchor: 'end', delay: 0.9 })
  }
  return svg(630, 254, T, body)
}

async function linkChip(T, l, i) {
  const label = l.label, w = cw(22) * label.length + 30 + 38, x = (300 - w) / 2
  const body = `<rect x="6" y="6" width="288" height="72" rx="36" fill="${T.sq[0]}" stroke="${T.border}" class="p" style="${d(0.2 + i * 0.15)}"/>` +
    `<g class="p" style="${d(0.3 + i * 0.15)}">${icon(l.icon, x, 27, 30, T.text)}</g>` + text(x + 40, 50, label, { size: 22, weight: 700, fill: T.text, delay: 0.35 + i * 0.15 })
  return svg(300, 84, T, body, { bare: true })
}

async function button(T, b, i) {
  const hot = i === 0, fg = hot ? T.card : T.text, w = cw(26) * b.label.length + 36 + 44, x = (460 - w) / 2
  const body = `<rect x="4" y="4" width="452" height="96" rx="48" fill="${hot ? full(T) : T.sq[0]}" stroke="${hot ? full(T) : T.border}" class="p" style="${d(0.2 + i * 0.2)}"/>` +
    `<g class="p" style="${d(0.35 + i * 0.2)}">${icon(b.icon, x, 34, 36, fg)}</g>` + text(x + 52, 62, b.label, { size: 26, weight: 700, fill: fg, delay: 0.4 + i * 0.2 })
  return svg(460, 104, T, body, { bare: true })
}

async function footer(T) {
  let body = text(32, 58, '~ $ git push origin main', { size: 26, weight: 700, fill: T.text, delay: 0.2 })
  for (let i = 0; i < 40; i++) body += sqr(32 + i * 30.4, 86, 24, mix(T.sq[2], full(T), i / 39), 0.8 + i * 0.06, 'p', 5)
  body += text(32, 160, 'Everything up-to-date', { size: 22, fill: T.muted, delay: 3.4 })
  return svg(1280, 190, T, body)
}

/* ---------- render all cards ---------- */
function sampleData() {
  const r = rng(42), days = 371, today = new Date()
  const calendar = Array.from({ length: days }, (_, i) => {
    const dt = new Date(today); dt.setUTCDate(dt.getUTCDate() - (days - 1 - i))
    const streakDay = i > 200 && i < 222 // a sample 21-day streak
    return { date: dt.toISOString().slice(0, 10), count: streakDay || r() > 0.45 ? 1 + Math.floor(r() * 9) : 0 }
  })
  return {
    stats: { commits: 420, prs: 12, issues: 5, stars: 9, repos: 14, followers: 8 },
    languages: [{ name: 'JavaScript', size: 52 }, { name: 'Python', size: 21 }, { name: 'TypeScript', size: 12 }, { name: 'HTML', size: 9 }, { name: 'CSS', size: 6 }],
    calendar,
  }
}

const out = join(dir, 'cards')
rmSync(out, { recursive: true, force: true }) // drop cards that no longer exist
mkdirSync(out, { recursive: true })
const face = await facePixels()
const files = []
for (const theme of ['light', 'dark']) {
  const T = THEMES[theme]
  const cards = { header: await header(T, theme, face), about: await about(T), stack: await stack(T), projects: await projectsHead(T), activity: await activity(T), streak: await streak(T), footer: await footer(T) }
  for (const [i, p] of cfg.projects.entries()) cards[`project-${i + 1}`] = await project(T, p, i)
  for (const [i, l] of cfg.links.entries()) cards[`link-${i + 1}`] = await linkChip(T, l, i)
  for (const [i, b] of cfg.buttons.entries()) cards[`button-${i + 1}`] = await button(T, b, i)
  for (const [name, s] of Object.entries(cards)) {
    writeFileSync(join(out, `${name}-${theme}.svg`), s)
    files.push(`${name}-${theme}.svg`)
  }
}

/* ---------- README ---------- */
function layout(img) {
  const row = (...xs) => `<p align="center">\n  ${xs.join('\n  ')}\n</p>`
  const link = (url, x) => `<a href="${esc(url)}">${x}</a>`
  const proj = (i) => link(cfg.projects[i].url, img(`project-${i + 1}`, `${cfg.projects[i].name}: ${cfg.projects[i].description}`, '49%'))
  return [
    row(img('header', `${cfg.name}: ${cfg.role}, ${cfg.location}`, '100%')),
    row(...cfg.links.map((l, i) => link(l.url, img(`link-${i + 1}`, l.label, '23%')))),
    row(img('about', `About me: ${cfg.about.map((a) => a.message).join('. ')}`, '100%')),
    row(img('stack', `Tech stack: ${[...cfg.stack.main, ...cfg.stack.tools].map((s) => s.name).join(', ')}`, '100%')),
    row(img('projects', 'Projects', '100%')),
    row(proj(0), proj(1)),
    row(proj(2), proj(3)),
    row(img('activity', 'GitHub activity: stars, contributions, repos, followers, the last 3 weeks and my languages', '100%')),
    row(img('streak', 'My contributions this year, with current and longest streak', '100%')),
    row(...cfg.buttons.map((b, i) => link(b.url, img(`button-${i + 1}`, b.label, '36%')))),
    row(img('footer', 'git push origin main: Everything up-to-date', '100%')),
  ].join('\n\n')
}
const picture = (name, alt, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`
writeFileSync(join(root, 'README.md'), layout(picture) + '\n')

// local preview (not committed): both themes at GitHub's README width
const plain = (theme) => (name, alt, width) => `<img src="cards/${name}-${theme}.svg" width="${width}" alt="${esc(alt)}">`
const col = (theme, bg) => `<section style="background:${bg};padding:24px"><h2 style="color:${theme === 'dark' ? '#e6edf3' : '#1f2328'};font:600 16px system-ui">${theme}</h2><div style="width:838px">${layout(plain(theme))}</div></section>`
writeFileSync(join(dir, 'preview.html'), `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Profile preview</title><style>body{margin:0;display:flex;flex-wrap:wrap}p{margin:0 0 8px}</style></head><body>${col('light', '#ffffff')}${col('dark', '#0d1117')}</body></html>`)
console.log(`Rendered ${files.length} cards (${REAL ? 'real' : 'sample'} data), README.md and profile/preview.html`)
