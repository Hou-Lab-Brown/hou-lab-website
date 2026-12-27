import markdown from './markdown-it.mjs'
import { load, dump, JSON_SCHEMA } from './js-yaml.mjs'
import { renderPage, collect, topBar, setupMarkdown, attr, slug, SLOTS, FONTS } from './render.mjs'
import { toMarkdown, toInline } from './text.js'
import { client, Problem } from './github.js'

const $ = (id) => document.getElementById(id)
const frame = $('site'), panel = $('panel'), dialog = $('dialog')
const md = setupMarkdown(markdown({ html: true, linkify: true }))
const parse = (t) => load(t, { schema: JSON_SCHEMA }) ?? {}
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const h = (html) => attr(html)
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10)

// ---------- state ----------
let repo = '', gh = null, page = 'home', view = 'edit', selected = null, doc = null
let base = {}, files = {}, library = [] // base: text as last loaded; files: working copy (null = deleted); library: pictures in the repository
let fresh = {}, urls = {} // pictures added here and not saved yet
let past = [], future = [], pending = null, saving = false

const changed = () => [...new Set([...Object.keys(base), ...Object.keys(files)])].filter((p) => !same(files[p], base[p] === undefined ? null : parse(base[p])))
const at = (f, p) => (p ? p.split('.').reduce((o, k) => o?.[k], files[f]) : files[f])
const put = (f, p, v) => {
  const keys = p.split('.'), last = keys.pop()
  let o = files[f]
  keys.forEach((k, i) => { o = o[k] ??= /^\d+$/.test(keys[i + 1] ?? last) ? [] : {} })
  o[last] = v
}
const split = (p) => { const i = p.lastIndexOf('.'); return [p.slice(0, i), Number(p.slice(i + 1))] }

// ---------- history, drafts and status ----------
const say = (t) => { $('status').textContent = t }
function remember() { past.push(JSON.stringify(files)); if (past.length > 200) past.shift(); future = []; pending = null }
function touched() {
  const n = changed().length
  $('undo').disabled = !past.length; $('redo').disabled = !future.length
  $('save').disabled = saving || !n
  if (!saving) say(n ? 'Unsaved changes' : '')
  clearTimeout(touched.t); touched.t = setTimeout(keepDraft, 600)
}
function step(from, to) {
  if (!from.length) return
  to.push(JSON.stringify(files)); files = JSON.parse(from.pop()); pending = null
  draw(); touched()
}
const store = (mode, fn) => new Promise((ok) => {
  let r
  try { r = indexedDB.open('hou-lab-editor', 1) } catch { return ok() }
  r.onupgradeneeded = () => r.result.createObjectStore('draft')
  r.onerror = () => ok()
  r.onsuccess = () => { const q = fn(r.result.transaction('draft', mode).objectStore('draft')); q.onsuccess = () => { ok(q.result); r.result.close() }; q.onerror = () => ok() }
})
function keepDraft() {
  const ps = changed()
  return ps.length ? store('readwrite', (s) => s.put({ time: Date.now(), files: Object.fromEntries(ps.map((p) => [p, files[p] ?? null])), base: Object.fromEntries(ps.map((p) => [p, base[p] ?? null])), fresh }, 'd')) : store('readwrite', (s) => s.delete('d'))
}

