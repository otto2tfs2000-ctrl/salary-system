/* ══════════════════════════════════════════════════════════
   📣 臉書追蹤（2026-12-09，旗艦店 Messenger）
   伺服器每天早上 7:30 把旗艦店臉書私訊整理一次（AI 判斷＋跟預約表比對），員工也可以在這裡按「重新整理」。
   這頁只讀、不會替任何人傳訊息：建議回覆給員工參考，要不要傳由人決定。
   資料一律透過伺服器 /staff/fb/*（otto2-booking-f9ef7 fbTrack/，不公開）。所有登入的員工都看得到。
   ══════════════════════════════════════════════════════════ */
var fbtData = null, fbtDays = 7, fbtPoll = null, fbtBusy = false, fbtMsg = '';
var FBT_RANGES = [[1, '最近 1 天'], [7, '最近 7 天'], [30, '最近 30 天'], [45, '最近 45 天']];
var FBT_TWD = 32;   /* 美金換台幣，只用來顯示大約花費 */

function fbtEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c] }) }
function fbtAgo(iso){
  var t = Date.parse(iso); if (!t) return '';
  var m = Math.floor((Date.now() - t) / 60000);
  if (m < 60) return Math.max(m, 1) + ' 分鐘前';
  if (m < 1440) return Math.floor(m / 60) + ' 小時前';
  return Math.floor(m / 1440) + ' 天前';
}
function fbtClock(iso){
  var t = Date.parse(iso); if (!t) return '還沒整理過';
  var d = new Date(t);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

async function renderFbTrack(){
  var el = document.getElementById('fbtrack-body'); if (!el) return;
  if (!fbtData) el.innerHTML = '<div class="empty">載入臉書追蹤中…</div>';
  await fbtLoad(true);
}
async function fbtLoad(quiet){
  var el = document.getElementById('fbtrack-body'); if (!el) return;
  try { fbtData = await staffApi('/staff/fb/track', {}) }
  catch (e) { if (!quiet || !fbtData) { el.innerHTML = '<div class="card" style="color:#a33">讀不到臉書追蹤：' + fbtEsc(e.message) + '<br><button class="btn btn-outline btn-sm" style="margin-top:8px" onclick="fbtData=null;renderFbTrack()">重試</button></div>' } return }
  fbtDraw();
  if (fbtData.running) fbtStartPoll();
}
function fbtStartPoll(){
  if (fbtPoll) return;
  fbtPoll = setInterval(async function(){
    try { fbtData = await staffApi('/staff/fb/track', {}) } catch (e) { return }
    fbtDraw();
    if (!fbtData.running) { clearInterval(fbtPoll); fbtPoll = null; fbtBusy = false }
  }, 3000);
}
async function fbtRefresh(){
  if (fbtBusy || (fbtData && fbtData.running)) return;
  fbtBusy = true; fbtMsg = '';
  try {
    var j = await staffApi('/staff/fb/refresh', { days: fbtDays });
    if (!j.started) { fbtMsg = j.error || '現在不能整理'; fbtBusy = false }
  } catch (e) { fbtMsg = e.message; fbtBusy = false }
  await fbtLoad(true);
  if (fbtData && fbtData.running) fbtStartPoll(); else fbtBusy = false;
}
function fbtSetDays(v){ fbtDays = Number(v) || 7; fbtDraw() }

/* 本月 AI 花費（台幣，約數） */
function fbtMonthCost(){
  var sp = (fbtData && fbtData.spend) || {}, now = new Date(), pre = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0'), usd = 0;
  Object.keys(sp).forEach(function(k){ if (k.indexOf(pre) === 0) usd += Number(sp[k]) || 0 });
  return usd * FBT_TWD;
}

function fbtDraw(){
  var el = document.getElementById('fbtrack-body'); if (!el || !fbtData) return;
  var meta = fbtData.meta || {}, running = !!fbtData.running, pr = fbtData.progress;
  var cutoff = Date.now() - fbtDays * 86400e3;
  var all = Object.keys(fbtData.items || {}).map(function(id){ return Object.assign({ id: id }, fbtData.items[id]) })
    .filter(function(x){ return x && Date.parse(x.updated) >= cutoff })
    .sort(function(a, b){ return String(b.updated).localeCompare(String(a.updated)) });
  var open = all.filter(function(x){ return !x.handled });
  var by = function(c){ return open.filter(function(x){ return x.cat === c }) };
  var done = all.filter(function(x){ return x.handled });

  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">📣 臉書追蹤・旗艦店' +
    '<span style="margin-left:auto"></span>' +
    '<select onchange="fbtSetDays(this.value)" style="padding:5px 8px;border-radius:8px;border:1px solid var(--border2)">' +
    FBT_RANGES.map(function(r){ return '<option value="' + r[0] + '"' + (r[0] === fbtDays ? ' selected' : '') + '>' + r[1] + '</option>' }).join('') + '</select>' +
    '<button class="btn btn-gold btn-sm" ' + (running || fbtBusy ? 'disabled' : '') + ' onclick="fbtRefresh()">↻ 重新整理</button></div>' +
    '<div class="muted" style="font-size:var(--fs-xs);line-height:1.8">' +
    '上次整理：' + fbtClock(meta.lastRun) + (meta.trigger === 'auto' ? '（每天早上自動）' : meta.trigger ? '（' + fbtEsc(String(meta.trigger).replace('staff:', '')) + ' 按的）' : '') +
    (meta.error ? '<br><b style="color:#a33">上次整理出錯：' + fbtEsc(meta.error) + '</b>' : '') +
    '<br>只讀不發：系統不會替你傳訊息，建議回覆給你參考，要不要傳由你決定。' +
    '<br>「找不到預約」不一定是漏登，客人可能用別的名字或電話登記，請先到預約表確認。' +
    '<br>本月 AI 整理費用約 NT$ ' + fbtMonthCost().toFixed(1) + '</div>';
  if (fbtMsg) h += '<div style="margin-top:8px;color:#a33;font-size:13px">' + fbtEsc(fbtMsg) + '</div>';
  if (running) {
    var pct = pr && pr.total ? Math.round(pr.done / pr.total * 100) : 0;
    h += '<div style="margin-top:10px;font-size:13px">⏳ ' + fbtEsc((pr && pr.phase) || '整理中') + (pr && pr.total ? '：' + pr.done + ' / ' + pr.total : '') +
      '<div style="height:8px;background:#eee;border-radius:5px;margin-top:5px;overflow:hidden"><div style="height:8px;width:' + pct + '%;background:var(--gold)"></div></div>' +
      '<div class="muted" style="margin-top:4px">整理中也可以先看下面，完成會自動更新。</div></div>';
  }
  h += '</div>';

  h += fbtSection('missed', '🔴 疑似漏登', '對話裡講好日期，預約表卻找不到人。先到預約表確認，真的沒登記就補登。', by('missed'), true);
  h += fbtSection('noReply', '🟠 有問沒回', '客人最後一句還沒被回。', by('noReply'), true);
  h += fbtSection('follow', '🟡 值得追蹤', '客人很想來（問了日期、人數），但還沒約定。', by('follow'), true);
  h += fbtSection('watch', '⚪ 觀察中', '問過價格或內容，沒有明確要約。', by('watch'), false);
  h += fbtSection('handled', '✅ 已處理', '同事按過「已處理」的。客人之後再傳新訊息，會自動回到上面。', done, false);
  if (!all.length) h += '<div class="card"><div class="empty">這個範圍內還沒有資料。按右上角「重新整理」開始整理。</div></div>';
  el.innerHTML = h;
}

function fbtSection(key, title, hint, list, openIt){
  if (!list.length && key !== 'missed') return '';
  var h = '<details class="card" ' + (openIt ? 'open' : '') + ' style="padding:0"><summary style="cursor:pointer;padding:14px 16px;font-weight:700;font-size:15px;list-style:none">' +
    title + '　<span style="font-weight:400;color:var(--text3)">' + list.length + ' 位</span></summary>' +
    '<div style="padding:0 16px 14px"><div class="muted" style="font-size:var(--fs-xs);margin-bottom:10px">' + hint + '</div>';
  if (!list.length) h += '<div class="muted">目前沒有，很好 👍</div>';
  list.forEach(function(x){ h += fbtCard(x) });
  return h + '</div></details>';
}

function fbtCard(x){
  var h = '<div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:10px;background:#fff">' +
    '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:15px">' + fbtEsc(x.name) + '</b>' +
    (x.intent ? '<span style="font-size:12px;border:1px solid var(--border2);border-radius:9px;padding:1px 8px">' + fbtEsc(x.intent) + '</span>' : '') +
    (x.bookedDate ? '<span style="font-size:12px;color:#a33;border:1px solid #e0a0a0;border-radius:9px;padding:1px 8px">講好 ' + fbtEsc(x.bookedDate) + '</span>' : '') +
    (x.people ? '<span style="font-size:12px" class="muted">' + x.people + ' 位</span>' : '') +
    '<span class="muted" style="margin-left:auto;font-size:12px">' + (x.lastFrom === 'customer' ? '客人 ' : '我們 ') + fbtAgo(x.lastAt || x.updated) + '</span></div>';
  if (x.summary) h += '<div style="margin-top:6px;font-size:13.5px;line-height:1.6">' + fbtEsc(x.summary) + '</div>';
  if (x.lastText) h += '<div class="muted" style="margin-top:4px;font-size:12.5px">最後一句：' + fbtEsc(x.lastText) + '</div>';
  if (x.booking) h += '<div style="margin-top:4px;font-size:12.5px;color:#2f7d5b">預約表有對到：' + fbtEsc(x.booking.date) + '</div>';
  if (x.reply) h += '<div style="margin-top:8px;background:var(--bg2,#faf7f0);border-radius:8px;padding:8px 10px;font-size:13.5px;line-height:1.6"><div class="muted" style="font-size:11.5px;margin-bottom:2px">建議回覆（給你參考）</div>' + fbtEsc(x.reply) + '</div>';
  h += '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">';
  if (x.reply) h += '<button class="btn btn-outline btn-sm" onclick="fbtCopy(this,\'' + x.id + '\')">複製回覆</button>';
  /* 2026-12-09 Meta 的 API 拿不到「直接開某位客人對話」要的編號，所以做不到一鍵直達：
     這顆按鈕會先把名字複製起來，再打開收件匣，到搜尋欄貼上就找得到 */
  h += '<button class="btn btn-outline btn-sm" onclick="fbtOpenInbox(\'' + x.id + '\')">複製名字並開啟收件匣</button>';
  if (x.handled) h += '<span class="muted" style="font-size:12.5px;align-self:center">' + fbtEsc(x.handled.by) + ' 已處理（' + fbtClock(x.handled.at) + '）</span><button class="btn btn-outline btn-sm" onclick="fbtHandled(\'' + x.id + '\',true,this)">取消</button>';
  else h += '<button class="btn btn-ok btn-sm" onclick="fbtHandled(\'' + x.id + '\',false,this)">已處理</button>';
  return h + '</div></div>';
}

function fbtCopy(btn, id){
  var x = fbtData && fbtData.items && fbtData.items[id]; if (!x) return;
  var done = function(){ var o = btn.textContent; btn.textContent = '已複製 ✓'; setTimeout(function(){ btn.textContent = o }, 1500) };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(x.reply).then(done, function(){ fbtCopyOld(x.reply); done() });
  else { fbtCopyOld(x.reply); done() }
}
function fbtCopyOld(t){ var a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy') } catch (e) {} document.body.removeChild(a) }

async function fbtHandled(id, undo, btn){
  btn.disabled = true;
  try {
    var j = await staffApi('/staff/fb/handled', { id: id, undo: !!undo });
    if (fbtData && fbtData.items && fbtData.items[id]) fbtData.items[id].handled = j.handled;
    fbtDraw();
  } catch (e) { alert(e.message); btn.disabled = false }
}

function fbtOpenInbox(id){
  var x = fbtData && fbtData.items && fbtData.items[id]; if (!x) return;
  fbtCopyOld(x.name || '');
  window.open('https://business.facebook.com/latest/inbox/all?asset_id=107976131727478', '_blank', 'noopener');
}
