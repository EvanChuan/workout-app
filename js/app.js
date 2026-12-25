// 操作介面。資料一律透過 Store 讀寫，這裡只負責畫面與點按
import { EQUIPMENT, GROUPS, localDate } from './core.js';
import { FIELDS, buildImport, detectOrder, guessMapping, parseCSV, unitIn } from './csv.js';
import { DB } from './db.js';
import { esc, paint, sortable } from './dom.js';
import { Store } from './store.js';
import * as W from './workout.js';
import { bmi, exportSheets, workbook } from './xlsx.js';

const $ = s => document.querySelector(s);
const PART = { 胸: 'chest', 背: 'back', 腿: 'legs', 肩: 'delts', 手臂: 'arms', 核心: 'core', 其他: 'misc' };
const NO_TEXT = { warmup: '暖身', work: '正式', cooldown: '冷卻' };
let store, demo = false;

// ---------- 換頁 ----------
// 每一頁是 { view, ...參數 }。放進瀏覽器歷史，所以左滑返回也有作用
let page = { view: 'home' }, depth = 0, ui = {};
function go(view, params = {}, { replace = false, reset = false } = {}) {
  page = { view, ...params }; ui = {};
  if (reset) depth = 0; else if (!replace) depth++;
  history[replace || reset ? 'replaceState' : 'pushState']({ page, depth }, '');
  render(true);
}
// 返回要等瀏覽器回應；先換掉 page 物件，這段時間內的重複點按就會被忽略
const leave = n => { page = { ...page }; history.go(-n); };
const back = () => (depth > 0 ? leave(1) : go('home', {}, { reset: true }));
addEventListener('popstate', ev => { page = ev.state?.page || { view: 'home' }; depth = ev.state?.depth || 0; ui = {}; render(true); });

// ---------- 小零件 ----------
const WD = '日一二三四五六';
const day = d => { const x = new Date(`${d}T00:00`); return `${x.getMonth() + 1}/${x.getDate()}（${WD[x.getDay()]}）`; };
const longDay = d => { const x = new Date(`${d}T00:00`); return `${x.getMonth() + 1} 月 ${x.getDate()} 日 星期${WD[x.getDay()]}`; };
const partOf = ex => store.catalog.get(ex)?.group || '其他';
const nameOf = e => store.catalog.get(e.ex)?.name || e.name || '未命名動作';
const tab = ex => { const g = partOf(ex); return `<span class="tab ${PART[g]}">${g}</span>`; };
const btn = (act, label, cls = '', data = '') => `<button class="${cls}" data-a="${act}" ${data}>${label}</button>`;
const head = (title, { left = '返回', right = '', sub = '' } = {}) => `<div class="top">${btn('back', left, 'link')}${right}</div><header class="title"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</header>`;
const section = (t, right = '') => `<div class="sec"><h2>${t}</h2>${right}</div>`;
const chev = '<svg class="chev" width="9" height="16" viewBox="0 0 9 16" aria-hidden="true"><path d="M1.5 2l6 6-6 6"/></svg>';
const check = '<svg width="34" height="34" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13.4 3.6"/></svg>';
const parts = s => { const g = [...new Set(s.entries.map(e => partOf(e.ex)))].slice(0, 4); return `<span class="dots">${g.map(x => `<i class="${PART[x]}">${x}</i>`).join('')}</span>`; };
const count = s => `${s.entries.length} 個動作 · ${s.entries.reduce((n, e) => n + e.sets.length, 0)} 組`;
const names = s => s.entries.map(e => esc(nameOf(e))).join('、') || '還沒有動作';
const title = s => esc(s.name || s.title) || names(s);
const same = x => x.r2 !== null && x.w === x.w2 && x.r === x.r2;
const text = (x, kind) => (same(x) ? `左右各 ${W.setText({ ...x, w2: null, r2: null }, kind)}` : W.setText(x, kind));
// 連續且內容相同的組合併成一行，例如「90kg × 8，共 3 組」
function grouped(e) {
  const out = [];
  for (const x of e.sets) { const t = text(x, e.kind), l = out.at(-1); if (l && l.type === x.type && l.t === t) l.n++; else out.push({ type: x.type, t, n: 1 }); }
  return out.map(g => `<span class="grp"><mark class="${g.type}">${NO_TEXT[g.type]}</mark>${g.t}${g.n > 1 ? `，共 ${g.n} 組` : ''}</span>`).join('');
}
// 上次的正式組，相同的合併：「90kg × 8，共 3 組」
function brief(sets, kind) {
  const m = new Map(), work = sets.filter(x => x.type === 'work');
  for (const x of work.length ? work : sets) { const t = text(x, kind); m.set(t, (m.get(t) || 0) + 1); }
  return [...m].slice(0, 3).map(([t, n]) => (n > 1 ? `${t}，共 ${n} 組` : t)).join('、');
}
const tally = e => { const k = e.sets.filter(x => x.done).length; return `<span class="tally" aria-hidden="true">${e.sets.slice(0, 8).map((_, i) => `<i${i < k ? ' class="on"' : ''}></i>`).join('')}</span><span class="n">${k}/${e.sets.length}</span>`; };
const mainSet = e => { const x = e.sets.find(s => s.type === 'work' && !s.done) || e.sets.findLast(s => s.type === 'work') || e.sets[0]; return x ? text(x, e.kind) : '還沒有組數'; };
const resume = () => { const s = store.active; return s ? `<li>${btn('nav', `<span class="grow"><b>${title(s)}</b><small>進行中，已完成 ${W.stats(s).sets} 組</small></span><strong class="cont">繼續</strong>`, 'row now', 'data-v="list" data-scope="active"')}</li>` : ''; };

