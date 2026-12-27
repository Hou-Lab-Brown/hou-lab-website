// Builds the website from the files in content/ into dist/. Run: npm run build
import fs from 'node:fs'
import path from 'node:path'
import { load, JSON_SCHEMA } from 'js-yaml'
import markdown from 'markdown-it'
import sharp from 'sharp'

const md = markdown({ html: true, linkify: true })
const warnings = []
const warn = (m) => warnings.includes(m) || warnings.push(m)
const read = (f) => load(fs.readFileSync(f, 'utf8'), { schema: JSON_SCHEMA, filename: f }) // JSON_SCHEMA keeps dates as text
const one = (f) => read(`content/${f}.yml`) ?? {}
const list = (v) => (Array.isArray(v) ? v.filter((x) => x != null && x !== '') : [])
const folder = (d) => (fs.existsSync(`content/${d}`) ? fs.readdirSync(`content/${d}`) : []).filter((f) => /\.ya?ml$/.test(f)).sort()
  .map((f) => ({ id: f.replace(/\.ya?ml$/, ''), ...read(`content/${d}/${f}`) }))

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const block = (s, c = '') => (String(s ?? '').trim() ? `<div class="md ${c}">${md.render(String(s))}</div>` : '')
const inline = (s) => md.renderInline(String(s ?? '').trim())
const lines = (a) => list(a).map(esc).join('<br>')
const url = (u) => (!u || !String(u).trim() ? '' : /^(https?:|mailto:|\/|#)/i.test(u.trim()) ? u.trim() : `https://${u.trim()}`)
const link = (u, t) => (url(u) ? `<a href="${esc(url(u))}">${t}</a>` : t)
const newest = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || a.id.localeCompare(b.id)
const month = (d) => {
  const [y, m] = String(d ?? '').split('-')
  const name = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]
  return name ? `${name} ${y}` : esc(d)
}

// ---------- content ----------
const site = one('site'), pi = one('pi')
const collaborators = list(one('collaborators').collaborators), team = list(one('team').members)
const news = folder('news').sort(newest), pubs = folder('publications').sort(newest)
const areas = folder('research').sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.id.localeCompare(b.id))
const mail = `mailto:${esc(site.contact_email)}`

// ---------- images: shrink big photos, fix rotation, drop location data ----------
fs.rmSync('dist', { recursive: true, force: true })
fs.mkdirSync('dist/images', { recursive: true })
const sizes = {}
for (const f of fs.readdirSync('content/images', { recursive: true })) {
  const src = path.join('content/images', f), out = path.join('dist/images', f)
  if (f.split(path.sep).pop().startsWith('.') || fs.statSync(src).isDirectory()) continue
  fs.mkdirSync(path.dirname(out), { recursive: true })
  try {
    if (/\.(jpe?g|png|webp)$/i.test(f)) {
      const i = await sharp(src).rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90, force: false }).toFile(out)
      sizes[`/images/${f}`] = `width="${i.width}" height="${i.height}"`
    } else { fs.copyFileSync(src, out); sizes[`/images/${f}`] = '' }
  } catch (e) { warn(`Could not read the picture content/images/${f} (${e.message})`) }
}
const img = (src, alt, root, o = {}) => {
  if (!src) return ''
  const key = decodeURI(src)
  if (!(key in sizes)) { warn(`Picture not found: ${src}`); return '' }
  return `<img src="${root}${esc(encodeURI(key.slice(1)))}" alt="${esc(alt)}" ${sizes[key]}${o.cls ? ` class="${o.cls}"` : ''}${o.style ? ` style="${o.style}"` : ''}${o.now ? '' : ' loading="lazy"'}>`
}

// ---------- shared pieces ----------
const width = (f) => ({ narrow: 0.9, wide: 1.5, extra: 2.2 })[f.width] ?? 1
const figure = (f, h, photos, root) => {
  const pic = img(f.image, f.alt || f.caption, root, { style: `height:${h}px` })
  if (!pic) return ''
  const w = width(f)
  return `<figure${photos ? '' : ` style="flex:${w} 1 ${Math.round(150 * w + 30)}px"`}>${pic}${f.caption ? `<figcaption>${inline(f.caption)}</figcaption>` : ''}</figure>`
}
const figures = (fs_, h, style, root) => {
  const all = list(fs_).map((f) => figure(f, Number(h) || 180, style === 'photos', root)).filter(Boolean)
  return all.length ? `<div class="figs ${style === 'photos' ? 'photos' : ''} ${style === 'photos' && all.length === 1 ? 'one' : ''}">${all.join('')}</div>` : ''
}
const menu = (items) => items.map(([t, u, on]) => `<a href="${u}"${on ? ' class="on"' : ''}>${t}</a>`).join('')
const foot = () => `<section class="black"><div class="in split"><h2>${esc(site.join_title)}</h2><div>${block(site.join_text)}
<div class="aff"><h3>Affiliations</h3>${lines(site.affiliations)}</div></div></div></section>`

