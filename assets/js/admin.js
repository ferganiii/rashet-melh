/* لوحة التحكم — orders, menu and settings for one restaurant. */

import { categories } from './menu-data.js';
import { store, ORDER_STATUS, statusLabel, waNumber, telNumber } from './store.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${new Intl.NumberFormat('en-EG', { maximumFractionDigits: 0 }).format(Math.round(n || 0))} ج.م`;
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const NOTIFY_KEY = 'rm.notify.v1';
const savedPrefs = (() => {
  try { return JSON.parse(localStorage.getItem(NOTIFY_KEY) || '{}') || {}; } catch { return {}; }
})();

const state = {
  settings: null, items: [], orders: [], tab: 'orders', filter: 'live', q: '', editing: null,
  sound: savedPrefs.sound !== false,   // preference; only audible once the browser is unlocked
  audioReady: false,                   // true after the first tap that starts the audio context
  seen: new Set(), loaded: false, alert: null, flashId: null,
  visits: null, visitsAt: 0,            // آخر قراءة لعدّاد الزيارات
};

const savePrefs = () => {
  try { localStorage.setItem(NOTIFY_KEY, JSON.stringify({ sound: state.sound })); } catch { /* private mode */ }
};

let audioCtx = null;
function ensureAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

/* a soft three-note chime: A5 -> D6 -> E6, sine, quick attack and a long tail */
function playChime({ force = false } = {}) {
  if (!force && !state.sound) return;
  const ctx = ensureAudio();
  if (!ctx) return;
  const now = ctx.currentTime;
  [[880, 0, 0.12, 0.5], [1174.66, 0.13, 0.1, 0.55], [1318.51, 0.26, 0.14, 0.9]].forEach(([freq, at, peak, len]) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    const t = now + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + len + 0.05);
  });
}

function enableAudio() {
  const ctx = ensureAudio();
  if (!ctx) { toast('المتصفح ده مش بيدعم الصوت'); return; }
  ctx.resume();
  state.audioReady = true;
  state.sound = true;
  savePrefs();
  playChime({ force: true });
  syncSoundBtn();
  if (state.tab === 'orders') render();
}

function toggleSound() {
  if (!state.audioReady) return enableAudio();
  state.sound = !state.sound;
  savePrefs();
  syncSoundBtn();
  if (state.sound) playChime({ force: true });
  if (state.tab === 'orders') render();
}

function syncSoundBtn() {
  const b = $('#soundBtn');
  if (!b) return;
  b.textContent = !state.audioReady ? 'تشغيل الصوت' : state.sound ? 'الصوت: شغال' : 'الصوت: مقفول';
  b.dataset.state = !state.audioReady ? 'locked' : state.sound ? 'on' : 'muted';
}

/* ---- alert card: stays on screen until he opens or dismisses it ---- */
function showAlertCard() {
  const a = state.alert;
  if (!a) return;
  let el = $('#alertCard');
  if (!el) {
    el = document.createElement('div');
    el.id = 'alertCard';
    el.className = 'alertcard';
    document.body.appendChild(el);
  }
  const o = a.order;
  el.innerHTML = `
    <span class="alertcard__dot" aria-hidden="true"></span>
    <div class="alertcard__txt">
      <b>طلب جديد ${esc(o.id)}</b>
      <span>${esc(o.customer?.name || '')} · ${money(o.total)}${a.more ? ` · وكمان ${a.more} طلب` : ''}</span>
    </div>
    ${state.audioReady ? '' : '<button class="btn btn--sm btn--brand" data-alert-sound>تشغيل الصوت</button>'}
    <button class="btn btn--sm btn--ink" data-alert-open>افتح الطلب</button>
    <button class="alertcard__x" data-alert-close aria-label="قفل الإشعار">×</button>`;
  el.dataset.in = '1';
  el.querySelector('[data-alert-open]').addEventListener('click', () => { openOrder(o.id); });
  el.querySelector('[data-alert-close]').addEventListener('click', hideAlert);
  const snd = el.querySelector('[data-alert-sound]');
  if (snd) snd.addEventListener('click', enableAudio);
}

function hideAlert() {
  state.alert = null;
  const el = $('#alertCard');
  if (el) el.dataset.in = '0';
}

