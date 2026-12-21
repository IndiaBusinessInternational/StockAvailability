/* IBI Inventory Management v3.0 — screens beside the stock list (21 Dec 2026).
   Uses the globals of index.html: items, packLinks, esc, num, gasPost, gasCall, requireCeo, ceoUnlocked, showToast, loadAll.
   Costs, purchases and sales come from getInv, which the backend answers only to the CEO. */
const INV_VER = 'v3.0.1';
let INV = null, INV_ERR = '', INV_BUSY = false, CODES = {}, MET = null, VIEW = 'stock';
const $ = id => document.getElementById(id);
const V = {
  home:   ['ti-layout-dashboard', 'Overview', 0], stock: ['ti-packages', 'Stock', 0], reorder: ['ti-shopping-cart-plus', 'Reorder', 1],
  po:     ['ti-truck-delivery', 'Purchases', 1], count: ['ti-clipboard-check', 'Stock count', 1], moves: ['ti-arrows-exchange', 'Movements', 1],
  batch:  ['ti-calendar-time', 'Best before', 1], insight: ['ti-chart-bar', 'Insights', 1], setup: ['ti-settings', 'Setup', 1]
};
const TYPE = {
  receive: 'Received', return: 'Customer return', issue: 'Issued', damage: 'Damaged', repair: 'Back to good', scrap: 'Thrown away', supplierReturn: 'Back to supplier',
  pack: 'Packed', unpack: 'Unpacked', adjust: 'Corrected', count: 'Stock count', edit: 'Edited', add: 'Item added', delete: 'Item deleted', sync: 'Jewellery register', out: 'Went out', in: 'Came in'
};
const rs = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
const n0 = v => parseFloat(v) || 0;
const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const today0 = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const dayN = iso => iso ? Math.round((Date.parse(iso) - Date.parse(today0())) / 86400000) : null;
const dt = iso => iso ? fmtDate(iso) : '—';
const byId = id => items.find(e => e.id === id);
const qty = e => (+e.packed || 0) + (+e.loose || 0);
const nameOf = id => (byId(id) || {}).product || '(deleted item)';
const supName = id => ((INV && INV.suppliers.find(s => s.id === id)) || {}).name || '';

// ── server ──
async function invCall(p, ms) {
  if (!requireCeo()) return { status: 'error', message: 'The CEO PIN is needed.' };
  const send = () => gasPost({ ...p, token: ceoToken }, ms || 60000);
  let r;
  try { r = await send(); }
  catch (e) {
    // A lost reply: ask again with the same request ID. The server never does the same request twice.
    try { await new Promise(z => setTimeout(z, 2500)); r = await send(); }
    catch (e2) { return { status: 'error', message: 'No answer from the server. Check the internet, then press the button again; it will not be saved twice.' }; }
  }
  if (r && r.code === 'auth') { ceoLock(false); r.message = 'The CEO session ended. Tap the version number and enter the PIN again.'; }
  return r || { status: 'error', message: 'Empty answer from the server.' };
}
async function invLoad(fresh) {
  if (!ceoUnlocked || INV_BUSY) return;
  INV_BUSY = true; INV_ERR = '';
  if (!INV) drawView();
  const r = await invCall({ action: 'getInv', fresh: fresh ? 1 : '' }, 90000);
  INV_BUSY = false;
  if (r.status === 'ok') { INV = r; INV.meta = {}; r.items.forEach(m => INV.meta[m.id] = m); CODES = {}; r.items.forEach(m => CODES[m.id] = [m.code, m.barcode, m.location]); MET = null; }
  else if (INV) showToast(r.message, 'error');
  else INV_ERR = /Unknown action/.test(r.message) ? 'The backend is still the old version. Update the Apps Script to ' + INV_VER + '.' : r.message;
  invPaint();
}
async function loadCodes() {
  try { const r = await gasCall({ action: 'getCodes' }, 1); if (r.status === 'ok') { CODES = {}; r.items.forEach(x => CODES[x[0]] = x.slice(1)); render(); } } catch (e) {}
}
/** Stock list again without blanking the screen. */
async function quietStock() {
  try { const d = await gasCall({ action: 'getAll' }, 1, 30000); if (d.status === 'ok') { items = d.items || []; MET = null; buildCategoryLists(); render(); } } catch (e) {}
}
async function afterSave(r) { showToast(r.message || 'Saved'); await Promise.all([quietStock(), invLoad()]); }

// ── the numbers ──
const Z = p => { // normal quantile (service level → safety factor), Acklam's central formula is enough for 50–99.9 %
  const q = p / 100, t = Math.sqrt(-2 * Math.log(1 - q));
  return Math.max(0, t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t));
};
function metrics() {
  if (MET) return MET;
  if (!INV) return null;
  const S = INV.settings, z = Z(S.service), links = packLinks(items), onOrder = {};
  INV.pos.forEach(o => { if (o.status === 'ordered' || o.status === 'part') o.lines.forEach(l => { onOrder[l.id] = (onOrder[l.id] || 0) + Math.max(0, l.qty - n0(l.got)); }); });
  const span = INV.sales.since ? Math.min(90, Math.max(1, -dayN(INV.sales.since) + 1)) : 0;
  const list = items.filter(e => !links[e.id] && !INV.kits[e.id]).map(e => {
    const m = INV.meta[e.id] || {}, s = INV.sales.by[e.id] || { s7: 0, s30: 0, s90: 0, r90: 0, last: '', w: [] }, sup = INV.suppliers.find(x => x.id === m.supplier);
    const keep = s.s90 ? Math.max(0, s.s90 - s.r90) / s.s90 : 1, net = s.s90 * keep;
    const rate = span ? 0.6 * (s.s30 * keep / Math.min(30, span)) + 0.4 * (net / span) : 0;
    const wk = (s.w || []).slice(0, Math.max(1, Math.floor(span / 7))), mean = wk.reduce((a, b) => a + b, 0) / (wk.length || 1);
    const sd = Math.sqrt(wk.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (wk.length || 1));
    const lead = m.lead !== '' && m.lead != null ? n0(m.lead) : (sup && sup.lead !== '' ? n0(sup.lead) : S.lead);
    const safety = m.safety !== '' && m.safety != null ? n0(m.safety) : (rate > 0 ? Math.ceil(z * (sd / Math.sqrt(7)) * Math.sqrt(Math.max(1, lead))) : 0);
    const hand = m.rop !== '' && m.rop != null, rop = hand ? n0(m.rop) : (rate > 0 ? Math.ceil(rate * lead + safety) : 0);
    const have = qty(e), due = onOrder[e.id] || 0, pos = have + due, skip = !!m.noReorder || !!m.managed;
    const need = !skip && (rate > 0 || hand) && pos <= rop;
    let sug = need ? Math.max(1, Math.ceil(rate * (lead + S.cover) + safety - pos), hand ? rop - pos + 1 : 0) : 0;
    const mult = n0(m.multiple); if (sug && mult > 1) sug = Math.ceil(sug / mult) * mult;
    const cost = n0(m.cost);
    return { e, m, s, net, rate, sd, mean, lead, safety, rop, hand, have, due, skip, need, sug, cost, value: have * cost, days: rate > 0 ? have / rate : null, use: net * cost,
      cv: mean > 0 ? sd / mean : null, idle: s.last ? -dayN(s.last) : null };
  });
  // ABC: share of the money that moved; items with sales but no cost yet are ranked by units on the typical cost
  const costs = list.filter(x => x.cost > 0).map(x => x.cost).sort((a, b) => a - b), mid = costs[Math.floor(costs.length / 2)] || 1;
  const rank = list.filter(x => x.net > 0).map(x => ({ x, u: x.net * (x.cost || mid) })).sort((a, b) => b.u - a.u), tot = rank.reduce((a, r) => a + r.u, 0);
  let run = 0; list.forEach(x => { x.abc = 'N'; x.xyz = ''; });
  rank.forEach(r => { r.x.abc = run < 0.8 * tot ? 'A' : (run < 0.95 * tot ? 'B' : 'C'); run += r.u; r.x.xyz = r.x.cv <= 0.5 ? 'X' : (r.x.cv <= 1 ? 'Y' : 'Z'); });
  // batches: the oldest best-before is assumed to go out first
  const left = {}; const g = {};
  INV.batches.forEach(b => (g[b.item] = g[b.item] || []).push(b));
  Object.keys(g).forEach(id => { const e = byId(id); let h = e ? qty(e) : 0; g[id].sort((a, b) => (b.expiry || '9999').localeCompare(a.expiry || '9999')).forEach(b => { const t = Math.min(h, n0(b.qty)); left[b.id] = t; h -= t; }); });
  MET = { list, by: Object.fromEntries(list.map(x => [x.e.id, x])), span, left, value: list.reduce((a, x) => a + x.value, 0), costed: list.filter(x => x.cost > 0).length };
  return MET;
}
const needs = () => metrics().list.filter(x => x.need).sort((a, b) => (a.days == null ? 1e9 : a.days) - (b.days == null ? 1e9 : b.days));
const batchState = b => { const n = dayN(b.expiry), l = metrics().left[b.id] || 0; return !l ? ['Sold out', ''] : n == null ? ['No date', ''] : n < 0 ? ['Expired', 'bad'] : n <= INV.settings.expirySoon ? [n + ' days left', 'warn'] : [n + ' days left', 'ok']; };
const liveBad = () => INV.batches.filter(b => ['bad', 'warn'].includes(batchState(b)[1]));

