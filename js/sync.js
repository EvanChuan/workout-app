// GitHub 備份。一次同步只產生一個 commit，且只新增 commit、絕不強制覆蓋歷史
import { kindOfPath, LIB_PATH, merge, normText } from './core.js';

export async function blobSha(text) {
  const body = new TextEncoder().encode(text), head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head); all.set(body, head.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', all)), b => b.toString(16).padStart(2, '0')).join('');
}

export class GitHubError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

export class GitHub {
  constructor({ repo, token, fetch: f = (...a) => fetch(...a) }) { this.repo = repo; this.token = token; this.f = f; }
  async call(method, path, body) {
    let res;
    try {
      res = await this.f(`https://api.github.com/repos/${this.repo}${path}`, {
        method, cache: 'no-store',
        headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
    } catch { throw new GitHubError('連不上 GitHub，有網路時會再試', 0); }
    if (res.ok) return res.json();
    const s = res.status;
    throw new GitHubError(
      s === 401 ? '金鑰無效或已過期，請到設定換一組'
        : s === 403 || s === 429 ? '金鑰沒有寫入權限，或暫時達到 GitHub 用量上限'
          : s === 404 ? '找不到 repo，請確認名稱，以及金鑰有勾選這個 repo'
            : `GitHub 回應錯誤（${s}）`, s);
  }
  // 健康資料只准放私人 repo
  async check() {
    const r = await this.call('GET', '');
    if (r.private !== true) throw new GitHubError('這個 repo 是公開的。為了保護你的資料，請改用私人 repo', 0);
    this.branch = r.default_branch;
  }
  async head() {
    const ref = await this.call('GET', `/git/ref/heads/${this.branch}`);
    const commit = await this.call('GET', `/git/commits/${ref.object.sha}`);
    const tree = await this.call('GET', `/git/trees/${commit.tree.sha}?recursive=1`);
    if (tree.truncated) throw new GitHubError('備份 repo 檔案太多，無法完整讀取', 0);
    return { sha: ref.object.sha, tree: commit.tree.sha, files: new Map(tree.tree.filter(t => t.type === 'blob' && kindOfPath(t.path)).map(t => [t.path, t.sha])) };
  }
  async blob(sha) {
    const b = await this.call('GET', `/git/blobs/${sha}`);
    return new TextDecoder().decode(Uint8Array.from(atob(b.content.replace(/\s/g, '')), c => c.charCodeAt(0)));
  }
  async commit(head, changes, message) {
    let tree = head.tree;
    for (let i = 0; i < changes.length; i += 200) {
      const part = changes.slice(i, i + 200).map(([path, text]) => ({ path, mode: '100644', type: 'blob', ...(text === null ? { sha: null } : { content: text }) }));
      tree = (await this.call('POST', '/git/trees', { base_tree: tree, tree: part })).sha;
    }
    const c = await this.call('POST', '/git/commits', { message, tree, parents: [head.sha] });
    await this.call('PATCH', `/git/refs/heads/${this.branch}`, { sha: c.sha, force: false });
  }
}

function describe(push) {
  const [path, text] = push[0], kind = kindOfPath(path), verb = text === null ? '刪除' : '更新';
  if (push.length > 1 || !kind) return `同步 ${push.length} 個檔案`;
  if (kind === 'session') return `${text === null ? '刪除' : '記錄'} ${path.match(/\d{4}-\d\d-\d\d/)?.[0] ?? ''} 訓練`;
  return `${verb}${kind === 'template' ? '課表' : '動作設定'}`;
}

async function pool(items, n, fn) {
  const it = items[Symbol.iterator]();
  await Promise.all(Array.from({ length: n }, async () => { for (let x; !(x = it.next()).done;) await fn(x.value); }));
}

/* store 介面：
   snapshot() → { items: Map(path→text), active: Set(path), deleted: Set(path), bases: {path: sha} }
   apply(path, text, expected)  只有在本機內容仍等於 expected 時才寫入，回傳是否寫入
   remove(path, expected)       同上
   settle({ bases, dropped })   記下雲端版本；dropped 是已處理完的刪除 */
export async function sync(api, store, now = () => new Date()) {
  await api.check();
  for (let attempt = 0; ; attempt++) {
    const head = await api.head();
    const { items, active, deleted, bases } = await store.snapshot();
    const push = [], pull = [], drop = [], clash = [], settled = new Map(), dropped = [], bad = [];
    const remoteEmpty = ![...head.files.keys()].some(p => p !== LIB_PATH);

    for (const p of new Set([...head.files.keys(), ...items.keys(), ...deleted])) {
      if (active.has(p)) continue; // 進行中的訓練不同步
      const R = head.files.get(p), B = bases[p], text = items.get(p);
      if (deleted.has(p)) { if (R) push.push([p, null]); dropped.push(p); continue; }
      if (text === undefined) { pull.push([p, R, undefined]); continue; }
      const L = await blobSha(text);
      if (!R) {
        // 雲端整個被清空時不跟著刪，改成重新上傳
        if (B && L === B && p !== LIB_PATH && !remoteEmpty) drop.push([p, text]);
        else { push.push([p, text]); settled.set(p, L); }
      } else if (L === R) settled.set(p, R);
      else if (R === B) { push.push([p, text]); settled.set(p, L); }
      else if (L === B) pull.push([p, R, text]);
      else clash.push([p, R, text]);
    }

    const writes = [];
    await pool([...pull.map(x => [...x, false]), ...clash.map(x => [...x, true])], 6, async ([p, R, text, both]) => {
      const raw = await api.blob(R);
      let next;
      try { next = both ? merge(p, text, raw) : { text: normText(p, raw), loser: null }; }
      catch { bad.push(p); return; } // 雲端檔案壞了：不套用也不覆蓋
      const sha = await blobSha(next.text);
      if (sha !== R) push.push([p, next.text]);
      if (next.loser) push.push([`conflicts/${p.split('/').pop().replace('.json', '')}-${now().getTime()}.json`, next.loser]);
      writes.push([p, next.text, text, sha]);
    });

    if (push.length) {
      const message = describe(push);
      try { await api.commit(head, push, message); } catch (e) {
        if ((e.status === 422 || e.status === 409) && attempt < 3) continue; // 另一台裝置剛好先寫入，重來
        throw e;
      }
    }
    for (const [p, text, expected, sha] of writes) if (await store.apply(p, text, expected)) settled.set(p, sha);
    for (const [p, text] of drop) if (await store.remove(p, text)) dropped.push(p);
    await store.settle({ bases: settled, dropped });
    return { pushed: push.length, pulled: writes.length, removed: drop.length, bad };
  }
}