function openOrder(id) {
  state.tab = 'orders';
  state.filter = 'all';
  hideAlert();
  state.flashId = id;
  render();
  requestAnimationFrame(() => {
    document.querySelector(`.order[data-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  setTimeout(() => {
    state.flashId = null;
    if (state.tab === 'orders') render();
  }, 3000);
}

function notifyOrder(o) {
  playChime();
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`طلب جديد ${o.id}`, {
      body: `${o.customer?.name || ''} · ${money(o.total)}`,
      tag: `order-${o.id}`,
      icon: './assets/img/icon-180.png',
    });
    n.onclick = () => { window.focus(); openOrder(o.id); n.close(); };
  } catch { /* some browsers refuse notifications from a non-installed page */ }
}

function handleNewOrders(fresh) {
  fresh.forEach(notifyOrder);
  state.alert = { order: fresh[0], more: Math.max(0, fresh.length - 1) };
  showAlertCard();
}


let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.dataset.in = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.dataset.in = '0'), 2400);
}

/* ---------------- login ---------------- */

function renderLogin(err = '') {
  $('#root').innerHTML = `
  <div class="login">
    <div class="login__box">
      <div class="login__brand">
        <svg class="login__mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5 22.5 12 12 22.5 1.5 12Z" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/></svg>
        <span>رشة ملح</span>
      </div>
      <h1>دخول لوحة التحكم</h1>
      <p>الطلبات والمنيو هنا. مفيش أي طريقة للدخول غير بحساب الأدمن.</p>
      <form id="loginForm">
        <label><span>${store.demo ? 'اسم المستخدم' : 'الإيميل'}</span>
          <input name="user" autocomplete="username" ${store.demo ? '' : 'type="email"'} required>
        </label>
        <label><span>كلمة السر</span>
          <input name="pass" type="password" autocomplete="current-password" required>
        </label>
        <p class="login__err" id="loginErr">${esc(err)}</p>
        <button class="btn btn--ink" type="submit">دخول</button>
      </form>
      ${store.demo ? '<p class="login__note">نسخة تجريبية: المستخدم <b>admin</b> وكلمة السر <b>rashet2026</b>. تتغيّر من تبويب الإعدادات، وبتتحوّل لحساب Firebase لما نوصّل الباك إند.</p>' : ''}
    </div>
  </div>`;

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'بندخل…';
    try {
      const ok = await store.login(f.user.value, f.pass.value);
      if (!ok) throw new Error('bad');
      /* صاحب المطعم/صاحب الديمو بيدخل اللوحة — فزياراته للموقع ماتتحسبش في العدّاد */
      try { localStorage.setItem('rm.owner.v1', '1'); } catch { /* private mode */ }
      renderShell();
    } catch {
      renderLogin('الاسم أو كلمة السر غلط.');
    }
  });
}

/* ---------------- shell ---------------- */

function renderShell() {
  $('#root').innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="side__brand">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5 22.5 12 12 22.5 1.5 12Z" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/></svg>
        <b>رشة ملح</b>
      </div>
      <nav class="side__nav">
        <button data-tab="orders">الطلبات</button>
        <button data-tab="menu">المنيو</button>
        <button data-tab="offers">العروض</button>
        <button data-tab="settings">الإعدادات</button>
      </nav>
      <div class="side__foot">
        <button id="soundBtn">تنبيه الصوت: مقفول</button>
        <button id="logoutBtn"><svg class="ic"><use href="#i-out"/></svg> خروج</button>
      </div>
    </aside>
    <section class="main" id="main"></section>
  </div>`;

  $$('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.tab = b.dataset.tab;
      state.editing = null;
      render();
    })
  );
  $('#soundBtn').addEventListener('click', toggleSound);
  syncSoundBtn();
  $('#logoutBtn').addEventListener('click', async () => {
    await store.logout();
    location.reload();
  });

  store.subscribeOrders((orders) => {
    const fresh = state.loaded ? orders.filter((o) => !state.seen.has(o.id)) : [];
    state.seen = new Set(orders.map((o) => o.id));
    state.orders = orders;
    state.loaded = true;
    if (fresh.length) handleNewOrders(fresh);
    if (state.tab === 'orders') render();
    else if (fresh.length) toast('طلب جديد وصل');
  });

  loadMenu().then(render);
}

async function loadMenu() {
  const [settings, items] = await Promise.all([store.getSettings(), store.getMenu()]);
  state.settings = settings;
  state.items = items;
}

/* ---------------- render ---------------- */

function render() {
  if (!state.settings) return;
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === state.tab ? 'true' : 'false'));
  const main = $('#main');
  if (state.tab === 'orders') main.innerHTML = ordersView();
  if (state.tab === 'menu') main.innerHTML = menuView();
  if (state.tab === 'offers') main.innerHTML = offersView();
  if (state.tab === 'settings') main.innerHTML = settingsView();
  wire();
  if (state.tab === 'orders') loadVisits();
}

