import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from './helpers.js';
import * as W from '../js/workout.js';
import { normSession, serialize } from '../js/core.js';

const at = (m, s = 0) => new Date(2026, 11, 25, 18, m, s);
const ex = id => catalog.get(id);
const BENCH = 'Barbell_Bench_Press_-_Medium_Grip', MACHINE = 'Machine_Bench_Press', LATERAL = 'One-Arm_Side_Laterals';
const past = (id, sets, date = '2026-12-18', extra = {}) => normSession({ id: `${date}-old`, date, done: true, entries: [{ ex: id, name: ex(id).name, sets: sets.map(([type, w, r]) => ({ type, w, r, done: true })) }], ...extra });
const brief = e => e.sets.map(s => `${s.type[0]}${s.w}x${s.r}${s.done ? '*' : ''}`).join(' ');
const BP = past(BENCH, [['warmup', 20, 15], ['work', 60, 10], ['work', 60, 10], ['work', 60, 8], ['cooldown', 30, 15]]);

test('照舊紀錄開始：組別、重量、次數照樣帶入，且不影響舊紀錄', () => {
  const before = serialize(BP);
  let s = W.start({ from: BP, now: at(0) });
  assert.equal(brief(s.entries[0]), 'w20x15 w60x10 w60x10 w60x8 c30x15');
  assert.deepEqual(s.entries[0].sets.map(x => x.type), ['warmup', 'work', 'work', 'work', 'cooldown']);
  s = W.updateSet(s, s.entries[0].id, 1, { w: 65 });
  assert.equal(serialize(BP), before);
  assert.notEqual(s.id, BP.id);
});

test('打勾自動算休息；取消、刪除後會重新計算', () => {
  let s = W.start({ from: BP, now: at(0) }); const id = s.entries[0].id;
  assert.equal(W.restNow(s, at(1)), null);
  s = W.toggleSet(s, id, 0, at(1)); s = W.toggleSet(s, id, 1, at(2, 30)); s = W.toggleSet(s, id, 2, at(5));
  assert.deepEqual(s.entries[0].sets.map(x => x.rest), [90, 150, null, null, null]);
  assert.equal(W.restNow(s, at(6, 5)), 65);
  s = W.toggleSet(s, id, 1);
  assert.deepEqual(s.entries[0].sets.map(x => x.rest), [240, null, null, null, null]);
  s = W.removeSet(s, id, 2);
  assert.equal(s.entries[0].sets[0].rest, null);
});

test('休息跨動作連續計算；超過一小時不算', () => {
  let s = W.start({ from: BP, now: at(0) });
  s = W.addEntry(s, ex(MACHINE), null, 'kg');
  s = W.toggleSet(s, s.entries[0].id, 0, at(1)); s = W.toggleSet(s, s.entries[1].id, 0, at(3));
  assert.equal(s.entries[0].sets[0].rest, 120);
  s = W.toggleSet(s, s.entries[1].id, 1, new Date(2026, 11, 25, 20, 0));
  assert.equal(s.entries[1].sets[0].rest, null);
});

test('更換動作：做完的保留，剩下的換成新動作並帶入它上次的重量', () => {
  let s = W.start({ from: BP, now: at(0) }); const id = s.entries[0].id;
  s = W.addEntry(s, ex(LATERAL), null, 'kg');
  s = W.toggleSet(s, id, 0, at(1)); s = W.toggleSet(s, id, 1, at(3));
  s = W.swapEntry(s, id, ex(MACHINE), W.lastSets([past(MACHINE, [['work', 45, 12], ['work', 50, 10]])], MACHINE), 'kg');
  assert.deepEqual(s.entries.map(e => e.name), ['槓鈴臥推', '坐姿推胸機', '啞鈴單手側平舉']);
  assert.equal(brief(s.entries[0]), 'w20x15* w60x10*');
  assert.equal(brief(s.entries[1]), 'w45x12 w50x10 cnullx10');
});

test('還沒開始就更換：整個換掉，不留空動作', () => {
  let s = W.start({ from: BP, now: at(0) });
  s = W.swapEntry(s, s.entries[0].id, ex('Pushups'), null, 'kg');
  assert.equal(s.entries.length, 1);
  assert.deepEqual(s.entries[0].sets.map(x => [x.type, x.w]), [['warmup', 0], ['work', 0], ['work', 0], ['work', 0], ['cooldown', 0]]);
});

test('調整順序', () => {
  let s = W.start({ now: at(0) });
  for (const id of [BENCH, MACHINE, LATERAL]) s = W.addEntry(s, ex(id), null, 'kg');
  s = W.moveEntry(s, s.entries[2].id, 0);
  assert.deepEqual(s.entries.map(e => e.ex), [LATERAL, BENCH, MACHINE]);
  s = W.moveEntry(s, s.entries[0].id, 99);
  assert.equal(s.entries[2].ex, LATERAL);
  s = W.moveEntry(s, s.entries[0].id, -1);
  assert.equal(s.entries[0].ex, BENCH);
});

