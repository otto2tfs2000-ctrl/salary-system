/* 國圖店預約表（2026-12-10）。旗艦店的排課板（booking.js）完全沒動：這裡只是在「今日排課」上方加店別切換。
   資料走後端 /staff/guotu（guotuBoard/{日期}），跟旗艦的預約、名額、營收完全分開。
   國圖只有一個場域，不排座位；名額＝老師人數×5，老師可手動改某個時段。
   2026-12-11 老闆嫌太簡陋：畫面改成跟旗艦一模一樣（同一套樣式，直接沿用旗艦的 CSS），手動登記改成跟旗艦同一種表單，
   顏色換粉紅色系，一眼看得出是國圖。座位表國圖沒有，所以不放。
   2026-12-23 卡片改成直接用旗艦那一張（booking.js bkCard），按鈕全部都有。收訂金、核銷只記在國圖這邊（伺服器 gtPatch／gtCheckout），
   不進旗艦營收、老師人次。材料扣國圖自己的庫存（S.inventory.guotu，見 inventory.js「國圖的材料對照」），絕不動旗艦的。紅利比照旗艦每 500 元送 1 點。 */
(function(){
var SLOTS = ['10:00–12:00', '14:00–16:00', '16:00–18:00'];   /* 2027-01-02 大熊：國圖下午 14:00、16:00；要跟 server.js、預約頁的 GT_SLOTS 一致 */
var homeAsked = false, store = 'flagship', day = null, date = ymd(new Date()), err = '', busy = false, seq = 0, q = '', shut = {};
try { if (localStorage.getItem('todayStore') === 'guotu') store = 'guotu' } catch (e) {}

function ymd(d){ return new Date(d.getTime() + 288e5).toISOString().slice(0, 10) }
function esc(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c] }) }
function $(id){ return document.getElementById(id) }

async function call(body, d){
  var mine = ++seq; d = d || date;
  try {
    var j = await staffApi('/staff/guotu', Object.assign({ date: d }, body));
    if (!j || !j.ok) throw new Error((j && j.error) || '伺服器沒有回應');
    if (mine !== seq || d !== date) return true;
    day = j.day; strict = !!j.strict; err = ''; draw();
    /* 旗艦會員標記要等會員名單（booking.js 那份）讀好，讀好再畫一次 */
    if (window.bkGt && !homeAsked) { homeAsked = true; window.bkGt.load().then(draw) }
    return true;
  } catch (e) {
    if (mine !== seq) return false;
    err = e.message;
    if (body.op === 'get') draw(); else alert('沒有存成功：' + e.message);
    return false;
  }
}
function load(){ day = null; err = ''; draw(); call({ op: 'get' }) }

