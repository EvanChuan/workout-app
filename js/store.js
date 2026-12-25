// 給介面用的唯一入口：管理狀態、寫入手機、排程備份。不碰 DOM，畫面用 subscribe 接收更新
import { Catalog } from './catalog.js';
import {
  LIB_PATH, byNewest, emptyLibrary, kindOfPath, normLibrary, normSession, normTemplate, parseFile, rid, serialize, sessionPath, templatePath,
} from './core.js';
import { GitHub, blobSha, sync } from './sync.js';
import * as W from './workout.js';

const TABLE = { session: 'sessions', template: 'templates' };
const idOf = p => p.split('/').pop().slice(0, -5);

export class Store {
  constructor({ db, builtin, api = cfg => new GitHub(cfg), delay = 2500, now = () => new Date() }) {
    Object.assign(this, { db, builtin, api, delay, now });
    this.sessions = new Map(); this.templates = new Map(); this.library = emptyLibrary();
    this.deleted = []; this.bases = {}; this.github = { repo: '', token: '' };
    this.sync = { state: 'idle', message: '', last: null, pending: 0 };
    this.listeners = new Set(); this.queue = Promise.resolve();
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  async load() {
    for (const s of await this.db.all('sessions')) this.sessions.set(s.id, normSession(s));
    for (const t of await this.db.all('templates')) this.templates.set(t.id, normTemplate(t));
    const kv = k => this.db.get(k);
    this.library = normLibrary(await kv('library') || this.library);
    this.deleted = await kv('deleted') || []; this.bases = await kv('bases') || {};
    this.github = await kv('github') || this.github; this.sync.last = await kv('last') || null;
    this.rebuild();
    await this.count();
  }
  rebuild() { this.catalog = new Catalog(this.builtin, this.library); }

  // ---------- 查詢 ----------
  get active() { return [...this.sessions.values()].find(s => !s.done) || null; }
  get history() { return [...this.sessions.values()].filter(s => s.done).sort(byNewest); }
  get templateList() { return [...this.templates.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)); }
  last(ex) { return W.lastSets(this.history, ex); }
  recentExercises(limit = 15) {
    const ids = new Set(this.history.slice(0, 60).flatMap(s => s.entries.map(e => e.ex)));
    return [...ids].map(id => this.catalog.get(id)).filter(e => e && !e.hidden).slice(0, limit);
  }
  alternatives(entryId) {
    const s = this.need(), e = s.entries.find(x => x.id === entryId);
    const used = new Set(this.history.flatMap(h => h.entries.map(x => x.ex)));
    return e ? this.catalog.alternatives(e.ex, { exclude: s.entries.map(x => x.ex), used }) : [];
  }
  need() { const s = this.active; if (!s) throw new Error('目前沒有進行中的訓練'); return s; }
  ex(id) { const e = this.catalog.get(id); if (!e) throw new Error('找不到這個動作'); return e; }

  // ---------- 寫入 ----------
  // 所有寫入排隊執行，連續快速點按也不會互相蓋掉
  run(fn) { const p = this.queue.then(fn); this.queue = p.catch(() => {}); return p; }
  async put(kind, o, backup = true) {
    const v = (kind === 'session' ? normSession : normTemplate)({ ...o, updatedAt: this.now().getTime() });
    await this.db.write({ put: [[TABLE[kind], v]] });
    this[TABLE[kind]].set(v.id, v);
    this.emit(kind);
    if (backup) this.schedule();
    return v;
  }
  async drop(kind, id) {
    const path = (kind === 'session' ? sessionPath : templatePath)(id);
    // 有連接或曾經上傳過，就要記下刪除，否則下次同步會把它抓回來
    const deleted = this.bases[path] || this.github.token ? [...new Set([...this.deleted, path])] : this.deleted;
    await this.db.write({ del: [[TABLE[kind], id]], kv: { deleted } });
    this.deleted = deleted; this[TABLE[kind]].delete(id);
    this.emit(kind); this.schedule();
  }
  async putLibrary(change) {
    const v = normLibrary({ ...this.library, ...change, updatedAt: this.now().getTime() });
    await this.db.write({ kv: { library: v } });
    this.library = v; this.rebuild(); this.emit('library'); this.schedule();
  }

