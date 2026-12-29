/* الياسمين — customer app
   Vanilla ES modules, no framework, no build step. */

import { categories } from './menu-data.js';
import { store, statusLabel, waNumber, telNumber } from './store.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const money = (n) => `${new Intl.NumberFormat('en-EG', { maximumFractionDigits: 0 }).format(Math.round(n))} ج.م`;
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const state = {
  settings: null,
  items: [],
  cart: [],
  route: 'home',
  sheet: null,
  loading: true,
  menuCat: '',
  menuQuery: '',
  menuLimit: 24,
};

/* ---------------- cart persistence ---------------- */

const CART_KEY = 'rm.cart.v2';

function loadCart() {
  try {
    const raw = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}
function saveCart() {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
  } catch {}
}
state.cart = loadCart();

/* ---------------- pricing ---------------- */

const findItem = (id) => state.items.find((i) => i.id === id);

function extrasFor(item) {
  if (!state.settings) return [];
  return (state.settings.extras || []).filter((x) => x.cats?.includes(item.cat));
}

function unitPrice(item, sizeLabel, extraIds) {
  const size = item.sizes.find((s) => s.label === sizeLabel) || item.sizes[0];
  const base = size ? sizePrice(item, size) : 0;
  const extras = (extraIds || []).reduce((t, id) => {
    const ex = extrasFor(item).find((x) => x.id === id);
    return t + (ex ? ex.price : 0);
  }, 0);
  return base + extras;
}

function cartLines() {
  return state.cart
    .map((line) => {
      const item = findItem(line.id);
      if (!item) return null;
      const unit = unitPrice(item, line.size, line.extras);
      return { ...line, item, unit, total: unit * line.qty };
    })
    .filter(Boolean);
}

const cartCount = () => cartLines().reduce((t, l) => t + l.qty, 0);
const cartSubtotal = () => cartLines().reduce((t, l) => t + l.total, 0);

function deliveryFeeFor(subtotal) {
  const s = state.settings;
  if (!s) return 0;
  if (s.freeDeliveryOver && subtotal >= s.freeDeliveryOver) return 0;
  return Number(s.deliveryFee) || 0;
}

function addToCart(id, size, extras, qty, note) {
  const key = `${id}|${size}|${(extras || []).slice().sort().join('+')}`;
  const existing = state.cart.find((l) => l.key === key && !l.note);
  if (existing && !note) existing.qty += qty;
  else state.cart.push({ key, id, size, extras: extras || [], qty, note: note || '' });
  saveCart();
  syncCartUI();
}
function setLineQty(key, qty) {
  const line = state.cart.find((l) => l.key === key);
  if (!line) return;
  line.qty = Math.max(0, qty);
  if (line.qty === 0) state.cart = state.cart.filter((l) => l !== line);
  saveCart();
  renderDrawer();
  syncCartUI();
}
function removeLine(key) {
  state.cart = state.cart.filter((l) => l.key !== key);
  saveCart();
  renderDrawer();
  syncCartUI();
}

/* ---------------- opening hours ---------------- */

const toMin = (t) => {
  const [h, m] = String(t || '0:0').split(':').map(Number);
  return h * 60 + (m || 0);
};
const hhmm = (mins) => {
  const m = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
};

// نص الحالة على شريطين: short بيتعرض على الموبايل الصغير، وmore بيكمّل على الشاشات الأوسع
const openUntil = (c) => ({ open: true, text: `مفتوح لحد ${hhmm(c)}`, short: 'مفتوح', more: ` لحد ${hhmm(c)}` });
const closedUntil = (openAt) => ({ open: false, text: `مقفول — بنفتح ${hhmm(openAt)}`, short: 'مقفول', more: ` — بنفتح ${hhmm(openAt)}` });

function openState(now = new Date()) {
  const s = state.settings;
  if (!s) return { open: false, text: '…', short: '…', more: '' };
  if (!s.acceptOrders) return { open: false, text: 'الطلبات مقفولة مؤقتًا', short: 'مقفول مؤقتًا', more: '' };
  const mins = now.getHours() * 60 + now.getMinutes();
  const today = (s.hours || []).find((h) => h.day === now.getDay());
  const yesterday = (s.hours || []).find((h) => h.day === (now.getDay() + 6) % 7);

  if (today && !today.closed) {
    const o = toMin(today.open);
    const c = toMin(today.close);
    if (c > o) {
      if (mins >= o && mins < c) return openUntil(c);
    } else {
      if (mins >= o) return openUntil(c);
    }
  }
  if (yesterday && !yesterday.closed) {
    const yo = toMin(yesterday.open);
    const yc = toMin(yesterday.close);
    if (yc <= yo && mins < yc) return openUntil(yc);
  }
  const next = (s.hours || []).find((h) => h.day === now.getDay() && !h.closed);
  return next ? closedUntil(toMin(next.open)) : { open: false, text: 'مقفول دلوقتي', short: 'مقفول دلوقتي', more: '' };
}

