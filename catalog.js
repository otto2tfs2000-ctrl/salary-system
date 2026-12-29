/* ══════════════════════════════════════════════════════════
   📚 課程管理（2026-10-13，第一階段：只整理、只核對，不連動）

   目標：把「課程／價格（優惠價、原價、早鳥價）／用料」放在同一個畫面管理，
   之後預約頁、會員扣點、LINE 預約、核銷都改讀這一份，不再各讀各的。

   加購（2026-10-13）：courseCatalog/addons/{id} = { course 課程名稱, spec 規格（空＝這門課所有規格）, name 加購名稱, price, unit fixed|hour（固定金額／每小時）, kind size|extra|rush（加大／加內容／急件，2026-12-23；沒填就看名稱猜）, maxQty（1＝只能加購 1 個；>1＝客人可以選數量，最多幾個，價格是每個的價）, sort, on }。
   specs（選填，2026-12-23）＝只有這幾個尺寸才有（兩個以上、又不是全部的時候用；spec 同時放第一個當保底），伺服器會拆成每個尺寸一筆給預約頁和手動登記。
   對應試算表「加購」分頁；在課程編輯視窗裡管理。用「課程名稱＋規格」對應課程列（規格留空＝每個規格都有）。

   第一階段的鐵則（大熊要求）：先不動會員預約和扣課系統。
   ・這裡的資料是從試算表「課程」分頁「複製」過來的，試算表完全不動，預約系統現在還是讀試算表。
   ・資料放 otto2-2026 的 courseCatalog/（跟 shipments 一樣，在 salaryData 外面）。
     不放進 salaryData，是因為 salaryData 會被整包覆蓋，過去發生過資料消失。
   ・每一列單獨寫入，不整包覆蓋；寫入前會檢查這一筆有沒有被別人改過。
   ・每次新增／修改／刪除都留紀錄在 courseCatalogLog/（含改之前的內容，救得回來）。
   ・第一次匯入時，會把試算表當下的原樣完整存一份在 courseCatalogSnap/ 當備份。
   ・用料（S.recipes）只「讀」不「寫」，用「課程名|規格」對應，跟課程用料分頁同一條規則。

   資料欄位（courseCatalog/rows/{id}）：
   cat 分類／name 課程名稱／spec 規格／desc 說明／dur 時長／price 試算表原本的價格（舊價格，只當對照，不在畫面上編輯）／
   pOrig 原價（單次、或來很多次的非會員；課程卡片先顯示）／pMember 會員價（一般活動課的「優惠價」也填這格）／pFirst 初次體驗價（選填，第一次來上這門課的客人；沒填就跟會員價一樣）／
   early 早鳥價＋earlyUntil 早鳥截止（含當天，YYYY-MM-DD，所有人）／
   store 店別（flagship／guotu／both，沒填＝flagship；每個規格各自勾）／
   pair 兩人價／img 圖片網址／on 上架／sort 排序／minAge 最小年齡／multi 可加堂／addon 可加購／
   featP 主打檔期 [{from,until}]／featAfter 'hide'＝檔期外不開放／over 超時費說明／note 備註（這四個整門課共用；共用的超時費在 site/common/over）／
   up true＝加大款（預約頁不列成另一個規格，放進「加購升級」顯示「加大到 4F ＋差價」；資料還是獨立規格，用料照舊）／
   seats 佔位／hourly 計時／ord 試算表原本的先後／src sheet 或 new／updatedAt／updatedBy
   ══════════════════════════════════════════════════════════ */

var CAT_URL = 'https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app';
var CAT_SHEET_ID = '1QjiDwmPcwbmdhmNv9cz1A6veC_BbC75m1VJG85P3Q6M';
var catRows = null, catMeta = null, catSheet = null, catAddons = null, catAddonSheet = null, catAddonEdit = null, catDep = null, catNotes = null, catSiteEdit = null, catOver = '';
var catFilter = '', catCatFilter = '', catOnFilter = '', catView = 'list', catEdit = null, catBusy = false;
/* 分類收合狀態：記在這台電腦的瀏覽器裡（只是畫面偏好，不進資料庫） */
var catClosed = {};
try { catClosed = JSON.parse(localStorage.getItem('catClosed') || '{}') || {} } catch (e) { catClosed = {} }
function catSaveClosed(){ try { localStorage.setItem('catClosed', JSON.stringify(catClosed)) } catch (e) {} }
function catToggleCat(enc){
  var c = decodeURIComponent(enc);
  if (catClosed[c]) delete catClosed[c]; else catClosed[c] = 1;
  catSaveClosed(); renderCatalog();
}
function catFoldAll(close){
  catClosed = {};
  if (close) catRows.forEach(function(r){ catClosed[catCatNow(r)] = 1 });
  catSaveClosed(); renderCatalog();
}

/* 比對試算表時看的欄位（欄位代號, 顯示名稱） */
var CAT_CMP = [['cat', '分類'], ['desc', '說明'], ['dur', '時長'], ['price', '試算表價格'], ['img', '圖片'], ['on', '上架'],
  ['sort', '排序'], ['minAge', '最小年齡'], ['multi', '可加堂'], ['addon', '可加購'], ['seats', '佔位'],
  ['hourly', '計時'], ['pair', '兩人價'], ['early', '早鳥價'], ['earlyUntil', '早鳥截止']];

function catEsc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] });
}
function catNum(v){ var m = String(v == null ? '' : v).replace(/[^\d.]/g, ''); return m ? Math.round(parseFloat(m)) : 0 }
function catStr(v){ return String(v == null ? '' : v).trim() }
function catKey(r){ var sp = catStr(r.spec); return catStr(r.name) + (sp ? '|' + sp : '') }   /* 跟 recipe.js 的 rcKey 同一條 */
/* 規格欄寫的是價格別（體驗價／會員價／單次原價）的列：一門課拆成好幾列、各收各的價，不適用「原價＋優惠價」 */
function catIsTier(r){ return /體驗價|會員價|單次原價|優惠價|原價/.test(String(r.spec || '')) }
/* 選圖繪畫、創作繪畫、邏輯素描：一門課拆成「體驗價／會員價／單次原價」三列（用料是掛在這三列上，不能動）。
   新的三個價格（原價／初次體驗價／會員價）統一填在「單次原價」那一列（base），另外兩列只是舊的價格別列（legacy） */
function catIsBase(r){ return catIsTier(r) && /單次原價/.test(String(r.spec || '')) }
function catIsLegacy(r){ return catIsTier(r) && !catIsBase(r) }
function catTierRows(r){
  var same = catRows.filter(function(x){ return x.name === r.name && catIsTier(x) });
  return { base: same.find(catIsBase) || null, first: same.find(function(x){ return /體驗價/.test(x.spec) }) || null, member: same.find(function(x){ return /會員價/.test(x.spec) }) || null };
}
function catToday(){ return new Date(Date.now() + 288e5).toISOString().slice(0, 10) }
/* 主打檔期（2026-12-22 大熊：要能先排好 12 月、1 月、過年各主打什麼，不要每個月手動改）
   featP＝[{from,until}]，可以排好幾段，兩天都含當天；空白＝不限。
   舊資料沒有 featP：feat＋featUntil 當成一段；分類本來就叫「每月主打」、又沒排檔期的，一直是主打。
   檔期外：featAfter 'hide' 或分類就叫每月主打的 → 客人看不到；其他 → 回原本分類、原本價格。
   伺服器 server.js catalogNormalize 是同一條，改這裡要一起改。 */
var CAT_FEATCAT = '每月主打';
function catFeatP(r){
  var o = r.featP || [], l = Object.keys(o).map(function(k){ return o[k] }).filter(Boolean).map(function(p){ return { from: p.from || '', until: p.until || '' } });
  if (l.length) return l;
  if (r.feat === true) return [{ from: '', until: /^\d{4}-\d{2}-\d{2}$/.test(r.featUntil || '') ? r.featUntil : '' }];
  return (r.cat || '') === CAT_FEATCAT ? [{ from: '', until: '' }] : [];
}
function catFeatNow(r, day){ var t = day || catToday(); return catFeatP(r).find(function(p){ return (!p.from || t >= p.from) && (!p.until || t <= p.until) }) || null }
function catFeatOn(r){ return !!catFeatNow(r) }
function catFeatHides(r){ return r.featAfter === 'hide' || (r.cat || '') === CAT_FEATCAT }
function catFeatHidden(r){ return !catFeatOn(r) && catFeatP(r).length > 0 && catFeatHides(r) }
function catFeatTxt(p){
  if (!p.from && !p.until) return '沒設日期・一直是主打';
  var ty = catToday().slice(0, 4), f = function(d){ return (d.slice(0, 4) !== ty ? d.slice(0, 4) + '/' : '') + catMd(d) };
  return (p.from ? f(p.from) : '現在') + ' ～ ' + (p.until ? f(p.until) : '不限');
}
function catFeatBadge(r){
  var ps = catFeatP(r); if (!ps.length) return '';
  var b = function(t, bg, c){ return ' <span style="font-size:var(--fs-xs);padding:1px 6px;border-radius:8px;background:' + bg + ';color:' + c + ';white-space:nowrap">' + t + '</span>' };
  var now = catFeatNow(r), ty = catToday(), next = ps.filter(function(p){ return p.from > ty }).sort(function(a, x){ return a.from < x.from ? -1 : 1 })[0], h = '';
  if (now && r.on !== false) h += b('⭐ 主打中' + (now.until ? '・到 ' + catMd(now.until) : '・沒設結束日'), '#FFF4E0', '#8A5A00');
  if (next) h += b('📅 預定主打 ' + catFeatTxt(next), 'var(--bg3)', 'var(--text2)');
  if (!now && !next) h += b('主打已結束', 'var(--bg3)', 'var(--text3)');
  if (catFeatHidden(r)) h += b('檔期外・客人看不到', 'var(--red-soft)', 'var(--red2)');
  return h;
}
/* 'YYYY-MM' 的第一天／最後一天、往後推幾個月 */
function catYmAdd(ym, n){ var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; return (y + Math.floor(m / 12)) + '-' + ('0' + (((m % 12) + 12) % 12 + 1)).slice(-2) }
function catYmEnd(ym){ return ym + '-' + ('0' + new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()).slice(-2) }
function catYmLb(ym){ return (ym.slice(0, 4) !== catToday().slice(0, 4) ? ym.slice(0, 4) + ' 年 ' : '') + (+ym.slice(5, 7)) + ' 月' }
/* 清單上放哪一類（2026-12-27 大熊：排了主打、清單外面卻找不到）：主打中又有上架的課，跟預約頁一樣放「每月主打」；檔期過了或下架就回原本分類。只換畫面，存的分類不動 */
function catFeatLive(r){ return catFeatOn(r) && catRows.some(function(x){ return x.name === r.name && x.on !== false }) }
function catCatNow(r){ return catFeatLive(r) ? CAT_FEATCAT : (r.cat || '') }
function catMd(d){ return d ? (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) : '' }
function catBy(){
  try { var m = window.ME || {}; return (m.staff && (m.staff.name || m.staff.displayName)) || m.displayName || '' } catch (e) { return '' }
}
/* 日期寫法都收：2026/10/20、2026-10-20、2026年10月20日、10/20（算今年）、Date(2026,9,20) */
function catDay(raw){
  var t = String(raw == null ? '' : raw).trim(), ty = catToday(), m;
  if ((m = t.match(/(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = t.match(/Date\((\d{4}),(\d{1,2}),(\d{1,2})\)/))) return m[1] + '-' + ('0' + (+m[2] + 1)).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = t.match(/^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})$/))) return ty.slice(0, 4) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  return '';
}

