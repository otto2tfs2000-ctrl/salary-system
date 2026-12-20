/* ══════════════════════════════════════════════════════════
   📣 臉書追蹤（2026-12-09，旗艦店 Messenger）
   伺服器每天早上 7:30 把旗艦店臉書私訊整理一次（AI 判斷＋跟預約表比對），員工也可以在這裡按「重新整理」。
   這頁只讀、不會替任何人傳訊息：建議回覆給員工參考，要不要傳由人決定。
   資料一律透過伺服器 /staff/fb/*（otto2-booking-f9ef7 fbTrack/，不公開）。所有登入的員工都看得到。
   ══════════════════════════════════════════════════════════ */
var fbtData = null, fbtDays = 7, fbtPoll = null, fbtBusy = false, fbtMsg = '';
var fbwData = null, fbwErr = '', fbwOpen = false;   /* 每週轉換卡（2026-12-20） */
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
  fbwLoad();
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

  var h = fbwCard() + '<div class="card"><div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">📣 臉書追蹤・旗艦店' +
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

/* ══════════════════════════════════════════════════════════
   📊 每週轉換（2026-12-20 大熊說「做出來」）
   從廣告來的人，每週有幾個真的登記、付訂金、來上課。兩條路分開算，都不用多記東西：
   ・私訊：那週第一次私訊的人，伺服器拿名字／電話對預約表（材料包詢問另外數）
   ・廣告預約連結：客人從廣告精簡版預約頁自己送出的預約（連結 c= 的代號）
   同一筆預約兩邊都對到只算一次。數字會一直補到 30 天後，所以看「兩週前」那列最準。
   資料：伺服器 /staff/fb/weekly（只讀）
   ══════════════════════════════════════════════════════════ */
