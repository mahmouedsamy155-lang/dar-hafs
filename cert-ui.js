/* cert-ui.js — شاشات الشهادات (٣.٢ القائمة + ٣.٣ المحرر) فوق cert-engine.js
 * واجهة DOM مستقلة تُركَّب داخل صفحة React: mount(host, api)
 */
import * as E from './cert-engine.js';

const dhCfm = (m, ok) => (typeof window !== 'undefined' && window.dhConfirm) ? window.dhConfirm(m, ok) : Promise.resolve(typeof window !== 'undefined' ? window.confirm(m) : true);

const FONT_CHOICES = [
  ['naskh', 'نسخ'], ['cairo', 'القاهرة'], ['classic', 'كلاسيك'], ['modern', 'حديث'],
];
const PERIODS = [['all', 'الكل'], ['today', 'اليوم'], ['week', 'هذا الأسبوع'], ['month', 'هذا الشهر'], ['year', 'هذه السنة']];
const PERIOD_MS = { today: 86400000, week: 604800000, month: 2592000000, year: 31536000000 };
const SAMPLE = { name: 'اسم الطالب', title: 'شهادة تقدير', achievement: 'المركز الأول', date: '', number: '', org: '', teacher: '', supervisor: '', body: '' };

const el = (tag, attrs, ...kids) => {
  const node = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return node;
};
const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };
const add = (parent, ...kids) => { for (const k of kids.flat()) if (k != null && k !== false) parent.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); return parent; };
const clone = (v) => JSON.parse(JSON.stringify(v));
const pct = (v) => `${Math.round(v * 10) / 10}%`;
/* ── shared modern dropdown (DOM version, same classes as app.js DhSelect) ── */
let dhOpenSel = null;
function dhIcon(path, cls, sw) {
  const holder = document.createElement('span');
  holder.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw || 2}" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  return holder.firstChild;
}
function selDom({ value, options, onChange, placeholder = 'اختر…', disabled = false, style = '', className = '', label = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'dh-sel' + (className ? ' ' + className : '');
  if (style) wrap.style.cssText = style;
  let val = value == null ? '' : String(value);
  let panel = null, backdrop = null, act = 0, q = '';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dh-sel-btn';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  if (disabled) btn.disabled = true;
  const txt = document.createElement('span'); txt.className = 'dh-sel-txt';
  if (label) { const l = document.createElement('span'); l.className = 'dh-sel-lab'; l.textContent = label; txt.appendChild(l); }
  const valEl = document.createElement('span'); valEl.className = 'dh-sel-val';
  txt.appendChild(valEl);
  btn.append(dhIcon('m6 9 6 6 6-6', 'dh-sel-chev'), txt);
  wrap.appendChild(btn);

  const labelOf = (v) => { const o = options.find((x) => String(x[0]) === String(v)); return o ? o[1] : null; };
  const paintVal = () => { const t = labelOf(val); valEl.textContent = t == null ? placeholder : t; valEl.classList.toggle('ph', t == null); };
  paintVal();
  const isPhone = () => window.matchMedia('(max-width:480px)').matches;
  const filtered = () => { const s = q.trim(); return options.filter((o) => !s || String(o[1]).includes(s) || String(o[0]).includes(s)); };

  function place() {
    if (!panel || !panel.classList.contains('dh-sel-panel')) return;
    const r = btn.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 14, above = r.top - 14;
    const up = below < 220 && above > below;
    panel.style.left = Math.round(r.left) + 'px';
    panel.style.width = Math.round(r.width) + 'px';
    panel.style.maxHeight = Math.round(Math.max(150, Math.min(280, up ? above : below))) + 'px';
    if (up) { panel.style.top = 'auto'; panel.style.bottom = Math.round(window.innerHeight - r.top + 6) + 'px'; }
    else { panel.style.bottom = 'auto'; panel.style.top = Math.round(r.bottom + 6) + 'px'; }
  }
  function onMove() {
    if (!panel) return;
    if (!document.body.contains(btn)) { shut(); return; }
    const r = btn.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { shut(); return; }
    place();
  }
  function outside(e) {
    if (!panel) return;
    if (panel.contains(e.target) || btn.contains(e.target)) return;
    shut();
  }
  function rowsFor(host) {
    host.innerHTML = '';
    const list = filtered();
    if (!list.length) { const e = document.createElement('div'); e.className = 'dh-sel-empty'; e.textContent = 'لا توجد نتائج'; host.appendChild(e); return; }
    list.forEach((o, i) => {
      const row = document.createElement('div');
      row.className = 'dh-sel-opt' + (String(o[0]) === val ? ' on' : '') + (i === act ? ' act' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(o[0]) === val ? 'true' : 'false');
      const t = document.createElement('span'); t.className = 'dh-sel-opt-t'; t.textContent = o[1];
      row.appendChild(t);
      row.appendChild(dhIcon('m5 12 5 5L20 7', 'dh-sel-check', 2.5));
      row.addEventListener('mouseenter', () => { act = i; });
      row.addEventListener('click', () => pick(o[0]));
      host.appendChild(row);
    });
  }
  function onKey(e) {
    if (!panel) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); open(); }
      return;
    }
    const list = filtered();
    const host = panel.querySelector('[role="listbox"]');
    if (e.key === 'Escape') { e.preventDefault(); shut(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); act = Math.min(list.length - 1, act + 1); rowsFor(host); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); rowsFor(host); }
    else if (e.key === 'Enter') { e.preventDefault(); if (list[act]) pick(list[act][0]); }
    else if (e.key === 'Tab') shut();
  }
  function pick(v) { val = String(v); paintVal(); shut(); onChange(val); }
  function build() {
    const searchable = options.length > 8;
    let head = null;
    if (searchable) {
      head = document.createElement('div');
      head.className = 'dh-sel-search';
      const mag = document.createElement('span');
      mag.innerHTML = '<svg class="dh-sel-mag" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
      const inp = document.createElement('input');
      inp.placeholder = 'بحث…';
      inp.setAttribute('aria-label', 'بحث');
      inp.addEventListener('input', () => { q = inp.value; act = 0; rowsFor(listHost); });
      inp.addEventListener('keydown', onKey);
      head.append(mag.firstChild, inp);
      head._inp = inp;
    }
    var listHost = document.createElement('div');
    listHost.setAttribute('role', 'listbox');
    if (isPhone()) {
      backdrop = document.createElement('div');
      backdrop.className = 'dh-sel-backdrop';
      backdrop.addEventListener('click', shut);
      panel = document.createElement('div');
      panel.className = 'dh-sel-sheet';
      const grab = document.createElement('div'); grab.className = 'dh-sel-grab';
      panel.append(grab);
      if (head) panel.append(head);
      panel.append(listHost);
      panel.addEventListener('click', (e) => e.stopPropagation());
      backdrop.appendChild(panel);
      document.body.appendChild(backdrop);
    } else {
      panel = document.createElement('div');
      panel.className = 'dh-sel-panel';
      if (head) panel.append(head);
      panel.append(listHost);
      document.body.appendChild(panel);
      place();
    }
    rowsFor(listHost);
    if (head && head._inp) setTimeout(() => { try { head._inp.focus({ preventScroll: true }); } catch (e) {} }, 20);
  }
  function closePanel() {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    panel = null; backdrop = null; q = '';
    btn.setAttribute('aria-expanded', 'false');
  }
  function shut() {
    document.removeEventListener('mousedown', outside, true);
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
    closePanel();
    if (dhOpenSel === shut) dhOpenSel = null;
  }
  function open() {
    if (disabled || panel) return;
    if (dhOpenSel && dhOpenSel !== shut) dhOpenSel();
    dhOpenSel = shut;
    act = Math.max(0, options.findIndex((o) => String(o[0]) === val));
    build();
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
  }
  btn.addEventListener('click', () => { if (panel) shut(); else open(); });
  btn.addEventListener('keydown', onKey);
  wrap._close = shut;
  return wrap;
}


