// Pure helpers (no DOM) — covered by test.mjs.

// get-add-item response → flat rows, one per product × variation.
export function flattenMenu(data) {
  const rows = [];
  for (const c of data.shop.categories) {
    for (const p of c.products) {
      for (const v of p.variations) {
        rows.push({
          key: `${p.id}:${v.id}`, productId: p.id, variationId: v.id,
          category: c.defined ? c.name : '其他', categoryName: c.defined ? c.name : null,
          product: p.name, variation: v.name || '', price: v.price,
          image: p.image ? { thumb: p.image.thumbnailUrl || p.image.url, full: p.image.url } : null,
        });
      }
    }
  }
  return rows;
}

// Shop-written category names carry notes: "套餐系列，皆附中杯紅茶…" → title "套餐系列", note "皆附中杯紅茶…".
export function splitCategory(name) {
  const m = name.match(/^(.+?)\s*([，,（(])\s*(.+)$/);
  if (!m) return { title: name, note: '' };
  return { title: m[1], note: '（('.includes(m[2]) ? m[3].replace(/[)）]$/, '') : m[3] };
}

// One category's products → display blocks in menu order: single-price items as card grids, items with
// named variations (吐司/漢堡…, XL冰/L冰…) as price tables. A product joins an earlier table when they share
// a column and the union stays ≤ `max` columns; otherwise it starts its own table.
export function menuBlocks(products, max = 6) {
  const blocks = [];
  for (const p of products) {
    const names = p.variants.map(v => v.variation);
    if (names.length < 2 && !names[0]) {
      if (blocks.at(-1)?.type !== 'grid') blocks.push({ type: 'grid', products: [] });
      blocks.at(-1).products.push(p);
      continue;
    }
    const t = blocks.find(b => b.type === 'table' && names.some(n => b.cols.has(n)) && new Set([...b.cols, ...names]).size <= max);
    if (t) { t.products.push(p); names.forEach(n => t.cols.add(n)); }
    else blocks.push({ type: 'table', products: [p], cols: new Set(names) });
  }
  // Column order from the product with the most variations (the first one may lack 吐司).
  for (const b of blocks) if (b.type === 'table')
    b.cols = [...new Set([...b.products].sort((x, y) => y.variants.length - x.variants.length).flatMap(p => p.variants.map(v => v.variation)))];
  return blocks;
}

// Drink columns like XL冰/XL熱/L冰… → sizes ['XL','L',…] so the table shows one column per size and asks
// 冰 or 熱 after a tap. null unless every column is "<size>冰|熱" and some size comes both ways.
export function sizeTemp(cols) {
  const parts = cols.map(c => c.match(/^(.+?)(冰|熱)$/));
  if (parts.some(m => !m)) return null;
  const sizes = [...new Set(parts.map(m => m[1]))];
  return sizes.length < cols.length ? sizes : null;
}

// Flat rows → [{category, products:[{product, variants:[row]}]}], keeping menu order.
export function groupMenu(rows) {
  const cats = new Map();
  for (const r of rows) {
    if (!cats.has(r.category)) cats.set(r.category, new Map());
    const prods = cats.get(r.category);
    if (!prods.has(r.product)) prods.set(r.product, []);
    prods.get(r.product).push(r);
  }
  return [...cats].map(([category, prods]) => ({
    category,
    products: [...prods].map(([product, variants]) => ({ product, variants })),
  }));
}

// Same payload the dinbendon web form sends to /order/{id}/add-item.
export function buildAddItemBody(data, rows, cart, playedName) {
  const byKey = new Map(rows.map(r => [r.key, r]));
  const addProducts = [];
  for (const [key, c] of cart) {
    const r = byKey.get(key);
    if (!r) throw new Error('菜單已變更，請重新整理');
    if (!(c.qty >= 1 && c.qty <= 99)) throw new Error(`「${r.product}」份數要在 1–99`);
    addProducts.push({
      productId: r.productId, variationId: r.variationId, qty: c.qty, comment: c.note?.trim() || null,
      categoryName: r.categoryName, productName: r.product, variationName: r.variation, price: r.price,
    });
  }
  if (!addProducts.length) throw new Error('還沒選品項');
  if (!playedName?.trim()) throw new Error('請填訂購人名字');
  return { addProducts, playedName: playedName.trim(), buyerInfo: null, addMisc: null, shopRevisionNo: data.shop.revisionNo };
}