/* 旗艦的樣式全部寫成「#bkRoot …」，國圖直接複製一份改成「#gtRoot …」，旗艦以後改樣式國圖也會跟著變 */
var themed = false;
function theme(){
  if (themed || !document.querySelector('style')) return;
  var out = [];
  Array.prototype.forEach.call(document.styleSheets, function(sh){
    var rules; try { rules = sh.cssRules } catch (e) { return }
    Array.prototype.forEach.call(rules || [], function(r){
      if (r.cssText.indexOf('#bkRoot') >= 0) out.push(r.cssText.replace(/#bkRoot/g, '#gtRoot'));
    });
  });
  if (!out.length) return;   /* booking.js 的樣式還沒放上來，下次再試 */
  themed = true;
  /* 粉紅色系：旗艦是米色＋深藍，國圖換成粉紅＋玫瑰紅 */
  out.push('#gtRoot{--navy:#8E2C55;--gold:#E48AAE;--goldt:#B0416E;--line:#F3D3E0;--mute:#8A6B78}' +
    '#gtRoot .bk-slot.c0>.bk-sh,#gtRoot .bk-slot.c1>.bk-sh{background:linear-gradient(90deg,var(--gold),rgba(228,138,174,0)) 20px calc(100% - 4px)/150px 2px no-repeat,var(--sb)}' +
    '#gtRoot .bk-bar{background:linear-gradient(90deg,var(--gold),rgba(228,138,174,0)) left bottom/280px 2px no-repeat}' +
    '#gtRoot .bk-slot.sl-a{--sb:#FFF7FA;--sl:#F8DCE7}#gtRoot .bk-slot.sl-b{--sb:#FDEBF2;--sl:#F2C6D7}#gtRoot .bk-slot.sl-c{--sb:#FADDE8;--sl:#EAB0C6}' +
    '#gtRoot .bk-hbtn.pri:hover,#gtRoot .bk-b.ck:hover{background:#6E1F41}' +
    '#gtRoot .bk-todaychip,#gtRoot .bk-search,#gtRoot .bk-tbtn{border-color:#F0C9D8}#gtRoot .bk-sgo:hover{background:#FDEBF2}' +
    '#gtRoot .bk-tag.on{background:#FDEBF2;color:var(--navy)}' +
    '.store-btn.active.gt-on{background:#8E2C55;border-color:#8E2C55;color:#fff}');
  var st = document.createElement('style'); st.id = 'gtTheme'; st.textContent = out.join('\n'); document.head.appendChild(st);
}

function list(){
  return Object.keys((day && day.list) || {}).map(function(k){ return Object.assign({ id: k }, day.list[k]) })
    .filter(function(b){ return !b.cancelledAt }).sort(function(a, b){ return String(a.at).localeCompare(String(b.at)) });
}
function seatsOf(b){ return +b.seats || +b.people || 0 }
function pplText(b){
  var a = +b.adults || 0, k = +b.kids || 0, parts = [];
  if (a) parts.push('大人 ' + a); if (k) parts.push('小孩 ' + k);
  return (+b.people || 1) + ' 位' + (parts.length ? '（' + parts.join('・') + '）' : '');
}

function may(k){ return typeof can === 'function' ? can(k) : true }
function wayName(k){ return window.bkGt ? window.bkGt.way(k) : k }
/* 轉成旗艦預約的格式，卡片直接用旗艦那一套畫（booking.js bkCard），兩店一模一樣（2026-12-23 大熊） */
function toBk(b){
  var ck = b.checkout, online = b.by === '線上預約', two = b.slot2 != null, txt = String(b.deposit || ''), dep = null;
  if (b.dep && b.dep.status === 'paid') dep = b.dep;
  else if (txt && !/不用|免|現場/.test(txt)) dep = /堂|儲值|扣點/.test(txt) ? { method: 'points', name: txt } : { method: txt, name: txt, status: 'wait', amount: window.bkGt ? window.bkGt.amt : 0 };
  var c = String(b.course || '');
  return { id: b.id, gt: 1, date: date.replace(/-/g, '/'), slot: SLOTS[b.slot].replace('–', '-'), people: +b.people || 1,
    adults: b.adults || b.kids ? +b.adults || 0 : null, kids: b.adults || b.kids ? +b.kids || 0 : null,
    customer: { name: b.name || '', phone: b.phone || '', childName: b.childName || '', note: b.note || '' },
    items: b.items && b.items.length ? b.items : c.split('、').map(function(t){ var n = t.replace(/[（(×＋].*$/, '').trim(); return n ? { name: n, spec: (t.match(/[（(]([^）)]*)[）)]/) || [])[1] || '' } : null }).filter(Boolean),
    itemsText: c && !/×\s*\d/.test(c) ? c + ' ×' + (+b.people || 1) : c,
    source: online ? 'web' : 'manual', createdBy: online ? '' : b.by || '', attend: b.attend || null, mark: b.mark || null,
    refImages: b.refImages || null,
    line: b.userId ? { userId: b.userId } : null, deposit: dep, checkout: ck || null,
    gtTags: (online ? '<span class="bk-tag ai">線上預約</span>' : '') +
      (two ? '<span class="bk-tag t">連堂 ' + SLOTS[b.slot].slice(0, 5) + '–' + SLOTS[b.slot2].slice(-5) + '</span>' : '') +
      (+b.seats > +b.people ? '<span class="bk-tag">佔 ' + (+b.seats) + ' 位</span>' : ''),
    doneHtml: ck ? doneHtml(b, ck) : '' };
}
/* 這筆從國圖庫存扣了什麼（inventory.js 的耗用紀錄） */
function gtUsed(id){
  var a = (typeof S !== 'undefined' && S && S.inventory && S.inventory.guotu && S.inventory.guotu.autoUsed) || {}, out = [];
  Object.keys(a).forEach(function(d){ (a[d] || []).forEach(function(r){ if (r && r.bookingId === id) out.push(r) }) });
  return out;
}
function gtUsedTxt(id){
  var its = gtUsed(id).length ? S.inventory.guotu.items || [] : [];
  return gtUsed(id).map(function(r){ var w = r.swap && r.swap.who ? r.swap.who + ' 換 ' : '', k = invUsedId(r), m = its.filter(function(x){ return String(x.id) === k })[0];
    return w + (m ? m.name : r.name || '#' + r.itemId) + ' ×' + r.qty + (k ? '' : '（待對照）') }).join('、');
}
var keepExt = {};   /* 修正核銷：作廢前記下「另外用到的材料」，重開核銷時帶回來 */
function doneHtml(b, ck){
  var row = function(t, v, cls){ return '<div class="bk-dline' + (cls || '') + '"><span>' + t + '</span><b>' + v + '</b></div>' }, n = function(v){ return (+v || 0).toLocaleString() };
  var other = ck.payerPhone && ck.payerPhone !== String(b.phone || '').replace(/\D/g, '').replace(/^886/, '0') ? '（' + esc(ck.payerName || ck.payerPhone) + ' 代扣）' : '';
  var h = '<div class="bk-done"><div class="bk-dhead">已核銷<span class="bk-cap">' + esc(ck.by) + ' 核銷</span></div>';
  if (+ck.amt) h += row('課程', '$' + n(ck.amt));
  if (+ck.depositAmt) h += row('已收訂金・' + esc(wayName(ck.depositWay)), '−$' + n(ck.depositAmt));
  if (+ck.useSessions) h += row('扣堂' + other, n(ck.useSessions) + ' 堂', ' tot');
  else if (+ck.usePoints) h += row('扣點' + other, n(ck.usePoints) + ' 點', ' tot');
  else h += row('當日應收' + (+ck.due ? '・' + esc(wayName(ck.way)) : ''), '$' + n(ck.due), ' tot');
  var mt = typeof getIncludedMaterialsText === 'function' ? gtUsedTxt(b.id) : '';
  if (mt) h += row('扣國圖庫存', esc(mt));
  return h + (+ck.bonus ? row('送紅利', '＋' + ck.bonus + ' 點') : '') + '</div>';
}
function card(b){ return window.bkGt ? window.bkGt.card(b) : '' }

function draw(){
  var el = $('gtRoot'); if (!el || store !== 'guotu') return;
  theme();
  var d = new Date(date + 'T00:00:00'), wd = d.getDay(), today = date === ymd(new Date());
  var h = '<div class="bk-bar">' +
    '<button class="bk-nav" onclick="gtShift(-1)" aria-label="前一天">‹</button>' +
    '<button type="button" class="bk-date" onclick="gtPick()" title="選日期" style="position:relative"><b>' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日</b><span class="bk-wd">週' + '日一二三四五六'[wd] + '</span>' +
      '<input type="date" id="gtDateIn" value="' + date + '" onchange="gtDate(this.value)" tabindex="-1" aria-hidden="true" style="position:absolute;left:0;bottom:0;width:1px;height:1px;opacity:0;border:0;padding:0"></button>' +
    '<button type="button" class="bk-todaychip' + (today ? ' on' : '') + '" onclick="gtDate(\'' + ymd(new Date()) + '\')">' + (today ? '今天' : '回今天') + '</button>' +
    '<button class="bk-nav" onclick="gtShift(1)" aria-label="後一天">›</button>' +
    '<button class="bk-nav bk-rl" onclick="gtReload()" aria-label="重新讀取" title="重新讀取">↻</button>' +
    '<span class="bk-barsp"></span><div class="bk-topacts">' +
      '<div class="bk-search"><span class="bk-sgo" aria-hidden="true">⌕</span>' +
        '<input type="search" id="gtQ" placeholder="找客人（姓名或電話）" aria-label="找客人" autocomplete="off" value="' + esc(q) + '" oninput="gtFind(this.value)"></div>' +
      '<button type="button" class="bk-hbtn pri" onclick="gtManual()">＋ 手動登記</button></div></div>';
  if (err) h += '<div class="bk-empty">讀不到國圖預約：' + esc(err) + ' <button class="bk-b" onclick="gtReload()">再試一次</button></div>';
  else if (!day) h += '<div class="bk-empty">載入中…</div>';
  else {
    if (date >= '2027-02-04' && date <= '2027-02-10') h += '<div class="bk-over">過年休假（2/4 到 2/10），客人約不到這天。</div>';
    else if (wd === 0 || wd === 1) h += '<div class="bk-over">國圖店週二到週六上課，這天原則上公休。</div>';
    var all = list(), bks = {}, set = function(x){ return day.teachers && day.teachers[x] != null };
    var tcard = function(x, nm){ return '<div class="bk-tcard"><b><button class="bk-tbtn" onclick="gtTeachers(\'' + x + '\',-1)" aria-label="' + nm + '減一位">−</button>' +
      '<span class="bk-tnum">' + teachers(x) + '</span><button class="bk-tbtn" onclick="gtTeachers(\'' + x + '\',1)" aria-label="' + nm + '加一位">＋</button></b>' +
      '<span>' + nm + '・' + (set(x) ? '已指定' : '還沒排') + '</span></div>' };
    all.forEach(function(b){ bks[b.id] = toBk(b) });
    if (window.bkGt) window.bkGt.set(all.map(function(b){ return bks[b.id] }));
    var kids = all.reduce(function(a, b){ return a + (+b.kids || 0) }, 0);
    h += '<div class="bk-stat">' + tcard('am', '上午老師') + tcard('pm', '下午老師') +
      '<div><b>' + all.length + '</b><span>預約組數</span></div>' +
      '<div><b>' + all.reduce(function(a, b){ return a + (+b.people || 0) }, 0) + '</b><span>總人數' + (kids ? '・含小孩 ' + kids : '') + '</span></div></div>';
    var over = SLOTS.map(function(t, i){ return capOf(i) && used(i) > capOf(i) ? t + '（上限' + capOf(i) + '）' : '' }).filter(Boolean);
    if (over.length) h += '<div class="bk-over">⚠️ ' + over.join('、') + ' 超過上限，請確認人手。</div>';
    if (date > ymd(new Date()) && !(date >= '2027-02-04' && date <= '2027-02-10')) {
      var isSet = set('am') || set('pm') || !!day.cap, isOpen = [0, 1, 2].some(function(i){ return capOf(i) > 0 });
      h += '<div class="bk-over" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:180px">' +
        (isSet ? (isOpen ? '這天有開課，客人線上約得到。' : '這天沒開課，客人線上約不到。') :
          '這天還沒設定有沒有開課，' + (strict ? '客人線上約不到。' : '目前客人線上約得到。')) + '</span>' +
        (isSet ? '' : '<button class="bk-b" onclick="gtSetDay(1)">有開課</button>') + (isSet && !isOpen ? '<button class="bk-b" onclick="gtSetDay(1)">改成有開課</button>' : '') +
        (isSet && !isOpen ? '' : '<button class="bk-b" onclick="gtSetDay(0)">沒開課</button>') +
        (isSet && isOpen ? '<button class="bk-b" onclick="gtRepeat()">之後 4 個週' + '日一二三四五六'[wd] + '也這樣排</button>' : '') + '</div>';
    }
    var hit = function(b){ return !q || (String(b.name) + ' ' + String(b.phone || '') + ' ' + String(b.childName || '')).toLowerCase().indexOf(q.toLowerCase()) >= 0 };
    SLOTS.forEach(function(t, i){
      var rows = all.filter(function(b){ return (b.slot === i || b.slot2 === i) && hit(b) }), n = used(i), cap = capOf(i);
      var manual = day.cap && day.cap['s' + i] != null, open = !shut[date + i], over1 = cap && n > cap;
      var a = rows.reduce(function(s, b){ return s + (+b.adults || 0) }, 0), k = rows.reduce(function(s, b){ return s + (+b.kids || 0) }, 0);
      h += '<div class="bk-slot c' + (i % 2) + ' sl-' + 'abc'[i] + '"><div class="bk-sh" onclick="gtToggle(' + i + ',event)" style="cursor:pointer;user-select:none">' +
        '<span style="display:inline-block;width:16px">' + (open ? '▼' : '▶') + '</span><b class="bk-slt">' + t.replace('–', '-') + '</b>' +
        '<span' + (over1 ? ' class="bk-shfull"' : '') + '>' + n + ' / ' + cap + ' 位' + (manual ? '🔒' : '') + (a || k ? '（大人 ' + a + (k ? '・小孩 ' + k : '') + '）' : '') + (over1 ? '・超載' : cap ? '' : '・線上沒開') + '</span>' +
        '<span class="bk-sbtns"><span class="bk-capbtn" onclick="gtCap(' + i + ')">' + (manual ? '改上限' : '設上限') + '</span></span></div>' +
        (open ? (rows.length ? rows.map(function(b){ return card(bks[b.id]) }).join('') : '<div class="bk-cap" style="padding:4px 2px">' + (q ? '這個時段沒有符合的客人' : '還沒有人約・名額' + (manual ? '已手動設定' : '自動：老師 ' + teachers(HALF[i]) + ' 位 × 5')) + '</div>') : '') + '</div>';
    });
  }
  var keep = document.activeElement && document.activeElement.id === 'gtQ';
  el.innerHTML = h;
  bind(el);
  if (keep) { var qi = $('gtQ'); qi.focus(); qi.setSelectionRange(q.length, q.length) }
}

/* 作品、標記、寄送、賣方案、看點數用旗艦的；下面這些寫國圖自己的資料 */
function bind(el){
  if (window.bkGt) window.bkGt.bind(el);
  var on = function(k, fn){ el.querySelectorAll('[data-' + k + ']').forEach(function(x){ x.onclick = function(){ fn(x.dataset[k], x) } }) };
  on('at', function(id, x){ var b = day.list[id]; call({ op: 'attend', id: id, v: b && b.attend === x.dataset.v ? null : x.dataset.v }) });
  on('ed', function(id){ gtManual(id) });
  on('rp', function(id){ gtManual(null, id) });
  on('dp', deposit);
  on('ck', function(id){ if (day.list[id] && day.list[id].checkout) redo(id); else gtCk(id) });
  on('vd', gtVoid);
  on('cx', gtCancel);
}
window.gtRedraw = function(){ if (store === 'guotu' && day) draw() };
window.gtMark = async function(id, m){
  var j = await staffApi('/staff/guotu', { op: 'mark', date: date, id: id, k: m ? m.k : '', why: m ? m.why : '' });
  if (!j || !j.ok) throw new Error((j && j.error) || '伺服器沒有回應');
  day = j.day;
};

/* 沒填過：切換後＝0 位、線上不開放；切換前照舊當 1 位。由伺服器回的 strict 決定（跟 gtLeft 同一條） */
var strict = false;
function teachers(half){ var v = day && day.teachers ? day.teachers[half] : null; return v == null ? (strict ? 0 : 1) : +v }
var HALF = ['am', 'pm', 'pm'];
function capOf(i){ var v = day.cap ? day.cap['s' + i] : null; return v == null ? teachers(HALF[i]) * 5 : +v }
/* 跟伺服器 gtLeft 同一套算法：線上預約有「佔位」（地毯一組佔 3 位）就照佔位算 */
function used(i, skip){ return list().reduce(function(a, b){ return a + (b.id !== skip && (b.slot === i || b.slot2 === i) ? seatsOf(b) : 0) }, 0) }

window.gtTeachers = async function(half, d){
  if (busy || !day) return;
  var n = Math.max(0, Math.min(10, teachers(half) + d));
  if (n === teachers(half)) return;
  busy = true; try { await call({ op: 'teachers', half: half, n: n }) } finally { busy = false }
};
/* 有開課＝上午下午各 1 位老師（再用 ＋／− 調）；沒開課＝都 0 位。手動名額上限一起清掉，不然會蓋過去 */
window.gtSetDay = async function(n){
  if (busy || !day) return;
  if (!n && list().length && !confirm('這天已經有 ' + list().length + ' 組預約，設成沒開課後新客人約不進來，原本的預約不會取消，要另外聯絡。\n確定嗎？')) return;
  busy = true; var d = date;
  try {
    for (var i = 0; i < 3; i++) if (day.cap && day.cap['s' + i] != null && !await call({ op: 'cap', slot: i, cap: null }, d)) return;
    if (await call({ op: 'teachers', half: 'am', n: n }, d)) await call({ op: 'teachers', half: 'pm', n: n }, d);
  } finally { busy = false }
};
/* 每週固定開課的，不用一天一天按。已經排過的那天不動 */
window.gtRepeat = async function(){
  if (busy || !day) return;
  var am = teachers('am'), pm = teachers('pm'), days = [1, 2, 3, 4].map(function(w){ var d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + w * 7); return ymd(d) });
  if (!am && !pm) return alert('請先把老師人數排好，再複製到之後幾週。');
  if (!confirm(days.map(function(d){ return +d.slice(5, 7) + '/' + +d.slice(8) }).join('、') + '\n上午老師 ' + am + ' 位、下午老師 ' + pm + ' 位\n\n要一起開放嗎？已經排過的日子不會動。')) return;
  busy = true; var ok = [], skip = [], bad = [], md = function(d){ return +d.slice(5, 7) + '/' + +d.slice(8) };
  for (var i = 0; i < days.length; i++) try {
    var g = await staffApi('/staff/guotu', { op: 'get', date: days[i] }); if (!g || !g.ok) throw 0;
    if (g.day.teachers || g.day.cap) { skip.push(md(days[i])); continue }
    var a = await staffApi('/staff/guotu', { op: 'teachers', date: days[i], half: 'am', n: am }), b = a && a.ok && await staffApi('/staff/guotu', { op: 'teachers', date: days[i], half: 'pm', n: pm });
    if (!b || !b.ok) throw 0; ok.push(md(days[i]));
  } catch (e) { bad.push(md(days[i])) }
  busy = false;
  alert((ok.length ? '已開放：' + ok.join('、') : '') + (skip.length ? '\n本來就排過、沒有動：' + skip.join('、') : '') + (bad.length ? '\n⚠️ 沒存成功，請到那天自己按：' + bad.join('、') : ''));
};
window.gtReload = load;
window.gtDate = function(v){ if (v && v !== date) { date = v; load() } };
window.gtShift = function(n){ var d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + n); date = ymd(d); load() };
window.gtPick = function(){ var i = $('gtDateIn'); if (!i) return; try { i.showPicker() } catch (e) { i.focus(); i.click() } };
window.gtFind = function(v){ q = v.trim(); draw() };
window.gtToggle = function(i, e){ if (e.target.closest('.bk-sbtns')) return; shut[date + i] = !shut[date + i]; draw() };
window.gtCap = function(i){
  var manual = day.cap && day.cap['s' + i] != null;
  var v = prompt(SLOTS[i] + ' 的名額上限（目前 ' + capOf(i) + ' 位）\n留空＝改回自動（老師人數 × 5）', manual ? capOf(i) : '');
  if (v === null) return;
  v = v.trim();
  if (v !== '' && !/^\d+$/.test(v)) return alert('請填數字');
  call({ op: 'cap', slot: i, cap: v === '' ? null : Number(v) });
};
window.gtCancel = function(id){ var b = day && day.list && day.list[id]; if (b && confirm('確定取消 ' + b.name + ' 的預約？\n名額會立刻釋出。' + (b.dep ? '\n\n這筆已收訂金 $' + (+b.dep.amount).toLocaleString() + '，要不要退請另外處理。' : ''))) call({ op: 'cancel', id: id }) };