function demoNote() {
  return store.demo
    ? `<div class="demo-note"><span>وضع تجريبي</span><div>الطلبات والمنيو محفوظين على المتصفح ده بس، ومش بيوصلوا لأي مكان تاني. لما نوصّل Firebase (مفتاح واحد في <code>store.js</code>) هيبقى كل حاجة على السيرفر.</div></div>`
    : '';
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function notifyCard() {
  const supported = 'Notification' in window;
  const perm = supported ? Notification.permission : 'unsupported';
  const permText = !supported ? 'مش مدعوم' : perm === 'granted' ? 'مسموح' : perm === 'denied' ? 'مرفوض من المتصفح' : 'مش مفعّل';
  return `
  <div class="card notify" id="notifyCard">
    <div class="notify__head">
      <b>إشعارات الطلبات</b>
      <span>صوت قصير + كارت على الشاشة أول ما طلب جديد يوصل</span>
    </div>
    <div class="notify__acts">
      ${!state.audioReady
        ? '<button class="btn btn--brand btn--sm" data-audio-on>تشغيل الصوت</button>'
        : `<button class="btn btn--sm" data-sound-toggle aria-pressed="${state.sound}">${state.sound ? 'الصوت شغال' : 'الصوت مقفول'}</button>`}
      <button class="btn btn--sm" data-chime-test>جرّب الصوت</button>
      <button class="btn btn--sm" data-notify-perm ${perm === 'granted' ? 'disabled' : ''}>إشعارات المتصفح: ${permText}</button>
    </div>
    <p class="notify__note">${!state.audioReady ? '<b>الصوت مقفول لحد ما تدوس «تشغيل الصوت» مرة واحدة</b> — المتصفح بيمنع أي صوت قبل كده. ' : ''}الإشعارات دي بتوصل على الجهاز ده بس وهو فاتح الصفحة، لأن الطلبات متخزنة على المتصفح.</p>
  </div>`;
}

/* ---------------- زيارات الموقع ----------------
   عدّاد بسيط على Cloudflare Workers: بيسجّل وقت فتح الموقع بس.
   من غير كوكيز ومن غير أي بيانات عن الزائر. */
const VISITS_STATS = 'https://rashet-visits.almadina-parts.workers.dev/stats?k=k7r2m9wq4t8x';

const visitNum = (n) => new Intl.NumberFormat('ar-EG').format(n);
const visitClock = (ms) => new Date(ms).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });
const visitDate = (ms) => new Date(ms).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit' });
const sameCairoDay = (a, b) =>
  new Date(a).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) === new Date(b).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

async function loadVisits(force = false) {
  if (!force && state.visitsAt && Date.now() - state.visitsAt < 60000) return paintVisits();
  try {
    const res = await fetch(VISITS_STATS, { cache: 'no-store' });
    state.visits = res.ok ? await res.json() : { ok: false };
  } catch {
    state.visits = { ok: false };
  }
  state.visitsAt = Date.now();
  paintVisits();
}

function paintVisits() {
  const el = document.getElementById('visitLine');
  if (!el) return;
  const v = state.visits;
  if (!v) {
    el.textContent = 'زيارات الموقع: بيتحمّل…';
    return;
  }
  if (!v.ok) {
    el.textContent = 'زيارات الموقع: العدّاد مش رادّ دلوقتي';
    return;
  }
  if (!v.total) {
    el.textContent = 'زيارات الموقع: مفيش زيارات متسجّلة لسه';
    return;
  }
  const now = Date.now();
  const mins = Math.max(0, Math.round((now - v.last) / 60000));
  const when = mins < 1 ? 'دلوقتي' : sameCairoDay(v.last, now) ? `النهارده ${visitClock(v.last)}` : `${visitDate(v.last)} · ${visitClock(v.last)}`;
  const bare = (ms) => visitClock(ms).replace(/\s*[صم]\s*$/, '');
  const times = (v.todayTimes || []).slice(-2).map(bare).join(' · ');
  const more = v.todayCount > 2 ? ` +${visitNum(v.todayCount - 2)}` : '';
  const rows = [`آخر دخول للموقع: ${when}`];
  rows.push(v.todayCount ? `زيارات النهارده: ${visitNum(v.todayCount)} · الإجمالي: ${visitNum(v.total)}` : `مفيش زيارات النهارده · الإجمالي: ${visitNum(v.total)}`);
  if (v.todayCount > 1) rows.push(`أوقات النهارده: ${times}${more}`);
  el.innerHTML = rows.map((r) => `<span>${r}</span>`).join('');
}

