// CSV 匯入。Motra 沒有公開欄位格式，所以用欄名猜測，再讓使用者確認對應
import { normName } from './catalog.js';
import { localDate, normSession } from './core.js';

export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const delim = [',', ';', '\t'].map(d => [first.split(d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [], cell = '', q = false;
  const endRow = () => { row.push(cell); cell = ''; if (row.some(c => c.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && !cell.trim()) { q = true; cell = ''; }
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  const headers = (rows.shift() || []).map(h => h.trim());
  return { headers, rows };
}

export const FIELDS = [
  ['date', '日期', true], ['exercise', '動作名稱', true], ['reps', '次數', true],
  ['weight', '重量'], ['unit', '重量單位'], ['sets', '組數（一列代表多組時）'],
  ['duration', '秒數（棒式等計時動作）'], ['type', '組別（暖身／正式）'], ['workout', '訓練名稱'], ['note', '備註'],
];
const GUESS = {
  date: [/^(workout )?date$/, /^(start|workout) ?(date|time)/, /日期/, /date/, /^time(stamp)?$/, /start/],
  exercise: [/^exercise( ?name)?$/, /動作/, /exercise.*(name|title)/, /^movement/, /^exercise(?!.*(type|note|id|order|index|number))/],
  reps: [/^reps?$/, /次數/, /^(rep count|repetitions|completed reps|actual reps)/, /\breps?\b/],
  weight: [/^weight( ?\(?(kg|lbs?|kgs)\)?)?$/, /^重量(?!單位)/, /^(load|weight)(?!.*unit)/],
  unit: [/weight ?unit/, /^units?$/, /單位/],
  sets: [/^sets$/, /^(number of sets|set count|total sets)$/, /^組數$/],
  duration: [/^(set )?duration/, /^seconds$/, /秒/, /^time \(s/],
  type: [/^set ?type$/, /組別/, /warm ?up/],
  workout: [/^(workout|routine|session)( ?(name|title))?$/, /訓練名稱/, /^title$/],
  note: [/^(workout )?notes?$/, /備註/],
};
export function guessMapping(headers) {
  const h = headers.map(x => x.toLowerCase().replace(/_/g, ' ').trim());
  const used = new Set(), out = {};
  for (const f of Object.keys(GUESS)) {
    out[f] = -1;
    for (const re of GUESS[f]) {
      const i = h.findIndex((x, k) => !used.has(k) && re.test(x));
      if (i >= 0) { out[f] = i; used.add(i); break; }
    }
  }
  return out;
}

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// order：'mdy' 或 'dmy'，只影響 12/11/2026 這種寫法
export function parseDate(v, order = 'mdy') {
  let s = String(v ?? '').trim();
  if (/^\d{10}(\.\d+)?$/.test(s)) return fromDate(new Date(+s * 1000));
  if (/^\d{13}$/.test(s)) return fromDate(new Date(+s));
  s = s.replace(/\s*年\s*|\s*月\s*/g, '-').replace(/日/, ' ').replace(/\bat\b/i, ' ');
  let y, m, d, rest, x;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)(.*)$/))) [, y, m, d, rest] = x;
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)(.*)$/))) {
    [, m, d, y, rest] = x;
    if (order === 'dmy') [m, d] = [d, m];
    if (y.length === 2) y = '20' + y;
  } else if ((x = s.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(.*)$/))) {
    [, m, d, y, rest] = x; m = MON.indexOf(m.toLowerCase()) + 1;
  } else if ((x = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})(.*)$/))) {
    [, d, m, y, rest] = x; m = MON.indexOf(m.toLowerCase()) + 1;
  } else return null;
  y = +y; m = +m; d = +d;
  const chk = new Date(y, m - 1, d);
  if (!m || chk.getMonth() !== m - 1 || chk.getDate() !== d) return null;
  const t = rest.match(/(\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?/);
  if (!t) return { date: localDate(chk), iso: null };
  let H = +t[1];
  if (/pm|下午|晚上/i.test(rest) && H < 12) H += 12;
  if (/am|上午|凌晨/i.test(rest) && H === 12) H = 0;
  const after = rest.slice(t.index + t[0].length);
  const z = after.match(/^\s*(?:Z|UTC|GMT)?\s*([+-])(\d\d):?(\d\d)/);
  if (z || /^\s*(Z|UTC|GMT)\b/.test(after)) {
    const off = z ? (z[1] === '-' ? -1 : 1) * (+z[2] * 60 + +z[3]) : 0;
    return fromDate(new Date(Date.UTC(y, m - 1, d, H, +t[2], +(t[3] || 0)) - off * 60000));
  }
  return fromDate(new Date(y, m - 1, d, H, +t[2], +(t[3] || 0)));
}
const fromDate = d => (Number.isNaN(+d) ? null : { date: localDate(d), iso: d.toISOString() });

