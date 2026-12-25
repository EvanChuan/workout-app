// 產生 Excel 檔（.xlsx）。xlsx 就是一包 XML 的 zip，這裡直接組出來，不需要外部套件
import { byNewest } from './core.js';
import { TYPE_NAME, convert, stats } from './workout.js';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = b => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

function zip(files) {
  const enc = new TextEncoder(), out = [], dir = [];
  let at = 0, dirSize = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    // 共同欄位：版本、UTF-8、不壓縮、時間、日期（1980/1/1）、校驗碼、大小、檔名長度
    const h = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x800], [4, 0], [6, 0], [8, 33], [22, n.length], [24, 0]].forEach(([o, v]) => h.setUint16(o, v, true));
    [[10, crc32(d)], [14, d.length], [18, d.length]].forEach(([o, v]) => h.setUint32(o, v, true));
    const head = new Uint8Array(h.buffer), tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    out.push(Uint8Array.of(80, 75, 3, 4), head, n, d);
    dir.push(Uint8Array.of(80, 75, 1, 2, 20, 0), head, new Uint8Array(tail.buffer), n);
    at += 30 + n.length + d.length; dirSize += 46 + n.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true); end.setUint32(16, at, true);
  return new Blob([...out, ...dir, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// XML 不接受的控制字元要先拿掉，否則 Excel 會說檔案損壞
const xml = s => String(s).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const col = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
const day = s => Math.round(Date.parse(`${s}T00:00Z`) / 864e5) + 25569; // Excel 的日期是從 1899/12/30 起算的天數
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';

// 文字一律存成文字格，不會被 Excel 當成公式執行
function cell(v, r, c) {
  const at = `r="${col(c)}${r}"`;
  if (v === null || v === undefined || v === '') return '';
  if (r === 1) return `<c ${at} s="1" t="inlineStr"><is><t>${xml(v)}</t></is></c>`;
  if (v.date) return `<c ${at} s="2"><v>${day(v.date)}</v></c>`;
  return typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
}
function sheet({ cols, rows }) {
  const all = [cols.map(c => c[0]), ...rows];
  return `${HEAD}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[1]}" customWidth="1"/>`).join('')}</cols><sheetData>${all.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${col(cols.length - 1)}${all.length}"/></worksheet>`;
}
export function workbook(sheets) {
  const each = fn => sheets.map(fn).join('');
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${each((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${each((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PKG}/relationships">${each((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy/mm/dd"/></numFmts><fonts count="2"><font><sz val="12"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1746A2"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)]),
  ]);
}

// 三張工作表：每組一列的明細、每次訓練一列的總覽、體重
export function exportSheets(sessions, catalog, body, unit = 'kg') {
  const list = sessions.filter(s => s.done).sort(byNewest), sets = [];
  for (const s of list) for (const e of s.entries) {
    const c = catalog.get(e.ex), time = e.kind === 'time';
    e.sets.forEach((x, i) => sets.push([{ date: s.date }, s.title, c?.name || e.name, c?.group || '其他', c?.equipment || '其他', i + 1, TYPE_NAME[x.type],
      x.w, x.u, time ? null : x.r, time ? x.r : null, x.w2, x.r2, x.rest,
      time ? null : Math.round(convert((x.w || 0) * x.r + (x.w2 || 0) * (x.r2 || 0), x.u, unit) * 10) / 10]));
  }
  return [
    { name: '訓練明細', cols: [['日期', 13], ['訓練', 14], ['動作', 24], ['部位', 8], ['器材', 8], ['第幾組', 9], ['組別', 8], ['重量', 9], ['單位', 7], ['次數', 8], ['秒數', 8], ['右邊重量', 11], ['右邊次數或秒數', 17], ['組間休息（秒）', 16], [`訓練量（${unit}）`, 15]], rows: sets },
    { name: '訓練總覽', cols: [['日期', 13], ['訓練', 14], ['動作數', 9], ['組數', 8], ['時間（分鐘）', 14], [`訓練量（${unit}）`, 15], ['平均休息（秒）', 16], ['精神', 8], ['痠痛', 8], ['睡眠', 8], ['備註', 40]],
      rows: list.map(s => { const t = stats(s, unit); return [{ date: s.date }, s.title, t.exercises, t.sets, t.minutes, t.volume, t.avgRest, s.status.energy, s.status.soreness, s.status.sleep, s.status.note]; }) },
    { name: '體重', cols: [['日期', 13], ['體重', 9], ['單位', 7], ['身高（公分）', 14], ['BMI', 8]],
      rows: [...body.weights].reverse().map(x => [{ date: x.date }, x.w, x.u, body.height, bmi(body.height, x)]) },
  ];
}
export const bmi = (cm, x) => (cm && x ? Math.round(convert(x.w, x.u, 'kg') / (cm / 100) ** 2 * 10) / 10 : null);