function ordersView() {
  const live = state.orders.filter((o) => ['new', 'preparing', 'delivering'].includes(o.status));
  const today = state.orders.filter((o) => (o.createdAt || 0) >= startOfToday() && o.status !== 'canceled');
  const sales = today.reduce((t, o) => t + (o.total || 0), 0);
  const avg = today.length ? Math.round(sales / today.length) : 0;

  const list = state.orders.filter((o) => (state.filter === 'live' ? ['new', 'preparing', 'delivering'].includes(o.status) : state.filter === 'all' ? true : o.status === state.filter));

  return `
  <div class="top">
    <div>
      <h1>الطلبات</h1>
      <div class="sub">${state.orders.length} طلب في السجل · آخر تحديث ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</div>
      <div class="sub visitline" id="visitLine">زيارات الموقع: بيتحمّل…</div>
    </div>
    <div class="top__right">
      <a class="btn btn--sm" href="./" target="_blank" rel="noopener">فتح الموقع</a>
    </div>
  </div>
  ${demoNote()}
  ${notifyCard()}
  <dl class="kpis">
    <div class="kpi"><dt>طلبات شغالة</dt><dd>${live.length}</dd></div>
    <div class="kpi"><dt>مبيعات النهارده</dt><dd>${money(sales)}</dd></div>
    <div class="kpi"><dt>طلبات النهارده</dt><dd>${today.length}</dd></div>
    <div class="kpi"><dt>متوسط الطلب</dt><dd>${money(avg)}</dd></div>
  </dl>
  <div class="toolbar">
    ${[['live', 'الشغالة'], ['new', 'جديد'], ['preparing', 'بيتحضّر'], ['delivering', 'في الطريق'], ['delivered', 'اتسلّم'], ['all', 'الكل']]
      .map(([k, l]) => `<button class="btn btn--sm" data-filter="${k}" ${state.filter === k ? 'style="background:var(--ink);color:var(--paper);border-color:var(--ink)"' : ''}>${l}</button>`)
      .join('')}
  </div>
  <div class="board">
    ${list.length ? list.map(orderCard).join('') : '<div class="card empty">مفيش طلبات في القسم ده دلوقتي.</div>'}
  </div>`;
}

function orderCard(o) {
  const when = o.createdAt ? new Date(o.createdAt) : new Date();
  const mins = Math.max(0, Math.round((Date.now() - when.getTime()) / 60000));
  return `<article class="card order${state.flashId === o.id ? ' is-flash' : ''}" data-s="${esc(o.status)}" data-id="${esc(o.id)}">
    <div class="order__hd">
      <span class="order__no">${esc(o.id)}</span>
      <span class="tag" data-s="${esc(o.status)}">${esc(statusLabel(o.status))}</span>
      <span class="order__time">${when.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })} · قبل ${mins} د</span>
      <span class="order__total">${money(o.total)}</span>
    </div>
    <div>
      <div class="order__who">${esc(o.customer?.name || '')} · <span dir="ltr">${esc(o.customer?.phone || '')}</span></div>
      <div class="order__addr">${esc(o.customer?.address || '')}</div>
    </div>
    <div class="order__lines">
      ${(o.lines || []).map((l) => `<span><b>${l.qty}×</b> ${esc(l.name)}${l.size ? ` (${esc(l.size)})` : ''}${l.extras?.length ? ` + ${esc(l.extras.map((e) => e.name).join('، '))}` : ''} — ${money(l.unit * l.qty)}</span>`).join('')}
    </div>
    ${o.note ? `<div class="order__note">ملاحظات: ${esc(o.note)}</div>` : ''}
    <div class="order__acts">
      ${ORDER_STATUS.filter((s) => s.id !== o.status)
        .map((s) => `<button data-status="${s.id}" data-order="${esc(o.id)}">${s.label}</button>`)
        .join('')}
      <a href="tel:${esc(telNumber(o.customer?.phone))}"><svg class="ic"><use href="#i-phone"/></svg> اتصال</a>
      <a href="https://wa.me/${esc(waNumber(o.customer?.phone))}" target="_blank" rel="noopener"><svg class="ic"><use href="#i-wa"/></svg> واتساب</a>
    </div>
  </article>`;
}

