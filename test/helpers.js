import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Catalog } from '../js/catalog.js';
import { emptyLibrary } from '../js/core.js';
import { GitHub } from '../js/sync.js';

export const builtin = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
export const catalog = new Catalog(builtin, emptyLibrary());

export class MemoryDB {
  t = { sessions: new Map(), templates: new Map(), kv: new Map() };
  async all(n) { return [...this.t[n].values()].map(x => structuredClone(x)); }
  async get(k) { return structuredClone(this.t.kv.get(k)); }
  async write({ put = [], del = [], kv = {} }) {
    await new Promise(r => setTimeout(r, 1));
    for (const [n, o] of put) this.t[n].set(o.id, structuredClone(o));
    for (const [n, id] of del) this.t[n].delete(id);
    for (const [k, v] of Object.entries(kv)) this.t.kv.set(k, structuredClone(v));
  }
}

// 模擬 GitHub 的 Git Data API：雜湊、樹狀結構、非快轉拒絕都照真實規則
export class FakeGitHub {
  blobs = new Map(); trees = new Map(); commits = new Map(); private = true; log = []; n = 0; failNext = null; beforePatch = null;
  constructor() { this.trees.set('t0', new Map([['README.md', this.blob('hi\n')]])); this.commits.set('c0', { tree: 't0', parents: [], message: 'init' }); this.head = 'c0'; }
  blob(text) { const b = Buffer.from(text), sha = createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); this.blobs.set(sha, b); return sha; }
  get files() { return new Map([...this.trees.get(this.commits.get(this.head).tree)].map(([p, s]) => [p, this.blobs.get(s).toString()])); }
  write(path, text) { // 模擬別台裝置直接寫入
    const t = new Map(this.trees.get(this.commits.get(this.head).tree));
    if (text === null) t.delete(path); else t.set(path, this.blob(text));
    const id = ++this.n; this.trees.set(`t${id}`, t); this.commits.set(`c${id}`, { tree: `t${id}`, parents: [this.head], message: 'other' }); this.head = `c${id}`;
  }
  fetch = async (url, { method, body, headers }) => {
    const p = url.replace('https://api.github.com/repos/me/data', ''), b = body && JSON.parse(body);
    const res = (status, o) => ({ ok: status < 300, status, json: async () => o });
    this.log.push(`${method} ${p}`);
    if (this.failNext) { const s = this.failNext; this.failNext = null; if (s === 'offline') throw new TypeError('network'); return res(s, {}); }
    if (headers.Authorization !== 'Bearer good') return res(401, {});
    if (p === '') return res(200, { private: this.private, default_branch: 'main' });
    if (p === '/git/ref/heads/main') return res(200, { object: { sha: this.head } });
    let m;
    if ((m = p.match(/^\/git\/commits\/(\w+)$/))) return res(200, { tree: { sha: this.commits.get(m[1]).tree } });
    if ((m = p.match(/^\/git\/trees\/(\w+)\?recursive=1$/))) return res(200, { truncated: false, tree: [...this.trees.get(m[1])].map(([path, sha]) => ({ path, sha, type: 'blob' })) });
    if ((m = p.match(/^\/git\/blobs\/(\w+)$/))) return res(200, { content: this.blobs.get(m[1]).toString('base64').replace(/.{60}/g, '$&\n') });
    if (p === '/git/trees') {
      const t = new Map(this.trees.get(b.base_tree));
      for (const e of b.tree) { if (e.sha === null) { if (!t.delete(e.path)) return res(422, {}); } else t.set(e.path, this.blob(e.content)); }
      const id = `t${++this.n}`; this.trees.set(id, t); return res(201, { sha: id });
    }
    if (p === '/git/commits') { const id = `c${++this.n}`; this.commits.set(id, b); return res(201, { sha: id }); }
    if (p === '/git/refs/heads/main') {
      this.beforePatch?.(); this.beforePatch = null;
      if (b.force !== false) throw new Error('不可強制推送');
      if (this.commits.get(b.sha).parents[0] !== this.head) return res(422, {});
      this.head = b.sha; return res(200, {});
    }
    throw new Error(`未模擬：${method} ${p}`);
  };
  api = cfg => new GitHub({ ...cfg, fetch: this.fetch });
}
