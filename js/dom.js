// 小型畫面更新工具：把新的 HTML 比對到現有畫面，只改有變的地方。
// 這樣重畫時，輸入中的欄位、捲動位置和點按都不會被打斷
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function attrs(a, b) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
}
function patch(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName || (a.nodeType === 1 && a.id !== b.id)) return a.replaceWith(b);
  if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return undefined; }
  attrs(a, b);
  if (a.matches('input,textarea,select') && a !== document.activeElement) {
    if (a.type === 'checkbox') a.checked = b.checked;
    else if (a.nodeName === 'INPUT') a.value = b.value;
  }
  if (a.nodeName === 'TEXTAREA') return undefined; // 內容由使用者掌握
  children(a, b);
  return undefined;
}
function children(a, b) {
  const x = [...a.childNodes], y = [...b.childNodes];
  y.forEach((n, i) => (x[i] ? patch(x[i], n) : a.append(n)));
  x.slice(y.length).forEach(n => n.remove());
}
export function paint(el, html, fresh) {
  if (fresh) { el.innerHTML = html; return; }
  const t = document.createElement('template');
  t.innerHTML = html;
  children(el, document.importNode(t.content, true));
}

// 拖曳排序：按住 [data-drag] 把手上下移動。done(原位置, 新位置)
export function sortable(root, done) {
  root.addEventListener('pointerdown', ev => {
    const handle = ev.target.closest('[data-drag]');
    if (!handle || ev.button) return;
    const row = handle.closest('li'), rows = [...row.parentElement.children].filter(r => r.querySelector('[data-drag]'));
    const from = rows.indexOf(row), mids = rows.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }), h = row.offsetHeight, y0 = ev.clientY;
    let to = from;
    ev.preventDefault();
    handle.setPointerCapture(ev.pointerId);
    row.classList.add('drag');
    const move = e => {
      const dy = e.clientY - y0, mid = mids[from] + dy;
      to = mids.filter((m, i) => i !== from && m < mid).length;
      row.style.transform = `translateY(${dy}px)`;
      rows.forEach((r, i) => { if (i !== from) r.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : ''; });
    };
    const end = e => {
      handle.removeEventListener('pointermove', move);
      row.classList.remove('drag');
      rows.forEach(r => { r.style.transform = ''; });
      if (e.type === 'pointerup' && to !== from) done(from, to);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end, { once: true });
    handle.addEventListener('pointercancel', end, { once: true });
  });
}