function menuView() {
  const q = state.q.trim();
  const list = state.items
    .filter((i) => !q || i.name.includes(q) || (i.desc || '').includes(q))
    .sort((a, b) => a.cat.localeCompare(b.cat));
  return `
  <div class="top">
    <div><h1>المنيو</h1><div class="sub">${state.items.length} صنف · ${state.items.filter((i) => i.available !== false).length} متاح</div></div>
    <div class="top__right"><button class="btn btn--ink" data-new>صنف جديد</button></div>
  </div>
  ${demoNote()}
  <div class="toolbar">
    <label class="search"><svg class="ic"><use href="#i-search"/></svg>
      <input id="q" placeholder="دور على صنف" value="${esc(state.q)}">
    </label>
  </div>
  <div class="card" style="padding:0">
    ${list.length
      ? list
          .map(
            (i) => `<div class="mrow">
        <div class="mrow__main">
          <span class="mrow__thumb">${i.photo ? `<img src="${esc(i.photo)}" alt="" loading="lazy">` : ''}</span>
          <span>
            <span class="mrow__name">${esc(i.name)}</span>
            <span class="mrow__meta">${esc((categories.find((c) => c.id === i.cat) || {}).name || i.cat)} · ${i.sizes.map((s) => `${esc(s.label || '')} ${s.price}`).join(' / ')}${i.hidePrice ? ' · السعر مخفي' : ''}</span>
          </span>
        </div>
        <div class="mrow__acts">
          <button class="switch" aria-pressed="${i.available !== false}" data-avail="${esc(i.id)}" aria-label="متاح"></button>
          <button class="btn btn--sm" data-edit="${esc(i.id)}">تعديل</button>
        </div>
      </div>`
          )
          .join('')
      : '<div class="empty">مفيش نتائج.</div>'}
  </div>`;
}


/* ---------------- offers ---------------- */

const offerScopeName = (o) => {
  if (o.scope === 'all') return 'كل المنيو';
  if (o.scope === 'cat') return (categories.find((c) => c.id === o.target) || {}).name || o.target;
  const it = state.items.find((i) => i.id === o.target);
  return it ? it.name : o.target;
};

const offerValueText = (o) => (o.kind === 'percent' ? `خصم ${o.value}%` : `سعر ${o.value} ج.م`);

function offersView() {
  const offers = state.settings.offers || [];
  return `
  <div class="top">
    <div><h1>العروض</h1><div class="sub">${offers.length ? `${offers.length} عرض` : 'مفيش عروض شغالة دلوقتي'}</div></div>
  </div>
  ${demoNote()}
  <form id="offerForm" class="card">
    <div class="grid2">
      <label class="field"><span>العرض على</span>
        <select name="scope" id="ofScope">
          <option value="item">صنف واحد</option>
          <option value="cat">قسم كامل</option>
          <option value="all">كل المنيو</option>
        </select>
      </label>
      <label class="field" id="ofTargetWrap"><span>اختار</span>
        <select name="target" id="ofTarget">
          ${state.items.map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>نوع العرض</span>
        <select name="kind" id="ofKind">
          <option value="percent">نسبة خصم %</option>
          <option value="price">سعر جديد</option>
        </select>
      </label>
      <label class="field"><span>القيمة</span>
        <input name="value" type="number" min="1" step="1" placeholder="20" required>
      </label>
      <label class="field"><span>ينتهي في (اختياري)</span>
        <input name="endsAt" type="date">
      </label>
    </div>
    <button class="btn btn--ink" type="submit">إضافة العرض</button>
  </form>
  <div class="card" style="padding:0;margin-top:16px">
    ${offers.length
      ? offers
          .map(
            (o) => `<div class="mrow">
        <div class="mrow__main">
          <span>
            <span class="mrow__name">${esc(offerScopeName(o))}</span>
            <span class="mrow__meta">${esc(offerValueText(o))}${o.endsAt ? ` · لحد ${esc(o.endsAt)}` : ' · مفتوح'}${new Date(`${o.endsAt}T23:59:59`) < new Date() && o.endsAt ? ' · منتهي' : ''}</span>
          </span>
        </div>
        <div class="mrow__acts"><button class="btn btn--sm" data-deloffer="${esc(o.id)}">إلغاء</button></div>
      </div>`
          )
          .join('')
      : '<div class="empty">مفيش عروض. اعمل عرض من الفورم اللي فوق.</div>'}
  </div>`;
}