// ---------- 三種可編輯的對象共用同一套畫面 ----------
// active：進行中的訓練；tpl：課表；past：已完成的紀錄
const doc = (p = page) => (p.scope === 'active' ? store.active : p.scope === 'tpl' ? store.templates.get(p.id) : store.sessions.get(p.id)) || null;
const mutate = (fn, p = page) => (p.scope === 'active' ? store.change(fn) : p.scope === 'tpl' ? store.editTemplate(p.id, fn)
  : store.editPast(p.id, s => { const r = fn(s); return { ...r, entries: r.entries.map(e => ({ ...e, sets: e.sets.map(x => ({ ...x, done: true })) })) }; }));
const scopeData = (p = page) => `data-scope="${p.scope}"${p.id ? ` data-id="${p.id}"` : ''}`;

const V = {
  home() {
    const s = store.active, t = store.templateList, h = store.history;
    return `<header class="title home"><p>${longDay(localDate())}</p><h1>今天練什麼？</h1>${s ? '' : btn('begin', '空白開始', 'go')}</header>
      ${s ? section('進行中') + `<ul>${resume()}</ul>` : ''}
      ${section('我的課表', btn('nav', '＋ 新課表', 'link', 'data-v="tplNew"'))}
      <ul>${t.map(x => `<li>${btn('nav', `<span class="grow"><b>${esc(x.name)}</b><small>${count(x)}</small></span>${parts(x)}${chev}`, 'row', `data-v="preview" data-scope="tpl" data-id="${x.id}"`)}</li>`).join('') || '<li class="empty">排好的菜單會放在這裡，也可以把任何一次紀錄存成課表。</li>'}</ul>
      ${section('最近紀錄')}
      <ul>${h.slice(0, 5).map(x => `<li>${btn('nav', `<span class="grow"><b>${title(x)}</b><small>${day(x.date)}</small></span>${parts(x)}${chev}`, 'row', `data-v="preview" data-scope="past" data-id="${x.id}"`)}</li>`).join('') || '<li class="empty">練完第一次後，點紀錄就能照樣再練。</li>'}</ul>`;
  },

  preview() {
    const s = doc(), past = page.scope === 'past';
    if (!s) return gone();
    const st = past && W.stats(s, store.library.unit);
    return `${head(title(s), { sub: past ? `${day(s.date)} · ${st.sets} 組${st.minutes ? ` · ${st.minutes} 分鐘` : ''}` : count(s) })}
      <ul class="line-top">${s.entries.map(e => `<li class="ex">${tab(e.ex)}<div class="body"><b>${esc(nameOf(e))}</b><div class="grps">${grouped(e)}</div></div></li>`).join('') || '<li class="empty">這份課表還沒有動作。</li>'}</ul>
      <div class="pad">${store.active ? '<p class="note">要先結束進行中的訓練，才能開始新的。</p>' : s.entries.length ? btn('begin', '照這份開始', 'go', scopeData()) : ''}
      ${past ? `<div class="two">${btn('nav', '查看與修改', 'alt', `data-v="past" ${scopeData()}`)}${btn('toTpl', '存成課表', 'alt')}</div>` : `<div class="two">${btn('nav', '編輯課表', 'alt', `data-v="list" ${scopeData()}`)}${sure('delTpl', '刪除課表')}</div>`}</div>`;
  },

  list() {
    const s = doc(), live = page.scope === 'active', edit = ui.edit ?? !live;
    if (!s) return gone();
    const st = W.stats(s);
    return `${head(esc(s.name || s.title) || '今日清單', { left: live ? '首頁' : '完成', right: live ? btn('nav', '結束訓練', 'link red', 'data-v="finish"') : '', sub: live ? `${st.exercises} 個動作 · 已完成 ${st.sets}/${st.planned} 組` : count(s) })}
      ${live ? '' : `<div class="pad slim"><label class="f">課表名稱<input id="tplName" value="${esc(s.name)}" maxlength="40"></label></div>`}
      ${section('動作', live && s.entries.length ? btn('editList', edit ? '完成調整' : '調整清單', 'link') : '')}
      <ul class="${edit ? 'editing' : ''}">${s.entries.map((e, i) => (edit ? `<li class="ex"><button class="grip ${PART[partOf(e.ex)]}" data-drag aria-label="拖曳調整 ${esc(nameOf(e))} 的順序"><i></i><i></i><i></i></button>
          <div class="body">${btn('nav', `<b>${esc(nameOf(e))}</b><small>${mainSet(e)}</small>`, 'plain', `data-v="entry" ${scopeData()} data-entry="${e.id}"`)}
          <div class="tools">${btn('move', '↑', '', `data-e="${e.id}" data-to="${i - 1}" aria-label="上移"${i ? '' : ' disabled'}`)}${btn('move', '↓', '', `data-e="${e.id}" data-to="${i + 1}" aria-label="下移"${i < s.entries.length - 1 ? '' : ' disabled'}`)}${btn('nav', '更換', '', `data-v="swap" ${scopeData()} data-entry="${e.id}"`)}${btn('delEntry', ui.sure === e.id ? '確定？' : '移除', 'red', `data-e="${e.id}"`)}</div></div></li>`
      : `<li class="ex${e.sets.length && e.sets.every(x => x.done) ? ' fin' : ''}">${tab(e.ex)}${btn('nav', `<span class="grow"><b>${esc(nameOf(e))}</b><small>${mainSet(e)}</small></span>${tally(e)}`, 'body row', `data-v="entry" data-scope="active" data-entry="${e.id}"`)}</li>`)).join('') || '<li class="empty">先加入第一個動作。</li>'}</ul>
      <div class="pad">${btn('nav', '＋ 加入動作', s.entries.length ? 'alt' : 'go', `data-v="pick" ${scopeData()}`)}</div>`;
  },

  entry() {
    const s = doc(), i = s?.entries.findIndex(e => e.id === page.entry) ?? -1, e = s?.entries[i];
    if (!e) return gone();
    const live = page.scope === 'active', next = live && s.entries[i + 1], last = live && store.last(e.ex);
    let n = 0;
    return `${head(esc(nameOf(e)), { left: live ? '回到清單' : '返回', right: next ? btn('nav', '下一個動作', 'link', `data-v="entry" data-scope="active" data-entry="${next.id}" data-replace="1"`) : '', sub: last ? `上次 ${day(last.date)}：${brief(last.sets, e.kind)}` : live ? '第一次記錄這個動作' : '' })}
      ${section(`${tab(e.ex)} ${e.sets.length} 組`, `<label class="sw">左右分開<input type="checkbox" id="split"${e.split ? ' checked' : ''}><i></i></label>`)}
      <ul class="sets">${e.sets.map((x, j) => {
    const open = ui.open === j, no = x.type === 'work' ? ++n : '';
    return `<li class="${x.type}${j && e.sets[j - 1].type !== x.type ? ' turn' : ''}${live && x.done ? ' done' : ''}${open ? ' open' : ''}"><div class="set">
        <button class="line" data-a="open" data-i="${j}" aria-expanded="${open}"><mark class="${x.type}">${NO_TEXT[x.type]}${no}</mark><strong${e.split ? ' class="lr"' : ''}>${text(x, e.kind).split('　').map(t => `<span>${t}</span>`).join('')}</strong><small>${x.rest !== null ? `休 ${W.clock(x.rest)}` : ''}</small></button>
        ${live ? `<button class="box" data-a="check" data-i="${j}" aria-pressed="${x.done}" aria-label="第 ${j + 1} 組${x.done ? '，取消完成' : '，標為完成'}"><span>${x.done ? check : ''}</span></button>` : ''}</div>
        ${open ? editor(e, x, j) : ''}</li>`;
  }).join('')}</ul>
      <div class="pad">${btn('addSet', '＋ 加一組', 'alt')}</div>`;
  },

  swap() {
    const s = doc(), e = s?.entries.find(x => x.id === page.entry);
    if (!e) return gone();
    const k = e.sets.filter(x => x.done).length, used = new Set(store.history.flatMap(h => h.entries.map(x => x.ex)));
    const alt = store.catalog.alternatives(e.ex, { exclude: s.entries.map(x => x.ex), used });
    return `${head('更換動作', { left: '取消', sub: `把「${esc(nameOf(e))}」換成同部位的動作` })}
      <p class="tip">${k ? `已完成的 ${k} 組會保留，剩下 ${Math.max(1, e.sets.length - k)} 組換成新動作。` : `沿用 ${e.sets.length} 組，重量帶入新動作上次的紀錄。`}</p>
      ${section('同部位動作')}<ul>${alt.map(x => pickRow(x, '換這個')).join('')}</ul>
      <div class="pad">${btn('nav', '從全部動作挑選', 'alt', `data-v="pick" ${scopeData()} data-entry="${e.id}"`)}</div>`;
  },

  pick() {
    const manage = page.scope === 'manage', g = ui.group ?? '最近', q = ui.q || '';
    let list;
    if (!q && g === '最近') { list = store.recentExercises(20); if (!list.length) list = store.catalog.search({ equipment: ui.equip }).slice(0, 30); else if (ui.equip) list = list.filter(e => e.equipment === ui.equip); } else list = store.catalog.search({ q, group: q || g === '最近' ? undefined : g, equipment: ui.equip, hidden: manage });
    const max = ui.max || 40, exact = q.trim() && store.catalog.find(q);
    return `${head(manage ? '動作清單' : '選擇動作')}
      <div class="pad slim"><label class="f">搜尋<input id="q" type="search" placeholder="例如：臥推、bench press" autocomplete="off" value="${esc(q)}"></label>
      <div class="chips" role="group" aria-label="部位">${['最近', ...GROUPS].map(x => btn('group', x, PART[x] || '', `data-v="${x}" aria-pressed="${!q && g === x}"`)).join('')}</div>
      <label class="f inline">器材<select id="equip"><option value="">全部</option>${EQUIPMENT.map(x => `<option${ui.equip === x ? ' selected' : ''}>${x}</option>`).join('')}</select></label></div>
      <ul class="line-top">${list.slice(0, max).map(x => pickRow(x, manage ? '編輯' : page.entry ? '換這個' : '加入')).join('') || '<li class="empty">找不到符合的動作。</li>'}</ul>
      <div class="pad">${list.length > max ? btn('more', `顯示更多（還有 ${list.length - max} 個）`, 'alt') : ''}${exact && exact.name === q.trim() ? '' : btn('newEx', q.trim() ? `＋ 新增「${esc(q.trim())}」` : '＋ 新增自己的動作', 'alt')}</div>`;
  },

  exercise() {
    const e = page.ex ? store.catalog.get(page.ex) : { name: page.name || '', group: page.group, equipment: '機械' };
    if (!e) return gone();
    const opt = (v, t, on) => `<option value="${v}"${on ? ' selected' : ''}>${t}</option>`;
    return `${head(page.ex ? '編輯動作' : '新增動作', { left: '取消' })}<div class="pad">
      <label class="f">名稱<input id="exName" maxlength="60" value="${esc(e.name)}"></label>
      <label class="f">部位<select id="exGroup">${GROUPS.map(x => opt(x, x, x === e.group)).join('')}</select></label>
      <label class="f">器材<select id="exEquip">${EQUIPMENT.map(x => opt(x, x, x === e.equipment)).join('')}</select></label>
      <label class="f">記錄方式<select id="exKind">${opt('reps', '次數', e.kind !== 'time')}${opt('time', '秒數（例如棒式）', e.kind === 'time')}</select></label>
      <label class="f">重量單位<select id="exUnit">${opt('', `跟預設一樣（${store.library.unit}）`, !e.unit)}${opt('kg', 'kg', e.unit === 'kg')}${opt('lb', 'lb', e.unit === 'lb')}</select></label>
      <label class="sw wide">預設左右分開記<input type="checkbox" id="exSplit"${e.split ? ' checked' : ''}><i></i></label>
      ${btn('saveEx', '儲存', 'go')}${page.ex ? btn('hideEx', e.hidden ? '重新顯示這個動作' : '從清單隱藏', 'danger') : ''}</div>`;
  },

  finish() {
    const s = store.active;
    if (!s) return gone();
    const st = W.stats(s, store.library.unit), left = st.planned - st.sets, t = store.templates.get(s.template);
    if (!st.sets) return `${head('結束訓練', { sub: '還沒有完成任何一組' })}<div class="pad"><p class="note">完成的組要打勾，才會列入紀錄。</p>${btn('back', '回去繼續', 'go')}${sure('cancel', '放棄這次訓練')}</div>`;
    const m = Math.round((Date.now() - new Date(s.start)) / 60000);
    return `${head('練完了！', { left: '回到清單', sub: `${st.sets} 組${m >= 0 && m < 600 ? ` · ${m} 分鐘` : ''} · ${st.volume.toLocaleString()} ${store.library.unit}${st.avgRest !== null ? ` · 平均休息 ${W.clock(st.avgRest)}` : ''}` })}
      ${left ? `<p class="tip warn">還有 ${left} 組沒打勾，不會列入紀錄。</p>` : ''}
      ${statusForm(s)}
      ${t ? `${section('更新課表')}<div class="pad"><label class="ck"><input type="checkbox" id="upVal" checked>把今天的重量和次數存回「${esc(t.name)}」</label><label class="ck"><input type="checkbox" id="upStr">也更新動作項目和順序</label></div>` : ''}
      <div class="pad">${btn('save', '儲存訓練', 'go')}${sure('cancel', '放棄這次訓練')}</div>`;
  },

  history() {
    const h = store.history;
    let month = '', out = '';
    for (const s of h.slice(0, ui.max || 40)) {
      const m = s.date.slice(0, 7);
      if (m !== month) { out += `${month ? '</ul>' : ''}${section(`${+m.slice(0, 4)} 年 ${+m.slice(5)} 月`, `<span class="cnt">${h.filter(x => x.date.startsWith(m)).length} 次</span>`)}<ul>`; month = m; }
      const st = W.stats(s, store.library.unit);
      out += `<li class="ex"><span class="date"><b>${+s.date.slice(8)}</b>${WD[new Date(`${s.date}T00:00`).getDay()]}</span>${btn('nav', `<span class="grow"><b>${title(s)}</b><small>${st.sets} 組 · ${st.volume.toLocaleString()} ${store.library.unit}${st.minutes ? ` · ${st.minutes} 分鐘` : ''}</small></span>${parts(s)}`, 'body row', `data-v="past" data-scope="past" data-id="${s.id}"`)}</li>`;
    }
    return `<header class="title"><h1>歷史紀錄</h1></header>${h.length ? `${out}</ul>${h.length > (ui.max || 40) ? `<div class="pad">${btn('more', '顯示更早的紀錄', 'alt')}</div>` : ''}` : `<ul class="line-top"><li class="empty">練完第一次後會出現在這裡。有 Motra 的紀錄，可以到「設定」匯入。</li></ul>`}`;
  },

  past() {
    const s = doc();
    if (!s) return gone();
    const st = W.stats(s, store.library.unit);
    return `${head(title(s), { sub: `${day(s.date)} · ${st.sets} 組 · ${st.volume.toLocaleString()} ${store.library.unit}${st.avgRest !== null ? ` · 平均休息 ${W.clock(st.avgRest)}` : ''}` })}
      ${section('動作', '<span class="cnt">點一下可修改</span>')}
      <ul>${s.entries.map(e => `<li class="ex">${tab(e.ex)}${btn('nav', `<span class="grow"><b>${esc(nameOf(e))}</b><span class="grps">${grouped(e)}</span></span>${chev}`, 'body row', `data-v="entry" data-scope="past" data-id="${s.id}" data-entry="${e.id}"`)}</li>`).join('')}</ul>
      <div class="pad"><div class="two">${btn('begin', '照這次再練', 'alt', scopeData())}${btn('resume', '補記動作', 'alt')}</div></div>
      ${statusForm(s)}<div class="pad">${btn('saveStatus', '儲存修改', 'go')}${sure('delPast', '刪除這次訓練')}</div>`;
  },

  tplNew() {
    return `${head('新課表', { left: '取消' })}<div class="pad"><label class="f">課表名稱<input id="newName" maxlength="40" placeholder="例如：推日、腿日"></label>${btn('makeTpl', '下一步，加入動作', 'go')}</div>`;
  },

  settings() {
    const y = store.sync, own = location.hostname.endsWith('.github.io') ? `${location.hostname.split('.')[0]}/workout-data` : '', on = !!store.github.token;
    return `<header class="title"><h1>設定</h1></header>
      ${section('GitHub 備份', `<span class="cnt" id="syncText">${syncText()}</span>`)}
      <div class="pad">${demo ? '<p class="note">試用版不能連接備份。正式版上線後，在這裡貼上金鑰即可。</p>' : `
        ${y.message ? `<p class="note red">${esc(y.message)}</p>` : ''}${y.last ? `<p class="note">上次成功：${new Date(y.last).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })}</p>` : ''}
        <label class="f">私人 repo<input id="repo" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="帳號/workout-data" value="${esc(store.github.repo || own)}"></label>
        <label class="f">金鑰<input id="token" type="password" autocomplete="off" placeholder="${on ? '已儲存，要更換時才需要貼上' : 'github_pat_…'}"></label>
        ${btn('connect', on ? '儲存並立即備份' : '連接並備份', 'go')}${on ? sure('disconnect', '移除金鑰') : ''}
        <p class="note">金鑰只存在這支手機。請只給它一個私人 repo 的 Contents 讀寫權限。</p>`}</div>
      ${bodyForm()}
      ${section('匯出 Excel')}<div class="pad">${store.history.length || store.library.body.weights.length ? `${btn('export', '匯出全部紀錄', 'alt')}<p class="note">包含每組明細、每次訓練總覽和體重，可用 Excel、Numbers 或 Google 試算表開啟。</p>` : '<p class="note">有紀錄後就能匯出。</p>'}</div>
      ${section('匯入 Motra 紀錄')}<div class="pad"><label class="alt file">選擇 CSV 檔<input type="file" id="csv" accept=".csv,text/csv,text/plain"></label></div>
      ${section('動作與單位')}<div class="pad"><label class="f">預設重量單位<select id="unit"><option value="kg">公斤（kg）</option><option value="lb"${store.library.unit === 'lb' ? ' selected' : ''}>磅（lb）</option></select></label>${btn('nav', '管理動作清單', 'alt', 'data-v="pick" data-scope="manage"')}</div>`;
  },

  csv() {
    const c = ui.csv;
    if (!c) return gone();
    const p = c.preview, need = FIELDS.filter(([k, , req]) => req && c.map[k] < 0 && !(k === 'reps' && c.map.duration >= 0));
    const opts = k => `<option value="-1">不使用</option>${c.file.headers.map((h, i) => `<option value="${i}"${c.map[k] === i ? ' selected' : ''}>${esc(h || `第 ${i + 1} 欄`)}</option>`).join('')}`;
    const asks = c.map.weight >= 0 && c.map.unit < 0 && !unitIn(c.file.headers[c.map.weight]);
    return `${head('匯入紀錄', { left: '取消', sub: '已自動猜測欄位，請確認對應是否正確' })}
      ${section('欄位對應')}<div class="pad">${FIELDS.map(([k, l, req]) => `<label class="f">${l}${req ? '' : '（可不選）'}<select id="map-${k}" data-map="${k}">${opts(k)}</select></label>`).join('')}
      ${asks ? `<label class="f">檔案沒標單位，重量是<select id="csvUnit"><option value="kg">公斤（kg）</option><option value="lb"${c.unit === 'lb' ? ' selected' : ''}>磅（lb）</option></select></label>` : ''}
      ${c.ask ? `<label class="f">日期寫法<select id="csvOrder"><option value="mdy">月／日／年</option><option value="dmy"${c.order === 'dmy' ? ' selected' : ''}>日／月／年</option></select></label>` : ''}</div>
      ${section('預覽')}<div class="pad">${need.length ? `<p class="note red">請先選擇：${need.map(x => x[1]).join('、')}</p>` : `
        <p><b>${p.sessions.length} 次訓練、${p.sets} 組</b>${c.dup ? `，其中 ${c.dup} 次已匯入過，會略過` : ''}</p>
        ${p.sessions.slice(-3).reverse().map(s => `<p class="note">${s.date}　${s.entries.slice(0, 3).map(e => `${esc(e.name)} ${text(e.sets[0], e.kind)}`).join('、')}</p>`).join('')}
        ${p.newExercises.length ? `<p class="note">有 ${p.newExercises.length} 個動作不在資料庫，會新增到「其他」，之後可以改。</p>` : ''}
        ${p.skipped.length ? `<p class="note red">有 ${p.skipped.length} 列無法匯入，例如第 ${p.skipped[0].row} 筆：${p.skipped[0].why}</p>` : ''}
        <button class="go" data-a="doImport"${p.sessions.length > c.dup ? '' : ' disabled'}>匯入 ${p.sessions.length - c.dup} 次訓練</button>`}</div>`;
  },
};
function bodyForm() {
  const b = store.library.body, u = store.library.unit, now = b.weights.at(-1), v = bmi(b.height, now), show = x => `${W.convert(x.w, x.u, u).toFixed(1).replace(/\.0$/, '')} ${u}`;
  return `${section('身體資料', v ? `<span class="cnt">BMI ${v}</span>` : '')}<div class="pad"><div class="two">
      <label class="f">身高（公分）<input id="height" inputmode="decimal" autocomplete="off" placeholder="例如 170" value="${b.height ?? ''}"></label>
      <label class="f">體重（${u === 'lb' ? '磅' : '公斤'}）<input id="weight" inputmode="decimal" autocomplete="off" placeholder="${now ? `上次 ${show(now)}` : '例如 70'}"></label></div>
      <label class="f">量體重的日期<input id="weighDate" type="date" max="${localDate()}" value="${localDate()}"></label>
      ${btn('saveBody', '儲存身體資料', 'go')}</div>
    ${b.weights.length ? `<ul class="weights">${b.weights.slice(-(ui.max || 5)).reverse().map(x => `<li><span>${day(x.date)}</span><b>${show(x)}</b>${btn('delWeight', ui.sure === x.date ? '確定？' : '刪除', 'link red', `data-e="${x.date}"`)}</li>`).join('')}</ul>${b.weights.length > (ui.max || 5) ? `<div class="pad">${btn('more', '顯示更早的體重', 'alt')}</div>` : ''}` : ''}`;
}
const gone = () => `${head('找不到資料', { sub: '可能已經刪除，或訓練已結束' })}<div class="pad">${btn('home', '回首頁', 'go')}</div>`;
const sure = (act, label) => (ui.sure === act ? btn(act, `確定${label}？`, 'danger on') : btn('sure', label, 'danger', `data-v="${act}"`));
const lastText = x => { const l = store.last(x.id); return l ? `上次 ${text(l.sets.find(s => s.type === 'work') || l.sets[0], x.kind)}` : x.split ? '分左右' : ''; };
const pickRow = (x, label) => `<li class="ex">${tab(x.id)}${btn('choose', `<span class="grow"><b>${esc(x.name)}</b><small>${[x.equipment, lastText(x), x.hidden ? '已隱藏' : ''].filter(Boolean).join(' · ')}</small></span><strong class="cont">${label}</strong>`, 'body row', `data-ex="${x.id}"`)}</li>`;