  // ---------- 訓練 ----------
  begin({ sessionId, templateId } = {}) {
    return this.run(() => {
      if (this.active) throw new Error('先結束目前的訓練');
      const from = sessionId && this.sessions.get(sessionId), template = templateId && this.templates.get(templateId);
      if ((sessionId && !from) || (templateId && !template)) throw new Error('找不到這份範本');
      return this.put('session', W.start({ from, template, now: this.now() }), false);
    });
  }
  change(fn) { return this.run(() => this.put('session', fn(this.need()), false)); }
  addExercise(exId) { return this.change(s => W.addEntry(s, this.ex(exId), this.last(exId), this.catalog.unitOf(exId))); }
  swapExercise(id, exId) { return this.change(s => W.swapEntry(s, id, this.ex(exId), this.last(exId), this.catalog.unitOf(exId))); }
  removeExercise(id) { return this.change(s => W.removeEntry(s, id)); }
  moveExercise(id, to) { return this.change(s => W.moveEntry(s, id, to)); }
  toggleSet(id, i) { return this.change(s => W.toggleSet(s, id, i, this.now())); }
  updateSet(id, i, v) { return this.change(s => W.updateSet(s, id, i, v)); }
  addSet(id) { return this.change(s => { const e = s.entries.find(x => x.id === id); return W.addSet(s, id, this.catalog.get(e?.ex), this.catalog.unitOf(e?.ex)); }); }
  removeSet(id, i) { return this.change(s => W.removeSet(s, id, i)); }
  setSplit(id, on) { return this.change(s => W.setSplit(s, id, on)); }
  // 放棄這次訓練。如果是補記舊紀錄，只結束編輯，不會刪掉原本的紀錄
  cancel() {
    return this.run(() => {
      const cur = this.need(), old = cur.end && W.finish(cur, { now: this.now() }).session;
      return old ? this.put('session', { ...old, end: cur.end }) : this.drop('session', cur.id);
    });
  }

  // updateValues、updateStructure 只在這次是從固定課表開始時有作用
  finish({ status, date, title, updateValues = false, updateStructure = false } = {}) {
    return this.run(async () => {
      const cur = this.need(), r = W.finish(cur, { status, date, title, now: this.now() });
      if (!r.session) { await this.drop('session', cur.id); return r; }
      const t = this.templates.get(cur.template);
      r.session = await this.put('session', r.session);
      if (t && (updateValues || updateStructure)) await this.put('template', W.updateTemplate(t, r.session, { values: updateValues, structure: updateStructure }));
      return r;
    });
  }

  // ---------- 歷史 ----------
  // 修改舊紀錄的某一組：fn 可直接使用 workout.js 的函式
  editPast(id, fn) {
    return this.run(() => {
      const s = this.sessions.get(id);
      if (!s?.done) throw new Error('找不到這筆紀錄');
      return this.put('session', { ...fn(s), id, done: true });
    });
  }
  resume(id) {
    return this.run(() => {
      if (this.active) throw new Error('先結束目前的訓練');
      const s = this.sessions.get(id);
      if (!s) throw new Error('找不到這筆紀錄');
      return this.put('session', { ...s, done: false }, false);
    });
  }
  removeSession(id) { return this.run(() => this.drop('session', id)); }

  // ---------- 課表 ----------
  createTemplate(name) { return this.run(() => this.put('template', W.newTemplate(name, this.now().getTime()))); }
  saveAsTemplate(sessionId, name) {
    return this.run(() => {
      const s = this.sessions.get(sessionId);
      if (!s) throw new Error('找不到這筆紀錄');
      return this.put('template', W.toTemplate(s, name || s.title, this.now().getTime()));
    });
  }
  // 編輯課表和編輯訓練用同一套函式：fn(像訓練一樣的物件) → 新的物件
  editTemplate(id, fn) {
    return this.run(() => {
      const t = this.templates.get(id);
      if (!t) throw new Error('找不到這份課表');
      const r = fn({ id: '2000-t', date: '2000-01-01', entries: t.entries });
      return this.put('template', { ...t, name: r.title || t.name, entries: r.entries });
    });
  }
  removeTemplate(id) { return this.run(() => this.drop('template', id)); }

  // ---------- 動作與設定 ----------
  setUnit(unit) { return this.run(() => this.putLibrary({ unit })); }
  // 身高和體重。weight 給 null 就是刪除那一天的紀錄
  saveBody({ height, date, weight, u = this.library.unit }) {
    return this.run(() => {
      const b = this.library.body, ok = (v, lo, hi, what) => { if (!(v >= lo && v <= hi)) throw new Error(`${what}請填 ${lo} 到 ${hi} 之間`); };
      if (height) ok(height, 80, 250, '身高（公分）');
      if (weight) ok(weight, ...(u === 'lb' ? [40, 900] : [20, 400]), `體重（${u}）`);
      const weights = date === undefined ? b.weights : [...b.weights.filter(x => x.date !== date), ...(weight ? [{ date, w: weight, u }] : [])];
      return this.putLibrary({ body: { height: height === undefined ? b.height : height, weights } });
    });
  }
  // 沒有 id 就是新增；有 id 就是修改（內建動作也可以改名、改分左右、隱藏）
  saveExercise(e) {
    return this.run(async () => {
      const name = String(e.name ?? '').trim(), old = e.id ? this.ex(e.id) : {}, same = this.catalog.find(name);
      if (!name) throw new Error('請填動作名稱');
      if (same && same.id !== e.id && !same.hidden && same.name === name) throw new Error('已經有同名的動作');
      const id = e.id || `c-${rid()}`, next = { ...old, ...e, name, id };
      await this.putLibrary({ exercises: [...this.library.exercises.filter(x => x.id !== id), next] });
      return this.catalog.get(id);
    });
  }
  importSessions({ sessions, newExercises }) {
    return this.run(async () => {
      const fresh = sessions.filter(s => !this.sessions.has(s.id));
      if (newExercises.length && fresh.length) await this.putLibrary({ exercises: [...this.library.exercises, ...newExercises.filter(e => !this.catalog.get(e.id))] });
      const paths = new Set(fresh.map(s => sessionPath(s.id))), deleted = this.deleted.filter(p => !paths.has(p));
      await this.db.write({ put: fresh.map(s => ['sessions', s]), kv: { deleted } });
      this.deleted = deleted;
      for (const s of fresh) this.sessions.set(s.id, s);
      this.emit('session'); this.schedule();
      return fresh.length;
    });
  }