// expand-for-buyer items → my lines: items this browser placed (`buyer`) or under my name,
// merged by name + note + price. Unpaid items are cancelable (`ids`, via the Worker's /_cancel).
export function myLines(items, myName = '') {
  const lines = new Map();
  for (const it of items.filter(i => i.buyer || (myName && i.buyerName === myName))) {
    const k = `${it.buyerName}|${it.productFullName}|${it.comment || ''}|${it.price}`;
    if (!lines.has(k)) lines.set(k, { key: k, buyerName: it.buyerName, name: it.productFullName, note: it.comment || '', price: it.calculatedPrice ?? it.price, ids: [], paidIds: [] });
    const l = lines.get(k);
    (it.paid ? l.paidIds : l.ids).push(it.id);
  }
  return [...lines.values()];
}

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

// Dates (YYYY-MM-DD, Taipei) of next week's Mon..Sun relative to `now`.
export function nextWeekDays(now = new Date()) {
  const tpe = new Date(now.getTime() + 8 * 3600e3); // shift so UTC getters read Taipei wall time
  const dow = tpe.getUTCDay() || 7; // Mon=1..Sun=7
  const monday = Date.UTC(tpe.getUTCFullYear(), tpe.getUTCMonth(), tpe.getUTCDate()) + (8 - dow) * 86400e3;
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday + i * 86400e3);
    return { date: d.toISOString().slice(0, 10), weekday: WEEKDAY[d.getUTCDay()] };
  });
}

// "2026-12-01" + "08:00" → "20261201 0800" (format the dinbendon create form accepts)
export const toExpireDate = (date, time) => `${date.replace(/-/g, '')} ${time.replace(':', '')}`;

// The day an order is for. Reopening with no deadline (or closing) rewrites lastExpireDate, so for
// "週X…" orders made by 批次開團 (always next week from creation) fall back to that weekday.
export function orderDate(o) {
  const wd = o.originator?.match(/^週([一二三四五六日])/)?.[1];
  const d = o.lastExpireDate ?? o.expireDate;
  if (!wd || (d != null && WEEKDAY[new Date(d + 8 * 3600e3).getUTCDay()] === wd)) return d ?? o.createDate;
  return Date.parse(`${nextWeekDays(new Date(o.createDate)).find(x => x.weekday === wd).date}T00:00:00+08:00`);
}

export function fmtTime(t) {
  if (t == null) return '不自動截止';
  const tpe = new Date(new Date(t).getTime() + 8 * 3600e3);
  const p = n => String(n).padStart(2, '0');
  return `${tpe.getUTCMonth() + 1}/${tpe.getUTCDate()}（${WEEKDAY[tpe.getUTCDay()]}）${p(tpe.getUTCHours())}:${p(tpe.getUTCMinutes())}`;
}

// ----- 再買一次: per-browser order history -----
const histKey = h => `${h.product}|${h.variation}|${h.note}`;

// Prepend just-ordered items (newest first), dedupe by product+variation+note, keep `max`.
export function addHistory(history, rows, cart, max = 12) {
  const byKey = new Map(rows.map(r => [r.key, r]));
  const fresh = [...cart].map(([k, c]) => byKey.get(k) && { product: byKey.get(k).product, variation: byKey.get(k).variation, note: c.note?.trim() || '' }).filter(Boolean);
  const seen = new Set();
  return [...fresh, ...(history || [])].filter(h => !seen.has(histKey(h)) && seen.add(histKey(h))).slice(0, max);
}

// History entries still on this menu (matched by name, so it survives menu edits), with their row.
export function matchHistory(history, rows) {
  const byName = new Map(rows.map(r => [`${r.product}|${r.variation}`, r]));
  return (history || []).map(h => ({ ...h, row: byName.get(`${h.product}|${h.variation}`) })).filter(h => h.row);
}

// ----- 給早餐店: one order's items merged by product + note, with who ordered -----
// items: expand-for-buyer items. Same product with different notes stays on separate lines.
export function shopOrderLines(items) {
  const lines = new Map();
  let total = 0;
  for (const it of items) {
    const k = `${it.productFullName}|${it.comment || ''}`;
    const l = lines.get(k) || { name: it.productFullName, note: it.comment || '', qty: 0, buyers: new Map() };
    l.qty++; l.buyers.set(it.buyerName, (l.buyers.get(it.buyerName) || 0) + 1);
    lines.set(k, l);
    total += it.calculatedPrice ?? it.price ?? 0;
  }
  return {
    lines: [...lines.values()].map(l => ({ ...l, who: [...l.buyers].map(([n, q]) => (q > 1 ? `${n}×${q}` : n)).join('、') })),
    count: items.length, total,
  };
}

export function shopOrderText(items, title = '') {
  const { lines, count, total } = shopOrderLines(items);
  const body = lines.map((l, i) => `${i + 1}. ${l.name} ×${l.qty}${l.note ? `（${l.note}）` : ''}　${l.who}`);
  return [title, ...body, `共 ${count} 份，$${total}`].filter(Boolean).join('\n');
}