async function fbwLoad(){
  try { var j = await staffApi('/staff/fb/weekly', {}); fbwData = j.weeks || []; fbwErr = j.spendError || '' }
  catch (e) { fbwData = fbwData || []; fbwErr = '讀不到每週轉換：' + e.message }
  if (fbtData) fbtDraw();
}
function fbwPct(a, b){ return b ? Math.round(a / b * 100) + '%' : '—' }
function fbwMoney(v){ return v == null ? '—' : 'NT$ ' + Number(v).toLocaleString() }
function fbwMD(ymd){ var p = String(ymd || '').split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : ymd }
function fbwCard(){
  if (!fbwData) return '<div class="card"><div class="card-title">📊 每週轉換・旗艦店</div><div class="muted">載入中…</div></div>';
  if (!fbwData.length) return '<div class="card"><div class="card-title">📊 每週轉換・旗艦店</div><div style="color:#a33">' + fbtEsc(fbwErr || '還沒有資料') + '</div></div>';
  var full = fbwData.filter(function(w){ return !w.partial });
  var w = full[full.length - 1] || fbwData[fbwData.length - 1];
  var cost = w.spend != null && w.booked ? Math.round(w.spend / w.booked) : null;
  var tile = function(label, val, sub){
    return '<div style="flex:1 1 130px;border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:#fff">' +
      '<div class="muted" style="font-size:12px">' + label + '</div><div style="font-size:22px;font-weight:700;margin-top:2px">' + val + '</div>' +
      (sub ? '<div class="muted" style="font-size:11.5px;margin-top:2px">' + sub + '</div>' : '') + '</div>';
  };
  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">📊 每週轉換・旗艦店' +
    '<span class="muted" style="font-weight:400;font-size:13px">上週 ' + fbwMD(w.from) + '–' + fbwMD(w.to) + '</span>' +
    '<span style="margin-left:auto"></span><button class="btn btn-outline btn-sm" onclick="fbwData=null;fbtDraw();fbwLoad()">↻</button></div>';
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">' +
    tile('新詢問（私訊）', w.msg, (w.kit ? '另有材料包詢問 ' + w.kit + ' 位' : '') ) +
    tile('詢問 → 登記', fbwPct(w.msgBk, w.msg), w.msgBk + ' 位登記' + (w.ad ? '・廣告連結另 ' + w.ad + ' 筆' : '') + (w.app ? '・臉書／IG 打開預約頁 ' + w.app + ' 筆' : '')) +
    tile('登記 → 到課', fbwPct(w.came, w.booked), '已上課 ' + w.came + ' 位／登記 ' + w.booked + ' 位') +
    tile('每筆登記廣告成本', cost == null ? '—' : 'NT$ ' + cost.toLocaleString(), '廣告花費 ' + fbwMoney(w.spend)) +
    '</div>';
  var codes = Object.keys(w.adCodes || {});
  if (codes.length) h += '<div style="margin-top:8px;font-size:13px">廣告連結預約：' + codes.map(function(c){ var x = w.adCodes[c];
    return '<span style="display:inline-block;border:1px solid var(--border2);border-radius:9px;padding:1px 8px;margin:2px 4px 2px 0">' + fbtEsc(c) + '：' + x.n + ' 筆・訂金 ' + x.paid + '・到課 ' + x.came + '</span>' }).join('') + '</div>';
  h += '<details style="margin-top:10px"' + (fbwOpen ? ' open' : '') + ' ontoggle="fbwOpen=this.open"><summary style="cursor:pointer;font-size:13px">看最近 ' + fbwData.length + ' 週</summary>' +
    '<div style="overflow-x:auto;margin-top:6px"><table style="border-collapse:collapse;font-size:12.5px;white-space:nowrap;width:100%">' +
    '<tr style="text-align:left;color:var(--text3)"><th style="padding:4px 6px">週</th><th style="padding:4px 6px">私訊詢問</th><th style="padding:4px 6px">很想來</th><th style="padding:4px 6px">私訊登記</th><th style="padding:4px 6px">詢問→登記</th><th style="padding:4px 6px">廣告連結預約</th><th style="padding:4px 6px">臉書／IG 打開預約頁</th><th style="padding:4px 6px">付訂金</th><th style="padding:4px 6px">到課</th><th style="padding:4px 6px">廣告花費</th><th style="padding:4px 6px">每筆登記成本</th></tr>';
  fbwData.slice().reverse().forEach(function(x){
    var c = x.spend != null && x.booked ? 'NT$ ' + Math.round(x.spend / x.booked).toLocaleString() : '—';
    h += '<tr style="border-top:1px solid var(--border)"><td style="padding:4px 6px">' + fbwMD(x.from) + '–' + fbwMD(x.to) + (x.partial ? '（本週）' : '') + '</td>' +
      '<td style="padding:4px 6px">' + x.msg + '</td><td style="padding:4px 6px">' + x.hot + '</td><td style="padding:4px 6px">' + x.msgBk + '</td>' +
      '<td style="padding:4px 6px">' + fbwPct(x.msgBk, x.msg) + '</td><td style="padding:4px 6px">' + x.ad + '</td><td style="padding:4px 6px">' + (x.app || 0) + '</td>' +
      '<td style="padding:4px 6px">' + x.paid + '</td><td style="padding:4px 6px">' + x.came + '</td>' +
      '<td style="padding:4px 6px">' + fbwMoney(x.spend) + '</td><td style="padding:4px 6px">' + c + '</td></tr>';
  });
  h += '</table></div></details>';
  h += '<div class="muted" style="font-size:var(--fs-xs);line-height:1.8;margin-top:8px">' +
    '每一列是「那週第一次私訊的人」和「那週從廣告連結送出的預約」，之後登記、付訂金、來上課都會自動補上，所以看兩週前那列最準。' +
    '<br>只算旗艦店 Messenger，還沒有 IG；名字和電話都對不到的人會算成沒登記。同一筆預約兩條路都對到只算一次。' +
    (fbwErr ? '<br>廣告花費：' + fbtEsc(fbwErr.indexOf('讀不到每週') === 0 ? fbwErr : '伺服器還讀不到廣告帳號，先顯示「—」') : '') +
    '</div></div>';
  return h;
}