  // ---------- 備份 ----------
  async connect(repo, token) {
    repo = String(repo).trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
    token = String(token || '').trim() || this.github.token;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('repo 格式是「帳號/名稱」');
    if (!token) throw new Error('請貼上金鑰');
    if (this.syncing) await this.syncing;
    await this.run(async () => {
      // 換 repo 就重新比對，避免把別的 repo 的狀態當成自己的
      if (repo !== this.github.repo) { this.bases = {}; this.deleted = []; }
      this.github = { repo, token };
      await this.db.write({ kv: { github: this.github, bases: this.bases, deleted: this.deleted } });
    });
    return this.backup();
  }
  disconnect() {
    return this.run(async () => {
      clearTimeout(this.timer);
      this.github = { ...this.github, token: '' };
      await this.db.write({ kv: { github: this.github } });
      this.setSync({ state: 'idle', message: '' });
    });
  }
  setSync(v) { Object.assign(this.sync, v); this.emit('sync'); }
  schedule() {
    clearTimeout(this.timer);
    this.count();
    if (this.github.token) this.timer = setTimeout(() => this.backup(), this.delay);
  }
  items() {
    return new Map([
      [LIB_PATH, serialize(this.library)],
      ...[...this.sessions.values()].filter(s => s.done).map(s => [sessionPath(s.id), serialize(s)]),
      ...[...this.templates.values()].map(t => [templatePath(t.id), serialize(t)]),
    ]);
  }
  async count() {
    let n = this.deleted.length;
    for (const [p, t] of this.items()) if ((p !== LIB_PATH || this.library.updatedAt) && this.bases[p] !== await blobSha(t)) n++;
    this.setSync({ pending: n });
  }
  // 同一時間只跑一個備份；進行中又被呼叫，就在結束後補跑一次
  backup() {
    clearTimeout(this.timer);
    if (!this.github.token) return Promise.resolve(null);
    if (this.syncing) { this.again = true; return this.syncing; }
    this.setSync({ state: 'busy', message: '' });
    this.syncing = (async () => {
      let r = null;
      try {
        r = await sync(this.api(this.github), this.port(), this.now);
        this.setSync({ state: 'ok', last: this.now().getTime(), message: r.bad.length ? `有 ${r.bad.length} 個雲端檔案讀不懂，已略過：${r.bad[0]}` : '' });
        await this.db.write({ kv: { last: this.sync.last } });
      } catch (e) { this.setSync({ state: 'error', message: e.message }); }
      await this.count();
      this.syncing = null;
      if (this.again) { this.again = false; this.schedule(); }
      return r;
    })();
    return this.syncing;
  }

  // sync.js 需要的讀寫介面
  local(p) { const k = kindOfPath(p); return k === 'library' ? this.library : this[TABLE[k]].get(idOf(p)); }
  untouched(p, expected) {
    const c = this.local(p);
    return c ? c.done !== false && serialize(c) === expected : expected === undefined && !this.deleted.includes(p);
  }
  port() {
    return {
      snapshot: () => this.run(() => ({
        items: this.items(), deleted: new Set(this.deleted), bases: { ...this.bases },
        active: new Set([...this.sessions.values()].filter(s => !s.done).map(s => sessionPath(s.id))),
      })),
      apply: (p, text, expected) => this.run(async () => {
        if (!this.untouched(p, expected)) return false;
        const o = parseFile(p, text), k = kindOfPath(p);
        if (k === 'library') { await this.db.write({ kv: { library: o } }); this.library = o; this.rebuild(); }
        else { await this.db.write({ put: [[TABLE[k], o]] }); this[TABLE[k]].set(o.id, o); }
        this.emit(k);
        return true;
      }),
      remove: (p, expected) => this.run(async () => {
        if (!this.untouched(p, expected)) return false;
        const k = kindOfPath(p);
        await this.db.write({ del: [[TABLE[k], idOf(p)]] });
        this[TABLE[k]].delete(idOf(p)); this.emit(k);
        return true;
      }),
      settle: ({ bases, dropped }) => this.run(async () => {
        for (const [p, sha] of bases) this.bases[p] = sha;
        for (const p of dropped) delete this.bases[p];
        this.deleted = this.deleted.filter(p => !dropped.includes(p));
        await this.db.write({ kv: { bases: this.bases, deleted: this.deleted } });
      }),
    };
  }
}