const CSS = `
.cu-root{font-family:'Noto Naskh Arabic',system-ui,sans-serif;color:var(--foreground,#2B2A26)}
.cu-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.75rem}
.cu-title{font-size:1.15rem;font-weight:700}
.cu-sub{font-size:.75rem;color:#6B6A62}
.cu-btn{display:inline-flex;align-items:center;gap:.35rem;border:1px solid #D8D3C4;background:#fff;border-radius:.5rem;padding:.35rem .7rem;font-size:.8rem;cursor:pointer;white-space:nowrap}
.cu-btn:hover{background:#F7F4EA}
.cu-btn.pri{background:#3F6B3F;border-color:#3F6B3F;color:#fff}
.cu-btn.gold{background:#C9A227;border-color:#C9A227;color:#231f14}
.cu-btn[disabled]{opacity:.45;cursor:not-allowed}
.cu-tabs{display:flex;gap:.25rem;border-bottom:1px solid #E4DFD0;margin-bottom:.75rem}
.cu-tab{padding:.45rem .8rem;font-size:.85rem;cursor:pointer;border:0;background:none;border-bottom:2px solid transparent}
.cu-tab.on{border-bottom-color:#3F6B3F;font-weight:700;color:#3F6B3F}
.cu-grid{display:grid;gap:.75rem;grid-template-columns:1fr}
@media(min-width:640px){.cu-grid{grid-template-columns:repeat(2,1fr)}}
@media(min-width:1100px){.cu-grid{grid-template-columns:repeat(3,1fr)}}
.cu-card{border:1px solid #E4DFD0;border-radius:.6rem;background:#fff;overflow:hidden;display:flex;flex-direction:column}
.cu-thumb{background:#F3EFE2;display:grid;place-items:center;padding:.4rem;cursor:pointer;min-height:90px}
.cu-thumb canvas{max-width:100%;height:auto;box-shadow:0 1px 4px rgba(0,0,0,.12)}
.cu-card-b{padding:.5rem .6rem;display:flex;flex-direction:column;gap:.35rem}
.cu-name{font-weight:700;font-size:.85rem}
.cu-meta{font-size:.72rem;color:#6B6A62}
.cu-acts{display:flex;flex-wrap:wrap;gap:.25rem}
.cu-mini{font-size:.72rem;padding:.2rem .45rem;border:1px solid #E4DFD0;border-radius:.4rem;background:#fff;cursor:pointer}
.cu-mini:hover{background:#F7F4EA}
.cu-mini.del{color:#B42318;border-color:#F1C9C4}
.cu-bar{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;margin-bottom:.6rem}
.cu-in,.cu-sel,.cu-ta{border:1px solid #D8D3C4;border-radius:.45rem;padding:.3rem .45rem;font-size:.8rem;background:#fff;font-family:inherit;width:100%}
.cu-ta{min-height:5.2rem;resize:vertical}
.cu-lab{font-size:.72rem;color:#5D5B52;display:block;margin-bottom:.15rem}
.cu-empty{padding:2rem;text-align:center;color:#6B6A62;font-size:.85rem}
.cu-modal{position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:clamp(.5rem,2vh,1rem);overflow:hidden;overscroll-behavior:contain}
.cu-win{background:#FBF8F0;border-radius:.7rem;width:100%;max-width:1320px;max-height:calc(100dvh - 1rem);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.35)}
.cu-win-h{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.55rem .8rem;border-bottom:1px solid #E4DFD0;background:#fff}
.cu-win-b{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:.6rem .8rem 1rem}
.cu-share-foot{flex:0 0 auto;padding:.6rem .8rem .8rem;border-top:1px solid #E4DFD0;background:#FBF8F0;display:grid;gap:.4rem}
.cu-share-row{display:flex;gap:.4rem;min-width:0}
.cu-share-row .cu-in{min-width:0}
body:has(.cu-modal) .dh-toasts{display:none!important}
@media(max-width:639px){.cu-modal{padding:.25rem}.cu-win{max-height:calc(100dvh - .5rem);border-radius:.6rem}.cu-win-h{padding:.5rem .65rem}.cu-win-b{padding:.55rem .65rem .8rem}}
.cu-cols{display:grid;gap:.6rem;grid-template-columns:1fr}
@media(min-width:1000px){.cu-cols{grid-template-columns:1fr 360px}}
.cu-stagewrap{background:#EFEAD9;border:1px solid #E4DFD0;border-radius:.5rem;padding:.5rem;display:flex;justify-content:center;align-items:flex-start;overflow:auto}
.cu-stage{position:relative;overflow:hidden}
.cu-inner{position:absolute;top:0;left:0;transform-origin:top left}
.cu-inner canvas{display:block}
.cu-box{position:absolute;border:1px dashed rgba(63,107,63,.55);box-sizing:border-box}
.cu-box.on{border:1px solid #3F6B3F;box-shadow:0 0 0 1px rgba(63,107,63,.35)}
.cu-box.lk{border-style:dotted;border-color:#9A9382}
.cu-h{position:absolute;width:11px;height:11px;background:#fff;border:1px solid #3F6B3F;border-radius:2px;box-sizing:border-box}
.cu-h.tl{left:-6px;top:-6px;cursor:nwse-resize}.cu-h.tr{right:-6px;top:-6px;cursor:nesw-resize}
.cu-h.bl{left:-6px;bottom:-6px;cursor:nesw-resize}.cu-h.br{right:-6px;bottom:-6px;cursor:nwse-resize}
.cu-rot{position:absolute;left:50%;top:-26px;margin-left:-8px;width:16px;height:16px;border-radius:50%;background:#C9A227;border:1px solid #8a6f18;cursor:grab}
.cu-panel{border:1px solid #E4DFD0;border-radius:.5rem;background:#fff;display:flex;flex-direction:column;min-height:0}
.cu-panel-b{padding:.5rem;display:flex;flex-direction:column;gap:.5rem;max-height:62vh;overflow:auto}
.cu-row{display:grid;grid-template-columns:1fr 1fr;gap:.4rem}
.cu-row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:.4rem}
.cu-sec{border-top:1px dashed #E4DFD0;padding-top:.45rem;margin-top:.2rem}
.cu-sec-t{font-size:.74rem;font-weight:700;color:#3F6B3F;margin-bottom:.3rem}
.cu-layers{display:flex;flex-direction:column;gap:.2rem;max-height:11rem;overflow:auto}
.cu-lyr{display:flex;align-items:center;justify-content:space-between;gap:.3rem;border:1px solid #E4DFD0;border-radius:.35rem;padding:.2rem .35rem;font-size:.74rem;cursor:pointer;background:#fff}
.cu-lyr.on{border-color:#3F6B3F;background:#F1F6EE}
.cu-warn{background:#FFF6E5;border:1px solid #E9C46A;border-radius:.45rem;padding:.35rem .5rem;font-size:.74rem;margin-bottom:.5rem}
.cu-warn div+div{margin-top:.15rem}
.cu-sw{display:flex;gap:.25rem;flex-wrap:wrap}
.cu-sw button{width:20px;height:20px;border-radius:4px;border:1px solid #CFC8B6;cursor:pointer}
.cu-chk{display:flex;align-items:center;gap:.3rem;font-size:.76rem}
.cu-num{width:100%;border:1px solid #D8D3C4;border-radius:.4rem;padding:.22rem .35rem;font-size:.78rem;text-align:center}
.cu-mini2{font-size:.72rem;padding:.22rem .4rem;border:1px solid #E4DFD0;border-radius:.35rem;background:#fff;cursor:pointer}
.cu-list{max-height:16rem;overflow:auto;border:1px solid #E4DFD0;border-radius:.45rem;padding:.3rem}
.cu-li{display:flex;align-items:center;gap:.35rem;font-size:.8rem;padding:.15rem .2rem}
`;


function dhDateField(iso, onIso) {
  const wrap = el('div', { class: 'dh-date' });
  const val = iso ? String(iso).slice(0, 10) : '';
  const txt = el('input', { type: 'text', inputMode: 'numeric', dir: 'ltr', placeholder: 'يوم/شهر/سنة', value: val ? val.split('-').reverse().join('/') : '' });
  const native = el('input', { type: 'date', tabindex: '-1', 'aria-hidden': 'true', value: val });
  const btn = el('button', { type: 'button', 'aria-label': 'فتح التقويم' });
  btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
  txt.addEventListener('focus', () => txt.select());
  txt.addEventListener('input', () => {
    const dg = String(txt.value).replace(/\D/g, '').slice(0, 8);
    let out = dg;
    if (dg.length > 4) out = `${dg.slice(0, 2)}/${dg.slice(2, 4)}/${dg.slice(4)}`;
    else if (dg.length > 2) out = `${dg.slice(0, 2)}/${dg.slice(2)}`;
    txt.value = out;
    if (dg.length === 8) {
      const dd = dg.slice(0, 2), mm = dg.slice(2, 4), yy = dg.slice(4);
      const dt = new Date(`${yy}-${mm}-${dd}T00:00:00`);
      if (!isNaN(dt.getTime()) && dt.getDate() === Number(dd) && dt.getMonth() + 1 === Number(mm)) onIso(`${yy}-${mm}-${dd}`);
    }
  });
  txt.addEventListener('blur', () => { txt.value = native.value ? native.value.split('-').reverse().join('/') : ''; });
  btn.addEventListener('click', () => { try { native.showPicker(); } catch (err) { native.focus(); } });
  native.addEventListener('change', () => { const v = native.value || ''; txt.value = v ? v.split('-').reverse().join('/') : ''; onIso(v); });
  wrap.append(txt, native, btn);
  return wrap;
}

function ensureCss() {
  if (document.getElementById('cu-css')) return;
  document.head.appendChild(el('style', { id: 'cu-css', text: CSS }));
}

