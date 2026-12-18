/* ══════════════════════════════════════════════════════════
   📣 活動公告（2026-10-10，左邊「藝術家小活動」裡面的一頁）
   餐敘、展覽、看展……上傳海報、設日期，遊樂島就會：
   倒數看板（輪播）、進島跳一次通知、「💐 我想去」花牆、活動前幾天島上越來越多花；熱氣球在下面「🎈 熱氣球」另外設定。
   日期可以隨時改（例如 12/20 改 12/19），島上的倒數和開花進度會跟著新日期走。
   報名一律在櫃檯；「我想去」只是湊人氣，不是報名。
   資料在 otto2-booking-f9ef7 的 events/，透過伺服器 /staff/events* 讀寫。
   ══════════════════════════════════════════════════════════ */
var evData = null, evEdit = null, evShowWant = {};
/* 2026-11-11 大熊：左邊「活動公告」只放現場會發生的事（報名、繳費），島上那一面（倒數、開花、我想去、熱氣球）留在「藝術家小活動」裡。
   整理選單把活動公告設「兩邊都放」時才分：live＝左邊那顆、park＝從小活動進來；只放一邊（all）就照舊全部列在同一頁，免得有一半找不到 */
var evSide = 'live';
function evMode(){
  if (!(Array.isArray(window.mnBoth) && mnBoth.indexOf('events') >= 0)) return 'all';
  /* 只有其中一邊權限的人，不管從哪進來都只看得到他那一邊 */
  if (window.funCanLeft && !funCanLeft('events')) return 'park';
  if (window.funCanIn && !funCanIn('events')) return 'live';
  return evSide;
}
function evGo(side){ if (side !== evSide) { evEdit = null; balEdit = null; regEv = null; regEdit = null; regView = 'list'; pgEv = null } evSide = side }
async function evLoad(){ evData = await staffApi('/staff/events', {}) }
async function renderEvents(){
  var el = document.getElementById('events-body'); if (!el) return;
  if (!evData) {
    el.innerHTML = '<div class="empty">載入活動公告中…</div>';
    try { await evLoad() } catch(e) { el.innerHTML = '<div class="empty">讀不到活動公告：' + gcEsc(e.message) + '</div>'; return }
  }
  seatVipFlush();   /* 貴賓姓名打到一半就去按別的，先收起來存，重畫才不會不見 */
  el.innerHTML = evHtml();
}
/* 2026-11-10 活動卡片「🏠 現場」那一半的報名人數：/staff/events 沒帶，還沒結束太久的活動各讀一次名單來數，讀過就記著；
   進報名登記再出來時用手上那份名單重算，不重讀 */
var evCnt = {};
function evCntOf(list){
  var rows = Object.values(list || {}), c = { n:rows.length, comp:0, paid:0 };
  rows.forEach(function(r){ c.comp += (r.companion != null ? +r.companion || 0 : Math.max(0, (+r.dinner || 0) - 1)); if (r.paid) c.paid++ });
  return c;
}
function evCntHtml(id){
  var c = evCnt[id];
  if (!c || c === 'load') return '<span class="muted">報名人數讀取中…</span>';
  if (c === 'old') return '<span class="muted">活動已結束，按下面看名單</span>';
  if (c === 'err') return '<span class="muted">報名人數讀不到，按下面進去看</span>';
  if (!c.n) return '還沒有人報名';
  return '報名 <b>' + c.n + '</b> 人' + (c.comp ? '（另攜伴 ' + c.comp + ' 人）' : '') + '<br>已繳 <b>' + c.paid + '</b> 人' +
    (c.n - c.paid ? '・<span style="color:var(--red2,#c94d4d)">未繳 ' + (c.n - c.paid) + ' 人</span>' : '');
}
function evCntLoad(list){
  list.forEach(function(e){
    if (evCnt[e.id]) return;
    if (evDaysTo(e.date) < -14) { evCnt[e.id] = 'old'; return }
    evCnt[e.id] = 'load';
    staffApi('/staff/events/reg', { id: e.id }).then(function(j){ evCnt[e.id] = evCntOf(j.reg) }, function(){ evCnt[e.id] = 'err' })
      .then(function(){ if (!regEv && !evEdit && !balEdit && document.getElementById('tab-events').classList.contains('active')) renderEvents() });
  });
}
function evRegBack(){ if (regEv && regList) evCnt[regEv.id] = evCntOf(regList); regEv = null; renderEvents() }
function evMd(d){ return d ? (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) : '' }
function evDaysTo(d){ return Math.round((Date.parse(d + 'T00:00:00+08:00') - Date.parse(evData.today + 'T00:00:00+08:00')) / 864e5) }
function evHtml(){
  if (window.pgEv) return pgHtml();   /* 🎲 餐敘遊戲（partygame.js） */
  if (regEv) return regHtml();
  if (evEdit) return evFormHtml();
  if (balEdit) return balFormHtml();
  var list = Object.values(evData.list || {}).sort(function(a, b){ return String(b.date).localeCompare(String(a.date)) });
  var m = evMode(), tip = 'font-size:var(--fs-xs);line-height:1.8;margin-bottom:10px';
  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center">' + (m === 'park' ? '📣 活動公告・遊樂島這一面' : '活動公告') +
    '<button class="btn btn-outline btn-sm" style="margin-left:auto' + (m === 'park' ? '' : ';margin-right:8px') + '" onclick="evData=null;evCnt={};renderEvents()">↻ 重新讀取</button>' +
    (m === 'park' ? '' : '<button class="btn btn-gold btn-sm" onclick="evNew()">＋ 新增活動</button>') + '</div>' +
    (m === 'live' ? '<div class="muted" style="' + tip + '">這裡只放現場要辦的事：誰報名了、誰繳費了。報名一律在櫃檯。<br>島上的倒數看板、開花、「我想去」、熱氣球在「🎪 藝術家小活動」→「📣 活動公告」。</div>' :
    '<div class="muted" style="' + tip + '">' + (m === 'all' ? '每場活動分兩半看：🏠 現場是真的要辦的那一面（報名、繳費），🏝️ 遊樂島是島上跟著動的那一面。<br>' : '') +
    '放上去的活動，遊樂島會自動：進島後在「藝術問答」上面輪播倒數看板、客人進島時跳一次通知、' +
    '「💐 我想去」花牆，活動前幾天島上開始開花，越接近開越多。活動當天過完就自動收掉。<br>' +
    (m === 'park' ? '「我想去」只是讓大家看得到人氣，不是報名。新增活動、報名登記、改海報日期在左邊「活動公告」。' : '報名一律在櫃檯，「我想去」只是讓大家看得到人氣，不是報名。') + '</div>');
  if (!list.length) h += '<div class="empty">還沒有活動，按右上角「＋ 新增活動」。</div>';
  list.forEach(function(e){
    var w = (evData.want || {})[e.id] || {}, ws = Object.keys(w).map(function(k){ return w[k] }).sort(function(a, b){ return String(b.at).localeCompare(String(a.at)) });
    var dt = evDaysTo(e.date), st = e.on === false ? '<span style="color:var(--text3)">已關閉</span>' : dt < 0 ? '<span style="color:var(--text3)">已結束</span>' :
      (e.showFrom && evData.today < e.showFrom) ? '<span style="color:var(--gold2)">' + evMd(e.showFrom) + ' 開始在島上露出</span>' : '<span style="color:var(--green2)">島上露出中・倒數 ' + dt + ' 天</span>';
    var bals = Object.values(evData.bal || {}).filter(function(b){ return b.eventId === e.id });
    h += '<div style="border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px">' +
      '<div style="display:flex;gap:14px;align-items:flex-start;margin-bottom:10px">' +
      '<div style="width:72px;height:102px;border-radius:8px;background:var(--bg3) center/cover no-repeat;flex:none' + (e.poster ? ";background-image:url('" + gcEsc(e.poster) + "')" : '') + '"></div>' +
      '<div style="flex:1;min-width:0">' +
      '<div style="font-size:16px;font-weight:600">' + gcEsc(e.title) + '</div>' +
      '<div style="font-size:var(--fs-sm);margin:4px 0">' + gcEsc(e.date.replace(/-/g, '/')) + (e.time ? '　' + gcEsc(e.time) : '') + (e.sub ? '<br><span class="muted">' + gcEsc(e.sub) + '</span>' : '') + '</div>' +
      '</div><button class="btn btn-outline btn-sm" style="flex:none" onclick="evOpen(\'' + e.id + '\')">' + (m === 'park' ? '島上設定' : '編輯') + '</button></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
      /* 左半：現場真的辦的那一面 */
      (m === 'park' ? '' : '<div class="ev-half"><div class="ev-half-t">🏠 現場</div>' +
      '<div style="font-size:var(--fs-sm);line-height:1.8">' + evCntHtml(e.id) + (e.fee ? '<br><span class="muted">費用：' + gcEsc(e.fee) + '</span>' : '') + '</div>' +
      '<button class="btn btn-gold btn-sm" style="margin-top:8px" onclick="regOpen(\'' + e.id + '\')">📝 報名登記</button>' +
      '<button class="btn btn-outline btn-sm" style="margin-top:8px;margin-left:6px" onclick="pgOpen(\'' + e.id + '\')">🎲 餐敘遊戲</button>' +
      (typeof psHas === 'function' && psHas(e.id) ? '<button class="btn btn-gold btn-sm" style="margin-top:8px;margin-left:6px" onclick="psOpen(\'' + e.id + '\')">📽 今晚的簡報</button>' : '') + '</div>') +
      /* 右半：遊樂島上跟著動的那一面 */
      (m === 'live' ? '' : '<div class="ev-half"><div class="ev-half-t">🏝️ 遊樂島</div>' +
      '<div style="font-size:var(--fs-sm);line-height:1.8">' + st +
      (e.on !== false && dt >= 0 ? '<br><span class="muted">🌸 ' + (e.bloomFrom ? evMd(e.bloomFrom) + ' 起' : '活動前 ' + (e.bloomDays || 14) + ' 天') + '開始開花</span>' : '') +
      '<br><span style="cursor:pointer" onclick="evShowWant[\'' + e.id + '\']=!evShowWant[\'' + e.id + '\'];renderEvents()">💐 我想去 <b>' + ws.length + '</b> 人 ' + (ws.length ? (evShowWant[e.id] ? '▴' : '▾ 點我看是誰') : '') + '</span>' +
      '<br>🎈 ' + (bals.length ? bals.map(function(b){ return '<span style="cursor:pointer;text-decoration:underline" onclick="balOpen(\'' + b.id + '\')">' + gcEsc(BAL_ST[b.style] || b.style) + '</span>（' + balStatus(b) + '）' }).join('、') : '<span class="muted">這場還沒有熱氣球</span>') +
      '</div>' +
      (evShowWant[e.id] && ws.length ? '<div style="font-size:var(--fs-xs);margin-top:6px;line-height:1.9">' + ws.map(function(x){
        return gcEsc(x.name || x.nm) + ' <span class="muted">' + gcEsc(x.phone || '（沒綁電話）') + '・' + String(x.at).slice(5, 10).replace('-', '/') + '</span>' }).join('<br>') + '</div>' : '') +
      '</div>') + '</div></div>';
  });
  if (m !== 'park') evCntLoad(list);
  return h + '</div>' + (m === 'live' ? '' : balListHtml());
}
function evNew(){ evEdit = { id:'ev' + Date.now().toString(36), title:'', sub:'', date:'', time:'', poster:'', poster2:'', showFrom:evData.today, bloomDays:14, bloomFrom:'', on:true, _new:true }; renderEvents() }
function evOpen(id){ evEdit = JSON.parse(JSON.stringify(evData.list[id])); renderEvents() }
function evInp(id, v, type, w, ph){ return '<input id="' + id + '" type="' + (type || 'text') + '" value="' + gcEsc(v == null ? '' : v) + '"' + (ph ? ' placeholder="' + gcEsc(ph) + '"' : '') +
  ' style="width:' + (w || 260) + 'px;max-width:100%;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)">' }