// ── tabs ──
function buildTabs() {
  $('invTabs').innerHTML = Object.keys(V).map(k => `<button class="inv-tab" role="tab" id="tab-${k}" aria-controls="v-${k}" onclick="go('${k}')"><i class="ti ${V[k][0]}"></i>${V[k][1]}<span class="n" hidden></span>${V[k][2] ? '<i class="ti ti-lock" title="CEO only"></i>' : ''}</button>`).join('');
}
function go(v, quiet) {
  if (!V[v]) v = 'stock';
  const same = v === VIEW; VIEW = v; document.body.dataset.v = v;
  Object.keys(V).forEach(k => { const s = $('v-' + k); if (s) s.hidden = k !== v; $('tab-' + k).setAttribute('aria-selected', k === v); });
  if (!quiet && !same) { history.pushState({ v }, '', '#' + v); window.scrollTo(0, 0); }
  const t = $('tab-' + v); if (t.scrollIntoView) { const box = $('invTabs'); box.scrollLeft = t.offsetLeft - box.clientWidth / 2 + t.offsetWidth / 2; }
  drawView();
}
function badge(k, n) { const b = $('tab-' + k).querySelector('.n'); b.hidden = !n; b.textContent = n; }
function invPaint() {
  if (INV && ceoUnlocked) { badge('reorder', needs().length); badge('batch', liveBad().length); badge('po', INV.pos.filter(o => o.status === 'ordered' && o.expected && dayN(o.expected) < 0).length); badge('count', INV.counts.filter(c => c.status === 'open').length); }
  else ['reorder', 'batch', 'po', 'count'].forEach(k => badge(k, 0));
  drawView();
}
function drawView() {
  if (VIEW === 'stock') { render(); return; }
  if (VIEW === 'home') { drawHome(); return; }
  const box = $('v-' + VIEW);
  if (!ceoUnlocked) { box.innerHTML = lockBox(); return; }
  if (!INV || !items.length) { box.innerHTML = INV_ERR ? errBox() : waitBox(); if (!INV && !INV_BUSY && !INV_ERR) invLoad(); return; }
  ({ reorder: drawReorder, po: drawPO, count: drawCount, moves: drawMoves, batch: drawBatch, insight: drawInsight, setup: drawSetup })[VIEW](box);
  if (typeof tblHeadSyncSoon === 'function') tblHeadSyncSoon();
}
const lockBox = () => `<div class="inv-empty"><i class="ti ti-lock"></i>Costs, purchases and sales are shown to the CEO only.<br><button class="btn pri" onclick="ceoUnlock()">Enter CEO PIN</button></div>`;
const waitBox = () => `<div class="loading-state"><div class="spinner" style="display:block;margin:0 auto 10px"></div>Loading inventory…</div>`;
const errBox = () => `<div class="inv-empty"><i class="ti ti-alert-triangle"></i>${esc(INV_ERR)}<br><button class="btn" onclick="INV_ERR='';invLoad()">Try again</button></div>`;
const empty = (icon, t, btn) => `<div class="inv-empty"><i class="ti ${icon}"></i>${t}${btn ? '<br>' + btn : ''}</div>`;
const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const prodCell = (e, sub) => `<td class="wide"><button class="lnk" onclick="openItem('${e.id}')"><b>${esc(e.product)}</b></button>${sub ? `<div class="sub">${sub}</div>` : ''}</td>`;
const dataTbl = (heads, rows, cls) => `<div class="tbl-scroll"><table class="itbl cards ${cls || ''}"><thead><tr>${heads.map(h => `<th${/^#/.test(h) ? ' class="num"' : ''}>${h.replace(/^#/, '')}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
/** Long lists: show the first part, more on a tap. */
const SHOW = {};
function capped(key, list, fn, step) { const n = SHOW[key] || step || 100; return { rows: list.slice(0, n).map(fn).join(''), more: list.length > n ? `<div class="more-row"><button class="btn" onclick="SHOW['${key}']=${n + (step || 100)};drawView()">Show more (${list.length - n} left)</button></div>` : '' }; }

// ── overview ──
function drawHome() {
  const box = $('invHome');
  if (!ceoUnlocked) { box.innerHTML = `<div class="inv-card">${lockBox()}</div>`; return; }
  if (!INV || !items.length) { box.innerHTML = `<div class="inv-card">${INV_ERR ? errBox() : waitBox()}</div>`; if (!INV && !INV_BUSY && !INV_ERR) invLoad(); return; }
  const M = metrics(), nd = needs(), out = M.list.filter(x => x.have <= 0 && x.s.s90 > 0 && !x.skip), openPO = INV.pos.filter(o => ['ordered', 'part'].includes(o.status));
  const poVal = openPO.reduce((a, o) => a + o.lines.reduce((b, l) => b + Math.max(0, l.qty - n0(l.got)) * n0(l.cost), 0), 0);
  const use = M.list.reduce((a, x) => a + x.use, 0), turn = M.value > 0 && M.span ? use * 365 / M.span / M.value : null, bad = liveBad();
  const noCost = M.list.filter(x => x.have > 0 && !x.cost).length, top = M.list.filter(x => x.s.s30 > 0).sort((a, b) => b.s.s30 - a.s.s30).slice(0, 8), mx = top.length ? top[0].s.s30 : 1;
  const k = (c, v, l, s, act) => `<button class="kpi" style="--k:${c}" onclick="${act}"><span>${l}</span><b>${v}</b><small>${s}</small></button>`;
  box.innerHTML = `<div class="inv-bar"><h2>Overview</h2><button class="btn" onclick="loadAll()"><i class="ti ti-refresh"></i> Refresh</button></div><div class="kpis" style="margin-top:8px">
    ${k('var(--success-text)', rs(M.value), 'Stock value at cost', noCost ? `${pl(noCost, 'item')} in stock have no cost yet` : 'every item in stock has a cost', noCost ? "SETF='nocost';go('setup')" : "go('insight')")}
    ${k('var(--amber)', num(nd.length), 'Need ordering now', 'at or below their reorder point', "go('reorder')")}
    ${k('var(--danger-text)', num(out.length), 'Sold in 90 days, now 0', 'sales can be lost here', "REOF='out';go('reorder')")}
    ${k('var(--cyan)', rs(poVal), 'On order', pl(openPO.length, 'open purchase order'), "go('po')")}
    ${k(bad.length ? 'var(--danger-text)' : 'var(--cyan)', num(bad.length), 'Best before: act now', `expired or within ${INV.settings.expirySoon} days`, "go('batch')")}
    ${k('var(--cyan)', turn == null ? '—' : turn.toFixed(1) + '×', 'Stock turnover a year', 'items that have a cost', "go('insight')")}
  </div>
  <div class="inv-grid two">
    <div class="inv-card"><h3>Order these first <button class="btn sm" onclick="go('reorder')">All ${nd.length}</button></h3><div class="pad">${nd.length ? nd.slice(0, 6).map(x => `<div style="display:flex;gap:10px;padding:7px 0;border-top:1px solid var(--border);font-size:14px"><button class="lnk" style="flex:1;min-width:0" onclick="openItem('${x.e.id}')">${esc(x.e.product)}</button><span style="white-space:nowrap">${x.have <= 0 ? '<span class="tag bad">0 left</span>' : `<span class="tag warn">${num(x.have)} left${x.days != null ? ', ' + Math.floor(x.days) + ' days' : ''}</span>`}</span></div>`).join('') : '<p class="sub">Nothing needs ordering right now.</p>'}</div></div>
    <div class="inv-card"><h3>Sold most in 30 days</h3><div class="pad bars">${top.length ? top.map(x => `<div class="r"><button class="lnk nm" onclick="openItem('${x.e.id}')">${esc(x.e.product)}</button><b>${num(x.s.s30)}</b><i style="width:${x.s.s30 / mx * 100}%"></i></div>`).join('') : '<p class="sub">No sales found in the last 30 days.</p>'}</div></div>
    <div class="inv-card"><h3>Stock value, day by day</h3><div class="pad trend">${trend(INV.daily)}</div></div>
    <div class="inv-card"><h3>Orders where stock was not fully taken off</h3><div class="pad">${INV.sales.problems.length ? INV.sales.problems.slice(0, 6).map(p => `<div style="padding:7px 0;border-top:1px solid var(--border);font-size:14px"><b>${esc(p.serial || 'Notice')}</b> · ${esc(p.platform)} · ${dt(p.date)}<div style="color:var(--text2)">${esc(p.note)}</div></div>`).join('') + '<p style="font-size:13px;color:var(--text2);margin-top:8px">Last 14 days. A count corrected later by hand still shows here.</p>' : '<p style="font-size:14px">None in the last 14 days.</p>'}</div></div>
  </div>`;
}
function trend(d) {
  d = (d || []).filter(x => n0(x.value) > 0);
  if (d.length < 2) return '<p style="font-size:14px;color:var(--text2)">The line starts from the second day. One point is saved on each day you open this app in CEO mode.</p>';
  const v = d.map(x => n0(x.value)), lo = Math.min(...v), hi = Math.max(...v), W = 560, H = 150, r = hi - lo || 1;
  const pt = v.map((y, i) => [8 + i * (W - 16) / (v.length - 1), 22 + (1 - (y - lo) / r) * (H - 52)]);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Stock value from ${rs(v[0])} to ${rs(v[v.length - 1])}"><polyline fill="none" stroke="var(--cyan)" stroke-width="2.5" stroke-linejoin="round" points="${pt.map(p => p.map(z => z.toFixed(1)).join()).join(' ')}"/>${pt.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${v.length > 40 ? 0 : 3}" fill="var(--cyan)"/><rect x="${(p[0] - (W / v.length) / 2).toFixed(1)}" y="0" width="${(W / v.length).toFixed(1)}" height="${H}" fill="transparent"><title>${dt(d[i].date)}: ${rs(v[i])}, ${num(d[i].units)} units</title></rect>`).join('')}
    <text x="8" y="${H - 6}" font-size="13" fill="var(--text2)">${dt(d[0].date)} · ${rs(v[0])}</text><text x="${W - 8}" y="${H - 6}" text-anchor="end" font-size="13" fill="var(--text)">${dt(d[d.length - 1].date)} · ${rs(v[v.length - 1])}</text></svg>`;
}

// ── reorder ──
let REOF = 'need', REOQ = '', PICK = {};
function reoList() {
  const q = REOQ.toLowerCase(), f = { need: x => x.need, out: x => x.have <= 0 && x.s.s90 > 0 && !x.skip, moving: x => x.rate > 0, low: x => x.have <= 5 && !x.rate && !x.skip, all: () => true }[REOF];
  return metrics().list.filter(x => f(x) && (!q || (x.e.product + ' ' + (x.m.code || '') + ' ' + supName(x.m.supplier)).toLowerCase().includes(q))).sort((a, b) => (b.need - a.need) || (a.days == null ? 1e9 : a.days) - (b.days == null ? 1e9 : b.days));
}
function drawReorder(box) {
  const L = reoList(), S = INV.settings, M = metrics(), c = capped('reo', L, x => `<tr>
    <td data-l="Order"><input type="checkbox" aria-label="Choose" ${PICK[x.e.id] ? 'checked' : ''} onchange="PICK['${x.e.id}']=this.checked;pickBar()" ${x.m.managed ? 'disabled' : ''}></td>
    ${prodCell(x.e, [x.m.code, supName(x.m.supplier) || 'no supplier set', x.m.managed ? 'counted in ' + esc(x.m.managed) : '', x.m.noReorder ? 'do not reorder' : ''].filter(Boolean).map(t => esc(t)).join(' · '))}
    <td class="num" data-l="In stock">${num(x.have)}</td><td class="num" data-l="On order">${x.due ? num(x.due) : '—'}</td>
    <td class="num" data-l="Sold 30 days">${num(x.s.s30)}</td><td class="num" data-l="Sold 90 days">${num(x.s.s90)}</td>
    <td class="num" data-l="Days left">${x.days == null ? '—' : `<span class="${x.days < x.lead ? 'down' : ''}">${x.days > 999 ? '999+' : Math.floor(x.days)}</span>`}</td>
    <td class="num" data-l="Reorder at">${x.rop ? num(x.rop) : '—'}${x.hand ? '<div class="sub">by hand</div>' : ''}</td>
    <td class="num" data-l="Suggested"><b>${x.sug ? num(x.sug) : '—'}</b></td>
    <td class="num" data-l="Cost">${x.sug && x.cost ? rs(x.sug * x.cost) : '—'}</td></tr>`);
  const keep = focusKeep('reoQ');
  box.innerHTML = `<div class="inv-bar"><h2>Reorder</h2>
    <select aria-label="Show" onchange="REOF=this.value;drawView()">${[['need', 'Needs ordering'], ['out', 'Sold before, now 0'], ['moving', 'Everything that sells'], ['low', '5 or less, no sales'], ['all', 'All items']].map(o => `<option value="${o[0]}" ${REOF === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>
    <input type="search" id="reoQ" placeholder="Search product, code or supplier" autocomplete="off" value="${esc(REOQ)}" oninput="REOQ=this.value;drawView()">
    <button class="btn" onclick="pickAll()">Choose all shown</button><button class="btn pri" id="pickGo" onclick="poFromPicks()"></button><button class="btn" onclick="reoCSV()"><i class="ti ti-download"></i> CSV</button></div>
    <p class="inv-note">Reorder point = daily sales × lead time + safety stock (${S.service}% service level). The suggestion covers lead time plus ${S.cover} days. Daily sales use the last 30 and 90 days of packed orders, less returns${M.span < 90 ? ` (${M.span} days of data so far)` : ''}. <button class="lnk" style="color:var(--cyan)" onclick="go('setup')">Change these settings</button></p>
    ${L.length ? dataTbl(['', 'Product', '#In stock', '#On order', '#Sold 30 days', '#Sold 90 days', '#Days left', '#Reorder at', '#Suggested', '#Cost'], c.rows) + c.more : empty('ti-circle-check', REOF === 'need' ? 'Nothing needs ordering right now.' : 'No items match.')}`;
  keep(); pickBar();
}
function focusKeep(id) { const a = document.activeElement, on = a && a.id === id, s = on ? a.selectionStart : 0; return () => { if (on) { const b = $(id); if (b) { b.focus(); try { b.setSelectionRange(s, s); } catch (e) {} } } }; }
const picks = () => Object.keys(PICK).filter(k => PICK[k] && byId(k));
function pickBar() { const b = $('pickGo'), n = picks().length; if (b) { b.disabled = !n; b.innerHTML = `<i class="ti ti-file-plus"></i> Purchase order (${n})`; } }
function pickAll() { const L = reoList().filter(x => !x.m.managed).slice(0, 150), on = L.some(x => !PICK[x.e.id]); L.forEach(x => PICK[x.e.id] = on); drawView(); }
function poFromPicks() {
  const M = metrics(), L = picks().map(id => M.by[id]).filter(Boolean), sup = [...new Set(L.map(x => x.m.supplier || ''))];
  if (sup.length > 1) showToast('These items have different suppliers. Choose the supplier for this order.', 'error');
  editPO(null, L.map(x => ({ id: x.e.id, qty: x.sug || Math.max(1, Math.ceil(x.rate * INV.settings.cover)), cost: x.cost || '' })), sup.length === 1 ? sup[0] : '');
}
function reoCSV() { csv('ibi_reorder.csv', [['Item code', 'Product', 'Supplier', 'In stock', 'On order', 'Sold 30 days', 'Sold 90 days', 'Days left', 'Lead time', 'Safety stock', 'Reorder at', 'Suggested', 'Unit cost']].concat(reoList().map(x => [x.m.code, x.e.product, supName(x.m.supplier), x.have, x.due, x.s.s30, x.s.s90, x.days == null ? '' : Math.floor(x.days), x.lead, x.safety, x.rop, x.sug, x.cost || '']))); }

// ── purchases ──
let POF = 'open';
const POS = { draft: ['Draft', ''], ordered: ['Ordered', 'info'], part: ['Partly received', 'warn'], received: ['Received', 'ok'], cancelled: ['Cancelled', 'bad'] };
const poTotal = o => o.lines.reduce((a, l) => a + l.qty * n0(l.cost), 0);
function drawPO(box) {
  const L = INV.pos.filter(o => POF === 'all' || ['draft', 'ordered', 'part'].includes(o.status)).slice().reverse(), c = capped('po', L, o => {
    const late = ['ordered', 'part'].includes(o.status) && o.expected && dayN(o.expected) < 0, got = o.lines.reduce((a, l) => a + n0(l.got), 0), all = o.lines.reduce((a, l) => a + l.qty, 0);
    return `<tr><td class="wide"><button class="lnk" onclick="viewPO('${o.id}')"><b>${o.id}</b></button><div class="sub">${esc(supName(o.supplier) || 'No supplier yet')}</div></td><td data-l="Date">${dt(o.date)}</td><td data-l="Expected">${dt(o.expected)}${late ? ' <span class="tag bad">late</span>' : ''}</td>
    <td data-l="Status"><span class="tag ${POS[o.status][1]}">${POS[o.status][0]}</span></td><td class="num" data-l="Items">${o.lines.length}</td><td class="num" data-l="Received">${num(got)} of ${num(all)}</td><td class="num" data-l="Value">${rs(poTotal(o))}</td>
    <td class="wide">${['ordered', 'part'].includes(o.status) ? `<button class="btn sm pri" onclick="receivePO('${o.id}')">Receive goods</button>` : `<button class="btn sm" onclick="viewPO('${o.id}')">Open</button>`}</td></tr>`;
  });
  box.innerHTML = `<div class="inv-bar"><h2>Purchases</h2><select aria-label="Show" onchange="POF=this.value;drawView()"><option value="open" ${POF === 'open' ? 'selected' : ''}>Open orders</option><option value="all" ${POF === 'all' ? 'selected' : ''}>All orders</option></select>
    <button class="btn pri" onclick="editPO()"><i class="ti ti-plus"></i> New purchase order</button><button class="btn" onclick="editSupplier()">Add supplier</button></div>
    <p class="inv-note">Receiving goods adds them to stock and updates the average cost. Nothing is written to IBI Finance Tracker.</p>
    ${L.length ? dataTbl(['Order', 'Date', 'Expected', 'Status', '#Items', '#Received', '#Value', ''], c.rows) + c.more : empty('ti-truck-delivery', 'No open purchase orders.', '<button class="btn" onclick="go(\'reorder\')">See what needs ordering</button>')}`;
}
let ED = null;   // the order being edited
function editPO(id, lines, sup) {
  const o = id ? INV.pos.find(x => x.id === id) : null;
  ED = { id: id || '', supplier: o ? o.supplier : (sup || ''), expected: o ? o.expected : '', notes: o ? o.notes : '', lines: o ? o.lines.map(l => ({ ...l })) : (lines || []), op: uid() };
  dlg({ title: id ? 'Edit ' + id : 'New purchase order', wide: true, body: '<div id="poEd"></div>', dirty: () => ED.touched,
    foot: `<button class="btn" onclick="shut()">Cancel</button><button class="btn" onclick="savePO('draft',this)">Save draft</button><button class="btn pri" onclick="savePO('ordered',this)">Mark as ordered</button>` });
  if (lines) ED.touched = true;
  drawEd();
}
function poHead() { if ($('poSup')) { ED.supplier = $('poSup').value; ED.expected = $('poExp').value; ED.notes = $('poNote').value; } }
function drawEd() {
  $('poEd').innerHTML = `<div class="fg"><div><label for="poSup">Supplier</label><select id="poSup" onchange="ED.touched=1;if(this.value==='+'){this.value='';editSupplier(null,s=>{ED.supplier=s;drawEd()})}else poHead()"><option value="">Choose…</option>${INV.suppliers.map(s => `<option value="${s.id}" ${s.id === ED.supplier ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="+">+ Add a new supplier</option></select></div>
    <div><label for="poExp">Expected on</label><input type="date" id="poExp" value="${ED.expected}" onchange="ED.touched=1;poHead()"></div><div class="full"><label for="poAdd">Add a product</label>${picker('poAdd', 'poAddLine')}</div></div>
    ${ED.lines.length ? dataTbl(['Product', '#Qty', '#Unit cost ₹', '#Total', ''], ED.lines.map((l, i) => `<tr><td class="wide"><b>${esc(nameOf(l.id))}</b><div class="sub">${num(qty(byId(l.id) || {}))} in stock</div></td>
      <td class="num" data-l="Qty"><input type="number" min="1" step="1" inputmode="numeric" aria-label="Quantity" value="${l.qty}" oninput="ED.touched=1;ED.lines[${i}].qty=parseInt(this.value,10)||0;edSum()"></td><td class="num" data-l="Unit cost ₹"><input type="number" min="0" step="0.01" inputmode="decimal" aria-label="Unit cost" value="${l.cost || ''}" oninput="ED.touched=1;ED.lines[${i}].cost=this.value;edSum()"></td>
      <td class="num" data-l="Total" id="edT${i}"></td><td><button class="btn sm red" onclick="ED.touched=1;poHead();ED.lines.splice(${i},1);drawEd()">Remove</button></td></tr>`).join('')) : empty('ti-package', 'Add the products you are buying.')}
    <p style="text-align:right;font-size:17px;font-weight:700;margin:12px 0" id="edSum"></p><div class="fg"><div class="full"><label for="poNote">Notes for the supplier</label><textarea id="poNote" onchange="ED.touched=1;poHead()">${esc(ED.notes)}</textarea></div></div>`;
  edSum();
}
function edSum() { let t = 0; ED.lines.forEach((l, i) => { const v = l.qty * n0(l.cost); t += v; const c = $('edT' + i); if (c) c.textContent = v ? rs(v) : '—'; }); $('edSum').textContent = ED.lines.length ? 'Total ' + rs(t) + ' (without GST)' : ''; }
function poAddLine(id) {
  const why = blocked(id); if (why) return dlgErr(why);
  if (ED.lines.some(l => l.id === id)) return dlgErr('That product is already on the order.');
  poHead(); const x = metrics().by[id] || {}; ED.touched = true; ED.lines.push({ id, qty: x.sug || 1, cost: x.cost || '' }); dlgErr(''); drawEd(); $('poAdd').focus();
}
async function savePO(status, btn) {
  poHead(); if (!ED.lines.length) return dlgErr('Add at least one product.');
  if (status === 'ordered' && !ED.supplier) return dlgErr('Choose the supplier first.');
  const r = await work(btn, { action: 'savePO', id: ED.id, supplier: ED.supplier, expected: ED.expected, notes: ED.notes, status, op: ED.op, lines: JSON.stringify(ED.lines) });
  if (r) { PICK = {}; shut(true); afterSave(r); setTimeout(() => go('po'), 120); }
}
function viewPO(id) {
  const L = INV.pos.slice().reverse(), i = L.findIndex(o => o.id === id), o = L[i]; if (!o) return;
  const open = ['ordered', 'part'].includes(o.status), s = INV.suppliers.find(x => x.id === o.supplier) || {};
  dlg({ title: o.id, wide: true, nav: { i, n: L.length, go: k => viewPO(L[k].id) }, body: `<div class="dl"><div><span>Supplier</span><b>${esc(s.name || 'Not chosen')}</b></div><div><span>Phone</span><b>${esc(s.phone || '—')}</b></div><div><span>Ordered</span><b>${dt(o.date)}</b></div><div><span>Expected</span><b>${dt(o.expected)}</b></div><div><span>Status</span><b><span class="tag ${POS[o.status][1]}">${POS[o.status][0]}</span></b></div><div><span>Total, without GST</span><b>${rs(poTotal(o))}</b></div></div>
    ${dataTbl(['Product', '#Ordered', '#Received', '#Unit cost', '#Total'], o.lines.map(l => `<tr><td class="wide"><b>${esc(nameOf(l.id))}</b></td><td class="num" data-l="Ordered">${num(l.qty)}</td><td class="num" data-l="Received">${num(l.got)}</td><td class="num" data-l="Unit cost">${l.cost ? '₹' + n0(l.cost).toLocaleString('en-IN') : '—'}</td><td class="num" data-l="Total">${rs(l.qty * n0(l.cost))}</td></tr>`).join(''))}${o.notes ? `<p style="margin-top:12px;font-size:15px">${esc(o.notes)}</p>` : ''}`,
    foot: `${['draft', 'ordered', 'part'].includes(o.status) ? `<button class="btn red" onclick="closePO('${o.id}',this)">${o.status === 'part' ? 'Close, rest not coming' : 'Cancel order'}</button>` : ''}<button class="btn" onclick="printPO('${o.id}')"><i class="ti ti-printer"></i> Print</button><button class="btn" onclick="copyPO('${o.id}')"><i class="ti ti-copy"></i> Copy text</button>${['draft', 'ordered'].includes(o.status) ? `<button class="btn" onclick="editPO('${o.id}')">Edit</button>` : ''}${open ? `<button class="btn pri" onclick="receivePO('${o.id}')">Receive goods</button>` : ''}${o.status === 'draft' ? `<button class="btn pri" onclick="orderPO('${o.id}',this)">Mark as ordered</button>` : ''}` });
}
async function orderPO(id, b) { const r = await work(b, { action: 'setPOStatus', id, status: 'ordered' }); if (r) { shut(true); afterSave(r); } }
async function closePO(id, b) { if (!confirm('Close ' + id + '? Stock already received stays in stock.')) return; const r = await work(b, { action: 'setPOStatus', id, status: 'cancelled' }); if (r) { shut(true); afterSave(r); } }
const poText = o => `Purchase order ${o.id}\nDate: ${dt(o.date)}${o.expected ? '\nNeeded by: ' + dt(o.expected) : ''}\n\n${o.lines.map((l, i) => `${i + 1}. ${nameOf(l.id)}: ${l.qty} nos${n0(l.cost) ? ' at Rs ' + l.cost : ''}`).join('\n')}\n\nTotal without GST: Rs ${Math.round(poTotal(o)).toLocaleString('en-IN')}${o.notes ? '\n' + o.notes : ''}\n\nIndia Business International`;
function copyPO(id) { const t = poText(INV.pos.find(o => o.id === id)); navigator.clipboard.writeText(t).then(() => showToast('Copied. Paste it into WhatsApp or email.'), () => showToast('Could not copy on this device', 'error')); }
function printPO(id) {
  const o = INV.pos.find(x => x.id === id), s = INV.suppliers.find(x => x.id === o.supplier) || {};
  printDoc(o.id, `<h1>Purchase order ${o.id}</h1><p><b>India Business International</b></p><table class="k"><tr><td>Supplier</td><td><b>${esc(s.name || '')}</b><br>${esc(s.place || '')} ${s.gstin ? '<br>GSTIN ' + esc(s.gstin) : ''}</td><td>Date</td><td>${dt(o.date)}</td></tr><tr><td>Phone</td><td>${esc(s.phone || '')}</td><td>Needed by</td><td>${dt(o.expected)}</td></tr></table>
  <table><tr><th>No.</th><th>Item</th><th class="r">Qty</th><th class="r">Rate ₹</th><th class="r">Amount ₹</th></tr>${o.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(nameOf(l.id))}</td><td class="r">${l.qty}</td><td class="r">${l.cost || ''}</td><td class="r">${n0(l.cost) ? Math.round(l.qty * l.cost).toLocaleString('en-IN') : ''}</td></tr>`).join('')}<tr><td></td><td><b>Total without GST</b></td><td></td><td></td><td class="r"><b>${Math.round(poTotal(o)).toLocaleString('en-IN')}</b></td></tr></table><p>${esc(o.notes)}</p>`);
}
let RC = null;
function receivePO(id) {
  const o = INV.pos.find(x => x.id === id); RC = { id, op: uid(), lines: o.lines.filter(l => l.qty > n0(l.got)) };
  dlg({ title: 'Receive goods: ' + id, wide: true, body: `<p style="font-size:15px;margin-bottom:12px;color:var(--text2)">Enter what really came. Leave 0 for anything that did not.</p>${dataTbl(['Product', '#Still to come', '#Came in', 'Put in', '#Unit cost ₹', 'Batch no', 'Best before'], RC.lines.map((l, i) => `<tr><td class="wide"><b>${esc(nameOf(l.id))}</b></td><td class="num" data-l="Still to come">${num(l.qty - n0(l.got))}</td>
    <td class="num" data-l="Came in"><input type="number" id="rq${i}" min="0" step="1" inputmode="numeric" value="${l.qty - n0(l.got)}"></td><td data-l="Put in"><select id="rt${i}"><option value="loose">Loose</option><option value="packed">Packed</option></select></td><td class="num" data-l="Unit cost ₹"><input type="number" id="rc${i}" min="0" step="0.01" inputmode="decimal" value="${l.cost || ''}"></td>
    <td data-l="Batch no"><input type="text" id="rb${i}" autocomplete="off"></td><td data-l="Best before"><input type="date" id="re${i}"></td></tr>`).join(''))}`, foot: `<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" onclick="saveReceive(this)">Add to stock</button>` });
}
async function saveReceive(btn) {
  const L = RC.lines.map((l, i) => ({ id: l.id, qty: $('rq' + i).value, to: $('rt' + i).value, cost: $('rc' + i).value, batch: $('rb' + i).value.trim(), expiry: $('re' + i).value }));
  if (L.some(l => !/^\d*$/.test(l.qty))) return dlgErr('Quantities must be whole numbers.');
  const r = await work(btn, { action: 'receivePO', id: RC.id, op: RC.op, lines: JSON.stringify(L.filter(l => +l.qty > 0)) }, 180000);
  if (r) { shut(true); afterSave(r); }
}

// ── stock count ──
let CN = null;
function drawCount(box) {
  const L = INV.counts.slice().reverse(), M = metrics(), real = M.list.filter(x => !x.m.managed), old = real.filter(x => !INV.lastCount[x.e.id] || Date.now() - INV.lastCount[x.e.id] > 30 * 864e5);
  box.innerHTML = `<div class="inv-bar"><h2>Stock count</h2><button class="btn pri" onclick="newCount()"><i class="ti ti-plus"></i> New count</button></div>
    <p class="inv-note">${num(real.length - old.length)} of ${num(real.length)} items were counted in the last 30 days. Orders packed between counting and approving are allowed for: only the difference you found is applied.</p>
    ${L.length ? dataTbl(['Count', 'Started', 'Status', '#Items', '#Counted', '#Different', ''], L.map(c => { const g = c.lines.filter(l => l.got), d = g.filter(l => l.got.join() !== l.sys.join()); return `<tr><td class="wide"><b>${c.id}</b><div class="sub">${esc(c.title)}</div></td><td data-l="Started">${esc(c.created)}</td><td data-l="Status"><span class="tag ${{ open: 'info', approved: 'ok', cancelled: 'bad' }[c.status]}">${{ open: 'Open', approved: 'Approved', cancelled: 'Cancelled' }[c.status]}</span></td><td class="num" data-l="Items">${c.lines.length}</td><td class="num" data-l="Counted">${g.length}</td><td class="num" data-l="Different">${d.length}</td><td class="wide"><button class="btn sm ${c.status === 'open' ? 'pri' : ''}" onclick="openCount('${c.id}')">${c.status === 'open' ? 'Continue' : 'Open'}</button></td></tr>`; }).join('')) : empty('ti-clipboard-check', 'No counts yet. Start with your fastest sellers.')}`;
}
const SCOPE = {
  a: ['Best sellers (class A)', x => x.abc === 'A'], old: ['Not counted in 30 days', x => !INV.lastCount[x.e.id] || Date.now() - INV.lastCount[x.e.id] > 30 * 864e5],
  low: ['5 or less in stock', x => x.have <= 5 && x.have > 0], have: ['Everything in stock', x => x.have > 0], all: ['All items', () => true]
};
function newCount() {
  const M = metrics(), locs = [...new Set(M.list.map(x => x.m.location).filter(Boolean))].sort(), cats = [...new Set(M.list.map(x => x.e.category).filter(Boolean))].sort();
  dlg({ title: 'New stock count', body: `<div class="fg"><div class="full"><label for="cnS">What to count</label><select id="cnS" onchange="cnN()">${Object.keys(SCOPE).map(k => `<option value="${k}">${SCOPE[k][0]}</option>`).join('')}${locs.map(l => `<option value="L:${esc(l)}">Shelf: ${esc(l)}</option>`).join('')}${cats.map(l => `<option value="C:${esc(l)}">Category: ${esc(l)}</option>`).join('')}</select></div><div class="full"><label for="cnQ">Only names containing (optional)</label><input type="text" id="cnQ" autocomplete="off" oninput="cnN()"></div><div class="full"><label for="cnT">Title</label><input type="text" id="cnT" maxlength="120" value="Count ${dt(today0())}"></div></div><div class="prev" id="cnP"></div>`,
    foot: `<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" onclick="startCount(this)">Start count</button>` });
  cnN();
}
function cnPick() { const s = $('cnS').value, q = $('cnQ').value.trim().toLowerCase(), f = s.startsWith('L:') ? x => x.m.location === s.slice(2) : s.startsWith('C:') ? x => x.e.category === s.slice(2) : SCOPE[s][1]; return metrics().list.filter(x => !x.m.managed && f(x) && (!q || x.e.product.toLowerCase().includes(q))).sort((a, b) => (a.m.location || '~').localeCompare(b.m.location || '~') || a.e.product.localeCompare(b.e.product)); }
function cnN() { const n = cnPick().length; $('cnP').textContent = n > 300 ? `${n} items match. The first 300 go in this count; make another for the rest.` : pl(n, 'item') + ' in this count'; }
async function startCount(btn) {
  const L = cnPick().slice(0, 300); if (!L.length) return dlgErr('No items match. Choose something else.');
  const r = await work(btn, { action: 'saveCount', title: $('cnT').value, lines: JSON.stringify(L.map(x => ({ id: x.e.id }))) });
  if (r) { shut(); await afterSave(r); setTimeout(() => openCount(r.id), 60); }
}
function openCount(id) {
  const c = INV.counts.find(x => x.id === id); if (!c) return;
  CN = { id, title: c.title, open: c.status === 'open', blind: false, touched: false, lines: c.lines.map(l => ({ id: l.id, sys: l.sys, got: l.got ? l.got.map(String) : ['', '', ''], done: !!l.got })) };
  dlg({ title: c.id + ' · ' + c.title, wide: true, dirty: () => CN.touched, body: `<div class="inv-bar" style="padding:0 0 12px;background:none;border:0"><input type="search" id="cnF" placeholder="Search or scan a code" autocomplete="off" oninput="drawLines()"><button class="btn" onclick="scan(t=>{$('cnF').value=t;drawLines()})"><i class="ti ti-barcode"></i> Scan</button>${CN.open ? `<label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" style="width:20px;height:20px" onchange="CN.blind=this.checked;drawLines()"> Hide the book figures</label>` : ''}</div><div id="cnL"></div>`,
    foot: CN.open ? `<button class="btn red" onclick="dropCount(this)">Cancel count</button><button class="btn" onclick="printCount()"><i class="ti ti-printer"></i> Print sheet</button><button class="btn" onclick="saveCount(this)">Save, finish later</button><button class="btn pri" onclick="approveCount(this)">Approve and correct stock</button>` : `<button class="btn" onclick="countCSV()"><i class="ti ti-download"></i> CSV</button><button class="btn pri" onclick="shut()">Close</button>` });
  drawLines();
}
const bookOf = l => { if (!CN.open || (l.done && !l.changed)) return l.sys || ['', '', '']; const e = byId(l.id) || {}; return [+e.packed || 0, +e.loose || 0, +e.damage || 0]; };
function lineDiff(l) { if (!l.got.every(v => /^\d+$/.test(v))) return ''; const b = bookOf(l), d = l.got.map((v, i) => +v - b[i]), t = d[0] + d[1]; return d.every(x => !x) ? '<span class="tag ok">Right</span>' : `<span class="${t < 0 ? 'down' : 'up'}">${t > 0 ? '+' : ''}${t}</span>${d[2] ? ` <span class="down">${d[2] > 0 ? '+' : ''}${d[2]} damaged</span>` : ''}`; }
function drawLines() {
  const q = $('cnF').value.trim().toLowerCase(), L = CN.lines.map((l, i) => [l, i]).filter(([l]) => !q || (nameOf(l.id) + ' ' + (CODES[l.id] || []).join(' ')).toLowerCase().includes(q)), F = ['Packed', 'Loose', 'Damaged'];
  $('cnL').innerHTML = L.length ? dataTbl(['Product', ...(CN.blind ? [] : ['Book: packed / loose / damaged']), '#Packed', '#Loose', '#Damaged', ...(CN.blind ? [] : ['Difference'])], L.map(([l, i]) => `<tr><td class="wide"><b>${esc(nameOf(l.id))}</b><div class="sub">${esc((CODES[l.id] || []).filter(Boolean).join(' · '))}</div></td>${CN.blind ? '' : `<td class="wide" data-l="Book: packed / loose / damaged">${bookOf(l).join(' / ')}</td>`}${F.map((f, k) => `<td class="num" data-l="${f}">${CN.open ? `<input type="number" min="0" step="1" inputmode="numeric" aria-label="${f} counted" value="${l.got[k]}" oninput="cnSet(${i},${k},this.value)">` : l.got[k] || '—'}</td>`).join('')}${CN.blind ? '' : `<td data-l="Difference" id="cnD${i}">${lineDiff(l)}</td>`}</tr>`).join('')) : empty('ti-search', 'No item in this count matches.');
}
function cnSet(i, k, v) { const l = CN.lines[i]; l.got[k] = v.trim(); l.changed = true; CN.touched = true; const c = $('cnD' + i); if (c) c.innerHTML = lineDiff(l); }
function cnSend() { for (const l of CN.lines) { const f = l.got.filter(v => v !== '').length; if (f && l.got[0] === '' && l.got[1] === '') { dlgErr('"' + nameOf(l.id) + '": enter packed or loose.'); return null; } if (l.got.some(v => v !== '' && !/^\d+$/.test(v))) { dlgErr('"' + nameOf(l.id) + '": whole numbers only.'); return null; } } return JSON.stringify(CN.lines.map(l => l.got.some(v => v !== '') ? { id: l.id, got: l.got.map(v => v === '' ? 0 : +v) } : { id: l.id })); }
async function saveCount(btn, thenApprove) {
  const lines = cnSend(); if (!lines) return null;
  const r = await work(btn, { action: 'saveCount', id: CN.id, title: CN.title, lines }, 90000);
  if (r) { CN.touched = false; if (!thenApprove) { shut(); afterSave(r); } }
  return r;
}
async function approveCount(btn) {
  const n = CN.lines.filter(l => l.got.some(v => v !== '')).length; if (!n) return dlgErr('Nothing has been counted yet.');
  if (!confirm(`Approve ${CN.id}? ${pl(n, 'item')} will be set to what you counted. ${CN.lines.length - n ? pl(CN.lines.length - n, 'item') + ' not counted stay as they are.' : ''}`)) return;
  if (!await saveCount(btn, true)) return;
  const r = await work(btn, { action: 'applyCount', id: CN.id }, 240000);
  if (r) { shut(); afterSave(r); }
}
async function dropCount(btn) { if (!confirm('Cancel ' + CN.id + '? No stock is changed.')) return; const r = await work(btn, { action: 'cancelCount', id: CN.id }); if (r) { CN.touched = false; shut(); afterSave(r); } }
function printCount() { printDoc(CN.id, `<h1>Stock count ${CN.id}</h1><p>${esc(CN.title)} · Counted by: ______________________ · Date: ______________</p><table><tr><th>No.</th><th>Code</th><th>Shelf</th><th>Product</th><th>Packed</th><th>Loose</th><th>Damaged</th></tr>${CN.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc((CODES[l.id] || [])[0] || '')}</td><td>${esc((CODES[l.id] || [])[2] || '')}</td><td>${esc(nameOf(l.id))}</td><td class="bx"></td><td class="bx"></td><td class="bx"></td></tr>`).join('')}</table>`); }
function countCSV() { csv(CN.id + '.csv', [['Item code', 'Product', 'Book packed', 'Book loose', 'Book damaged', 'Counted packed', 'Counted loose', 'Counted damaged']].concat(CN.lines.map(l => [(CODES[l.id] || [])[0], nameOf(l.id), ...(l.sys || ['', '', '']), ...l.got]))); }

// ── movements ──
let MVF = { q: '', type: '', from: '', to: '' }, MVR = null, MVB = false;
const mvRow = (m, bare) => { const sg = v => +v ? `<span class="${+v > 0 ? 'up' : 'down'}">${+v > 0 ? '+' : ''}${num(v)}</span>` : '—'; return `<tr><td data-l="When">${esc(m.when)}</td>${bare ? '' : `<td class="wide"><button class="lnk" onclick="openItem('${m.id}')"><b>${esc(m.product)}</b></button></td>`}<td data-l="What"><span class="tag ${{ receive: 'ok', return: 'ok', in: 'ok', damage: 'bad', scrap: 'bad', out: 'info', count: 'info' }[m.type] || ''}">${TYPE[m.type] || esc(m.type)}</span></td><td class="num" data-l="Packed">${sg(m.dp)}</td><td class="num" data-l="Loose">${sg(m.dl)}</td><td class="num" data-l="Damaged">${sg(m.dd)}</td><td class="num" data-l="Balance">${num(+m.p + +m.l)}</td><td class="wide" data-l="Details">${esc([m.ref, m.note].filter(Boolean).join(' · ') || '—')}<div class="sub">${esc(m.who)}</div></td></tr>`; };
const MVH = ['When', 'Product', 'What', '#Packed', '#Loose', '#Damaged', '#Balance', 'Details'];
function mvList() { const q = MVF.q.toLowerCase(); return (MVR || INV.moves).filter(m => (!q || (m.product + ' ' + m.ref + ' ' + m.note + ' ' + m.who + ' ' + ((CODES[m.id] || [])[0] || '')).toLowerCase().includes(q)) && (!MVF.type || m.type === MVF.type)); }
function drawMoves(box) {
  const L = mvList(), c = capped('mv', L, m => mvRow(m)), keep = focusKeep('mvQ');
  box.innerHTML = `<div class="inv-bar"><h2>Movements</h2><input type="search" id="mvQ" placeholder="Search product, bill or reason" autocomplete="off" value="${esc(MVF.q)}" oninput="MVF.q=this.value;drawView()"><select aria-label="Type" onchange="MVF.type=this.value;drawView()"><option value="">Every type</option>${Object.keys(TYPE).map(t => `<option value="${t}" ${MVF.type === t ? 'selected' : ''}>${TYPE[t]}</option>`).join('')}</select>
    <input type="date" aria-label="From" value="${MVF.from}" onchange="MVF.from=this.value;mvFetch()"><input type="date" aria-label="To" value="${MVF.to}" onchange="MVF.to=this.value;mvFetch()"><button class="btn" onclick="mvCSV()"><i class="ti ti-download"></i> CSV</button></div>
    <p class="inv-note">${MVB ? 'Loading…' : MVR ? `${num(MVR.length)} movements in these dates.` : `Latest ${num(INV.moves.length)} of ${num(INV.movesTotal)}. Choose dates to see older ones.`} Orders and returns saved in other apps are picked up within about 10 minutes and grouped as "Went out" or "Came in".</p>
    ${L.length ? dataTbl(MVH, c.rows) + c.more : empty('ti-arrows-exchange', INV.movesTotal ? 'No movements match.' : 'Recording starts today. Every change from now on appears here.')}`;
  keep();
}
async function mvFetch() {
  if (!MVF.from && !MVF.to) { MVR = null; return drawView(); }
  MVB = true; drawView(); const r = await invCall({ action: 'getMoves', from: MVF.from, to: MVF.to, limit: 5000 }); MVB = false;
  if (r.status === 'ok') MVR = r.moves; else showToast(r.message, 'error'); drawView();
}
function mvCSV() { csv('ibi_stock_movements.csv', [['When', 'Item code', 'Product', 'What', 'Packed', 'Loose', 'Damaged', 'Packed after', 'Loose after', 'Damaged after', 'Unit cost', 'Reference', 'Note', 'By']].concat(mvList().map(m => [m.when, (CODES[m.id] || [])[0], m.product, TYPE[m.type] || m.type, m.dp, m.dl, m.dd, m.p, m.l, m.d, m.cost, m.ref, m.note, m.who]))); }

// ── best before ──
function drawBatch(box) {
  const M = metrics(), L = INV.batches.slice().sort((a, b) => (!M.left[a.id] - !M.left[b.id]) || (a.expiry || '9999').localeCompare(b.expiry || '9999')), c = capped('ba', L, b => { const s = batchState(b); return `<tr><td class="wide"><button class="lnk" onclick="openItem('${b.item}')"><b>${esc(nameOf(b.item))}</b></button></td><td data-l="Batch">${esc(b.batch || '—')}</td><td data-l="Received">${dt(b.made)}</td><td data-l="Best before">${dt(b.expiry)}</td><td class="num" data-l="Came in">${num(b.qty)}</td><td class="num" data-l="Left, about">${num(M.left[b.id] || 0)}</td><td data-l="State"><span class="tag ${s[1]}">${s[0]}</span></td><td class="wide"><button class="btn sm" onclick="editBatch('${b.id}')">Edit</button></td></tr>`; });
  box.innerHTML = `<div class="inv-bar"><h2>Best before</h2><button class="btn pri" onclick="editBatch()"><i class="ti ti-plus"></i> Add batch</button></div>
    <p class="inv-note">For leaves, stem cuttings, food and anything that ages. "Left" assumes the oldest batch is sent first, so pack from the top of this list. A batch entry never changes the stock count.</p>
    ${L.length ? dataTbl(['Product', 'Batch', 'Received', 'Best before', '#Came in', '#Left, about', 'State', ''], c.rows) + c.more : empty('ti-calendar-time', 'No batches yet. Add one here, or when you receive goods.')}`;
}
function editBatch(id, item) {
  const b = id ? INV.batches.find(x => x.id === id) : { item: item || '', batch: '', made: today0(), expiry: '', qty: '' };
  BT = { id: id || '', item: b.item };
  dlg({ title: id ? 'Edit batch' : 'Add batch', body: `<div class="fg"><div class="full"><label for="btP">Product</label>${b.item ? `<b style="font-size:16px">${esc(nameOf(b.item))}</b>` : picker('btP', 'btPick')}</div><div><label for="btQ">Quantity in this batch</label><input type="number" id="btQ" min="1" step="1" inputmode="numeric" value="${b.qty}"></div><div><label for="btB">Batch number (optional)</label><input type="text" id="btB" value="${esc(b.batch)}" autocomplete="off"></div><div><label for="btM">Received or made on</label><input type="date" id="btM" value="${b.made}" onchange="btAuto()"></div><div><label for="btE">Best before</label><input type="date" id="btE" value="${b.expiry}"></div></div>`,
    foot: `${id ? `<button class="btn red" onclick="dropBatch('${id}',this)">Remove</button>` : ''}<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" onclick="saveBatch(this)">Save batch</button>` });
  if (!id) btAuto();
}
let BT = null;
function btPick(id) { BT.item = id; $('btP').value = nameOf(id); btAuto(); }
function btAuto() { const s = n0((INV.meta[BT.item] || {}).shelf), m = $('btM').value; if (s && m && !BT.id) $('btE').value = new Date(Date.parse(m) + s * 864e5).toISOString().slice(0, 10); }
async function saveBatch(btn) { if (!BT.item) return dlgErr('Choose the product.'); const r = await work(btn, { action: 'saveBatch', id: BT.id, item: BT.item, qty: $('btQ').value, batch: $('btB').value, made: $('btM').value, expiry: $('btE').value }); if (r) { shut(true); afterSave(r); } }
async function dropBatch(id, btn) { if (!confirm('Remove this batch entry? The stock count stays the same.')) return; const r = await work(btn, { action: 'delBatch', id }); if (r) { shut(); afterSave(r); } }

// ── insights ──
let INF = 'slow';
function drawInsight(box) {
  const M = metrics(), S = INV.settings, cell = (a, x) => M.list.filter(i => i.abc === a && i.xyz === x), hold = M.list.filter(x => x.have > 0);
  const slow = hold.filter(x => x.idle == null || x.idle > S.dormant), slowV = slow.reduce((a, x) => a + x.value, 0), noCost = hold.filter(x => !x.cost).length;
  const over = hold.filter(x => x.days != null && x.days > 180), use = M.list.reduce((a, x) => a + x.use, 0), dmg = M.list.reduce((a, x) => a + (+x.e.damage || 0), 0), dmgV = M.list.reduce((a, x) => a + (+x.e.damage || 0) * x.cost, 0);
  const sets = { slow: [`No sale in ${S.dormant} days`, slow.slice().sort((a, b) => b.value - a.value || b.have - a.have)], over: ['More than 180 days of stock', over.slice().sort((a, b) => b.days - a.days)], fast: ['Best sellers by value', M.list.filter(x => x.net > 0).sort((a, b) => b.use - a.use)], ret: ['Most returned', M.list.filter(x => x.s.r90 > 0).sort((a, b) => b.s.r90 / Math.max(1, b.s.s90) - a.s.r90 / Math.max(1, a.s.s90))], value: ['Most money on the shelf', hold.slice().sort((a, b) => b.value - a.value)] };
  if (/^[ABC][XYZ]$/.test(INF)) sets[INF] = ['Class ' + INF, cell(INF[0], INF[1]).sort((a, b) => b.use - a.use)];
  const [t, L] = sets[INF] || sets.slow, c = capped('in' + INF, L, x => `<tr>${prodCell(x.e, esc([x.m.code, x.abc === 'N' ? 'no sales' : 'class ' + x.abc + x.xyz].filter(Boolean).join(' · ')))}<td class="num" data-l="In stock">${num(x.have)}</td><td class="num" data-l="Value">${x.cost ? rs(x.value) : 'no cost'}</td><td class="num" data-l="Sold 90 days">${num(x.s.s90)}</td><td class="num" data-l="Returned">${x.s.r90 ? `${num(x.s.r90)}${x.s.s90 ? ` (${Math.round(x.s.r90 / x.s.s90 * 100)}%)` : ''}` : '—'}</td><td class="num" data-l="Days of stock">${x.days == null ? '—' : x.days > 999 ? '999+' : Math.floor(x.days)}</td><td data-l="Last sale">${x.s.last ? dt(x.s.last) : 'None in 90 days'}</td></tr>`);
  const pf = Object.entries(INV.sales.platforms).sort((a, b) => b[1] - a[1]), pm = pf.length ? pf[0][1] : 1;
  box.innerHTML = `<div class="inv-bar"><h2>Insights</h2><button class="btn" onclick="openReport()"><i class="ti ti-report-analytics"></i> Full analysis report</button></div>
  <div class="kpis"><div class="kpi"><span>Stock value at cost</span><b>${rs(M.value)}</b><small>${noCost ? pl(noCost, 'item') + ' in stock without a cost' : 'all items costed'}</small></div><div class="kpi"><span>Turnover a year</span><b>${M.value && M.span ? (use * 365 / M.span / M.value).toFixed(1) + '×' : '—'}</b><small>items with a cost, ${M.span} days of orders</small></div><div class="kpi" style="--k:var(--amber)"><span>Not sold in ${S.dormant} days</span><b>${num(slow.length)}</b><small>${rs(slowV)} tied up</small></div><div class="kpi" style="--k:var(--danger-text)"><span>Damaged units</span><b>${num(dmg)}</b><small>${rs(dmgV)} at cost</small></div></div>
  <div class="inv-grid two"><div class="inv-card"><h3>What sells, and how steadily</h3><div class="pad"><div class="mx"><span class="h"></span><span class="h">X: steady</span><span class="h">Y: varies</span><span class="h">Z: irregular</span>${['A', 'B', 'C'].map(a => `<span class="h">${a}: ${{ A: 'top 80% of value', B: 'next 15%', C: 'last 5%' }[a]}</span>${['X', 'Y', 'Z'].map(x => { const q = cell(a, x); return `<button onclick="INF='${a + x}';drawView()">${q.length}<small>${rs(q.reduce((s, i) => s + i.value, 0))}</small></button>`; }).join('')}`).join('')}</div><p style="font-size:14px;color:var(--text2);margin-top:10px;line-height:1.5">AX and AY: never let these run out. CZ: keep very few. Tap a box to list its items.</p></div></div>
  <div class="inv-card"><h3>Orders by platform, 30 days</h3><div class="pad bars">${pf.map(p => `<div class="r"><span class="nm">${esc(p[0])}</span><b>${num(p[1])}</b><i style="width:${p[1] / pm * 100}%"></i></div>`).join('') || 'No orders found.'}</div></div></div>
  <div class="inv-card"><div class="inv-bar"><h2>${t}</h2><select aria-label="List" onchange="INF=this.value;drawView()">${Object.keys(sets).map(k => `<option value="${k}" ${k === INF ? 'selected' : ''}>${sets[k][0]}</option>`).join('')}</select><button class="btn" onclick="insCSV()"><i class="ti ti-download"></i> CSV</button></div>${L.length ? dataTbl(['Product', '#In stock', '#Value', '#Sold 90 days', '#Returned', '#Days of stock', 'Last sale'], c.rows) + c.more : empty('ti-circle-check', 'No items here.')}</div>`;
  insCSV = () => csv('ibi_insight.csv', [['Item code', 'Product', 'Class', 'In stock', 'Unit cost', 'Value', 'Sold 90 days', 'Returned 90 days', 'Days of stock', 'Last sale']].concat(L.map(x => [x.m.code, x.e.product, x.abc + x.xyz, x.have, x.cost || '', x.value || '', x.s.s90, x.s.r90, x.days == null ? '' : Math.floor(x.days), x.s.last])));
}
let insCSV = () => {};

// ── setup ──
let SETF = 'all', SETQ = '', DR = {};
const SF = [['location', 'Shelf', 'text'], ['cost', 'Unit cost ₹', 'number'], ['supplier', 'Supplier', 'sup'], ['lead', 'Lead days', 'number'], ['rop', 'Reorder at', 'number'], ['multiple', 'Multiples of', 'number']];
function setList() { const q = SETQ.toLowerCase(), f = { all: () => true, nocost: x => x.have > 0 && !x.cost, nosup: x => !x.m.supplier && !x.m.managed, noloc: x => !x.m.location }[SETF]; return metrics().list.filter(x => f(x) && (!q || (x.e.product + ' ' + (CODES[x.e.id] || []).join(' ') + ' ' + supName(x.m.supplier)).toLowerCase().includes(q))); }
function drawSetup(box) {
  const S = INV.settings, L = setList(), c = capped('set', L, x => `<tr>${prodCell(x.e, esc(x.m.code + (x.m.managed ? ' · counted in ' + x.m.managed : '')))}${SF.map(f => { const v = (DR[x.e.id] || {})[f[0]] ?? x.m[f[0]] ?? ''; const on = `DR['${x.e.id}']=Object.assign(DR['${x.e.id}']||{},{${f[0]}:this.value});setBar()`; return `<td data-l="${f[1]}">${f[2] === 'sup' ? `<select aria-label="${f[1]}" onchange="${on}"><option value="">—</option>${INV.suppliers.map(s => `<option value="${s.id}" ${s.id === v ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : `<input type="${f[2]}" aria-label="${f[1]}" ${f[2] === 'number' ? 'min="0" step="any" inputmode="decimal"' : 'autocomplete="off"'} value="${esc(v)}" oninput="${on}">`}</td>`; }).join('')}</tr>`, 50), keep = focusKeep('setQ');
  box.innerHTML = `<div class="inv-grid two"><div class="inv-card"><h3>Planning settings</h3><div class="pad"><div class="fg">${[['lead', 'Usual lead time, days'], ['cover', 'Days of stock to order'], ['service', 'Service level, %'], ['dormant', 'Slow stock after, days'], ['expirySoon', 'Warn before best-before, days']].map(k => `<div><label for="st_${k[0]}">${k[1]}</label><input type="number" id="st_${k[0]}" min="0" step="any" inputmode="decimal" value="${S[k[0]]}"></div>`).join('')}</div><button class="btn pri" onclick="saveSet(this)">Save settings</button></div></div>
  <div class="inv-card"><h3>Suppliers <button class="btn sm" onclick="editSupplier()"><i class="ti ti-plus"></i> Add</button></h3><div class="pad">${INV.suppliers.length ? INV.suppliers.map(s => `<div style="display:flex;gap:10px;align-items:center;border-top:1px solid var(--border);padding:8px 0;font-size:15px"><div style="flex:1;min-width:0"><b>${esc(s.name)}</b><div style="color:var(--text2);font-size:14px">${esc([s.place, s.phone, s.lead ? s.lead + ' days' : ''].filter(Boolean).join(' · '))}</div></div><button class="btn sm" onclick="editSupplier('${s.id}')">Edit</button></div>`).join('') : '<p style="font-size:14px;color:var(--text2)">No suppliers yet.</p>'}</div></div></div>
  ${INV.sales.unmatchedNames.length ? `<div class="inv-card"><h3>Sales under old product names</h3><p class="inv-note">${num(INV.sales.unmatched)} pieces were sold under names that have since changed, so they are missing from the reorder maths. Choose the product each one is now.</p>${dataTbl(['Old name', '#Pieces, 90 days', ''], INV.sales.unmatchedNames.map((x, i) => `<tr><td class="wide"><b>${esc(x[0])}</b></td><td class="num" data-l="Pieces, 90 days">${num(x[1])}</td><td class="wide"><button class="btn sm" onclick="matchName(${i})">Choose product</button></td></tr>`).join(''))}</div>` : ''}
  <div class="inv-card"><h3>Labels and backup</h3><div class="pad" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" onclick="openLabels()"><i class="ti ti-barcode"></i> Print barcode labels</button><button class="btn" onclick="fullCSV()"><i class="ti ti-download"></i> Download all item details</button></div></div>
  <div class="inv-card"><div class="inv-bar"><h2>Item details</h2><select aria-label="Show" onchange="SETF=this.value;drawView()">${[['all', 'All items'], ['nocost', 'In stock, no cost'], ['nosup', 'No supplier'], ['noloc', 'No shelf']].map(o => `<option value="${o[0]}" ${SETF === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select><input type="search" id="setQ" placeholder="Search product or code" autocomplete="off" value="${esc(SETQ)}" oninput="SETQ=this.value;drawView()"><button class="btn pri" id="setGo" onclick="saveDR(this)"></button></div>
  <p class="inv-note">Leave "Reorder at" empty to let the app work it out from sales. Costs are without GST.</p>${L.length ? dataTbl(['Product', ...SF.map(f => f[1])], c.rows) + c.more : empty('ti-circle-check', 'No items match.')}</div>`;
  keep(); setBar();
}
let MN = '';
function matchName(i) {
  MN = INV.sales.unmatchedNames[i][0];
  dlg({ title: 'Which product is this now?', body: `<p style="font-size:16px;font-weight:700;margin-bottom:12px">${esc(MN)}</p><div class="fg"><div class="full"><label for="mnP">Product now</label>${picker('mnP', 'saveMatch')}</div></div>`, foot: '<button class="btn" onclick="shut()">Cancel</button>' });
}
async function saveMatch(id) {
  dlgErr('Saving…'); const old = (INV.meta[id] || {}).aka || '';
  const r = await invCall({ action: 'saveItems', items: JSON.stringify([{ id, aka: (old ? old + '\n' : '') + MN }]) });
  if (r.status !== 'ok') return dlgErr(r.message); shut(true); afterSave({ message: 'Matched to ' + nameOf(id) });
}
function setBar() { const b = $('setGo'), n = Object.keys(DR).length; if (b) { b.disabled = !n; b.textContent = n ? `Save ${pl(n, 'item')}` : 'Save changes'; } }
async function saveDR(btn) { const r = await work(btn, { action: 'saveItems', items: JSON.stringify(Object.keys(DR).map(id => ({ id, ...DR[id] }))) }, 90000); if (r) { DR = {}; afterSave(r); } }
async function saveSet(btn) { const p = { action: 'saveInvSettings' };['lead', 'cover', 'service', 'dormant', 'expirySoon'].forEach(k => p[k] = $('st_' + k).value); const r = await work(btn, p); if (r) { INV.settings = r.settings; MET = null; showToast(r.message); invPaint(); } }
function editSupplier(id, then) {
  const s = (id && INV.suppliers.find(x => x.id === id)) || { name: '', phone: '', place: '', gstin: '', lead: '', notes: '' }; SUPTHEN = then || null;
  dlg({ title: id ? 'Edit supplier' : 'Add supplier', body: `<div class="fg"><div class="full"><label for="su_name">Name</label><input type="text" id="su_name" value="${esc(s.name)}" autocomplete="off"></div>${[['phone', 'Phone', 'tel'], ['place', 'Place', 'text'], ['gstin', 'GSTIN', 'text'], ['lead', 'Lead time, days', 'number']].map(f => `<div><label for="su_${f[0]}">${f[1]}</label><input type="${f[2]}" id="su_${f[0]}" value="${esc(s[f[0]])}" autocomplete="off"></div>`).join('')}<div class="full"><label for="su_notes">Notes</label><textarea id="su_notes">${esc(s.notes)}</textarea></div></div>`,
    foot: `${id ? `<button class="btn red" onclick="dropSup('${id}',this)">Remove</button>` : ''}<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" onclick="saveSup('${id || ''}',this)">Save supplier</button>` });
}
let SUPTHEN = null;
async function saveSup(id, btn) {
  const p = { action: 'saveSupplier', id };['name', 'phone', 'place', 'gstin', 'lead', 'notes'].forEach(k => p[k] = $('su_' + k).value.trim());
  const r = await work(btn, p); if (!r) return;
  const o = { ...p, id: r.id }, i = INV.suppliers.findIndex(x => x.id === r.id); if (i < 0) INV.suppliers.push(o); else INV.suppliers[i] = o;
  const f = SUPTHEN; SUPTHEN = null; MET = null; shut(); showToast(r.message); setTimeout(() => { if (f) f(r.id); invPaint(); }, 60);
}
async function dropSup(id, btn) { if (!confirm('Remove this supplier?')) return; const r = await work(btn, { action: 'delSupplier', id }); if (r) { shut(); afterSave(r); } }
function fullCSV() { csv('ibi_inventory_items.csv', [['Item code', 'Barcode', 'Product', 'Category', 'Shelf', 'Packed', 'Loose', 'Damaged', 'Unit cost', 'Value', 'Supplier', 'Lead days', 'Reorder at', 'Safety stock', 'Sold 30 days', 'Sold 90 days', 'Class', 'Notes']].concat(metrics().list.map(x => [x.m.code, x.m.barcode, x.e.product, x.e.category, x.m.location, +x.e.packed || 0, +x.e.loose || 0, +x.e.damage || 0, x.cost || '', x.value || '', supName(x.m.supplier), x.lead, x.rop, x.safety, x.s.s30, x.s.s90, x.abc + x.xyz, x.m.notes]))); }

// ── one item ──
let IT = null;
function openItem(id) {
  const e = byId(id); if (!e) return showToast('That item is no longer in the list', 'error');
  const seq = VIEW === 'stock' ? filtered().map(x => x.id) : [id], i = Math.max(0, seq.indexOf(id)), c = CODES[id] || [], link = packLinks(items)[id], x = INV && ceoUnlocked && metrics().by[id], kit = INV && INV.kits[id]; IT = id;
  const why = blocked(id), mv = x ? INV.moves.filter(m => m.id === id).slice(0, 15) : [];
  dlg({ title: e.product, wide: !!x, nav: seq.length > 1 ? { i, n: seq.length, go: k => openItem(seq[k]) } : null,
    body: `<div class="seg3"><div><b class="stk-packed">${num(e.packed)}</b><span>Packed</span></div><div><b class="stk-loose">${num(e.loose)}</b><span>Loose</span></div><div><b class="stk-damage">${num(e.damage)}</b><span>Damaged</span></div></div>
    ${why ? `<div class="prev">${esc(why)}</div>` : ''}<div class="dl" style="margin-top:12px"><div><span>Item code</span><b>${esc(c[0] || '—')}</b></div><div><span>Barcode</span><b>${esc(c[1] || '—')}</b></div><div><span>Shelf</span><b>${esc(c[2] || 'Not set')}</b></div><div><span>Category</span><b>${esc(e.category || '—')}</b></div><div><span>Updated</span><b>${esc(updatedFull(e))}</b></div>
    ${x ? `<div><span>Unit cost</span><b>${x.cost ? '₹' + x.cost.toLocaleString('en-IN') : 'Not set'}</b></div><div><span>Stock value</span><b>${x.cost ? rs(x.value) : '—'}</b></div><div><span>Supplier</span><b>${esc(supName(x.m.supplier) || 'Not set')}</b></div><div><span>Sold in 7 / 30 / 90 days</span><b>${x.s.s7} / ${x.s.s30} / ${x.s.s90}</b></div><div><span>Returned in 90 days</span><b>${x.s.r90}</b></div><div><span>Days of stock</span><b>${x.days == null ? 'No recent sales' : Math.floor(x.days)}</b></div><div><span>Reorder at</span><b>${x.skip ? 'Not reordered' : x.rop || '—'}${x.need ? ` · order ${x.sug}` : ''}</b></div><div><span>On order</span><b>${x.due}</b></div><div><span>Last counted</span><b>${INV.lastCount[id] ? dt(new Date(INV.lastCount[id] + 198e5).toISOString().slice(0, 10)) : 'Never'}</b></div>${x.m.notes ? `<div><span>Notes</span><b>${esc(x.m.notes)}</b></div>` : ''}` : ''}</div>
    ${kit ? `<p style="font-size:15px;margin-bottom:12px"><b>Made from:</b> ${kit.parts.map(p => p.qty + ' × ' + esc(nameOf(p.id))).join(' + ')}</p>` : ''}${c[0] ? `<div style="background:#fff;border-radius:10px;padding:10px;max-width:320px;margin-bottom:14px">${bar128(c[1] || c[0], 46)}<div style="color:#000;text-align:center;font-size:14px;margin-top:4px">${esc(c[1] || c[0])}</div></div>` : ''}
    ${x ? `<h3 style="font-size:16px;margin:6px 0">Recent movements</h3>${mv.length ? dataTbl(['When', 'What', '#Packed', '#Loose', '#Damaged', '#Balance', 'Details'], mv.map(m => mvRow(m, true)).join('')) : '<p style="font-size:14px;color:var(--text2)">None recorded yet.</p>'}` : ''}`,
    foot: ceoUnlocked ? `<button class="btn" onclick="openLabels(['${id}'])"><i class="ti ti-barcode"></i> Label</button>${INV ? `<button class="btn" onclick="editItem('${id}')">Item details</button><button class="btn" onclick="editBatch('','${id}')">Add batch</button>` : ''}<button class="btn pri" ${why ? 'disabled' : ''} onclick="moveStock('${id}')">Move stock</button>` : `<button class="btn pri" onclick="shut()">Close</button>` });
}
function blocked(id) {
  const l = packLinks(items)[id]; if (l) return `Pack of ${l.pack}: its count follows the 1 Qty row, "${nameOf(l.base)}". Change that row instead.`;
  if (INV && INV.kits[id]) return 'This is a set. Its count comes from its parts, so change the parts instead.';
  const m = INV && INV.meta[id]; return m && m.managed ? `Counted in ${m.managed}. Change it there; this list follows it.` : '';
}
function editItem(id) {
  const m = INV.meta[id] || {}, f = [['code', 'Item code', 'text'], ['barcode', 'Barcode on the product', 'text'], ['location', 'Shelf / location', 'text'], ['cost', 'Unit cost ₹, without GST', 'number'], ['lead', 'Lead time, days', 'number'], ['rop', 'Reorder at (empty = automatic)', 'number'], ['safety', 'Safety stock (empty = automatic)', 'number'], ['multiple', 'Order in multiples of', 'number'], ['shelf', 'Shelf life, days', 'number']];
  dlg({ title: 'Item details', body: `<p style="font-size:16px;font-weight:700;margin-bottom:12px">${esc(nameOf(id))}</p><div class="fg">${f.map(k => `<div><label for="im_${k[0]}">${k[1]}</label><input type="${k[2]}" id="im_${k[0]}" ${k[2] === 'number' ? 'min="0" step="any" inputmode="decimal"' : ''} autocomplete="off" value="${esc(m[k[0]] || '')}"></div>`).join('')}<div><label for="im_supplier">Supplier</label><select id="im_supplier"><option value="">—</option>${INV.suppliers.map(s => `<option value="${s.id}" ${s.id === m.supplier ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div><div class="full"><label for="im_notes">Notes</label><textarea id="im_notes">${esc(m.notes || '')}</textarea></div><label class="full" style="display:flex;gap:10px;align-items:center;font-size:15px;color:var(--text)"><input type="checkbox" id="im_no" style="width:22px;height:22px" ${m.noReorder ? 'checked' : ''}> Do not reorder this item</label></div>`,
    foot: `<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" onclick="saveItem('${id}',this)">Save details</button>` });
}
async function saveItem(id, btn) { const o = { id, noReorder: $('im_no').checked ? '1' : '' };['code', 'barcode', 'location', 'cost', 'lead', 'rop', 'safety', 'multiple', 'shelf', 'supplier', 'notes'].forEach(k => o[k] = $('im_' + k).value.trim()); const r = await work(btn, { action: 'saveItems', items: JSON.stringify([o]) }); if (r) { shut(true); afterSave({ message: 'Item details saved' }); } }

// ── move stock ──
const MT = { receive: 'Receive', damage: 'Damaged', pack: 'Pack', unpack: 'Unpack', issue: 'Use or give away', return: 'Customer return', repair: 'Damaged → good', scrap: 'Throw away damaged', supplierReturn: 'Return to supplier', adjust: 'Correct count' };
let MS = null;
function moveStock(id) {
  if (!requireCeo()) return;
  const why = blocked(id); if (why) return showToast(why, 'error');
  MS = { id, type: 'receive', op: uid() };
  dlg({ title: 'Move stock', body: `<p style="font-size:16px;font-weight:700;margin-bottom:12px">${esc(nameOf(id))}</p><div class="chips" id="msT"></div><div id="msF"></div><div class="prev" id="msP"></div>`, foot: `<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" id="msGo" onclick="saveMove(this)">Save</button>` });
  drawMove();
}
function drawMove() {
  const t = MS.type, e = byId(MS.id), sel = (id, l, o) => `<div><label for="${id}">${l}</label><select id="${id}" onchange="msPrev()">${o.map(x => `<option value="${x}">${{ loose: 'Loose', packed: 'Packed', damage: 'Damaged' }[x]}</option>`).join('')}</select></div>`;
  $('msT').innerHTML = Object.keys(MT).map(k => `<button class="chip" aria-pressed="${k === t}" onclick="MS.type='${k}';drawMove()">${MT[k]}</button>`).join('');
  const inp = (id, l, ty, v, x) => `<div class="${x || ''}"><label for="${id}">${l}</label><input id="${id}" type="${ty}" ${ty === 'number' ? 'min="0" step="' + (id === 'msC' ? '0.01' : '1') + '" inputmode="' + (id === 'msC' ? 'decimal' : 'numeric') + '"' : ''} value="${esc(v == null ? '' : v)}" autocomplete="off" oninput="msPrev()"></div>`;
  $('msF').innerHTML = '<div class="fg">' + (t === 'adjust' ? inp('msA0', 'Packed now', 'number', +e.packed || 0) + inp('msA1', 'Loose now', 'number', +e.loose || 0) + inp('msA2', 'Damaged now', 'number', +e.damage || 0) : inp('msQ', 'Quantity', 'number', ''))
    + (['receive', 'return', 'repair'].includes(t) ? sel('msTo', 'Put in', ['loose', 'packed']) : '') + (['issue', 'damage'].includes(t) ? sel('msFr', 'Take from', (+e.packed || 0) > 0 ? ['packed', 'loose'] : ['loose', 'packed']) : '') + (t === 'supplierReturn' ? sel('msFr', 'Take from', ['damage', 'loose', 'packed']) : '')
    + (t === 'receive' ? inp('msC', 'Unit cost ₹, without GST (optional)', 'number', '') + `<div><label for="msS">Supplier (optional)</label><select id="msS"><option value="">—</option>${((INV || {}).suppliers || []).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>` + inp('msR', 'Bill number (optional)', 'text') + inp('msB', 'Batch number (optional)', 'text') + inp('msX', 'Best before (optional)', 'date') : '')
    + inp('msN', ['adjust', 'issue'].includes(t) ? 'Reason' : 'Note (optional)', 'text', '', 'full') + '</div>';
  const f = $('msQ') || $('msA0'); if (f && matchMedia('(min-width:700px)').matches) f.focus(); msPrev();
}
function msCalc() {
  const e = byId(MS.id), a = [+e.packed || 0, +e.loose || 0, +e.damage || 0], t = MS.type, g = id => $(id) ? $(id).value : '', ix = { packed: 0, loose: 1, damage: 2 };
  if (t === 'adjust') { const v = ['msA0', 'msA1', 'msA2'].map(g); return v.every(x => /^\d+$/.test(x)) ? v.map(Number) : null; }
  if (!/^[1-9]\d*$/.test(g('msQ'))) return null; const q = +g('msQ');
  if (t === 'receive' || t === 'return') a[ix[g('msTo')]] += q; if (t === 'issue' || t === 'supplierReturn') a[ix[g('msFr')]] -= q; if (t === 'damage') { a[ix[g('msFr')]] -= q; a[2] += q; }
  if (t === 'repair') { a[2] -= q; a[ix[g('msTo')]] += q; } if (t === 'scrap') a[2] -= q; if (t === 'pack') { a[1] -= q; a[0] += q; } if (t === 'unpack') { a[0] -= q; a[1] += q; } return a;
}
function msPrev() {
  const e = byId(MS.id), a = msCalc(), p = $('msP'), bad = a && a.some(v => v < 0), s = v => `${v[0]} packed, ${v[1]} loose, ${v[2]} damaged`; dlgErr('');
  p.className = 'prev' + (bad ? ' bad' : ''); p.textContent = (a ? '' : 'Now: ') + s([+e.packed || 0, +e.loose || 0, +e.damage || 0]) + (a ? (bad ? '. There is not enough stock for this.' : '  →  ' + s(a)) : ''); $('msGo').disabled = !a || bad;
}
async function saveMove(btn) {
  const g = id => $(id) ? $(id).value.trim() : '', t = MS.type;
  if (['adjust', 'issue'].includes(t) && !g('msN')) { $('msN').focus(); return dlgErr('Give a reason, so the change can be explained later.'); }
  const r = await work(btn, { action: 'invMove', id: MS.id, type: t, qty: g('msQ'), from: g('msFr'), to: g('msTo'), packed: g('msA0'), loose: g('msA1'), damage: g('msA2'), cost: g('msC'), supplier: g('msS'), ref: g('msR'), batch: g('msB'), expiry: g('msX'), note: g('msN'), op: MS.op });
  if (r) { shut(true); afterSave(r); }
}

// ── product picker (type a name or code, or scan) ──
let PF = {};
function picker(id, fn) { PF[id] = fn; return `<div style="display:flex;gap:8px"><input type="text" id="${id}" autocomplete="off" placeholder="Type a name or code" style="flex:1" oninput="pickShow('${id}')" onkeydown="if(event.key==='Enter'){event.preventDefault();const b=$('${id}_l').querySelector('button');if(b)b.click()}"><button class="btn" type="button" aria-label="Scan" onclick="scan(t=>{$('${id}').value=t;pickShow('${id}')})"><i class="ti ti-barcode"></i></button></div><div id="${id}_l" style="border-radius:8px;overflow:hidden"></div>`; }
function pickShow(id) {
  const q = $(id).value.trim().toLowerCase().split(/\s+/).filter(Boolean), k = packLinks(items);
  $(id + '_l').innerHTML = !q.length ? '' : (items.filter(e => { const t = (e.product + ' ' + (CODES[e.id] || []).join(' ')).toLowerCase(); return !k[e.id] && !(INV && INV.kits[e.id]) && q.every(w => t.includes(w)); }).map(e => [q.filter(w => (' ' + e.product.toLowerCase()).includes(' ' + w)).length, e]).sort((a, b) => b[0] - a[0]).map(x => x[1]).slice(0, 8).map(e => `<button type="button" class="lnk" style="display:block;width:100%;padding:11px 10px;background:var(--bg3);border-bottom:1px solid var(--border);font-size:15px" onclick="$('${id}_l').innerHTML='';$('${id}').value='';${PF[id]}('${e.id}')">${esc(e.product)} <span style="color:var(--text2)">· ${num(qty(e))} in stock</span></button>`).join('') || '<div style="padding:10px;font-size:14px;color:var(--text2)">No product matches.</div>');
}

// ── scanning ──
let SCN = null;
function scan(cb) {
  dlg({ title: 'Scan a barcode', body: '<div id="scanBox"></div><p id="scanMsg" style="font-size:15px;margin-top:10px;color:var(--text2)">Starting the camera…</p>', foot: '<button class="btn" onclick="shut()">Cancel</button>', onclose: () => { const s = SCN; SCN = null; if (s) s.stop().catch(() => {}); } });
  const msg = t => { const m = $('scanMsg'); if (m) m.textContent = t; };
  const start = () => { if (!$('scanBox')) return; const s = new Html5Qrcode('scanBox'); let hit = false;
    s.start({ facingMode: 'environment' }, { fps: 10, qrbox: (w, h) => ({ width: Math.floor(w * .85), height: Math.floor(Math.min(h, w) * .5) }) }, t => { if (hit) return; hit = true; if (navigator.vibrate) navigator.vibrate(60); shut(); setTimeout(() => cb(t.trim()), 80); }, () => {})
      .then(() => { SCN = s; msg('Hold the barcode inside the box.'); if (!$('scanBox')) { SCN = null; s.stop().catch(() => {}); } }, () => msg('The camera could not start. Allow the camera for this site, or type the code instead.')); };
  if (window.Html5Qrcode) return start();
  const j = document.createElement('script'); j.src = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js'; j.onload = start; j.onerror = () => msg('The scanner could not load. Check the internet, or type the code instead.'); document.head.appendChild(j);
}
const findCode = t => { t = String(t || '').trim().toLowerCase(); return t && Object.keys(CODES).find(id => (CODES[id][0] || '').toLowerCase() === t || (CODES[id][1] || '').toLowerCase() === t); };
function scanStock() { scan(t => { const id = findCode(t); if (id && byId(id)) openItem(id); else { $('filterSearch').value = t; render(); showToast('No item has the code ' + t, 'error'); } }); }

// ── Code 128 barcode, set B ──
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
function bar128(t, h) {
  t = String(t).replace(/[^ -~]/g, ''); const c = [104, ...[...t].map(x => x.charCodeAt(0) - 32)]; c.push(c.reduce((a, v, i) => a + v * (i || 1), 0) % 103, 106);
  let x = 10, s = ''; c.forEach(k => [...C128[k]].forEach((w, i) => { if (!(i % 2)) s += `M${x} 0h${w}v${h}h-${w}z`; x += +w; }));
  return `<svg viewBox="0 0 ${x + 10} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px;display:block" shape-rendering="crispEdges" role="img" aria-label="Barcode ${esc(t)}"><path d="${s}" fill="#000"/></svg>`;
}
function openLabels(ids) {
  dlg({ title: 'Print barcode labels', body: `<div class="fg">${ids ? `<div class="full"><b style="font-size:16px">${esc(nameOf(ids[0]))}</b></div>` : `<div class="full"><label for="lbW">Which items</label><select id="lbW"><option value="have">In stock now</option><option value="all">All items</option><option value="need">Search result on the Stock tab</option></select></div>`}<div><label for="lbS">Label size</label><select id="lbS"><option value="a4">A4 sheet, 24 labels (70 × 37 mm)</option><option value="r50">Label roll, 50 × 25 mm</option><option value="r100">Label roll, 100 × 50 mm</option></select></div><div><label for="lbN">Copies of each</label><input type="number" id="lbN" min="1" max="500" value="1" inputmode="numeric"></div></div>`,
    foot: `<button class="btn" onclick="shut()">Cancel</button><button class="btn pri" onclick='printLabels(${JSON.stringify(ids || null)})'>Print</button>` });
}
function printLabels(ids) {
  const n = Math.min(500, Math.max(1, parseInt($('lbN').value, 10) || 1)), s = $('lbS').value, w = $('lbW') ? $('lbW').value : '';
  const L = (ids || (w === 'need' ? filtered() : items.filter(e => w === 'all' || qty(e) > 0)).map(e => e.id)).filter(id => (CODES[id] || [])[0]);
  if (!L.length) return dlgErr('No item codes yet. Open the app once in CEO mode to create them.'); if (L.length * n > 3000) return dlgErr('That is ' + num(L.length * n) + ' labels. Print fewer at a time (3,000 at most).');
  const S = { a4: ['A4;margin:0', 'width:70mm;height:37.1mm;float:left', 34], r50: ['50mm 25mm;margin:0', 'width:50mm;height:25mm;page-break-after:always', 24], r100: ['100mm 50mm;margin:0', 'width:100mm;height:50mm;page-break-after:always', 60] }[s];
  const one = id => { const c = CODES[id]; return `<div class="lb"><div class="nm">${esc(nameOf(id))}</div>${bar128(c[1] || c[0], S[2])}<div class="cd">${esc(c[1] || c[0])}${c[2] ? ' · ' + esc(c[2]) : ''}</div></div>`; };
  printDoc('Labels', L.map(id => one(id).repeat(n)).join(''), `@page{size:${S[0]}}body{margin:0}.lb{${S[1]};box-sizing:border-box;padding:2mm 4mm;overflow:hidden;font-family:Arial}.nm{font-size:${s === 'r100' ? 13 : 8.5}pt;line-height:1.15;height:2.3em;overflow:hidden;font-weight:bold}.cd{font-size:${s === 'r100' ? 12 : 9}pt;text-align:center;margin-top:1mm}`);
}

// ── printing, CSV ──
function printDoc(title, html, css) {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.appendChild(f); const d = f.contentDocument;
  d.open(); d.write(`<!DOCTYPE html><title>${esc(title)}</title><style>${css || 'body{font:13px Arial;margin:14mm;color:#000}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{border:1px solid #888;padding:5px 7px;text-align:left}.r{text-align:right}.k td{border:0;vertical-align:top}.bx{width:60px}tr{page-break-inside:avoid}'}</style>${html}`); d.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 250);
}
function csv(name, rows) { const a = document.createElement('a'), safe = v => { v = String(v == null ? '' : v); return '"' + (/^[=+@]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; }; a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(safe).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ── dialogs: ✕, Esc, a tap outside and the phone's Back button all close the top one ──
const DL = [];
let POPSKIP = 0;
function dlg(o) {
  const top = DL[DL.length - 1], same = top && o.nav && top.o.nav, el = same ? top.el : document.createElement('div');
  el.className = 'idlg-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', o.title);
  el.innerHTML = `<div class="idlg ${o.wide ? 'w' : ''}"><div class="idlg-h ${o.nav ? 'nav' : ''}"><b title="${esc(o.title)}">${esc(o.title)}</b>${o.nav ? `<span class="pos">${o.nav.i + 1} / ${o.nav.n}</span><button aria-label="Previous" ${o.nav.i ? '' : 'disabled style="opacity:.3"'} data-n="-1"><i class="ti ti-chevron-left"></i></button><button aria-label="Next" ${o.nav.i < o.nav.n - 1 ? '' : 'disabled style="opacity:.3"'} data-n="1"><i class="ti ti-chevron-right"></i></button>` : ''}<button aria-label="Close" onclick="shut()"><i class="ti ti-x"></i></button></div><div class="idlg-b">${o.body}</div>${o.foot ? `<div class="idlg-f"><div class="idlg-err" role="alert"></div>${o.foot}</div>` : ''}</div>`;
  el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => o.nav.go(o.nav.i + +b.dataset.n));
  el.onmousedown = ev => { if (ev.target === el) shut(); };
  if (same) { top.o = o; return; }
  document.body.appendChild(el); DL.push({ el, o, back: document.activeElement }); document.body.style.overflow = 'hidden';
  history.pushState({ d: DL.length, v: VIEW }, '');
}
/** all = close every open dialog (after saving something started from an item). */
function shut(all) { if (!DL.length) return; if (all) { const n = DL.length; DL.forEach(d => d.o.dirty = null); POPSKIP = n; history.go(-n); } else history.back(); }
function dropDlg() { const d = DL.pop(); if (!d) return; d.el.remove(); if (d.o.onclose) d.o.onclose(); if (!DL.length) document.body.style.overflow = ''; try { d.back.focus({ preventScroll: true }); } catch (e) {} }
function dlgErr(t) { const d = DL[DL.length - 1], e = d && d.el.querySelector('.idlg-err'); if (e) e.textContent = t; else if (t) showToast(t, 'error'); }
/** Run one request from a button: spinner, errors beside the button, never two at once. */
async function work(btn, p, ms) {
  if (btn.disabled) return null; const t = btn.innerHTML; dlgErr(''); btn.disabled = true; btn.innerHTML = '<span class="spinner" style="width:16px;height:16px"></span> Saving…';
  const r = await invCall(p, ms); btn.disabled = false; btn.innerHTML = t;
  if (r.status === 'ok') return r; dlgErr(r.message || 'Not saved.'); return null;
}
window.addEventListener('popstate', () => {
  if (DL.length) {
    if (POPSKIP) { while (POPSKIP) { dropDlg(); POPSKIP--; } return; }
    const d = DL[DL.length - 1];
    if (d.o.dirty && d.o.dirty() && !confirm('Leave without saving?')) { history.pushState({ d: DL.length, v: VIEW }, ''); return; }
    dropDlg(); return;
  }
  go((location.hash || '#stock').slice(1), true);
});
document.addEventListener('keydown', e => {
  if (!DL.length) return; const d = DL[DL.length - 1];
  if (e.key === 'Escape') { e.preventDefault(); shut(); }
  if (d.o.nav && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { const n = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, k = d.o.nav.i + n; if (n && k >= 0 && k < d.o.nav.n) d.o.nav.go(k); }
});

// ── start ──
function toggleForm(open) { const c = $('formCard'), on = open == null ? c.classList.contains('shut') : open; c.classList.toggle('shut', !on); $('formToggle').textContent = on ? 'Hide' : 'Add a new item'; }
{
  const a0 = applyCeo; applyCeo = function () { a0(); if (!ceoUnlocked) { const typed = DL.some(d => d.o.dirty && d.o.dirty()); INV = null; MET = null; if (!typed) { DR = {}; PICK = {}; while (DL.length) dropDlg(); } } invPaint(); if (ceoUnlocked && !INV) invLoad(); };
  const s0 = startEdit; startEdit = function (id) { toggleForm(true); s0(id); };
  const l0 = loadAll; loadAll = async function () {
    const a = l0(), b = ceoUnlocked ? invLoad(true) : loadCodes(); await a; MET = null;
    if (!items.length && !INV_ERR) INV_ERR = 'The stock list could not be loaded.';
    if (items.length && /stock list/.test(INV_ERR)) INV_ERR = '';
    invPaint(); return b;
  };
}
async function backVer() { try { const r = await gasCall({ action: 'ping' }, 1); $('verLine').textContent = `App ${INV_VER} · Backend ${r.version || '?'}`; } catch (e) {} }
buildTabs(); toggleForm(false); backVer();
$('filterSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { const id = findCode(e.target.value); if (id && byId(id)) { openItem(id); e.target.select(); } } });
document.body.classList.toggle('ceo', ceoUnlocked);
go((location.hash || (ceoUnlocked ? '#home' : '#stock')).slice(1), true);
