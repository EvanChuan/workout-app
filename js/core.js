// 資料格式：正規化、檔案路徑、衝突合併。不碰 DOM、網路與儲存
const pad = n => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const rid = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b & 31).toString(32)).join('');

export const GROUPS = ['胸', '背', '腿', '肩', '手臂', '核心', '其他'];
export const EQUIPMENT = ['槓鈴', '啞鈴', '機械', '滑輪', '徒手', '壺鈴', '彈力帶', '其他'];
export const SET_TYPES = ['warmup', 'work', 'cooldown'];

const num = (v, max = 100000) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n * 100) / 100)) : 0; };
const numOrNull = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : num(v));
const str = (v, max = 200) => (v == null ? '' : String(v)).slice(0, max);
const isoOrNull = v => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const score = v => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);
const unit = u => (u === 'lb' ? 'lb' : 'kg');
const stamp = v => num(v, Number.MAX_SAFE_INTEGER);
const arr = v => (Array.isArray(v) ? v : []);
export const okId = s => typeof s === 'string' && /^[\w-]{1,80}$/.test(s);
export const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s));

// w：重量，null 代表還沒填，0 代表徒手。r：次數；計時動作則是秒數
// 左右分開時 w、r 是左邊，w2、r2 是右邊
export function normSet(x, split) {
  return {
    type: SET_TYPES.includes(x.type) ? x.type : 'work',
    u: unit(x.u), w: numOrNull(x.w), r: num(x.r),
    w2: split ? numOrNull(x.r2 == null ? x.w : x.w2) : null, // 沒有右邊資料時，先跟左邊一樣
    r2: split ? num(x.r2 ?? x.r) : null,
    done: !!x.done, at: x.done ? isoOrNull(x.at) : null, rest: x.done ? numOrNull(x.rest) : null,
  };
}
const normEntries = v => {
  const seen = new Set();
  return arr(v).filter(e => e && okId(e.ex)).map(e => {
    let id = okId(e.id) && !seen.has(e.id) ? e.id : null;
    for (let i = seen.size + 1; !id; i++) if (!seen.has(`e${i}`)) id = `e${i}`; // 固定規則，重讀同一檔案結果不變
    seen.add(id);
    return { id, ex: e.ex, name: str(e.name), kind: e.kind === 'time' ? 'time' : 'reps', split: !!e.split, sets: arr(e.sets).filter(Boolean).map(s => normSet(s, !!e.split)) };
  });
};

// 固定欄位與順序：同樣內容一定產生同樣的檔案，同步時才能用雜湊判斷有沒有改過
export function normSession(s) {
  if (!s || !okId(s.id) || !/^\d{4}-/.test(s.id) || !isDate(s.date)) throw new Error('訓練紀錄格式不正確');
  const st = s.status || {};
  return {
    id: s.id, date: s.date, title: str(s.title), template: okId(s.template) ? s.template : null,
    start: isoOrNull(s.start), end: isoOrNull(s.end), done: !!s.done, source: str(s.source || 'app', 20),
    status: { energy: score(st.energy), soreness: score(st.soreness), sleep: score(st.sleep), note: str(st.note, 2000) },
    entries: normEntries(s.entries), updatedAt: stamp(s.updatedAt),
  };
}

export function normTemplate(t) {
  if (!t || !okId(t.id)) throw new Error('課表格式不正確');
  return {
    id: t.id, name: str(t.name).trim() || '未命名課表',
    entries: normEntries(t.entries).map(e => ({ ...e, sets: e.sets.map(s => ({ ...s, done: false, at: null, rest: null })) })),
    updatedAt: stamp(t.updatedAt),
  };
}

// 身體資料：身高（公分）和體重，體重每天最多一筆，依日期排序
function normBody(b) {
  const days = new Map();
  for (const x of arr(b?.weights)) if (x && isDate(x.date) && num(x.w)) days.set(x.date, { date: x.date, w: num(x.w), u: unit(x.u) });
  return { height: num(b?.height) || null, weights: [...days.values()].sort((a, c) => a.date.localeCompare(c.date)) };
}

// 個人設定：預設單位、身體資料，加上自訂或修改過的動作（內建動作不存在這裡）
export function normLibrary(l) {
  if (!l || !Array.isArray(l.exercises)) throw new Error('動作清單格式不正確');
  const seen = new Set();
  return {
    unit: unit(l.unit), body: normBody(l.body),
    exercises: l.exercises.filter(e => e && okId(e.id) && !seen.has(e.id) && seen.add(e.id)).map(e => ({
      id: e.id, name: str(e.name).trim() || e.id,
      group: GROUPS.includes(e.group) ? e.group : '其他', equipment: EQUIPMENT.includes(e.equipment) ? e.equipment : '其他',
      kind: e.kind === 'time' ? 'time' : 'reps', split: !!e.split,
      unit: e.unit === 'lb' || e.unit === 'kg' ? e.unit : null, hidden: !!e.hidden,
    })),
    updatedAt: stamp(l.updatedAt),
  };
}
export const emptyLibrary = () => normLibrary({ exercises: [] });

export const serialize = o => JSON.stringify(o, null, 2) + '\n';
export const LIB_PATH = 'exercises.json';
export const sessionPath = id => `sessions/${id.slice(0, 4)}/${id}.json`;
export const templatePath = id => `templates/${id}.json`;

export function kindOfPath(p) {
  if (p === LIB_PATH) return 'library';
  if (/^sessions\/\d{4}\/[\w-]+\.json$/.test(p)) return 'session';
  return /^templates\/[\w-]+\.json$/.test(p) ? 'template' : null;
}
// 讀進來的檔案一律驗證；檔名和內容的 id 對不上就拒絕
export function parseFile(path, text) {
  const o = JSON.parse(text), k = kindOfPath(path);
  if (k === 'library') return normLibrary(o);
  const v = k === 'session' ? normSession({ ...o, done: true }) : k === 'template' ? normTemplate(o) : null;
  if (!v || (k === 'session' ? sessionPath(v.id) : templatePath(v.id)) !== path) throw new Error('檔名與內容不符');
  return v;
}
export const normText = (path, text) => serialize(parseFile(path, text));

// 兩台裝置都改過同一份檔案：較新的為準，舊版交給同步流程另存，不會直接消失
export function merge(path, localText, remoteText) {
  const l = parseFile(path, localText), r = parseFile(path, remoteText);
  const [win, lose] = l.updatedAt > r.updatedAt ? [l, r] : [r, l];
  if (path === LIB_PATH) {
    const have = new Set(win.exercises.map(e => e.id));
    const body = { height: win.body.height ?? lose.body.height, weights: [...lose.body.weights, ...win.body.weights] }; // 同一天以較新的為準
    return { text: serialize(normLibrary({ ...win, body, exercises: [...win.exercises, ...lose.exercises.filter(e => !have.has(e.id))] })), loser: null };
  }
  const bare = o => serialize({ ...o, updatedAt: 0 });
  return { text: serialize(win), loser: bare(l) === bare(r) ? null : serialize(lose) };
}

export const byNewest = (a, b) => b.date.localeCompare(a.date) || (b.start || '').localeCompare(a.start || '') || b.id.localeCompare(a.id);