function evRow(lb, inner, tip){ return '<div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:10px;flex-wrap:wrap"><label style="width:110px;color:var(--text2);font-size:var(--fs-sm);padding-top:7px">' + lb + '</label><div style="flex:1 1 240px">' + inner +
  (tip ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:3px">' + tip + '</div>' : '') + '</div></div>' }
function evFormHtml(){
  var e = evEdit, m = evMode(), L = m === 'park' ? ' style="display:none"' : '', P = m === 'live' ? ' style="display:none"' : '';   /* 另一面的欄位藏著不拿掉，存檔才不會把它清空 */
  return '<div class="card"><div class="card-title">' + (m === 'park' ? '島上設定：' + gcEsc(e.title) : e._new ? '新增活動' : '編輯活動') + '</div>' +
    (m === 'park' ? '<div class="muted" style="font-size:var(--fs-xs);margin:-4px 0 12px">' + gcEsc(String(e.date).replace(/-/g, '/')) + (e.time ? '　' + gcEsc(e.time) : '') + '。海報、名稱、日期、費用在左邊「活動公告」改。</div>' : '') +
    (evData.cloudinary ? '' : '<div class="card" style="background:#fbf6e8;border-color:var(--gold-line);font-size:var(--fs-sm)">伺服器還沒設定 Cloudinary，海報暫時不能上傳。</div>') +
    '<div style="display:flex;gap:16px;flex-wrap:wrap">' +
    '<div' + L + '><div style="display:flex;gap:10px">' +
    '<div><div class="muted" style="font-size:var(--fs-xs);margin-bottom:4px">第 1 張（先看到）</div><div id="ev-pv" style="width:150px;height:212px;border-radius:10px;background:var(--bg3) center/cover no-repeat;border:1px solid var(--border)' + (e.poster ? ";background-image:url('" + gcEsc(e.poster) + "')" : '') + '"></div>' +
    '<label class="btn btn-outline btn-sm" style="margin-top:8px;display:inline-block;cursor:pointer">上傳海報<input type="file" accept="image/*" style="display:none" onchange="evPickImg(this,1)"></label></div>' +
    '<div><div class="muted" style="font-size:var(--fs-xs);margin-bottom:4px">第 2 張（選填，左右滑）</div><div id="ev-pv2" style="width:150px;height:212px;border-radius:10px;background:var(--bg3) center/cover no-repeat;border:1px solid var(--border)' + (e.poster2 ? ";background-image:url('" + gcEsc(e.poster2) + "')" : '') + '"></div>' +
    '<label class="btn btn-outline btn-sm" style="margin-top:8px;display:inline-block;cursor:pointer">上傳第二張<input type="file" accept="image/*" style="display:none" onchange="evPickImg(this,2)"></label> ' +
    '<button type="button" class="btn btn-outline btn-sm" style="margin-top:8px" onclick="evClearPoster2()">移除</button></div></div>' +
    '<div id="ev-st" class="muted" style="font-size:var(--fs-xs);margin-top:4px;max-width:320px"></div></div>' +
    '<div style="flex:1 1 320px">' +
    '<div' + L + '>' +
    evRow('活動名稱', evInp('ev-title', e.title, 'text', 300, '例：坐下，聊花'), '島上通知和布條會用到，短一點比較好') +
    evRow('一句話說明', evInp('ev-sub', e.sub, 'text', 300, '例：五週年藝術交流餐敘')) +
    evRow('費用', evInp('ev-fee', e.fee || '', 'text', 300, '例：每人 800 元（含餐點）；免費就寫「免費」'), '會用醒目的方式放在「詳細資訊」最上面') +
    evRow('地點', evInp('ev-place', e.place || '', 'text', 300, '例：Otto2 工作室')) +
    evRow('餐敘主餐', [0,1,2,3,4,5].map(function(i){ return evInp('ev-meal' + i, (e.meals || [])[i] || '', 'text', 140, i < 4 ? '主餐 ' + (i + 1) : '（選填）') }).join(' '),
      '報名登記時每位用餐的人（含攜伴）從這幾款選一款；座位表會顯示每個人點什麼。沒有餐敘就全部空白') +
    evRow('詳細說明', '<textarea id="ev-detail" rows="6" placeholder="例：流程、要帶什麼、報名截止日、退費方式…（最多 1200 字）" style="width:300px;max-width:100%;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);line-height:1.6;font-family:inherit">' + gcEsc(e.detail || '') + '</textarea>', '家長在海報上按「詳細資訊」才看得到；有填任何一項，「＋1 我想去」就會放在詳細資訊裡面，讓家長先看完再按') +
    evRow('活動日期', evInp('ev-date', e.date, 'date', 170), '改日期就改這裡，島上的倒數和開花會跟著新日期走（海報上的日期要記得換新海報）') +
    evRow('時間', evInp('ev-time', e.time, 'text', 170, '例：晚間 18:30')) +
    '</div><div' + P + '>' +
    evRow('島上開始露出', evInp('ev-from', e.showFrom, 'date', 170), '從這天起倒數看板、進島通知才出現') +
    evRow('開花開始日', evInp('ev-bloomfrom', e.bloomFrom || '', 'date', 170), '從這天起花苞開始慢慢打開，活動當天全開。填了這個就以日期為準；不填就用下面的「開花天數」') +
    evRow('開花天數', evInp('ev-bloom', e.bloomDays, 'number', 80) + ' 天', '沒填開花開始日時才用：活動前幾天開始開花（最多 60）；0＝不開花') +
    evRow('開關', '<label style="font-size:var(--fs-sm)"><input type="checkbox" id="ev-on" ' + (e.on !== false ? 'checked' : '') + '> 在島上顯示</label>') +
    '</div>' +
    evTripHtml(e.trip || {}, L) +
    '<input type="hidden" id="ev-poster" value="' + gcEsc(e.poster) + '">' +
    '<input type="hidden" id="ev-poster2" value="' + gcEsc(e.poster2 || '') + '">' +
    '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap"><button class="btn btn-gold" onclick="evSave()">儲存</button><button class="btn btn-outline" onclick="evEdit=null;renderEvents()">取消</button>' +
    (e._new || m === 'park' ? '' : '<button class="btn btn-del" style="margin-left:auto" onclick="evDel()">刪除活動</button>') + '</div>' +
    '</div></div></div>';
}
/* 海報：縮到最長邊 1400px（島上點開要看得清楚字）、轉 JPEG 再傳 Cloudinary */
function evPickImg(inp, n){
  var f = inp.files && inp.files[0]; if (!f) return;
  var st = document.getElementById('ev-st'); st.textContent = '處理海報中…';
  var rd = new FileReader();
  rd.onload = function(){
    var im = new Image();
    im.onload = async function(){
      var k = Math.min(1, 1400 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      try {
        st.textContent = '上傳中…';
        var j = await staffApi('/staff/events/img', { id: evEdit.id, n: n === 2 ? 2 : 1, dataUrl: cv.toDataURL('image/jpeg', .88) });
        var sfx = n === 2 ? '2' : '';
        document.getElementById('ev-poster' + sfx).value = j.url;
        document.getElementById('ev-pv' + sfx).style.backgroundImage = "url('" + j.url + "')";
        st.textContent = '✅ 第 ' + (n === 2 ? 2 : 1) + ' 張海報已上傳，記得按「儲存」';
      } catch(e) { st.textContent = '❌ ' + e.message }
    };
    im.onerror = function(){ st.textContent = '❌ 這個檔案打不開' };
    im.src = rd.result;
  };
  rd.readAsDataURL(f);
}
function evClearPoster2(){
  document.getElementById('ev-poster2').value = '';
  document.getElementById('ev-pv2').style.backgroundImage = '';
  document.getElementById('ev-st').textContent = '第二張已移除，記得按「儲存」';
}
async function evSave(){
  var v = function(id){ return document.getElementById(id).value.trim() };
  var ev = { id: evEdit.id, title: v('ev-title'), sub: v('ev-sub'), date: v('ev-date'), time: v('ev-time'), showFrom: v('ev-from'),
    bloomDays: +v('ev-bloom') || 0, bloomFrom: v('ev-bloomfrom'), fee: v('ev-fee'), place: v('ev-place'), detail: v('ev-detail'), poster: v('ev-poster'), poster2: v('ev-poster2'), on: document.getElementById('ev-on').checked,
    meals: [0,1,2,3,4,5].map(function(i){ return v('ev-meal' + i) }).filter(Boolean), trip: evTripRead() };
  if (!ev.title) return alert('請填活動名稱');
  if (!ev.date) return alert('請填活動日期');
  if (ev.bloomFrom && ev.bloomFrom > ev.date) return alert('開花開始日不能比活動日晚');
  if (!ev.poster && !confirm('還沒上傳海報，島上就只會顯示文字。確定先存嗎？')) return;
  try { await staffApi('/staff/events/save', { ev: ev }); evEdit = null; evData = null; await renderEvents() }
  catch(e) { alert('儲存失敗：' + e.message) }
}
/* ══ 🌷 行前資訊（2026-12-11，「坐下，聊花」起用）：只給報名的家長在預約頁看（家長端是第二步）。
   存在 events/list/{id}.trip，島上（evPublic）不會帶出去。當晚活動一項一項加，↑ 調順序；加列、移動都直接動畫面，不重畫，才不會把還沒存的字洗掉 */
function evTa(id, v, rows, ph){ return '<textarea id="' + id + '" rows="' + rows + '" placeholder="' + gcEsc(ph || '') + '" style="width:100%;max-width:460px;box-sizing:border-box;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);line-height:1.6;font-family:inherit">' + gcEsc(v || '') + '</textarea>' }
function evItemRow(it){
  return '<div class="ev-ti" style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap;align-items:center">' +
    '<input class="ev-ti-t" value="' + gcEsc(it.t || '') + '" placeholder="例：🌷 花語相遇" maxlength="30" style="width:170px;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)">' +
    '<input class="ev-ti-d" value="' + gcEsc(it.d || '') + '" placeholder="例：簽名留念、拍照交流" maxlength="120" style="flex:1 1 200px;max-width:300px;padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)">' +
    '<button type="button" class="btn btn-outline btn-sm" title="往上移" onclick="evItemUp(this)">↑</button>' +
    '<button type="button" class="btn btn-outline btn-sm" title="刪掉這項" onclick="this.parentNode.remove()">✕</button></div>' }
function evItemAdd(){ document.getElementById('ev-items').insertAdjacentHTML('beforeend', evItemRow({})) }
function evItemUp(b){ var r = b.parentNode, p = r.previousElementSibling; if (p) r.parentNode.insertBefore(r, p) }
function evTripHtml(t, L){
  var items = (t.items && t.items.length) ? t.items : [{}, {}, {}];
  return '<div' + L + '><div style="border-top:1px dashed var(--border);margin:8px 0 12px;padding-top:12px">' +
    '<div style="font-weight:700;margin-bottom:4px">🌷 行前資訊（拿到餐敘連結的人都看得到）</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:10px">活動名稱、日期、地點沿用上面填的。家長在預約頁打開，會一格一格看到這些，最上面還會顯示他自己的餐敘位數、桌號、主餐（這部分只有本人看得到）。<br>發給家長的連結：<b>https://liff.line.me/2010906803-FMDYktUN?trip=1</b></div>' +
    evRow('報到時間', evInp('ev-t-checkin', t.checkin, 'text', 170, '例：18:00 開始入場')) +
    evRow('入席時間', evInp('ev-t-seated', t.seated, 'text', 170, '例：18:30 正式入席')) +
    evRow('完整地址', evInp('ev-t-addr', t.addr, 'text', 360, '例：408臺中市南屯區三厝里永春東七路758號'), '會自動變成「開啟導航」按鈕') +
    evRow('Dress Code', evInp('ev-t-dress', t.dress, 'text', 220, '例：花漾穿搭') + '<div style="margin-top:6px">' + evTa('ev-t-dressnote', t.dressNote, 3, '例：以「花」為主題搭配服裝…下身請搭配深色服裝') + '</div>') +
    evRow('當晚活動', '<div id="ev-items">' + items.map(evItemRow).join('') + '</div><button type="button" class="btn btn-outline btn-sm" onclick="evItemAdd()">＋ 再加一項</button>', '左邊標題、右邊一句說明；↑ 調順序') +
    evRow('主餐截止日', evInp('ev-t-mealby', t.mealBy, 'date', 170), '家長可以在行前資訊裡自己點主餐（選項用座位表那邊設定的主餐），這天晚上 12 點後就不能改，要改請私訊小編。空白＝一直可以改') +
    evRow('溫馨提醒', evTa('ev-t-note', t.note, 3, '例：請於18:00起入場報到，預留時間拍照、交流')) +
    evRow('結語', evTa('ev-t-outro', t.outro, 3, '例：這一晚，沒有畫布的限制…五年了，再坐到一起。')) +
    '<button type="button" class="btn btn-outline btn-sm" onclick="evTripPreview()">👀 預覽家長看到的樣子</button>' +
    '</div></div>' }
function evTripRead(){
  var v = function(id){ var el = document.getElementById(id); return el ? el.value.trim() : '' };
  var items = [].map.call(document.querySelectorAll('#ev-items .ev-ti'), function(r){ return { t: r.querySelector('.ev-ti-t').value.trim(), d: r.querySelector('.ev-ti-d').value.trim() } }).filter(function(i){ return i.t });
  return { checkin: v('ev-t-checkin'), seated: v('ev-t-seated'), addr: v('ev-t-addr'), dress: v('ev-t-dress'), dressNote: v('ev-t-dressnote'), items: items, note: v('ev-t-note'), outro: v('ev-t-outro'), mealBy: v('ev-t-mealby') };
}
/* 預覽：手機寬度，假資料「王小明・2 位・第 3 桌」只是示意；家長端正式頁（第二步）照這個樣子做 */
function evTripPreview(){
  var t = evTripRead(), g = function(id){ return document.getElementById(id).value.trim() }, E = gcEsc;
  var br = function(s){ return E(s).replace(/\n/g, '<br>') };
  var card = function(title, body){ return body ? '<div style="background:#fff;border:1px solid #f1dde0;border-radius:16px;padding:14px 16px;margin:12px 0"><div style="color:#d9688a;font-weight:800;font-size:16px;margin-bottom:6px">' + title + '</div>' + body + '</div>' : '' };
  var row = function(k, v){ return v ? '<div style="display:flex;gap:10px;padding:6px 0;border-top:1px dashed #f1dde0"><b style="width:56px;flex:none;color:#8a6f6f;font-weight:600">' + k + '</b><span>' + v + '</span></div>' : '' };
  var d = g('ev-date'), wd = d ? '（' + '日一二三四五六'[new Date(d + 'T00:00:00').getDay()] + '）' : '';
  var h = '<div style="text-align:center;padding:14px 4px 6px"><div style="color:#d9688a;font-weight:800;font-size:13px;letter-spacing:.06em">' + E(g('ev-sub')) + '</div><div style="font-size:24px;font-weight:800;margin:4px 0">' + E(g('ev-title')) + '</div><div style="color:#8a6f6f;font-size:13px">行前提醒</div></div>' +
    card('🎫 您的報名', '<div>王小明（示意）</div><div>餐敘 <b>2 位</b>・<b>Q3</b> 桌・主餐：…</div>') +
    card('📅 時間地點', row('日期', E(d.replace(/-/g, '/')) + wd) + row('報到', E(t.checkin)) + row('入席', E(t.seated)) + row('地點', '<b>' + E(g('ev-place')) + '</b>' + (t.addr ? '<br>' + E(t.addr) : '')) +
      (t.addr ? '<div style="margin-top:8px;text-align:center;background:#d9688a;color:#fff;border-radius:20px;padding:9px;font-weight:800">📍 開啟導航</div>' : '')) +
    card('🌸 Dress Code' + (t.dress ? '｜' + E(t.dress) : ''), br(t.dressNote)) +
    card('✨ 當晚活動', t.items.map(function(i){ return '<div style="padding:7px 0;border-top:1px dashed #f1dde0"><b>' + E(i.t) + '</b>' + (i.d ? '<div style="color:#8a6f6f;font-size:14px">' + E(i.d) + '</div>' : '') + '</div>' }).join('')) +
    card('溫馨提醒', br(t.note)) +
    (t.outro ? '<div style="text-align:center;padding:10px 6px;color:#3b2a2a">' + br(t.outro) + '</div>' : '');
  var m = document.createElement('div');
  m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:400;display:flex;align-items:center;justify-content:center;padding:20px';
  m.onclick = function(ev){ if (ev.target === m) m.remove() };
  m.innerHTML = '<div style="width:375px;max-width:100%;max-height:88vh;overflow:auto;background:#fdf6f2;color:#3b2a2a;border-radius:20px;padding:12px 16px 18px;font-size:15px;line-height:1.7;font-family:\'PingFang TC\',\'Noto Sans TC\',sans-serif;position:relative">' +
    '<button type="button" onclick="this.closest(\'div[style*=inset]\').remove()" style="position:sticky;top:0;float:right;border:0;background:#fff;border-radius:14px;padding:4px 12px;font-size:14px;cursor:pointer">關閉</button>' + h + '</div>';
  document.body.appendChild(m);
}
async function evDel(){
  if (!confirm('確定刪除這個活動？島上會馬上拿掉，「我想去」的名單也會一起刪掉。（📝 報名登記的名單會留著，不會刪）')) return;
  try { await staffApi('/staff/events/delete', { id: evEdit.id }); evEdit = null; evData = null; await renderEvents() }
  catch(e) { alert('刪除失敗：' + e.message) }
}

/* ══════════════════════════════════════════════════════════
   📝 報名登記（2026-10-27，「坐下，聊花」餐敘起用）：每個活動卡片右邊「📝 報名登記」。
   櫃檯報名後登記：姓名、電話、作品有沒有交（作品名稱＋照片，印製前核對用）、餐敘幾位（0＝不參加）、有沒有繳費（金額、方式）。
   資料在 f9ef7 events/reg/{活動id}/{rid}，透過 /staff/events/reg* 讀寫；跟島上的「我想去」是兩回事。
   ══════════════════════════════════════════════════════════ */
var regEv = null, regList = null, regEdit = null, regFilter = 'all', regQ = '';
var REG_WAYS = ['現金', '轉帳', '刷卡', 'LINE Pay', '其他'];
async function regOpen(id){
  regEv = evData.list[id]; regList = null; regEdit = null; regFilter = 'all'; regQ = ''; regView = 'list';
  await regReload();
}
async function regReload(){
  regList = null; renderEvents();
  try { regList = (await staffApi('/staff/events/reg', { id: regEv.id })).reg || {} }
  catch(e) { regList = null; alert('讀不到報名名單：' + e.message); regEv = null }
  renderEvents();
}
function regFeeNum(){ var m = String(regEv.fee || '').replace(/,/g, '').match(/\d+/); return m ? +m[0] : 0 }
/* 攜伴、DIY（2026-11-03）：dinner 仍是餐敘總位數（本人＋攜伴）；舊資料沒有 companion，本人以外都算攜伴 */
var REG_COMP_FEE = 1200, REG_DIY_FEE = 300;
function regComp(r){ return r.companion != null ? +r.companion || 0 : Math.max(0, (+r.dinner || 0) - 1) }
/* 2026-11-11：會員本人的費用已含 DIY，DIY $300 只收攜伴的，所以 DIY 人數不會超過攜伴人數 */
function regDiy(r){ return Math.min(regComp(r), +r.diy || 0) }
/* ⭐ 館內邀約貴賓（2026-12-13）：不用姓名電話，點主餐就新增；用 rid 開頭 vip 認（伺服器不用改），不收費、不算作品 */
function regVip(r){ return /^vip/.test(r.rid || '') }
function regVipRec(rid, no, meal){ return { rid: rid, name:'貴賓' + no, phone:'', workDone:false, workTitle:'', workImg:'', dinner:1, companion:0, diy:0, paid:true, payAmt:0, payWay:'其他', note:'館內邀約貴賓', meal: meal, comps:[] } }
var regVipBusy = false;
async function regVipAdd(i){
  if (regVipBusy) return;
  regVipBusy = true;
  var evId = regEv.id;
  try { regList = (await staffApi('/staff/events/reg', { id: evId })).reg || {};   /* 先重讀：別台剛加的貴賓可能已經改成真名，不能拿同號的蓋掉 */
    var no = 1; while (seatVip(no)) no++;
    var r = regVipRec('vip' + no, no, regMeals()[i] || ''), j = await staffApi('/staff/events/reg/save', { id: evId, r: r }); if (regEv && regEv.id === evId) { regList[j.r.rid] = j.r; renderEvents() } }
  catch(e) { alert('新增貴賓失敗：' + e.message) }
  regVipBusy = false;
}
function regVipBar(){
  var b = function(i, lb, c){ return '<button class="btn btn-outline btn-sm" style="border-color:' + c + '" onclick="regVipAdd(' + i + ')">' + lb + '</button>' };
  return '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;border:1px dashed var(--border);border-radius:10px;padding:8px 12px;margin-bottom:10px"><b style="font-size:var(--fs-sm)">⭐ 新增館內貴賓</b><span class="muted" style="font-size:var(--fs-xs)">點他要吃的主餐</span>' +
    regMeals().map(function(m, i){ return b(i, '● ' + gcEsc(m), regMealCol(m)) }).join('') + b(-1, regMeals().length ? '還不知道' : '＋ 加一位', 'var(--border)') + '</div>';
}
function regDue(r){ if (regVip(r)) return 0; return regFeeNum() + regComp(r) * REG_COMP_FEE + regDiy(r) * REG_DIY_FEE }
/* 🍽️ 主餐（2026-11-16）：活動設定的 meals 是選項；報名 meal＝會員本人、comps[i]＝第 i+1 位攜伴 { n 名字, m 主餐 } */
function regMeals(){ return (regEv && Array.isArray(regEv.meals)) ? regEv.meals.filter(Boolean) : [] }
var REG_MEAL_COL = ['#d9534f', '#3d8fd0', '#e0952e', '#4f9a3c', '#9b6fd0', '#7a7a7a'];
function regMealCol(m){ var i = regMeals().indexOf(m); return i >= 0 ? REG_MEAL_COL[i] : '#9a9a9a' }
function regMealTag(m){ return m ? '<span style="color:' + regMealCol(m) + ';font-weight:600">● ' + gcEsc(m) + '</span>' : '<span style="color:#c0392b">未選主餐</span>' }
function regSelf(r){ return (+r.dinner || 0) > regComp(r) }
/* 這筆報名每一位用餐的人：key 是座位表用的「rid.s」（本人）／「rid.c1」（第 1 位攜伴）… */
function regDiners(r){
  var out = [], c = regComp(r), cs = Array.isArray(r.comps) ? r.comps : Object.values(r.comps || {});
  if (regSelf(r)) out.push({ key: r.rid + '.s', rid: r.rid, name: r.name, short: r.name, who: '本人', meal: r.meal || '' });
  for (var i = 0; i < c; i++){ var x = cs[i] || {};
    out.push({ key: r.rid + '.c' + (i + 1), rid: r.rid, name: x.n || (r.name + '的攜伴' + (c > 1 ? (i + 1) : '')), short: x.n || (r.name + '+' + (i + 1)), who: '攜伴' + (c > 1 ? (i + 1) : ''), meal: x.m || '' }) }
  return out;
}
function regMealOpts(cur){ return '<option value="">（請選主餐）</option>' + regMeals().map(function(m){ return '<option' + (m === cur ? ' selected' : '') + '>' + gcEsc(m) + '</option>' }).join('') }
function regRows(){ return Object.values(regList || {}).sort(function(a, b){ return String(a.createdAt).localeCompare(String(b.createdAt)) }) }
function regHtml(){
  if (regEdit) return regFormHtml();
  if (regView === 'seat') return seatHtml();
  var e = regEv, h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">' +
    '<button class="btn btn-outline btn-sm" onclick="evRegBack()">← 活動公告</button>' +
    '<span>📝 報名登記・' + gcEsc(e.title) + '</span>' +
    '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="regReload()">↻ 重新讀取</button>' +
    (regList ? '<button class="btn btn-outline btn-sm" onclick="seatOpen()">🍽️ 餐敘座位表</button><button class="btn btn-outline btn-sm" onclick="regPrint()">🖨️ 列印名單</button><button class="btn btn-outline btn-sm" onclick="regCsv()">⬇ 下載名單</button><button class="btn btn-gold btn-sm" onclick="regNew()">＋ 新增報名</button>' : '') + '</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:10px">' + gcEsc(e.date.replace(/-/g, '/')) + (e.time ? '　' + gcEsc(e.time) : '') + (e.fee ? '　費用：' + gcEsc(e.fee) : '') + '</div>';
  if (!regList) return h + '<div class="empty">載入報名名單中…</div></div>';
  var all = regRows(), n = all.length,
    nVip = all.filter(regVip).length, m = n - nVip,
    nWork = all.filter(function(r){ return r.workDone && !regVip(r) }).length,
    nPaid = all.filter(function(r){ return r.paid && !regVip(r) }).length,
    sum = all.reduce(function(t, r){ return t + (r.paid ? +r.payAmt || 0 : 0) }, 0),
    din = all.reduce(function(t, r){ return t + (+r.dinner || 0) }, 0),
    comp = all.reduce(function(t, r){ return t + regComp(r) }, 0),
    diy = all.reduce(function(t, r){ return t + regDiy(r) }, 0),
    due = all.reduce(function(t, r){ return t + regDue(r) }, 0),
    noDin = all.filter(function(r){ return !(+r.dinner) }).length;
  var tile = function(lb, v, sub, warn){ return '<div style="flex:1 1 130px;border:1px solid var(--border);border-radius:10px;padding:8px 12px">' +
    '<div class="muted" style="font-size:var(--fs-xs)">' + lb + '</div><div style="font-size:20px;font-weight:600' + (warn ? ';color:var(--red,#c0392b)' : '') + '">' + v + '</div>' +
    (sub ? '<div class="muted" style="font-size:var(--fs-xs)">' + sub + '</div>' : '') + '</div>' };
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
    tile('報名人數', n + ' 人', nVip ? '含貴賓 ' + nVip + ' 位' : '') +
    tile('作品已交', nWork + ' / ' + m, m - nWork ? '還有 ' + (m - nWork) + ' 人沒交' : (m ? '全部交齊' : ''), m - nWork > 0) +
    tile('餐敘人數', din + ' 位', '含攜伴 ' + comp + ' 位' + (noDin ? '・' + noDin + ' 人不參加' : '')) +
    tile('攜伴 DIY', diy + ' 位', '會員本人已含，不另計') +
    (regMeals().length ? regMealTile(all) : '') +
    tile('已繳費', nPaid + ' / ' + m, '已收 $' + sum.toLocaleString() + '／應收 $' + due.toLocaleString() + (m - nPaid ? '・' + (m - nPaid) + ' 人未繳' : ''), m - nPaid > 0) + '</div>';
  var chip = function(k, lb){ return '<button class="btn btn-sm ' + (regFilter === k ? 'btn-gold' : 'btn-outline') + '" onclick="regFilter=\'' + k + '\';renderEvents()">' + lb + '</button>' };
  h += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' + chip('all', '全部') + chip('nowork', '作品未交') + chip('nopay', '未繳費') + chip('nodin', '不參加餐敘') + chip('comp', '有攜伴') + chip('diy', '攜伴DIY') + (regMeals().length ? chip('nomeal', '主餐未選') : '') +
    '<input id="reg-q" value="' + gcEsc(regQ) + '" placeholder="搜尋姓名／電話／作品" oninput="regQ=this.value;regListOnly()" style="margin-left:auto;width:180px;max-width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)"></div>';
  return h + regVipBar() + '<div id="reg-list">' + regListHtml() + '</div></div>';
}
function regMealTile(all){
  var ds = [].concat.apply([], all.map(regDiners)), none = ds.filter(function(d){ return !d.meal }).length;
  return '<div style="flex:2 1 220px;border:1px solid var(--border);border-radius:10px;padding:8px 12px"><div class="muted" style="font-size:var(--fs-xs)">主餐（給廚房對數量）</div><div style="font-size:var(--fs-sm);line-height:1.7">' +
    regMeals().map(function(m){ return regMealTag(m) + ' <b>' + ds.filter(function(d){ return d.meal === m }).length + '</b>' }).join('　') +
    (none ? '<br><span style="color:#c0392b">還有 ' + none + ' 位沒選</span>' : '') + '</div></div>';
}
function regListOnly(){ var el = document.getElementById('reg-list'); if (el) el.innerHTML = regListHtml() }
function regListHtml(){
  var q = regQ.trim().toLowerCase();
  var rows = regRows().filter(function(r){
    if (regFilter === 'nowork' && (r.workDone || regVip(r))) return false;
    if (regFilter === 'nopay' && r.paid) return false;
    if (regFilter === 'nodin' && +r.dinner) return false;
    if (regFilter === 'comp' && !regComp(r)) return false;
    if (regFilter === 'diy' && !regDiy(r)) return false;
    if (regFilter === 'nomeal' && !regDiners(r).some(function(d){ return !d.meal })) return false;
    return !q || [r.name, r.phone, r.workTitle, r.note].join(' ').toLowerCase().indexOf(q) >= 0;
  });
  if (!regRows().length) return '<div class="empty">還沒有人報名，按右上角「＋ 新增報名」。</div>';
  if (!rows.length) return '<div class="empty">沒有符合的報名。</div>';
  var ok = function(t){ return '<span style="color:var(--green2)">✅ ' + t + '</span>' }, no = function(t){ return '<span style="color:var(--red,#c0392b)">❌ ' + t + '</span>' };
  return rows.map(function(r, i){
    var c = regComp(r), due = regDue(r), short = r.paid ? due - (+r.payAmt || 0) : 0;
    var pick = '<input type="file" accept="image/*" style="display:none" onchange="regQuickImg(this,\'' + r.rid + '\')">';
    return '<div style="display:flex;gap:12px;align-items:center;border:1px solid var(--border);border-radius:12px;padding:10px;margin-bottom:8px;flex-wrap:wrap">' +
      (r.workImg ? '<a href="' + gcEsc(r.workImg) + '" target="_blank" title="看大圖" style="width:64px;height:64px;border-radius:8px;flex:none;background:var(--bg3) center/cover no-repeat;background-image:url(\'' + gcEsc(r.workImg) + '\')"></a>'
        : '<label title="點這裡上傳作品照片" style="width:64px;height:64px;border-radius:8px;flex:none;background:var(--bg3);border:1px dashed var(--border);display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:var(--fs-xs);color:var(--text3);cursor:pointer;line-height:1.4"><span style="font-size:18px">📷</span>點我上傳' + pick + '</label>') +
      '<div style="flex:1 1 150px;min-width:0"><div style="font-weight:600">' + (i + 1) + '. ' + gcEsc(r.name) + '</div>' +
      '<div class="muted" style="font-size:var(--fs-sm)">' + gcEsc(r.phone || '（沒填電話）') + '</div>' +
      (r.note ? '<div class="muted" style="font-size:var(--fs-xs)">📌 ' + gcEsc(r.note) + '</div>' : '') + '</div>' +
      '<div style="flex:1 1 260px;font-size:var(--fs-sm);line-height:1.8">' +
      (regVip(r) ? '<div>⭐ <b>館內邀約貴賓</b>（不收費）</div>' + (regMeals().length ? seatMealBtns(r.rid + '.s', r.meal || '', 'seatSetMeal') : '') : '<div>作品：' + (r.workDone ? ok('已交' + (r.workTitle ? '《' + gcEsc(r.workTitle) + '》' : '')) : no('未交' + (r.workTitle ? '（' + gcEsc(r.workTitle) + '）' : ''))) + '</div>') +
      '<div>餐敘：' + (+r.dinner ? '<b>' + r.dinner + ' 位</b>' + (c ? '（攜伴 ' + c + ' 位）' : '') : '<span class="muted">不參加</span>') + '</div>' +
      (regMeals().length && +r.dinner && !regVip(r) ? '<div>主餐：' + regDiners(r).map(function(d){ return (regDiners(r).length > 1 ? gcEsc(d.who) + ' ' : '') + regMealTag(d.meal) }).join('・') + '</div>' : '') +
      (c ? '<div>攜伴 DIY：' + (regDiy(r) ? '<b>' + regDiy(r) + ' 位</b>' : '<span class="muted">不參加</span>') + '</div>' : '') +
      (regVip(r) ? '' : '<div>繳費：' + (r.paid ? ok('$' + (+r.payAmt || 0).toLocaleString() + (r.payWay ? '・' + gcEsc(r.payWay) : '') + (r.paidAt ? '・' + evMd(r.paidAt.slice(0, 10)) : '') + (r.paidBy ? ' ' + gcEsc(r.paidBy) : '')) + (short > 0 ? ' ' + no('還差 $' + short.toLocaleString()) : '') : no('未繳・應收 $' + due.toLocaleString())) + '</div>') + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:6px;align-items:stretch"><label class="btn btn-outline btn-sm" style="cursor:pointer;text-align:center">' + (r.workImg ? '換照片' : '📷 上傳照片') + pick + '</label>' +
      '<button class="btn btn-outline btn-sm" onclick="regOpenOne(\'' + r.rid + '\')">編輯</button>' +
      '<div id="reg-qs-' + r.rid + '" class="muted" style="font-size:var(--fs-xs);max-width:110px;text-align:center">' + gcEsc(regQuickSt[r.rid] || '') + '</div></div></div>';
  }).join('');
}
function regNew(){ regEdit = { rid:'r' + Date.now().toString(36), name:'', phone:'', workDone:false, workTitle:'', workImg:'', dinner:1, companion:0, diy:0, paid:false, payAmt:regFeeNum(), payWay:'現金', note:'', _new:true }; renderEvents() }
/* 打開前先重讀：家長會自己點主餐，拿舊名單來存會把他剛選的蓋掉 */
async function regOpenOne(rid){
  try { regList = (await staffApi('/staff/events/reg', { id: regEv.id })).reg || {} } catch(e) { return alert('讀取失敗：' + e.message) }
  if (!regList[rid]) return renderEvents();
  regEdit = JSON.parse(JSON.stringify(regList[rid])); if (!regEdit.paid && !regEdit.payAmt) regEdit.payAmt = regDue(regEdit); renderEvents() }
/* 改攜伴／DIY 時，應收跟著算，金額也帶成應收（櫃檯有折扣再手動改金額） */
function regDueText(r){ var c = regComp(r), d = regDiy(r);
  return '應收 $' + regDue(r).toLocaleString() + '（會員本人 $' + regFeeNum().toLocaleString() + ' 已含 DIY' + (c ? '＋攜伴 $' + REG_COMP_FEE.toLocaleString() + '×' + c : '') + (d ? '＋攜伴 DIY $' + REG_DIY_FEE + '×' + d : '') + '）' }
function regDiyOpts(c, d){ var h = ''; for (var i = 1; i <= c; i++) h += '<option value="' + i + '"' + (d === i ? ' selected' : '') + '>' + (i === c && c > 1 ? '全部 ' + i + ' 位' : i + ' 位') + '</option>'; return h }
/* 讀表單上的攜伴／攜伴 DIY（沒勾就是 0） */
function regFormVals(){
  var g = function(id){ return document.getElementById(id) }, on = g('reg-comp-on').checked, c = on ? +g('reg-comp').value || 1 : 0;
  return { companion: c, diy: on && g('reg-diy-on').checked ? Math.min(c, +g('reg-diy').value || c) : 0 };
}
/* 每位攜伴一列：名字（選填，座位表上顯示）＋主餐。攜伴人數改了就重畫，已經填的保留 */
function regCompVals(r){ var cs = Array.isArray(r.comps) ? r.comps : Object.values(r.comps || {}); return cs.map(function(x){ return { n: (x && x.n) || '', m: (x && x.m) || '' } }) }
function regCompFromForm(){ var out = [], i = 0, n;
  while ((n = document.getElementById('reg-cn' + i))) { var m = document.getElementById('reg-cm' + i); out.push({ n: n.value.trim(), m: m ? m.value : '' }); i++ }
  return out }
function regCompRowsHtml(c, vals){
  var h = '', sel = 'padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)';
  for (var i = 0; i < c; i++){ var x = vals[i] || { n:'', m:'' };
    h += evRow('攜伴 ' + (i + 1), evInp('reg-cn' + i, x.n, 'text', 130, '名字（選填）') + (regMeals().length ? ' <select id="reg-cm' + i + '" style="' + sel + '">' + regMealOpts(x.m) + '</select>' : ''), i ? '' : '名字會顯示在座位表上，空白就顯示「' + (regEdit && regEdit.name ? gcEsc(regEdit.name) : '會員') + '+1」') }
  return h }
function regRecalc(){
  var g = function(id){ return document.getElementById(id) }, on = g('reg-comp-on').checked, c = on ? +g('reg-comp').value || 1 : 0, dOn = g('reg-diy-on'), dSel = g('reg-diy');
  g('reg-comp').style.display = on ? '' : 'none';
  g('reg-diy-row').style.display = on ? '' : 'none';
  if (!on) dOn.checked = false;
  /* 原本選「全部」的話，攜伴人數改了就跟著變 */
  var prev = +dSel.value || 0, all = !prev || prev >= dSel.options.length;
  dSel.innerHTML = regDiyOpts(c, all ? c : Math.min(prev, c));
  dSel.style.display = dOn.checked && c > 1 ? '' : 'none';
  var cr = g('reg-comp-rows'); if (cr) cr.innerHTML = regCompRowsHtml(c, regCompFromForm());
  var r = regFormVals();
  g('reg-amt').value = regDue(r);
  g('reg-due').textContent = regDueText(r);
}
function regFormHtml(){
  var r = regEdit, c = regComp(r), self = (+r.dinner || 0) > c, sel = 'padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)', comps = '', d = regDiy(r),
    box = 'border:1px solid var(--border);border-radius:10px;padding:12px 12px 2px;margin-bottom:12px', boxT = 'font-weight:600;margin-bottom:10px', chk = 'font-size:var(--fs-sm);display:inline-block;padding-top:7px;margin-right:8px';
  for (var i = 1; i <= 5; i++) comps += '<option value="' + i + '"' + (c === i ? ' selected' : '') + '>' + i + ' 位</option>';
  var ways = REG_WAYS.map(function(w){ return '<option' + (r.payWay === w ? ' selected' : '') + '>' + w + '</option>' }).join('');
  return '<div class="card"><div class="card-title">' + (r._new ? '新增報名' : '編輯報名') + '・' + gcEsc(regEv.title) + '</div>' +
    (evData.cloudinary ? '' : '<div class="card" style="background:#fbf6e8;border-color:var(--gold-line);font-size:var(--fs-sm)">伺服器還沒設定 Cloudinary，作品照片暫時不能上傳。</div>') +
    '<div style="display:flex;gap:16px;flex-wrap:wrap"><div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:4px">作品照片（印製前核對用）</div>' +
    '<div id="reg-pv" style="width:180px;height:180px;border-radius:10px;background:var(--bg3) center/contain no-repeat;border:1px solid var(--border)' + (r.workImg ? ";background-image:url('" + gcEsc(r.workImg) + "')" : '') + '"></div>' +
    '<label class="btn btn-outline btn-sm" style="margin-top:8px;display:inline-block;cursor:pointer">上傳作品照片<input type="file" accept="image/*" style="display:none" onchange="regPickImg(this)"></label> ' +
    '<button type="button" class="btn btn-outline btn-sm" style="margin-top:8px" onclick="regClearImg()">移除</button>' +
    '<div id="reg-st" class="muted" style="font-size:var(--fs-xs);margin-top:4px;max-width:200px"></div></div>' +
    '<div style="flex:1 1 320px">' +
    '<div style="' + box + '"><div style="' + boxT + '">① 會員本人　<span class="muted" style="font-weight:400;font-size:var(--fs-sm)">$' + regFeeNum().toLocaleString() + '，已含晚餐和 DIY，不用再加錢</span></div>' +
    evRow('姓名', '<span onchange="regNameFill()">' + evInp('reg-name', r.name, 'text', 220, '例：王小明') + '</span>', '填好姓名會自動帶出會員電話；空白的話會用電話找會員名字') +
    evRow('電話', evInp('reg-phone', r.phone, 'tel', 220, '09xxxxxxxx') + '<div id="reg-ph-hint" style="font-size:var(--fs-xs);margin-top:4px"></div>', '同一支電話重複報名會先提醒') +
    evRow('作品', '<label style="' + chk + '"><input type="checkbox" id="reg-work" ' + (r.workDone ? 'checked' : '') + '> 作品已繳交</label>') +
    evRow('作品名稱', evInp('reg-wtitle', r.workTitle, 'text', 260, '例：盛開的向日葵')) +
    evRow('餐敘', '<label style="' + chk + '"><input type="checkbox" id="reg-din" ' + (self ? 'checked' : '') + '> 本人參加餐敘</label>', '只交作品不吃飯才取消打勾') +
    (regMeals().length ? evRow('主餐', '<select id="reg-meal" style="' + sel + '">' + regMealOpts(r.meal || '') + '</select>') : '') + '</div>' +
    '<div style="' + box + '"><div style="' + boxT + '">② 攜伴　<span class="muted" style="font-weight:400;font-size:var(--fs-sm)">有帶家人朋友才勾，費用另外算</span></div>' +
    evRow('攜伴', '<label style="' + chk + '"><input type="checkbox" id="reg-comp-on" onchange="regRecalc()" ' + (c ? 'checked' : '') + '> 有攜伴</label>' +
      '<select id="reg-comp" onchange="regRecalc()" style="' + sel + (c ? '' : ';display:none') + '">' + comps + '</select>', '每位 $' + REG_COMP_FEE.toLocaleString() + '，含晚餐、藝術家領結（不含 DIY）') +
    '<div id="reg-diy-row"' + (c ? '' : ' style="display:none"') + '>' +
    evRow('攜伴 DIY', '<label style="' + chk + '"><input type="checkbox" id="reg-diy-on" onchange="regRecalc()" ' + (d ? 'checked' : '') + '> 攜伴也要做 DIY</label>' +
      '<select id="reg-diy" onchange="regRecalc()" style="' + sel + (d && c > 1 ? '' : ';display:none') + '">' + regDiyOpts(c, d || c) + '</select>', '攜伴每位加 $' + REG_DIY_FEE + '（會員本人的 DIY 已經含在裡面，這裡不用勾）') + '</div>' +
    '<div id="reg-comp-rows">' + regCompRowsHtml(c, regCompVals(r)) + '</div></div>' +
    evRow('繳費', '<label style="font-size:var(--fs-sm)"><input type="checkbox" id="reg-paid" ' + (r.paid ? 'checked' : '') + '> 已繳費</label>　金額 $' + evInp('reg-amt', r.payAmt || '', 'number', 100) +
      ' <select id="reg-way" style="' + sel + '">' + ways + '</select><div id="reg-due" style="font-size:var(--fs-sm);margin-top:6px;font-weight:600">' + regDueText(r) + '</div>',
      r.paid && r.paidAt ? '已於 ' + evMd(r.paidAt.slice(0, 10)) + ' 由 ' + gcEsc(r.paidBy || '—') + ' 登記收款' : '') +
    evRow('備註', evInp('reg-note', r.note, 'text', 300, '例：絲巾要印大一點、跟朋友同桌…')) +
    '<input type="hidden" id="reg-img" value="' + gcEsc(r.workImg || '') + '">' +
    '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap"><button class="btn btn-gold" onclick="regSave()">儲存</button><button class="btn btn-outline" onclick="regEdit=null;renderEvents()">取消</button>' +
    (r._new ? '' : '<button class="btn btn-del" style="margin-left:auto" onclick="regDel()">刪除這筆報名</button>') + '</div>' +
    '</div></div></div>';
}
/* 打姓名自動帶會員電話（2026-12-13）：剛好一位就直接填，同名的列出來點；已經自己填電話的不動 */
var regMem = null, regAutoPh = '';
async function regNameFill(){
  var g = function(id){ return document.getElementById(id) }, k = function(s){ return String(s || '').replace(/\s/g, '') }, nm = k(g('reg-name').value);
  if (g('reg-phone').value && g('reg-phone').value !== regAutoPh) return;
  g('reg-phone').value = regAutoPh = ''; g('reg-ph-hint').textContent = '';
  if (!nm) return;
  try { regMem = regMem || await staffMembers() } catch(e) { return }   /* 查不到會員就照舊自己填 */
  if (!g('reg-name') || k(g('reg-name').value) !== nm || g('reg-phone').value) return;
  var hit = Object.keys(regMem).filter(function(p){ var m = regMem[p]; return /^09\d{8}$/.test(p) && m && !m.archived && k(m.name) === nm });
  if (hit.length === 1) { regPhPick(hit[0]); return }
  /* 會員常只登記名字沒有姓（曾宏燁＝「宏燁」）：沒有一字不差的，就列出名字相近的讓人選，不自動帶 */
  var near = !hit.length;
  if (near) hit = Object.keys(regMem).filter(function(p){ var m = regMem[p], x = m && k(m.name); return /^09\d{8}$/.test(p) && m && !m.archived && x.length > 1 && nm.length > 1 && (nm.indexOf(x) >= 0 || x.indexOf(nm) >= 0) }).slice(0, 6);
  g('reg-ph-hint').innerHTML = hit.length ? (near ? '名字相近的會員，是的話請點：' : '有 ' + hit.length + ' 位同名會員，請選：') + hit.map(function(p){ return ' <button type="button" class="btn btn-outline btn-sm" onclick="regPhPick(\'' + p + '\')">' + gcEsc(regMem[p].name) + ' ' + p + '</button>' }).join('') : '會員裡沒有這個名字，電話請自己填（沒有也可以先存）';
}
function regPhPick(p){ document.getElementById('reg-phone').value = regAutoPh = p; document.getElementById('reg-ph-hint').textContent = '✓ 從會員資料帶入，請看一眼對不對' }
/* 作品照片：最長邊 1600px（看得清楚細節）、轉 JPEG 再傳 Cloudinary */
function regPickImg(inp){
  var f = inp.files && inp.files[0]; if (!f) return;
  var st = document.getElementById('reg-st'); st.textContent = '處理照片中…';
  var url = URL.createObjectURL(f), im = new Image();
  im.onload = async function(){
    var k = Math.min(1, 1600 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
    cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
    try {
      st.textContent = '上傳中…';
      var j = await staffApi('/staff/events/reg/img', { id: regEv.id, rid: regEdit.rid, dataUrl: cv.toDataURL('image/jpeg', .88) });
      document.getElementById('reg-img').value = j.url;
      document.getElementById('reg-pv').style.backgroundImage = "url('" + j.url + "')";
      st.textContent = '✅ 照片已上傳，記得按「儲存」';
    } catch(e) { st.textContent = '❌ ' + e.message }
  };
  im.onerror = function(){ st.textContent = '❌ 這個檔案打不開' };
  im.src = url;
}
/* 名單上直接點照片／按鈕上傳：傳完自動存進這筆報名，不用進編輯頁 */
var regQuickSt = {};
function regQuickSet(rid, t){ regQuickSt[rid] = t; var el = document.getElementById('reg-qs-' + rid); if (el) el.textContent = t }
function regQuickImg(inp, rid){
  var f = inp.files && inp.files[0]; if (!f) return;
  if (!evData.cloudinary) return alert('伺服器還沒設定 Cloudinary，作品照片暫時不能上傳。');
  var evId = regEv.id;
  regQuickSet(rid, '處理照片中…');
  var url = URL.createObjectURL(f), im = new Image();
  im.onload = async function(){
    var k = Math.min(1, 1600 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
    cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
    try {
      regQuickSet(rid, '上傳中…');
      var j = await staffApi('/staff/events/reg/img', { id: evId, rid: rid, dataUrl: cv.toDataURL('image/jpeg', .88) });
      /* 存檔前重抓這一筆最新的內容，免得蓋掉別人剛改的繳費／作品狀態 */
      var cur = ((await staffApi('/staff/events/reg', { id: evId })).reg || {})[rid];
      if (!cur) throw new Error('這筆報名已經被刪掉了');
      cur.workImg = j.url;
      var s = await staffApi('/staff/events/reg/save', { id: evId, r: cur });
      regQuickSt[rid] = '';
      if (regEv && regEv.id === evId){ regList[rid] = s.r; if (!regEdit) regListOnly() }
    } catch(e) { regQuickSet(rid, '❌ ' + e.message) }
  };
  im.onerror = function(){ regQuickSet(rid, '❌ 這個檔案打不開') };
  im.src = url;
}
function regClearImg(){
  document.getElementById('reg-img').value = '';
  document.getElementById('reg-pv').style.backgroundImage = '';
  document.getElementById('reg-st').textContent = '照片已移除，記得按「儲存」';
}
async function regSave(){
  var v = function(id){ return document.getElementById(id).value.trim() }, fv = regFormVals();
  var r = { rid: regEdit.rid, name: v('reg-name'), phone: v('reg-phone').replace(/\D/g, ''), workDone: document.getElementById('reg-work').checked, workTitle: v('reg-wtitle'),
    workImg: v('reg-img'), companion: fv.companion, diy: fv.diy, dinner: (document.getElementById('reg-din').checked ? 1 : 0) + fv.companion, paid: document.getElementById('reg-paid').checked, payAmt: +v('reg-amt') || 0, payWay: v('reg-way'), note: v('reg-note'),
    meal: document.getElementById('reg-meal') ? v('reg-meal') : (regEdit.meal || ''), comps: regCompFromForm().slice(0, fv.companion) };
  if (!r.name && !r.phone) return alert('請填姓名或電話');
  if (regMeals().length) { var noM = regDiners(r).filter(function(d){ return !d.meal }).length;
    if (noM && !confirm('還有 ' + noM + ' 位沒選主餐，確定先存？')) return }
  if (r.phone && !/^09\d{8}$/.test(r.phone)) return alert('電話要 09 開頭 10 碼');
  if (r.paid && !r.payAmt && !regVip(r) && !confirm('勾了已繳費但金額是 0，確定嗎？')) return;
  var dup = r.phone && regRows().filter(function(x){ return x.phone === r.phone && x.rid !== r.rid })[0];
  if (dup && !confirm('這支電話已經報名過了（' + dup.name + '），確定要再登記一筆？')) return;
  try {
    var j = await staffApi('/staff/events/reg/save', { id: regEv.id, r: r });
    regList[j.r.rid] = j.r; regEdit = null; renderEvents();
  } catch(e) { alert('儲存失敗：' + e.message) }
}
async function regDel(){
  if (!confirm('確定刪除「' + regEdit.name + '」這筆報名？' + (regEdit.paid ? '\n（這筆有繳費紀錄，刪了就查不到了）' : ''))) return;
  try { await staffApi('/staff/events/reg/delete', { id: regEv.id, rid: regEdit.rid }); delete regList[regEdit.rid]; regEdit = null; renderEvents() }
  catch(e) { alert('刪除失敗：' + e.message) }
}
/* ══════════════════════════════════════════════════════════
   🍽️ 餐敘座位表（2026-11-16，大熊給的場地手繪圖）：上面投影、左邊取餐、中間兩排各 5 桌、下面入口；一桌 4 位，預設 10 桌＝40 位。
   點空位子 → 右邊挑報名的人（整組一起坐，攜伴也各有位子）；點有人的位子 → 右邊顯示他點的主餐、可以換位子／移出。
   桌名點一下就能改（主桌、親友桌…，像婚禮座位圖）。
   資料在 f9ef7 events/seat/{活動id}，透過 /staff/events/seat* 一格一格存，兩個人同時排不會互相蓋掉。
   ══════════════════════════════════════════════════════════ */
var regView = 'list', seatData = null, seatSel = null, seatMsg = '', seatMap = null;
async function seatOpen(){
  regView = 'seat'; seatSel = null; seatMsg = ''; seatData = null; renderEvents();
  try { seatData = (await staffApi('/staff/events/seat', { id: regEv.id })).seat || {} }
  catch(e) { alert('讀不到座位表：' + e.message); regView = 'list' }
  renderEvents();
}
/* 2026-12-11 改成鹽與胡椒餐酒館的實際擺法（Ethan 給的平面圖）：Q3～Q7 直的一排靠上、Q2／Q1 橫的靠窗、中間中島 buffet、右邊投影布幕／音響／廁所／入口。
   一桌 6 位（直桌：上 1、左 2、右 2、下 1；橫桌：上 2、左 1、右 1、下 2），沒放椅子的位子可以「關掉」（events/seat/{id}.off），自動排、人數上限都不算它。
   桌號 t＝0～6 對應 Q1～Q7（家長行前資訊顯示「Q3 桌」，跟現場桌牌一樣）。 */
var SEAT_PER = 6, SEAT_V = [2, 3, 4, 5, 6], SEAT_H = [1, 0], seatOffMode = false;
function seatN(){ return 7 }
function seatOff(){ return (seatData && seatData.off) || {} }
function seatIsOff(k){ return !!seatOff()[k] }
function seatTName(t){ return 'Q' + (+t + 1) }
function seatCap(){ var c = 0; for (var t = 0; t < 7; t++) for (var i = 0; i < SEAT_PER; i++) if (!seatIsOff(t + '-' + i)) c++; return c }
/* 平面圖：cell(t,i) 給座位格內容，tb(t) 給桌面字；後台（px）跟座位海報（mm）共用同一個結構，各自的樣式表決定大小 */
function seatRoom(cell, tb){
  var V = function(t){ return '<div class="sv">' + cell(t,0,'a') + cell(t,1,'l1') + cell(t,2,'l2') + '<div class="tbb">' + tb(t) + '</div>' + cell(t,3,'r1') + cell(t,4,'r2') + cell(t,5,'b') + '</div>' };
  var H = function(t){ return '<div class="sh">' + cell(t,0,'a1') + cell(t,1,'a2') + cell(t,2,'l') + '<div class="tbb">' + tb(t) + '</div>' + cell(t,3,'r') + cell(t,4,'b1') + cell(t,5,'b2') + '</div>' };
  return '<div class="rm"><div class="rm-win">靠窗</div><div class="rm-main">' +
    '<div class="rm-top">' + SEAT_V.map(V).join('') + '<div class="rm-scr">投影布幕</div></div>' +
    '<div class="rm-bot"><div class="rm-hs">' + SEAT_H.map(H).join('') + '</div><div class="rm-bf">中島（buffet 餐檯）</div></div>' +
    '</div><div class="rm-side"><div class="rm-x">音響</div><div class="rm-x">廁所</div><div class="rm-x rm-in">入口 🚪</div></div></div>';
}
function seatAt(){ return (seatData && seatData.at) || {} }
function seatNames(){ return (seatData && seatData.names) || {} }
/* 位子上坐的是誰（報名被刪、攜伴變少的話，那格就當空的） */
function seatWho(k){ var v = seatAt()[k]; return v && seatMap ? seatMap[v] || null : null }
function seatWhere(){ var w = {}, n = seatN(); Object.keys(seatAt()).forEach(function(k){ if (+k.split('-')[0] < n && seatWho(k)) w[seatAt()[k]] = k }); return w }
function seatLbl(k){ var a = k.split('-'), nm = seatNames()[a[0]]; return seatTName(a[0]) + ' 桌' + (nm ? '（' + gcEsc(nm) + '）' : '') + '第 ' + (+a[1] + 1) + ' 位' }
function seatHtml(){
  var e = regEv, h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">' +
    '<button class="btn btn-outline btn-sm" onclick="regView=\'list\';renderEvents()">← 報名名單</button><span>🍽️ 餐敘座位表・' + gcEsc(e.title) + '</span>' +
    '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="seatOpen()">↻ 重新讀取</button>' +
    '<button class="btn btn-gold btn-sm" onclick="seatPoster(false)">🖨️ 座位海報</button><button class="btn btn-outline btn-sm" onclick="seatPoster(true)">🍽️ 廚房版（含主餐）</button></div>';
  if (!seatData || !regList) return h + '<div class="empty">載入座位表中…</div></div>';
  seatMap = {}; var all = [];
  regRows().forEach(function(r){ regDiners(r).forEach(function(d){ seatMap[d.key] = d; all.push(d) }) });
  var where = seatWhere(), sat = all.filter(function(d){ return where[d.key] }).length;
  h += '<div class="muted" style="font-size:var(--fs-xs);line-height:1.8;margin-bottom:8px">點<b>空位子</b>→ 在下面點要坐這裡的人；點<b>有人的位子</b>看主餐、換位子。點桌號可以加桌名（例：主桌）。' +
    '　<button class="btn btn-sm ' + (seatOffMode ? 'btn-gold' : 'btn-outline') + '" onclick="seatOffMode=!seatOffMode;seatSel=null;renderEvents()">' + (seatOffMode ? '✓ 關座位中：點空位子關掉／打開，好了按這裡' : '🚫 關掉沒放椅子的座位') + '</button></div>';
  var room = seatRoom(seatCellHtml, seatTbHtml);
  h += SEAT_CSS + '<div class="seat-box">' + room + '</div><div id="seat-side">' + seatSideHtml(all, where, sat) + '</div>';
  return h + '</div>';
}
/* 後台平面圖樣式（2026-12-13 大熊：不要左右滑）：寬的螢幕整張平面圖縮放到剛好；窄的（手機、直的平板）桌子自動換行往下排，格子維持好點的大小 */
var SEAT_CSS = '<style>' +
  '.seat-box{container-type:inline-size;margin-bottom:12px}#seat-side{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 12px;align-items:start}' +
  '.rm{display:flex;gap:10px;box-sizing:border-box;border:2px solid #4a4a6a;border-radius:8px;padding:14px 10px;background:#fbfaf6}' +
  '.rm-win{writing-mode:vertical-rl;letter-spacing:8px;font-size:12px;color:#7a7a7a;border-right:3px double #9ab;padding-right:4px;text-align:center}' +
  '.rm-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:22px}.rm-top{display:flex;gap:16px;align-items:center}' +
  '.rm-scr{writing-mode:vertical-rl;background:#222;color:#fff;font-size:12px;letter-spacing:4px;padding:10px 4px;border-radius:3px;margin-left:auto}' +
  '.rm-bot{display:flex;gap:24px;align-items:center}.rm-hs{display:flex;flex-direction:column;gap:22px}' +
  '.rm-bf{flex:1;border:2px solid #555;border-radius:6px;padding:30px 10px;text-align:center;color:#555;font-size:13px;background:#fff}' +
  '.rm-side{display:flex;flex-direction:column;gap:10px;justify-content:flex-start;width:52px}.rm-x{border:1px solid #888;border-radius:4px;font-size:11px;text-align:center;padding:6px 2px;color:#666;background:#fff}.rm-in{margin-top:auto}' +
  '.sv{flex:1 1 0;min-width:0;max-width:210px;display:grid;grid-template-columns:minmax(0,1fr) 30px minmax(0,1fr);grid-template-rows:auto auto auto auto;gap:5px;grid-template-areas:"a a a" "l1 t r1" "l2 t r2" "b b b"}.sv>.sc:first-child,.sv>.sc:last-child{justify-self:center;width:calc(50% - 10px)}' +
  '.sh{display:grid;grid-template-columns:64px 64px 64px 64px;gap:5px;grid-template-areas:". a1 a2 ." "l t t r" ". b1 b2 ."}' +
  '.tbb{grid-area:t;background:#e9dcc0;border:1px solid #c9b48a;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:#6b5428;cursor:pointer;min-height:34px;text-align:center;line-height:1.2}' +
  '.sv .tbb{writing-mode:vertical-rl}' +
  '.sc{min-height:42px;border-radius:9px;padding:3px 4px;font-size:12px;line-height:1.3;cursor:pointer;min-width:0;box-sizing:border-box}' +
  '@container (max-width:819px){.rm{padding:12px 6px}.rm-win,.rm-side,.rm-scr,.rm-bf{display:none}.rm-top{flex-wrap:wrap;justify-content:center;gap:20px 12px}.sv{flex:0 0 calc(50% - 6px);max-width:190px}.rm-bot,.rm-hs{width:100%}.rm-hs{align-items:center}.sh{width:100%;max-width:340px;grid-template-columns:repeat(4,minmax(0,1fr))}}' +
  '</style>';
function seatTbHtml(t){ var nm = seatNames()[t] || ''; return '<span onclick="seatRename(' + t + ')" title="點我加桌名">' + seatTName(t) + (nm ? '・' + gcEsc(nm) : '') + '</span>' }
function seatCellHtml(t, si, area){
  var k = t + '-' + si, d = seatWho(k), on = seatSel && (seatSel.k === k || seatSel.from === k), mv = seatSel && seatSel.mode === 'move', off = seatIsOff(k) && !d;
  var st = 'grid-area:' + area + ';' + (on ? 'outline:2px solid #c9a24a;outline-offset:1px;' : '');
  if (d) return '<div class="sc" onclick="seatClick(\'' + k + '\')" style="' + st + 'background:#fff;border:1.5px solid ' + regMealCol(d.meal) + '"><div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + gcEsc(d.short) + '</div>' +
    '<div style="font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:' + (d.meal ? regMealCol(d.meal) : '#c0392b') + '">' + (d.meal ? gcEsc(d.meal) : (regMeals().length ? '未選主餐' : '')) + '</div></div>';
  if (off) return '<div class="sc" onclick="seatClick(\'' + k + '\')" style="' + st + 'background:#eee;border:1px solid #ddd;color:#bbb;display:flex;align-items:center;justify-content:center;font-size:11px">' + (seatOffMode ? '已關・點開' : '—') + '</div>';
  return '<div class="sc" onclick="seatClick(\'' + k + '\')" style="' + st + 'border:1.5px dashed ' + (mv ? '#c9a24a;background:#fff8e6' : seatOffMode ? '#c0392b' : '#c8c8c8') + ';color:' + (seatOffMode ? '#c0392b' : '#b0b0b0') + ';display:flex;align-items:center;justify-content:center;font-size:' + (seatOffMode ? '11px' : '16px') + '">' + (seatOffMode ? '點我關掉' : '＋') + '</div>';
}
function seatSideHtml(all, where, sat){
  var box = 'border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:var(--fs-sm);line-height:1.8';
  var h = seatMsg ? '<div style="' + box + ';background:#fff8e6">' + seatMsg + '</div>' : '';
  if (!regMeals().length || seatMenuEdit) {
    var ms = regMeals();
    h += '<div style="' + box + ';background:#fff8e6"><b>這場餐敘的主餐選項</b>' + (ms.length ? '' : '　<span class="muted" style="font-size:var(--fs-xs)">先把菜單打好（只要打一次），排位子時就能直接點每個人的主餐</span>') +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0">' + [0,1,2,3,4,5].map(function(i){
        return '<input id="seat-meal' + i + '" value="' + gcEsc(ms[i] || '') + '" placeholder="' + (i < 4 ? '主餐 ' + (i + 1) : '（選填）') + '" style="min-width:0;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm)">' }).join('') + '</div>' +
      '<button class="btn btn-gold btn-sm" onclick="seatSaveMenu()">存主餐選項</button>' + (ms.length ? ' <button class="btn btn-outline btn-sm" onclick="seatMenuEdit=false;renderEvents()">取消</button>' : '') + '</div>';
  } else h += '<div style="text-align:right;margin:-4px 0 6px;grid-column:1/-1"><button class="btn btn-outline btn-sm" onclick="seatMenuEdit=true;renderEvents()">✏️ 改主餐選項</button></div>';
  var sel = seatSel, d = sel && sel.k ? seatWho(sel.k) : null;
  if (sel && sel.mode === 'move') {
    var md = seatWho(sel.from);
    h += '<div style="' + box + '"><b>換位子：' + gcEsc(md ? md.name : '') + '</b><br>往上點另一個位子換過去；那個位子有人的話，兩個人會互換。<br>' +
      '<button class="btn btn-outline btn-sm" onclick="seatSel=null;renderEvents()">取消</button></div>';
  } else if (sel && d) {
    var r = regList[d.rid] || {}, grp = regDiners(r);
    h += '<div style="' + box + '"><div class="muted" style="font-size:var(--fs-xs)">' + seatLbl(sel.k) + '</div>' +
      '<div style="font-size:18px;font-weight:600">' + gcEsc(d.name) + ' <span class="muted" style="font-size:var(--fs-sm);font-weight:400">' + gcEsc(regVip(r) ? '館內貴賓' : d.who === '本人' ? '會員本人' : d.who + '・' + r.name + '帶來的') + '</span></div>' +
      (r.phone ? '<div class="muted">' + gcEsc(r.phone) + '</div>' : '') + (regVip(r) ? seatVipNameHtml(r) : '') +
      (regMeals().length ? '<div style="margin:6px 0 2px;font-size:16px">主餐：' + regMealTag(d.meal) + '</div>' + seatMealBtns(d.key, d.meal, 'seatSetMeal') : '') +
      (grp.length > 1 ? '<div style="margin-top:8px;border-top:1px dashed var(--border);padding-top:6px"><b>同一組 ' + grp.length + ' 位</b>' + (regMeals().length ? '<span class="muted" style="font-size:var(--fs-xs)">（直接點每個人要的主餐）</span>' : '') + grp.filter(function(g){ return g.key !== d.key }).map(function(g){
        return '<div style="margin-top:6px"><b>' + gcEsc(g.name) + '</b> <span class="muted">' + (where[g.key] ? seatTName(where[g.key].split('-')[0]) + ' 桌' : '還沒排') + '</span>' +
          (regMeals().length ? seatMealBtns(g.key, g.meal, 'seatSetMeal') : '') + '</div>' }).join('') + '</div>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn btn-gold btn-sm" onclick="seatSel={mode:\'move\',from:\'' + sel.k + '\'};renderEvents()">換位子</button>' +
      '<button class="btn btn-outline btn-sm" onclick="seatClear([\'' + d.key + '\'])">移出座位</button>' +
      (regVip(r) ? '<button class="btn btn-outline btn-sm" onclick="seatVipDel(\'' + d.rid + '\')">這位貴賓不來了</button>' : '') +
      (grp.length > 1 ? '<button class="btn btn-outline btn-sm" onclick="seatClear(' + gcEsc(JSON.stringify(grp.map(function(g){ return g.key }))).replace(/"/g, "'") + ')">整組移出</button>' : '') +
      '<button class="btn btn-outline btn-sm" onclick="seatSel=null;renderEvents()">關閉</button></div></div>';
  } else if (sel && sel.mode === 'pick') {
    var vips = [1, 2, 3, 4, 5].map(seatVip), groups = regRows().filter(function(r){ return vips.indexOf(r) < 0 }).map(function(r){ return regDiners(r).filter(function(x){ return !where[x.key] }) }).filter(function(g){ return g.length });
    h += '<div style="' + box + '"><b>' + seatLbl(sel.k) + '要坐誰？</b>　<button class="btn btn-outline btn-sm" onclick="seatSel=null;renderEvents()">取消</button>' + seatVipHtml(where) +
      (groups.length ? '<div class="muted" style="font-size:var(--fs-xs)">' + (regMeals().length ? '在名字旁邊<b>直接點主餐</b>，就坐進這個位子、主餐也一起記好。' : '') + '整組一起來的按「整組入座」，坐好後再點每個人的主餐。</div>' + groups.map(function(g){
        var keys = g.map(function(x){ return x.key });
        return '<div style="border-top:1px dashed var(--border);padding-top:6px;margin-top:6px"><b>' + gcEsc(regList[g[0].rid].name) + '</b> <span class="muted">' + g.length + ' 位還沒排</span>' +
          (g.length > 1 ? ' <button class="btn btn-gold btn-sm" onclick="seatPlace(\'' + sel.k + '\',' + gcEsc(JSON.stringify(keys)).replace(/"/g, "'") + ')">整組入座</button>' : '') +
          g.map(function(x){
            return '<div style="margin-top:4px">' + (regMeals().length ? '<span style="font-weight:600">' + gcEsc(x.name) + '</span>' + seatMealBtns(x.key, x.meal, 'seatPickMeal') +
              '<button class="btn btn-outline btn-sm" style="margin-top:2px" onclick="seatPlace(\'' + sel.k + '\',[\'' + x.key + '\'])">先入座，主餐等一下再點</button>'
              : '<button class="btn btn-outline btn-sm" onclick="seatPlace(\'' + sel.k + '\',[\'' + x.key + '\'])">' + gcEsc(x.name) + '</button>') + '</div>' }).join('') + '</div>' }).join('')
        : '<div class="muted">報名用餐的人都排好了。</div>') + '</div>';
  }
  var left = all.filter(function(x){ return !where[x.key] });
  h += '<div style="' + box + '"><div>已入座 <b>' + sat + '</b> / 用餐 <b>' + all.length + '</b> 位' + '　<span class="muted">開放座位 ' + seatCap() + ' 位</span>' + (all.length > seatCap() ? '　<span style="color:#c0392b">位子不夠，請打開一些關掉的座位</span>' : '') + '</div>' +
    (regMeals().length ? '<div>' + regMeals().map(function(m){ return regMealTag(m) + ' <b>' + all.filter(function(x){ return x.meal === m }).length + '</b>' }).join('　') +
      (all.some(function(x){ return !x.meal }) ? '　<span style="color:#c0392b">未選 ' + all.filter(function(x){ return !x.meal }).length + '</span>' : '') + '</div>' : '') +
    (left.length ? '<div style="margin-top:4px"><b>還沒排位子（' + left.length + '）</b><br><span class="muted">' + left.map(function(x){ return gcEsc(x.short) }).join('、') + '</span></div>' +
      '<button class="btn btn-outline btn-sm" style="margin-top:6px" onclick="seatAuto()">⚡ 剩下的人自動排</button>' : '') + '</div>';
  return h;
}
function seatClick(k){
  seatMsg = '';
  if (seatOffMode) {
    if (seatWho(k)) { seatMsg = '這個位子有人坐，要先把他移出或換位子才能關掉。'; return renderEvents() }
    var o = {}; o[k] = !seatIsOff(k); return seatSave({}, null, null, o);
  }
  if (seatIsOff(k) && !seatWho(k)) { seatMsg = '這個位子關掉了（沒放椅子）。要用的話，先按上面「🚫 關掉沒放椅子的座位」再點它打開。'; seatSel = null; return renderEvents() }
  if (seatSel && seatSel.mode === 'move') {
    var from = seatSel.from; seatSel = null;
    if (from === k) return renderEvents();
    var a = seatAt()[from], b = seatWho(k) ? seatAt()[k] : null, p = {};
    p[from] = b; p[k] = a;
    return seatSave(p);
  }
  seatSel = seatWho(k) ? { mode: 'info', k: k } : { mode: 'pick', k: k };
  renderEvents();
  /* 選人那塊在座位圖下面，點了位子看不全才捲，捲到剛好看得到就停 */
  var sd = document.getElementById('seat-side');
  if (sd && sd.getBoundingClientRect().bottom > innerHeight) sd.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
/* 從點的位子開始、同一桌的空位依序坐；這桌不夠就提醒，剩下的人留在「還沒排」 */
function seatPlace(k, keys){
  var a = k.split('-'), t = +a[0], s0 = +a[1], free = [];
  for (var i = 0; i < SEAT_PER; i++){ var kk = t + '-' + ((s0 + i) % SEAT_PER); if (!seatWho(kk) && !seatIsOff(kk)) free.push(kk) }
  var p = {}; keys.slice(0, free.length).forEach(function(x, i){ p[free[i]] = x });
  seatMsg = keys.length > free.length ? '⚠️ 這桌只剩 ' + free.length + ' 個空位，還有 ' + (keys.length - free.length) + ' 位沒排到，請點別桌的空位子繼續排。' : '';
  seatSel = null; seatSave(p);
}
/* ⭐ 座位表直接排貴賓 1～5（2026-12-13）：點空位 → 點貴賓幾號就坐下，名單上還沒有這位就順手建好；主餐在坐好後的畫面點 */
function seatVip(n){ return regRows().filter(function(r){ return r.rid === 'vip' + n || (regVip(r) && r.name === '貴賓' + n) })[0] }
function seatVipHtml(where){
  var b = '';
  for (var n = 1; n <= 5; n++){ var r = seatVip(n), k = r && where[r.rid + '.s'];
    b += k ? '<span class="muted">' + gcEsc(r.name) + '（' + seatTName(k.split('-')[0]) + '）</span>' : '<button class="btn btn-gold btn-sm" onclick="seatVipPlace(' + n + ')">' + gcEsc(r ? r.name : '貴賓' + n) + '</button>' }
  return '<div style="border-top:1px dashed var(--border);padding-top:6px;margin-top:6px"><b>⭐ 館內貴賓</b> <span class="muted" style="font-size:var(--fs-xs)">點一下就坐這裡，接著填姓名、點主餐</span><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px">' + b + '</div></div>';
}
async function seatVipPlace(n){
  var k = seatSel && seatSel.k, evId = regEv.id, r = seatVip(n);
  if (!k || regVipBusy) return;
  if (!r) {
    regVipBusy = true;
    try { regList = (await staffApi('/staff/events/reg', { id: evId })).reg || {};
      r = seatVip(n) || (await staffApi('/staff/events/reg/save', { id: evId, r: regVipRec('vip' + n, n, '') })).r } catch(e) { alert('新增貴賓失敗：' + e.message) }
    regVipBusy = false;
    if (!r || !regEv || regEv.id !== evId || !regList || !seatData) return;
    regList[r.rid] = r;
  }
  if (seatWho(k)) return renderEvents();
  seatPlace(k, [r.rid + '.s']); seatSel = { mode: 'info', k: k }; renderEvents();
}
/* 貴賓姓名（2026-12-13）：直接在座位表改，跟主餐同一條隊伍一筆一筆存，不會互相蓋掉 */
function seatVipNameHtml(r){
  var dft = /^貴賓\d+$/.test(r.name);
  return '<label for="seat-vipnm" style="display:block;margin-top:6px;font-weight:600">貴賓姓名</label><div style="display:flex;gap:6px;margin-bottom:4px">' +
    '<input id="seat-vipnm" data-rid="' + r.rid + '" maxlength="20" value="' + (dft ? '' : gcEsc(r.name)) + '" placeholder="請輸入姓名（現在顯示「' + gcEsc(r.name) + '」）" onchange="seatVipFlush()" onkeydown="if(event.key===\'Enter\'&&!event.isComposing)this.blur()" style="flex:1;min-width:0;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:16px">' +
    '<button class="btn btn-gold btn-sm" onclick="renderEvents()">存姓名</button></div>';
}
function seatVipFlush(){
  var el = document.getElementById('seat-vipnm'); if (!el || !regList) return;
  var v = el.value.trim(), rid = el.dataset.rid, loc = regList[rid];
  if (!loc || !v || v === loc.name) return;
  loc.name = v;
  seatMealQ = seatMealQ.then(function(){ return seatVipNameNow(rid, v) });
}
async function seatVipNameNow(rid, v){
  var evId = regEv.id;
  try {
    var cur = ((await staffApi('/staff/events/reg', { id: evId })).reg || {})[rid];
    if (!cur) throw new Error('這位貴賓已經被刪掉了');
    cur.name = v;
    var j = await staffApi('/staff/events/reg/save', { id: evId, r: cur });
    if (regEv && regEv.id === evId && regList) { regList[rid] = j.r; seatRedraw() }
  } catch(e) { alert('姓名存檔失敗：' + e.message + '\n會重新讀一次名單'); regReload() }
}
/* 存完回來的重畫：正在打姓名就先不畫，免得把打到一半的字洗掉 */
function seatRedraw(){ var a = document.activeElement; if (!a || a.id !== 'seat-vipnm') renderEvents() }
async function seatVipDel(rid){
  if (!confirm('「' + regList[rid].name + '」不來了？會空出位子，也不算進主餐份數。')) return;
  try { await staffApi('/staff/events/reg/delete', { id: regEv.id, rid: rid }) } catch(e) { return alert('取消失敗：' + e.message) }
  delete regList[rid]; seatClear([rid + '.s']);
}
function seatClear(keys){
  var p = {}, at = seatAt();
  Object.keys(at).forEach(function(k){ if (keys.indexOf(at[k]) >= 0) p[k] = null });
  seatSel = null; seatSave(p);
}
/* 還沒排的人照報名順序自動排：整組優先找坐得下的那一桌，都坐不下才拆開 */
function seatAuto(){
  var where = seatWhere(), n = seatN(), free = {}, p = {}, miss = 0;
  for (var t = 0; t < n; t++){ free[t] = []; for (var i = 0; i < SEAT_PER; i++) if (!seatWho(t + '-' + i) && !seatIsOff(t + '-' + i)) free[t].push(t + '-' + i) }
  var groups = regRows().map(function(r){ return regDiners(r).filter(function(x){ return !where[x.key] }).map(function(x){ return x.key }) }).filter(function(g){ return g.length });
  if (!groups.length) return;
  if (!confirm('把還沒排位子的 ' + groups.reduce(function(s, g){ return s + g.length }, 0) + ' 位照報名順序自動排進空位？（已經排好的人不會動）')) return;
  groups.forEach(function(g){
    var t = -1; for (var i = 0; i < n; i++) if (free[i].length >= g.length) { t = i; break }
    g.forEach(function(x){
      var tt = t >= 0 && free[t].length ? t : -1;
      if (tt < 0) for (var j = 0; j < n; j++) if (free[j].length) { tt = j; break }
      if (tt < 0) { miss++; return }
      p[free[tt].shift()] = x;
    });
  });
  seatMsg = miss ? '⚠️ 位子不夠，還有 ' + miss + ' 位沒排到，請打開一些關掉的座位。' : '';
  seatSel = null; seatSave(p);
}
function seatRename(t){
  var v = prompt(seatTName(t) + ' 桌的桌名（例：主桌、親友桌、老師桌；空白＝不取名，就只顯示 ' + seatTName(t) + '）', seatNames()[t] || '');
  if (v == null) return;
  var nm = {}; nm[t] = v.trim(); seatSave({}, nm);
}
async function seatSave(at, names, n, off){
  /* 先畫上去，存失敗再重讀 */
  seatData.at = seatData.at || {}; Object.keys(at || {}).forEach(function(k){ if (at[k]) seatData.at[k] = at[k]; else delete seatData.at[k] });
  if (names) { seatData.names = seatData.names || {}; Object.keys(names).forEach(function(k){ seatData.names[k] = names[k] }) }
  if (n != null) seatData.n = +n;
  if (off) { seatData.off = seatData.off || {}; Object.keys(off).forEach(function(k){ if (off[k]) seatData.off[k] = true; else delete seatData.off[k] }) }
  renderEvents();
  try { seatData = (await staffApi('/staff/events/seat/save', { id: regEv.id, at: at || {}, names: names || {}, n: n == null ? null : +n, off: off || {} })).seat || {}; seatRedraw() }
  catch(e) { alert('座位存檔失敗：' + e.message + '\n會重新讀一次座位表'); seatOpen() }
}
/* 座位表上直接改主餐：重抓這筆最新的再存，免得蓋掉別人剛改的繳費 */
var seatMenuEdit = false, seatMealQ = Promise.resolve();
/* 🖨️ 座位海報（2026-11-16）：開新視窗排成 A3 直式（297×420mm），上面用活動海報的上半部（標題＋花），
   下面是場地圖＋每桌桌名與名字。按「列印／存成 PDF」→ 印刷店等比放大成 A2（2026-11-16 大熊選 A2，海報圖只有 1055px，A1 會糊）。
   withMeal＝廚房／外場上菜用，名字旁邊加主餐；貼公布欄用的不放主餐。 */
function seatPoster(withMeal){
  if (!seatData || !regList) return;
  seatMap = {}; regRows().forEach(function(r){ regDiners(r).forEach(function(d){ seatMap[d.key] = d }) });
  var e = regEv, BLUE = '#2bc4fd', img = e.poster || '';
  var dt = String(e.date || '').replace(/-/g, '.');
  /* 2026-12-11 換成鹽與胡椒的平面圖（seatRoom 共用），關掉的座位印出來是空的（不畫格子），跟現場一樣 */
  var cell = function(t, i, area){
    var k = t + '-' + i, d = seatWho(k);
    if (!d && seatIsOff(k)) return '<div class="sc" style="grid-area:' + area + ';visibility:hidden"></div>';
    return '<div class="sc" style="grid-area:' + area + '">' + (d ? '<div class="nm">' + gcEsc(d.short) + '</div>' + (withMeal && d.meal ? '<div class="ml" style="color:' + regMealCol(d.meal) + '">' + gcEsc(d.meal) + '</div>' : '') : '') + '</div>';
  };
  var tb = function(t){ var nm = seatNames()[t] || ''; return seatTName(t) + (nm ? '・' + gcEsc(nm) : '') };
  var rows = seatRoom(cell, tb);
  var legend = withMeal ? '<div class="lg">' + regMeals().map(function(m){ return '<span style="color:' + regMealCol(m) + '">● ' + gcEsc(m) + '</span>' }).join('') + '</div>' : '';
  var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + gcEsc(e.title) + '・座位表</title>' +
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@500;700;900&family=Noto+Serif+TC:wght@700;900&display=swap" rel="stylesheet">' +
    '<style>@page{size:297mm 420mm;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    'html,body{margin:0;background:#cfd8dc;font-family:"Noto Sans TC",sans-serif}' +
    '.bar{position:sticky;top:0;z-index:5;background:#263238;color:#fff;padding:10px 14px;font-size:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}' +
    '.bar button{font-size:15px;padding:8px 14px;border:0;border-radius:8px;background:#f6c343;color:#222;font-weight:700;cursor:pointer}' +
    '.wrap{overflow:hidden;margin:12px auto}.sheet{width:297mm;height:420mm;background:' + BLUE + ';position:relative;overflow:hidden;transform-origin:top left;color:#fff}' +
    '.hd{height:' + (withMeal ? 128 : 160) + 'mm;position:relative;' + (img ? "background:url('" + img.replace(/'/g, '%27') + "') top center/100% auto no-repeat" : '') + '}' +
    '.hd:after{content:"";position:absolute;left:0;right:0;bottom:0;height:8mm;background:linear-gradient(rgba(43,196,253,0),' + BLUE + ')}' +
    '.ttl{text-align:center;margin-top:-2mm;position:relative;z-index:2}' +
    '.ttl .t1{font-family:"Noto Serif TC",serif;font-weight:900;font-size:' + (img ? '16mm' : '30mm') + ';letter-spacing:3mm;text-shadow:0 .6mm 2mm rgba(0,60,110,.35)}' +
    '.ttl .t2{font-size:6.5mm;font-weight:700;letter-spacing:1mm;margin-top:1mm}' +
    '.rm{display:flex;gap:2mm;color:#14425c}.rm-win{writing-mode:vertical-rl;font-size:3.4mm;color:#fff;letter-spacing:2mm;border-right:.8mm double #fff;padding-right:1mm;width:5mm;text-align:center;font-weight:700}' +
    '.rm-main{flex:1;display:flex;flex-direction:column;gap:9mm;min-width:0}.rm-top{display:flex;gap:4mm;align-items:center}' +
    '.rm-scr{writing-mode:vertical-rl;background:#14425c;color:#fff;font-size:3.4mm;letter-spacing:1mm;padding:3mm 1mm;border-radius:1mm;margin-left:auto}' +
    '.rm-bot{display:flex;gap:10mm;align-items:center}.rm-hs{display:flex;flex-direction:column;gap:7mm}' +
    '.rm-bf{flex:1;border:.6mm dashed #fff;border-radius:2mm;padding:12mm 2mm;text-align:center;color:#fff;font-size:5mm;font-weight:900;background:rgba(255,255,255,.18)}' +
    '.rm-side{display:flex;flex-direction:column;gap:2mm;width:11mm}.rm-x{background:rgba(255,255,255,.92);border-radius:1mm;font-size:3mm;text-align:center;padding:1.5mm .5mm;color:#14425c;font-weight:700}.rm-in{margin-top:auto}' +
    '.sv{display:grid;grid-template-columns:18.5mm 6mm 18.5mm;gap:1mm;grid-template-areas:"a a a" "l1 t r1" "l2 t r2" "b b b"}.sv>.sc:first-child,.sv>.sc:last-child{justify-self:center;width:18.5mm}' +
    '.sh{display:grid;grid-template-columns:18.5mm 18.5mm 18.5mm 18.5mm;gap:1mm;grid-template-areas:". a1 a2 ." "l t t r" ". b1 b2 ."}' +
    '.tbb{grid-area:t;background:#bfe9fb;border-radius:1mm;display:flex;align-items:center;justify-content:center;font-weight:900;color:#e2553a;font-size:4mm;min-height:8mm;white-space:nowrap}.sv .tbb{writing-mode:vertical-rl}' +
    '.sc{background:#fff;border-radius:2mm;min-height:' + (withMeal ? '12mm' : '10mm') + ';display:flex;flex-direction:column;justify-content:center;text-align:center;min-width:0;padding:.5mm;box-shadow:0 .5mm 1.5mm rgba(0,60,110,.18)}' +
    '.fl{margin:4mm 8mm 0;border:.8mm solid rgba(255,255,255,.9);border-radius:4mm;padding:4mm 5mm 3mm;position:relative}' +
    '.pj{width:46%;margin:0 auto 4mm;text-align:center;background:#fff;color:#1f7fb0;font-weight:900;font-size:5mm;letter-spacing:3mm;border-radius:1.5mm;padding:1mm 0}' +
    '.gr{display:grid;grid-template-columns:11mm 1fr 1fr;gap:3.2mm 5mm}' +
    '.c2{grid-column:2}.c3{grid-column:3}' +
    '.tb{background:rgba(255,255,255,.96);color:#14425c;border-radius:3mm;padding:2mm 2.4mm 2.4mm;box-shadow:0 .8mm 2mm rgba(0,60,110,.18)}' +
    '.th{display:flex;align-items:center;gap:2mm;margin-bottom:1.6mm;min-height:7mm}' +
    '.no{flex:none;width:7mm;height:7mm;border-radius:50%;background:#ff6f4e;color:#fff;font-weight:900;font-size:4.2mm;display:flex;align-items:center;justify-content:center}' +
    '.tn{font-family:"Noto Serif TC",serif;font-weight:900;font-size:5mm;color:#e2553a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.tg{display:grid;grid-template-columns:1fr 5mm 1fr;grid-template-rows:auto auto;gap:1.4mm}' +
    '.tt{grid-column:2;grid-row:1/3;background:#bfe9fb;border-radius:1mm}' +
    '.st{min-height:' + (withMeal ? '11mm' : '9mm') + ';border-bottom:.35mm solid #cfe7f3;display:flex;flex-direction:column;justify-content:center;text-align:center;min-width:0}' +
    '.nm{font-size:' + (withMeal ? '4.4mm' : '5mm') + ';font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.ml{font-size:3.2mm;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.dr{text-align:center;font-size:4.2mm;font-weight:700;margin-top:2.5mm;letter-spacing:1mm}' +
    '.lg{display:flex;justify-content:center;gap:6mm;margin:3mm 13mm 0;font-size:4.2mm;font-weight:900;background:#fff;border-radius:2mm;padding:1.4mm 0}' +
    '.ft{position:absolute;left:13mm;right:13mm;bottom:7mm;display:flex;justify-content:space-between;font-size:3.6mm;font-weight:500;border-top:.4mm solid rgba(255,255,255,.8);padding-top:2.5mm}' +
    '@media print{html,body{background:none}.bar{display:none}.wrap{margin:0;width:auto!important;height:auto!important}.sheet{transform:none!important}}</style></head><body>' +
    '<div class="bar"><button onclick="print()">🖨️ 列印／存成 PDF</button><span>紙張選 <b>A3 直式</b>、邊界選「無」、勾「背景圖形」。要印 A2 就把這個 PDF 給印刷店說「等比放大到 A2」（同比例，字和線條都會很清楚）。</span></div>' +
    '<div class="wrap"><div class="sheet"><div class="hd"' + (img ? '' : ' style="height:40mm"') + '></div><div class="ttl">' + (img ? '' : '<div class="t1">' + gcEsc(e.title) + '</div>') +
    '<div class="t1" style="font-size:12mm">' + (withMeal ? '座位表・主餐' : '餐敘座位表') + '</div><div class="t2">' + gcEsc(dt) + (e.time ? '　' + gcEsc(e.time) : '') + '　找到你的名字，就坐下吧</div></div>' +
    '<div class="fl">' + rows + '</div>' + legend +
    '<div class="ft"><span>Otto2 ARTCLUB 藝術工作室</span><span>' + gcEsc(e.sub || '') + '</span></div></div></div>' +
    '<script>function fit(){var w=document.querySelector(".wrap"),s=document.querySelector(".sheet"),k=Math.min(1,(innerWidth-24)/s.offsetWidth);s.style.transform="scale("+k+")";w.style.width=s.offsetWidth*k+"px";w.style.height=s.offsetHeight*k+"px"}addEventListener("resize",fit);fit();<\/script></body></html>';
  var w = window.open('', '_blank');
  if (!w) return alert('瀏覽器擋住了新視窗，請允許彈出視窗後再按一次');
  w.document.open(); w.document.write(html); w.document.close();
}
/* 主餐按鈕：目前選的那款實心，其他空心；fn＝seatSetMeal（只改主餐）或 seatPickMeal（坐進點的位子＋記主餐） */
function seatMealBtns(key, cur, fn){
  return '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:3px">' + regMeals().map(function(m){
    var c = regMealCol(m), on = m === cur;
    return '<button type="button" onclick="' + fn + '(\'' + key + '\',\'' + gcEsc(m).replace(/'/g, '&#39;') + '\')" style="cursor:pointer;padding:5px 9px;border-radius:14px;font-size:13px;border:1.5px solid ' + c + ';background:' + (on ? c : '#fff') + ';color:' + (on ? '#fff' : c) + ';font-weight:600">' + (on ? '✓ ' : '') + gcEsc(m) + '</button>' }).join('') + '</div>';
}
function seatPickMeal(key, m){ var k = seatSel && seatSel.k; if (!k) return; seatSetMeal(key, m); seatPlace(k, [key]); seatSel = { mode: 'info', k: k }; renderEvents() }
async function seatSaveMenu(){
  var meals = [0,1,2,3,4,5].map(function(i){ return document.getElementById('seat-meal' + i).value.trim() }).filter(Boolean);
  if (!meals.length) return alert('至少填一款主餐');
  var ev = JSON.parse(JSON.stringify(evData.list[regEv.id])); ev.meals = meals;
  try { var j = await staffApi('/staff/events/save', { ev: ev }); evData.list[regEv.id] = j.ev; regEv = j.ev; seatMenuEdit = false; renderEvents() }
  catch(e) { alert('主餐選項存檔失敗：' + e.message) }
}
/* 改主餐：畫面先變，存檔排隊一筆一筆來（同一組連點好幾個人時，才不會後存的蓋掉前一個） */
function seatSetMeal(key, m){
  var a = key.split('.'), rid = a[0], who = a[1], loc = regList[rid];
  if (loc) { if (who === 's') loc.meal = m; else { var lc = regCompVals(loc), li = +who.slice(1) - 1; while (lc.length <= li) lc.push({ n:'', m:'' }); lc[li].m = m; loc.comps = lc } }
  renderEvents();
  seatMealQ = seatMealQ.then(function(){ return seatSetMealNow(key, m) });
}
async function seatSetMealNow(key, m){
  var a = key.split('.'), rid = a[0], who = a[1], evId = regEv.id;
  try {
    var cur = ((await staffApi('/staff/events/reg', { id: evId })).reg || {})[rid];
    if (!cur) throw new Error('這筆報名已經被刪掉了');
    if (who === 's') cur.meal = m;
    else { var cs = regCompVals(cur), i = +who.slice(1) - 1; while (cs.length <= i) cs.push({ n:'', m:'' }); cs[i].m = m; cur.comps = cs }
    var j = await staffApi('/staff/events/reg/save', { id: evId, r: cur });
    if (regEv && regEv.id === evId) { regList[rid] = j.r; seatRedraw() }
  } catch(e) { alert('主餐存檔失敗：' + e.message + '\n會重新讀一次名單'); regReload() }
}

/* 🖨️ 報到名單（2026-12-13）：A4 直式一張表，照桌號排，現場打勾用。紙本只印電話末 4 碼 */
async function regPrint(){
  if (!regList) return;
  var w = window.open('', '_blank');   /* 要在按下去的當下開，等資料回來才開會被瀏覽器擋 */
  if (!w) return alert('瀏覽器擋住了新視窗，請允許彈出視窗後再按一次');
  w.document.write('<meta charset="utf-8">名單準備中…');
  var e = regEv, seat;
  try { seat = (await staffApi('/staff/events/seat', { id: e.id })).seat || {} }
  catch(err) { w.close(); return alert('讀不到座位表：' + err.message) }
  var where = {}, names = seat.names || {};
  Object.keys(seat.at || {}).forEach(function(k){ where[seat.at[k]] = k });
  var list = [];
  regRows().forEach(function(r){ regDiners(r).forEach(function(d){
    var k = where[d.key], a = k ? k.split('-') : null;
    list.push({ d: d, r: r, t: a ? +a[0] : 99, i: a ? +a[1] : 0, ord: list.length });
  }) });
  list.sort(function(a, b){ return a.t - b.t || a.i - b.i || a.ord - b.ord });
  var cnt = regMeals().map(function(m){ return gcEsc(m) + ' <b>' + list.filter(function(x){ return x.d.meal === m }).length + '</b>' });
  var none = list.filter(function(x){ return regMeals().length && !x.d.meal }).length;
  var rows = list.map(function(x){
    var d = x.d, nm = names[x.t];
    return '<tr><td class="c"><span class="box"></span></td><td class="c">' + (x.t === 99 ? '未排' : seatTName(x.t) + (nm ? '<br><small>' + gcEsc(nm) + '</small>' : '')) + '</td>' +
      '<td><b>' + gcEsc(d.name) + '</b>' + (d.who !== '本人' ? ' <small>' + gcEsc(d.who) + '／' + gcEsc(x.r.name) + '</small>' : '') + '</td>' +
      '<td class="c">' + gcEsc(String(x.r.phone || '').slice(-4)) + '</td>' +
      '<td>' + (d.meal ? gcEsc(d.meal) : (regMeals().length ? '<b>未選</b>' : '')) + '</td>' +
      '<td class="c">' + (regVip(x.r) ? '貴賓' : x.r.paid ? '已繳' : '<b>未繳</b>') + '</td><td></td></tr>';
  }).join('');
  var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + gcEsc(e.title) + '・報到名單</title><style>' +
    '@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{margin:0;padding:12px;font-family:"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;color:#000;font-size:11pt}' +
    'h1{font-size:16pt;margin:0 0 2mm}.sum{margin-bottom:3mm;font-size:10.5pt;line-height:1.7}' +
    'table{width:100%;border-collapse:collapse}th,td{border:1px solid #777;padding:1.6mm 2mm;text-align:left;vertical-align:middle}th{font-size:10pt}' +
    'thead{display:table-header-group}tr{break-inside:avoid}.c{text-align:center;white-space:nowrap}small{color:#444;font-size:8.5pt}' +
    '.box{display:inline-block;width:4.5mm;height:4.5mm;border:1.2px solid #000}.bar{margin-bottom:10px}.bar button{font-size:15px;padding:8px 14px}' +
    '@media print{body{padding:0}.bar{display:none}}</style></head><body>' +
    '<div class="bar"><button onclick="print()">🖨️ 列印／存成 PDF</button></div>' +
    '<h1>' + gcEsc(e.title) + '・報到名單</h1>' +
    '<div class="sum">' + gcEsc(String(e.date || '').replace(/-/g, '/')) + (e.time ? '　' + gcEsc(e.time) : '') + '　共 <b>' + list.length + '</b> 位' +
    (cnt.length ? '<br>主餐：' + cnt.join('　') + (none ? '　未選 <b>' + none + '</b>' : '') : '') + '</div>' +
    '<table><thead><tr><th class="c">到</th><th class="c">桌號</th><th>姓名</th><th class="c">末4碼</th><th>主餐</th><th class="c">繳費</th><th style="width:28mm">備註</th></tr></thead><tbody>' + rows + '</tbody></table></body></html>';
  w.document.open(); w.document.write(html); w.document.close();
}

/* 下載名單（Excel 打得開的 CSV，前面加 BOM 中文才不會亂碼） */
function regCsv(){
  var cell = function(x){ x = String(x == null ? '' : x); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x };
  var lines = [['#', '姓名', '電話', '作品已交', '作品名稱', '作品照片', '餐敘人數', '攜伴人數', '攜伴DIY人數', '主餐', '應收', '已繳費', '金額', '方式', '收款日', '備註'].join(',')];
  regRows().forEach(function(r, i){
    lines.push([i + 1, r.name, r.phone ? "'" + r.phone : '', r.workDone ? '是' : '否', r.workTitle, r.workImg, +r.dinner || 0, regComp(r), regDiy(r), regDiners(r).map(function(d){ return d.name + '：' + (d.meal || '未選') }).join('；'), regDue(r), r.paid ? '是' : '否', r.paid ? r.payAmt : '', r.payWay, (r.paidAt || '').slice(0, 10), r.note].map(cell).join(','));
  });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = regEv.title.replace(/[\\/:*?"<>|，, ]/g, '') + '_報名名單.csv'; a.click();
}

/* ══════════════════════════════════════════════════════════
   🎈 熱氣球（2026-10-12）：A／B／C 三款，填好存檔就出現在遊樂島、吉祥物島、作品小屋；到期自動收掉。
   A 大氣球（主標＋副標）／B 直式飄帶（日期＋活動名＋倒數）／C 單色大字球（一句話）；三款都可以綁活動，在島後面的天空
   同時最多 3 顆（開始日早的先上）。資料在 balloons/list/，跟活動清單一起讀。
   2026-10-13 改成「先填內容、再挑款式」：內容＝綁活動／自己寫字／放圖（用活動海報或自己上傳），款式 A／B／C 只是外觀；
   位置可以指定（上排／中排 × 左／中／右，共 6 格），不指定就自動挑不會被標題蓋住的位置。
   ══════════════════════════════════════════════════════════ */
var balEdit = null;
var BAL_COL = { pink:'#e8708f', blue:'#3d9bd0', orange:'#f2a04a', green:'#8cc152', yellow:'#f6cf4a', purple:'#9b7fd0' };
var BAL_COL_DK = { pink:'#c93f66', blue:'#226a97', orange:'#b8651a', green:'#4d7f1f', yellow:'#9a7608', purple:'#5e43a0' };
var BAL_COL_NM = { pink:'粉紅', blue:'天藍', orange:'橘', green:'草綠', yellow:'黃', purple:'紫' };
var BAL_ST = { A:'A 款・大氣球', B:'B 款・直式飄帶', C:'C 款・單色大字球', S:'S 款・聖誕雪橇布條' };
var BAL_ST_TIP = { A:'大字牌氣球：活動名超大、底下寫日期＋還有幾天（最好讀）', B:'彩條氣球底下垂一條直的飄帶：日期＋活動名＋倒數', C:'單色大氣球，只放一句大字（例：歡迎新同學）', S:'11/1～12/25 聖誕老公公拖著這條布條飛過扭蛋島；點布條會打開綁定的活動。不佔熱氣球的 3 顆名額，最多 3 條輪流掛' };
var BAL_POS_NM = { TL:'左上', TM:'中上', TR:'右上', ML:'左中', MM:'正中', MR:'右中' };
/* 氣球上的圖：用活動海報（綁了活動才有）／自己上傳／不放 */
function evPosterOf(b){ var e = b.eventId && evData && evData.list ? evData.list[b.eventId] : null; return e && e.poster ? e.poster : '' }
function balImgOf(b){ return b.useEvImg ? evPosterOf(b) : (b.img || '') }
function balMode(b){ return b.useEvImg ? 'ev' : (b.img || b._own) ? 'own' : 'none' }
function balStatus(b){
  var t = evData.today, live = evData.live || [];
  if (b.on === false) return '<span style="color:var(--text3)">已關閉</span>';
  if (b.style === 'S' && t < '2026-10-25' && !(b.to && t > b.to)) return '<span style="color:var(--gold2)">10/25 聖誕老公公出現後才會飛</span>';
  if (b.to && t > b.to) return '<span style="color:var(--text3)">已結束</span>';
  if (b.from && t < b.from) return '<span style="color:var(--gold2)">' + evMd(b.from) + ' 開始出現</span>';
  if (live.indexOf(b.id) >= 0) return '<span style="color:var(--green2)">島上出現中</span>';
  if (b.eventId) return '<span style="color:var(--text3)">綁定的活動已結束或關閉</span>';
  return '<span style="color:var(--gold2)">已經有 3 顆在島上，排隊中</span>';
}
function evTitleOf(b){ return b.eventId && evData && evData.list && evData.list[b.eventId] ? (evData.list[b.eventId].title || '') : '' }
function balUrl(u){ return "url('" + String(u).replace(/'/g, '%27') + "')" }
/* 預覽：字依長度縮小、不被圓形切掉；A 跟遊戲裡一樣是「純色氣球＋奶油白大字牌」；有圖就換成圖 */
function balPreview(b){
  var c = BAL_COL[b.color] || BAL_COL.pink, raw = b.title || evTitleOf(b) || b.evTitle || (b.eventId ? '活動名' : '文字'), t = gcEsc(raw), sub = gcEsc(b.sub || (b.eventId ? '日期・倒數' : ''));
  var im = b._img != null ? b._img : balImgOf(b), dk = BAL_COL_DK[b.color] || '#c93f66';
  var len = Array.from(String(raw)).length, fs = len <= 3 ? 17 : len <= 5 ? 14 : len <= 8 ? 11 : 9;
  if (b.style === 'S') {
    return '<div style="width:150px;display:flex;align-items:center;gap:2px"><div style="font-size:22px;line-height:1">🛷</div><div style="flex:1;min-width:0;height:30px;border-radius:6px;border:2px solid ' + dk + ';background:#fff6e4;display:flex;align-items:center;gap:4px;padding:0 4px;box-sizing:border-box;overflow:hidden">' +
      (im ? '<div style="width:22px;height:22px;flex:none;border-radius:3px;background:#eee center/cover no-repeat ' + balUrl(im) + '"></div>' : '') +
      '<div style="flex:1;min-width:0;text-align:center;color:' + dk + ';font-weight:900;font-size:11px;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + t + (sub ? '<div style="font-size:8px;color:#1e2b4f">' + sub + '</div>' : '') + '</div></div><div style="font-size:16px">🦌</div></div>';
  }
  if (b.style === 'B') {
    var chars = Array.from(String(raw)).slice(0, im ? 3 : 6).map(function(ch){ return '<div>' + gcEsc(ch) + '</div>' }).join('');
    return '<div style="width:70px;text-align:center"><div style="width:44px;height:52px;margin:0 auto;border-radius:50% 50% 46% 46%;background:repeating-linear-gradient(90deg,' + c + ' 0 6px,#fff6e4 6px 12px)"></div>' +
      '<div style="width:26px;margin:-2px auto 0;background:' + c + ';color:#fff;font-size:11px;font-weight:800;line-height:1.2;padding:4px 0;border-radius:2px">' +
      (im ? '<div style="width:20px;height:26px;margin:0 auto 3px;border-radius:2px;background:#fff6e4 center/cover no-repeat ' + balUrl(im) + '"></div>' : '') + chars + '</div></div>';
  }
  if (im) {
    return '<div style="width:70px;height:78px;border-radius:50% 50% 46% 46%;background:' + c + ';display:flex;align-items:center;justify-content:center;box-sizing:border-box;overflow:hidden">' +
      '<div style="width:40px;height:54px;border-radius:6px;border:2px solid ' + (b.style === 'C' ? '#fff' : dk) + ';background:#fff6e4 center/cover no-repeat ' + balUrl(im) + '"></div></div>';
  }
  if (b.style === 'C') return '<div style="width:70px;height:78px;border-radius:50% 50% 46% 46%;background:' + c + ';color:#fff;font-weight:800;font-size:' + fs + 'px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15;text-align:center;padding:0 10px;box-sizing:border-box;overflow:hidden;word-break:break-all">' + t + (sub ? '<small style="font-size:9px;opacity:.9">' + sub + '</small>' : '') + '</div>';
  return '<div style="width:70px;height:78px;border-radius:50% 50% 46% 46%;background:' + c + ';display:flex;align-items:center;justify-content:center;box-sizing:border-box;overflow:hidden">' +
    '<div style="width:46px;background:#fff6e4;border-radius:8px;padding:4px 2px;text-align:center;color:' + dk + ';font-weight:900;font-size:' + Math.min(fs, 14) + 'px;line-height:1.1;word-break:break-all">' + t +
    (sub ? '<div style="font-size:8px;color:#1e2b4f;margin-top:2px">' + sub + '</div>' : '') + '</div></div>';
}
function balListHtml(){
  var list = Object.values(evData.bal || {}).sort(function(a, b){ return String(b.from || '').localeCompare(String(a.from || '')) });
  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center">🎈 熱氣球' +
    '<button class="btn btn-gold btn-sm" style="margin-left:auto" onclick="balNew()">＋ 新增熱氣球</button></div>' +
    '<div class="muted" style="font-size:var(--fs-xs);line-height:1.8;margin-bottom:10px">做法：先填內容（綁活動、自己寫字，或放圖），再挑款式（A／B／C 熱氣球，或 S 聖誕雪橇布條），最後可以指定它在天空的哪個位置。' +
    '填好存檔，遊樂島、吉祥物島、作品小屋就會出現；過了「結束日」自動收掉。<b>同時最多 3 顆</b>（開始日早的先上）。沒指定位置的會自動挑不會被標題蓋住的位置。</div>';
  if (!list.length) h += '<div class="empty">還沒有熱氣球，按右上角「＋ 新增熱氣球」。</div>';
  list.forEach(function(b){
    h += '<div style="display:flex;gap:14px;border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:10px;flex-wrap:wrap;align-items:center">' +
      '<div style="flex:none;width:76px;display:flex;justify-content:center">' + balPreview(b) + '</div>' +
      '<div style="flex:1 1 200px;min-width:0"><div style="font-size:var(--fs-md);font-weight:600">' + gcEsc(BAL_ST[b.style] || b.style) + '</div>' +
      '<div style="font-size:var(--fs-sm);margin:3px 0">' + gcEsc(b.title || (b.eventId && evData.list && evData.list[b.eventId] ? '（跟著活動：' + evData.list[b.eventId].title + '）' : '')) + (b.sub ? '<span class="muted">　' + gcEsc(b.sub) + '</span>' : '') + '</div>' +
      '<div style="font-size:var(--fs-xs)" class="muted">' + (b.from ? evMd(b.from) : '馬上') + ' ～ ' + (b.to ? evMd(b.to) : '不設結束日') +
      '　位置：' + (b.style === 'S' ? '跟著雪橇飛' : (BAL_POS_NM[b.pos] || '自動')) + (balImgOf(b) ? '　🖼 有圖' : '') + '</div>' +
      '<div style="font-size:var(--fs-sm);margin-top:3px">' + balStatus(b) + '</div></div>' +
      '<button class="btn btn-outline btn-sm" onclick="balOpen(\'' + b.id + '\')">編輯</button></div>';
  });
  return h + '</div>';
}
function balNew(){ balEdit = { id:'bl' + Date.now().toString(36), style:'A', title:'', sub:'', color:'pink', eventId:'', from:evData.today, to:'', on:true, pos:'', img:'', useEvImg:false, _new:true }; renderEvents() }
function balOpen(id){ balEdit = JSON.parse(JSON.stringify(evData.bal[id])); balEdit.pos = balEdit.pos || ''; balEdit.img = balEdit.img || ''; balEdit.useEvImg = !!balEdit.useEvImg; renderEvents() }
function balSync(){
  var g = function(id){ var e = document.getElementById(id); return e ? e.value.trim() : '' };
  balEdit.title = g('bl-title'); balEdit.sub = g('bl-sub'); balEdit.from = g('bl-from'); balEdit.to = g('bl-to');
  var ev = document.getElementById('bl-ev'); if (ev) { balEdit.eventId = ev.value; if (!ev.value) balEdit.useEvImg = false }
  var on = document.getElementById('bl-on'); if (on) balEdit.on = on.checked;
}
function balSet(k, v){ balSync(); balEdit[k] = v; renderEvents() }
function balSetMode(m){
  balSync();
  if (m === 'ev') { balEdit.useEvImg = true }
  else if (m === 'own') { balEdit.useEvImg = false; balEdit._own = true }
  else { balEdit.useEvImg = false; balEdit.img = ''; balEdit._own = false }
  renderEvents();
}
/* 自己的圖：縮到最長邊 1000px、轉 JPEG 傳 Cloudinary（氣球上很小，不用太大） */
function balPickImg(inp){
  var f = inp.files && inp.files[0]; if (!f) return;
  var st = document.getElementById('bl-st'); st.textContent = '處理圖片中…';
  var rd = new FileReader();
  rd.onload = function(){
    var im = new Image();
    im.onload = async function(){
      var k = Math.min(1, 1000 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      try {
        st.textContent = '上傳中…';
        var j = await staffApi('/staff/balloons/img', { id: balEdit.id, dataUrl: cv.toDataURL('image/jpeg', .88) });
        balSync(); balEdit.img = j.url; balEdit.useEvImg = false; balEdit._own = true; renderEvents();
      } catch(e) { st.textContent = '❌ ' + e.message }
    };
    im.onerror = function(){ st.textContent = '❌ 這個檔案打不開' };
    im.src = rd.result;
  };
  rd.readAsDataURL(f);
}
/* 位置：畫面上方天空的 6 格。手機直式時左上、中上會被大標題蓋住，所以格子上有提醒 */
function balPosPicker(b){
  var used = {};
  Object.values(evData.bal || {}).forEach(function(o){ if (o.id !== b.id && o.pos && o.on !== false) used[o.pos] = o.style });
  var cell = function(k){
    var on = b.pos === k, u = used[k], warn = k === 'TL' || k === 'TM';
    return '<div onclick="balSet(\'pos\',\'' + k + '\')" style="cursor:pointer;flex:1 1 0;min-width:70px;text-align:center;padding:10px 4px;border-radius:10px;border:2px solid ' + (on ? 'var(--gold)' : 'var(--border)') + ';background:' + (on ? '#fbf6e8' : '#fff') + '">' +
      '<div style="font-weight:600;font-size:var(--fs-sm)">' + BAL_POS_NM[k] + '</div>' +
      (u ? '<div style="font-size:var(--fs-xs);color:var(--gold2)">已有 ' + u + ' 款</div>' : warn ? '<div style="font-size:var(--fs-xs)" class="muted">手機會被標題蓋</div>' : '<div style="font-size:var(--fs-xs)" class="muted">&nbsp;</div>') + '</div>';
  };
  var auto = '<div onclick="balSet(\'pos\',\'\')" style="cursor:pointer;padding:8px 12px;border-radius:10px;border:2px solid ' + (!b.pos ? 'var(--gold)' : 'var(--border)') + ';background:' + (!b.pos ? '#fbf6e8' : '#fff') + ';display:inline-block;margin-bottom:8px;font-size:var(--fs-sm);font-weight:600">自動（系統挑不會被蓋住的位置）</div>';
  return auto + '<div style="max-width:420px;background:#dff0fb;border-radius:12px;padding:8px">' +
    '<div style="display:flex;gap:6px;margin-bottom:6px">' + ['TL', 'TM', 'TR'].map(cell).join('') + '</div>' +
    '<div style="display:flex;gap:6px">' + ['ML', 'MM', 'MR'].map(cell).join('') + '</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);text-align:center;margin-top:6px">↑ 遊樂島畫面上方的天空（上排最靠近標題，中排在雲上面）</div></div>';
}
function balFormHtml(){
  var b = balEdit, st = b.style, mode = balMode(b), evPost = evPosterOf(b), curImg = balImgOf(b);
  var styleBtns = ['A', 'B', 'C', 'S'].map(function(k){
    var on = st === k;
    return '<div onclick="balSet(\'style\',\'' + k + '\')" style="cursor:pointer;flex:1 1 150px;border:2px solid ' + (on ? 'var(--gold)' : 'var(--border)') + ';background:' + (on ? '#fbf6e8' : '#fff') + ';border-radius:12px;padding:10px;text-align:center">' +
      '<div style="display:flex;justify-content:center;margin-bottom:6px">' + balPreview({ style:k, color:b.color, title:b.title, sub:b.sub, eventId:b.eventId, evTitle:evTitleOf(b), _img:curImg }) + '</div>' +
      '<div style="font-weight:600;font-size:var(--fs-sm)">' + BAL_ST[k] + '</div><div class="muted" style="font-size:var(--fs-xs);line-height:1.5;margin-top:3px">' + BAL_ST_TIP[k] + '</div></div>';
  }).join('');
  var cols = Object.keys(BAL_COL).map(function(k){
    var on = b.color === k;
    return '<span onclick="balSet(\'color\',\'' + k + '\')" title="' + BAL_COL_NM[k] + '" style="cursor:pointer;display:inline-block;width:34px;height:34px;border-radius:50%;background:' + BAL_COL[k] + ';border:3px solid ' + (on ? '#1e2b4f' : '#fff') + ';box-shadow:0 0 0 1px var(--border);margin-right:8px"></span>';
  }).join('');
  var evOpts = '<option value="">不綁活動（自己寫字）</option>' + Object.values(evData.list || {}).sort(function(a, c){ return String(a.date).localeCompare(String(c.date)) }).map(function(e){
    return '<option value="' + gcEsc(e.id) + '"' + (b.eventId === e.id ? ' selected' : '') + '>' + evMd(e.date) + ' ' + gcEsc(e.title) + '</option>' }).join('');
  var titleLb = st === 'A' ? '主標（最多 12 字）' : '氣球上的字（最多 10 字）';
  var mBtn = function(m, lb, dis){
    var on = mode === m;
    return '<button type="button" ' + (dis ? 'disabled title="要先綁一個有海報的活動"' : 'onclick="balSetMode(\'' + m + '\')"') + ' class="btn ' + (on ? 'btn-gold' : 'btn-outline') + ' btn-sm" style="margin-right:6px' + (dis ? ';opacity:.45' : '') + '">' + lb + '</button>';
  };
  var imgRow = mBtn('none', '不放圖') + mBtn('ev', '用活動海報', !(b.eventId && evPost)) + mBtn('own', '自己上傳') +
    (mode === 'own' ? '<div style="margin-top:8px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<div style="width:54px;height:72px;border-radius:8px;background:var(--bg3) center/cover no-repeat;border:1px solid var(--border)' + (b.img ? ';background-image:' + balUrl(b.img) : '') + '"></div>' +
      '<label class="btn btn-outline btn-sm" style="cursor:pointer">' + (b.img ? '換一張' : '選擇圖片') + '<input type="file" accept="image/*" style="display:none" onchange="balPickImg(this)"></label>' +
      '<span id="bl-st" class="muted" style="font-size:var(--fs-xs)">' + (b.img ? '' : '還沒有圖片') + '</span></div>' : '') +
    (mode === 'ev' ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:6px">會直接用這個活動第一張海報，活動公告改海報，氣球跟著換。</div>' : '');
  var sec = function(n, t){ return '<div style="font-weight:600;font-size:var(--fs-md);margin:16px 0 8px;padding-top:12px;border-top:1px solid var(--border)">' + n + ' ' + t + '</div>' };
  return '<div class="card"><div class="card-title">' + (b._new ? '新增熱氣球' : '編輯熱氣球') + '</div>' +
    '<div style="font-weight:600;font-size:var(--fs-md);margin-bottom:8px">① 氣球上要放什麼內容</div>' +
    evRow('綁定活動', '<select id="bl-ev" onchange="balSync();renderEvents()" style="padding:7px 8px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);max-width:100%">' + evOpts + '</select>', '綁了之後氣球自動寫「活動名＋日期＋倒數」，活動結束氣球跟著收') +
    (b.eventId ? '' : evRow(titleLb, evInp('bl-title', b.title, 'text', 300, '例：歡迎新同學'), '用圖片的話可以不填')) +
    (b.eventId ? '' : evRow(st === 'A' ? '副標（最多 16 字）' : '小字（最多 16 字，可不填）', evInp('bl-sub', b.sub, 'text', 300, st === 'A' ? '例：12/20 18:30' : ''))) +
    evRow('氣球上的圖', imgRow, '選填。放圖的話，氣球上會貼一張圖（A／C 款貼在字牌位置，B 款貼在飄帶上）') +
    sec('②', '挑款式（下面四張都是用上面的內容做的預覽，點一張就換）') +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px">' + styleBtns + '</div>' +
    evRow('顏色', cols) +
    sec('③', '放在天空的哪裡') + (st === 'S' ? '<div class="muted" style="font-size:var(--fs-sm)">雪橇會從扭蛋島上方左右飛過，不用選位置。</div>' : balPosPicker(b)) +
    sec('④', '什麼時候出現') +
    evRow('開始出現', evInp('bl-from', b.from, 'date', 170), '這天起島上才出現') +
    evRow('結束日', evInp('bl-to', b.to, 'date', 170), '過了這天自動收掉；不填＝一直掛著，要自己關') +
    evRow('開關', '<label style="font-size:var(--fs-sm)"><input type="checkbox" id="bl-on" ' + (b.on !== false ? 'checked' : '') + '> 在島上顯示</label>') +
    '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap"><button class="btn btn-gold" onclick="balSave()">儲存</button><button class="btn btn-outline" onclick="balEdit=null;renderEvents()">取消</button>' +
    (b._new ? '' : '<button class="btn btn-del" style="margin-left:auto" onclick="balDel()">刪除</button>') + '</div></div>';
}
async function balSave(){
  balSync();
  var b = balEdit;
  if (!b.eventId && !b.title && !balImgOf(b)) return alert('請填氣球上的字、選一個要綁的活動，或放一張圖');
  if (b.useEvImg && !evPosterOf(b)) return alert('這個活動還沒有上傳海報，沒辦法用活動海報。請改選「自己上傳」或「不放圖」');
  if (!b.useEvImg && balMode(b) === 'own' && !b.img && !b.eventId && !b.title) return alert('選了「自己上傳」但還沒有圖片');
  try {
    await staffApi('/staff/balloons/save', { b: { id:b.id, style:b.style, title:b.title, sub:b.sub, color:b.color, eventId:b.eventId, from:b.from, to:b.to, on:b.on !== false,
      pos:b.pos || '', img:b.useEvImg ? '' : (b.img || ''), useEvImg:!!b.useEvImg } });
    balEdit = null; evData = null; await renderEvents();
  } catch(e) { alert('儲存失敗：' + e.message) }
}
async function balDel(){
  if (!confirm('確定刪除這顆熱氣球？島上會馬上拿掉。')) return;
  try { await staffApi('/staff/balloons/delete', { id: balEdit.id }); balEdit = null; evData = null; await renderEvents() }
  catch(e) { alert('刪除失敗：' + e.message) }
}