test('左右分開：預設值、切換、記憶上次的選擇', () => {
  let s = W.addEntry(W.start({ now: at(0) }), ex(LATERAL), null, 'kg'); const id = s.entries[0].id;
  assert.equal(s.entries[0].split, true);
  s = W.updateSet(s, id, 0, { w: 8, r: 12, w2: 8, r2: 11 }); s = W.toggleSet(s, id, 0, at(1));
  assert.equal(W.stats(s).sets, 1);
  assert.equal(W.stats(s).volume, 8 * 12 + 8 * 11);
  assert.equal(W.setText(s.entries[0].sets[0], 'reps'), '左 8kg × 12　右 8kg × 11');
  let b = W.start({ from: BP, now: at(0) });
  b = W.setSplit(b, b.entries[0].id, true);
  assert.deepEqual([b.entries[0].sets[1].w2, b.entries[0].sets[1].r2], [60, 10]);
  b = W.toggleSet(b, b.entries[0].id, 1, at(1));
  const done = W.finish(b, { now: at(9) }).session;
  assert.equal(W.addEntry(W.start({ now: at(0) }), ex(BENCH), W.lastSets([done], BENCH), 'kg').entries[0].split, true);
  assert.equal(W.setSplit(b, b.entries[0].id, false).entries[0].sets[0].r2, null);
});

test('結束：只保留打勾的組；全部沒做則沒有紀錄', () => {
  let s = W.addEntry(W.start({ from: BP, now: at(0) }), ex(MACHINE), null, 'kg');
  assert.deepEqual(W.finish(s), { session: null, skipped: 8 });
  s = W.toggleSet(s, s.entries[0].id, 1, at(3)); s = W.toggleSet(s, s.entries[0].id, 2, at(5));
  const r = W.finish(s, { status: { energy: 4, soreness: 9 }, now: at(54) });
  assert.equal(r.skipped, 6);
  assert.equal(r.session.entries.length, 1);
  assert.deepEqual(r.session.status, { energy: 4, soreness: null, sleep: null, note: '' });
  assert.deepEqual(W.stats(r.session), { exercises: 1, sets: 2, planned: 2, volume: 1200, avgRest: 120, minutes: 54 });
});

test('更新課表：數字與項目順序各自獨立', () => {
  const t = W.toTemplate({ entries: [...BP.entries, ...past(MACHINE, [['work', 40, 12]]).entries] }, '推日 A');
  let s = W.start({ template: t, now: at(0) });
  assert.equal(s.template, t.id);
  const [a, b] = s.entries;
  s = W.updateSet(s, a.id, 1, { w: 65, r: 9 }); s = W.toggleSet(s, a.id, 1, at(1));
  s = W.swapEntry(s, b.id, ex('Butterfly'), null, 'kg'); s = W.moveEntry(s, s.entries[1].id, 0);
  s = W.toggleSet(s, s.entries[0].id, 0, at(4));
  const f = W.finish(s, { now: at(9) }).session;
  const v = W.updateTemplate(t, f, { values: true });
  assert.deepEqual(v.entries.map(e => e.ex), [BENCH, MACHINE]);
  assert.equal(brief(v.entries[0]), 'w20x15 w65x9 w60x10 w60x8 c30x15');
  const o = W.updateTemplate(t, f, { values: false, structure: true });
  assert.deepEqual(o.entries.map(e => e.ex), ['Butterfly', BENCH]);
  assert.equal(brief(o.entries[1]), 'w20x15 w60x10 w60x10 w60x8 c30x15');
  assert.ok(o.entries.every(e => e.sets.every(x => !x.done && !x.at)));
});

test('磅換算、計時動作不計訓練量、不能打勾 0 次', () => {
  let s = W.addEntry(W.start({ now: at(0) }), ex('Plank'), null, 'kg');
  assert.equal(s.entries[0].kind, 'time');
  const id = s.entries[0].id;
  s = W.updateSet(s, id, 0, { r: 0 });
  assert.throws(() => W.toggleSet(s, id, 0), /次數/);
  s = W.toggleSet(s, id, 1, at(1));
  assert.equal(W.stats(s).volume, 0);
  assert.equal(W.stats(past(BENCH, [['work', 100, 1]], '2026-12-01', {})).volume, 100);
  assert.equal(Math.round(W.convert(100, 'lb', 'kg')), 45);
});

test('正規化可重複執行，內容不變', () => {
  for (const s of [BP, W.start({ from: BP, now: at(0) })]) assert.equal(serialize(normSession(JSON.parse(serialize(s)))), serialize(s));
});