function paintPill(st) {
  const pill = $('#openPill');
  if (!pill) return;
  pill.dataset.state = st.open ? 'open' : 'closed';
  pill.setAttribute('aria-label', st.text);
  const main = pill.querySelector('.pill__main');
  if (main) main.textContent = st.short || st.text;
  const more = pill.querySelector('.pill__more');
  if (more) {
    more.textContent = st.more || '';
    more.hidden = !st.more;
  }
}

/* ---------------- rendering: menu ---------------- */

// لون نقطة القسم في شريط الأقسام
const CAT_DOTS = ['#c2953f', '#b21e17', '#2f6b4a', '#a9701c', '#7d5a2a', '#332821', '#8a6d3b', '#5b6b4a'];

// تطبيع عربي للبحث: "شاورما" = "شاورمه"، "أ" = "ا"
const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// ---------- العروض ----------
// العرض بيشتغل على صنف بعينه أو على قسم كامل أو على كل المنيو،
// وينتهي لوحده في تاريخ معيّن (اختياري).
function activeOffers() {
  const now = Date.now();
  return (state.settings?.offers || []).filter((o) => {
    if (!o || o.value === undefined || o.value === null || o.value === '') return false;
    if (!o.endsAt) return true;
    const end = new Date(`${o.endsAt}T23:59:59`).getTime();
    return Number.isFinite(end) ? end >= now : true;
  });
}

function offerFor(item) {
  const list = activeOffers();
  return (
    list.find((o) => o.scope === 'item' && o.target === item.id) ||
    list.find((o) => o.scope === 'cat' && o.target === item.cat) ||
    list.find((o) => o.scope === 'all') ||
    null
  );
}

// سعر الحجم بعد العرض: النسبة بتتطبق على كل الأحجام،
// والسعر الجديد بيتحسب على أرخص حجم في الصنف.
function sizePrice(item, size) {
  const o = offerFor(item);
  if (!o) return size.price;
  if (o.kind === 'percent') return Math.max(0, Math.round(size.price * (1 - Number(o.value) / 100)));
  const base = Math.min(...item.sizes.map((x) => x.price));
  return size.price === base ? Math.max(0, Math.round(Number(o.value))) : size.price;
}

const catName = (id) => (categories.find((c) => c.id === id) || {}).name || id;

function offerBadge(o) {
  if (!o) return '';
  return o.kind === 'percent' ? `خصم ${Number(o.value)}%` : 'عرض';
}

function cardHTML(item) {
  const soldOut = item.available === false;
  const o = offerFor(item);
  const multi = item.sizes.length > 1;
  const cheapest = item.sizes.reduce((a, b) => (a.price <= b.price ? a : b), item.sizes[0]);
  const base = cheapest.price;
  const baseAfter = sizePrice(item, cheapest);

  let priceHTML;
  if (item.hidePrice) {
    priceHTML = `<span class="card__ask">اسأل عن السعر</span>`;
  } else if (o && baseAfter !== base) {
    priceHTML = `<span class="card__price"><s>${base}</s> <b>${baseAfter}</b> <small>ج.م</small></span>`;
  } else {
    priceHTML = `<span class="card__price">${multi ? '<i>من</i> ' : ''}<b>${base}</b> <small>ج.م</small></span>`;
  }

  return `<button class="card${soldOut ? ' card--off' : ''}" data-item="${esc(item.id)}" aria-label="${esc(item.name)}">
    <span class="card__ph">
      ${item.photo ? `<img src="${esc(item.photo)}" alt="" loading="lazy" decoding="async">` : '<span class="card__noph" aria-hidden="true"></span>'}
      ${o && !soldOut ? `<span class="card__badge">${esc(offerBadge(o))}</span>` : ''}
      ${soldOut ? '<span class="card__sold">خلص</span>' : ''}
    </span>
    <span class="card__body">
      <span class="card__name">${esc(item.name)}</span>
      <span class="card__cat">${esc(catName(item.cat))}</span>
      ${priceHTML}
      <span class="card__cta">${soldOut ? 'خلص دلوقتي' : 'اطلب'}</span>
    </span>
  </button>`;
}

