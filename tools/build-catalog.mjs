// 產生 data/catalog.json
// 用法：node tools/build-catalog.mjs <free-exercise-db 的 dist/exercises.json>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const here = f => new URL(f, import.meta.url);
const src = JSON.parse(readFileSync(process.argv[2], 'utf8')).filter(x => ['strength', 'powerlifting'].includes(x.category));
const GROUP = {
  chest: '胸', lats: '背', 'middle back': '背', 'lower back': '背', traps: '背', shoulders: '肩', neck: '其他',
  quadriceps: '腿', hamstrings: '腿', glutes: '腿', calves: '腿', abductors: '腿', adductors: '腿',
  biceps: '手臂', triceps: '手臂', forearms: '手臂', abdominals: '核心',
};
const EQUIP = { barbell: '槓鈴', 'e-z curl bar': '槓鈴', dumbbell: '啞鈴', machine: '機械', cable: '滑輪', 'body only': '徒手', kettlebells: '壺鈴', bands: '彈力帶' };

const zh = new Map();
for (const line of readFileSync(here('zh.tsv'), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [id, name, flags = '', aliases = ''] = line.split('\t');
  if (zh.has(id)) throw new Error(`重複：${id}`);
  zh.set(id, { name, flags, aliases: aliases.split('|').filter(Boolean), group: line.split('\t').slice(4).find(Boolean) });
}

// 直線分隔的小表格：zh-more.tsv 是較少用動作的中文名稱，images.tsv 是常用動作的示意圖
const table = f => readFileSync(here(f), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.split('|'));
const more = new Map(), images = new Map(table('images.tsv'));
for (const [id, name, img] of table('zh-more.tsv')) {
  if (zh.has(id) || more.has(id)) throw new Error(`重複：${id}`);
  more.set(id, name);
  if (img) images.set(id, img);
}

const out = src.map(x => {
  const t = zh.get(x.id), rare = more.get(x.id);
  zh.delete(x.id); more.delete(x.id);
  if (!t && !rare) throw new Error(`沒有中文名稱：${x.id}`);
  const e = { id: x.id, name: t?.name || rare, en: x.name, group: t?.group || GROUP[x.primaryMuscles[0]], muscle: x.primaryMuscles[0], equipment: EQUIP[x.equipment] || '其他' };
  // 沒有翻譯的動作，從英文名稱推測是否分左右
  if (t ? t.flags.includes('S') : /\b(one|single)[- ](arm|leg|legged)\b/i.test(x.name)) e.split = true;
  if (t?.flags.includes('T')) e.kind = 'time';
  if (t) e.common = true;
  if (t?.aliases.length) e.aliases = t.aliases;
  return e;
});
if (zh.size || more.size) throw new Error(`來源找不到：${[...zh.keys(), ...more.keys()].join(', ')}`);
out.push(...JSON.parse(readFileSync(here('extra.json'), 'utf8')).map(e => ({ ...e, common: true })));

const dup = (list, what) => { const s = new Set(); for (const v of list) { if (s.has(v)) throw new Error(`${what}重複：${v}`); s.add(v); } };
dup(out.map(e => e.id), 'id');
dup(out.map(e => e.name), '中文名稱');
for (const e of out) {
  const img = images.get(e.id);
  images.delete(e.id);
  if (!img) continue;
  e.img = img.replace('~', '');
  if (img.endsWith('~')) e.near = true;
  for (const d of ['', 's/']) if (!existsSync(here(`../img/${d}${e.img}.webp`))) throw new Error(`沒有圖檔：${e.img}`);
}
if (images.size) throw new Error(`示意圖對不到動作：${[...images.keys()].join(', ')}`);
out.sort((a, b) => (b.common || 0) - (a.common || 0)); // 常用在前，其餘維持來源順序
writeFileSync(here('../data/catalog.json'), `[\n${out.map(e => JSON.stringify(e)).join(',\n')}\n]\n`);
console.log(`${out.length} 個動作，其中 ${out.filter(e => e.common).length} 個常用，${out.filter(e => e.img).length} 個有示意圖，${out.filter(e => e.split).length} 個分左右`);