function editor(e, x, j) {
  const seg = (k, v, label) => btn('put', label, '', `data-k="${k}" data-v="${v}" data-i="${j}" aria-pressed="${x[k] === v}"`);
  const time = e.kind === 'time', small = e.split || partSmall(e.ex);
  const dw = x.u === 'lb' ? 5 : small ? 1 : 2.5, dr = time ? 5 : 1;
  const row = (k, label, v, d) => `<div class="stepper"><label for="in-${k}">${label}</label>${btn('bump', `−${d}`, '', `data-k="${k}" data-d="${-d}" data-i="${j}" aria-label="${label}減 ${d}"`)}<input id="in-${k}" data-k="${k}" data-i="${j}" inputmode="decimal" autocomplete="off" placeholder="待填" value="${v ?? ''}">${btn('bump', `+${d}`, '', `data-k="${k}" data-d="${d}" data-i="${j}" aria-label="${label}加 ${d}"`)}</div>`;
  const side = (a, b) => row(a, x.u === 'lb' ? '磅' : '公斤', x[a], dw) + row(b, time ? '秒' : '次', x[b], dr);
  return `<div class="edit"><div class="seg">${seg('type', 'warmup', '暖身')}${seg('type', 'work', '正式')}${seg('type', 'cooldown', '冷卻')}<span></span>${seg('u', 'kg', 'kg')}${seg('u', 'lb', 'lb')}</div>
    ${e.split ? `<h3>左邊</h3>${side('w', 'r')}<h3>右邊</h3>${side('w2', 'r2')}` : side('w', 'r')}
    <div class="ends">${btn('delSet', '刪除這組', 'link red', `data-i="${j}"`)}${btn('open', '收合', 'link', `data-i="${j}"`)}</div></div>`;
}
const partSmall = ex => ['啞鈴', '壺鈴'].includes(store.catalog.get(ex)?.equipment);

