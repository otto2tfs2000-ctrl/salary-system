/* ══════════════════════════════════════════════════════════
   🏫 包班（2026-10-29）
   接了學校、公司、社團的包班，日期、地點、對接人、金額、發票都記在這裡，不然常常忘記。
   資料在 otto2-2026 的 groupClasses/{id}，一筆一筆存（不放進 S 整包，避免舊分頁整包蓋掉）。
   會出現在：這一頁、今日排課當天最上面（booking.js 呼叫 bbDayHtml）、早安簡報（ai-post-loop 讀同一包）。
   2026-11-04 改成問了才關：包班表單有「同步關閉／先不關」（closeAsk），今日排課該時段也會問，兩邊共用同一筆資料。
   內場包班「已確認」且選了關閉，勾的時段才會關閉線上預約（booking.js 的 bkBbApi，跟「關閉預約」同一套）；
   取消、改日期、改外派、取消勾選時，包班自己關的時段會還原。本來就關著的時段不算包班關的，不會替別人打開。
   locked 記「這筆包班實際關掉的」日期|時段，例如 "2026/11/05|10:00-12:00"。
   ══════════════════════════════════════════════════════════ */
var BB_URL = 'https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app';
var BB_STATUS = { talk:'洽談中', ok:'已確認', done:'已上完', cancel:'取消' };
var BB_WD = ['日','一','二','三','四','五','六'];
var bbData = null, bbEdit = null, bbBusy = false, bbLoadedAt = 0;

function bbEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] }) }
function bbToday(){ return new Date(Date.now() + 288e5).toISOString().slice(0, 10) }
function bbSlash(d){ return String(d || '').replace(/-/g, '/') }
function bbMd(d){ return d ? (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) + '（' + BB_WD[new Date(d + 'T00:00:00').getDay()] + '）' : '' }
function bbDaysTo(d){ return Math.round((Date.parse(d + 'T00:00:00') - Date.parse(bbToday() + 'T00:00:00')) / 864e5) }
function bbNum(v){ var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0 }
function bbMoney(v){ return '$' + Math.round(bbNum(v)).toLocaleString('en-US') }
function bbArr(x){ return Array.isArray(x) ? x : [] }   // Firebase 不存空陣列，讀回來可能整欄不見
function bbBy(){
  try { var m = window.ME || {}; return (m.staff && (m.staff.name || m.staff.displayName)) || m.displayName || '' } catch (e) { return '' }
}
/* 2026-11-27 內場要分旗艦店／國圖店。線上預約只有旗艦店有，所以只有旗艦店內場會關預約、佔教室。
   舊資料沒有 store 的一律當旗艦店。 */
function bbPlace(r){ return r.venue === 'out' ? 'out' : (r.store === 'guotu' ? 'guotu' : 'flagship') }
var BB_PLACE = { flagship:'旗艦店', guotu:'國圖店', out:'外派' };
function bbInFlag(r){ return r.venue === 'in' && r.store !== 'guotu' }
function bbPpl(r){ return bbNum(r.adults) + bbNum(r.kids) }
function bbUnpaid(r){ return Math.max(0, bbNum(r.total) - bbNum(r.paid)) }
function bbList(){ return Object.keys(bbData || {}).map(function(k){ return bbData[k] }).filter(Boolean) }

