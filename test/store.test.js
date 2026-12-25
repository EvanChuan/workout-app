import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitHub, MemoryDB, builtin } from './helpers.js';
import { Store } from '../js/store.js';
import { blobSha } from '../js/sync.js';
import * as W from '../js/workout.js';

const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
let clock = Date.UTC(2026, 11, 25, 10);
const now = () => new Date(clock += 1000);
async function device(gh, db = new MemoryDB(), connect = true) {
  const s = new Store({ db, builtin, api: gh?.api, delay: 1e8, now });
  await s.load();
  if (gh && connect) { await s.connect('https://github.com/me/data.git', 'good'); assert.equal(s.sync.state, 'ok', s.sync.message); }
  return s;
}
async function train(s, w = 60) {
  await s.begin(); await s.addExercise(BENCH);
  const id = s.active.entries[0].id;
  await s.updateSet(id, 0, { w }); await s.toggleSet(id, 0); await s.toggleSet(id, 1);
  return (await s.finish({ status: { energy: 4 } })).session;
}
const sessionFiles = gh => [...gh.files.keys()].filter(p => p.startsWith('sessions/'));

test('git 雜湊與 GitHub 一致', async () => assert.equal(await blobSha('hello\n'), 'ce013625030ba8dba906f756967f9e9ca394464a'));

test('快速連點不會遺失；關掉重開會接續', async () => {
  const db = new MemoryDB(), s = await device(null, db);
  await s.begin(); await s.addExercise(BENCH);
  const id = s.active.entries[0].id;
  await Promise.all([s.toggleSet(id, 0), s.toggleSet(id, 1), s.addSet(id), s.toggleSet(id, 2)]);
  const again = await device(null, db);
  assert.deepEqual(again.active.entries[0].sets.map(x => x.done), [true, true, true, false]);
  await assert.rejects(again.begin(), /先結束/);
});

test('完整流程：訓練 → 備份 → 新手機還原', async () => {
  const gh = new FakeGitHub(), a = await device(gh);
  const done = await train(a);
  const t = await a.saveAsTemplate(done.id, '推日 A');
  await a.saveExercise({ name: '健身房機台', group: '胸', equipment: '機械' });
  assert.equal(a.sync.state, 'ok'); await a.backup();
  assert.equal(a.sync.pending, 0);
  const b = await device(gh);
  assert.equal(b.history[0].id, done.id);
  assert.equal(b.templates.get(t.id).name, '推日 A');
  assert.ok(b.catalog.find('健身房機台'));
  assert.equal(b.last(BENCH).sets[0].w, 60);
  const n = gh.n; await a.backup(); await b.backup();
  assert.equal(gh.n, n, '沒有變更就不應該產生 commit');
});

test('進行中不上傳；取消後不留紀錄', async () => {
  const gh = new FakeGitHub(), a = await device(gh);
  await a.begin(); await a.addExercise(BENCH); await a.backup();
  assert.equal(sessionFiles(gh).length, 0);
  await a.cancel(); assert.equal(a.sessions.size, 0);
});

test('補記舊紀錄時取消，不會刪掉原紀錄', async () => {
  const a = await device(null), done = await train(a);
  await a.resume(done.id); await a.addExercise('Butterfly'); await a.cancel();
  assert.equal(a.history[0].entries.length, 1);
  assert.equal(a.history[0].end, done.end);
});

test('刪除會同步到另一台，且不會復活', async () => {
  const gh = new FakeGitHub(), a = await device(gh), done = await train(a); await a.backup();
  const b = await device(gh); assert.equal(b.history.length, 1);
  await a.removeSession(done.id); await a.backup();
  assert.equal(sessionFiles(gh).length, 1 - 1);
  // 雲端只剩空清單時採保守策略：另一台不跟著刪，改為重新上傳
  await b.backup(); assert.equal(b.history.length, 1);
  await train(b); await b.backup();
  await b.removeSession(done.id); await b.backup(); await a.backup();
  assert.ok(!a.sessions.has(done.id)); assert.ok(!b.sessions.has(done.id));
});

