// Builds the website from the files in content/ into dist/. Run: npm run build
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { load, JSON_SCHEMA } from 'js-yaml'
import markdown from 'markdown-it'
import sharp from 'sharp'
import { renderPage, collect, topBar, setupMarkdown, attr, COLLECTIONS, FONTS } from './render.mjs'

const warnings = new Set()
const warn = (m) => warnings.add(m)
const md = setupMarkdown(markdown({ html: true, linkify: true }))

// ---------- content ----------
const paths = ['site', 'pi', 'team', 'collaborators', 'sections'].map((n) => `content/${n}.yml`).filter((f) => fs.existsSync(f))
for (const d of COLLECTIONS) if (fs.existsSync(`content/${d}`)) paths.push(...fs.readdirSync(`content/${d}`).filter((f) => /\.ya?ml$/.test(f)).map((f) => `content/${d}/${f}`))
const texts = Object.fromEntries(paths.map((f) => [f, fs.readFileSync(f, 'utf8')]))
const files = Object.fromEntries(paths.map((f) => [f, load(texts[f], { schema: JSON_SCHEMA, filename: f }) ?? {}])) // JSON_SCHEMA keeps dates as text
const data = collect(files)

// ---------- images: shrink big photos, fix rotation, drop location data ----------
fs.rmSync('dist', { recursive: true, force: true })
fs.mkdirSync('dist/images', { recursive: true })
const sizes = {}
for (const f of fs.readdirSync('content/images', { recursive: true })) {
  const src = path.join('content/images', f), out = path.join('dist/images', f)
  if (path.basename(f).startsWith('.') || fs.statSync(src).isDirectory()) continue
  fs.mkdirSync(path.dirname(out), { recursive: true })
  try {
    if (/\.(jpe?g|png|webp)$/i.test(f)) {
      const i = await sharp(src).rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90, force: false }).toFile(out)
      sizes[`/images/${f}`] = `width="${i.width}" height="${i.height}"`
    } else { fs.copyFileSync(src, out); sizes[`/images/${f}`] = '' }
  } catch (e) { warn(`Could not read the picture content/images/${f} (${e.message})`) }
}
const img = (src, alt, o) => {
  const key = decodeURI(src)
  if (!(key in sizes)) { warn(`Picture not found: ${src}`); return '' }
  return `<img src="${o.root}${attr(encodeURI(key.slice(1)))}" alt="${attr(alt)}" ${sizes[key]}${o.cls ? ` class="${o.cls}"` : ''}${o.style ? ` style="${o.style}"` : ''}${o.now ? '' : ' loading="lazy"'}>`
}

// ---------- pages ----------
for (const [name, file] of [['home', 'index.html'], ['research', 'research/index.html'], ['people', 'people/index.html']]) {
  const p = renderPage(name, data, { md, img, warn })
  fs.mkdirSync(path.dirname(`dist/${file}`), { recursive: true })
  fs.writeFileSync(`dist/${file}`, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${p.title}</title>
<meta name="description" content="${attr(data.site.subtitle)}">
${data.site.hide_from_search ? '<meta name="robots" content="noindex">\n' : ''}<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32'/%3E%3Ccircle cx='16' cy='16' r='8' fill='none' stroke='%23F58A42' stroke-width='4'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="${p.root}style.css">
</head>
<body>
${topBar(p)}
${p.body}
<script>
// underline the menu item for the section on screen
document.querySelectorAll('nav').forEach((n) => {
  const links = [...n.querySelectorAll('a[href^="#"]')]
  if (!links.length) return
  const mark = () => {
    let now
    links.forEach((a) => { const s = document.getElementById(decodeURIComponent(a.hash.slice(1))); if (s && s.getBoundingClientRect().top < 180) now = a })
    links.forEach((a) => a.classList.toggle('on', a === now))
  }
  addEventListener('scroll', mark, { passive: true }); mark()
})
</script>
</body>
</html>
`)
}
fs.copyFileSync('design/style.css', 'dist/style.css')
fs.mkdirSync('dist/design')
for (const f of fs.readdirSync('design').filter((f) => f.endsWith('.png'))) fs.copyFileSync(`design/${f}`, `dist/design/${f}`)

// ---------- editor ----------
fs.mkdirSync('dist/edit')
for (const f of fs.readdirSync('edit')) fs.copyFileSync(`edit/${f}`, `dist/edit/${f}`)
fs.copyFileSync('render.mjs', 'dist/edit/render.mjs')
fs.copyFileSync('node_modules/markdown-it/dist/browser/markdown-it.esm.min.mjs', 'dist/edit/markdown-it.mjs')
fs.copyFileSync('node_modules/js-yaml/dist/browser/js-yaml.esm.min.mjs', 'dist/edit/js-yaml.mjs')
let commit = process.env.GITHUB_SHA
try { commit ??= execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { commit = '' }
fs.writeFileSync('dist/edit/content.json', JSON.stringify({ repo: process.env.GITHUB_REPOSITORY ?? 'Hou-Lab-Brown/hou-lab-website', texts, images: Object.keys(sizes) }))
fs.writeFileSync('dist/version.json', JSON.stringify({ commit }))

warnings.forEach((w) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${w}` : `Warning: ${w}`))
console.log(`Built 3 pages: ${data.news.length} news items, ${data.pubs.length} publications, ${data.areas.length} research areas, ${data.team.length} team members.`)