function statusForm(s) {
  ui.status ??= { ...s.status };
  const seg = (k, l, lo, hi) => `<fieldset><legend>${l}<small>1 ${lo}　5 ${hi}</small></legend><div class="rate">${[1, 2, 3, 4, 5].map(n => btn('rate', n, '', `data-k="${k}" data-v="${n}" aria-pressed="${ui.status[k] === n}"`)).join('')}</div></fieldset>`;
  return `${section('當天狀況', '<span class="cnt">可以略過</span>')}<div class="pad">${seg('energy', '精神', '很累', '很好')}${seg('soreness', '痠痛', '沒有', '很痠')}${seg('sleep', '睡眠', '很差', '很好')}
    <label class="f">備註<textarea id="note" rows="3" maxlength="2000">${esc(s.status.note)}</textarea></label>
    <label class="f">日期<input id="date" type="date" max="${localDate()}" value="${s.date}"></label></div>`;
}
const readStatus = s => ({ status: { ...s.status, ...ui.status, note: $('#note').value }, date: $('#date').value || s.date });

// ---------- 頁尾：休息計時與主選單 ----------
const syncText = () => { const y = store.sync; return !store.github.token ? '尚未連接' : y.state === 'busy' ? '備份中…' : y.state === 'error' ? '備份失敗' : y.pending ? `${y.pending} 筆待備份` : '已備份'; };
function foot() {
  const s = store.active, tabs = { home: '記錄', history: '歷史', settings: '設定' };
  const rest = s ? W.restNow(s) : null, training = page.scope === 'active' || page.view === 'finish';
  let out = '';
  if (s && (training || rest !== null) && s.entries.some(e => e.sets.some(x => x.done))) out += `<div class="rest"><span>組間休息</span><strong id="clock">${rest === null ? '—' : W.clock(rest)}</strong></div>`;
  if (tabs[page.view]) out += `<nav aria-label="主選單">${Object.entries(tabs).map(([v, t]) => btn('tab', t + (v === 'settings' && store.github.token && store.sync.state === 'error' ? '（備份失敗）' : ''), '', `data-v="${v}" aria-current="${page.view === v ? 'page' : 'false'}"`)).join('')}</nav>`;
  return out;
}
function render(fresh) {
  paint($('#view'), V[page.view](), fresh);
  paint($('#foot'), foot());
  if (fresh) scrollTo(0, 0);
}
setInterval(() => { const c = $('#clock'); if (!c || !store?.active) return; const r = W.restNow(store.active); c.textContent = r === null ? '—' : W.clock(r); }, 500);
let toastT;
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }

