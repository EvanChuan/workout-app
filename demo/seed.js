// 示範資料：兩份課表、三次紀錄
import * as W from '../js/workout.js';
export async function seed(store) {
  if (store.history.length || store.templateList.length) return;
  const id = n => { const e = store.catalog.find(n); if (!e) throw new Error('示範資料找不到：' + n); return e.id; };
  const S = (type, w, r) => ({ type, u: 'kg', w, r });
  const make = list => s => { let r = s; for (const [n, sets] of list) { r = W.addEntry(r, store.ex(id(n)), null, 'kg'); const e = r.entries.at(-1); e.sets = sets.map(x => ({ ...e.sets[0], ...x, ...(e.split ? { w2: x.w, r2: x.r } : {}) })); } return r; };
  const push = [['槓鈴臥推', [S('warmup', 40, 15), S('work', 90, 8), S('work', 90, 8), S('work', 90, 8), S('cooldown', 50, 15)]], ['上斜啞鈴臥推', [S('work', 24, 10), S('work', 24, 10), S('work', 24, 10)]], ['啞鈴側平舉', [S('work', 8, 12), S('work', 8, 12), S('work', 8, 12)]], ['蝴蝶機夾胸', [S('work', 45, 12), S('work', 45, 12), S('work', 45, 12)]], ['三頭下壓', [S('warmup', 15, 15), S('work', 25, 12), S('work', 25, 12), S('work', 25, 12)]]];
  const legs = [['槓鈴深蹲', [S('warmup', 60, 10), S('work', 110, 6), S('work', 110, 6), S('work', 110, 6)]], ['腿推', [S('work', 180, 10), S('work', 180, 10), S('work', 180, 10)]], ['棒式', [S('work', 0, 60), S('work', 0, 60)]]];
  const pull = [['滑輪下拉', [S('warmup', 35, 12), S('work', 60, 10), S('work', 60, 10), S('work', 60, 9)]], ['坐姿划船', [S('work', 55, 10), S('work', 55, 10), S('work', 55, 10)]], ['啞鈴彎舉', [S('work', 12, 12), S('work', 12, 10)]]];
  const now = Date.now(), sessions = [[7, '推日', push], [5, '腿日', legs], [3, '拉日', pull]].map(([d, title, list]) => {
    const t0 = new Date(now - d * 864e5); t0.setHours(19, 0, 0, 0); let t = t0.getTime();
    let s = make(list)(W.start({ title, now: t0 }));
    for (const e of s.entries) e.sets.forEach((_, i) => { t += 95e3 + (i % 3) * 14e3; s = W.toggleSet(s, e.id, i, new Date(t)); });
    return W.finish(s, { now: new Date(t + 6e4), status: { energy: 4, soreness: 2, sleep: 3 } }).session;
  });
  for (const s of sessions) await store.run(() => store.put('session', s));
  await store.saveAsTemplate(sessions[1].id, '腿日'); await store.saveAsTemplate(sessions[0].id, '推日 A');
}
