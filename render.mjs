// Turns the content into page HTML. Used by build.mjs (the live site) and by edit/edit.js (the editor),
// so the editor always shows what the site will look like.
// ctx: { md, img(src, alt, options), warn(message), edit }. With edit on, elements carry marks the editor uses.

export const COLLECTIONS = ['news', 'publications', 'research']
export const SLOTS = { home: ['top', 'about', 'research', 'news'], people: ['top', 'pi', 'collaborators', 'team'] }
export const slug = (s) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
export const setupMarkdown = (md) => { md.linkify.set({ fuzzyLink: false }); return md }

const list = (v) => (Array.isArray(v) ? v.filter((x) => x != null && x !== '') : [])
const newest = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || a.id.localeCompare(b.id)

// files: { 'content/site.yml': {...}, 'content/news/x.yml': {...}, ... }
export function collect(files) {
  const one = (n) => files[`content/${n}.yml`] ?? {}
  const folder = (d) => Object.keys(files).filter((p) => p.startsWith(`content/${d}/`) && files[p]).sort()
    .map((p) => ({ ...files[p], id: p.split('/').pop().replace(/\.ya?ml$/, ''), file: p }))
  return {
    site: one('site'), pi: one('pi'),
    collaborators: one('collaborators').collaborators ?? [], team: one('team').members ?? [], sections: one('sections').sections ?? [],
    news: folder('news').sort(newest), pubs: folder('publications').sort(newest),
    areas: folder('research').sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.id.localeCompare(b.id)),
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const url = (u) => (!u || !String(u).trim() ? '' : /^(https?:|mailto:|\/|#)/i.test(String(u).trim()) ? String(u).trim() : `https://${String(u).trim()}`)
const link = (u, t) => (url(u) ? `<a href="${esc(url(u))}">${t}</a>` : t)
const month = (d) => {
  const [y, m] = String(d ?? '').split('-')
  const name = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]
  return name ? `${name} ${y}` : esc(d)
}
const relWidth = (f) => ({ narrow: 0.9, wide: 1.5, extra: 2.2 })[f?.width] ?? 1
const initials = (n) => String(n ?? '').replace(/\(.*?\)|[’'`]\d+/g, '').trim().split(/\s+/).map((w) => w[0]).filter((c, i, a) => i === 0 || i === a.length - 1).join('')
const focus = { top: '50% 0%', upper: '50% 40%', middle: '50% 50%', lower: '50% 75%' }

export function renderPage(page, data, ctx) {
  const { md, img, edit, warn = () => {} } = ctx
  const { site, pi, collaborators, team, sections, news, pubs, areas } = data
  const S = 'content/site.yml', P = 'content/pi.yml', T = 'content/team.yml', C = 'content/collaborators.yml', X = 'content/sections.yml'
  const root = page === 'home' ? '' : '../'

  // editing marks (empty on the live site)
  const mark = (f, p, kind, hint) => (edit ? ` data-edit="${esc(f)}|${p}|${kind}" data-hint="${esc(hint)}"` : '')
  const item = (type, f, p = '') => (edit ? ` data-item="${type}|${esc(f)}|${p}"` : '')
  const add = (label, type, f, p = '') => (edit ? `<button type="button" class="ed-add" data-add="${type}|${esc(f)}|${p}">+ ${label}</button>` : '')

  const has = (s) => String(s ?? '').trim() !== ''
  const text = (s, f, p, hint, tag = 'span', cls = '') => (edit || has(s) ? `<${tag}${cls ? ` class="${cls}"` : ''}${mark(f, p, 'text', hint)}>${esc(s)}</${tag}>` : '')
  const block = (s, cls, f, p, hint) => (edit || has(s) ? `<div class="md ${cls}"${mark(f, p, 'rich', hint)}>${has(s) ? md.render(String(s)).trim() : ''}</div>` : '')
  const inline = (s, f, p, hint, tag = 'span', cls = '') => (edit || has(s) ? `<${tag}${cls ? ` class="${cls}"` : ''}${mark(f, p, 'inline', hint)}>${md.renderInline(String(s ?? '').trim())}</${tag}>` : '')
  const lines = (a, f, p, hint) => (edit || list(a).length ? `<span${mark(f, p, 'list', hint)}>${list(a).map(esc).join('<br>')}</span>` : '')
  const picture = (src, alt, f, p, o = {}) => {
    const mk = edit ? `data-pic="${esc(f)}|${p}"` : ''
    const html = src ? img(src, alt, { ...o, root, mark: mk }) : ''
    return html || (edit && !o.quiet ? `<div class="ed-pic" ${mk}>${src ? 'Picture not found. Click to choose another.' : 'Click to add a picture'}</div>` : '')
  }

  // ---------- figures ----------
  const figure = (f, h, photos, file, p) => {
    const pic = picture(f.image, f.alt || f.caption, file, `${p}.image`, { style: `height:${h}px` })
    if (!pic) return ''
    const w = relWidth(f)
    return `<figure${item('figure', file, p)}${photos ? '' : ` style="flex:${w} 1 ${Math.round(150 * w + 30)}px"`}>${pic}${inline(f.caption, file, `${p}.caption`, 'Caption', 'figcaption')}</figure>`
  }
  const figures = (arr, height, style, file, p) => {
    const photos = style === 'photos'
    const all = (arr ?? []).map((f, i) => (f ? figure(f, Number(height) || 180, photos, file, `${p}.${i}`) : '')).filter(Boolean)
    return (all.length ? `<div class="figs${photos ? ' photos' : ''}${photos && all.length === 1 ? ' one' : ''}">${all.join('')}</div>` : '') + add('Picture', 'figure', file, p)
  }
  const groupsOf = (s, file, p) => {
    const gs = s.groups ?? []
    if (s.style === 'photos') return gs.map((g, i) => `<div${item('group', file, `${p}.groups.${i}`)}>${figures(g?.figures, s.height, 'photos', file, `${p}.groups.${i}.figures`)}</div>`).join('') + add('Picture group', 'group', file, `${p}.groups`)
    const made = gs.map((g, i) => [g, figures(g?.figures, s.height, 'figures', file, `${p}.groups.${i}.figures`), i]).filter((x) => x[1])
    return (made.length ? `<div class="sheet">${made.map(([g, html, i]) => {
      const w = list(g.figures).reduce((t, f) => t + relWidth(f), 0) || 1
      return `<div${item('group', file, `${p}.groups.${i}`)} style="flex:${w} 1 ${Math.round(190 * w)}px">${text(g.label, file, `${p}.groups.${i}.label`, 'Heading (optional)', 'h4')}${html}</div>`
    }).join('')}</div>` : '') + add('Picture group', 'group', file, `${p}.groups`)
  }

  // ---------- sections people add themselves ----------
  const extra = (after) => {
    const mine = sections.map((s, i) => [s, i]).filter(([s]) => s && s.page === page && s.after === after)
    return add('Section', 'section', X, `${page}.${after}.start`) + mine.map(([s, i]) => {
      const p = `sections.${i}`, bg = ['light', 'white', 'blue', 'black'].includes(s.background) ? s.background : 'white'
      const blocks = (s.blocks ?? []).map((b, j) => {
        const q = `${p}.blocks.${j}`
        if (b?.type !== 'pictures') return `<div class="part"${item('text', X, q)}>${block(b?.text, '', X, `${q}.text`, 'Write something here')}</div>`
        const f = figures(b.figures, b.height, b.style, X, `${q}.figures`)
        return f ? `<div class="part"${item('pictures', X, q)}>${b.style === 'photos' ? f : `<div class="sheet"><div>${f}</div></div>`}</div>` : ''
      }).join('')
      return `<section id="${esc(slug(s.title) || `section-${i + 1}`)}" class="extra ${bg}"${item('section', X, p)}><div class="in split">${text(s.title, X, `${p}.title`, 'Section title', 'h2')}<div>${blocks}${add('Text', 'text', X, `${p}.blocks`)}${add('Pictures', 'pictures', X, `${p}.blocks`)}</div></div></section>` + add('Section', 'section', X, `${page}.${after}.${i}`)
    }).join('')
  }

  const mail = `mailto:${esc(site.contact_email)}`
  const foot = `<section class="black"${item('site', S)}><div class="in split">${text(site.join_title, S, 'join_title', 'Heading', 'h2')}<div>${block(site.join_text, '', S, 'join_text', 'Text for students')}
<div class="aff"><h3>Affiliations</h3>${lines(site.affiliations, S, 'affiliations', 'One affiliation per line')}</div></div></div></section>`
  const top = (here) => [['Home', '../'], ['Research', '../research/', here === 'Research'], ['People', '../people/', here === 'People'], ['Contact', mail]]
  const band = (t) => `<header class="black band"><div><div class="in"><h1>${t}</h1><img src="../design/header-brains.png" alt=""></div></div></header>`

  if (page === 'home') {
    const inMenu = (after) => sections.filter((s) => s?.page === 'home' && s.after === after && s.in_menu && has(s.title)).map((s) => [esc(s.title), `#${slug(s.title)}`])
    const newsItem = (n) => {
      const size = { small: 'small-photo', medium: 'medium' }[n.photo_size] ?? ''
      return `<li class="item"${item('news', n.file)}><time datetime="${esc(String(n.date ?? '').slice(0, 7))}">${month(n.date)}</time><div>${block(n.body, '', n.file, 'body', 'Write the news here')}${block(n.details, 'small', n.file, 'details', 'Small print (optional)')}${picture(n.photo, n.photo_alt || n.title, n.file, 'photo', { cls: size, quiet: true })}</div></li>`
    }
    return {
      title: 'Hou Lab', root,
      menu: [...inMenu('top'), ['About', '#about'], ...inMenu('about'), ['Research', '#research'], ...inMenu('research'), ['News', '#news'], ...inMenu('news'), ['People', 'people/'], ['Contact', mail]],
      body: `
<header id="top" class="black hero"${item('site', S)}><div><div class="in"><h1>Hou Lab</h1>${text(site.subtitle, S, 'subtitle', 'Subtitle', 'p')}</div></div>
<picture><source media="(max-width:620px)" srcset="design/hero-phone.png"><source media="(max-width:1080px)" srcset="design/hero-tablet.png"><img class="art" src="design/hero-wide.png" alt="Line drawing of MRI brain slices with a tumor, above the human chromosomes with common glioblastoma genes labeled"></picture></header>
${extra('top')}
<section id="about" class="light about"><div class="in split top">${picture(pi.photo, pi.name, P, 'photo', { now: true })}<div><h2>About</h2>${block(site.about, '', S, 'about', 'About the lab')}
<div class="cards"><div class="lead"${item('pi', P)}><div class="role">Principal Investigator</div><h3>${link(pi.profile, text(pi.name, P, 'name', 'Name'))}</h3>${lines(pi.home_titles, P, 'home_titles', 'One title per line')}<br><a href="${mail}">${esc(site.contact_email)}</a><br>${[pi.cv && link(pi.cv, 'CV'), pi.scholar && link(pi.scholar, 'Google Scholar')].filter(Boolean).join(', ')}</div>
${collaborators.map((c, i) => (c?.on_home ? `<div${item('collaborator', C, `collaborators.${i}`)}>${text(c.role, C, `collaborators.${i}.role`, 'Role', 'div', 'role')}<h3>${link(c.link, text(c.name, C, `collaborators.${i}.name`, 'Name'))}</h3></div>` : '')).join('')}</div></div></div></section>
${extra('about')}
<section id="research" class="blue"><div class="in"><h2>Research</h2><div class="panels">
${areas.map((a) => `<article${item('area', a.file)}>${text(a.title, a.file, 'title', 'Title', 'h3')}${block(a.home?.summary, '', a.file, 'home.summary', 'Short description')}${figures(a.home?.figures, a.home?.height, a.home?.style, a.file, 'home.figures')}<a class="go" href="research/#${esc(a.id)}" aria-label="Learn more: ${esc(a.title)}">Learn more</a></article>`).join('\n')}
${add('Research area', 'area', '')}</div></div></section>
${extra('research')}
<section id="news" class="white"><div class="in split"><h2>Lab News</h2><div>${add('News', 'news', '')}<ul class="news">${news.map(newsItem).join('\n')}</ul></div></div></section>
${extra('news')}
${foot}`,
    }
  }

  if (page === 'research') {
    const known = new Set(areas.map((a) => a.id))
    const loose = pubs.filter((p) => !known.has(p.area))
    loose.forEach((p) => warn(`"${p.title}" has no research area, so it is listed under Other publications`))
    const citation = (p) => `<p${item('publication', p.file)}>${link(p.link, inline(p.citation, p.file, 'citation', 'Citation'))}</p>`
    return {
      title: 'Research | Hou Lab', root, menu: top('Research'),
      sub: areas.map((a) => [esc(a.menu_label || a.title), `#${esc(a.id)}`]),
      body: band('Research') + areas.map((a, i) => {
        const f = a.file, mine = pubs.filter((p) => p.area === a.id), secs = a.sections ?? []
        const on = (a.ongoing ?? []).map((o, j) => [o, j]).filter(([o]) => o && (edit || has(o.title)))
        return `
<section id="${esc(a.id)}" class="area ${['light', 'white', 'blue'][i % 3]} ${secs.length > 1 ? 'many' : ''}"${item('area', f)}><div class="in">${text(a.title, f, 'title', 'Title', 'h2')}
${secs.map((s, j) => (s ? `<div class="block"${item('part', f, `sections.${j}`)}>${block(s.text, '', f, `sections.${j}.text`, 'Text (optional)')}${groupsOf(s, f, `sections.${j}`)}</div>` : '')).join('\n')}${add('Text and pictures', 'part', f, 'sections')}
${edit || on.length || mine.length ? `<div class="end">${edit || on.length ? `<div><h3>Ongoing</h3><ul>${on.map(([o, j]) => `<li${item('ongoing', f, `ongoing.${j}`)}>${inline(o.title, f, `ongoing.${j}.title`, 'Project')}${inline(o.note, f, `ongoing.${j}.note`, 'Funding or status (optional)', 'span', 'note')}</li>`).join('')}</ul>${add('Project', 'ongoing', f, 'ongoing')}</div>` : ''}${edit || mine.length ? `<div class="pubs"><h3>Publications and presentations</h3>${add('Publication', 'publication', '', a.id)}${mine.map(citation).join('')}</div>` : ''}</div>` : ''}
</div></section>`
      }).join('') + (edit ? `<div class="ed-row">${add('Research area', 'area', '')}</div>` : '') + (loose.length ? `<section class="area white"><div class="in"><h2>Other publications</h2><div class="pubs">${loose.map(citation).join('')}</div></div></section>` : '') + `\n${foot}`,
    }
  }

  const person = (m, i) => {
    const p = `members.${i}`
    return `<div${item('member', T, p)}>${picture(m.photo, m.name, T, `${p}.photo`, { style: `object-position:${focus[m.photo_focus] ?? focus.middle}`, quiet: true }) || `<div class="none" aria-hidden="true"${edit ? ` data-pic="${T}|${p}.photo"` : ''}>${esc(initials(m.name))}</div>`}${text(m.name, T, `${p}.name`, 'Name', 'h3')}<div class="about-person"${mark(T, `${p}.details`, 'lines', 'Program and goals, one per line')}>${esc(m.details).trim().replace(/\n+/g, '<br>')}</div></div>`
  }
  const piLinks = [[mail, 'Email'], [pi.cv, 'CV'], [pi.scholar, 'Google Scholar'], [pi.profile, 'Faculty profile']].filter(([u]) => u).map(([u, t]) => link(u, t)).join(', ')
  return {
    title: 'People | Hou Lab', root, menu: top('People'),
    body: `${band('People')}
${extra('top')}
<section class="blue pi"${item('pi', P)}><div class="in split top">${picture(pi.photo, pi.name, P, 'photo', { now: true })}<div><div class="role">Principal Investigator</div><h2>${text(pi.name, P, 'name', 'Name')}${pi.pronouns ? ` (${text(pi.pronouns, P, 'pronouns', 'Pronouns')})` : ''}</h2><div class="titles">${lines(pi.titles, P, 'titles', 'One title per line')}<br>${piLinks}</div>${block(pi.bio, '', P, 'bio', 'Biography')}</div></div></section>
${extra('pi')}
${edit || collaborators.length ? `<section class="white"><div class="in split"><h2>Collaborators</h2><div>${collaborators.map((c, i) => (c ? `<div${item('collaborator', C, `collaborators.${i}`)}>${link(c.link, text(c.name, C, `collaborators.${i}.name`, 'Name'))}${c.role || edit ? ` (${text(c.role, C, `collaborators.${i}.role`, 'Role')})` : ''}</div>` : '')).join('')}${add('Collaborator', 'collaborator', C, 'collaborators')}</div></div></section>` : ''}
${extra('collaborators')}
${edit || team.length ? `<section class="light"><div class="in split"><h2>Students and team</h2><div><div class="people">${team.map((m, i) => (m ? person(m, i) : '')).join('\n')}</div>${add('Person', 'member', T, 'members')}</div></div></section>` : ''}
${extra('team')}
${foot}`,
  }
}

const menu = (items) => items.map(([t, u, on]) => `<a href="${u}"${on ? ' class="on"' : ''}>${t}</a>`).join('')
export const topBar = (p) => `<div class="wrap"><div class="bar black"><div class="in"><a class="brand" href="${p.root || './'}">Hou Lab</a><nav aria-label="Main">${menu(p.menu)}</nav></div></div>${p.sub ? `<div class="bar blue"><nav class="in sub" aria-label="Research categories">${menu(p.sub)}</nav></div>` : ''}</div>`
export const FONTS = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@112,600&family=Libre+Franklin:ital,wght@0,400;0,600;1,400&display=swap'
export const attr = esc
