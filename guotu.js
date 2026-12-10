/* 國圖店預約表（2026-12-10）。旗艦店的排課板（booking.js）完全沒動：這裡只是在「今日排課」上方加店別切換。
   資料走後端 /staff/guotu。國圖只有一個場域，不排座位；名額＝老師人數×5，老師可手動改某個時段。 */
(function(){
var SLOTS = ['10:00–12:00', '13:30–15:30', '16:00–18:00'];
var store = 'flagship', day = null, date = new Date(Date.now() + 288e5).toISOString().slice(0, 10), err = '', busy = false, seq = 0;
try { if (localStorage.getItem('todayStore') === 'guotu') store = 'guotu' } catch (e) {}

function esc(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c] }) }
function $(id){ return document.getElementById(id) }

async function call(body){
  var mine = ++seq, d = date;
  try {
    var j = await staffApi('/staff/guotu', Object.assign({ date: d }, body));
    if (!j || !j.ok) throw new Error((j && j.error) || '伺服器沒有回應');
    if (mine !== seq || d !== date) return true;
    day = j.day; err = ''; draw(); return true;
  } catch (e) {
    if (mine !== seq) return false;
    err = e.message;
    if (body.op === 'get') draw(); else alert('沒有存成功：' + e.message);
    return false;
  }
}
function load(){ day = null; err = ''; draw(); call({ op: 'get' }) }

function courses(){
  if (typeof catRows === 'undefined' || !catRows) return '';
  var seen = {};
  return catRows.filter(function(r){ return r.on !== false && (r.store === 'guotu' || r.store === 'both') && !/體驗價|會員價/.test(r.spec || '') })
    .map(function(r){ return r.name + (r.spec && !/原價|優惠價/.test(r.spec) ? '（' + r.spec + '）' : '') })
    .filter(function(n){ return seen[n] ? false : (seen[n] = 1) })
    .map(function(n){ return '<option value="' + esc(n) + '">' }).join('');
}

function draw(){
  var el = $('gtRoot'); if (!el || store !== 'guotu') return;
  var wd = new Date(date + 'T00:00:00Z').getUTCDay();
  var inp = 'padding:9px 10px;border:1px solid var(--border);border-radius:8px;font-size:16px;font-family:inherit;min-width:0;box-sizing:border-box';
  var h = '<div style="display:flex;gap:8px;align-items:center;margin-bottom:12px">' +
    '<button class="btn btn-outline btn-sm" onclick="gtShift(-1)" aria-label="前一天">‹</button>' +
    '<input type="date" aria-label="日期" value="' + date + '" onchange="gtDate(this.value)" style="' + inp + ';flex:1">' +
    '<span style="white-space:nowrap">週' + '日一二三四五六'[wd] + '</span>' +
    '<button class="btn btn-outline btn-sm" onclick="gtShift(1)" aria-label="後一天">›</button></div>';
  if (err) h += '<div class="empty">讀不到國圖預約：' + esc(err) + ' <button class="btn btn-outline btn-sm" onclick="gtReload()">再試一次</button></div>';
  else if (!day) h += '<div class="empty">載入中…</div>';
  else {
    if (wd === 0 || wd === 1) h += '<div class="muted" style="margin-bottom:10px">國圖店週二到週六上課，這天原則上公休。</div>';
    var all = Object.keys(day.list || {}).map(function(k){ return Object.assign({ id: k }, day.list[k]) })
      .filter(function(b){ return !b.cancelledAt }).sort(function(a, b){ return String(a.at).localeCompare(String(b.at)) });
    var stat = 'background:var(--bg2,#fff);border:1px solid var(--border);border-radius:14px;padding:10px;text-align:center';
    h += '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px">' +
      [['am', '上午老師'], ['pm', '下午老師']].map(function(p){
        var v = teachers(p[0]), set = day.teachers && day.teachers[p[0]] != null;
        var btn = function(d, sign, word){ return '<button class="btn btn-outline" style="width:44px;min-height:44px;padding:0;flex:none" aria-label="' + p[1] + word + '一位" onclick="gtTeachers(\'' + p[0] + '\',' + d + ')">' + sign + '</button>' };
        return '<div style="' + stat + '"><div style="display:flex;justify-content:center;align-items:center;gap:6px">' + btn(-1, '−', '減') +
          '<b style="font-size:var(--fs-xl);min-width:1.5em">' + v + '</b>' + btn(1, '＋', '加') + '</div>' +
          '<div class="muted" style="font-size:var(--fs-sm)">' + p[1] + (set ? '' : '・預設') + '</div></div>';
      }).join('') +
      [[all.length, '預約組數'], [all.reduce(function(a, b){ return a + (+b.people || 0) }, 0), '總人數']].map(function(x){
        return '<div style="' + stat + '"><b style="font-size:var(--fs-xl)">' + x[0] + '</b><div class="muted" style="font-size:var(--fs-sm)">' + x[1] + '</div></div>';
      }).join('') + '</div>';
    SLOTS.forEach(function(t, i){
      var rows = all.filter(function(b){ return b.slot === i || b.slot2 === i }), n = rows.reduce(function(a, b){ return a + (+b.people || 0) }, 0);
      var cap = capOf(i), manual = day.cap && day.cap['s' + i] != null;
      h += '<div class="card" style="margin-bottom:12px"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between">' +
        '<b>' + t + '</b><span style="display:flex;gap:8px;align-items:center">' +
        '<span style="color:' + (n > cap ? 'var(--red)' : 'inherit') + '">已約 ' + n + ' 位' + (n > cap ? '（超過 ' + (n - cap) + '）' : '，剩 ' + (cap - n)) + '</span>' +
        '<label style="font-size:var(--fs-sm)">名額 <input type="number" min="0" max="200" inputmode="numeric" value="' + (manual ? cap : '') + '" placeholder="' + (manual ? '' : cap) + '" onwheel="this.blur()" onchange="gtCap(' + i + ',this.value)" style="' + inp + ';width:76px"></label></span></div>' +
        '<div class="muted" style="font-size:var(--fs-xs);margin-top:4px">' + (manual ? '手動名額，清空會改回自動' : '自動：老師 ' + teachers(HALF[i]) + ' 位 × 5') + '</div>';
      rows.forEach(function(b){
        h += '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;border-top:1px solid var(--border);margin-top:10px;padding-top:10px">' +
          '<div style="min-width:0"><b>' + esc(b.name) + '</b>　' + (+b.people) + ' 位<div class="muted" style="font-size:var(--fs-sm)">' + esc([b.course, b.phone].filter(Boolean).join('　')) + '</div></div>' +
          '<button class="btn btn-outline btn-sm" onclick="gtCancel(\'' + esc(b.id) + '\')">取消</button></div>';
      });
      h += '<details style="margin-top:10px"><summary style="cursor:pointer;color:var(--gold3)">＋ 新增預約</summary>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">' +
        '<input id="gt-name' + i + '" aria-label="姓名" placeholder="姓名" style="' + inp + '">' +
        '<input id="gt-phone' + i + '" aria-label="電話" placeholder="電話（選填）" inputmode="tel" style="' + inp + '">' +
        '<input id="gt-course' + i + '" aria-label="課程" placeholder="課程" list="gt-courses" style="' + inp + '">' +
        '<input id="gt-people' + i + '" aria-label="人數" type="number" min="1" value="1" inputmode="numeric" style="' + inp + '">' +
        '<button class="btn btn-gold" style="grid-column:1/-1" onclick="gtAdd(' + i + ')">加入預約</button></div></details></div>';
    });
    h += '<datalist id="gt-courses">' + courses() + '</datalist>';
  }
  el.innerHTML = h;
}

