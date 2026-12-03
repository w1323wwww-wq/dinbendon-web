// Load siblings with the same cache-busting ?v= that index.html gave this file, so a normal
// reload always picks up a new deploy (GitHub Pages caches files for 10 minutes).
const v = new URL(import.meta.url).search;
const { WORKER_URL } = await import(`./config.js${v}`);
const { flattenMenu, groupMenu, buildAddItemBody, myLines, nextWeekDays, toExpireDate, fmtTime, orderDate, splitCategory, menuBlocks, sizeTemp, addHistory, matchHistory, shopOrderText, shopOrderLines } = await import(`./lib.js${v}`);

let $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => `$${Number(n || 0).toLocaleString()}`;
const abs = u => (u.startsWith('/') ? 'https://www.dinbendon.net' + u : u);

// ---------- storage (may be unavailable in private mode) ----------
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
// Per-browser buyer identity, same idea as dinbendon's own dbd-owner-key: lets you cancel only your own items.
function ownerKey() {
  let k = store.get('dbd.owner');
  if (!k) { k = crypto.randomUUID(); store.set('dbd.owner', k); }
  return k;
}

class NeedSetup extends Error { constructor() { super('請輸入通關碼'); } }

async function api(method, path, body, { admin = false } = {}) {
  const headers = { 'X-Access-Code': store.get('dbd.access') || '', 'X-Owner-Key': ownerKey() };
  if (admin) headers['X-Admin-Code'] = store.get('dbd.admin') || '';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(WORKER_URL + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) { store.set('dbd.access', null); throw new NeedSetup(); }
  if (res.status === 403 && admin) { store.set('dbd.admin', null); throw new Error('管理碼錯誤'); }
  if (!res.ok || j.error) throw new Error(j.error || `伺服器錯誤（${res.status}）`);
  return j.data;
}

// ---------- small UI helpers ----------
function toast(text) {
  const el = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
  document.body.append(el);
  setTimeout(() => el.remove(), 2500);
}

function sheet(html) {
  const el = document.createElement('div');
  el.className = 'sheet';
  el.innerHTML = `<div>${html}</div>`;
  el.addEventListener('click', e => { if (e.target === el) el.remove(); });
  document.body.append(el);
  return el;
}

// In-page confirm (native confirm() blocks automation and looks out of place).
function ask(html, okText = '確定') {
  return new Promise(resolve => {
    const el = sheet(`${html}<div class="row" style="justify-content:flex-end;margin-top:16px">
      <button data-a="no">返回</button><button class="primary" data-a="yes">${esc(okText)}</button></div>`);
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (e.target === el || a) { el.remove(); resolve(a === 'yes'); }
    });
  });
}

