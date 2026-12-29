/* ══════════════════════════════════════════════════════════
   會員分頁：方案設定、會員查詢、新增會員、賣方案（加點／加堂數）
   會員資料在 otto2-booking-f9ef7 的 members（與客人端 LIFF 同一份）
   方案定義存在 otto2-2026 的 salaryData.plans（跟著主系統一起存）
   餘額一律是 ledger 加總，cache 只是算好的結果，兩邊一起寫
   ══════════════════════════════════════════════════════════ */

var MB_URL = 'https://otto2-booking-f9ef7-default-rtdb.asia-southeast1.firebasedatabase.app';
/* 推播走 Railway，不直接碰 LINE API——金鑰不能出現在瀏覽器裡 */
var MB_NOTIFY = AUTH_API;   /* 跟 auth.js 同一個 */
var mbList = null, mbLoading = false, mbQuery = '', mbOpenPhone = null, mbTab = 'members';

var mbf = function(p){ return MB_URL.replace(/\/$/, '') + p };
/* 訂金帳在另一個資料庫（otto2-2026/deposits），賣方案抵訂金要讀寫它 */
var mbSalf = function(p){ return 'https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app' + p };
function mbEsc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c] }) }
function mbNorm(p){
  var d = String(p == null ? '' : p).replace(/\D/g, '');
  if (d.indexOf('886') === 0) d = '0' + d.slice(3);
  return d;
}
function mbNow(){ return new Date().toISOString() }
/* 這位會員最近一次「賣方案」發點數是什麼時候、誰發的——用來防止行政休假、
   老闆代發之後，隔天行政沒看到標記又發一次，變成重複發點數。
   sell_ 開頭的 ledger key 是 mbSellSave 一次售出寫的（可能拆成好幾筆，
   基本點數/回饋/堂數各一筆），同一次售出的 at/by 都一樣，抓最新一筆就好。 */
