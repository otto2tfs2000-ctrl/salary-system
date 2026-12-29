/* ══════════════════════════════════════════════════════════
   課程用料：每個課程用掉哪些材料、成本多少、毛利多少
   材料來源：庫存盤點的品項（含單位成本）
   課程來源：後台「📚 課程管理」（每次點開這頁都重新讀，總開關沒開才讀 Google 試算表「課程」分頁）
   存放：salaryData.recipes[課程key] = { items:[{id,qty}], note }
   ══════════════════════════════════════════════════════════ */

var RC_STORE = 'flagship';
var rcCourses = null, rcFilter = '', rcOpen = null;
/* 加購也有自己的材料清單（2026-12-29 大熊：要算加購收的錢合不合理）。
   存在同一個 S.recipes，key＝「加購|加購編號」；只拿來算成本，核銷不會照這份扣庫存 */
var rcAddons = [], rcTab = 'course';
function rcAll(){ return (rcCourses || []).concat(rcAddons) }
function rcSetTab(t){ if (rcJust()) return; rcTab = t; rcUndo = null; renderRecipe() }
function rcLoadAddons(ads){
  var pos = {};
  rcCourses.forEach(function(c, i){ if (!pos[c.name]) pos[c.name] = { i: i, cat: c.cat } });
  rcAddons = Object.keys(ads || {}).map(function(k){ var a = ads[k]; if (a && !a.id) a.id = k; return a }).filter(function(a){ return a && a.name && a.course }).map(function(a){
    var p = pos[a.course] || { i: 1e6, cat: '其他' }, sz = Array.isArray(a.specs) && a.specs.length ? a.specs : a.spec ? [a.spec] : [];
    return { add: true, key: '加購|' + a.id, cat: p.cat, name: String(a.course), spec: String(a.name), sizes: (sz.join('、') || '全部尺寸') + (a.unit === 'hour' ? '・每小時' : +a.maxQty > 1 ? '・每個' : ''), price: Math.round(+a.price || 0), off: a.on === false, i: p.i, s: +a.sort || 0 };
  }).sort(function(a, b){ return a.i - b.i || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.s - b.s || a.price - b.price });
}
/* 從課程管理跳過來的（2026-12-23）：記住是哪門課，按「← 上一頁」才回得去；從左邊選單點進來，不留著上次跳過來時帶的搜尋字 */
var rcBack = null, rcBackNext = null;
function rcEnter(){
  rcUndo = null;
  if (typeof tabGoingBack !== 'undefined' && tabGoingBack) return;   /* 按上一頁回到這裡：維持離開時的樣子 */
  if (!rcBackNext && rcBack && rcFilter === rcBack.name) rcFilter = '';
  rcBack = rcBackNext; rcBackNext = null;
  if (rcBack) rcTab = 'course';
}
function rcShowAll(){ rcFilter = ''; renderRecipe() }

function rcKey(c){ if (c.key) return c.key; return c.name + (c.spec ? '|' + c.spec : ''); }
function rcData(){
  if (!S.recipes) S.recipes = {};
  return S.recipes;
}
/* 換掉一份用料清單。拿掉的要留墓碑，不然存檔補缺會從雲端把舊的補回來（2026-12-23：換材料變成新舊兩項都在）；
   還在的把以前的墓碑取消（寫 false，不能刪 key，刪了又會從雲端補回來） */
function rcSetItems(key, items){
  var r = rcData()[key] || (rcData()[key] = { items: [], note: '' }), path = 'recipes.' + key + '.items';
  (r.items || []).forEach(function(x){ if (x && !items.some(function(y){ return String(y.id) === String(x.id) })) tombstoneMark(path, x) });
  var t = S.__deletedKeys && S.__deletedKeys[fbSafeTombKey(path)];
  if (t) items.forEach(function(x){ var k = fbSafeTombKey(arrayItemKey(x)); if (t[k]) t[k] = false });
  r.items = items; save();
}
/* 把名稱切成「文字段」和「數字段」，數字當數字比。
   純字串比對會把 2F 排到 25P 後面——因為它比的是第一個字元，
   「2」小於「2」再看第二個，「F」大於「5」。看起來就像亂排。
   切開之後：2F、2P、3F、4F、10F、12F、15F、20F、25F… */