function showError(e) {
  if (e instanceof NeedSetup) return renderSetup();
  $app.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><button onclick="location.reload()">重新整理</button></div>`;
}

function rename() {
  const el = sheet(`<p class="big">訂購人名字</p><input id="n" style="width:100%" value="${esc(store.get('dbd.name') || '')}">
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button data-x>返回</button><button class="primary" data-s>儲存</button></div>`);
  el.querySelector('[data-x]').onclick = () => el.remove();
  el.querySelector('[data-s]').onclick = () => {
    const n = el.querySelector('#n').value.trim(); if (!n) return toast('名字不能空白');
    store.set('dbd.name', n); el.remove(); route();
  };
}
document.getElementById('who').onclick = e => { e.preventDefault(); if (store.get('dbd.name')) rename(); };

function setNav(active) {
  const who = document.getElementById('who');
  who.textContent = store.get('dbd.name') ? `${store.get('dbd.name')} ✎` : '';
  who.hidden = !store.get('dbd.name');
  $nav.innerHTML = store.get('dbd.access')
    ? `<a href="#/" class="${active === 'order' ? 'on' : ''}">點餐</a><a href="#/host" class="${active === 'host' ? 'on' : ''}">開團</a>`
    : '';
}

// ---------- views ----------
function renderSetup() {
  setNav();
  $app.innerHTML = `<div class="hero">
    <div class="logo">🍳</div>
    <p class="big">弘爺生峰店</p>
    <p class="muted">通關碼請向負責訂餐的同事拿。</p>
    <form id="f" class="row" style="justify-content:center">
      <input id="code" type="password" autocomplete="current-password" placeholder="通關碼" required>
      <input id="name" placeholder="你的名字（訂購人）" value="${esc(store.get('dbd.name') || '')}" required>
      <button class="primary">進入</button>
    </form>
  </div>`;
  $app.querySelector('#f').onsubmit = e => {
    e.preventDefault();
    store.set('dbd.access', $app.querySelector('#code').value.trim());
    store.set('dbd.name', $app.querySelector('#name').value.trim());
    route();
  };
}

const WD = ['日', '一', '二', '三', '四', '五', '六'];

// Receipt-style PNG of an order for the breakfast shop (pasted into LINE).
async function drawShopImage(shopName, orderName, { lines, count, total }) {
  await document.fonts.ready;
  const W = 720, P = 32, S = 2, F = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px ${F}`;
  const wrap = (text, maxW, f) => {
    ctx.font = f; const out = []; let cur = '';
    for (const ch of text) { if (cur && ctx.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; } else cur += ch; }
    if (cur) out.push(cur); return out;
  };
  const t = new Date(Date.now() + 8 * 3600e3);
  const date = `${t.getUTCFullYear()}/${t.getUTCMonth() + 1}/${t.getUTCDate()}（${WD[t.getUTCDay()]}）`;
  // layout pass
  const HEAD = 132, textW = W - P * 2 - 56 - 90;
  const rows = lines.map(l => {
    const name = wrap(l.name, textW, font(700, 26)), note = l.note ? wrap(`備註：${l.note}`, textW, font(500, 20)) : [], who = wrap(l.who, textW, font(400, 20));
    return { l, name, note, who, h: 22 + name.length * 34 + note.length * 28 + who.length * 28 + 18 };
  });
  const H = HEAD + rows.reduce((s, r) => s + r.h, 0) + 96;
  c.width = W * S; c.height = H * S; ctx.scale(S, S);
  // background + header band
  ctx.fillStyle = '#fffaf3'; ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, HEAD); g.addColorStop(0, '#e2531f'); g.addColorStop(1, '#f59e0b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HEAD);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'top';
  ctx.font = font(900, 34); ctx.fillText(shopName, P, 26);
  ctx.font = font(500, 22); ctx.fillText(`${orderName}　${date}`, P, 76);
  ctx.textAlign = 'right'; ctx.font = font(900, 40); ctx.fillText(`${count} 份`, W - P, 40); ctx.textAlign = 'left';
  // rows
  let y = HEAD;
  rows.forEach((r, i) => {
    if (i % 2) { ctx.fillStyle = '#fbefe2'; ctx.fillRect(0, y, W, r.h); }
    let ty = y + 22;
    ctx.fillStyle = '#e2531f'; ctx.beginPath(); ctx.arc(P + 18, ty + 17, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = font(700, 18); ctx.textAlign = 'center'; ctx.fillText(String(i + 1), P + 18, ty + 6); ctx.textAlign = 'left';
    const x = P + 56;
    ctx.fillStyle = '#2a211a'; ctx.font = font(700, 26); for (const s of r.name) { ctx.fillText(s, x, ty); ty += 34; }
    ctx.fillStyle = '#c2410c'; ctx.font = font(500, 20); for (const s of r.note) { ctx.fillText(s, x, ty); ty += 28; }
    ctx.fillStyle = '#8a7b6c'; ctx.font = font(400, 20); for (const s of r.who) { ctx.fillText(s, x, ty); ty += 28; }
    ctx.fillStyle = '#e2531f'; ctx.font = font(900, 34); ctx.textAlign = 'right'; ctx.fillText(`×${r.l.qty}`, W - P, y + 22); ctx.textAlign = 'left';
    y += r.h;
  });
  // footer
  ctx.strokeStyle = '#eadbc8'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
  ctx.beginPath(); ctx.moveTo(P, y + 18); ctx.lineTo(W - P, y + 18); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#2a211a'; ctx.font = font(700, 26); ctx.fillText(`共 ${count} 份`, P, y + 40);
  ctx.textAlign = 'right'; ctx.fillStyle = '#e2531f'; ctx.font = font(900, 30); ctx.fillText(`$${total}`, W - P, y + 38); ctx.textAlign = 'left';
  return c;
}
function dateBadge(ms) {
  if (ms == null) return `<div class="date"><b>∞</b><span>隨時</span></div>`;
  const t = new Date(ms + 8 * 3600e3);
  return `<div class="date"><b>${WD[t.getUTCDay()]}</b><span>${t.getUTCMonth() + 1}/${t.getUTCDate()}</span></div>`;
}

async function renderOrders() {
  setNav('order');
  const [progress, week, all] = await Promise.all([
    api('GET', '/order/progress'), api('GET', '/_week').catch(() => null),
    api('GET', '/order/manage-orders?first=0&size=20&sort=ID&asc=false').catch(() => null),
  ]);
  // /order/progress also returns closed orders kept on the home page "for reference".
  const orders = progress.filter(o => o.inProgress).sort((a, b) => orderDate(a) - orderDate(b));
  const closed = (all?.items || []).filter(o => !o.inProgress && (o.lastExpireDate ?? o.createDate) > Date.now() - 14 * 86400e3).slice(0, 8);
  const me = week?.find(p => p.name === store.get('dbd.name'));
  $app.innerHTML = (week ? `<div class="card hero-total"><div class="muted">${esc(store.get('dbd.name'))} 的本週合計</div>
      <div class="amount">${money(me?.total || 0)}</div>
      ${me?.parts.length > 1 ? `<div class="parts">${me.parts.map(money).join(' + ')}</div>` : ''}</div>` : '') +
    `<h2>進行中的訂單</h2>` + (orders.length ? orders.map((o, i) => `
    <a class="card order${i ? '' : ' featured'}" href="#/order/${encodeURIComponent(o.orderHashId)}">
      ${dateBadge(orderDate(o))}
      <div class="grow">${i ? '' : '<div class="kicker">下一餐 · 點餐中</div>'}<div class="title">${esc(o.originator)}</div>
        <div class="muted">${o.expireDate ? `${esc(fmtTime(o.expireDate))} 截止` : '不自動截止'}${o.passwordLocked ? ' · 🔒' : ''}</div>
        ${o.announcement ? `<div class="muted">📢 ${esc(o.announcement)}</div>` : ''}</div>
      <span class="pill">${o.size} 份 · ${money(o.total)}</span>
      ${i ? '' : '<span class="go">去點餐 →</span>'}
    </a>`).join('') : `<p class="muted">目前沒有可以訂的單。</p>`) +
    (closed.length ? `<h2>最近截止</h2>` + closed.map(o => `
    <a class="card order closed" href="#/order/${encodeURIComponent(o.orderHashId)}">
      ${dateBadge(orderDate(o))}
      <div class="grow"><div class="title">${esc(o.originator)}</div><div class="muted">已截止</div></div>
      <span class="pill dim">查看</span>
    </a>`).join('') : '') +
    '';
}

async function renderOrder(orderId) {
  setNav('order');
  const expanded = await api('GET', `/order/${orderId}/expand-for-buyer`);
  const open = expanded.inProgress;
  const data = open ? await api('POST', `/order/${orderId}/get-add-item`, { fallbackPlayedBuyerName: null }) : { shop: { categories: [] } };
  const rows = flattenMenu(data);
  const groups = groupMenu(rows);
  const byKey = new Map(rows.map(r => [r.key, r]));
  const cartKey = `dbd.cart.${orderId}`;
  const cart = new Map(store.get(cartKey) || []); // row key → {qty, note}
  let filter = '';

  const saveCart = () => store.set(cartKey, cart.size ? [...cart] : null);
  const cartTotal = () => [...cart].reduce((s, [k, c]) => s + (byKey.get(k)?.price || 0) * c.qty, 0);
  const cartQty = () => [...cart].reduce((s, [, c]) => s + c.qty, 0);
  const label = r => r.variation ? `${r.product}（${r.variation}）` : r.product;

  function myLinesHtml(items) {
    const lines = myLines(items, store.get('dbd.name'));
    if (!lines.length) return `<p class="muted">你還沒訂。</p>`;
    let total = 0;
    const html = lines.map(l => {
      const qty = l.ids.length + l.paidIds.length;
      total += qty * l.price;
      return `<div class="prod" data-line="${esc(l.key)}">
        <div class="name">${esc(l.name)}${l.note ? ` <span class="muted">· ${esc(l.note)}</span>` : ''}
          <div class="muted">${esc(l.buyerName)} · ${money(l.price)} × ${qty}</div></div>
        ${open && l.ids.length ? `<button data-one>少一份</button><button data-all>取消</button>` : ''}
      </div>`;
    }).join('');
    return html + `<p class="total-line">總計 <b>${money(total)}</b></p>`;
  }

  // Everyone's items, one row per buyer (dinbendon shows this to the whole group too).
  function allHtml(items) {
    if (!items.length) return `<p class="muted">還沒有人訂。</p>`;
    const byBuyer = new Map();
    for (const it of items) {
      const b = byBuyer.get(it.buyerName) || { total: 0, things: new Map() };
      const k = it.productFullName + (it.comment ? `（${it.comment}）` : '');
      b.things.set(k, (b.things.get(k) || 0) + 1);
      b.total += it.calculatedPrice ?? it.price;
      byBuyer.set(it.buyerName, b);
    }
    return [...byBuyer].map(([name, b]) => `<div class="prod"><div class="name"><b>${esc(name)}</b>
      <div class="muted">${[...b.things].map(([k, n]) => esc(k) + (n > 1 ? ` ×${n}` : '')).join('、')}</div></div><span>${money(b.total)}</span></div>`).join('');
  }

  const again = () => matchHistory(store.get('dbd.history'), rows).filter(h => !(h.row.image && h.row.price === 0));
  const againHtml = () => again().map((h, i) => `<span class="again-chip"><button data-again="${i}">${esc(label(h.row))}${h.note ? ` · ${esc(h.note)}` : ''} ${money(h.row.price)}</button><button data-forget="${i}" aria-label="刪除">✕</button></span>`).join('');

  function menuHtml() {
    const f = filter.trim().toLowerCase();
    return groups.map((g, gi) => {
      const prods = g.products.filter(p => !f || p.product.toLowerCase().includes(f) || g.category.toLowerCase().includes(f));
      if (!prods.length) return '';
      const { title, note } = splitCategory(g.category);
      const head = `<div class="cat" id="cat-${gi}"><b>${esc(title)}</b><span class="cnt">${prods.length}</span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
      const short = p => p.product.replace(/^\[([^\]]+)\]\s*/, (m, t) => (title.includes(t) ? '' : m)); // "[帕瑪森]德式香腸" under 帕瑪森系列
      return head + menuBlocks(prods).map(({ type, products, cols }) => {
        if (type !== 'table') return gridHtml(products, short);
        // Drinks: one column per size; the cell asks 冰/熱 on tap (data-pick) when both exist.
        const sizes = sizeTemp(cols);
        const heads = sizes || cols;
        return `<table class="mx"><thead><tr><th></th>${heads.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${products.map(p => {
        const q = p.variants.some(v => cart.get(v.key));
        return `<tr class="${q ? 'in' : ''}"><th>${esc(short(p))}</th>${heads.map(c => {
          const vs = p.variants.filter(v => (sizes ? v.variation.slice(0, -1) === c : v.variation === c));
          if (!vs.length) return '<td class="na">—</td>';
          const n = vs.reduce((s, v) => s + (cart.get(v.key)?.qty || 0), 0);
          const price = Math.min(...vs.map(v => v.price));
          const act = vs.length > 1 ? `data-pick="${esc(vs.map(v => v.key).join(','))}"` : `data-add="${esc(vs[0].key)}"`;
          return `<td><button ${act} class="${n ? 'in' : ''}" aria-label="${esc(short(p))} ${esc(c)} ${money(price)}">${price}${sizes && vs.length === 1 ? `<small>${esc(vs[0].variation.slice(-1))}</small>` : ''}${n ? `<span class="n">${n}</span>` : ''}</button></td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody></table>`;
      }).join('');
    }).join('') || `<p class="muted">找不到符合的品項。</p>`;
  }

  function gridHtml(products, short) {
    const photo = p => p.variants[0].image && p.variants.every(v => v.price === 0); // shop's menu pictures
    return `
        <div class="grid">${products.map(p => {
          if (photo(p)) return `<figure class="photo"><img src="${esc(abs(p.variants[0].image.full))}" data-full="${esc(abs(p.variants[0].image.full))}" alt="${esc(p.product)}" loading="lazy"><figcaption>${esc(p.product)} · 點開看大圖</figcaption></figure>`;
          const n = p.variants.reduce((s, v) => s + (cart.get(v.key)?.qty || 0), 0);
          const name = short(p);
          const img = p.variants[0].image ? `<img class="thumb" src="${esc(abs(p.variants[0].image.thumb))}" data-full="${esc(abs(p.variants[0].image.full))}" alt="${esc(p.product)}" loading="lazy">` : '';
          const vs = p.variants.filter(v => !(v.image && v.price === 0));
          if (vs.length === 1 && !vs[0].variation) {
            const v = vs[0], q = cart.get(v.key)?.qty;
            return `<button class="item${q ? ' in' : ''}" data-add="${esc(v.key)}">${img}<span class="name">${esc(name)}</span><span class="price">${v.price}</span><span class="plus">${q || '+'}</span></button>`;
          }
          return `<div class="item multi${n ? ' in' : ''}">${img}<span class="name">${esc(name)}</span><div class="variants">${vs.map(v => {
            const q = cart.get(v.key)?.qty;
            return `<button data-add="${esc(v.key)}" class="${q ? 'in' : ''}">${v.variation ? esc(v.variation) + ' ' : ''}<b>${v.price}</b>${q ? `<span class="n">${q}</span>` : ''}</button>`;
          }).join('')}</div></div>`;
        }).join('')}</div>`;
  }

  $app.innerHTML = `
    <p><a href="#/">← 所有訂單</a></p>
    <div class="card">
      <div class="row"><span class="big grow">${esc(expanded.originator)} · ${esc(expanded.shopName)}</span>${open ? '' : '<span class="pill dim">已截止</span>'}
        ${store.get('dbd.admin') ? `<button id="forshop">給早餐店</button><button id="toggleopen">${open ? '關團' : '重新開團'}</button>` : ''}</div>
      <div class="muted" id="ordersum">${expanded.size} 份 · ${money(expanded.total)}${expanded.shopTelNo ? ` · ☎ ${esc(expanded.shopTelNo)}` : ''}</div>
      ${data.shop.notice ? `<p class="muted">${esc(data.shop.notice)}</p>` : ''}
    </div>
    <h2>我訂的</h2><div class="card" id="mine">${myLinesHtml(expanded.items)}</div>
    <h2>大家點的</h2><div class="card" id="all">${allHtml(expanded.items)}</div>
    ${open ? '' : '<p class="muted">這張單已截止，不能再訂或取消。</p>'}
    <div ${open ? '' : 'hidden'}>
    <div id="againbox" ${again().length ? '' : 'hidden'}><div class="row"><h2 class="grow">再買一次</h2><button id="clearagain" class="link">全部清除</button></div><div class="variants" id="again">${againHtml()}</div></div>
    <h2>菜單</h2>
    <input id="q" placeholder="搜尋品項…" style="width:100%">
    <div class="chips" id="chips">${groups.map((g, gi) => `<button data-cat="${gi}">${esc(splitCategory(g.category).title)}</button>`).join('')}</div>
    <div id="menu">${menuHtml()}</div>
    </div>
    <div class="cartbar" id="cartbar" hidden><div class="bar"><span class="grow" id="cartsum"></span><button class="primary" id="opencart">查看並送出</button></div></div>`;

  $app.style.setProperty('--stick', `${57 + $app.querySelector('#chips').offsetHeight}px`);
  const $menu = $app.querySelector('#menu'), $mine = $app.querySelector('#mine'), $bar = $app.querySelector('#cartbar');
  const refreshBar = () => { $bar.hidden = !open || !cart.size; $app.querySelector('#cartsum').textContent = `${cartQty()} 份 · ${money(cartTotal())}`; };
  const refreshMenu = () => { $menu.innerHTML = menuHtml(); refreshBar(); };
  const reloadMine = async () => {
    const x = await api('GET', `/order/${orderId}/expand-for-buyer`);
    $mine.innerHTML = myLinesHtml(x.items);
    $app.querySelector('#all').innerHTML = allHtml(x.items);
    $app.querySelector('#ordersum').textContent = `${x.size} 份 · ${money(x.total)}${x.shopTelNo ? ` · ☎ ${x.shopTelNo}` : ''}`;
  };
  $app.querySelector('#forshop')?.addEventListener('click', async () => {
    const { items } = await api('GET', `/order/${orderId}/expand-for-buyer`);
    if (!items.length) return toast('這張單還沒有人訂');
    const data = shopOrderLines(items);
    const title = `${expanded.shopName}｜${expanded.originator}`;
    const canvas = await drawShopImage(expanded.shopName, expanded.originator, data);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    const file = new File([blob], `${expanded.originator}.png`, { type: 'image/png' });
    const canShare = navigator.canShare?.({ files: [file] });
    const url = URL.createObjectURL(blob);
    const el = sheet(`<p class="big">給早餐店的清單</p>
      <img src="${url}" alt="訂單圖片" style="width:100%;border-radius:12px;border:1px solid var(--line)">
      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button data-text>複製文字</button><a href="${url}" download="${esc(file.name)}"><button>下載</button></a>
        ${canShare ? '<button data-share>分享到 LINE…</button>' : ''}<button class="primary" data-copy>複製圖片</button></div>
      <p class="muted">複製後到 LINE 對話框貼上即可。</p>`);
    el.querySelector('[data-copy]').onclick = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('圖片已複製，到 LINE 貼上'); }
      catch { toast('這個瀏覽器不能複製圖片，請用「下載」或「分享」'); }
    };
    el.querySelector('[data-text]').onclick = () => navigator.clipboard.writeText(shopOrderText(items, title)).then(() => toast('文字已複製'), () => toast('複製失敗'));
    el.querySelector('[data-share]')?.addEventListener('click', () => navigator.share({ files: [file] }).catch(() => {}));
  });
  $app.querySelector('#toggleopen')?.addEventListener('click', async () => {
    if (open) {
      if (!await ask(`<p class="big">關團：${esc(expanded.originator)}？</p><p class="muted">關了之後大家就不能再訂或取消。</p>`, '關團')) return;
      try { await api('POST', '/_open', { orderHashId: orderId, open: false }, { admin: true }); toast('已關團'); route(); }
      catch (err) { toast(err.message); }
      return;
    }
    // Reopen with no auto deadline; the admin closes it with 關團 after ordering.
    const btn = $app.querySelector('#toggleopen'); btn.disabled = true;
    try { await api('POST', '/_open', { orderHashId: orderId, open: true, expireDate: null }, { admin: true }); toast('已重新開團，可以點餐了'); route(); }
    catch (err) { btn.disabled = false; toast(err.message); }
  });
  $app.querySelector('#clearagain').onclick = async () => {
    if (!await ask('<p class="big">清除全部「再買一次」？</p><p class="muted">只會清掉這個瀏覽器記住的品項，不影響已訂的餐。</p>', '全部清除')) return;
    store.set('dbd.history', null);
    $app.querySelector('#againbox').hidden = true;
    toast('已清除');
  };
  $app.querySelector('#again').onclick = async e => {
    const f = again()[e.target.closest('[data-forget]')?.dataset.forget];
    if (f) {
      if (!await ask(`<p class="big">從「再買一次」刪除？</p><p>${esc(label(f.row))}${f.note ? ` · ${esc(f.note)}` : ''}</p>`, '刪除')) return;
      store.set('dbd.history', (store.get('dbd.history') || []).filter(h => !(h.product === f.product && h.variation === f.variation && h.note === f.note)));
      $app.querySelector('#again').innerHTML = againHtml(); $app.querySelector('#againbox').hidden = !again().length;
      return toast('已刪除');
    }
    const h = again()[e.target.closest('[data-again]')?.dataset.again]; if (!h) return;
    const c = cart.get(h.row.key) || { qty: 0, note: h.note };
    c.qty = Math.min(99, c.qty + 1); c.note ||= h.note; cart.set(h.row.key, c); saveCart(); refreshMenu();
    toast(`已加入：${label(h.row)}`);
  };
  refreshBar();

  $app.querySelector('#q').oninput = e => { filter = e.target.value; refreshMenu(); };
  // Chips jump to a category (no filtering) and follow the scroll to show where you are.
  const $chips = $app.querySelector('#chips');
  const onChip = b => { if (b && !b.classList.contains('on')) { $chips.querySelectorAll('.on').forEach(x => x.classList.remove('on')); b.classList.add('on'); $chips.scrollTo({ left: b.offsetLeft - ($chips.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); } };
  $chips.onclick = e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    const h = $app.querySelector(`#cat-${b.dataset.cat}`);
    if (!h) return toast('搜尋結果沒有這一類');
    h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    onChip(b);
  };
  const spy = () => {
    if (!$chips.isConnected) return removeEventListener('scroll', spy);
    const line = parseFloat(getComputedStyle($app).getPropertyValue('--stick')) + 24;
    const cur = [...$app.querySelectorAll('#menu .cat')].filter(h => h.getBoundingClientRect().top <= line).pop();
    if (cur) onChip($chips.querySelector(`[data-cat="${cur.id.slice(4)}"]`));
  };
  addEventListener('scroll', spy, { passive: true });
  $menu.onclick = e => {
    if (e.target.dataset.full) {
      const box = document.createElement('div');
      box.className = 'lightbox';
      box.innerHTML = `<img src="${esc(e.target.dataset.full)}" alt="">`;
      box.onclick = () => box.remove();
      return document.body.append(box);
    }
    const add = k => { const c = cart.get(k) || { qty: 0, note: '' }; c.qty = Math.min(99, c.qty + 1); cart.set(k, c); saveCart(); refreshMenu(); };
    const pick = e.target.closest('[data-pick]')?.dataset.pick;
    if (pick) {
      const vs = pick.split(',').map(k => byKey.get(k));
      const el = sheet(`<p class="big">${esc(vs[0].product)} ${esc(vs[0].variation.slice(0, -1))}</p><p class="muted">要冰的還是熱的？</p>
        <div class="temps">${vs.map(v => `<button data-k="${esc(v.key)}" class="${v.variation.endsWith('冰') ? 'ice' : 'hot'}">${v.variation.endsWith('冰') ? '🧊 冰' : '♨️ 熱'}<small>${v.price}</small></button>`).join('')}</div>`);
      el.addEventListener('click', ev => {
        const k = ev.target.closest('[data-k]')?.dataset.k; if (!k) return;
        el.remove(); add(k); toast(`已加入：${label(byKey.get(k))}`);
      });
      return;
    }
    const k = e.target.closest('[data-add]')?.dataset.add; if (k) add(k);
  };

  $mine.onclick = async e => {
    const key = e.target.closest('[data-line]')?.dataset.line; if (!key) return;
    const one = 'one' in e.target.dataset, all = 'all' in e.target.dataset;
    if (!one && !all) return;
    try {
      const line = myLines((await api('GET', `/order/${orderId}/expand-for-buyer`)).items, store.get('dbd.name')).find(l => l.key === key);
      if (!line?.ids.length) return reloadMine();
      const ids = one ? line.ids.slice(-1) : line.ids;
      if (!await ask(`取消「${esc(line.name)}${line.note ? '・' + esc(line.note) : ''}」${ids.length} 份？`, '確定取消')) return;
      await api('POST', '/_cancel', { orderHashId: orderId, orderItemIds: ids, name: store.get('dbd.name') || '' });
      toast('已取消');
    } catch (err) { if (err instanceof NeedSetup) return renderSetup(); toast(err.message); }
    reloadMine().catch(() => {});
  };

  $app.querySelector('#opencart').onclick = () => {
    const draw = () => `<p class="big">確認要訂的品項</p>
      <label class="row">訂購人 <input data-name class="grow" value="${esc(store.get('dbd.name') || '')}"></label>
      ${[...cart].map(([k, c]) => { const r = byKey.get(k); return `
        <div class="prod" data-k="${esc(k)}"><div class="name">${esc(r ? label(r) : '（菜單已變更）')}<div class="muted">${money(r?.price)}</div></div>
        <span class="qty"><button data-q="-1">−</button><b>${c.qty}</b><button data-q="1">＋</button></span>
        ${data.allowItemComment ? `<input data-note maxlength="40" placeholder="說明（選填）" value="${esc(c.note)}" style="flex:1 1 100%">` : ''}</div>`; }).join('')}
      <div class="row" style="margin-top:14px"><span class="grow big">${cartQty()} 份 · ${money(cartTotal())}</span>
      <button data-close>繼續點</button><button class="primary" data-send>訂下去</button></div>
      <p class="muted">登記在單上，截止後由負責人統一向店家訂。</p>`;
    const el = sheet(draw()), box = el.firstElementChild;
    box.addEventListener('input', e => {
      if ('name' in e.target.dataset) store.set('dbd.name', e.target.value.trim());
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (k && 'note' in e.target.dataset) { cart.get(k).note = e.target.value; saveCart(); }
    });
    box.addEventListener('click', async e => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (k && e.target.dataset.q) {
        const c = cart.get(k); c.qty = Math.min(99, c.qty + Number(e.target.dataset.q));
        if (c.qty <= 0) cart.delete(k);
        saveCart(); refreshMenu();
        if (!cart.size) return el.remove();
        box.innerHTML = draw();
      }
      if ('close' in e.target.dataset) el.remove();
      if ('send' in e.target.dataset) {
        e.target.disabled = true;
        box.querySelector('.err')?.remove();
        try {
          const body = buildAddItemBody(data, rows, cart, store.get('dbd.name'));
          await api('POST', `/order/${orderId}/add-item`, body);
          store.set('dbd.history', addHistory(store.get('dbd.history'), rows, cart));
          $app.querySelector('#again').innerHTML = againHtml(); $app.querySelector('#againbox').hidden = !again().length;
          cart.clear(); saveCart(); el.remove(); refreshMenu();
          await reloadMine();
          toast('訂好了 ✅');
          $mine.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (err) {
          if (err instanceof NeedSetup) { el.remove(); return renderSetup(); }
          e.target.disabled = false;
          box.insertAdjacentHTML('beforeend', `<p class="err">${esc(err.message)}</p>`);
        }
      }
    });
  };
}

// ----- host: token status + weekly batch open -----
function renderAdminLogin() {
  $app.innerHTML = `<div class="hero"><p class="big">開團需要管理碼</p>
    <form id="f" class="row" style="justify-content:center"><input id="code" type="password" placeholder="管理碼" required><button class="primary">確定</button></form></div>`;
  $app.querySelector('#f').onsubmit = e => { e.preventDefault(); store.set('dbd.admin', $app.querySelector('#code').value.trim()); route(); };
}

async function renderHost() {
  setNav('host');
  if (!store.get('dbd.admin')) return renderAdminLogin();
  const tokenInfo = await api('GET', '/_token', undefined, { admin: true });
  const daysLeft = tokenInfo.exp ? Math.floor((tokenInfo.exp - Date.now()) / 86400e3) : null;
  const tokenCard = `
    <h2>dinbendon 群組帳號連線</h2>
    <div class="card">
      <div>${daysLeft == null ? '⚠️ 尚未設定' : daysLeft < 5 ? `⚠️ ${daysLeft} 天後到期` : `✅ 正常（${daysLeft} 天後到期，每天自動續期）`}</div>
      <details ${daysLeft == null ? 'open' : ''}><summary class="muted">更新 token</summary>
        <p class="muted">用群組帳號登入 dinbendon，按 F12 開 Console，輸入 <code>copy(localStorage.getItem('dbd-jwt'))</code>，再貼到下面。</p>
        <div class="row"><input id="tok" class="grow" type="password" placeholder="貼上 token"><button id="savetok">儲存</button></div>
      </details>
    </div>`;
  if (daysLeft == null) {
    $app.innerHTML = tokenCard;
    return bindToken();
  }

  const [shopData, orders] = await Promise.all([
    api('GET', '/shop/available-shops', undefined, { admin: true }), api('GET', '/order/progress').then(p => p.filter(o => o.inProgress)),
  ]);
  const shops = [...(shopData.noCategoryShops || []), ...(shopData.categories || []).flatMap(c => c.shops || [])].filter(s => !s.retired);
  const days = nextWeekDays();
  const tpl = store.get('dbd.tpl') || { shop: shops[0]?.shopHashId, time: '08:00', on: ['一', '二', '三', '四', '五'], suffix: '早餐' };

  $app.innerHTML = tokenCard + `
    <h2>每週結算</h2>
    <div class="card">
      <div class="muted">每週五 10:00 自動把本週每個人的金額發到 Discord（需設定 webhook）。</div>
      <div class="row" style="margin-top:10px"><button id="preview">預覽本週</button><button id="copysettle">複製</button><button id="sendnow">現在發到 Discord</button></div>
      <pre id="settle" hidden></pre>
    </div>
    <h2>開下週的單</h2>
    <div class="card">
      <div class="row"><select id="shop" class="grow">${shops.map(s => `<option value="${esc(s.shopHashId)}" ${s.shopHashId === tpl.shop ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div class="row" style="margin-top:10px">
        <label>名稱後綴 <input id="suffix" value="${esc(tpl.suffix)}" style="width:80px"></label>
        <label>每天截止 <input id="time" type="time" value="${esc(tpl.time)}"></label>
      </div>
      <table style="margin-top:10px"><tbody>${days.map(d => `
        <tr><td><label><input type="checkbox" data-day="${d.date}" data-wd="${d.weekday}" ${tpl.on.includes(d.weekday) ? 'checked' : ''}> ${d.date.slice(5).replace('-', '/')}（${d.weekday}）</label></td>
        <td class="muted" data-label="${d.date}"></td></tr>`).join('')}</tbody></table>
      <label class="row" style="margin-top:10px"><input type="checkbox" id="notify"> 開單時通知群組</label>
      <div class="row" style="margin-top:12px"><span class="grow"></span><button class="primary" id="open">開單</button></div>
      <div id="openlog"></div>
    </div>
    <h2>進行中的訂單</h2>
    ${orders.map(o => `<div class="card row"><span class="grow"><b>${esc(o.originator)}</b> <span class="muted">${esc(o.shopName)} · 截止 ${esc(fmtTime(o.expireDate))} · ${o.size} 份 ${money(o.total)}</span></span>
      <a href="https://www.dinbendon.net/do/order?id=${encodeURIComponent(o.orderHashId)}" target="_blank" rel="noopener">在 dinbendon 管理 ↗</a></div>`).join('') || '<p class="muted">沒有。</p>'}`;
  bindToken();

  const $ = s => $app.querySelector(s);
  const settle = async (method) => {
    const out = $('#settle'); out.hidden = false; out.textContent = '計算中…';
    try { const r = await api(method, '/_settle', undefined, { admin: true }); out.textContent = r.text; if (r.sent) toast('已發到 Discord'); }
    catch (e) { out.textContent = e.message; }
  };
  $('#preview').onclick = () => settle('GET');
  $('#copysettle').onclick = async () => {
    try { const r = await api('GET', '/_settle', undefined, { admin: true }); await navigator.clipboard.writeText(r.text); toast('已複製'); }
    catch (e) { toast(e.message); }
  };
  $('#sendnow').onclick = async () => { if (await ask('<p class="big">現在把本週結算發到 Discord？</p>', '發送')) settle('POST'); };
  const labels = () => {
    for (const cb of $app.querySelectorAll('[data-day]'))
      $app.querySelector(`[data-label="${cb.dataset.day}"]`).textContent = cb.checked ? `週${cb.dataset.wd}${$('#suffix').value}，${$('#time').value} 截止` : '';
  };
  labels();
  $app.addEventListener('input', labels);
  $('#open').onclick = async () => {
    const picked = [...$app.querySelectorAll('[data-day]:checked')].map(cb => ({ date: cb.dataset.day, wd: cb.dataset.wd }));
    const shop = $('#shop').value, shopName = $('#shop').selectedOptions[0]?.text, time = $('#time').value, suffix = $('#suffix').value.trim();
    const notify = $('#notify').checked;
    if (!picked.length || !shop || !time) return toast('請選店家、日期和截止時間');
    const ok = await ask(`<p class="big">在「${esc(shopName)}」開 ${picked.length} 張單？</p>
      <ul>${picked.map(p => `<li>週${p.wd}${esc(suffix)}：${p.date.slice(5)} ${time} 截止</li>`).join('')}</ul>
      <p class="muted">${notify ? '⚠️ 會通知群組' : '不通知群組'}</p>`, `開 ${picked.length} 張`);
    if (!ok) return;
    store.set('dbd.tpl', { shop, time, suffix, on: picked.map(p => p.wd) });
    const log = $('#openlog'); log.innerHTML = '';
    for (const p of picked) {
      const originator = `週${p.wd}${suffix}`;
      try {
        await api('POST', '/order/create', {
          shopHashId: shop, originator, managePassword: null, expireDate: toExpireDate(p.date, time),
          maxQty: null, maxTotalCost: null, announcement: null, notify,
          selectedDepartmentIds: (shopData.departments || []).map(d => d.id),
          allowMisc: false, allowItemComment: true, buyerInfoDefines: Array(8).fill(null), orderLimits: null,
        }, { admin: true });
        log.insertAdjacentHTML('beforeend', `<p>✅ ${esc(originator)}</p>`);
      } catch (e) {
        log.insertAdjacentHTML('beforeend', `<p class="err">❌ ${esc(originator)}：${esc(e.message)}</p>`);
      }
    }
    toast('完成'); setTimeout(route, 1500);
  };
}

function bindToken() {
  const btn = $app.querySelector('#savetok'); if (!btn) return;
  btn.onclick = async () => {
    const token = $app.querySelector('#tok').value.trim().replace(/^"|"$/g, '');
    try { await api('POST', '/_token', { token }, { admin: true }); toast('已更新'); route(); }
    catch (e) { toast(e.message); }
  };
}

// ---------- router ----------
async function route() {
  // Fresh node per view so listeners from the previous view don't pile up.
  const fresh = $app.cloneNode(false); $app.replaceWith(fresh); $app = fresh;
  if (!store.get('dbd.access') || !store.get('dbd.name')) return renderSetup();
  const [, view, id] = location.hash.replace(/^#\/?/, '#/').split('/');
  $app.innerHTML = `<p class="muted">載入中…</p>`;
  try {
    if (view === 'order' && id) await renderOrder(decodeURIComponent(id));
    else if (view === 'host') await renderHost();
    else await renderOrders();
  } catch (e) { showError(e); }
}

window.addEventListener('hashchange', route);
route();

// New-version notice: fingerprint the deployed files; if they change while this tab is open, ask to reload.
async function fingerprint() {
  const texts = await Promise.all(['index.html', 'app.js', 'lib.js'].map(f => fetch(f, { cache: 'no-store' }).then(r => r.text())));
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texts.join('\0')));
  return [...new Uint8Array(buf)].slice(0, 8).join('.');
}
let loadedPrint = null;
async function checkUpdate() {
  try {
    const p = await fingerprint();
    if (loadedPrint === null) loadedPrint = p;
    else if (p !== loadedPrint && !document.querySelector('.update-bar')) {
      const bar = document.createElement('div');
      bar.className = 'update-bar';
      bar.innerHTML = '網頁有新版本 <button class="primary">重新整理</button>';
      bar.querySelector('button').onclick = () => location.reload();
      document.body.append(bar);
    }
  } catch {}
}
checkUpdate();
setInterval(checkUpdate, 3 * 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