function wireOffers() {
  const scope = $('#ofScope');
  const target = $('#ofTarget');
  const wrap = $('#ofTargetWrap');
  if (!scope) return;
  const syncTargets = () => {
    if (scope.value === 'all') {
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = '';
    const list = scope.value === 'cat'
      ? categories.map((c) => ({ id: c.id, name: c.name }))
      : state.items.map((i) => ({ id: i.id, name: i.name }));
    target.innerHTML = list.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  };
  scope.addEventListener('change', syncTargets);
  syncTargets();

  $('#offerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const value = Number(f.value.value);
    if (!value || value <= 0) return toast('اكتب قيمة العرض');
    if (f.kind.value === 'percent' && value >= 100) return toast('النسبة لازم تكون أقل من 100');
    const next = {
      id: `of-${Date.now()}`,
      scope: f.scope.value,
      target: f.scope.value === 'all' ? '' : f.target.value,
      kind: f.kind.value,
      value,
      endsAt: f.endsAt.value || '',
      createdAt: Date.now(),
    };
    const settings = { ...state.settings, offers: [...(state.settings.offers || []), next] };
    await store.saveSettings(settings);
    state.settings = await store.getSettings();
    toast('العرض اتضاف');
    render();
  });

  $$('[data-deloffer]').forEach((b) =>
    b.addEventListener('click', async () => {
      const settings = { ...state.settings, offers: (state.settings.offers || []).filter((o) => o.id !== b.dataset.deloffer) };
      await store.saveSettings(settings);
      state.settings = await store.getSettings();
      toast('العرض اتلغى');
      render();
    })
  );
}

function settingsView() {
  const s = state.settings;
  return `
  <div class="top"><div><h1>الإعدادات</h1><div class="sub">بتنزل على الموقع فورًا بعد الحفظ</div></div></div>
  ${demoNote()}
  <form id="settingsForm" class="card">
    <div class="grid2">
      <label class="field"><span>سعر التوصيل (ج.م)</span><input name="deliveryFee" type="number" min="0" value="${s.deliveryFee}"></label>
      <label class="field"><span>أقل قيمة للطلب (ج.م)</span><input name="minOrder" type="number" min="0" value="${s.minOrder}"></label>
      <label class="field"><span>توصيل مجاني فوق (0 = مقفول)</span><input name="freeDeliveryOver" type="number" min="0" value="${s.freeDeliveryOver}"></label>
      <label class="field"><span>مدة التحضير المتوقعة (دقيقة)</span><input name="prepMinutes" type="number" min="5" value="${s.prepMinutes}"></label>
      <label class="field"><span>تليفون المطعم</span><input name="phone" value="${esc(s.phone)}" dir="ltr"></label>
      <label class="field"><span>واتساب</span><input name="whatsapp" value="${esc(s.whatsapp)}" dir="ltr" placeholder="01098665795" inputmode="tel"><small style="display:block;font-size:11px;color:var(--muted);margin-top:4px">اكتب الرقم المحلي 01xxxxxxxxx أو بالكود 20xxxxxxxxxx — الاتنين بيتحولوا للينك صح.</small></label>
    </div>
    <label class="field"><span>العنوان</span><input name="address" value="${esc(s.address)}"></label>
    <label class="field"><span>سطر تعريفي على الموقع</span><input name="tagline" value="${esc(s.tagline)}"></label>
    <label class="field"><span>حالة الطلبات</span>
      <select name="acceptOrders">
        <option value="1" ${s.acceptOrders ? 'selected' : ''}>مفتوحة</option>
        <option value="0" ${!s.acceptOrders ? 'selected' : ''}>مقفولة مؤقتًا (الموقع هيقول للزوار)</option>
      </select>
    </label>
    <p class="sub" style="margin:22px 0 8px;font-size:12px;letter-spacing:.08em;color:var(--muted)">مواعيد العمل</p>
    <div class="card" style="padding:8px 14px;margin-bottom:18px">
      ${DAYS.map((d, i) => {
        const h = s.hours.find((x) => x.day === i) || { open: '11:00', close: '02:00', closed: false };
        return `<div class="mrow mrow--hours">
          <span class="mrow__name" style="font-size:13px">${d}</span>
          <input type="time" value="${h.open}" data-hour="open" data-day="${i}" ${h.closed ? 'disabled' : ''} style="height:34px;border:1px solid var(--line);border-radius:3px;padding:0 8px">
          <input type="time" value="${h.close}" data-hour="close" data-day="${i}" ${h.closed ? 'disabled' : ''} style="height:34px;border:1px solid var(--line);border-radius:3px;padding:0 8px">
          <button type="button" class="switch" aria-pressed="${!h.closed}" data-day="${i}" data-closed aria-label="مفتوح"></button>
        </div>`;
      }).join('')}
    </div>
    <button class="btn btn--ink" type="submit">حفظ الإعدادات</button>
  </form>
  ${store.demo ? '<div class="card" style="margin-top:18px"><p style="font-size:13px;color:var(--muted);margin:0 0 10px">إعادة ضبط النسخة التجريبية: بتمسح الطلبات والتعديلات المحلية وترجّع المنيو الأصلي.</p><button class="btn btn--sm" id="resetBtn">إعادة ضبط</button></div>' : ''}`;
}