/* 下午場 14:00 改 13:30，舊紀錄讀進來就換名字，不然勾選框對不起來、存檔會把關掉的時段打開 */
function bbRenameSlot(r){
  ['blockSlots', 'locked'].forEach(function(f){
    if (r[f]) r[f] = bbArr(r[f]).map(function(x){ return String(x).replace('14:00-16:00', '13:30-15:30') });
  });
}
async function bbLoad(){
  var r = await staffDb(BB_URL + '/groupClasses.json');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  var j = await r.json() || {};
  Object.keys(j).forEach(function(k){ if (j[k]){ j[k].id = k; bbRenameSlot(j[k]) } });
  bbData = j; bbLoadedAt = Date.now();
}
async function bbPut(rec){
  var o = JSON.parse(JSON.stringify(rec)); delete o._new;
  var r = await staffDb(BB_URL + '/groupClasses/' + rec.id + '.json', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(o) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  bbData[rec.id] = o;
}

/* ── 擋名額 ── */
function bbWants(r){ return r && bbInFlag(r) && (r.status === 'ok' || r.status === 'done') && r.date && r.date >= bbToday() }
/* closeAsk：yes＝要關、no＝先不關、沒填＝還沒決定。舊資料已經有關掉的時段就當 yes */
function bbCloseAsk(r){ return r.closeAsk || (bbArr(r.locked).length ? 'yes' : '') }
function bbWantKeys(r){ return bbWants(r) && bbCloseAsk(r) === 'yes' ? bbArr(r.blockSlots).map(function(sl){ return bbSlash(r.date) + '|' + sl }) : [] }
/* 今日排課用：這個時段是不是哪一筆包班擋的 */
function bbSlotOwner(dateStr, sl){
  var key = dateStr + '|' + sl;
  return bbList().filter(function(r){ return r.status !== 'cancel' && bbArr(r.locked).indexOf(key) >= 0 })[0] || null;
}
function bbHm(t){ var m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null }
/* 包班時間跟哪些表定時段重疊 → 預設勾這些 */
function bbOverlap(slots, start, end){
  var a = bbHm(start), b = bbHm(end); if (a == null || b == null || b <= a) return [];
  return slots.filter(function(sl){ var p = sl.split('-'); return a < bbHm(p[1]) && b > bbHm(p[0]) });
}
/* 沒填結束時間先當上兩小時，不然只填開始就什麼都不會勾 */
function bbEndOf(start, end){
  if (bbHm(end) != null) return end;
  var a = bbHm(start); if (a == null) return '';
  var b = a + 120; return (b < 600 ? '0' : '') + Math.floor(b / 60) + ':' + ('0' + (b % 60)).slice(-2);
}
/* 2026-11-04 大熊要求：下午的包班一定會拖到時間，整個下午都關，不管上課時間只碰到哪一格。
   12:00～18:00 之間開始、或上課時間碰到下午時段，就算下午。早上、晚上的只關碰到的那格。 */
var BB_PM = ['13:30-15:30', '16:00-18:00'];
function bbAutoSlots(slots, start, end){
  var a = bbHm(start), e2 = bbEndOf(start, end), hit = bbOverlap(slots, start, e2);
  if (a == null || !e2 || bbHm(e2) <= a) return hit;
  var pm = (a >= 720 && a < 1080) || hit.some(function(s){ return BB_PM.indexOf(s) >= 0 });
  return slots.filter(function(s){ return hit.indexOf(s) >= 0 || (pm && BB_PM.indexOf(s) >= 0) });
}
/* 已確認的內場包班才佔教室（外派不在教室，洽談中還沒成） */
function bbSeatedOn(dateStr){
  var d = String(dateStr).replace(/\//g, '-');
  return bbList().filter(function(r){ return r.date === d && bbInFlag(r) && (r.status === 'ok' || r.status === 'done') });
}
/* 今日排課：實際在上課的是哪幾筆（只算上課時間，拖時間多關的那格不算人數） */
function bbRowsAt(dateStr, sl, slots){
  return bbSeatedOn(dateStr).filter(function(r){
    var hit = bbOverlap(slots, r.start, bbEndOf(r.start, r.end));
    if (!hit.length) hit = bbAutoSlots(slots, r.start, r.end).slice(0, 1);
    if (!hit.length) hit = bbArr(r.blockSlots).slice(0, 1);
    return hit.indexOf(sl) >= 0;
  });
}
function bbSlotsOf(r, slots){ var a = bbAutoSlots(slots, r.start, r.end); return a.length ? a : bbArr(r.blockSlots) }
/* 這個時段是哪一筆已確認的包班會用到（含拖時間多算的那格） */
function bbSlotPair(dateStr, sl, slots){
  return bbSeatedOn(dateStr).filter(function(r){ return bbSlotsOf(r, slots).indexOf(sl) >= 0 })[0] || null;
}
function bbSlotTag(dateStr, sl, slots, closed){
  var d = String(dateStr).replace(/\//g, '-'), seated = bbRowsAt(dateStr, sl, slots), out = [];
  bbSeatedOn(dateStr).forEach(function(r){
    if (bbSlotsOf(r, slots).indexOf(sl) < 0) return;
    var who = seated.indexOf(r) >= 0 ? r.org + ' ' + bbPpl(r) + ' 位' : r.org + ' ' + (r.start || '') + (r.end ? '–' + r.end : '') + ' 會拖到這格';
    out.push('🏫 ' + who + (closed ? '' : bbCloseAsk(r) === 'no' ? '・先不關' : '・要關閉嗎？'));
  });
  bbList().forEach(function(r){
    if (r.date === d && bbInFlag(r) && r.status === 'talk' && bbSlotsOf(r, slots).indexOf(sl) >= 0) out.push('🏫 洽談中：' + r.org);
  });
  return out.join('、');
}
/* 今日排課按「關閉預約」→ 寫回包班那筆 */
async function bbOnSlotClosed(dateStr, sl){
  var r = bbSlotPair(dateStr, sl, await window.bkBbApi.slotsOn(dateStr)); if (!r) return;
  var k = dateStr + '|' + sl;
  r.closeAsk = 'yes';
  if (bbArr(r.blockSlots).indexOf(sl) < 0) r.blockSlots = bbArr(r.blockSlots).concat([sl]);
  if (bbArr(r.locked).indexOf(k) < 0) r.locked = bbArr(r.locked).concat([k]);
  await bbPut(r);
}
/* 今日排課按「重新開放」→ 包班那筆也改成沒關，不然下次存檔又被關回去 */
async function bbOnSlotReopened(dateStr, sl){
  var k = dateStr + '|' + sl, own = bbList().filter(function(r){ return bbArr(r.locked).indexOf(k) >= 0 });
  for (var i = 0; i < own.length; i++){
    var r = own[i];
    r.locked = bbArr(r.locked).filter(function(x){ return x !== k });
    r.blockSlots = bbArr(r.blockSlots).filter(function(x){ return x !== sl });
    if (!r.locked.length) r.closeAsk = 'no';
    await bbPut(r);
  }
}
/* 月曆：這天包班幾組幾位，跟一般預約加在一起 */
function bbDayStat(dateStr){
  var on = bbSeatedOn(dateStr);
  return { groups:on.length, people:on.reduce(function(s, r){ return s + bbPpl(r) }, 0) };
}
/* 照這筆現在的設定，把該關的關、該開的開。回傳要給人看的訊息 */
async function bbSyncLock(rec){
  var api = window.bkBbApi; if (!api) return [];
  var want = bbWantKeys(rec), had = bbArr(rec.locked), keep = [], msgs = [];
  for (var i = 0; i < had.length; i++){
    var k = had[i];
    if (want.indexOf(k) >= 0){ keep.push(k); continue }
    var p = k.split('|');
    if (p[0] < bbSlash(bbToday())) continue;   // 過去的日子不用還原
    /* 別的包班也要這個時段 → 交給它，不要打開 */
    var other = bbList().filter(function(o){ return o.id !== rec.id && bbWantKeys(o).indexOf(k) >= 0 })[0];
    if (other){
      other.locked = bbArr(other.locked).concat([k]);
      try { await bbPut(other) } catch (e) {}
      continue;
    }
    if (await api.reopen(p[0], p[1])) msgs.push('已重新開放 ' + p[0] + ' ' + p[1] + ' 線上預約');
    else { keep.push(k); msgs.push('⚠️ ' + p[0] + ' ' + p[1] + ' 重新開放失敗，請到今日排課手動按「重新開放」') }
  }
  for (var j = 0; j < want.length; j++){
    if (keep.indexOf(want[j]) >= 0) continue;
    var q = want[j].split('|'), res = await api.close(q[0], q[1]);
    if (res === 'closed'){ keep.push(want[j]); msgs.push('已關閉 ' + q[0] + ' ' + q[1] + ' 線上預約') }
    else if (res === 'already'){
      /* 另一筆包班已經擋了＝一樣算有擋；不是包班擋的（行政手動關的）就不記，之後不替別人打開 */
      if (!bbSlotOwner(q[0], q[1])) msgs.push(q[0] + ' ' + q[1] + ' 本來就關閉預約了');
    }
    else msgs.push('⚠️ ' + q[0] + ' ' + q[1] + ' 關閉預約失敗，請到今日排課手動按「關閉預約」');
  }
  rec.locked = keep;
  return msgs;
}

/* ── 頁面 ── */
async function renderBaoban(){
  var el = document.getElementById('bbRoot'); if (!el) return;
  if (!bbData || Date.now() - bbLoadedAt > 60000){
    if (!bbData) el.innerHTML = '<div class="empty">載入包班中…</div>';
    try { await bbLoad() } catch (e) { if (!bbData){ el.innerHTML = '<div class="empty">讀不到包班資料：' + bbEsc(e.message) + '</div>'; return } }
  }
  el.innerHTML = bbEdit ? bbFormHtml() : bbListHtml();
  if (bbEdit) bbBindForm();
}

function bbFlags(r){
  var f = [], dt = r.date ? bbDaysTo(r.date) : null;
  if (r.status === 'cancel') return f;
  if (r.finalBy && !r.finalDone && r.finalBy <= bbToday() && dt != null && dt >= 0) f.push(['b-red', '要確認最終人數']);
  if (dt != null && dt >= 0 && dt <= 3 && !r.prepMat) f.push(['b-red', '還沒備料']);
  if (dt != null && dt < 0 || r.status === 'done'){
    if (bbUnpaid(r) > 0) f.push(['b-red', '還有 ' + bbMoney(bbUnpaid(r)) + ' 沒收']);
    if (r.invNeed !== false && !r.invDone) f.push(['b-red', '發票還沒開']);
  } else if (r.payDue && r.payDue < bbToday() && bbUnpaid(r) > 0) f.push(['b-red', '過付款期限']);
  return f;
}
function bbCardHtml(r){
  var dt = r.date ? bbDaysTo(r.date) : null;
  var when = r.date ? bbMd(r.date) + (r.start ? ' ' + bbEsc(r.start) + (r.end ? '–' + bbEsc(r.end) : '') : '') : '日期未定';
  var tagSt = '<span class="badge ' + (r.status === 'ok' ? 'b-green' : r.status === 'cancel' ? 'b-gray' : 'b-gold') + '">' + (BB_STATUS[r.status] || '洽談中') + '</span>';
  var soon = dt == null || r.status === 'cancel' ? '' : dt === 0 ? '<b style="color:var(--red2)">今天</b>' : dt === 1 ? '<b style="color:var(--red2)">明天</b>' : dt > 0 ? '還有 ' + dt + ' 天' : '';
  var locked = bbArr(r.locked).filter(function(k){ return k.indexOf(bbSlash(r.date) + '|') === 0 }).map(function(k){ return k.split('|')[1] });
  return '<div class="bb-card" onclick="bbOpen(\'' + bbEsc(r.id) + '\')">' +
    '<div class="bb-when">' + when + (soon ? '<span class="bb-soon">' + soon + '</span>' : '') + '</div>' +
    '<div class="bb-org">' + bbEsc(r.org || '（未填單位）') + ' ' + tagSt +
      ' <span class="badge b-gray">' + BB_PLACE[bbPlace(r)] + '</span>' +
      (r.sessionTotal > 1 ? ' <span class="badge b-gray">第 ' + bbEsc(r.sessionNo || 1) + '／' + bbEsc(r.sessionTotal) + ' 堂</span>' : '') + '</div>' +
    '<div class="bb-sub">' + [bbPpl(r) ? bbPpl(r) + ' 人' : '', r.course, r.teacher ? '老師 ' + r.teacher : '', r.venue === 'out' ? r.place : '', bbNum(r.total) ? bbMoney(r.total) : '']
      .filter(Boolean).map(bbEsc).join('・') + '</div>' +
    (locked.length ? '<div class="bb-sub">🔒 已擋線上預約：' + bbEsc(locked.join('、')) + '</div>'
      : bbWants(r) ? '<div class="bb-sub">🔓 線上預約還開著' + (bbCloseAsk(r) === 'no' ? '（選了先不關）' : '（還沒決定要不要關）') + '</div>' : '') +
    (bbFlags(r).length ? '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">' + bbFlags(r).map(function(f){ return '<span class="badge ' + f[0] + '">' + bbEsc(f[1]) + '</span>' }).join('') + '</div>' : '') +
    bbCkLine(r) +
    '</div>';
}
function bbListHtml(){
  var all = bbList(), t = bbToday();
  var up = all.filter(function(r){ return r.status !== 'cancel' && (!r.date || r.date >= t) })
    .sort(function(a, b){ return String(a.date || '9999').localeCompare(String(b.date || '9999')) || String(a.start || '').localeCompare(String(b.start || '')) });
  var past = all.filter(function(r){ return up.indexOf(r) < 0 }).sort(function(a, b){ return String(b.date || '').localeCompare(String(a.date || '')) });
  var todo = past.filter(function(r){ return bbFlags(r).length });
  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">包班' +
    '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="bbData=null;renderBaoban()">↻ 重新讀取</button>' +
    '<button class="btn btn-gold btn-sm" onclick="bbNew()">＋ 新增包班</button></div>' +
    '<div class="hint" style="margin-bottom:12px">接到包班就先建一筆，日期、單位、人數、地點填了就能存，其他之後再補。' +
    '旗艦店的內場包班可以選要不要同步關閉線上預約，已確認才會真的關；今日排課那個時段也看得到、也能關，兩邊同步。當天會出現在今日排課最上面，早安簡報也會提前提醒。</div>';
  h += '<div class="sec-label">接下來的包班（' + up.length + '）</div>';
  h += up.length ? up.map(bbCardHtml).join('') : '<div class="empty" style="padding:24px">目前沒有排定的包班</div>';
  if (todo.length) h += '<div class="sec-label" style="margin-top:18px;color:var(--red2)">上完了還有事沒做完（' + todo.length + '）</div>' + todo.map(bbCardHtml).join('');
  var rest = past.filter(function(r){ return todo.indexOf(r) < 0 });
  if (rest.length) h += '<details class="tools-box"><summary><span class="t">過去和取消的包班（' + rest.length + '）</span></summary><div style="padding:0 14px 14px">' + rest.map(bbCardHtml).join('') + '</div></details>';
  return h + '</div>';
}

/* ── 表單 ── */
function bbNewRec(o){
  return Object.assign({ id:'bb' + Date.now().toString(36), _new:true, status:'talk', venue:'in', store:'flagship', date:'', start:'', end:'', sessionNo:1, sessionTotal:1,
    org:'', contact:'', phone:'', contactLine:'', contactEmail:'', siteContact:'', sitePhone:'',
    place:'', address:'', parking:'', equip:'',
    adults:'', kids:'', ages:'', finalBy:'', finalDone:false,
    course:'', size:'', pieces:'', materials:'', special:'',
    teacher:'', assistants:'', teacherFee:'', travelFee:'',
    pricePer:'', total:'', deposit:'', depositWay:'', depositDate:'', taxIncl:true, paid:'', payWay:'', payDue:'', payNote:'',
    invNeed:true, invDone:false, invTitle:'', taxId:'', invNo:'', invDate:'', invEmail:'', receiptNote:'',
    prepMat:false, prepPack:false, prepCar:false, links:'',
    photoDone:false, feedback:'', revisit:'', note:'', closeAsk:'', blockSlots:[], locked:[] }, o || {});
}
/* 今日排課的「🏫 包班」按鈕會帶當天日期過來 */
function bbNew(date){
  bbEdit = bbNewRec(date ? { date:date } : null);
  if (!document.getElementById('tab-baoban').classList.contains('active')) doSwitchTab('baoban'); else renderBaoban();
  window.scrollTo(0, 0);
}
function bbOpen(id){
  if (!bbData || !bbData[id]) return;
  bbEdit = bbNewRec(JSON.parse(JSON.stringify(bbData[id]))); delete bbEdit._new;
  if (window.doSwitchTab && !document.getElementById('tab-baoban').classList.contains('active')) doSwitchTab('baoban');
  else renderBaoban();
  window.scrollTo(0, 0);
}
/* 團班報價按「轉成包班」 */
function bbFromQuote(q){
  bbEdit = bbNewRec({ venue:q.venue === 'out' ? 'out' : 'in', adults:q.n || '', course:q.course || '', pricePer:q.per ? Math.round(q.per) : '',
    total:q.total ? Math.round(q.total) : '', note:q.note || '' });
  doSwitchTab('baoban'); window.scrollTo(0, 0);
}

function bbF(key, label, o){
  o = o || {}; var v = bbEdit[key], ty = o.type || 'text';
  var inp = ty === 'area' ? '<textarea id="bb-' + key + '" rows="' + (o.rows || 2) + '" placeholder="' + bbEsc(o.ph || '') + '">' + bbEsc(v) + '</textarea>'
    : '<input id="bb-' + key + '" type="' + ty + '"' + (o.num ? ' inputmode="numeric"' : '') + ' value="' + bbEsc(v) + '" placeholder="' + bbEsc(o.ph || '') + '">';
  return '<div class="fg' + (o.wide ? ' bb-wide' : '') + '"><label>' + label + '</label>' + inp + '</div>';
}
function bbChk(key, label){ return '<label class="bb-chk"><input type="checkbox" id="bb-' + key + '"' + (bbEdit[key] ? ' checked' : '') + '> ' + label + '</label>' }
function bbSec(title, body, open){ return '<details class="tools-box"' + (open ? ' open' : '') + '><summary><span class="t">' + title + '</span></summary><div class="bb-sec">' + body + '</div></details>' }
function bbFormHtml(){
  var e = bbEdit;
  var st = Object.keys(BB_STATUS).map(function(k){ return '<button type="button" class="store-btn' + (e.status === k ? ' active' : '') + '" data-st="' + k + '">' + BB_STATUS[k] + '</button>' }).join('');
  var vn = [['flagship', '旗艦店'], ['guotu', '國圖店'], ['out', '外派（去對方那裡）']].map(function(x){ return '<button type="button" class="store-btn' + (bbPlace(e) === x[0] ? ' active' : '') + '" data-vn="' + x[0] + '">' + x[1] + '</button>' }).join('');
  return '<div class="card"><div class="card-title">' + (e._new ? '新增包班' : '編輯包班：' + bbEsc(e.org)) + '</div>' +
    '<div class="sec-label">狀態</div><div class="store-tabs" id="bb-st">' + st + '</div>' +
    '<div class="sec-label">上課地點</div><div class="store-tabs" id="bb-vn">' + vn + '</div>' +
    '<div class="form-grid">' +
      bbF('date', '日期 *', { type:'date' }) + bbF('start', '開始', { type:'time' }) + bbF('end', '結束', { type:'time' }) +
      bbF('org', '對接單位 *', { ph:'例：○○國小、○○公司福委會' }) +
      bbF('adults', '大人人數', { num:1 }) + bbF('kids', '小孩人數', { num:1 }) +
      bbF('course', '上課內容 *', { ph:'例：流動畫杯墊' }) + bbF('teacher', '上課老師') + bbF('total', '總金額', { num:1, ph:'整場' }) + bbF('deposit', '訂金', { num:1, ph:'沒收訂金不辦' }) +
    '</div>' +
    '<div id="bb-slots"></div>' +
    bbSec('📍 地點', '<div class="form-grid">' + bbF('place', '上課地點', { ph:'外派填對方地點名稱' }) + bbF('address', '地址', { wide:1 }) +
      bbF('parking', '停車／進場方式', { wide:1 }) + bbF('equip', '現場設備', { wide:1, ph:'桌子、水源、投影…' }) + '</div>', e.venue === 'out') +
    bbSec('☎️ 聯絡人', '<div class="form-grid">' + bbF('contact', '單位對接人') + bbF('phone', '電話', { type:'tel' }) + bbF('contactLine', 'LINE') + bbF('contactEmail', 'Email', { type:'email' }) +
      bbF('siteContact', '當天現場聯絡人') + bbF('sitePhone', '現場聯絡電話', { type:'tel' }) + '</div>', !e.contact && !e.phone) +
    bbSec('🎨 課程與人數', '<div class="form-grid">' + bbF('ages', '年齡層', { ph:'例：國小三年級' }) + bbF('size', '尺寸') + bbF('pieces', '每人做幾件', { num:1 }) +
      bbF('sessionNo', '第幾堂', { num:1 }) + bbF('sessionTotal', '共幾堂', { num:1, ph:'系列課才填' }) + bbF('finalBy', '最終人數確認期限', { type:'date' }) +
      bbF('materials', '用料／要準備的東西', { type:'area', wide:1 }) + bbF('special', '特殊需求', { type:'area', wide:1, ph:'過敏、行動不便、要不要圍裙…' }) + '</div>' +
      bbChk('finalDone', '最終人數已確認')) +
    bbSec('👩‍🏫 人員', '<div class="form-grid">' + bbF('assistants', '助教') + bbF('teacherFee', '講師費', { num:1 }) + bbF('travelFee', '車馬費', { num:1 }) + '</div>') +
    bbSec('💰 收款', '<div class="form-grid">' + bbF('pricePer', '每人價', { num:1 }) + bbF('paid', '已收總額（含訂金）', { num:1, ph:'訂金＋尾款累計' }) +
      bbF('depositWay', '訂金付款方式', { ph:'匯款、現金…' }) + bbF('depositDate', '訂金收款日', { type:'date' }) +
      bbF('payWay', '付款方式', { ph:'匯款、現金、對方核銷流程…' }) + bbF('payDue', '付款期限', { type:'date' }) + bbF('payNote', '收款備註', { wide:1 }) + '</div>' +
      bbChk('taxIncl', '總金額含稅') + '<div class="hint" id="bb-unpaid"></div>') +
    bbSec('🧾 發票', bbChk('invNeed', '要開發票') + ' ' + bbChk('invDone', '發票已開') +
      '<div class="form-grid" style="margin-top:10px">' + bbF('invTitle', '發票抬頭') + bbF('taxId', '統編', { num:1 }) + bbF('invNo', '發票號碼') + bbF('invDate', '開立日期', { type:'date' }) +
      bbF('invEmail', '發票寄送 Email', { type:'email' }) + bbF('receiptNote', '收據／領據／匯款資料需求', { wide:1 }) + '</div>') +
    bbSec('📦 準備', bbChk('prepMat', '材料備齊') + ' ' + bbChk('prepPack', '打包完成') + ' ' + bbChk('prepCar', '出車安排好（外派）') +
      '<div class="form-grid" style="margin-top:10px">' + bbF('links', '相關連結', { type:'area', wide:1, ph:'報價單、合約、公文、採購單的雲端連結' }) + '</div>') +
    bbSec('✅ 結案', bbChk('photoDone', '作品已拍照') + '<div class="form-grid" style="margin-top:10px">' + bbF('feedback', '對方回饋', { type:'area', wide:1 }) + bbF('revisit', '回訪提醒日', { type:'date' }) + '</div>') +
    '<div class="form-grid" style="margin-top:14px">' + bbF('note', '備註', { type:'area', wide:1, rows:3 }) + '</div>' +
    '<div class="toolbar" style="margin-top:6px"><button class="btn btn-gold" id="bb-save">儲存</button><button class="btn btn-outline" id="bb-back">返回列表</button>' +
      (e._new ? '' : '<button class="btn btn-del" id="bb-del" style="margin-left:auto">刪除</button>') + '</div>' +
    (e.by ? '<div class="hint" style="margin-top:8px">' + bbEsc(e.by) + ' 建立' + (e.updatedBy ? '・最後由 ' + bbEsc(e.updatedBy) + ' 修改 ' + bbEsc(String(e.updatedAt || '').slice(0, 16).replace('T', ' ')) : '') + '</div>' : '') +
    '</div>';
}
var BB_TEXT = ['date','start','end','org','adults','kids','course','teacher','total','deposit','depositWay','depositDate','place','address','parking','equip','contact','phone','contactLine','contactEmail','siteContact','sitePhone',
  'ages','size','pieces','sessionNo','sessionTotal','finalBy','materials','special','assistants','teacherFee','travelFee','pricePer','paid','payWay','payDue','payNote',
  'invTitle','taxId','invNo','invDate','invEmail','receiptNote','links','feedback','revisit','note'];
var BB_CHK = ['finalDone','taxIncl','invNeed','invDone','prepMat','prepPack','prepCar','photoDone'];
function bbReadForm(){
  BB_TEXT.forEach(function(k){ var x = document.getElementById('bb-' + k); if (x) bbEdit[k] = x.value.trim() });
  BB_CHK.forEach(function(k){ var x = document.getElementById('bb-' + k); if (x) bbEdit[k] = x.checked });
  /* 選「先不關」時勾選框不在畫面上，不要把原本的時段洗掉 */
  if (document.querySelector('#bb-slots input[data-sl]')) bbEdit.blockSlots = [].map.call(document.querySelectorAll('#bb-slots input[data-sl]:checked'), function(x){ return x.dataset.sl });
}
/* 內場：列出那天的時段給人勾，預設勾跟上課時間重疊的 */
var bbSlotsTouched = false;
async function bbDrawSlots(){
  var box = document.getElementById('bb-slots'); if (!box) return;
  var e = bbEdit;
  if (e.venue === 'in' && e.store === 'guotu'){ box.innerHTML = '<div class="hint" style="margin:6px 0 10px">國圖店沒有線上預約，不用關時段。</div>'; return }
  if (e.venue !== 'in' || !e.date || !window.bkBbApi){ box.innerHTML = ''; return }
  var d = bbSlash(e.date), slots = await window.bkBbApi.slotsOn(d);
  if (!bbEdit || bbEdit !== e) return;
  var sel = bbArr(e.blockSlots), auto = bbAutoSlots(slots, e.start, e.end), ask = bbCloseAsk(e);
  if (!bbSlotsTouched && !sel.length) sel = auto;
  var hint = e.status === 'cancel' ? '已取消，不會關，之前關的會還原。'
    : (e.status !== 'ok' && e.status !== 'done') ? '現在是「' + (BB_STATUS[e.status] || '') + '」，選了也要改成「已確認」存檔才會真的關。'
    : ask === 'yes' ? '存檔後這些時段客人就約不到了（已經約好的人不受影響）。'
    : ask === 'no' ? '存檔後不會關，之前關的會還原。之後也可以在今日排課關。'
    : '還沒選的話，存檔時會再問你一次。';
  box.innerHTML = '<div class="bb-slotbox"><div class="sec-label" style="margin-bottom:6px">要不要同步關閉這個時間的線上預約？' +
      (auto.length ? '（' + bbEsc(auto.join('、')) + '）' : '') + '</div>' +
    '<div class="store-tabs" style="margin-bottom:8px">' + [['yes', '🔒 同步關閉'], ['no', '先不關']].map(function(x){
      return '<button type="button" class="store-btn' + (ask === x[0] ? ' active' : '') + '" data-ask="' + x[0] + '">' + x[1] + '</button>' }).join('') + '</div>' +
    (ask === 'yes' ? '<div>' + slots.map(function(sl){ return '<label class="bb-chk"><input type="checkbox" data-sl="' + bbEsc(sl) + '"' + (sel.indexOf(sl) >= 0 ? ' checked' : '') + '> ' + bbEsc(sl) + '</label>' }).join(' ') + '</div>' : '') +
    '<div class="hint">' + hint + '</div></div>';
  box.querySelectorAll('input[data-sl]').forEach(function(x){ x.onchange = function(){ bbSlotsTouched = true } });
  box.querySelectorAll('[data-ask]').forEach(function(x){ x.onclick = function(){ bbReadForm(); bbEdit.closeAsk = x.dataset.ask; bbDrawSlots() } });
}
function bbBindForm(){
  bbSlotsTouched = false;   // 只有這次真的點過勾選框才算手動，改時間時才會重新帶整個下午
  function tabs(id, attr, key){
    document.getElementById(id).onclick = function(ev){
      var b = ev.target.closest('button'); if (!b) return;
      bbReadForm();
      if (key === 'venue'){ var p = b.dataset[attr]; bbEdit.venue = p === 'out' ? 'out' : 'in'; if (p !== 'out') bbEdit.store = p }
      else bbEdit[key] = b.dataset[attr];
      this.querySelectorAll('button').forEach(function(x){ x.classList.toggle('active', x === b) });
      bbDrawSlots();
    };
  }
  tabs('bb-st', 'st', 'status'); tabs('bb-vn', 'vn', 'venue');
  ['date', 'start', 'end'].forEach(function(k){ document.getElementById('bb-' + k).addEventListener('change', function(){
    bbReadForm(); if (!bbSlotsTouched) bbEdit.blockSlots = [];
    bbDrawSlots() }) });
  function unpaid(){
    var t = bbNum(document.getElementById('bb-total').value), p = bbNum(document.getElementById('bb-paid').value);
    document.getElementById('bb-unpaid').textContent = t ? (t - p > 0 ? '還沒收：' + bbMoney(t - p) : '已收齊') : '';
  }
  ['bb-total', 'bb-paid'].forEach(function(id){ document.getElementById(id).addEventListener('input', unpaid) }); unpaid();
  document.getElementById('bb-back').onclick = function(){ bbEdit = null; renderBaoban() };
  document.getElementById('bb-save').onclick = bbSave;
  var del = document.getElementById('bb-del'); if (del) del.onclick = bbDelete;
  bbDrawSlots();
}
async function bbSave(){
  if (bbBusy) return;
  bbReadForm();
  var e = bbEdit;
  if (!e.date && e.status !== 'talk') return alert('請填日期');
  if (!e.org) return alert('請填對接單位');
  if (bbNum(e.deposit) > bbNum(e.paid)) e.paid = String(bbNum(e.deposit));   // 已收一定包含訂金
  if (e.status === 'ok' && bbNum(e.total) && !bbNum(e.deposit) && !confirm('這筆還沒填訂金（沒收訂金不辦活動）。確定要設成「已確認」？')) return;
  /* 已確認還沒決定要不要關 → 問一次，不替他決定 */
  if (window.bkBbApi && bbWants(e) && !bbCloseAsk(e)){
    var autoNow = bbAutoSlots(await window.bkBbApi.slotsOn(bbSlash(e.date)), e.start, e.end);
    if (autoNow.length && confirm(bbSlash(e.date) + ' ' + autoNow.join('、') + ' 有包班，要同步關閉這個時間的線上預約嗎？\n\n按「確定」關閉，按「取消」先不關（之後在這裡或今日排課都能再關）。')){
      e.closeAsk = 'yes'; e.blockSlots = autoNow;
    } else e.closeAsk = 'no';
  }
  if (window.bkBbApi && bbWants(e) && bbCloseAsk(e) === 'yes' && !bbArr(e.blockSlots).length &&
      !confirm('選了同步關閉，但沒有勾時段，客人還是可以線上約這天。確定這樣存？')) return;
  /* 新擋的時段如果已經有客人約了，先提醒 */
  if (window.bkBbApi && bbWantKeys(e).length){
    var had = bbArr((bbData[e.id] || {}).locked), warn = [];
    for (var i = 0; i < e.blockSlots.length; i++){
      var sl = e.blockSlots[i]; if (had.indexOf(bbSlash(e.date) + '|' + sl) >= 0) continue;
      try { var bk = await window.bkBbApi.booked(bbSlash(e.date), sl);
        if (bk.length) warn.push(sl + '：' + bk.map(function(b){ return b.name + ' ' + b.people + '位' }).join('、')) } catch (x) { warn.push(sl + '：查不到有沒有客人約，請自己到今日排課看一下') }
    }
    if (warn.length && !confirm('這些時段請先確認，已經約的客人擋掉之後還是會來：\n\n' + warn.join('\n') + '\n\n確定要包班擋這些時段嗎？（記得跟客人改時間）')) return;
  }
  bbBusy = true; var btn = document.getElementById('bb-save'); btn.disabled = true; btn.textContent = '儲存中…';
  try {
    var now = new Date(Date.now() + 288e5).toISOString().slice(0, 16);
    if (e._new){ e.by = bbBy(); e.createdAt = now } else { e.updatedBy = bbBy(); e.updatedAt = now }
    /* locked 以雲端為準，別的分頁可能剛改過 */
    /* 讀不到就整個不存（會跳「儲存失敗」）：拿舊資料蓋回去，會洗掉別人剛做的核銷 */
    e.locked = bbArr(await (await staffDb(BB_URL + '/groupClasses/' + e.id + '/locked.json')).json());
    var fc = await (await staffDb(BB_URL + '/groupClasses/' + e.id + '/checkout.json')).json(); if (fc) e.checkout = fc; else delete e.checkout;
    await bbPut(e);                       // 先存資料，擋名額失敗也不會丟掉填的東西
    var msgs = await bbSyncLock(e);
    await bbPut(e);
    bbEdit = null; renderBaoban();
    if (window.bkBbApi) window.bkBbApi.render();
    if (bbInFlag(e) && e.status === 'talk' && e.date) msgs.push('現在是「洽談中」，時段還沒關。談定後改成「已確認」存檔才能關閉線上預約。');
    if (msgs.length) alert('已儲存。\n\n' + msgs.join('\n'));
  } catch (x) {
    alert('儲存失敗：' + x.message + '\n請檢查網路後再按一次。');
  } finally { bbBusy = false; if (document.getElementById('bb-save')){ btn.disabled = false; btn.textContent = '儲存' } }
}
async function bbDelete(){
  var e = bbEdit;
  if ((bbData[e.id] || {}).checkout) return alert('這筆包班已經核銷了。要刪除的話，請先到「每日填寫」把那筆核銷紀錄刪掉。');
  if (!confirm('刪除「' + (e.org || '這筆包班') + '」？刪了就找不回來。\n只是沒成交的話，改成「取消」比較好，之後還查得到。')) return;
  bbBusy = true;
  try {
    e.status = 'cancel';
    var msgs = await bbSyncLock(e);       // 先把擋掉的時段還原
    var r = await staffDb(BB_URL + '/groupClasses/' + e.id + '.json', { method:'DELETE' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    delete bbData[e.id]; bbEdit = null; renderBaoban();
    if (window.bkBbApi) window.bkBbApi.render();
    if (msgs.length) alert(msgs.join('\n'));
  } catch (x) { alert('刪除失敗：' + x.message) } finally { bbBusy = false }
}

/* 當天橫幅：這筆包班的線上預約現在到底關了沒 */
function bbDayLockLine(r, dateStr){
  var api = window.bkBbApi;
  if (!api || !bbInFlag(r) || (r.status !== 'ok' && r.status !== 'done')) return '';
  var use = bbSlotsOf(r, api.slotsNow(dateStr)); if (!use.length) return '';
  var shut = use.filter(function(s){ return api.isClosed(dateStr, s) }), open = use.filter(function(s){ return shut.indexOf(s) < 0 });
  return '<div style="font-size:13px;font-weight:700;color:' + (open.length ? '#B23A30' : '#1F7A4D') + '">' +
    (shut.length ? '🔒 已關閉預約：' + bbEsc(shut.join('、')) + (open.length ? '　' : '') : '') +
    (open.length ? '🔓 線上預約還開著：' + bbEsc(open.join('、')) + '，要關的話按下面該時段的「關閉預約」' : '') + '</div>';
}
/* ── 今日排課最上面：跟「寄送」一樣常駐一條，列出還沒上的包班（旗艦店＋外派，國圖店不放），點標題收合；
   正在看的那天有包班，另外列詳細（時間、聯絡人、備料、線上預約關了沒）。2026-11-27 ── */
var bbUpOpen = true;
function bbToggleUp(){ bbUpOpen = !bbUpOpen; if (window.bkBbApi) window.bkBbApi.render() }
/* 接下來的包班（不含正在看的那天）。今日排課上方的「包班」方塊用這個算數字。2026-11-29 */
function bbUpList(dateStr){
  if (!bbData) return [];
  var d = String(dateStr).replace(/\//g, '-'), t = bbToday();
  return bbList().filter(function(r){ return r.status !== 'cancel' && bbPlace(r) !== 'guotu' && (!r.date || r.date >= t) && r.date !== d })
    .sort(function(a, b){ return String(a.date || '9999').localeCompare(String(b.date || '9999')) || String(a.start || '').localeCompare(String(b.start || '')) });
}
/* 方塊上要顯示的摘要：幾筆、最近一筆、要不要標紅（今天明天、7 天內已確認還沒備料） */
function bbUpInfo(dateStr){
  var up = bbUpList(dateStr), n = up[0] || null, dt = n && n.date ? bbDaysTo(n.date) : null;
  var warn = up.some(function(r){ var x = r.date ? bbDaysTo(r.date) : null;
    return x != null && (x <= 1 || (r.status === 'ok' && x <= 7 && !r.prepMat)) });
  return { n: up.length, warn: warn,
    next: n ? (n.date ? bbMd(n.date) : '日期未定') + ' ' + (n.org || '') : '',
    when: dt == null ? '' : dt === 0 ? '今天' : dt === 1 ? '明天' : dt + ' 天後' };
}
/* part：'day' 只畫正在看的那天、'up' 只畫接下來的清單（給方塊展開用，不含標題）；不帶就跟以前一樣兩段都畫 */
function bbDayHtml(dateStr, isToday, part){
  if (!bbData) return '';
  var d = String(dateStr).replace(/\//g, '-'), t = bbToday();
  /* 今日排課是旗艦店的，國圖店的包班不放這裡（到包班分頁看） */
  var mine = bbList().filter(function(r){ return r.status !== 'cancel' && bbPlace(r) !== 'guotu' });
  var on = part === 'up' ? [] : mine.filter(function(r){ return r.date === d })
    .sort(function(a, b){ return String(a.start || '').localeCompare(String(b.start || '')) });
  var up = part === 'day' ? [] : bbUpList(dateStr);
  if (!on.length && !up.length) return '';
  if (part === 'up') return up.map(function(r){
    var dt = r.date ? bbDaysTo(r.date) : null;
    var soon = dt == null ? '日期未定' : dt === 0 ? '<b class="bk-shred">今天</b>' : dt === 1 ? '<b class="bk-shred">明天</b>' : '還有 ' + dt + ' 天';
    return '<div class="bk-prow" onclick="bbOpen(\'' + bbEsc(r.id) + '\')" style="cursor:pointer"><span>' +
      '<b>' + bbEsc(r.date ? bbMd(r.date) : '') + ' ' + bbEsc((r.start || '') + (r.end ? '–' + r.end : '')) + ' ' + bbEsc(r.org) + '</b>　' + soon +
      '<small>' + [BB_PLACE[bbPlace(r)], BB_STATUS[r.status] || '', bbPpl(r) ? bbPpl(r) + ' 人' : '', r.course,
        r.teacher ? '老師 ' + r.teacher : '', r.venue === 'out' ? (r.place || r.address) : ''].filter(Boolean).map(bbEsc).join('・') +
      (r.status === 'ok' && dt != null && dt <= 7 && !r.prepMat ? '・<b class="bk-shred">還沒備料</b>' : '') + '</small></span>' +
      '<span class="bk-pgo">›</span></div>';
  }).join('');
  /* 彈窗外也會用到，顏色寫死不用 --bk 變數 */
  var row = 'padding:6px 0;border-top:1px dashed #E2D4AA;cursor:pointer';
  return '<div style="background:#F4EEDD;border:1px solid #D9C48A;border-radius:12px;padding:10px 14px;margin-bottom:10px">' +
    (on.length ? '<div style="font-weight:700;color:#7A5A12;margin-bottom:4px">🏫 這天有包班</div>' + on.map(function(r){
      return '<div style="' + row + '" onclick="bbOpen(\'' + bbEsc(r.id) + '\')">' +
        '<b>' + bbEsc((r.start || '') + (r.end ? '–' + r.end : '')) + ' ' + bbEsc(r.org) + '</b>　' + BB_PLACE[bbPlace(r)] + '・' + bbPpl(r) + ' 人' +
        (r.status === 'talk' ? '・洽談中' : '') +
        '<div style="font-size:13px;color:#6b665e">' + [r.course, r.teacher ? '老師 ' + r.teacher : '', r.venue === 'out' ? (r.place || r.address) : '',
          r.siteContact ? '現場 ' + r.siteContact + ' ' + (r.sitePhone || '') : (r.contact ? '對接 ' + r.contact + ' ' + (r.phone || '') : ''),
          r.prepMat ? '已備料' : '⚠️ 還沒備料'].filter(Boolean).map(bbEsc).join('・') + '</div>' + bbDayLockLine(r, dateStr) + bbCkLine(r) + '</div>';
    }).join('') : '') +
    (up.length ? '<div style="font-weight:700;color:#7A5A12;cursor:pointer;margin-top:' + (on.length ? 10 : 0) + 'px" onclick="bbToggleUp()">' +
      (bbUpOpen ? '▼' : '▶') + ' 🏫 接下來的包班：' + up.length + ' 筆</div>' +
      (!bbUpOpen ? '' : up.map(function(r){
        var dt = r.date ? bbDaysTo(r.date) : null;
        var soon = dt == null ? '日期未定' : dt === 0 ? '<b style="color:#B23A30">今天</b>' : dt === 1 ? '<b style="color:#B23A30">明天</b>' : '還有 ' + dt + ' 天';
        return '<div style="' + row + '" onclick="bbOpen(\'' + bbEsc(r.id) + '\')">' +
          '<b>' + bbEsc(r.date ? bbMd(r.date) : '') + ' ' + bbEsc((r.start || '') + (r.end ? '–' + r.end : '')) + ' ' + bbEsc(r.org) + '</b>　' + soon +
          '<div style="font-size:13px;color:#6b665e">' + [BB_PLACE[bbPlace(r)], BB_STATUS[r.status] || '', bbPpl(r) ? bbPpl(r) + ' 人' : '', r.course,
            r.teacher ? '老師 ' + r.teacher : '', r.venue === 'out' ? (r.place || r.address) : ''].filter(Boolean).map(bbEsc).join('・') +
          (r.status === 'ok' && dt != null && dt <= 7 && !r.prepMat ? '・⚠️ 還沒備料' : '') + '</div></div>';
      }).join('')) : '') +
    '</div>';
}

/* ══ 包班核銷 ══
   寫一筆 otto2-2026/deductions/{包班id}：固定用包班 id 當 key，重按或修正都是覆蓋同一筆，不會變兩筆。
   每位老師三選一：人次獎金／講師費（併薪水）／當場現金；拿講師費或現金的不算人次（老闆定的）。
   併薪水的講師費和人次直接寫進每日填寫（S.daily 一筆帶 bbId 的紀錄），不用再按「新增本次紀錄」。
   實收金額以業績系統為準，這裡不寫收款紀錄，避免現金流算兩次。 */
var BB_ROLE = { master:['主教', 2000], assist:['助教', 1500], junior:['小老師', 1000] };
var BB_MODE = { count:'算人次（$80）', lec:'講師費', cash:'當場現金' };
var BB_WAYS = { cash:'現金', linepay:'LINE Pay', card:'刷卡', transfer:'匯款' };
var bbCk = null;

function bbCkLine(r){
  var c = r.checkout;
  if (!c && !((r.status === 'ok' || r.status === 'done') && r.date && r.date <= bbToday())) return '';
  return '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px">' +
    (c ? '<span class="badge b-green">已核銷</span><span style="font-size:13px">' + c.people + ' 位・' + bbMoney(c.total) + '</span>' : '') +
    '<button type="button" class="btn btn-sm ' + (c ? 'btn-outline' : 'btn-gold') + '" onclick="event.stopPropagation();bbCheckout(\'' + bbEsc(r.id) + '\')">' + (c ? '修正核銷' : '核銷') + '</button></div>';
}
function bbCkTeachers(){ return getTeachers(bbPlace(bbCk.r) === 'guotu' ? 'guotu' : 'flagship') }
function bbCkFee(name, role){
  var t = bbCkTeachers().filter(function(x){ return x.name === name })[0];
  var rate = t && t.lecRate !== undefined && t.lecRate !== '' ? parseFloat(t.lecRate) : 1;   // 跟薪資 calcSalary 同一套
  return Math.round(BB_ROLE[role][1] * rate);
}
function bbWayOpts(cur){
  return Object.keys(BB_WAYS).map(function(k){ return '<option value="' + k + '"' + (cur === k || cur === BB_WAYS[k] ? ' selected' : '') + '>' + BB_WAYS[k] + '</option>' }).join('');
}
function bbCheckout(id){
  var r = bbData && bbData[id]; if (!r) return;
  var c = r.checkout || null;
  var prevPaid = Math.max(0, bbNum(r.paid) - (c ? bbNum(c.received) : 0));
  var total = c ? c.total : bbNum(r.total);
  var deposit = c && c.deposit != null ? c.deposit : (bbNum(r.deposit) || prevPaid);
  var lecs = c ? bbArr(c.lecs).map(function(l){
    var o = Object.assign({}, l);
    if (!o.mode) o.mode = o.role === 'none' ? 'count' : o.pay === 'cash' ? 'cash' : 'lec';   // 第一版的紀錄
    if (!BB_ROLE[o.role]) o.role = 'assist';
    return o;
  }) : [{ name:'', mode:'lec', role:'master' }];
  bbCk = { r:r, prevPaid:prevPaid, lecs:lecs };
  var m = document.getElementById('bbMask');
  if (!m){ m = document.createElement('div'); m.id = 'bbMask'; m.className = 'bk-mask'; document.body.appendChild(m) }
  function f(id2, label, v){ return '<div class="bk-f"><label>' + label + '</label><input id="' + id2 + '" inputmode="numeric" value="' + bbEsc(v) + '"></div>' }
  function way(id2, label, v){ return '<div class="bk-f"><label>' + label + '</label><select id="' + id2 + '">' + bbWayOpts(v) + '</select></div>' }
  m.innerHTML = '<div class="bk-sheet"><h3>' + (c ? '修正' : '') + '包班核銷</h3>' +
    '<div class="bk-sh2">' + bbEsc(bbMd(r.date) + ' ' + (r.org || '') + '・' + (r.course || '')) + '</div>' +
    '<div class="bk-f2">' + f('bbk-a', '實到大人', c ? c.adults : bbNum(r.adults)) + f('bbk-k', '實到小孩', c ? c.kids : bbNum(r.kids)) + '</div>' +
    f('bbk-total', '整場金額（算當天營收）', total) +
    '<div class="bk-f2">' + f('bbk-dep', '訂金（已收）', deposit) + way('bbk-depway', '訂金付款方式', r.depositWay || 'transfer') + '</div>' +
    '<div class="bk-f2">' + f('bbk-recv', '現場收', c ? c.received : Math.max(0, total - Math.max(prevPaid, deposit))) + way('bbk-way', '現場付款方式', c ? c.way : 'cash') + '</div>' +
    '<div id="bbk-bal" style="font-size:13px;color:#948e83;margin:-6px 0 12px"></div>' +
    '<div class="bk-f"><label>老師' + (r.teacher ? '（預排：' + bbEsc(r.teacher) + '）' : '') + '</label><div id="bbk-lecs"></div><button type="button" class="btn btn-outline btn-sm" id="bbk-add">＋ 加一位老師</button></div>' +
    '<div style="display:flex;gap:10px;margin-top:16px"><button type="button" class="btn btn-outline" id="bbk-x">取消</button>' +
    '<button type="button" class="btn btn-gold" id="bbk-ok" style="flex:1">' + (c ? '確認修正' : '確認核銷') + '</button></div></div>';
  m.classList.add('on');
  function bal(){
    var v = function(i){ return bbNum(document.getElementById(i).value) };
    var left = v('bbk-total') - Math.max(prevPaid, v('bbk-dep')) - v('bbk-recv');
    document.getElementById('bbk-bal').textContent = left > 0 ? '收完還差 ' + bbMoney(left) : left < 0 ? '比整場金額多收 ' + bbMoney(-left) : '款項收齊';
  }
  ['bbk-total', 'bbk-dep', 'bbk-recv'].forEach(function(i){ document.getElementById(i).oninput = bal });
  bal();
  document.getElementById('bbk-x').onclick = function(){ m.classList.remove('on') };
  document.getElementById('bbk-add').onclick = function(){ bbCk.lecs.push({ name:'', mode:'count', role:'assist' }); bbCkDraw() };
  document.getElementById('bbk-ok').onclick = bbCkSave;
  ['bbk-a', 'bbk-k'].forEach(function(i){ document.getElementById(i).oninput = bbCkDraw });
  bbCkDraw();
}
/* 沒手動改過的人次＝實到人數扣掉手動填的，平分給其他「算人次」的老師 */
function bbCkCounts(){
  var people = bbNum(document.getElementById('bbk-a').value) + bbNum(document.getElementById('bbk-k').value);
  var cs = bbCk.lecs.filter(function(l){ return l.mode === 'count' });
  var auto = cs.filter(function(l){ return !l.manual });
  var used = cs.reduce(function(s, l){ return s + (l.manual ? bbNum(l.count) : 0) }, 0);
  auto.forEach(function(l){ l.count = Math.round(Math.max(0, people - used) / auto.length * 100) / 100 });
}
function bbCkDraw(){
  var box = document.getElementById('bbk-lecs'), known = bbCkTeachers().map(function(t){ return t.name });
  bbCk.lecs.forEach(function(l){
    l.other = l.other || !!(l.name && known.indexOf(l.name) < 0);
    if (l.other) l.mode = 'cash';                                  // 外聘不在薪資名單，只能付現
    if (l.mode === 'lec') l.fee = bbCkFee(l.name, l.role);         // 併薪水的金額由薪資算法決定，不給改
    else if (l.mode === 'cash' && l.fee == null) l.fee = bbCkFee(l.name, l.role);
  });
  bbCkCounts();
  function opts(list, cur){ return list.map(function(o){ return '<option value="' + bbEsc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + bbEsc(o[1]) + '</option>' }).join('') }
  function cell(h){ return '<div class="bk-f" style="margin-bottom:8px">' + h + '</div>' }
  box.innerHTML = bbCk.lecs.map(function(l, i){
    return '<div data-i="' + i + '" style="border:1px solid #e2ddd2;border-radius:10px;padding:10px 10px 2px;margin-bottom:8px">' +
      '<div class="bk-f2">' + cell('<select data-k="name">' + opts([['', '選老師']].concat(known.map(function(n){ return [n, n] }), [['__o', '外聘（自己填）']]), l.other ? '__o' : l.name) + '</select>') +
        cell('<select data-k="mode">' + opts((l.other ? ['cash'] : Object.keys(BB_MODE)).map(function(k){ return [k, BB_MODE[k]] }), l.mode) + '</select>') + '</div>' +
      (l.other ? cell('<input data-k="oname" placeholder="外聘老師姓名" value="' + bbEsc(l.name) + '">') : '') +
      (l.mode === 'count'
        ? '<div class="bk-f2">' + cell('<label>人次</label><input data-k="count" inputmode="decimal" value="' + l.count + '">') + '</div>'
        : '<div class="bk-f2">' + cell('<select data-k="role">' + opts(Object.keys(BB_ROLE).map(function(k){ return [k, BB_ROLE[k][0]] }), l.role) + '</select>') +
            cell('<input data-k="fee" inputmode="numeric" value="' + l.fee + '"' + (l.mode === 'lec' ? ' disabled' : '') + '>') + '</div>') +
      (bbCk.lecs.length > 1 ? '<button type="button" class="btn btn-del btn-sm" data-del style="margin-bottom:8px">移除</button>' : '') + '</div>';
  }).join('');
  [].forEach.call(box.children, function(row){
    var i = +row.dataset.i, l = bbCk.lecs[i];
    [].forEach.call(row.querySelectorAll('[data-k]'), function(x){
      var k = x.dataset.k;
      if (k === 'oname') x.oninput = function(){ l.name = x.value.trim() };
      else if (k === 'fee') x.oninput = function(){ l.fee = bbNum(x.value) };
      else if (k === 'count') x.onchange = function(){ l.count = bbNum(x.value); l.manual = true; bbCkDraw() };
      else x.onchange = function(){
        if (k === 'name'){ var o = x.value === '__o'; l.name = o ? '' : x.value; if (l.other && !o) l.mode = 'lec'; l.other = o }
        else l[k] = x.value;
        delete l.fee; bbCkDraw();
      };
    });
    var d = row.querySelector('[data-del]'); if (d) d.onclick = function(){ bbCk.lecs.splice(i, 1); bbCkDraw() };
  });
}
/* 每日填寫裡這筆包班的紀錄：先清掉舊的（修正、刪除都走這裡），log 有給就再寫一筆。
   id 每次都換新：刪除墓碑是認 id 的，沿用舊 id 的話別的裝置會把新的這筆也當成刪掉的 */
function bbDaily(bbId, log){
  Object.keys(S.daily || {}).forEach(function(k){
    var es = S.daily[k] && S.daily[k].entries; if (!es) return;
    for (var i = es.length - 1; i >= 0; i--) if (es[i] && es[i].bbId === bbId){ tombstoneMark('daily.' + k + '.entries', es[i]); es.splice(i, 1) }
  });
  if (!log) return;
  var store = log.dept === '國圖' ? 'guotu' : 'flagship', teachers = {};
  var byName = {}; getTeachers(store).forEach(function(t){ byName[t.name] = t });
  log.lecs.forEach(function(l){
    var t = byName[l.name]; if (!t || l.mode === 'cash') return;
    var x = { count:0, bbCount:0, outsideCount:0, campCount:0, master:0, assist:0, junior:0, note:'包班', sales:0, trainingFee:0, hq:0 };
    if (l.mode === 'lec') x[l.role] = 1; else x.count = x.bbCount = l.count;   // 包班人次每人次 $80，外派的也算
    teachers[t.id] = x;
  });
  if (!Object.keys(teachers).length) return;
  var key = dayKey(store, log.date.slice(0, 7).replace('/', '-'), log.day);
  if (!S.daily[key]) S.daily[key] = { entries:[] };
  if (!S.daily[key].entries) S.daily[key].entries = [];
  S.daily[key].entries.push({ id:'bb_' + bbId + '_' + Date.now(), bbId:bbId, time:'包班', newCust:0, oldCust:0, note:log.customer, teachers:teachers });
}
async function bbCkSave(){
  if (bbBusy) return;
  var r = bbCk.r, v = function(id){ return bbNum(document.getElementById(id).value) };
  var adults = v('bbk-a'), kids = v('bbk-k'), total = v('bbk-total'), received = v('bbk-recv'), way = document.getElementById('bbk-way').value;
  var deposit = v('bbk-dep'), depWay = document.getElementById('bbk-depway').value;
  var lecs = bbCk.lecs.map(function(l){
    return l.mode === 'count' ? { name:l.name, mode:'count', count:l.count, manual:!!l.manual, fee:0 } : { name:l.name, mode:l.mode, role:l.role, fee:l.fee } });
  if (!(adults + kids > 0)) return alert('請填實到人數');
  if (total && !deposit) return alert('請填訂金（沒收訂金不辦活動）');
  if (lecs.some(function(l){ return !l.name })) return alert('有老師還沒選（或外聘沒填姓名）');
  if (lecs.some(function(l){ return lecs.filter(function(o){ return o.name === l.name }).length > 1 })) return alert('同一位老師填了兩次');
  var counted = lecs.reduce(function(s, l){ return s + (l.mode === 'count' ? l.count : 0) }, 0);
  if (counted > adults + kids + 0.05 && !confirm('分出去的人次 ' + counted + ' 比實到 ' + (adults + kids) + ' 位多，確定？')) return;
  if (!total && !confirm('整場金額是 $0，當天不會記營收。確定？')) return;
  var btn = document.getElementById('bbk-ok'); bbBusy = true; btn.disabled = true; btn.textContent = '處理中…';
  try {
    var now = new Date().toISOString(), date = bbSlash(r.date), people = adults + kids, before = Math.max(bbCk.prevPaid, deposit);
    var byWay = {}; if (received) byWay[way] = received;
    var log = { source:'baoban', bbId:r.id, date:date, month:+r.date.slice(5, 7), day:+r.date.slice(8, 10),
      dept:bbPlace(r) === 'guotu' ? '國圖' : '4F', out:r.venue === 'out',
      customer:'🏫 ' + (r.org || '包班'), phone:r.phone || '', people:people, adults:adults, kids:kids,
      teacher:lecs.map(function(l){ return l.name }).join('、'), teachers:[], lecs:lecs,
      total:total, courseAmt:total, courseRev:total, coursePay:way, byWay:byWay,
      depositAmt:before, depositWay:depWay, addons:[],
      items:r.course || '包班', courses:[{ name:r.course || '包班', spec:'包班', qty:people }],
      by:bbBy(), at:now, voided:false };
    var res = await staffDb(BB_URL + '/deductions/' + r.id + '.json', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(log) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var patch = { status:'done', paid:before + received, deposit:deposit, depositWay:depWay,
      checkout:{ adults:adults, kids:kids, people:people, total:total, deposit:deposit, received:received, way:way, lecs:lecs, by:log.by, at:now } };
    res = await staffDb(BB_URL + '/groupClasses/' + r.id + '.json', { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify(patch) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    Object.assign(r, patch);
    document.getElementById('bbMask').classList.remove('on');
    bbDaily(r.id, log);
    var saved = await saveNow();
    try {   // 資料已經寫好了，畫面重整出錯不能報成「核銷失敗」
      Object.keys(dedCache).forEach(function(k){ delete dedCache[k] });
      if (log.dept === '4F') await recalcDayRevenue(date);   // 那天營收存過的話跟著重算
      if (window.bkBbApi) window.bkBbApi.render();
      if (document.getElementById('tab-baoban').classList.contains('active')) renderBaoban();
      if (document.getElementById('ded-box')) renderDayForm();
    } catch (x) { console.error(x) }
    alert('已核銷。\n' + (saved ? '併薪水的講師費和人次已經記進 ' + date + ' 的每日填寫。' : '⚠️ 薪資紀錄還沒存上雲端（只在這台），請按右上角「立即存檔」。') +
      (received ? '\n現場收的 ' + bbMoney(received) + ' 記得登到業績系統。' : ''));
  } catch (x) {
    alert('核銷失敗：' + x.message + '\n請檢查網路後再按一次（重按不會變兩筆）。');
  } finally { bbBusy = false; btn.disabled = false; btn.textContent = '確認核銷' }
}

/* 開頁先讀一次，今日排課才畫得出包班；之後每 5 分鐘更新 */
async function bbBoot(){
  try { await bbLoad(); if (window.bkBbApi) window.bkBbApi.render() } catch (e) {}
}
bbBoot();
setInterval(function(){ if (!bbEdit) bbBoot() }, 5 * 60000);