// 看整欄資料能不能確定日在前還是月在前；不能確定時回傳 null，由使用者選
export function detectOrder(values) {
  let slash = false;
  for (const v of values) {
    const x = String(v ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!x) continue;
    slash = true;
    if (+x[1] > 12) return 'dmy';
    if (+x[2] > 12) return 'mdy';
  }
  return slash ? null : 'mdy';
}

export function parseNum(v) {
  let s = String(v ?? '').trim();
  s = /^-?\d+,\d{1,2}(?!\d)/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  const x = s.match(/-?\d+(\.\d+)?/);
  return x ? Math.max(0, +x[0]) : null;
}
function parseSecs(v) {
  const s = String(v ?? '').trim();
  const x = s.match(/^(?:(\d+):)?(\d{1,2}):(\d\d)/);
  if (x) return +(x[1] || 0) * 3600 + +x[2] * 60 + +x[3];
  const n = parseNum(s);
  return n == null ? null : /min|分/i.test(s) ? n * 60 : n;
}
export const unitIn = s => (/\b(lbs?|pounds?)\b|磅|\dlbs?\b/i.test(s || '') ? 'lb' : /\b(kgs?|kilograms?)\b|公斤|\dkgs?\b/i.test(s || '') ? 'kg' : null);

const hash = s => { let a = 0x811c9dc5, b = 5381; for (const c of s) { const k = c.codePointAt(0); a = Math.imul(a ^ k, 16777619) >>> 0; b = (Math.imul(b, 33) ^ k) >>> 0; } return a.toString(36) + b.toString(36); };

const setType = s => (/warm|暖身|^w$/i.test(s) || /^(true|yes)$/i.test(s) ? 'warmup' : /cool|冷卻/i.test(s) ? 'cooldown' : 'work');

// 同一天、同名稱的列視為同一場訓練。id 由內容決定，重複匯入同一份檔案不會產生兩份
// catalog：Catalog 物件。unit、order：檔案沒寫清楚時由使用者指定
export function buildImport({ headers, rows }, map, { unit = 'kg', order = 'mdy', catalog, now = Date.now() }) {
  const get = (r, f) => (map[f] >= 0 ? (r[map[f]] ?? '').trim() : '');
  const headUnit = map.weight >= 0 ? unitIn(headers[map.weight]) : null;
  const added = new Map(), groups = new Map(), skipped = [];
  let sets = 0;
  rows.forEach((r, i) => {
    const skip = why => skipped.push({ row: i + 1, why });
    const name = get(r, 'exercise'), when = parseDate(get(r, 'date'), order);
    if (!name) return skip('沒有動作名稱');
    if (!when) return skip('日期看不懂');
    const reps = parseNum(get(r, 'reps')), secs = parseSecs(get(r, 'duration'));
    const xid = `x-${hash(normName(name))}`;
    let ex = catalog.find(name) || catalog.get(xid) || added.get(xid);
    const timed = ex ? ex.kind === 'time' : !reps && secs > 0;
    const val = timed ? secs || reps : reps;
    if (!val) return skip('沒有次數');
    if (!ex) { ex = { id: xid, name, group: '其他', equipment: '其他', kind: timed ? 'time' : 'reps', split: false }; added.set(xid, ex); }
    const title = get(r, 'workout'), gkey = `${when.date}|${title}`;
    let g = groups.get(gkey);
    if (!g) groups.set(gkey, g = { date: when.date, title, times: [], notes: new Set(), entries: new Map() });
    if (when.iso) g.times.push(when.iso);
    if (get(r, 'note')) g.notes.add(get(r, 'note'));
    if (!g.entries.has(ex.id)) g.entries.set(ex.id, { id: `e${g.entries.size + 1}`, ex: ex.id, name: ex.name, kind: ex.kind, split: false, sets: [] });
    const w = parseNum(get(r, 'weight')), u = unitIn(get(r, 'unit')) || unitIn(get(r, 'weight')) || headUnit || unit;
    const n = map.sets >= 0 ? Math.min(50, Math.max(1, Math.round(parseNum(get(r, 'sets')) || 1))) : 1;
    for (let k = 0; k < n; k++) {
      g.entries.get(ex.id).sets.push({ type: setType(get(r, 'type')), u, w: w ?? (ex.equipment === '徒手' ? 0 : null), r: val, done: true });
      sets++;
    }
  });
  const sessions = [...groups].map(([k, g]) => {
    g.times.sort();
    return normSession({
      id: `${g.date}-m${hash(k)}`, date: g.date, title: g.title, start: g.times[0], end: g.times.at(-1),
      done: true, source: 'import', status: { note: [...g.notes].join('\n') }, entries: [...g.entries.values()], updatedAt: now,
    });
  });
  return { sessions, newExercises: [...added.values()], skipped, sets };
}
