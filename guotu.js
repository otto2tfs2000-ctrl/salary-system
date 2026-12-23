/* 國圖店預約表（2026-12-10）。旗艦店的排課板（booking.js）完全沒動：這裡只是在「今日排課」上方加店別切換。
   資料走後端 /staff/guotu（guotuBoard/{日期}），跟旗艦的預約、名額、營收完全分開。
   國圖只有一個場域，不排座位；名額＝老師人數×5，老師可手動改某個時段。
   2026-12-11 老闆嫌太簡陋：畫面改成跟旗艦一模一樣（同一套樣式，直接沿用旗艦的 CSS），手動登記改成跟旗艦同一種表單，
   顏色換粉紅色系，一眼看得出是國圖。座位表、訂金這些旗艦功能國圖沒有，所以不放。
   2026-12-23 加「核銷扣點」：只扣會員儲值點數（伺服器 gtCheckout），不進旗艦營收、老師人次，不扣庫存。紅利比照旗艦每 500 元送 1 點。 */
(function(){
var SLOTS = ['10:00–12:00', '13:30–15:30', '16:00–18:00'];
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
    day = j.day; err = ''; draw();
    /* 旗艦會員標記要等會員名單（booking.js 那份）讀好，讀好再畫一次 */
    if (window.bkHomeLoad && !homeAsked) { homeAsked = true; window.bkHomeLoad().then(draw) }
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

/* 國圖可以上的課（課程管理勾「國圖」或「兩店」），照分類分組，跟旗艦手動登記的課程下拉一樣 */
function courseRows(){
  if (typeof catRows === 'undefined' || !catRows) return [];
  var seen = {};
  return catRows.filter(function(r){ return r.on !== false && (r.store === 'guotu' || r.store === 'both') && !/體驗價|會員價/.test(r.spec || '') })
    .sort(function(a, b){ return (+a.sort || 999) - (+b.sort || 999) })
    .map(function(r){ return { cat: r.cat || '其他', nm: r.name + (r.spec && !/原價|優惠價/.test(r.spec) ? '（' + r.spec + '）' : ''), price: +r.price || +r.pOrig || 0 } })
    .filter(function(r){ return seen[r.nm] ? false : (seen[r.nm] = 1) });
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
function card(b){
  var ck = b.checkout;
  var online = b.by === '線上預約', two = b.slot2 != null;
  return '<div class="bk-card' + (b.deposit && !/不用|免/.test(b.deposit) ? ' dep' : '') + '">' +
    '<div class="bk-who"><b class="bk-nm" onclick="gtBal(\'' + esc(b.id) + '\')" title="點一下看目前餘額">' + esc(b.name || '—') + '</b>' +
      (b.childName ? '<span class="bk-childname">・小朋友 ' + esc(b.childName) + '</span>' : '') + ' ' + pplText(b) +
      (window.bkHomeTag && b.phone ? window.bkHomeTag(b.phone, 'guotu') : '') +
      (online ? '<span class="bk-tag ai">線上預約</span>' : '<span class="bk-tag s">現場登記</span>') +
      (two ? '<span class="bk-tag t">連堂 ' + SLOTS[b.slot].slice(0, 5) + '–' + SLOTS[b.slot2].slice(-5) + '</span>' : '') +
      (+b.seats > +b.people ? '<span class="bk-tag">佔 ' + b.seats + ' 位</span>' : '') + '</div>' +
    '<div class="bk-sub">' + esc([b.phone, b.course].filter(Boolean).join('　')) +
      (!online && b.by ? '　<span class="bk-cap">' + esc(b.by) + ' 登記</span>' : '') + '</div>' +
    (b.note ? '<div class="bk-note">備註：' + esc(b.note) + '</div>' : '') +
    (+b.total || b.deposit ? '<div class="bk-note">' + (+b.total ? '金額 $' + (+b.total).toLocaleString() : '') + (b.deposit ? (+b.total ? '　' : '') + '訂金：' + esc(b.deposit) : '') + '</div>' : '') +
    (ck ? '<div class="bk-done"><div class="bk-dhead">已核銷<span class="bk-cap">' + esc(ck.by) + ' 核銷</span></div><div class="bk-dline tot"><span>扣點' +
      (ck.payerPhone !== String(b.phone || '').replace(/\D/g, '').replace(/^886/, '0') ? '（' + esc(ck.payerName || ck.payerPhone) + ' 代扣）' : '') + '</span><b>' + (+ck.usePoints).toLocaleString() + ' 點</b></div>' + (+ck.bonus ? '<div class="bk-dline"><span>送紅利</span><b>＋' + ck.bonus + ' 點</b></div>' : '') + '</div>' : '') +
    '<div class="bk-btns">' +
      (!ck && may('checkout') ? '<button class="bk-b ck" onclick="gtCk(\'' + esc(b.id) + '\')">核銷扣點</button>' : '') +
      (ck && may('void') ? '<button class="bk-b vd" onclick="gtVoid(\'' + esc(b.id) + '\')">作廢</button>' : '') +
      '<button class="bk-b ed" onclick="gtEdit(\'' + esc(b.id) + '\')">修改</button>' +
      (ck ? '' : '<button class="bk-b cx" onclick="gtCancel(\'' + esc(b.id) + '\')">取消</button>') + '</div></div>';
}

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
    if (wd === 0 || wd === 1) h += '<div class="bk-over">國圖店週二到週六上課，這天原則上公休。</div>';
    var all = list(), set = function(x){ return day.teachers && day.teachers[x] != null };
    var tcard = function(x, nm){ return '<div class="bk-tcard"><b><button class="bk-tbtn" onclick="gtTeachers(\'' + x + '\',-1)" aria-label="' + nm + '減一位">−</button>' +
      '<span class="bk-tnum">' + teachers(x) + '</span><button class="bk-tbtn" onclick="gtTeachers(\'' + x + '\',1)" aria-label="' + nm + '加一位">＋</button></b>' +
      '<span>' + nm + '・' + (set(x) ? '已指定' : '預設') + '</span></div>' };
    var kids = all.reduce(function(a, b){ return a + (+b.kids || 0) }, 0);
    h += '<div class="bk-stat">' + tcard('am', '上午老師') + tcard('pm', '下午老師') +
      '<div><b>' + all.length + '</b><span>預約組數</span></div>' +
      '<div><b>' + all.reduce(function(a, b){ return a + (+b.people || 0) }, 0) + '</b><span>總人數' + (kids ? '・含小孩 ' + kids : '') + '</span></div></div>';
    var over = SLOTS.map(function(t, i){ return used(i) > capOf(i) ? t + '（上限' + capOf(i) + '）' : '' }).filter(Boolean);
    if (over.length) h += '<div class="bk-over">⚠️ ' + over.join('、') + ' 超過上限，請確認人手。</div>';
    var hit = function(b){ return !q || (String(b.name) + ' ' + String(b.phone || '') + ' ' + String(b.childName || '')).toLowerCase().indexOf(q.toLowerCase()) >= 0 };
    SLOTS.forEach(function(t, i){
      var rows = all.filter(function(b){ return (b.slot === i || b.slot2 === i) && hit(b) }), n = used(i), cap = capOf(i);
      var manual = day.cap && day.cap['s' + i] != null, open = !shut[date + i];
      var a = rows.reduce(function(s, b){ return s + (+b.adults || 0) }, 0), k = rows.reduce(function(s, b){ return s + (+b.kids || 0) }, 0);
      h += '<div class="bk-slot c' + (i % 2) + ' sl-' + 'abc'[i] + '"><div class="bk-sh" onclick="gtToggle(' + i + ',event)" style="cursor:pointer;user-select:none">' +
        '<span style="display:inline-block;width:16px">' + (open ? '▼' : '▶') + '</span><b class="bk-slt">' + t.replace('–', '-') + '</b>' +
        '<span' + (n > cap ? ' class="bk-shfull"' : '') + '>' + n + ' / ' + cap + ' 位' + (manual ? '🔒' : '') + (a || k ? '（大人 ' + a + (k ? '・小孩 ' + k : '') + '）' : '') + (n > cap ? '・超載' : '') + '</span>' +
        '<span class="bk-sbtns"><span class="bk-capbtn" onclick="gtCap(' + i + ')">' + (manual ? '改上限' : '設上限') + '</span></span></div>' +
        (open ? (rows.length ? rows.map(card).join('') : '<div class="bk-cap" style="padding:4px 2px">' + (q ? '這個時段沒有符合的客人' : '還沒有人約・名額' + (manual ? '已手動設定' : '自動：老師 ' + teachers(HALF[i]) + ' 位 × 5')) + '</div>') : '') + '</div>';
    });
  }
  var keep = document.activeElement && document.activeElement.id === 'gtQ';
  el.innerHTML = h;
  if (keep) { var qi = $('gtQ'); qi.focus(); qi.setSelectionRange(q.length, q.length) }
}

/* 沒填過就當 1 位 */
function teachers(half){ var v = day && day.teachers ? day.teachers[half] : null; return v == null ? 1 : +v }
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
window.gtCancel = function(id){ var b = day && day.list && day.list[id]; if (b && confirm('取消 ' + b.name + ' 的預約嗎？')) call({ op: 'cancel', id: id }) };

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
window.gtEdit = function(id){ gtManual(id) };
window.gtManual = function(id){
  var eb = id && day && day.list && day.list[id] ? Object.assign({ id: id }, day.list[id]) : null;
  if (typeof catLoad === 'function' && (typeof catRows === 'undefined' || !catRows)) catLoad().then(function(){ if ($('gtSheet') && $('gm-course')) fillCourses() }).catch(function(){});
  var picked = eb ? [eb.slot].concat(eb.slot2 != null ? [eb.slot2] : []) : [];
  var adults = eb ? (eb.adults != null || eb.kids != null ? +eb.adults || 0 : +eb.people || 1) : 1, kids = eb ? +eb.kids || 0 : 0;
  sheet('<h3>' + (eb ? '修改預約' : '手動登記預約') + '</h3><div class="bk-sh2">' + (eb ? '改完會直接覆蓋・國圖店' : '代客人預約、現場加開・國圖店') + '</div>' +
    '<div class="bk-f2"><div class="bk-f"><label>姓名 *</label><input id="gm-name" autocomplete="off" value="' + esc(eb ? eb.name : '') + '"></div>' +
      '<div class="bk-f"><label>電話</label><input id="gm-phone" inputmode="tel" value="' + esc(eb ? eb.phone : '') + '"></div></div>' +
    '<div class="bk-f2"><div class="bk-f"><label>大人 *</label><input id="gm-adult" inputmode="numeric" value="' + adults + '"></div>' +
      '<div class="bk-f"><label>小孩</label><input id="gm-kid" inputmode="numeric" value="' + kids + '"></div></div>' +
    '<div class="bk-f" id="gm-childBox" style="display:' + (kids ? '' : 'none') + '"><label>小朋友姓名（選填）</label><input id="gm-child" placeholder="方便老師點名、稱呼小朋友" value="' + esc(eb ? eb.childName : '') + '"></div>' +
    '<div class="bk-f2"><div class="bk-f"><label>日期</label><input type="date" id="gm-date" value="' + date + '"></div>' +
      '<div class="bk-f"><label>時段（可複選，連堂就選兩個相鄰的）</label><div class="bk-ways" id="gm-slots"></div><div class="bk-left" id="gm-left"></div></div></div>' +
    '<div class="bk-f"><label>課程</label><select id="gm-course"></select>' +
      '<input id="gm-course2" placeholder="其他課程（自己打）" style="margin-top:8px;display:none" value=""></div>' +
    '<div class="bk-f"><label>金額</label><input id="gm-amt" inputmode="numeric" value="' + (eb && +eb.total ? +eb.total : '') + '"><div class="bk-left">選課程後自動帶入（單價 × 人數），不選也能直接手打</div></div>' +
    '<div class="bk-f"><label>備註</label><textarea id="gm-note" rows="2" placeholder="例：想畫自己的貓">' + esc(eb ? eb.note : '') + '</textarea></div>' +
    '<div class="bk-act"><button class="bk-cancel" onclick="gtClose()">取消</button><button class="bk-save" id="gm-ok">' + (eb ? '儲存修改' : '登記') + '</button></div>');

  var amtTouched = !!(eb && +eb.total);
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
    var rows = courseRows(), cur = eb ? eb.course || '' : '', hit = false, cats = [];
    rows.forEach(function(r){ if (cats.indexOf(r.cat) < 0) cats.push(r.cat) });
    var opts = '<option value="">— 選課程 —</option>' + cats.map(function(c){
      return '<optgroup label="' + esc(c) + '">' + rows.filter(function(r){ return r.cat === c }).map(function(r){
        if (r.nm === cur) hit = true;
        return '<option value="' + esc(r.nm) + '" data-p="' + r.price + '"' + (r.nm === cur ? ' selected' : '') + '>' + esc(r.nm) + (r.price ? '　$' + r.price.toLocaleString() : '') + '</option>' }).join('') + '</optgroup>' }).join('') +
      '<option value="__other"' + (cur && !hit ? ' selected' : '') + '>其他（自己打）</option>';
    $('gm-course').innerHTML = opts;
    if (cur && !hit) { $('gm-course2').style.display = ''; $('gm-course2').value = cur }
  }
  function autoAmt(){
    if (amtTouched) return;
    var o = $('gm-course').selectedOptions[0], p = o ? +o.dataset.p || 0 : 0;
    $('gm-amt').value = p ? p * Math.max(1, people()) : '';
  }
  fillCourses(); drawSlots();
  $('gm-date').onchange = drawSlots;
  $('gm-kid').oninput = function(){ $('gm-childBox').style.display = +this.value > 0 ? '' : 'none'; autoAmt() };
  $('gm-adult').oninput = autoAmt;
  $('gm-amt').oninput = function(){ amtTouched = this.value !== '' };
  $('gm-course').onchange = function(){ $('gm-course2').style.display = this.value === '__other' ? '' : 'none'; autoAmt() };
  $('gm-ok').onclick = async function(){
    if (busy) return;
    var a = +$('gm-adult').value || 0, k = +$('gm-kid').value || 0, n = a + k, to = $('gm-date').value;
    var course = $('gm-course').value === '__other' ? $('gm-course2').value.trim() : $('gm-course').value;
    var x = { name: $('gm-name').value.trim(), phone: $('gm-phone').value.trim(), people: n, adults: a, kids: k,
      childName: k ? $('gm-child').value.trim() : '', course: course, note: $('gm-note').value.trim(), total: +$('gm-amt').value || 0,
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
/* ══ 核銷扣點 ══ */
window.gtCk = async function(id){
  var b = day && day.list && day.list[id]; if (!b || b.checkout) return;
  var who = null, no = 0, on = date, amt0 = +b.total || 0;
  sheet('<h3>核銷扣點</h3><div class="bk-sh2">' + esc(on) + '　' + SLOTS[b.slot] + '　' + esc(b.name) + '　' + pplText(b) + '</div>' +
    '<div class="bk-info">' + esc(b.course || '（沒寫課程）') + '</div>' +
    '<div class="bk-f"><label>扣誰的點數（電話）</label><input id="gk-ph" inputmode="tel" value="' + esc(b.phone || '') + '"><div class="bk-left" id="gk-who"></div></div>' +
    '<div class="bk-f"><label>扣幾點（1 點＝1 元）</label><input id="gk-amt" inputmode="numeric" value="' + (amt0 || '') + '"></div>' +
    '<div class="bk-calc" id="gk-calc"></div>' +
    '<div class="bk-act"><button class="bk-cancel" onclick="gtClose()">取消</button><button class="bk-save" id="gk-ok" disabled>確認扣點</button></div>');
  var amtOf = function(){ var v = $('gk-amt').value.trim(); return /^\d+$/.test(v) ? +v : 0 };
  function calc(){
    var n = amtOf(), short = who && n > who.points;
    $('gk-calc').innerHTML = !who ? '' : !n ? '請填要扣幾點' : '目前 ' + who.points.toLocaleString() + ' 點 − ' + n.toLocaleString() + ' 點 ＝ <b>剩 ' + (who.points - n).toLocaleString() + ' 點</b>' +
      (!short && n >= 500 ? '<br>送紅利 <b>＋' + Math.floor(n / 500) + ' 點</b>' : '') +
      (short ? '<div class="bk-err">點數不夠，不能扣。請先儲值，或換一支電話代扣。</div>' : '');
    $('gk-ok').disabled = busy || !who || !n || short;
  }
  async function find(){
    var mine = ++no, ph = $('gk-ph').value.replace(/\D/g, ''); who = null; calc();
    if (ph.length < 9) { $('gk-who').textContent = ph ? '' : '請填會員電話'; return }
    $('gk-who').textContent = '查詢中…';
    var m = null, bad = false;
    try { m = await window.bkHomeMember(ph) } catch (e) { bad = true }
    if (mine !== no || !$('gk-who')) return;
    who = m;
    $('gk-who').innerHTML = bad ? '讀不到會員資料，請再試一次' : m ? '<b>' + esc(m.name || '（未填姓名）') + '</b>　目前 ' + m.points.toLocaleString() + ' 點' : '找不到這位會員，沒有點數可以扣';
    calc();
  }
  $('gk-ph').oninput = find; $('gk-amt').oninput = calc;
  $('gk-ok').onclick = async function(){
    if (busy || !who) return;
    var n = amtOf(), w = who;
    if (on > ymd(new Date()) && !confirm('這堂課是 ' + on + '，還沒到。確定現在就扣點嗎？')) return;
    busy = true; this.disabled = true; this.textContent = '扣點中…';
    var ok = false;
    try { ok = await call({ op: 'checkout', id: id, amt: n, payer: w.phone }, on) } finally { busy = false }
    if (ok) return close();
    var k = $('gk-ok'); if (k) { k.textContent = '確認扣點'; find() }
    call({ op: 'get' });
  };
  find();
};
window.gtVoid = async function(id){
  var b = day && day.list && day.list[id], c = b && b.checkout; if (!c || busy) return;
  if (!confirm('作廢 ' + b.name + ' 的核銷？\n\n會退回 ' + (+c.usePoints).toLocaleString() + ' 點給 ' + (c.payerName || c.payerPhone) + (+c.bonus ? '，收回紅利 ' + c.bonus + ' 點' : '') + '。預約會留著，可以重新核銷。')) return;
  busy = true; try { await call({ op: 'void', id: id }) } finally { busy = false }
};
window.gtBal = function(id){ var b = day && day.list && day.list[id]; if (b && window.bkHomeBalance) window.bkHomeBalance(b.phone, b.name) };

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
    if (typeof catLoad === 'function' && (typeof catRows === 'undefined' || !catRows)) catLoad().catch(function(){});
  }
}
/* 登入完成前 staffApi 會失敗，等拿到 ME 再讀 */
var wait = setInterval(function(){ if (typeof ME !== 'undefined' && ME && ME.token) { clearInterval(wait); show() } }, 300);
window.addEventListener('focus', function(){ var m = $('gtMask'); if (store === 'guotu' && day && !(m && m.classList.contains('on'))) call({ op: 'get' }) });
})();
