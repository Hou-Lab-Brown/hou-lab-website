// Reads and saves the content files on GitHub.
const API = 'https://api.github.com'
export class Problem extends Error {}

export function client(repo, key) {
  const call = async (path, method = 'GET', body) => {
    let r
    try {
      r = await fetch(`${API}/repos/${repo}${path}`, { method, cache: 'no-store', body: body && JSON.stringify(body), headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': '2022-11-28' } })
    } catch { throw new Problem('Could not reach GitHub. Check your internet connection and try again.') }
    if (r.ok) return r.json()
    const text = (await r.json().catch(() => ({}))).message ?? ''
    const e = new Problem(r.status === 401 ? 'GitHub did not accept this access key. It may have expired. Sign out and create a new one.'
      : r.status === 403 && /rate limit/i.test(text) ? 'GitHub is limiting requests. Wait a few minutes and try again.'
      : r.status === 403 || r.status === 404 ? 'This access key cannot change the website. Check that it covers the hou-lab-website repository with Contents set to Read and write, and that the lab’s GitHub organization has approved it.'
      : `GitHub reported a problem: ${text || r.status}`)
    e.status = r.status
    throw e
  }
  const encode = (blob) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = no; f.readAsDataURL(blob) })
  const bytes = async (sha) => Uint8Array.from(atob((await call(`/git/blobs/${sha}`)).content.replace(/\s/g, '')), (c) => c.charCodeAt(0))
  const text = async (sha) => new TextDecoder().decode(await bytes(sha))
  const put = async (blob) => (await call('/git/blobs', 'POST', { content: await encode(blob), encoding: 'base64' })).sha
  const head = async () => {
    const commit = (await call('/git/ref/heads/main')).object.sha
    const root = (await call(`/git/commits/${commit}`)).tree.sha
    const tree = await call(`/git/trees/${root}?recursive=1`)
    return { commit, root, files: Object.fromEntries(tree.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha])) }
  }
  return {
    bytes, text, head,
    check: () => put(new Blob(['ok'])), // stores nothing on the site; only proves the key may write
    async commit(at, changes, message) { // changes: { path: Blob, or null to delete }
      const tree = await Promise.all(Object.entries(changes).map(async ([path, b]) => ({ path, mode: '100644', type: 'blob', sha: b && await put(b) })))
      const made = await call('/git/trees', 'POST', { base_tree: at.root, tree })
      const c = await call('/git/commits', 'POST', { message, tree: made.sha, parents: [at.commit] })
      await call('/git/refs/heads/main', 'PATCH', { sha: c.sha, force: false })
      return c.sha
    },
  }
}