/* ── 資料庫（只碰 courseCatalog／courseCatalogSnap／courseCatalogLog 三個位置）── */
async function catFb(method, path, body){
  var o = { method: method };
  if (body !== undefined) o.body = JSON.stringify(body);
  var r = await staffDb(CAT_URL + path + '.json', o);   /* 2026-12-26 改走伺服器驗登入（auth.js），資料庫那邊就能鎖起來；沒成功會丟錯誤，不會當成存好了 */
  if (method !== 'GET' && /^\/courseCatalog\//.test(path)) window.bkCatDirty = Date.now();   /* 手動登記、核銷下次打開會重抓課程 */
  try { return await r.json() } catch (e) { return null }
}
async function catLog(act, row, before, after){
  try {
    await catFb('POST', '/courseCatalogLog', { at: new Date().toISOString(), by: catBy(), act: act,
      id: row.id || '', name: row.name || '', spec: row.spec || '', before: before || null, after: after || null });
  } catch (e) { console.warn('課程紀錄寫入失敗', e) }
}
async function catLoad(){
  var d = await catFb('GET', '/courseCatalog');
  catMeta = (d && d.meta) || null;
  catAddons = Object.keys((d && d.addons) || {}).map(function(k){ var a = d.addons[k]; a.id = a.id || k; return a });
  var site = (d && d.site) || {};
  var mk = function(o){ return Object.keys(o || {}).map(function(k){ var x = o[k]; x.id = x.id || k; return x }).sort(function(a, b){ return (+a.sort || 99) - (+b.sort || 99) }) };
  catDep = mk(site.deposit); catNotes = mk(site.notices); catOver = String((site.common || {}).over || '');
  catRows = Object.keys((d && d.rows) || {}).map(function(k){ var r = d.rows[k]; r.id = r.id || k; return r });
  catSortRows();
}
function catSortRows(){
  var ord = {};
  catRows.forEach(function(r){ var c = r.cat || '', o = +r.ord || 0; if (ord[c] === undefined || o < ord[c]) ord[c] = o });
  catRows.sort(function(a, b){
    var x = ord[a.cat || ''], y = ord[b.cat || ''];
    if (x !== y) return x - y;
    if ((a.cat || '') !== (b.cat || '')) return String(a.cat).localeCompare(String(b.cat), 'zh-Hant');
    return ((+a.sort || 99) - (+b.sort || 99)) || ((+a.ord || 0) - (+b.ord || 0));
  });
}

/* ── 讀試算表（只讀）── */
async function catReadSheet(){
  var url = 'https://docs.google.com/spreadsheets/d/' + CAT_SHEET_ID + '/gviz/tq?sheet=' + encodeURIComponent('課程') + '&tqx=out:json';
  var t = await (await fetch(url)).text();
  var j = JSON.parse(t.substring(t.indexOf('{'), t.lastIndexOf('}') + 1));
  if (!j.table) throw new Error('讀不到試算表「課程」分頁');
  var clean = function(x){ return String(x == null ? '' : x).replace(/\s/g, '') };
  var head = (j.table.cols || []).map(function(c){ return clean(c && (c.label || c.id)) });
  var rows = j.table.rows.map(function(r){ return (r.c || []).map(function(c){ return c ? (c.f == null ? c.v : c.f) : '' }) });
  /* gviz 認不出標題列的時候，標題會在第一列 */
  if (head.indexOf('分類') < 0 && rows.length && clean(rows[0][0]) === '分類') head = rows.shift().map(clean);
  var ix = function(n, fb){ var i = head.indexOf(n); return i >= 0 ? i : fb };
  var I = { cat: ix('分類', 0), name: ix('課程名稱', 1), desc: ix('說明', 2), spec: ix('規格', 3), dur: ix('時長', 4),
    price: ix('價格', 5), img: ix('圖片網址', 6), on: ix('上架', 7), sort: ix('排序', 8), minAge: ix('最小年齡', 9),
    multi: ix('可加堂', 10), addon: ix('可加購', 11), seats: ix('佔位', -1), hourly: ix('計時', -1),
    pair: ix('兩人價', -1), early: ix('早鳥價', -1), until: ix('早鳥截止', -1) };
  var g = function(r, i){ return i >= 0 && r[i] != null ? r[i] : '' };
  var out = [];
  rows.forEach(function(r, n){
    var name = catStr(g(r, I.name));
    if (!name) return;
    var on = catStr(g(r, I.on));
    out.push({ cat: catStr(g(r, I.cat)), name: name, desc: catStr(g(r, I.desc)), spec: catStr(g(r, I.spec)),
      dur: catStr(g(r, I.dur)), price: catNum(g(r, I.price)), img: catStr(g(r, I.img)),
      on: on.toUpperCase() !== 'N', sort: parseInt(g(r, I.sort), 10) || 99, minAge: parseInt(g(r, I.minAge), 10) || 0,
      multi: catStr(g(r, I.multi)).toUpperCase() === 'Y', addon: catStr(g(r, I.addon)),
      seats: catNum(g(r, I.seats)), hourly: catNum(g(r, I.hourly)), pair: catNum(g(r, I.pair)),
      early: catNum(g(r, I.early)), earlyUntil: catDay(g(r, I.until)), _n: n });
  });
  /* 試算表有沒有「早鳥價」「早鳥截止」兩欄：沒有的話，比對時不看早鳥（不然這裡填的早鳥會被誤報成差異） */
  out.hasEarly = I.early >= 0 && I.until >= 0;
  return out;
}
function catFromSheet(s, id, ord){
  var r = { id: id, cat: s.cat, name: s.name, spec: s.spec, desc: s.desc, dur: s.dur, price: s.price,
    pMember: 0, pFirst: 0, pOrig: 0, early: s.early, earlyUntil: s.earlyUntil, pair: s.pair, img: s.img, on: s.on,
    sort: s.sort, minAge: s.minAge, multi: s.multi, addon: s.addon, seats: s.seats, hourly: s.hourly,
    ord: ord, src: 'sheet', updatedAt: new Date().toISOString(), updatedBy: catBy() };
  return r;
}

/* ── 用料（只讀 S.recipes）── */
function catRecipeCount(r){
  try {
    var x = (typeof S !== 'undefined' && S.recipes) ? S.recipes[catKey(r)] : null;
    return x && x.items ? x.items.length : 0;
  } catch (e) { return 0 }
}
function catGoRecipe(id, modal){
  var r = catRows.find(function(x){ return x.id === id }); if (!r) return;
  var bx = document.getElementById('cat-tblbox');
  rcBackNext = { id: id, name: r.name, modal: !!modal, box: bx ? bx.scrollTop : 0 };
  if (typeof rcFilter !== 'undefined') rcFilter = r.name;
  switchTab('recipe'); window.scrollTo(0, 0);
}
/* 從用料那頁按「← 上一頁」回來：表格捲回原本的位置；從編輯視窗過去的，把那門課再打開 */
function catAfterRecipe(b){
  if (!catRows) return;
  var bx = document.getElementById('cat-tblbox'); if (bx) bx.scrollTop = b.box;
  if (b.modal) catOpen(b.id);
}

/* ── 畫面 ── */
/* 重畫畫面前先記住表格捲到哪，畫完再捲回去（不然每存一筆就跳回第一個，要重新往下拉） */
var catScroll = null;
function catSaveScroll(){ var bx = document.getElementById('cat-tblbox'); if (bx) catScroll = { box: bx.scrollTop, left: bx.scrollLeft, page: window.pageYOffset || 0 } }
async function renderCatalog(){
  var el = document.getElementById('catalog-body'); if (!el) return;
  catSaveScroll();
  if (!catRows) {
    el.innerHTML = '<div class="empty">載入課程中…</div>';
    try { await catLoad() } catch (e) { el.innerHTML = '<div class="empty">讀不到課程資料：' + catEsc(e.message) + '</div>'; return }
  }
  el.innerHTML = catHtml();
  if (catScroll) {
    var bx = document.getElementById('cat-tblbox');
    if (bx) { bx.scrollTop = catScroll.box; bx.scrollLeft = catScroll.left || 0; window.scrollTo(0, catScroll.page) }
    catScroll = null;
  }
}
function catIsLive(){ return !!(catMeta && catMeta.live === true) }
var catAdv = false;
function catBanner(){
  if (catIsLive()) return '<div style="font-size:var(--fs-sm);color:var(--green2);margin:0 0 10px">✓ 改完按「儲存」，客人約 1 分鐘內就會看到。</div>';
  return '<div class="card" style="background:var(--red-soft);border-color:var(--red-line);font-size:var(--fs-sm);line-height:1.8;margin-bottom:12px">⚠ 客人現在<b>看不到</b>這裡的修改（預約頁還在讀舊的試算表）。' +
    '<button class="btn btn-gold btn-sm" style="margin-left:8px" onclick="catSetLive(true)">讓客人看到這裡的資料</button></div>';
}
/* 右下角小提示：存好了、客人什麼時候看得到 */
function catToast(msg){
  var el = document.getElementById('cat-toast');
  if (!el) { el = document.createElement('div'); el.id = 'cat-toast';
    el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#2b2926;color:#fff;padding:12px 22px;border-radius:var(--r-md);font-size:var(--fs-md);z-index:1200;box-shadow:0 6px 24px rgba(0,0,0,.25);max-width:90vw;text-align:center;transition:opacity .3s';
    document.body.appendChild(el) }
  el.textContent = msg; el.style.opacity = 1; clearTimeout(el._t); el._t = setTimeout(function(){ el.style.opacity = 0 }, 3800);
}
function catSavedMsg(){ return catIsLive() ? '已儲存 ✓　客人約 1 分鐘內看得到' : '已儲存（客人還看不到：預約頁還沒切換到這裡）' }
function catHtml(){
  var h = catBanner();
  if (!catRows.length) {
    return h + '<div class="card"><div class="card-title">還沒有課程資料</div>' +
      '<button class="btn btn-gold" onclick="catImportAll()">從試算表匯入全部課程</button></div>';
  }
  h += '<div class="card"><div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
    '<button class="store-btn' + (catView === 'list' ? ' active' : '') + '" onclick="catView=\'list\';renderCatalog()">課程清單</button>' +
    '<button class="store-btn' + (catView === 'feat' ? ' active' : '') + '" onclick="catFeatEdit=null;catView=\'feat\';renderCatalog()">📅 主打排程</button>' +
    '<button class="store-btn' + (catView === 'site' ? ' active' : '') + '" onclick="catView=\'site\';renderCatalog()">📝 預約頁文字與訂金</button>' +
    '<span style="flex:1"></span>' +
    '<button class="btn btn-outline btn-sm" onclick="catAdv=!catAdv;renderCatalog()">⋯ 進階</button>' +
    '<button class="btn btn-gold btn-sm" onclick="catNew()">＋ 新增課程</button></div>';
  if (catAdv || catView === 'check' || catView === 'switch') h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px;padding:8px 10px;background:var(--bg3);border-radius:var(--r-md);align-items:center"><span class="muted" style="font-size:var(--fs-xs)">進階：</span>' +
    '<button class="store-btn' + (catView === 'check' ? ' active' : '') + '" onclick="catShowCheck()">🔍 核對報告</button>' +
    '<button class="store-btn' + (catView === 'switch' ? ' active' : '') + '" onclick="catView=\'switch\';renderCatalog()">🔀 預約系統開關</button>' +
    '<button class="btn btn-outline btn-sm" onclick="catCsv()">⬇ 備份 CSV</button>' +
    '<button class="btn btn-outline btn-sm" onclick="catRows=null;catSheet=null;catAddonSheet=null;renderCatalog()">↻ 重新讀取</button>' +
    '<button class="btn btn-outline btn-sm" title="把還沒填的價格先帶入試算表原本的價格" onclick="catFillAllOrig()">價格先帶入試算表</button></div>';
  if (catView === 'list' && (!catAddons || !catAddons.length)) h += '<div class="card" style="background:#fbf6e8;border-color:var(--gold-line);font-size:var(--fs-sm);line-height:1.8;margin:8px 0">' +
    '還沒有加購項目。<button class="btn btn-gold btn-sm" style="margin-left:8px" onclick="catImportAddons()">從試算表複製加購</button></div>';
  h += catView === 'check' ? catCheckHtml() : catView === 'switch' ? catSwitchHtml() : catView === 'site' ? catSiteHtml() : catView === 'feat' ? catFeatHtml() : catListHtml();
  return h + '</div>';
}
function catEarlyState(r){
  if (!r.early) return '<span class="muted">—</span>';
  var t = catToday();
  if (!r.earlyUntil) return '<span style="color:var(--red)">$' + r.early.toLocaleString() + '<br>缺截止日</span>';
  if (t <= r.earlyUntil) return '<span style="color:var(--green2)">$' + r.early.toLocaleString() + '<br><span style="font-size:var(--fs-xs)">至 ' + catMd(r.earlyUntil) + '</span></span>';
  return '<span class="muted">$' + r.early.toLocaleString() + '<br><span style="font-size:var(--fs-xs)">' + catMd(r.earlyUntil) + ' 已過期</span></span>';
}
/* 店別（2026-12-10）：courseCatalog/rows/{id}/store，每個規格各自勾（國圖不一定有全部尺寸）；價格別三列算同一個規格，一起改。
   客人預約頁、手動登記、核銷都照這個決定那間店看得到哪些尺寸。 */
var catStoreFilter = '';
var CAT_STORES = [['flagship', '旗艦'], ['guotu', '國圖']];
function catHasStore(r, k){ var v = r.store || 'flagship'; return v === 'both' || v === k }
async function catToggleStore(id, k){
  if (catBusy) return;
  var r = catRows.find(function(x){ return x.id === id }); if (!r) return;
  var on = CAT_STORES.map(function(s){ return s[0] }).filter(function(s){ return s === k ? !catHasStore(r, s) : catHasStore(r, s) });
  if (!on.length) { alert('至少要留一間店。整門課不開的話，請按「下架」。'); return }
  var to = on.length > 1 ? 'both' : on[0], from = r.store || 'flagship';
  var targets = catIsTier(r) ? catRows.filter(function(x){ return x.name === r.name && catIsTier(x) }) : [r];
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    await Promise.all(targets.map(function(x){ return catFb('PATCH', '/courseCatalog/rows/' + x.id, { store: to, updatedAt: now, updatedBy: by }) }));
    targets.forEach(function(x){ x.store = to; x.updatedAt = now; x.updatedBy = by; catEditSync(x) });
    await catLog('store', { id: r.id, name: r.name }, { store: from }, { store: to, rows: targets.length });
    catStoreDraw(); renderCatalog();
    catToast('「' + r.name + (catIsTier(r) || !r.spec ? '' : '（' + r.spec + '）') + '」店別已儲存 ✓');
  } catch (err) { alert('切換失敗：' + err.message) } finally { catBusy = false }
}
/* 編輯視窗開著時，店別另外存了：把那一筆的影本也更新，不然按「儲存」會說被別人改過 */
function catEditSync(x){
  if (!catEdit || catEdit.id !== x.id || !catEdit.orig) return;
  [catEdit.orig, catEdit.row].forEach(function(o){ o.store = x.store; o.updatedAt = x.updatedAt; o.updatedBy = x.updatedBy });
}
/* 一門課的每個尺寸（價格別三列當成一列）在兩間店有沒有開；下架的不算 */
function catStoreDiff(name, list){
  var l = (list || catRows).filter(function(x){ return x.name === name && x.on !== false && !catIsLegacy(x) }), nm = function(x){ return catStr(x.spec) || '這門課' };
  var f = l.filter(function(x){ return catHasStore(x, 'flagship') }), g = l.filter(function(x){ return catHasStore(x, 'guotu') });
  if (!f.length || !g.length) return { f: f.length, g: g.length, same: false, txt: '' };
  var noG = f.filter(function(x){ return g.indexOf(x) < 0 }), noF = g.filter(function(x){ return f.indexOf(x) < 0 });
  return { f: f.length, g: g.length, same: !noG.length && !noF.length,
    txt: [noG.length ? '國圖沒有 ' + noG.map(nm).join('、') : '', noF.length ? '旗艦沒有 ' + noF.map(nm).join('、') : ''].filter(Boolean).join('；') };
}
/* ④ 兩間店各有哪些尺寸（2026-12-23 大熊：兩店都開的課要一模一樣，國圖沒有的尺寸要看得出來） */
function catStoreDraw(){
  var box = document.getElementById('cf-stores'); if (!box || !catEdit || !catEdit.orig) return;
  var o = catEdit.orig, l;
  if (catEdit.sz) {   /* ② 正在填的也列出來，還沒存的標「還沒儲存」 */
    l = catSzFlat().filter(function(x){ return x.id || x.spec }).map(function(x){ var r = x.id && catRows.find(function(y){ return y.id === x.id }); x.name = o.name; x.store = (r || x).store || (r ? '' : o.store); return x });
    l = [].concat.apply([], sizeGroups(l).map(function(g){ g.rows.forEach(function(x){ x._t = g.name }); return g.rows }));
  } else l = catRows.filter(function(x){ return x.name === o.name && !catIsLegacy(x) });
  if (l.some(function(x){ return x.on !== false })) l = l.filter(function(x){ return x.on !== false });   /* 下架的不用在這裡設 */
  var d = catStoreDiff(o.name, l), h = '';
  var all = function(t){ return l.some(function(x){ return !catHasStore(x, 'flagship') || !catHasStore(x, 'guotu') }) ? '<button type="button" class="btn btn-outline btn-sm" onclick="catStoreSame()">' + t + '</button>' : '' };
  h += '<div class="cask" style="margin-bottom:10px;line-height:1.6">' + (d.same ? '<b style="color:var(--green2)">✓ 兩店一模一樣</b>' + all('下架的尺寸也兩店都開') :
    d.f && !d.g ? '<b>只有旗艦開這門課</b>' + all('國圖也開（全部尺寸）') : d.g && !d.f ? '<b>只有國圖開這門課</b>' + all('旗艦也開（全部尺寸）') :
    d.txt ? '<b style="color:var(--gold3)">兩店不同：' + catEsc(d.txt) + '</b>' + all('改成兩店一樣') : '<span class="muted">目前全部下架</span>') + '</div>';
  h += '<div><table style="width:100%;min-width:0"><thead><tr><th>尺寸</th><th style="width:76px">旗艦</th><th style="width:76px">國圖</th></tr></thead><tbody>' + l.map(function(x){
    var tag = x._t || '', nw = catEdit.sz && !x.id;
    return '<tr' + (x.on === false ? ' style="opacity:.5"' : '') + '><td><b>' + catEsc(catIsBase(x) ? '整門課' : catStr(x.spec) || '單一尺寸') + '</b>' + (nw ? ' <span style="font-size:var(--fs-xs);color:var(--red);white-space:nowrap">還沒儲存</span>' : '') + '<div class="muted" style="font-size:var(--fs-xs);line-height:1.5">' + [tag, x.on === false ? '下架中' : ''].filter(Boolean).join('・') + (tag || x.on === false ? '　' : '') + '⏱ ' + catEsc(catDurTxt(x.dur) || '沒填時間') + '　$' + (+x.pOrig || 0).toLocaleString() + '</div></td>' +
      CAT_STORES.map(function(s){ var y = catHasStore(x, s[0]);
        return '<td><button type="button" class="cchip' + (y ? ' on' : '') + '" aria-pressed="' + y + '" style="white-space:nowrap;padding:5px 9px" onclick="' + (nw ? 'catSzStore(\'' + encodeURIComponent(x.spec).replace(/'/g, '%27') + '\'' : 'catToggleStore(\'' + x.id + '\'') + ',\'' + s[0] + '\')">' + (y ? '✓ 有' : '沒有') + '</button></td>' }).join('') + '</tr>' }).join('') + '</tbody></table></div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px;line-height:1.6">點一下就切換、馬上生效（還沒儲存的尺寸，按「儲存」時一起生效）。名稱、價格、時間、加購兩店共用同一份，改一次兩邊都改；只有「這間店沒有這個尺寸」才需要關掉。</div>';
  if (box._h !== h) { box._h = h; box.innerHTML = h }   /* 沒變就不重畫，不然打完字馬上點這裡的按鈕會點空 */
}
/* 還沒儲存的尺寸：先記在草稿 */
function catSzStore(enc, k){
  var sp = decodeURIComponent(enc); catSzRead();
  if (catEdit.sz.some(function(g){ return catSzItems(g).length !== g.items.length })) catSzDraw();
  catEdit.sz.forEach(function(g){ g.items.forEach(function(it){
    if (it.id || it.spec !== sp) return;
    var c = { store: it.store || catEdit.orig.store }, on = CAT_STORES.map(function(s){ return s[0] }).filter(function(s){ return s === k ? !catHasStore(c, s) : catHasStore(c, s) });
    if (!on.length) alert('至少要留一間店。不要這個尺寸的話，請在 ② 按「刪除」。'); else it.store = on.length > 1 ? 'both' : on[0];
  }) });
  catStoreDraw();
}
async function catStoreSame(){
  var o = catEdit && catEdit.orig; if (!o || catBusy) return;
  var l = catRows.filter(function(x){ return x.name === o.name && x.store !== 'both' });
  if (!confirm('「' + o.name + '」的每一個尺寸，旗艦和國圖都開？')) return;
  if (catEdit.sz) { catSzRead(); catEdit.sz.forEach(function(g){ g.items.forEach(function(it){ if (!it.id) it.store = 'both' }) }) }
  catBusy = true;
  try {
    for (var i = 0; i < l.length; i++) {
      var pt = { store: 'both', updatedAt: new Date().toISOString(), updatedBy: catBy() }, from = l[i].store || 'flagship';
      await catFb('PATCH', '/courseCatalog/rows/' + l[i].id, pt); Object.assign(l[i], pt); catEditSync(l[i]);
      await catLog('store', { id: l[i].id, name: l[i].name }, { store: from }, { store: 'both' });
    }
    catToast(catSavedMsg());
  } catch (err) { alert('儲存失敗：' + err.message + '\n請再按一次。') } finally { catBusy = false; catStoreDraw(); renderCatalog() }
}
/* 時間只填數字的，顯示時補「小時」（預約頁同一條） */
function catDurTxt(d){ d = catStr(d); return /^[\d.\s~～-]+$/.test(d) && d ? d + ' 小時' : d }
/* 時間用選的（2026-12-23 大熊）：常用的＋其他課用過的，短到長；都沒有就選「自己填」 */
var CAT_DURS = ['1小時', '1-1.5小時', '1.5小時', '1.5-2小時', '2小時', '2-2.5小時', '2-3小時', '2.5小時', '2.5-3小時', '3小時', '3-4小時', '4小時'];
function catDurSel(id, v){
  v = catStr(v); var N = function(d){ return catDurTxt(d).replace(/\s/g, '').replace(/[~～]/g, '-') }, seen = {}, l = [];
  [v].concat(CAT_DURS, (catRows || []).map(function(r){ return catStr(r.dur) })).forEach(function(d){ if (d && !seen[N(d)]) { seen[N(d)] = 1; l.push(d) } });
  var K = function(d){ var a = N(d).match(/\d+(\.\d+)?/g) || [99], h = +a[0], m = N(d).match(/時(\d+)分/); if (m) return [h + m[1] / 60, h + m[1] / 60]; if (!/時/.test(N(d)) && /分/.test(N(d))) h = h / 60; return [h, +(a[1] || h)] };
  l.sort(function(a, b){ var x = K(a), y = K(b); return x[0] - y[0] || x[1] - y[1] });
  return '<select id="' + id + '" data-v="' + catEsc(v) + '" onchange="catDurPick(this)" style="width:100%;box-sizing:border-box;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);background:#fff"><option value="">選時間…</option>' +
    l.map(function(d){ return '<option value="' + catEsc(d) + '"' + (d === v ? ' selected' : '') + '>' + catEsc(N(d)) + '</option>' }).join('') + '<option value="__own__">自己填…</option></select>';
}
function catDurPick(el){
  if (el.value === '__own__') {
    var t = catStr(prompt('要做多久？（例：2.5-4小時）', el.dataset.v || ''));
    if (t && !Array.prototype.some.call(el.options, function(o){ return o.value === t })) el.add(new Option(catDurTxt(t), t), el.options.length - 1);
    el.value = t || el.dataset.v;
  }
  el.dataset.v = el.value;
}
function catListHtml(){
  var cats = [];
  catRows.forEach(function(r){ var c = catCatNow(r); if (cats.indexOf(c) < 0) cats.push(c) });
  if (cats.indexOf(CAT_FEATCAT) > 0) { cats.splice(cats.indexOf(CAT_FEATCAT), 1); cats.unshift(CAT_FEATCAT) }
  if (catCatFilter && catCatFilter !== CAT_FEATCAT && cats.indexOf(catCatFilter) < 0) catCatFilter = '';   /* 篩選的那一類已經沒課了（都搬去主打），回到全部，不要一片空白 */
  var h = '<div class="row" style="margin:6px 0 10px;gap:8px;flex-wrap:wrap">' +
    '<input id="cat-search" placeholder="搜尋課程名稱／規格／分類" value="' + catEsc(catFilter) + '" style="flex:1 1 220px;min-width:180px;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)">' +
    '<select id="cat-cat" style="max-width:200px;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)"><option value="">全部分類</option>' + cats.map(function(c){
      return '<option value="' + catEsc(c) + '"' + (catCatFilter === c ? ' selected' : '') + '>' + catEsc(c || '（沒分類）') + '</option>' }).join('') + '</select>' +
    '<select id="cat-on" style="max-width:130px;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)"><option value="">上架＋下架</option><option value="1"' + (catOnFilter === '1' ? ' selected' : '') + '>只看上架</option>' +
    '<option value="0"' + (catOnFilter === '0' ? ' selected' : '') + '>只看下架</option>' +
    '<option value="ad"' + (catOnFilter === 'ad' ? ' selected' : '') + '>只看簡易版</option></select>' +
    '<button class="btn btn-outline btn-sm" style="white-space:nowrap" onclick="catFoldAll(true)">全部收起</button>' +
    '<button class="btn btn-outline btn-sm" style="white-space:nowrap" onclick="catFoldAll(false)">全部展開</button>' +
    '<button class="btn btn-outline btn-sm" style="white-space:nowrap" title="把還沒填的價格先帶入試算表原本的價格（只填空格，已經填過的不會動）" onclick="catFillAllOrig()">價格先帶入試算表</button></div>';
  h += '<div class="store-tabs" style="margin-bottom:8px">' + [['', '全部']].concat(CAT_STORES).map(function(x){
    return '<button class="store-btn' + (catStoreFilter === x[0] ? ' active' : '') + '" onclick="catStoreFilter=\'' + x[0] + '\';renderCatalog()">' + x[1] + (x[0] ? '店課程' : '') + '</button>' }).join('') +
    '<button class="store-btn' + (catCatFilter === CAT_FEATCAT ? ' active' : '') + '" aria-pressed="' + (catCatFilter === CAT_FEATCAT) + '" onclick="catCatFilter=catCatFilter===CAT_FEATCAT?\'\':CAT_FEATCAT;renderCatalog()">⭐ 只看本月主打</button></div>';
  var list = catRows.filter(function(r){
    if (catStoreFilter && !catHasStore(r, catStoreFilter)) return false;
    if (catCatFilter && (catCatFilter === CAT_FEATCAT ? !catFeatLive(r) : catCatNow(r) !== catCatFilter)) return false;
    if (catOnFilter === '1' && r.on === false) return false;
    if (catOnFilter === '0' && r.on !== false) return false;
    if (catOnFilter === 'ad' && (r.on === false || !catHasStore(r, 'flagship') || !catInAd(r))) return false;
    if (catFilter && (r.name + r.spec + r.cat + catCatNow(r)).indexOf(catFilter) < 0) return false;
    if (catIsLegacy(r)) return false;      /* 舊的價格別列只是為了對應用料，不在清單上顯示 */
    return true;
  });
  list = list.filter(function(r){ return catCatNow(r) === CAT_FEATCAT }).concat(list.filter(function(r){ return catCatNow(r) !== CAT_FEATCAT }));   /* 本月主打排最上面 */
  /* 同一門課裡同價的尺寸排在一起（跟編輯視窗、客人看到的一樣），價錢只寫一次。只換畫面順序，存的排序不動 */
  var runs = [], span = {};
  list.forEach(function(r){ var u = runs[runs.length - 1]; if (u && u[0].name === r.name && catCatNow(u[0]) === catCatNow(r)) u.push(r); else runs.push([r]) });
  list = [].concat.apply([], runs.map(function(u){
    if (u.length < 2 || u.some(catIsTier)) return u;
    return [].concat.apply([], sizeGroups(u).map(function(g){
      var l = g.rows.filter(function(r){ return r.on !== false }).concat(g.rows.filter(function(r){ return r.on === false }));   /* 下架的排後面，價錢那格才不會跟著變淡 */
      l.forEach(function(r, i){ span[r.id] = i ? 0 : l.length }); return l }));
  }));
  var canDrag = !catFilter && !catCatFilter && !catOnFilter && !catStoreFilter;
  h += '<style>#cat-tblbox th{position:sticky;top:0;z-index:3}#cat-tblbox .cat-same{border-left:3px solid #E8C874;border-right:0}#cat-tblbox .cat-same~.cat-same{border-left:0}#cat-tblbox tr.cat-ins-before td{box-shadow:inset 0 3px 0 var(--gold)}#cat-tblbox tr.cat-ins-after td{box-shadow:inset 0 -3px 0 var(--gold)}' +
    '#cat-tblbox .cat-h{cursor:grab;color:var(--text3);font-size:17px;user-select:none;padding:0 4px}#cat-tblbox .cat-h:hover{color:var(--gold2)}</style>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:6px">' + (canDrag ? '按住左邊 ⠿ 拖移換順序　✎ 改分類名稱　點「上架／下架」「本月主打」「簡易版」立刻生效（簡易版＝廣告用的預約頁）' : '要拖移排序，請先清掉搜尋和篩選') + '</div>';
  h += '<div id="cat-tblbox" style="overflow:auto;max-height:calc(100vh - 150px)"><table><thead><tr><th style="width:30px"></th><th style="min-width:150px">課程</th><th style="width:80px">原價</th><th style="width:96px">會員價<br><span style="font-weight:400;font-size:var(--fs-xs)">（優惠價）</span></th><th style="width:84px">初次體驗價</th>' +
    '<th style="width:96px">早鳥價</th><th style="width:56px">上架</th><th style="width:76px">本月主打</th><th style="width:64px">簡易版</th><th style="width:66px">加購</th><th style="width:76px">用料</th><th style="width:76px"></th></tr></thead><tbody>';
  var last = null, cnt = {}, lastCat2 = null, lastName2 = null;
  list.forEach(function(r){ cnt[catCatNow(r)] = (cnt[catCatNow(r)] || 0) + 1 });
  list.forEach(function(r){
    /* 有在搜尋的時候一律展開，不然搜到的東西會藏在收起來的分類裡 */
    var cn = catCatNow(r), feat = cn === CAT_FEATCAT, live = catFeatLive(r), closed = !!catClosed[cn] && !catFilter && !(feat && catCatFilter === CAT_FEATCAT);
    if (cn !== last) {
      last = cn;
      h += '<tr data-k="cat" data-cat="' + encodeURIComponent(cn) + '" style="cursor:pointer" onclick="catToggleCat(\'' + encodeURIComponent(cn) + '\')"><td colspan="12" style="background:var(--gold-soft);color:var(--gold3);font-weight:600;font-size:var(--fs-md);user-select:none">' +
        (feat ? '⭐ ' : '<span title="重新命名這個分類" onclick="event.stopPropagation();catRenameCat(\'' + encodeURIComponent(cn) + '\')" style="cursor:pointer;color:var(--text3);margin-right:4px">✎</span>') +
        (canDrag && !feat ? '<span class="cat-h" draggable="true" title="拖移整個分類" onclick="event.stopPropagation()" ondragstart="catDragStart(event,\'cat\',\'' + encodeURIComponent(cn) + '\',\'\')" ondragend="catDragEnd()">⠿</span> ' : '') +
        '<span style="display:inline-block;width:18px;color:var(--gold2)">' + (closed ? '▶' : '▼') + '</span>' + catEsc(cn || '（沒分類）') +
        ' <span class="muted" style="font-weight:400;font-size:var(--fs-xs)">' + cnt[cn] + ' 列</span></td></tr>';
    }
    if (closed) return;
    var n = catIsBase(r) ? catRows.filter(function(x){ return x.name === r.name && catIsTier(x) }).reduce(function(m, x){ return m + catRecipeCount(x) }, 0) : catRecipeCount(r), off = r.on === false;
    var firstOfCourse = cn !== lastCat2 || r.name !== lastName2; lastCat2 = cn; lastName2 = r.name;
    var ec = encodeURIComponent(cn), en = encodeURIComponent(r.name || ''), rs = span[r.id] > 1 ? ' rowspan="' + span[r.id] + '" class="cat-same"' : '';
    h += '<tr data-k="course" data-cat="' + ec + '" data-course="' + en + '"' + (off ? ' style="opacity:.55"' : '') + '><td style="text-align:center">' +
      (canDrag && !feat && firstOfCourse ? '<span class="cat-h" draggable="true" title="按住拖移，換這門課的順序" ondragstart="catDragStart(event,\'course\',\'' + en + '\',\'' + ec + '\')" ondragend="catDragEnd()">⠿</span>' : '') + '</td><td>' + catEsc(r.name) + (catIsBase(r) ? '<span class="muted" style="font-size:var(--fs-sm)">（體驗／會員／原價三種價格）</span>' : (r.spec ? '<span class="muted" style="font-size:var(--fs-sm)">（' + catEsc(r.spec) + '）</span>' : '')) +
      (r.src === 'new' ? ' <span style="font-size:var(--fs-xs);color:var(--gold2)">新增</span>' : '') +
      catSzTag(r) + catFeatBadge(r) + (feat && firstOfCourse && (r.cat || '') !== CAT_FEATCAT ? ' <span class="muted" style="font-size:var(--fs-xs)">平常在「' + catEsc(r.cat || '沒分類') + '」</span>' : '') +
      (firstOfCourse ? (function(d){ return d.txt ? '<div style="font-size:var(--fs-xs);color:var(--gold3);margin-top:3px">兩店不同：' + catEsc(d.txt) + '</div>' : '' })(catStoreDiff(r.name)) : '') +
      '<div style="white-space:nowrap;margin-top:4px">' + CAT_STORES.map(function(s){ var y = catHasStore(r, s[0]);
        return '<button type="button" class="btn-sm" aria-pressed="' + y + '" style="margin-right:4px;' + (y ? 'background:var(--green-soft);color:var(--green2);border-color:var(--green-line)' : 'background:var(--bg3);color:var(--text3);border-color:var(--border)') + '" onclick="catToggleStore(\'' + r.id + '\',\'' + s[0] + '\')">' + (y ? '✓' : '') + s[1] + '</button>' }).join('') + '</div></td>' +
      (catIsLegacy(r) ? '<td colspan="4" class="muted" style="font-size:var(--fs-xs)">舊的價格別列（試算表 ' + (r.price ? r.price.toLocaleString() : '—') + '）・價格請看「單次原價」那一列</td>' :
      span[r.id] === 0 ? '' :
      '<td' + rs + ' style="text-align:right">' + (r.pOrig ? r.pOrig.toLocaleString() :
        (r.price ? '<span class="muted" style="font-size:var(--fs-xs)" title="試算表原本的價格，預約頁現在還是收這個">試算表 ' + r.price.toLocaleString() + '</span>' : '<span class="muted">—</span>')) + '</td>' +
      '<td' + rs + ' style="text-align:right">' + (r.pMember ? r.pMember.toLocaleString() : '<span class="muted">—</span>') + '</td>' +
      '<td' + rs + ' style="text-align:right">' + (r.pFirst ? r.pFirst.toLocaleString() : '<span class="muted">—</span>') + '</td>' +
      '<td' + rs + ' style="text-align:right;font-size:var(--fs-sm)">' + catEarlyState(r) + '</td>') +
      '<td style="text-align:center"><button type="button" class="btn-sm" style="white-space:nowrap;' + (off ? 'background:var(--bg3);color:var(--text3);border-color:var(--border)' : 'background:var(--green-soft);color:var(--green2);border-color:var(--green-line)') + '" title="點一下切換上架／下架" onclick="catToggleOn(\'' + r.id + '\')">' + (off ? '下架中' : '上架中') + '</button></td>' +
      '<td style="text-align:center">' + (!firstOfCourse ? '' : '<button type="button" class="btn-sm" aria-pressed="' + live + '" style="white-space:nowrap;' + (live ? 'background:#FFF4E0;color:#8A5A00;border-color:#E8C874' : 'background:var(--bg3);color:var(--text3);border-color:var(--border)') + '" title="整門課一起。設成主打：從今天到這個月底；再點一次就拿掉" onclick="catToggleFeat(\'' + r.id + '\')">' + (live ? '⭐ 主打' : '設主打') + '</button>') + '</td>' +
      '<td style="text-align:center">' + (!firstOfCourse ? '' : !catRows.some(function(x){ return x.name === r.name && catHasStore(x, 'flagship') }) ? '<span class="muted" title="簡易版只有旗艦店">—</span>' :
        (function(){ var y = catRows.some(function(x){ return x.name === r.name && catInAd(x) });
          return '<button type="button" class="btn-sm" aria-pressed="' + y + '" style="white-space:nowrap;' + (y ? 'background:var(--green-soft);color:var(--green2);border-color:var(--green-line)' : 'background:var(--bg3);color:var(--text3);border-color:var(--border)') + '" title="廣告用的簡易版預約頁要不要列這門課（整門課一起）" onclick="catToggleAd(\'' + r.id + '\')">' + (y ? '✓ 有' : '沒有') + '</button>' })()) + '</td>' +
      '<td>' + (catAddonsFor(r).length ? '<button class="btn-sm" style="white-space:nowrap" title="打開編輯視窗看加購項目" onclick="catOpen(\'' + r.id + '\')">' + catAddonsFor(r).length + ' 項</button>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (n ? '<button class="btn-sm" style="white-space:nowrap" onclick="catGoRecipe(\'' + r.id + '\')">' + n + ' 項</button>' : '<span class="muted">—</span>') + '</td>' +
      '<td><button class="btn-sm" style="white-space:nowrap" onclick="catOpen(\'' + r.id + '\')">編輯</button></td></tr>';
  });
  h += '</tbody></table></div>';
  if (!list.length) h += '<div class="empty">' + (catCatFilter === CAT_FEATCAT && !catFilter ? '目前沒有本月主打的課程。按上面「⭐ 只看本月主打」回到全部，再點課程的「設主打」。' : '找不到符合的課程') + '</div>';
  /* 搜尋框重畫後要接回去，不然每打一個字就掉焦點 */
  setTimeout(function(){
    var sb = document.getElementById('cat-search');
    if (sb) { sb.oninput = function(){ catFilter = this.value.trim(); var pos = this.selectionStart; renderCatalog(); setTimeout(function(){ var s2 = document.getElementById('cat-search'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos) } catch (e) {} } }, 0) } }
    var c1 = document.getElementById('cat-cat'); if (c1) c1.onchange = function(){ catCatFilter = this.value; renderCatalog() };
    var c2 = document.getElementById('cat-on'); if (c2) c2.onchange = function(){ catOnFilter = this.value; renderCatalog() };
    var bx = document.getElementById('cat-tblbox'); if (bx) { bx.ondragover = catDragOver; bx.ondrop = catDrop; bx.ondragleave = function(e){ if (!bx.contains(e.relatedTarget)) catDropClear() } }
  }, 0);
  return h;
}

/* 清單上直接點「上架中／下架中」立刻切換（價格別課程三列一起） */
async function catToggleOn(id){
  if (catBusy) return;
  var r = catRows.find(function(x){ return x.id === id }); if (!r) return;
  var to = r.on === false, targets = catIsTier(r) ? catRows.filter(function(x){ return x.name === r.name && catIsTier(x) }) : [r];
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    await Promise.all(targets.map(function(x){ return catFb('PATCH', '/courseCatalog/rows/' + x.id, { on: to, updatedAt: now, updatedBy: by }) }));
    targets.forEach(function(x){ x.on = to; x.updatedAt = now; x.updatedBy = by });
    await catLog('toggle', { id: r.id, name: r.name, spec: r.spec }, { on: !to }, { on: to, rows: targets.length });
    renderCatalog();
    catToast((to ? '已上架「' : '已下架「') + r.name + (catIsTier(r) ? '' : (r.spec ? '（' + r.spec + '）' : '')) + '」　' + (catIsLive() ? '客人約 1 分鐘內' + (to ? '看得到' : '看不到') : '（客人還看不到：預約頁還沒切換到這裡）'));
  } catch (err) { alert('切換失敗：' + err.message) } finally { catBusy = false }
}
/* 簡易版（廣告用預約頁 ?go=ad，2026-12-14）：rows/{id}/ad，整門課一起開關，只影響簡易版，不動正式預約頁和價格。
   還沒點過的課照預設：本月主打＋選圖繪畫。伺服器 catalogNormalize 的 ad 是同一條，改這裡要一起改。 */
function catInAd(r){ return typeof r.ad === 'boolean' ? r.ad : (catFeatOn(r) || /選圖/.test(r.name || '')) }
async function catToggleAd(id){
  if (catBusy) return;
  var r = catRows.find(function(x){ return x.id === id }); if (!r) return;
  var targets = catRows.filter(function(x){ return x.name === r.name }), from = targets.some(catInAd), to = !from;
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    await Promise.all(targets.map(function(x){ return catFb('PATCH', '/courseCatalog/rows/' + x.id, { ad: to, updatedAt: now, updatedBy: by }) }));
    targets.forEach(function(x){ x.ad = to; x.updatedAt = now; x.updatedBy = by });
    await catLog('ad', { id: r.id, name: r.name }, { ad: from }, { ad: to, rows: targets.length });
    renderCatalog();
    catToast('「' + r.name + '」' + (to ? '已放進' : '已從') + '簡易版' + (to ? '' : '拿掉') + '　' + (to && !targets.some(function(x){ return x.on !== false }) ? '（但這門課是下架中，要先上架客人才看得到）' : '客人約 1 分鐘內更新'));
  } catch (err) { alert('切換失敗：' + err.message) } finally { catBusy = false }
}
/* 分類改名：這個分類底下所有列一起改（預約頁的分頁名稱就是分類） */
async function catRenameCat(enc){
  if (catBusy) return;
  var oldN = decodeURIComponent(enc), nn = prompt('把分類「' + oldN + '」改名成：', oldN);
  if (nn === null) return; nn = nn.trim();
  if (!nn || nn === oldN) return;
  if (catRows.some(function(r){ return (r.cat || '') === nn })) { alert('已經有叫「' + nn + '」的分類了。要把課程搬過去，請編輯課程、把「分類」改成那個。'); return }
  var rows = catRows.filter(function(r){ return (r.cat || '') === oldN });
  if (!confirm('把分類「' + oldN + '」（' + rows.length + ' 列）改名成「' + nn + '」嗎？預約頁的分頁名稱會跟著變。')) return;
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    for (var i = 0; i < rows.length; i += 10) {
      await Promise.all(rows.slice(i, i + 10).map(function(r){ return catFb('PATCH', '/courseCatalog/rows/' + r.id, { cat: nn, updatedAt: now, updatedBy: by }) }));
    }
    rows.forEach(function(r){ r.cat = nn; r.updatedAt = now; r.updatedBy = by });
    if (catClosed[oldN]) { delete catClosed[oldN]; catClosed[nn] = 1; catSaveClosed() }
    await catLog('renameCat', { id: '', name: oldN + ' → ' + nn }, null, { count: rows.length });
    catSortRows(); renderCatalog();
  } catch (err) { alert('改名失敗：' + err.message + '（畫面會重新讀取）'); catRows = null; renderCatalog() } finally { catBusy = false }
}

/* ── 拖移排序（2026-10-13）──────────────────────────
   拖的單位是「一門課」（它所有規格列一起走）或「一個分類」。放開後把全部列重新編號：
   ord（整張表的先後，10、20、30…）、sort（這門課在分類裡排第幾，1、2、3…，預約頁用這個排）。
   只寫有變動的列，每列單獨 PATCH。 */
var catDrag = null;
function catDragStart(ev, kind, key, cat){
  catDrag = { kind: kind, key: decodeURIComponent(key), cat: decodeURIComponent(cat || ''), drop: null };
  try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', key) } catch (e) {}
  var tr = ev.target.closest && ev.target.closest('tr'); if (tr && ev.dataTransfer.setDragImage) ev.dataTransfer.setDragImage(tr, 16, 12);
}
function catDragEnd(){ catDrag = null; catDropClear() }
function catDropClear(){
  var bx = document.getElementById('cat-tblbox'); if (!bx) return;
  Array.prototype.forEach.call(bx.querySelectorAll('.cat-ins-before,.cat-ins-after'), function(t){ t.classList.remove('cat-ins-before'); t.classList.remove('cat-ins-after') });
}
function catDropTarget(ev){
  if (!catDrag) return null;
  var bx = document.getElementById('cat-tblbox'); if (!bx) return null;
  var tr = ev.target.closest ? ev.target.closest('tr[data-k]') : null; if (!tr) return null;
  var ec = tr.getAttribute('data-cat'), cat = decodeURIComponent(ec || ''), rows, key;
  if (catDrag.kind === 'cat') {
    if (cat === catDrag.key) return null;
    rows = bx.querySelectorAll('tr[data-cat="' + ec + '"]'); key = cat;
  } else {
    if (tr.getAttribute('data-k') !== 'course' || cat !== catDrag.cat) return null;
    var ecn = tr.getAttribute('data-course'); key = decodeURIComponent(ecn || '');
    if (key === catDrag.key) return null;
    rows = bx.querySelectorAll('tr[data-k="course"][data-cat="' + ec + '"][data-course="' + ecn + '"]');
  }
  var first = rows[0], last = rows[rows.length - 1], top = first.getBoundingClientRect().top, bot = last.getBoundingClientRect().bottom;
  return { key: key, after: ev.clientY > (top + bot) / 2, first: first, last: last };
}
function catDragOver(ev){
  if (!catDrag) return;
  var bx = document.getElementById('cat-tblbox'), rc = bx.getBoundingClientRect();
  if (ev.clientY < rc.top + 50) bx.scrollTop -= 18; else if (ev.clientY > rc.bottom - 50) bx.scrollTop += 18;   /* 快到邊邊就自動捲動 */
  var t = catDropTarget(ev); catDropClear();
  if (!t) { catDrag.drop = null; return }
  ev.preventDefault(); try { ev.dataTransfer.dropEffect = 'move' } catch (e) {}
  (t.after ? t.last : t.first).classList.add(t.after ? 'cat-ins-after' : 'cat-ins-before');
  catDrag.drop = { key: t.key, after: t.after };
}
function catDrop(ev){
  if (!catDrag) return;
  ev.preventDefault();
  var t = catDropTarget(ev) || null, d = t ? { key: t.key, after: t.after } : catDrag.drop, src = catDrag; catDrag = null; catDropClear();
  if (d) catReorder(src.kind, src.key, src.cat, d.key, d.after);
}
async function catReorder(kind, srcKey, cat, dstKey, after){
  if (catBusy) return;
  var cats = [], cm = {};
  catRows.forEach(function(r){
    var c = r.cat || '';
    if (!cm[c]) { cm[c] = { cat: c, courses: [], cmap: {} }; cats.push(cm[c]) }
    var g = cm[c]; if (!g.cmap[r.name]) { g.cmap[r.name] = { name: r.name, rows: [] }; g.courses.push(g.cmap[r.name]) }
    g.cmap[r.name].rows.push(r);
  });
  var move = function(arr, keyOf, a, b){
    var ia = arr.findIndex(function(x){ return keyOf(x) === a }), ib = arr.findIndex(function(x){ return keyOf(x) === b });
    if (ia < 0 || ib < 0) return false;
    var it = arr.splice(ia, 1)[0]; ib = arr.findIndex(function(x){ return keyOf(x) === b });
    arr.splice(after ? ib + 1 : ib, 0, it); return true;
  };
  if (kind === 'cat') { if (!move(cats, function(g){ return g.cat }, srcKey, dstKey)) return }
  else { if (!cm[cat] || !move(cm[cat].courses, function(c){ return c.name }, srcKey, dstKey)) return }
  var seq = [], n = 0;
  cats.forEach(function(g){ g.courses.forEach(function(co, ci){ co.rows.forEach(function(r){ seq.push({ r: r, ord: (++n) * 10, sort: ci + 1 }) }) }) });
  var changed = seq.filter(function(x){ return (+x.r.ord || 0) !== x.ord || (+x.r.sort || 0) !== x.sort });
  if (!changed.length) return;
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    for (var i = 0; i < changed.length; i += 10) {
      await Promise.all(changed.slice(i, i + 10).map(function(x){
        return catFb('PATCH', '/courseCatalog/rows/' + x.r.id, { ord: x.ord, sort: x.sort, updatedAt: now, updatedBy: by });
      }));
    }
    changed.forEach(function(x){ x.r.ord = x.ord; x.r.sort = x.sort; x.r.updatedAt = now; x.r.updatedBy = by });
    await catLog('reorder', { id: '', name: (kind === 'cat' ? '分類 ' : '課程 ') + srcKey }, null, { kind: kind, src: srcKey, dst: dstKey, after: !!after, changed: changed.length });
    catSortRows(); renderCatalog();
  } catch (err) {
    alert('排序沒有存好：' + err.message + '\n（可能有一部分已經存了，畫面會重新讀取一次。）');
    catRows = null; renderCatalog();
  } finally { catBusy = false }
}