function mbLastSell(m){
  if (!m || !m.ledger) return null;
  var best = null;
  Object.keys(m.ledger).forEach(function(k){
    if (k.indexOf('sell_') !== 0) return;
    var r = m.ledger[k];
    if (!best || String(r.at || '') > String(best.at || '')) best = r;
  });
  return best;
}
function mbHoursSince(at){
  if (!at) return Infinity;
  return (Date.now() - new Date(at).getTime()) / 3600000;
}
function mbFmtAt(at){
  return String(at || '').slice(0, 16).replace('T', ' ');
}
/* 賣方案一按就是幾萬塊入帳，沒權限的人不顯示這顆 */
function mbCan(k){ return (typeof can === "function") ? can(k) : true }
function mbToday(){
  // 這個值會直接當 S.planSales 的物件 key 存進 Firebase，Firebase key 不能有 "/"，
  // 一定要用 "-"（之前用過 "/" 導致特定裝置存檔一路失敗，見 salaryData 儲存失敗排查記錄）
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

/* ── 方案定義（存在主系統，跟薪資同一份資料）────────────── */
function mbPlans(){
  if (!S.plans) S.plans = [];
  return S.plans;
}
function mbActivePlans(){
  return mbPlans().filter(function(p){ return p.active !== false && !p.deleted });
}
/* 方案沒有穩定 id 的話，存檔前的雲端補缺合併（mergeFromCloud，app.js）
   會把「內容整包比對」當成判斷依據——只要編輯/停用/刪除改到內容，新舊兩份
   長得不一樣，就會被當成兩筆不同的東西，舊的那筆從雲端被補回來，越改越多筆
   重複方案（跟耗材記帳當初的坑一模一樣，app.js 的 arrayItemKey 註解有解釋）。
   所以任何會改到既有方案內容的地方，都要先確保這筆方案有 id。

   2026-09-01 修過一次大 bug：這裡原本用 Date.now()+隨機字串 產生 id，結果
   同一筆「舊資料第一次被觸碰」時，本機把它蓋成新 id，但雲端那份還是舊內容
   （沒有 id），兩邊的 arrayItemKey 對不起來，合併時雲端那份舊內容被當成
   「本機沒有的新東西」補回來——按一次刪除、多生一筆，越刪越多，被回報過
   好幾次「試了無數次還是刪不掉」。改成用內容本身算一個固定的 id（同一筆
   資料、不管在哪台裝置、哪個時間點算，結果都一樣），這樣「舊資料第一次
   被觸碰」這個瞬間，本機新算出來的 id 反而不會製造出雲端辨識不出來的新身分，
   從根本避免這個問題，不只是治標。 */
function mbPlanContentKey(p){
  var keys = Object.keys(p).filter(function(k){ return k !== 'id' }).sort();
  return JSON.stringify(p, keys);
}
function mbEnsurePlanId(p){
  if (!p.id) {
    var seed = mbPlanContentKey(p);
    var h = 0;
    for (var i = 0; i < seed.length; i++) { h = ((h << 5) - h + seed.charCodeAt(i)) | 0; }
    p.id = 'plan_' + (h >>> 0).toString(36) + seed.length.toString(36);
  }
  return p.id;
}

/* ── 會員資料 ──────────────────────────────────────────── */
async function mbLoad(force){
  if (mbLoading) return;
  if (mbList && !force) return;
  mbLoading = true;
  try {
    /* 整包會員清單改成跟 Railway 要（2026-08-09）。
       以前是瀏覽器直接撈 /members.json，等於那本資料庫必須對外公開，
       一千四百多位客人的姓名電話任何人都拿得到。
       staffMembers() 在 auth.js，會自動附上登入憑證。 */
    var j = await staffMembers(false) || {};
    mbList = Object.keys(j).map(function(phone){
      var m = j[phone] || {}, c = m.cache || {};
      return { phone: phone, name: m.name || '', note: m.note || '',
               points: +c.points || 0, sessions: +c.sessions || 0, bonus: +c.bonus || 0,
               ledger: m.ledger || {}, createdAt: m.createdAt || '',
               tickets: Array.isArray(m.tickets) ? m.tickets : null,
               lineUserId: m.lineUserId || '',
               gifts: m.gifts || null,   /* 🎁 贈送金（另外記，不在 ledger 裡），算法在 booking.js bkGiftInfo */
               islandOk: !!m.islandOk,
               expiry: m.expiry || '', expiryAt: m.expiryAt || '', expiryBy: m.expiryBy || '', pause: m.pause || null, slotLimit: m.slotLimit || null, extUsed: +m.extUsed || 0,
               archived: m.archived || null, store: m.store || '', gtImp: m.gtImp || null };
    });
  } catch(e) { mbList = []; }
  mbLoading = false;
}

/* 店別（2026-12-10）：members/{phone}/store＝flagship／guotu／both，沒填一律當旗艦店。
   只是「這位是哪一店的客人」，跨店上課不受限制。 */
var mbStoreFilter = 'all';
var MB_STORE = { flagship:'旗艦店', guotu:'國圖店', both:'兩店都是' };
function mbStoreOf(m){ return MB_STORE[m.store] ? m.store : 'flagship' }
function mbInStore(m){
  return mbStoreFilter === 'all' || mbStoreOf(m) === 'both' || mbStoreOf(m) === mbStoreFilter;
}
function mbSetStore(v){ mbStoreFilter = v; renderMember(); }
function mbStoreSelect(id, cur){
  return '<div class="fg" style="margin-bottom:12px"><label>所屬店</label><select id="' + id + '">' +
    Object.keys(MB_STORE).map(function(k){
      return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + MB_STORE[k] + '</option>';
    }).join('') + '</select></div>';
}

function mbFind(q){
  if (!mbList || !q) return [];
  var s = String(q).trim();
  if (s.length < 2) return [];
  var digits = s.replace(/\D/g, '');
  return mbList.filter(function(m){
    /* 封存的不出現在一般搜尋，除非打完整電話把它找出來 */
    if (m.archived && mbNorm(m.phone) !== digits) return false;
    return (digits.length >= 3 && mbNorm(m.phone).indexOf(digits) >= 0) ||
           (m.name && m.name.indexOf(s) >= 0);
  }).filter(mbInStore).slice(0, 20);
}

/* ledger 加總，回傳 {points, sessions, bonus, voucher} */
function mbSum(ledger){
  var out = { points: 0, sessions: 0, bonus: 0, voucher: 0 };
  Object.keys(ledger || {}).forEach(function(k){
    var r = ledger[k]; if (!r) return;
    var t = r.type, d = +r.delta || 0;
    if (t === 'points') out.points += d;
    else if (t === 'sessions') out.sessions += d;
    else if (t === 'bonus') out.bonus += d;
    else if (t === 'voucher') out.voucher += d;
  });
  return out;
}

/* 判斷是新客還是續約：ledger 裡有沒有買過方案 */
function mbIsRenewal(m){
  var l = m.ledger || {};
  return Object.keys(l).some(function(k){ return l[k] && l[k].planName });
}
/* 判成續約是因為哪一筆——把理由講出來，行政才知道要不要推翻。
   夯客匯進來的舊資料只要帶了方案名稱，這個人就永遠是「續約」，
   所以自動判斷只能當預設值，不能當結論。 */
function mbRenewWhy(m){
  var l = m.ledger || {};
  var k = Object.keys(l).filter(function(x){ return l[x] && l[x].planName })[0];
  return k ? String(l[k].planName || '') : '';
}
/* 賣方案畫面上實際採用的身分：行政選了就聽行政的，沒選才用自動判斷 */
function mbSellRenew(m){
  var el = document.getElementById('mb-s-renew');
  if (el) return el.value === 'renew';
  return mbIsRenewal(m);
}
/* 新客回饋要套「體驗當天」還是「本月內」那個數字，只有新客才有這層差異，
   續約固定套 renewBonus，不看這個值。沒有這個下拉（畫面還沒渲染）就當本月內。 */
function mbSellTiming(){
  var el = document.getElementById('mb-s-timing');
  return el && el.value === 'today' ? 'today' : 'month';
}
/* 共用方案：只拆「點數」（基本點數＋創作回饋＋新客/續約回饋的加總），
   堂數／表框折價金／效期一律留在這位買家身上，不分給對方。
   最多 5 人共用（買家＋4 位共用對象，2026-10-20 從 1 位改成多位）。
   每位共用對象自己填佔比，買家拿剩下的 %。
   對方輸入的手機如果剛好是現有會員就直接用那個名字，不然存的時候現場新建。 */
var MB_SPLIT_MAX = 4;
function mbSellSplitInfo(){
  var chk = document.getElementById('mb-s-split');
  var on = !!(chk && chk.checked);
  var peers = [];
  document.querySelectorAll('#mb-s-split-rows .mb-sp-row').forEach(function(row){
    var phone = mbNorm((row.querySelector('.mb-sp-phone') || {}).value || '');
    var nameInput = ((row.querySelector('.mb-sp-name') || {}).value || '').trim();
    var pct = +((row.querySelector('.mb-sp-pct') || {}).value);
    if (isNaN(pct)) pct = 0;
    pct = Math.max(0, Math.min(100, pct));
    var existing = phone ? mbList.find(function(x){ return x.phone === phone }) : null;
    peers.push({ row: row, phone: phone, name: existing ? (existing.name || phone) : nameInput, pct: pct, existing: existing });
  });
  var peerPct = peers.reduce(function(a, x){ return a + x.pct }, 0);
  return { on: on, peers: peers, buyerPct: 100 - peerPct };
}
/* 依佔比分點數：每位共用對象四捨五入，買家拿剩下的，合計一定等於 total */
function mbSplitPts(total, split){
  var peerPts = split.peers.map(function(x){ return Math.round(total * x.pct / 100) });
  var used = peerPts.reduce(function(a, b){ return a + b }, 0);
  return { buyer: total - used, peers: peerPts };
}
function mbSplitRowHtml(phone, pct){
  return '<div class="mb-sp-row" style="border-top:1px dashed var(--border);padding-top:10px;margin-top:10px">' +
    '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px">' +
    '<b class="mb-sp-no" style="font-size:var(--fs-sm)"></b>' +
    '<button type="button" class="btn mb-sp-del" style="padding:2px 10px;font-size:var(--fs-xs)" ' +
    'onclick="mbSplitDelRow(this,\'' + phone + '\')">移除</button></div>' +
    '<div class="fg"><label>手機</label><input class="mb-sp-phone" inputmode="tel" placeholder="09xxxxxxxx" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
    '<div class="mb-sp-hit muted" style="font-size:var(--fs-xs);margin:-6px 0 10px"></div>' +
    '<div class="fg"><label>姓名（系統裡沒有這支電話時，會用這個名字現場新建會員）</label>' +
    '<input class="mb-sp-name" placeholder="對方的稱呼" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
    '<div class="fg" style="margin-bottom:0"><label>佔比 %</label>' +
    '<input class="mb-sp-pct" type="number" min="0" max="100" value="' + pct + '" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
    '</div>';
}
/* 加人／減人時把佔比重新平均分（買家拿除不盡的零頭），已經填好的手機姓名保留 */
function mbSplitEven(){
  var rows = document.querySelectorAll('#mb-s-split-rows .mb-sp-row');
  var each = Math.floor(100 / (rows.length + 1));
  rows.forEach(function(row, i){
    row.querySelector('.mb-sp-pct').value = each;
    row.querySelector('.mb-sp-no').textContent = '共用對象 ' + (i + 1);
    row.querySelector('.mb-sp-del').style.display = rows.length > 1 ? '' : 'none';
  });
  var add = document.getElementById('mb-s-split-add');
  if (add) add.style.display = rows.length >= MB_SPLIT_MAX ? 'none' : '';
}
function mbSplitAddRow(phone){
  var box = document.getElementById('mb-s-split-rows');
  if (!box || box.querySelectorAll('.mb-sp-row').length >= MB_SPLIT_MAX) return;
  box.insertAdjacentHTML('beforeend', mbSplitRowHtml(phone, 0));
  mbSplitEven();
  mbSellPreview(phone);
}
function mbSplitDelRow(btn, phone){
  var row = btn.closest('.mb-sp-row');
  if (row) row.remove();
  mbSplitEven();
  mbSellPreview(phone);
}
/* 共用明細上記的其他人：新資料是 splitPeers 陣列，舊資料只有一位 splitPeer */
function mbSplitOthers(r){
  if (Array.isArray(r.splitPeers) && r.splitPeers.length) return r.splitPeers;
  return (r.splitPeer && r.splitPeer.phone) ? [r.splitPeer] : [];
}
function mbSplitNames(list){
  return list.map(function(x){ return x.name || x.phone }).join('、');
}

/* 依方案效期算到期日 */
function mbExpiry(months){
  if (!months) return '';
  var d = new Date();
  d.setMonth(d.getMonth() + (+months || 0));
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

/* ══ 會員期限＋暫停（2026-11-12）══════════════════════════
   會員期限：members/{phone}/expiry（手動填，匯入的老會員原本沒有）＋ expiryAt（什麼時候填的）。
   方案賣出時的效期還是寫在 ledger（expiry／expiryNew）。兩邊並存，看的時候取一個：
   手動填的為準；但填完之後又賣了新方案／又展延、而且日期更晚，就用新的那個。
   沒手動填過的，取所有方案效期裡最晚的。
   暫停：members/{phone}/pause = { from, until, months, extended, expFrom, expTo, at, by, reason }
   規則（大熊 2026-11-12 定案）：每位會員「暫停＋展延」總共 6 個月額度（members/{phone}/extUsed 記已用幾個月）。
   停 3 個月，期限順延 3 個月，之後還能再展延（或再停）3 個月；
   直接停 6 個月，期限順延 6 個月，額度一次用完，之後不能再暫停、不能再展延，到期沒用完就過期。
   「編輯資料」直接改日期是更正用的，不算額度。
   過期只標紅提醒，不擋核銷、不動點數。暫停中的人後端不發提醒類 LINE（server.js pausedSet）。
   今日排課的卡片（booking.js）也是呼叫這裡的 mbExpEff／mbPauseOn，規則只寫這一份。 */
function mbAddMonths(ymd, n){
  var d = new Date(ymd + 'T00:00:00');
  if (isNaN(d.getTime())) return '';
  var day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  /* 1/31 加三個月沒有 4/31，取當月最後一天（4/30），不要跳到 5/1 */
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function mbExpEff(m){
  var man = (m && m.expiry) || '', manAt = (m && m.expiryAt) || '', best = '';
  var l = (m && m.ledger) || {};
  Object.keys(l).forEach(function(k){
    var r = l[k]; if (!r) return;
    var d = String(r.expiryNew || r.expiry || '').replace(/\//g, '-');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    if (man){
      var at = String(r.at || ''), ex = r.extends;
      if (ex && ex.length && String(ex[ex.length - 1].at || '') > at) at = String(ex[ex.length - 1].at);
      if (!(at > manAt)) return;
    }
    if (d > best) best = d;
  });
  if (man && !(best > man)) return { date: man, src: 'manual' };
  return { date: best, src: best ? 'plan' : '' };
}
function mbExpLeft(date){
  return Math.floor((Date.parse(date + 'T23:59:59') - Date.now()) / 86400000);
}
var MB_EXT_MAX = 6;
function mbExtLeft(m){ return Math.max(0, MB_EXT_MAX - (+(m && m.extUsed) || 0)) }
function mbPauseOn(m){
  var p = m && m.pause;
  return !!(p && p.until && !p.endedAt && p.until >= mbTktToday());
}
/* 名字旁邊的小標籤：暫停中／已過期 */
function mbStateChips(m){
  var st = mbStoreOf(m) === 'flagship' ? '' : ' <span class="badge b-gray">' + MB_STORE[mbStoreOf(m)] + '</span>';
  var h = '';
  if (mbPauseOn(m)) h += ' <span style="font-size:var(--fs-xs);background:#E4E9F2;color:#3D5A80;padding:1px 7px;border-radius:99px;white-space:nowrap">⏸ 暫停中・到 ' + m.pause.until.slice(5).replace('-', '/') + '</span>';
  if (m.slotLimit) h += ' <span style="font-size:var(--fs-xs);background:#3A3A3A;color:#fff;padding:1px 7px;border-radius:99px;white-space:nowrap">🔒 限制時段</span>';
  var e = mbExpEff(m);
  if (e.date && e.date < mbTktToday()) h += ' <span style="font-size:var(--fs-xs);background:#C9453B;color:#fff;padding:1px 7px;border-radius:99px;white-space:nowrap">已過期 ' + e.date + '</span>';
  return st + h;
}
/* 2026-12-25 大熊：會員期限到期＝帳戶凍結，紅利保留一年（後端 gbFrozen 同一套：2026-11-17 以後到期的才算、暫停中不算）。
   凍結中就回保留到哪一天，沒凍結回空字串 */
function mbFrozenTo(m){
  var e = mbExpEff(m).date;
  return e && e >= '2026-11-17' && e < mbTktToday() && !mbPauseOn(m) ? mbAddMonths(e, 12) : '';
}
/* 明細上方那一行期限說明 */
function mbExpLine(m){
  var e = mbExpEff(m), h = '會員期限：';
  if (!e.date) h += '<span style="color:var(--text3)">未設定</span>（按「編輯資料」可以填）';
  else {
    var left = mbExpLeft(e.date);
    h += '<b style="color:' + (left < 0 ? 'var(--red)' : left <= 30 ? 'var(--red2)' : 'var(--text)') + '">' + e.date + '</b>' +
         (left < 0 ? '　<span style="color:var(--red);font-weight:700">已過期 ' + (-left) + ' 天</span>' : '　剩 ' + left + ' 天') +
         '<span class="muted">（' + (e.src === 'manual' ? '手動設定' : '依方案效期') + '）</span>';
  }
  var fz = mbFrozenTo(m);
  if (fz) h += '<br><span style="color:#3D5A80;font-weight:700">🧊 ' + (fz < mbTktToday() ? '凍結已滿一年（' + fz + '），紅利結束' : '帳戶凍結中：紅利保留到 ' + fz + '，續約就能繼續用') + '</span>';
  if (m.slotLimit) h += '<br><b style="color:var(--red)">🔒 限制時段：每月只看得到 ' + (+m.slotLimit.n || 12) + ' 個</b>' + (m.slotLimit.why ? '<span class="muted">（' + mbEsc(m.slotLimit.why) + '）</span>' : '');
  var p = m.pause;
  if (mbPauseOn(m)) h += '<br><span style="color:#3D5A80;font-weight:700">⏸ 暫停中：' + p.from + ' ～ ' + p.until + '</span>' +
    '<span class="muted">（' + (p.extended ? '期限已順延 ' + p.months + ' 個月' : '期限不順延') + (p.reason ? '・' + mbEsc(p.reason) : '') + '）</span>';
  if (m.extUsed) h += '<br><span class="muted">暫停／展延額度：已用 ' + m.extUsed + ' 個月，</span>' +
    (mbExtLeft(m) ? '<span class="muted">還能再延 ' + mbExtLeft(m) + ' 個月</span>'
                  : '<span style="color:var(--red);font-weight:700">已用完，不能再暫停或展延</span>');
  return h;
}

/* ══ 經營數字 ══════════════════════════════════════════
   全部從 members 的 ledger 算出來，不新增任何欄位。
   ledger 每筆有 at（時間）、type、delta、planName、price。
   ── 未交付負債：客人已經付錢、課還沒上，這是負債不是營收。
   ── 最後活動日：ledger 裡最新的一筆時間。有買方案沒來上課的人，
      最後活動日就是購買日，這正是我們要抓出來的人。 */
function mbLastAt(m){
  var last = '';
  var l = m.ledger || {};
  Object.keys(l).forEach(function(k){
    var at = l[k] && l[k].at;
    if (at && String(at) > last) last = String(at);
  });
  return last || m.createdAt || '';
}
function mbDaysSince(iso){
  if (!iso) return 9999;
  var t = Date.parse(iso);
  if (isNaN(t)) return 9999;
  return Math.floor((Date.now() - t) / 86400000);
}
function mbMonthKey(d){
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
/* 這個月與上個月的 YYYY-MM */
function mbThisMonth(){ return mbMonthKey(new Date()) }
function mbLastMonth(){
  var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return mbMonthKey(d);
}
/* 一次算完首頁要的所有數字，只掃一次 mbList */
function mbStats(){
  var s = { total: 0, withBal: 0, liability: 0, sessionsLeft: 0,
            newThis: 0, newLast: 0, saleThis: 0, saleLast: 0,
            sleeping: [], sleepAmt: 0, nearlyEmpty: [], expiring: [], noExp: [], noExpPts: 0,
            expN: 0, expLiab: 0, expSes: 0 };
  if (!mbList) return s;
  var tm = mbThisMonth(), lm = mbLastMonth();
  /* 一堂課抓 800，餘額低於這個數字代表下次來就得續購 */
  var ONE_CLASS = 800;
  mbList.forEach(function(m){
    if (m.archived) return;          /* 封存的不算進統計與待辦 */
    /* 2026-12-17 國圖會員上架：上面選哪一店，這裡的人數、負債、售出就只算那一店（「兩店都是」兩邊都算） */
    if (!mbInStore(m)) return;
    s.total++;
    var pts = +m.points || 0, ses = +m.sessions || 0;
    if (pts > 0 || ses > 0){
      s.withBal++;
      if (pts > 0) s.liability += pts;   /* 1 點 = 1 元 */
      if (ses > 0) s.sessionsLeft += ses;
      /* 過期的另外記：國圖匯進來一半是過期的，混在一起會看不出真正還要上的課 */
      var ex0 = mbExpEff(m).date;
      if (ex0 && ex0 < mbTktToday()){
        s.expN++;
        if (pts > 0) s.expLiab += pts;
        if (ses > 0) s.expSes += ses;
      }
    }
    var cm = String(m.createdAt || '').slice(0, 7);
    /* 國圖上架建的是舊會員搬家，不算新增 */
    if (!(m.gtImp && m.gtImp.created)){ if (cm === tm) s.newThis++; else if (cm === lm) s.newLast++; }

    /* 方案收入：同一次售出會寫好幾筆 ledger，用 sell_<時間戳> 去重，只算一次 price */
    var seen = {};
    var l = m.ledger || {};
    Object.keys(l).forEach(function(k){
      var r = l[k]; if (!r || !r.planName || !(+r.price) || r.backfill) return;
      var stamp = String(k).replace(/^(sell_\d+)_.*$/, '$1');
      if (seen[stamp]) return;
      seen[stamp] = 1;
      var mk = String(r.at || '').slice(0, 7);
      if (mk === tm) s.saleThis += +r.price;
      else if (mk === lm) s.saleLast += +r.price;
    });
    /* 30 天內到期：用「會員期限」（手動填的或方案效期，展延、暫停順延都算進去），一人一筆 */
    if (pts > 0 || ses > 0){
      var ee = mbExpEff(m);
      if (ee.date){
        var left = mbExpLeft(ee.date);
        if (left >= 0 && left <= 30) s.expiring.push({ m: m, expiry: ee.date, left: left });
      } else if ((+m.bonus || 0) > 0){
        /* 2026-11-17 大熊：會員紅利跟著會員期限結束，沒填期限的紅利永遠不會到期 → 列出來補填 */
        s.noExp.push({ m: m, bonus: +m.bonus || 0 }); s.noExpPts += +m.bonus || 0;
      }
    }

    if (pts > 0 || ses > 0){
      var d = mbDaysSince(mbLastAt(m));
      if (d >= 90){ s.sleeping.push({ m: m, days: d }); s.sleepAmt += pts; }
      else if (ses === 0 && pts > 0 && pts < ONE_CLASS) s.nearlyEmpty.push({ m: m, days: d });
      else if (ses === 1) s.nearlyEmpty.push({ m: m, days: d });
    }
  });
  s.sleeping.sort(function(a, b){ return b.days - a.days });
  s.nearlyEmpty.sort(function(a, b){ return a.days - b.days });
  s.expiring.sort(function(a, b){ return a.left - b.left });
  s.noExp.sort(function(a, b){ return b.bonus - a.bonus });
  return s;
}

/* ══ 畫面 ══════════════════════════════════════════════ */
async function renderMember(){
  var el = document.getElementById('member-body');
  if (!el) return;
  if (!mbList) { el.innerHTML = '<div class="empty">載入會員資料中…</div>'; await mbLoad(); }

  var h = '';
  h += '<div class="store-tabs" style="margin-bottom:14px">' +
       '<button class="store-btn' + (mbTab === 'members' ? ' active' : '') + '" onclick="mbSwitch(\'members\')">會員查詢</button>' +
       '<button class="store-btn' + (mbTab === 'plans' ? ' active' : '') + '" onclick="mbSwitch(\'plans\')">方案設定</button>' +
       (mbCan('sellPlan') ? '<button class="store-btn' + (mbTab === 'import' ? ' active' : '') + '" onclick="mbSwitch(\'import\')">批次匯入</button>' : '') +
       '</div>';
  h += (mbTab === 'plans') ? mbPlansHtml() : (mbTab === 'import' ? mbImportHtml() : mbMembersHtml());
  el.innerHTML = h;

  var sb = document.getElementById('mb-search');
  if (sb) { sb.oninput = function(){ mbQuery = this.value; mbDrawHits(); }; }
  mbDrawHits();
}

function mbSwitch(t){ mbTab = t; mbOpenPhone = null; renderMember(); }

/* ── 會員查詢 ──────────────────────────────────────────── */
function mbMembersHtml(){
  var s = mbStatsStore();
  var money = function(n){ return '$' + Math.round(n).toLocaleString() };
  var delta = function(now, prev, isMoney){
    if (!prev) return '<span class="muted" style="font-size:var(--fs-xs)">上月 ' + (isMoney ? money(prev) : prev) + '</span>';
    var up = now >= prev;
    return '<span style="font-size:var(--fs-xs);color:' + (up ? 'var(--green)' : 'var(--red2)') + '">' +
           (up ? '↑' : '↓') + ' 上月 ' + (isMoney ? money(prev) : prev) + '</span>';
  };
  var h = '';

  /* 店別切換放最上面：下面的數字、名單、搜尋都跟著它（2026-12-17） */
  h += mbStoreTabsHtml();

  /* 三個一眼要看到的數字。會員總數不放大——知道總數不會讓人做任何事 */
  h += '<div class="stat-grid" style="margin-bottom:16px">';
  var storeName = { all:'兩店合計', flagship:'旗艦店', guotu:'國圖店' }[mbStoreFilter] || '';
  h += '<div class="stat-card"><div class="lbl">未交付課程（負債）・' + storeName + '</div>' +
       '<div class="val">' + money(s.liability) + '</div>' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-top:5px">' + s.withBal + ' 位有餘額' +
       (s.sessionsLeft ? '　另有 ' + s.sessionsLeft + ' 堂' : '') + '</div>' +
       (s.expN ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:3px">其中已過期 ' + s.expN + ' 位・' +
         money(s.expLiab) + (s.expSes ? '・' + s.expSes + ' 堂' : '') + '</div>' : '') +
       '</div>';
  h += '<div class="stat-card"><div class="lbl">本月新增會員</div>' +
       '<div class="val">' + s.newThis + '</div>' +
       '<div style="margin-top:5px">' + delta(s.newThis, s.newLast, false) + '</div></div>';
  h += '<div class="stat-card"><div class="lbl">本月售出方案</div>' +
       '<div class="val">' + money(s.saleThis) + '</div>' +
       '<div style="margin-top:5px">' + delta(s.saleThis, s.saleLast, true) + '</div></div>';
  h += '</div>';

  /* 最常用的動作放最上面：找人、重讀、建檔 */
  h += '<div class="card" style="margin-bottom:16px">' +
       '<div class="row" style="display:flex;gap:8px;align-items:center;margin-bottom:11px">' +
       '<div class="card-title" style="margin:0;padding:0;border:0">🔍 找會員</div>' +
       '<span style="margin-left:auto;display:flex;gap:8px;align-items:center">' +
       '<span class="muted" style="font-size:var(--fs-sm)">共 ' + s.total + ' 位</span>' +
       '<button class="btn btn-outline btn-sm" onclick="mbLoad(1).then(renderMember)">重新讀取</button>' +
       '<button class="btn btn-gold btn-sm" onclick="mbNewMember()">＋ 新增會員</button>' +
       '</span></div>' +
       '<input id="mb-search" placeholder="輸入電話或姓名（兩個字以上）" value="' + mbEsc(mbQuery) + '" ' +
       'style="width:100%;background:var(--bg3);border:1px solid var(--border);color:var(--text);padding:10px 12px;border-radius:8px;font-size:16px;outline:none;font-family:inherit">' +
       '<div id="mb-hits" style="margin-top:10px"></div>' +
       '</div>';

  /* 每份名單都接得上一個動作，這才是這頁的價值 */
  h += '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">📋 該聯絡的名單</div>';
  h += mbTodoRow('餘額還在，超過 90 天沒來',
        s.sleepAmt ? '帳上共 ' + money(s.sleepAmt) + '，錢已經收了，最好打' : '錢已經收了，最好打',
        s.sleeping.length, 'sleeping', s.sleeping.length ? 'var(--gold2)' : 'var(--text3)');
  h += mbTodoRow('點數 30 天內到期',
        '到期後帳戶凍結、紅利保留一年，先通知比較好談續約', s.expiring.length, 'expiring',
        s.expiring.length ? 'var(--red2)' : 'var(--text3)');
  h += mbTodoRow('餘額剩不到一堂課',
        '下次來上課就是續購的時機', s.nearlyEmpty.length, 'nearly',
        s.nearlyEmpty.length ? 'var(--gold2)' : 'var(--text3)');
  h += mbTodoRow('有紅利但沒填會員期限',
        (s.noExpPts ? '紅利共 ' + s.noExpPts.toLocaleString() + ' 點，' : '') + '沒期限紅利就不會到期，請補填會員期限', s.noExp.length, 'noexp',
        s.noExp.length ? 'var(--gold2)' : 'var(--text3)');
  h += '</div>';

  return h;
}

function mbStoreTabsHtml(){
  return '<div class="store-tabs" style="margin-bottom:12px">' +
    [['all','全部'], ['flagship','旗艦店'], ['guotu','國圖店']].map(function(x){
      var keep = mbStoreFilter; mbStoreFilter = x[0];
      var n = (mbList || []).filter(function(m){ return !m.archived && mbInStore(m) }).length;
      mbStoreFilter = keep;
      return '<button class="store-btn' + (keep === x[0] ? ' active' : '') + '" onclick="mbSetStore(\'' + x[0] + '\')">' + x[1] + ' ' + n + '</button>';
    }).join('') + '</div>';
}

function mbStatsStore(){
  var s = mbStats();
  ['sleeping','nearlyEmpty','expiring','noExp'].forEach(function(k){
    s[k] = s[k].filter(function(r){ return mbInStore(r.m) });
  });
  s.sleepAmt = s.sleeping.reduce(function(a, r){ return a + Math.max(0, +r.m.points || 0) }, 0);
  s.noExpPts = s.noExp.reduce(function(a, r){ return a + r.bonus }, 0);
  return s;
}

function mbTodoRow(title, sub, n, kind, color){
  return '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;' +
    'padding:13px 0;border-bottom:1px solid var(--border)">' +
    '<div><div style="font-size:var(--fs-md)">' + title + '</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin-top:2px">' + sub + '</div></div>' +
    '<div style="display:flex;align-items:center;gap:13px;flex-shrink:0">' +
    '<span style="font-size:var(--fs-xl);color:' + color + ';font-variant-numeric:tabular-nums">' + n + '</span>' +
    (n ? '<button class="btn btn-outline btn-sm" onclick="mbShowList(\'' + kind + '\')">看名單</button>'
       : '<span class="muted" style="font-size:var(--fs-sm)">—</span>') +
    '</div></div>';
}

/* 名單彈窗。點姓名直接開明細，行政不用再回去搜尋一次 */
function mbShowList(kind){
  var s = mbStatsStore(), rows, title, note;
  if (kind === 'sleeping'){
    rows = s.sleeping; title = '餘額還在，超過 90 天沒來';
    note = '依最久沒來排序。這些人的錢已經在我們這裡，回訪成本最低。';
  } else if (kind === 'expiring'){
    rows = s.expiring; title = '點數 30 天內到期';
    note = '依到期日排序。到期日＝會員期限（手動填的，或賣方案時寫入的效期）。';
  } else if (kind === 'noexp'){
    rows = s.noExp; title = '有紅利但沒填會員期限';
    note = '依紅利多到少排序。會員期限到期後帳戶凍結，紅利保留一年，續約就能繼續用；沒填期限就永遠不會到期。點「明細」→「編輯資料」補填會員期限。';
  } else {
    rows = s.nearlyEmpty; title = '餘額剩不到一堂課';
    note = '依最近來過排序。這些人下次進門就是開口續購的時機。';
  }
  var h = '<h3 style="margin:0 0 3px">' + title + '　<span style="color:var(--text3);font-weight:400">' + rows.length + ' 位</span></h3>';
  h += '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' + note + '</div>';
  h += '<table><thead><tr><th>姓名</th><th style="width:112px">電話</th>' +
       '<th style="width:78px">點數</th><th style="width:56px">堂數</th>' +
       '<th style="width:96px">' + (kind === 'expiring' ? '到期日' : kind === 'noexp' ? '紅利' : '最後活動') + '</th>' +
       '<th style="width:66px"></th></tr></thead><tbody>';
  rows.slice(0, 200).forEach(function(r){
    var m = r.m;
    var right = (kind === 'expiring')
      ? '<span style="color:' + (r.left <= 7 ? 'var(--red2)' : 'var(--text2)') + '">' + r.expiry + '<br><span class="muted" style="font-size:var(--fs-xs)">剩 ' + r.left + ' 天</span></span>'
      : kind === 'noexp' ? '<b>' + r.bonus.toLocaleString() + '</b> 點'
      : '<span class="muted">' + (r.days >= 9999 ? '無紀錄' : r.days + ' 天前') + '</span>';
    h += '<tr>' +
      '<td>' + mbEsc(m.name || '（未填姓名）') + mbStateChips(m) + '</td>' +
      '<td class="muted">' + m.phone + '</td>' +
      '<td style="text-align:right;color:var(--gold2)">' + (+m.points || 0).toLocaleString() + '</td>' +
      '<td style="text-align:right">' + (+m.sessions || 0) + '</td>' +
      '<td style="font-size:var(--fs-sm)">' + right + '</td>' +
      '<td><button class="btn btn-outline btn-sm" onclick="mbDetail(\'' + m.phone + '\')">明細</button></td>' +
      '</tr>';
  });
  h += '</tbody></table>';
  if (rows.length > 200) h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px">只顯示前 200 筆</div>';
  if (!rows.length) h += '<div class="empty">目前沒有人在這份名單裡</div>';
  h += '<div class="row" style="margin-top:16px;display:flex;gap:8px">' +
       '<button class="btn btn-outline" onclick="mbCopyList(\'' + kind + '\')">複製電話清單</button>' +
       '<button class="btn btn-gold" style="margin-left:auto" onclick="mbClose()">關閉</button></div>';
  mbModal(h);
}

/* 電話一次複製起來，貼到 LINE 群發或簡訊都好用 */
function mbCopyList(kind){
  var s = mbStatsStore();
  var rows = kind === 'sleeping' ? s.sleeping : (kind === 'expiring' ? s.expiring : kind === 'noexp' ? s.noExp : s.nearlyEmpty);
  var txt = rows.map(function(r){ return r.m.phone + ' ' + (r.m.name || '') }).join('\n');
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ alert('已複製 ' + rows.length + ' 筆') },
      function(){ prompt('手動複製：', txt) });
  } else prompt('手動複製：', txt);
}

function mbDrawHits(){
  var box = document.getElementById('mb-hits');
  if (!box) return;
  var typed = mbQuery && mbQuery.trim().length >= 2;
  if (!typed && mbStoreFilter === 'all') {
    box.innerHTML = '<div class="muted" style="font-size:var(--fs-sm);padding:8px 2px">打電話或姓名開始搜尋。電話至少 3 碼，姓名至少 2 個字。</div>';
    return;
  }
  var all = typed ? mbFind(mbQuery) : (mbList || []).filter(function(m){ return !m.archived && mbInStore(m) });
  var r = all.slice(0, typed ? 20 : 100);
  if (!r.length) {
    box.innerHTML = '<div class="muted" style="font-size:var(--fs-sm);padding:8px 2px">查無此人。' +
      '<button class="btn btn-outline btn-sm" style="margin-left:8px" onclick="mbNewMember()">＋ 新增會員</button></div>';
    return;
  }
  var h = '<table><thead><tr><th>姓名</th><th style="width:120px">電話</th>' +
          '<th style="width:80px">點數</th><th style="width:70px">堂數</th><th style="width:70px">紅利</th>' +
          '<th style="width:150px"></th></tr></thead><tbody>';
  r.forEach(function(m){
    h += '<tr>' +
      '<td>' + mbEsc(m.name || '（未填姓名）') + mbStateChips(m) + '</td>' +
      '<td class="muted">' + m.phone + '</td>' +
      '<td style="text-align:right;color:' + (m.points > 0 ? 'var(--gold2)' : 'var(--text3)') + '">' + m.points.toLocaleString() + '</td>' +
      '<td style="text-align:right">' + m.sessions + '</td>' +
      '<td style="text-align:right">' + m.bonus + '</td>' +
      '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn-outline btn-sm" onclick="mbDetail(\'' + m.phone + '\')">明細</button>' +
        (mbCan('sellPlan') ? '<button class="btn btn-sm btn-gold" onclick="mbSell(\'' + m.phone + '\')">賣方案</button>' : '') +
      '</div></td></tr>';
  });
  h += '</tbody></table>';
  if (!typed && all.length > r.length) h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:6px">只顯示前 100 位，請輸入電話或姓名</div>';
  if (typed && r.length >= 20) h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:6px">只顯示前 20 筆，請再輸入詳細一點</div>';
  box.innerHTML = h;
}

/* ── 會員明細 ──────────────────────────────────────────── */
function mbDetail(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var sum = mbSum(m.ledger);
  var rows = Object.keys(m.ledger || {}).map(function(k){
    return Object.assign({ _k: k }, m.ledger[k]);
  }).sort(function(a, b){ return String(b.at || '') < String(a.at || '') ? -1 : 1 });

  var TYPE = { points: '點數', sessions: '堂數', bonus: '紅利', voucher: '折價金', expiry: '期限' };
  var h = '<h3 style="margin:0 0 2px">' + mbEsc(m.name || '（未填姓名）') + '</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:2px">' + m.phone + (m.note ? '　' + mbEsc(m.note) : '') +
    (m.islandOk ? '　<span style="font-size:var(--fs-xs);background:#DCEFE0;color:#2E6B3A;padding:1px 7px;border-radius:99px">🏝 可進作品島</span>' : '') + '</div>';
  var lastSellD = mbLastSell(m);
  h += '<div style="font-size:var(--fs-sm);margin:6px 0;line-height:1.7">' + mbExpLine(m) + '</div>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:14px">' +
    (m.createdAt ? '入會 ' + mbFmtAt(m.createdAt) : '') +
    (lastSellD ? (m.createdAt ? '　・　' : '') +
      (mbHoursSince(lastSellD.at) <= 36
        ? '<span style="color:var(--red);font-weight:700">⚠ ' + Math.round(mbHoursSince(lastSellD.at)) + ' 小時前發過點數</span>'
        : '上次發放 ' + mbFmtAt(lastSellD.at)) + '・' + mbEsc(lastSellD.by || '') : '') +
    '</div>';

  h += '<div class="entry-log" style="margin-bottom:14px"><div class="row" style="gap:28px">' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">可用點數</div><div style="font-size:var(--fs-xl);color:var(--gold2)">' + sum.points.toLocaleString() + '</div></div>' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">堂數</div><div style="font-size:var(--fs-xl)">' + sum.sessions + '</div></div>' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">紅利</div><div style="font-size:var(--fs-xl)">' + sum.bonus + '</div></div>' +
    (sum.voucher ? '<div><div class="muted" style="font-size:var(--fs-sm)">表框折價金</div><div style="font-size:var(--fs-xl)">$' + sum.voucher.toLocaleString() + '</div></div>' : '') +
    '</div>';
  /* 🎁 贈送金（2026-11-13）：活動送的，另外記、不併進可用點數；過期自動失效 */
  if (m.gifts && typeof bkGiftInfo === 'function') {
    var gi = bkGiftInfo(m);
    var gRow = function(r, dead){
      return '<div style="margin-top:4px' + (dead ? ';color:#999;text-decoration:line-through' : '') + '">🎁 ' + mbEsc(r.name) +
        '　剩 <b>$' + r.left.toLocaleString() + '</b>／$' + r.amt.toLocaleString() +
        (r.exp ? '　' + r.exp + (dead ? ' 已過期' : ' 到期') : '') + '</div>';
    };
    if (gi.list.length || gi.expired.length)
      h += '<div style="margin-top:10px;padding:8px 12px;background:#FFF6D6;border:1.5px solid #D9A520;border-radius:10px;color:#7A4B00">' +
        '<b>贈送金 $' + gi.bal.toLocaleString() + '</b>　<span style="font-size:var(--fs-sm)">活動送的，不算在可用點數裡；核銷時在「贈送金折抵」那格用</span>' +
        gi.list.map(function(r){ return gRow(r, false) }).join('') +
        gi.expired.map(function(r){ return gRow(r, true) }).join('') + '</div>';
  }
  if (sum.points !== m.points || sum.sessions !== m.sessions || sum.bonus !== m.bonus) {
    h += '<div class="info-box" style="margin-top:10px;border-color:var(--red)">' +
      '⚠ 明細加總與系統顯示的餘額不同（顯示 ' + m.points + ' 點／明細 ' + sum.points + ' 點）。' +
      '<button class="btn btn-outline btn-sm" style="margin-left:8px" onclick="mbFixCache(\'' + phone + '\')">用明細重算</button></div>';
  }
  h += '</div>';

  h += mbTktCardHtml(m);
  h += mbPrizeCardHtml(m, phone);
  h += '<div class="row" style="gap:6px;margin-bottom:10px">' +
       '<button class="store-btn' + (mbDetailTab === 'rec' ? ' active' : '') + '" id="mbTabRec" onclick="mbDetailSwitch(\'rec\',\'' + phone + '\')">核銷紀錄</button>' +
       '<button class="store-btn' + (mbDetailTab === 'ledger' ? ' active' : '') + '" id="mbTabLedger" onclick="mbDetailSwitch(\'ledger\',\'' + phone + '\')">點數明細</button></div>';
  h += '<div id="mbPaneRec"' + (mbDetailTab === 'rec' ? '' : ' style="display:none"') + '></div>';
  h += '<div id="mbPaneLedger"' + (mbDetailTab === 'ledger' ? '' : ' style="display:none"') + '>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:6px">' +
       '每一筆都可以按 ✎ 補上來源與說明。半透明的標籤是系統推斷的，確認過存一次就會變實心。</div>';
  h += '<div style="max-height:46vh;overflow:auto"><table><thead><tr>' +
       '<th style="width:120px">時間</th><th style="width:60px">類型</th><th style="width:80px">增減</th><th>原因</th><th style="width:70px">經手</th><th style="width:76px"></th>' +
       '</tr></thead><tbody>';
  if (!rows.length) h += '<tr><td colspan="6"><div class="empty" style="padding:16px">還沒有任何紀錄</div></td></tr>';
  rows.forEach(function(r){
    var d = +r.delta || 0;
    h += '<tr' + (r.manual ? ' style="background:var(--bg3)"' : '') + '>' +
      '<td class="muted" style="font-size:var(--fs-xs)">' + String(r.at || '').slice(0, 16).replace('T', ' ') + '</td>' +
      '<td style="font-size:var(--fs-sm)">' + (TYPE[r.type] || r.type || '—') + '</td>' +
      '<td style="text-align:right;font-weight:600;color:' + (d >= 0 ? 'var(--green)' : 'var(--red)') + '">' + (d > 0 ? '+' : '') + d.toLocaleString() + '</td>' +
      '<td style="font-size:var(--fs-sm)">' +
        mbSrcChip(r) +
        (r.manual ? '<span style="font-size:var(--fs-xs);background:var(--gold);color:#000;padding:1px 6px;border-radius:99px;margin-right:6px">手動</span>' : '') +
        (r.splitPeer && r.splitPeer.phone ? '<span style="font-size:var(--fs-xs);background:var(--bg3);color:var(--text2);padding:1px 6px;border-radius:99px;margin-right:6px" title="與 ' + mbEsc(mbSplitNames(mbSplitOthers(r))) + ' 共用方案">🔗共用</span>' : '') +
        mbEsc(r.reason || '') +
        (r.expiryNew
          ? '<br><span class="muted" style="font-size:var(--fs-xs)">效期至 ' + r.expiryNew + '（原 ' + (r.expiry || '—') + '，已延 ' + ((r.extends || []).length) + ' 次）</span>'
          : (r.expiry ? '<br><span class="muted" style="font-size:var(--fs-xs)">效期至 ' + r.expiry + '</span>' : '')) + '</td>' +
      '<td class="muted" style="font-size:var(--fs-xs)">' + mbEsc(r.by || '') + '</td>' +
      '<td style="text-align:center;white-space:nowrap">' +
        '<button class="btn btn-outline btn-sm" style="padding:2px 8px;min-height:28px" title="編輯這一筆" onclick="mbEditLedger(\'' + phone + '\',\'' + r._k + '\')">✎</button> ' +
        '<button class="btn btn-del btn-sm" style="padding:2px 8px;min-height:28px" onclick="mbDelLedger(\'' + phone + '\',\'' + r._k + '\')">✕</button></td>' +
      '</tr>';
  });
  h += '</tbody></table></div></div>';
  h += '<div class="row" style="margin-top:14px;gap:8px;flex-wrap:wrap">' +
       (mbCan('sellPlan') ? '<button class="btn btn-gold" style="flex:1;min-width:130px" onclick="mbSell(\'' + phone + '\')">賣方案／加點</button>' : '') +
       '<button class="btn" style="flex:1;min-width:100px" onclick="mbAdjust(\'' + phone + '\')">調整餘額</button>' +
       '<button class="btn" style="flex:1;min-width:100px" onclick="mbEditInfo(\'' + phone + '\')">編輯資料</button>' +
       '<button class="btn" style="flex:1;min-width:100px" onclick="mbExtend(\'' + phone + '\')">展延效期</button>' +
       '<button class="btn" style="flex:1;min-width:100px" onclick="mbPause(\'' + phone + '\')">' + (mbPauseOn(m) ? '⏸ 暫停中' : '⏸ 暫停') + '</button>' +
       '<button class="btn" style="flex:1;min-width:120px" onclick="mbSlot(\'' + phone + '\')">' + '🔒 限制時段' + '</button>' +
       '<button class="btn" style="flex:1;min-width:80px" onclick="mbClose()">關閉</button></div>';
  h += '<div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border);text-align:right">' +
       '<button class="btn btn-del btn-sm" ' +
       'onclick="mbAskDelete(\'' + phone + '\')">刪除這位會員</button></div>';
  mbModal(h);
  if (mbDetailTab === 'rec') mbRecFill('mbPaneRec', [phone], m.name || '');
}
var mbDetailTab = 'rec';
function mbDetailSwitch(t, phone){
  mbDetailTab = t;
  var rec = document.getElementById('mbPaneRec'), led = document.getElementById('mbPaneLedger');
  if (!rec || !led) return;
  rec.style.display = t === 'rec' ? '' : 'none';
  led.style.display = t === 'ledger' ? '' : 'none';
  document.getElementById('mbTabRec').classList.toggle('active', t === 'rec');
  document.getElementById('mbTabLedger').classList.toggle('active', t === 'ledger');
  var m = mbList.find(function(x){ return x.phone === phone });
  if (t === 'rec') mbRecFill('mbPaneRec', [phone], (m && m.name) || '');
}

/* ══ 核銷紀錄（2026-11-05）═══════════════════════════════
   一位客人所有的上課、畫布、加購，會員分頁的明細和今日排課點名字共用這一塊。
   上課、加購：預約單的 checkout。
   畫布：加購裡的畫布＋庫存 autoUsed（課程用料自動扣的，用 bookingId 對回來）。
   接續上次的畫不用新畫布，系統沒有留「沒用」這個答案，所以查不到畫布的一律寫
   「未記錄」，不能當成沒用畫布。
   預約系統 2026/07/30 才開始用，更早的紀錄查不到。
   ═════════════════════════════════════════════════════ */
var MB_REC_TTL = 300000;   /* 整包預約很大（資料庫有下載上限），今日排課載過就直接用，5 分鐘內不重抓 */
async function mbRecBookings(){
  var snap = window.bkBookingsSnap;
  if (snap && snap.all && Date.now() - snap.at < MB_REC_TTL) return snap.all;
  if (typeof window.bkFetchAll !== 'function') return null;
  var all = await window.bkFetchAll();
  if (all) window.bkBookingsSnap = { at: Date.now(), all: all };
  return all;
}
function mbRecVals(o){
  if (!o || typeof o !== 'object') return [];
  return Object.keys(o).map(function(k){ return o[k] }).filter(Boolean);
}
/* 課程用料自動扣掉的畫布：{ 預約id: { 品名: 數量 } }。加購的畫布看 checkout.addons，這裡不算，免得算兩次 */
function mbRecCourseCanvas(){
  var out = {};
  var inv = (typeof S !== 'undefined' && S && S.inventory) || {};
  Object.keys(inv).forEach(function(store){
    var st = inv[store];
    if (!st || typeof st !== 'object' || !st.autoUsed) return;
    var byId = {};
    mbRecVals(st.items).forEach(function(i){ byId[String(i.id)] = i });
    mbRecVals(st.autoUsed).forEach(function(day){
      mbRecVals(day).forEach(function(r){
        var it = byId[String(r.itemId)];
        if (!r.bookingId || r.kind === 'addon' || !it || it.cat !== '畫布') return;
        var one = out[r.bookingId] = out[r.bookingId] || {};
        one[it.name] = (one[it.name] || 0) + (+r.qty || 0);
      });
    });
  });
  return out;
}
function mbRecAddonIsCanvas(a){
  var inv = (typeof S !== 'undefined' && S && S.inventory) || {};
  var hit = Object.keys(inv).some(function(store){
    var st = inv[store];
    return st && typeof st === 'object' && mbRecVals(st.items).some(function(i){
      return a.materialId != null && String(i.id) === String(a.materialId) && i.cat === '畫布' });
  });
  return hit || /畫布/.test(String(a.name || ''));
}
/* 這堂課應該要有畫布嗎？課程用料有配畫布，或同一門課別的規格有配（會員價尺寸當場選的那種）才算 */
function mbRecWantsCanvas(i){
  var name = String(i.name || '').trim(), spec = String(i.spec || '').trim();
  if (typeof invNeedsCanvasReminder === 'function' && invNeedsCanvasReminder(name, spec)) return true;
  if (typeof recipeHasCanvasItem !== 'function' || typeof S === 'undefined' || !S.recipes) return false;
  return recipeHasCanvasItem(S.recipes[name + (spec ? '|' + spec : '')]) || recipeHasCanvasItem(S.recipes[name]);
}
function mbRecRows(all, keys){
  var want = {};
  keys.forEach(function(p){ var k = mbNorm(p); if (k) want[k] = 1 });
  var canvas = mbRecCourseCanvas();
  var rows = [];
  Object.keys(all || {}).forEach(function(id){
    var b = all[id];
    if (!b || b.status === 'cancelled' || b.status === 'expired') return;
    var c = b.checkout || null;
    if (!c && b.attend !== 'in') return;
    var mine = [b.customer && b.customer.phone, b.memberPhone, c && c.payerPhone]
      .some(function(p){ return p && want[mbNorm(p)] });
    if (!mine) return;
    var cv = {};
    Object.keys(canvas[id] || {}).forEach(function(n){ cv[n] = canvas[id][n] });
    var addons = ((c && c.addons) || []).filter(Boolean);
    addons.forEach(function(a){
      if (!mbRecAddonIsCanvas(a)) return;
      var n = a.name || '畫布';
      cv[n] = (cv[n] || 0) + (+a.qty || 1);
    });
    var hasCv = Object.keys(cv).length > 0;
    rows.push({ id: id, b: b, c: c, addons: addons, canvas: cv,
      noCanvas: !hasCv && !!c && (b.items || []).some(mbRecWantsCanvas) });
  });
  return rows.sort(function(x, y){
    return String(y.b.date + y.b.slot).localeCompare(String(x.b.date + x.b.slot)) });
}
function mbRecRowHtml(r, keys, name){
  var b = r.b, c = r.c;
  var who = String((b.customer && b.customer.name) || '').trim();
  var items = (b.items || []).map(function(i){
    return (i.name || '') + (i.spec ? '（' + i.spec + '）' : '') + (+i.qty > 1 ? ' ×' + i.qty : '') }).join('、') || '（沒有課程資料）';
  var line2 = [];
  if (c){
    var ts = (c.teachers && c.teachers.length ? c.teachers : (c.teacher ? [c.teacher] : [])).filter(Boolean);
    if (ts.length) line2.push('老師 ' + ts.join('、'));
    if (c.summary) line2.push(c.summary + (+c.useSessions ? '（' + (+c.useSessions) + ' 堂）' : ''));
    var payer = c.payerPhone && mbNorm(c.payerPhone);
    var isMe = keys.some(function(p){ return mbNorm(p) === payer });
    if (payer && !isMe){
      var pm = (mbList || []).find(function(x){ return x.phone === payer });
      line2.push('扣 ' + ((pm && pm.name) || payer) + ' 的餘額');
    }
  }
  var cvTxt = Object.keys(r.canvas).map(function(n){ return n + ' ×' + r.canvas[n] }).join('、');
  var addTxt = r.addons.map(function(a){
    return (a.swap && a.swap.who ? a.swap.who + ' 換 ' : '') + (a.name || '未命名') + (+a.qty > 1 ? ' ×' + a.qty : '') + ' $' + (+a.amt || 0).toLocaleString() }).join('、');
  return '<div class="mb-rec-row" style="padding:9px 2px;border-bottom:1px solid var(--border)">' +
    '<div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline">' +
      '<span style="font-size:var(--fs-xs);color:var(--text2);white-space:nowrap">' + mbEsc(b.date || '') + (b.slot ? '　' + mbEsc(b.slot) : '') + '</span>' +
      (c ? '<b style="white-space:nowrap">$' + (+c.total || 0).toLocaleString() + '</b>'
         : '<span style="font-size:var(--fs-xs);color:var(--red);white-space:nowrap">已報到、還沒核銷</span>') +
    '</div>' +
    '<div style="margin-top:2px">' + (who && who !== name ? '<span style="color:var(--text2)">【' + mbEsc(who) + '】</span>' : '') + mbEsc(items) + '</div>' +
    (line2.length ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:2px">' + mbEsc(line2.join('　・　')) + '</div>' : '') +
    (cvTxt ? '<div style="font-size:var(--fs-sm);margin-top:2px">🎨 畫布：' + mbEsc(cvTxt) + '</div>'
      : (r.noCanvas ? '<div class="muted" style="font-size:var(--fs-sm);margin-top:2px">🎨 畫布：未記錄</div>' : '')) +
    (addTxt ? '<div style="font-size:var(--fs-sm);margin-top:2px">➕ 加購：' + mbEsc(addTxt) + '</div>' : '') +
  '</div>';
}
function mbRecHtml(rows, keys, name){
  if (!rows.length)
    return '<div class="muted" style="padding:14px 2px;font-size:var(--fs-sm)">2026/07/30 以後沒有上課紀錄，更早的紀錄系統查不到。</div>';
  var cv = {}, cvN = 0, noCv = 0, addN = 0, addAmt = 0;
  rows.forEach(function(r){
    Object.keys(r.canvas).forEach(function(n){ cv[n] = (cv[n] || 0) + r.canvas[n]; cvN += r.canvas[n] });
    if (r.noCanvas) noCv++;
    addN += r.addons.length;
    r.addons.forEach(function(a){ addAmt += +a.amt || 0 });
  });
  var cell = function(v, l){ return '<div><div style="font-size:var(--fs-lg);font-weight:600">' + v + '</div><div class="muted" style="font-size:var(--fs-xs)">' + l + '</div></div>' };
  var cvList = Object.keys(cv).map(function(n){ return n + ' ×' + cv[n] }).join('、');
  return '<div class="row" style="gap:24px;flex-wrap:wrap;margin-bottom:6px">' +
      cell(rows.length, '上課次數') + cell(cvN, '畫布張數') + cell(noCv, '畫布未記錄（次）') +
      cell('$' + addAmt.toLocaleString(), '加購 ' + addN + ' 筆') + '</div>' +
    (cvList ? '<div class="muted" style="font-size:var(--fs-xs)">畫布：' + mbEsc(cvList) + '</div>' : '') +
    '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:6px">紀錄從 2026/07/30 開始。「未記錄」可能是接續舊畫，也可能是核銷時沒選畫布，不等於沒用。</div>' +
    '<div style="max-height:46vh;overflow:auto;border-top:1px solid var(--border)">' +
      rows.map(function(r){ return mbRecRowHtml(r, keys, name) }).join('') + '</div>';
}
/* elId：要畫進去的框；keys：這位的電話（可以多支）；name：這位的名字，上課的人不是他才標出來 */
async function mbRecFill(elId, keys, name){
  var el = document.getElementById(elId);
  if (!el) return;
  var token = keys.join(',');
  el.dataset.recFor = token;
  el.innerHTML = '<div class="muted" style="padding:14px 2px;font-size:var(--fs-sm)">讀取核銷紀錄中…</div>';
  var all = null;
  try { all = await mbRecBookings() } catch(e) {}
  el = document.getElementById(elId);
  if (!el || el.dataset.recFor !== token) return;   /* 等資料的時候已經換人或關掉了 */
  if (!all){
    /* 讀失敗不能畫成「沒有紀錄」，看起來會像這位沒來上過課 */
    el.innerHTML = '<div style="padding:12px 2px;color:var(--red);font-size:var(--fs-sm)">⚠️ 連不上伺服器，核銷紀錄沒讀到。 ' +
      '<button type="button" class="btn btn-outline btn-sm" id="' + elId + 'Retry">重新讀取</button></div>';
    document.getElementById(elId + 'Retry').onclick = function(){ mbRecFill(elId, keys, name) };
    return;
  }
  el.innerHTML = mbRecHtml(mbRecRows(all, keys), keys, name);
}

/* ══ 刪除會員 ═══════════════════════════════════════════
   ledger 是帳，客人的消費紀錄都串在上面。有紀錄或有餘額的
   會員直接砍掉，那些歷史消費就變成沒有對應的人，月報也對
   不起來。所以分兩種：
     ・完全乾淨的（沒餘額、沒紀錄）→ 可以真的刪掉
     ・有紀錄或有餘額的            → 只能封存，資料留著
   兩種都要打電話號碼確認，避免手滑。
   ═════════════════════════════════════════════════════ */
function mbAskDelete(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var sum    = mbSum(m.ledger);
  var nLog   = Object.keys(m.ledger || {}).length;
  var hasBal = (sum.points > 0 || sum.sessions > 0 || sum.bonus > 0 || sum.voucher > 0);
  var clean  = (!nLog && !hasBal);

  var h = '<h3 style="margin:0 0 2px;color:var(--red)">刪除會員</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:16px">' +
    mbEsc(m.name || '（未填姓名）') + '　' + m.phone + '</div>';

  if (hasBal){
    h += '<div class="info-box" style="border-color:var(--red);margin-bottom:14px;line-height:1.8">' +
      '<b>這位會員還有餘額：</b><br>' +
      (sum.points   > 0 ? '・可用點數 ' + sum.points.toLocaleString() + ' 點<br>' : '') +
      (sum.sessions > 0 ? '・剩餘堂數 ' + sum.sessions + ' 堂<br>' : '') +
      (sum.bonus    > 0 ? '・紅利 ' + sum.bonus + ' 點<br>' : '') +
      (sum.voucher  > 0 ? '・表框折價金 $' + sum.voucher.toLocaleString() + '<br>' : '') +
      '錢已經收了，刪掉等於帳上憑空少一筆。建議先把餘額處理完再說。</div>';
  }
  if (nLog){
    h += '<div class="info-box" style="margin-bottom:14px;line-height:1.8">' +
      '這位會員有 <b>' + nLog + '</b> 筆消費／儲值紀錄。<br>' +
      '這些是月報和業績的來源，刪掉之後<b>救不回來</b>。</div>';
  }
  if (clean){
    h += '<div class="info-box" style="margin-bottom:14px;line-height:1.8">' +
      '這筆資料完全乾淨，沒有餘額也沒有任何紀錄，可以安全刪除。<br>' +
      '常見於電話打錯或重複建檔。</div>';
  } else {
    h += '<div class="info-box" style="margin-bottom:14px;line-height:1.8">' +
      '<b>建議改用「封存」：</b>會員從名單和待辦提醒上消失，但資料和紀錄都留著，' +
      '月報不受影響，之後想找回來也還在。</div>';
  }

  h += '<div class="fg" style="margin-bottom:14px"><label>請輸入這位會員的完整電話以確認</label>' +
       '<input id="mb-del-c" inputmode="numeric" placeholder="' + m.phone + '" autocomplete="off"></div>';
  if (!clean){
    h += '<label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;font-size:var(--fs-sm);cursor:pointer">' +
         '<input type="checkbox" id="mb-del-ack" style="width:16px;height:16px"> ' +
         '我知道餘額和紀錄會一起消失，還是要永久刪除</label>';
  }
  h += '<div id="mb-del-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:12px"></div>';

  h += '<div class="row" style="gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
       '<button class="btn" style="flex:1" onclick="mbDoDelete(\'' + phone + '\',0)">封存</button>' +
       '<button class="btn btn-del" style="flex:1" onclick="mbDoDelete(\'' + phone + '\',1)">永久刪除</button>' +
       '</div>';
  mbModal(h);
  setTimeout(function(){ var el = document.getElementById('mb-del-c'); if (el) el.focus() }, 60);
}

async function mbDoDelete(phone, hard){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var err   = document.getElementById('mb-del-err');
  var typed = (document.getElementById('mb-del-c') || {}).value || '';
  if (mbNorm(typed) !== phone){
    if (err) err.textContent = '電話號碼不符，請完整輸入 ' + phone + ' 再試一次。';
    return;
  }
  if (hard){
    var ack = document.getElementById('mb-del-ack');
    if (ack && !ack.checked){
      if (err) err.textContent = '請先勾選上面的確認，再永久刪除。';
      return;
    }
  }
  if (err) err.textContent = '處理中…';
  try {
    if (hard){
      await staffDb(mbf('/members/' + phone + '.json'), { method:'DELETE' });
      /* LINE 綁定一起清掉，不然客人端還會對應到這支電話 */
      try {
        var idx = await (await staffDb(mbf('/lineIndex.json'))).json() || {};
        for (var uid in idx){
          if (idx[uid] === phone) await staffDb(mbf('/lineIndex/' + uid + '.json'), { method:'DELETE' });
        }
      } catch(e){}
      mbList = mbList.filter(function(x){ return x.phone !== phone });
    } else {
      var rec = { at: mbNow(), by: (typeof ME !== 'undefined' && ME ? (ME.displayName || '') : '') };
      await staffDb(mbf('/members/' + phone + '/archived.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(rec) });
      m.archived = rec;
    }
  } catch(e){
    if (err) err.textContent = '操作失敗，請檢查網路連線。';
    return;
  }
  mbClose();
  mbOpenPhone = null;
  renderMember();
}

/* 用 ledger 重算 cache，修掉對不起來的餘額 */
async function mbFixCache(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var sum = mbSum(m.ledger);
  if (!confirm('要把餘額重算成明細的加總嗎？\n\n點數 ' + sum.points + '　堂數 ' + sum.sessions + '　紅利 ' + sum.bonus)) return;
  try {
    await staffDb(mbf('/members/' + phone + '/cache.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(sum) });
  } catch(e) { alert('重算失敗：' + e.message); return; }
  m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
  mbDetail(phone); mbDrawHits();
}

/* ── 新增會員 ──────────────────────────────────────────── */
function mbNewMember(){
  var h = '<h3 style="margin:0 0 2px">新增會員</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">電話是唯一識別，存進去客人打開 LINE 就查得到自己的餘額。</div>' +
    '<div class="fg"><label>手機 *</label><input id="mb-n-phone" inputmode="tel" placeholder="09xxxxxxxx"></div>' +
    '<div class="fg"><label>姓名 *</label><input id="mb-n-name" placeholder="客人的稱呼"></div>' +
    '<div class="fg"><label>備註</label><input id="mb-n-note" placeholder="選填，例：從 IG 來的"></div>' +
    mbStoreSelect('mb-n-store', mbStoreFilter === 'guotu' ? 'guotu' : 'flagship') +
    '<div class="row" style="margin-top:14px;gap:8px">' +
    '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
    '<button class="btn btn-gold" style="flex:2" id="mb-n-ok" onclick="mbSaveMember()">建立會員</button></div>';
  mbModal(h);
  setTimeout(function(){ var e = document.getElementById('mb-n-phone'); if (e) e.focus() }, 80);
}

async function mbSaveMember(){
  var phone = mbNorm(document.getElementById('mb-n-phone').value);
  var name = document.getElementById('mb-n-name').value.trim();
  var note = document.getElementById('mb-n-note').value.trim();
  var store = document.getElementById('mb-n-store').value;
  if (!phone || phone.length < 8) { alert('請填正確的手機號碼'); return; }
  if (!name) { alert('請填姓名'); return; }
  if (mbList.some(function(m){ return m.phone === phone })) {
    alert('這支電話已經有會員了：' + (mbList.find(function(m){ return m.phone === phone }).name || '未填姓名'));
    return;
  }
  var btn = document.getElementById('mb-n-ok');
  if (btn) { btn.disabled = true; btn.textContent = '建立中…'; }
  var rec = { phone: phone, name: name, note: note, store: store, createdAt: mbNow(),
              cache: { points: 0, sessions: 0, bonus: 0 } };
  try {
    await staffDb(mbf('/members/' + phone + '.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(rec) });
  } catch(e) { alert('建立失敗：' + e.message); if (btn) { btn.disabled = false; btn.textContent = '建立會員' } return; }
  mbList.push({ phone: phone, name: name, note: note, store: store, points: 0, sessions: 0, bonus: 0,
                ledger: {}, createdAt: rec.createdAt });
  mbClose();
  mbQuery = phone;
  renderMember();
  setTimeout(function(){ mbSell(phone) }, 150);
}

/* ── 賣方案／加點 ──────────────────────────────────────── */
function mbSell(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var plans = mbActivePlans();
  var h = '<h3 style="margin:0 0 2px">賣方案</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' + mbEsc(m.name || '（未填姓名）') + '　' + m.phone +
    '　目前 <strong style="color:var(--gold2)">' + m.points.toLocaleString() + '</strong> 點・' + m.sessions + ' 堂</div>';

  var lastSell = mbLastSell(m);
  if (lastSell) {
    var hrs = mbHoursSince(lastSell.at);
    if (hrs <= 36) {
      h += '<div class="info-box" style="border-color:var(--red);margin-bottom:14px;line-height:1.7">' +
        '⚠ <b>' + Math.round(hrs) + ' 小時前才發過點數</b>，' + mbFmtAt(lastSell.at) + '・' + mbEsc(lastSell.by || '') +
        '　（' + mbEsc(lastSell.planName || '') + '）<br>確定不是重複發放，再繼續。</div>';
    } else {
      h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:14px">上次發放：' +
        mbFmtAt(lastSell.at) + '・' + mbEsc(lastSell.by || '') + '</div>';
    }
  }

  if (!plans.length) {
    h += '<div class="info-box" style="border-color:var(--red)">還沒有建立任何方案。請先切到「方案設定」把方案建好，賣的時候才不用手打金額。</div>' +
         '<div class="row" style="margin-top:14px"><button class="btn" style="flex:1" onclick="mbClose()">關閉</button></div>';
    mbModal(h); return;
  }

  h += '<div class="fg"><label>方案 *</label><select id="mb-s-plan" onchange="mbSellBfFill();mbSellPreview(\'' + phone + '\')">' +
       '<option value="">請選擇</option>' +
       plans.map(function(p, i){
         var give = [];
         if (p.points) give.push(p.points.toLocaleString() + ' 點');
         if (p.bonusPoints) give.push('送 ' + p.bonusPoints.toLocaleString());
         if (p.sessions) give.push(p.sessions + ' 堂');
         return '<option value="' + i + '">' + mbEsc(p.name) + '　$' + (+p.price || 0).toLocaleString() +
                (give.length ? '　→ ' + give.join('、') : '') + '</option>';
       }).join('') + '</select></div>';
  /* 補登：客人以前就買過（多半是夯客時代），但會員資料庫裡沒有。今天不收錢，
     只是把他手上該有的點數／堂數／效期補進系統。不進當日營收、不發 LINE 通知，
     數字可以手改（舊方案可能已經用掉一部分）。 */
  h += '<label style="display:flex;align-items:flex-start;gap:8px;margin:0 0 12px;font-size:var(--fs-sm);cursor:pointer;' +
       'background:var(--bg3);padding:10px 12px;border-radius:8px">' +
       '<input type="checkbox" id="mb-s-bf" style="width:16px;height:16px;margin-top:3px" onchange="mbSellBfToggle(\'' + phone + '\')"> ' +
       '<span><b>補登舊方案（今天不收錢）</b><br><span class="muted" style="font-size:var(--fs-xs)">' +
       '客人以前就買過、系統裡漏登。不算營收，點數堂數可自己改成客人實際剩下的數字。</span></span></label>';
  h += '<div class="card" id="mb-s-bf-wrap" style="display:none;margin-bottom:12px">' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:8px">選了方案會自動帶入，請改成客人<b>現在實際剩下</b>的數字</div>' +
       '<div class="row" style="gap:8px;flex-wrap:wrap">' +
       '<div class="fg" style="flex:1;min-width:110px"><label>點數</label><input id="mb-s-bf-pts" type="number" step="1" value="0" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
       '<div class="fg" style="flex:1;min-width:110px"><label>堂數</label><input id="mb-s-bf-ses" type="number" step="0.5" value="0" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
       '<div class="fg" style="flex:1;min-width:110px"><label>表框折價金</label><input id="mb-s-bf-vou" type="number" step="1" value="0" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
       '</div>' +
       '<div class="fg" style="margin-bottom:0"><label>到期日（不填＝不設效期）</label><input id="mb-s-bf-exp" type="date" oninput="mbSellPreview(\'' + phone + '\')"></div>' +
       '</div>';
  h += '<div id="mb-s-dep"></div>';
  h += '<div id="mb-s-normal">';
  var rnDef = mbIsRenewal(m), rnWhy = mbRenewWhy(m);
  h += '<div class="fg"><label>會員身分（決定回饋點數）</label>' +
       '<select id="mb-s-renew" onchange="mbSellPreview(\'' + phone + '\')">' +
       '<option value="new"' + (rnDef ? '' : ' selected') + '>新客首購</option>' +
       '<option value="renew"' + (rnDef ? ' selected' : '') + '>續約會員</option>' +
       '</select>' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-top:5px;line-height:1.7">' +
       (rnDef
         ? '系統看到明細裡有「' + mbEsc(rnWhy || '方案') + '」的購買紀錄，先當續約。'
         : '系統在明細裡找不到任何方案購買紀錄，先當新客。') +
       '判斷錯了直接改，回饋點數會跟著重算。</div></div>';
  h += '<div class="fg" id="mb-s-timing-wrap" style="display:' + (rnDef ? 'none' : '') + '"><label>報名時機（決定新客回饋點數）</label>' +
       '<select id="mb-s-timing" onchange="mbSellPreview(\'' + phone + '\')">' +
       '<option value="month">本月內報名</option>' +
       '<option value="today">體驗當天報名</option>' +
       '</select></div>';
  h += '<label style="display:flex;align-items:center;gap:8px;margin:4px 0 10px;font-size:var(--fs-sm);cursor:pointer">' +
       '<input type="checkbox" id="mb-s-split" style="width:16px;height:16px" ' +
       'onchange="document.getElementById(\'mb-s-split-wrap\').style.display=this.checked?\'\':\'none\';mbSellPreview(\'' + phone + '\')"> ' +
       '與他人共用方案（點數依佔比分，最多 5 人；堂數／效期仍算這位買家）</label>';
  h += '<div class="card" id="mb-s-split-wrap" style="display:none;margin-bottom:12px">' +
       '<div id="mb-s-split-buyer" style="font-size:var(--fs-sm)"></div>' +
       '<div id="mb-s-split-rows">' + mbSplitRowHtml(phone, 50) + '</div>' +
       '<button type="button" class="btn" id="mb-s-split-add" style="margin-top:12px;width:100%" ' +
       'onclick="mbSplitAddRow(\'' + phone + '\')">＋ 再加一位共用對象</button>' +
       '</div>';
  h += '<div class="fg"><label>付款方式</label><select id="mb-s-pay">' +
       ['現金','LINE Pay','刷卡','匯款'].map(function(w){ return '<option>' + w + '</option>' }).join('') +
       '</select></div>';
  h += '</div>';
  h += '<div class="fg"><label>備註</label><input id="mb-s-note" placeholder="選填，例：生日優惠／補登：2024 年夯客買的"></div>';
  h += '<div class="card" id="mb-s-prev" style="margin-top:6px"><div class="muted" style="font-size:var(--fs-sm)">選了方案會顯示明細</div></div>';
  /* 綁了 LINE 才給勾。沒綁的直接說明原因，免得行政以為勾了就會發。
     預設勾起來——入完方案本來就該讓客人知道自己有什麼。 */
  h += '<div id="mb-s-notify-wrap">';
  h += m.lineUserId
    ? '<label style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:var(--fs-sm);cursor:pointer">' +
      '<input type="checkbox" id="mb-s-notify" checked style="width:16px;height:16px"> ' +
      '售出後傳 LINE 通知客人</label>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin-top:4px;line-height:1.7">' +
      '卡片會列出方案內容、拿到多少點數堂數、到期日，還有目前餘額。</div>'
    : '<div class="muted" style="font-size:var(--fs-xs);margin-top:12px;line-height:1.7">' +
      '這位會員還沒綁定 LINE，售出後不會收到通知。等他自己用線上預約一次就會自動綁定。</div>';
  h += '</div>';
  h += '<div class="row" style="margin-top:14px;gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
       '<button class="btn btn-gold" style="flex:2" id="mb-s-ok" onclick="mbSellSave(\'' + phone + '\')">確認售出</button></div>';
  mbModal(h);
  mbSplitEven();
  mbSellDeps = [];
  mbSellPreview(phone);
  mbSellDepLoad(phone);
  /* 會員檔案沒寫 LINE，不代表客人沒用 LINE 開過預約頁——新客開頁時還沒建檔，
     LINE 只記在別處。問伺服器找回來，找到就換成可勾的通知（2026-10-04）。 */
  if (!m.lineUserId) staffMemberLine(phone).then(function(uid){
    var w = document.getElementById('mb-s-notify-wrap');
    if (!uid || !w) return;
    m.lineUserId = uid;
    w.innerHTML = '<label style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:var(--fs-sm);cursor:pointer">' +
      '<input type="checkbox" id="mb-s-notify" checked style="width:16px;height:16px"> ' +
      '售出後傳 LINE 通知客人</label>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin-top:4px;line-height:1.7">' +
      '卡片會列出方案內容、拿到多少點數堂數、到期日，還有目前餘額。</div>';
  });
}

/* 補登模式開關：收錢相關的欄位（身分、報名時機、共用、付款方式、LINE 通知）全部藏起來，
   換成可以手改的點數／堂數／折價金／到期日。 */
function mbSellIsBf(){ var c = document.getElementById('mb-s-bf'); return !!(c && c.checked) }
function mbSellBfToggle(phone){
  var on = mbSellIsBf();
  ['mb-s-normal', 'mb-s-notify-wrap', 'mb-s-dep'].forEach(function(id){
    var el = document.getElementById(id); if (el) el.style.display = on ? 'none' : '';
  });
  var bw = document.getElementById('mb-s-bf-wrap'); if (bw) bw.style.display = on ? '' : 'none';
  var ok = document.getElementById('mb-s-ok'); if (ok) ok.textContent = on ? '確認補登' : '確認售出';
  mbSellBfFill();
  mbSellPreview(phone);
}
/* 依選的方案把預設值帶進補登欄位。效期從今天起算只是預設，舊方案通常要改成當初的到期日。 */
function mbSellBfFill(){
  if (!mbSellIsBf()) return;
  var i = (document.getElementById('mb-s-plan') || {}).value;
  var p = (i === '' || i == null) ? null : mbActivePlans()[+i];
  var set = function(id, v){ var el = document.getElementById(id); if (el) el.value = v };
  set('mb-s-bf-pts', p ? (+p.points || 0) + (+p.bonusPoints || 0) : 0);
  set('mb-s-bf-ses', p ? (+p.sessions || 0) : 0);
  set('mb-s-bf-vou', p ? (+p.voucher || 0) : 0);
  set('mb-s-bf-exp', p ? mbExpiry(p.months) : '');
}
function mbSellBfVals(){
  var n = function(id){ var v = +((document.getElementById(id) || {}).value); return isNaN(v) ? 0 : v };
  return { pts: n('mb-s-bf-pts'), ses: n('mb-s-bf-ses'), vou: n('mb-s-bf-vou'),
           exp: ((document.getElementById('mb-s-bf-exp') || {}).value || '').trim() };
}

/* ══ 已收訂金抵方案（2026-11-03）══════════════════════
   客人付了訂金來上課，上完當場買方案，訂金要從方案價扣掉，只收差額。

   錢的算法：訂金當初已經在收款那天進了現金流（deposits），所以這邊方案
   業績仍記全額，現金流只記這次實收（planSales 的 paid），兩天加起來剛好是
   方案價，不會重複。

   訂金標上 usedPlan 之後，核銷那筆課就不再扣它（bkDepState 回 "plan"），
   不然同一筆訂金會抵兩次。待排課的訂金另外把 bookingId 填成 plan_xxx，
   後台黃色清單和客人端 /liff/hold 都是看 bookingId 空白，不用改後端就會消失。 */
var mbSellDeps = [], mbSellDepTk = 0;
async function mbDepFind(phone){
  var r = await staffDb(mbSalf('/deposits.json'));
  if (!r.ok) throw new Error('HTTP ' + r.status);
  var all = await r.json() || {};
  var mine = Object.keys(all).map(function(k){
    return all[k] && typeof all[k] === 'object' ? Object.assign({}, all[k], { id: k }) : null;
  }).filter(function(o){
    return o && !o.voided && !o.usedPlan && +o.amount > 0 && mbNorm(o.phone) === phone;
  });
  var free = [], spent = [], now = Date.now();
  /* 預約資料庫不開放直接讀，跟伺服器拿一次整包來對。沒讀到就丟錯，不能當成「預約已不在」 */
  var bks = null;
  if (mine.some(function(o){ return o.bookingId })) {
    bks = await window.bkFetchAll();
    if (!bks) throw new Error('預約資料沒讀到');
  }
  mine.forEach(function(o){
    if (!o.bookingId) { free.push(o); return; }
    var b = bks[o.bookingId] || null;
    if (b && b.checkout) {
      /* 已經核銷扣抵過課程。只提醒最近的，老會員的陳年訂金不用每次都跳出來 */
      if (+b.checkout.depositAmt && now - new Date(b.checkout.at).getTime() < 3 * 864e5) spent.push(o);
      return;
    }
    if (b && b.deposit && b.deposit.usedPlan) return;
    o.bkExists = !!b;
    if (b) o.classDate = b.date || o.classDate;
    o.bkGone = !b ? '預約已不在' : (b.status === 'cancelled' ? '預約已取消' : (b.status === 'expired' ? '預約已過期' : ''));
    free.push(o);
  });
  var byDate = function(a, c){ return String(a.date || '').localeCompare(String(c.date || '')) };
  return { free: free.sort(byDate), spent: spent.sort(byDate) };
}
function mbDepLabel(o){
  var way = o.wayName || { cash:'現金', linepay:'LINE Pay', card:'刷卡', transfer:'匯款' }[o.way] || o.way || '';
  return '$' + (+o.amount).toLocaleString() + (way ? '・' + mbEsc(way) : '') +
    (o.date ? '・' + mbEsc(String(o.date).slice(5)) + ' 收' : '') +
    (o.classDate ? '・上課日 ' + mbEsc(String(o.classDate).slice(5)) : '・還沒排課') +
    (o.bkGone ? '・<span style="color:var(--red)">' + o.bkGone + '</span>' : '');
}
async function mbSellDepLoad(phone){
  var box = document.getElementById('mb-s-dep');
  if (!box) return;
  var tk = ++mbSellDepTk;
  var found;
  try { found = await mbDepFind(phone); }
  catch(e) {
    if (tk !== mbSellDepTk) return;
    box.innerHTML = '<div class="info-box" style="border-color:var(--red);margin-bottom:12px">查訂金失敗（' + mbEsc(e.message) +
      '）。這位客人如果有付訂金，請關掉重開這個視窗再賣，不要先收全額。</div>';
    return;
  }
  /* 查詢途中視窗可能已經換人開了 */
  if (tk !== mbSellDepTk) return;
  mbSellDeps = found.free;
  var h = '';
  if (found.free.length) {
    h += '<div class="card" style="margin-bottom:12px"><div style="font-size:var(--fs-sm);font-weight:700;margin-bottom:6px">這位客人有已收的訂金，要抵方案就打勾</div>';
    found.free.forEach(function(o, i){
      h += '<label style="display:flex;align-items:center;gap:8px;font-size:var(--fs-sm);cursor:pointer;padding:3px 0">' +
        '<input type="checkbox" class="mb-s-dep-cb" data-i="' + i + '" style="width:16px;height:16px;flex-shrink:0" onchange="mbSellPreview(\'' + phone + '\')"> ' +
        '<span>扣除訂金 ' + mbDepLabel(o) + '</span></label>';
    });
    h += '<div id="mb-s-dep-due" style="margin-top:6px"></div></div>';
  }
  if (found.spent.length) {
    h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:12px;line-height:1.7">訂金 ' +
      found.spent.map(function(o){ return '$' + (+o.amount).toLocaleString() }).join('、') +
      ' 已經在核銷時扣抵課程了。要改抵方案，請先把那筆核銷按「作廢」，再回來賣方案。</div>';
  }
  box.innerHTML = h;
  mbSellPreview(phone);
}
function mbSellDepSel(){
  if (mbSellIsBf()) return [];
  var out = [];
  document.querySelectorAll('.mb-s-dep-cb').forEach(function(c){
    if (c.checked && mbSellDeps[+c.dataset.i]) out.push(mbSellDeps[+c.dataset.i]);
  });
  return out;
}
function mbSellDepSum(list){
  return list.reduce(function(s, o){ return s + (+o.amount || 0) }, 0);
}
/* 把訂金標成已抵方案。方案那邊已經入帳了，所以這裡任何一筆失敗都要讓行政知道，
   沒標到的話那筆訂金之後核銷時還會再扣一次。 */
async function mbDepMarkUsed(list, info){
  var fails = [];
  await Promise.all(list.map(async function(o){
    try {
      var body = { usedPlan: info };
      if (!o.bookingId) body.bookingId = 'plan_' + info.saleKey;
      var r1 = await staffDb(mbSalf('/deposits/' + o.id + '.json'), { method:'PATCH',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
      if (!r1.ok) throw new Error('HTTP ' + r1.status);
      /* 預約被刪掉的不能寫：PATCH 會憑空生出一筆沒有日期的預約 */
      if (o.bookingId && o.bkExists) {
        var r2 = await staffDb(mbf('/bookings/' + o.bookingId + '/deposit.json'), { method:'PATCH',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify({ usedPlan: info }) });
        if (!r2.ok) throw new Error('HTTP ' + r2.status);
      }
    } catch(e) { fails.push('$' + (+o.amount).toLocaleString() + '（' + e.message + '）') }
  }));
  return fails;
}

function mbSellPreview(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (m && mbSellIsBf()) {
    var bv = mbSellBfVals();
    var bi = document.getElementById('mb-s-plan').value;
    var bp = bi === '' ? null : mbActivePlans()[+bi];
    var bh = '<div style="font-size:var(--fs-md);line-height:2">' +
      '<span style="background:var(--bg3);color:var(--text2);padding:2px 10px;border-radius:99px;font-size:var(--fs-xs);font-weight:700">補登・不收錢</span>' +
      '<br>方案 ' + mbEsc(bp ? bp.name : '（沒選，記成「舊方案補登」）');
    if (bv.pts) bh += '<br>點數 +' + bv.pts.toLocaleString();
    if (bv.ses) bh += '<br>堂數 +' + bv.ses;
    if (bv.vou) bh += '<br>表框折價金 +$' + bv.vou.toLocaleString();
    bh += '<br><span class="muted">' + (bv.exp ? '效期至 ' + bv.exp : '不設效期') + '</span>';
    bh += '<hr style="border:0;border-top:1px solid var(--border);margin:8px 0">' +
      '補登後：<strong style="color:var(--gold2)">' + (m.points + bv.pts).toLocaleString() + '</strong> 點' +
      '　<strong>' + (m.sessions + bv.ses) + '</strong> 堂</div>';
    document.getElementById('mb-s-prev').innerHTML = bh;
    return;
  }
  /* 報名時機選單的顯示/隱藏不能等到選了方案才更新——行政常常是先切「新客/續約」
     身分，方案還沒選，如果把這段放在下面「沒選方案」的 early return 之後，
     切身分當下選單不會跟著出現/消失，要選了方案才生效，會被誤以為沒做這個功能。 */
  var timingWrap = document.getElementById('mb-s-timing-wrap');
  if (timingWrap && m) timingWrap.style.display = mbSellRenew(m) ? 'none' : '';
  var buyerLine = document.getElementById('mb-s-split-buyer');
  if (buyerLine && m) {
    var bp0 = mbSellSplitInfo().buyerPct;
    buyerLine.innerHTML = '這位買家（' + mbEsc(m.name || phone) + '）佔比 <b style="color:' + (bp0 < 0 ? 'var(--red)' : 'var(--gold2)') + '">' +
      bp0 + '%</b>' + (bp0 < 0 ? '　<span style="color:var(--red)">共用對象加起來超過 100% 了</span>' : '') +
      '<span class="muted" style="font-size:var(--fs-xs)">（100% 扣掉下面每位共用對象）</span>';
  }
  var i = document.getElementById('mb-s-plan').value;
  var box = document.getElementById('mb-s-prev');
  var depList = mbSellDepSel(), depSum = mbSellDepSum(depList);
  var dueBox = document.getElementById('mb-s-dep-due');
  if (dueBox) dueBox.innerHTML = !depSum ? '' : (i === ''
    ? '<div class="muted" style="font-size:var(--fs-sm)">選了方案會算出這次要收多少</div>'
    : '<div style="font-size:var(--fs-md)">這次要收 <strong style="color:var(--gold2);font-size:var(--fs-lg)">$' +
      Math.max(0, (+mbActivePlans()[+i].price || 0) - depSum).toLocaleString() + '</strong></div>');
  if (i === '' || !m) { box.innerHTML = '<div class="muted" style="font-size:var(--fs-sm)">選了方案會顯示明細</div>'; return; }
  var p = mbActivePlans()[+i];
  var renew = mbSellRenew(m);
  var timing = mbSellTiming();
  var giftPts = renew ? (+p.renewBonus || 0) : (timing === 'today' ? (+p.newBonusToday || 0) : (+p.newBonus || 0));
  var addPts = (+p.points || 0) + (+p.bonusPoints || 0) + giftPts;
  var addSes = +p.sessions || 0, addVou = +p.voucher || 0;
  var exp = mbExpiry(p.months);

  var split = mbSellSplitInfo();
  split.peers.forEach(function(x){
    var hit = x.row.querySelector('.mb-sp-hit');
    if (hit) hit.innerHTML = !x.phone ? '' :
      (x.existing ? '找到會員：' + mbEsc(x.existing.name || x.phone)
                  : '查無此人，存檔時會用「' + mbEsc(x.name || '（還沒填姓名）') + '」現場新建會員');
  });
  var primaryPts = addPts, alloc = null;
  if (split.on) {
    alloc = mbSplitPts(addPts, split);
    primaryPts = alloc.buyer;
  }

  var h = '<div style="font-size:var(--fs-md);line-height:2">';
  h += '<span style="background:' + (renew ? 'var(--bg3)' : 'var(--gold)') + ';color:' + (renew ? 'var(--text2)' : '#000') +
       ';padding:2px 10px;border-radius:99px;font-size:var(--fs-xs);font-weight:700">' + (renew ? '續約會員' : '新客首購') + '</span>';
  h += '<br>售價 <strong>$' + (+p.price || 0).toLocaleString() + '</strong>';
  if (depSum) {
    h += '<br>訂金抵扣 −$' + depSum.toLocaleString();
    h += '<br>這次要收 <strong style="color:var(--gold2)">$' + Math.max(0, (+p.price || 0) - depSum).toLocaleString() + '</strong>';
    if (depSum > (+p.price || 0)) h += '<br><span style="color:var(--red)">訂金比方案價還多，請確認有沒有勾錯</span>';
  }
  if (+p.points) h += '<br>基本點數 +' + (+p.points).toLocaleString();
  if (+p.bonusPoints) h += '<br>創作回饋 +' + (+p.bonusPoints).toLocaleString();
  if (giftPts) h += '<br>' + (renew ? '續約回饋' : ('首次入會回饋（' + (timing === 'today' ? '體驗當天' : '本月內') + '）')) + ' <span style="color:var(--gold2)">+' + giftPts.toLocaleString() + '</span>';
  if (addSes) h += '<br>堂數 +' + addSes + '（歸這位買家）';
  if (addVou) h += '<br>表框折價金 +$' + addVou.toLocaleString() + '（歸這位買家）';
  if (p.gift) h += '<br><span class="muted">好禮：' + mbEsc(p.gift) + '（現場給，系統不計點）</span>';
  if (exp) h += '<br><span class="muted">會員效期至 ' + exp + '（' + p.months + ' 個月）</span>';
  h += '<hr style="border:0;border-top:1px solid var(--border);margin:8px 0">';
  if (split.on) {
    h += '共用點數 ' + addPts.toLocaleString() + '（' + (split.peers.length + 1) + ' 人）<br>　這位買家 <strong style="color:var(--gold2)">' + primaryPts.toLocaleString() +
         '</strong>（' + split.buyerPct + '%）';
    split.peers.forEach(function(x, j){
      h += '<br>　' + mbEsc(x.name || ('共用對象 ' + (j + 1))) + ' <strong style="color:var(--gold2)">' + alloc.peers[j].toLocaleString() + '</strong>（' + x.pct + '%）';
    });
    h += '<br>';
  }
  h += '售出後：<strong style="color:var(--gold2)">' + (m.points + primaryPts).toLocaleString() + '</strong> 點';
  if (addSes || m.sessions) h += '　<strong>' + (m.sessions + addSes) + '</strong> 堂';
  h += '</div>';
  box.innerHTML = h;
}

async function mbSellSave(phone){
  if (mbSellIsBf()) return mbSellBfSave(phone);
  var m = mbList.find(function(x){ return x.phone === phone });
  var i = document.getElementById('mb-s-plan').value;
  if (i === '' || !m) { alert('請先選擇方案'); return; }
  var p = mbActivePlans()[+i];
  var pay = document.getElementById('mb-s-pay').value;
  var note = document.getElementById('mb-s-note').value.trim();
  var renew = mbSellRenew(m);
  var rnAuto = mbIsRenewal(m);
  var timing = renew ? '' : mbSellTiming();
  var giftPts = renew ? (+p.renewBonus || 0) : (timing === 'today' ? (+p.newBonusToday || 0) : (+p.newBonus || 0));
  var addSes = +p.sessions || 0, addVou = +p.voucher || 0;
  var exp = mbExpiry(p.months);
  var pointsTotal = (+p.points || 0) + (+p.bonusPoints || 0) + giftPts;

  var split = mbSellSplitInfo();
  if (split.on) {
    if (!split.peers.length) { alert('請至少填一位共用對象'); return; }
    var seen = {};
    for (var q = 0; q < split.peers.length; q++) {
      var sp = split.peers[q], tag = '共用對象 ' + (q + 1);
      if (!sp.phone || sp.phone.length < 8) { alert('請填' + tag + '正確的手機號碼'); return; }
      if (sp.phone === phone) { alert(tag + '跟買家是同一個人'); return; }
      if (seen[sp.phone]) { alert(tag + '的手機跟前面重複了'); return; }
      seen[sp.phone] = 1;
      if (!sp.existing && !sp.name) { alert(tag + '的電話系統裡沒有，請填姓名，存檔時會現場新建會員'); return; }
    }
    if (split.buyerPct < 0) { alert('共用對象的佔比加起來超過 100%，請調整'); return; }
    if (!pointsTotal) { alert('這個方案沒有點數可以共用，請取消勾選「與他人共用方案」或改選別的方案'); return; }
  }
  var primaryPts = pointsTotal, alloc = null;
  if (split.on) {
    alloc = mbSplitPts(pointsTotal, split);
    primaryPts = alloc.buyer;
  }

  var depList = mbSellDepSel(), depSum = mbSellDepSum(depList);
  var depPaid = (+p.price || 0) - depSum;
  if (depPaid < 0) { alert('勾選的訂金比方案價還多，請確認有沒有勾錯'); return; }
  if (depList.length) {
    /* 視窗開著的這段時間，訂金可能已經被別台電腦用掉，存檔前再查一次 */
    var depNow;
    try { depNow = await mbDepFind(phone); }
    catch(e) { alert('確認訂金失敗：' + e.message + '\n還沒有入帳，請再按一次。'); return; }
    var stillFree = depNow.free.map(function(o){ return o.id });
    if (depList.some(function(o){ return stillFree.indexOf(o.id) < 0 })) {
      alert('勾選的訂金剛剛已經被用掉或改過了，請重新確認。');
      mbSellDepLoad(phone);
      return;
    }
  }

  if (!confirm('確認售出？\n\n' + p.name + '　$' + (+p.price || 0).toLocaleString() + '（' + pay + '）\n' +
      (depSum ? '訂金抵扣 −$' + depSum.toLocaleString() + '\n這次要收 $' + depPaid.toLocaleString() + '\n' : '') +
      (renew ? '身分：續約會員' : '身分：新客首購（' + (timing === 'today' ? '體驗當天' : '本月內') + '）') +
      (renew !== rnAuto ? '（人工改的，系統原本判斷是' + (rnAuto ? '續約' : '新客') + '）' : '') + '\n' +
      (split.on
        ? '共用點數 ' + pointsTotal.toLocaleString() + '（' + (split.peers.length + 1) + ' 人）\n　這位買家 +' + primaryPts.toLocaleString() +
          '（' + split.buyerPct + '%）\n' +
          split.peers.map(function(x, j){ return '　' + x.name + ' +' + alloc.peers[j].toLocaleString() + '（' + x.pct + '%）\n' }).join('')
        : ((+p.points ? '基本點數 +' + (+p.points).toLocaleString() + '\n' : '') +
           (+p.bonusPoints ? '創作回饋 +' + (+p.bonusPoints).toLocaleString() + '\n' : '') +
           (giftPts ? (renew ? '續約回饋 +' : '首次入會回饋 +') + giftPts.toLocaleString() + '\n' : ''))) +
      (addSes ? '堂數 +' + addSes + '\n' : '') +
      (addVou ? '表框折價金 +$' + addVou.toLocaleString() + '\n' : '') +
      (exp ? '效期至 ' + exp + '\n' : '') +
      (p.gift ? '好禮：' + p.gift + '（記得現場給）\n' : ''))) return;

  var btn = document.getElementById('mb-s-ok');
  if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }

  var now = mbNow();
  var stamp = now.replace(/[-:.TZ]/g, '').slice(0, 14);
  var by = (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER : 'admin';
  var reason = p.name + '（' + pay + '）' +
    (depSum ? '・訂金抵 $' + depSum.toLocaleString() + '，實收 $' + depPaid.toLocaleString() : '') +
    (note ? '・' + note : '');
  var base = { at: now, by: by, planName: p.name, pay: pay, renew: renew };
  if (depSum) { base.depositUsed = depSum; base.paid = depPaid; }
  /* 身分是人工改的就記一筆，之後對帳看得出來為什麼回饋是這個數 */
  if (renew !== rnAuto) base.renewManual = true;
  if (!renew) base.timing = timing;
  if (exp) base.expiry = exp;
  var writes = [];
  var mk = function(suffix, delta, type, why, extra){
    writes.push({ key: 'sell_' + stamp + '_' + suffix,
      body: Object.assign({}, base, { delta: delta, type: type, reason: why }, extra || {}) });
  };

  /* 共用方案：點數不拆成基本/創作/回饋三筆，合併成一筆，因為分給對方的
     金額本來就是這三塊加總後再對分，拆開來看單筆反而看不出實際比例。
     splitTotal／splitPeer 記下來，之後改其中一邊，mbSaveLedger 才知道
     要去哪裡找另一半、要補回多少。 */
  /* 多人共用：每個人身上這一筆都用同一個 key，splitPeers 記「其他所有人」，
     splitPeer 留第一位，讓舊的兩人邏輯與舊資料照樣看得懂。 */
  var splitKey = null, peerBodies = [];
  if (split.on && pointsTotal) {
    splitKey = 'sell_' + stamp + '_split';
    var everyone = [{ phone: phone, name: m.name || phone }].concat(
      split.peers.map(function(x){ return { phone: x.phone, name: x.name } }));
    var others = function(ph){ return everyone.filter(function(x){ return x.phone !== ph }) };
    var nPeople = everyone.length;
    var tail = function(ph){
      return ' 共用方案點數（' + (nPeople > 2 ? nPeople + ' 人共用，' : '') + '共用總額 ' + pointsTotal.toLocaleString() + '）';
    };
    writes.push({ key: splitKey, body: Object.assign({}, base, {
      delta: primaryPts, type: 'points',
      reason: reason + '・與' + mbSplitNames(others(phone)) + tail(phone),
      price: +p.price || 0, splitTotal: pointsTotal,
      splitPeer: others(phone)[0], splitPeers: others(phone)
    }) });
    split.peers.forEach(function(x, j){
      peerBodies.push(Object.assign({}, base, {
        delta: alloc.peers[j], type: 'points',
        reason: p.name + '・與' + mbSplitNames(others(x.phone)) + tail(x.phone),
        splitTotal: pointsTotal,
        splitPeer: { phone: phone, name: m.name || phone }, splitPeers: others(x.phone)
      }));
    });
  } else {
    if (+p.points)      mk('p',  +p.points,      'points',   reason, { price: +p.price || 0 });
    if (+p.bonusPoints) mk('pb', +p.bonusPoints, 'points',   p.name + '・創作回饋');
    if (giftPts)        mk('pg', giftPts,        'points',   p.name + (renew ? '・續約回饋' : ('・首次入會回饋（' + (timing === 'today' ? '體驗當天' : '本月內') + '）')));
  }
  if (addSes)         mk('s',  addSes,         'sessions', reason, { price: +p.price || 0 });
  if (addVou)         mk('v',  addVou,         'voucher',  p.name + '・表框折價金');

  if (!writes.length) { alert('這個方案沒有設定點數或堂數，請先到方案設定補上'); if (btn) { btn.disabled = false; btn.textContent = '確認售出' } return; }

  try {
    for (var w = 0; w < writes.length; w++) {
      await staffDb(mbf('/members/' + phone + '/ledger/' + writes[w].key + '.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(writes[w].body) });
      m.ledger[writes[w].key] = writes[w].body;
    }
    var sum = mbSum(m.ledger);
    await staffDb(mbf('/members/' + phone + '/cache.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(sum) });
    m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
  } catch(e) {
    alert('寫入失敗：' + e.message + '\n請重新確認會員餘額是否正確');
    if (btn) { btn.disabled = false; btn.textContent = '確認售出' }
    return;
  }

  /* 共用對象那一半：跟主買家是分開的兩次寫入，這裡失敗不會回滾主買家已經
     入好的帳（沒辦法回滾，錢已經收了），所以失敗訊息要講清楚差多少點、
     叫行政去對方帳上手動用「調整餘額」補上，不是叫他重賣一次。 */
  if (split.on && peerBodies.length) {
    var peerFail = [];
    for (var pj = 0; pj < split.peers.length; pj++) {
      var sp2 = split.peers[pj], peerBody = peerBodies[pj];
      try {
        var peerMember = sp2.existing;
        if (!peerMember) {
          var newRec = { phone: sp2.phone, name: sp2.name, note: '', createdAt: now,
                          cache: { points: 0, sessions: 0, bonus: 0 } };
          await staffDb(mbf('/members/' + sp2.phone + '.json'), { method:'PUT',
            headers:{'Content-Type':'application/json'}, body: JSON.stringify(newRec) });
          peerMember = { phone: sp2.phone, name: sp2.name, points: 0, sessions: 0, bonus: 0,
                         ledger: {}, createdAt: now };
          mbList.push(peerMember);
        }
        await staffDb(mbf('/members/' + sp2.phone + '/ledger/' + splitKey + '.json'), { method:'PUT',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify(peerBody) });
        peerMember.ledger = peerMember.ledger || {};
        peerMember.ledger[splitKey] = peerBody;
        var peerSum = mbSum(peerMember.ledger);
        await staffDb(mbf('/members/' + sp2.phone + '/cache.json'), { method:'PUT',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify(peerSum) });
        peerMember.points = peerSum.points; peerMember.sessions = peerSum.sessions; peerMember.bonus = peerSum.bonus;
      } catch(e) {
        peerFail.push('「' + sp2.name + '」+' + alloc.peers[pj].toLocaleString() + ' 點（' + e.message + '）');
      }
    }
    if (peerFail.length) {
      alert('這位買家的點數已經入好了，但下面共用對象寫入失敗：\n' + peerFail.join('\n') +
            '\n請到對方的會員頁用「調整餘額」手動補上。');
    }
  }

  var depFails = [];
  if (depList.length) {
    depFails = await mbDepMarkUsed(depList, { plan: p.name, saleKey: stamp, amount: depSum, at: now, by: by, phone: phone });
    if (window.bkDepositMoved) try { window.bkDepositMoved(depList, { plan: p.name, saleKey: stamp, at: now, by: by }) } catch(e) {}
  }

  /* 黃金扭蛋金幣：方案金額一模一樣落在「扭蛋活動→黃金扭蛋」某一級，就送那一級的金幣。
     發幣失敗不擋流程（方案已經入好了），跳提醒請行政去手動補發 */
  /* 2026-11-26 合購（共用方案）：買家＋每位共用的人各一枚「一級」金幣 */
  var goldN = 0, goldTier = '', goldErr = '', goldOpen = false, goldPeerN = 0;
  var goldPeers = (split.on && peerBodies.length) ? split.peers.map(function(x){ return x.phone }) : [];
  try {
    var gr = await staffApi('/staff/gacha/gold/plan-sold', { phone: phone, price: +p.price || 0, planName: p.name, saleKey: 'sell' + stamp, peers: goldPeers });
    if (gr && gr.peerIssued) Object.keys(gr.peerIssued).forEach(function(k){ goldPeerN += (+gr.peerIssued[k] || 0) });
    if (gr && (gr.issued || goldPeerN)) { goldN = gr.issued || 0; goldTier = gr.tierNm || ''; goldOpen = !!gr.enabled }
  } catch(e) { goldErr = e.message || '連線失敗' }

  /* 方案收入記進當天業績，月報看得到 */
  mbLogSale(p, pay, m, depSum);

  /* 推播。餘額用剛剛算出來的 sum，跟寫進明細的是同一批數字，
     不會出現「卡片說 31,260、系統裡是別的數」這種事。
     推播失敗不擋流程——方案已經入好了，通知沒發成再補發就好。 */
  var wantNotify = document.getElementById('mb-s-notify');
  var notified = null;
  if (m.lineUserId && wantNotify && wantNotify.checked){
    try {
      var r = await fetch(MB_NOTIFY + '/notify/plan', { method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          line: { userId: m.lineUserId },
          name: m.name || '',
          renew: renew,
          plan: { name: p.name, price: +p.price || 0, pay: pay,
                  months: +p.months || 0, expiry: exp || '', gift: p.gift || '' },
          add: split.on
            ? { points: primaryPts, bonusPoints: 0, giftPoints: 0, sessions: addSes, voucher: addVou, goldCoins: goldOpen ? goldN : 0 }
            : { points: +p.points || 0, bonusPoints: +p.bonusPoints || 0,
                giftPoints: giftPts, sessions: addSes, voucher: addVou, goldCoins: goldOpen ? goldN : 0 },
          balance: { points: sum.points, sessions: sum.sessions,
                     bonus: sum.bonus, voucher: sum.voucher }
        }) });
      var jr = await r.json().catch(function(){ return null });
      notified = (jr && jr.ok) ? true : false;
    } catch(e){ notified = false }
  }

  mbClose();
  renderMember();
  alert('已售出：' + p.name + '\n' +
        (depSum ? '訂金抵扣 −$' + depSum.toLocaleString() + '，這次要收 $' + depPaid.toLocaleString() + '\n' : '') +
        (depFails.length ? '⚠ 這些訂金沒標成「已抵方案」：' + depFails.join('、') + '\n之後核銷這筆課時訂金還會再扣一次，請截圖告知。\n' : '') +
        (m.name || m.phone) + ' 目前 ' + m.points.toLocaleString() + ' 點・' + m.sessions + ' 堂' +
        (split.on && peerBodies.length ? split.peers.map(function(x, j){ return '\n' + x.name + '（' + x.phone + '）另外分到 ' + alloc.peers[j].toLocaleString() + ' 點' }).join('') : '') +
        ((goldN || goldPeerN) ? '\n\n🪙 已送黃金扭蛋金幣 ' + (goldPeerN ? '買家＋共用的人各 1 枚，共 ' + (goldN + goldPeerN) : goldN) + ' 枚（' + goldTier + '）' + (goldOpen ? '' : '\n（黃金扭蛋還沒「開放」，客人暫時看不到金幣，LINE 卡片也沒寫金幣）') : '') +
        (goldErr ? '\n\n⚠ 黃金扭蛋金幣沒發成功（' + goldErr + '）。方案已經入好了，請到「扭蛋活動→黃金扭蛋→手動補發金幣」補發。' : '') +
        (notified === true  ? '\n\nLINE 通知已送出。' : '') +
        (notified === false ? '\n\n⚠ LINE 通知沒送出去，方案已經入好了。要補通知請再賣一次是不行的，請直接用 LINE 手動告知客人。' : ''));
}

/* 補登舊方案：寫進會員明細，但不寫 planSales（不算營收、不進現金流），也不發 LINE。
   ledger 仍帶 planName 與 price（方案原價），這樣：
   ・會員判斷、續約判斷都認得他買過方案
   ・銷課時算每堂單價（bkSessionUnit）還是有依據
   ・backfill:true 讓經營數字的「本月方案收入」跳過這筆，不會灌水 */
async function mbSellBfSave(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var i = document.getElementById('mb-s-plan').value;
  var p = i === '' ? null : mbActivePlans()[+i];
  var v = mbSellBfVals();
  var note = document.getElementById('mb-s-note').value.trim();
  if (!v.pts && !v.ses && !v.vou) { alert('點數、堂數、折價金至少要填一個'); return; }
  if (v.pts < 0 || v.ses < 0 || v.vou < 0) { alert('補登不能填負數。要扣餘額請用會員頁的「調整餘額」'); return; }
  var planName = p ? p.name : '舊方案補登';
  if (!confirm('確認補登？（今天不收錢，不算營收）\n\n' + (m.name || phone) + '\n方案：' + planName + '\n' +
      (v.pts ? '點數 +' + v.pts.toLocaleString() + '\n' : '') +
      (v.ses ? '堂數 +' + v.ses + '\n' : '') +
      (v.vou ? '表框折價金 +$' + v.vou.toLocaleString() + '\n' : '') +
      (v.exp ? '效期至 ' + v.exp : '不設效期') + (note ? '\n備註：' + note : ''))) return;

  var btn = document.getElementById('mb-s-ok');
  if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  var now = mbNow();
  var stamp = now.replace(/[-:.TZ]/g, '').slice(0, 14);
  var reason = planName + '（補登舊方案，未收款）' + (note ? '・' + note : '');
  var base = { at: now, by: mbWho(), planName: planName, pay: '補登', backfill: true, src: 'backfill',
               reason: reason };
  if (p && +p.price) base.price = +p.price;
  if (v.exp) base.expiry = v.exp;
  var writes = [];
  if (v.pts) writes.push({ key: 'sell_' + stamp + '_bfp', body: Object.assign({}, base, { delta: v.pts, type: 'points' }) });
  if (v.ses) writes.push({ key: 'sell_' + stamp + '_bfs', body: Object.assign({}, base, { delta: v.ses, type: 'sessions' }) });
  if (v.vou) writes.push({ key: 'sell_' + stamp + '_bfv', body: Object.assign({}, base, { delta: v.vou, type: 'voucher' }) });
  try {
    for (var w = 0; w < writes.length; w++) {
      await staffDb(mbf('/members/' + phone + '/ledger/' + writes[w].key + '.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(writes[w].body) });
      m.ledger[writes[w].key] = writes[w].body;
    }
    var sum = mbSum(m.ledger);
    await staffDb(mbf('/members/' + phone + '/cache.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(sum) });
    m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
  } catch(e) {
    alert('寫入失敗：' + e.message + '\n請重新確認會員餘額是否正確');
    if (btn) { btn.disabled = false; btn.textContent = '確認補登' }
    return;
  }
  mbClose();
  renderMember();
  alert('已補登：' + planName + '\n' + (m.name || m.phone) + ' 目前 ' + m.points.toLocaleString() + ' 點・' + m.sessions + ' 堂');
}

/* 把方案收入寫進 salesData，月報與當日營收讀得到 */
function mbLogSale(p, pay, m, depSum){
  try {
    if (!S.planSales) S.planSales = {};
    var d = mbToday();
    if (!S.planSales[d]) S.planSales[d] = [];
    S.planSales[d].push({ at: mbNow(), phone: m.phone, name: m.name,
      plan: p.name, price: +p.price || 0, pay: pay,
      points: (+p.points || 0) + (+p.bonusPoints || 0), sessions: +p.sessions || 0,
      voucher: +p.voucher || 0, months: +p.months || 0 });
    /* 有抵訂金才多記：price 是業績（全額），paid 是這次真的收到的（現金流讀這個） */
    if (depSum) {
      var last = S.planSales[d][S.planSales[d].length - 1];
      last.depositUsed = depSum;
      last.paid = (+p.price || 0) - depSum;
    }
    save();
  } catch(e) {}
}

/* ── 方案設定 ──────────────────────────────────────────── */
/* 方案表上的六個方案，按一次全部建好 */
var MB_PRESET = [
  { name:'入門創作家',   price:11000, points:11000, bonusPoints:700,  sessions:0,  months:12, newBonus:150,  renewBonus:300,  voucher:0,    gift:'', active:true },
  { name:'創意實踐家',   price:15000, points:15000, bonusPoints:1600, sessions:0,  months:15, newBonus:400,  renewBonus:800,  voucher:0,    gift:'', active:true },
  { name:'藝術探索家',   price:18000, points:18000, bonusPoints:4000, sessions:0,  months:18, newBonus:800,  renewBonus:1600, voucher:0,    gift:'', active:true },
  { name:'藝術生活家',   price:22000, points:22000, bonusPoints:5000, sessions:0,  months:20, newBonus:1200, renewBonus:2400, voucher:0,    gift:'', active:true },
  { name:'純繪畫 30 堂', price:30000, points:1000,  bonusPoints:0,    sessions:30, months:12, newBonus:0,    renewBonus:0,    voucher:1000, gift:'', active:true },
  { name:'純繪畫 70 堂', price:60000, points:3000,  bonusPoints:0,    sessions:70, months:24, newBonus:0,    renewBonus:0,    voucher:3000, gift:'專屬咖啡／茶包禮品兩組', active:true }
];

function mbImportPreset(){
  var plans = mbPlans();
  var exist = {};
  plans.forEach(function(p){ exist[p.name] = true });
  var add = MB_PRESET.filter(function(p){ return !exist[p.name] });
  if (!add.length) { alert('這六個方案都已經建好了，沒有需要新增的。'); return; }
  if (!confirm('要建立以下 ' + add.length + ' 個方案嗎？\n\n' +
      add.map(function(p){ return '・' + p.name + '　$' + p.price.toLocaleString() }).join('\n') +
      '\n\n建好後可以自己編輯，價格或回饋有調整就直接改。')) return;
  add.forEach(function(p){ var rec = JSON.parse(JSON.stringify(p)); rec.createdAt = mbNow(); mbEnsurePlanId(rec); plans.push(rec) });
  save();
  renderMember();
  alert('已建立 ' + add.length + ' 個方案。請對照你的方案表確認一次數字，有出入直接按「編輯」修改。');
}

function mbPlansHtml(){
  var plans = mbPlans();
  var h = '';
  h += '<div class="card" style="margin-bottom:14px">' +
       '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">' +
       '<div class="muted" style="font-size:var(--fs-sm)">建好方案，賣的時候用選的，行政不用手打金額。要下架的方案改「停用」就好，賣出紀錄不受影響；如果是打錯、重複建立的方案才用「刪除」清掉。</div>' +
       '<div style="display:flex;gap:8px">' +
       (plans.length ? '' : '<button class="btn" onclick="mbImportPreset()">📋 匯入現有方案</button>') +
       '<button class="btn btn-gold" onclick="mbPlanEdit(-1)">＋ 新增方案</button></div></div>' +
       (plans.length ? '<div style="margin-top:10px"><button class="btn btn-outline btn-sm" onclick="mbImportPreset()">📋 補上缺少的預設方案</button></div>' : '') +
       '</div>';
  h += '<table><thead><tr><th>方案名稱</th><th style="width:80px">售價</th><th style="width:80px">點數</th>' +
       '<th style="width:80px">創作回饋</th><th style="width:60px">堂數</th><th style="width:60px">效期</th>' +
       '<th style="width:140px">新客當天／本月／續約</th><th style="width:90px">建立時間</th><th style="width:70px">狀態</th><th style="width:160px"></th></tr></thead><tbody>';
  /* 啟用中排前面、已停用沉到最後，同一組內維持原本的建立順序（穩定排序，
     用原始 index 當 tie-break，避免部分瀏覽器 sort 不穩定）；按鈕的 onclick
     一律用 row.i（S.plans 裡的原始陣列索引，不是這裡濾掉刪除項目之後的順序），
     不然會點錯方案。刪除是軟刪除（p.deleted=true，理由見 mbEnsurePlanId 上面的
     註解），這裡直接濾掉不顯示，陣列本身不動，索引才會一直穩定。 */
  var rows = plans.map(function(p, i){ return { p: p, i: i } }).filter(function(row){ return !row.p.deleted });
  if (!rows.length) h += '<tr><td colspan="10"><div class="empty" style="padding:20px">還沒有方案，按右上角新增</div></td></tr>';
  rows.sort(function(a, b){
    var offA = a.p.active === false ? 1 : 0, offB = b.p.active === false ? 1 : 0;
    if (offA !== offB) return offA - offB;
    return a.i - b.i;
  });
  rows.forEach(function(row){
    var p = row.p, i = row.i;
    var off = p.active === false;
    var created = p.createdAt ? String(p.createdAt).slice(0, 10) : '—';
    h += '<tr' + (off ? ' style="opacity:.45"' : '') + '>' +
      '<td>' + mbEsc(p.name) + '</td>' +
      '<td style="text-align:right">$' + (+p.price || 0).toLocaleString() + '</td>' +
      '<td style="text-align:right">' + (p.points ? (+p.points).toLocaleString() : '—') + '</td>' +
      '<td style="text-align:right;color:var(--gold2)">' + (p.bonusPoints ? '+' + (+p.bonusPoints).toLocaleString() : '—') + '</td>' +
      '<td style="text-align:right">' + (p.sessions || '—') + (p.voucher ? '<br><span class="muted" style="font-size:var(--fs-xs)">折價$' + (+p.voucher).toLocaleString() + '</span>' : '') + '</td>' +
      '<td style="text-align:right">' + (p.months ? p.months + '月' : '—') + '</td>' +
      '<td style="text-align:right;font-size:var(--fs-sm)">' + ((p.newBonusToday || p.newBonus || p.renewBonus) ? (+p.newBonusToday||0).toLocaleString() + ' / ' + (+p.newBonus||0).toLocaleString() + ' / ' + (+p.renewBonus||0).toLocaleString() : '—') + '</td>' +
      '<td style="font-size:var(--fs-xs);color:var(--text3)">' + created + '</td>' +
      '<td style="font-size:var(--fs-sm);color:' + (off ? 'var(--text3)' : 'var(--green)') + '">' + (off ? '已停用' : '啟用中') + '</td>' +
      '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn-outline btn-sm" onclick="mbPlanEdit(' + i + ')">編輯</button>' +
        '<button class="btn btn-sm" onclick="mbPlanToggle(' + i + ')">' + (off ? '啟用' : '停用') + '</button>' +
        '<button class="btn btn-del btn-sm" onclick="mbPlanDelete(' + i + ')">刪除</button>' +
      '</div></td></tr>';
  });
  h += '</tbody></table>';
  h += '<div class="info-box" style="margin-top:14px">' +
       '<strong>對照你的方案表：</strong><br>' +
       '創意實踐家 → 售價 15000、基本點數 15000、創作回饋 1600、效期 15、新客回饋 400、續約回饋 800<br>' +
       '30 堂方案 → 售價 30000、堂數 30、基本點數 1000、表框折價金 1000、效期 12<br>' +
       '70 堂方案 → 售價 60000、堂數 70、基本點數 3000、表框折價金 3000、效期 24、好禮填「專屬咖啡／茶包禮品兩組」<br>' +
       '兩種堂數方案單價不同，所以各建一筆，不要設全域單價。</div>';
  return h;
}

function mbPlanEdit(idx){
  var plans = mbPlans();
  var p = idx >= 0 ? plans[idx] : { name:'', price:'', points:'', bonusPoints:'', sessions:'',
    months:'', newBonusToday:'', newBonus:'', renewBonus:'', voucher:'', gift:'', active:true };
  var h = '<h3 style="margin:0 0 4px">' + (idx >= 0 ? '編輯方案' : '新增方案') + '</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">用不到的欄位留空就好，系統會自動略過。</div>' +
    '<div class="fg"><label>方案名稱 *</label><input id="mb-p-name" value="' + mbEsc(p.name) + '" placeholder="例：創意實踐家"></div>' +
    '<div class="row" style="gap:10px">' +
      '<div class="fg" style="flex:1"><label>售價 *</label><input id="mb-p-price" type="number" min="0" value="' + (p.price || '') + '"></div>' +
      '<div class="fg" style="flex:1"><label>會員效期（月）</label><input id="mb-p-months" type="number" min="0" value="' + (p.months || '') + '" placeholder="12"></div>' +
    '</div>' +
    '<div style="font-size:var(--fs-sm);color:var(--gold2);font-weight:600;margin:14px 0 8px">點數方案</div>' +
    '<div class="row" style="gap:10px">' +
      '<div class="fg" style="flex:1"><label>基本點數</label><input id="mb-p-points" type="number" min="0" value="' + (p.points || '') + '" placeholder="同售價"></div>' +
      '<div class="fg" style="flex:1"><label>創作回饋點數</label><input id="mb-p-bonus" type="number" min="0" value="' + (p.bonusPoints || '') + '"></div>' +
    '</div>' +
    '<div style="font-size:var(--fs-sm);color:var(--gold2);font-weight:600;margin:14px 0 8px">堂數方案</div>' +
    '<div class="row" style="gap:10px">' +
      '<div class="fg" style="flex:1"><label>堂數</label><input id="mb-p-ses" type="number" min="0" value="' + (p.sessions || '') + '"></div>' +
      '<div class="fg" style="flex:1"><label>表框折價金</label><input id="mb-p-voucher" type="number" min="0" value="' + (p.voucher || '') + '"></div>' +
    '</div>' +
    '<div style="font-size:var(--fs-sm);color:var(--gold2);font-weight:600;margin:14px 0 8px">本月好禮（擇一自動套用）</div>' +
    '<div class="row" style="gap:10px">' +
      '<div class="fg" style="flex:1"><label>新客・體驗當天回饋</label><input id="mb-p-newb-today" type="number" min="0" value="' + (p.newBonusToday || '') + '"></div>' +
      '<div class="fg" style="flex:1"><label>新客・本月內回饋</label><input id="mb-p-newb" type="number" min="0" value="' + (p.newBonus || '') + '"></div>' +
    '</div>' +
    '<div class="fg" style="max-width:calc(50% - 5px)"><label>會員續約回饋</label><input id="mb-p-renb" type="number" min="0" value="' + (p.renewBonus || '') + '"></div>' +
    '<div class="fg"><label>入會好禮（文字，只記錄不加點）</label><input id="mb-p-gift" value="' + mbEsc(p.gift || '') + '" placeholder="例：專屬咖啡／茶包禮品兩組"></div>' +
    '<div class="muted" style="font-size:var(--fs-sm);line-height:1.7;margin-top:6px">' +
      '賣的時候系統會自己判斷這位是新客還是續約（看有沒有買過方案）。新客還會多問一次「體驗當天」還是「本月內」報名，套對應的那個回饋；續約固定套用「會員續約回饋」，不分時機。</div>' +
    '<div class="row" style="margin-top:14px;gap:8px">' +
    '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
    '<button class="btn btn-gold" style="flex:2" onclick="mbPlanSave(' + idx + ')">儲存</button></div>';
  mbModal(h);
}

function mbPlanSave(idx){
  var g = function(id){ return parseInt(document.getElementById(id).value) || 0 };
  var name = document.getElementById('mb-p-name').value.trim();
  var gift = document.getElementById('mb-p-gift').value.trim();
  var price = g('mb-p-price');
  var points = g('mb-p-points'), bonus = g('mb-p-bonus'), ses = g('mb-p-ses');
  var months = g('mb-p-months'), newBToday = g('mb-p-newb-today'), newB = g('mb-p-newb'), renB = g('mb-p-renb'), vou = g('mb-p-voucher');
  if (!name) { alert('請填方案名稱'); return; }
  if (!price) { alert('請填售價'); return; }
  if (!points && !ses) { alert('基本點數和堂數至少要填一個，不然賣出去什麼都不會加'); return; }
  var plans = mbPlans();
  var rec = { name:name, price:price, points:points, bonusPoints:bonus, sessions:ses,
              months:months, newBonusToday:newBToday, newBonus:newB, renewBonus:renB, voucher:vou, gift:gift, active:true };
  if (idx >= 0) {
    // 先用「編輯前」的舊內容算 id（不是編輯後的 rec）——這樣算出來的 id
    // 才會跟雲端現在存的內容對應得上，不然編輯瞬間本機內容已經變了，
    // 用新內容算出的 id 沒辦法辨識出雲端那份「舊」資料是同一筆。
    mbEnsurePlanId(plans[idx]);
    rec.active = plans[idx].active !== false;
    rec.createdAt = plans[idx].createdAt || mbNow();
    rec.id = plans[idx].id;
    plans[idx] = rec;
  } else {
    rec.createdAt = mbNow();
    mbEnsurePlanId(rec);
    plans.push(rec);
  }
  save();
  mbClose(); renderMember();
}

function mbPlanToggle(idx){
  var plans = mbPlans();
  mbEnsurePlanId(plans[idx]);
  plans[idx].active = (plans[idx].active === false);
  save(); renderMember();
}

/* 刪除方案，用「軟刪除」（打 p.deleted=true 標記），不是真的把陣列元素挖掉。
   原因：存檔前 doSave()（app.js）會先讀一次雲端現況、用 mergeFromCloud
   補本機缺的東西，這個合併是「只增不減」——如果真的用 splice 刪掉，
   雲端那份還在的舊資料下次存檔就會被原封不動補回來，變成刪了跟沒刪一樣，
   甚至因為 plans 陣列原本沒有穩定 id、editable 過的內容前後對不起來，
   越刪／越改越多筆重複方案（就是這次被回報的那個 bug，跟耗材記帳當初用
   id 解決重複的坑同一個成因，見 mbEnsurePlanId 上面的說明）。
   標成 deleted 之後這筆的 id 在本機陣列裡「還在」，雲端那份舊內容就不會
   被誤判成「本機沒有的新東西」補回來，才是真的刪得掉。
   已賣出的紀錄存在 S.planSales 裡是當時價格/點數的快照，不是存索引，
   所以刪掉方案不會動到歷史售出紀錄——但賣過的方案刪掉後就不能再選來賣了，
   所以刪之前跟使用者確認一次，賣過的話多提醒一句。 */
function mbPlanDelete(idx){
  var plans = mbPlans();
  var p = plans[idx];
  if (!p) return;
  var soldCount = 0;
  if (S.planSales) {
    Object.keys(S.planSales).forEach(function(d){
      (S.planSales[d] || []).forEach(function(r){ if (r.plan === p.name) soldCount++ });
    });
  }
  var msg = '確定要刪除「' + p.name + '」這個方案嗎？此動作無法復原。';
  if (soldCount > 0) msg += '\n\n這個方案賣過 ' + soldCount + ' 次，歷史售出紀錄不會受影響（賣出時已經存好當時的價格/點數），但刪掉後這個方案就不能再選來賣了。';
  if (!confirm(msg)) return;
  mbEnsurePlanId(p);
  p.deleted = true;
  p.active = false;
  save(); renderMember();
}

/* ── 彈窗 ──────────────────────────────────────────────── */
function mbModal(html){
  var mk = document.getElementById('mb-modal');
  if (!mk) return;
  /* 2026-11-21：視窗原本在 #tab-member 裡，從今日排課叫出來（看會員明細、賣方案）會被藏起來的分頁一起藏住，
     搬到 body 最外層，哪個分頁都看得到 */
  if (mk.parentNode !== document.body) document.body.appendChild(mk);
  document.getElementById('mb-modal-body').innerHTML = html;
  mk.style.display = 'block';
}
function mbClose(){
  var mk = document.getElementById('mb-modal');
  if (mk) mk.style.display = 'none';
}

/* ── 保險：自己掛上分頁事件 ─────────────────────────────
   即使 app.js 的 doSwitchTab 沒接上這一頁，點分頁一樣會渲染。 */
(function(){
  function hook(){
    document.addEventListener('click', function(e){
      var t = e.target;
      while (t && t !== document) {
        if (t.classList && t.classList.contains('tab') && t.dataset && t.dataset.tab === 'member') {
          setTimeout(function(){
            var el = document.getElementById('member-body');
            if (el && !el.innerHTML.trim()) renderMember();
          }, 50);
          return;
        }
        t = t.parentNode;
      }
    }, true);
    /* 重新整理時若停在會員分頁，也要畫出來 */
    setTimeout(function(){
      var pg = document.getElementById('tab-member');
      var el = document.getElementById('member-body');
      if (pg && pg.classList.contains('active') && el && !el.innerHTML.trim()) renderMember();
    }, 600);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook);
  else hook();
})();

/* ══════════════════════════════════════════════════════════
   批次匯入：把舊平台的餘額補進來

   為什麼要防重複：餘額是 ledger 加總算出來的，多寫一筆就永遠多一筆，
   不會自己修正。同一批資料貼兩次＝餘額變兩倍，而且很難查回去。
   所以每一筆的 ledger key 都由「批次名稱＋電話＋類型」算出來，
   同一批同一個人同一種餘額，key 一定一樣，第二次寫就是覆蓋不是新增。

   為什麼先預覽：寫進去容易，退出來很難。預覽會分四類——
   新增、金額相同（跳過）、金額不同（覆蓋）、找不到會員（不寫）。
   ══════════════════════════════════════════════════════════ */
var mbImpBatch = '', mbImpRaw = '', mbImpType = 'sessions', mbImpRows = null, mbImpBusy = false;
/* set＝以夯客為準，校正成那個數字；add＝在現有餘額上加。
   轉換期資料還不準，預設用校正。 */
var mbImpMode = 'set';

/* max 是合理上限，超過就當這一行有問題不匯。
   2026-08-09 加的：夯客那批 52 筆把手機號碼吃成堂數，
   有這道上限就算解析錯了也寫不進去。 */
var MB_IMP_TYPES = [
  { k:'sessions', n:'堂數',      unit:'堂', max:2000 },
  { k:'points',   n:'點數',      unit:'點', max:100000 },
  { k:'bonus',    n:'紅利',      unit:'點', max:100000 },
  { k:'voucher',  n:'表框折價金', unit:'元', max:500000 }
];
function mbImpMax(){
  var t = MB_IMP_TYPES.filter(function(x){ return x.k === mbImpType })[0];
  return (t && t.max) || 100000;
}
function mbImpUnit(){
  var t = MB_IMP_TYPES.filter(function(x){ return x.k === mbImpType })[0];
  return t ? t.unit : '';
}

/* 一行一筆：電話 逗號或 Tab 或空白 數量。姓名那一欄有也沒關係，會忽略。
   欄位順序不拘，電話在第一欄或最後一欄都讀得出來。

   ── 2026-08-09 修掉的坑 ──
   舊版找數量的做法是「從最後一欄往回找第一個純數字」，
   但沒有把已經認定成電話的那一欄排除掉。
   手機號碼本身就是一串純數字，只要電話落在最右邊的數字欄，
   迴圈就會撞上它，parseFloat('0987687039') 變成 987687039，
   整批堂數就全部變成手機號碼（夯客堂數20260808 那 52 筆）。

   現在兩道防線：
   ① 找數量時跳過電話那一欄，也跳過任何數字滿 8 位的欄位
   ② 數量超過該類型的合理上限就整行不收，列進紅色區塊
   解析錯了寧可不匯，也不要默默寫進去。 */
function mbImpParse(raw){
  var out = [];
  var lim = mbImpMax();
  String(raw || '').split(/\r?\n/).forEach(function(line, i){
    var t = line.trim();
    if (!t) return;
    var cells = t.split(/[\t,，]|\s{2,}/).map(function(c){ return c.trim() }).filter(function(c){ return c !== '' });
    if (cells.length < 2) cells = t.split(/\s+/);
    if (cells.length < 2) { out.push({ line:i+1, raw:t, err:'這行只有一個欄位' }); return }

    /* 電話：第一個數字滿 8 位的欄位。記住它的位置，等一下要跳過 */
    var phone = '', phoneIdx = -1;
    for (var p = 0; p < cells.length; p++){
      if (cells[p].replace(/\D/g, '').length >= 8){ phone = mbNorm(cells[p]); phoneIdx = p; break }
    }
    /* 數量：從最後一欄往回找純數字，但電話那一欄不算，
       其他滿 8 位數的欄位也不算（那多半是另一支電話或身分證號） */
    var qty = null;
    for (var j = cells.length - 1; j >= 0; j--){
      if (j === phoneIdx) continue;
      if (cells[j].replace(/\D/g, '').length >= 8) continue;
      if (/^-?\d+(\.\d+)?$/.test(cells[j])) { qty = parseFloat(cells[j]); break }
    }
    if (!phone) { out.push({ line:i+1, raw:t, err:'看不出電話' }); return }
    if (qty == null) { out.push({ line:i+1, raw:t, err:'這行除了電話以外沒有數字，看不出數量' }); return }
    if (Math.abs(qty) > lim) {
      out.push({ line:i+1, raw:t, err:'數量 ' + qty + ' 超出合理範圍（上限 ' + lim + '），這行不匯。欄位可能對錯了' });
      return;
    }
    out.push({ line:i+1, raw:t, phone:phone, qty:qty });
  });
  return out;
}

/* 同一批＋同一人＋同一型別 → 固定同一個 key，重貼只會覆蓋 */
function mbImpKey(batch, type){
  var slug = String(batch).replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, '').slice(0, 24) || 'imp';
  return 'imp_' + slug + '_' + type;
}

function mbImpAnalyze(){
  var rows = mbImpParse(mbImpRaw);
  var key = mbImpKey(mbImpBatch, mbImpType);
  var seen = {};
  rows.forEach(function(r){
    if (r.err) { r.state = 'bad'; return }
    if (seen[r.phone]) { r.state = 'dup'; r.err = '同一支電話在這批出現兩次'; return }
    seen[r.phone] = true;
    var m = mbList.filter(function(x){ return x.phone === r.phone })[0];
    if (!m) { r.state = 'nomember'; r.err = '名單裡沒有這支電話'; return }
    r.name = m.name || '';
    r.now  = mbSum(m.ledger)[mbImpType] || 0;
    var prev = m.ledger && m.ledger[key];
    r.prev = prev ? (+prev.delta || 0) : null;
    if (mbImpMode === 'set') {
      /* 這批以外的紀錄加起來是多少，差額就是這次要補的。
         算出來的 delta 可能是負的——本來就比夯客多的話要扣回去。 */
      r.others = r.now - (r.prev || 0);
      r.delta  = r.qty - r.others;
      r.after  = r.qty;
      if (r.prev != null && r.prev === r.delta) { r.state = 'same'; return }
      if (r.prev == null && r.delta === 0) { r.state = 'same'; return }
      r.state = (r.prev == null) ? 'new' : 'change';
      return;
    }
    r.delta = r.qty;
    r.after = (r.now - (r.prev || 0)) + r.qty;
    if (r.prev != null && r.prev === r.qty) { r.state = 'same'; return }
    r.state = (r.prev == null) ? 'new' : 'change';
  });
  mbImpRows = rows;
  renderMember();
}

async function mbImpRun(){
  if (mbImpBusy) return;
  var rows = (mbImpRows || []).filter(function(r){ return r.state === 'new' || r.state === 'change' });
  if (!rows.length) { alert('沒有要寫入的資料'); return }
  var tn = MB_IMP_TYPES.filter(function(x){ return x.k === mbImpType })[0].n;
  if (!confirm('這批「' + mbImpBatch + '」會處理 ' + rows.length + ' 位會員的' + tn + '。\n' +
               (mbImpMode === 'set'
                 ? '模式：校正——處理完他們的' + tn + '會剛好等於你貼上的數字。\n'
                 : '模式：累加——在現有餘額上加。\n') +
               '已經處理過而且結果一樣的會跳過。\n確定要執行嗎？')) return;

  mbImpBusy = true; renderMember();
  var key = mbImpKey(mbImpBatch, mbImpType), now = mbNow();
  var by = (typeof ME !== 'undefined' && ME && ME.displayName) ? ME.displayName : 'admin';
  var okN = 0, failN = 0, failMsg = '';
  for (var i = 0; i < rows.length; i++){
    var r = rows[i], m = mbList.filter(function(x){ return x.phone === r.phone })[0];
    if (!m) continue;
    try {
      var body = { at:now, by:by, delta:r.delta, type:mbImpType,
                   reason:(mbImpMode === 'set' ? '校正為夯客餘額・' : '舊資料匯入・') + mbImpBatch,
                   batch:mbImpBatch, imported:true,
                   target:(mbImpMode === 'set' ? r.qty : undefined) };
      await staffDb(mbf('/members/' + r.phone + '/ledger/' + key + '.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
      m.ledger[key] = body;
      var sum = mbSum(m.ledger);
      await staffDb(mbf('/members/' + r.phone + '/cache.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(sum) });
      m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
      okN++;
    } catch(e){
      failN++;
      if (!failMsg) failMsg = r.phone + '：' + e.message;
    }
    if (i % 10 === 9) { var el = document.getElementById('mb-imp-prog');
      if (el) el.textContent = '寫入中… ' + (i+1) + ' / ' + rows.length; }
  }
  mbImpBusy = false;
  await mbLoad(1);
  mbImpAnalyze();
  alert('完成：成功 ' + okN + ' 筆' + (failN ? ('，失敗 ' + failN + ' 筆\n' + failMsg) : '') +
        '\n\n同一批再貼一次不會重複加，可以放心核對。');
}

/* 撤銷整批：把這批寫的 ledger 全刪掉再重算餘額

   ── 2026-08-09 修掉的坑 ──
   舊版直接讀全域變數 mbImpBatch，而那個變數只有在按「檢查資料」
   時才會從輸入框同步過去。所以填完批次名稱直接按撤銷，
   等於拿空字串去算 key，永遠說找不到。
   現在改成跟檢查資料共用 mbImpSync()，先同步再算。 */
async function mbImpUndo(){
  mbImpSync();
  var tn = MB_IMP_TYPES.filter(function(x){ return x.k === mbImpType })[0].n;
  if (!mbImpBatch) { alert('請先填批次名稱，要跟當初匯入時一模一樣'); return }
  var key = mbImpKey(mbImpBatch, mbImpType);
  var hit = mbList.filter(function(m){ return m.ledger && m.ledger[key] });
  if (!hit.length) {
    /* 找不到通常是類型選錯，不是名稱打錯。順手掃另外三種告訴他 */
    var other = '';
    MB_IMP_TYPES.forEach(function(tp){
      if (tp.k === mbImpType) return;
      var k2 = mbImpKey(mbImpBatch, tp.k);
      var n2 = mbList.filter(function(m){ return m.ledger && m.ledger[k2] }).length;
      if (n2) other += '\n・' + tp.n + '：' + n2 + ' 筆';
    });
    alert('在「' + tn + '」底下找不到「' + mbImpBatch + '」這一批。' +
          (other
            ? '\n\n但這個批次名稱在別的類型下有紀錄：' + other +
              '\n\n把上面「要匯入哪一種」切過去，再按一次撤銷。'
            : '\n\n批次名稱要跟當初匯入時完全一樣，大小寫和數字都算。'));
    return;
  }
  if (!confirm('要撤銷「' + mbImpBatch + '」這批的' + tn +
               '嗎？\n會影響 ' + hit.length + ' 位會員，餘額跟著扣回去。')) return;
  mbImpBusy = true; renderMember();
  var n = 0;
  for (var i = 0; i < hit.length; i++){
    var m = hit[i];
    try {
      await staffDb(mbf('/members/' + m.phone + '/ledger/' + key + '.json'), { method:'DELETE' });
      delete m.ledger[key];
      var sum = mbSum(m.ledger);
      await staffDb(mbf('/members/' + m.phone + '/cache.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(sum) });
      m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
      n++;
    } catch(e){}
  }
  mbImpBusy = false;
  await mbLoad(1); mbImpAnalyze();
  alert('已撤銷 ' + n + ' 筆');
}

function mbImpSetBatch(v){ mbImpBatch = v.trim() }
function mbImpSetType(v){ mbImpType = v; mbImpRows = null; renderMember() }

/* ══════════════════════════════════════════════════════════
   國圖會員上架（2026-12-17）
   國圖店的會員從「國圖客戶資料彙整」整理成 CSV（電話,姓名,點數,堂數,紅利,到期日,備註），
   在這裡一次上架成 store=guotu 的會員。規則（大熊定的）：
   ・國圖的人一律以這份資料為準。舊系統不分店，有些國圖客人當初被匯進旗艦，
     同一支電話已經有會員的，就把那筆改成國圖店（旗艦分頁就看不到了），餘額校正成這份的數字。
   ・旗艦那筆如果有新系統自己的交易（賣過方案、核銷過），或名字對不上，不自動蓋，
     列成「要確認」，確認後按「用國圖資料蓋過去」才寫。
   ・餘額走跟批次匯入一樣的校正法：每人每種一筆固定 key（imp_國圖會員上架_類型），
     重跑不會重複加；舊紀錄不刪，撤銷就把這幾筆拿掉、店別和期限還原。
   客人資料不進 GitHub（這個 repo 是公開的），CSV 由大熊另外給。
   ══════════════════════════════════════════════════════════ */
var MB_GT_BATCH = '國圖會員上架';
var MB_GT_TYPES = ['points', 'sessions', 'bonus'];
var mbGtRaw = '', mbGtRows = null, mbGtBusy = false, mbGtForce = {}, mbGtFile = '';

function mbGtKey(type){ return mbImpKey(MB_GT_BATCH, type) }

/* 簡單 CSV：支援雙引號包起來的欄位，Excel 存的 BOM 也去掉 */
function mbGtCsv(text){
  text = String(text || '').replace(/^\uFEFF/, '');
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < text.length; i++){
    var c = text[i];
    if (q){
      if (c === '"' && text[i+1] === '"'){ cell += '"'; i++ }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t'){ row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r'){
      if (c === '\r' && text[i+1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(function(x){ return x.trim() !== '' })) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(function(x){ return x.trim() !== '' })) rows.push(row);
  return rows;
}

function mbGtParse(text){
  var rows = mbGtCsv(text), out = [];
  if (!rows.length) return out;
  var head = rows[0].map(function(x){ return x.trim() });
  var col = function(n){ return head.indexOf(n) };
  var ci = { phone:col('電話'), name:col('姓名'), points:col('點數'), sessions:col('堂數'),
             bonus:col('紅利'), expiry:col('到期日'), note:col('備註') };
  if (ci.phone < 0 || ci.name < 0) return [{ line:1, err:'第一行要是標題：電話,姓名,點數,堂數,紅利,到期日,備註' }];
  var seen = {};
  rows.slice(1).forEach(function(r, i){
    var g = function(k){ return ci[k] < 0 ? '' : String(r[ci[k]] == null ? '' : r[ci[k]]).trim() };
    var x = { line: i + 2, phone: mbNorm(g('phone')), name: g('name'), expiry: g('expiry').replace(/\//g, '-'),
              note: g('note'), qty: {} };
    var err = '';
    MB_GT_TYPES.forEach(function(t){
      var v = g(t) === '' ? 0 : Number(g(t).replace(/,/g, ''));
      if (!isFinite(v) || v < 0 || v > (t === 'sessions' ? 2000 : 100000)) err = err || (t + ' 數字不對：' + g(t));
      x.qty[t] = v;
    });
    if (!/^0\d{8,9}$/.test(x.phone)) err = err || '電話不完整';
    else if (!x.name) err = err || '沒有姓名';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(x.expiry) || isNaN(Date.parse(x.expiry + 'T00:00:00')) ||
             new Date(x.expiry + 'T00:00:00').getDate() !== +x.expiry.slice(8)) err = err || '到期日不對：' + g('expiry');
    else if (seen[x.phone]) err = err || '同一支電話在這份出現兩次';
    seen[x.phone] = 1;
    if (err) x.err = err;
    out.push(x);
  });
  return out;
}

/* 新系統自己的交易：不是匯入的、也不是只改期限的 0 元紀錄 */
/* 遊戲紅利（玩遊戲拿的、選品館兌換、到期收回）：src gacha／gbexp。
   這些是旗艦這邊自己的，國圖上架不能動，也不算「新系統交易」（2026-12-17 大熊：林筱雯的遊戲紅利被蓋掉，要入回去） */
function mbGtGame(r){ return !!r && r.type === 'bonus' && (r.src === 'gacha' || r.src === 'gbexp') }
function mbGtOwn(m){
  var l = (m && m.ledger) || {};
  return Object.keys(l).filter(function(k){
    var r = l[k];
    return r && !mbGtGame(r) && !r.imported && !/^imp_/.test(k) && (+r.delta || 0) !== 0;
  }).map(function(k){ return l[k] }).sort(function(a, b){ return String(b.at || '').localeCompare(String(a.at || '')) });
}
function mbGtSameName(a, b){
  a = String(a || '').replace(/\s/g, ''); b = String(b || '').replace(/\s/g, '');
  return !a || !b || a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
}

function mbGtAnalyze(){
  var rows = mbGtParse(mbGtRaw);
  rows.forEach(function(x){
    if (x.err){ x.state = 'bad'; return }
    var m = (mbList || []).filter(function(y){ return y.phone === x.phone })[0];
    x.m = m || null;
    x.d = {};
    var led = (m && m.ledger) || {}, sum = mbSum(led), changed = false;
    x.game = Object.keys(led).reduce(function(a, k){ return a + (mbGtGame(led[k]) ? (+led[k].delta || 0) : 0) }, 0);
    MB_GT_TYPES.forEach(function(t){
      var prev = led[mbGtKey(t)], pv = prev ? (+prev.delta || 0) : null;
      /* 紅利：遊戲紅利不算在要校正的範圍，上架後＝國圖紅利＋遊戲紅利 */
      var game = t === 'bonus' ? x.game : 0;
      var others = (sum[t] || 0) - (pv || 0) - game, delta = Math.round((x.qty[t] - others) * 100) / 100;
      x.d[t] = { now: sum[t] || 0, prev: pv, delta: delta, game: game, write: pv == null ? delta !== 0 : pv !== delta };
      if (x.d[t].write) changed = true;
    });
    if (!m){ x.state = 'new'; return }
    var isGt = mbStoreOf(m) === 'guotu';
    if (!isGt || (m.expiry || '') !== x.expiry) changed = true;
    if (m.gtImp && isGt){ x.state = changed ? 'update' : 'same'; return }
    var why = [];
    if (!mbGtSameName(m.name, x.name)) why.push('名字不同：系統裡是「' + (m.name || '') + '」');
    var own = mbGtOwn(m);
    if (own.length) why.push('旗艦這筆有 ' + own.length + ' 筆新系統的交易（最近：' +
      String(own[0].at || '').slice(0, 10) + ' ' + (own[0].reason || own[0].planName || own[0].type) + ' ' + own[0].delta + '）');
    if (mbStoreOf(m) === 'both') why.push('這位被設成「兩店都是」');
    if (m.archived) why.push('旗艦這筆已經封存了');
    if (why.length && !mbGtForce[x.phone]){ x.state = 'conflict'; x.why = why; return }
    x.state = isGt ? (changed ? 'update' : 'same') : 'move';
    x.forced = !!(why.length && mbGtForce[x.phone]);
  });
  mbGtRows = rows;
  renderMember();
}

async function mbGtPut(path, body, method){
  var r = await staffDb(mbf(path), { method: method || 'PUT', headers:{'Content-Type':'application/json'},
                                   body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

async function mbGtRun(){
  if (mbGtBusy || !mbGtRows) return;
  var todo = mbGtRows.filter(function(x){ return x.state === 'new' || x.state === 'move' || x.state === 'update' });
  if (!todo.length){ alert('沒有要寫入的資料'); return }
  var nNew = todo.filter(function(x){ return x.state === 'new' }).length;
  var nMove = todo.filter(function(x){ return x.state === 'move' }).length;
  if (!confirm('要上架 ' + todo.length + ' 位國圖會員：\n' +
               '・新建 ' + nNew + ' 位\n・旗艦那邊已經有、改成國圖店 ' + nMove + ' 位\n' +
               '・已經在國圖、更新數字 ' + (todo.length - nNew - nMove) + ' 位\n\n' +
               '餘額一律以這份國圖資料為準。之後可以按「撤銷國圖上架」整批還原。\n確定嗎？')) return;
  mbGtBusy = true; renderMember();
  var now = mbNow(), by = mbWho(), ok = 0, fail = [];
  for (var i = 0; i < todo.length; i++){
    var x = todo[i];
    try {
      var m = x.m;
      if (!m){
        var rec = { phone: x.phone, name: x.name, note: x.note, store: 'guotu', createdAt: now,
                    cache: { points: 0, sessions: 0, bonus: 0 },
                    expiry: x.expiry, expiryAt: now, expiryBy: by,
                    gtImp: { at: now, by: by, created: true } };
        await mbGtPut('/members/' + x.phone + '.json', rec);
        m = { phone: x.phone, name: x.name, note: x.note, store: 'guotu', points: 0, sessions: 0, bonus: 0,
              ledger: {}, createdAt: now, expiry: x.expiry, expiryAt: now, gtImp: rec.gtImp };
        mbList.push(m);
      } else {
        var patch = { store: 'guotu', expiry: x.expiry, expiryAt: now, expiryBy: by };
        if (!m.gtImp){
          /* 第一次移過來：把原本的店別、期限、備註記下來，撤銷時還原 */
          patch.gtImp = { at: now, by: by, created: false, storePrev: m.store || '', expPrev: m.expiry || '',
                          expAtPrev: m.expiryAt || '', expByPrev: m.expiryBy || '', notePrev: m.note || '', forced: !!x.forced };
          m.gtImp = patch.gtImp;
        }
        if (x.note && String(m.note || '').indexOf(x.note) < 0)
          patch.note = m.note ? (m.note + '；' + x.note) : x.note;
        await mbPatch(x.phone, patch);
        m.store = 'guotu'; m.expiry = x.expiry; m.expiryAt = now;
        if (patch.note) m.note = patch.note;
      }
      m.ledger = m.ledger || {};
      for (var t = 0; t < MB_GT_TYPES.length; t++){
        var ty = MB_GT_TYPES[t], d = x.d[ty];
        if (!d.write) continue;
        var body = { at: now, by: by, delta: d.delta, type: ty, imported: true, batch: MB_GT_BATCH,
                     target: x.qty[ty], reason: '國圖會員上架・以國圖資料為準' };
        await mbGtPut('/members/' + x.phone + '/ledger/' + mbGtKey(ty) + '.json', body);
        m.ledger[mbGtKey(ty)] = body;
      }
      var sum = mbSum(m.ledger);
      await mbGtPut('/members/' + x.phone + '/cache.json', sum);
      m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
      ok++;
    } catch(e){ fail.push(x.name + ' ' + x.phone + '：' + e.message) }
    var el = document.getElementById('mb-gt-prog');
    if (el) el.textContent = '寫入中… ' + (i + 1) + ' / ' + todo.length;
  }
  mbGtBusy = false;
  await mbLoad(1);
  mbGtAnalyze();
  alert('完成：成功 ' + ok + ' 位' + (fail.length ? '\n失敗 ' + fail.length + ' 位：\n' + fail.slice(0, 8).join('\n') : '') +
        '\n\n到「會員查詢」點「國圖店」就看得到。');
}

async function mbGtUndo(){
  var hit = (mbList || []).filter(function(m){ return m.gtImp });
  if (!hit.length){ alert('目前沒有國圖上架的資料'); return }
  if (!confirm('要撤銷國圖上架嗎？\n' + hit.length + ' 位會員的國圖餘額會拿掉；\n' +
               '原本在旗艦的改回旗艦、期限和備註還原；這次新建的會封存（不刪除）。')) return;
  mbGtBusy = true; renderMember();
  var n = 0, fail = 0;
  for (var i = 0; i < hit.length; i++){
    var m = hit[i], g = m.gtImp;
    try {
      for (var t = 0; t < MB_GT_TYPES.length; t++){
        var k = mbGtKey(MB_GT_TYPES[t]);
        if (m.ledger && m.ledger[k]){ await mbGtPut('/members/' + m.phone + '/ledger/' + k + '.json', undefined, 'DELETE'); delete m.ledger[k] }
      }
      var sum = mbSum(m.ledger);
      await mbGtPut('/members/' + m.phone + '/cache.json', sum);
      if (g.created){
        await mbGtPut('/members/' + m.phone + '/archived.json', { at: mbNow(), by: mbWho(), why: '撤銷國圖上架' });
        await mbPatch(m.phone, { gtImp: null });
      } else {
        await mbPatch(m.phone, { store: g.storePrev || null, expiry: g.expPrev || null, expiryAt: g.expAtPrev || null, expiryBy: g.expByPrev || null,
                                 note: g.notePrev || '', gtImp: null });
      }
      n++;
    } catch(e){ fail++ }
  }
  mbGtBusy = false;
  await mbLoad(1);
  mbGtRows = null;
  renderMember();
  alert('已撤銷 ' + n + ' 位' + (fail ? '，失敗 ' + fail + ' 位（網路問題，可以再按一次）' : ''));
}

function mbGtPick(inp){
  var f = inp.files && inp.files[0];
  if (!f) return;
  var rd = new FileReader();
  rd.onload = function(){ mbGtRaw = String(rd.result || ''); mbGtFile = f.name; mbGtForce = {}; mbGtAnalyze() };
  rd.readAsText(f, 'utf-8');
}
function mbGtForceOne(phone){
  if (!confirm('這位會用國圖資料蓋過去：店別改國圖、餘額改成國圖的數字（舊紀錄保留，撤銷可以還原）。確定？')) return;
  mbGtForce[phone] = true; mbGtAnalyze();
}

function mbGtHtml(){
  var money = function(n){ return Math.round(n).toLocaleString() };
  var h = '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">🏬 國圖會員上架</div>';
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:12px">' +
       '選大熊給的「國圖會員上架.csv」。國圖的人<b>一律以這份為準</b>：' +
       '旗艦那邊已經有同一支電話的，會改成國圖店，旗艦分頁就看不到了，餘額改成這份的數字（舊紀錄留著，可以撤銷）。' +
       '有疑問的不會自動寫，列在下面「要確認」。</div>';
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
       '<label class="btn btn-gold" style="cursor:pointer">選 CSV 檔<input type="file" accept=".csv,text/csv" style="display:none" onchange="mbGtPick(this)"></label>' +
       (mbGtFile ? '<span class="muted" style="font-size:var(--fs-sm)">' + mbEsc(mbGtFile) + '</span>' : '') +
       '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="mbGtUndo()"' + (mbGtBusy ? ' disabled' : '') + '>撤銷國圖上架</button>' +
       '</div>';
  if (mbGtBusy){ h += '<div id="mb-gt-prog" style="margin-top:12px;font-size:var(--fs-md)">寫入中，請不要關掉這一頁…</div></div>'; return h }
  if (!mbGtRows){ h += '</div>'; return h }

  var g = { 'new':[], move:[], update:[], same:[], conflict:[], bad:[] };
  mbGtRows.forEach(function(x){ (g[x.state] || g.bad).push(x) });
  var ok = mbGtRows.filter(function(x){ return x.state !== 'bad' && x.state !== 'conflict' });
  var td = mbTktToday(), live = ok.filter(function(x){ return x.expiry >= td }), dead = ok.filter(function(x){ return x.expiry < td });
  var tot = function(a, t){ return a.reduce(function(s, x){ return s + (x.qty[t] || 0) }, 0) };

  h += '<div class="stat-grid" style="margin:14px 0">' +
       '<div class="stat-card"><div class="lbl">新建</div><div class="val">' + g['new'].length + '</div></div>' +
       '<div class="stat-card"><div class="lbl">旗艦移到國圖</div><div class="val">' + g.move.length + '</div></div>' +
       '<div class="stat-card"><div class="lbl">已上架（更新／沒變）</div><div class="val">' + g.update.length + '／' + g.same.length + '</div></div>' +
       '<div class="stat-card"><div class="lbl">要確認・不會寫</div><div class="val" style="color:' +
         ((g.conflict.length + g.bad.length) ? 'var(--red,#c0392b)' : 'var(--text)') + '">' + (g.conflict.length + g.bad.length) + '</div></div>' +
       '</div>';
  h += '<div style="background:var(--bg3);border-radius:9px;padding:11px 13px;font-size:var(--fs-sm);line-height:1.9;margin-bottom:12px">' +
       '這份上架後的國圖會員：<br>' +
       '・<b>有效 ' + live.length + ' 位</b>：點數 ' + money(tot(live, 'points')) + '、堂數 ' + tot(live, 'sessions') + '、紅利 ' + money(tot(live, 'bonus')) + '<br>' +
       '・已過期 ' + dead.length + ' 位：點數 ' + money(tot(dead, 'points')) + '、堂數 ' + tot(dead, 'sessions') + '（照旗艦規則：標紅提醒，不自動歸零）</div>';

  if (g.conflict.length || g.bad.length){
    h += '<div style="background:rgba(192,57,43,.06);border:1px solid rgba(192,57,43,.25);border-radius:10px;padding:12px 14px;margin-bottom:14px">' +
         '<div style="font-size:var(--fs-md);font-weight:600;color:var(--red,#c0392b);margin-bottom:8px">要確認（這些不會寫入）</div>';
    g.conflict.forEach(function(x){
      h += '<div style="font-size:var(--fs-sm);line-height:1.8;padding:6px 0;border-bottom:1px solid var(--border)">' +
           '<b>' + mbEsc(x.name) + '</b> ' + x.phone + '　<span class="muted">' + mbEsc(x.why.join('；')) + '</span>' +
           '<div style="margin-top:4px"><button class="btn btn-outline btn-sm" onclick="mbDetail(\'' + x.phone + '\')">看旗艦這筆</button> ' +
           '<button class="btn btn-outline btn-sm" onclick="mbGtForceOne(\'' + x.phone + '\')">用國圖資料蓋過去</button></div></div>';
    });
    g.bad.forEach(function(x){
      h += '<div style="font-size:var(--fs-sm);line-height:1.8">第 ' + x.line + ' 行 ' + mbEsc(x.name || '') + ' ' + mbEsc(x.phone || '') +
           '　<span class="muted">' + mbEsc(x.err) + '</span></div>';
    });
    h += '</div>';
  }

  var w = g['new'].concat(g.move, g.update);
  if (w.length){
    h += '<table><thead><tr><th>姓名</th><th style="width:110px">電話</th><th style="width:90px">怎麼處理</th>' +
         '<th style="width:80px">點數</th><th style="width:60px">堂數</th><th style="width:60px">紅利</th><th style="width:100px">到期日</th></tr></thead><tbody>';
    w.forEach(function(x){
      var lab = { 'new':'新建', move:'旗艦→國圖', update:'更新' }[x.state] + (x.forced ? '（確認蓋過）' : '');
      var cell = function(t){
        var d = x.d[t], after = x.qty[t] + (d.game || 0), s = String(after);
        if (d.game) s += '<div class="muted" style="font-size:var(--fs-xs)">國圖 ' + x.qty[t] + '＋遊戲 ' + d.game + '</div>';
        if (d.now !== after && x.m) s += '<div class="muted" style="font-size:var(--fs-xs)">原 ' + d.now + '</div>';
        return '<td style="text-align:right">' + s + '</td>';
      };
      h += '<tr><td>' + mbEsc(x.name) + (x.m && x.m.name && x.m.name !== x.name ? '<div class="muted" style="font-size:var(--fs-xs)">系統：' + mbEsc(x.m.name) + '</div>' : '') + '</td>' +
           '<td class="muted">' + x.phone + '</td><td>' + lab + '</td>' +
           cell('points') + cell('sessions') + cell('bonus') +
           '<td style="color:' + (x.expiry < td ? 'var(--red,#c0392b)' : 'var(--text)') + '">' + x.expiry + '</td></tr>';
    });
    h += '</tbody></table>';
    h += '<div style="margin-top:12px"><button class="btn btn-gold" onclick="mbGtRun()">上架這 ' + w.length + ' 位</button></div>';
  } else if (ok.length){
    h += '<div class="muted" style="font-size:var(--fs-sm)">都上架過了，數字也一樣，不用再寫。</div>';
  }
  h += '</div>';
  return h;
}

function mbImportHtml(){
  var h = mbGtHtml() + mbNewBatchHtml() + mbNoteBatchHtml() + mbTktBatchHtml();
  var tn = MB_IMP_TYPES.filter(function(x){ return x.k === mbImpType })[0];

  h += '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">📥 批次匯入餘額</div>';
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:14px">' +
       '把舊平台的堂數、點數補進來。只加餘額，不會動到會員的其他資料。<br>' +
       '同一個批次名稱貼第二次不會重複加——數字一樣的直接跳過，數字改了才覆蓋。' +
       '所以核對時可以放心重貼。</div>';

  h += '<div class="form-grid" style="margin-bottom:12px">';
  h += '<div class="fg"><label>批次名稱</label>' +
       '<input id="mb-imp-batch" placeholder="例：夯客堂數20260808" value="' + mbEsc(mbImpBatch) + '"></div>';
  h += '<div class="fg"><label>要匯入哪一種</label><select id="mb-imp-type">' +
       MB_IMP_TYPES.map(function(t){
         return '<option value="' + t.k + '"' + (mbImpType === t.k ? ' selected' : '') + '>' + t.n + '</option>' }).join('') +
       '</select></div>';
  h += '<div class="fg"><label>怎麼算</label><select id="mb-imp-mode">' +
       '<option value="set"' + (mbImpMode === 'set' ? ' selected' : '') + '>以這份資料為準（校正）</option>' +
       '<option value="add"' + (mbImpMode === 'add' ? ' selected' : '') + '>在現有餘額上加</option>' +
       '</select></div>';
  h += '</div>';
  h += '<div style="background:' + (mbImpMode === 'set' ? 'rgba(201,168,76,.08)' : 'var(--bg3)') +
       ';border-radius:9px;padding:11px 13px;font-size:var(--fs-sm);line-height:1.8;margin-bottom:12px">' +
       (mbImpMode === 'set'
         ? '<b>校正模式</b>：匯完之後，每位會員的' + tn.n + '會<b>剛好等於</b>你貼上的數字。' +
           '系統會自己算出差額補一筆，多的扣回去、少的補上來。' +
           '重跑幾次結果都一樣，適合現在資料還不準、以夯客為準的階段。<br>' +
           '<span style="color:var(--red,#c0392b)">要注意</span>：' +
           '如果有人在新系統賣過方案或核銷扣過' + tn.n + '，那些變動也會被一起抹平。' +
           '所以校正要趕在當天營業前做，不要做到一半才跑。'
         : '<b>累加模式</b>：在會員現有的' + tn.n + '上面加。' +
           '同一個批次名稱重貼不會加兩次，但底下原本就有的紀錄會留著。') +
       '</div>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:10px;line-height:1.7">' +
       '批次名稱要能認得出是哪一批，之後要撤銷或重跑都靠它。取過的名字不要重複用在不同資料上。</div>';

  h += '<div class="fg"><label>貼上資料（一行一位：電話、' + tn.n + '）</label>' +
       '<textarea id="mb-imp-raw" rows="8" placeholder="0912345678,30&#10;0987654321,10&#10;&#10;直接從 Excel 複製兩欄貼上也可以">' +
       mbEsc(mbImpRaw) + '</textarea></div>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin:6px 0 12px;line-height:1.7">' +
       '中間用逗號、Tab 或空白隔開都可以。有姓名那一欄也沒關係，系統只認電話和數字。' +
       '電話會自動去掉 +886 和符號，欄位順序不拘。<br>' +
       '<b>數量不會拿電話來充數</b>：滿 8 位數的欄位一律不當數量用，' +
       '超出合理範圍（' + tn.n + ' 上限 ' + (tn.max || '—') + '）的整行也不匯，' +
       '會列在下面的紅色區塊裡讓你看。</div>';

  h += '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap">' +
       '<button class="btn btn-gold" onclick="mbImpGo()"' + (mbImpBusy ? ' disabled' : '') + '>檢查資料</button>' +
       '<button class="btn btn-outline btn-sm" onclick="mbImpUndo()"' + (mbImpBusy ? ' disabled' : '') + '>撤銷這一批</button>' +
       '</div>';
  h += '</div>';

  if (mbImpBusy) {
    h += '<div class="card"><div id="mb-imp-prog" style="font-size:var(--fs-md)">寫入中，請不要關掉這一頁…</div></div>';
    return h;
  }
  if (!mbImpRows) return h;

  var g = { 'new':[], change:[], same:[], nomember:[], bad:[], dup:[] };
  mbImpRows.forEach(function(r){ (g[r.state] || g.bad).push(r) });
  var willWrite = g['new'].length + g.change.length;

  h += '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">檢查結果</div>';
  h += '<div class="stat-grid" style="margin-bottom:14px">';
  h += '<div class="stat-card"><div class="lbl">會新增</div><div class="val">' + g['new'].length + '</div></div>';
  h += '<div class="stat-card"><div class="lbl">會覆蓋</div><div class="val">' + g.change.length + '</div></div>';
  h += '<div class="stat-card"><div class="lbl">跳過（已匯過）</div><div class="val">' + g.same.length + '</div></div>';
  h += '<div class="stat-card"><div class="lbl">有問題</div><div class="val" style="color:' +
       ((g.nomember.length + g.bad.length + g.dup.length) ? 'var(--red,#c0392b)' : 'var(--text)') + '">' +
       (g.nomember.length + g.bad.length + g.dup.length) + '</div></div>';
  h += '</div>';

  var bad = g.nomember.concat(g.bad, g.dup);
  if (bad.length) {
    h += '<div style="background:rgba(192,57,43,.06);border:1px solid rgba(192,57,43,.25);' +
         'border-radius:10px;padding:12px 14px;margin-bottom:14px">' +
         '<div style="font-size:var(--fs-md);font-weight:600;color:var(--red,#c0392b);margin-bottom:8px">' +
         '這 ' + bad.length + ' 筆不會寫入</div>';
    bad.slice(0, 40).forEach(function(r){
      h += '<div style="font-size:var(--fs-sm);line-height:1.9">第 ' + r.line + ' 行　' +
           mbEsc(r.raw.slice(0, 40)) + '　<span class="muted">' + mbEsc(r.err) + '</span></div>';
    });
    if (bad.length > 40) h += '<div class="muted" style="font-size:var(--fs-sm)">…另外還有 ' + (bad.length - 40) + ' 筆</div>';
    h += '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px;line-height:1.7">' +
         '找不到電話的，多半是這位客人還沒建檔，或是電話格式不同。' +
         '可以先到會員查詢建檔，再回來重貼一次。</div>';
    h += '</div>';
  }

  if (willWrite) {
    h += '<table><thead><tr><th>電話</th><th>姓名</th><th style="width:80px">目前' + tn.n + '</th>' +
         '<th style="width:90px">' + (mbImpMode === 'set' ? '差額調整' : '這批要加') + '</th>' +
         '<th style="width:100px">' + (mbImpMode === 'set' ? '校正後' : '加完會變') + '</th></tr></thead><tbody>';
    g['new'].concat(g.change).slice(0, 300).forEach(function(r){
      var d = r.delta, sign = d > 0 ? '+' : '';
      h += '<tr><td>' + mbEsc(r.phone) + '</td><td>' + mbEsc(r.name || '—') + '</td>' +
           '<td style="text-align:right">' + r.now + '</td>' +
           '<td style="text-align:right;color:' + (d < 0 ? 'var(--red,#c0392b)' : 'var(--text2)') + '">' +
             sign + d + '</td>' +
           '<td style="text-align:right;color:var(--gold2);font-weight:600">' + r.after + ' ' + tn.unit + '</td></tr>';
    });
    h += '</tbody></table>';
    var minus = g['new'].concat(g.change).filter(function(r){ return r.delta < 0 });
    if (minus.length) h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px;line-height:1.7">' +
      '其中 ' + minus.length + ' 位是往下扣的——他們目前的' + tn.n + '比這份資料多。' +
      '如果那是新系統剛賣出的方案，扣掉就不見了，執行前先確認。</div>';
    if (willWrite > 300) h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:6px">畫面只列前 300 筆，執行時會全部寫入。</div>';
    h += '<div class="row" style="margin-top:14px">' +
         '<button class="btn btn-gold" onclick="mbImpRun()">確認寫入 ' + willWrite + ' 筆</button></div>';
  } else {
    h += '<div class="muted" style="font-size:var(--fs-md)">沒有需要寫入的資料。' +
         (g.same.length ? '這批已經匯過了，數字都一樣。' : '') + '</div>';
  }
  h += '</div>';
  return h;
}

/* 把畫面上四個欄位同步到全域變數。
   檢查資料和撤銷都要先呼叫，不然拿到的是上一次的值（或空的）。
   欄位不存在時保留原值，不要覆蓋成空字串。 */
function mbImpSync(){
  var b  = document.getElementById('mb-imp-batch');
  var r  = document.getElementById('mb-imp-raw');
  var t  = document.getElementById('mb-imp-type');
  var md = document.getElementById('mb-imp-mode');
  if (t)  mbImpType = t.value;
  if (md) mbImpMode = md.value;
  if (b)  mbImpBatch = b.value.trim();
  if (r)  mbImpRaw   = r.value;
}

function mbImpGo(){
  mbImpSync();
  if (!mbImpBatch) { alert('請先填批次名稱，之後要撤銷或重跑都靠它'); return }
  if (!mbImpRaw.trim()) { alert('請貼上資料'); return }
  mbImpAnalyze();
}
/* ══════════════════════════════════════════════════════════
   會員編輯：改資料、調餘額、展延效期、刪紀錄
   直接接在 member.js 後面（同一個檔案的尾端），共用 mbList /
   mbf / mbSum / mbModal / mbNorm / mbEsc / mbNow。

   原則跟原本一樣：餘額不直接覆寫，一律寫 ledger 再重算 cache。
   手動動的紀錄都帶 manual:true，明細頁上跟系統自動產生的分開顯示。
   ══════════════════════════════════════════════════════════ */

/* 誰能動：改資料 admin 以上，動錢 owner。沒有 can() 就全開（本機測試用） */
function mbCanEdit(){ return (typeof can === 'function') ? can('sellPlan') : true }
function mbCanMoney(){ return (typeof can === 'function') ? (can('owner') || can('sellPlan')) : true }
function mbWho(){
  if (typeof ME !== 'undefined' && ME && ME.displayName) return ME.displayName;
  if (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) return CURRENT_USER;
  return 'admin';
}
function mbStamp(){ return mbNow().replace(/[-:.TZ]/g, '').slice(0, 14) }

/* ══ 1. 編輯基本資料（姓名／備註／電話）════════════════════
   電話是主鍵，改電話＝把整包資料搬到新的 key，再刪掉舊的。
   LINE 綁定也要一起搬，不然客人端 LIFF 會查不到自己。 */
function mbEditInfo(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  if (!mbCanEdit()) { alert('沒有編輯權限'); return }

  var h = '<h3 style="margin:0 0 2px">編輯會員資料</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' + m.phone + '</div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>姓名</label>' +
       '<input id="mb-e-name" value="' + mbEsc(m.name || '') + '"></div>';
  h += '<div class="fg" style="margin-bottom:12px"><label>備註</label>' +
       '<input id="mb-e-note" value="' + mbEsc(m.note || '') + '"></div>';
  h += mbStoreSelect('mb-e-store', mbStoreOf(m));
  /* 會員期限（2026-11-12）：匯入的老會員沒有期限，在這裡手動填 */
  var ee = mbExpEff(m);
  h += '<div class="fg" style="margin-bottom:12px"><label>會員期限（不填＝不設期限）</label>' +
       '<input id="mb-e-exp" type="date" value="' + (ee.date || '') + '">' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-top:6px;line-height:1.7">' +
       (ee.src === 'plan' ? '現在這個日期是照賣方案的效期帶出來的，改了就以你填的為準。' : '過期只會標紅提醒，不會擋核銷、不會動點數。') +
       '</div></div>';
  /* 作品島只開放給會員；沒有點數堂數的固定學員，勾這個也能搬進去（2026-10-05） */
  h += '<label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:12px;font-size:var(--fs-sm);cursor:pointer">' +
       '<input type="checkbox" id="mb-e-isl"' + (m.islandOk ? ' checked' : '') + ' style="margin-top:3px">' +
       '<span>🏝 沒有點數／堂數也能進作品島<br><span class="muted" style="font-size:var(--fs-xs)">固定學員用；不影響扭蛋獎池和點數</span></span></label>';

  h += '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">' +
       '<div class="fg"><label>換手機號碼（客人換號才填，平常留空）</label>' +
       '<input id="mb-e-phone" inputmode="numeric" placeholder="留空＝不換號" autocomplete="off"></div>' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px;line-height:1.7">' +
       '換號會把餘額、消費紀錄、LINE 綁定整包搬到新號碼，舊號碼從名單消失。' +
       '新號碼不能是別人已經在用的。</div></div>';

  h += '<div id="mb-e-err" style="color:var(--red);font-size:var(--fs-sm);margin:12px 0 0"></div>';
  h += '<div class="row" style="margin-top:14px;gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
       '<button class="btn btn-gold" style="flex:2" id="mb-e-ok" onclick="mbSaveInfo(\'' + phone + '\')">儲存</button></div>';
  mbModal(h);
}

async function mbSaveInfo(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var err  = document.getElementById('mb-e-err');
  var name = (document.getElementById('mb-e-name') || {}).value || '';
  var note = (document.getElementById('mb-e-note') || {}).value || '';
  var np   = mbNorm((document.getElementById('mb-e-phone') || {}).value || '');
  var isl  = !!(document.getElementById('mb-e-isl') || {}).checked;
  name = name.trim(); note = note.trim();
  var store = (document.getElementById('mb-e-store') || {}).value || mbStoreOf(m);
  var expIn = (document.getElementById('mb-e-exp') || {}).value || '';
  var expOld = mbExpEff(m);
  var expChg = expIn !== (expOld.date || '');
  if (expChg && !expIn && expOld.src === 'plan'){
    err.textContent = '這個期限是方案效期帶出來的，不能清空；要改請直接填新的日期。'; return;
  }

  if (np){
    if (np.length < 8) { err.textContent = '新手機號碼看起來不完整。'; return }
    if (np === phone)  { err.textContent = '新號碼跟原本一樣，不用換。'; return }
    if (mbList.some(function(x){ return x.phone === np })){
      var o = mbList.find(function(x){ return x.phone === np });
      err.textContent = '這支號碼已經是會員了：' + (o.name || '未填姓名') + '，請先確認是不是同一個人。';
      return;
    }
    if (!confirm('確定把 ' + phone + ' 換成 ' + np + ' 嗎？\n\n' +
                 '餘額、' + Object.keys(m.ledger || {}).length + ' 筆消費紀錄和 LINE 綁定會一起搬過去，' +
                 '舊號碼會被刪除。')) return;
  }

  var btn = document.getElementById('mb-e-ok');
  if (btn) { btn.disabled = true; btn.textContent = '儲存中…'; }

  try {
    if (!np){
      await staffDb(mbf('/members/' + phone + '/name.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(name) });
      await staffDb(mbf('/members/' + phone + '/note.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(note) });
      if (isl !== !!m.islandOk)
        await staffDb(mbf('/members/' + phone + '/islandOk.json'), { method:'PUT',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify(isl ? { by: mbWho(), at: mbNow() } : null) });
      if (expChg) await mbExpWrite(m, expIn, '手動設定');
      if (store !== mbStoreOf(m))
        await staffDb(mbf('/members/' + phone + '/store.json'), { method:'PUT',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify(store) });
      m.name = name; m.note = note; m.islandOk = isl; m.store = store;
    } else {
      /* 整包搬家：先把原始資料抓下來，改掉 phone，寫到新 key */
      var full = await staffMember(phone);
      if (!full) throw new Error('讀不到原本的會員資料，先不搬家');
      full.phone = np; full.name = name; full.note = note; full.store = store;
      if (isl) full.islandOk = full.islandOk || { by: mbWho(), at: mbNow() }; else delete full.islandOk;
      if (expChg){ full.expiry = expIn || null; full.expiryAt = mbNow(); full.expiryBy = mbWho(); }
      full.phoneHistory = (full.phoneHistory || []).concat([
        { from: phone, to: np, at: mbNow(), by: mbWho() }
      ]);
      await staffDb(mbf('/members/' + np + '.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(full) });

      /* LINE 綁定改指到新號碼 */
      try {
        var idx = await (await staffDb(mbf('/lineIndex.json'))).json() || {};
        for (var uid in idx){
          if (idx[uid] === phone){
            await staffDb(mbf('/lineIndex/' + uid + '.json'), { method:'PUT',
              headers:{'Content-Type':'application/json'}, body: JSON.stringify(np) });
          }
        }
      } catch(e){}

      await staffDb(mbf('/members/' + phone + '.json'), { method:'DELETE' });
      /* 客戶標記（過敏、要留意）跟著新電話走 */
      try { await staffApi('/staff/marks/set', { phone: phone, to: np }) }
      catch(e){ alert('會員資料已經搬好，但客戶標記沒跟著搬：' + e.message + '\n請到今日排課重新標一次。') }
      m.phone = np; m.name = name; m.note = note; m.store = store;
      mbOpenPhone = np;
    }
  } catch(e){
    if (err) err.textContent = '儲存失敗：' + e.message;
    if (btn) { btn.disabled = false; btn.textContent = '儲存' }
    return;
  }
  mbClose();
  await mbLoad(1);
  renderMember();
}

/* ══ 2. 調整餘額 ════════════════════════════════════════
   跟紙本對不起來、核銷扣錯、匯入有落差都走這裡。
   寫成獨立一筆 ledger，原因必填，加總自動生效。 */
var MB_ADJ_TYPES = [
  { k:'points',   n:'點數',      u:'點' },
  { k:'sessions', n:'堂數',      u:'堂' },
  { k:'bonus',    n:'紅利',      u:'點' },
  { k:'voucher',  n:'表框折價金', u:'元' }
];

function mbAdjust(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  if (!mbCanMoney()) { alert('沒有調整餘額的權限'); return }
  var sum = mbSum(m.ledger);

  var h = '<h3 style="margin:0 0 2px">調整餘額</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' +
    mbEsc(m.name || '（未填姓名）') + '　' + m.phone + '</div>';

  h += '<div class="entry-log" style="margin-bottom:14px"><div class="row" style="gap:28px">' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">點數</div><div style="font-size:var(--fs-xl)">' + sum.points.toLocaleString() + '</div></div>' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">堂數</div><div style="font-size:var(--fs-xl)">' + sum.sessions + '</div></div>' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">紅利</div><div style="font-size:var(--fs-xl)">' + sum.bonus + '</div></div>' +
    '<div><div class="muted" style="font-size:var(--fs-sm)">折價金</div><div style="font-size:var(--fs-xl)">' + sum.voucher.toLocaleString() + '</div></div>' +
    '</div></div>';

  h += '<div class="form-grid" style="margin-bottom:12px">';
  h += '<div class="fg"><label>調整哪一種</label><select id="mb-a-type" onchange="mbAdjPreview(\'' + phone + '\')">' +
       MB_ADJ_TYPES.map(function(t){ return '<option value="' + t.k + '">' + t.n + '</option>' }).join('') +
       '</select></div>';
  h += '<div class="fg"><label>怎麼填</label><select id="mb-a-mode" onchange="mbAdjPreview(\'' + phone + '\')">' +
       '<option value="delta">增減（填 -520 就是扣 520）</option>' +
       '<option value="target">改成這個數字（系統自動算差額）</option>' +
       '</select></div>';
  h += '<div class="fg"><label>數字</label>' +
       '<input id="mb-a-qty" type="number" step="0.5" placeholder="可填小數與負數" oninput="mbAdjPreview(\'' + phone + '\')"></div>';
  h += '</div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>原因（必填，會留在明細上）</label>' +
       '<input id="mb-a-why" placeholder="例：與紙本核對，8/5 核銷多扣一堂"></div>';

  h += '<div id="mb-a-prev" class="info-box" style="margin-bottom:12px">填了數字會顯示結果</div>';
  h += '<div id="mb-a-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:10px"></div>';
  h += '<div class="row" style="gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
       '<button class="btn btn-gold" style="flex:2" id="mb-a-ok" onclick="mbAdjSave(\'' + phone + '\')">確認調整</button></div>';
  mbModal(h);
}

function mbAdjCalc(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  var t = (document.getElementById('mb-a-type') || {}).value || 'points';
  var mode = (document.getElementById('mb-a-mode') || {}).value || 'delta';
  var raw = (document.getElementById('mb-a-qty') || {}).value;
  var now = mbSum(m.ledger)[t] || 0;
  if (raw === '' || raw == null || isNaN(+raw)) return null;
  var q = +raw;
  var delta = (mode === 'target') ? (q - now) : q;
  var info = MB_ADJ_TYPES.filter(function(x){ return x.k === t })[0];
  return { type:t, unit:info.u, label:info.n, now:now, delta:delta, after:now + delta };
}

function mbAdjPreview(phone){
  var box = document.getElementById('mb-a-prev');
  if (!box) return;
  var c = mbAdjCalc(phone);
  if (!c) { box.innerHTML = '填了數字會顯示結果'; return }
  if (c.delta === 0) { box.innerHTML = '數字沒有變化，不會寫入任何紀錄。'; return }
  box.innerHTML = c.label + '：<b>' + c.now.toLocaleString() + '</b> → <b style="color:var(--gold2)">' +
    c.after.toLocaleString() + '</b> ' + c.unit +
    '<br><span class="muted" style="font-size:var(--fs-sm)">這次寫入 ' +
    (c.delta > 0 ? '+' : '') + c.delta.toLocaleString() + ' ' + c.unit + '</span>' +
    (c.after < 0 ? '<br><span style="color:var(--gold2);font-size:var(--fs-sm)">調整後是負的——如果客人真的用超過了，這樣是對的。</span>' : '');
}

async function mbAdjSave(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var err = document.getElementById('mb-a-err');
  var c = mbAdjCalc(phone);
  if (!c) { err.textContent = '請填數字。'; return }
  if (c.delta === 0) { err.textContent = '數字沒有變化，不用調整。'; return }
  var why = ((document.getElementById('mb-a-why') || {}).value || '').trim();
  if (!why) { err.textContent = '請填原因，這筆會留在明細上給之後的人看。'; return }

  /* 2026-11-17 大熊：紅利只有會員能兌換使用。非會員（沒點數、沒堂數、沒有非扭蛋的有效票券）扣紅利先提醒 */
  if (c.type === 'bonus' && c.delta < 0) {
    var s0 = mbSum(m.ledger), td = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    var tk = Array.isArray(m.tickets) ? m.tickets : [];
    var isMem = (+s0.points > 0) || (+s0.sessions > 0) || tk.some(function(t){ return t && t.src !== 'gacha' && +t.qty > 0 && !(t.expiry && String(t.expiry).replace(/\//g, '-') < td) });
    if (!isMem && !confirm('這位目前是非會員：紅利限會員兌換使用。\n\n（如果是紅利到期收回、或修正錯誤，可以按確定繼續）\n\n確定要扣他的紅利嗎？')) return;
    var fz = isMem ? mbFrozenTo(m) : '';
    if (fz && !confirm('這位的會員期限到了，帳戶凍結中，紅利要續約才能用（保留到 ' + fz + '）。\n\n（如果是修正錯誤，可以按確定繼續）\n\n確定要扣他的紅利嗎？')) return;
  }
  /* 金額大的多問一次，避免手滑多打一個零 */
  var big = (c.type === 'points' || c.type === 'voucher') ? 3000 : 10;
  if (Math.abs(c.delta) >= big){
    if (!confirm('這是一筆比較大的調整：\n\n' + c.label + ' ' +
                 (c.delta > 0 ? '+' : '') + c.delta.toLocaleString() + ' ' + c.unit + '\n' +
                 c.now.toLocaleString() + ' → ' + c.after.toLocaleString() + '\n\n原因：' + why +
                 '\n\n確定嗎？')) return;
  }

  var btn = document.getElementById('mb-a-ok');
  if (btn) { btn.disabled = true; btn.textContent = '寫入中…'; }

  var key = 'adj_' + mbStamp() + '_' + c.type;
  var body = { at: mbNow(), by: mbWho(), delta: c.delta, type: c.type,
               reason: why, manual: true };
  try {
    await staffDb(mbf('/members/' + phone + '/ledger/' + key + '.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    m.ledger[key] = body;
    var sum = mbSum(m.ledger);
    await staffDb(mbf('/members/' + phone + '/cache.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(sum) });
    m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
  } catch(e){
    if (err) err.textContent = '寫入失敗：' + e.message;
    if (btn) { btn.disabled = false; btn.textContent = '確認調整' }
    return;
  }
  mbDetail(phone);
  if (typeof mbDrawHits === 'function') mbDrawHits();
}

/* ══ 3. 展延效期 ════════════════════════════════════════
   效期寫在賣方案那筆 ledger 的 expiry 上。展延不覆蓋原本的，
   另外寫 expiryNew，並把每次展延累加在 extends 裡，看得出延過幾次。 */
function mbExtend(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  if (!mbCanEdit()) { alert('沒有展延權限'); return }
  /* 暫停＋展延共 6 個月額度（2026-11-12）。用完就鎖，要更正日期走「編輯資料」。 */
  var left = mbExtLeft(m);
  if (left < 1){
    alert('這位會員的暫停／展延額度（共 ' + MB_EXT_MAX + ' 個月）已經用完，不能再展延。\n期限到了沒用完就過期。');
    return;
  }
  var eff = mbExpEff(m);
  if (!eff.date){ alert('這位會員還沒有期限。\n請先按「編輯資料」填會員期限。'); return }
  var mon0 = Math.min(3, left);
  var h0 = '<h3 style="margin:0 0 2px">展延效期</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' +
    mbEsc(m.name || '（未填姓名）') + '　' + m.phone + '</div>' +
    '<div class="info-box" style="margin-bottom:12px;line-height:1.8">會員期限：' + eff.date + ' → <b>' + mbAddMonths(eff.date, mon0) + '</b>（展延 ' + mon0 + ' 個月）<br>' +
    '<span class="muted" style="font-size:var(--fs-xs)">暫停＋展延共 ' + MB_EXT_MAX + ' 個月額度，已用 ' + (+m.extUsed || 0) + ' 個月。' +
    (left - mon0 > 0 ? '這次之後還能再延 ' + (left - mon0) + ' 個月。' : '這次之後就不能再暫停、不能再展延。') + '</span></div>' +
    '<div class="fg" style="margin-bottom:12px"><label>原因（必填）</label>' +
    '<input id="mb-x-why" placeholder="例：客人懷孕停課三個月"></div>' +
    '<div id="mb-x-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:10px"></div>' +
    '<div class="row" style="gap:8px">' +
    '<button class="btn" style="flex:1" onclick="mbDetail(\'' + phone + '\')">取消</button>' +
    '<button class="btn btn-gold" style="flex:2" id="mb-x-ok" onclick="mbExtendMember(\'' + phone + '\',' + mon0 + ')">確認展延 ' + mon0 + ' 個月</button></div>';
  mbModal(h0);
  return;

  /* ↓ 舊的「挑一筆方案紀錄來延」做法，改成上面的會員期限展延後不再走到這裡，先留著備查 */
  var rows = Object.keys(m.ledger || {}).map(function(k){
    return Object.assign({ _k: k }, m.ledger[k]);
  }).filter(function(r){ return r.expiry || r.expiryNew });
  if (!rows.length){ alert('這位會員沒有方案效期的紀錄。\n要改會員期限，請按「編輯資料」直接填日期。'); return }
  rows.sort(function(a, b){ return String(b.at || '') < String(a.at || '') ? -1 : 1 });

  var h = '<h3 style="margin:0 0 2px">展延效期</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' +
    mbEsc(m.name || '（未填姓名）') + '　' + m.phone + '</div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>要延哪一筆</label><select id="mb-x-key">';
  rows.forEach(function(r){
    var cur = r.expiryNew || r.expiry;
    var n = (r.extends || []).length;
    h += '<option value="' + r._k + '">' + mbEsc(r.planName || r.reason || '方案') +
         '　到期 ' + cur + (n ? '（已延 ' + n + ' 次）' : '') + '</option>';
  });
  h += '</select></div>';

  h += '<div class="form-grid" style="margin-bottom:12px">' +
       '<div class="fg"><label>延長幾個月</label><input id="mb-x-mon" type="number" min="1" step="1" value="3"></div>' +
       '<div class="fg"><label>或直接指定到期日</label><input id="mb-x-date" type="date" placeholder="填了就以這個為準"></div>' +
       '</div>';
  h += '<div class="fg" style="margin-bottom:12px"><label>原因（必填）</label>' +
       '<input id="mb-x-why" placeholder="例：客人懷孕停課三個月"></div>';
  h += '<div id="mb-x-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:10px"></div>';
  h += '<div class="row" style="gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbClose()">取消</button>' +
       '<button class="btn btn-gold" style="flex:2" id="mb-x-ok" onclick="mbExtendSave(\'' + phone + '\')">確認展延</button></div>';
  mbModal(h);
}

async function mbExtendMember(phone, mon){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var err = document.getElementById('mb-x-err');
  var why = ((document.getElementById('mb-x-why') || {}).value || '').trim();
  if (!why) { err.textContent = '請填展延原因。'; return }
  if (mon > mbExtLeft(m)) { err.textContent = '額度不夠，不能再展延。'; return }
  var cur = mbExpEff(m).date, next = mbAddMonths(cur, mon), used = (+m.extUsed || 0) + mon;
  if (!next) { err.textContent = '原本的期限格式怪怪的（' + cur + '），請到「編輯資料」重填。'; return }
  if (!confirm('確認展延？\n\n' + (m.name || phone) + '\n會員期限：' + cur + ' → ' + next + '\n\n原因：' + why +
               (used >= MB_EXT_MAX ? '\n\n⚠ 額度用完，之後不能再暫停、不能再展延。' : ''))) return;
  var btn = document.getElementById('mb-x-ok');
  if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  try {
    var now = mbNow();
    await mbPatch(phone, { expiry: next, expiryAt: now, expiryBy: mbWho(), extUsed: used });
    m.expiry = next; m.expiryAt = now; m.extUsed = used;
    await mbNoteEntry(m, 'extend', '效期展延 ' + mon + ' 個月：' + cur + ' → ' + next +
      (used >= MB_EXT_MAX ? '，額度用完不能再延' : '') + '（' + why + '）');
  } catch(e){
    if (err) err.textContent = '展延失敗：' + e.message;
    if (btn) { btn.disabled = false; btn.textContent = '確認展延 ' + mon + ' 個月' }
    return;
  }
  mbDetail(phone);
  if (typeof mbDrawHits === 'function') mbDrawHits();
}

async function mbExtendSave(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var err = document.getElementById('mb-x-err');
  var k   = (document.getElementById('mb-x-key') || {}).value;
  var mon = +((document.getElementById('mb-x-mon') || {}).value || 0);
  var fix = (document.getElementById('mb-x-date') || {}).value || '';
  var why = ((document.getElementById('mb-x-why') || {}).value || '').trim();
  var r = m.ledger[k];
  if (!r) { err.textContent = '找不到這筆紀錄。'; return }
  if (!why) { err.textContent = '請填展延原因。'; return }

  var cur = r.expiryNew || r.expiry;
  var next;
  if (fix) next = fix;
  else {
    if (!mon || mon < 1) { err.textContent = '請填要延幾個月，或直接指定到期日。'; return }
    var d = new Date(cur + 'T00:00:00');
    if (isNaN(d.getTime())) { err.textContent = '原本的到期日格式怪怪的（' + cur + '），請直接指定新日期。'; return }
    d.setMonth(d.getMonth() + mon);
    next = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  if (next <= cur){ err.textContent = '新的到期日要比原本的 ' + cur + ' 晚。'; return }

  var log = (r.extends || []).concat([{ from: cur, to: next, at: mbNow(), by: mbWho(), reason: why }]);
  if (!confirm('確認展延？\n\n' + (r.planName || r.reason || '方案') + '\n' +
               cur + ' → ' + next + '\n這是第 ' + log.length + ' 次展延\n\n原因：' + why)) return;

  var btn = document.getElementById('mb-x-ok');
  if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  try {
    await staffDb(mbf('/members/' + phone + '/ledger/' + k + '/expiryNew.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(next) });
    await staffDb(mbf('/members/' + phone + '/ledger/' + k + '/extends.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(log) });
    r.expiryNew = next; r.extends = log;
    /* extends 只是掛在原本那筆賣方案紀錄底下，客人端「最近使用紀錄」
       只認有獨立 at/type/delta/reason 的紀錄，看不到這個——
       另外補寫一筆 delta:0 的紀錄，客人才看得到展延這件事。 */
    var now2 = mbNow(), stamp2 = now2.replace(/[-:.TZ]/g, '').slice(0, 14);
    var exKey = 'extend_' + stamp2;
    var exEntry = { at: now2, by: mbWho(), type: 'expiry', delta: 0,
      reason: (r.planName || r.reason || '方案') + '效期展延：' + cur + ' → ' + next + '（' + why + '）',
      bookingKey: k };
    await staffDb(mbf('/members/' + phone + '/ledger/' + exKey + '.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(exEntry) });
    m.ledger[exKey] = exEntry;
  } catch(e){
    if (err) err.textContent = '展延失敗：' + e.message;
    if (btn) { btn.disabled = false; btn.textContent = '確認展延' }
    return;
  }
  mbDetail(phone);
}

/* ══ 3-2. 會員期限寫入＋暫停（2026-11-12）════════════════
   期限一律寫 members/{phone}/expiry，同時補一筆 delta:0 的紀錄，
   點數明細和客人端都看得到「誰、什麼時候、改成哪一天」。 */
async function mbPatch(phone, obj){
  var r = await staffDb(mbf('/members/' + phone + '.json'), { method:'PATCH',
    headers:{'Content-Type':'application/json'}, body: JSON.stringify(obj) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
async function mbNoteEntry(m, prefix, reason){
  var now = mbNow(), key = prefix + '_' + now.replace(/[-:.TZ]/g, '').slice(0, 14);
  var e = { at: now, by: mbWho(), type: 'expiry', delta: 0, reason: reason };
  var r = await staffDb(mbf('/members/' + m.phone + '/ledger/' + key + '.json'), { method:'PUT',
    headers:{'Content-Type':'application/json'}, body: JSON.stringify(e) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  m.ledger = m.ledger || {}; m.ledger[key] = e;
}
async function mbExpWrite(m, date, why){
  var old = mbExpEff(m).date, now = mbNow();
  await mbPatch(m.phone, { expiry: date || null, expiryAt: date ? now : null, expiryBy: date ? mbWho() : null });
  m.expiry = date || ''; m.expiryAt = date ? now : '';
  await mbNoteEntry(m, 'exp', '會員期限：' + (old || '未設定') + ' → ' + (date || '不設期限') + '（' + why + '）');
}

/* 限制時段（2026-12-28 大熊）：這位客人每月只看得到幾個時段，其他在他的預約頁都顯示額滿。
   伺服器 /staff/slotlimit 算、存 members/{phone}/slotLimit。同事在後台登記不受限。不寫進點數明細，那邊客人自己看得到。 */
var mbSl = null;
async function mbSlCall(b){
  var sl = mbSl, j = await staffApi('/staff/slotlimit', Object.assign({ phone: sl.phone }, b));
  if (!j || !j.ok) throw new Error((j && j.error) || '沒有連上');
  sl.d = j;
  var m = mbList.find(function(x){ return x.phone === sl.phone });
  if (m) m.slotLimit = j.lim;
}
async function mbSlot(phone){
  if (!mbCanEdit()) { alert('沒有限制時段的權限'); return }
  mbSl = { phone: phone, i: 0, d: null, busy: false };
  mbModal('<h3 style="margin:0">讀取中…</h3>');
  try { await mbSlCall({ op: 'get' }) } catch(e){ alert('讀不到：' + e.message); mbDetail(phone); return }
  mbSlDraw();
}
function mbSlDraw(){
  var d = mbSl.d, mo = d.months[mbSl.i], on = {}, days = {}, W = '日一二三四五六';
  var m = mbList.find(function(x){ return x.phone === mbSl.phone }) || {};
  mo.on.forEach(function(k){ on[k] = 1 });
  mo.all.concat(mo.on.filter(function(k){ return mo.all.indexOf(k) < 0 })).forEach(function(k){ var x = k.slice(2, 12); (days[x] = days[x] || []).push(k) });
  var h = '<h3 style="margin:0 0 4px">限制時段・' + mbEsc(m.name || mbSl.phone) + '</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);line-height:1.7;margin-bottom:10px">' + (d.lim ? '<b style="color:var(--red)">限制中。</b>' : '<b>還沒開始限制，按「儲存」才會生效。</b>') +
    '客人只看得到有打勾的時段，其他都顯示額滿。同事在後台登記不受限。</div>' +
    '<div class="row" style="gap:8px;margin-bottom:10px"><div class="fg" style="width:110px"><label>每月幾個</label><input id="mb-sl-n" type="number" min="1" max="60" value="' + (+d.n || 12) + '"></div>' +
    '<div class="fg" style="flex:1"><label>原因（只有同事看得到）</label><input id="mb-sl-why" maxlength="100" value="' + mbEsc((d.lim && d.lim.why) || '') + '"></div></div><div class="row" style="gap:6px;margin-bottom:8px">' +
    d.months.map(function(x, i){ return '<button class="store-btn' + (i === mbSl.i ? ' active' : '') + '" onclick="mbSlGo(' + i + ')">' + (+x.ym.slice(5)) + ' 月</button>' }).join('') + '</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:6px">這個月開 <b id="mb-sl-c">' + mo.on.length + '</b> 個（' + (mo.custom ? '你們自己挑的，「每月幾個」不會動到這個月' : '系統自動挑的') + '）</div><div style="max-height:40vh;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:4px 10px">' +
    Object.keys(days).sort().filter(function(x){ return x >= d.today }).map(function(x){
      return '<div style="padding:6px 0;border-bottom:1px solid var(--border)"><b>' + x.slice(5) + '（' + W[new Date(x).getDay()] + '）</b><div class="row" style="gap:4px 12px;flex-wrap:wrap">' +
        days[x].map(function(k){ return '<label style="white-space:nowrap;font-size:var(--fs-sm);padding:4px 0"><input type="checkbox" class="mb-sl-k" style="width:auto;margin-right:4px" value="' + mbEsc(k) + '"' + (on[k] ? ' checked' : '') + ' onchange="mbSlTick()">' + (k[0] === 'g' ? '國圖 ' : '旗艦 ') + k.slice(13) + '</label>' }).join('') + '</div></div>';
    }).join('') + '</div><div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><button class="btn" style="flex:1" onclick="mbDetail(\'' + mbSl.phone + '\')">返回</button>' +
    (mo.custom ? '<button class="btn" style="flex:1;min-width:110px" onclick="mbSlSave(\'auto\')">改回自動挑</button>' : '') +
    (d.lim ? '<button class="btn" style="flex:1;min-width:110px" onclick="mbSlSave(\'clear\')">解除限制</button>' : '') +
    '<button class="btn btn-gold" style="flex:2;min-width:110px" onclick="mbSlSave()">儲存</button></div>';
  mbSl.dirty = 0;
  mbModal(h);
}
function mbSlTick(){
  mbSl.dirty = 1;
  var gone = mbSl.d.months[mbSl.i].on.filter(function(k){ return k.slice(2, 12) < mbSl.d.today }).length;
  document.getElementById('mb-sl-c').textContent = gone + document.querySelectorAll('.mb-sl-k:checked').length;
}
/* 換月份：有改過就先存，勾選才不會不見 */
async function mbSlGo(i){
  if (mbSl.busy) return;
  var d = mbSl.d, chg = mbSl.dirty || +document.getElementById('mb-sl-n').value !== (+d.n || 12) || document.getElementById('mb-sl-why').value !== ((d.lim && d.lim.why) || '');
  if (chg) { if (!confirm('這頁有改過還沒儲存。要先存起來再換月份嗎？')) return; if (!await mbSlSave()) return }
  mbSl.i = i; mbSlDraw();
}
async function mbSlSave(how){
  if (mbSl.busy) return;
  var mo = mbSl.d.months[mbSl.i], b = { op: 'save', n: +document.getElementById('mb-sl-n').value, why: document.getElementById('mb-sl-why').value };
  if (how === 'clear') { if (!confirm('要解除限制嗎？他會看到全部的時段。')) return; b = { op: 'clear' } }
  else if (how === 'auto') { b.ym = mo.ym; b.pick = null }
  else if (mbSl.dirty) {   /* 有動過勾選才算手動挑；這個月已經過去的日子沒列出來，原樣留著 */
    b.ym = mo.ym;
    b.pick = mo.on.filter(function(k){ return k.slice(2, 12) < mbSl.d.today }).concat([].map.call(document.querySelectorAll('.mb-sl-k:checked'), function(x){ return x.value }));
  }
  mbSl.busy = true;
  var cur = mbSl;
  try { await mbSlCall(b); if (mbSl !== cur || !document.getElementById('mb-sl-n')) return; mbSlDraw(); if (typeof mbDrawHits === 'function') mbDrawHits(); return true }
  catch(e){ alert('沒有存成功：' + e.message) }
  finally { cur.busy = false }
}

var mbPausePhone = '';
function mbPause(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  mbPausePhone = phone;
  if (!mbCanEdit()) { alert('沒有暫停會員的權限'); return }
  var h = '<h3 style="margin:0 0 2px">會員暫停</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' +
    mbEsc(m.name || '（未填姓名）') + '　' + m.phone + '</div>';

  if (mbPauseOn(m)){
    var p = m.pause;
    h += '<div class="info-box" style="margin-bottom:14px;line-height:1.8">⏸ 目前暫停中：' + p.from + ' ～ ' + p.until +
         '（' + p.months + ' 個月）<br>' +
         (p.extended ? '期限已經順延：' + (p.expFrom || '—') + ' → ' + (p.expTo || '—') : '期限不順延，維持 ' + (mbExpEff(m).date || '未設定')) +
         (p.reason ? '<br>原因：' + mbEsc(p.reason) : '') +
         '<br><span class="muted" style="font-size:var(--fs-xs)">' + mbEsc(p.by || '') + '　' + mbFmtAt(p.at) + '</span></div>' +
         '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:12px;line-height:1.7">' +
         '客人提早回來就按「解除暫停」。已經順延的期限不會收回，要改請到「編輯資料」。' +
         '時間到了會自動解除，不用特別來按。</div>' +
         '<div id="mb-p-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:10px"></div>' +
         '<div class="row" style="gap:8px">' +
         '<button class="btn" style="flex:1" onclick="mbDetail(\'' + phone + '\')">返回</button>' +
         '<button class="btn btn-gold" style="flex:2" id="mb-p-ok" onclick="mbPauseEnd(\'' + phone + '\')">解除暫停</button></div>';
    mbModal(h); return;
  }

  var cur = mbExpEff(m).date, left = mbExtLeft(m);
  if (left < 3){
    alert('這位會員的暫停／展延額度（共 ' + MB_EXT_MAX + ' 個月）已經用完，不能再暫停。\n期限到了沒用完就過期。');
    return;
  }
  h += '<div class="fg" style="margin-bottom:12px"><label>暫停多久</label>' +
       '<label style="display:flex;gap:8px;align-items:flex-start;margin:6px 0;cursor:pointer">' +
       '<input type="radio" name="mb-p-mon" value="3" checked onchange="mbPausePreview()" style="margin-top:4px">' +
       '<span>暫停 3 個月<br><span class="muted" style="font-size:var(--fs-xs)">會員期限順延 3 個月' +
       (left >= 6 ? '，之後還可以再展延 3 個月' : '（這是最後 3 個月額度，之後不能再延）') + '</span></span></label>' +
       '<label style="display:flex;gap:8px;align-items:flex-start;margin:6px 0;cursor:' + (left >= 6 ? 'pointer' : 'not-allowed') + (left >= 6 ? '' : ';opacity:.5') + '">' +
       '<input type="radio" name="mb-p-mon" value="6"' + (left >= 6 ? '' : ' disabled') + ' onchange="mbPausePreview()" style="margin-top:4px">' +
       '<span>暫停 6 個月<br><span class="muted" style="font-size:var(--fs-xs)">' +
       (left >= 6 ? '會員期限順延 6 個月，之後不能再暫停、不能再展延，到期沒用完就過期'
                  : '已經用過 ' + m.extUsed + ' 個月額度，不能選 6 個月') + '</span></span></label></div>';
  h += '<div class="form-grid" style="margin-bottom:12px">' +
       '<div class="fg"><label>從哪一天開始停</label><input id="mb-p-from" type="date" value="' + mbTktToday() + '" oninput="mbPausePreview()"></div>' +
       '<div class="fg"><label>目前的會員期限' + (cur ? '' : '（還沒設定，請填）') + '</label><input id="mb-p-exp" type="date" value="' + (cur || '') + '" oninput="mbPausePreview()"></div>' +
       '</div>';
  h += '<div class="fg" style="margin-bottom:12px"><label>原因（選填）</label>' +
       '<input id="mb-p-why" placeholder="例：出國三個月"></div>';
  h += '<div id="mb-p-pre" class="info-box" style="margin-bottom:10px;line-height:1.8"></div>';
  h += '<div id="mb-p-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:10px"></div>';
  h += '<div class="row" style="gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbDetail(\'' + phone + '\')">取消</button>' +
       '<button class="btn btn-gold" style="flex:2" id="mb-p-ok" onclick="mbPauseSave(\'' + phone + '\')">確認暫停</button></div>';
  mbModal(h);
  mbPausePreview();
}
/* 讀表單、算出暫停到哪天和新的期限。有問題回 { err } */
function mbPauseCalc(){
  var r = document.querySelector('input[name="mb-p-mon"]:checked');
  var mon = r ? +r.value : 3;
  var from = (document.getElementById('mb-p-from') || {}).value || '';
  var exp  = (document.getElementById('mb-p-exp') || {}).value || '';
  if (!from) return { err: '請填從哪一天開始停。' };
  var until = mbAddMonths(from, mon);
  if (!exp) return { err: '這位會員還沒有期限。請先填「目前的會員期限」，才知道要順延到哪一天。' };
  return { mon: mon, from: from, until: until, exp: exp, extended: true, expTo: mbAddMonths(exp, mon) };
}
function mbPausePreview(){
  var box = document.getElementById('mb-p-pre'); if (!box) return;
  var c = mbPauseCalc();
  if (!c.err){ var pm = mbList.find(function(x){ return x.phone === mbPausePhone }); c.left = pm ? mbExtLeft(pm) - c.mon : 0; }
  if (c.err){ box.innerHTML = '<span class="muted">' + c.err + '</span>'; return }
  box.innerHTML = '暫停期間：<b>' + c.from + ' ～ ' + c.until + '</b><br>' +
    '會員期限：' + c.exp + ' → <b>' + c.expTo + '</b>' +
    (c.left ? '<br>之後還可以再展延 ' + c.left + ' 個月'
            : '<br><span style="color:var(--red);font-weight:700">⚠ 額度用完，之後不能再暫停、不能再展延。</span>') +
    '<br><span class="muted" style="font-size:var(--fs-xs)">暫停期間不會收到寵物餓了、聖誕樹亮燈這類提醒；預約、核銷照常可以做。</span>';
}
async function mbPauseSave(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m) return;
  var err = document.getElementById('mb-p-err');
  var c = mbPauseCalc();
  if (c.err){ err.textContent = c.err; return }
  if (c.mon > mbExtLeft(m)){ err.textContent = '額度只剩 ' + mbExtLeft(m) + ' 個月，不能停 ' + c.mon + ' 個月。'; return }
  var why = ((document.getElementById('mb-p-why') || {}).value || '').trim();
  var old = mbExpEff(m).date, used = (+m.extUsed || 0) + c.mon;
  if (!confirm('確認暫停？\n\n' + (m.name || phone) + '\n暫停 ' + c.mon + ' 個月：' + c.from + ' ～ ' + c.until + '\n' +
               '會員期限：' + c.exp + ' → ' + c.expTo + '\n' +
               (used >= MB_EXT_MAX ? '\n⚠ 額度用完，之後不能再暫停、不能再展延。' : '\n之後還可以再展延 ' + (MB_EXT_MAX - used) + ' 個月。'))) return;
  var btn = document.getElementById('mb-p-ok');
  if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  try {
    var now = mbNow();
    var p = { from: c.from, until: c.until, months: c.mon, extended: c.extended,
              expFrom: c.exp || '', expTo: c.expTo || '', at: now, by: mbWho(), reason: why };
    var patch = { pause: p, extUsed: used };
    if (c.expTo && c.expTo !== old){ patch.expiry = c.expTo; patch.expiryAt = now; patch.expiryBy = mbWho(); }
    await mbPatch(phone, patch);
    m.pause = p; m.extUsed = used;
    if (patch.expiry){ m.expiry = c.expTo; m.expiryAt = now; }
    await mbNoteEntry(m, 'pause', '會員暫停 ' + c.mon + ' 個月（' + c.from + ' ～ ' + c.until + '）：期限 ' +
      c.exp + ' → ' + c.expTo + (used >= MB_EXT_MAX ? '，額度用完不能再延' : '') + (why ? '（' + why + '）' : ''));
  } catch(e){
    if (err) err.textContent = '暫停失敗：' + e.message;
    if (btn) { btn.disabled = false; btn.textContent = '確認暫停' }
    return;
  }
  mbDetail(phone);
  if (typeof mbDrawHits === 'function') mbDrawHits();
}
async function mbPauseEnd(phone){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m || !m.pause) return;
  var err = document.getElementById('mb-p-err');
  if (!confirm('確認解除暫停？\n\n' + (m.name || phone) + ' 會恢復成一般會員，期限維持 ' + (mbExpEff(m).date || '未設定') + '。')) return;
  var btn = document.getElementById('mb-p-ok');
  if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  try {
    var now = mbNow();
    await mbPatch(phone, { 'pause/endedAt': now, 'pause/endedBy': mbWho() });
    m.pause.endedAt = now; m.pause.endedBy = mbWho();
    await mbNoteEntry(m, 'resume', '解除會員暫停（原訂停到 ' + m.pause.until + '）');
  } catch(e){
    if (err) err.textContent = '解除失敗：' + e.message;
    if (btn) { btn.disabled = false; btn.textContent = '解除暫停' }
    return;
  }
  mbDetail(phone);
  if (typeof mbDrawHits === 'function') mbDrawHits();
}

/* ══ 4. 刪掉單筆紀錄 ════════════════════════════════════
   誤登、重複登記用這個。刪掉之後餘額跟著變，所以要再確認一次。
   刪除本身也留一筆 log 在 members/{phone}/deletedLog。 */
async function mbDelLedger(phone, key){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m || !m.ledger[key]) return;
  if (!mbCanMoney()) { alert('沒有刪除紀錄的權限'); return }
  var r = m.ledger[key];
  var TYPE = { points:'點數', sessions:'堂數', bonus:'紅利', voucher:'折價金' };
  var d = +r.delta || 0;
  if (!confirm('要刪掉這一筆嗎？\n\n' + (TYPE[r.type] || r.type) + ' ' + (d > 0 ? '+' : '') + d.toLocaleString() +
               '\n' + (r.reason || '') + '\n' + String(r.at || '').slice(0,16).replace('T',' ') +
               (r.splitPeer && r.splitPeer.phone
                 ? '\n\n⚠ 這筆是「共用方案」的其中一份，刪掉不會自動處理其他人（' + mbSplitNames(mbSplitOthers(r)) +
                   '）的部分，要記得自己去對方帳上手動調整。'
                 : '') +
               '\n\n刪掉後餘額會跟著變，這個動作不能復原。')) return;
  try {
    var log = ((await staffMember(phone)) || {}).deletedLog || [];
    log = (Array.isArray(log) ? log : []).concat([
      { key: key, body: r, deletedAt: mbNow(), deletedBy: mbWho() }
    ]);
    await staffDb(mbf('/members/' + phone + '/deletedLog.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(log) });
    await staffDb(mbf('/members/' + phone + '/ledger/' + key + '.json'), { method:'DELETE' });
    delete m.ledger[key];
    var sum = mbSum(m.ledger);
    await staffDb(mbf('/members/' + phone + '/cache.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(sum) });
    m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
  } catch(e){ alert('刪除失敗：' + e.message); return }
  mbDetail(phone);
  if (typeof mbDrawHits === 'function') mbDrawHits();
}

/* ══ 4. 來源標記 ════════════════════════════════════════
   同樣是 +10 堂，用買的、活動送的、客訴補償的，意義完全不同。
   退費要不要算、業績要不要認、效期怎麼給，全看這個。
   所以來源獨立成一個欄位 src，不是塞在原因文字裡讓人用讀的——
   欄位可以掃、可以篩，文字只能一行一行看。

   舊資料沒有 src，用既有欄位推斷：有 planName 就是買的，
   imported 就是夯客帶過來的。推斷出來的標籤畫成半透明，
   提醒這是猜的，人確認過存一次才變實心。
   ═════════════════════════════════════════════════════════ */
var MB_SRC = [
  { k:'buy',      n:'購買',     bg:'#1F7A4D' },
  { k:'gift',     n:'贈送',     bg:'#B8860B' },
  { k:'event',    n:'活動加贈', bg:'#8A6D1F' },
  { k:'comp',     n:'補償',     bg:'#A33A32' },
  { k:'transfer', n:'轉讓',     bg:'#6b665e' },
  { k:'fix',      n:'校正',     bg:'#7a746a' },
  { k:'legacy',   n:'夯客帶入', bg:'#857e72' },
  { k:'backfill', n:'補登舊方案', bg:'#6B5B95' }
];
function mbSrcInfo(k){
  for (var i = 0; i < MB_SRC.length; i++) if (MB_SRC[i].k === k) return MB_SRC[i];
  return null;
}
function mbSrcOf(r){
  if (r && r.src) return r.src;
  if (r && r.imported) return 'legacy';
  if (r && r.planName) return 'buy';
  return '';
}
function mbSrcChip(r){
  var info = mbSrcInfo(mbSrcOf(r));
  if (!info) return '';
  var guess = !(r && r.src);
  return '<span title="' + (guess ? '系統推斷的，按 ✎ 確認' : '已確認') +
    '" style="font-size:var(--fs-xs);background:' + info.bg + ';color:#fff;padding:1px 7px;' +
    'border-radius:99px;margin-right:6px;white-space:nowrap' + (guess ? ';opacity:.55' : '') + '">' +
    info.n + '</span>';
}

/* ══ 5. 編輯單筆明細 ════════════════════════════════════
   紙本對帳用的。以前一筆寫錯只能刪掉重加，但刪掉會斷開
   跟匯入批次的關聯，之後想撤銷整批就撈不到那一筆。
   改成就地編輯：類型、增減、來源、說明、日期都能改。
   每次改動把「改之前長什麼樣」整包存進 edits，
   誰在什麼時候把什麼改成什麼，事後查得到。

   匯入進來的那幾筆不給改類型。撤銷整批是靠
   「批次名稱＋類型」算出 key 去找的，類型一改，
   那批堂數就永遠撤不掉了。其他欄位照改。
   ═════════════════════════════════════════════════════════ */
function mbLeVal(id){
  var el = document.getElementById(id);
  return el ? String(el.value == null ? '' : el.value) : '';
}
/* at 是 ISO 字串，明細列是直接切前 16 碼顯示的。
   這裡沿用同一套切法，看到什麼就編輯什麼，不做時區換算，
   免得改完之後整排時間跳掉 8 小時。 */
function mbLeAtIn(at){
  var s = String(at || '');
  return s.length >= 16 ? s.slice(0, 16) : '';
}
function mbLeAtOut(v, fallback){
  if (!v) return fallback || mbNow();
  return (v.length === 16) ? (v + ':00.000Z') : v;
}

function mbEditLedger(phone, key){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m || !m.ledger || !m.ledger[key]) return;
  if (!mbCanEdit()) { alert('沒有編輯權限'); return }
  var r = m.ledger[key];
  var money = mbCanMoney();
  var lockType = !!r.imported;
  var TYPE = { points:'點數', sessions:'堂數', bonus:'紅利', voucher:'折價金' };
  var cur = mbSrcOf(r);

  var h = '<h3 style="margin:0 0 2px">編輯這一筆明細</h3>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' +
    mbEsc(m.name || '（未填姓名）') + '　' + m.phone + '</div>';

  h += '<div class="card" style="margin-bottom:14px;font-size:var(--fs-sm)">' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:4px">原本這一筆</div>' +
       (TYPE[r.type] || r.type) + '　' +
       ((+r.delta || 0) > 0 ? '+' : '') + (+r.delta || 0).toLocaleString() + '　' +
       String(r.at || '').slice(0, 16).replace('T', ' ') +
       (r.by ? '　經手 ' + mbEsc(r.by) : '') +
       (r.batch ? '<br><span class="muted" style="font-size:var(--fs-xs)">匯入批次：' + mbEsc(r.batch) + '</span>' : '') +
       '</div>';

  if (mbSplitOthers(r).length > 1) {
    h += '<div class="info-box" style="margin-bottom:14px;line-height:1.7">' +
      '🔗 這筆是 ' + (mbSplitOthers(r).length + 1) + ' 人「共用方案」的其中一份，其他人：<b>' + mbEsc(mbSplitNames(mbSplitOthers(r))) + '</b>，' +
      '全部合計是 <b>' + (+r.splitTotal || 0).toLocaleString() + '</b> 點。' +
      '多人共用時改這一筆<b>不會</b>自動改其他人，要重新分配請到各人的會員頁分別調整。</div>';
  } else if (r.splitPeer && r.splitPeer.phone) {
    h += '<div class="info-box" style="margin-bottom:14px;line-height:1.7">' +
      '🔗 這筆是「共用方案」的一半，跟 <b>' + mbEsc(r.splitPeer.name || r.splitPeer.phone) + '</b>（' + mbEsc(r.splitPeer.phone) + '）綁在一起，' +
      '兩邊合計固定是 <b>' + (+r.splitTotal || 0).toLocaleString() + '</b> 點。' +
      '下面改「增減」存檔後，對方那一半會自動改成補滿剩下的數字，不用兩邊分別改。</div>';
  }

  h += '<div class="form-grid" style="margin-bottom:12px">';
  h += '<div class="fg"><label>類型' + (lockType ? '（匯入的不能改）' : '') + '</label>' +
       '<select id="mb-le-type"' + ((lockType || !money) ? ' disabled' : '') + '>' +
       MB_ADJ_TYPES.map(function(t){
         return '<option value="' + t.k + '"' + (t.k === r.type ? ' selected' : '') + '>' + t.n + '</option>';
       }).join('') + '</select></div>';
  h += '<div class="fg"><label>增減' + (money ? '' : '（沒有權限，唯讀）') + '</label>' +
       '<input id="mb-le-delta" type="number" step="0.5" value="' + (+r.delta || 0) + '"' +
       (money ? '' : ' disabled') + '></div>';
  h += '</div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>這些是怎麼來的</label>' +
       '<select id="mb-le-src">' +
       '<option value="">（先不標）</option>' +
       MB_SRC.map(function(t){
         return '<option value="' + t.k + '"' + (t.k === cur ? ' selected' : '') + '>' + t.n + '</option>';
       }).join('') + '</select>' +
       (!r.src && cur
         ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:6px">' +
           '現在顯示的「' + ((mbSrcInfo(cur) || {}).n || '') + '」是系統推斷的，存一次就確認下來。</div>'
         : '') +
       '</div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>說明（會顯示在明細上）</label>' +
       '<textarea id="mb-le-reason" rows="2" style="width:100%">' + mbEsc(r.reason || '') + '</textarea>' +
       '<div class="muted" style="font-size:var(--fs-xs);margin-top:6px">' +
       '例：週年慶滿三千送兩堂／課程臨時取消補償／朋友轉讓，原持有人 0912345678</div></div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>日期時間</label>' +
       '<input id="mb-le-at" type="datetime-local" value="' + mbLeAtIn(r.at) + '"></div>';

  if (Array.isArray(r.edits) && r.edits.length){
    var last = r.edits[r.edits.length - 1] || {};
    h += '<div class="info-box" style="margin-bottom:12px;font-size:var(--fs-xs)">' +
         '這筆改過 ' + r.edits.length + ' 次，最近一次 ' +
         String(last.at || '').slice(0, 16).replace('T', ' ') + '　' + mbEsc(last.by || '') + '</div>';
  }

  h += '<div id="mb-le-err" style="color:var(--red);font-size:var(--fs-sm);margin-bottom:10px"></div>';
  h += '<div class="row" style="gap:8px">' +
       '<button class="btn" style="flex:1" onclick="mbDetail(\'' + phone + '\')">取消</button>' +
       '<button class="btn btn-gold" style="flex:2" id="mb-le-ok" ' +
       'onclick="mbSaveLedger(\'' + phone + '\',\'' + key + '\')">儲存</button></div>';
  mbModal(h);
}

async function mbSaveLedger(phone, key){
  var m = mbList.find(function(x){ return x.phone === phone });
  if (!m || !m.ledger || !m.ledger[key]) return;
  var r = m.ledger[key];
  var err = document.getElementById('mb-le-err');
  var money = mbCanMoney();

  var type = (r.imported || !money) ? r.type : (mbLeVal('mb-le-type') || r.type);
  var delta = (+r.delta || 0);
  if (money){
    var raw = mbLeVal('mb-le-delta');
    if (raw === '' || isNaN(+raw)) { if (err) err.textContent = '增減請填數字。'; return }
    delta = +raw;
  }
  var src    = mbLeVal('mb-le-src');
  var reason = mbLeVal('mb-le-reason').trim();
  var at     = mbLeAtOut(mbLeVal('mb-le-at'), r.at);

  if (!reason){ if (err) err.textContent = '請寫一句說明，之後翻明細的人才知道這筆是怎麼回事。'; return }

  var before = { type: r.type, delta: (+r.delta || 0), src: r.src || '',
                 reason: r.reason || '', at: r.at || '' };
  var changed = before.type !== type || before.delta !== delta || before.src !== src ||
                before.reason !== reason || before.at !== at;
  if (!changed){ mbDetail(phone); return }

  /* 動到餘額就再問一次，避免手滑多打一個零 */
  var diff = delta - before.delta;
  var big  = (type === 'points' || type === 'voucher') ? 3000 : 10;
  if (Math.abs(diff) >= big){
    var TYPE2 = { points:'點數', sessions:'堂數', bonus:'紅利', voucher:'折價金' };
    if (!confirm('這次改動會讓餘額變動：\n\n' + (TYPE2[type] || type) + ' ' +
                 (diff > 0 ? '+' : '') + diff.toLocaleString() + '\n\n確定嗎？')) return;
  }

  var btn = document.getElementById('mb-le-ok');
  if (btn){ btn.disabled = true; btn.textContent = '儲存中…' }

  var body = Object.assign({}, r);
  body.type = type; body.delta = delta; body.reason = reason; body.at = at;
  if (src) body.src = src; else delete body.src;
  body.edits = (Array.isArray(r.edits) ? r.edits : []).concat([
    { at: mbNow(), by: mbWho(), before: before }
  ]);

  try {
    await staffDb(mbf('/members/' + phone + '/ledger/' + key + '.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    m.ledger[key] = body;
    var sum = mbSum(m.ledger);
    await staffDb(mbf('/members/' + phone + '/cache.json'), { method:'PUT',
      headers:{'Content-Type':'application/json'}, body: JSON.stringify(sum) });
    m.points = sum.points; m.sessions = sum.sessions; m.bonus = sum.bonus;
  } catch(e){
    if (err) err.textContent = '儲存失敗：' + e.message;
    if (btn){ btn.disabled = false; btn.textContent = '儲存' }
    return;
  }

  /* 共用方案：這一筆改了，對方那一半要自動補成剩下的數字，兩邊合計
     維持 splitTotal 不變。跟上面主筆的寫入是分開的一次請求，失敗了
     不會擋住這一筆已經存好的改動，只提醒行政去對方帳上手動處理。 */
  if (body.splitPeer && body.splitPeer.phone && (type === 'points') && mbSplitOthers(body).length > 1 && delta !== before.delta) {
    alert('這一筆已經改好了。這是 ' + (mbSplitOthers(body).length + 1) + ' 人共用的方案，其他人（' + mbSplitNames(mbSplitOthers(body)) +
          '）的點數不會自動跟著改，合計已經不是原本的 ' + (+body.splitTotal || 0).toLocaleString() + ' 點，需要的話請到各人的會員頁調整。');
  } else if (body.splitPeer && body.splitPeer.phone && (type === 'points') && mbSplitOthers(body).length <= 1) {
    var peerPhone = body.splitPeer.phone;
    var peerM = mbList.find(function(x){ return x.phone === peerPhone });
    var peerEntry = peerM && peerM.ledger && peerM.ledger[key];
    if (peerM && peerEntry) {
      try {
        var peerDelta = (+body.splitTotal || 0) - delta;
        var peerBefore = { type: peerEntry.type, delta: (+peerEntry.delta || 0),
                            src: peerEntry.src || '', reason: peerEntry.reason || '', at: peerEntry.at || '' };
        var peerBody2 = Object.assign({}, peerEntry, { delta: peerDelta });
        peerBody2.edits = (Array.isArray(peerEntry.edits) ? peerEntry.edits : []).concat([
          { at: mbNow(), by: mbWho(), before: peerBefore,
            note: '對方（' + (m.name || phone) + '）調整了共用方案的分配比例，這裡自動補成剩下的點數' }
        ]);
        await staffDb(mbf('/members/' + peerPhone + '/ledger/' + key + '.json'), { method:'PUT',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify(peerBody2) });
        peerM.ledger[key] = peerBody2;
        var peerSum = mbSum(peerM.ledger);
        await staffDb(mbf('/members/' + peerPhone + '/cache.json'), { method:'PUT',
          headers:{'Content-Type':'application/json'}, body: JSON.stringify(peerSum) });
        peerM.points = peerSum.points; peerM.sessions = peerSum.sessions; peerM.bonus = peerSum.bonus;
      } catch(e){
        alert('這一筆已經改好了，但對方（' + (body.splitPeer.name || peerPhone) + '）那一半自動補點失敗：' + e.message +
              '\n請到對方的會員頁手動核對／調整餘額。');
      }
    } else {
      alert('這一筆已經改好了，但找不到共用對象「' + (body.splitPeer.name || peerPhone) + '」對應的那一筆明細（可能被刪掉了），' +
            '請自行確認對方的點數是否需要手動調整。');
    }
  }

  mbDetail(phone);
  if (typeof mbDrawHits === 'function') mbDrawHits();
}

/* ══════════════════════════════════════════════════════════
   批次建立會員
   批次匯入餘額只認得已經存在的會員，名單裡沒有的會被跳過。
   舊平台有 1,400 多位，系統裡只有 1,000 多位，中間的差額要
   先建起來，餘額才貼得進去。

   只建立不存在的：已經有的原封不動，姓名餘額都不碰。
   所以整份名單重貼幾次都沒關係，第二次會全部顯示「已存在」。
   ══════════════════════════════════════════════════════════ */
var mbNewRaw = '', mbNewRows = null, mbNewBusy = false;

/* 一行一筆：電話 [Tab／逗號] 姓名。姓名可以空白。
   跟餘額匯入不同——這裡第二欄是姓名不是數量，所以不抓數字。 */
function mbNewParse(raw){
  var out = [];
  String(raw || '').split(/\r?\n/).forEach(function(line, i){
    var t = line.trim();
    if (!t) return;
    var cells = t.split(/[\t,，]|\s{2,}/).map(function(c){ return c.trim() });
    var phone = mbNorm(cells[0] || '');
    /* 姓名取第二欄；如果第二欄是純數字（貼到餘額檔了）就當作沒填 */
    var name = (cells[1] || '').trim();
    if (/^-?\d+(\.\d+)?$/.test(name)) name = '';
    if (!phone || phone.length < 8){ out.push({ line:i+1, raw:t, state:'bad', err:'電話看不出來' }); return }
    out.push({ line:i+1, phone:phone, name:name });
  });
  return out;
}

function mbNewAnalyze(){
  var rows = mbNewParse(mbNewRaw), seen = {};
  rows.forEach(function(r){
    if (r.state === 'bad') return;
    if (seen[r.phone]) { r.state = 'dup'; r.err = '這批裡重複出現'; return }
    seen[r.phone] = true;
    var m = mbList.filter(function(x){ return x.phone === r.phone })[0];
    if (m) { r.state = 'exists'; r.name = m.name || r.name; return }
    r.state = 'new';
  });
  mbNewRows = rows;
  renderMember();
}

async function mbNewRun(){
  if (mbNewBusy) return;
  var rows = (mbNewRows || []).filter(function(r){ return r.state === 'new' });
  if (!rows.length) { alert('沒有要建立的會員'); return }
  if (!confirm('要建立 ' + rows.length + ' 位新會員嗎？\n\n' +
               '已經存在的不會被動到，餘額也不會有任何變化。\n' +
               '建好之後再回來貼餘額，就不會有人被跳過了。')) return;

  mbNewBusy = true; renderMember();
  var now = mbNow(), okN = 0, failN = 0, failMsg = '';
  for (var i = 0; i < rows.length; i++){
    var r = rows[i];
    var rec = { phone: r.phone, name: r.name || '', note: '', createdAt: now,
                importedMember: true,
                cache: { points: 0, sessions: 0, bonus: 0, voucher: 0 } };
    try {
      await staffDb(mbf('/members/' + r.phone + '.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(rec) });
      mbList.push({ phone: r.phone, name: rec.name, note: '', points: 0, sessions: 0,
                    bonus: 0, ledger: {}, createdAt: now });
      okN++;
    } catch(e){
      failN++;
      if (!failMsg) failMsg = r.phone + '：' + e.message;
    }
    if (i % 20 === 19){
      var el = document.getElementById('mb-new-prog');
      if (el) el.textContent = '建立中… ' + (i+1) + ' / ' + rows.length;
    }
  }
  mbNewBusy = false;
  await mbLoad(1);
  mbNewAnalyze();
  alert('完成：成功 ' + okN + ' 位' + (failN ? ('，失敗 ' + failN + ' 位\n' + failMsg) : '') +
        '\n\n接下來就可以回上面貼餘額了。');
}

function mbNewGo(){
  var r = document.getElementById('mb-new-raw');
  mbNewRaw = r ? r.value : '';
  if (!mbNewRaw.trim()) { alert('請先貼上名單'); return }
  mbNewAnalyze();
}
function mbNewClear(){ mbNewRaw = ''; mbNewRows = null; renderMember() }

function mbNewBatchHtml(){
  var h = '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">👥 批次建立會員</div>';
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:14px">' +
       '下面的餘額匯入只認得已經建檔的人，名單外的會直接跳過。' +
       '舊平台的人比系統裡多，先用這裡把缺的補起來。<br>' +
       '<b>只建立不存在的</b>——已經有的完全不動，姓名和餘額都不會被覆蓋，' +
       '所以整份名單重貼幾次結果都一樣。</div>';

  h += '<div class="fg" style="margin-bottom:10px"><label>貼上名單（一行一位：電話　姓名，姓名可留空）</label>' +
       '<textarea id="mb-new-raw" rows="6" style="width:100%;font-family:monospace;font-size:var(--fs-sm)" ' +
       'placeholder="0912345678&#9;王小明&#10;0922333444&#9;陳美美">' + mbEsc(mbNewRaw) + '</textarea></div>';

  h += '<div class="row" style="gap:8px;margin-bottom:6px">' +
       '<button class="btn btn-gold" onclick="mbNewGo()"' + (mbNewBusy ? ' disabled' : '') + '>檢查名單</button>' +
       '<button class="btn btn-outline btn-sm" onclick="mbNewClear()">清空</button>' +
       '<span id="mb-new-prog" class="muted" style="font-size:var(--fs-sm);align-self:center"></span></div>';

  if (mbNewRows){
    var g = { new:[], exists:[], dup:[], bad:[] };
    mbNewRows.forEach(function(r){ (g[r.state] || g.bad).push(r) });
    h += '<div style="background:var(--bg3);border-radius:9px;padding:11px 13px;font-size:var(--fs-sm);line-height:1.9;margin-top:12px">' +
         '要建立 <b style="color:var(--gold2)">' + g.new.length + '</b> 位' +
         '　已經存在 <b>' + g.exists.length + '</b> 位' +
         (g.dup.length ? '　名單內重複 <b>' + g.dup.length + '</b> 筆' : '') +
         (g.bad.length ? '　<span style="color:var(--red)">看不懂 ' + g.bad.length + ' 行</span>' : '') +
         '</div>';

    if (g.bad.length){
      h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px">看不懂的行：' +
           g.bad.slice(0, 8).map(function(r){ return '第 ' + r.line + ' 行' }).join('、') +
           (g.bad.length > 8 ? ' …等' : '') + '</div>';
    }

    if (g.new.length){
      h += '<div style="max-height:34vh;overflow:auto;margin-top:12px"><table><thead><tr>' +
           '<th style="width:130px">電話</th><th>姓名</th></tr></thead><tbody>';
      g.new.slice(0, 300).forEach(function(r){
        h += '<tr><td style="font-family:monospace;font-size:var(--fs-sm)">' + r.phone + '</td>' +
             '<td style="font-size:var(--fs-sm)">' + (r.name ? mbEsc(r.name) : '<span class="muted">（未填）</span>') + '</td></tr>';
      });
      h += '</tbody></table></div>';
      if (g.new.length > 300) h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:6px">畫面只列前 300 筆，執行時會全部建立。</div>';
      h += '<div class="row" style="margin-top:14px">' +
           '<button class="btn btn-gold" onclick="mbNewRun()"' + (mbNewBusy ? ' disabled' : '') +
           '>確認建立 ' + g.new.length + ' 位</button></div>';
    } else {
      h += '<div class="muted" style="font-size:var(--fs-md);margin-top:12px">沒有要建立的人，這份名單裡的會員都已經在系統裡了。</div>';
    }
  }
  h += '</div>';
  return h;
}

/* ══════════════════════════════════════════════════════════
   批次寫備註
   堂數在系統裡只是一個數字，看不出是哪張票來的。
   把舊平台的票券名稱、張數、到期日寫進會員備註，
   點開客人就看得到「這 17 堂是高階30堂，2027-06-30 到期」。

   備註是純文字欄位，不影響餘額計算。
   預設「接在後面」，本來就有備註的不會被蓋掉。
   ══════════════════════════════════════════════════════════ */
var mbNoteRaw = '', mbNoteRows = null, mbNoteBusy = false, mbNoteMode = 'append';

/* 一行一筆：電話 [Tab] 備註文字。備註裡可以有逗號空白，只用第一個 Tab 切。 */
function mbNoteParse(raw){
  var out = [];
  String(raw || '').split(/\r?\n/).forEach(function(line, i){
    var t = line.replace(/\s+$/, '');
    if (!t.trim()) return;
    var cut = t.indexOf('\t');
    if (cut < 0) cut = t.search(/\s{2,}/);
    if (cut < 0) { out.push({ line:i+1, state:'bad', err:'找不到電話跟備註的分隔' }); return }
    var phone = mbNorm(t.slice(0, cut));
    var note  = t.slice(cut).trim();
    if (!phone || phone.length < 8) { out.push({ line:i+1, state:'bad', err:'電話看不出來' }); return }
    if (!note) { out.push({ line:i+1, state:'bad', err:'備註是空的' }); return }
    out.push({ line:i+1, phone:phone, note:note });
  });
  return out;
}

function mbNoteAnalyze(){
  var rows = mbNoteParse(mbNoteRaw), seen = {};
  rows.forEach(function(r){
    if (r.state === 'bad') return;
    if (seen[r.phone]) { r.state = 'dup'; r.err = '這批裡重複出現'; return }
    seen[r.phone] = true;
    var m = mbList.filter(function(x){ return x.phone === r.phone })[0];
    if (!m) { r.state = 'nomember'; r.err = '名單裡沒有這支電話'; return }
    r.name = m.name || '';
    r.old  = m.note || '';
    /* 已經寫過同一段就不重複接，重貼幾次結果都一樣 */
    if (r.old.indexOf(r.note) >= 0) { r.state = 'same'; r.next = r.old; return }
    r.next = (mbNoteMode === 'replace' || !r.old) ? r.note : (r.old + '　' + r.note);
    r.state = r.old ? 'change' : 'new';
  });
  mbNoteRows = rows;
  renderMember();
}

async function mbNoteRun(){
  if (mbNoteBusy) return;
  var rows = (mbNoteRows || []).filter(function(r){ return r.state === 'new' || r.state === 'change' });
  if (!rows.length) { alert('沒有要寫入的備註'); return }
  var over = rows.filter(function(r){ return r.state === 'change' }).length;
  if (!confirm('要寫入 ' + rows.length + ' 位會員的備註嗎？\n' +
               (over ? ('其中 ' + over + ' 位本來就有備註，' +
                        (mbNoteMode === 'replace' ? '會被整段換掉。\n' : '新的會接在後面。\n')) : '') +
               '\n備註只是文字，不會影響任何餘額。')) return;

  mbNoteBusy = true; renderMember();
  var okN = 0, failN = 0, failMsg = '';
  for (var i = 0; i < rows.length; i++){
    var r = rows[i];
    try {
      await staffDb(mbf('/members/' + r.phone + '/note.json'), { method:'PUT',
        headers:{'Content-Type':'application/json'}, body: JSON.stringify(r.next) });
      var m = mbList.filter(function(x){ return x.phone === r.phone })[0];
      if (m) m.note = r.next;
      okN++;
    } catch(e){
      failN++;
      if (!failMsg) failMsg = r.phone + '：' + e.message;
    }
    if (i % 10 === 9){
      var el = document.getElementById('mb-note-prog');
      if (el) el.textContent = '寫入中… ' + (i+1) + ' / ' + rows.length;
    }
  }
  mbNoteBusy = false;
  await mbLoad(1);
  mbNoteAnalyze();
  alert('完成：成功 ' + okN + ' 位' + (failN ? ('，失敗 ' + failN + ' 位\n' + failMsg) : ''));
}

function mbNoteGo(){
  var r = document.getElementById('mb-note-raw');
  var md = document.getElementById('mb-note-mode');
  if (md) mbNoteMode = md.value;
  mbNoteRaw = r ? r.value : '';
  if (!mbNoteRaw.trim()) { alert('請先貼上資料'); return }
  mbNoteAnalyze();
}
function mbNoteClear(){ mbNoteRaw = ''; mbNoteRows = null; renderMember() }

function mbNoteBatchHtml(){
  var h = '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">📝 批次寫備註</div>';
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:14px">' +
       '堂數在系統裡只是一個數字，看不出是哪張票來的。' +
       '把票券名稱、張數、到期日寫進備註，點開客人就一目瞭然。<br>' +
       '備註是純文字，<b>不會影響任何餘額</b>。同一段文字重貼不會接兩次。</div>';

  h += '<div class="fg" style="margin-bottom:10px;max-width:280px"><label>本來就有備註的怎麼辦</label>' +
       '<select id="mb-note-mode" onchange="mbNoteGo()">' +
       '<option value="append"' + (mbNoteMode === 'append' ? ' selected' : '') + '>接在後面（保留原本的）</option>' +
       '<option value="replace"' + (mbNoteMode === 'replace' ? ' selected' : '') + '>整段換掉</option>' +
       '</select></div>';

  h += '<div class="fg" style="margin-bottom:10px"><label>貼上資料（一行一位：電話　備註文字）</label>' +
       '<textarea id="mb-note-raw" rows="6" style="width:100%;font-family:monospace;font-size:var(--fs-sm)" ' +
       'placeholder="0912345678&#9;夯客票券：高階30堂 28(到期2027-07-22)">' + mbEsc(mbNoteRaw) + '</textarea></div>';

  h += '<div class="row" style="gap:8px;margin-bottom:6px">' +
       '<button class="btn btn-gold" onclick="mbNoteGo()"' + (mbNoteBusy ? ' disabled' : '') + '>檢查資料</button>' +
       '<button class="btn btn-outline btn-sm" onclick="mbNoteClear()">清空</button>' +
       '<span id="mb-note-prog" class="muted" style="font-size:var(--fs-sm);align-self:center"></span></div>';

  if (mbNoteRows){
    var g = { new:[], change:[], same:[], nomember:[], dup:[], bad:[] };
    mbNoteRows.forEach(function(r){ (g[r.state] || g.bad).push(r) });
    var will = g.new.length + g.change.length;
    h += '<div style="background:var(--bg3);border-radius:9px;padding:11px 13px;font-size:var(--fs-sm);line-height:1.9;margin-top:12px">' +
         '會寫入 <b style="color:var(--gold2)">' + will + '</b> 位' +
         (g.change.length ? '（其中 ' + g.change.length + ' 位本來就有備註）' : '') +
         (g.same.length ? '　已經寫過 <b>' + g.same.length + '</b> 位' : '') +
         (g.nomember.length ? '　<span style="color:var(--red)">查無此人 ' + g.nomember.length + ' 位</span>' : '') +
         (g.dup.length ? '　重複 ' + g.dup.length + ' 筆' : '') +
         (g.bad.length ? '　<span style="color:var(--red)">看不懂 ' + g.bad.length + ' 行</span>' : '') +
         '</div>';

    if (will){
      h += '<div style="max-height:34vh;overflow:auto;margin-top:12px"><table><thead><tr>' +
           '<th style="width:120px">電話</th><th style="width:110px">姓名</th><th>備註會變成</th>' +
           '</tr></thead><tbody>';
      g.new.concat(g.change).slice(0, 300).forEach(function(r){
        h += '<tr><td style="font-family:monospace;font-size:var(--fs-sm)">' + r.phone + '</td>' +
             '<td style="font-size:var(--fs-sm)">' + (r.name ? mbEsc(r.name) : '<span class="muted">（未填）</span>') + '</td>' +
             '<td style="font-size:var(--fs-sm);line-height:1.7">' + mbEsc(r.next) + '</td></tr>';
      });
      h += '</tbody></table></div>';
      h += '<div class="row" style="margin-top:14px">' +
           '<button class="btn btn-gold" onclick="mbNoteRun()"' + (mbNoteBusy ? ' disabled' : '') +
           '>確認寫入 ' + will + ' 位</button></div>';
    } else {
      h += '<div class="muted" style="font-size:var(--fs-md);margin-top:12px">沒有要寫入的備註。' +
           (g.same.length ? '這批已經寫過了。' : '') + '</div>';
    }
  }
  h += '</div>';
  return h;
}


/* ══════════════════════════════════════════════════════════
   票券清單（夯客帶過來的）

   為什麼不直接加進堂數：那 72 張票券裡只有 49 張真的是課程堂數。
   其餘是 100 元現金抵用券、流動熊氣球狗這類實體贈品、
   還沒拆的贈課券、看不出內容的組合票。全部塞進 sessions，
   堂數會憑空多出來，客人打開預約頁還會以為自己多了幾堂課。

   所以票券是獨立的一份清單（members/{phone}/tickets），
   只記錄「這個人手上有什麼」，餘額一點都不碰。
   後台明細看得到、客人端也看得到，紙本核對有依據。

   ── 現階段做得到什麼、做不到什麼 ──
   做得到：看得到每張票券的名稱、剩餘、到期日、性質，過期標紅。
   做不到：系統不會阻止客人拿素描的堂數去約多媒材課。
           要擋得改核銷流程，那是另一件事。

   資料長這樣：
   tickets: [ { name, qty, expiry, kind, raw, batch, at, by } ]
   ══════════════════════════════════════════════════════════ */

var MB_TKT_KIND = {
  session: { n:'課程堂數',   bg:'#1F7A4D' },
  bundle:  { n:'贈課券',     bg:'#8A6D1F' },
  cash:    { n:'現金抵用',   bg:'#A6741F' },
  goods:   { n:'實體贈品',   bg:'#7A5A9E' },
  event:   { n:'活動票',     bg:'#6b665e' },
  combo:   { n:'組合票',     bg:'#B0603A' },
  other:   { n:'其他',       bg:'#857e72' }
};

/* 從票券名稱判斷性質。判斷不出來的一律當課程堂數，
   因為那是最常見的，而且進來之後人工還看得到原文可以改。 */
function mbTktKind(name){
  var s = String(name || '');
  if (/抵用|折抵|現金券/.test(s))                 return 'cash';
  if (/畫冊/.test(s))                             return 'goods';
  if (/^贈/.test(s) && /熊|狗|貓|偶|娃|杯|包|袋|框/.test(s)) return 'goods';
  if (/展覽|沙龍|之旅/.test(s))                   return 'event';
  if (/師資|培訓/.test(s))                        return 'other';
  if (/組合/.test(s))                             return 'combo';
  if (/^購/.test(s))                              return 'bundle';
  return 'session';
}

function mbTktToday(){
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function mbTktExpired(t){ return !!(t && t.expiry && t.expiry < mbTktToday()) }

/* ── 解析 ──
   一行一位：電話 [Tab] 夯客票券：名稱 數量(到期YYYY-MM-DD)／名稱 數量／…
   「夯客票券：」這幾個字有沒有都能吃。多張用全形／分隔。 */
function mbTktParseLine(rest){
  var out = [];
  String(rest).replace(/^夯客票券[：:]\s*/, '').split(/[／\/]/).forEach(function(part){
    part = part.trim();
    if (!part) return;
    var m = part.match(/^(.*?)\s+(\d+(?:\.\d+)?)(?:\s*[（(]到期\s*(\d{4}-\d{2}-\d{2})[)）])?$/);
    if (m){
      out.push({ name: m[1].trim(), qty: +m[2], expiry: m[3] || '',
                 kind: mbTktKind(m[1]), raw: part });
    } else {
      /* 數量看不出來就留 null，預覽會標出來讓人自己看 */
      out.push({ name: part, qty: null, expiry: '', kind: mbTktKind(part), raw: part });
    }
  });
  return out;
}

var mbTktBatch = '', mbTktRaw = '', mbTktRows = null, mbTktBusy = false;

function mbTktParse(raw){
  var rows = [];
  String(raw || '').split(/\r?\n/).forEach(function(line){
    if (!line.trim()) return;
    var parts = line.split(/\t|,(?=\S)/);
    var phone = mbNorm(parts[0] || '');
    var rest  = line.slice(line.indexOf(parts[0]) + parts[0].length).replace(/^[\t,]\s*/, '');
    if (!phone || !rest.trim()) return;
    rows.push({ phone: phone, tickets: mbTktParseLine(rest) });
  });
  return rows;
}

function mbTktAnalyze(){
  var rows = mbTktParse(mbTktRaw);
  mbTktRows = rows.map(function(r){
    var m = mbList.filter(function(x){ return x.phone === r.phone })[0];
    var sess = 0, bad = 0;
    r.tickets.forEach(function(t){
      if (t.qty == null) bad++;
      else if (t.kind === 'session') sess += t.qty;
    });
    return Object.assign({}, r, {
      found: !!m,
      name: m ? (m.name || '（未填姓名）') : '',
      now: m ? (+m.sessions || 0) : 0,
      sess: sess,
      bad: bad,
      had: mbTktHasOwn(m),
      state: m ? (mbTktHasOwn(m) ? 'over' : 'new') : 'miss'
    });
  });
  renderMember();
}

function mbTktSync(){
  var b = document.getElementById('mb-tkt-batch');
  var r = document.getElementById('mb-tkt-raw');
  if (b) mbTktBatch = b.value.trim();
  if (r) mbTktRaw   = r.value;
}
function mbTktGo(){
  mbTktSync();
  if (!mbTktBatch){ alert('請先填批次名稱，之後要撤銷靠它'); return }
  if (!mbTktRaw.trim()){ alert('請貼上票券資料'); return }
  mbTktAnalyze();
}
function mbTktClear(){ mbTktRaw = ''; mbTktRows = null; renderMember() }

/* 會員票券清單裡不只夯客匯入的，還有扭蛋、選品館、走格子發的券（都帶 src）。
   匯入／撤銷只動沒有 src 的那些，其他的要原封不動留著（2026-10-28）。 */
function mbTktArr(v){ return !v ? [] : (Array.isArray(v) ? v : Object.keys(v).map(function(k){ return v[k] })).filter(Boolean) }
function mbTktHasOwn(m){ return !!m && mbTktArr(m.tickets).some(function(t){ return !t.src }) }
async function mbTktFresh(phone){
  var r = await staffDb(mbf('/members/' + phone + '/tickets.json'));
  if (!r.ok) throw new Error('讀取票券失敗 ' + r.status);
  return mbTktArr(await r.json());
}
async function mbTktPut(phone, list){
  var r = await staffDb(mbf('/members/' + phone + '/tickets.json'), list.length
    ? { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(list) }
    : { method:'DELETE' });
  if (!r.ok) throw new Error('寫入票券失敗 ' + r.status);
}

async function mbTktRun(){
  if (mbTktBusy) return;
  var rows = (mbTktRows || []).filter(function(r){ return r.found });
  if (!rows.length){ alert('沒有可以寫入的資料'); return }
  if (!confirm('這批「' + mbTktBatch + '」會把票券清單寫到 ' + rows.length + ' 位會員底下。\n\n' +
               '只是掛一份清單，堂數、點數、紅利通通不會動。\n' +
               '同一個人重貼會把舊的夯客票券整份換掉，不會累加；扭蛋、選品館、走格子的券會保留。\n\n確定嗎？')) return;

  mbTktBusy = true; renderMember();
  var now = mbNow(), by = mbWho(), ok = 0, fail = 0, msg = '';
  for (var i = 0; i < rows.length; i++){
    var r = rows[i];
    var list = r.tickets.map(function(t){
      return { name:t.name, qty:t.qty, expiry:t.expiry || '', kind:t.kind,
               raw:t.raw, batch:mbTktBatch, at:now, by:by };
    });
    try {
      /* 寫之前重讀一次雲端，頁面開著期間客人可能剛抽到扭蛋券 */
      var keep = (await mbTktFresh(r.phone)).filter(function(t){ return t.src });
      list = list.concat(keep);
      await mbTktPut(r.phone, list);
      var m = mbList.filter(function(x){ return x.phone === r.phone })[0];
      if (m) m.tickets = list;
      ok++;
    } catch(e){ fail++; if (!msg) msg = r.phone + '：' + e.message }
    var el = document.getElementById('mb-tkt-prog');
    if (el) el.textContent = '寫入中… ' + (i+1) + ' / ' + rows.length;
  }
  mbTktBusy = false;
  await mbLoad(1);
  mbTktAnalyze();
  alert('完成：成功 ' + ok + ' 位' + (fail ? ('，失敗 ' + fail + ' 位\n' + msg) : '') +
        '\n\n餘額沒有任何變動。');
}

async function mbTktUndo(){
  mbTktSync();
  if (!mbTktBatch){ alert('請先填批次名稱，要跟當初匯入時一模一樣'); return }
  var hit = mbList.filter(function(m){
    return mbTktArr(m.tickets).some(function(t){ return !t.src && t.batch === mbTktBatch });
  });
  if (!hit.length){ alert('找不到「' + mbTktBatch + '」這一批的票券。名稱要完全一樣。'); return }
  if (!confirm('要清掉「' + mbTktBatch + '」這批票券嗎？\n會影響 ' + hit.length + ' 位會員。\n餘額本來就沒動過，所以不受影響。')) return;
  mbTktBusy = true; renderMember();
  var n = 0;
  for (var i = 0; i < hit.length; i++){
    try {
      var left = (await mbTktFresh(hit[i].phone)).filter(function(t){ return t.src || t.batch !== mbTktBatch });
      await mbTktPut(hit[i].phone, left);
      hit[i].tickets = left.length ? left : null; n++;
    } catch(e){}
  }
  mbTktBusy = false;
  await mbLoad(1); mbTktAnalyze();
  alert('已清掉 ' + n + ' 位會員這批的夯客票券（扭蛋等其他券保留）');
}

/* ── 匯入頁的區塊 ── */
function mbTktBatchHtml(){
  var h = '<div class="card" style="margin-bottom:16px">';
  h += '<div class="card-title">🎟 票券清單匯入</div>';
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:14px">' +
       '把夯客的票券備註原封不動搬過來，記錄每個人手上有什麼票券、剩幾張、什麼時候到期。<br>' +
       '<b>這裡完全不會動到堂數、點數、紅利</b>——票券裡有現金抵用券、實體贈品、' +
       '還沒拆的贈課券，混進堂數會讓餘額憑空多出來。<br>' +
       '匯完之後後台明細跟客人端都看得到，過期的會標紅。</div>';

  h += '<div class="fg" style="margin-bottom:12px"><label>批次名稱</label>' +
       '<input id="mb-tkt-batch" placeholder="例：夯客票券20260809" value="' + mbEsc(mbTktBatch) + '"></div>';
  h += '<div class="fg" style="margin-bottom:12px"><label>貼上資料（一行一位：電話　Tab　票券內容）</label>' +
       '<textarea id="mb-tkt-raw" rows="6" placeholder="0900394793&#9;夯客票券：4堂活動方案 3(到期2026-10-12)&#10;0912389560&#9;夯客票券：組合票券-50 1／組合課程票券-100 8">' +
       mbEsc(mbTktRaw) + '</textarea></div>';

  h += '<div class="row" style="gap:8px;margin-bottom:12px">' +
       '<button class="btn" style="flex:1" onclick="mbTktGo()">檢查資料</button>' +
       '<button class="btn btn-sm" onclick="mbTktClear()">清空</button>' +
       '<button class="btn btn-del btn-sm" onclick="mbTktUndo()">撤銷整批</button>' +
       '</div>';

  if (mbTktBusy){
    h += '<div class="info-box" id="mb-tkt-prog">寫入中…</div></div>';
    return h;
  }

  if (mbTktRows){
    var miss = mbTktRows.filter(function(r){ return !r.found });
    var over = mbTktRows.filter(function(r){ return r.state === 'over' });
    var bad  = mbTktRows.filter(function(r){ return r.bad > 0 });
    var gap  = mbTktRows.filter(function(r){ return r.found && r.sess && r.sess !== r.now });
    var kc = {};
    mbTktRows.forEach(function(r){ r.tickets.forEach(function(t){ kc[t.kind] = (kc[t.kind]||0)+1 }) });

    h += '<div class="info-box" style="margin-bottom:12px;line-height:1.9">' +
         '<b>' + mbTktRows.length + ' 位會員、' +
         mbTktRows.reduce(function(a,r){ return a + r.tickets.length }, 0) + ' 張票券</b><br>' +
         Object.keys(kc).map(function(k){
           return (MB_TKT_KIND[k] || {n:k}).n + ' ' + kc[k] + ' 張';
         }).join('　') +
         (miss.length ? '<br><span style="color:var(--red)">找不到會員 ' + miss.length + ' 位，不會寫入</span>' : '') +
         (over.length ? '<br>已經有票券清單、會被整份覆蓋 ' + over.length + ' 位' : '') +
         (bad.length  ? '<br><span style="color:var(--gold2)">看不出數量 ' + bad.length + ' 位，仍會照原文存起來</span>' : '') +
         (gap.length  ? '<br><span style="color:var(--gold2)">課程堂數跟系統現有堂數對不起來 ' + gap.length + ' 位（只是提醒，不會自動改）</span>' : '') +
         '</div>';

    h += '<div style="max-height:44vh;overflow:auto"><table><thead><tr>' +
         '<th style="width:100px">電話</th><th style="width:90px">姓名</th>' +
         '<th>票券</th><th style="width:64px">課程堂數</th><th style="width:64px">系統現有</th>' +
         '<th style="width:70px">狀態</th></tr></thead><tbody>';
    mbTktRows.forEach(function(r){
      var st = r.state === 'miss' ? '<span style="color:var(--red)">找不到人</span>'
             : r.state === 'over' ? '覆蓋' : '新增';
      h += '<tr' + (r.state === 'miss' ? ' style="opacity:.5"' : '') + '>' +
        '<td class="muted" style="font-size:var(--fs-xs)">' + r.phone + '</td>' +
        '<td style="font-size:var(--fs-sm)">' + mbEsc(r.name) + '</td>' +
        '<td style="font-size:var(--fs-xs);line-height:1.9">' +
          r.tickets.map(function(t){
            var k = MB_TKT_KIND[t.kind] || MB_TKT_KIND.other;
            return '<span style="font-size:var(--fs-xs);background:' + k.bg + ';color:#fff;padding:1px 6px;' +
                   'border-radius:99px;margin-right:5px">' + k.n + '</span>' + mbEsc(t.name) +
                   ' <b>' + (t.qty == null ? '？' : t.qty) + '</b>' +
                   (t.expiry ? '<span class="muted" style="font-size:var(--fs-xs)' +
                     (mbTktExpired(t) ? ';color:var(--red)' : '') + '">　到期 ' + t.expiry +
                     (mbTktExpired(t) ? '（已過期）' : '') + '</span>' : '');
          }).join('<br>') + '</td>' +
        '<td style="text-align:right">' + (r.sess || '—') + '</td>' +
        '<td style="text-align:right' + ((r.sess && r.sess !== r.now) ? ';color:var(--gold2);font-weight:600' : '') +
          '">' + (r.found ? r.now : '—') + '</td>' +
        '<td style="font-size:var(--fs-xs)">' + st + '</td></tr>';
    });
    h += '</tbody></table></div>';

    var can = mbTktRows.filter(function(r){ return r.found }).length;
    h += '<button class="btn btn-gold" style="width:100%;margin-top:12px" onclick="mbTktRun()">' +
         '寫入 ' + can + ' 位會員的票券清單（不動餘額）</button>';
  }

  h += '</div>';
  return h;
}

/* 2026-11-16 大熊：票券使用規範（照種類／名稱自動帶出，已經發出去的票也一樣顯示） */
function mbTktRule(t){
  var nm = String((t && t.name) || '');
  if (t && t.kind === 'cash' || /折抵|折價券/.test(nm)) return '限原價課程使用；或單次消費累積滿 $1,800 可用 $50、滿 $2,600 可用 $100';
  if (/升級券/.test(nm)) return '需預約繪畫課程才可使用';
  return '';
}
/* 2026-11-21 大熊：會員抽到獎品，要看得出是哪一場遊戲。
   伺服器發獎時本來就有記：票券 raw＝「活動名・獎品」、by＝活動名、at＝抽到時間；
   遊戲紅利寫在 ledger（src:'gacha'），reason＝「活動名・…」。這裡只是把它讀出來。 */
function mbPrizeSrc(text, by){
  var s = String(text || '');
  var i = s.indexOf('・');
  if (i > 0) return s.slice(0, i);
  return String(by || '') || '（沒記來源）';
}
function mbTktSrcLine(t){
  if (!t || !(t.src || t.raw || t.by)) return '';
  if (!t.src && !/・/.test(String(t.raw || ''))) return '';   /* 夯客匯入的舊票券，raw 是原始文字不是遊戲 */
  var src = mbPrizeSrc(t.raw, t.by);
  var used = (t.qty === 0 || t.usedAt) ? '　<span style="color:var(--green)">✓ 已領取／已使用' + (t.usedAt ? ' ' + mbPrizeD(t.usedAt).slice(5, 10) : '') + '</span>' : '';
  return '<div style="font-size:var(--fs-xs);color:var(--muted,#948e83);line-height:1.5">🎮 來自「' + mbEsc(src) + '」' +
         (t.at ? '・' + mbPrizeD(t.at).slice(0, 10) + ' 拿到' : '') + used + '</div>';
}
/* 會員明細／今日排課點客人名字：遊戲／活動拿到的所有東西（票券＋紅利）。
   2026-11-21 大熊：要能在這裡直接核銷兌換的東西（沿用 /staff/gacha/redeem，跟扭蛋活動、選品館的核銷同一份資料）。
   還沒用的票券排最上面，有沒領的就預設展開。 */
/* ISO 時間轉成台灣當地「YYYY-MM-DD HH:MM」（伺服器存的是 UTC，直接切字串會差 8 小時） */
function mbPrizeD(at){
  var d = new Date(at || '');
  if (isNaN(d)) return String(at || '').slice(0, 16).replace('T', ' ');
  var z = function(n){ return (n < 10 ? '0' : '') + n };
  return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
}
var mbPrizeMem = {};   /* 電話 → 這份會員資料（核銷完直接改它再重畫） */
function mbPrizeCardHtml(m, phone){
  phone = phone || (m && m.phone) || '';
  if (!m) return '';
  if (m.tickets && !Array.isArray(m.tickets)) m.tickets = Object.values(m.tickets);
  mbPrizeMem[phone] = m;
  return '<div class="mbPrizeWrap" data-ph="' + mbEsc(phone) + '">' + mbPrizeInner(m, phone) + '</div>';
}
function mbPrizeInner(m, phone){
  var rows = [];
  (Array.isArray(m.tickets) ? m.tickets : []).forEach(function(t){
    if (!t || !t.src) return;
    var used = (t.qty === 0 || !!t.usedAt);
    rows.push({ at: t.at || '', src: mbPrizeSrc(t.raw, t.by), what: '🎟 ' + (t.name || ''), gid: t.gid || '',
                st: used ? '已使用' : (mbTktExpired(t) ? '已過期' : '未使用'), used: used,
                usedAt: t.usedAt || '', usedBy: t.usedBy || '', expiry: t.expiry || '' });
  });
  var l = m.ledger || {};
  Object.keys(l).forEach(function(k){
    var r = l[k];
    if (!r || r.type !== 'bonus' || r.src !== 'gacha') return;
    var d = +r.delta || 0;
    if (d <= 0) return;   /* 兌換、收回這些扣的不列，點數明細看得到 */
    /* 扭蛋類（by 扭蛋活動）reason＝「黃金扭蛋・獎品」；走格子（by 聖誕走格子）reason 是細節，
       例如「雪地跳跳小遊戲」「預約大禮盒」「荷包大補血・雪地跳跳（額外）」，遊戲名就用 by */
    var rs = String(r.reason || '');
    var i = rs.indexOf('・');
    var game, detail;
    if (r.by && r.by !== '扭蛋活動') { game = r.by; detail = rs; }
    else { game = mbPrizeSrc(rs, r.by); detail = i > 0 ? rs.slice(i + 1) : rs; }
    if (/^紅利\s*\d/.test(detail) || detail === game) detail = '';
    rows.push({ at: r.at || '', src: game, what: '⭐ 紅利 +' + d + ' 點' + (detail ? '（' + detail + '）' : ''), st: '已入帳', bonus: true });
  });
  if (!rows.length) return '';
  var rank = function(r){ return r.st === '未使用' ? 0 : r.st === '已過期' ? 1 : 2 };
  rows.sort(function(a, b){ return rank(a) - rank(b) || (String(b.at) < String(a.at) ? -1 : 1) });
  var waitN = rows.filter(function(r){ return r.st === '未使用' }).length;
  var games = {};
  rows.forEach(function(r){ games[r.src] = (games[r.src] || 0) + 1 });
  var gs = Object.keys(games).map(function(g){ return mbEsc(g) + ' ' + games[g] }).join('・');
  var h = '<details class="card" style="margin-bottom:14px;text-align:left"' + (waitN || rows.length <= 6 ? ' open' : '') + '>' +
    '<summary style="cursor:pointer;font-size:14px;font-weight:600">🎮 遊戲／活動拿到的獎項（' + rows.length + ' 筆）' +
    (waitN ? '　<span style="background:#C0392B;color:#fff;font-size:12px;padding:1px 8px;border-radius:99px">' + waitN + ' 張還沒兌換</span>' : '') +
    '<div style="font-size:12px;font-weight:400;color:#948e83;margin-top:2px">' + gs + '</div></summary>' +
    '<div style="max-height:46vh;overflow:auto;margin-top:8px">';
  rows.forEach(function(r){
    var btn = '';
    if (r.gid && !r.bonus) {
      btn = r.used
        ? '<button type="button" style="font-size:12px;padding:4px 10px;border:1px solid #ccc;background:#fff;color:#666;border-radius:8px;cursor:pointer" ' +
          'onclick="mbPrizeRedeem(this,\'' + mbEsc(phone) + '\',\'' + mbEsc(r.gid) + '\',true)">復原</button>'
        : '<button type="button" style="font-size:13px;padding:6px 14px;border:0;background:#2E7D4F;color:#fff;border-radius:8px;font-weight:600;cursor:pointer" ' +
          'onclick="mbPrizeRedeem(this,\'' + mbEsc(phone) + '\',\'' + mbEsc(r.gid) + '\',false)">核銷兌換</button>';
    }
    var stCol = r.st === '未使用' ? '#B07A12' : r.st === '已過期' ? '#C0392B' : '#948e83';
    h += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid #E6E1D6' + (r.used || r.bonus ? ';opacity:.75' : '') + '">' +
      '<div style="flex:1;min-width:0;line-height:1.5">' +
        '<div style="font-size:14px">' + mbEsc(r.what) + '</div>' +
        '<div style="font-size:12px;color:#948e83">' + mbEsc(r.src) + '・' + mbPrizeD(r.at).slice(0, 10) + ' 拿到' +
          (r.expiry && !r.used ? '・' + r.expiry + ' 到期' : '') + '</div>' +
        '<div style="font-size:12px;color:' + stCol + '">' + r.st +
          (r.used && r.usedAt ? '　' + mbPrizeD(r.usedAt).slice(5, 16) + (r.usedBy ? '・' + mbEsc(r.usedBy) : '') : '') + '</div>' +
      '</div>' + (btn ? '<div style="flex:none">' + btn + '</div>' : '') + '</div>';
  });
  h += '</div></details>';
  return h;
}
async function mbPrizeRedeem(btn, phone, gid, undo){
  var m = mbPrizeMem[phone];
  var t = m && (m.tickets || []).find(function(x){ return x && x.gid === gid && (undo ? (x.qty === 0 || x.usedAt) : !(x.qty === 0 || x.usedAt)) });
  var nm = t ? t.name : '這張券';
  if (!confirm(undo ? '要把「' + nm + '」改回還沒兌換嗎？' : '客人現在要兌換「' + nm + '」？\n\n按確定就標成已使用（之後可以按「復原」）。')) return;
  btn.disabled = true; btn.textContent = '處理中…';
  try {
    var j = await staffApi('/staff/gacha/redeem', { phone: phone, gid: gid, undo: !!undo });
    if (t && j && j.ticket) { Object.assign(t, j.ticket); if (undo) { delete t.usedAt; delete t.usedBy } }
    /* 會員分頁那份清單也一起改，不用重整 */
    var ml = (typeof mbList !== 'undefined' && mbList) ? mbList.find(function(x){ return x.phone === phone }) : null;
    if (ml && ml !== m && Array.isArray(ml.tickets)) {
      var t2 = ml.tickets.find(function(x){ return x && x.gid === gid && x.at === (t && t.at) });
      if (t2 && j.ticket) { Object.assign(t2, j.ticket); if (undo) { delete t2.usedAt; delete t2.usedBy } }
    }
    var det = document.getElementById('mbPaneRec');
    if (det && ml && ml === m && document.getElementById('mb-modal').style.display !== 'none') { mbDetail(phone); return; }
    document.querySelectorAll('.mbPrizeWrap').forEach(function(w){
      if (w.getAttribute('data-ph') === phone) w.innerHTML = mbPrizeInner(m, phone);
    });
  } catch(e) {
    alert('核銷失敗：' + e.message);
    btn.disabled = false; btn.textContent = undo ? '復原' : '核銷兌換';
  }
}
/* ── 會員明細頁上的票券卡 ── */
function mbTktCardHtml(m){
  var ts = (m && Array.isArray(m.tickets)) ? m.tickets : [];
  if (!ts.length) return '';
  var expN = ts.filter(mbTktExpired).length;
  var h = '<div class="card" style="margin-bottom:14px">' +
    '<div class="row" style="justify-content:space-between;align-items:baseline;margin-bottom:8px">' +
    '<div style="font-size:var(--fs-sm);font-weight:600">🎟 手上的票券（' + ts.length + ' 張）</div>' +
    (expN ? '<div style="font-size:var(--fs-xs);color:var(--red)">' + expN + ' 張已過期</div>' : '') +
    '</div>';
  ts.forEach(function(t){
    var k = MB_TKT_KIND[t.kind] || MB_TKT_KIND.other;
    var ex = mbTktExpired(t);
    h += '<div style="padding:6px 0;border-top:1px solid var(--border);font-size:var(--fs-sm);line-height:1.7' +
         (ex ? ';opacity:.7' : '') + '">' +
      '<span style="font-size:var(--fs-xs);background:' + k.bg + ';color:#fff;padding:1px 6px;' +
      'border-radius:99px;margin-right:6px">' + k.n + '</span>' +
      mbEsc(t.name) + '　<b>' + (t.qty == null ? '？' : t.qty) + '</b>' +
      (t.expiry
        ? '<span style="font-size:var(--fs-xs);margin-left:8px;color:' + (ex ? 'var(--red)' : 'var(--muted,#948e83)') + '">' +
          (ex ? '已於 ' + t.expiry + ' 過期' : '到期 ' + t.expiry) + '</span>'
        : '') +
      mbTktSrcLine(t) +
      (mbTktRule(t) ? '<div style="font-size:var(--fs-xs);color:#A6741F;line-height:1.5">使用規範：' + mbEsc(mbTktRule(t)) + '</div>' : '') +
      '</div>';
  });
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px;padding-top:8px;border-top:1px solid var(--border);line-height:1.7">' +
       '票券只是紀錄，不影響上面的餘額。核銷仍然扣總堂數，系統不會自動判斷客人約的課能不能用這張票。</div>';
  h += '</div>';
  return h;
}