function renderMenu() {
  const cats = categories.filter((c) => state.items.some((i) => i.cat === c.id));
  const list = $('#catList');
  const body = $('#menuBody');
  if (!cats.length) {
    body.innerHTML = `<div class="empty"><p>المنيو لسه مش متحمّل. جرّب تحديث الصفحة.</p></div>`;
    return;
  }

  const q = norm(state.menuQuery);
  const active = state.menuCat || '';

  // شريط الأقسام: كل الأقسام + قسم لكل تصنيف
  list.innerHTML =
    `<li><button type="button" data-cat="" data-chip="1"${!active ? ' aria-current="true"' : ''}>كل الأقسام</button></li>` +
    cats
      .map(
        (c, i) =>
          `<li><button type="button" data-cat="${esc(c.id)}" data-chip="1"${active === c.id ? ' aria-current="true"' : ''}><span class="dot" style="background:${CAT_DOTS[i % CAT_DOTS.length]}"></span>${esc(c.name)}</button></li>`
      )
      .join('');

  // خلّي القسم المختار ظاهر في الشريط (بس لو الشريط ظاهر قدام المستخدم)
  const chip = list.querySelector('button[aria-current="true"]');
  const bar = list.closest('.menu__bar');
  const box = bar ? bar.getBoundingClientRect() : null;
  if (chip && box && box.top < window.innerHeight && box.bottom > 0) {
    chip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  const matches = state.items.filter(
    (x) => (!active || x.cat === active) && (!q || norm(`${x.name} ${x.desc || ''}`).includes(q))
  );

  const count = $('#menuCount');
  if (count) count.textContent = q ? `${matches.length} نتيجة` : `${matches.length} صنف`;

  if (!matches.length) {
    body.innerHTML = `<div class="empty"><p>مفيش صنف بالاسم ده. جرّب كلمة تانية أو امسح البحث.</p></div>`;
    return;
  }

  const shown = matches.slice(0, state.menuLimit);
  const left = matches.length - shown.length;
  body.innerHTML =
    `<div class="cards">${shown.map(cardHTML).join('')}</div>` +
    (left > 0 ? `<div class="more"><button type="button" class="btn-more" data-more>عرض المزيد (${left} صنف)</button></div>` : '');
}

/* ---------------- rendering: cart ---------------- */

function syncCartUI() {
  const count = cartCount();
  const badge = $('#cartCount');
  badge.textContent = count;
  badge.style.display = count ? '' : 'none';
  const btn = $('#cartBtn');
  btn.dataset.empty = count ? '0' : '1';
  btn.setAttribute('aria-label', count ? `السلة، ${count} صنف` : 'السلة فاضية');

  const bar = $('#cartBar');
  const onHome = state.route === 'home';
  if (count && onHome) {
    bar.hidden = false;
    requestAnimationFrame(() => (bar.dataset.in = '1'));
    $('#cartBarCount').textContent = `${count} ${count === 1 ? 'صنف' : 'أصناف'}`;
    $('#cartBarTotal').textContent = money(cartSubtotal() + deliveryFeeFor(cartSubtotal()));
  } else {
    bar.dataset.in = '0';
    setTimeout(() => {
      if (!cartCount() || state.route !== 'home') bar.hidden = true;
    }, 260);
  }
}

function renderDrawer() {
  const drawer = $('#drawer');
  if (drawer.hidden) return;
  const lines = cartLines();
  const sub = cartSubtotal();
  const fee = deliveryFeeFor(sub);
  const min = Number(state.settings?.minOrder || 0);
  const short = Math.max(0, min - sub);

  drawer.innerHTML = `
    <div class="drawer__hd">
      <h2>سلة الطلب</h2>
      <span class="count">${cartCount()} صنف</span>
      <button class="iconbtn" data-close="drawer" aria-label="إغلاق"><svg class="ic"><use href="#i-close"/></svg></button>
    </div>
    <div class="drawer__body">
      ${
        lines.length
          ? lines
              .map(
                (l) => `<div class="line">
        <div>
          <div class="line__name">${esc(l.item.name)}</div>
          <div class="line__meta">${[l.size, ...(l.extras || []).map((id) => extrasFor(l.item).find((e) => e.id === id)?.name).filter(Boolean)]
            .filter(Boolean)
            .join(' · ') || '&nbsp;'}</div>
          ${l.note ? `<div class="line__meta">${esc(l.note)}</div>` : ''}
          <button class="line__rm" data-rm="${esc(l.key)}">شيل</button>
        </div>
        <div class="line__side">
          <div class="line__price">${money(l.total)}</div>
          <div class="qty">
            <button data-qty="${esc(l.key)}" data-d="-1" aria-label="تقليل"><svg class="ic"><use href="#i-minus"/></svg></button>
            <span>${l.qty}</span>
            <button data-qty="${esc(l.key)}" data-d="1" aria-label="زيادة"><svg class="ic"><use href="#i-plus"/></svg></button>
          </div>
        </div>
      </div>`
              )
              .join('')
          : `<div class="empty"><svg class="ic"><use href="#i-bag"/></svg><p>السلة فاضية. اختار من المنيو وابدأ.</p></div>`
      }
    </div>
    ${
      lines.length
        ? `<div class="drawer__ft">
      <div class="totals">
        <div><span>المجموع</span><span>${money(sub)}</span></div>
        <div><span>التوصيل</span><span>${fee ? money(fee) : 'مجاني'}</span></div>
        <div class="grand"><span>الإجمالي</span><span>${money(sub + fee)}</span></div>
      </div>
      ${short > 0 ? `<p class="hint">ناقصك ${money(short)} للحد الأدنى للطلب (${money(min)}).</p>` : `<p class="hint hint--ok">الطلب وصل للحد الأدنى.</p>`}
      <button class="btn btn--brand btn--block" data-go="checkout" ${short > 0 ? 'disabled' : ''} style="margin-top:14px">كمّل الطلب</button>
    </div>`
        : ''
    }`;
}

/* ---------------- overlays ---------------- */

let scrimTimer = null;
function showScrim() {
  const s = $('#scrim');
  s.hidden = false;
  requestAnimationFrame(() => (s.dataset.in = '1'));
  document.body.style.overflow = 'hidden';
}
function hideScrim() {
  const s = $('#scrim');
  s.dataset.in = '0';
  clearTimeout(scrimTimer);
  scrimTimer = setTimeout(() => (s.hidden = true), 240);
  document.body.style.overflow = '';
}

function hideToast() {
  const el = $('#toast');
  if (el) el.dataset.in = '0';
}

function openDrawer() {
  const d = $('#drawer');
  d.hidden = false;
  renderDrawer();
  showScrim();
  requestAnimationFrame(() => (d.dataset.in = '1'));
  hideToast();
}
function closeDrawer() {
  const d = $('#drawer');
  d.dataset.in = '0';
  hideScrim();
  setTimeout(() => (d.hidden = true), 300);
}

function openSheet(id) {
  const item = findItem(id);
  if (!item || item.available === false) return;
  state.sheet = { item, size: item.sizes[0]?.label || '', extras: [], qty: 1, note: '' };
  renderSheet();
  const el = $('#sheet');
  el.hidden = false;
  showScrim();
  requestAnimationFrame(() => (el.dataset.in = '1'));
}
function closeSheet() {
  const el = $('#sheet');
  el.dataset.in = '0';
  hideScrim();
  setTimeout(() => {
    el.hidden = true;
    el.innerHTML = '';
    state.sheet = null;
  }, 280);
}

function renderSheet() {
  const s = state.sheet;
  if (!s) return;
  const { item } = s;
  const extras = extrasFor(item);
  const unit = unitPrice(item, s.size, s.extras);
  const total = unit * s.qty;

  $('#sheet').innerHTML = `
    <div class="sheet__grab" aria-hidden="true"></div>
    <div class="sheet__hd">
      <h2>${esc(item.name)}</h2>
      <button class="iconbtn" data-close="sheet" aria-label="إغلاق"><svg class="ic"><use href="#i-close"/></svg></button>
    </div>
    ${item.desc ? `<p class="sheet__desc">${esc(item.desc)}</p>` : ''}
    ${item.photo ? `<div class="sheet__ph"><img src="${esc(item.photo)}" alt=""></div>` : ''}
    <div class="sheet__body">
      ${
        item.sizes.length > 1
          ? `<div class="optgroup">
        <div class="optgroup__t">الحجم <em>اختار واحد</em></div>
        ${item.sizes
          .map(
            (sz) => `<button class="opt" data-size="${esc(sz.label)}" aria-pressed="${s.size === sz.label}">
          <span class="opt__mark"><svg class="ic"><use href="#i-check"/></svg></span>
          <span class="opt__name">${esc(sz.label || 'عادي')}</span>
          <span class="opt__price">${money(sizePrice(item, sz))}${sizePrice(item, sz) !== sz.price ? ' <em class="opt__was">عرض</em>' : ''}</span>
        </button>`
          )
          .join('')}
      </div>`
          : ''
      }
      ${
        extras.length
          ? `<div class="optgroup">
        <div class="optgroup__t">إضافات <em>اختياري</em></div>
        ${extras
          .map(
            (ex) => `<button class="opt" data-extra="${esc(ex.id)}" aria-pressed="${s.extras.includes(ex.id)}">
          <span class="opt__mark"><svg class="ic"><use href="#i-check"/></svg></span>
          <span class="opt__name">${esc(ex.name)}</span>
          <span class="opt__price">+${money(ex.price)}</span>
        </button>`
          )
          .join('')}
      </div>`
          : ''
      }
      <label class="field">
        <span>ملاحظات على الصنف (اختياري)</span>
        <textarea data-sheet-note maxlength="120" placeholder="مثال: من غير بصل، صوص حار على الجنب">${esc(s.note)}</textarea>
      </label>
    </div>
    <div class="sheet__ft">
      <div class="qty">
        <button data-sqty="-1" aria-label="تقليل"><svg class="ic"><use href="#i-minus"/></svg></button>
        <span>${s.qty}</span>
        <button data-sqty="1" aria-label="زيادة"><svg class="ic"><use href="#i-plus"/></svg></button>
      </div>
      <button class="btn btn--brand" data-add>أضف للسلة · ${money(total)}</button>
    </div>`;
}

/* ---------------- checkout ---------------- */

function validate(data) {
  const errs = {};
  const name = (data.name || '').trim();
  const phone = digits(data.phone || '').replace(/[\s-]/g, '');
  const address = (data.address || '').trim();
  if (name.length < 3) errs.name = 'اكتب الاسم بالكامل.';
  if (!/^01[0125][0-9]{8}$/.test(phone)) errs.phone = 'رقم موبايل مصري: 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015.';
  if (address.length < 10) errs.address = 'اكتب العنوان بالتفصيل: الشارع، رقم العمارة، الدور.';
  return errs;
}

function renderCheckout() {
  const lines = cartLines();
  if (!lines.length) {
    location.replace('#/');
    return;
  }
  const sub = cartSubtotal();
  const fee = deliveryFeeFor(sub);
  const min = Number(state.settings?.minOrder || 0);

  $('#page').innerHTML = `
  <div class="page wrap">
    <div class="page__hd">
      <button class="back" data-go="home"><svg class="ic"><use href="#i-arrow"/></svg> رجوع للمنيو</button>
    </div>
    <h1 style="font-family:var(--font-disp);font-size:clamp(1.9rem,1.4rem+1.8vw,2.6rem);margin-bottom:26px">إتمام الطلب</h1>
    <form class="checkout" id="checkoutForm" novalidate>
      <div>
        <div class="panel">
          <p class="panel__t">بيانات التوصيل</p>
          <label class="field"><span>الاسم</span>
            <input name="name" autocomplete="name" placeholder="اسمك زي ما تحب نناديك" aria-invalid="false">
            <em data-err="name"></em>
          </label>
          <label class="field"><span>الموبايل</span>
            <input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx" dir="ltr" style="text-align:right" aria-invalid="false">
            <em data-err="phone"></em>
          </label>
          <label class="field"><span>العنوان</span>
            <textarea name="address" autocomplete="street-address" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة"></textarea>
            <em data-err="address"></em>
          </label>
          <label class="field" style="margin-bottom:0"><span>ملاحظات على الطلب (اختياري)</span>
            <textarea name="note" maxlength="200" placeholder="أي تفاصيل تهمنا: جراب، من غير مخلل، وقت مناسب للتوصيل"></textarea>
          </label>
        </div>
        <div class="panel">
          <p class="panel__t">طريقة الدفع</p>
          <div class="pay" role="radiogroup" aria-label="طريقة الدفع">
            <button type="button" class="opt" data-pay="cash" aria-pressed="true">
              <span class="opt__mark"><svg class="ic"><use href="#i-check"/></svg></span>
              <span class="opt__name">كاش عند التسليم</span>
              <span class="opt__price">الأسهل</span>
            </button>
            <button type="button" class="opt" data-pay="wallet" aria-pressed="false">
              <span class="opt__mark"><svg class="ic"><use href="#i-check"/></svg></span>
              <span class="opt__name">محفظة إلكترونية / إنستاباي</span>
              <span class="opt__price">هنبعتلك الرقم</span>
            </button>
          </div>
          <input type="hidden" name="payment" value="cash">
        </div>
      </div>

      <aside class="summary">
        <div class="panel">
          <p class="panel__t">ملخص الطلب</p>
          <div class="summary__lines">
            ${lines
              .map(
                (l) => `<div class="summary__line"><span>${l.qty}× ${esc(l.item.name)}${l.size ? ` <small style="color:var(--muted)">(${esc(l.size)})</small>` : ''}</span><b>${money(l.total)}</b></div>`
              )
              .join('')}
          </div>
          <div class="totals">
            <div><span>المجموع</span><span>${money(sub)}</span></div>
            <div><span>التوصيل</span><span>${fee ? money(fee) : 'مجاني'}</span></div>
            <div class="grand"><span>الإجمالي</span><span>${money(sub + fee)}</span></div>
          </div>
          ${sub < min ? `<p class="hint">أقل قيمة للطلب ${money(min)}.</p>` : ''}
          <button class="btn btn--brand btn--block" type="submit" style="margin-top:16px" ${sub < min ? 'disabled' : ''}>تأكيد الطلب</button>
          <p style="font-size:11.5px;color:var(--muted);margin:12px 0 0;text-align:center">الدفع كاش عند الاستلام، أو تحويل قبل التوصيل.</p>
        </div>
      </aside>
    </form>
  </div>`;

  const form = $('#checkoutForm');
  $$('[data-pay]', form).forEach((btn) =>
    btn.addEventListener('click', () => {
      $$('[data-pay]', form).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      form.payment.value = btn.dataset.pay;
    })
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    const errs = validate(data);
    $$('[data-err]', form).forEach((el) => (el.textContent = ''));
    $$('input, textarea', form).forEach((el) => el.setAttribute('aria-invalid', 'false'));
    if (Object.keys(errs).length) {
      Object.entries(errs).forEach(([k, msg]) => {
        const slot = form.querySelector(`[data-err="${k}"]`);
        if (slot) slot.textContent = msg;
        const input = form.querySelector(`[name="${k}"]`);
        if (input) input.setAttribute('aria-invalid', 'true');
      });
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'بنبعت الطلب…';
    const order = {
      customer: { name: data.name.trim(), phone: digits(data.phone).replace(/[\s-]/g, ''), address: data.address.trim() },
      lines: cartLines().map((l) => ({
        itemId: l.id,
        name: l.item.name,
        size: l.size || '',
        qty: l.qty,
        unit: l.unit,
        extras: (l.extras || []).map((id) => {
          const ex = extrasFor(l.item).find((x) => x.id === id);
          return { id, name: ex?.name || '', price: ex?.price || 0 };
        }),
      })),
      note: (data.note || '').trim(),
      payment: data.payment || 'cash',
      subtotal: sub,
      deliveryFee: fee,
      total: sub + fee,
      channel: 'web',
    };

    try {
      const saved = await store.placeOrder(order);
      state.lastOrder = saved;
      state.cart = [];
      saveCart();
      syncCartUI();
      const wa = waUrl(saved);
      window.open(wa, '_blank', 'noopener');
      location.hash = `#/order/${saved.id}`;
    } catch (err) {
      console.error(err);
      submit.disabled = false;
      submit.textContent = 'تأكيد الطلب';
      toast('مقدرناش نبعت الطلب. جرّب تاني أو كلمنا على واتساب.');
    }
  });
}

/* ---------------- confirmation ---------------- */

function waUrl(order) {
  const s = state.settings || {};
  const lines = (order.lines || [])
    .map((l) => `• ${l.qty}× ${l.name}${l.size ? ` (${l.size})` : ''}${l.extras?.length ? ` + ${l.extras.map((e) => e.name).join('، ')}` : ''} = ${l.unit * l.qty} ج.م`)
    .join('\n');
  const text = `طلب جديد ${order.id}\n\n${lines}\n\nالاسم: ${order.customer.name}\nالموبايل: ${order.customer.phone}\nالعنوان: ${order.customer.address}${order.note ? `\nملاحظات: ${order.note}` : ''}\n\nالمجموع: ${order.subtotal} ج.م\nالتوصيل: ${order.deliveryFee} ج.م\nالإجمالي: ${order.total} ج.م`;
  return `https://wa.me/${waNumber(s.whatsapp)}?text=${encodeURIComponent(text)}`;
}

async function renderOrder(id) {
  const page = $('#page');
  page.innerHTML = `<div class="page wrap"><div class="confirm"><p class="skeleton" style="height:120px"></p></div></div>`;
  const order = (state.lastOrder && state.lastOrder.id === id) ? state.lastOrder : await store.getOrder(id);
  if (!order) {
    page.innerHTML = `<div class="page wrap"><div class="confirm">
      <h1>مش لاقيين الطلب ده</h1>
      <p style="color:var(--muted)">ممكن الرابط قديم. تقدر تبدأ طلب جديد من المنيو.</p>
      <button class="btn btn--ink" data-go="home" style="margin-top:12px">الرجوع للمنيو</button>
    </div></div>`;
    return;
  }
  const s = state.settings || {};
  const created = order.createdAt ? new Date(order.createdAt) : new Date();
  const eta = Number(s.prepMinutes || 40);
  page.innerHTML = `
  <div class="page wrap">
    <div class="confirm">
      <div class="confirm__mark"><svg class="ic"><use href="#i-check"/></svg></div>
      <h1>وصل طلبك</h1>
      <p style="color:var(--muted);margin-bottom:14px">المطبخ استلم الطلب، وهنكلمك على الرقم اللي كتبته لو محتاجين نأكد حاجة.</p>
      <div class="confirm__no">رقم الطلب <b>${esc(order.id)}</b></div>
      <div class="confirm__card">
        <div class="confirm__row"><span>الحالة</span><span><span class="status-tag" data-s="${esc(order.status || 'new')}">${esc(statusLabel(order.status || 'new'))}</span></span></div>
        <div class="confirm__row"><span>وقت الطلب</span><span>${created.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span></div>
        <div class="confirm__row"><span>الوصول المتوقع</span><span>خلال ${eta} لـ ${eta + 15} دقيقة</span></div>
        <div class="confirm__row"><span>الاسم</span><span>${esc(order.customer.name)}</span></div>
        <div class="confirm__row"><span>الموبايل</span><span dir="ltr">${esc(order.customer.phone)}</span></div>
        <div class="confirm__row"><span>العنوان</span><span>${esc(order.customer.address)}</span></div>
        ${order.lines
          .map((l) => `<div class="confirm__row"><span>${l.qty}× ${esc(l.name)}${l.size ? ` (${esc(l.size)})` : ''}</span><span>${money(l.unit * l.qty)}</span></div>`)
          .join('')}
        <div class="confirm__row"><span>التوصيل</span><span>${order.deliveryFee ? money(order.deliveryFee) : 'مجاني'}</span></div>
        <div class="confirm__row"><span><b>الإجمالي</b></span><span><b style="color:var(--ink)">${money(order.total)}</b></span></div>
      </div>
      <div class="confirm__actions">
        <a class="btn btn--wa" href="${waUrl(order)}" target="_blank" rel="noopener"><svg class="ic"><use href="#i-wa"/></svg> ابعت الطلب على واتساب</a>
        <a class="btn btn--outline" href="tel:${esc(telNumber(s.phone || ''))}"><svg class="ic"><use href="#i-phone"/></svg> اتصل بالمطعم</a>
      </div>
      <button class="btn btn--line" data-go="home" style="color:var(--ink);border-color:var(--line);margin-top:10px">اطلب حاجة تانية</button>
    </div>
  </div>`;
}

/* ---------------- home chrome ---------------- */

function renderSettings() {
  const s = state.settings;
  if (!s) return;
  const st = openState();
  paintPill(st);

  $('#heroHours').textContent = hoursCompact();
  $('#heroFee').textContent = `${s.deliveryFee} ج.م`;
  $('#heroMin').textContent = `${s.minOrder} ج.م`;
  $('#aboutHours').textContent = hoursSummary();
  $('#callBtn').href = `tel:${telNumber(s.phone)}`;

  const wa = `https://wa.me/${waNumber(s.whatsapp)}`;
  $('#contactActions').innerHTML = `
    <a class="btn btn--wa" href="${wa}" target="_blank" rel="noopener"><svg class="ic"><use href="#i-wa"/></svg> واتساب المطعم</a>
    <a class="btn btn--outline" href="tel:${esc(telNumber(s.phone))}"><svg class="ic"><use href="#i-phone"/></svg> ${esc(s.phone)}</a>
    <a class="btn btn--outline" href="${esc(s.mapsUrl)}" target="_blank" rel="noopener"><svg class="ic"><use href="#i-pin"/></svg> العنوان على الخريطة</a>`;

  const today = new Date().getDay();
  $('#hoursTable').innerHTML = (s.hours || [])
    .slice()
    .sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7))
    .map((h) => `<div class="hours__row" ${h.day === today ? 'data-today="1"' : ''}>
      <span>${DAYS[h.day]}</span>
      <span>${h.closed ? 'مقفول' : `${hhmm(toMin(h.open))} — ${hhmm(toMin(h.close))}`}</span>
    </div>`)
    .join('');
  $('#yr').textContent = new Date().getFullYear();
}