/* ══ 手動登記／修改（版面跟旗艦的「手動登記預約」一樣，欄位只留國圖用得到的）══ */
function sheet(html){
  var m = $('gtMask');
  if (!m) {
    m = document.createElement('div'); m.id = 'gtMask'; m.className = 'bk-mask';
    m.innerHTML = '<div class="bk-sheet" id="gtSheet"></div>'; document.body.appendChild(m);
    var down = false;   /* 按下跟放開都在遮罩上才算點外面，拖曳選字不會誤關 */
    m.onmousedown = function(e){ down = e.target === m };
    m.onclick = function(e){ if (e.target === m && down) close(); down = false };
  }
  $('gtSheet').innerHTML = html; m.classList.add('on');
}
function close(){ var m = $('gtMask'); if (m) m.classList.remove('on') }
window.gtManual = function(id, repeatId){
  var eb = id && day && day.list && day.list[id] ? Object.assign({ id: id }, day.list[id]) : null;
  /* 約下次：帶同一位客人的資料開新的一筆，日期先抓下週同一天 */
  var rp = !eb && repeatId && day && day.list && day.list[repeatId], src = eb || rp, day0 = date;
  if (rp) { var nx = new Date(date + 'T12:00:00'); nx.setDate(nx.getDate() + 7); day0 = ymd(nx) }
  var picked = src ? [src.slot].concat(src.slot2 != null ? [src.slot2] : []) : [];
  var adults = src ? (src.adults != null || src.kids != null ? +src.adults || 0 : +src.people || 1) : 1, kids = src ? +src.kids || 0 : 0;
  sheet('<h3>' + (eb ? '修改預約' : rp ? '約下次' : '手動登記預約') + '</h3><div class="bk-sh2">' + (eb ? '改完會直接覆蓋・國圖店' : '代客人預約、現場加開・國圖店') + '</div>' +
    '<div class="bk-f2"><div class="bk-f"><label>姓名 *</label><input id="gm-name" autocomplete="off" value="' + esc(src ? src.name : '') + '"></div>' +
      '<div class="bk-f"><label>電話</label><input id="gm-phone" inputmode="tel" value="' + esc(src ? src.phone : '') + '"></div></div>' +
    '<div class="bk-f2"><div class="bk-f"><label>大人 *</label><input id="gm-adult" inputmode="numeric" value="' + adults + '"></div>' +
      '<div class="bk-f"><label>小孩</label><input id="gm-kid" inputmode="numeric" value="' + kids + '"></div></div>' +
    '<div class="bk-f" id="gm-childBox" style="display:' + (kids ? '' : 'none') + '"><label>小朋友姓名（選填）</label><input id="gm-child" placeholder="方便老師點名、稱呼小朋友" value="' + esc(src ? src.childName : '') + '"></div>' +
    '<div class="bk-f2"><div class="bk-f"><label>日期</label><input type="date" id="gm-date" value="' + day0 + '"></div>' +
      '<div class="bk-f"><label>時段（可複選，連堂就選兩個相鄰的）</label><div class="bk-ways" id="gm-slots"></div><div class="bk-left" id="gm-left"></div></div></div>' +
    '<div class="bk-f"><label>課程</label><div id="gm-items"><div class="bk-left">載入課程中…</div></div>' +
      '<button type="button" class="bk-mini" id="gm-add">＋ 再加一門課</button><div class="bk-left" id="gm-sum"></div></div>' +
    '<div class="bk-f"><label>金額</label><input id="gm-amt" inputmode="numeric" value="' + (src && +src.total ? +src.total : '') + '"><div class="bk-left">選課程後自動帶入，不選也能直接手打</div></div>' +
    '<div class="bk-f"><label>備註</label><textarea id="gm-note" rows="2" placeholder="例：想畫自己的貓">' + esc(eb ? eb.note : '') + '</textarea></div>' +
    '<div class="bk-act"><button class="bk-cancel" onclick="gtClose()">取消</button><button class="bk-save" id="gm-ok">' + (eb ? '儲存修改' : '登記') + '</button></div>');

  var it = null;   /* 課程欄位：跟旗艦手動登記同一套（booking.js bkItemsUI） */
  function people(){ return (+$('gm-adult').value || 0) + (+$('gm-kid').value || 0) }
  function drawSlots(){
    $('gm-slots').innerHTML = SLOTS.map(function(t, i){ return '<div class="bk-way' + (picked.indexOf(i) >= 0 ? ' on' : '') + '" data-i="' + i + '">' + t + '</div>' }).join('');
    $('gm-slots').querySelectorAll('[data-i]').forEach(function(x){ x.onclick = function(){
      var i = +x.dataset.i, at = picked.indexOf(i);
      if (at >= 0) picked.splice(at, 1);
      else if (picked.length === 1 && Math.abs(picked[0] - i) === 1) picked.push(i);
      else picked = [i];   /* 國圖最多連兩堂，而且要相鄰 */
      picked.sort(); drawSlots();
    } });
    var sameDay = $('gm-date').value === date && day;
    $('gm-left').textContent = picked.length && sameDay ? picked.map(function(i){ var l = capOf(i) - used(i, eb && eb.id); return SLOTS[i].slice(0, 5) + (l < 0 ? ' 已超過 ' + -l : ' 剩 ' + l) + ' 位' }).join('　') : '';
  }
  function fillCourses(){
    return window.bkGt.items({ store: 'guotu', tmpl: src && src.items ? { items: src.items } : null, text: src ? src.course || '' : '',
      keepAmt: !!(eb && +eb.total), total: eb ? +eb.total || 0 : 0, fit: true, repeat: !(eb && +eb.total),
      box: 'gm-items', sum: 'gm-sum', add: 'gm-add', people: people,
      phone: function(){ return ($('gm-phone') || {}).value || '' }, date: function(){ return ($('gm-date') || {}).value || '' },
      onSum: function(t){ if ($('gm-amt') && it && (t || it.dirty())) $('gm-amt').value = t || '' }
    }).then(function(x){ if (!document.body.contains(box0)) return; it = x; x.draw() })
      .catch(function(e){ if (document.body.contains(box0)) box0.innerHTML = '<div class="bk-err">讀不到課程：' + esc(e.message) + '</div>' });
  }
  var box0 = $('gm-items');
  fillCourses(); drawSlots();
  $('gm-date').onchange = drawSlots;
  $('gm-kid').oninput = function(){ $('gm-childBox').style.display = +this.value > 0 ? '' : 'none'; if (it) it.draw() };
  $('gm-adult').oninput = function(){ if (it) it.draw() };
  $('gm-phone').onchange = function(){ if (it) it.reprice() };
  $('gm-ok').onclick = async function(){
    if (busy) return;
    if (!it) return alert('課程還在載入，請等一下再按。');
    var a = +$('gm-adult').value || 0, k = +$('gm-kid').value || 0, n = a + k, to = $('gm-date').value;
    /* 沒動過課程就原樣留著，舊資料不會被改寫 */
    var same = eb && !it.dirty(), course = same ? eb.course || '' : it.text(), items = same ? eb.items || null : it.out();
    var x = { name: $('gm-name').value.trim(), phone: $('gm-phone').value.trim(), people: n, adults: a, kids: k,
      childName: k ? $('gm-child').value.trim() : '', course: course, items: items, note: $('gm-note').value.trim(), total: +$('gm-amt').value || 0,
      slot2: picked.length > 1 ? picked[1] : null };
    if (!x.name || !(n >= 1)) return alert('請填姓名和人數');
    if (!picked.length) return alert('請選時段');
    if (!to) return alert('請選日期');
    if (to === date) {
      var full = picked.filter(function(i){ return used(i, eb && eb.id) + Math.max(n, eb ? +eb.seats || 0 : 0) > capOf(i) });
      if (full.length && !confirm(full.map(function(i){ return SLOTS[i] }).join('、') + ' 名額不夠（上限 ' + capOf(full[0]) + ' 位）。仍要' + (eb ? '儲存' : '加入') + '嗎？')) return;
    }
    busy = true; this.disabled = true; this.textContent = '處理中…';
    try {
      var ok;
      if (eb) ok = await call({ op: 'edit', id: eb.id, to: to, slot: picked[0], booking: x });
      else { ok = await call({ op: 'add', slot: picked[0], booking: x }, to); if (ok && to !== date) { date = to; load() } }
      if (ok) { if (eb && to !== date) { date = to; load() } close() }
    } finally { busy = false; var b = $('gm-ok'); if (b) { b.disabled = false; b.textContent = eb ? '儲存修改' : '登記' } }
  };
};
window.gtClose = close;
/* ══ 收訂金（跟旗艦同一個畫面；只記在這筆預約上，不進旗艦的帳）══ */
function deposit(id){
  var b = day && day.list && day.list[id]; if (!b || b.checkout) return;
  var on = date, st = window.bkGt.dep(toBk(Object.assign({ id: id }, b))), paid = st.s === 'paid', way = st.way && st.way !== 'points' ? st.way : 'linepay';
  sheet('<h3>' + (paid ? '訂金紀錄' : '登記訂金') + '</h3><div class="bk-sh2">' + esc(on) + '　' + SLOTS[b.slot] + '　' + esc(b.name) + '</div>' +
    (paid ? '<div class="bk-warn">這筆已經登記過了。改完會覆蓋原本的紀錄。</div>'
      : '<div class="bk-info">' + (st.s === 'wait' ? '客人在預約時選的是 <b>' + esc(b.deposit) + '</b>，' : '') + '請先確認錢真的收到了再按確認。核銷時會自動扣抵。</div>') +
    '<div class="bk-f"><label>訂金金額</label><input id="gd-amt" inputmode="numeric" value="' + (st.amt || window.bkGt.amt) + '"></div>' +
    '<div class="bk-f"><label>實際收款方式</label><div class="bk-ways" id="gd-ways"></div></div>' +
    '<div class="bk-f" id="gd-l5w"><label>末五碼</label><input id="gd-l5" inputmode="numeric" maxlength="5" placeholder="例如 12345" value="' + esc(st.last5 || '') + '"><div class="bk-left">方便之後對帳用，沒有的話可以先空著。</div></div>' +
    '<div class="bk-f"><label>收款日期</label><input id="gd-day" type="date" value="' + (st.date ? st.date.replace(/\//g, '-') : ymd(new Date())) + '"><div class="bk-left">客人哪天付的就填哪天。</div></div>' +
    '<div class="bk-act">' + (paid ? '<button class="bk-cancel" id="gd-off">取消收款</button>' : '') + '<button class="bk-cancel" onclick="gtClose()">關閉</button><button class="bk-save" id="gd-ok">' + (paid ? '確認修改' : '確認已收') + '</button></div>');
  function ways(){
    drawWays('gd-ways', window.bkGt.ways.filter(function(p){ return !p.member }), way, function(k){ way = k; ways() });
    $('gd-l5w').style.display = way === 'linepay' || way === 'transfer' ? '' : 'none';
  }
  ways();
  async function save(btn, body){
    if (busy) return; busy = true; btn.disabled = true; var t = btn.textContent; btn.textContent = '處理中…';
    var ok = false; try { ok = await call(Object.assign({ op: 'deposit', id: id }, body), on) } finally { busy = false }
    if (ok) close(); else { btn.disabled = false; btn.textContent = t }
  }
  if (paid) $('gd-off').onclick = function(){ if (confirm('要把這筆訂金改回「待收」嗎？')) save(this, { off: true }) };
  $('gd-ok').onclick = function(){
    var a = Math.round(+$('gd-amt').value || 0), d = $('gd-day').value;
    if (!(a > 0)) return alert('訂金金額要大於 0');
    if (!d) return alert('請填收款日期');
    if (d > ymd(new Date()) && !confirm('收款日期比今天還晚，確定嗎？')) return;
    save(this, { amt: a, way: way, day: d.replace(/-/g, '/'), last5: way === 'linepay' || way === 'transfer' ? $('gd-l5').value.trim() : '' });
  };
}
function drawWays(el, list, cur, pick){
  $(el).innerHTML = list.map(function(p){ return '<div class="bk-way' + (cur === p.k ? ' on' : '') + '" data-w="' + p.k + '">' + p.n + '</div>' }).join('');
  $(el).querySelectorAll('[data-w]').forEach(function(x){ x.onclick = function(){ pick(x.dataset.w) } });
}
/* ══ 核銷（扣點、扣堂，或當面收錢；已收訂金自動扣抵）══ */
window.gtCk = async function(id){
  var b = day && day.list && day.list[id]; if (!b || b.checkout) return;
  var who = null, state = '', no = 0, on = date, amt0 = +b.total || 0, dep = b.dep && b.dep.status === 'paid' ? +b.dep.amount || 0 : 0;
  var way = /堂/.test(b.deposit || '') ? 'sessions' : 'points', touched = way === 'sessions';
  sheet('<h3>核銷</h3><div class="bk-sh2">' + esc(on) + '　' + SLOTS[b.slot] + '　' + esc(b.name) + '　' + pplText(b) + '</div>' +
    '<div class="bk-f"><label>課程項目</label><div id="gk-items"><div class="bk-info">' + esc(b.course || '（沒寫課程）') + '</div></div>' +
      '<button type="button" class="bk-mini" id="gk-add">＋ 再加一門課</button><div class="bk-left" id="gk-sum"></div></div>' +
    '<div class="bk-f"><label>會扣國圖的材料</label><div id="gk-pick"></div><div id="gk-sw"></div><div class="bk-left" id="gk-mats"></div><div id="gk-ext"></div>' +
      '<button type="button" class="bk-mini" id="gk-exadd">＋ 另外用到的材料</button></div>' +
    '<div class="bk-f"><label>付款方式</label><div class="bk-ways" id="gk-ways"></div></div>' +
    '<div class="bk-f"><label id="gk-phl"></label><input id="gk-ph" inputmode="tel" value="' + esc(b.phone || '') + '"><div class="bk-left" id="gk-who"></div></div>' +
    '<div class="bk-f" id="gk-amtw"><label>課程金額（1 點＝1 元）</label><input id="gk-amt" inputmode="numeric" value="' + (amt0 || '') + '"></div>' +
    '<div class="bk-f" id="gk-sesw"><label>扣幾堂</label><input id="gk-ses" inputmode="decimal" value="' + (+b.people || 1) * (b.slot2 != null ? 2 : 1) + '"></div>' +
    '<div class="bk-calc" id="gk-calc"></div>' +
    '<div class="bk-act"><button class="bk-cancel" onclick="gtClose()">取消</button><button class="bk-save" id="gk-ok" disabled>確認核銷</button></div>');
  var amtOf = function(){ var v = $('gk-amt').value.trim(); return /^\d+$/.test(v) ? +v : 0 };
  var sesOf = function(){ var v = +$('gk-ses').value; return v > 0 && v <= 50 && Number.isInteger(v * 2) ? v : 0 };
  function calc(){
    var n = amtOf(), ses = way === 'sessions', mem = ses || way === 'points', use = Math.min(dep, n), due = n - use, s = sesOf(), h = '', bad = '';
    $('gk-amtw').style.display = ses ? 'none' : ''; $('gk-sesw').style.display = ses ? '' : 'none';
    $('gk-phl').textContent = mem ? '扣誰的' + (ses ? '堂數' : '點數') + '（電話）' : '會員電話（送紅利用，不是會員可以留空）';
    if (ses) {
      if (who && s) h = '目前 ' + who.sessions + ' 堂 − ' + s + ' 堂 ＝ <b>剩 ' + (who.sessions - s) + ' 堂</b>';
      if (who && !s) bad = '請填要扣幾堂'; else if (who && s > who.sessions) bad = '堂數不夠，不能扣。';
      if (dep) h += '<br>這筆已收訂金 $' + dep.toLocaleString() + '，扣堂數不會用到，請記得退還或另外處理。';
    } else if (!n) h = who || !mem ? '請填課程金額' : '';
    else {
      if (dep) h = '課程 $' + n.toLocaleString() + ' − 已收訂金 $' + use.toLocaleString() + ' ＝ $' + due.toLocaleString() + (dep > n ? '（訂金多 $' + (dep - n).toLocaleString() + '，請記得退）' : '') + '<br>';
      if (way === 'points') { h = who ? h + '目前 ' + who.points.toLocaleString() + ' 點 − ' + due.toLocaleString() + ' 點 ＝ <b>剩 ' + (who.points - due).toLocaleString() + ' 點</b>' : '';
        if (who && due > who.points && due) bad = '點數不夠，不能扣。請先儲值，換一支電話代扣，或改別的付款方式。' }
      else h += '這次要收 <b>$' + due.toLocaleString() + '</b>（' + esc(wayName(way)) + '）';
      if (who && !bad && n >= 500) h += '<br>送紅利 <b>＋' + Math.floor(n / 500) + ' 點</b>';
    }
    $('gk-calc').innerHTML = h + (bad ? '<div class="bk-err">' + bad + '</div>' : '');
    $('gk-ok').disabled = busy || !!bad || state === 'wait' || (mem && !who) || (ses ? !s : !n);
  }
  function ways(){ drawWays('gk-ways', window.bkGt.ways, way, function(k){ way = k; touched = true; ways(); find() }); }
  async function find(){
    var mine = ++no, ph = $('gk-ph').value.replace(/\D/g, ''), mem = way === 'points' || way === 'sessions'; who = null; state = '';
    if (ph.length < 9) { $('gk-who').textContent = mem && !ph ? '請填會員電話' : ''; return calc() }
    state = 'wait'; calc(); $('gk-who').textContent = '查詢中…';
    var m = null, bad = false;
    try { m = await window.bkHomeMember(ph) } catch (e) { bad = true }
    if (mine !== no || !$('gk-who')) return;
    who = m; state = '';
    /* 一打開就幫忙選好：有點數扣點數，只有堂數扣堂數，不是會員改收現金 */
    if (!touched && !bad) { touched = true; if (!m) way = 'cash'; else if (m.points <= 0) way = m.sessions > 0 ? 'sessions' : 'cash'; ways(); mem = way === 'points' || way === 'sessions' }
    $('gk-who').innerHTML = bad ? '讀不到會員資料，請再試一次' : m ? '<b>' + esc(m.name || '（未填姓名）') + '</b>　目前 ' + m.points.toLocaleString() + ' 點・' + m.sessions + ' 堂' : mem ? '找不到這位會員，沒有點數可以扣' : '不是會員，不送紅利';
    calc();
  }
  /* 客人當場換尺寸、加大、加購：跟旗艦同一套，改了金額跟著算 */
  var it = null, itBad = false, box0 = $('gk-items'), ext = (keepExt[id] || []).slice(), picks = {}, its = b.items || [];
  var gtItem = function(k){ return getInvStoreByName('guotu').items.filter(function(x){ return String(x.id) === String(k) })[0] };
  var extOk = function(){ return ext.filter(function(x){ return gtItem(x.materialId) && +x.qty > 0 }).map(function(x){ return { materialId: String(x.materialId), qty: +x.qty, name: gtItem(x.materialId).name, swap: x.swap } }) };
  /* 另外拿了畫布＝課程內附的那張沒用到，換幾張抵幾張（跟旗艦同一條規則） */
  var skips = function(){ return invSwapSkips(extOk(), gtItem) }, rows = [], loose = '', swOff = [], swTouch = false;
  var isLoose = function(x){ return !x.swap || !rows.some(function(r){ return r.key === x.swap.key }) };
  function mats(){
    if (!$('gk-mats')) return;
    var g = invRecipeGroups(its), p, h;
    g.forEach(function(x){ if (picks[x.key] == null) picks[x.key] = String(x.opts[0].id) });
    $('gk-pick').innerHTML = g.map(function(x){ return '<div class="bk-left">' + esc(x.course) + '・' + esc(x.grp) + '</div><div class="bk-ways">' + x.opts.map(function(o){
      return '<div class="bk-way' + (picks[x.key] === String(o.id) ? ' on' : '') + '" data-mg="' + esc(x.key) + '" data-mo="' + esc(o.id) + '">' + esc(o.name) + '</div>' }).join('') + '</div>' }).join('');
    $('gk-pick').querySelectorAll('[data-mg]').forEach(function(e){ e.onclick = function(){ picks[e.dataset.mg] = e.dataset.mo; swTouch = true; mats() } });
    /* 每位一列，誰換尺寸就改誰 */
    rows = invSwapRows(its, picks, 'guotu');
    if ((it && it.dirty()) || swTouch) invSwapSync(rows, ext, swOff);
    $('gk-sw').innerHTML = rows.length ? '<div class="bk-left">每位用的畫布／框（有換尺寸就改那一位）</div>' + invSwapHtml(rows, ext, sortInvItems(getInvStoreByName('guotu').items.filter(function(x){ return !x.noStock })), esc) : '';
    if (swOff.length) $('gk-sw').innerHTML += '<div class="bk-err">課程或人數改了，這些換尺寸已取消：' + esc(swOff.map(function(a){ return a.swap.who + ' ' + ((gtItem(a.materialId) || {}).name || '') }).join('、')) + '</div>';
    $('gk-sw').querySelectorAll('[data-sw]').forEach(function(e){ e.onchange = function(){
      var r = rows.filter(function(x){ return x.key === e.dataset.sw })[0];
      ext = ext.filter(function(x){ return !x.swap || x.swap.key !== r.key });
      if (e.value) ext.push({ materialId: e.value, qty: 1, swap: { key: r.key, src: r.src, who: r.who } });
      exts(); mats() } });
    var lo = ext.map(isLoose).join(); if (lo !== loose) { loose = lo; exts() }
    p = invUsePlan(its, picks, skips(), 'guotu');
    p.use = p.use.concat(extOk().map(function(x){ return { id: x.materialId, name: x.name, qty: x.qty } }));
    p.use = p.use.filter(function(u, i){ var a = u.id && p.use.filter(function(v){ return v.id === u.id }); if (!a) return true; if (a[0] !== u) return false; u.sum = a.reduce(function(s, v){ return s + v.qty }, 0); return true });
    h = p.use.map(function(u){ return esc(u.name) + ' ×' + (u.sum || u.qty) + (u.id ? '' : '<span class="bk-err" style="display:inline">（國圖還沒選是哪個品項，先記著）</span>') }).join('、');
    $('gk-mats').innerHTML = (h || '沒有會自動扣的材料') + (p.miss.length ? '<br>還沒建用料表，不會扣：' + esc(p.miss.join('、')) : '');
  }
  function exts(){
    var l = sortInvItems(getInvStoreByName('guotu').items.filter(function(x){ return !x.noStock && x.cat !== '顏料' }));
    $('gk-ext').innerHTML = ext.map(function(x, i){ return !isLoose(x) ? '' : '<div class="bk-irow" style="display:flex;gap:6px;margin-top:6px"><select data-xm="' + i + '" style="flex:1;min-width:0"><option value="">選國圖的材料…</option>' +
      l.map(function(m){ return '<option value="' + m.id + '"' + (String(m.id) === String(x.materialId) ? ' selected' : '') + '>' + esc(m.name) + '</option>' }).join('') +
      '</select><input data-xq="' + i + '" inputmode="numeric" style="width:64px" value="' + esc(x.qty) + '"><button type="button" class="bk-mini" data-xd="' + i + '" style="width:auto;margin:0">✕</button></div>' }).join('') +
      (ext.length ? '<div class="bk-left">只扣國圖庫存；有加收的話，直接加在課程金額。</div>' : '');
    $('gk-ext').querySelectorAll('[data-xm]').forEach(function(e){ e.onchange = function(){ ext[+e.dataset.xm].materialId = e.value; mats() } });
    $('gk-ext').querySelectorAll('[data-xq]').forEach(function(e){ e.oninput = function(){ ext[+e.dataset.xq].qty = +e.value || 0; mats() } });
    $('gk-ext').querySelectorAll('[data-xd]').forEach(function(e){ e.onclick = function(){ ext.splice(+e.dataset.xd, 1); loose = ext.map(isLoose).join(); exts(); mats() } });
  }
  $('gk-exadd').onclick = function(){ ext.push({ materialId: '', qty: 1 }); loose = ext.map(isLoose).join(); exts() };
  exts(); mats();
  window.bkGt.items({ store: 'guotu', tmpl: b.items ? { items: b.items } : null, text: b.course || '', keepAmt: !!amt0, total: amt0, fit: true, repeat: !amt0,
    box: 'gk-items', sum: 'gk-sum', add: 'gk-add', people: function(){ return +b.people || 1 }, phone: function(){ return b.phone || '' }, date: function(){ return on },
    onSum: function(t){ if (!it || !$('gk-amt')) return; its = it.out(); mats(); if (it.dirty() || !amtOf()) { $('gk-amt').value = t || ''; calc() } }
  }).then(function(x){ if (!document.body.contains(box0)) return; it = x; x.draw(); its = x.out(); mats() }).catch(function(){ itBad = true });
  $('gk-ph').oninput = function(){ touched = true; find() }; $('gk-amt').oninput = calc; $('gk-ses').oninput = calc;
  $('gk-ok').onclick = async function(){
    if (busy) return;
    if (!it && !itBad) return alert('課程資料還在讀取，等一兩秒再按一次。');
    if (ext.some(function(x){ return !x.materialId || !(+x.qty > 0) })) return alert('「另外用到的材料」有一列還沒選品項或數量，不要的請按 ✕。');
    var body = { op: 'checkout', id: id, way: way, amt: way === 'sessions' ? amt0 : amtOf(), dep: way === 'sessions' ? 0 : dep, payer: who ? who.phone : $('gk-ph').value };
    if (way === 'sessions') body.sessions = sesOf();
    if (it && it.dirty()) { body.course = it.text(); body.items = it.out() }
    if (on > ymd(new Date()) && !confirm('這堂課是 ' + on + '，還沒到。確定現在就核銷嗎？')) return;
    /* 會員價、單次原價的畫布是當場挑的，跟旗艦一樣問一次 */
    var ask = its.filter(function(x){ return invNeedsCanvasReminder(x.name, x.spec) }).map(function(x){ return x.name + (x.spec ? '（' + x.spec + '）' : '') });
    if (ask.length && !skips().some(function(x){ return (x.cat || x) === '畫布' }) && !confirm('「' + ask.join('、') + '」這次有用新畫布嗎？\n\n・有用新畫布 → 按「取消」，在「另外用到的材料」選畫布\n・接續上次的畫、沒用新畫布 → 按「確定」直接核銷')) return;
    busy = true; this.disabled = true; this.textContent = '核銷中…';
    var ok = false, useIts = its, useExt = extOk(), useSkip = skips();
    try { ok = await call(body, on) } finally { busy = false }
    if (ok) {
      /* 只扣國圖的庫存 */
      try { consumeInvForBooking(id, on, useIts, picks, useSkip, 'guotu'); consumeInvForAddons(id, on, useExt, 'guotu'); delete keepExt[id]; save() }
      catch (e) { alert('核銷完成了，但國圖材料沒有扣到：' + e.message) }
      close(); draw();
      if (typeof renderInventory === 'function') try { renderInventory() } catch (e) {}
      return;
    }
    var k = $('gk-ok'); if (k) { k.textContent = '確認核銷'; find() }
    call({ op: 'get' });
  };
  ways(); find(); calc();
};
/* 修正核銷：先作廢（點數、紅利退回）再重新核銷 */
async function redo(id){ if (!may('void')) return alert('修正核銷要先作廢原本那筆，你的帳號沒有作廢的權限。'); await gtVoid(id); if (day && day.list && day.list[id] && !day.list[id].checkout) gtCk(id) }
window.gtVoid = async function(id){
  var b = day && day.list && day.list[id], c = b && b.checkout; if (!c || busy) return;
  if (!confirm('作廢 ' + b.name + ' 的核銷？\n\n' + (+c.useSessions ? '會退回 ' + c.useSessions + ' 堂給 ' + (c.payerName || c.payerPhone) + '。' : +c.usePoints ? '會退回 ' + (+c.usePoints).toLocaleString() + ' 點給 ' + (c.payerName || c.payerPhone) + '。' : +c.due ? '當天收的 $' + (+c.due).toLocaleString() + ' 要不要退請另外處理。' : '') + (+c.bonus ? '會收回紅利 ' + c.bonus + ' 點。' : '') + '已扣的材料會退回國圖庫存。\n預約會留著，可以重新核銷。')) return;
  busy = true; var ok = false; try { ok = await call({ op: 'void', id: id }) } finally { busy = false }
  if (!ok) return;
  keepExt[id] = gtUsed(id).filter(function(r){ return r.kind === 'addon' }).map(function(r){ return { materialId: r.itemId, qty: r.qty, swap: r.swap } });
  releaseInvAutoUse(id, 'guotu'); save(); draw();
  if (typeof renderInventory === 'function') try { renderInventory() } catch (e) {}
};

window.gtStore = function(v){
  store = v;
  try { localStorage.setItem('todayStore', v) } catch (e) {}
  show();
};
function show(){
  var bar = $('gtBar'); if (!bar) return;
  bar.innerHTML = [['flagship', '旗艦店'], ['guotu', '國圖店']].map(function(x){
    return '<button class="store-btn' + (store === x[0] ? ' active' : '') + (x[0] === 'guotu' ? ' gt-on' : '') + '" onclick="gtStore(\'' + x[0] + '\')">' + x[1] + '預約</button>' }).join('');
  $('bkRoot').style.display = store === 'guotu' ? 'none' : '';
  $('gtRoot').style.display = store === 'guotu' ? '' : 'none';
  if (store === 'guotu') {
    load();
  }
}
/* 登入完成前 staffApi 會失敗，等拿到 ME 再讀 */
var wait = setInterval(function(){ if (typeof ME !== 'undefined' && ME && ME.token) { clearInterval(wait); show() } }, 300);
window.addEventListener('focus', function(){ var m = $('gtMask'); if (store === 'guotu' && day && !(m && m.classList.contains('on'))) call({ op: 'get' }) });
})();
