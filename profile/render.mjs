// Draws every profile card as an animated SVG (light + dark) into profile/cards/ and writes README.md.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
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
  // no logo: a simple line icon (a globe)
  const c = size / 2, r = size / 2 - 1.5
  return `<g fill="none" stroke="${fill}" stroke-width="2"><circle cx="${x + c}" cy="${y + c}" r="${r}"/><ellipse cx="${x + c}" cy="${y + c}" rx="${r / 2.2}" ry="${r}"/><path d="M${x + 1.5} ${y + c}H${x + size - 1.5}"/></g>`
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
.p,.f,.d,.x,.l,.s{animation-duration:${CYCLE}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.8,.3,1.15)}
.p,.x{transform-box:fill-box;transform-origin:center}
.p{animation-name:pop}@keyframes pop{${KEYS('opacity:0;transform:scale(0)', 'opacity:1;transform:scale(1)')}}
.f{animation-name:fade}@keyframes fade{${KEYS('opacity:0', 'opacity:1')}}
.d{animation-name:drop}@keyframes drop{0%{opacity:0;transform:translateY(-90px)}5%,86%{opacity:1;transform:translateY(0)}92%,100%{opacity:0;transform:translateY(0)}}
.x{animation-name:flip}@keyframes flip{${KEYS('opacity:0;transform:scaleX(0)', 'opacity:1;transform:scaleX(1)')}}
.l{animation-name:draw;animation-timing-function:linear}@keyframes draw{0%{stroke-dashoffset:1}22%,86%{stroke-dashoffset:0}92%,100%{stroke-dashoffset:1}}
.s{animation-name:sweep;animation-timing-function:ease-in-out}@keyframes sweep{0%{transform:translateX(0);opacity:0}3%{opacity:1}14%{transform:translateX(1000px);opacity:0}100%{transform:translateX(1000px);opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.s{opacity:0}}`

async function svg(w, h, T, body, { sample = false, title = '' } = {}) {
  let inner = `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="14" fill="${T.card}" stroke="${T.border}"/>`
  if (title) inner += text(32, 46, title, { size: 20, fill: T.muted, cls: '' })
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
  body += text(gx, gy + rows * cell + 56 + roleLines.length * 36 + 8, cfg.location, { size: 20, fill: T.muted, delay: 3 })
  return svg(1280, 420, T, body)
}

async function about(T) {
  const items = cfg.about, top = 104, gap = 58, h = top + items.length * gap + 10
  let body = `<path d="M56 ${top - 6} V ${top + (items.length - 1) * gap - 6}" stroke="${T.sq[3]}" stroke-width="3" fill="none" pathLength="1" stroke-dasharray="1" class="l" style="${d(0.2)}"/>`
  items.forEach((it, i) => {
    const y = top + i * gap, t = 0.3 + i * 0.6
    const hash = createHash('sha1').update(it.message).digest('hex').slice(0, 7)
    body += `<circle cx="56" cy="${y - 6}" r="8" fill="${T.sq[3]}" stroke="${T.card}" stroke-width="3" class="p" style="${d(t)}"/>`
    let x = 86
    body += text(x, y, hash, { size: 22, fill: T.sq[3], weight: 700, delay: t }); x += cw(22) * 8
    if (i === 0) { body += text(x, y, '(HEAD -> main)', { size: 22, fill: full(T), weight: 700, delay: t }); x += cw(22) * 15 }
    body += text(x, y, it.message, { size: 22, fill: T.text, delay: t + 0.1 })
    body += text(1248, y, it.when, { size: 20, fill: T.muted, anchor: 'end', delay: t + 0.2 })
  })
  return svg(1280, h, T, body, { title: '~ $ git log --graph --oneline' })
}

async function stack(T) {
  const rows = Math.ceil(cfg.stack.length / 8), h = 74 + rows * 152 + 14
  let body = ''
  cfg.stack.forEach((s, i) => {
    const x = 32 + (i % 8) * 152, y = 74 + Math.floor(i / 8) * 152
    body += `<g class="x" style="${d(0.2 + i * 0.12)}"><rect x="${x}" y="${y}" width="140" height="140" rx="10" fill="${T.sq[0]}" stroke="${T.border}"/>${icon(s.icon, x + 46, y + 28, 48, T.text)}`
    body += `<text x="${x + 70}" y="${y + 116}" font-size="19" font-weight="400" fill="${T.muted}" text-anchor="middle">${esc(s.name)}</text></g>`
  })
  return svg(1280, h, T, body, { title: '~ $ ls ~/stack' })
}

async function stats(T) {
  const s = gh.stats
  const items = [['contribs', gh.totalContributions ?? s.commits], ['commits', s.commits], ['repos', s.repos], ['followers', s.followers], ['PRs', s.prs]]
  let body = ''
  items.forEach(([label, v], i) => {
    const cx = 75 + i * 120, n = Math.min(13, Math.max(1, Math.round(Math.log2(v + 1) * 1.4))) // log scale so small numbers still show
    for (let j = 0; j < n; j++) {
      const lvl = j < n * 0.4 ? 4 : j < n * 0.75 ? 3 : 2
      body += `<rect x="${cx - 36}" y="${352 - (j + 1) * 18}" width="72" height="14" rx="3" fill="${T.sq[lvl]}" class="d" style="${d(0.3 + i * 0.25 + j * 0.07)}"/>`
    }
    body += text(cx, 352 - n * 18 - 14, v.toLocaleString('en-US'), { size: 28, weight: 700, fill: T.text, anchor: 'middle', delay: 0.5 + i * 0.25 + n * 0.07 })
    body += text(cx, 388, label, { size: 20, fill: T.muted, anchor: 'middle', delay: 0.3 + i * 0.25 })
  })
  return svg(630, 420, T, body, { sample: !REAL, title: '~ $ git shortlog --stats' })
}

async function languages(T) {
  const total = gh.languages.reduce((a, l) => a + l.size, 0) || 1
  const top = gh.languages.slice(0, 4).map((l) => ({ name: l.name.replace(' Notebook', ''), pct: (l.size / total) * 100 }))
  const rest = 100 - top.reduce((a, l) => a + l.pct, 0)
  if (rest > 0.5) top.push({ name: 'Other', pct: rest })
  const colors = [T.sq[4], T.sq[3], T.sq[2], T.sq[1], T.muted]
  // largest remainder, so the squares add up to exactly 100
  const counts = top.map((l) => Math.floor(l.pct)), left = 100 - counts.reduce((a, b) => a + b, 0)
  top.map((l, i) => [l.pct % 1, i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => counts[i]++)
  const cells = counts.flatMap((c, i) => Array(c).fill(colors[i]))
  let body = ''
  cells.forEach((c, i) => (body += sqr(32 + (i % 10) * 27, 84 + Math.floor(i / 10) * 27, 23, c, 0.2 + i * 0.03, 'p', 3)))
  top.forEach((l, i) => {
    const y = 112 + i * 54
    body += sqr(330, y - 19, 24, colors[i], 0.4 + i * 0.3, 'p', 3)
    body += text(368, y, l.name, { size: 22, fill: T.text, delay: 0.4 + i * 0.3 })
    body += text(600, y, `${counts[i]}%`, { size: 22, weight: 700, fill: T.text, anchor: 'end', delay: 0.4 + i * 0.3 })
  })
  return svg(630, 420, T, body, { sample: !REAL, title: '~ $ languages --by-size' })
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

async function streak(T) {
  const cal = gh.calendar.slice(-371), max = Math.max(1, ...cal.map((c) => c.count))
  const firstDow = new Date(cal[0].date + 'T00:00:00Z').getUTCDay()
  const pos = (i) => [Math.floor((i + firstDow) / 7), (i + firstDow) % 7]
  const { best, cur, curStart, curEnd } = streaks(cal)
  let body = ''
  cal.forEach((c, i) => {
    const [wx, wy] = pos(i), lvl = c.count === 0 ? 0 : Math.min(4, Math.ceil((c.count / max) * 4))
    body += sqr(32 + wx * 15, 84 + wy * 15, 12, T.sq[Math.min(lvl, 3)], 0.1 + wx * 0.03, 'p', 2)
  })
  // the longest streak lights up one day at a time
  const step = best.len ? Math.min(0.12, 4 / best.len) : 0
  for (let k = 0; k < best.len; k++) {
    const [wx, wy] = pos(best.start + k)
    body += sqr(32 + wx * 15 - 1, 84 + wy * 15 - 1, 14, full(T), 2 + k * step, 'p', 2.5)
  }
  const days = (n) => `${n} day${n === 1 ? '' : 's'}`
  const range = (a, b) => (a <= b && cal[a] ? `${fmtDate(cal[a].date)} - ${fmtDate(cal[b].date)}` : 'none yet')
  const total = gh.totalContributions ?? cal.reduce((a, c) => a + c.count, 0)
  const col = [[total.toLocaleString('en-US'), 'contributions', 'in the last year'], [days(cur), 'current streak', range(curStart, curEnd)], [days(best.len), 'longest streak', range(best.start, best.end)]]
  col.forEach(([big, label, sub], i) => {
    const x = 866 + (i % 2) * 200, y = i < 2 ? 110 : 200
    body += text(x, y, big, { size: 34, weight: 700, fill: i === 2 ? full(T) : T.text, delay: 0.5 + i * 0.3 })
    body += text(x, y + 28, label, { size: 18, fill: T.text, delay: 0.6 + i * 0.3 })
    body += text(x, y + 50, sub, { size: 16, fill: T.muted, delay: 0.6 + i * 0.3 })
  })
  return svg(1280, 290, T, body, { sample: !REAL, title: '~ $ git log --since="1 year ago"' })
}

async function projectsHead(T) {
  let body = text(32, 64, '~ $ ls ~/projects', { size: 28, weight: 700, fill: T.text, delay: 0.2 })
  for (let i = 0; i < 4; i++) body += sqr(1150 + i * 26, 44, 20, T.sq[1 + i], 0.3 + i * 0.15, 'p', 3)
  return svg(1280, 100, T, body)
}

const LANG_COLORS = { Python: '#3572A5', JavaScript: '#F1E05A', TypeScript: '#3178C6', HTML: '#E34C26', CSS: '#663399', 'C++': '#F34B7D', 'Jupyter Notebook': '#DA5B0B' }
async function project(T, p) {
  let body = ''
  for (let i = 0; i < 5; i++) body += sqr(32 + i * 18, 30, 14, T.sq[4 - (i % 4)], 0.2 + i * 0.1, 'p', 2)
  body += text(32, 86, p.name, { size: 28, weight: 700, fill: T.text, delay: 0.4 })
  wrap(p.description, Math.floor(570 / cw(19))).slice(0, 2).forEach((l, i) => (body += text(32, 122 + i * 26, l, { size: 19, fill: T.muted, delay: 0.6 + i * 0.1 })))
  body += `<circle cx="40" cy="172" r="7" fill="${LANG_COLORS[p.language] ?? full(T)}" class="p" style="${d(0.9)}"/>` + text(54, 178, p.language, { size: 17, fill: T.text, delay: 0.9 })
  let x = 54 + cw(17) * p.language.length + 24
  p.tags.forEach((t, i) => {
    const w = cw(15) * t.length + 20
    body += `<rect x="${x}" y="158" width="${w}" height="26" rx="4" fill="${T.sq[0]}" stroke="${T.border}" class="f" style="${d(1 + i * 0.15)}"/>` + text(x + w / 2, 177, t, { size: 15, fill: T.muted, anchor: 'middle', delay: 1 + i * 0.15 })
    x += w + 10
  })
  return svg(630, 210, T, body)
}

async function linkButton(T, l, i) {
  const w = cw(22) * l.label.length + 30 + 36, x = (300 - w) / 2
  const body = `<g class="p" style="${d(0.2 + i * 0.2)}">${icon(l.icon, x, 31, 30, T.text)}</g>` + text(x + 46, 54, l.label, { size: 22, weight: 700, fill: T.text, delay: 0.3 + i * 0.2 })
  return svg(300, 90, T, body)
}

async function footer(T) {
  let body = text(32, 58, '~ $ git push origin main', { size: 26, weight: 700, fill: T.text, delay: 0.2 })
  for (let i = 0; i < 40; i++) body += sqr(32 + i * 30.4, 86, 24, mix(T.sq[2], full(T), i / 39), 0.8 + i * 0.06, 'p', 3)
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
mkdirSync(out, { recursive: true })
const face = await facePixels()
const files = []
for (const theme of ['light', 'dark']) {
  const T = THEMES[theme]
  const cards = {
    header: await header(T, theme, face), about: await about(T), stack: await stack(T), stats: await stats(T),
    languages: await languages(T), streak: await streak(T), projects: await projectsHead(T), footer: await footer(T),
  }
  for (const [i, p] of cfg.projects.entries()) cards[`project-${i + 1}`] = await project(T, p)
  for (const [i, l] of cfg.links.entries()) cards[`link-${i + 1}`] = await linkButton(T, l, i)
  for (const [name, s] of Object.entries(cards)) {
    writeFileSync(join(out, `${name}-${theme}.svg`), s)
    files.push(`${name}-${theme}.svg`)
  }
}

/* ---------- README ---------- */
function layout(img) {
  const pair = (a, b) => `<p align="center">\n  ${a}\n  ${b}\n</p>`
  const one = (x) => `<p align="center">\n  ${x}\n</p>`
  const link = (url, x) => `<a href="${esc(url)}">${x}</a>`
  return [
    one(img('header', `${cfg.name}: ${cfg.role}, ${cfg.location}`, '100%')),
    one(img('about', cfg.about.map((a) => a.message).join('. '), '100%')),
    one(img('stack', `Stack: ${cfg.stack.map((s) => s.name).join(', ')}`, '100%')),
    pair(img('stats', 'GitHub stats: commits, pull requests, issues, stars and repos', '49%'), img('languages', 'Languages I write the most', '49%')),
    one(img('streak', 'Contributions in the last year and my longest streak', '100%')),
    one(img('projects', 'Projects', '100%')),
    pair(...cfg.projects.slice(0, 2).map((p, i) => link(p.url, img(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%')))),
    pair(...cfg.projects.slice(2, 4).map((p, i) => link(p.url, img(`project-${i + 3}`, `${p.name}: ${p.description}`, '49%')))),
    one(cfg.links.map((l, i) => link(l.url, img(`link-${i + 1}`, l.label, '23%'))).join('\n  ')),
    one(img('footer', 'git push origin main: Everything up-to-date', '100%')),
  ].join('\n\n')
}
const picture = (name, alt, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`
writeFileSync(join(root, 'README.md'), layout(picture) + '\n')

// local preview (not committed): both themes side by side at GitHub's README width
const plain = (theme) => (name, alt, width) => `<img src="cards/${name}-${theme}.svg" width="${width}" alt="${esc(alt)}">`
const col = (theme, bg) => `<section style="background:${bg};padding:24px"><h2 style="color:${theme === 'dark' ? '#e6edf3' : '#1f2328'};font:600 16px system-ui">${theme}</h2><div style="width:838px">${layout(plain(theme))}</div></section>`
writeFileSync(join(dir, 'preview.html'), `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Profile preview</title><style>body{margin:0;display:flex;gap:0;flex-wrap:wrap}p{margin:0 0 8px}</style></head><body>${col('light', '#ffffff')}${col('dark', '#0d1117')}</body></html>`)
console.log(`Rendered ${files.length} cards (${REAL ? 'real' : 'sample'} data), README.md and profile/preview.html`)
