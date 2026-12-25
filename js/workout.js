// 訓練流程。每個函式都回傳新的物件，不修改傳入的資料
import { byNewest, localDate, normSession, normTemplate, rid } from './core.js';

const copy = o => structuredClone(o);
const MAX_REST = 3600; // 超過一小時就不算組間休息

const planned = s => ({ ...s, done: false, at: null, rest: null });
const plan = entries => copy(entries).map(e => ({ ...e, id: rid(), sets: e.sets.map(planned) }));
const edit = (session, fn) => { const s = copy(session); fn(s); return normSession(refreshRest(s)); };
const entry = (s, id) => { const e = s.entries.find(x => x.id === id); if (!e) throw new Error('找不到這個動作'); return e; };
const setAt = (s, id, i) => { const x = entry(s, id).sets[i]; if (!x) throw new Error('找不到這一組'); return x; };

// ---------- 開始 ----------
export function start({ from = null, template = null, title, now = new Date() } = {}) {
  const src = from || template;
  return normSession({
    id: `${localDate(now)}-${rid()}`, date: localDate(now), start: now, title: title ?? template?.name ?? from?.title ?? '',
    template: template?.id ?? from?.template ?? null, entries: src ? plan(src.entries) : [], updatedAt: now.getTime(),
  });
}

// ---------- 預填 ----------
export function lastSets(sessions, ex, excludeId) {
  for (const s of [...sessions].sort(byNewest)) {
    if (s.id === excludeId) continue;
    const mine = s.entries.filter(e => e.ex === ex), sets = mine.flatMap(e => e.sets.filter(x => x.done));
    // 匯入的紀錄沒有左右資訊，不拿來當依據
    if (sets.length) return { date: s.date, sets, split: s.source === 'import' ? null : mine.at(-1).split };
  }
  return null;
}
const blank = (ex, u, type = 'work') => ({ type, u, w: ex.equipment === '徒手' ? 0 : null, r: ex.kind === 'time' ? 30 : 10 });

// types：要幾組、各是什麼組別；沒指定就照上次，連上次都沒有就 3 組正式組
export function prefill(ex, last, u, types) {
  const prev = last?.sets || [];
  if (!types) return prev.length ? prev.map(planned) : [0, 1, 2].map(() => blank(ex, u));
  const used = {};
  return types.map(type => {
    const same = prev.filter(x => x.type === type), i = used[type] = (used[type] ?? -1) + 1;
    const src = same[Math.min(i, same.length - 1)] || (type === 'work' ? prev.at(-1) : null);
    return src ? { ...planned(src), type } : blank(ex, u, type);
  });
}
const makeEntry = (ex, last, sets) => ({ id: rid(), ex: ex.id, name: ex.name, kind: ex.kind, split: last?.split ?? !!ex.split, sets });

// ---------- 調整清單 ----------
export const addEntry = (session, ex, last, u) => edit(session, s => { s.entries.push(makeEntry(ex, last, prefill(ex, last, u))); });
export const removeEntry = (session, id) => edit(session, s => { entry(s, id); s.entries = s.entries.filter(e => e.id !== id); });
export const moveEntry = (session, id, to) => edit(session, s => {
  const from = s.entries.indexOf(entry(s, id)), [e] = s.entries.splice(from, 1);
  s.entries.splice(Math.max(0, Math.min(to, s.entries.length)), 0, e);
});
// 更換動作：做完的組留在原動作，沒做的組換成新動作
export const swapEntry = (session, id, ex, last, u) => edit(session, s => {
  const i = s.entries.indexOf(entry(s, id)), old = s.entries[i];
  const done = old.sets.filter(x => x.done), left = old.sets.filter(x => !x.done);
  const next = makeEntry(ex, last, prefill(ex, last, u, (left.length ? left : [{ type: 'work' }]).map(x => x.type)));
  s.entries.splice(i, 1, ...(done.length ? [{ ...old, sets: done }] : []), next);
});

// ---------- 記錄每組 ----------
export const updateSet = (session, id, i, change) => edit(session, s => {
  const x = setAt(s, id, i);
  for (const k of ['type', 'u', 'w', 'r', 'w2', 'r2']) if (k in change) x[k] = change[k];
});
export const addSet = (session, id, ex, u) => edit(session, s => {
  const e = entry(s, id), src = e.sets.at(-1);
  e.sets.push(src ? planned(src) : blank(ex || {}, u || 'kg'));
});
export const removeSet = (session, id, i) => edit(session, s => { setAt(s, id, i); entry(s, id).sets.splice(i, 1); });
export const setSplit = (session, id, on) => edit(session, s => {
  const e = entry(s, id);
  if (e.split === !!on) return;
  e.split = !!on;
  for (const x of e.sets) { x.w2 = on ? x.w : null; x.r2 = on ? x.r : null; }
});
// 打勾＝完成並開始計時；再按一次取消
export const toggleSet = (session, id, i, now = new Date()) => edit(session, s => {
  const x = setAt(s, id, i);
  if (!x.done && !x.r && !x.r2) throw new Error('請先填次數或秒數');
  x.done = !x.done;
  x.at = x.done ? now.toISOString() : null;
});