/* ---------------- interactions ---------------- */

function wire() {
  wireOffers();
  const on = (sel, fn) => { const b = $(sel); if (b) b.addEventListener('click', fn); };
  on('[data-audio-on]', enableAudio);
  on('[data-sound-toggle]', toggleSound);
  on('[data-chime-test]', () => { if (!state.audioReady) enableAudio(); else playChime({ force: true }); toast('ده صوت الإشعار'); });
  on('[data-notify-perm]', async () => {
    if (!('Notification' in window)) return toast('المتصفح ده مش بيدعم إشعارات النظام');
    const p = await Notification.requestPermission();
    if (p === 'granted') {
      toast('إشعارات المتصفح اتفعّلت');
      try { new Notification('رشة ملح', { body: 'الإشعارات شغالة على الجهاز ده.' }); } catch { /* ignore */ }
    } else {
      toast('المتصفح رفض الإشعارات — تقدر تسمحها من إعدادات الموقع');
    }
    render();
  });
  $$('[data-filter]').forEach((b) => b.addEventListener('click', () => { state.filter = b.dataset.filter; render(); }));
  $$('[data-status]').forEach((b) =>
    b.addEventListener('click', async () => {
      await store.updateOrderStatus(b.dataset.order, b.dataset.status);
      toast('اتحدّثت حالة الطلب');
      if (store.demo) state.orders = await store.getOrders();
      render();
    })
  );
  $$('[data-avail]').forEach((b) =>
    b.addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === b.dataset.avail);
      if (!item) return;
      item.available = item.available === false;
      await store.saveItem(item);
      toast(item.available ? 'الصنف رجع متاح' : 'الصنف اتعلّم خلص');
      render();
    })
  );
  $$('[data-edit]').forEach((b) => b.addEventListener('click', () => openEditor(b.dataset.edit)));
  $('[data-new]')?.addEventListener('click', () => openEditor(null));
  $('#q')?.addEventListener('input', (e) => {
    state.q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const el = $('#q');
    el.focus();
    el.setSelectionRange(pos, pos);
  });
  $('#resetBtn')?.addEventListener('click', () => { if (confirm('نمسح كل حاجة ونرجّع النسخة الأصلية؟')) store.resetDemo(); });
  $('#settingsForm')?.addEventListener('submit', saveSettings);
  $$('[data-closed]').forEach((b) =>
    b.addEventListener('click', () => {
      const day = Number(b.dataset.day);
      const h = state.settings.hours.find((x) => x.day === day);
      h.closed = !h.closed;
      b.setAttribute('aria-pressed', String(!h.closed));
      b.closest('.mrow').querySelectorAll('input[type="time"]').forEach((inp) => (inp.disabled = h.closed));
    })
  );
  $$('[data-hour]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const h = state.settings.hours.find((x) => x.day === Number(inp.dataset.day));
      h[inp.dataset.hour] = inp.value;
    })
  );
}

async function saveSettings(e) {
  e.preventDefault();
  const f = e.target;
  const next = {
    ...state.settings,
    deliveryFee: Number(f.deliveryFee.value) || 0,
    minOrder: Number(f.minOrder.value) || 0,
    freeDeliveryOver: Number(f.freeDeliveryOver.value) || 0,
    prepMinutes: Number(f.prepMinutes.value) || 30,
    phone: telNumber(f.phone.value),
    whatsapp: waNumber(f.whatsapp.value),
    address: f.address.value.trim(),
    tagline: f.tagline.value.trim(),
    acceptOrders: f.acceptOrders.value === '1',
  };
  await store.saveSettings(next);
  state.settings = next;
  toast('اتحفظت الإعدادات');
  render();
}

/* ---------------- item editor ---------------- */