/* 沒填過就當 1 位 */
function teachers(half){ var v = day && day.teachers ? day.teachers[half] : null; return v == null ? 1 : +v }
window.gtTeachers = async function(half, d){
  if (busy || !day) return;
  var n = Math.max(0, Math.min(10, teachers(half) + d));
  if (n === teachers(half)) return;
  busy = true; try { await call({ op: 'teachers', half: half, n: n }) } finally { busy = false }
};

var HALF = ['am', 'pm', 'pm'];
function capOf(i){ var v = day.cap ? day.cap['s' + i] : null; return v == null ? teachers(HALF[i]) * 5 : +v }

window.gtReload = load;
window.gtDate = function(v){ if (v) { date = v; load() } };
window.gtShift = function(n){ var d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); date = d.toISOString().slice(0, 10); load() };
window.gtCap = function(i, v){ call({ op: 'cap', slot: i, cap: v === '' ? null : Number(v) }) };
window.gtCancel = function(id){ var b = day && day.list && day.list[id]; if (b && confirm('取消 ' + b.name + ' 的預約嗎？')) call({ op: 'cancel', id: id }) };
window.gtAdd = async function(i){
  if (busy) return;
  var val = function(k){ return $('gt-' + k + i).value.trim() };
  var x = { name: val('name'), phone: val('phone'), course: val('course'), people: Number(val('people')) };
  if (!x.name || !(x.people >= 1)) { alert('請填姓名和人數'); return }
  var cap = capOf(i);
  var n = Object.values(day.list || {}).reduce(function(a, b){ return a + (!b.cancelledAt && (b.slot === i || b.slot2 === i) ? +b.people : 0) }, 0);
  if (n + x.people > cap && !confirm('這個時段名額 ' + cap + ' 位，加了會變 ' + (n + x.people) + ' 位。仍要加入嗎？')) return;
  busy = true; try { await call({ op: 'add', slot: i, booking: x }) } finally { busy = false }
};

window.gtStore = function(v){
  store = v;
  try { localStorage.setItem('todayStore', v) } catch (e) {}
  show();
};
function show(){
  var bar = $('gtBar'); if (!bar) return;
  bar.innerHTML = [['flagship', '旗艦店'], ['guotu', '國圖店']].map(function(x){
    return '<button class="store-btn' + (store === x[0] ? ' active' : '') + '" onclick="gtStore(\'' + x[0] + '\')">' + x[1] + '預約</button>' }).join('');
  $('bkRoot').style.display = store === 'guotu' ? 'none' : '';
  $('gtRoot').style.display = store === 'guotu' ? '' : 'none';
  if (store === 'guotu') {
    load();
    if (typeof catLoad === 'function' && !catRows) catLoad().then(function(){ var l = $('gt-courses'); if (l) l.innerHTML = courses() }).catch(function(){});
  }
}
/* 登入完成前 staffApi 會失敗，等拿到 ME 再讀 */
var wait = setInterval(function(){ if (typeof ME !== 'undefined' && ME && ME.token) { clearInterval(wait); show() } }, 300);
window.addEventListener('focus', function(){ if (store === 'guotu' && day && !document.querySelector('#gtRoot details[open]')) call({ op: 'get' }) });
})();
