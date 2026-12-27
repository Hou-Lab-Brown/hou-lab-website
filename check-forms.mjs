// Checks that the editing forms (.pages.yml) match the content files. Run: npm run check
import fs from 'node:fs'
import { load, JSON_SCHEMA } from 'js-yaml'
const read = (f) => load(fs.readFileSync(f, 'utf8'), { schema: JSON_SCHEMA, filename: f })
const cfg = read('.pages.yml'), problems = []
const types = ['string', 'text', 'rich-text', 'code', 'color', 'number', 'boolean', 'date', 'select', 'reference', 'image', 'file', 'object', 'block', 'uuid']
const keys = ['name', 'label', 'type', 'component', 'description', 'required', 'default', 'readonly', 'hidden', 'list', 'pattern', 'options', 'fields', 'collapsible']
const bad = (w, m) => problems.push(`${w}: ${m}`)
const full = (f) => (f.component ? { ...cfg.components[f.component], ...f } : f)
const entries = (cfg.content ?? []).flatMap((c) => (c.type === 'group' ? c.items : [c]))
const refs = {}

const form = (fields, where) => fields.forEach((raw) => {
  const w = `${where} > ${raw.name}`
  if (raw.component && !cfg.components[raw.component]) return bad(w, `unknown component ${raw.component}`)
  const f = full(raw)
  if (!types.includes(f.type)) bad(w, `unknown type ${f.type}`)
  for (const k of Object.keys(f)) if (!keys.includes(k)) bad(w, `unknown setting ${k}`)
  if (f.type === 'object') form(f.fields ?? [], w)
})
const value = (fields, v, where) => {
  for (const k of Object.keys(v)) if (!fields.some((f) => f.name === k)) bad(where, `"${k}" is in the file but not in the form`)
  for (const raw of fields) {
    const f = full(raw), x = v[f.name], w = `${where} > ${f.name}`
    if (x == null || x === '') { if (f.required) bad(w, 'is required but empty'); continue }
    if (f.list ? !Array.isArray(x) : Array.isArray(x)) { bad(w, 'list or single value does not match the form'); continue }
    for (const y of f.list ? x : [x]) {
      if (f.type === 'object') value(f.fields, y, w)
      else if (typeof y !== ({ number: 'number', boolean: 'boolean' }[f.type] ?? 'string')) bad(w, `expected ${f.type}, found ${typeof y}`)
      if (f.type === 'select' && !f.options.values.some((o) => (o.value ?? o) === y)) bad(w, `"${y}" is not one of the choices`)
      if (f.type === 'image' && !fs.existsSync(y.replace(cfg.media.output, cfg.media.input))) bad(w, `picture not found: ${y}`)
      if (f.type === 'date' && !/^\d{4}-\d\d-\d\d$/.test(y)) bad(w, `"${y}" is not a YYYY-MM-DD date`)
      if (f.type === 'number' && (y < f.options?.min || y > f.options?.max)) bad(w, `${y} is out of range`)
      if (f.type === 'reference' && !refs[f.options.collection]?.includes(y)) bad(w, `"${y}" does not exist in ${f.options.collection}`)
    }
  }
}
const names = entries.map((e) => e.name)
if (new Set(names).size !== names.length) bad('.pages.yml', 'two forms share a name')
for (const e of entries) if (e.type === 'collection') refs[e.name] = fs.readdirSync(e.path).map((f) => f.replace(/\.yml$/, ''))
let files = 0
for (const e of entries) {
  form(e.fields, e.name)
  for (const p of e.type === 'collection' ? fs.readdirSync(e.path).map((f) => `${e.path}/${f}`) : [e.path]) {
    files++
    const d = read(p)
    if (e.list) d.forEach((x, i) => value(e.fields, x, `${p} #${i + 1}`)); else value(e.fields, d, p)
  }
}
problems.forEach((p) => console.log(p))
console.log(`${entries.length} forms, ${files} content files, ${problems.length} problems`)
process.exitCode = problems.length ? 1 : 0