function openEditor(id) {
  const item = id ? state.items.find((i) => i.id === id) : { id: '', name: '', desc: '', cat: categories[0].id, sizes: [{ label: '', price: 0 }], photo: '', available: true };
  state.editing = JSON.parse(JSON.stringify(item));
  const el = document.createElement('div');
  el.className = 'modal';
  el.id = 'modal';
  el.innerHTML = `
  <div class="modal__box" role="dialog" aria-modal="true" aria-label="تعديل صنف">
    <div class="modal__hd"><h2>${id ? 'تعديل صنف' : 'صنف جديد'}</h2><button data-close aria-label="إغلاق"><svg class="ic"><use href="#i-close"/></svg></button></div>
    <form id="itemForm">
      <label class="field"><span>الاسم</span><input name="name" value="${esc(item.name)}" required></label>
      <label class="field"><span>الوصف</span><textarea name="desc">${esc(item.desc || '')}</textarea></label>
      <label class="field"><span>القسم</span><select name="cat">${categories.map((c) => `<option value="${c.id}" ${c.id === item.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <p class="sub" style="font-size:11px;letter-spacing:.08em;color:var(--muted);margin:0 0 8px">الأسعار — سيب الحجم فاضي لو الصنف بحجم واحد</p>
      <div id="sizeRows">
        ${item.sizes.map((s) => `<div class="grid2" style="margin-bottom:8px"><input value="${esc(s.label || '')}" placeholder="الحجم" data-size-label><input type="number" min="0" value="${s.price}" data-size-price placeholder="السعر"></div>`).join('')}
      </div>
      <button type="button" class="btn btn--sm" id="addSize" style="margin-bottom:16px">+ حجم</button>
      <div class="field"><span>صورة الصنف</span>
        <div class="phrow">
          <span class="phprev" id="phPrev">${item.photo ? `<img src="${esc(item.photo)}" alt="">` : '<i>مفيش صورة</i>'}</span>
          <div class="phact">
            <label class="btn btn--sm phpick">ارفع صورة من التليفون<input type="file" id="phFile" accept="image/*" hidden></label>
            <input name="photo" value="${esc(item.photo || '')}" dir="ltr" placeholder="أو حط لينك صورة">
            <button type="button" class="btn btn--sm" id="phClear">شيل الصورة</button>
          </div>
        </div>
      </div>
      <label class="field"><span>السعر على الكارت</span>
        <select name="priceMode">
          <option value="show" ${!item.hidePrice ? 'selected' : ''}>يظهر</option>
          <option value="hide" ${item.hidePrice ? 'selected' : ''}>مخفي — الكارت يقول «اسأل عن السعر»</option>
        </select>
      </label>
      <label class="field"><span>متاح للطلب</span><select name="available"><option value="1" ${item.available !== false ? 'selected' : ''}>متاح</option><option value="0" ${item.available === false ? 'selected' : ''}>خلص</option></select></label>
      <div class="modal__ft">
        <button class="btn btn--ink" type="submit">حفظ</button>
        ${id ? '<button class="btn" type="button" id="delItem">حذف</button>' : ''}
      </div>
    </form>
  </div>`;
  document.body.append(el);
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-close]')) closeEditor(); });
  const setPhoto = (val) => {
    const f = $('#itemForm');
    f.photo.value = val;
    $('#phPrev').innerHTML = val ? `<img src="${esc(val)}" alt="">` : '<i>مفيش صورة</i>';
  };
  $('#phFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 900;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      try {
        setPhoto(c.toDataURL('image/jpeg', 0.82));
        toast('الصورة اتظبطت — اضغط حفظ');
      } catch (err) {
        toast('مش عارف أقرا الصورة دي');
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('الملف مش صورة'); };
    img.src = url;
  });
  $('#phClear').addEventListener('click', () => setPhoto(''));
  $('#addSize').addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'grid2';
    row.style.marginBottom = '8px';
    row.innerHTML = '<input placeholder="الحجم" data-size-label><input type="number" min="0" placeholder="السعر" data-size-price>';
    $('#sizeRows').append(row);
  });
  $('#itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const sizes = [...$('#sizeRows').children]
      .map((row) => ({ label: row.querySelector('[data-size-label]').value.trim(), price: Number(row.querySelector('[data-size-price]').value) || 0 }))
      .filter((s) => s.price > 0);
    if (!sizes.length) return toast('لازم سعر واحد على الأقل');
    const next = {
      ...state.editing,
      id: state.editing.id || `item-${Date.now()}`,
      name: f.name.value.trim(),
      desc: f.desc.value.trim(),
      cat: f.cat.value,
      sizes,
      photo: f.photo.value.trim(),
      hidePrice: f.priceMode.value === 'hide',
      available: f.available.value === '1',
    };
    await store.saveItem(next);
    state.items = await store.getMenu();
    closeEditor();
    toast('اتحفظ الصنف');
    render();
  });
  $('#delItem')?.addEventListener('click', async () => {
    if (!confirm('نمسح الصنف من المنيو؟')) return;
    await store.deleteItem(state.editing.id);
    state.items = await store.getMenu();
    closeEditor();
    toast('اتمسح');
    render();
  });
}

function closeEditor() {
  $('#modal')?.remove();
  state.editing = null;
}

/* ---------------- boot ---------------- */

(async function boot() {
  if (!store.isAuthed()) return renderLogin();
  renderShell();
})();
