// 動作資料庫：內建清單加上使用者自訂，提供查詢、搜尋、替代建議
export const normName = s => String(s ?? '').toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim();

export const MUSCLE = {
  chest: ['胸大肌', 'Chest'], lats: ['背闊肌', 'Lats'], 'middle back': ['中背', 'Middle back'], 'lower back': ['下背', 'Lower back'], traps: ['斜方肌', 'Traps'],
  shoulders: ['肩膀（三角肌）', 'Shoulders'], neck: ['頸部', 'Neck'], quadriceps: ['大腿前側（股四頭肌）', 'Quadriceps'], hamstrings: ['大腿後側（腿後肌）', 'Hamstrings'],
  glutes: ['臀部', 'Glutes'], calves: ['小腿', 'Calves'], abductors: ['臀部外側（髖外展）', 'Abductors'], adductors: ['大腿內側（髖內收）', 'Adductors'],
  biceps: ['二頭肌', 'Biceps'], triceps: ['三頭肌', 'Triceps'], forearms: ['前臂', 'Forearms'], abdominals: ['腹肌', 'Abdominals'],
};
export const EQUIP_EN = { 槓鈴: 'Barbell', 啞鈴: 'Dumbbell', 機械: 'Machine', 滑輪: 'Cable', 徒手: 'Bodyweight', 壺鈴: 'Kettlebell', 彈力帶: 'Band' };

export class Catalog {
  constructor(builtin, library) {
    const own = new Map(library.exercises.map(e => [e.id, e]));
    this.unit = library.unit;
    this.list = [
      ...library.exercises.filter(e => !builtin.some(b => b.id === e.id)).map(e => ({ ...e, common: true, custom: true })),
      ...builtin.map(b => ({ kind: 'reps', split: false, unit: null, hidden: false, ...b, ...own.get(b.id) })),
    ];
    this.byId = new Map(this.list.map(e => [e.id, e]));
    this.names = new Map();
    // 顯示名稱優先，其次英文名，最後才是別名
    for (const pick of [e => [e.name], e => [e.en], e => e.aliases || []]) {
      for (const e of this.list) for (const n of pick(e)) { const k = normName(n); if (k && !this.names.has(k)) this.names.set(k, e); }
    }
  }
  get(id) { return this.byId.get(id); }
  find(name) { return this.names.get(normName(name)); }
  unitOf(id) { return this.get(id)?.unit || this.unit; }

  search({ q = '', group, equipment, hidden = false } = {}) {
    const words = normName(q).split(' ').filter(Boolean);
    const hits = [];
    for (const e of this.list) {
      if ((e.hidden && !hidden) || (group && e.group !== group) || (equipment && e.equipment !== equipment)) continue;
      // 先比對名稱；沒有的字再看部位、肌群、器材，所以不知道名稱也能用「胸 啞鈴」找
      const name = normName([e.name, e.en, ...(e.aliases || [])].join(' ')), text = `${name} ${name.replace(/ /g, '')}`;
      const about = normName([e.group, e.equipment, EQUIP_EN[e.equipment], ...(MUSCLE[e.muscle] || [])].join(' '));
      const named = words.every(w => text.includes(w));
      if (!named && !words.every(w => text.includes(w) || about.includes(w))) continue;
      const exact = words.length && [e.name, e.en, ...(e.aliases || [])].some(n => normName(n) === words.join(' '));
      hits.push([exact ? 0 : (named ? 1 : 3) + (e.common ? 0 : 1), e]);
    }
    return hits.sort((a, b) => a[0] - b[0]).map(h => h[1]);
  }

  // 更換動作時的建議：同部位，做過的排前面，其次是主要肌群相同
  alternatives(id, { exclude = [], used = new Set(), limit = 12 } = {}) {
    const me = this.get(id);
    if (!me) return [];
    const rank = e => (used.has(e.id) ? 0 : 4) + (e.muscle && e.muscle === me.muscle ? 0 : 2) + (e.equipment !== me.equipment ? 0 : 1);
    return this.list.filter(e => e.id !== id && !e.hidden && e.group === me.group && (e.common || used.has(e.id)) && !exclude.includes(e.id))
      .map(e => [rank(e), e]).sort((a, b) => a[0] - b[0]).slice(0, limit).map(x => x[1]);
  }
}