export function mount(host, api) {
  ensureCss();
  const S = {
    tab: 'templates',
    search: '',
    period: 'all',
    templates: clone(api.templates || []),
    certs: clone(api.certificates || []),
    mode: null,
    design: null,
    data: null,
    rec: null,
    name: '',
    zoom: 0.6,
    sel: null,
    history: [],
    future: [],
    saveTimer: 0,
    dirty: false,
  };
  const root = el('div', { class: 'cu-root' });
  host.appendChild(root);
  let editor = null;

  const identity = () => {
    const o = api.org || {};
    return {
      primary: o.primary_color || o.primary || '#3F6B3F',
      gold: o.gold_color || o.gold || '#C9A227',
      org: o.name || o.org || 'دار حفص',
      logo: o.logo || o.logo_url || null,
    };
  };
  const saveRec = async (table, rec) => {
    const r = { ...rec };
    if (!r.id) r.id = (crypto.randomUUID ? crypto.randomUUID() : `r${Date.now()}${Math.random().toString(16).slice(2)}`);
    try {
      const out = await api.save(table, r);
      return out && out.id ? { ...r, ...out } : r;
    } catch (err) { console.warn('cu-save-failed', table, err && err.message, (err&&err.stack||'').split('\n').slice(0,4).join(' | ')); return r; }
  };
  const students = () => (api.students || []).filter((s) => s.active !== false);
  const teachers = () => (api.teachers || []).map((t) => t.name).filter(Boolean);
  const studentName = (id) => (api.students || []).find((s) => s.id === id)?.name || '—';

  /* ───────────── list screen ───────────── */
  function renderList() {
    clear(root);
    const head = el('div', { class: 'cu-head' },
      el('div', null,
        el('div', { class: 'cu-title', text: api.title || 'شهادات التقدير' }),
        el('div', { class: 'cu-sub', text: `${S.templates.length} قالب · ${S.certs.length} شهادة` })),
      el('div', { class: 'cu-acts' },
        el('button', { class: 'cu-btn', onclick: () => pickImage((src) => fromImage(src)) }, 'قالب شهادة من صورة'),
        el('button', { class: 'cu-btn', onclick: () => openEditor({ mode: 'template' }) }, 'قالب جديد'),
        el('button', { class: 'cu-btn pri', onclick: () => openEditor({ mode: 'certificate' }) }, 'إنشاء شهادة')));
    root.appendChild(head);
    const tabs = el('div', { class: 'cu-tabs' },
      tabBtn('templates', `قوالب الشهادات (${S.templates.length})`),
      tabBtn('certs', `الشهادات المنشأة (${S.certs.length})`));
    root.appendChild(tabs);
    root.appendChild(S.tab === 'templates' ? templatesTab() : certsTab());
  }
  function tabBtn(key, label) {
    return el('button', { class: `cu-tab${S.tab === key ? ' on' : ''}`, onclick: () => { S.tab = key; renderList(); } }, label);
  }

  const PRESETS = [
    { name: 'كلاسيكي', apply: (d) => d },
    { name: 'حديث', apply: (d) => { d.bg = '#FFFFFF'; d.frame = { ...d.frame, show: false }; d.decor = { ...d.decor, show: false }; d.elements.forEach((e) => { e.font = E.FONTS.cairo; if (e.field === 'title' || e.field === 'org') e.color = '#1F4A38'; }); d.elements.push({ id: 'preset-modern-band', type: 'rect', x: 0, y: 0, w: d.width, h: Math.max(18, Math.round(d.height * 0.035)), fill: '#1F4A38', locked: true }); return d; } },
    { name: 'ذهبي', apply: (d) => { d.bg = '#FFF9EC'; d.frame = { show: true, color: '#C9A227', width: 10, inset: 16 }; d.decor = { ...d.decor, show: true, color: '#C9A227' }; d.elements.forEach((e) => { if (e.field === 'title' || e.field === 'org') e.color = '#A8862A'; }); return d; } },
    { name: 'بسيط', apply: (d) => { d.bg = '#FFFFFF'; d.frame = { ...d.frame, show: false }; d.decor = { ...d.decor, show: false }; d.elements = d.elements.filter((e) => e.field !== 'logo'); d.elements.forEach((e) => { e.color = '#2B2A26'; }); return d; } },
  ];
  function presetDesign(p) {
    return p.apply(E.createDefaultDesign({ ...identity(), pageSize: 'A4', orientation: 'landscape' }));
  }

  function templatesTab() {
    const wrap = el('div');
    const ptitle = el('div', { class: 'cu-sec-t', text: 'قوالب جاهزة' });
    const pgrid = el('div', { class: 'cu-grid' });
    for (const p of PRESETS) {
      const d = presetDesign(p);
      const thumb = el('div', { class: 'cu-thumb', onclick: () => previewModal(d, SAMPLE) });
      const cv = el('canvas');
      thumb.appendChild(cv);
      drawThumb(cv, d, { ...SAMPLE, org: identity().org }, 320);
      const acts = el('div', { class: 'cu-acts' },
        el('button', { class: 'cu-mini', onclick: () => batchModal(d) }, 'استخدام القالب'),
        el('button', { class: 'cu-mini', onclick: () => openEditor({ mode: 'certificate', design: d }) }, 'شهادة واحدة'));
      pgrid.appendChild(el('div', { class: 'cu-card' }, thumb,
        el('div', { class: 'cu-card-b' }, el('div', { class: 'cu-name', text: p.name }), acts)));
    }
    add(wrap, el('div', { class: 'cu-sec' }, ptitle, pgrid));
    if (!S.templates.length) {
      wrap.appendChild(el('div', { class: 'cu-sec' }, el('div', { class: 'cu-sec-t', text: 'قوالبك المحفوظة' }), el('div', { class: 'cu-empty', text: 'لا توجد قوالب محفوظة بعد. اختر قالبًا جاهزًا أعلاه ثم احفظه كقالب للدار، أو ابدأ بقالب جديد.' })));
      return wrap;
    }
    const grid = el('div', { class: 'cu-grid' });
    for (const t of S.templates) {
      const tDesign = designOf(t);
      if (!tDesign || !tDesign.width) continue;
      const thumb = el('div', { class: 'cu-thumb', onclick: () => previewModal(tDesign, SAMPLE) });
      const cv = el('canvas');
      thumb.appendChild(cv);
      drawThumb(cv, tDesign, { ...SAMPLE, org: identity().org }, 240);
      const acts = el('div', { class: 'cu-acts' },
        el('button', { class: 'cu-mini', onclick: () => batchModal(tDesign) }, 'استخدام القالب'),
        el('button', { class: 'cu-mini', onclick: () => openEditor({ mode: 'certificate', design: tDesign, templateId: t.id }) }, 'شهادة واحدة'),
        el('button', { class: 'cu-mini', onclick: () => openEditor({ mode: 'template', rec: t }) }, 'تعديل'),
        !t.is_default && el('button', { class: 'cu-mini', onclick: () => setDefault(t) }, 'افتراضي'),
        el('button', { class: 'cu-mini del', onclick: () => delTemplate(t) }, 'حذف'));
      grid.appendChild(el('div', { class: 'cu-card' }, thumb,
        el('div', { class: 'cu-card-b' },
          el('div', { class: 'cu-name', text: t.name || 'قالب' }),
          t.is_default && el('div', { class: 'cu-meta', text: '★ افتراضي' }), acts)));
    }
    wrap.appendChild(el('div', { class: 'cu-sec' }, el('div', { class: 'cu-sec-t', text: 'قوالبك المحفوظة' }), grid));
    return wrap;
  }

  function certsTab() {
    const wrap = el('div');
    const bar = el('div', { class: 'cu-bar' });
    const search = el('input', { class: 'cu-in', placeholder: 'بحث', value: S.search, style: 'max-width:16rem' });
    search.addEventListener('input', () => { S.search = search.value; paintCerts(); });
    const per = selDom({ value: S.period, options: PERIODS.map(([v, l]) => [v, l]), onChange: (v) => { S.period = v; paintCerts(); }, style: 'max-width:10rem' });
    const zip = el('button', { class: 'cu-btn', onclick: zipAll }, 'تحميل كل الشهادات (ZIP)');
    zip.disabled = !S.certs.length;
    bar.append(search, per, zip);
    wrap.appendChild(bar);
    const grid = el('div', { class: 'cu-grid' });
    wrap.appendChild(grid);

    const matches = (c) => {
      const q = S.search.trim().toLowerCase();
      if (q) {
        const hay = [studentName(c.student_id), c.title, c.cert_number, c.achievement, c.reason, c.teacher_name, c.issue_date].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (S.period !== 'all') {
        const t = Date.parse(c.created_at || c.issue_date || '') || 0;
        if (!t || Date.now() - t > PERIOD_MS[S.period]) return false;
      }
      return true;
    };
    function paintCerts() {
      clear(grid);
      const rows = [...S.certs].filter(matches).reverse();
      if (!rows.length) { grid.appendChild(el('div', { class: 'cu-empty', text: 'لا توجد شهادات منشأة في هذه القائمة. استخدم زر «إنشاء شهادة» أو «استخدام القالب» للبدء.' })); return; }
      for (const c of rows) {
        const thumb = el('div', { class: 'cu-thumb', onclick: () => previewModal(designOf(c), dataOf(c)) });
        const cv = el('canvas');
        thumb.appendChild(cv);
        drawThumb(cv, designOf(c), dataOf(c), 240);
        const acts = el('div', { class: 'cu-acts' },
          el('button', { class: 'cu-mini', onclick: () => openEditor({ mode: 'certificate', rec: c }) }, 'تعديل'),
          el('button', { class: 'cu-mini', onclick: () => duplicate(c) }, 'نسخ'),
          el('button', { class: 'cu-mini', onclick: () => exportCert(c, 'pdf') }, 'PDF'),
          el('button', { class: 'cu-mini', onclick: () => exportCert(c, 'png') }, 'PNG'),
          el('button', { class: 'cu-mini', onclick: () => printCert(c) }, 'طباعة'),
          el('button', { class: 'cu-mini', onclick: () => shareCert(c) }, 'مشاركة'),
          el('button', { class: 'cu-mini del', onclick: () => delCert(c) }, 'حذف'));
        grid.appendChild(el('div', { class: 'cu-card' }, thumb,
          el('div', { class: 'cu-card-b' },
            el('div', { class: 'cu-name', text: studentName(c.student_id) }),
            el('div', { class: 'cu-meta', text: `${c.title || ''} · ${c.cert_number || '—'} · ${c.issue_date || ''}` }),
            acts)));
      }
    }
    paintCerts();
    return wrap;
  }

  const designOf = (c) => c.design || c.snapshot?.design || E.createDefaultDesign(identity());
  const dataOf = (c) => c.snapshot?.data || {
    name: studentName(c.student_id), title: c.title, achievement: c.achievement,
    body: c.reason, date: c.issue_date, number: c.cert_number,
    teacher: c.teacher_name, supervisor: c.supervisor_name, org: identity().org, logo: identity().logo,
  };

  async function drawThumb(canvas, design, data, width) {
    try {
      await E.render(canvas, design, data, { scale: 1, setCssSize: true });
      canvas.style.width = `${width}px`;
      canvas.style.height = 'auto';
    } catch (err) { /* thumbnails are cosmetic */ }
  }

  /* ───────────── template actions ───────────── */
  async function setDefault(t) {
    for (const other of S.templates) {
      const next = other.id === t.id;
      if (!!other.is_default === next) continue;
      other.is_default = next;
      await saveRec('certificate_templates', { ...other, is_default: next });
    }
    renderList();
    api.toast?.('تم الحفظ');
  }
  async function delTemplate(t) {
    if (!(await dhCfm(`حذف القالب «${t.name || ''}»؟ الشهادات المنشأة منه لن تتأثر`))) return;
    await api.remove('certificate_templates', t.id);
    S.templates = S.templates.filter((x) => x.id !== t.id);
    renderList();
    api.toast?.('تم الحذف');
  }
  async function delCert(c) {
    if (!(await dhCfm('هل أنت متأكد من الحذف؟'))) return;
    await api.remove('certificates', c.id);
    S.certs = S.certs.filter((x) => x.id !== c.id);
    renderList();
    api.toast?.('تم الحذف');
  }
  async function duplicate(c) {
    const copy = { ...clone(c) };
    delete copy.id; delete copy.created_at;
    const rec = await saveRec('certificates', copy);
    S.certs.push(rec && rec.id ? rec : copy);
    renderList();
    api.toast?.('تم النسخ');
  }

  /* ───────────── exports ───────────── */
  async function exportCert(c, kind) {
    const design = designOf(c), data = dataOf(c);
    const base = E.sanitizeFilename(E.fileBaseName(data) || 'certificate');
    if (kind === 'png') E.saveBlob(await E.toPNG(design, data), `${base}.png`);
    else if (kind === 'jpg') E.saveBlob(await E.toJPG(design, data), `${base}.jpg`);
    else if (kind === 'pdf') E.saveBlob(await E.toPDF([{ design, data }]), `${base}.pdf`);
  }
  async function printCert(c) { await E.print(designOf(c), dataOf(c)); }
  async function shareCert(c) {
    const data = dataOf(c);
    const st = students().find((s) => s.id === (c.student_id || c.studentId)) || {};
    const digits = (v) => String(v || '').replace(/[^\d]/g, '');
    const opts = [
      { label: 'الطالب', phone: st.phone },
      { label: 'الأب', phone: st.father_phone },
      { label: 'الأم', phone: st.mother_phone },
    ].filter((o) => digits(o.phone).length >= 8);
    const win = el('div', { class: 'cu-win', style: 'max-width:420px' });
    const body = el('div', { class: 'cu-win-b' });
    const modal = el('div', { class: 'cu-modal' }, win);
    const foot = el('div', { class: 'cu-share-foot' });
    const close = () => { if (modal.parentNode) modal.parentNode.removeChild(modal); };
    const other = el('input', { class: 'cu-in', dir: 'ltr', placeholder: 'رقم آخر', style: 'flex:1' });
    const sendBtn = el('button', { class: 'cu-btn pri', disabled: true }, 'إرسال');
    const waDigits = (phone) => {
      let d = digits(phone);
      if (d.startsWith('00')) d = d.slice(2);
      if (d.startsWith('0')) d = `20${d.slice(1)}`;
      return d;
    };
    const shareFile = async () => {
      const blob = await E.toPNG(designOf(c), data);
      const base = E.sanitizeFilename(E.fileBaseName(data) || 'certificate');
      const file = new File([blob], `${base}.png`, { type: 'image/png' });
      if (!navigator.share || !navigator.canShare || !navigator.canShare({ files: [file] })) {
        E.saveBlob(blob, `${base}.png`);
        api.toast?.('تم تنزيل الصورة. أرفقها يدويًا في واتساب.');
        return;
      }
      await navigator.share({ files: [file], title: 'شهادة تقدير', text: `شهادة تقدير للطالب ${data.name || ''}` });
    };
    const send = async (phone) => {
      const d = waDigits(phone);
      if (d.length < 8) return;
      const txt = `شهادة تقدير للطالب ${data.name || ''} من ${data.org || identity().org}${data.number ? ` — رقم ${data.number}` : ''}`;
      const waUrl = `https://wa.me/${d}?text=${encodeURIComponent(txt)}`;
      window.open(waUrl, '_blank', 'noopener');
      try { await exportCert(c, 'png'); } catch (err) { /* WhatsApp text still opened; image may need a manual download */ }
      api.toast?.('واتساب يفتح نص الرسالة فقط. أرفق صورة الشهادة التي تم تنزيلها.');
    };
    other.addEventListener('input', () => { sendBtn.disabled = digits(other.value).length < 8; });
    sendBtn.addEventListener('click', () => send(other.value));
    add(win, el('div', { class: 'cu-win-h' }, el('div', { class: 'cu-title', text: 'مشاركة' }),
      el('button', { class: 'cu-btn', onclick: close }, 'إغلاق')), body);
    body.appendChild(el('div', { class: 'cu-sub', text: 'اختيار رقم يفتح محادثة واتساب ويحمّل صورة الشهادة لتُرفقها يدويًا. أو استخدم مشاركة الصورة لاختيار واتساب من قائمة المشاركة.' }));
    foot.appendChild(el('button', { class: 'cu-btn pri', style: 'width:100%', onclick: shareFile }, 'مشاركة صورة الشهادة…'));
    const list = el('div', { style: 'display:flex;flex-direction:column;gap:.4rem;margin:.6rem 0' });
    for (const o of opts) {
      list.appendChild(el('button', { class: 'cu-btn', style: 'justify-content:space-between', onclick: () => send(o.phone) },
        el('span', null, o.label), el('span', { dir: 'ltr', text: String(o.phone) })));
    }
    if (!opts.length) list.appendChild(el('div', { class: 'cu-sub', text: 'لا توجد أرقام محفوظة لهذا الطالب' }));
    body.appendChild(list);
    foot.appendChild(el('div', { class: 'cu-share-row' }, other, sendBtn));
    win.appendChild(foot);
    document.body.appendChild(modal);
  }
  async function zipAll() {
    const list = S.certs.map((c) => ({ design: designOf(c), data: dataOf(c) }));
    if (!list.length) return;
    E.saveBlob(await E.toZIP(list), 'certificates.zip');
  }

  function previewModal(design, data) {
    const win = el('div', { class: 'cu-win', style: 'max-width:900px' });
    const body = el('div', { class: 'cu-win-b' });
    const img = el('img', { style: 'max-width:100%;display:block;margin:auto' });
    body.appendChild(img);
    add(win, el('div', { class: 'cu-win-h' }, el('div', { class: 'cu-title', text: 'معاينة الشهادة' }),
      el('button', { class: 'cu-btn', onclick: () => modal.remove() }, 'إغلاق')), body);
    const modal = el('div', { class: 'cu-modal' }, win);
    document.body.appendChild(modal);
    E.toDataURL(design, data, { scale: 2, type: 'image/jpeg', quality: 0.92 }).then((u) => { img.src = u; });
  }

  /* ───────────── image picker ───────────── */
  function pickImage(cb) {
    const inp = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', style: 'display:none' });
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const fr = new FileReader();
      fr.onload = () => cb(String(fr.result));
      fr.readAsDataURL(f);
      inp.remove();
    });
    document.body.appendChild(inp);
    inp.click();
  }
  async function fromImage(src) {
    const design = await E.designFromImage(src, { org: identity().org });
    const rec = { name: 'قالب من صورة', design, orientation: design.orientation, page_size: design.pageSize, width_px: design.width, height_px: design.height, is_default: S.templates.length === 0 };
    const saved = await saveRec('certificate_templates', rec);
    S.templates.push(saved && saved.id ? saved : rec);
    renderList();
    api.toast?.('تم الحفظ');
  }

  /* ───────────── editor ───────────── */
  function openEditor(opts) {
    const mode = opts.mode;
    let design, data, rec = opts.rec || null, name = '';
    if (mode === 'template') {
      if (rec) { design = clone(rec.design); name = rec.name || ''; }
      else design = E.createDefaultDesign({ ...identity(), pageSize: 'A4', orientation: 'landscape' });
      data = { ...SAMPLE, org: identity().org };
    } else if (rec) {
      design = clone(designOf(rec));
      data = clone(dataOf(rec));
      rec = rec;
    } else {
      const tpl = opts.templateId ? S.templates.find((t) => t.id === opts.templateId) : S.templates.find((t) => t.is_default);
      design = clone(tpl ? tpl.design : E.createDefaultDesign({ ...identity(), pageSize: 'A4', orientation: 'landscape' }));
      data = { name: '', title: 'شهادة تقدير', achievement: '', body: E.DEFAULT_BODY, date: new Date().toISOString().slice(0, 10), number: '', teacher: '', supervisor: '', org: identity().org, gender: 'm', logo: identity().logo };
      const draftNumber = api.peekCertNumber?.() || '';
      if (draftNumber && !data.number) data.number = draftNumber;
    }
    if (editor) { try { editor.modal.remove(); } catch (e) {} editor = null; }
    document.querySelectorAll('.cu-modal').forEach((m) => m.remove());
    S.mode = mode; S.design = design; S.data = data; S.rec = rec; S.name = name;
    S.history = []; S.future = []; S.sel = null; S.dirty = false; S.saveBusy = false; S.saveCommitted = false;
    const vw = Math.min(window.innerWidth || 1200, 1400);
    S.zoom = Math.max(0.25, Math.min(0.6, Math.round(((vw - 90) / design.width) * 100) / 100));
    editor = buildEditor();
    document.body.appendChild(editor.modal);
  }

  function snapshot() { return { design: clone(S.design), data: clone(S.data) }; }
  function pushHistory() {
    S.history.push(snapshot());
    if (S.history.length > 41) S.history.shift();
    S.future = [];
    S.dirty = true;
    scheduleSave();
  }
  function restore(snap) {
    S.design = snap.design; S.data = snap.data;
    if (editor) editor.refreshAll();
  }
  function undo() { if (!S.history.length) return; S.future.push(snapshot()); restore(S.history.pop()); }
  function redo() { if (!S.future.length) return; S.history.push(snapshot()); restore(S.future.pop()); }

  function scheduleSave() {
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(() => { saveEditor(true); }, 4000);
  }
  async function saveEditor(auto) {
    if (!S.design || !S.data) return;
    if (!S.dirty && auto) return;
    if (S.mode === 'template') {
      const nm = String(S.name || S.rec?.name || '').trim();
      if (!nm) { S.dirty = false; return; }
      const rec = {
        ...(S.rec || {}),
        name: nm,
        design: clone(S.design),
        orientation: S.design.orientation, page_size: S.design.pageSize,
        width_px: S.design.width, height_px: S.design.height,
        is_default: S.rec ? !!S.rec.is_default : S.templates.length === 0,
      };
      const saved = await saveRec('certificate_templates', rec);
      S.rec = saved && saved.id ? saved : rec;
      const i = S.templates.findIndex((t) => t.id === S.rec.id);
      if (i >= 0) S.templates[i] = S.rec; else S.templates.push(S.rec);
    } else {
      if (!S.data.studentId && !S.rec) { S.dirty = false; return; }
      const isNewRecord = !(S.rec && S.rec.id);
      const rec = {
        ...(S.rec || {}),
        student_id: S.data.studentId || S.rec?.student_id || null,
        student_name: S.data.studentId ? studentName(S.data.studentId) : (S.rec?.student_name || null),
        title: S.data.title || '', achievement: S.data.achievement || '',
        reason: S.data.body || '', issue_date: S.data.date || '',
        cert_number: S.data.number || null, teacher_name: S.data.teacher || '',
        supervisor_name: S.data.supervisor || '', design: clone(S.design),
        snapshot: { design: clone(S.design), data: clone(S.data) },
      };
      const saved = await saveRec('certificates', rec);
      S.rec = saved && saved.id ? saved : rec;
      if (isNewRecord && rec.cert_number) await api.commitCertNumbers?.(1);
      const i = S.certs.findIndex((c) => c.id === S.rec.id);
      if (i >= 0) S.certs[i] = S.rec; else S.certs.push(S.rec);
    }
    S.dirty = false;
    if (!auto) api.toast?.('تم الحفظ');
  }

  function buildEditor() {
    const titleTxt = S.mode === 'template' ? (S.rec ? 'تعديل القالب' : 'قالب جديد') : 'إنشاء شهادة';
    const win = el('div', { class: 'cu-win' });
    const bnode = document.querySelector('[data-build]');
    const build = bnode ? bnode.getAttribute('data-build') : '';
    const head = el('div', { class: 'cu-win-h' },
      el('div', null, el('span', { class: 'cu-title', text: titleTxt }), build ? el('span', { class: 'cu-sub', style: 'margin-inline-start:.5rem', text: `· ${build}` }) : null),
      el('div', { class: 'cu-acts' },
        el('button', { class: 'cu-btn', onclick: closeEditor }, 'إغلاق')));
    const body = el('div', { class: 'cu-win-b' });

    const nameRow = S.mode === 'template'
      ? el('div', { style: 'margin-bottom:.5rem' },
        el('label', { class: 'cu-lab', text: 'اسم القالب' }),
        el('input', { class: 'cu-in', value: S.name, style: 'max-width:22rem' }),
        el('div', { class: 'cu-sub', text: 'حفظ القالب لا يُنشئ شهادة.' }))
      : null;
    if (nameRow) nameRow.querySelector('input').addEventListener('input', (e) => { S.name = e.target.value; S.dirty = true; scheduleSave(); });

    const bar = el('div', { class: 'cu-bar' });
    const mk = (label, fn, cls) => el('button', { class: `cu-btn${cls ? ' ' + cls : ''}`, onclick: fn }, label);
    const zoomLabel = el('span', { class: 'cu-sub', style: 'min-width:3rem;text-align:center' });
    const setZoom = (z) => { S.zoom = Math.min(2, Math.max(0.25, Math.round(z * 100) / 100)); applyZoom(); };
    add(bar,
      mk('تراجع', undo), mk('إعادة', redo),
      mk('−', () => setZoom(S.zoom - 0.1)), zoomLabel, mk('+', () => setZoom(S.zoom + 0.1)),
      mk('100%', () => setZoom(1)), mk('ملاءمة', () => setZoom(0.6)),
      mk(S.mode === 'template' ? 'حفظ القالب' : 'حفظ', async (event) => { if (S.saveBusy || S.saveCommitted) return; if (S.mode === 'template' && !String(S.name || S.rec?.name || '').trim()) { api.toast?.('أدخل اسم القالب أولًا'); return; } S.saveBusy = true; const btn = event.currentTarget; btn.disabled = true; try { const newIssue = S.mode === 'certificate' && !(S.rec && S.rec.id) && !!S.data?.studentId; S.dirty = true; await saveEditor(false); if (newIssue) S.saveCommitted = true; } catch (err) { btn.disabled = false; throw err; } finally { S.saveBusy = false; if (S.mode === 'template') btn.disabled = false; } }, 'pri'),
      mk('معاينة الشهادة', () => previewModal(S.design, S.data)),
      mk('PNG', () => doExport('png')), mk('JPG', () => doExport('jpg')), mk('PDF', () => doExport('pdf')),
      S.mode === 'certificate' ? mk('حفظ كقالب', saveAsTemplate) : null,
      S.mode === 'certificate' ? mk('شهادات دفعة واحدة', () => batchModal(S.design)) : null,
    );
    function doExport(kind) {
      const base = E.sanitizeFilename(E.fileBaseName(S.data) || 'certificate');
      if (kind === 'png') E.toPNG(S.design, S.data).then((b) => E.saveBlob(b, `${base}.png`));
      else if (kind === 'jpg') E.toJPG(S.design, S.data).then((b) => E.saveBlob(b, `${base}.jpg`));
      else E.toPDF([{ design: S.design, data: S.data }]).then((b) => E.saveBlob(b, `${base}.pdf`));
    }
    async function saveAsTemplate() {
      const nm = `${S.data.title || 'شهادة'} — ${new Intl.DateTimeFormat('ar-EG').format(new Date())}`;
      const rec = { name: nm, design: clone(S.design), orientation: S.design.orientation, page_size: S.design.pageSize, width_px: S.design.width, height_px: S.design.height, is_default: false };
      const saved = await saveRec('certificate_templates', rec);
      S.templates.push(saved && saved.id ? saved : rec);
      api.toast?.('تم الحفظ');
    }

    const warnBox = el('div');
    const cols = el('div', { class: 'cu-cols' });
    const stageWrap = el('div', { class: 'cu-stagewrap' });
    const stage = el('div', { class: 'cu-stage' });
    const inner = el('div', { class: 'cu-inner' });
    const canvas = el('canvas');
    inner.appendChild(canvas);
    stage.appendChild(inner);
    stageWrap.appendChild(stage);
    const panelBody = el('div', { class: 'cu-panel-b' });
    const panelTabs = el('div', { class: 'cu-tabs', style: 'margin:0;padding:0 .4rem' });
    let panelTab = 'data';
    const panel = buildPanel();
    cols.append(stageWrap, panel);
    add(body, nameRow, bar, warnBox, cols);
    add(win, head, body);
    const modal = el('div', { class: 'cu-modal' }, win);
    modal.addEventListener('pointerdown', (e) => { if (e.target === modal) closeEditor(); });

    function applyZoom() {
      if (!S.design) return;
      const w = S.design.width * S.zoom, h = S.design.height * S.zoom;
      stage.style.width = `${w}px`; stage.style.height = `${h}px`;
      inner.style.transform = `scale(${S.zoom})`;
      inner.style.width = `${S.design.width}px`;
      inner.style.height = `${S.design.height}px`;
      zoomLabel.textContent = `${Math.round(S.zoom * 100)}%`;
      syncBoxes();
    }
    let raf = 0;
    function paint() {
      if (!S.design || !S.data) return;
      clearTimeout(raf);
      raf = setTimeout(async () => {
        if (!S.design || !S.data) return;
        try { await E.render(canvas, S.design, S.data, { scale: Math.min(2, Math.max(1, window.devicePixelRatio || 1)) }); } catch (err) { /* ignore */ }
        syncBoxes();
        const w = E.designWarnings(S.design, S.data);
        clear(warnBox);
        if (w && w.length) {
          warnBox.appendChild(el('div', { class: 'cu-warn' }, ...w.map((t) => el('div', { text: typeof t === 'string' ? t : t.text || String(t) }))));
        }
      }, 40);
    }
    function syncBoxes() {
      if (!S.design || !S.data) return;
      clear(inner);
      inner.appendChild(canvas);
      const list = S.design.elements || [];
      for (const e of list) {
        if (e.hidden) continue;
        const box = el('div', {
          class: `cu-box${S.sel === e.id ? ' on' : ''}${e.locked ? ' lk' : ''}`,
          style: `left:${pct(e.x)};top:${pct(e.y)};width:${pct(e.w)};height:${pct(e.h)};transform:rotate(${e.rot || 0}deg)`,
          'data-id': e.id,
        });
        if (S.sel === e.id && !e.locked) {
          for (const pos of ['tl', 'tr', 'bl', 'br']) box.appendChild(el('div', { class: `cu-h ${pos}`, 'data-h': pos }));
          box.appendChild(el('div', { class: 'cu-rot', 'data-h': 'rot' }));
        }
        inner.appendChild(box);
      }
    }
    function hitBox(target) {
      const b = target.closest && target.closest('.cu-box');
      return b ? b.getAttribute('data-id') : null;
    }
    let drag = null;
    inner.addEventListener('pointerdown', (e) => {
      const handle = e.target.getAttribute && e.target.getAttribute('data-h');
      const id = hitBox(e.target);
      if (!id) { if (e.target === inner || e.target === canvas) { S.sel = null; syncBoxes(); selectPanel(); } return; }
      const elDef = S.design.elements.find((x) => x.id === id);
      if (!elDef) return;
      if (S.sel !== id) { S.sel = id; syncBoxes(); selectPanel(); }
      if (elDef.locked) return;
      const rect = stage.getBoundingClientRect();
      drag = {
        id, mode: handle || 'move',
        sx: e.clientX, sy: e.clientY, x: elDef.x, y: elDef.y, w: elDef.w, h: elDef.h, rot: elDef.rot || 0,
        cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2,
      };
      inner.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });
    inner.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const elDef = S.design.elements.find((x) => x.id === drag.id);
      if (!elDef) return;
      const dx = ((e.clientX - drag.sx) / (S.design.width * S.zoom)) * 100;
      const dy = ((e.clientY - drag.sy) / (S.design.height * S.zoom)) * 100;
      const r1 = (v) => Math.round(v * 10) / 10;
      if (drag.mode === 'move') { elDef.x = r1(drag.x + dx); elDef.y = r1(drag.y + dy); }
      else if (drag.mode === 'rot') {
        const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) * 180 / Math.PI + 90;
        elDef.rot = Math.round(a);
      } else {
        if (drag.mode.includes('r')) elDef.w = Math.max(2, r1(drag.w + dx));
        if (drag.mode.includes('l')) { elDef.x = r1(drag.x + dx); elDef.w = Math.max(2, r1(drag.w - dx)); }
        if (drag.mode.includes('b')) elDef.h = Math.max(2, r1(drag.h + dy));
        if (drag.mode.includes('t')) { elDef.y = r1(drag.y + dy); elDef.h = Math.max(2, r1(drag.h - dy)); }
      }
      syncBoxes(); paint(); syncNumbers();
    });
    const endDrag = () => { if (drag) { drag = null; pushHistory(); } };
    inner.addEventListener('pointerup', endDrag);
    inner.addEventListener('pointercancel', endDrag);

    /* panel */
    function buildPanel() {
      const p = el('div', { class: 'cu-panel' }, panelTabs, panelBody);
      const mkTab = (k, label) => el('button', { class: `cu-tab${panelTab === k ? ' on' : ''}`, onclick: () => { panelTab = k; selectPanel(); } }, label);
      panelTabs.append(mkTab('data', 'البيانات'), mkTab('design', 'التصميم'), mkTab('elements', 'العناصر'));
      return p;
    }
    function selectPanel() {
      if (!S.design || !S.data) return;
      clear(panelTabs); clear(panelBody);
      const mkTab = (k, label) => el('button', { class: `cu-tab${panelTab === k ? ' on' : ''}`, onclick: () => { panelTab = k; selectPanel(); } }, label);
      panelTabs.append(mkTab('data', 'البيانات'), mkTab('design', 'التصميم'), mkTab('elements', 'العناصر'));
      if (panelTab === 'data') dataTab();
      else if (panelTab === 'design') designTab();
      else elementsTab();
    }

    function field(label, node, hint) {
      return el('div', null, el('label', { class: 'cu-lab', text: label }), node, hint ? el('div', { class: 'cu-sub', text: hint }) : null);
    }
    function textInput(value, onChange, type) {
      const i = el('input', { class: 'cu-in', type: type || 'text', value: value == null ? '' : value, dir: type === 'number' ? 'ltr' : null });
      i.addEventListener('input', () => onChange(i.value));
      return i;
    }
    function dataTab() {
      const d = S.data;
      const st = selDom({ value: d.studentId || '', options: [['', '— اختر —'], ...students().map((s) => [s.id, s.name])], onChange: (v) => { pushHistory(); d.studentId = v; d.name = v ? studentName(v) : d.name; paint(); }, placeholder: '— اختر —' });
      const tch = selDom({ value: d.teacher || '', options: [['', '—'], ...teachers().map((n) => [n, n])], onChange: (v) => { pushHistory(); d.teacher = v; paint(); }, placeholder: '—' });
      const fem = el('input', { type: 'checkbox', checked: d.gender === 'f' });
      fem.addEventListener('change', () => { pushHistory(); d.gender = fem.checked ? 'f' : 'm'; paint(); });
      panelBody.append(
        field('الطالب', st, 'اختيار الطالب يملأ حقل الاسم في التصميم تلقائيًا.'),
        field('النص', textInput(d.title, (v) => { d.title = v; paint(); pushHistory(); })),
        field('الإنجاز', textInput(d.achievement, (v) => { d.achievement = v; paint(); pushHistory(); }), 'يُستبدل في [الإنجاز].'),
        field('سبب التكريم', (() => { const t = el('textarea', { class: 'cu-ta' }); t.value = d.body || ''; t.addEventListener('input', () => { d.body = t.value; paint(); pushHistory(); }); return t; })()),
        el('div', { class: 'cu-row' },
          field('التاريخ', dhDateField(d.date, (v) => { pushHistory(); d.date = v; paint(); })),
          field('رقم الشهادة', textInput(d.number, (v) => { d.number = v; paint(); pushHistory(); }))),
        el('div', { class: 'cu-row' },
          field('المعلم المسؤول', tch),
          field('المشرف', textInput(d.supervisor, (v) => { d.supervisor = v; paint(); pushHistory(); }))),
        el('label', { class: 'cu-chk' }, fem, 'صيغة المؤنث'));
    }

    function designTab() {
      const d = S.design;
      const ori = selDom({ value: d.orientation, options: [['landscape', 'أفقي'], ['portrait', 'رأسي']], onChange: (v) => {
        pushHistory();
        const size = E.PAGE_SIZES[d.pageSize] || E.PAGE_SIZES.A4;
        d.orientation = v;
        d.width = v === 'portrait' ? size.height : size.width;
        d.height = v === 'portrait' ? size.width : size.height;
        paint(); applyZoom(); selectPanel();
      } });
      const sizeSel = selDom({ value: d.pageSize, options: [['A4', 'A4'], ['A5', 'A5']], onChange: (v) => {
        pushHistory();
        const s = E.PAGE_SIZES[v];
        d.pageSize = v;
        d.width = d.orientation === 'portrait' ? s.height : s.width;
        d.height = d.orientation === 'portrait' ? s.width : s.height;
        paint(); applyZoom(); selectPanel();
      } });
      const bg = el('input', { type: 'color', value: d.bg || '#FFFDF6', style: 'width:2.4rem;height:1.8rem;border:1px solid #D8D3C4;border-radius:.35rem;background:#fff' });
      bg.addEventListener('input', () => { d.bg = bg.value; bgTxt.value = bg.value; paint(); pushHistory(); });
      const bgTxt = el('input', { class: 'cu-in', value: d.bg || '#FFFDF6', dir: 'ltr' });
      bgTxt.addEventListener('change', () => { d.bg = bgTxt.value; bg.value = bgTxt.value; paint(); pushHistory(); });
      const frameChk = el('input', { type: 'checkbox', checked: d.frame.show });
      frameChk.addEventListener('change', () => { pushHistory(); d.frame.show = frameChk.checked; paint(); });
      const frameW = el('input', { class: 'cu-num', type: 'number', min: '1', max: '30', value: d.frame.width, dir: 'ltr' });
      frameW.addEventListener('input', () => { d.frame.width = Number(frameW.value) || 6; paint(); pushHistory(); });
      const decorChk = el('input', { type: 'checkbox', checked: d.decor.show });
      decorChk.addEventListener('change', () => { pushHistory(); d.decor.show = decorChk.checked; paint(); });
      const bgImgBtn = el('button', { class: 'cu-btn', onclick: () => pickImage((src) => { pushHistory(); d.bgImage = src; paint(); }) }, 'رفع صورة');
      const bgDel = el('button', { class: 'cu-btn', onclick: () => { pushHistory(); d.bgImage = null; paint(); } }, 'حذف الصورة');
      const reset = el('button', { class: 'cu-btn', onclick: async () => {
        if (!(await dhCfm('إعادة التصميم الافتراضي؟', 'متابعة'))) return;
        pushHistory();
        const nd = E.createDefaultDesign({ ...identity(), pageSize: d.pageSize, orientation: d.orientation });
        S.design = nd; S.sel = null; paint(); applyZoom(); selectPanel();
      } }, 'إعادة التصميم الافتراضي');
      const tplList = el('div', { class: 'cu-layers' }, ...S.templates.map((t) => el('div', { class: 'cu-lyr' },
        el('span', { text: t.name || 'قالب' }),
        el('span', { class: 'cu-acts' },
          el('button', { class: 'cu-mini2', onclick: () => { pushHistory(); S.design = clone(t.design); paint(); applyZoom(); selectPanel(); } }, 'تطبيق'),
          el('button', { class: 'cu-mini2', onclick: () => setDefault(t) }, 'قالب افتراضي'),
          el('button', { class: 'cu-mini2', onclick: () => delTemplate(t).then(selectPanel) }, 'حذف')))));
      panelBody.append(
        field('الاتجاه', ori), field('المقاس', sizeSel),
        field('لون الخلفية', el('div', { style: 'display:flex;gap:.3rem' }, bg, bgTxt)),
        field('صورة خلفية', el('div', { class: 'cu-acts' }, bgImgBtn, d.bgImage ? bgDel : null)),
        el('div', { class: 'cu-row' },
          el('label', { class: 'cu-chk' }, frameChk, 'الإطار'),
          field('سمك الإطار', frameW)),
        el('label', { class: 'cu-chk' }, decorChk, 'الزخارف'),
        el('div', { class: 'cu-sec' }, reset),
        el('div', { class: 'cu-sec' }, el('div', { class: 'cu-sec-t', text: 'قائمة القوالب' }), tplList));
    }

    function elementsTab() {
      const addBtn = (label, fn) => el('button', { class: 'cu-mini', onclick: fn }, label);
      const addEl = (type, extra) => {
        pushHistory();
        const base = {
          id: E.uid(type === 'text' ? 'el' : type), type, field: type === 'text' ? 'custom' : type,
          text: type === 'text' ? 'نص جديد' : '', x: 40, y: 45, w: type === 'text' ? 30 : 14, h: type === 'text' ? 8 : 14,
          rot: 0, z: (S.design.elements.reduce((m, e) => Math.max(m, e.z || 1), 1)) + 1,
          hidden: false, locked: false, src: null, font: E.ELEMENT_DEFAULTS.font, size: 22,
          color: '#2B2A26', frame: { enabled: false, color: '#C9A227', width: 2 }, shadow: { enabled: false, color: 'rgba(0,0,0,.25)', blur: 6, x: 2, y: 2 }, align: 'center', lineHeight: 1.6, letterSpacing: 0, bold: false, italic: false,
          ...(extra || {}),
        };
        if (type === 'logo') { base.field = 'logo'; base.src = identity().logo; }
        S.design.elements.push(base);
        S.sel = base.id;
        paint(); syncBoxes(); selectPanel();
      };
      const layers = el('div', { class: 'cu-layers' },
        ...[...S.design.elements].sort((a, b) => (b.z || 0) - (a.z || 0)).map((e) => el('div', {
          class: `cu-lyr${S.sel === e.id ? ' on' : ''}`,
          onclick: () => { S.sel = e.id; syncBoxes(); selectPanel(); },
        }, el('span', { text: `${e.field || e.type}${e.hidden ? ' (مخفي)' : ''}` }), el('span', { class: 'cu-meta', text: e.locked ? 'مقفل' : '' }))));
      panelBody.append(
        el('div', { class: 'cu-acts' },
          addBtn('نص', () => addEl('text')), addBtn('صورة', () => addEl('image')),
          addBtn('شعار', () => addEl('logo')), addBtn('توقيع', () => addEl('signature')),
          addBtn('ختم', () => addEl('stamp'))),
        layers);
      const sel = S.design.elements.find((e) => e.id === S.sel);
      if (!sel) { panelBody.appendChild(el('div', { class: 'cu-sub', text: 'اختر عنصرًا من القائمة أو من المعاينة.' })); return; }
      panelBody.appendChild(elementEditor(sel));
    }

    function syncNumbers() {
      const sel = S.design.elements.find((e) => e.id === S.sel);
      if (!sel) return;
      for (const k of ['x', 'y', 'w', 'h', 'rot']) {
        const inp = panelBody.querySelector(`[data-num="${k}"]`);
        if (inp) inp.value = String(Math.round(sel[k] * 10) / 10);
      }
    }

    function elementEditor(e) {
      const num = (k, min, max, step) => {
        const i = el('input', { class: 'cu-num', type: 'number', 'data-num': k, value: String(Math.round(e[k] * 10) / 10), dir: 'ltr', min, max, step: step || '0.1' });
        i.addEventListener('input', () => { e[k] = Number(i.value) || 0; paint(); syncBoxes(); });
        i.addEventListener('change', () => pushHistory());
        return i;
      };
      const grp = el('div', { class: 'cu-sec' },
        el('div', { class: 'cu-sec-t', text: 'الموضع والطبقة' }),
        el('div', { class: 'cu-acts' },
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.y = Math.max(0, e.y - 1); paint(); syncBoxes(); syncNumbers(); } }, 'أعلى'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.y = Math.min(100 - e.h, e.y + 1); paint(); syncBoxes(); syncNumbers(); } }, 'أسفل'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.x = Math.max(0, e.x - 1); paint(); syncBoxes(); syncNumbers(); } }, 'يسار'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.x = Math.min(100 - e.w, e.x + 1); paint(); syncBoxes(); syncNumbers(); } }, 'يمين'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.z = (S.design.elements.reduce((m, x) => Math.max(m, x.z || 1), 1)) + 1; selectPanel(); } }, 'إحضار للأمام'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.z = 0; selectPanel(); } }, 'إرسال للخلف'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.hidden = !e.hidden; paint(); syncBoxes(); selectPanel(); } }, 'إخفاء'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.locked = !e.locked; syncBoxes(); selectPanel(); } }, 'قفل'),
          el('button', { class: 'cu-mini', onclick: () => { pushHistory(); e.rot = 0; e.x = 10; e.y = 45; paint(); syncBoxes(); syncNumbers(); } }, 'إعادة الموضع'),
          el('button', { class: 'cu-mini del', onclick: () => { pushHistory(); S.design.elements = S.design.elements.filter((x) => x.id !== e.id); S.sel = null; paint(); syncBoxes(); selectPanel(); } }, 'حذف')),
        el('div', { class: 'cu-row3' }, field('العرض %', num('w', 2, 100)), field('الارتفاع %', num('h', 2, 100)), field('تدوير °', num('rot', -180, 180, '1'))),
        el('div', { class: 'cu-row' }, field('س %', num('x', 0, 100)), field('ص %', num('y', 0, 100))));

      const frame = e.frame || (e.frame = { enabled: false, color: '#C9A227', width: 2 });
      const shadow = e.shadow || (e.shadow = { enabled: false, color: 'rgba(0,0,0,.25)', blur: 6, x: 2, y: 2 });
      const frameOn = el('input', { type: 'checkbox', checked: !!frame.enabled });
      frameOn.addEventListener('change', () => { pushHistory(); frame.enabled = frameOn.checked; paint(); });
      const frameColor = el('input', { type: 'color', value: frame.color || '#C9A227' });
      frameColor.addEventListener('input', () => { frame.color = frameColor.value; paint(); pushHistory(); });
      const frameWidth = el('input', { class: 'cu-num', type: 'number', min: '0.5', max: '20', step: '0.5', value: frame.width || 2, dir: 'ltr' });
      frameWidth.addEventListener('input', () => { frame.width = Number(frameWidth.value) || 2; paint(); pushHistory(); });
      const shadowOn = el('input', { type: 'checkbox', checked: !!shadow.enabled });
      shadowOn.addEventListener('change', () => { pushHistory(); shadow.enabled = shadowOn.checked; paint(); });
      const shadowColor = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(shadow.color || '') ? shadow.color : '#666666' });
      shadowColor.addEventListener('input', () => { shadow.color = `${shadowColor.value}99`; paint(); pushHistory(); });
      const shadowBlur = el('input', { class: 'cu-num', type: 'number', min: '0', max: '40', value: shadow.blur ?? 6, dir: 'ltr' });
      shadowBlur.addEventListener('input', () => { shadow.blur = Number(shadowBlur.value) || 0; paint(); pushHistory(); });
      const shadowX = el('input', { class: 'cu-num', type: 'number', min: '-30', max: '30', value: shadow.x ?? 2, dir: 'ltr' });
      shadowX.addEventListener('input', () => { shadow.x = Number(shadowX.value) || 0; paint(); pushHistory(); });
      const shadowY = el('input', { class: 'cu-num', type: 'number', min: '-30', max: '30', value: shadow.y ?? 2, dir: 'ltr' });
      shadowY.addEventListener('input', () => { shadow.y = Number(shadowY.value) || 0; paint(); pushHistory(); });
      const decoration = el('div', { class: 'cu-sec' }, el('div', { class: 'cu-sec-t', text: 'إطار وظل العنصر المحدد' }),
        el('label', { class: 'cu-chk' }, frameOn, 'تفعيل الإطار'),
        el('div', { class: 'cu-row' }, field('لون الإطار', frameColor), field('سمك الإطار', frameWidth)),
        el('label', { class: 'cu-chk' }, shadowOn, 'تفعيل الظل'),
        el('div', { class: 'cu-row' }, field('لون الظل', shadowColor), field('تمويه الظل', shadowBlur)),
        el('div', { class: 'cu-row' }, field('إزاحة أفقية', shadowX), field('إزاحة رأسية', shadowY)));
      const parts = [grp, decoration];
      if (e.type === 'text') {
        const ta = el('textarea', { class: 'cu-ta' }); ta.value = e.text || '';
        ta.addEventListener('input', () => { e.text = ta.value; paint(); pushHistory(); });
        const fontSel = selDom({ value: e.font, options: FONT_CHOICES.map(([v, l]) => [E.FONTS[v], l]), onChange: (v) => { e.font = v; paint(); pushHistory(); } });
        const size = el('input', { class: 'cu-num', type: 'number', min: '8', max: '160', value: e.size, dir: 'ltr' });
        size.addEventListener('input', () => { e.size = Number(size.value) || 22; paint(); pushHistory(); });
        const lh = el('input', { class: 'cu-num', type: 'number', step: '0.1', min: '0.8', max: '3', value: e.lineHeight, dir: 'ltr' });
        lh.addEventListener('input', () => { e.lineHeight = Number(lh.value) || 1.6; paint(); pushHistory(); });
        const ls = el('input', { class: 'cu-num', type: 'number', step: '0.5', min: '-2', max: '20', value: e.letterSpacing || 0, dir: 'ltr' });
        ls.addEventListener('input', () => { e.letterSpacing = Number(ls.value) || 0; paint(); pushHistory(); });
        const bold = el('input', { type: 'checkbox', checked: !!e.bold });
        bold.addEventListener('change', () => { e.bold = bold.checked; paint(); pushHistory(); });
        const italic = el('input', { type: 'checkbox', checked: !!e.italic });
        italic.addEventListener('change', () => { e.italic = italic.checked; paint(); pushHistory(); });
        const alignSel = selDom({ value: e.align, options: [['right', 'يمين'], ['center', 'وسط'], ['left', 'يسار']], onChange: (v) => { e.align = v; paint(); pushHistory(); } });
        const colorValue = el('input', { type: 'color', value: e.color || '#2B2A26', style: 'width:2.2rem;height:1.7rem;border:1px solid #D8D3C4;border-radius:.35rem;background:#fff' });
        colorValue.addEventListener('input', () => { e.color = colorValue.value; hex.value = colorValue.value; paint(); pushHistory(); });
        const hex = el('input', { class: 'cu-in', value: e.color || '#2B2A26', dir: 'ltr' });
        hex.addEventListener('change', () => { e.color = hex.value; colorValue.value = hex.value; paint(); pushHistory(); });
        const grad = el('input', { type: 'checkbox', checked: !!e.gradient });
        grad.addEventListener('change', () => { e.gradient = grad.checked ? { from: e.color || '#2B2A26', to: '#C9A227' } : null; paint(); pushHistory(); });
        const sw = el('div', { class: 'cu-sw' }, ...E.SWATCHES.map((c) => el('button', { style: `background:${c}`, title: c, onclick: () => { e.color = c; hex.value = c; colorValue.value = c; paint(); pushHistory(); } })));
        parts.push(el('div', { class: 'cu-sec' },
          el('div', { class: 'cu-sec-t', text: 'النص' }),
          ta,
          el('div', { class: 'cu-row' }, field('الخط', fontSel), field('حجم الخط', size)),
          el('div', { class: 'cu-row3' }, field('تباعد الأسطر', lh), field('تباعد الحروف', ls), field('محاذاة', alignSel)),
          el('div', { class: 'cu-acts' }, el('label', { class: 'cu-chk' }, bold, 'عريض'), el('label', { class: 'cu-chk' }, italic, 'مائل')),
          field('لون نص', el('div', { style: 'display:flex;gap:.3rem' }, colorValue, hex)),
          sw,
          el('label', { class: 'cu-chk' }, grad, 'تدرج لوني')));
      } else {
        const up = el('button', { class: 'cu-btn', onclick: () => pickImage((src) => { pushHistory(); e.src = src; paint(); }) }, 'رفع صورة');
        const del = el('button', { class: 'cu-btn', onclick: () => { pushHistory(); e.src = null; paint(); } }, 'حذف الصورة');
        parts.push(el('div', { class: 'cu-sec' }, el('div', { class: 'cu-sec-t', text: 'الصورة' }), el('div', { class: 'cu-acts' }, up, e.src ? del : null)));
      }
      return el('div', null, ...parts);
    }

    function refreshAll() {
      if (!S.design || !S.data) return;
      paint(); applyZoom(); selectPanel();
    }

    setTimeout(() => { paint(); applyZoom(); selectPanel(); }, 0);
    return { modal, refreshAll, syncData: () => { selectPanel(); paint(); } };
  }

  function closeEditor() {
    clearTimeout(S.saveTimer);
    if (S.dirty) saveEditor(true).catch(() => {});
    if (editor && editor.modal.parentNode) editor.modal.parentNode.removeChild(editor.modal);
    document.querySelectorAll('.cu-modal').forEach((m) => m.remove());
    editor = null; S.mode = null; S.design = null; S.data = null;
    renderList();
  }

  /* ───────────── batch ───────────── */
  function batchModal(design) {
    const win = el('div', { class: 'cu-win', style: 'max-width:620px' });
    const body = el('div', { class: 'cu-win-b' });
    const foot = el('div', { class: 'cu-bar', style: 'margin-top:.5rem' });
    const modal = el('div', { class: 'cu-modal' }, win);
    const close = () => { if (modal.parentNode) modal.parentNode.removeChild(modal); if (results.length) renderList(); };
    const picked = new Set();
    const results = [];
    const base = {
      name: 'اسم الطالب', title: 'شهادة تقدير', achievement: '', body: E.DEFAULT_BODY,
      date: new Date().toISOString().slice(0, 10), number: '', teacher: '', supervisor: '',
      org: identity().org, gender: 'm', logo: identity().logo,
    };
    let busy = false;
    const lbl = (text, node) => el('div', null, el('label', { class: 'cu-lab', text }), node);

    function paint() {
      clear(body); clear(foot);
      if (results.length) { paintResults(); return; }
      const ach = el('input', { class: 'cu-in', value: base.achievement });
      ach.addEventListener('input', () => { base.achievement = ach.value; });
      const tch = selDom({ value: base.teacher || '', options: [['', '—'], ...teachers().map((n) => [n, n])], onChange: (v) => { base.teacher = v; }, placeholder: '—' });
      const count = el('span', { text: `المحدد: ${picked.size}` });
      const all = el('button', { class: 'cu-mini' });
      const allLabel = () => (students().length && picked.size === students().length ? 'إلغاء الكل' : 'تحديد الكل');
      all.textContent = allLabel();
      all.addEventListener('click', () => {
        if (students().length && picked.size === students().length) picked.clear();
        else for (const s of students()) picked.add(s.id);
        paint();
      });
      const list = el('div', { class: 'cu-list', style: 'max-height:288px;overflow-y:auto' });
      for (const s of students()) {
        const cb = el('input', { type: 'checkbox', checked: picked.has(s.id) });
        cb.addEventListener('change', () => {
          if (cb.checked) picked.add(s.id); else picked.delete(s.id);
          count.textContent = `المحدد: ${picked.size}`;
          all.textContent = allLabel();
        });
        list.appendChild(el('label', { class: 'cu-li' }, cb, s.name));
      }
      body.append(
        el('div', { class: 'cu-row' }, lbl('الإنجاز', ach), lbl('المعلم المسؤول', tch)),
        el('div', { class: 'cu-bar', style: 'justify-content:space-between' }, count, all),
        list,
      );
      const go = el('button', { class: 'cu-btn pri', disabled: busy, text: busy ? 'جارٍ الإنشاء…' : 'إنشاء الشهادات' });
      go.addEventListener('click', run);
      foot.append(el('button', { class: 'cu-btn', text: 'إلغاء' , onclick: close }), go);
    }

    function paintResults() {
      const rows = el('div', { class: 'cu-list', style: 'max-height:288px;overflow-y:auto' });
      for (const r of results) {
        const png = el('button', { class: 'cu-mini', text: 'PNG' });
        png.addEventListener('click', async () => {
          try {
            const name = E.sanitizeFilename(E.fileBaseName(r.data) || 'certificate');
            E.saveBlob(await E.toPNG(r.design, r.data), `${name}.png`);
          } catch (err) { api.toast?.('تعذر حفظ الصورة'); }
        });
        const prev = el('button', { class: 'cu-mini', text: 'معاينة' });
        prev.addEventListener('click', () => previewModal(r.design, r.data));
        rows.appendChild(el('div', { class: 'cu-li', style: 'justify-content:space-between' },
          el('span', { text: `${r.data.name}${r.data.number ? ` · ${r.data.number}` : ''}` }),
          el('span', { style: 'display:flex;gap:.35rem' }, prev, png)));
      }
      const zip = el('button', { class: 'cu-btn', style: 'width:100%;margin-top:.5rem', text: 'تحميل كل الشهادات (ZIP)' });
      zip.addEventListener('click', async () => {
        api.toast?.('جارٍ تجهيز الملف…');
        try {
          E.saveBlob(await E.toZIP(results.map((r) => ({ design: r.design, data: r.data }))), `شهادات-${new Date().toISOString().slice(0, 10)}.zip`);
          api.toast?.('تم تحميل كل الشهادات');
        } catch (err) { api.toast?.('تعذر تجهيز الملف'); }
      });
      body.append(
        el('div', { class: 'cu-sub', text: `تم إنشاء ${results.length} شهادة وحفظها في «الشهادات المنشأة»` }),
        rows, zip,
      );
      foot.append(el('button', { class: 'cu-btn', text: 'إغلاق', onclick: close }));
    }

    async function run() {
      if (!picked.size) { api.toast?.('اختر طالبًا واحدًا على الأقل'); return; }
      busy = true;
      clear(foot);
      foot.append(el('button', { class: 'cu-btn', text: 'إلغاء', onclick: close }),
        el('button', { class: 'cu-btn pri', disabled: true, text: 'جارٍ الإنشاء…' }));
      try {
        let offset = 0;
        for (const id of picked) {
          const st = (api.students || []).find((s) => s.id === id);
          if (!st) continue;
          const number = api.certNumberAt?.(offset) || '';
          offset += 1;
          const data = {
            ...clone(base), studentId: id, name: st.name, number,
            gender: st.gender === 'f' || st.gender === 'female' ? 'f' : base.gender,
          };
          const rec = {
            student_id: id, student_name: st.name, title: data.title,
            achievement: data.achievement || null, reason: data.body || '',
            issue_date: data.date, cert_number: number || null,
            teacher_name: data.teacher || null, supervisor_name: data.supervisor || null,
            design: clone(design), snapshot: { design: clone(design), data },
          };
          const saved = await saveRec('certificates', rec);
          S.certs.push(saved && saved.id ? saved : rec);
          results.push({ design: clone(design), data });
        }
        if (results.length) await api.commitCertNumbers?.(results.length);
        api.toast?.(`تم إنشاء ${results.length} شهادة`);
      } catch (err) {
        api.toast?.(err && err.message ? err.message : 'تعذر إنشاء الشهادات');
      }
      busy = false;
      paint();
    }

    add(win, el('div', { class: 'cu-win-h' }, el('div', { class: 'cu-title', text: 'شهادات دفعة واحدة' }),
      el('button', { class: 'cu-btn', text: 'إغلاق', onclick: close })), body, foot);
    document.body.appendChild(modal);
    paint();
  }

  const onHash = () => { if (editor) closeEditor(); };
  window.addEventListener('hashchange', onHash);
  renderList();
  return { destroy() {
    window.removeEventListener('hashchange', onHash);
    clearTimeout(S.saveTimer);
    if (editor && editor.modal && editor.modal.parentNode) editor.modal.parentNode.removeChild(editor.modal);
    editor = null;
    document.querySelectorAll('.cu-modal').forEach((m) => m.remove());
    host.innerHTML = '';
  } };
}

export default { mount };
