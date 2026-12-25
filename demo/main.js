// 試用版：有示範資料，和正式版的紀錄分開，也不會連接 GitHub
import { boot } from '../js/app.js';
import { DB } from '../js/db.js';
import { seed } from './seed.js';

// 有些環境不允許瀏覽器儲存，就改放在記憶體，重新整理後會還原
class Memory {
  t = { sessions: new Map(), templates: new Map(), kv: new Map() };
  async all(n) { return [...this.t[n].values()]; }
  async get(k) { return this.t.kv.get(k); }
  async write({ put = [], del = [], kv = {} }) {
    for (const [n, o] of put) this.t[n].set(o.id, structuredClone(o));
    for (const [n, id] of del) this.t[n].delete(id);
    for (const [k, v] of Object.entries(kv)) this.t.kv.set(k, structuredClone(v));
  }
}
let db;
try { db = new DB('workout-demo'); await db.ready; } catch { db = new Memory(); }
boot({ seed, db });