test('兩台都改同一筆：新的為準，舊的另存', async () => {
  const gh = new FakeGitHub(), a = await device(gh), { id } = await train(a); await a.backup();
  const b = await device(gh), e = a.sessions.get(id).entries[0].id;
  await a.editPast(id, s => W.updateSet(s, e, 0, { w: 70 }));
  await b.editPast(id, s => W.updateSet(s, e, 0, { w: 80 }));
  await a.backup(); await b.backup(); await a.backup();
  for (const s of [a, b]) assert.equal(s.sessions.get(id).entries[0].sets[0].w, 80);
  const saved = [...gh.files].filter(([p]) => p.startsWith('conflicts/'));
  assert.equal(saved.length, 1); assert.match(saved[0][1], /"w": 70/);
});

test('上傳途中被別台搶先寫入會自動重試', async () => {
  const gh = new FakeGitHub(), a = await device(gh), b = await device(gh);
  await train(a); await train(b);
  let p; gh.beforePatch = () => gh.write('note.md', 'x');
  await a.backup(); await b.backup(); await p;
  assert.equal(a.sync.state, 'ok'); assert.equal(sessionFiles(gh).length, 2); assert.ok(gh.files.has('note.md'));
});

test('同步期間繼續修改，修改不會被蓋掉', async () => {
  const gh = new FakeGitHub(), a = await device(gh), { id } = await train(a), e = a.sessions.get(id).entries[0].id;
  let edit; gh.beforePatch = () => { edit = a.editPast(id, s => W.updateSet(s, e, 0, { w: 99 })); };
  await a.backup(); await edit;
  assert.equal(a.sessions.get(id).entries[0].sets[0].w, 99);
  await a.backup();
  assert.match(gh.files.get(sessionFiles(gh)[0]), /"w": 99/); assert.equal(a.sync.pending, 0);
});

test('公開 repo、壞金鑰、離線：不上傳、資料仍在', async () => {
  const gh = new FakeGitHub(); gh.private = false;
  const a = await device(null); a.api = gh.api; await train(a);
  await a.connect('me/data', 'good'); assert.match(a.sync.message, /公開/); assert.equal(sessionFiles(gh).length, 0);
  gh.private = true; await a.connect('me/data', 'bad'); assert.match(a.sync.message, /金鑰無效/);
  await a.connect('me/data', 'good'); await train(a);
  gh.failNext = 'offline'; await a.backup(); assert.equal(a.sync.state, 'error'); assert.equal(a.sync.pending, 1);
  await a.backup(); assert.equal(sessionFiles(gh).length, 2);
});

test('雲端壞檔案：略過，不套用也不覆蓋', async () => {
  const gh = new FakeGitHub(); gh.write('sessions/2026/2026-01-01-bad.json', '{oops'); gh.write('templates/t-x.json', '{"id":"other"}');
  const a = await device(gh);
  assert.match(a.sync.message, /2 個雲端檔案/); assert.equal(a.sessions.size, 0);
  assert.equal(gh.files.get('sessions/2026/2026-01-01-bad.json'), '{oops');
});

test('從課表開始並更新課表；大量匯入只有一個 commit', async () => {
  const gh = new FakeGitHub(), a = await device(gh), t = await a.saveAsTemplate((await train(a)).id, '推日');
  await a.begin({ templateId: t.id }); const id = a.active.entries[0].id;
  await a.updateSet(id, 0, { w: 65 }); await a.toggleSet(id, 0); await a.finish({ updateValues: true });
  assert.equal(a.templates.get(t.id).entries[0].sets[0].w, 65);
  await a.editTemplate(t.id, s => W.addEntry(s, a.ex('Leg_Press'), null, 'kg'));
  assert.equal(a.templates.get(t.id).entries.length, 2);
  await a.backup();
  const many = Array.from({ length: 450 }, (_, i) => ({ ...a.history[0], id: `2025-x${i}`, date: '2025-01-01' }));
  assert.equal(await a.importSessions({ sessions: many, newExercises: [] }), 450);
  assert.equal(await a.importSessions({ sessions: many, newExercises: [] }), 0);
  const before = gh.log.filter(l => l === 'POST /git/commits').length; await a.backup();
  assert.equal(gh.log.filter(l => l === 'POST /git/commits').length - before, 1);
  assert.equal(sessionFiles(gh).length, 452);
});
