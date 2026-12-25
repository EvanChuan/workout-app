// IndexedDB：手機上的主要儲存位置。三個表：sessions、templates、kv（設定與同步狀態）
const TABLES = ['sessions', 'templates', 'kv'];
export class DB {
  constructor(name = 'workout') {
    this.ready = new Promise((ok, no) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { for (const t of TABLES) r.result.createObjectStore(t, t === 'kv' ? undefined : { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  async tx(mode, fn) {
    const db = await this.ready;
    return new Promise((ok, no) => {
      const t = db.transaction(TABLES, mode), req = fn(n => t.objectStore(n));
      t.oncomplete = () => ok(req?.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  }
  all(table) { return this.tx('readonly', t => t(table).getAll()); }
  get(key) { return this.tx('readonly', t => t('kv').get(key)); }
  // 一次寫入多項，全部成功或全部不寫。put：[表, 物件]，del：[表, id]，kv：{鍵: 值}
  write({ put = [], del = [], kv = {} }) {
    return this.tx('readwrite', t => {
      for (const [n, o] of put) t(n).put(o);
      for (const [n, id] of del) t(n).delete(id);
      for (const [k, v] of Object.entries(kv)) t('kv').put(v, k);
    });
  }
}