const page = (file, title, root, items, sub, body) => {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${esc(site.subtitle)}">
${site.hide_from_search ? '<meta name="robots" content="noindex">\n' : ''}<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32'/%3E%3Ccircle cx='16' cy='16' r='8' fill='none' stroke='%23F58A42' stroke-width='4'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@112,600&family=Libre+Franklin:ital,wght@0,400;0,600;1,400&display=swap">
<link rel="stylesheet" href="${root}style.css">
</head>
<body>
<div class="wrap"><div class="bar black"><div class="in"><a class="brand" href="${root || './'}">Hou Lab</a><nav aria-label="Main">${menu(items)}</nav></div></div>${sub ? `<div class="bar blue"><nav class="in sub" aria-label="Research categories">${menu(sub)}</nav></div>` : ''}</div>
${body}
${foot()}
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
`
  fs.mkdirSync(path.dirname(`dist/${file}`), { recursive: true })
  fs.writeFileSync(`dist/${file}`, html)
}
const top = (here) => [['Home', '../'], ['Research', '../research/', here === 'Research'], ['People', '../people/', here === 'People'], ['Contact', mail]]
const band = (t) => `<header class="black band"><div><div class="in"><h1>${t}</h1><img src="../design/header-brains.png" alt=""></div></div></header>`

// ---------- home ----------
const newsItem = (n) => {
  const size = { small: 'small-photo', medium: 'medium' }[n.photo_size] ?? ''
  return `<li class="item"><time datetime="${esc(String(n.date ?? '').slice(0, 7))}">${month(n.date)}</time><div>${block(n.body)}${block(n.details, 'small')}${img(n.photo, n.photo_alt || n.title, '', { cls: size })}</div></li>`
}
page('index.html', 'Hou Lab', '', [['About', '#about'], ['Research', '#research'], ['News', '#news'], ['People', 'people/'], ['Contact', mail]], null, `
<header id="top" class="black hero"><div><div class="in"><h1>Hou Lab</h1><p>${esc(site.subtitle)}</p></div></div>
<picture><source media="(max-width:620px)" srcset="design/hero-phone.png"><source media="(max-width:1080px)" srcset="design/hero-tablet.png"><img class="art" src="design/hero-wide.png" alt="Line drawing of MRI brain slices with a tumor, above the human chromosomes with common glioblastoma genes labeled"></picture></header>
<section id="about" class="light about"><div class="in split top">${img(pi.photo, pi.name, '', { now: true })}<div><h2>About</h2>${block(site.about)}
<div class="cards"><div class="lead"><div class="role">Principal Investigator</div><h3>${link(pi.profile, esc(pi.name))}</h3>${lines(pi.home_titles)}<br><a href="${mail}">${esc(site.contact_email)}</a><br>${[pi.cv && link(pi.cv, 'CV'), pi.scholar && link(pi.scholar, 'Google Scholar')].filter(Boolean).join(', ')}</div>
${collaborators.filter((c) => c.on_home).map((c) => `<div><div class="role">${esc(c.role)}</div><h3>${link(c.link, esc(c.name))}</h3></div>`).join('')}</div></div></div></section>
<section id="research" class="blue"><div class="in"><h2>Research</h2><div class="panels">
${areas.map((a) => `<article><h3>${esc(a.title)}</h3>${block(a.home?.summary)}${figures(a.home?.figures, a.home?.height, a.home?.style, '')}<a class="go" href="research/#${esc(a.id)}" aria-label="Learn more: ${esc(a.title)}">Learn more</a></article>`).join('\n')}
</div></div></section>
<section id="news" class="white"><div class="in split"><h2>Lab News</h2><div><ul class="news">${news.map(newsItem).join('\n')}</ul></div></div></section>`)

// ---------- research ----------
const colors = ['light', 'white', 'blue']
const citation = (p) => `<p>${link(p.link, inline(p.citation))}</p>`
const groupsOf = (s) => {
  if (s.style === 'photos') return list(s.groups).map((g) => figures(g.figures, s.height, 'photos', '../')).join('')
  const g = list(s.groups).map((x) => [x, figures(x.figures, s.height, 'figures', '../')]).filter((x) => x[1])
  return g.length ? `<div class="sheet">${g.map(([x, html]) => {
    const w = list(x.figures).reduce((t, f) => t + width(f), 0)
    return `<div style="flex:${w} 1 ${Math.round(190 * w)}px">${x.label ? `<h4>${esc(x.label)}</h4>` : ''}${html}</div>`
  }).join('')}</div>` : ''
}
const known = new Set(areas.map((a) => a.id))
const loose = pubs.filter((p) => !known.has(p.area))
loose.forEach((p) => warn(`"${p.title}" has no research area, so it is listed under Other publications`))
page('research/index.html', 'Research | Hou Lab', '../', top('Research'), areas.map((a) => [esc(a.menu_label || a.title), `#${esc(a.id)}`]), band('Research') + areas.map((a, i) => {
  const mine = pubs.filter((p) => p.area === a.id), on = list(a.ongoing).filter((o) => o.title), secs = list(a.sections)
  const color = colors[i % 3]
  return `
<section id="${esc(a.id)}" class="area ${color} ${secs.length > 1 ? 'many' : ''}"><div class="in"><h2>${esc(a.title)}</h2>
${secs.map((s) => `<div class="block">${block(s.text)}${groupsOf(s)}</div>`).join('\n')}
${on.length || mine.length ? `<div class="end">${on.length ? `<div><h3>Ongoing</h3><ul>${on.map((o) => `<li>${inline(o.title)}${o.note ? `<span class="note">${inline(o.note)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}${mine.length ? `<div class="pubs"><h3>Publications and presentations</h3>${mine.map(citation).join('')}</div>` : ''}</div>` : ''}
</div></section>`
}).join('') + (loose.length ? `<section class="area white"><div class="in"><h2>Other publications</h2><div class="pubs">${loose.map(citation).join('')}</div></div></section>` : ''))

// ---------- people ----------
const focus = { top: '50% 0%', upper: '50% 40%', middle: '50% 50%', lower: '50% 75%' }
const initials = (n) => String(n ?? '').replace(/\(.*?\)|[’'`]\d+/g, '').trim().split(/\s+/).map((w) => w[0]).filter((c, i, a) => i === 0 || i === a.length - 1).join('')
const person = (p) => `<div>${img(p.photo, p.name, '../', { style: `object-position:${focus[p.photo_focus] ?? focus.middle}` }) || `<div class="none" aria-hidden="true">${esc(initials(p.name))}</div>`}<h3>${esc(p.name)}</h3><div>${esc(p.details).trim().replace(/\n+/g, '<br>')}</div></div>`
const piLinks = [[mail, 'Email'], [pi.cv, 'CV'], [pi.scholar, 'Google Scholar'], [pi.profile, 'Faculty profile']].filter(([u]) => u).map(([u, t]) => link(u, t)).join(', ')
page('people/index.html', 'People | Hou Lab', '../', top('People'), null, `${band('People')}
<section class="blue pi"><div class="in split top">${img(pi.photo, pi.name, '../', { now: true })}<div><div class="role">Principal Investigator</div><h2>${esc(pi.name)}${pi.pronouns ? ` (${esc(pi.pronouns)})` : ''}</h2><div class="titles">${lines(pi.titles)}<br>${piLinks}</div>${block(pi.bio)}</div></div></section>
${collaborators.length ? `<section class="white"><div class="in split"><h2>Collaborators</h2><div>${collaborators.map((c) => `${link(c.link, esc(c.name))}${c.role ? ` (${esc(c.role)})` : ''}`).join('<br>')}</div></div></section>` : ''}
${team.length ? `<section class="light"><div class="in split"><h2>Students and team</h2><div><div class="people">${team.map(person).join('\n')}</div></div></div></section>` : ''}`)

fs.copyFileSync('design/style.css', 'dist/style.css')
fs.mkdirSync('dist/design')
for (const f of fs.readdirSync('design').filter((f) => f.endsWith('.png'))) fs.copyFileSync(`design/${f}`, `dist/design/${f}`)
warnings.forEach((w) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${w}` : `Warning: ${w}`))
console.log(`Built 3 pages: ${news.length} news items, ${pubs.length} publications, ${areas.length} research areas, ${team.length} team members.`)