// ---------- 點按 ----------
const add = async exId => {
  const ex = store.ex(exId), last = store.last(exId), u = store.catalog.unitOf(exId);
  if (page.entry) await mutate(s => W.swapEntry(s, page.entry, ex, last, u)); else await mutate(s => W.addEntry(s, ex, last, u));
  const edit = !!page.entry;
  // 選完就回到清單；從「更換」進到「全部動作」時要退兩層
  const steps = page.view === 'pick' && page.entry ? 2 : 1;
  if (depth >= steps) { afterBack = { edit }; leave(steps); } else go('list', { scope: page.scope, id: page.id }, { replace: true });
};
let afterBack = null;
addEventListener('popstate', () => { if (afterBack) { ui = afterBack.edit ? { edit: true } : {}; afterBack = null; render(); } });

const A = {
  back, home: () => go('home', {}, { reset: true }),
  tab: d => go(d.v, {}, { reset: true }),
  nav({ v, a, replace, ...p }) { go(v, p, { replace: !!replace }); },
  sure(d) { ui.sure = d.v; render(); },
  more() { ui.max = (ui.max || 40) + 60; render(); },
  async begin(d) {
    if (store.active) return toast('先結束進行中的訓練');
    await store.begin(d.scope === 'tpl' ? { templateId: d.id } : d.scope === 'past' ? { sessionId: d.id } : {});
    go('list', { scope: 'active' }, { reset: true });
    depth = 0;
    if (!d.scope) go('pick', { scope: 'active' });
  },
  editList() { ui = { edit: !ui.edit }; render(); },
  move: d => mutate(s => W.moveEntry(s, d.e, +d.to)),
  async delEntry(d) { if (ui.sure !== d.e) { ui.sure = d.e; return render(); } ui.sure = null; return mutate(s => W.removeEntry(s, d.e)); },
  choose(d) { return page.scope === 'manage' ? go('exercise', { ex: d.ex }) : add(d.ex); },
  group(d) { ui = { ...ui, group: d.v, q: '', max: 0 }; $('#q').value = ''; render(); },
  newEx() { go('exercise', { name: (ui.q || '').trim(), group: GROUPS.includes(ui.group) ? ui.group : '其他', from: { ...page } }); },
  async saveEx() {
    const old = page.ex ? store.catalog.get(page.ex) : {};
    const e = await store.saveExercise({ ...(page.ex ? { id: page.ex, hidden: old.hidden } : {}), name: $('#exName').value, group: $('#exGroup').value, equipment: $('#exEquip').value, kind: $('#exKind').value, unit: $('#exUnit').value || null, split: $('#exSplit').checked });
    toast('已儲存');
    const from = page.from;
    if (!from || from.scope === 'manage') return back();
    page = from; // 新增後直接加入訓練
    const ex = store.ex(e.id), u = store.catalog.unitOf(e.id);
    await mutate(s => (from.entry ? W.swapEntry(s, from.entry, ex, null, u) : W.addEntry(s, ex, null, u)), from);
    return leave(from.entry ? 3 : 2);
  },
  async hideEx() { const e = store.catalog.get(page.ex); await store.saveExercise({ ...e, hidden: !e.hidden }); back(); },

  open(d) { ui.open = ui.open === +d.i ? null : +d.i; render(); },
  async check(d) { ui.open = null; await store.toggleSet(page.entry, +d.i); },
  put: d => mutate(s => W.updateSet(s, page.entry, +d.i, { [d.k]: d.v })),
  bump: d => mutate(s => {
    const x = s.entries.find(e => e.id === page.entry).sets[+d.i];
    return W.updateSet(s, page.entry, +d.i, { [d.k]: Math.max(0, Math.round(((x[d.k] ?? 0) + +d.d) * 100) / 100) });
  }),
  async addSet() { const e = doc().entries.find(x => x.id === page.entry); await mutate(s => W.addSet(s, page.entry, store.catalog.get(e.ex), store.catalog.unitOf(e.ex))); },
  async delSet(d) {
    ui.open = null;
    if (page.scope === 'past' && doc().entries.find(x => x.id === page.entry).sets.length === 1) { const { entry } = page; await mutate(s => W.removeEntry(s, entry)); return back(); }
    return mutate(s => W.removeSet(s, page.entry, +d.i));
  },

  rate(d) { ui.status[d.k] = ui.status[d.k] === +d.v ? null : +d.v; render(); },
  async save() {
    const s = store.active, r = await store.finish({ ...readStatus(s), updateValues: !!$('#upVal')?.checked, updateStructure: !!$('#upStr')?.checked });
    go('home', {}, { reset: true }); toast(`完成！共 ${W.stats(r.session).sets} 組`); store.backup();
  },
  async cancel() { await store.cancel(); go('home', {}, { reset: true }); toast('已放棄這次訓練'); },
  async saveStatus() { const v = readStatus(doc()); await store.editPast(page.id, s => ({ ...s, ...v })); toast('已儲存'); },
  async resume() { if (store.active) return toast('先結束進行中的訓練'); await store.resume(page.id); return go('list', { scope: 'active' }, { reset: true }); },
  async delPast() { await store.removeSession(page.id); back(); toast('已刪除'); },
  async toTpl() { const s = doc(), t = await store.saveAsTemplate(s.id, s.title || `${day(s.date)} 課表`); go('list', { scope: 'tpl', id: t.id }, { replace: true }); toast('已存成課表，可以在這裡改名'); },
  async makeTpl() { const n = $('#newName').value.trim(); if (!n) return toast('請填課表名稱'); const t = await store.createTemplate(n); go('list', { scope: 'tpl', id: t.id }, { replace: true }); return go('pick', { scope: 'tpl', id: t.id }); },
  async delTpl() { await store.removeTemplate(page.id); back(); toast('已刪除課表，訓練紀錄不受影響'); },

  async connect() { await store.connect($('#repo').value, $('#token').value); $('#token').value = ''; render(); toast(store.sync.state === 'ok' ? '備份成功' : store.sync.message); },
  async disconnect() { await store.disconnect(); ui = {}; render(); toast('已移除金鑰，紀錄仍在手機上'); },
  async saveBody() {
    const read = id => { const t = $(id).value.replace(',', '.').trim(), n = Number(t); if (t && !(n > 0)) throw new Error('請填數字'); return t ? n : null; };
    const height = read('#height'), weight = read('#weight');
    if (!height && !weight && !store.library.body.height) return toast('請填身高或體重');
    await store.saveBody({ height, ...(weight ? { weight, date: $('#weighDate').value || localDate() } : {}) });
    $('#weight').value = ''; return toast('已儲存');
  },
  delWeight(d) { if (ui.sure !== d.e) { ui.sure = d.e; return render(); } ui.sure = null; return store.saveBody({ date: d.e, weight: null }); },
  async export() {
    const name = `健身紀錄-${localDate()}.xlsx`, blob = workbook(exportSheets(store.history, store.catalog, store.library.body, store.library.unit)), file = new File([blob], name, { type: blob.type });
    // 手機用分享選單，可存到「檔案」或傳出去；電腦直接下載
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return undefined; }
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return toast('已匯出 Excel 檔');
  },
  async doImport() { const n = await store.importSessions(ui.csv.preview); go('history', {}, { reset: true }); toast(`已匯入 ${n} 次訓練`); },
};