function hoursCompact() {
  const s = state.settings;
  const open = (s?.hours || []).filter((h) => !h.closed);
  if (!open.length) return 'مقفول';
  const short = (t) => {
    const m = toMin(t);
    const h = Math.floor(m / 60) % 24;
    return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'ص' : 'م'}`;
  };
  return `${short(open[0].open)} — ${short(open[0].close)}`;
}

function hoursSummary() {
  const s = state.settings;
  if (!s?.hours?.length) return '';
  const open = s.hours.filter((h) => !h.closed);
  if (!open.length) return 'مقفول';
  const same = open.every((h) => h.open === open[0].open && h.close === open[0].close);
  if (same) return `يوميًا ${hhmm(toMin(open[0].open))} — ${hhmm(toMin(open[0].close))}`;
  return `من ${hhmm(toMin(open[0].open))} لـ ${hhmm(toMin(open[0].close))}`;
}

/* ---------------- routing ---------------- */

function route() {
  const hash = location.hash.replace(/^#/, '');
  const home = $('#home');
  const page = $('#page');

  if (hash.startsWith('/order/')) {
    state.route = 'order';
    home.hidden = true;
    page.hidden = false;
    renderOrder(hash.split('/order/')[1]);
  } else if (hash === '/checkout') {
    state.route = 'checkout';
    home.hidden = true;
    page.hidden = false;
    renderCheckout();
  } else {
    state.route = 'home';
    home.hidden = false;
    page.hidden = true;
    page.innerHTML = '';
  }
  syncCartUI();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/* ---------------- toast ---------------- */

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.dataset.in = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.dataset.in = '0'), 2600);
}

/* ---------------- events ---------------- */

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-item],[data-cat],[data-scroll],[data-go],[data-close],[data-qty],[data-rm],[data-size],[data-extra],[data-sqty],[data-add],#cartBtn,#cartBar');
  if (!t) return;

  if (t.matches('#cartBtn,#cartBar')) return openDrawer();
  if (t.dataset.item) return openSheet(t.dataset.item);
  if (t.hasAttribute('data-chip')) {
    state.menuCat = t.dataset.cat || '';
    state.menuLimit = 24;
    renderMenu();
    return;
  }
  if (t.hasAttribute('data-more')) {
    state.menuLimit += 24;
    renderMenu();
    return;
  }
  if (t.dataset.scroll) {
    const sec = document.getElementById(t.dataset.scroll);
    sec?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (t.dataset.go) {
    closeDrawer();
    location.hash = t.dataset.go === 'home' ? '#/' : `#/${t.dataset.go}`;
    return;
  }
  if (t.dataset.close) {
    if (t.dataset.close === 'drawer') closeDrawer();
    if (t.dataset.close === 'sheet') closeSheet();
    return;
  }
  if (t.dataset.qty) return setLineQty(t.dataset.qty, Number(t.closest('.qty').querySelector('span').textContent) + Number(t.dataset.d));
  if (t.dataset.rm) return removeLine(t.dataset.rm);

  const s = state.sheet;
  if (!s) return;
  if (t.dataset.size !== undefined && t.dataset.size !== '') {
    s.size = t.dataset.size;
    renderSheet();
  } else if (t.dataset.extra) {
    s.extras = s.extras.includes(t.dataset.extra) ? s.extras.filter((x) => x !== t.dataset.extra) : [...s.extras, t.dataset.extra];
    renderSheet();
  } else if (t.dataset.sqty) {
    s.qty = Math.max(1, Math.min(20, s.qty + Number(t.dataset.sqty)));
    renderSheet();
  } else if (t.hasAttribute('data-add')) {
    const note = $('#sheet [data-sheet-note]')?.value.trim() || '';
    addToCart(s.item.id, s.size, s.extras, s.qty, note);
    closeSheet();
    toast(`اتضاف: ${s.item.name}`);
  }
});