// ---------- drawing the page ----------
const img = (src, alt, o) => {
  const key = decodeURI(src).replace(/^\/images\//, '')
  if (!urls[key] && !library.includes(key)) return ''
  return `<img src="${attr(urls[key] ?? `../images/${encodeURI(key)}`)}" data-key="${attr(key)}" alt="${attr(alt)}" ${o.mark}${o.cls ? ` class="${o.cls}"` : ''}${o.style ? ` style="${o.style}"` : ''}>`
}
const fixRoot = (html) => html.replace(/(src|srcset)="design\//g, '$1="../design/')
function draw(scrollTo) {
  const editing = view === 'edit'
  const p = renderPage(page, collect(files), { md, img, edit: editing })
  const y = doc.defaultView.scrollY
  doc.documentElement.className = editing ? 'editing' : ''
  doc.body.innerHTML = fixRoot(topBar(p) + p.body)
  if (editing) for (const el of doc.querySelectorAll('[data-edit]')) arm(el)
  document.querySelectorAll('#pages button').forEach((b) => b.classList.toggle('on', b.dataset.page === page))
  doc.defaultView.scrollTo(0, y)
  if (scrollTo) find(scrollTo)?.scrollIntoView({ block: 'center' })
  showSelected(); drawPanel(); format(null)
}
const find = (s) => s && [...doc.querySelectorAll('[data-item]')].find((e) => e.dataset.item === s)
function showSelected() {
  doc.querySelectorAll('.ed-on').forEach((e) => e.classList.remove('ed-on'))
  if (selected && at(...selected.split('|').slice(1)) == null) selected = null
  find(selected)?.classList.add('ed-on')
}
function arm(el) {
  const [f, p, kind] = el.dataset.edit.split('|')
  // Text with formatting this editor cannot keep (tables, for example) stays read-only here.
  if (kind === 'rich' || kind === 'inline') {
    const show = kind === 'rich' ? (s) => md.render(s).trim() : (s) => md.renderInline(s)
    const t = doc.createElement('div')
    t.innerHTML = show(kind === 'rich' ? toMarkdown(el) : toInline(el))
    if (t.textContent.replace(/\s+/g, ' ').trim() !== el.textContent.replace(/\s+/g, ' ').trim() || t.querySelectorAll('*').length !== el.querySelectorAll('*').length) {
      el.title = 'This text has special formatting. Edit it in Pages CMS.'
      el.removeAttribute('data-edit')
      return
    }
  }
  el.contentEditable = 'true'
  el.setAttribute('role', 'textbox')
  el.setAttribute('aria-label', el.dataset.hint)
}

// ---------- typing on the page ----------
let field = null
function format(el) {
  field = el
  const kind = el?.dataset.edit.split('|')[2]
  document.querySelectorAll('#format button').forEach((b) => { b.disabled = !(kind === 'rich' || (kind === 'inline' && b.dataset.cmd !== 'insertUnorderedList')) })
}
function readField(el) {
  const [f, p, kind] = el.dataset.edit.split('|')
  const plain = () => el.innerText.replace(/\u00a0/g, ' ')
  const v = kind === 'rich' ? toMarkdown(el) : kind === 'inline' ? toInline(el) : kind === 'text' ? plain().replace(/\s+/g, ' ').trim()
    : plain().split('\n').map((s) => s.trim()).filter(Boolean)
  const value = kind === 'lines' ? v.join('\n') : v
  if (same(at(f, p) ?? '', value)) return
  if (pending !== el.dataset.edit) { remember(); pending = el.dataset.edit }
  put(f, p, value)
  touched()
}
function command(cmd) {
  if (!field) return
  if (cmd === 'link') return askLink()
  doc.execCommand(cmd); readField(field)
}
function askLink() {
  const sel = doc.getSelection(), el = field
  if (!sel.rangeCount) return
  const range = sel.getRangeAt(0), a = (range.startContainer.parentElement ?? range.startContainer).closest?.('[data-edit] a')
  if (range.collapsed && !a) return say('Select the words to link first')
  if (a) range.selectNodeContents(a)
  ask(`<h2>Link</h2><label>Web address<input name="u" value="${h(a?.getAttribute('href') ?? '')}" placeholder="https://"></label><button class="main" value="ok">Apply</button> ${a ? '<button class="plain" value="off">Remove link</button>' : ''} <button class="plain" value="">Cancel</button>`, (value, form) => {
    if (!value) return
    let u = form.u.value.trim()
    if (u && !/^(https?:|mailto:|#|\/)/i.test(u)) u = /^\S+@\S+$/.test(u) ? `mailto:${u}` : `https://${u}`
    el.focus(); const s = doc.getSelection(); s.removeAllRanges(); s.addRange(range)
    if (value === 'off' || !u) doc.execCommand('unlink'); else if (/^(https?:|mailto:|#|\/)/i.test(u)) doc.execCommand('createLink', false, u)
    readField(el)
  })
}

// ---------- things that can be added, moved and removed ----------
const stamp = () => Math.random().toString(36).slice(2, 7)
const NEW = {
  figure: () => ({ image: '', caption: '' }),
  group: () => ({ label: '', figures: [{ image: '', caption: '' }] }),
  part: () => ({ text: '', style: 'figures', height: 180, groups: [] }),
  ongoing: () => ({ title: '', note: '' }),
  member: () => ({ name: 'New person', details: '' }),
  collaborator: () => ({ name: 'New collaborator', role: '', link: '', on_home: false }),
  text: () => ({ type: 'text', text: '' }),
  pictures: () => ({ type: 'pictures', style: 'photos', height: 300, figures: [{ image: '', caption: '' }] }),
}
function addItem(spec) {
  const [type, f, p] = spec.split('|')
  remember()
  if (type === 'news' || type === 'publication') {
    const file = `content/${type === 'news' ? 'news' : 'publications'}/${today()}-${stamp()}.yml`
    files[file] = type === 'news' ? { title: '', date: today(), body: '', details: '' } : { title: '', date: today(), area: p, citation: '', link: '' }
    selected = `${type}|${file}|`
  } else if (type === 'area') {
    const file = `content/research/new-${stamp()}.yml`, order = Math.max(0, ...collect(files).areas.map((a) => a.order ?? 0)) + 1
    files[file] = { title: 'New research area', menu_label: 'New area', order, home: { summary: '', style: 'figures', height: 180, figures: [] }, sections: [{ text: '', style: 'figures', height: 180, groups: [] }], ongoing: [] }
    selected = `area|${file}|`
  } else if (type === 'section') {
    const [pg, after, i] = p.split('.')
    files[f] ??= {}
    const l = files[f].sections ??= [], n = i === 'start' ? 0 : Number(i) + 1
    l.splice(n, 0, { page: pg, after, title: 'New section', background: 'white', in_menu: false, blocks: [{ type: 'text', text: '' }] })
    selected = `section|${f}|sections.${n}`
  } else {
    let l = at(f, p)
    if (!Array.isArray(l)) { put(f, p, []); l = at(f, p) }
    l.push(NEW[type]())
    selected = `${type}|${f}|${p}.${l.length - 1}`
  }
  touched(); draw(selected)
}
function removeItem() {
  const [, f, p] = selected.split('|')
  remember()
  if (!p) files[f] = null
  else { const [l, i] = split(p); at(f, l).splice(i, 1) }
  selected = null; touched(); draw()
  if (!saving) say('Removed. Use Undo to bring it back.')
}
function moveItem(d) {
  const [type, f, p] = selected.split('|')
  if (type === 'area') {
    const all = collect(files).areas, i = all.findIndex((a) => a.file === f), j = i + d
    if (!all[j]) return
    remember(); all.splice(j, 0, all.splice(i, 1)[0]); all.forEach((a, k) => { files[a.file].order = k + 1 })
  } else if (type === 'section') {
    const l = files[f].sections, i = split(p)[1], s = l[i], slots = SLOTS[s.page] ?? []
    const peers = l.map((x, k) => k).filter((k) => l[k].page === s.page && l[k].after === s.after), j = peers[peers.indexOf(i) + d], to = slots[slots.indexOf(s.after) + d]
    if (j === undefined && !to) return
    remember(); l.splice(i, 1)
    if (j !== undefined) l.splice(j, 0, s); else { s.after = to; d < 0 ? l.push(s) : l.unshift(s) }
    selected = `${type}|${f}|sections.${l.indexOf(s)}`
  } else {
    const [lp, i] = split(p), l = at(f, lp), j = i + d
    if (j < 0 || j >= l.length) return
    remember(); l.splice(j, 0, l.splice(i, 1)[0]); selected = `${type}|${f}|${lp}.${j}`
  }
  touched(); draw(selected)
}

// ---------- side panel ----------
const STYLE = [['figures', 'Figures (never cropped)'], ['photos', 'Photos (cropped to fit)']]
const TYPES = {
  site: ['Page details', [['contact_email', 'Contact email', 'text'], ['hide_from_search', 'Hide the site from Google', 'check']], 'fixed'],
  pi: ['Principal investigator', [['photo', 'Photo', 'image'], ['pronouns', 'Pronouns', 'text'], ['cv', 'Link to CV', 'text'], ['scholar', 'Link to Google Scholar', 'text'], ['profile', 'Link to faculty profile', 'text']], 'fixed'],
  news: ['News item', [['date', 'Date', 'date', 'The site shows the month and year.'], ['photo', 'Photo', 'image'], ['photo_alt', 'Describe the photo for blind visitors', 'text'], ['photo_size', 'Photo size', 'choice', '', [['', 'Full width'], ['medium', 'Medium'], ['small', 'Small']]]], 'dated'],
  publication: ['Publication', [['date', 'Date', 'date', 'Only used to put the newest first.'], ['link', 'Link', 'text'], ['area', 'Research area', 'area']], 'dated'],
  area: ['Research area', [['menu_label', 'Short name for the menu', 'text'], ['home.style', 'Pictures on the Home page', 'choice', '', STYLE], ['home.height', 'Picture height on the Home page', 'height']]],
  part: ['Text and pictures', [['style', 'Kind of pictures', 'choice', '', STYLE], ['height', 'Picture height', 'height']]],
  group: ['Picture group', []],
  figure: ['Picture', [['image', 'Picture', 'image'], ['alt', 'Describe it for blind visitors', 'text', 'Optional. The caption is used if this is empty.'], ['width', 'Width next to other pictures', 'choice', 'Applies to figures, not photos.', [['narrow', 'Narrow'], ['', 'Normal'], ['wide', 'Wide'], ['extra', 'Extra wide']]]]],
  ongoing: ['Ongoing project', []],
  member: ['Person', [['photo', 'Photo', 'image'], ['photo_focus', 'Part of the photo to keep', 'choice', 'Photos are cropped to a square.', [['top', 'Top'], ['upper', 'A little above the middle'], ['', 'Middle'], ['lower', 'Lower']]]]],
  collaborator: ['Collaborator', [['link', 'Link to profile', 'text'], ['on_home', 'Also show on the Home page', 'check']]],
  section: ['Section', [['background', 'Background', 'choice', '', [['white', 'White'], ['light', 'Light gray'], ['blue', 'Blue'], ['black', 'Black']]], ['in_menu', 'Show in the Home page menu', 'check']]],
  text: ['Text', []],
  pictures: ['Pictures', [['style', 'Kind of pictures', 'choice', '', STYLE], ['height', 'Picture height', 'height']]],
}
const thumb = (src) => { const k = decodeURI(src).replace(/^\/images\//, ''); return attr(urls[k] ?? `../images/${encodeURI(k)}`) }
function drawPanel() {
  if (view !== 'edit') return
  const account = gh ? '<button class="plain" data-do="out">Sign out</button>' : '<button class="plain" data-do="in">Sign in</button>'
  if (!selected) {
    panel.innerHTML = `<h2>Editing</h2><p>Click any text to change it. Click a picture to replace it.</p><p>Use the orange <b>+</b> buttons to add news, people, pictures or whole sections.</p><p>Click an item, such as a news post, to see its settings here.</p><p class="hint">Nothing changes on the website until you press Save.</p>${account}`
    return
  }
  const [type, f, p] = selected.split('|'), [name, fields, mode] = TYPES[type]
  const up = []
  for (let e = find(selected)?.parentElement?.closest('[data-item]'); e; e = e.parentElement?.closest('[data-item]')) if (e.dataset.item !== selected && !up.includes(e.dataset.item)) up.unshift(e.dataset.item)
  const val = (k) => at(f, p ? `${p}.${k}` : k)
  panel.innerHTML = `${up.length ? `<div class="crumbs">${up.map((u) => `<button data-go="${h(u)}">${TYPES[u.split('|')[0]][0]}</button>`).join('')}</div>` : ''}<h2>${name}</h2>
<div class="acts">${mode ? '' : '<button class="plain" data-do="up">Move up</button><button class="plain" data-do="down">Move down</button>'}${mode === 'fixed' ? '' : '<button class="plain del" data-do="remove">Remove</button>'}</div>${mode === 'dated' ? '<p class="hint">Sorted by date, newest first.</p>' : ''}` + fields.map(([k, label, kind, hint = '', options]) => {
    const v = val(k), note = hint ? `<span class="hint">${hint}</span>` : ''
    if (type === 'section' && k === 'in_menu' && at(f, p).page !== 'home') return ''
    if (kind === 'image') return `<div><b class="hint">${label}</b>${v ? `<img class="thumb" src="${thumb(v)}" alt="">` : ''}<div class="acts"><button class="plain" data-do="upload" data-k="${k}">Upload</button><button class="plain" data-do="choose" data-k="${k}">Choose existing</button>${v && type !== 'figure' ? `<button class="plain" data-do="clear" data-k="${k}">Remove</button>` : ''}</div></div>`
    if (kind === 'check') return `<label class="check"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}>${label}</label>`
    if (kind === 'choice' || kind === 'area') {
      const o = kind === 'area' ? collect(files).areas.map((a) => [a.id, a.menu_label || a.title]) : options
      const cur = o.some(([x]) => x === v) ? v : ''
      return `<label>${label}<select data-k="${k}">${kind === 'area' && !cur ? '<option value="">Choose one</option>' : ''}${o.map(([x, t]) => `<option value="${h(x)}" ${x === cur ? 'selected' : ''}>${h(t)}</option>`).join('')}</select>${note}</label>`
    }
    if (kind === 'height') return `<label>${label}<input type="number" min="80" max="600" step="10" data-k="${k}" value="${h(v ?? 180)}"></label>`
    return `<label>${label}<input type="${kind}" data-k="${k}" value="${h(v ?? '')}">${note}</label>`
  }).join('') + (fields.length ? '' : '<p class="hint">Edit the text on the page.</p>')
}
panel.addEventListener('change', (e) => {
  const k = e.target.dataset.k
  if (!k || !selected) return
  const [, f, p] = selected.split('|'), full = p ? `${p}.${k}` : k
  let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim()
  if (e.target.type === 'number') v = Math.min(600, Math.max(80, Number(v) || 180))
  if (e.target.type === 'date' && !v) return drawPanel()
  if (same(at(f, full) ?? '', v)) return
  remember(); put(f, full, v); touched(); draw(e.target.type === 'date' ? selected : null)
})
panel.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.go) { selected = b.dataset.go; showSelected(); return drawPanel() }
  const act = b.dataset.do
  if (act === 'up') moveItem(-1)
  if (act === 'down') moveItem(1)
  if (act === 'remove') removeItem()
  if (act === 'in') signIn()
  if (act === 'out') { localStorage.removeItem('hou-lab-key'); sessionStorage.removeItem('hou-lab-key'); gh = null; drawPanel(); say('Signed out') }
  if (b.dataset.k) {
    const [, f, p] = selected.split('|'), full = p ? `${p}.${b.dataset.k}` : b.dataset.k
    if (act === 'upload') upload(f, full)
    if (act === 'choose') choose(f, full)
    if (act === 'clear') setPicture(f, full, '')
  }
})

// ---------- pictures ----------
let target = null
function setPicture(f, p, v) { remember(); put(f, p, v); touched(); draw() }
function upload(f, p) { target = [f, p]; $('file').value = ''; $('file').click() }
$('file').addEventListener('change', () => { const x = $('file').files[0]; if (x && target) addPicture(x, ...target) })
async function addPicture(file, f, p) {
  say('Preparing the picture')
  try {
    let blob = file, ext = 'gif'
    if (file.type !== 'image/gif') { // redraw: limits the size, fixes rotation and drops location data before anything is uploaded
      const pic = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const k = Math.min(1, 2400 / Math.max(pic.width, pic.height)), c = document.createElement('canvas')
      c.width = Math.round(pic.width * k); c.height = Math.round(pic.height * k)
      c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height)
      ext = file.type === 'image/png' ? 'png' : 'jpg'
      blob = await new Promise((ok) => c.toBlob(ok, ext === 'png' ? 'image/png' : 'image/jpeg', 0.92))
    }
    if (blob.size > 1e7) throw new Problem('This picture is too large, even after shrinking it. Try a JPG version.')
    const stem = slug(file.name.replace(/\.\w+$/, '')) || 'picture'
    let name = `${stem}.${ext}`
    for (let i = 2; library.includes(name) || fresh[name]; i++) name = `${stem}-${i}.${ext}`
    fresh[name] = blob; urls[name] = URL.createObjectURL(blob)
    setPicture(f, p, `/images/${name}`)
  } catch (e) {
    say('')
    tell('That picture did not work', e instanceof Problem ? e.message : 'This browser cannot open that file. If it is an iPhone HEIC photo, convert it to JPG first.')
  }
}
function choose(f, p) {
  const all = [...Object.keys(fresh), ...library.filter((k) => !fresh[k])]
  ask(`<h2>Choose a picture</h2><div class="grid">${all.map((k) => `<button value="${h(k)}"><img src="${thumb(`/images/${encodeURI(k)}`)}" alt="" loading="lazy">${h(k)}</button>`).join('')}</div><button class="plain" value="">Cancel</button>`, (v) => { if (v) setPicture(f, p, `/images/${encodeURI(v)}`) })
}

// ---------- dialogs ----------
function ask(html, done) {
  dialog.innerHTML = `<form method="dialog">${html}</form>`
  const form = dialog.firstChild
  form.onsubmit = (e) => { e.preventDefault(); dialog.close(); done?.(e.submitter?.value ?? '', form.elements) }
  dialog.oncancel = () => done?.('', form.elements)
  dialog.showModal()
}
const tell = (title, body) => ask(`<h2>${h(title)}</h2><p>${h(body)}</p><button class="main" value="">OK</button>`)

// ---------- signing in ----------
function signIn(message = '', then) {
  const [owner, name] = repo.split('/')
  const make = `https://github.com/settings/personal-access-tokens/new?name=Hou+Lab+website+editor&description=Lets+the+website+editor+save+changes&target_name=${encodeURIComponent(owner)}&expires_in=366&contents=write`
  ask(`<h2>Sign in to save</h2>${message ? `<p class="err">${h(message)}</p>` : ''}<p>The editor saves with a GitHub access key. You set it up once and it lasts about a year.</p>
<ol><li><a href="${make}" target="_blank" rel="noopener">Create a key on GitHub</a>. You need to be a member of ${h(owner)}.</li><li>Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick <b>${h(name)}</b>.</li><li>Click <b>Generate token</b>, copy it and paste it here.</li></ol>
<label>Access key<input type="password" name="k" autocomplete="off" spellcheck="false"></label><label class="check"><input type="checkbox" name="r" checked>Stay signed in on this computer. Leave this off on a shared computer.</label>
<p class="hint">The key works like a password for the website. Do not share it.</p>
<button class="main" value="ok">Sign in</button> <button class="plain" value="">Not now</button>`, async (v, form) => {
    if (!v) return
    const key = form.k.value.trim()
    if (!key) return signIn('Paste the access key first.', then)
    say('Signing in')
    try {
      const c = client(repo, key)
      await c.check()
      gh = c
      localStorage.removeItem('hou-lab-key'); sessionStorage.removeItem('hou-lab-key')
      ;(form.r.checked ? localStorage : sessionStorage).setItem('hou-lab-key', key)
      if (!changed().length) { await loadLatest(); draw() }
      drawPanel(); touched(); if (!changed().length) say('Signed in')
      then?.()
    } catch (e) { say(''); signIn(e.message, then) }
  })
}
async function loadLatest() {
  const head = await gh.head(), ps = Object.keys(head.files).filter((p) => /^content\/.*\.ya?ml$/.test(p))
  const texts = await Promise.all(ps.map((p) => gh.text(head.files[p])))
  base = Object.fromEntries(ps.map((p, i) => [p, texts[i]])); files = Object.fromEntries(ps.map((p, i) => [p, parse(texts[i])]))
  library = Object.keys(head.files).filter((p) => p.startsWith('content/images/') && !p.endsWith('/.gitkeep')).map((p) => p.slice(15))
  shas = head.files; past = []; future = []
}
let shas = {}

// ---------- saving ----------
const strip = (s) => String(s ?? '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/[*\\]/g, '').replace(/\s+/g, ' ').trim()
function tidyUp() { // fills in list names, drops empty placeholders, gives new files readable names
  const keep = (l) => (l ?? []).filter((x) => x?.image)
  for (const [f, v] of Object.entries(files)) {
    if (!v) continue
    if (/\/(news|publications)\//.test(f) && !v.title) v.title = strip(v.body ?? v.citation).slice(0, 60)
    if (f.startsWith('content/research/')) {
      if (v.home) v.home.figures = keep(v.home.figures)
      v.sections = (v.sections ?? []).map((s) => ({ ...s, groups: (s.groups ?? []).map((g) => ({ ...g, figures: keep(g.figures) })).filter((g) => g.figures.length) })).filter((s) => s.text || s.groups.length)
      v.ongoing = (v.ongoing ?? []).filter((o) => o?.title)
    }
    if (f === 'content/sections.yml') for (const s of v.sections ?? []) s.blocks = (s.blocks ?? []).map((b) => (b.type === 'pictures' ? { ...b, figures: keep(b.figures) } : b)).filter((b) => (b.type === 'pictures' ? b.figures.length : b.text))
  }
  for (const f of Object.keys(files)) {
    if (!files[f] || base[f] !== undefined) continue
    const v = files[f], dir = f.slice(0, f.lastIndexOf('/') + 1), area = dir === 'content/research/'
    if (!area && !/\/(news|publications)\//.test(f)) continue
    const stem = (area ? slug(v.menu_label || v.title) : `${v.date}-${slug(v.title).slice(0, 50)}`).replace(/-$/, '') || stamp()
    let to = `${dir}${stem}.yml`
    for (let i = 2; to !== f && (files[to] || base[to] !== undefined); i++) to = `${dir}${stem}-${i}.yml`
    if (to === f) continue
    files[to] = v; delete files[f]
    if (area) for (const x of Object.values(files)) if (x?.area === f.slice(dir.length, -4)) x.area = to.slice(dir.length, -4)
    if (selected?.split('|')[1] === f) selected = selected.replace(f, to)
  }
}
function missing() {
  for (const [f, v] of Object.entries(files)) {
    if (!v) continue
    if (f.includes('/news/') && !v.body) return ['A news item has no text. Write something or remove it.', 'home', `news|${f}|`]
    if (f.includes('/publications/') && !v.citation) return ['A publication has no citation. Write one or remove it.', 'research', `publication|${f}|`]
    if (f.startsWith('content/research/') && !v.title) return ['A research area has no title.', 'research', `area|${f}|`]
  }
  const m = (files['content/team.yml']?.members ?? []).findIndex((x) => !x?.name)
  return m < 0 ? null : ['Someone in the team list has no name.', 'people', `member|content/team.yml|members.${m}`]
}
const AREAS = [[/\/news\//, 'news'], [/\/publications\//, 'publications'], [/\/research\//, 'research'], [/team/, 'team'], [/pi\.yml/, 'principal investigator'], [/collaborators/, 'collaborators'], [/sections/, 'sections'], [/site/, 'home page and contact']]
const nameOf = (f) => { const v = files[f] ?? (base[f] && parse(base[f])); return `${AREAS.find(([r]) => r.test(f))?.[1] ?? f}${v?.title ? `: ${v.title}` : ''}` }

async function save(retry = true) {
  if (saving || !changed().length) return
  if (!gh) return signIn('', save)
  const gap = missing()
  if (gap) { page = gap[1]; selected = gap[2]; draw(selected); return tell('Almost there', gap[0]) }
  tidyUp()
  const ps = changed()
  if (!ps.length) { draw(); return touched() }
  saving = true; $('save').disabled = true; say('Saving')
  try {
    const head = await gh.head()
    const clash = []
    for (const p of ps) {
      const theirs = head.files[p] ? await gh.text(head.files[p]) : undefined
      if (theirs !== base[p]) clash.push([p, theirs])
    }
    if (clash.length) {
      saving = false; touched()
      return ask(`<h2>Someone else changed this too</h2><p>These were saved by someone else after you started:</p><ul>${clash.map(([p]) => `<li>${h(nameOf(p))}</li>`).join('')}</ul><p>Your other changes are not affected.</p><button class="main" value="mine">Use my version</button> <button class="plain" value="theirs">Use their version</button> <button class="plain" value="">Cancel</button>`, (v) => {
        if (!v) return
        remember()
        for (const [p, t] of clash) { if (t === undefined) delete base[p]; else base[p] = t; if (v === 'theirs') files[p] = t === undefined ? null : parse(t) }
        draw(); touched(); if (changed().length) save()
      })
    }
    const used = JSON.stringify(files), out = {}, texts = {}
    for (const p of ps) { texts[p] = files[p] ? dump(files[p]) : undefined; out[p] = files[p] ? new Blob([texts[p]]) : null }
    for (const [k, b] of Object.entries(fresh)) if (used.includes(`/images/${encodeURI(k)}`)) out[`content/images/${k}`] = b
    const kinds = [...new Set(ps.map((p) => AREAS.find(([r]) => r.test(p))?.[1] ?? 'content'))]
    const commit = await gh.commit(head, out, `Edit website: ${kinds.join(', ')}`)
    for (const p of ps) { if (texts[p] === undefined) { delete base[p]; if (files[p] == null) delete files[p] } else base[p] = texts[p] }
    for (const p of Object.keys(out)) if (p.startsWith('content/images/')) { const k = p.slice(15); if (!library.includes(k)) library.push(k); delete fresh[k] }
    saving = false
    if (!changed().length) await store('readwrite', (s) => s.delete('d'))
    draw(); touched(); say('Saved. The website will update in a few minutes.')
    waitLive(commit)
  } catch (e) {
    saving = false; touched()
    if (e.status === 422 && retry) return save(false) // someone saved at the same moment: look again
    if (e.status === 401) return signIn(e.message, save)
    tell('Not saved', `${e instanceof Problem ? e.message : `Something went wrong: ${e.message}`} Your changes are still here.`)
  }
}
async function waitLive(commit) {
  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 15000))
    if (saving || waitLive.latest !== commit && waitLive.latest) return
    const v = await fetch(`../version.json?${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}))
    if (v.commit === commit) return void (changed().length || say('Your changes are live'))
  }
  if (!changed().length) say('Saved, but the website is slow to update. See the Actions tab on GitHub.')
}

// ---------- toolbar and keyboard ----------
$('pages').addEventListener('click', (e) => { const p = e.target.dataset.page; if (p) go(p) })
function go(p, hash) { page = p; selected = null; draw(); doc.defaultView.scrollTo(0, 0); if (hash) doc.getElementById(hash)?.scrollIntoView() }
$('format').addEventListener('mousedown', (e) => e.preventDefault())
$('format').addEventListener('click', (e) => { const c = e.target.closest('button')?.dataset.cmd; if (c) command(c) })
$('undo').addEventListener('click', () => step(past, future))
$('redo').addEventListener('click', () => step(future, past))
$('save').addEventListener('click', () => save())
$('view').addEventListener('click', (e) => {
  const v = e.target.dataset.view
  if (!v) return
  view = v; document.body.className = v === 'edit' ? '' : v
  document.querySelectorAll('#view button').forEach((b) => b.classList.toggle('on', b.dataset.view === v))
  draw()
})
function keys(e) {
  if (!(e.metaKey || e.ctrlKey)) return
  const k = e.key.toLowerCase(), panelField = /^(INPUT|TEXTAREA)$/.test(e.target.nodeName)
  if (k === 's') { e.preventDefault(); save() }
  if (k === 'k' && field) { e.preventDefault(); askLink() }
  if (!panelField && k === 'z') { e.preventDefault(); e.shiftKey ? step(future, past) : step(past, future) }
  if (!panelField && k === 'y') { e.preventDefault(); step(future, past) }
}
addEventListener('keydown', keys)
addEventListener('beforeunload', (e) => { if (changed().length) e.preventDefault() })

function listen() {
  doc.addEventListener('keydown', (e) => {
    keys(e)
    const kind = e.target.dataset?.edit?.split('|')[2]
    if (e.key === 'Enter' && (kind === 'text' || kind === 'inline')) { e.preventDefault(); e.target.blur() }
    if ((e.key === 'Enter' && (kind === 'list' || kind === 'lines'))) { e.preventDefault(); doc.execCommand('insertLineBreak') }
    if (e.key === 'Escape') e.target.blur?.()
  })
  doc.addEventListener('input', (e) => { const el = e.target.closest?.('[data-edit]'); if (el) readField(el) })
  doc.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-edit]'); if (el) { format(el); doc.execCommand('defaultParagraphSeparator', false, 'p'); doc.execCommand('styleWithCSS', false, false) } })
  doc.addEventListener('focusout', (e) => {
    const el = e.target.closest?.('[data-edit]')
    if (!el) return
    if (!el.textContent.trim()) el.innerHTML = ''
    pending = null
    setTimeout(() => { if (doc.activeElement !== el && field === el && !dialog.open) format(null) })
  })
  doc.addEventListener('paste', (e) => {
    const el = e.target.closest?.('[data-edit]')
    if (!el) return
    e.preventDefault()
    const kind = el.dataset.edit.split('|')[2], t = e.clipboardData.getData('text/plain')
    doc.execCommand('insertText', false, kind === 'text' || kind === 'inline' ? t.replace(/\s+/g, ' ') : t.replace(/\r/g, '').replace(/\n{2,}/g, '\n'))
  })
  doc.addEventListener('dragover', (e) => e.preventDefault())
  doc.addEventListener('drop', (e) => {
    e.preventDefault()
    const x = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/')), pic = e.target.closest?.('[data-pic]')
    if (x && pic) addPicture(x, ...pic.dataset.pic.split('|'))
  })
  doc.addEventListener('click', (e) => {
    const a = e.target.closest('a')
    if (a) {
      e.preventDefault()
      const u = a.getAttribute('href') ?? '', inNav = a.closest('nav, .wrap, .go') || a.classList.contains('go')
      if (inNav) {
        if (u.startsWith('#')) return doc.getElementById(u.slice(1))?.scrollIntoView()
        if (/research\//.test(u)) return go('research', u.split('#')[1])
        if (/people\//.test(u)) return go('people')
        if (u === '../' || u === './') return go('home')
        return
      }
    }
    if (view !== 'edit') return
    const plus = e.target.closest('[data-add]')
    if (plus) return addItem(plus.dataset.add)
    const it = e.target.closest('[data-item]')
    selected = it?.dataset.item ?? null
    const pic = e.target.closest('[data-pic]')
    if (pic && !it) selected = `pi|content/pi.yml|` // the portrait in About
    showSelected(); drawPanel()
    if (pic && (pic.classList.contains('ed-pic') || pic.classList.contains('none'))) upload(...pic.dataset.pic.split('|'))
  })
  doc.addEventListener('error', async (e) => { // a picture that was saved a moment ago is not on the website yet: fetch it from GitHub
    const el = e.target, k = el.dataset?.key
    if (el.nodeName !== 'IMG' || !k || urls[k] || !gh || !shas[`content/images/${k}`]) return
    const type = k.endsWith('png') ? 'image/png' : k.endsWith('gif') ? 'image/gif' : k.endsWith('webp') ? 'image/webp' : 'image/jpeg'
    urls[k] = URL.createObjectURL(new Blob([await gh.bytes(shas[`content/images/${k}`])], { type }))
    el.src = urls[k]
  }, true)
}

// ---------- start ----------
async function start() {
  const built = await fetch(`content.json?${Date.now()}`, { cache: 'no-store' }).then((r) => r.json())
  repo = built.repo; base = built.texts; library = built.images.map((p) => p.slice(8))
  files = Object.fromEntries(Object.entries(base).map(([p, t]) => [p, parse(t)]))
  await new Promise((ok) => {
    frame.onload = ok
    frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${FONTS}"><link rel="stylesheet" href="../style.css"><link rel="stylesheet" href="frame.css"></head><body></body></html>`
  })
  doc = frame.contentDocument; listen()
  const key = localStorage.getItem('hou-lab-key') ?? sessionStorage.getItem('hou-lab-key')
  let trouble = ''
  if (key) { gh = client(repo, key); say('Loading'); try { await loadLatest() } catch (e) { trouble = e.message; gh = null } }
  touched(); draw()
  if (trouble) signIn(trouble)
  const d = await store('readonly', (s) => s.get('d'))
  if (d) {
    clearTimeout(touched.t)
    ask(`<h2>Continue where you left off?</h2><p>There are unsaved changes from ${new Date(d.time).toLocaleString()}.</p><button class="main" value="yes">Continue</button> <button class="plain" value="no">Discard them</button>`, (v) => {
      if (v === 'no') { store('readwrite', (s) => s.delete('d')); return key || signIn() }
      if (!v) return
      for (const [p, t] of Object.entries(d.base)) { if (t == null) delete base[p]; else base[p] = t }
      for (const [p, x] of Object.entries(d.files)) files[p] = x
      for (const [k, b] of Object.entries(d.fresh ?? {})) { fresh[k] = b; urls[k] = URL.createObjectURL(b) }
      draw(); touched()
    })
  } else if (!key) signIn()
}
start().catch((e) => tell('The editor could not start', e.message))
