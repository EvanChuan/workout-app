import test from 'node:test';
import assert from 'node:assert/strict';
import { builtin, catalog } from './helpers.js';
import { existsSync } from 'node:fs';
import { Catalog, MUSCLE } from '../js/catalog.js';
import { EQUIPMENT, GROUPS, normLibrary, okId } from '../js/core.js';

test('內建資料完整', () => {
  assert.ok(builtin.length > 600);
  assert.equal(new Set(builtin.map(e => e.id)).size, builtin.length);
  for (const e of builtin) assert.ok(okId(e.id) && e.name && GROUPS.includes(e.group) && EQUIPMENT.includes(e.equipment), e.id);
  assert.ok(builtin.filter(e => e.common).length >= 150);
  for (const e of builtin) assert.ok(/[\u4e00-\u9fff]/.test(e.name) && e.en && MUSCLE[e.muscle], `${e.id} 要有中英文名稱和肌群`);
  for (const e of builtin.filter(x => x.img)) for (const d of ['', 's/']) assert.ok(existsSync(new URL(`../img/${d}${e.img}.webp`, import.meta.url)), e.img);
});
test('中英文搜尋與篩選', () => {
  assert.equal(catalog.search({ q: '槓鈴臥推' })[0].name, '槓鈴臥推');
  assert.equal(catalog.search({ q: 'bench press' })[0].name, '槓鈴臥推');
  assert.equal(catalog.find('Lat Pulldown (Cable)').name, '滑輪下拉');
  assert.ok(catalog.search({ group: '胸', equipment: '機械' }).every(e => e.group === '胸' && e.equipment === '機械'));
  assert.ok(catalog.search({ q: 'landmine' }).length > 0);
  assert.equal(catalog.search({ q: '土耳其起身' })[0].equipment, '壺鈴');
  assert.ok(catalog.search({ q: 'pullup' }).some(e => e.id === 'Pullups'));
  const r = catalog.search({ q: '胸 啞鈴' });
  assert.ok(r.length > 5 && r.some(e => e.id === 'Dumbbell_Flyes'));
  assert.match(catalog.search({ q: '腿' })[0].name, /腿/, '名稱符合的排在部位符合的前面');
});
test('替代動作：同部位、做過的優先、排除清單內的', () => {
  const id = catalog.find('槓鈴臥推').id, used = new Set(['Butterfly']);
  const r = catalog.alternatives(id, { used, exclude: ['Dumbbell_Bench_Press'] });
  assert.equal(r[0].id, 'Butterfly');
  assert.ok(r.every(e => e.group === '胸' && e.id !== id && e.id !== 'Dumbbell_Bench_Press'));
});
test('自訂與覆寫', () => {
  const c = new Catalog(builtin, normLibrary({ unit: 'lb', exercises: [{ id: 'Butterfly', name: '夾胸', group: '胸', equipment: '機械', unit: 'kg' }, { id: 'c-1', name: '我的機台', group: '背', hidden: true }] }));
  assert.equal(c.get('Butterfly').name, '夾胸');
  assert.equal(c.find('pec deck').id, 'Butterfly');
  assert.deepEqual([c.unitOf('Butterfly'), c.unitOf('Leg_Press')], ['kg', 'lb']);
  assert.equal(c.search({ q: '我的機台' }).length, 0);
  assert.equal(c.search({ q: '我的機台', hidden: true }).length, 1);
});