let last = Promise.resolve();
document.addEventListener('click', ev => {
  const b = ev.target.closest('button[data-a]');
  if (!b || b.disabled) return;
  if (b.dataset.a !== 'sure' && ui.sure && b.dataset.a !== ui.sure && b.dataset.e !== ui.sure) { ui.sure = null; render(); }
  const at = page;
  // 依序處理；如果前一個動作已經換頁，就忽略在舊畫面上的點按
  last = last.then(() => (at === page ? A[b.dataset.a]({ ...b.dataset }) : null)).catch(e => { console.error(e); toast(e.message || '發生錯誤，請再試一次'); });
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'q') { ui.q = t.value; ui.max = 0; render(); }
  if (t.dataset.k && t.dataset.i) {
    const raw = t.value.replace(',', '.').trim(), n = raw === '' ? null : Number(raw), weight = t.dataset.k[0] === 'w';
    if (n !== null && !(n >= 0)) return;
    mutate(s => W.updateSet(s, page.entry, +t.dataset.i, { [t.dataset.k]: weight ? n : n ?? 0 })).catch(e => toast(e.message));
  }
});
document.addEventListener('focusin', ev => { if (ev.target.matches('.stepper input')) ev.target.select(); });
document.addEventListener('focusout', ev => { if (ev.target.matches('.stepper input')) setTimeout(() => render()); });
function readCsv(c) {
  const found = detectOrder(c.map.date < 0 ? [] : c.file.rows.map(r => r[c.map.date]));
  c.ask = found === null;
  c.preview = buildImport(c.file, c.map, { unit: c.unit, order: found || c.order, catalog: store.catalog });
  c.dup = c.preview.sessions.filter(s => store.sessions.has(s.id)).length;
}
document.addEventListener('change', async ev => {
  const t = ev.target;
  try {
    if (t.id === 'split') await mutate(s => W.setSplit(s, page.entry, t.checked));
    if (t.id === 'equip') { ui.equip = t.value || undefined; render(); }
    if (t.id === 'unit') await store.setUnit(t.value);
    if (t.id === 'tplName' && t.value.trim()) await store.editTemplate(page.id, s => ({ ...s, title: t.value.trim() }));
    if (t.id === 'csv' && t.files[0]) {
      const file = parseCSV(await t.files[0].text());
      if (!file.rows.length) return toast('這個檔案沒有資料');
      const c = { file, map: guessMapping(file.headers), unit: store.library.unit, order: 'mdy' };
      readCsv(c); go('csv'); ui.csv = c; render(true);
    }
    if (ui.csv && (t.dataset.map || t.id === 'csvUnit' || t.id === 'csvOrder')) {
      if (t.dataset.map) ui.csv.map[t.dataset.map] = +t.value; else ui.csv[t.id === 'csvUnit' ? 'unit' : 'order'] = t.value;
      readCsv(ui.csv); render();
    }
  } catch (e) { console.error(e); toast(e.message); }
});