/* ── 編輯 ── */
function catNew(){
  var mx = 0; catRows.forEach(function(r){ if ((+r.ord || 0) > mx) mx = +r.ord });
  catEdit = { id: 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), _new: true, orig: null,
    row: { cat: catCatFilter === CAT_FEATCAT ? '' : catCatFilter || '', name: '', spec: '', desc: '', dur: '', price: 0, pMember: 0, pFirst: 0, pOrig: 0, early: 0, earlyUntil: '',
      pair: 0, img: '', on: true, sort: 99, minAge: 0, multi: false, addon: '', seats: 0, hourly: 0 }, ord: mx + 10 };
  catDrawModal();
}
/* 一門課只有一個編輯畫面：不管從哪個尺寸點進來，所有尺寸都在 ② 一起改，從哪個點進來就捲到哪個 */
function catOpen(id){
  var r = catRows.find(function(x){ return x.id === id }); if (!r) return;
  if (!catIsTier(r)) {
    var l = catSizeRows(r.name), bs = l.find(function(x){ return x.up !== true }) || l[0];
    if (bs.id !== r.id) { catOpen(bs.id); var it = document.querySelector('#cf-sz [data-sz="' + r.id + '"]'); if (it) { it.style.borderColor = 'var(--gold)'; it.scrollIntoView({ block: 'center' }) } return }
  }
  catEdit = { id: id, _new: false, orig: JSON.parse(JSON.stringify(r)), row: JSON.parse(JSON.stringify(r)) };
  catDrawModal();
}
function catCloseModal(){ document.getElementById('cat-modal').style.display = 'none'; catEdit = null }
function catFld(lb, inner, tip){
  return '<div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:9px;flex-wrap:wrap"><label style="width:104px;color:var(--text2);font-size:var(--fs-sm);padding-top:7px">' + lb +
    '</label><div style="flex:1 1 240px">' + inner + (tip ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:3px">' + tip + '</div>' : '') + '</div></div>';
}
function catIn(id, v, type, w, ro, ph){
  return '<input id="' + id + '" type="' + (type || 'text') + '" value="' + catEsc(v == null ? '' : v) + '"' + (ro ? ' readonly style="background:var(--bg3);' : ' style="') +
    'width:' + (typeof w === 'string' ? w : (w || 260) + 'px') + ';max-width:100%;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);box-sizing:border-box"' +
    (type === 'number' ? ' min="0" step="1" onwheel="this.blur()"' : '') + (ph ? ' placeholder="' + catEsc(ph) + '"' : '') + '>';
}
function catCatSel(){
  var sel = document.getElementById('cf-catsel'), inp = document.getElementById('cf-cat');
  if (sel && inp) { inp.style.display = sel.value === '__new__' ? 'block' : 'none'; if (sel.value === '__new__') inp.focus() }
}
/* 編輯視窗版面：短欄位兩個並排（手機窄螢幕自動變一排） */
var CAT_CSS = '<style>.cg{display:grid;grid-template-columns:1fr 1fr;gap:10px 20px;margin-bottom:12px}.cg>div>label.cl{display:block;font-size:var(--fs-sm);color:var(--text2);margin-bottom:4px}' +
  '.cg .ct{font-size:var(--fs-xs);color:var(--text3);margin-top:3px;line-height:1.5}.cg input[type=text],.cg input[type=number],.cg input[type=date],.cg select,.cg textarea{width:100%;box-sizing:border-box}' +
  '.cstep{border:1px solid var(--border);border-radius:14px;margin:0 0 16px;overflow:hidden}.cstep>.cst{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--gold-soft);padding:11px 14px}.cstep>.cst>i{font-style:normal;flex:none;width:28px;height:28px;line-height:28px;border-radius:50%;background:var(--gold);color:#fff;text-align:center;font-weight:700}' +
  '.cstep>.cst>b{font-size:var(--fs-md)}.cstep>.cst>span{font-size:var(--fs-xs);color:var(--text2)}.cstep>.csb{padding:14px}.cask{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:var(--fs-sm)}.citem{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:8px}.citem .cih{display:flex;gap:8px;align-items:center;flex-wrap:wrap}' +
  '.cchip{border:1px solid var(--border);background:#fff;color:var(--text3);border-radius:16px;padding:5px 12px;font-size:var(--fs-sm);font-family:inherit;cursor:pointer}.cchip.on{background:var(--green-soft);border-color:var(--green-line);color:var(--green2);font-weight:600}.cform{background:var(--bg3);border-radius:10px;padding:12px 14px;margin-bottom:8px}' +
  '.szg{border:1.5px solid var(--gold-line);border-radius:12px;margin-bottom:12px;overflow:hidden}.szh{background:var(--gold-soft);padding:8px 12px;font-size:var(--fs-lg);color:var(--gold3)}.cg2{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;margin-bottom:10px}.cg2>div>label.cl{display:block;font-size:var(--fs-sm);color:var(--text2);margin-bottom:4px}.cg2 .ct{font-size:var(--fs-xs);color:var(--text3);margin-top:3px}.szr{display:grid;grid-template-columns:3fr 2fr;gap:8px}' +
  '.csec{border-top:1px solid var(--border);margin:16px 0 10px;padding-top:12px;font-size:var(--fs-sm);font-weight:600}@media(max-width:620px){.cg{grid-template-columns:1fr}}</style>';
function catCell(lb, inner, tip, wide){ return '<div' + (wide ? ' style="grid-column:1/-1"' : '') + '><label class="cl">' + lb + '</label>' + inner + (tip ? '<div class="ct">' + tip + '</div>' : '') + '</div>' }
function catGrid(){ return '<div class="cg">' + Array.prototype.join.call(arguments, '') + '</div>' }
function catStep(n, title, sub, body){ return '<div class="cstep"><div class="cst"><i>' + n + '</i><b>' + title + '</b><span>' + sub + '</span></div><div class="csb">' + body + '</div></div>' }
function catDrawModal(){
  var e = catEdit, r = e.row, lockSpec = !e._new && catIsTier(r), nRec = !e._new ? catRecipeCount(e.orig) : 0;
  var cats = []; catRows.forEach(function(x){ if (cats.indexOf(x.cat) < 0) cats.push(x.cat) });
  var kind = !e._new && catIsLegacy(r) ? 'legacy' : !e._new && catIsBase(r) ? 'base' : 'normal';
  var sty = 'padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)';
  var W = '100%';
  var full = kind !== 'legacy', hasUp = full && kind === 'normal', szOn = hasUp && !e._new, step = 0;
  if (szOn) catSzInit(); else e.sz = null;
  var anyOn = szOn ? catSizeRows(r.name).some(function(x){ return x.on !== false }) : r.on !== false;
  var h = CAT_CSS + '<h3 style="margin:0 0 10px">' + (e._new ? '新增課程' : catEsc(r.name) + (kind === 'legacy' ? '（' + catEsc(r.spec) + '）' : '')) + '</h3>' +
    '<label style="display:flex;align-items:center;gap:10px;margin:0 0 14px;padding:10px 12px;border-radius:10px;background:var(--bg3);font-size:var(--fs-md);cursor:pointer"><input type="checkbox" id="cf-on" style="width:18px;height:18px"' + (szOn ? ' onchange="catSzAll(this.checked)"' : '') + (anyOn ? ' checked' : '') + '> <b>上架這門課</b><span class="muted" style="font-size:var(--fs-sm)">（勾起來客人才看得到、才能預約）</span></label>';
  var s1 = catGrid(
    catCell('分類', '<select id="cf-catsel" onchange="catCatSel()" style="' + sty + '">' +
      (!r.cat ? '<option value="" selected disabled>請選擇分類…</option>' : '') +
      cats.map(function(c){ return '<option value="' + catEsc(c) + '"' + (c === r.cat ? ' selected' : '') + '>' + catEsc(c || '（沒分類）') + '</option>' }).join('') +
      '<option value="__new__">＋ 新增分類…</option></select>' +
      '<input id="cf-cat" type="text" placeholder="輸入新的分類名稱" style="display:none;margin-top:6px;' + sty + '">', '要新開分類，選最下面'),
    szOn ? '' : catCell('時間', catDurSel('cf-dur', r.dur)),
    catCell('課程名稱', catIn('cf-name', r.name, 'text', W), !e._new ? '同一門課的所有規格會一起改名' : ''),
    szOn ? '' : catCell('尺寸／規格', catIn('cf-spec', r.spec, 'text', W, lockSpec, '例：3F、A5、30x30cm'), lockSpec ? '價格別列，規格不能改' : '有好幾種的，先填最小的那個；只有一種可以留空'),
    catCell('說明', '<textarea id="cf-desc" rows="2" style="' + sty + ';font-family:inherit">' + catEsc(r.desc) + '</textarea>', '', true));
  if (!szOn) s1 += '<div class="csec">價格</div>';
  var oldLine = !e._new ? '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:6px">試算表原本的價格（舊價格，只當對照）：<b>' + (r.price ? 'NT$' + r.price.toLocaleString() : '—') + '</b>' + (catIsLive() ? '' : '　預約頁現在還是收這個。') + '</div>' : '';
  if (kind === 'legacy') {
    s1 += '<div class="card" style="background:#fbf6e8;border-color:var(--gold-line);font-size:var(--fs-sm);line-height:1.8;margin-bottom:10px">這一列（' + catEsc(r.spec) + '）是舊的價格別列，只是為了對應「課程用料」才留著。<br>' +
      '<b>「' + catEsc(r.name) + '」的三個價格（原價／初次體驗價／會員價）請填在「單次原價」那一列。</b>' +
      (catTierRows(r).base ? '<br><button type="button" class="btn btn-gold btn-sm" style="margin-top:8px" onclick="catOpen(\'' + catTierRows(r).base.id + '\')">前往「單次原價」那一列編輯價格</button>' : '') + '</div>' + oldLine;
  } else if (!szOn) {
    if (kind === 'base') s1 += '<div class="card" style="background:var(--green-soft);border-color:var(--green-line);font-size:var(--fs-sm);line-height:1.8;margin-bottom:10px">「' + catEsc(r.name) + '」的三個價格都填在這一列：原價、初次體驗價、會員價。' +
      '</div>';
    s1 += catGrid(
      catCell('原價', catIn('cf-po', r.pOrig || '', 'number', W) +
        (kind === 'normal' && r.price > 0 ? '<button type="button" class="btn btn-outline btn-sm" style="margin-top:6px" onclick="catFillOrig()">帶入試算表價格 ' + r.price.toLocaleString() + '</button>' : ''),
        '一般客人付的價'),
      catCell('會員價（優惠價）', catIn('cf-pm', r.pMember || '', 'number', W), '會員付的價（活動課的優惠價也填這裡）'),
      catCell('初次體驗價（選填）', catIn('cf-pf', r.pFirst || '', 'number', W), '第一次來的客人；留空＝同會員價'),
      catCell('兩人價（選填）', catIn('cf-pair', r.pair || '', 'number', W), '兩人同行的總價'),
      catCell('早鳥價（選填）', catIn('cf-early', r.early || '', 'number', W), '截止日前所有人都付這個價'),
      catCell('早鳥截止', catIn('cf-until', r.earlyUntil, 'date', W), '最後一天（含當天）'));
    s1 += '<div id="cf-preview" style="background:var(--bg3);border-radius:10px;padding:10px 12px;font-size:var(--fs-sm);line-height:1.9;margin:4px 0 10px"></div>' + oldLine;
  }
  h += catStep(++step, '課程內容', szOn ? '' : hasUp ? '其他大小存好以後在 ② 加' : '', s1);
  var later = '<div class="muted" style="font-size:var(--fs-sm)">先填好 ① 按最下面的「儲存，繼續設定」，存好就可以接著設。</div>';
  if (hasUp) h += catStep(++step, '有哪些大小？各多少錢？', '家長先選大小，再選同價的尺寸', e._new ? later : '<div id="cf-sz"></div>');
  if (kind !== 'legacy') h += catStep(++step, '兩間店各有哪些尺寸？', '兩店都開的課，畫面、價格、時間都一樣', e._new ? later : '<div id="cf-stores"></div>');
  if (full) h += catStep(++step, '要不要加購？', '加內容、急件；可以指定哪個尺寸才有', e._new ? later : '<div id="cf-addons"></div>');
  h += catStep(++step, '上課前要先告訴客人的事', '顯示在預約頁的課程卡片和最後確認；所有尺寸共用', catGrid(
    catCell('超時費', '<textarea id="cf-over" rows="3" placeholder="例：超過製作時間，每 30 分鐘加收 ＿＿ 元" style="' + sty + ';font-family:inherit">' + catEsc(r.over || catOver) + '</textarea>', catOver ? (r.over && r.over !== catOver ? '這門課自己的寫法。清空＝改回共用的：「' + catEsc(catOver) + '」' : '現在顯示的是每門課共用的；在這裡改，只會改這一門課') : '留空＝不顯示。每門課都一樣的話，到「📝 預約頁文字與訂金」填一次就好'),
    catCell('備註', '<textarea id="cf-note" rows="3" placeholder="例：作品要乾燥兩天，當天不能帶走" style="' + sty + ';font-family:inherit">' + catEsc(r.note || '') + '</textarea>', '留空＝不顯示。製作時間請填上面的「時長」')));
  /* 主打檔期（2026-12-22）：檔期內搬到預約頁「每月主打」那區、沒買方案的人一律收會員價（不看上過沒） */
  if (kind !== 'legacy') h += catStep(++step, '主打檔期', '所有尺寸一起套用', '<div id="cf-feat"></div>');
  var sameN = catRows.filter(function(x){ return x.name === r.name }).length;
  h += catStep(++step, '圖片與其他', '', catGrid(
    catCell('課程圖片',
      '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><div id="cf-imgpv" style="width:96px;height:72px;border-radius:8px;background:var(--bg3) center/cover no-repeat;border:1px solid var(--border);flex:none' + (r.img ? ';background-image:' + catBgUrl(r.img) : '') + '"></div>' +
      '<div style="flex:1 1 220px;min-width:0"><label class="btn btn-outline btn-sm" style="cursor:pointer">上傳圖片<input type="file" accept="image/*" style="display:none" onchange="catPickImg(this)"></label> ' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="catClearImg()">清除</button><div id="cf-imgst" class="muted" style="font-size:var(--fs-xs);margin-top:4px"></div>' +
      '<input id="cf-img" type="text" value="' + catEsc(r.img || '') + '" placeholder="或直接貼圖片網址" oninput="catImgPv()" style="margin-top:6px;' + sty + ';font-size:var(--fs-sm)"></div></div>' +
      (sameN > 1 ? '<label style="display:block;font-size:var(--fs-sm);margin-top:6px"><input type="checkbox" id="cf-imgall" checked> 同一門課的所有規格都用這張（共 ' + sameN + ' 列）</label>' : ''),
      '上傳會自動縮小成手機用的大小', true),
    catCell('最小年齡', catIn('cf-age', r.minAge || '', 'number', W)),
    catCell('可加堂', '<select id="cf-multi" style="' + sty + '"><option value="N"' + (r.multi ? '' : ' selected') + '>否</option><option value="Y"' + (r.multi ? ' selected' : '') + '>是</option></select>'),
    catCell('佔位', catIn('cf-seats', r.seats || '', 'number', W), '佔幾個位子（地毯填 3）'),
    catCell('計時', catIn('cf-hourly', r.hourly || '', 'number', W), '每小時多少錢（計時課才填）')));
  h += '<div style="position:sticky;bottom:0;background:#fff;padding:12px 0 4px;margin-top:14px;border-top:1px solid var(--border);display:flex;gap:8px;flex-wrap:wrap;z-index:5"><button class="btn btn-gold" id="cf-save" onclick="catSave()" style="min-width:110px">' + (e._new ? '儲存，繼續設定' : '儲存') + '</button>' +
    '<button class="btn btn-outline" onclick="catCancel()">取消</button>' +
    (e._new ? '' : (function(){
      var n = catRows.filter(function(x){ return x.name === e.orig.name }).length;
      return '<span style="margin-left:auto"><button class="btn btn-del" onclick="catDelete(true)">' + (n > 1 ? '刪除整門課（' + n + ' 個尺寸）' : '刪除這門課') + '</button></span>';
    })()) + '</div>';
  document.getElementById('cat-modal-body').innerHTML = h;
  ['cf-po', 'cf-pm', 'cf-pf', 'cf-early', 'cf-until', 'cf-pair'].forEach(function(id){ var x = document.getElementById(id); if (x) { x.oninput = catPreview; x.onchange = catPreview } });
  catPreview();
  e.featP = catFeatRaw(r); catFeatDraw();
  catAddonEdit = null; catDelAsk = ''; catSzDraw(); catStoreDraw(); catAddonDraw();
  /* 換到另一個尺寸／課程時捲回最上面，不然停在原位、畫面又很像，會以為按了沒反應；同一筆重畫就留在原地 */
  var md = document.getElementById('cat-modal'); md.style.display = 'block';
  if (catDrawnId !== e.id) { catDrawnId = e.id; md.scrollTop = 0 }
}
var catDrawnId = '';
function catBgUrl(u){ return "url('" + String(u).replace(/'/g, '%27') + "')" }
function catImgPv(){
  var pv = document.getElementById('cf-imgpv'), v = document.getElementById('cf-img'); if (!pv || !v) return;
  pv.style.backgroundImage = /^https?:\/\//.test(v.value.trim()) ? catBgUrl(v.value.trim()) : '';
}
function catClearImg(){
  var v = document.getElementById('cf-img'); if (v) v.value = '';
  catImgPv(); var st = document.getElementById('cf-imgst'); if (st) st.textContent = '已清除，記得按「儲存」';
}
/* 課程圖片：縮到最長邊 720px、轉 JPEG（大約 40～100KB），再傳 Cloudinary。手機載入才不會慢 */
function catPickImg(inp){
  var f = inp.files && inp.files[0]; if (!f) return;
  var st = document.getElementById('cf-imgst'); st.textContent = '處理圖片中…';
  var rd = new FileReader();
  rd.onload = function(){
    var im = new Image();
    im.onload = async function(){
      var k = Math.min(1, 720 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
      var data = cv.toDataURL('image/jpeg', .82), kb = Math.round(data.length * .75 / 1024);
      try {
        st.textContent = '上傳中…（' + kb + ' KB）';
        var j = await staffApi('/staff/catalog/img', { id: catEdit.id, dataUrl: data });
        document.getElementById('cf-img').value = j.url; catImgPv();
        st.textContent = '✅ 已上傳（' + kb + ' KB），記得按下面的「儲存」';
      } catch (e) { st.textContent = '❌ ' + e.message }
    };
    im.onerror = function(){ st.textContent = '❌ 這個檔案打不開' };
    im.src = rd.result;
  };
  rd.readAsDataURL(f);
}
function catFillOrig(){
  var e = catEdit; if (!e || !(e.row.price > 0)) return;
  document.getElementById('cf-po').value = e.row.price; catPreview();
}
/* 三列式課程：原價←單次原價那列、初次體驗價←體驗價那列、會員價←會員價那列（都是試算表原本的價格） */
function catFillTier(){
  var e = catEdit; if (!e) return;
  var t = catTierRows(e.row), set = function(id, v){ var x = document.getElementById(id); if (x && v > 0) x.value = v };
  set('cf-po', (t.base || e.row).price); set('cf-pf', t.first && t.first.price); set('cf-pm', t.member && t.member.price);
  catPreview();
}
/* 編輯視窗裡的「家長會看到什麼」：邊填邊更新，不用自己想像 */
function catPreview(){
  var el = document.getElementById('cf-preview'); if (!el) return;
  var v = function(id){ var x = document.getElementById(id); return x ? x.value : '' };
  var po = catNum(v('cf-po')), pm = catNum(v('cf-pm')), pf = catNum(v('cf-pf')), eb = catNum(v('cf-early')), un = catDay(v('cf-until')), pr = catNum(v('cf-pair'));
  var f = function(n){ return '<b>NT$' + n.toLocaleString() + '</b>' }, bad = function(t){ return '<span style="color:var(--red)">' + t + '</span>' }, sv = function(n){ return po > n ? '（省 ' + (po - n).toLocaleString() + '）' : '　' + bad('沒有比原價低') }, L = [];
  L.push('<div style="font-weight:600;margin-bottom:2px">家長會看到：</div>');
  L.push(po ? '・課程卡片先顯示：' + f(po) + '（原價）' : '・' + bad('還沒填原價'));
  if (po) {
    L.push(pm ? '・會員：' + f(pm) + sv(pm) : '・會員：沒有會員價，付原價');
    L.push(pf ? '・第一次上這門課的客人：' + f(pf) + sv(pf) : pm ? '・第一次上這門課的客人：' + f(pm) + '（跟會員價一樣）' : '・第一次上這門課的客人：付原價');
    L.push('・單次、來很多次的非會員：' + f(po));
  }
  if (eb && un) {
    var lo = Math.min.apply(null, [pm, pf].filter(function(n){ return n > 0 }).concat([po || 1e9]));
    L.push('・早鳥期間（到 ' + catMd(un) + '）：所有人 ' + f(eb) + '，過了自動恢復' + (po && eb >= po ? '　' + bad('早鳥價沒有比原價低') : '') +
      ((pm || pf) && eb > lo ? '　' + bad('早鳥價比會員價／體驗價還高，那些客人早鳥期間反而付比較多') : ''));
  } else if (eb || un) L.push('・' + bad('早鳥價和截止日要一起填'));
  if (pr) L.push('・兩人同行：2 位 ' + f(pr));
  el.innerHTML = L[0] + L.slice(1).join('<br>');
}
function catFormGet(){
  var g = function(id){ var x = document.getElementById(id); return x ? x.value : '' };
  var has = function(id){ return !!document.getElementById(id) };
  var o = catEdit.orig || catEdit.row || {};
  var num = function(id, k){ return has(id) ? catNum(g(id)) : (+o[k] || 0) };
  var sel = g('cf-catsel'), cat = sel === '__new__' ? catStr(g('cf-cat')) : catStr(sel);
  var z = null; if (catEdit.sz) { catSzRead(); z = catSzFlat().find(function(x){ return x.id === catEdit.id }) }
  var out = { cat: cat, name: catStr(g('cf-name')), spec: catStr(g('cf-spec')), desc: catStr(g('cf-desc')), dur: catStr(g('cf-dur')),
    pMember: num('cf-pm', 'pMember'), pFirst: num('cf-pf', 'pFirst'), pOrig: num('cf-po', 'pOrig'), early: num('cf-early', 'early'),
    earlyUntil: has('cf-until') ? catDay(g('cf-until')) : (o.earlyUntil || ''), pair: num('cf-pair', 'pair'), img: catStr(g('cf-img')),
    on: !!(document.getElementById('cf-on') || {}).checked, over: has('cf-over') ? catOverOwn(g('cf-over')) : (o.over || ''), note: has('cf-note') ? catStr(g('cf-note')) : (o.note || ''), sort: +o.sort || 99, minAge: parseInt(g('cf-age'), 10) || 0, up: false,
    multi: g('cf-multi') === 'Y', addon: has('cf-addon') ? catStr(g('cf-addon')) : (o.addon || ''), seats: catNum(g('cf-seats')), hourly: catNum(g('cf-hourly')) };
  if (z) ['spec', 'dur', 'on', 'earlyUntil'].concat(CAT_UP_P.map(function(p){ return p[0] })).forEach(function(k){ out[k] = z[k] });
  return out;
}
/* 用料掛在「課程名|規格」上。改名時把舊的用料複製到新名稱（舊的留著，不刪、不覆蓋新名稱已經有的）。
   用料存在 S.recipes（跟「課程用料」分頁同一份），複製完呼叫 save() 走原本的存檔流程。 */
function catRecipeCopy(oldKey, newKey){
  try {
    if (oldKey === newKey || typeof S === 'undefined' || !S.recipes) return 0;
    var src = S.recipes[oldKey]; if (!src || !src.items || !src.items.length) return 0;
    if (S.recipes[newKey] && S.recipes[newKey].items && S.recipes[newKey].items.length) return 0;
    S.recipes[newKey] = JSON.parse(JSON.stringify(src));
    return 1;
  } catch (e) { return 0 }
}
async function catSave(){
  if (catBusy || !catEdit) return;
  var v = catFormGet(), e = catEdit, adn = document.getElementById('ad-name'), adp = document.getElementById('ad-price');
  if (catAddonEdit && adn && catStr(adn.value) && (catNum(adp.value) || catAdRows().some(function(x){ return x.own }))) { alert('加購「' + catStr(adn.value) + '」還沒存。\n請先按「儲存這個加購」（不要的話按它旁邊的「取消」），再按最下面的「儲存」。'); adn.scrollIntoView({ block: 'center' }); return }
  if (!v.name) { alert('請填課程名稱'); return }
  if (!v.cat) { alert('請填分類'); return }
  if (!e.sz && !catPriceOk(v, '')) return;
  if (/drive\.google\.com|docs\.google\.com|googleusercontent\.com/.test(v.img) && v.img !== ((e.orig && e.orig.img) || '') &&
      !confirm('這張圖是 Google 雲端的連結。客人用手機開預約頁時，Google 雲端的圖載入比較慢，也可能被限流顯示不出來。\n\n建議改用「上傳圖片」按鈕。仍要這樣儲存嗎？')) return;
  var fch = catFeatRead(); if (fch === false) return;
  if (fch) {
    Object.assign(v, fch);
    if (!catFeatWarn(e.orig, Object.assign({}, e.orig || {}, v), v.name)) return;
  }
  var key = catKey(v);
  if (!e.sz && catRows.some(function(r){ return r.id !== e.id && catKey(r) === key })) { alert('已經有同名同規格的課程了：' + key); return }
  /* 改名：不能撞到另一門課的名字（會把兩門課併在一起）；同一門課有好幾個規格的，一起改 */
  if (!e._new && e.orig && v.name !== e.orig.name) {
    if (catRows.some(function(r){ return r.name === v.name && r.name !== e.orig.name })) { alert('已經有另一門課叫「' + v.name + '」了，請換一個名字。'); return }
    var sibN = catRows.filter(function(r){ return r.id !== e.id && r.name === e.orig.name }).length;
    var adN0 = (catAddons || []).filter(function(a){ return a.course === e.orig.name }).length;
    if (!confirm('要把課程名稱從「' + e.orig.name + '」改成「' + v.name + '」嗎？\n\n' + (sibN ? '這門課的其他 ' + sibN + ' 個規格也會一起改名。\n' : '') +
      '課程用料' + (adN0 ? '、' + adN0 + ' 個加購' : '') + '會自動跟著搬到新名稱。\n已經存在的舊預約不受影響（核銷時選新的課程名稱就好）。')) return;
  }
  catBusy = true;
  var btn = document.getElementById('cf-save'); if (btn) btn.disabled = true;
  try {
    var todo = e.sz ? await catSzPlan() : []; if (!todo) return;
    if (!e._new) {
      /* 寫之前確認這一筆沒被別人改過，改過就不蓋 */
      var cur = await catFb('GET', '/courseCatalog/rows/' + e.id + '/updatedAt');
      if ((cur || '') !== (e.orig.updatedAt || '')) { alert('這一筆剛剛被別人改過了，沒有儲存。請按「↻ 重新讀取」後再改。'); return }
    }
    var row = Object.assign({}, e.orig || {}, v, { id: e.id, updatedAt: new Date().toISOString(), updatedBy: catBy() });
    if (e.sz && e.ordTo) row.ord = e.ordTo;
    var oldName = e.orig ? e.orig.name : v.name, oldSpec = e.orig ? (e.orig.spec || '') : (v.spec || '');
    var nameChanged = !e._new && v.name !== oldName, specChanged = !e._new && (v.spec || '') !== oldSpec;
    var sibs = nameChanged ? catRows.filter(function(r){ return r.id !== e.id && r.name === oldName }) : [];
    if (e._new) {
      row.src = 'new'; row.ord = e.ord;
      var twin = catRows.find(function(r){ return r.name === row.name });
      row.store = twin ? (twin.store || 'flagship') : (catStoreFilter || 'flagship');
      if (twin && typeof twin.ad === 'boolean') row.ad = twin.ad;
      /* 新增的課排在分類最後；同名課的新規格就跟那門課排一起 */
      var sameC = catRows.find(function(r){ return r.name === row.name && (r.cat || '') === row.cat });
      row.sort = sameC ? sameC.sort : (catRows.filter(function(r){ return (r.cat || '') === row.cat }).reduce(function(m, r){ return Math.max(m, +r.sort || 0) }, 0) + 1);
    }
    await catFb('PUT', '/courseCatalog/rows/' + e.id, row);
    await catLog(e._new ? 'add' : 'edit', row, e.orig, row);
    /* 改名／改規格的連帶處理：用料（複製到新名稱，舊的留著不動）、加購、同一門課的其他規格 */
    if (nameChanged || specChanged) {
      var recCopied = 0, tt2 = new Date().toISOString();
      recCopied += catRecipeCopy(oldName + (oldSpec ? '|' + oldSpec : ''), catKey(row));
      for (var q2 = 0; q2 < sibs.length; q2++) {
        var sb = sibs[q2];
        await catFb('PATCH', '/courseCatalog/rows/' + sb.id, { name: v.name, updatedAt: tt2, updatedBy: catBy() });
        recCopied += catRecipeCopy(catKey(sb), v.name + (sb.spec ? '|' + sb.spec : ''));
        sb.name = v.name; sb.updatedAt = tt2; sb.updatedBy = catBy();
      }
      var adMoved = 0;
      for (var q3 = 0; q3 < (catAddons || []).length; q3++) {
        var ad = catAddons[q3], patch = null;
        if (nameChanged && ad.course === oldName) patch = { course: v.name };
        if (specChanged && oldSpec && ad.spec === oldSpec && (ad.course === oldName || ad.course === v.name)) patch = Object.assign(patch || {}, { spec: v.spec || '' });
        if (specChanged && oldSpec && Array.isArray(ad.specs) && ad.specs.indexOf(oldSpec) >= 0 && (ad.course === oldName || ad.course === v.name)) patch = Object.assign(patch || {}, { specs: ad.specs.map(function(x){ return x === oldSpec ? (v.spec || '') : x }) });
        if (patch) { patch.updatedAt = tt2; patch.updatedBy = catBy(); await catFb('PATCH', '/courseCatalog/addons/' + ad.id, patch); Object.assign(ad, patch); adMoved++ }
      }
      if (recCopied && typeof save === 'function') save();
      await catLog('rename', { id: e.id, name: oldName, spec: oldSpec }, { name: oldName, spec: oldSpec }, { name: v.name, spec: v.spec || '', siblings: sibs.length, recipesCopied: recCopied, addonsMoved: adMoved });
    }
    var i = catRows.findIndex(function(r){ return r.id === e.id });
    if (i >= 0) catRows[i] = row; else catRows.push(row);
    /* 圖片套用到同一門課的其他規格（預約頁用的是這門課第一個規格那列的圖，全部放一樣最保險） */
    var all = document.getElementById('cf-imgall');
    if (all && all.checked && v.img !== ((e.orig && e.orig.img) || '')) {
      var oldName = e.orig ? e.orig.name : v.name, others = catRows.filter(function(r){ return r.id !== e.id && r.name === oldName && (r.img || '') !== v.img });
      var tt = new Date().toISOString();
      for (var q = 0; q < others.length; q++) {
        await catFb('PATCH', '/courseCatalog/rows/' + others[q].id, { img: v.img, updatedAt: tt, updatedBy: catBy() });
        others[q].img = v.img; others[q].updatedAt = tt; others[q].updatedBy = catBy();
      }
      if (others.length) await catLog('imgAll', { id: e.id, name: v.name }, null, { img: v.img, count: others.length });
    }
    /* 主打檔期、超時費、備註、分類、說明、年齡、佔位是整門課共用的：這次有改到，才一起寫到其他尺寸 */
    var shared = {}, o0 = e.orig || {};
    {
      if (fch) Object.assign(shared, fch);
      ['over', 'note'].concat(e.orig ? ['cat', 'desc', 'minAge', 'multi', 'seats', 'hourly'] : []).forEach(function(k){ if ((o0[k] || '') !== (v[k] || '')) shared[k] = v[k] });
    }
    if (Object.keys(shared).length) {
      var mates = catRows.filter(function(r){ return r.id !== e.id && r.name === v.name }), t3 = new Date().toISOString();
      for (var m1 = 0; m1 < mates.length; m1++) {
        var pt = Object.assign({}, shared, { updatedAt: t3, updatedBy: catBy() });
        await catFb('PATCH', '/courseCatalog/rows/' + mates[m1].id, pt); Object.assign(mates[m1], pt);
      }
      if (mates.length) await catLog('sharedAll', { id: e.id, name: v.name }, null, Object.assign({ count: mates.length }, shared));
    }
    await catSzWrite(todo, row); catSzCopyMat(row.name);
    catSortRows(); catCloseModal(); renderCatalog(); catToast(catSavedMsg());
    /* 新課程、或剛加的尺寸還沒對到材料：留在這頁接著選 */
    if (e._new || todo.some(function(t){ return !t.id && !t.mats })) { catOpen(e.id); var ab = document.getElementById('cf-sz') || document.getElementById('cf-addons'); if (ab) ab.closest('.cstep').scrollIntoView() }
  } catch (err) {
    alert('儲存失敗：' + err.message + '\n可能只存了一部分，請再按一次「儲存」。');
  } finally { catBusy = false; if (btn) btn.disabled = false }
}
/* id 有給＝在尺寸清單上直接刪另一個尺寸：刪完視窗留著、正在填的東西不動 */
async function catDelete(whole, id, sure){
  var e = catEdit; if (!e || e._new || catBusy) return;
  var o = catRows.find(function(r){ return r.id === (id || e.id) }); if (!o) return;   /* 要拿清單裡那一筆，e.orig 是影本，用它刪完畫面上還會留著 */
  if (id && !catRows.some(function(r){ return r.name === o.name && r.id !== id })) { alert('這是最後一個尺寸。新加的請先儲存；整門課都不要的話，按最下面的「刪除這門課」。'); return }
  var tier = catIsTier(o);
  var rows = (whole || tier) ? catRows.filter(function(r){ return r.name === o.name }) : [o];
  var rest = catRows.filter(function(r){ return r.name === o.name && rows.indexOf(r) < 0 }).length;
  var ads = (catAddons || []).filter(function(a){ return a.course === o.name && (!rest || (catAdSpecs(a) && catAdSpecs(a).every(function(sp){ return rows.some(function(r){ return r.spec === sp }) }))) });
  var recN = rows.filter(function(r){ return catRecipeCount(r) > 0 }).length;
  var msg = '確定刪除「' + (rows.length > 1 ? o.name + '」整門課（' + rows.length + ' 個規格）' : catKey(o) + '」') + '嗎？\n\n' +
    '・預約頁不會再出現' + (ads.length ? '\n・' + ads.length + ' 個加購項目也會一起刪掉' : '') +
    (recN ? '\n・課程用料資料會保留（不會被刪），只是對不到課程了' : '') +
    '\n・已經存在的舊預約不受影響\n・會留下刪除紀錄\n\n如果只是暫時不開，建議改成「下架」就好。';
  if (!sure && !confirm(msg)) return;
  catBusy = true;
  try {
    for (var i = 0; i < rows.length; i++) {
      await catFb('DELETE', '/courseCatalog/rows/' + rows[i].id);
      await catLog('delete', rows[i], rows[i], null);
    }
    for (var j = 0; j < ads.length; j++) {
      await catFb('DELETE', '/courseCatalog/addons/' + ads[j].id);
      await catLog('addonDelete', { id: ads[j].id, name: ads[j].course, spec: ads[j].spec }, ads[j], null);
    }
    /* 這個加購還有別的尺寸在用：只把刪掉的尺寸拿掉 */
    for (var j2 = 0; j2 < (catAddons || []).length; j2++) {
      var a2 = catAddons[j2], sp2 = catAdSpecs(a2);
      if (a2.course !== o.name || ads.indexOf(a2) >= 0 || !sp2 || !sp2.some(function(x){ return rows.some(function(r){ return r.spec === x }) })) continue;
      var left = sp2.filter(function(x){ return !rows.some(function(r){ return r.spec === x }) });
      var pt2 = { spec: left[0], specs: left.length > 1 ? left : null, updatedAt: new Date().toISOString(), updatedBy: catBy() };
      await catFb('PATCH', '/courseCatalog/addons/' + a2.id, pt2); Object.assign(a2, pt2);
    }
    catRows = catRows.filter(function(r){ return rows.indexOf(r) < 0 });
    catAddons = (catAddons || []).filter(function(a){ return ads.indexOf(a) < 0 });
    if (id) {
      /* 刪到視窗掛著的那一列：換同一門課的另一列來掛，畫面上正在填的不動 */
      if (e.id === id) { var nr = catSizeRows(o.name)[0]; e.id = nr.id; e.orig = JSON.parse(JSON.stringify(nr)); e.row = Object.assign(JSON.parse(JSON.stringify(nr)), { featAfter: e.row.featAfter }); catDrawnId = nr.id }
      var drop = function(z){ z.forEach(function(g){ g.items = g.items.filter(function(it){ return it.id !== id }) }); return z.filter(function(g){ return g.items.length }) };
      catSzRead(); e.sz = drop(e.sz); e.sz0 = JSON.stringify(drop(JSON.parse(e.sz0)));
      catSzDraw(); catStoreDraw(); if (!catAddonEdit) catAddonDraw();
      renderCatalog(); catToast('已刪除 ' + (o.spec || o.name)); return;
    }
    catCloseModal(); renderCatalog();
  } catch (err) { alert('刪除失敗：' + err.message + '\n（可能有一部分已經刪了，畫面會重新讀取。）'); catRows = null; catAddons = null; renderCatalog() } finally { catBusy = false }
}

/* ── 價格先帶入試算表原本的價格（只填空格；三列式課程把三列的價格整理到「單次原價」那一列）── */
function catFillPlan(){
  var plan = [];
  catRows.forEach(function(r){
    if (catIsLegacy(r)) return;
    var patch = {};
    if (catIsBase(r)) {
      var t = catTierRows(r);
      if (!r.pOrig && r.price > 0) patch.pOrig = r.price;
      if (!r.pFirst && t.first && t.first.price > 0) patch.pFirst = t.first.price;
      if (!r.pMember && t.member && t.member.price > 0) patch.pMember = t.member.price;
    } else if (!r.pOrig && r.price > 0) patch.pOrig = r.price;
    if (Object.keys(patch).length) plan.push({ r: r, patch: patch });
  });
  return plan;
}
async function catFillAllOrig(){
  if (catBusy) return;
  var plan = catFillPlan();
  if (!plan.length) { alert('沒有需要帶入的：該填的格子不是已經有價格，就是試算表沒有價格可以帶。'); return }
  var tierN = plan.filter(function(x){ return catIsBase(x.r) }).length;
  if (!confirm('要把試算表原本的價格先帶進 ' + plan.length + ' 列嗎？\n\n・只填空格，你已經填過的價格不會被改\n' +
    '・一般課程：原價 ← 試算表價格\n' + (tierN ? '・選圖繪畫、創作繪畫、邏輯素描（' + tierN + ' 門）：原價／初次體驗價／會員價 ← 三列各自的試算表價格，填在「單次原價」那一列\n' : '') +
    '・帶入之後還是可以一列一列改')) return;
  catBusy = true;
  try {
    await catLoad();   /* 先重讀一次，只補現在還是空的 */
    plan = catFillPlan();
    var now = new Date().toISOString(), by = catBy();
    for (var i = 0; i < plan.length; i += 10) {
      await Promise.all(plan.slice(i, i + 10).map(function(x){
        return catFb('PATCH', '/courseCatalog/rows/' + x.r.id, Object.assign({}, x.patch, { updatedAt: now, updatedBy: by }));
      }));
    }
    plan.forEach(function(x){ Object.assign(x.r, x.patch, { updatedAt: now, updatedBy: by }) });
    await catLog('fillOrig', { id: '', name: '價格帶入試算表' }, null, { count: plan.length, ids: plan.map(function(x){ return x.r.id }) });
    renderCatalog();
    alert('已帶入 ' + plan.length + ' 列。');
  } catch (err) { alert('帶入失敗：' + err.message + '\n（可能有一部分已經寫入，請按「↻ 重新讀取」看現況。）') } finally { catBusy = false }
}

/* ── 從試算表匯入（複製，不改試算表）── */
async function catImportAll(){
  if (catBusy) return;
  if (catRows && catRows.length) { alert('這裡已經有課程了。要補進試算表新增的課，請到「核對報告」。'); return }
  if (!confirm('要把試算表「課程」分頁目前的每一列複製進來嗎？\n\n試算表本身不會被改動，匯入前會先把它原樣備份一份。')) return;
  catBusy = true;
  try {
    var sheet = await catReadSheet();
    if (!sheet.length) throw new Error('試算表讀到 0 列，沒有匯入');
    var ts = new Date().toISOString();
    /* 1) 先備份試算表原樣 */
    await catFb('PUT', '/courseCatalogSnap/' + ts.replace(/[.:]/g, '-'), { at: ts, by: catBy(), count: sheet.length, rows: sheet });
    /* 2) 寫入每一列（一次 PATCH 到 rows 底下，只新增這些 id） */
    var rows = {}, seen = {}, dup = [];
    sheet.forEach(function(s, i){
      var id = 'c' + ('000' + (i + 1)).slice(-3), k = catKey(s);
      if (seen[k]) dup.push(k); seen[k] = 1;
      rows[id] = catFromSheet(s, id, (i + 1) * 10);
    });
    await catFb('PATCH', '/courseCatalog/rows', rows);
    await catFb('PATCH', '/courseCatalog/meta', { importedAt: ts, importedBy: catBy(), count: sheet.length });
    await catLog('import', { id: '', name: '全部匯入' }, null, { count: sheet.length });
    catRows = null; catSheet = null;
    await renderCatalog();
    alert('匯入完成：' + sheet.length + ' 列。' + (dup.length ? '\n\n⚠ 試算表裡有同名同規格重複的課：\n' + dup.join('\n') : '') + '\n\n接著請到「🔍 核對報告」確認跟試算表一模一樣。');
  } catch (err) {
    alert('匯入失敗：' + err.message + '\n沒有改動任何現有資料。');
  } finally { catBusy = false }
}

/* ── 核對報告 ── */
async function catShowCheck(){
  catView = 'check';
  var el = document.getElementById('catalog-body');
  if (!catSheet) {
    if (el) el.innerHTML = catBanner() + '<div class="empty">讀取試算表現況中…</div>';
    try { catSheet = await catReadSheet() } catch (err) { catView = 'list'; alert('讀不到試算表：' + err.message); renderCatalog(); return }
  }
  if (!catAddonSheet) { try { catAddonSheet = await catReadAddons() } catch (err) { catAddonSheet = null } }
  renderCatalog();
}
function catSame(a, b){ return String(a == null ? '' : a).trim() === String(b == null ? '' : b).trim() }
function catCompare(){
  var pool = {};
  catRows.forEach(function(r){ var k = catKey(r); (pool[k] = pool[k] || []).push(r) });
  var onlySheet = [], diffs = [], same = 0, matched = {};
  catSheet.forEach(function(s){
    var k = catKey(s), c = (pool[k] || []).shift();
    if (!c) { onlySheet.push(s); return }
    matched[c.id] = 1;
    var f = [];
    CAT_CMP.forEach(function(p){
      if ((p[0] === 'early' || p[0] === 'earlyUntil') && !catSheet.hasEarly) return;
      if (!catSame(s[p[0]], c[p[0]])) f.push({ k: p[0], label: p[1], sv: s[p[0]], hv: c[p[0]] });
    });
    if (f.length) diffs.push({ row: c, sheet: s, fields: f }); else same++;
  });
  var onlyHere = catRows.filter(function(r){ return !matched[r.id] });
  return { onlySheet: onlySheet, onlyHere: onlyHere, diffs: diffs, same: same };
}
function catFv(k, v){
  if (k === 'on' || k === 'multi') return v ? '是' : '否';
  if (k === 'earlyUntil') return v ? catMd(v) : '（空）';
  if (v === '' || v == null || v === 0) return '（空）';
  return catEsc(v);
}
function catCheckHtml(){
  var c = catCompare(), h = '';
  var okAll = !c.onlySheet.length && !c.diffs.length;
  h += '<div class="card" style="margin:8px 0;background:' + (okAll ? 'var(--green-soft)' : '#fbf6e8') + '"><div style="font-size:var(--fs-md);font-weight:600">① 跟試算表比對' +
    '<button class="btn btn-outline btn-sm" style="margin-left:10px" onclick="catSheet=null;catAddonSheet=null;catShowCheck()">↻ 重新讀取試算表</button></div>' +
    '<div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">試算表 <b>' + catSheet.length + '</b> 列・這裡 <b>' + catRows.length + '</b> 列・完全一樣 <b style="color:var(--green2)">' + c.same + '</b> 列' +
    (c.diffs.length ? '・有差異 <b style="color:var(--red2)">' + c.diffs.length + '</b> 列' : '') + (c.onlySheet.length ? '・試算表有、這裡沒有 <b style="color:var(--red2)">' + c.onlySheet.length + '</b> 列' : '') +
    (c.onlyHere.length ? '・只在這裡有 <b>' + c.onlyHere.length + '</b> 列' : '') + '</div>' +
    (okAll ? '<div style="font-size:var(--fs-sm);margin-top:4px;color:var(--green2)">✓ 試算表裡的課程，這裡都有，而且內容一樣。</div>' : '') + '</div>';
  if (c.onlySheet.length) {
    h += '<div class="card" style="margin:8px 0"><div style="font-weight:600;font-size:var(--fs-sm)">試算表有、這裡還沒有（' + c.onlySheet.length + '）' +
      '<button class="btn btn-gold btn-sm" style="margin-left:10px" onclick="catAddMissing()">全部補進來</button></div><div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">' +
      c.onlySheet.map(function(s){ return catEsc(catKey(s)) + '　$' + (s.price || 0).toLocaleString() }).join('<br>') + '</div></div>';
  }
  if (c.diffs.length) {
    h += '<div class="card" style="margin:8px 0"><div style="font-weight:600;font-size:var(--fs-sm)">內容不一樣的列（' + c.diffs.length + '）</div>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 8px">如果是你在這裡刻意改的，不用管。如果是試算表後來改了，按「採用試算表」就會把這一列更新成試算表的內容（只更新有差異的欄位）。</div>';
    c.diffs.forEach(function(d){
      h += '<div style="border-top:1px solid var(--border);padding:8px 0;font-size:var(--fs-sm)"><div style="display:flex;align-items:center;gap:8px"><b>' + catEsc(catKey(d.row)) + '</b>' +
        '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="catAdopt(\'' + d.row.id + '\')">採用試算表</button></div>' +
        d.fields.map(function(f){ return '<div class="muted" style="font-size:var(--fs-sm)">' + f.label + '：試算表 ' + catFv(f.k, f.sv) + ' ／ 這裡 ' + catFv(f.k, f.hv) + '</div>' }).join('') + '</div>';
    });
    h += '</div>';
  }
  if (c.onlyHere.length) {
    h += '<div class="card" style="margin:8px 0"><div style="font-weight:600;font-size:var(--fs-sm)">只在這裡有、試算表沒有（' + c.onlyHere.length + '）</div>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 6px">你在這裡新增的課，或試算表後來刪掉的列，會出現在這裡。</div><div style="font-size:var(--fs-sm);line-height:1.8">' +
      c.onlyHere.map(function(r){ return catEsc(catKey(r)) + (r.src === 'new' ? '　<span style="color:var(--gold2)">（這裡新增的）</span>' : '　<span style="color:var(--red2)">（試算表已沒有這一列）</span>') }).join('<br>') + '</div></div>';
  }
  /* ② 跟課程用料比對（只讀） */
  var keys = {}; catRows.forEach(function(r){ keys[catKey(r)] = 1 });
  var rec = (typeof S !== 'undefined' && S.recipes) ? S.recipes : {};
  var orphan = Object.keys(rec).filter(function(k){ return k.indexOf('加購|') !== 0 && rec[k] && rec[k].items && rec[k].items.length && !keys[k] });
  var noRec = catRows.filter(function(r){ return r.on !== false && !catRecipeCount(r) });
  var haveRec = catRows.filter(function(r){ return catRecipeCount(r) }).length;
  h += '<div class="card" style="margin:8px 0;background:' + (orphan.length ? '#fbf6e8' : 'var(--green-soft)') + '"><div style="font-size:var(--fs-md);font-weight:600">② 跟課程用料比對（只讀，不會改用料）</div>' +
    '<div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">這裡有 <b>' + haveRec + '</b> 列已經建了用料' + (orphan.length ? '・<b style="color:var(--red2)">' + orphan.length + '</b> 筆用料找不到對應的課程' : '・每一筆用料都找得到對應的課程 ✓') + '</div>';
  if (orphan.length) h += '<div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">' + orphan.map(function(k){ return catEsc(k) + '　' + rec[k].items.length + ' 項材料' }).join('<br>') +
    '<div class="muted" style="font-size:var(--fs-xs);margin-top:4px">通常是課程改過名字或規格，用料還掛在舊名字上。</div></div>';
  h += '</div>';
  h += '<div class="card" style="margin:8px 0"><div style="font-weight:600;font-size:var(--fs-sm)">上架中、還沒建用料的課（' + noRec.length + '）</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 6px">有些課本來就不用扣材料，這份只是讓你知道有哪些還沒建。</div><div style="font-size:var(--fs-sm);line-height:1.8">' +
    (noRec.length ? noRec.map(function(r){ return catEsc(catKey(r)) }).join('<br>') : '都建好了 ✓') + '</div></div>';
  /* ③ 價格填寫進度 */
  var eligC = catRows.filter(function(r){ return !catIsLegacy(r) });
  var po = eligC.filter(function(r){ return r.pOrig > 0 }).length, pm = catRows.filter(function(r){ return r.pMember > 0 }).length, pfN = catRows.filter(function(r){ return r.pFirst > 0 }).length;
  var eb = catRows.filter(function(r){ return r.early > 0 }).length;
  h += '<div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600">③ 價格填寫進度</div><div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">' +
    '原價已填 <b>' + po + '</b> / ' + eligC.length + ' 列（體驗價、會員價兩列的舊價格別列不算）・會員價（優惠價） <b>' + pm + '</b> 列・初次體驗價 <b>' + pfN + '</b> 列・早鳥價 <b>' + eb + '</b> 列</div></div>';
  h += catAddonCheckHtml();
  return h;
}
async function catAdopt(id){
  if (catBusy) return;
  var d = catCompare().diffs.find(function(x){ return x.row.id === id }); if (!d) return;
  if (!confirm('把「' + catKey(d.row) + '」有差異的欄位更新成試算表的內容？\n' + d.fields.map(function(f){ return f.label }).join('、'))) return;
  catBusy = true;
  try {
    var patch = { updatedAt: new Date().toISOString(), updatedBy: catBy() };
    d.fields.forEach(function(f){ patch[f.k] = d.sheet[f.k] });
    var cur = await catFb('GET', '/courseCatalog/rows/' + id + '/updatedAt');
    if ((cur || '') !== (d.row.updatedAt || '')) { alert('這一筆剛剛被別人改過了，沒有更新。請按「↻ 重新讀取」。'); return }
    await catFb('PATCH', '/courseCatalog/rows/' + id, patch);
    var after = Object.assign({}, d.row, patch);
    await catLog('adopt', after, d.row, after);
    var i = catRows.findIndex(function(r){ return r.id === id }); if (i >= 0) catRows[i] = after;
    renderCatalog();
  } catch (err) { alert('更新失敗：' + err.message) } finally { catBusy = false }
}
async function catAddMissing(){
  if (catBusy) return;
  var c = catCompare(); if (!c.onlySheet.length) return;
  if (!confirm('把試算表有、這裡還沒有的 ' + c.onlySheet.length + ' 列補進來？\n（只新增，不會改動任何已經存在的列）')) return;
  catBusy = true;
  try {
    var mx = 0; catRows.forEach(function(r){ if ((+r.ord || 0) > mx) mx = +r.ord });
    var rows = {}, t = Date.now().toString(36);
    c.onlySheet.forEach(function(s, i){ var id = 's' + t + i; rows[id] = catFromSheet(s, id, mx + (i + 1) * 10) });
    await catFb('PATCH', '/courseCatalog/rows', rows);
    await catLog('addMissing', { id: '', name: '補進試算表新增的列' }, null, { count: c.onlySheet.length });
    Object.keys(rows).forEach(function(k){ catRows.push(rows[k]) });
    catSortRows(); renderCatalog();
  } catch (err) { alert('補進來失敗：' + err.message) } finally { catBusy = false }
}

/* ══ 主打排程（2026-12-22）══════════════════════════════
   一個月一張卡，看得到、也排得到哪幾門課當月主打。檔期可以跨月、可以重疊，一門課可以排好幾段。
   以「課名」為單位，同一門課所有尺寸一起寫。每列單獨 PATCH，寫之前確認沒被別人改過。 */
var catFeatEdit = null;   /* {name, idx(-1＝新增), from, until, ym} */
/* 真的有存下來的檔期（分類叫每月主打、但沒排過的，這裡是空的） */
function catFeatRaw(r){ return r.featP || r.feat === true ? catFeatP(r) : [] }
function catFeatPatch(ps, after){
  ps = ps.slice().sort(function(a, b){ return (a.from || '') < (b.from || '') ? -1 : 1 });
  return { feat: ps.length > 0, featUntil: '', featP: ps.length ? ps : null, featAfter: after || '' };
}
/* 改完之後，客人今天就會看不到的，先講清楚 */
function catFeatWarn(before, after, name){
  if (after.on === false) return true;
  if (catFeatHidden(after) && !(before && catFeatHidden(before)))
    return confirm('注意：「' + name + '」今天不在檔期內，存下去客人就看不到、也約不到這門課，要等檔期開始才會自動出現。\n\n確定嗎？');
  return true;
}
function catFeatMonths(){ var ym = catToday().slice(0, 7), a = []; for (var i = 0; i < 6; i++) a.push(catYmAdd(ym, i)); return a }
function catDateIn(id, v){ return '<input id="' + id + '" type="date" value="' + catEsc(v) + '" style="padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);width:150px;max-width:100%">' }
/* 排程上的一門課：同名的列挑一個代表（價格別三列挑單次原價那列） */
function catFeatCourses(){
  var seen = {}, out = [];
  catRows.forEach(function(r){ if (catIsLegacy(r) || seen[r.name]) return; seen[r.name] = 1; out.push(r) });
  return out;
}
function catFeatMates(name){ return catRows.filter(function(r){ return r.name === name }) }
function catFeatFormHtml(){
  var E = catFeatEdit, cs = catFeatCourses(), cats = [], r = cs.find(function(x){ return x.name === E.name });
  cs.forEach(function(x){ if (cats.indexOf(x.cat || '') < 0) cats.push(x.cat || '') });
  return '<div id="cat-featform" style="background:var(--bg3);border-radius:10px;padding:10px 12px;margin:8px 0">' +
    (E.idx >= 0 ? '<div style="font-weight:600;margin-bottom:8px">' + catEsc(E.name) + '・改檔期</div>' :
      '<select id="fe-name" onchange="catFeatPick()" style="width:100%;box-sizing:border-box;padding:8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);margin-bottom:8px"><option value="">選一門課…</option>' +
      cats.map(function(c){ return '<optgroup label="' + catEsc(c || '（沒分類）') + '">' + cs.filter(function(x){ return (x.cat || '') === c }).map(function(x){
        return '<option value="' + catEsc(x.name) + '"' + (x.name === E.name ? ' selected' : '') + '>' + catEsc(x.name) + (catFeatMates(x.name).every(function(m){ return m.on === false }) ? '（下架中）' : '') + '</option>' }).join('') + '</optgroup>' }).join('') + '</select>') +
    '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:var(--fs-sm)">從 ' + catDateIn('fe-from', E.from) + ' 到 ' + catDateIn('fe-until', E.until) + '</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 8px">兩天都含當天。可以跟別的主打重疊，也可以跨月。</div>' +
    '<div id="fe-after">' + catFeatAfterHtml(r, 'fe-hide') + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn btn-gold btn-sm" onclick="catFeatSave()">儲存檔期</button><button class="btn btn-outline btn-sm" onclick="catFeatEdit=null;renderCatalog()">取消</button></div></div>';
}
function catFeatAfterHtml(r, id){
  if (!r) return '';
  if ((r.cat || '') === CAT_FEATCAT) return '<div class="muted" style="font-size:var(--fs-sm);line-height:1.6">這門課的分類就是「每月主打」，檔期外客人看不到。想讓它常年都能約，請把課程的「分類」改成別的。</div>';
  return '<label style="display:flex;gap:8px;align-items:flex-start;font-size:var(--fs-sm);line-height:1.6;cursor:pointer"><input type="checkbox" id="' + id + '" style="width:18px;height:18px;flex:none;margin-top:2px"' + (r.featAfter === 'hide' ? ' checked' : '') + '><span><b>檔期外不開放</b>（過年、聖誕這種季節限定的課勾起來）<br><span class="muted">沒勾＝常在課程：檔期過了自動回到「' + catEsc(r.cat || '原本分類') + '」、恢復原本價格</span></span></label>';
}
function catFeatPick(){
  var n = document.getElementById('fe-name').value; catFeatEdit.name = n;
  document.getElementById('fe-after').innerHTML = catFeatAfterHtml(catFeatCourses().find(function(x){ return x.name === n }), 'fe-hide');
}
function catFeatAdd(ym){
  catFeatEdit = { name: '', idx: -1, ym: ym, from: ym + '-01', until: catYmEnd(ym) }; renderCatalog();
  var f = document.getElementById('cat-featform'); if (f) f.scrollIntoView({ block: 'center' });
}
function catFeatOpen(enc, idx, ym){
  var n = decodeURIComponent(enc), r = catFeatCourses().find(function(x){ return x.name === n }), p = r && catFeatP(r)[idx]; if (!p) return;
  catFeatEdit = { name: n, idx: idx, ym: ym, from: p.from, until: p.until }; renderCatalog();
  var f = document.getElementById('cat-featform'); if (f) f.scrollIntoView({ block: 'center' });
}
function catFeatHtml(){
  var cs = catFeatCourses(), ty = catToday(), h = '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin:4px 0 10px">先把每個月主打什麼排好，時間到會自動換，不用再手動改。檔期內：課程會放到預約頁「每月主打」，沒買方案的人都收會員價。</div>';
  var item = function(r, p, i, ym){
    var off = catFeatMates(r.name).every(function(m){ return m.on === false }), en = encodeURIComponent(r.name).replace(/'/g, '%27');
    var on = (!p.from || ty >= p.from) && (!p.until || ty <= p.until);
    return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:6px"><div style="flex:1 1 200px;min-width:0"><b>' + catEsc(r.name) + '</b>' +
      (on && !off ? ' <span style="font-size:var(--fs-xs);color:var(--green2)">● 主打中</span>' : '') + (off ? ' <span style="font-size:var(--fs-xs);color:var(--red2)">下架中，客人看不到</span>' : '') +
      '<div class="muted" style="font-size:var(--fs-sm)">' + catFeatTxt(p) + (!p.from && !p.until ? '' : '　' + (catFeatHides(r) ? '檔期外不開放' : '檔期外回到常在課程')) + '</div></div>' +
      (off ? '<button class="btn btn-outline btn-sm" onclick="catFeatPutOn(\'' + en + '\')">上架</button>' : '') +
      '<button class="btn btn-outline btn-sm" onclick="catFeatOpen(\'' + en + '\',' + i + ',\'' + ym + '\')">改日期</button>' +
      '<button class="btn btn-outline btn-sm" onclick="catOpen(\'' + r.id + '\')">價格／加購／備註</button>' +
      (p.from || p.until || (r.cat || '') !== CAT_FEATCAT ? '<button class="btn btn-del btn-sm" onclick="catFeatDel(\'' + en + '\',' + i + ')">拿掉</button>' : '') + '</div>';
  };
  var open = [];
  cs.forEach(function(r){ if (!catFeatMates(r.name).every(function(m){ return m.on === false })) catFeatP(r).forEach(function(p, i){ if (!p.until) open.push(item(r, p, i, 'open')) }) });
  if (open.length) h += '<div class="card" style="margin:8px 0;background:#FFF4E0"><div style="font-size:var(--fs-md);font-weight:600">⚠ 還沒設結束日，會一直是主打</div><div class="muted" style="font-size:var(--fs-sm);margin:2px 0 8px">按「改日期」填上最後一天，時間到就會自動下來。</div>' +
    '<div style="background:#fff;border-radius:8px">' + open.join('') + '</div>' + (catFeatEdit && catFeatEdit.ym === 'open' ? catFeatFormHtml() : '') + '</div>';
  catFeatMonths().forEach(function(ym, k){
    var a = ym + '-01', z = catYmEnd(ym), L = [];
    cs.forEach(function(r){ catFeatP(r).forEach(function(p, i){ if (p.until && p.until >= a && p.until >= ty && (!p.from || p.from <= z)) L.push(item(r, p, i, ym)) }) });
    h += '<div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600;display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">' + catYmLb(ym) + (k ? '' : '<span class="muted" style="font-weight:400;font-size:var(--fs-sm)">這個月</span>') +
      '<span style="flex:1"></span><button class="btn btn-gold btn-sm" onclick="catFeatAdd(\'' + ym + '\')">＋ 加主打課程</button></div>' +
      (L.length ? L.join('') : '<div class="muted" style="font-size:var(--fs-sm)">還沒排主打</div>') + (catFeatEdit && catFeatEdit.ym === ym ? catFeatFormHtml() : '') + '</div>';
  });
  return h;
}
/* 把檔期寫到同一門課的所有列 */
async function catFeatWrite(name, patch, act){
  var rows = catFeatMates(name), now = new Date().toISOString(), by = catBy();
  var cur = await Promise.all(rows.map(function(r){ return catFb('GET', '/courseCatalog/rows/' + r.id + '/updatedAt') }));
  if (rows.some(function(r, i){ return (cur[i] || '') !== (r.updatedAt || '') })) { alert('這門課剛剛被別人改過了，沒有儲存。畫面會重新讀取，請再改一次。'); catRows = null; catFeatEdit = null; return false }
  var before = rows.map(function(r){ return { id: r.id, on: r.on !== false, feat: r.feat === true, featUntil: r.featUntil || '', featP: r.featP || null, featAfter: r.featAfter || '' } });
  var p = Object.assign({}, patch, { updatedAt: now, updatedBy: by });
  await Promise.all(rows.map(function(r){ return catFb('PATCH', '/courseCatalog/rows/' + r.id, p) }));
  rows.forEach(function(r){ Object.assign(r, p) });
  await catLog(act, { id: rows[0].id, name: name }, before, patch);
  return true;
}
async function catFeatSave(){
  if (catBusy || !catFeatEdit) return;
  var E = catFeatEdit, g = function(id){ var x = document.getElementById(id); return x ? x.value : '' };
  var from = catDay(g('fe-from')), until = catDay(g('fe-until')), hide = document.getElementById('fe-hide');
  if (!E.name) { alert('請先選一門課'); return }
  if (!until && !confirm('沒有填結束日，這門課會一直是主打，確定嗎？')) return;
  if (from && until && from > until) { alert('開始日比結束日還晚，請再看一下日期。'); return }
  var r = catFeatCourses().find(function(x){ return x.name === E.name }), ps = E.idx >= 0 ? catFeatP(r) : catFeatRaw(r);
  if (E.idx >= 0) ps[E.idx] = { from: from, until: until };
  else {
    if (ps.some(function(p){ return !p.until }) && !confirm('「' + E.name + '」已經有一段沒設結束日的檔期，會一直是主打，再加一段不會有差別。\n\n建議先把那一段的結束日填上。仍要加嗎？')) return;
    ps.push({ from: from, until: until });
  }
  var patch = catFeatPatch(ps, hide ? (hide.checked ? 'hide' : '') : (r.featAfter || '')), after = Object.assign({}, r, patch);
  var mates = catFeatMates(E.name), allOff = mates.every(function(m){ return m.on === false });
  if (allOff && confirm('「' + E.name + '」現在是下架中。要一起上架嗎？\n\n' + (catFeatHidden(after) ? '上架後檔期還沒到，客人一樣看不到，時間到會自動出現。' : '上架後客人馬上就看得到。') + '\n按「取消」會只存檔期、維持下架。')) patch.on = true;
  if (!allOff && !catFeatWarn(r, after, E.name)) return;
  catBusy = true;
  try { if (await catFeatWrite(E.name, patch, 'feat')) { catFeatEdit = null; catToast(catSavedMsg()) } renderCatalog() }
  catch (err) { alert('儲存失敗：' + err.message + '\n請按「↻ 重新讀取」看一下目前的狀態。') } finally { catBusy = false }
}
async function catFeatDel(enc, idx){
  if (catBusy) return;
  var n = decodeURIComponent(enc), r = catFeatCourses().find(function(x){ return x.name === n }), ps = catFeatP(r), p = ps[idx]; if (!p) return;
  ps.splice(idx, 1);
  var patch = catFeatPatch(ps, ps.length ? r.featAfter : ''), msg = '拿掉「' + n + '」的主打檔期（' + catFeatTxt(p) + '）嗎？';
  if (!ps.length && catFeatHides(r)) { patch.on = false; patch.featAfter = r.featAfter || ''; msg += '\n\n這是季節限定的課，拿掉後沒有其他檔期，會一起「下架」。' }
  else if (!ps.length) msg += '\n\n課程不會消失，會回到「' + (r.cat || '原本分類') + '」。';
  else if (!catFeatWarn(r, Object.assign({}, r, patch), n)) return;
  if (!confirm(msg)) return;
  catBusy = true;
  try { if (await catFeatWrite(n, patch, 'featDel')) catToast(catSavedMsg()); catFeatEdit = null; renderCatalog() }
  catch (err) { alert('沒有存好：' + err.message) } finally { catBusy = false }
}
/* 清單上直接點「本月主打」（2026-12-27 大熊）：開＝今天到月底；關＝今天起不是主打，之後排好的檔期不動 */
function catFeatTogglePlan(r, on){
  var t = catToday(), y = new Date(Date.parse(t + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10), z = catYmEnd(t.slice(0, 7));
  var hit = function(p){ return (!p.from || t >= p.from) && (!p.until || t <= p.until) };
  if (on) {
    var a = catFeatRaw(r);
    if (a.some(hit)) return a;
    var last = a.find(function(p){ return p.until === y });   /* 昨天才結束的（或剛剛關掉的）接回去，不要越積越多段 */
    if (last) last.until = z; else a.push({ from: t, until: z });
    return a;
  }
  var keep = catFeatHides(r);   /* 檔期外不開放的課，要留一段過去的檔期，不然會變成一直開放 */
  return catFeatP(r).map(function(p){
    if (!hit(p)) return p;
    if (p.from && p.from >= t) return keep ? { from: y, until: y } : null;
    return { from: p.from, until: y };
  }).filter(Boolean);
}
var catFeatAt = 0;
async function catToggleFeat(id){
  if (catBusy || Date.now() - catFeatAt < 900) return;   /* 點完課程會換位置，連點會點到隔壁那門 */
  var r = catRows.find(function(x){ return x.id === id }); if (!r) return;
  var to = !catFeatLive(r), off = catFeatMates(r.name).every(function(m){ return m.on === false }), z = catYmEnd(catToday().slice(0, 7));
  if (to && off && !confirm('「' + r.name + '」現在是下架中。要上架，並設成本月主打嗎？')) return;
  if (!to) {
    var td = catToday(), now = catFeatP(r).filter(function(p){ return (!p.from || td >= p.from) && (!p.until || td <= p.until) }).sort(function(a, b){ return (b.until || '9') < (a.until || '9') ? -1 : 1 })[0];   /* 重疊的檔期看最晚結束的那段 */
    if (now && (!now.until || now.until > z) && !confirm('「' + r.name + '」的主打原本排' + (now.until ? '到 ' + catMd(now.until) : '沒有結束日') + '。要從今天起拿掉嗎？\n\n之後再點「設主打」，會是今天到這個月底。')) return;
  }
  var patch = catFeatPatch(catFeatTogglePlan(r, to), r.featAfter || ''), after = Object.assign({}, r, patch);
  if (to && off) patch.on = true;
  if (!to && !catFeatWarn(Object.assign({}, r, { on: true }), Object.assign(after, { on: true }), r.name)) return;
  catBusy = true;
  try {
    if (await catFeatWrite(r.name, patch, 'featToggle')) {
      if (to && catClosed[CAT_FEATCAT]) { delete catClosed[CAT_FEATCAT]; catSaveClosed() }   /* 剛設好的要看得到，不要收在裡面 */
      var p = catFeatNow(r) || {};
      catToast(to ? '「' + r.name + '」已設成主打' + (p.until ? '，到 ' + catMd(p.until) : '') + '　客人約 1 分鐘內看得到' : '「' + r.name + '」已從本月主打拿掉' + (catFeatHidden(r) ? '，客人看不到了' : '，回到「' + (r.cat || '原本分類') + '」'));
    }
    renderCatalog();
  } catch (err) { alert('沒有存好：' + err.message + '\n請按「↻ 重新讀取」看一下目前的狀態。') } finally { catBusy = false; catFeatAt = Date.now() }
}
async function catFeatPutOn(enc){
  if (catBusy) return; catBusy = true;
  try { if (await catFeatWrite(decodeURIComponent(enc), { on: true }, 'toggle')) catToast(catSavedMsg()); renderCatalog() }
  catch (err) { alert('沒有存好：' + err.message) } finally { catBusy = false }
}
/* 課程編輯視窗裡的檔期區塊 */
function catFeatDraw(){
  var box = document.getElementById('cf-feat'); if (!box || !catEdit) return;
  var r = catEdit.row, ps = catEdit.featP, hide = document.getElementById('cf-hide');
  if (hide) r.featAfter = hide.checked ? 'hide' : '';
  catEdit.featBlank = !ps.length;
  box.innerHTML = '<div style="font-size:var(--fs-sm)"><div class="muted" style="margin-bottom:6px">檔期內放到「每月主打」、沒方案的人都收會員價。</div>' +
    ps.map(function(p, i){ return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">從 ' + catDateIn('cf-ff' + i, p.from) + ' 到 ' + catDateIn('cf-fu' + i, p.until) +
      '<button type="button" class="btn btn-outline btn-sm" onclick="catFeatRow(' + i + ')">拿掉</button></div>' }).join('') +
    (!ps.length ? '<div class="muted" style="margin-bottom:6px">' + ((r.cat || '') === CAT_FEATCAT ? '還沒設日期，現在會一直是主打。' : '沒有排主打，是常在課程。要排就填日期：') + '</div>' +
      '<div onchange="document.getElementById(\'cf-featafter\').style.display=\'\'" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">從 ' + catDateIn('cf-ff0', '') + ' 到 ' + catDateIn('cf-fu0', '') + '</div>' : '') +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><span class="muted">加一段：</span>' + catFeatMonths().map(function(ym){ return '<button type="button" class="btn btn-outline btn-sm" onclick="catFeatRow(\'' + ym + '\')">' + catYmLb(ym) + '</button>' }).join('') + '</div>' +
    '<div id="cf-featafter"' + (ps.length ? '' : ' style="display:none"') + '>' + catFeatAfterHtml(r, 'cf-hide') + '</div></div>';
}
/* 超時費欄位會先帶出共用的那句；沒改就照樣存空白，之後改共用的才會跟著變 */
function catOverOwn(raw){ var v = catStr(raw); return v === catStr(catOver) ? '' : v }
function catFeatPull(){
  /* 還沒排檔期時畫面上那排空白日期：有填才算一段，沒填不能存（存了會變成一直是主打） */
  if (catEdit.featBlank) catEdit.featP = ['cf-ff0', 'cf-fu0'].some(function(k){ return catDay((document.getElementById(k) || {}).value) }) ? [{ from: '', until: '' }] : [];
  catEdit.featP.forEach(function(p, i){ var a = document.getElementById('cf-ff' + i), b = document.getElementById('cf-fu' + i); if (a) p.from = catDay(a.value); if (b) p.until = catDay(b.value) });
}
function catFeatRow(x){
  catFeatPull();
  if (typeof x === 'number') catEdit.featP.splice(x, 1); else catEdit.featP.push({ from: x + '-01', until: catYmEnd(x) });
  catFeatDraw();
}
/* 儲存時讀檔期：沒改回 null（不碰原本的資料），日期有問題回 false */
function catFeatRead(){
  if (!document.getElementById('cf-feat')) return null;
  catFeatPull();
  var ps = catEdit.featP, o = catEdit.orig || {}, hide = document.getElementById('cf-hide');
  if (ps.some(function(p){ return p.from && p.until && p.from > p.until })) { alert('主打檔期的開始日比結束日還晚，請再看一下。'); return false }
  var after = !ps.length ? '' : hide ? (hide.checked ? 'hide' : '') : (o.featAfter || '');
  if (JSON.stringify(ps) === JSON.stringify(catFeatRaw(o)) && after === (o.featAfter || '')) return null;
  return catFeatPatch(ps, after);
}

/* ══ 加購（2026-10-13）══════════════════════════════════
   每門課可以有好幾個加購項目；價格有兩種算法：固定金額（例：雙層流動 +1000），或每小時（客人選幾小時就乘幾倍）。
   規格留空＝這門課每個規格都有；填了＝只有那個規格才有（例：雙層流動依尺寸不同價）。 */
function catAddonKey(a){ return catStr(a.course) + '|' + catStr(a.spec) + '|' + catStr(a.name) }
/* 這個加購哪些尺寸有：null＝全部都有 */
function catAdSpecs(a){ return Array.isArray(a.specs) && a.specs.length ? a.specs : a.spec ? [a.spec] : null }
function catAdHas(a, spec){ var l = catAdSpecs(a); return !l || l.indexOf(spec || '') >= 0 }
/* 這門課的尺寸，由便宜到貴；沒填尺寸或價格別的課不分 */
/* 編輯視窗開著：連正在填、還沒儲存的一起列。spec＝加購認的名字（存過的用存檔的名字），lb＝畫面上的名字 */
function catSizesOf(name){
  if (catEdit && catEdit.sz && catEdit.orig && catEdit.orig.name === name) {
    var l = [], fl = catSzFlat(); if (fl.some(function(x){ return x.on })) fl = fl.filter(function(x){ return x.on });
    sizeGroups(fl).forEach(function(g){ g.rows.forEach(function(x){ var r = x.id && catRows.find(function(y){ return y.id === x.id }); if (x.spec) l.push({ spec: r ? r.spec || x.spec : x.ad || x.spec, lb: x.spec, tag: g.name }) }) });
    return l;
  }
  return [].concat.apply([], sizeGroups(catSizeRows(name)).map(function(g){ return g.rows })).filter(function(x){ return catStr(x.spec) });
}
/* 勾了哪些尺寸 → 存檔格式。全勾＝空白，以後再加新尺寸也會自動有 */
function catAdScope(on, name){
  var all = catSizesOf(name).map(function(x){ return x.spec });
  if (!all.length || all.every(function(x){ return on.indexOf(x) >= 0 })) return { spec: '', specs: null };
  return { spec: on[0], specs: on.length > 1 ? on : null };
}
function catAddonsAll(r){
  return (catAddons || []).filter(function(a){ return a.course === r.name && a.on !== false }).sort(function(x, y){ return (+x.sort || 99) - (+y.sort || 99) });
}

function catAddonsFor(r){
  return (catAddons || []).filter(function(a){ return a.course === r.name && catAdHas(a, r.spec) && a.on !== false })
    .sort(function(x, y){ return (+x.sort || 99) - (+y.sort || 99) });
}
function catAddonQty(a){ return Math.max(1, Math.min(99, parseInt(a.maxQty, 10) || 1)) }
function catAddonPriceTxt(a){
  var q = catAddonQty(a);
  if (catAddonKind(a) === 'rush') return '+NT$' + (+a.price || 0).toLocaleString() + '／件';   /* 急件一律照件算 */
  return (a.unit === 'hour' ? '每小時 ' : '+') + 'NT$' + (+a.price || 0).toLocaleString() + (q > 1 ? '／個（可選 1～' + q + ' 個）' : '');
}
async function catReadAddons(){
  var url = 'https://docs.google.com/spreadsheets/d/' + CAT_SHEET_ID + '/gviz/tq?sheet=' + encodeURIComponent('加購') + '&tqx=out:json';
  var t = await (await fetch(url)).text();
  var j = JSON.parse(t.substring(t.indexOf('{'), t.lastIndexOf('}') + 1));
  if (!j.table) throw new Error('讀不到試算表「加購」分頁');
  var clean = function(x){ return String(x == null ? '' : x).replace(/\s/g, '') };
  var head = (j.table.cols || []).map(function(c){ return clean(c && (c.label || c.id)) });
  var rows = j.table.rows.map(function(r){ return (r.c || []).map(function(c){ return c ? (c.f == null ? c.v : c.f) : '' }) });
  if (head.indexOf('課程名稱') < 0 && rows.length && clean(rows[0][0]) === '課程名稱') head = rows.shift().map(clean);
  var hasSpec = head.indexOf('規格') >= 0 || head.indexOf('課程名稱') < 0;   /* 沒認出標題就當新格式（課程名稱／規格／加購名稱／價格／排序） */
  var I = hasSpec ? { c: 0, s: 1, n: 2, p: 3, o: 4 } : { c: 0, s: -1, n: 1, p: 2, o: 3 };
  var g = function(r, i){ return i >= 0 && r[i] != null ? r[i] : '' };
  var out = [];
  rows.forEach(function(r){
    var c = catStr(g(r, I.c)), n = catStr(g(r, I.n));
    if (!c || !n) return;
    out.push({ course: c, spec: catStr(g(r, I.s)), name: n, price: catNum(g(r, I.p)), sort: parseInt(g(r, I.o), 10) || 99 });
  });
  return out;
}
function catAddonCompare(){
  var pool = {};
  (catAddons || []).forEach(function(a){ var k = catAddonKey(a); (pool[k] = pool[k] || []).push(a) });
  var onlySheet = [], diffs = [], same = 0, matched = {};
  catAddonSheet.forEach(function(s2){
    var c = (pool[catAddonKey(s2)] || []).shift();
    if (!c) { onlySheet.push(s2); return }
    matched[c.id] = 1;
    if (catNum(c.price) !== catNum(s2.price)) diffs.push({ a: c, sheet: s2 }); else same++;
  });
  return { onlySheet: onlySheet, onlyHere: (catAddons || []).filter(function(a){ return !matched[a.id] }), diffs: diffs, same: same };
}
/* 從試算表「加購」複製（只新增沒有的，不改已經有的；試算表不動） */
async function catImportAddons(){
  if (catBusy) return;
  catBusy = true;
  try {
    var sheet = await catReadAddons();
    var have = {}; (catAddons || []).forEach(function(a){ have[catAddonKey(a)] = 1 });
    var add = sheet.filter(function(a){ return !have[catAddonKey(a)] });
    if (!add.length) { alert('試算表「加購」分頁的 ' + sheet.length + ' 筆，這裡都已經有了。'); return }
    if (!confirm('把試算表「加購」分頁還沒複製進來的 ' + add.length + ' 筆加購項目複製進來？\n（只新增，不會改動已經有的；試算表本身不會被改動）')) return;
    var ts = new Date().toISOString(), now = ts, by = catBy(), t = Date.now().toString(36), rows = {};
    await catFb('PUT', '/courseCatalogSnap/addons-' + ts.replace(/[.:]/g, '-'), { at: ts, by: by, count: sheet.length, rows: sheet });
    add.forEach(function(a, i){
      var id = 'a' + t + i;
      rows[id] = { id: id, course: a.course, spec: a.spec, name: a.name, price: a.price, unit: 'fixed', sort: a.sort, on: true, src: 'sheet', updatedAt: now, updatedBy: by };
    });
    await catFb('PATCH', '/courseCatalog/addons', rows);
    await catLog('addonImport', { id: '', name: '加購匯入' }, null, { count: add.length });
    Object.keys(rows).forEach(function(k){ (catAddons = catAddons || []).push(rows[k]) });
    catAddonSheet = sheet;
    renderCatalog();
    alert('已複製 ' + add.length + ' 筆加購項目。');
  } catch (err) { alert('複製加購失敗：' + err.message + '\n沒有改動任何現有資料。') } finally { catBusy = false }
}
/* 加購三種（伺服器 server.js 猜種類的規則是同一條） */
var CAT_AD_KIND = { size: '⬆ 加大尺寸', extra: '➕ 加內容', rush: '⚡ 急件' };
function catAddonKind(a){ return CAT_AD_KIND[a.kind] ? a.kind : /急件|當天帶/.test(a.name || '') ? 'rush' : /加大|放大/.test(a.name || '') ? 'size' : 'extra' }
/* ══ 大小與價格（2026-12-23 大熊）══
   客人先選大小（＝一個價錢），再選做在哪種材質上（同價）。資料還是每個尺寸一列（用料、核銷、扣庫存照舊），
   價格一樣的自動歸成一組，由便宜到貴叫小／中／大。以前的「加大款」（up）不再分開處理，價格不同自然就是另一個大小。
   sizeGroups 也給 booking.js 用；客人預約頁 index.html 有同一條規則，改這裡要一起改。 */
var CAT_UP_P = [['pOrig', '原價'], ['pMember', '會員價'], ['pFirst', '初次體驗價'], ['early', '早鳥價'], ['pair', '兩人價（總價）']];
var SZ_NM = { 2: ['小', '大'], 3: ['小', '中', '大'], 4: ['小', '中', '大', '特大'] };
var SZ_CM = { A6: '10×15', A5: '15×21', A4: '21×30', A3: '30×42', '3F': '22×27', '4F': '24×33', '5F': '27×35', '6F': '32×41', '8F': '38×46', '10F': '46×53' };
function szIs(s){ return /^(A[2-6](?!\d)|\d+(\.\d+)?\s*([FPM](?![a-z])|號|cm|公分|[x×*]\s*\d))/i.test(catStr(s)) }
/* 規格只寫 A4、4F 的，補上大約幾公分；自己已經寫了就不重複 */
function szCm(s){ s = catStr(s); if (/\d\s*([x×*]\s*\d|cm|公分)/i.test(s)) return ''; var m = s.match(/^(A[3-6]|\d+[F號])/i), c = m && SZ_CM[m[1].toUpperCase().replace('號', 'F')]; return c ? '約 ' + c + ' 公分' : '' }
function szKey(r){ return [+r.pOrig || +r.price || 0, +r.pMember || 0, +r.pFirst || 0, +r.early || 0, +r.early ? r.earlyUntil || '' : '', +r.pair || 0].join('|') }
function sizeGroups(rows){
  var by = {}, l = [], n = function(g, k){ return k === 'pOrig' ? +g.r.pOrig || +g.r.price || 0 : +g.r[k] || 0 };
  rows.forEach(function(r){ var k = szKey(r); if (!by[k]) l.push(by[k] = { r: r, rows: [], name: '' }); by[k].rows.push(r) });
  /* 整組都下架的排最後，也不算進小／中／大（客人看不到它） */
  var off = function(g){ return g.rows.every(function(r){ return r.on === false }) ? 1 : 0 }, live = l.filter(function(g){ return !off(g) }); if (!live.length) live = l;
  l.sort(function(a, b){ return off(a) - off(b) || n(a, 'pOrig') - n(b, 'pOrig') || n(a, 'pMember') - n(b, 'pMember') || n(a, 'pFirst') - n(b, 'pFirst') });
  var nm = live.every(function(g){ return g.rows.every(function(r){ return szIs(r.spec) && !(+r.hourly > 0) }) }) && SZ_NM[live.length];
  if (nm) l.filter(function(g){ return live.indexOf(g) >= 0 }).forEach(function(g, i){ g.name = nm[i] });
  return l;
}
function catSizeRows(name){ return catRows.filter(function(x){ return x.name === name && !catIsTier(x) }) }
function catSzNm(r){ if (catIsTier(r)) return ''; var g = sizeGroups(catSizeRows(r.name)).find(function(g){ return g.rows.indexOf(r) >= 0 }); return g ? g.name : '' }
function catSzTag(r){ var n = catSzNm(r); return n ? ' <span style="font-size:var(--fs-xs);padding:1px 7px;border-radius:8px;background:#FFF3D6;color:#7A4E00;white-space:nowrap">' + n + '</span>' : '' }

/* 編輯視窗 ②：catEdit.sz＝還沒存的草稿，一組一張卡，按最下面的「儲存」才一起寫 */
function catSzInit(){
  catEdit.sz = sizeGroups(catSizeRows(catEdit.orig.name)).map(function(g){
    var p = { earlyUntil: g.r.earlyUntil || '' }; CAT_UP_P.forEach(function(k){ p[k[0]] = +g.r[k[0]] || 0 });
    return { p: p, items: g.rows.map(function(r){ return { id: r.id, spec: r.spec || '', dur: r.dur || '', on: r.on !== false } }) } });
  catEdit.sz0 = JSON.stringify(catEdit.sz);
}
function catSzRead(){
  if (!catEdit || !catEdit.sz || !document.getElementById('cf-sz')) return;
  var v = function(id){ var x = document.getElementById(id); return x ? x.value : null };
  catEdit.sz.forEach(function(g, a){
    if (v('sz-' + a + '-pOrig') === null) return;
    CAT_UP_P.forEach(function(k){ g.p[k[0]] = catNum(v('sz-' + a + '-' + k[0])) });
    g.p.earlyUntil = catDay(v('sz-' + a + '-until'));
    g.items.forEach(function(it, b){ var s = v('sz-' + a + '-' + b + '-spec'); if (s === null) return; it.spec = catStr(s); it.dur = catStr(v('sz-' + a + '-' + b + '-dur')); it.on = document.getElementById('sz-' + a + '-' + b + '-on').checked });
  });
}
/* 一次打好幾個（30x30、4F）：預覽當場分開算；重畫或儲存時才拆成好幾格（打字中不重畫，不然正要點的欄位會跑掉） */
function catSzSplit(it){
  var l = catStr(it.spec).split(/[、，,]/).map(catStr).filter(function(v, i, z){ return v && z.indexOf(v) === i });
  return l.length < 2 ? [Object.assign(it, { spec: l[0] || '' })] : l.map(function(s, i){ return Object.assign({}, it, { spec: s, id: i ? '' : it.id, ad: i ? '' : it.ad, mats: undefined }) });
}
function catSzItems(g){ return [].concat.apply([], g.items.map(catSzSplit)) }
function catSzFlat(){ var l = []; catEdit.sz.forEach(function(g, a){ catSzItems(g).forEach(function(it){ l.push(Object.assign({ _g: a, hourly: catEdit.orig.hourly }, g.p, { price: 0 }, it)) }) }); return l }
/* 邊打邊更新：小／中／大、家長會看到什麼 */
function catSzLive(){
  catSzRead();
  var all = catSzFlat(), nm = {}; sizeGroups(all).forEach(function(g){ g.rows.forEach(function(r){ nm[r._g] = g.name }) });
  catEdit.sz.forEach(function(g, a){ var x = document.getElementById('sz-nm-' + a); if (x) x.textContent = g.items.every(function(i){ return !i.on }) ? '下架中・客人看不到' : nm[a] || (catEdit.sz.length > 1 ? '價錢 ' + (a + 1) : '價錢') });
  var on = document.getElementById('cf-on'); if (on) on.checked = all.some(function(x){ return x.on });
  catSzMatLive(); catStoreDraw(); catAdSync();
  var pv = document.getElementById('sz-pv'); if (!pv) return;
  var gs = sizeGroups(all.filter(function(x){ return x.on })), f = function(n){ return 'NT$' + n.toLocaleString() };
  pv.innerHTML = '<div style="font-weight:600;margin-bottom:6px">家長會看到' + (gs.length > 1 ? '：先選大小' : '') + '</div>' + (gs.length ? gs.map(function(g){
    var r = g.r, lo = r.pFirst || r.pMember, sp = g.rows.map(function(x){ var c = szCm(x.spec); return catEsc(x.spec || '（只有一種）') + (c ? '<span class="muted">（' + c + '）</span>' : '') });
    return '<div style="display:flex;gap:10px;justify-content:space-between;border-top:1px solid var(--border);padding:7px 0"><div style="min-width:0">' + (g.name ? '<b>' + g.name + '</b>　' : '') + sp.join('、') + (sp.length > 1 ? '<div class="muted" style="font-size:var(--fs-xs)">同價，' + sp.length + ' 種選 1 種</div>' : '') +
      '</div><div style="text-align:right;white-space:nowrap">' + (r.pOrig ? (lo ? '<b>' + f(lo) + '</b><div class="muted" style="font-size:var(--fs-xs)">原價 ' + f(r.pOrig) + '</div>' : '<b>' + f(r.pOrig) + '</b>') : '<span style="color:var(--red)">還沒填價格</span>') + '</div></div>' }).join('') : '<span style="color:var(--red)">全部下架，客人看不到這門課</span>');
}
function catSzDraw(){
  var box = document.getElementById('cf-sz'); if (!box || !catEdit || !catEdit.sz) return;
  catEdit.sz.forEach(function(g){ g.items = catSzItems(g) });
  var Z = catEdit.sz, many = catSzFlat().length > 1, hid = Z.map(catSzHid);
  var h = '<div class="muted" style="font-size:var(--fs-sm);line-height:1.7;margin-bottom:10px">一張卡是一個價錢，<b>同價的尺寸放在同一張卡</b>（可以一次打好幾個，用、分開）。改完按最下面的「儲存」一次存好。</div>' + catSzCopyHtml();
  Z.forEach(function(g, a){
    if (hid[a]) return;
    var pin = function(k, lb, tip){ return catCell(lb, catIn('sz-' + a + '-' + k, g.p[k] || '', 'number', '100%'), tip) };
    h += '<div class="szg"><div class="szh"><b id="sz-nm-' + a + '"></b></div><div style="padding:12px">' +
      '<div class="cg2">' + pin('pOrig', '原價', '') + pin('pMember', '會員・新客價', '') + '</div>' +
      '<details' + (g.p.pFirst || g.p.pair || g.p.early || g.p.earlyUntil ? ' open' : '') + ' style="margin:0 0 12px"><summary style="cursor:pointer;font-size:var(--fs-sm);color:var(--gold3)">初次體驗價、兩人價、早鳥價（選填）</summary><div class="cg2" style="margin-top:10px">' +
        pin('pFirst', '初次體驗價', '留空＝同會員價') + pin('pair', '兩人價', '兩人同行的總價') + pin('early', '早鳥價', '截止前所有人都是這個價') + catCell('早鳥截止', catIn('sz-' + a + '-until', g.p.earlyUntil, 'date', '100%'), '最後一天（含當天）') + '</div></details>' +
      '<div style="font-size:var(--fs-sm);font-weight:600;margin-bottom:6px">這個價錢可以選的尺寸' + (g.items.length > 1 ? ' <span class="muted" style="font-weight:400;font-size:var(--fs-xs)">按 ↑ ↓ 換先後，客人看到的也照這個排</span>' : '') + '</div>';
    g.items.forEach(function(it, b){
      var id = 'sz-' + a + '-' + b, row = it.id && catRows.find(function(x){ return x.id === it.id });
      h += '<div class="citem" data-sz="' + (it.id || '') + '"><div class="szr">' + (!it.id && !it.spec && !it.typing ? catSpecSel(id, a, b) : catIn(id + '-spec', it.spec, 'text', '100%', false, many || !it.id ? '例：4F 畫布' : '只有一種可以留空').replace('<input ', '<input autocomplete="off" ')) + catDurSel(id + '-dur', it.dur) + '</div>' +
        '<div class="cih" style="margin-top:8px;font-size:var(--fs-sm)"><label style="cursor:pointer"><input type="checkbox" id="' + id + '-on" style="width:17px;height:17px;vertical-align:-3px"' + (it.on ? ' checked' : '') + '> 上架</label>' + (g.items.length > 1 ? catSzUpDown(a, b, g.items.length) : '') + '<span style="flex:1"></span>' + (row ? '' : '<span class="muted">新的</span>') +
        (hid.filter(function(x){ return !x }).length > 1 ? '<select onchange="catSzMove(' + a + ',' + b + ',this.value)" style="padding:5px 6px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);width:86px"><option value="">換張卡</option>' + Z.map(function(z, i){ return i === a || hid[i] ? '' : '<option value="' + i + '">' + (z.p.pOrig ? '原價 ' + z.p.pOrig.toLocaleString() : '第 ' + (i + 1) + ' 張') + ' 那張</option>' }).join('') + '</select>' : '') +
        (many ? '<button type="button" class="btn btn-del btn-sm" onclick="catSzDel(' + a + ',' + b + ')">刪除</button>' : '') + '</div>' +
        (row && catDelAsk === row.id ? catSzDelHtml(row) : '') + (row ? catMatHtml(row) : '<div id="' + id + '-mat"></div>') + '</div>';
    });
    h += '<button type="button" class="btn btn-outline btn-sm" onclick="catSzAdd(' + a + ')">＋ 同價再加一種尺寸</button></div></div>';
  });
  h += '<button type="button" class="btn btn-gold btn-sm" onclick="catSzAdd(-1)">＋ 新增一個大小（價錢不同）</button>' + catSzOffHtml(Z, hid) + '<div id="sz-pv" style="background:var(--bg3);border-radius:10px;padding:10px 12px;font-size:var(--fs-sm);line-height:1.6;margin-top:14px"></div>';
  box.innerHTML = h; box.oninput = catSzLive;
  box.onchange = catSzLive;
  catSzLive();
}
function catSzAdd(a){
  catSzRead(); var Z = catEdit.sz, f = catSzFlat();
  if (f.length === 1 && !f[0].spec) { alert('要有兩種以上，請先幫現在這一種填上尺寸（例：A5透明框），客人才分得出來。'); document.getElementById('sz-0-0-spec').focus(); return }
  if (a < 0) { a = Z.length; Z.push({ p: { pOrig: 0, pMember: 0, pFirst: 0, early: 0, earlyUntil: '', pair: 0 }, items: [] }) }
  Z[a].items = catSzItems(Z[a]); Z[a].items.push({ id: '', spec: '', dur: (Z[a].items[0] || f[f.length - 1] || {}).dur || '', on: true }); catSzDraw();
  var x = document.getElementById(Z[a].items.length > 1 ? 'sz-' + a + '-' + (Z[a].items.length - 1) + '-spec' : 'sz-' + a + '-pOrig'); if (x) { x.scrollIntoView({ block: 'center' }); x.focus() }
}
/* 從別門課帶大小、尺寸、價格、時間過來（2026-12-23 大熊：兩門課一樣，重設很累）。只進草稿，按「儲存」才算 */
function catSzCopySrc(){
  var o = catEdit.orig, by = {}, l = []; if (+o.hourly > 0) return l;
  catRows.forEach(function(r){ if (r.name === o.name || r.on === false || !r.spec || !(+r.pOrig > 0) || +r.hourly > 0 || catIsTier(r) || catIsLegacy(r)) return; if (!by[r.name]) l.push(by[r.name] = { name: r.name, cat: r.cat, rows: [] }); by[r.name].rows.push(r) });
  return l.filter(function(c){ return c.cat === o.cat }).concat(l.filter(function(c){ return c.cat !== o.cat }));
}
function catSzCopyHtml(){
  var l = catSzCopySrc(), N = catEdit.szNote; if (!l.length) return '';
  return '<div style="margin-bottom:12px"><select id="sz-copy" onchange="catSzCopy(this.value)" style="width:100%;max-width:420px;padding:8px;border:1px solid var(--gold);border-radius:6px;font-size:var(--fs-sm);background:#fff"><option value="">📋 跟別門課一樣？選一門，整套帶過來</option>' + l.map(function(c){ return '<option value="' + catEsc(c.name) + '">' + catEsc(c.name) + '（' + c.rows.length + ' 種尺寸）</option>' }).join('') + '</select>' +
    (N ? '<div class="citem" style="background:#FFFBF0;border-color:#E8C874;font-size:var(--fs-sm);line-height:1.7;margin-top:8px"><b>已帶入「' + catEsc(N.name) + '」，還沒儲存</b>' + N.txt.map(function(t){ return '<br>' + catEsc(t) }).join('') +
      '<div class="cask" style="margin-top:8px;justify-content:space-between"><label style="cursor:pointer"><input type="checkbox"' + (N.mat ? ' checked' : '') + ' onchange="catEdit.szNote.mat=this.checked;catSzMatLive()" style="width:17px;height:17px;vertical-align:-3px"> 核銷要扣的材料也一起帶（已經設好的不動）</label><button type="button" class="btn btn-outline btn-sm" onclick="catSzUndo()">復原</button></div></div>' : '') + '</div>';
}
function catSzCore(v){ v = catStr(v).toLowerCase().replace(/[×*]/g, 'x').replace(/\s/g, '').replace(/(\d)號/g, '$1f'); return (v.match(/\d+x\d+|a[2-6](?!\d)|\d+f/) || [v])[0] }
function catSzCopy(name){
  var src = catSzCopySrc().find(function(c){ return c.name === name }); if (!src) return;
  catSzRead(); var prev = JSON.stringify(catEdit.sz), mine = [], n = function(l, f){ return l.filter(f).length };
  catEdit.sz.forEach(function(g){ catSzItems(g).forEach(function(it){ if (it.id || it.spec) mine.push({ it: it, p: g.p }) }) });
  var left = mine.slice(), same = [], add = [], take = function(r){
    var c = catSzCore(r.spec), hit = left.find(function(m){ return catStr(m.it.spec).toLowerCase() === catStr(r.spec).toLowerCase() });
    /* 名稱寫法不同但尺寸一樣（40x40cm方形／40x40cm畫布），兩邊都只有一個才算同一個 */
    if (!hit && n(mine, function(m){ return catSzCore(m.it.spec) === c }) === 1 && n(src.rows, function(x){ return catSzCore(x.spec) === c }) === 1) hit = left.find(function(m){ return catSzCore(m.it.spec) === c });
    if (!hit && mine.length === 1) hit = left.find(function(m){ return !m.it.spec });   /* 原本只有一種、沒寫尺寸的 */
    if (hit) left.splice(left.indexOf(hit), 1);
    return hit && hit.it;
  };
  var Z = sizeGroups(src.rows).map(function(g){
    var p = { earlyUntil: g.r.earlyUntil || '' }; CAT_UP_P.forEach(function(k){ p[k[0]] = +g.r[k[0]] || 0 });
    return { p: p, items: g.rows.map(function(r){
      var it = take(r), had = it && it.spec, o = Object.assign({}, it || { id: '' }, { spec: had || r.spec, dur: r.dur || (it && it.dur) || '', on: true, from: catKey(r), fromSpec: had || r.spec });
      (had ? same : add).push(o.spec); return o }) } });
  left.forEach(function(m){ var k = szKey(m.p), g = Z.find(function(z){ return szKey(z.p) === k }); if (!g) Z.push(g = { p: m.p, items: [] }); g.items.push(m.it) });
  catEdit.sz = Z;
  catEdit.szNote = { name: name, prev: prev, mat: true, txt: [add.length ? '新加：' + add.join('、') : '', same.length ? '原本就有，價格和時間改成一樣：' + same.join('、') : '', left.length ? '「' + name + '」沒有的，先留著：' + left.map(function(m){ return m.it.spec || '（沒寫尺寸）' }).join('、') : ''].filter(Boolean) };
  catSzDraw();
}
function catSzUndo(){ if (!catEdit.szNote) return; catEdit.sz = JSON.parse(catEdit.szNote.prev); catEdit.szNote = null; catSzDraw() }
/* 儲存時：帶過來的尺寸，還沒設用料的照來源那門課 */
function catSzCopyMat(name){
  if (!catEdit || !catEdit.szNote || !catEdit.szNote.mat || typeof rcSetItems !== 'function') return;
  catEdit.sz.forEach(function(g){ g.items.forEach(function(it){
    var k = name + '|' + it.spec, src = it.from && it.spec === it.fromSpec && S.recipes && S.recipes[it.from]; if (!src || !(src.items || []).length || ((S.recipes[k] || {}).items || []).length) return;
    catMatPut(k, src.items, src.waste);
  }) });
}
/* 新尺寸用選的：別門課用過的尺寸、庫存裡的畫布和框；也可以自己打（2026-12-23 大熊：要像時間那樣用選單） */
/* 整張卡都是下架的舊尺寸：不佔一張卡，收在下面一排（2026-12-23 大熊：5F 下架了，看不到也刪不掉） */
function catSzHid(g, a, Z){ var off = function(z){ return z.items.length > 0 && z.items.every(function(i){ return i.id && !i.on }) }; return off(g) && Z.some(function(z){ return !off(z) }) }
function catSzOffHtml(Z, hid){
  var h = '';
  Z.forEach(function(g, a){ if (hid[a]) g.items.forEach(function(it, b){
    var row = catRows.find(function(x){ return x.id === it.id }); if (!row) return;
    h += '<div data-off="' + it.id + '" style="padding:8px 0;border-top:1px solid var(--border)"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="flex:1;min-width:70px">' + catEsc(it.spec || '（沒寫尺寸）') + '</b>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="catSzBack(' + a + ',' + b + ')">重新上架</button><button type="button" class="btn btn-del btn-sm" onclick="catSzDel(' + a + ',' + b + ')">刪除</button></div>' + (catDelAsk === it.id ? catSzDelHtml(row) : '') + '</div>' }) });
  return h ? '<div id="sz-off" style="margin-top:16px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;font-size:var(--fs-sm)"><b>已下架的尺寸</b> <span class="muted">客人看不到，不要的可以刪掉</span><div style="margin-top:6px">' + h + '</div></div>' : '';
}
function catSzBack(a, b){
  catSzRead(); var Z = catEdit.sz, g = Z[a], it = g.items[b]; it.on = true;
  if (g.items.length > 1) { g.items.splice(b, 1); Z.push({ p: Object.assign({}, g.p), items: [it] }); a = Z.length - 1 }
  catSzDraw(); var x = document.getElementById('sz-' + a + '-pOrig'); if (x) { x.scrollIntoView({ block: 'center' }); x.focus() } catToast('價錢看一下，再按最下面的「儲存」');
}
function catSpecSel(id, a, b){
  var have = {}, seen = {}, l = [], op = function(v, t){ return '<option value="' + catEsc(v) + '">' + catEsc(t) + '</option>' };
  catSzFlat().forEach(function(x){ if (x.spec) have[catSzCore(x.spec)] = 1 });
  /* 各課寫法不一（4F、4F畫布、4F畫布（33x24cm））：同尺寸只列最多課在用的那個，一樣多就列寫得最清楚的 */
  catRows.forEach(function(r){ var v = catStr(r.spec), c = catSzCore(v); if (r.on === false || catIsTier(r) || catIsLegacy(r) || !/^(\d+x\d+|a[2-6]|\d+f)$/.test(c) || have[c]) return; var g = seen[c] || (seen[c] = {}); g[v] = (g[v] || 0) + 1 });
  Object.keys(seen).forEach(function(c){ l.push(Object.keys(seen[c]).sort(function(x, y){ return seen[c][y] - seen[c][x] || y.length - x.length })[0]) });
  if (typeof rcNatCmp === 'function') l.sort(rcNatCmp);
  var m = catMatOk() ? rcMaterials().filter(function(x){ return catMatBase({ id: x.id }) }) : [];
  return '<select id="' + id + '-spec" aria-label="選尺寸" onchange="catSpecPick(' + a + ',' + b + ',this.value)" style="width:100%;box-sizing:border-box;padding:8px;border:1px solid var(--gold);border-radius:6px;font-size:var(--fs-sm);background:#fff"><option value="">選尺寸…</option>' + op('__own__', '✏️ 自己打') +
    (l.length ? '<optgroup label="其他課用過的尺寸">' + l.map(function(v){ return op(v, v) }).join('') + '</optgroup>' : '') + (m.length ? '<optgroup label="照庫存材料選">' + m.map(function(x){ return op('m:' + x.id, x.name) }).join('') + '</optgroup>' : '') + '</select>';
}
function catSpecPick(a, b, v){
  if (!v) return;
  catSzRead(); var it = catEdit.sz[a].items[b]; it.spec = '';
  if (v.slice(0, 2) === 'm:') { it.typing = true; return catSzMatDo(a, b, 'pick', v.slice(2), '', true) }
  if (v === '__own__') it.typing = true; else it.spec = v;
  catSzDraw();
  if (v === '__own__') document.getElementById('sz-' + a + '-' + b + '-spec').focus();
}
/* 同一個價錢裡，尺寸誰先誰後（2026-12-23 大熊） */
function catSzUpDown(a, b, n){
  return [[-1, '↑', '往前移', b === 0], [1, '↓', '往後移', b === n - 1]].map(function(x){ return '<button type="button" class="btn btn-outline btn-sm" aria-label="' + x[2] + '" title="' + x[2] + '" data-ud="' + a + '-' + b + '-' + x[0] + '" style="min-width:38px;padding-left:0;padding-right:0;justify-content:center' + (x[3] ? ';opacity:.3" disabled' : '"') + ' onclick="catSzSwap(' + a + ',' + b + ',' + x[0] + ')">' + x[1] + '</button>' }).join('');
}
function catSzSwap(a, b, d){
  catSzRead(); var l = catEdit.sz[a].items, it = l[b], box = document.getElementById('cat-modal'), at = function(n){ var x = document.getElementById('sz-' + a + '-' + n + '-spec'); return x ? x.getBoundingClientRect().top : 0 }, y = at(b);
  if (!it || !l[b + d]) return;
  l[b] = l[b + d]; l[b + d] = it; catSzDraw();
  if (box) box.scrollTop += at(b + d) - y;   /* 移動的那格留在手指原本的位置，可以連按 */
}
/* 要存的先後：只有真的換過順序的那張卡才重排，用它們原本的號碼互換，不影響別門課 */
function catSzOrds(){
  var o = {}, mx = catRows.reduce(function(m, r){ return Math.max(m, +r.ord || 0) }, 0);
  catEdit.sz.forEach(function(g, a){
    var n = g.items.map(function(it){ var r = it.id && catRows.find(function(x){ return x.id === it.id }); return r ? +r.ord || 0 : (mx += 10) });
    if (n.every(function(v, i){ return !i || n[i - 1] <= v })) return;
    n.sort(function(x, y){ return x - y }).forEach(function(v, i){ if (i && n[i] <= n[i - 1]) n[i] = n[i - 1] + 1; o[a + '-' + i] = n[i] });
  });
  return o;
}
function catSzMove(a, b, to){ if (to === '') return; catSzRead(); var Z = catEdit.sz, it = Z[a].items.splice(b, 1)[0]; Z[+to].items.push(it); catEdit.sz = Z.filter(function(g){ return g.items.length }); catSzDraw() }
/* 刪除在卡片上直接確認，不跳視窗：瀏覽器連續跳幾次之後會把視窗擋掉，按了就像沒反應（2026-12-23 大熊：不能個別刪除？） */
var catDelAsk = '';
function catSzDelHtml(row){
  var one = !catRows.some(function(r){ return r.name === row.name && r.id !== row.id && !catIsTier(r) }), sp = row.spec || '這個尺寸';
  var ad = (catAddons || []).filter(function(x){ var l = catAdSpecs(x); return x.course === row.name && l && l.every(function(v){ return v === row.spec }) }).map(function(x){ return x.name });
  return '<div class="cdel" style="margin-top:8px;padding:10px 12px;border:1px solid var(--red);border-radius:8px;background:#FFF5F3;font-size:var(--fs-sm);line-height:1.6">' +
    (one ? '這是最後一個已經存好的尺寸，不能刪。新加的請先儲存；整門課都不要的話，按最下面的「刪除這門課」。' : '<b>確定刪除「' + catEsc(sp) + '」？</b><br>刪了就救不回來，舊預約不受影響。' + (ad.length ? '<br>只有這個尺寸能選的加購也會一起刪：' + ad.map(catEsc).join('、') : '')) +
    '<div class="cask" style="margin-top:8px">' + (one ? '' : '<button type="button" class="btn btn-del btn-sm" onclick="catDelAsk=\'\';catDelete(false,\'' + row.id + '\',true)">確定刪除</button>') + '<button type="button" class="btn btn-outline btn-sm" onclick="catDelAsk=\'\';catMatRedraw()">' + (one ? '知道了' : '不要刪') + '</button></div></div>';
}
function catSzDel(a, b){
  catSzRead(); var it = catEdit.sz[a].items[b]; if (it.id) { catDelAsk = it.id; catSzDraw(); return }
  catEdit.sz[a].items.splice(b, 1); catEdit.sz = catEdit.sz.filter(function(g){ return g.items.length }); catSzDraw();
}
function catSzAll(on){ if (!catEdit || !catEdit.sz) return; catSzRead(); catEdit.sz.forEach(function(g){ g.items.forEach(function(it){ it.on = on }) }); catSzDraw() }
function catCancel(){
  if (catEdit && catEdit.sz) { catSzRead(); if (JSON.stringify(catEdit.sz) !== catEdit.sz0 && !confirm('大小、價格有改過還沒儲存，確定不要存嗎？')) return }
  catCloseModal();
}
/* 一組價格填得合不合理；有不對的回 false */
function catPriceOk(v, tag){
  tag = tag ? '「' + tag + '」' : '';
  if (v.early && !v.earlyUntil) { alert(tag + '有填早鳥價，請也填早鳥截止日'); return false }
  if (!v.early && v.earlyUntil) { alert(tag + '有填早鳥截止日，請也填早鳥價'); return false }
  if ((v.pMember || v.pFirst) && !v.pOrig) { alert(tag + '有填會員價或初次體驗價，請先填原價（課程卡片要先顯示原價）'); return false }
  if (v.pOrig && v.pMember && v.pMember >= v.pOrig && !confirm(tag + '會員價（' + v.pMember + '）沒有比原價（' + v.pOrig + '）低，確定嗎？')) return false;
  if (v.pOrig && v.pFirst && v.pFirst >= v.pOrig && !confirm(tag + '初次體驗價（' + v.pFirst + '）沒有比原價（' + v.pOrig + '）低，確定嗎？')) return false;
  if (v.pOrig && v.early && v.early >= v.pOrig && !confirm(tag + '早鳥價（' + v.early + '）沒有比原價（' + v.pOrig + '）低，確定嗎？')) return false;
  var lo = Math.min.apply(null, [v.pMember, v.pFirst].filter(function(n){ return n > 0 }).concat([1e9]));
  if (v.early && lo < 1e9 && v.early > lo && !confirm(tag + '早鳥價（' + v.early + '）比會員價／體驗價（' + lo + '）還高：那些客人早鳥期間反而要付比較多。確定嗎？')) return false;
  if (v.earlyUntil && v.earlyUntil < catToday() && !confirm(tag + '早鳥截止日已經過了，存下來會是「已過期」，確定嗎？')) return false;
  return true;
}
/* 存檔前檢查整張草稿；沒問題回傳除了主要那一列以外、有改到的列 */
async function catSzPlan(){
  catSzRead();
  if (catEdit.sz.some(function(g){ return catSzItems(g).length !== g.items.length })) catSzDraw();
  var f = catSzFlat(), seen = {}, i;
  for (i = 0; i < f.length; i++) {
    var x = f[i], old = x.id && catRows.find(function(r){ return r.id === x.id });
    if (!x.spec && f.length > 1) { alert('有一個尺寸還沒填名稱，請填好（例：4F 畫布），不要的話按「刪除」。'); return null }
    if (/[.#$\[\]\/]/.test(x.spec) && !(old && old.spec === x.spec)) { alert('「' + x.spec + '」不能有 . / # $ [ ] 這些符號，請換個寫法。'); return null }
    var k = x.spec.toLowerCase(); if (seen[k]) { alert('「' + x.spec + '」重複了，同一門課每個尺寸只能有一個。'); return null } seen[k] = 1;
    if (!x.id && !x.pOrig) { alert('「' + x.spec + '」那張卡還沒填原價。'); return null }
  }
  for (i = 0; i < catEdit.sz.length; i++) if (!catPriceOk(catEdit.sz[i].p, catEdit.sz.length > 1 ? catEdit.sz[i].items[0].spec : '')) return null;
  var todo = [], od = catSzOrds(), sq = {}; catEdit.ordTo = 0;
  f.forEach(function(x){
    sq[x._g] = (sq[x._g] || 0) + 1; var no = od[x._g + '-' + (sq[x._g] - 1)];
    if (x.id === catEdit.id) { catEdit.ordTo = no || 0; return }
    var d = { spec: x.spec, dur: x.dur, on: x.on, earlyUntil: x.earlyUntil }; CAT_UP_P.forEach(function(k){ d[k[0]] = x[k[0]] }); if (no) d.ord = no;
    var old = x.id && catRows.find(function(r){ return r.id === x.id });
    if (old && Object.keys(d).every(function(k){ return k === 'on' ? d.on === (old.on !== false) : (d[k] || '') === ((typeof d[k] === 'number' ? +old[k] : old[k]) || '') })) return;
    if (!x.id) d.store = x.store || catEdit.orig.store || 'flagship';
    var mt = !x.id && x.spec && catMatOk() ? catSzMats(x) : null;
    todo.push({ id: x.id, d: d, ad: x.ad, mats: mt && mt.items.length ? mt : null });
  });
  /* 動手之前先確認都沒被別人改過，才不會存一半 */
  var cur = await Promise.all(todo.map(function(t){ return t.id ? catFb('GET', '/courseCatalog/rows/' + t.id + '/updatedAt') : null }));
  if (todo.some(function(t, i){ return t.id && (cur[i] || '') !== ((catRows.find(function(r){ return r.id === t.id }) || {}).updatedAt || '') })) { alert('這門課剛剛被別人改過了，沒有儲存。請關掉視窗、按「↻ 重新讀取」後再改。'); return null }
  return todo;
}
async function catSzWrite(todo, base){
  for (var i = 0; i < todo.length; i++) {
    var t = todo[i], old = t.id ? catRows.find(function(r){ return r.id === t.id }) : null, row = Object.assign(JSON.parse(JSON.stringify(old || base)), t.d, { up: false });
    if (!old) Object.assign(row, { id: 'n' + Date.now().toString(36) + i + Math.floor(Math.random() * 1296).toString(36), src: 'new', price: 0, addon: '', ord: t.d.ord || catRows.reduce(function(m, r){ return Math.max(m, +r.ord || 0) }, 0) + 10 });
    row.updatedAt = new Date().toISOString(); row.updatedBy = catBy();
    await catFb('PUT', '/courseCatalog/rows/' + row.id, row);
    await catLog(old ? 'edit' : 'add', row, old, row);
    if (old) catRows[catRows.indexOf(old)] = row; else catRows.push(row);
    if (t.mats) catMatPut(catKey(row), t.mats.items, t.mats.waste);
    /* 改了尺寸名稱：用料複製過去、指定這個尺寸的加購跟著改 */
    var was = old ? old.spec || '' : t.ad || row.spec;
    if (was !== row.spec) {
      if (old && catRecipeCopy(catKey(old), catKey(row)) && typeof save === 'function') save();
      for (var j = 0; j < (catAddons || []).length; j++) {
        var a = catAddons[j], l = catAdSpecs(a); if (a.course !== row.name || !l || l.indexOf(was) < 0) continue;
        l = l.map(function(x){ return x === was ? row.spec : x });
        var pt = { spec: l[0], specs: l.length > 1 ? l : null, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
        await catFb('PATCH', '/courseCatalog/addons/' + a.id, pt); Object.assign(a, pt);
      }
    }
  }
}
/* ── 用料：尺寸和材料一起設（2026-12-23 大熊：打尺寸就直接對應材料，不要存完再回來設）──
   已經存過的尺寸：改了馬上生效。還沒存的：記在草稿 it.mats，按「儲存」一起寫；沒動過就照名稱自動對 */
function catMatRedraw(){ catSzRead(); catSzDraw() }
function catMatOk(){ return typeof rcMaterials === 'function' && typeof S !== 'undefined' }
function catMatNm(id){ var m = rcMat(id); return m ? m.name : '材料' }
function catMatBase(i){ var m = rcMat(i.id); return i.grp === '基底材' || !!m && (m.cat === '畫布' || /畫布|框|木板|鏡/.test(m.name || '')) }
/* 庫存裡跟這個尺寸名稱對得上的（4F 不會對到 14F） */
function catMatCands(spec){
  var N = function(v){ return catStr(v).toLowerCase().replace(/[×*]/g, 'x').replace(/\s/g, '').replace(/(\d)號/g, '$1f') }, t = N(spec), m = t.match(/\d+x\d+|a[2-6](?!\d)|\d+[fpm](?![a-z])/); if (!m) return [];
  var l = rcMaterials().filter(function(x){ var n = N(x.name), at = n.indexOf(m[0]); return at >= 0 && !/[\da-z]/.test(n.charAt(at - 1)) && !/\d/.test(n.charAt(at + m[0].length)) && catMatBase({ id: x.id }) });
  ['框', '畫布', '木板', '厚'].forEach(function(k){ if (t.indexOf(k) >= 0) { var f = l.filter(function(x){ return x.name.indexOf(k) >= 0 }); if (f.length || k !== '厚') l = f } });
  var same = l.filter(function(x){ return N(x.name) === t }); return same.length === 1 ? same : l;
}
/* 選好這個尺寸用哪一種畫布／框，其他材料（膠、托盤…）照同一門課已經設好的尺寸 */
function catMatTpl(name, to){
  var m = rcMat(to), src = catSizeRows(name).find(function(r){ return catRecipeCount(r) > 0 }), r = src && S.recipes[catKey(src)], its = r && r.items || [];
  var base = its.find(catMatBase), g = base && catStr(base.grp), one = base && m && catMatBase({ id: to }) ? Object.assign({}, base, { id: m.id }) : { id: m ? m.id : to, qty: 1, scale: rcIsScale(m) }; delete one.grp;
  var rest = JSON.parse(JSON.stringify(its)).filter(function(i){ var x = rcMat(i.id); return x && String(i.id) !== String(one.id) && i.id !== (base || {}).id && !(g && catStr(i.grp) === g) && !(m && x.cat === m.cat && catMatBase(i)) });
  return { items: [one].concat(rest), waste: r && r.waste || 0 };
}
/* 還沒存的尺寸現在算用哪些材料 */
function catSzMats(it){
  var o = catEdit.orig, R = S.recipes || {}, r = R[o.name + '|' + it.spec], N = catEdit.szNote, f = it.from && it.spec === it.fromSpec && N && N.mat && R[it.from];
  if (it.mats) return { items: it.mats, waste: it.waste, cands: it.mats.length ? [] : catMatCands(it.spec) };
  if (!it.spec) return { items: [], cands: [] };
  if (r && (r.items || []).length) return { items: r.items, why: '這個尺寸以前設過，照舊' };
  if (f && (f.items || []).length) return { items: f.items, waste: f.waste, why: '照「' + N.name + '」' };
  var c = catMatCands(it.spec); return c.length === 1 ? Object.assign(catMatTpl(o.name, c[0].id), { why: '已自動對好' }) : { items: [], cands: c };
}
function catMatPut(k, items, waste){
  if (!S.recipes) S.recipes = {};
  if (!S.recipes[k]) S.recipes[k] = { items: [], note: '' };
  if (waste && !S.recipes[k].waste) S.recipes[k].waste = waste;
  rcSetItems(k, JSON.parse(JSON.stringify(items)));
}
/* call＝按鈕要呼叫的開頭，例 "catMatDo('id'," */
function catMatList(its, call, note, cands, nameless){
  var st = 'padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);background:#fff;box-sizing:border-box';
  var h = '<div class="cmat" style="margin-top:8px;font-size:var(--fs-sm)"><b>核銷會扣的材料</b> <span class="muted" style="font-size:var(--fs-xs)">' + catEsc(note) + '</span>';
  h += its.map(function(i, n){
    var m = rcMat(i.id), g = catStr(i.grp), many = g && its.filter(function(y){ return catStr(y.grp) === g }).length > 1;
    return '<div style="display:flex;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--border)"><span style="flex:1;min-width:0">' + (m ? catEsc(m.name) : '<span style="color:var(--red)">材料已刪除</span>') +
      (many ? ' <span class="muted" style="font-size:var(--fs-xs)">只扣其中一種，核銷時選</span>' : '') + (m && m.noStock ? ' <span class="muted" style="font-size:var(--fs-xs)">只算成本，不扣庫存</span>' : '') + '</span>' +
      '<input type="number" min="0" step="any" onwheel="this.blur()" aria-label="用量" value="' + (+i.qty || 0) + '" onchange="' + call + '\'qty\',' + n + ',this.value)" style="width:64px;text-align:right;' + st + '"><span class="muted" style="min-width:1.5em">' + catEsc(m && m.unit || '') + '</span>' +
      '<button type="button" class="btn btn-outline btn-sm" style="color:var(--red)" onclick="' + call + '\'del\',' + n + ')">拿掉</button></div>' }).join('');
  if (!its.length && !nameless) h += '<div style="font-size:var(--fs-xs);color:var(--red);margin-top:4px">' + (cands.length ? '庫存有 ' + cands.length + ' 種對得上，點一下這個尺寸用的：' : '還沒選材料，核銷時扣不到庫存。') + '</div>' +
    (cands.length ? '<div class="cask" style="gap:6px;margin:6px 0">' + cands.slice(0, 8).map(function(m){ return '<button type="button" class="cchip" onclick="' + call + '\'pick\',\'' + catEsc(m.id) + '\')">' + catEsc(m.name) + '</button>' }).join('') + '</div>' : '');
  return h + '<select aria-label="選材料" onchange="' + call + '\'' + (its.length ? 'add' : 'pick') + '\',this.value)" style="width:100%;margin-top:4px;' + st + '">' + rcAddOpts(rcMaterials(), '').replace('＋ 加入材料', its.length ? '＋ 再加一種材料' : nameless ? '或直接選材料，名稱會自動填好' : '從庫存選材料…') + '</select></div>';
}
/* 對一份清單做一個動作；不能做就提醒並回 null */
function catMatOp(l, op, n, v){
  l = l.slice();
  if (op === 'del') return l.filter(function(y, k){ return k !== n });
  if (op === 'qty') { v = parseFloat(v); if (!(v > 0)) { alert('數量要大於 0。不用這個材料的話，請按「拿掉」。'); return null } l[n] = Object.assign({}, l[n], { qty: v }); return l }
  if (l.some(function(i){ return String(i.id) === String(n) })) { alert('「' + catMatNm(n) + '」已經在上面了。要用兩個的話，改數量就好。'); return null }
  var m = rcMat(n); return l.concat([{ id: m ? m.id : n, qty: 1, scale: rcIsScale(m) }]);
}
function catMatHtml(x){
  if (!catMatOk()) return '';
  var its = catRecipeCount(x) ? S.recipes[catKey(x)].items : [];
  return catMatList(its, "catMatDo('" + x.id + "',", '改了馬上生效', its.length ? [] : catMatCands(x.spec));
}
function catMatDo(id, op, n, v){
  var x = catRows.find(function(r){ return r.id === id }); if (!x || n === '') return;
  var k = catKey(x), its = ((S.recipes || {})[k] || {}).items || [], t = op === 'pick' ? catMatTpl(x.name, n) : { items: catMatOp(its, op, n, v) };
  if (t.items) { catMatPut(k, t.items, t.waste); renderCatalog(); catToast((x.spec || x.name) + ' 的材料改好了 ✓') }
  catMatRedraw();
}
/* 還沒存的尺寸 */
function catSzMatHtml(a, b, it){
  var l = catStr(it.spec).split(/[、，,]/).map(catStr).filter(Boolean), call = 'catSzMatDo(' + a + ',' + b + ',';
  if (!l.length && !it.typing && !it.mats) return '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px">選好尺寸，材料會自動對好</div>';
  if (l.length > 1) return '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px">打了 ' + l.length + ' 個尺寸　<button type="button" class="btn btn-outline btn-sm" onclick="catMatRedraw()">分開，各自對材料</button></div>';
  var m = catSzMats(it); return catMatList(m.items, call, m.why || (it.spec ? '按「儲存」一起存' : ''), m.cands || [], !it.spec);
}
function catSzMatDo(a, b, op, n, v, read){
  if (n === '') return;
  if (!read) catSzRead();
  var it = catEdit.sz[a].items[b], cur = catSzMats(it), t = op === 'pick' ? catMatTpl(catEdit.orig.name, n) : { items: catMatOp(cur.items, op, n, v), waste: cur.waste };
  if (t.items) { it.mats = JSON.parse(JSON.stringify(t.items)); it.waste = t.waste || 0; if (op === 'pick' && !it.spec && !/[.#$\[\]\/、，,]/.test(catMatNm(n))) it.spec = catStr(catMatNm(n)) }
  catSzDraw();
}
/* 打字時只換材料那一塊，內容沒變就不動 */
function catSzMatLive(){
  if (!catMatOk()) return;
  catEdit.sz.forEach(function(g, a){ g.items.forEach(function(it, b){
    var x = !it.id && document.getElementById('sz-' + a + '-' + b + '-mat'); if (!x) return;
    var k = JSON.stringify([it.spec, it.typing, it.mats, it.from, catEdit.szNote && catEdit.szNote.mat]); if (x._k !== k) { x._k = k; x.innerHTML = catSzMatHtml(a, b, it) }
  }) });
}
/* 直接點尺寸，開／關這個加購 */
async function catAdSize(id, enc){
  var a = (catAddons || []).find(function(x){ return x.id === id }), sp = decodeURIComponent(enc); if (!a || catBusy) return;
  catAdPrep();
  var on = catSizesOf(a.course).map(function(x){ return x.spec }).filter(function(x){ return x === sp ? !catAdHas(a, x) : catAdHas(a, x) });
  if (!on.length) { alert('至少要留一個尺寸。整個不要的話，請按「編輯」再刪除。'); return }
  catBusy = true;
  try {
    var cur = await catFb('GET', '/courseCatalog/addons/' + a.id + '/updatedAt');
    if ((cur || '') !== (a.updatedAt || '')) { alert('這個加購項目剛剛被別人改過了，沒有儲存。請關掉視窗、按「↻ 重新讀取」後再改。'); return }
    var b4 = JSON.parse(JSON.stringify(a)), pt = Object.assign(catAdScope(on, a.course), { updatedAt: new Date().toISOString(), updatedBy: catBy() });
    await catFb('PATCH', '/courseCatalog/addons/' + a.id, pt); Object.assign(a, pt); catAdMark();
    await catLog('addonEdit', { id: a.id, name: a.course, spec: a.spec }, b4, a);
    catAddonDraw(); renderCatalog(); catToast(catSavedMsg());
  } catch (err) { alert('儲存失敗：' + err.message) } finally { catBusy = false }
}
/* 加購那區跟著 ② 正在填的尺寸走。正在填加購時只換尺寸那排，打好的字不動 */
/* get(尺寸)＝{on 有沒有勾, own 這個尺寸自己的價（空白＝跟上面一樣）} */
function catAdSizeHtml(sizes, get){
  if (sizes.length < 2) return '';
  return '<div style="margin-bottom:10px;font-size:var(--fs-sm)"><div style="font-weight:600">哪些尺寸可以加購？各加多少？</div><div class="muted" style="font-size:var(--fs-xs);margin:2px 0 6px">價錢空白＝跟上面填的一樣；不一樣的才要填</div>' + sizes.map(function(x){
    var g = get(x.spec);
    return '<div style="display:flex;gap:10px;align-items:center;padding:5px 0;border-top:1px solid var(--border)"><label style="cursor:pointer;flex:1;min-width:0"><input type="checkbox" class="ad-sz" value="' + catEsc(x.spec) + '"' + (g.on ? ' checked' : '') + ' style="width:17px;height:17px;vertical-align:-3px"> ' + (x.tag ? '<b>' + x.tag + '</b>　' : '') + catEsc(x.lb || x.spec) + '</label>' +
      '<span>＋</span><input type="number" min="0" step="1" onwheel="this.blur()" class="ad-szp" value="' + (g.own || '') + '" placeholder="同上" style="width:92px;box-sizing:border-box;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)"></div>' }).join('') + '</div>';
}
function catAdRows(){ return Array.prototype.map.call(document.querySelectorAll('#ad-szs .ad-sz'), function(x){ return { v: x.value, on: x.checked, own: catNum(x.closest('div').querySelector('.ad-szp').value) } }) }
function catAdSync(){
  var box = document.getElementById('cf-addons'); if (!box || !catEdit || !catEdit.sz) return;
  var sizes = catSizesOf(catEdit.orig.name), sig = JSON.stringify(sizes); if (box._sig === sig) return;
  if (!catAddonEdit) { catAddonDraw(); return }
  var o = document.getElementById('ad-szs'); if (!o) return;
  var was = {}, l = catAdRows(), every = l.length ? l.every(function(x){ return x.on }) : !catAdSpecs(catAddonEdit); l.forEach(function(x){ was[x.v] = x });
  box._sig = sig; o.innerHTML = catAdSizeHtml(sizes, function(v){ return was[v] || { on: every } });   /* 本來全勾的，新尺寸也自動勾 */
}
/* 同一個加購、不同尺寸不同價：資料是同名的好幾筆（預約頁、核銷照尺寸對），畫面上合成一項 */
function catAdFams(r){
  var by = {}, l = [];
  catAddonsAll(r).forEach(function(a){ var k = [a.name, catAddonKind(a), a.unit === 'hour', catAddonQty(a), catStr(a.desc)].join('|'); if (!by[k]) l.push(by[k] = []); by[k].push(a) });
  return l;
}
function catAdOne(fam, v){ return fam.find(function(a){ return catAdSpecs(a) && catAdHas(a, v) }) || fam.find(function(a){ return catAdHas(a, v) }) }
/* 存加購前先把草稿讀進來、一次打好幾個的拆開 */
function catAdPrep(){ if (!catEdit || !catEdit.sz) return; catSzRead(); if (catEdit.sz.some(function(g){ return catSzItems(g).length !== g.items.length })) catSzDraw(); else catAdSync() }
/* 加購指定到還沒儲存的尺寸：記住當時的名字，之後改名、儲存時加購跟著改 */
function catAdMark(){
  if (!catEdit || !catEdit.sz) return;
  catEdit.sz.forEach(function(g){ g.items.forEach(function(it){ var v = it.ad || it.spec; if (!it.id && v && (catAddons || []).some(function(a){ var l = catAdSpecs(a); return a.course === catEdit.orig.name && l && l.indexOf(v) >= 0 })) it.ad = v }) });
}
/* ③ 課程編輯視窗裡的「加購」區塊：整門課的加購都列出來，每一項標出哪些尺寸有 */
function catAddonDraw(){
  var box = document.getElementById('cf-addons'); if (!box || !catEdit) return;
  var r = catEdit.orig || catEdit.row, fams = catAdFams(r), list = fams.map(function(f){ return f[0] }), E = catAddonEdit, sizes = catSizesOf(r.name);
  box._sig = JSON.stringify(sizes);
  var sty = 'padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)';
  var h = '';
  if (r.addon) h += '<div class="card" style="background:#fbf6e8;border-color:var(--gold-line);font-size:var(--fs-xs);line-height:1.7;margin-bottom:8px">試算表舊的「可加購」備註欄寫著：「' + catEsc(r.addon) + '」。那只是文字備註，客人選不到。要讓客人能加購，請按下面的按鈕建立。</div>';
  if (!list.length && !E) h += '<div class="cask" style="margin-bottom:8px"><button type="button" class="cchip on">✓ 沒有加購</button></div>';
  if (list.length && sizes.length > 1) h += '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:8px">綠色＝這個尺寸可以加購。點一下就開或關，馬上生效。</div>';
  list.forEach(function(a, n){
    var fam = fams[n], ps = fam.map(function(x){ return +x.price || 0 }), lo = Math.min.apply(null, ps), hi = Math.max.apply(null, ps);
    h += '<div ondragover="event.preventDefault()" ondrop="catAdDrop(event,\'' + a.id + '\')" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:6px">' +
      (list.length > 1 ? '<span draggable="true" title="按住拖移，換順序" ondragstart="catAdDragStart(event,\'' + a.id + '\')" style="cursor:grab;color:var(--text3);font-size:17px;user-select:none">⠿</span>' : '') +
      '<div style="flex:1 1 200px;min-width:0"><span class="muted" style="font-size:var(--fs-xs)">' + CAT_AD_KIND[catAddonKind(a)] + '</span><br><b>' + catEsc(a.name) + '</b>　' + (hi > lo ? '+NT$' + lo.toLocaleString() + '～' + hi.toLocaleString() + '（看尺寸）' : catEsc(catAddonPriceTxt(a))) + (a.desc ? '<div style="font-size:var(--fs-sm);white-space:pre-line">' + catEsc(a.desc) + '</div>' : '') +
      (sizes.length > 1 ? '<div class="cask" style="margin-top:7px">' + sizes.map(function(x){ var m = catAdOne(fam, x.spec), y = !!m;
        return '<button type="button" class="cchip' + (y ? ' on' : '') + '" aria-pressed="' + y + '" onclick="' + (fam.length > 1 ? 'catAddonOpen(\'' + a.id + '\')' : 'catAdSize(\'' + a.id + '\',\'' + encodeURIComponent(x.spec).replace(/'/g, '%27') + '\')') + '">' + (y ? '✓ ' : '') + (x.tag ? x.tag + '・' : '') + catEsc(x.lb || x.spec) + (y && hi > lo ? ' +' + (+m.price).toLocaleString() : '') + '</button>' }).join('') + '</div>' : '') + '</div>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="catAddonOpen(\'' + a.id + '\')">編輯</button></div>';
  });
  if (list.length > 1 && !E) h += '<div ondragover="event.preventDefault()" ondrop="catAdDrop(event,\'END\')" class="muted" style="font-size:var(--fs-xs);text-align:center;border:1px dashed var(--border);border-radius:8px;padding:4px;margin-bottom:8px">拖到這裡＝排最後</div>';
  if (E) {
    h += '<div style="background:var(--bg3);border-radius:10px;padding:10px 12px;margin:6px 0">' +
      '<div style="font-weight:600;font-size:var(--fs-sm);margin-bottom:8px">' + (E._new ? '新增加購項目' : '編輯加購項目') + '</div>' +
      '<div style="margin-bottom:8px"><select id="ad-kind" style="' + sty + '">' + Object.keys(CAT_AD_KIND).filter(function(k){ return k !== 'size' || catAddonKind(E) === 'size' }).map(function(k){ return '<option value="' + k + '"' + (catAddonKind(E) === k ? ' selected' : '') + '>' + CAT_AD_KIND[k] + '</option>' }).join('') + '</select> <span class="muted" style="font-size:var(--fs-xs)">客人會看到它排在這一類下面</span></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">' +
      '<input id="ad-name" placeholder="加購名稱（例：雙層流動、原木框）" value="' + catEsc(E.name) + '" style="flex:1 1 180px;min-width:150px;' + sty + '">' +
      '<input id="ad-price" type="number" min="0" step="1" onwheel="this.blur()" placeholder="加多少" value="' + catEsc(E.price || '') + '" style="width:100px;' + sty + '">' +
      '<select id="ad-unit" style="' + sty + '"><option value="fixed"' + (E.unit !== 'hour' ? ' selected' : '') + '>固定金額</option><option value="hour"' + (E.unit === 'hour' ? ' selected' : '') + '>每小時</option></select></div>' +
      '<textarea id="ad-desc" rows="2" placeholder="內容說明（選填，客人看得到）例：多一層海浪、多一種顏色" style="width:100%;box-sizing:border-box;margin-bottom:8px;font-family:inherit;' + sty + '">' + catEsc(E.desc || '') + '</textarea>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><select id="ad-qty" onchange="catAddonQtyUi()" style="' + sty + '"><option value="one"' + (catAddonQty(E) > 1 ? '' : ' selected') + '>只能加購 1 個</option><option value="multi"' + (catAddonQty(E) > 1 ? ' selected' : '') + '>客人可以選數量</option></select>' +
      '<span id="ad-maxbox" style="' + (catAddonQty(E) > 1 ? '' : 'display:none;') + '"><span class="muted" style="font-size:var(--fs-xs)">最多</span> <input id="ad-max" type="number" min="2" max="99" step="1" onwheel="this.blur()" value="' + (catAddonQty(E) > 1 ? catAddonQty(E) : 10) + '" style="width:70px;' + sty + '"> <span class="muted" style="font-size:var(--fs-xs)">個（上面的金額是每個的價）</span></span></div>' +
      '<div id="ad-szs">' + catAdSizeHtml(sizes, function(v){ var m = E.fam ? catAdOne(E.fam, v) : E; return { on: !!m, own: m && +m.price !== +E.price ? +m.price : 0 } }) + '</div>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:8px">固定金額：加購一次收這個價。每小時：客人選幾小時就乘幾倍（例如地毯這種計時的課）。可以選數量：客人想加購幾個就乘幾倍（例如加購 8 個杯墊，每個 300 ＝ 2,400）。急件一律照件數算，不用設數量。</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-gold btn-sm" onclick="catAddonSave()">儲存這個加購</button>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="catAddonEdit=null;catAddonDraw()">取消</button>' +
      (E._new ? '' : '<button type="button" class="btn btn-del btn-sm" style="margin-left:auto" onclick="catAddonDelete()">刪除</button>') + '</div>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin-top:6px">加購項目是單獨存的，按「儲存這個加購」就存好；② 還沒儲存的尺寸，要按最下面的「儲存」客人才看得到。</div></div>';
  } else h += '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
    '<button type="button" class="btn btn-outline btn-sm" onclick="catAddonNew(\'extra\')">＋ 加內容</button>' +
    '<button type="button" class="btn btn-outline btn-sm" onclick="catAddonNew(\'rush\')">＋ 急件</button></div>';
  box.innerHTML = h;
}
/* 說明裡寫「可加購原木框600元」這種：抓出名稱和金額，一鍵建立成正式的加購項目（所有規格都有，固定金額，可再編輯） */
function catDescAddon(r){
  var m = String(r.desc || '').match(/可加購\s*([^\d，。,；;、\s]{1,12}?)\s*(\d{2,5})\s*元/);
  return m ? { name: m[1], price: +m[2] } : null;
}
async function catAddonFromDesc(enc){
  if (catBusy) return;
  var name = decodeURIComponent(enc), r = catRows.find(function(x){ return x.name === name }); if (!r) return;
  var m = catDescAddon(r); if (!m) return;
  if (!confirm('為「' + name + '」建立加購項目：' + m.name + '　' + m.price + ' 元（每個規格都有、固定金額、只能加購 1 個）？\n建立後可以在課程編輯視窗裡再改。')) return;
  catBusy = true;
  try {
    var id = 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), now = new Date().toISOString();
    var item = { id: id, course: name, spec: '', name: m.name, price: m.price, unit: 'fixed', maxQty: 1, sort: ((catAddons || []).filter(function(a){ return a.course === name }).length) + 1, on: true, src: 'desc', updatedAt: now, updatedBy: catBy() };
    await catFb('PUT', '/courseCatalog/addons/' + id, item);
    await catLog('addonAdd', { id: id, name: name, spec: '' }, null, item);
    (catAddons = catAddons || []).push(item); renderCatalog();
  } catch (err) { alert('建立失敗：' + err.message) } finally { catBusy = false }
}
var catAdDragId = null;
function catAdDragStart(ev, id){ catAdDragId = id; try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', id) } catch (e) {} }
async function catAdDrop(ev, dst){
  ev.preventDefault(); var src = catAdDragId; catAdDragId = null;
  if (!src || src === dst || catBusy || !catEdit) return;
  var list = catAdFams(catEdit.orig || catEdit.row);
  var ia = list.findIndex(function(f){ return f[0].id === src }); if (ia < 0) return;
  var it = list.splice(ia, 1)[0], ib = dst === 'END' ? list.length : list.findIndex(function(f){ return f[0].id === dst });
  if (ib < 0) return;
  list.splice(ib, 0, it);
  var changed = []; list.forEach(function(f, i){ f.forEach(function(a){ if ((+a.sort || 0) !== i + 1) changed.push({ a: a, sort: i + 1 }) }) });
  if (!changed.length) return;
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    await Promise.all(changed.map(function(x){ return catFb('PATCH', '/courseCatalog/addons/' + x.a.id, { sort: x.sort, updatedAt: now, updatedBy: by }) }));
    changed.forEach(function(x){ x.a.sort = x.sort; x.a.updatedAt = now; x.a.updatedBy = by });
    await catLog('addonReorder', { id: '', name: (catEdit.orig || catEdit.row).name }, null, { count: changed.length });
    catAddonDraw(); renderCatalog();
  } catch (err) { alert('排序沒有存好：' + err.message) } finally { catBusy = false }
}
function catAddonQtyUi(){
  var q = document.getElementById('ad-qty'), b = document.getElementById('ad-maxbox');
  if (q && b) b.style.display = q.value === 'multi' ? '' : 'none';
}
function catAddonNew(kind){ var ru = kind === 'rush'; catAddonEdit = { _new: true, kind: kind || 'extra', id: 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), name: ru ? '急件・當天帶走' : '', price: 0, unit: 'fixed', maxQty: ru ? 10 : 1, spec: '', sort: ((catAddonsAll(catEdit.orig || catEdit.row).length) + 1) }; catAddonDraw() }
function catAddonOpen(id){
  var a = (catAddons || []).find(function(x){ return x.id === id }); if (!a) return;
  var fam = catAdFams(catEdit.orig || catEdit.row).find(function(f){ return f.indexOf(a) >= 0 }) || [a];
  catAddonEdit = Object.assign(JSON.parse(JSON.stringify(fam[0])), { fam: JSON.parse(JSON.stringify(fam)) }); catAddonDraw();
}
async function catAddonSave(){
  if (catBusy || !catAddonEdit || !catEdit) return;
  var E = catAddonEdit, r = catEdit.orig || catEdit.row, g = function(id){ var x = document.getElementById(id); return x ? x.value : '' };
  var name = catStr(g('ad-name')), price = catNum(g('ad-price'));
  if (!name) { alert('請填加購名稱'); return }
  var mq = g('ad-qty') === 'multi' ? parseInt(g('ad-max'), 10) : 1;
  if (g('ad-qty') === 'multi' && !(mq >= 2 && mq <= 99)) { alert('「最多幾個」請填 2～99'); return }
  catAdPrep();
  var bx = catAdRows(), on = bx.filter(function(x){ return x.on }), fam = E.fam || [];
  if (bx.length && !on.length) { alert('請至少勾一個可以加購的尺寸'); return }
  if (bx.length ? on.some(function(x){ return !x.own && !price }) : !price) { alert('請填金額'); return }
  /* 同價的尺寸存成一筆，價錢不同的各存一筆 */
  var by = {}, gs = []; on.forEach(function(x){ var p = x.own || price; if (!by[p]) gs.push(by[p] = { p: p, l: [] }); by[p].l.push(x.v) });
  if (!bx.length) gs = [{ p: price, sc: { spec: E.spec || '', specs: E.specs || null } }];
  var now = new Date().toISOString(), sort = E._new ? ((catAddonsAll(r).reduce(function(m, a){ return Math.max(m, +a.sort || 0) }, 0)) + 1) : (E.sort || 99);
  /* 編號跟著尺寸走，不是跟著順序：加購的材料清單用編號找，照順序發會讓 A 尺寸拿到 B 尺寸的清單 */
  var used = {}, one = fam.length === 1 && gs.length === 1;
  gs.forEach(function(x){ var f = one ? fam[0] : fam.find(function(f){ return !used[f.id] && (x.l || []).some(function(v){ return catAdOne(fam, v) === f }) }); if (f) { x.id = f.id; used[f.id] = 1 } });
  var items = gs.map(function(x, i){ var sc = x.sc || catAdScope(x.l, r.name);
    return { id: x.id || (!i && (!fam.length || x.sc) ? E.id : E.id + 'p' + i + Math.floor(Math.random() * 46656).toString(36)), course: r.name, kind: CAT_AD_KIND[g('ad-kind')] ? g('ad-kind') : 'extra', spec: sc.spec, specs: sc.specs, name: name, desc: catStr(g('ad-desc')), price: x.p, unit: g('ad-unit') === 'hour' ? 'hour' : 'fixed', maxQty: mq,
      sort: sort, on: true, src: E.src || 'new', updatedAt: now, updatedBy: catBy() } });
  var mine = function(a){ return a.id === E.id || fam.some(function(f){ return f.id === a.id }) };
  if ((catAddons || []).some(function(a){ return !mine(a) && a.on !== false && a.course === r.name && catStr(a.name) === name && items.some(function(it){ return !catAdSpecs(a) || !catAdSpecs(it) || catAdSpecs(a).some(function(x){ return catAdHas(it, x) }) }) })) { alert('同一個尺寸已經有同名的加購項目了：' + name); return }
  catBusy = true;
  try {
    var cur = await Promise.all(fam.map(function(f){ return catFb('GET', '/courseCatalog/addons/' + f.id + '/updatedAt') }));
    if (fam.some(function(f, i){ return (cur[i] || '') !== (f.updatedAt || '') })) { alert('這個加購項目剛剛被別人改過了，沒有儲存。請關掉視窗、按「↻ 重新讀取」後再改。'); return }
    /* 一次寫進去，不會只存一半 */
    var pt = {}; fam.forEach(function(f){ pt[f.id] = null }); items.forEach(function(it){ pt[it.id] = it });
    await catFb('PATCH', '/courseCatalog/addons', pt);
    await catLog(E._new ? 'addonAdd' : 'addonEdit', { id: items[0].id, name: r.name, spec: items[0].spec }, E._new ? null : fam, items);
    catAddons = (catAddons || []).filter(function(a){ return !mine(a) }).concat(items);
    catAdMark(); catAddonEdit = null; catAddonDraw(); renderCatalog(); catToast(catSavedMsg());
  } catch (err) { alert('儲存失敗：' + err.message + '\n沒有改動資料，請再試一次。') } finally { catBusy = false }
}
async function catAddonDelete(){
  var E = catAddonEdit; if (!E || E._new || catBusy) return;
  if (!confirm('確定刪除加購項目「' + E.name + '」嗎？\n會留下刪除紀錄，但畫面上無法直接復原。')) return;
  catBusy = true;
  try {
    var fam = E.fam || [E], pt = {}; fam.forEach(function(f){ pt[f.id] = null });
    await catFb('PATCH', '/courseCatalog/addons', pt);
    await catLog('addonDelete', { id: E.id, name: E.course, spec: E.spec }, fam, null);
    catAddons = (catAddons || []).filter(function(a){ return !fam.some(function(f){ return f.id === a.id }) });
    catAddonEdit = null; catAddonDraw(); renderCatalog();
  } catch (err) { alert('刪除失敗：' + err.message) } finally { catBusy = false }
}
/* 核對報告 ④：加購 */
function catAddonCheckHtml(){
  var h = '<div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600">④ 加購項目' +
    '<button class="btn btn-outline btn-sm" style="margin-left:10px" onclick="catAddonSheet=null;catShowCheck()">↻ 重新讀取試算表</button></div>';
  if (!catAddons || !catAddons.length) {
    return h + '<div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">加購項目還沒有複製進來。<button class="btn btn-gold btn-sm" style="margin-left:8px" onclick="catImportAddons()">從試算表「加購」複製</button></div></div>';
  }
  h += '<div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">這裡共 <b>' + catAddons.length + '</b> 筆加購項目</div>';
  if (catAddonSheet) {
    var c = catAddonCompare();
    h += '<div style="font-size:var(--fs-sm);line-height:1.8">跟試算表「加購」分頁比對：完全一樣 <b style="color:var(--green2)">' + c.same + '</b> 筆' +
      (c.diffs.length ? '・價格不同 <b style="color:var(--red2)">' + c.diffs.length + '</b> 筆' : '') + (c.onlySheet.length ? '・試算表有、這裡沒有 <b style="color:var(--red2)">' + c.onlySheet.length + '</b> 筆' : '') +
      (c.onlyHere.length ? '・只在這裡有 <b>' + c.onlyHere.length + '</b> 筆' : '') + '</div>';
    if (c.onlySheet.length) h += '<div style="font-size:var(--fs-sm);line-height:1.8;margin-top:4px">' + c.onlySheet.map(function(a){ return catEsc(a.course + (a.spec ? '（' + a.spec + '）' : '') + '・' + a.name + ' +' + a.price) }).join('<br>') +
      '<br><button class="btn btn-gold btn-sm" style="margin-top:6px" onclick="catImportAddons()">全部補進來</button></div>';
    if (c.diffs.length) h += '<div style="font-size:var(--fs-sm);line-height:1.8;margin-top:4px">' + c.diffs.map(function(d){ return catEsc(d.a.course + (d.a.spec ? '（' + d.a.spec + '）' : '') + '・' + d.a.name) + '：試算表 ' + d.sheet.price + ' ／ 這裡 ' + d.a.price }).join('<br>') + '</div>';
  }
  /* 加購項目找不到對應的課程 */
  var names = {}; catRows.forEach(function(r){ names[r.name] = 1 });
  var orphan = catAddons.filter(function(a){ return !names[a.course] });
  h += '<div style="font-size:var(--fs-sm);margin-top:6px;line-height:1.8">' + (orphan.length ? '<b style="color:var(--red2)">' + orphan.length + '</b> 筆加購項目找不到對應的課程（可能課程改過名字）：<br>' +
    orphan.map(function(a){ return catEsc(a.course + '・' + a.name) }).join('<br>') : '每筆加購項目都找得到對應的課程 ✓') + '</div>';
  /* 說明寫了「可加購」、但沒有加購項目的課 */
  var miss = [], seen = {};
  catRows.forEach(function(r){
    if (r.on === false || !/可加購|加購/.test(String(r.desc || '') + String(r.addon || ''))) return;
    if (catAddonsFor(r).length) return;
    if (seen[r.name]) return; seen[r.name] = 1;
    miss.push(r);
  });
  if (miss.length) h += '<div style="font-size:var(--fs-sm);margin-top:8px;line-height:1.8"><b style="color:var(--red2)">說明裡寫了「可加購」、但還沒有加購項目的課（' + miss.length + '）</b>：客人在預約頁看不到這些加購，只有文字說明。<br>' +
    miss.map(function(r){
      var m = catDescAddon(r);
      return catEsc(r.name) + '　<span class="muted">' + catEsc(String(r.desc || '').replace(/^.*?(可加購)/, '$1')) + '</span>' +
        (m ? '　<button class="btn btn-gold btn-sm" onclick="catAddonFromDesc(\'' + encodeURIComponent(r.name) + '\')">建立加購：' + catEsc(m.name) + ' +' + m.price + '</button>' : '');
    }).join('<br>') + '</div>';
  /* 「可加購」備註文字的金額，跟實際加購價格對不上 */
  var bad = [];
  catRows.forEach(function(r){
    var m = String(r.addon || '').match(/\d+/); if (!m || r.on === false) return;
    var n = +m[0], ads = catAddonsFor(r);
    if (ads.length && !ads.some(function(a){ return catNum(a.price) === n })) bad.push(catKey(r) + '：備註寫「' + r.addon + '」，加購項目是 ' + ads.map(function(a){ return a.name + ' ' + a.price }).join('、'));
  });
  if (bad.length) h += '<div style="font-size:var(--fs-sm);margin-top:8px;line-height:1.8"><b style="color:var(--red2)">「可加購」備註的金額跟加購項目對不上（' + bad.length + '）</b>：<br>' + bad.map(catEsc).join('<br>') + '</div>';
  return h + '</div>';
}

/* ══ 預約系統開關＋切換前檢查（2026-10-13）════════════════
   開關存在 courseCatalog/meta/live。關（預設）：預約頁、後台、AI 都照舊讀試算表；開：全部改讀課程管理。
   伺服器快取約 1 分鐘，客人手機上有暫存的，下次打開就換。隨時可以再關回去，不用改程式。
   價格規則（跟客人端／伺服器／後台同一條）：會員→會員價；第一次來的新客→初次體驗價（沒填用會員價／優惠價）；其他→原價；早鳥期間所有人早鳥價。 */
function catPriceOf(r, st, today){
  var orig = r.pOrig || r.price || 0, price = orig, tier = 'orig';
  if (!st.member && catFeatOn(r) && r.pMember) { price = r.pMember; tier = 'feat' }
  else if (catIsBase(r)) {
    if (st.member && r.pMember) { price = r.pMember; tier = 'member' }
    else if (!st.member && st.first && r.pFirst) { price = r.pFirst; tier = 'first' }
  } else if (st.member) { if (r.pMember) { price = r.pMember; tier = 'member' } }
  else if (st.first) { if (r.pFirst) { price = r.pFirst; tier = 'first' } else if (r.pMember) { price = r.pMember; tier = 'member' } }
  var early = r.early > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.earlyUntil || '') && String(today) <= r.earlyUntil;
  if (early) { price = r.early; tier = 'early' }
  return { price: price, tier: tier, orig: orig, early: early };
}
function catPreflight(){
  var today = catToday(), must = [], note = [], diff = [];
  var on = catRows.filter(function(r){ return r.on !== false });
  var legacyOf = function(r, w){ return catRows.find(function(x){ return x.name === r.name && catIsLegacy(x) && w.test(x.spec) }) };
  on.forEach(function(r){
    if (catIsLegacy(r)) return;
    var nm = catKey(r);
    if (r.hourly > 0) return;
    if (!(r.pOrig > 0) && !(r.price > 0)) { must.push('「' + nm + '」沒有任何價格（客人會看到「現場報價」）'); return }
    if (!(r.pOrig > 0)) note.push('「' + nm + '」還沒填原價，切換後會拿試算表舊價格 ' + r.price + ' 當原價（沒有折扣）');
    if (r.pMember && r.pOrig && r.pMember > r.pOrig) must.push('「' + nm + '」會員價 ' + r.pMember + ' 比原價 ' + r.pOrig + ' 還高');
    if (r.pFirst && r.pOrig && r.pFirst > r.pOrig) must.push('「' + nm + '」初次體驗價 ' + r.pFirst + ' 比原價 ' + r.pOrig + ' 還高');
    if (r.early && r.pOrig && r.early > r.pOrig) must.push('「' + nm + '」早鳥價 ' + r.early + ' 比原價 ' + r.pOrig + ' 還高');
    if (r.early && !r.earlyUntil) must.push('「' + nm + '」有早鳥價但沒有截止日（不會生效）');
    if (catIsBase(r)) {
      [['體驗價', r.pFirst, /體驗價/], ['會員價', r.pMember, /會員價/], ['單次原價', r.pOrig, /單次原價/]].forEach(function(t){
        var lg = t[0] === '單次原價' ? r : legacyOf(r, t[2]);
        if (!(t[1] > 0)) note.push('「' + r.name + '」' + t[0] + ' 還沒填（會用原價）');
        else if (lg && lg.price > 0 && lg.price !== t[1]) must.push('「' + r.name + '」' + t[0] + '：課程管理填 ' + t[1] + '，試算表原本是 ' + lg.price + '（確定要改嗎？）');
      });
    }
  });
  /* 價格差異表：客人實際會看到的價，跟現在（試算表）不一樣的 */
  var seen = {};
  on.forEach(function(r){
    if (catIsLegacy(r) || r.hourly > 0) return;
    var kinds = [['一般', {}], ['新客', { first: true }], ['會員', { member: true }]];
    var cells = kinds.map(function(k){ return catPriceOf(r, k[1], today) });
    if (catIsBase(r)) {
      var lgF = legacyOf(r, /體驗價/), lgM = legacyOf(r, /會員價/), olds = [r.price, lgF ? lgF.price : r.price, lgM ? lgM.price : r.price];
      diff.push({ name: catKey(r), old: '體驗 ' + olds[1] + '／會員 ' + olds[2] + '／原價 ' + olds[0], now: cells, changed: cells[0].price !== olds[0] || cells[1].price !== olds[1] || cells[2].price !== olds[2] });
    } else {
      diff.push({ name: catKey(r), old: String(r.price), now: cells, changed: cells.some(function(c){ return c.price !== r.price }) });
    }
  });
  var names = {}; catRows.forEach(function(r){ names[r.name] = 1 });
  (catAddons || []).forEach(function(a){ if (!names[a.course]) must.push('加購「' + a.course + '・' + a.name + '」找不到對應的課程'); if (!(+a.price > 0)) must.push('加購「' + a.course + '・' + a.name + '」金額是 0') });
  if (!(catDep && catDep.length)) note.push('「訂金方式」還沒複製進來，預約頁的付款方式還是讀試算表（到「📝 預約頁文字與訂金」複製）');
  if (!(catNotes && catNotes.length)) note.push('「預約頁說明」還沒複製進來，預約頁的說明文字還是讀試算表（到「📝 預約頁文字與訂金」複製）');
  var noImg = on.filter(function(r){ return !r.img }).map(function(r){ return r.name }).filter(function(n, i, a){ return a.indexOf(n) === i });
  if (noImg.length) note.push(noImg.length + ' 門課還沒有圖片（預約頁會顯示預設底圖）：' + noImg.slice(0, 8).join('、') + (noImg.length > 8 ? '…' : ''));
  return { must: must, note: note, diff: diff };
}
async function catSetLive(on){
  if (catBusy) return;
  var pf = catPreflight();
  var msg = on ? ('要讓客人預約頁、後台登記改用這裡的資料嗎？（約 1 分鐘生效，隨時可以切回去）' + (pf.must.length ? '\n\n⚠ 還有 ' + pf.must.length + ' 個地方價格跟試算表不一樣，建議先到「進階→預約系統開關」看一下。' : ''))
    : '要切回讀「試算表」嗎？（約 1 分鐘生效，這裡的資料不會被刪）';
  if (!confirm(msg)) return;
  catBusy = true;
  try {
    var m = { live: !!on, liveAt: new Date().toISOString(), liveBy: catBy() };
    await catFb('PATCH', '/courseCatalog/meta', m);
    await catLog(on ? 'liveOn' : 'liveOff', { id: '', name: on ? '預約系統切換成讀課程管理' : '預約系統切回讀試算表' }, null, m);
    catMeta = Object.assign({}, catMeta || {}, m);
    renderCatalog();
    catToast(on ? '已切換 ✓　客人約 1 分鐘內改看這裡的資料' : '已切回試算表（約 1 分鐘內生效）');
  } catch (err) { alert('切換失敗：' + err.message + '\n沒有改動任何設定。') } finally { catBusy = false }
}
function catSwitchHtml(){
  var live = catIsLive(), pf = catPreflight(), h = '';
  h += '<div class="card" style="margin:8px 0;background:' + (live ? 'var(--green-soft)' : '#fbf6e8') + '"><div style="font-size:16px;font-weight:600">預約系統現在讀：' + (live ? '🟢 課程管理（新）' : '⚪ 試算表（舊）') + '</div>' +
    '<div style="font-size:var(--fs-sm);line-height:1.8;margin-top:6px">' + (live ? '客人預約頁、後台登記、課程用料、AI 客服都讀課程管理。' + (catMeta && catMeta.liveBy ? '<br><span class="muted">' + catEsc(catMeta.liveBy) + ' 在 ' + catEsc(String(catMeta.liveAt || '').slice(0, 16).replace('T', ' ')) + ' 切換</span>' : '') :
      '客人預約頁、後台登記、課程用料、AI 客服都還是讀試算表，課程管理的資料不影響任何人。') + '</div>' +
    '<div style="margin-top:10px">' + (live ? '<button class="btn btn-outline" onclick="catSetLive(false)">⏪ 切回讀試算表</button>' : '<button class="btn btn-gold" onclick="catSetLive(true)">🔀 切換成讀課程管理</button>') + '</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px;line-height:1.7">切換後約 1 分鐘內生效，隨時可以切回去。讀不到課程管理的時候，系統會自動退回讀試算表，預約不會壞掉。</div></div>';
  h += '<div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600">切換前檢查</div>';
  h += pf.must.length ? '<div style="font-size:var(--fs-sm);line-height:1.9;margin-top:6px;color:var(--red2)"><b>必看（' + pf.must.length + '）</b><br>' + pf.must.map(catEsc).join('<br>') + '</div>'
    : '<div style="font-size:var(--fs-sm);margin-top:6px;color:var(--green2)">✓ 沒有必看的問題。</div>';
  if (pf.note.length) h += '<div style="font-size:var(--fs-sm);line-height:1.9;margin-top:8px"><b>提醒（' + pf.note.length + '）</b><br>' + pf.note.map(catEsc).join('<br>') + '</div>';
  h += '</div>';
  var ch = pf.diff.filter(function(d){ return d.changed });
  h += '<div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600">客人實際看到的價格（今天）</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 8px">跟現在試算表不一樣的有 <b>' + ch.length + '</b> 門課／規格（共 ' + pf.diff.length + '）。「一般」是來過的非會員，「新客」是第一次來的，「會員」是有方案／點數堂數的。</div>' +
    '<div style="overflow-x:auto"><table><thead><tr><th>課程</th><th style="width:150px">試算表現在</th><th style="width:80px">一般</th><th style="width:80px">新客</th><th style="width:80px">會員</th></tr></thead><tbody>' +
    pf.diff.map(function(d){
      var cell = function(c){ return '<td style="text-align:right;' + (c.tier === 'early' ? 'color:var(--gold3)' : '') + '">' + c.price.toLocaleString() + (c.tier === 'early' ? ' 🐦' : '') + '</td>' };
      return '<tr' + (d.changed ? '' : ' style="opacity:.55"') + '><td>' + catEsc(d.name) + '</td><td style="font-size:var(--fs-xs)">' + catEsc(d.old) + '</td>' + d.now.map(cell).join('') + '</tr>';
    }).join('') + '</tbody></table></div></div>';
  return h;
}

/* ══ 預約頁文字與訂金（2026-10-13）══════════════════════
   客人預約最後一步的「訂金方式」（金額、LINE Pay 連結、銀行帳號）和預約頁的說明文字，以前在試算表「訂金」「說明」兩個分頁。
   搬到這裡編輯，存在 courseCatalog/site/deposit、site/notices；有填的話預約頁就讀這裡，沒填才照舊讀試算表。 */
var CAT_DEP_TYPE = { linepay: 'LINE Pay 連結', transfer: '銀行匯款', points: '儲值金扣點（金額單位是點）', card: '現場刷卡（不用預付）' };
function catSiteList(kind){ return kind === 'dep' ? catDep : catNotes }
function catSitePath(kind){ return '/courseCatalog/site/' + (kind === 'dep' ? 'deposit' : 'notices') }
async function catReadTab(name){
  var url = 'https://docs.google.com/spreadsheets/d/' + CAT_SHEET_ID + '/gviz/tq?sheet=' + encodeURIComponent(name) + '&tqx=out:json';
  var t = await (await fetch(url)).text();
  var j = JSON.parse(t.substring(t.indexOf('{'), t.lastIndexOf('}') + 1));
  if (!j.table) throw new Error('讀不到試算表「' + name + '」分頁');
  return j.table.rows.map(function(r){ return (r.c || []).map(function(c){ return c ? (c.f == null ? c.v : c.f) : '' }) });
}
async function catSiteImport(kind){
  if (catBusy) return;
  catBusy = true;
  try {
    var rows = await catReadTab(kind === 'dep' ? '訂金' : '說明');
    var first = String((rows[0] || [])[0] || '').trim();
    if (first === '名稱' || first === '類型') rows.shift();
    var now = new Date().toISOString(), by = catBy(), t = Date.now().toString(36), put = {}, n = 0;
    rows.forEach(function(r, i){
      var id = (kind === 'dep' ? 'd' : 'n') + t + i, sort = parseInt(kind === 'dep' ? r[5] : r[3], 10) || (i + 1);
      if (kind === 'dep') {
        var nm = catStr(r[0]); if (!nm) return;
        put[id] = { id: id, name: nm, desc: catStr(r[1]), amount: catNum(r[2]), type: catStr(r[3]).toLowerCase(), info: catStr(r[4]), sort: sort, on: String(r[6] || 'Y').trim().toUpperCase() !== 'N', updatedAt: now, updatedBy: by };
      } else {
        var body = catStr(r[2]); if (!body) return;
        put[id] = { id: id, type: /重點/.test(String(r[0] || '')) ? 'key' : 'detail', title: catStr(r[1]), body: body, sort: sort, on: String(r[4] || 'Y').trim().toUpperCase() !== 'N', updatedAt: now, updatedBy: by };
      }
      n++;
    });
    if (!n) throw new Error('試算表那個分頁讀到 0 筆');
    if (!confirm('把試算表複製進來 ' + n + ' 筆嗎？（試算表本身不會被改）')) return;
    await catFb('PATCH', catSitePath(kind), put);
    await catLog('siteImport', { id: '', name: kind === 'dep' ? '訂金方式匯入' : '預約頁說明匯入' }, null, { count: n });
    var arr = Object.keys(put).map(function(k){ return put[k] }).sort(function(a, b){ return a.sort - b.sort });
    if (kind === 'dep') catDep = (catDep || []).concat(arr); else catNotes = (catNotes || []).concat(arr);
    renderCatalog();
  } catch (err) { alert('複製失敗：' + err.message + '\n沒有改動任何現有資料。') } finally { catBusy = false }
}
function catSiteRow(kind, x, i, n){
  var tag = x.on === false ? '<span class="muted" style="font-size:var(--fs-xs)"> ・已隱藏</span>' : '';
  var title, sub;
  if (kind === 'dep') {
    title = catEsc(x.name) + '　<span style="color:var(--gold2)">' + (x.type === 'points' ? (+x.amount || 0).toLocaleString() + ' 點' : (x.amount ? 'NT$' + (+x.amount).toLocaleString() : '現場')) + '</span>' + tag;
    sub = catEsc(CAT_DEP_TYPE[x.type] || x.type || '') + (x.desc ? '・' + catEsc(x.desc) : '') + (x.info ? '<br><span class="muted" style="font-size:var(--fs-xs);white-space:pre-line">' + catEsc(String(x.info).slice(0, 120)) + '</span>' : '');
  } else {
    title = (x.title ? catEsc(x.title) : '<span class="muted">（沒有標題）</span>') + tag;
    sub = '<span style="white-space:pre-line">' + catEsc(String(x.body).slice(0, 110)) + (String(x.body).length > 110 ? '…' : '') + '</span>';
  }
  return '<div style="display:flex;gap:8px;align-items:center;border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-bottom:6px;flex-wrap:wrap' + (x.on === false ? ';opacity:.55' : '') + '">' +
    '<div style="display:flex;flex-direction:column"><button type="button" class="btn-sm" ' + (i === 0 ? 'disabled style="opacity:.3"' : '') + ' onclick="catSiteMove(\'' + kind + '\',\'' + x.id + '\',-1)">▲</button>' +
    '<button type="button" class="btn-sm" ' + (i === n - 1 ? 'disabled style="opacity:.3"' : '') + ' onclick="catSiteMove(\'' + kind + '\',\'' + x.id + '\',1)">▼</button></div>' +
    '<div style="flex:1 1 220px;min-width:0"><div style="font-weight:600;font-size:var(--fs-sm)">' + title + '</div><div style="font-size:var(--fs-sm);margin-top:2px">' + sub + '</div></div>' +
    '<button type="button" class="btn btn-outline btn-sm" onclick="catSiteOpen(\'' + kind + '\',\'' + x.id + '\')">編輯</button></div>';
}
function catSiteHtml(){
  var h = '', dep = catDep || [], no = catNotes || [];
  h += '<div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600;display:flex;align-items:center;gap:8px;flex-wrap:wrap">💰 訂金方式' +
    '<span style="flex:1"></span><button class="btn btn-gold btn-sm" onclick="catSiteNew(\'dep\')">＋ 新增付款方式</button></div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 8px">客人預約時選的付款方式。▲▼ 換順序。</div>';
  h += dep.length ? dep.map(function(x, i){ return catSiteRow('dep', x, i, dep.length) }).join('') :
    '<div class="empty" style="padding:10px">還沒有資料。<button class="btn btn-gold btn-sm" style="margin-left:8px" onclick="catSiteImport(\'dep\')">從試算表「訂金」複製</button></div>';
  h += '</div><div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600">⌛ 共用的超時費說明</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 8px">填一次，全部課程的卡片都會顯示；某一門課算法不同，就在那門課的「超時費」另外填。清空＝不顯示。</div>' +
    '<textarea id="cs-over" rows="2" placeholder="例：超過製作時間，每 30 分鐘加收 ＿＿ 元" style="width:100%;box-sizing:border-box;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);font-family:inherit">' + catEsc(catOver) + '</textarea>' +
    '<button class="btn btn-gold btn-sm" style="margin-top:8px" onclick="catOverSave()">儲存</button>';
  h += '</div><div class="card" style="margin:8px 0"><div style="font-size:var(--fs-md);font-weight:600;display:flex;align-items:center;gap:8px;flex-wrap:wrap">📝 預約頁說明文字' +
    '<span style="flex:1"></span><button class="btn btn-gold btn-sm" onclick="catSiteNew(\'note\')">＋ 新增說明</button></div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 8px"><b>重點</b>顯示在預約頁最上面；<b>詳細</b>點開「更多說明」才看到。</div>';
  h += no.length ? ['key', 'detail'].map(function(t){
    var list = no.filter(function(x){ return (x.type === 'key' ? 'key' : 'detail') === t });
    return '<div style="font-weight:600;font-size:var(--fs-sm);margin:10px 0 6px;color:var(--text2)">' + (t === 'key' ? '重點（預約頁最上面）' : '詳細（更多說明）') + '</div>' +
      (list.length ? list.map(function(x, i){ return catSiteRow('note', x, i, list.length) }).join('') : '<div class="muted" style="font-size:var(--fs-xs)">沒有</div>');
  }).join('') : '<div class="empty" style="padding:10px">還沒有資料。<button class="btn btn-gold btn-sm" style="margin-left:8px" onclick="catSiteImport(\'note\')">從試算表「說明」複製</button></div>';
  return h + '</div>';
}
async function catOverSave(){
  if (catBusy) return;
  var v = catStr((document.getElementById('cs-over') || {}).value), old = catOver;
  catBusy = true;
  try {
    await catFb('PUT', '/courseCatalog/site/common', { over: v, updatedAt: new Date().toISOString(), updatedBy: catBy() });
    await catLog('overCommon', { id: '', name: '共用超時費說明' }, { over: old }, { over: v });
    catOver = v; renderCatalog(); catToast(catSavedMsg());
  } catch (err) { alert('儲存失敗：' + err.message) } finally { catBusy = false }
}
function catSiteNew(kind){
  var list = catSiteList(kind) || [], mx = list.reduce(function(m, x){ return Math.max(m, +x.sort || 0) }, 0);
  catSiteEdit = { kind: kind, _new: true, x: kind === 'dep' ? { id: 'd' + Date.now().toString(36), name: '', desc: '', amount: 0, type: 'linepay', info: '', sort: mx + 1, on: true }
    : { id: 'n' + Date.now().toString(36), type: 'detail', title: '', body: '', sort: mx + 1, on: true } };
  catSiteDraw();
}
function catSiteOpen(kind, id){
  var x = (catSiteList(kind) || []).find(function(r){ return r.id === id }); if (!x) return;
  catSiteEdit = { kind: kind, _new: false, x: JSON.parse(JSON.stringify(x)), orig: x }; catSiteDraw();
}
function catSiteDraw(){
  var E = catSiteEdit, x = E.x, sty = 'padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)';
  var h = CAT_CSS + '<h3 style="margin:0 0 10px">' + (E._new ? '新增' : '編輯') + (E.kind === 'dep' ? '付款方式' : '說明') + '</h3>';
  if (E.kind === 'dep') {
    h += catGrid(
      catCell('名稱', catIn('cs-name', x.name, 'text', '100%', false, '例：LINE Pay 訂金'), ''),
      catCell('方式', '<select id="cs-type" style="' + sty + '">' + Object.keys(CAT_DEP_TYPE).map(function(k){ return '<option value="' + k + '"' + (x.type === k ? ' selected' : '') + '>' + CAT_DEP_TYPE[k] + '</option>' }).join('') + '</select>', '決定客人頁怎麼處理（例如儲值金扣點、現場刷卡不用預付）'),
      catCell('金額', catIn('cs-amount', x.amount || '', 'number', '100%'), '客人要付的訂金；儲值金扣點就是點數；現場刷卡填 0'),
      catCell('一句說明', catIn('cs-desc', x.desc, 'text', '100%', false, '例：送出後線上付款，完成截圖回傳LINE'), ''),
      catCell('連結或帳號', '<textarea id="cs-info" rows="3" style="' + sty + ';font-family:inherit">' + catEsc(x.info) + '</textarea>', 'LINE Pay 付款連結、或銀行名稱＋帳號＋戶名。客人頁會原樣顯示', true));
  } else {
    h += catGrid(
      catCell('類型', '<select id="cs-type" style="' + sty + '"><option value="key"' + (x.type === 'key' ? ' selected' : '') + '>重點（預約頁最上面）</option><option value="detail"' + (x.type !== 'key' ? ' selected' : '') + '>詳細（更多說明）</option></select>', ''),
      catCell('標題', catIn('cs-title', x.title, 'text', '100%', false, '例：關於價格（「重點」可以不填）'), ''),
      catCell('內容', '<textarea id="cs-body" rows="6" style="' + sty + ';font-family:inherit">' + catEsc(x.body) + '</textarea>', '', true));
  }
  h += '<label style="font-size:var(--fs-sm);display:block;margin:2px 0 8px"><input type="checkbox" id="cs-on"' + (x.on !== false ? ' checked' : '') + '> 顯示在預約頁</label>' +
    '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-gold" onclick="catSiteSave()">儲存</button><button class="btn btn-outline" onclick="catSiteCancel()">取消</button>' +
    (E._new ? '' : '<button class="btn btn-del" style="margin-left:auto" onclick="catSiteDelete()">刪除</button>') + '</div>';
  document.getElementById('cat-modal-body').innerHTML = h;
  document.getElementById('cat-modal').style.display = 'block';
}
function catSiteCancel(){ catSiteEdit = null; document.getElementById('cat-modal').style.display = 'none' }
async function catSiteSave(){
  if (catBusy || !catSiteEdit) return;
  var E = catSiteEdit, g = function(id){ var el = document.getElementById(id); return el ? el.value : '' }, x = E.x, item;
  if (E.kind === 'dep') {
    if (!catStr(g('cs-name'))) { alert('請填名稱'); return }
    item = { id: x.id, name: catStr(g('cs-name')), desc: catStr(g('cs-desc')), amount: catNum(g('cs-amount')), type: g('cs-type'), info: String(g('cs-info')).trim(), sort: x.sort, on: !!document.getElementById('cs-on').checked };
  } else {
    if (!catStr(g('cs-body'))) { alert('請填內容'); return }
    item = { id: x.id, type: g('cs-type') === 'key' ? 'key' : 'detail', title: catStr(g('cs-title')), body: String(g('cs-body')).trim(), sort: x.sort, on: !!document.getElementById('cs-on').checked };
  }
  item.updatedAt = new Date().toISOString(); item.updatedBy = catBy();
  catBusy = true;
  try {
    await catFb('PUT', catSitePath(E.kind) + '/' + item.id, item);
    await catLog(E._new ? 'siteAdd' : 'siteEdit', { id: item.id, name: item.name || item.title || '' }, E.orig || null, item);
    var list = E.kind === 'dep' ? (catDep = catDep || []) : (catNotes = catNotes || []), i = list.findIndex(function(r){ return r.id === item.id });
    if (i >= 0) list[i] = item; else list.push(item);
    list.sort(function(a, b){ return (+a.sort || 99) - (+b.sort || 99) });
    catSiteCancel(); renderCatalog(); catToast(catSavedMsg());
  } catch (err) { alert('儲存失敗：' + err.message + '\n沒有改動資料，請再試一次。') } finally { catBusy = false }
}
async function catSiteDelete(){
  var E = catSiteEdit; if (!E || E._new || catBusy) return;
  if (!confirm('確定刪除「' + (E.x.name || E.x.title || '這則說明') + '」嗎？\n會留下刪除紀錄，但畫面上無法直接復原。')) return;
  catBusy = true;
  try {
    await catFb('DELETE', catSitePath(E.kind) + '/' + E.x.id);
    await catLog('siteDelete', { id: E.x.id, name: E.x.name || E.x.title || '' }, E.orig, null);
    if (E.kind === 'dep') catDep = catDep.filter(function(r){ return r.id !== E.x.id }); else catNotes = catNotes.filter(function(r){ return r.id !== E.x.id });
    catSiteCancel(); renderCatalog();
  } catch (err) { alert('刪除失敗：' + err.message) } finally { catBusy = false }
}
/* ▲▼ 換順序：同一組（付款方式／說明的重點或詳細）裡跟旁邊那個對調，整組重新編號 */
async function catSiteMove(kind, id, dir){
  if (catBusy) return;
  var all = catSiteList(kind) || [], me = all.find(function(r){ return r.id === id }); if (!me) return;
  var grp = kind === 'dep' ? all : all.filter(function(r){ return (r.type === 'key' ? 'key' : 'detail') === (me.type === 'key' ? 'key' : 'detail') });
  var i = grp.indexOf(me), j = i + dir; if (j < 0 || j >= grp.length) return;
  grp = grp.slice(); grp.splice(i, 1); grp.splice(j, 0, me);
  var changed = []; grp.forEach(function(r, k){ if ((+r.sort || 0) !== k + 1) changed.push({ r: r, sort: k + 1 }) });
  catBusy = true;
  try {
    var now = new Date().toISOString(), by = catBy();
    await Promise.all(changed.map(function(c){ return catFb('PATCH', catSitePath(kind) + '/' + c.r.id, { sort: c.sort, updatedAt: now, updatedBy: by }) }));
    changed.forEach(function(c){ c.r.sort = c.sort });
    all.sort(function(a, b){ return (+a.sort || 99) - (+b.sort || 99) });
    await catLog('siteReorder', { id: '', name: me.name || me.title || '' }, null, { count: changed.length });
    renderCatalog();
  } catch (err) { alert('排序沒有存好：' + err.message); catRows = null; renderCatalog() } finally { catBusy = false }
}

/* ── 備份 CSV（下載到自己電腦）── */
function catCsv(){
  var cols = [['cat', '分類'], ['name', '課程名稱'], ['spec', '規格'], ['desc', '說明'], ['dur', '時長'], ['price', '試算表價格'],
    ['pOrig', '原價'], ['pMember', '會員價（優惠價）'], ['pFirst', '初次體驗價'], ['early', '早鳥價'], ['earlyUntil', '早鳥截止'], ['pair', '兩人價'], ['img', '圖片網址'],
    ['on', '上架'], ['sort', '排序'], ['minAge', '最小年齡'], ['multi', '可加堂'], ['addon', '可加購'], ['seats', '佔位'], ['hourly', '計時'], ['over', '超時費'], ['note', '備註'], ['_feat', '主打檔期']];
  var q = function(v){ return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"' };
  var lines = [cols.map(function(c){ return q(c[1]) }).join(',')];
  catRows.forEach(function(r){
    lines.push(cols.map(function(c){
      var v = r[c[0]]; if (c[0] === 'on') v = r.on === false ? 'N' : 'Y'; if (c[0] === '_feat') v = catFeatP(r).map(catFeatTxt).join('、'); if (c[0] === 'multi') v = r.multi ? 'Y' : 'N'; return q(v) }).join(','));
  });
  var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = '課程管理備份_' + catToday() + '.csv'; document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove() }, 500);
}
