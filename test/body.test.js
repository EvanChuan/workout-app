import test from 'node:test';
import assert from 'node:assert/strict';
import { LIB_PATH, merge, normLibrary, serialize } from '../js/core.js';
import { Store } from '../js/store.js';
import { bmi, exportSheets, workbook } from '../js/xlsx.js';
import { MemoryDB, builtin, catalog } from './helpers.js';

const lib = (body, updatedAt) => serialize(normLibrary({ exercises: [], body, updatedAt }));

test('身高體重：一天一筆、可刪除、超出範圍會拒絕', async () => {
  const db = new MemoryDB(), s = new Store({ db, builtin });
  await s.load();
  await s.saveBody({ height: 175, date: '2026-12-02', weight: 72 });
  await s.saveBody({ date: '2026-12-01', weight: 73 });
  await s.saveBody({ date: '2026-12-02', weight: 71.5 });
  assert.deepEqual(s.library.body, { height: 175, weights: [{ date: '2026-12-01', w: 73, u: 'kg' }, { date: '2026-12-02', w: 71.5, u: 'kg' }] });
  await assert.rejects(s.saveBody({ height: 1.75 }), /身高/);
  await assert.rejects(s.saveBody({ date: '2026-12-03', weight: 7 }), /體重/);
  await s.saveBody({ date: '2026-12-01', weight: null });
  const again = new Store({ db, builtin });
  await again.load();
  assert.equal(again.library.body.weights.length, 1);
  assert.equal(bmi(175, { w: 72.5, u: 'kg' }), 23.7);
});

test('舊的設定檔沒有身體資料也能讀；兩台裝置的體重會合併', () => {
  assert.deepEqual(normLibrary({ exercises: [] }).body, { height: null, weights: [] });
  const a = lib({ height: 175, weights: [{ date: '2026-12-01', w: 73 }, { date: '2026-12-02', w: 72 }] }, 1), b = lib({ weights: [{ date: '2026-12-02', w: 71 }, { date: '2026-12-03', w: 70 }] }, 2);
  const m = JSON.parse(merge(LIB_PATH, a, b).text).body;
  assert.equal(m.height, 175);
  assert.deepEqual(m.weights.map(x => x.w), [73, 71, 70]);
});

test('匯出：工作表內容正確，特殊字元不會弄壞檔案', async () => {
  const set = { type: 'work', u: 'kg', w: 60, r: 10, w2: null, r2: null, done: true, at: null, rest: 90 };
  const s = { id: '2026-12-01-a', date: '2026-12-01', title: '=1+1 <胸&背>\u0001', done: true, start: null, end: null, status: { energy: 4, note: '' }, entries: [{ ex: 'x', name: '怪動作', kind: 'reps', sets: [set, { ...set, w2: 50, r2: 8 }] }] };
  const sheets = exportSheets([s], catalog, { height: 175, weights: [] });
  assert.deepEqual(sheets[0].rows.map(r => r.at(-1)), [600, 1000]);
  const text = await workbook(sheets).text();
  assert.ok(text.includes('=1+1 &#60;胸&#38;背&#62;</t>'));
  assert.ok(!text.includes('<f>'));
});