// ---------- 休息時間 ----------
// 一律由完成時間推算，所以取消、刪除、改順序之後都不會出錯。跨動作也連續計算
function refreshRest(s) {
  const done = s.entries.flatMap(e => e.sets).filter(x => x.done && x.at).sort((a, b) => a.at.localeCompare(b.at));
  done.forEach((x, i) => {
    const sec = done[i + 1] ? Math.round((new Date(done[i + 1].at) - new Date(x.at)) / 1000) : null;
    x.rest = sec !== null && sec <= MAX_REST ? sec : null;
  });
  return s;
}
export function restNow(session, now = new Date()) {
  const last = session.entries.flatMap(e => e.sets).map(x => x.at).filter(Boolean).sort().at(-1);
  const sec = last ? Math.max(0, Math.floor((now - new Date(last)) / 1000)) : null;
  return sec !== null && sec <= MAX_REST ? sec : null;
}

// ---------- 統計 ----------
const LB = 0.45359237;
export const convert = (w, from, to) => (from === to ? w : from === 'lb' ? w * LB : w / LB);
export function stats(session, to = 'kg') {
  let sets = 0, planned = 0, volume = 0;
  const rests = [];
  for (const e of session.entries) for (const x of e.sets) {
    planned++;
    if (!x.done) continue;
    sets++;
    if (x.rest !== null) rests.push(x.rest);
    if (e.kind !== 'time') volume += convert((x.w || 0) * x.r + (x.w2 || 0) * (x.r2 || 0), x.u, to);
  }
  const minutes = session.start && session.end ? Math.round((new Date(session.end) - new Date(session.start)) / 60000) : null;
  return {
    exercises: session.entries.length, sets, planned, volume: Math.round(volume),
    avgRest: rests.length ? Math.round(rests.reduce((a, b) => a + b, 0) / rests.length) : null,
    minutes: minutes !== null && minutes >= 0 && minutes < 1440 ? minutes : null,
  };
}

// ---------- 結束 ----------
// 沒打勾的組不列入紀錄；skipped 讓畫面能先提醒使用者。一組都沒做時 session 為 null
export function finish(session, { status, date, title, now = new Date() } = {}) {
  const s = copy(session);
  const skipped = s.entries.flatMap(e => e.sets).filter(x => !x.done).length;
  s.entries = s.entries.map(e => ({ ...e, sets: e.sets.filter(x => x.done) })).filter(e => e.sets.length);
  if (!s.entries.length) return { session: null, skipped };
  Object.assign(s, { done: true, status: { ...s.status, ...status }, date: date ?? s.date, title: title ?? s.title });
  // 補記舊紀錄時保留原本的結束時間
  if (!s.end || s.date === localDate(now)) s.end = now.toISOString();
  return { session: normSession(s), skipped };
}

// ---------- 課表 ----------
export const toTemplate = (src, name, now = Date.now()) => normTemplate({ id: `t-${rid()}`, name, entries: plan(src.entries), updatedAt: now });
export const newTemplate = (name, now = Date.now()) => normTemplate({ id: `t-${rid()}`, name, entries: [], updatedAt: now });

// values：把今天的重量和次數寫回課表。structure：把動作項目和順序也換成今天的
export function updateTemplate(template, session, { values = true, structure = false } = {}) {
  const t = copy(template), pool = copy(session.entries);
  const take = (list, ex) => { const i = list.findIndex(e => e.ex === ex); return i < 0 ? null : list.splice(i, 1)[0]; };
  if (structure) {
    const old = copy(t.entries);
    t.entries = session.entries.map(e => take(old, e.ex) || { ...copy(e), id: rid() });
  }
  if (values) for (const e of t.entries) {
    const today = take(pool, e.ex);
    if (!today) continue;
    e.split = today.split;
    const seen = {};
    e.sets = e.sets.map(x => {
      const same = today.sets.filter(y => y.done && y.type === x.type), i = seen[x.type] = (seen[x.type] ?? -1) + 1;
      const y = same[i];
      if (y) return { ...x, u: y.u, w: y.w, r: y.r, w2: y.w2, r2: y.r2 };
      return today.split ? { ...x, w2: x.w2 ?? x.w, r2: x.r2 ?? x.r } : { ...x, w2: null, r2: null };
    });
  }
  return normTemplate(t);
}

// ---------- 顯示文字 ----------
export const TYPE_NAME = { warmup: '暖身', work: '正式', cooldown: '冷卻' };
export const clock = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export function setText(x, kind) {
  const one = (w, r) => { const n = kind === 'time' ? `${r} 秒` : r; return w === null ? `重量待填 × ${n}` : w ? `${w}${x.u} × ${n}` : kind === 'time' ? n : `自重 × ${n}`; };
  return x.r2 === null ? one(x.w, x.r) : `左 ${one(x.w, x.r)}　右 ${one(x.w2, x.r2)}`;
}