function rcNatKey(s){
  return String(s || '').match(/\d+(?:\.\d+)?|\D+/g) || [];
}
function rcNatCmp(a, b){
  var x = rcNatKey(a), y = rcNatKey(b);
  for (var i = 0; i < Math.max(x.length, y.length); i++){
    var p = x[i], q = y[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    var pn = /^\d/.test(p), qn = /^\d/.test(q);
    if (pn && qn){
      var d = parseFloat(p) - parseFloat(q);
      if (d) return d;
    } else {
      var c = p.localeCompare(q, 'zh-Hant');
      if (c) return c;
    }
  }
  return 0;
}

function rcMaterials(){
  if (!S.inventory || !S.inventory[RC_STORE] || !S.inventory[RC_STORE].items) return [];
  var items = S.inventory[RC_STORE].items;
  /* 分類的先後照庫存盤點裡的排列走——你在那邊拖曳排好的順序，
     這裡照著用，不要再按筆劃重排一次。 */
  var catOrder = {}, n = 0;
  items.forEach(function(m){
    var k = m.cat || '';
    if (catOrder[k] === undefined) catOrder[k] = n++;
  });
  /* 同一類裡也照庫存盤點拖曳排好的順序（2026-10-21 大熊：下拉跟庫存排的不一樣）。
     以前這裡用數字自然排序，會把「3F 加木板畫布」插到 2F 和 3F 中間。
     庫存那支沒載入時才退回自然排序。 */
  var ord = (typeof getInvItemOrder === 'function') ? getInvItemOrder : null;
  return items.filter(Boolean).sort(function(a, b){
    var ca = catOrder[a.cat || ''], cb = catOrder[b.cat || ''];
    if (ca !== cb) return ca - cb;
    if (ord) { var d = ord(a) - ord(b); if (d) return d; }
    return rcNatCmp(a.name, b.name);
  });
}
function rcMat(id){
  return rcMaterials().find(function(m){ return String(m.id) === String(id) }) || null;
}
/* 這些分類的材料，尺寸一變用量就跟著變（膠、水晶、金箔、顏料…）；畫布、框、托盤、隱性耗材不隨尺寸變。
   加進配方時預設勾「隨尺寸」，可以自己改 */
var RC_SCALE_CATS = ['顏料','膠體','水晶','金箔','熱熔膠','樹脂','溶劑'];

/* 一份配方拆成：固定材料（不隨尺寸）、隨尺寸材料，再各自加損耗。成本不含損耗的小計也一併回傳 */
function rcParts(key, pick){
  var r = rcData()[key], out = { fixed:0, scal:0, waste:0, raw:0, fixedW:0, scalW:0 };
  if (!r || !r.items) return out;
  out.waste = Math.max(0, +r.waste || 0);
  r.items.forEach(function(x){
    var m = rcMat(x.id); if (!m) return;
    var g = String(x.grp || '').trim();   // pick＝{群組名:材料id}：報價頁選了畫布／框的尺寸，同群組其他款不計入；不傳就全部加（成本表的舊算法）
    if (pick && g && pick[g] !== undefined && String(pick[g]) !== String(x.id)) return;
    var sub = (+m.cost || 0) * (+x.qty || 0);
    out.raw += sub;
    if (x.scale) out.scal += sub; else out.fixed += sub;
  });
  var k = 1 + out.waste / 100;
  out.fixedW = out.fixed * k; out.scalW = out.scal * k;
  return out;
}

function rcCost(key){
  var p = rcParts(key);
  return p.raw * (1 + p.waste / 100);   // 含損耗
}

async function rcLoadCourses(){
  if (rcCourses) return;
  rcAddons = [];
  /* 2026-11-07：直接讀課程管理的資料庫（不經伺服器 60 秒快取、也不用整頁重新整理），
     下架中的課也列出來（新課通常先建好用料再上架）。總開關沒開才退回下面的舊讀法。 */
  try {
    var d = window.catFb ? await catFb('GET', '/courseCatalog') : null;
    if (d && d.meta && d.meta.live === true && d.rows) {
      var rows = Object.keys(d.rows).map(function(k){ var r = d.rows[k]; r.id = r.id || k; return r })
        .filter(function(r){ return r && r.name });
      var TIER = /^(體驗價|會員價|單次原價)$/, base = {}, ord = {};
      rows.forEach(function(r){
        var sp = String(r.spec || '').trim();
        if (TIER.test(sp) && /單次原價/.test(sp)) base[r.name] = r;
        var c = r.cat || '', o = +r.ord || 0; if (ord[c] === undefined || o < ord[c]) ord[c] = o;
      });
      rows.sort(function(a, b){
        return (ord[a.cat || ''] - ord[b.cat || '']) || ((+a.ord || 0) - (+b.ord || 0));
      });
      /* 主打檔期內、有上架的課放「每月主打」，跟課程管理、預約頁同一條規則（2026-12-29 大熊：主打只看到黃金樹） */
      var feat = {}, onSale = {};
      rows.forEach(function(r){ if (r.on !== false) onSale[r.name] = 1 });
      rows.forEach(function(r){ if (onSale[r.name] && typeof catFeatOn === 'function' && catFeatOn(r)) feat[r.name] = 1 });
      rcCourses = rows.map(function(r){
        var sp = String(r.spec || '').trim(), b = base[r.name], price;
        if (TIER.test(sp) && b) price = /體驗價/.test(sp) ? (b.pFirst || r.price) : /會員價/.test(sp) ? (b.pMember || r.price) : (r.price || b.pOrig);
        else price = r.pMember || r.pOrig || r.price;
        return { cat: feat[r.name] ? '每月主打' : String(r.cat || ''), name: String(r.name).trim(), spec: sp, price: Math.round(+price || 0), off: r.on === false };
      });
      rcCourses = rcCourses.filter(function(c){ return c.cat === '每月主打' }).concat(rcCourses.filter(function(c){ return c.cat !== '每月主打' }));
      rcLoadAddons(d.addons);
      return;
    }
  } catch (e) {}
  /* 課程管理開著就讀它（key 一樣是「課程名|規格」，用料不用搬）；沒開或讀不到就照舊讀試算表 */
  try {
    var cat = window.bkCatalogFetch ? await bkCatalogFetch() : null;
    if (cat) {
      rcCourses = bkCatEntries(cat).map(function(c){ return { cat: c.cat, name: c.name, spec: c.spec, price: c.tiers ? c.tiers.member : c.price } });
      return;
    }
  } catch (e) {}
  try {
    var url = 'https://docs.google.com/spreadsheets/d/1QjiDwmPcwbmdhmNv9cz1A6veC_BbC75m1VJG85P3Q6M' +
      '/gviz/tq?sheet=' + encodeURIComponent('課程') + '&tqx=out:json';
    var t = await (await fetch(url)).text();
    var j = JSON.parse(t.substring(t.indexOf('{'), t.lastIndexOf('}') + 1));
    var rows = j.table.rows.map(function(r){
      return r.c.map(function(c){ return c ? (c.f == null ? c.v : c.f) : '' });
    });
    if (rows.length && String(rows[0][0]).trim() === '分類') rows.shift();
    var out = [];
    rows.forEach(function(r){
      var name = String(r[1] || '').trim();
      if (!name) return;
      if (String(r[7] || 'Y').trim().toUpperCase() === 'N') return;
      var price = String(r[5] == null ? '' : r[5]).replace(/[^\d.]/g, '');
      out.push({
        cat: String(r[0] || '').trim(), name: name,
        spec: String(r[3] || '').trim(),
        price: price ? Math.round(parseFloat(price)) : 0
      });
    });
    rcCourses = out;
  } catch (e) { rcCourses = []; }
}

async function renderRecipe(){
  var el = document.getElementById('recipe-body');
  if (!el) return;
  if (!rcCourses) { el.innerHTML = '<div class="empty">載入課程中…</div>'; await rcLoadCourses(); }
  var mats = rcMaterials();
  var noCost = mats.filter(function(m){ return !(+m.cost) }).length;

  if (!rcCourses.length){
    el.innerHTML = '<div class="empty">讀不到課程資料，請確認試算表「課程」分頁可以存取</div>';
    return;
  }

  if (!rcAddons.length) rcTab = 'course';
  var isAdd = rcTab === 'add', all = isAdd ? rcAddons : rcCourses, list = all.filter(function(c){
    if (!rcFilter) return true;
    return (c.name + c.spec + c.cat + (c.sizes || '')).indexOf(rcFilter) >= 0;
  });
  var done = all.filter(function(c){
    var r = rcData()[rcKey(c)]; return r && r.items && r.items.length;
  }).length;

  var h = '';
  h += '<div class="card" style="margin-bottom:14px">';
  h += '<div class="row" style="gap:16px;flex-wrap:wrap">';
  h += '<div><div class="muted" style="font-size:13.5px">已建材料清單</div><div style="font-size:20px;color:var(--gold2)">' + done + ' / ' + all.length + '</div></div>';
  h += '<div><div class="muted" style="font-size:13.5px">可用材料</div><div style="font-size:20px;color:var(--gold2)">' + mats.length + '</div></div>';
  if (noCost) h += '<div><div class="muted" style="font-size:13.5px">尚未填成本</div><div style="font-size:20px;color:var(--red)">' + noCost + '</div></div>';
  h += '</div>';
  if (!mats.length) h += '<div class="muted" style="margin-top:10px;font-size:13.5px">請先到「庫存盤點」建立材料品項，並填寫單位成本。</div>';
  else if (noCost) h += '<div class="muted" style="margin-top:10px;font-size:13.5px">有 ' + noCost + ' 項材料還沒填單位成本，算出來的成本會偏低。</div>';
  h += '</div>';

  if (rcAddons.length) h += '<div style="display:flex;gap:8px;margin-bottom:10px">' + [['course', '課程', rcCourses.length], ['add', '加購', rcAddons.length]].map(function(t){
    var on = rcTab === t[0];
    return '<button type="button" class="btn ' + (on ? 'btn-gold' : 'btn-outline') + '" aria-pressed="' + on + '" style="flex:0 1 160px" onclick="rcSetTab(\'' + t[0] + '\')">' + t[1] + '　' + t[2] + '</button>' }).join('') + '</div>';
  if (isAdd) h += '<div class="muted" style="font-size:14px;margin-bottom:10px;line-height:1.6">加購多用到的材料才放進來。「剩下」＝加購收的錢扣掉材料；毛利率不到 50% 會變紅色。只算成本，核銷不會照這裡扣庫存。</div>';
  if (rcUndo) h += '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;padding:10px 14px;border-radius:10px;background:var(--bg3);font-size:15px"><span style="flex:1 1 200px">' + rcEsc(rcUndo.msg) + '</span><button type="button" class="btn btn-outline" onclick="rcCopyUndo()">復原</button><button type="button" class="btn btn-outline" onclick="if(!rcJust()){rcUndo=null;renderRecipe()}">知道了</button></div>';
  h += '<div class="row" style="margin-bottom:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input id="rc-search" placeholder="' + (isAdd ? '搜尋課程或加購名稱' : '搜尋課程名稱') + '" value="' +
       String(rcFilter).replace(/"/g, '&quot;') + '" style="flex:1 1 200px;font-size:16px;padding:9px 12px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box">' +
       (rcFilter ? '<button type="button" class="btn btn-outline" onclick="rcShowAll()">顯示全部</button>' : '') + '</div>';

  /* 2026-12-29 大熊：先是課名和數字隔太遠，收窄後又空一大片 → 一門課一張卡片，寬螢幕排兩欄（三欄太窄，長課名會斷成兩行） */
  h += '<style>.rcc{font-size:17px;font-weight:700;color:var(--gold2);margin:20px 0 8px}.rcg{columns:2 480px;column-gap:16px}' +
    '.rck{break-inside:avoid;margin:0 0 14px;background:var(--bg2);border:1px solid var(--border);border-radius:12px;overflow:hidden}' +
    '.rcl{width:100%;table-layout:fixed;border-collapse:collapse;margin:0}' +
    '.rcl th,.rcl td{padding:7px 6px;font-size:15px;text-align:right;white-space:nowrap;border:0;background:none}.rcl td{border-top:1px solid var(--border)}' +
    '.rcl th{text-transform:none;font-size:13px;font-weight:500;color:var(--text2);background:var(--bg3);vertical-align:bottom}' +
    '.rcl th:first-child,.rcl td:first-child{text-align:left;white-space:normal;overflow-wrap:anywhere;padding-left:14px}.rcl th:first-child{font-size:16px;font-weight:700;color:var(--text)}' +
    '.rcl tr>:last-child{padding-right:10px}.rcl .r:hover td{background:var(--bg)}.rcl .no td{color:var(--text2)}.rcl .btn-sm{width:100%;padding:5px 2px}' +
    '.rcl .w1{width:56px}.rcl .w2{width:56px}.rcl .w3{width:92px}' +
    '@media(max-width:560px){.rcl .hm{width:0;padding:0;font-size:0}.rcl .w1{width:50px}.rcl .w3{width:86px}}</style>';
  var groups = [], byName = {}, lastCat = null;
  list.forEach(function(c){
    var gk = (c.cat || '') + '|' + c.name;
    if (!byName[gk]) groups.push(byName[gk] = { cat: c.cat || '', name: c.name, rows: [] });
    byName[gk].rows.push(c);
  });
  groups.forEach(function(g){
    if (isAdd) { if (lastCat === null) h += '<div class="rcg" style="margin-top:14px">'; lastCat = '' }   /* 加購一類只有一兩門，不分類才排得滿 */
    else if (g.cat !== lastCat) { h += (lastCat === null ? '' : '</div>') + '<div class="rcc">' + rcEsc(g.cat || '未分類') + '</div><div class="rcg">'; lastCat = g.cat }
    h += '<div class="rck"><table class="rcl"><thead><tr><th>' + rcEsc(g.name) + '</th><th class="w1">' + (isAdd ? '加購價' : '售價') + '</th><th class="w1">材料</th><th class="w1">剩下</th><th class="w2 hm">毛利率</th><th class="w3">' + (isAdd ? '' : '<button type="button" class="btn-sm" style="font-weight:500" onclick="rcCopyOpen(\'' + encodeURIComponent((g.cat || '') + '|' + g.name).replace(/'/g, '%27') + '\')">複製材料</button>') + '</th></tr></thead><tbody>';
    g.rows.forEach(function(c){
      var k = rcKey(c), r = rcData()[k], cost = rcCost(k), its = r && r.items || [], n = its.length;
      var gone = its.some(function(x){ return !rcMat(x.id) }), ok = n && c.price && !gone;
      var gross = c.price - cost, rate = c.price ? Math.round(gross / c.price * 100) : 0;
      h += '<tr class="r' + (n ? '' : ' no') + '"><td>' + rcEsc(c.spec || '單一規格') + (c.off ? ' <span class="muted" style="font-size:12px;border:1px solid var(--border2);border-radius:8px;padding:0 6px;white-space:nowrap">下架中</span>' : '') +
        (c.add ? '<div class="muted" style="font-size:13px;line-height:1.4">' + rcEsc(c.sizes) + '</div>' : '') +
        (gone ? '<div style="color:var(--red);font-size:13px">有材料被刪掉了，請重選</div>' : '') + '</td>' +
        '<td>' + (c.price ? c.price.toLocaleString() : '—') + '</td>' +
        '<td style="font-weight:700">' + (n && !gone ? Math.round(cost).toLocaleString() : '—') + '</td>' +
        '<td>' + (ok ? Math.round(gross).toLocaleString() : '—') + '</td>' +
        '<td class="hm" style="color:' + (ok ? (rate < 50 ? 'var(--red)' : 'var(--gold2)') : 'var(--text2)') + '">' + (ok ? rate + '%' : '—') + '</td>' +
        '<td><button class="btn-sm" onclick="rcEdit(\'' + encodeURIComponent(k).replace(/'/g, '%27') + '\')">' + (n ? n + ' 項材料' : '＋ 建立') + '</button></td></tr>';
    });
    h += '</tbody></table></div>';
  });
  if (groups.length) h += '</div>';
  if (!list.length) h += '<div class="empty">找不到符合的' + (isAdd ? '加購' : '課程') + '</div>';
  el.innerHTML = h;

  var sb = document.getElementById('rc-search');
  /* 重畫會換掉輸入框：畫完把游標放回去；注音選字中先不重畫，不然字會打不完 */
  if (sb) {
    var go = function(){
      if (sb.value.trim() === rcFilter) return;
      rcFilter = sb.value.trim(); renderRecipe();
      var n = document.getElementById('rc-search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length) }
    };
    sb.oninput = function(e){ if (!e.isComposing) go() };
    sb.addEventListener('compositionend', go);
  }
}

function rcEdit(encKey){
  if (rcJust()) return;
  var key = decodeURIComponent(encKey);
  var c = rcAll().find(function(x){ return rcKey(x) === key });
  if (!c) return;
  rcOpen = key; rcAdvOpen = false; rcUndo = null;   /* 開始改別的，就不能再整批復原 */
  var r = rcData()[key] || { items: [], note: '' };
  /* 雲端不會存空陣列：還沒加過材料的課程讀回來只剩 {note:""}，沒有 items。
     少了這行，選材料時 r2.items.some 直接出錯，下拉選了卻什麼都沒加進去 */
  if (!Array.isArray(r.items)) r.items = [];
  if (!rcData()[key]) rcData()[key] = r;
  /* iPhone 按按鈕不會讓輸入框失焦，剛打的數字還沒存；先讓它存好，再做按鈕的事 */
  var bd = document.getElementById('rc-modal-body');
  if (!bd.rcTap) { bd.rcTap = 1; bd.addEventListener('click', function(e){
    var a = document.activeElement;
    if (e.target.closest('button') && a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && bd.contains(a)) a.blur();
  }, true) }
  rcDrawModal(c, r);
  document.getElementById('rc-modal').style.display = 'block';
}
function rcCloseModal(){
  document.getElementById('rc-modal').style.display = 'none';
  rcOpen = null; save(); renderRecipe();
}

/* 「加入材料」下拉的選項：有打字就只留名稱或分類對得上的 */
function rcAddOpts(mats, q){
  q = String(q || '').trim().toLowerCase();
  var h = '<option value="">＋ 加入材料' + (q ? '（符合的在下面）' : '') + '</option>', lastCat = null, n = 0;
  mats.forEach(function(m){
    if (q && (m.name + (m.cat || '')).toLowerCase().indexOf(q) < 0) return;
    if (m.cat !== lastCat) { if (lastCat !== null) h += '</optgroup>'; h += '<optgroup label="' + (m.cat || '未分類') + '">'; lastCat = m.cat; }
    h += '<option value="' + m.id + '">' + m.name + (m.cost ? '　$' + m.cost : '　未填成本') + '</option>';
    n++;
  });
  if (lastCat !== null) h += '</optgroup>';
  if (q && !n) h = '<option value="">找不到「' + q + '」，請先到庫存盤點新增這個材料</option>';
  return h;
}

/* 2026-12-29 大熊：材料看不懂、錢算不出來 → 常用材料改成一列一列按＋／－，單價和小計直接看得到。
   常用材料＝庫存品項上有 quick（數字是排列順序）的那幾項；群組、隨尺寸、損耗收進「進階設定」 */
var rcAdvOpen = false;
function rcEsc(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return '&#' + c.charCodeAt(0) + ';' }) }
function rcMoney(v){ return (Math.round(v * 100) / 100).toLocaleString() }
function rcIsScale(m){ return !!(m && (m.scale || RC_SCALE_CATS.indexOf(m.cat) >= 0)) }
function rcRowHtml(m, x){
  var q = x ? +x.qty || 0 : 0, id = rcEsc(x ? x.id : m.id), sub = m ? (+m.cost || 0) * q : 0;
  return '<div class="rcq' + (q ? ' on' : '') + '" data-id="' + id + '"><div class="rcq-n">' + (m ? rcEsc(m.name) : '<span style="color:var(--red)">材料已刪除，請按 ✕ 拿掉再重選</span>') + '</div>' +
    '<div class="rcq-p">' + (m ? '$<input type="number" min="0" step="any" inputmode="decimal" aria-label="單價" value="' + (+m.cost || 0) + '" onwheel="this.blur()" onchange="rcSetCost(\'' + id + '\',this.value)">／' + rcEsc(m.unit || '個') : '') + '</div>' +
    '<div class="rcq-b"><button type="button" aria-label="減少" onclick="rcStep(\'' + id + '\',-1)"' + (q ? '' : ' disabled') + '>－</button>' +
    '<input type="number" min="0" step="any" inputmode="decimal" aria-label="用量" value="' + q + '" onwheel="this.blur()" onchange="rcPut(\'' + id + '\',this.value)">' +
    '<button type="button" aria-label="增加" onclick="rcStep(\'' + id + '\',1)">＋</button></div>' +
    '<div class="rcq-s">' + (q ? '$' + rcMoney(sub) : '—') + '</div>' +
    '<button type="button" class="rcq-x" aria-label="拿掉" onclick="rcPut(\'' + id + '\',0,true)"' + (x ? '' : ' style="visibility:hidden"') + '>✕</button></div>';
}
/* ── 複製材料（2026-12-29 大熊：很多課用料一樣，不要一個一個重選）──
   只帶水晶、膠、紙杯這類用掉的材料；畫布、框、鏡子這種「作品本體」各尺寸不同，留自己原本的，自己沒有才帶來源的 */
var rcUndo = null, rcCp = null, rcCpT = 0;
function rcJust(){ return Date.now() - rcCpT < 600 }   /* 連點兩下時，第二下會點到視窗關掉後底下的按鈕，擋掉 */
function rcIsBase(x){
  if (String(x.grp || '').trim() === '基底材') return true;
  var m = rcMat(x.id); return !!m && !m.noStock && !(+m.quick > 0) && !rcIsScale(m) && !/燈/.test(m.name || '');
}
function rcHasUse(l){ return (l || []).some(function(x){ return rcMat(x.id) && !rcIsBase(x) }) }   /* 只有畫布、或材料都被刪掉的，不能拿來當來源，不然會把人家清空 */
function rcMixItems(src, dst){
  var c = function(l){ return JSON.parse(JSON.stringify(l)) }, ok = function(x){ return !!rcMat(x.id) };
  var own = dst.filter(function(x){ return ok(x) && rcIsBase(x) }), from = src.filter(ok);
  var base = own.length ? own : from.filter(rcIsBase);
  return c(base.concat(from.filter(function(x){ return !rcIsBase(x) && !base.some(function(y){ return String(y.id) === String(x.id) }) })));
}
/* 尺寸寫法不同也認得：4F＝4號、40x40cm方形＝40x40cm畫布（厚） */
function rcSizeKeys(sp){
  var t = String(sp || '').toLowerCase().replace(/[×*＊]/g, 'x').replace(/\s/g, '').replace(/(\d)號/g, '$1f');
  return t.match(/\d+(?:\.\d+)?x\d+(?:\.\d+)?|\d+[fpm](?![a-z])|a\d(?!\d)/g) || [];
}
function rcSizeMatch(sp, rows){
  var same = rows.filter(function(c){ return c.spec === sp }); if (same.length) return same[0];
  var k = rcSizeKeys(sp), fpm = function(l){ return l.find(function(x){ return /^\d+[fpm]$/.test(x) }) };
  /* 用量本來就不同的（一件／兩件、單層／雙層、圓／方、體驗／會員）不自動對，讓人自己選 */
  var sets = [['單件', '兩件'], ['單層', '雙層'], ['圓', '方'], ['體驗價', '會員價', '單次原價']];
  var clash = function(o){ return sets.some(function(w){ var a = w.find(function(x){ return sp.indexOf(x) >= 0 }), b = w.find(function(x){ return o.indexOf(x) >= 0 }); return a && b && a !== b }) };
  var best = null, top = 0;
  rows.forEach(function(c){
    var o = rcSizeKeys(c.spec), f = fpm(k), g = fpm(o); if (clash(c.spec) || f && g && f !== g) return;
    if (!o.some(function(x){ return k.indexOf(x) >= 0 })) return;
    var v = 1 + ['框', '畫布', '厚', '木板', '鏡', '鐘'].filter(function(w){ return sp.indexOf(w) >= 0 && c.spec.indexOf(w) >= 0 }).length;
    if (v > top) { top = v; best = c }
  });
  return best;
}
function rcItemsOf(c){ return (rcData()[rcKey(c)] || {}).items || [] }
function rcGroup(gk){ return rcCourses.filter(function(c){ return (c.cat || '') + '|' + c.name === gk }) }
function rcCopyOpen(enc){
  if (rcJust()) return;
  var gk = decodeURIComponent(enc), to = rcGroup(gk); if (!to.length) return;
  rcOpen = null; rcCp = { to: gk, from: '', map: {} };
  rcCopyDraw(); document.getElementById('rc-modal').style.display = 'block';
}
function rcCopyFrom(v){
  rcCp.from = v; rcCp.map = {};
  var src = rcGroup(v).filter(function(c){ return rcHasUse(rcItemsOf(c)) }), self = v === rcCp.to;
  if (v && !self) rcGroup(rcCp.to).forEach(function(c){ var m = rcSizeMatch(c.spec, src); if (m) rcCp.map[rcKey(c)] = rcKey(m) });
  rcCopyDraw();
}
function rcCopyPick(i, v){ rcCp.map[rcKey(rcGroup(rcCp.to)[i])] = v; rcCopyDraw() }
function rcCopyDraw(){
  var to = rcGroup(rcCp.to), src = rcGroup(rcCp.from).filter(function(c){ return rcHasUse(rcItemsOf(c)) }), seen = {}, st = 'width:100%;padding:9px 10px;font-size:16px;box-sizing:border-box';
  var h = '<h3 style="margin:0 0 4px">把材料複製到「' + rcEsc(to[0].name) + '」</h3><div class="muted" style="font-size:14px;line-height:1.6">水晶、膠、紙杯這些會帶過來；畫布、框維持每個尺寸自己的。</div>';
  h += '<div class="rcc" style="margin:14px 0 6px;font-size:15px">1. 從哪一門課複製</div><select id="rc-cpf" aria-label="從哪一門課複製" style="' + st + '" onchange="rcCopyFrom(this.value)"><option value="">請選課程…</option>';
  rcCourses.forEach(function(c){
    var gk = (c.cat || '') + '|' + c.name; if (seen[gk]) return; seen[gk] = 1;
    var n = rcGroup(gk).filter(function(x){ return rcHasUse(rcItemsOf(x)) }).length; if (!n) return;
    h += '<option value="' + rcEsc(gk) + '"' + (gk === rcCp.from ? ' selected' : '') + '>' + rcEsc(c.name) + (gk === rcCp.to ? '（自己的其他尺寸）' : '') + '　' + n + ' 個尺寸有材料</option>';
  });
  h += '</select>';
  var n = 0;
  if (rcCp.from) {
    h += '<div class="rcc" style="margin:16px 0 6px;font-size:15px">2. 尺寸對一下，不對的可以改</div>';
    to.forEach(function(c, i){
      var k = rcKey(c), v = rcCp.map[k] || '', cur = rcItemsOf(c).filter(function(x){ return !rcIsBase(x) }).length, s = v && src.find(function(x){ return rcKey(x) === v });
      if (s) n++;
      h += '<div style="border-top:1px solid var(--border);padding:9px 0"><div style="font-size:15.5px;font-weight:600;margin-bottom:5px">' + rcEsc(c.spec || '單一規格') + '</div>' +
        '<select aria-label="' + rcEsc(c.spec) + ' 用哪個尺寸" style="' + st + '" onchange="rcCopyPick(' + i + ',this.value)"><option value="">不複製，維持原樣</option>' +
        src.filter(function(x){ return rcKey(x) !== k }).map(function(x){ return '<option value="' + rcEsc(rcKey(x)) + '"' + (rcKey(x) === v ? ' selected' : '') + '>照「' + rcEsc(x.spec || '單一規格') + '」</option>' }).join('') + '</select>' +
        (s ? '<div style="font-size:14px;margin-top:4px;color:var(--text2)">材料成本 $' + Math.round(rcCost(k)).toLocaleString() + ' → <b style="color:var(--text)">$' + Math.round(rcMixItems(rcItemsOf(s), rcItemsOf(c)).reduce(function(t, x){ return t + (+(rcMat(x.id) || {}).cost || 0) * (+x.qty || 0) }, 0) * (1 + (+(rcData()[k] || {}).waste || 0) / 100)).toLocaleString() + '</b>' + (cur ? '　原本 ' + cur + ' 項會換掉' : '') + '</div>' : '') + '</div>';
    });
  }
  h += '<div style="display:flex;gap:10px;margin-top:16px"><button type="button" class="btn btn-outline" style="flex:1" onclick="rcCloseModal()">取消</button><button type="button" class="btn btn-gold" style="flex:2"' + (n ? '' : ' disabled') + ' onclick="rcCopyGo()">' + (n ? '複製 ' + n + ' 個尺寸' : '複製') + '</button></div>';
  document.getElementById('rc-modal-body').innerHTML = h;
}
function rcCopyGo(){
  if (!rcCp) return;
  var to = rcGroup(rcCp.to), old = {}, neu = {}, n = 0;
  /* 先全部算好再寫：同一門課互相複製時，才不會拿到剛被改過的 */
  to.forEach(function(c){ var k = rcKey(c), v = rcCp.map[k], s = v && rcData()[v]; if (s && rcHasUse(s.items)) { neu[k] = rcMixItems(s.items, rcItemsOf(c)); old[k] = JSON.parse(JSON.stringify(rcItemsOf(c))); n++ } });
  Object.keys(neu).forEach(function(k){ rcSetItems(k, neu[k]) });
  var src = rcCp.from.split('|').slice(1).join('|'); rcCp = null;
  rcCpT = Date.now();
  if (n) rcUndo = { old: old, neu: JSON.parse(JSON.stringify(neu)), msg: '已把「' + src + '」的材料複製到「' + to[0].name + '」' + n + ' 個尺寸' };
  rcCloseModal();
}
function rcCopyUndo(){
  if (!rcUndo || rcJust()) return; var u = rcUndo, sig = function(l){ return (l || []).map(function(x){ return x.id + '*' + x.qty }).sort().join() }; rcUndo = null; rcCpT = Date.now();
  /* 複製完又被改過的尺寸不復原，不然會蓋掉後來改的 */
  Object.keys(u.old).forEach(function(k){ if (sig((rcData()[k] || {}).items) === sig(u.neu[k])) rcSetItems(k, u.old[k]) }); renderRecipe();
}

/* 只更新數字，不重畫整個視窗：重畫會吃掉正要按下去的那一下，也會讓鍵盤收起來、畫面跳掉 */
function rcRefresh(){
  var its = (rcData()[rcOpen] || {}).items || [];
  document.querySelectorAll('#rc-modal-body .rcq').forEach(function(el){
    var id = el.dataset.id, m = rcMat(id), x = its.find(function(y){ return String(y.id) === id }), q = x ? +x.qty || 0 : 0;
    el.classList.toggle('on', !!q);
    var p = el.querySelector('.rcq-p input'), n = el.querySelector('.rcq-b input');
    if (p && m) p.value = +m.cost || 0;
    n.value = q; el.querySelector('.rcq-b button').disabled = !q;
    el.querySelector('.rcq-s').textContent = q ? '$' + rcMoney((m ? +m.cost || 0 : 0) * q) : '—';
    el.querySelector('.rcq-x').style.visibility = x ? '' : 'hidden';
  });
  var c = rcAll().find(function(y){ return rcKey(y) === rcOpen }), t = document.getElementById('rc-total'), a = document.getElementById('rc-advl');
  if (c && t) t.innerHTML = rcTotalHtml(c);
  if (a) a.innerHTML = rcAdvHtml(its);
}
/* 用量改成 v。常用材料 0＝拿掉；畫布、框按到 0 先留著（群組設定才不會不見），按 ✕（del）才真的拿掉。還沒在清單上的就加進去 */
function rcPut(id, v, del){
  var r = rcData()[rcOpen]; if (!r) return;
  var q = Math.max(0, Math.round((parseFloat(v) || 0) * 1000) / 1000), its = r.items || [], cur = its.find(function(x){ return String(x.id) === String(id) });
  var m = rcMat(id), keep = !del && !(m && +m.quick > 0);
  if (!q && !(keep && cur)) { if (cur) rcSetItems(rcOpen, its.filter(function(x){ return x !== cur })) }
  else if (cur) { cur.qty = q; save() }
  else rcSetItems(rcOpen, its.concat([{ id: String(id), qty: q, scale: rcIsScale(m) }]));
  if (del) { var c = rcAll().find(function(x){ return rcKey(x) === rcOpen }); if (c) rcDrawModal(c, rcData()[rcOpen]) } else rcRefresh();
}
function rcStep(id, d){
  var r = rcData()[rcOpen], cur = r && (r.items || []).find(function(x){ return String(x.id) === String(id) });
  rcPut(id, (cur ? +cur.qty || 0 : 0) + d);
}
/* 單價存在庫存品項上，改一次所有課程一起變。清空或打錯就還原，不要變成 0 元 */
function rcSetCost(id, v){
  var m = rcMat(id), n = parseFloat(v);
  if (m && n >= 0) { m.cost = n; save() }
  rcRefresh();
}

function rcTotalHtml(c){
  var k = rcKey(c), cost = rcCost(k), pp = rcParts(k), gross = c.price - cost, rate = c.price ? Math.round(gross / c.price * 100) : 0, h = '';
  if (pp.waste) h += '<div class="rct"><span>材料小計</span><span>$' + rcMoney(pp.raw) + '</span></div><div class="rct"><span>損耗 ' + pp.waste + '%</span><span>＋$' + rcMoney(cost - pp.raw) + '</span></div>';
  h += '<div class="rct" style="font-size:20px;font-weight:700"><span>' + (c.add ? '加購一次的材料成本' : '一份材料成本') + '</span><span>$' + Math.round(cost).toLocaleString() + '</span></div>';
  if (c.price) h += '<div class="rct"><span>' + (c.add ? '加購價' : '售價') + '扣掉材料</span><span style="color:' + (rate < 50 ? 'var(--red)' : 'var(--gold2)') + '">$' + Math.round(gross).toLocaleString() + '（' + rate + '%）</span></div>';
  h += '<div class="muted" style="font-size:13.5px;padding:4px 6px 0">只算材料，不含人事與場地。</div>';
  return h;
}
function rcAdvHtml(its){
  var h = '';
  its.forEach(function(x, i){
    var m = rcMat(x.id); if (!m) return;
    h += '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-top:1px solid var(--border);font-size:14.5px"><span style="flex:1 1 120px">' + rcEsc(m.name) + '</span>' +
      '<label style="font-size:14px"><input type="checkbox"' + (x.scale ? ' checked' : '') + ' onchange="rcSetScale(' + i + ',this.checked)"> 隨尺寸</label>' +
      '<input style="width:92px" placeholder="群組" aria-label="二選一群組" value="' + rcEsc(x.grp || '') + '" onchange="rcSetGrp(' + i + ',this.value)"></div>';
  });
  return h;
}

function rcDrawModal(c, r){
  var mats = rcMaterials(), its = r.items || [];
  var find = function(id){ return its.find(function(x){ return String(x.id) === String(id) }) };
  var quick = mats.filter(function(m){ return +m.quick > 0 }).sort(function(a, b){ return a.quick - b.quick });
  var rest = its.filter(function(x){ return !quick.some(function(m){ return String(m.id) === String(x.id) }) });
  var h = '<style>#rc-modal-body input,#rc-modal-body select,#rc-modal-body textarea{font-size:16px !important}#rc-modal-body label{font-size:15px}' +
    '.rcq{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;padding:8px 6px;border-top:1px solid var(--border)}.rcq.on{background:var(--bg3)}' +
    '.rcq-n{flex:1 1 calc(100% - 128px);min-width:0;font-size:15.5px;line-height:1.35;overflow-wrap:anywhere}.rcq-p{flex:0 0 116px;text-align:right;font-size:13.5px;color:var(--text2);white-space:nowrap}' +
    '#rc-modal-body .rcq input{box-sizing:border-box;border:1px solid var(--border);border-radius:6px;background:#fff;color:var(--text);padding:3px 4px;-moz-appearance:textfield}.rcq input::-webkit-inner-spin-button{display:none}' +
    '.rcq-p input{width:54px}.rcq-b{display:flex;gap:3px;align-items:center}#rc-modal-body .rcq-b input{width:44px;height:38px;text-align:center}' +
    '.rcq-b button{width:38px;height:38px;border:1px solid var(--border2);border-radius:8px;background:#fff;color:var(--text);font-size:17px;cursor:pointer;touch-action:manipulation}.rcq-b button:disabled{opacity:.35}' +
    '.rcq-s{margin-left:auto;text-align:right;font-size:15.5px;font-weight:600}.rcq-x{width:28px;border:0;background:none;color:var(--red);font-size:16px;height:38px;padding:0;cursor:pointer}' +
    '' +
    '.rcqh{display:none}@media(min-width:600px){.rcq,.rcqh{display:grid;grid-template-columns:minmax(0,1fr) 128px 128px 72px 28px;gap:0 12px;align-items:center}.rcq{padding:5px 6px}.rcq-p{text-align:left}.rcqh{padding:4px 6px;font-size:13.5px;color:var(--text2)}.rcqh span:nth-child(3){text-align:center}.rcqh span:nth-child(4){text-align:right}}' +
    '.rch{font-size:15px;font-weight:600;color:var(--gold2);margin:16px 0 6px}.rct{display:flex;justify-content:space-between;padding:5px 6px;font-size:15.5px}</style>';
  h += '<h3 style="margin:0 0 2px">' + rcEsc(c.name) + (c.add ? '｜加購「' + rcEsc(c.spec) + '」' : c.spec ? '（' + rcEsc(c.spec) + '）' : '') + '</h3>';
  h += '<div class="muted" style="font-size:14px">' + (c.add ? rcEsc(c.sizes) + '　加購價 $' : '售價 $') + c.price.toLocaleString() + (c.add ? '　只放加購多用到的量' : '　一個人做一份用到的量') + '</div>';

  h += '<select id="rc-copy" style="width:100%;padding:9px 10px;margin-top:10px" aria-label="複製材料"><option value="">📋 從別的課程或尺寸複製材料…（畫布、框不會動）</option>';
  rcAll().forEach(function(o){
    var k = rcKey(o), rr = rcData()[k];
    if (k === rcKey(c) || !rr || !rcHasUse(rr.items)) return;
    h += '<option value="' + encodeURIComponent(k) + '">' + (o.add ? '加購：' : '') + rcEsc(o.name) + (o.spec ? '（' + rcEsc(o.spec) + '）' : '') + '　' + rr.items.length + ' 項</option>';
  });
  h += '</select>';
  var head = '<div class="rcqh"><span>材料</span><span>一份多少錢</span><span>用幾份</span><span>小計</span><span></span></div>';
  if (quick.length) h += '<div class="rch">常用材料（按 ＋ 就加進來）</div>' + head + quick.map(function(m){ return rcRowHtml(m, find(m.id)) }).join('');
  h += '<div class="rch">畫布、框和其他材料</div>' + (rest.length ? head : '') + rest.map(function(x){ return rcRowHtml(rcMat(x.id), x) }).join('');
  if (!rest.length) h += '<div class="muted" style="font-size:14px;padding:4px 6px">還沒選。畫布、框在下面找。</div>';
  h += '<input id="rc-addq" placeholder="🔍 找其他材料（例：4F、透明框、顏料）" style="width:100%;padding:9px 12px;box-sizing:border-box;margin-top:8px">';
  h += '<select id="rc-add" style="width:100%;margin-top:6px;padding:9px 10px">' + rcAddOpts(mats, '') + '</select>';
  h += '<div class="muted" style="font-size:13.5px;margin-top:6px">單價改了，所有用到它的課程會一起重算。</div>';

  h += '<div class="card" id="rc-total" style="margin-top:14px;padding:12px 8px">' + rcTotalHtml(c) + '</div>';

  h += '<details id="rc-adv" style="margin-top:14px"' + (rcAdvOpen ? ' open' : '') + '><summary style="cursor:pointer;font-size:15px;padding:6px 0">進階設定（損耗、二選一群組）</summary>';
  h += '<div style="margin:12px 0"><label>損耗 %　</label><input id="rc-waste" class="in-num" type="number" min="0" step="1" style="width:70px" placeholder="0" value="' + (r.waste || '') + '" onwheel="this.blur()"> <span class="muted" style="font-size:14px">潑灑、試色、重做，整份一起加</span></div>';
  h += '<div id="rc-advl">' + rcAdvHtml(its) + '</div>';
  h += '<div class="muted" style="font-size:13.5px;margin-top:6px;line-height:1.7"><b>隨尺寸</b>：報價換尺寸時，用量跟著變（膠、水晶、金箔）；畫布、框不勾。<br><b>群組</b>：同名的材料，核銷時只扣其中一個，由老師選。有大小之分的畫布、框統一填「基底材」，其他留空。</div></details>';

  h += '<div class="fg" style="margin-top:14px"><label>備註</label>' +
       '<textarea id="rc-note" rows="2" placeholder="例：畫布另購，不含在成本內">' + rcEsc(r.note || '') + '</textarea></div>';
  h += '<div class="row" style="margin-top:14px"><button class="btn" onclick="rcCloseModal()" style="flex:1">完成</button></div>';

  document.getElementById('rc-modal-body').innerHTML = h;

  var add = document.getElementById('rc-add');
  var addq = document.getElementById('rc-addq');
  if (addq) addq.oninput = function(){
    add.innerHTML = rcAddOpts(mats, this.value);
    add.size = this.value.trim() ? Math.min(9, add.options.length) : 1;   // 有打字就把符合的整排攤開，不用再點開小小的下拉
  };
  add.onchange = function(){
    if (!this.value) return;
    var r2 = rcData()[rcOpen];
    if (r2.items.some(function(x){ return String(x.id) === String(this.value) }, this)) { alert('已經加過這項材料了'); this.value = ''; return; }
    var mm = rcMat(this.value);
    rcSetItems(rcOpen, r2.items.concat([{ id: this.value, qty: 1, scale: rcIsScale(mm) }]));
    rcDrawModal(c, r2);
  };
  var cp = document.getElementById('rc-copy');
  cp.onchange = function(){
    if (!this.value) return;
    var src = rcData()[decodeURIComponent(this.value)];
    if (!src) return;
    var r2 = rcData()[rcOpen];
    if ((r2.items || []).some(function(x){ return !rcIsBase(x) }) && !confirm('目前選好的材料會換成複製來的（畫布、框不變），要換嗎？')) { this.value = ''; return; }
    rcSetItems(rcOpen, rcMixItems(src.items, r2.items || []));
    rcDrawModal(c, r2);
  };
  var adv = document.getElementById('rc-adv');
  if (adv) adv.ontoggle = function(){ rcAdvOpen = this.open };
  var nt = document.getElementById('rc-note');
  nt.onchange = function(){ rcData()[rcOpen].note = this.value; save(); };
  var ws = document.getElementById('rc-waste');
  if (ws) ws.onchange = function(){ rcData()[rcOpen].waste = Math.max(0, parseFloat(this.value) || 0); save(); rcRefresh(); };
}

/* 群組名稱。同一課程裡填一樣名稱的材料＝核銷時擇一扣，
   不是每次都扣。畫布尺寸、框的規格這種用得到。 */
function rcSetGrp(i, v){
  var r = rcData()[rcOpen]; if (!r) return;
  r.items[i].grp = String(v || '').trim();
  save(); rcRefresh();
}

function rcSetScale(i, on){
  var r = rcData()[rcOpen]; if (!r) return;
  r.items[i].scale = !!on;
  save(); rcRefresh();
}