export async function boot({ seed, db } = {}) {
  demo = !!seed;
  try {
    const builtin = await (await fetch('data/catalog.json')).json();
    store = new Store({ db: db || new DB(), builtin });
    await store.load();
    if (seed) await seed(store);
  } catch (e) {
    console.error(e);
    $('#view').innerHTML = '<header class="title"><h1>無法開啟</h1><p>讀不到手機上的資料。請確認不是無痕模式，再重新開啟。</p></header>';
    return;
  }
  history.replaceState({ page, depth }, '');
  if (store.active) page = { view: 'home' };
  render(true);
  let queued = false;
  store.subscribe(what => {
    if (what === 'sync') { const t = $('#syncText'); if (t) t.textContent = syncText(); return; }
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; render(); });
  });
  sortable($('#view'), (from, to) => { const id = doc()?.entries[from]?.id; if (id) mutate(s => W.moveEntry(s, id, to)).catch(e => toast(e.message)); });
  store.backup();
  addEventListener('online', () => store.backup());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && store.sync.pending) store.backup(); });
  navigator.storage?.persist?.();
  // 先載入常用字，之後離線也能正常顯示
  setTimeout(() => document.fonts?.load("700 20px WenKai", builtinText()).catch(() => {}), 1500);
}
const builtinText = () => store.catalog.list.filter(e => e.common).map(e => e.name).join('') + '今天練什麼結束訓練歷史紀錄設定選擇動作更換新課表0123456789kglb×.月日年';