document.addEventListener('input', (e) => {
  if (e.target.matches('[data-sheet-note]') && state.sheet) state.sheet.note = e.target.value;
  if (e.target.id === 'menuSearch') {
    state.menuQuery = e.target.value;
    state.menuLimit = 24;
    const x = $('#searchClear');
    if (x) x.hidden = !e.target.value;
    renderMenu();
  }
});

document.addEventListener('click', (e) => {
  if (e.target.closest('#searchClear')) {
    const input = $('#menuSearch');
    if (input) input.value = '';
    state.menuQuery = '';
    $('#searchClear').hidden = true;
    renderMenu();
    input?.focus();
  }
});

$('#scrim').addEventListener('click', () => {
  if (state.sheet) closeSheet();
  else closeDrawer();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.sheet) closeSheet();
    else if (!$('#drawer').hidden) closeDrawer();
  }
});

window.addEventListener('hashchange', route);
window.addEventListener('scroll', () => {
  $('#hdr').dataset.stuck = window.scrollY > 8 ? '1' : '0';
}, { passive: true });

/* ---------------- عدّاد الزيارات ----------------
   بيبعت وقت فتح الصفحة بس لخدمة صغيرة على Cloudflare Workers.
   من غير كوكيز، ومن غير أي بيانات عن الزائر (مفيش IP ولا متصفح ولا مكان).
   لو الخدمة وقعت، الموقع بيكمل عادي. */
const VISITS_HIT = 'https://rashet-visits.almadina-parts.workers.dev/hit';

function logVisit() {
  try {
    /* اللي دخل لوحة التحكم من الجهاز ده هو صاحب المطعم/صاحب الديمو، فزيارته ماتتحسبش */
    if (localStorage.getItem('rm.owner.v1')) return;
    fetch(VISITS_HIT, { method: 'POST', mode: 'cors', cache: 'no-store', keepalive: true });
  } catch {
    /* العدّاد مايوقفش الموقع أبدًا */
  }
}

/* ---------------- boot ---------------- */

async function boot() {
  logVisit();
  try {
    const [settings, items] = await Promise.all([store.getSettings(), store.getMenu()]);
    state.settings = settings;
    state.items = items;
    state.loading = false;
    renderSettings();
    renderMenu();
    route();
    setInterval(() => {
      paintPill(openState());
    }, 60000);
  } catch (err) {
    console.error(err);
    $('#menuBody').innerHTML = `<div class="empty"><p>حصلت مشكلة في تحميل المنيو. جرّب تحديث الصفحة.</p></div>`;
  }
}

boot();
