import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from './helpers.js';
import { buildImport, detectOrder, guessMapping, parseCSV, parseDate, parseNum } from '../js/csv.js';

const run = (text, o = {}) => { const c = parseCSV(text); return buildImport(c, guessMapping(c.headers), { catalog, now: 1, ...o }); };

test('引號、換行、BOM、分號', () => {
  assert.deepEqual(parseCSV('\uFEFFa;b\r\n"x;1";"he said ""hi""\nok"\r\n\r\n').rows, [['x;1', 'he said "hi"\nok']]);
});
test('日期格式', () => {
  const d = (v, o) => parseDate(v, o)?.date;
  assert.equal(d('2026-12-25'), '2026-12-25');
  assert.equal(d('12/11/2026 5:30 PM'), '2026-12-11');
  assert.equal(d('12/11/2026', 'dmy'), '2026-11-12');
  assert.equal(d('Dec 25, 2026 at 5:30 PM'), '2026-12-25');
  assert.equal(d('Friday, 25 December 2026'), '2026-12-25');
  assert.equal(d('2026年12月25日 下午5:30'), '2026-12-25');
  assert.equal(new Date(parseDate('2026年12月25日 下午5:30').iso).getHours(), 17);
  assert.equal(parseDate('2026-12-25T10:00:00Z').iso, '2026-12-25T10:00:00.000Z');
  assert.equal(parseDate('2026-12-25 10:00:00 +0800').iso, '2026-12-25T02:00:00.000Z');
  for (const bad of ['', 'abc', '2026-02-31', '13/13/2026']) assert.equal(parseDate(bad), null);
  assert.equal(detectOrder(['25/12/2026']), 'dmy'); assert.equal(detectOrder(['12/25/2026']), 'mdy'); assert.equal(detectOrder(['1/2/2026']), null);
});
test('數字', () => assert.deepEqual(['62,5', '1,250.5', '60 kg', '', 'x'].map(parseNum), [62.5, 1250.5, 60, null, null]));
test('一列一組，含單位、暖身、未知動作', () => {
  const r = run('Date,Workout Name,Exercise Name,Set Number,Set Type,Reps,Weight (lb)\n2026-12-01 18:00:00,Push,Bench Press,1,Warm Up,12,45\n2026-12-01 18:05:00,Push,Bench Press,2,Normal,10,135\n2026-12-01 18:20:00,Push,Mystery Press,1,Normal,8,50\nbad,Push,Bench Press,1,Normal,5,5\n');
  assert.equal(r.sessions.length, 1); assert.equal(r.sets, 3);
  const s = r.sessions[0];
  assert.deepEqual(s.entries.map(e => e.name), ['槓鈴臥推', 'Mystery Press']);
  assert.deepEqual(s.entries[0].sets.map(x => [x.type, x.w, x.u, x.r]), [['warmup', 45, 'lb', 12], ['work', 135, 'lb', 10]]);
  assert.equal(r.newExercises.length, 1);
  assert.deepEqual(r.skipped, [{ row: 4, why: '日期看不懂' }]);
});
test('一列多組、計時動作、重複匯入 id 相同', () => {
  const text = 'date,exercise,sets,reps,weight,duration\n2026-12-01,Lat Pulldown,3,10,50kg,\n2026-12-01,Plank,,,,1:30\n';
  const r = run(text);
  assert.equal(r.sessions[0].entries[0].sets.length, 3);
  assert.deepEqual([r.sessions[0].entries[1].kind, r.sessions[0].entries[1].sets[0].r], ['time', 90]);
  assert.equal(r.sessions[0].id, run(text).sessions[0].id);
});
