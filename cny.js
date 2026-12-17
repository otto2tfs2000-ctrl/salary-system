/* ══════════════════════════════════════════════════════════
   🧧 過年活動（2026-12-17 先做預覽，只有 cny-admin-sketch.html 在用，正式後台還沒掛）
   大熊：獎品、機率、數量都要能自己改；不要一開始就送太多、不要送出老師和耗材的東西；免費課整個活動只抽 1 位。
   shortcut: 填的數字只記在這支手機（CNY_KEY）、名單是假的，12/26 聖誕結束後接伺服器（讀寫設定、限量、每人上限都由伺服器算）
   ══════════════════════════════════════════════════════════ */
var CNY_DEFAULT = {
  start:'2026-12-28', end:'2027-02-20', expiry:'2027-03-31',
  pointDay:4, pointCap:30, pointDayNew:2, pointCapNew:15,
  god:{ on:true, from:17, to:6, perNight:2, prizes:[
    { id:'b1', ic:'💰', nm:'紅利 1 點', type:'bonus', v:1, w:18 },
    { id:'b2', ic:'💰', nm:'紅利 2 點', type:'bonus', v:2, w:7 },
    { id:'b3', ic:'💰', nm:'紅利 3 點', type:'bonus', v:3, w:3 },
    { id:'new', ic:'🎟️', nm:'帶新朋友來，新朋友折 $100', type:'ticket', w:3, per:1, qty:30 },
    { id:'up', ic:'🖼️', nm:'畫布升級券（限選圖繪畫）', type:'ticket', w:1, per:1, qty:10 } ] },
  lamps:[150,400,700,1050,1500], lampPts:[0,0,0,0,3], lampDay:10,
  sky:{ days:3, rolls:3, balls:3, per:1 }, gameDay:1, bossDay:1,
  free:{ on:true, winners:1, date:'2027-02-20', perClass:1, perPlan:3, courses:'', weekday:true, join:true }
};
var CNY_ZONE = ['牌樓前','布莊街','茶樓街','熱鬧夜市','池塘公園'];
var CNY_KEY = 'otto2_cny_admin_draft';
function cnyLoad(){
  var d = JSON.parse(JSON.stringify(CNY_DEFAULT)), o = null;
  try { o = JSON.parse(localStorage.getItem(CNY_KEY)) } catch(e) {}
  return o && o.god && Array.isArray(o.god.prizes) ? Object.assign(d, o) : d;
}
var cnyDraft = cnyLoad(), cnyTab = 'sum', cnyPeople = 100, cnyWin = '';

function cnyEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return '&#' + c.charCodeAt(0) + ';' }) }
function cnyDays(a, b){ var d = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; return d > 0 ? d : 0 }
/* 抽 n 次、每次機率 p，最多只給 k 個時平均會拿到幾個（k 空白＝不限） */
function cnyAvg(n, p, k){
  if (k == null || k === '') return n * p;
  if (p >= 1) return Math.min(n, k);
  var q = Math.pow(1 - p, n), s = 0, left = 1;
  for (var x = 0; x < k && x <= n; x++) { s += x * q; left -= q; q = q * (n - x) / (x + 1) * p / (1 - p) }
  return s + Math.max(0, left) * k;
}
console.assert(Math.abs(cnyAvg(2, .5, 1) - .75) < 1e-9 && cnyAvg(110, .03) === 3.3, '過年活動：平均張數算錯');

/* 機率：有填的就是那個 %，剩下全部是小島裝飾；填超過 100 才照比例縮 */
function cnyRate(){ return cnyDraft.god.prizes.reduce(function(a, p){ return a + (+p.w || 0) }, 0) }
function cnyP(p){ return (+p.w || 0) / Math.max(100, cnyRate()) }
function cnySpins(){ return cnyDraft.god.on ? cnyDays(cnyDraft.start, cnyDraft.end) * (+cnyDraft.god.perNight || 0) : 0 }

function cnySet(path, el){
  var ks = path.split('.'), k = ks.pop(), o = ks.reduce(function(a, x){ return a[x] }, cnyDraft), v = el.value;
  if (el.type === 'checkbox') v = el.checked;
  else if (el.type === 'number') v = v === '' ? '' : Math.max(+el.min || 0, Math.min(+el.max || 99999, +v || 0));
  else if (el.tagName === 'SELECT') v = +v;
  o[k] = v; if (el.type === 'number') el.value = v;
  cnyKeep(true);
}
function cnyIn(path, v, type, w, label, extra){
  return '<input type="' + type + '" value="' + cnyEsc(v) + '" aria-label="' + cnyEsc(label) + '" ' + (type === 'number' ? 'min="0" inputmode="decimal" step="any" ' : '') + (extra || '') +
    ' style="width:' + w + '" onchange="cnySet(\'' + path + '\',this)">';
}
function cnyNum(path, label, extra){
  var v = path.split('.').reduce(function(a, x){ return a[x] }, cnyDraft);
  return cnyIn(path, v, 'number', '68px', label, extra);
}
function cnyChk(path, txt){
  var v = path.split('.').reduce(function(a, x){ return a[x] }, cnyDraft);
  return '<label class="cny-chk"><input type="checkbox"' + (v ? ' checked' : '') + ' onchange="cnySet(\'' + path + '\',this)"> ' + txt + '</label>';
}
function cnyRow(label, html, note){
  return '<div class="lbl-grid cny-row"><div class="cny-lb">' + label + '</div><div>' + html + (note ? '<div class="cny-note">' + note + '</div>' : '') + '</div></div>';
}
function cnyCard(t, h){ return '<div class="card"><div class="card-title">' + t + '</div>' + h + '</div>' }
function cnyF(n){ return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10) }

/* ── 會送出多少 ── */
function cnySumHtml(){
  var c = cnyDraft, n = cnySpins(), N = cnyPeople, days = cnyDays(c.start, c.end), over = '';
  var rows = c.god.prizes.filter(function(p){ return p.type === 'ticket' }).map(function(p){
    var one = cnyAvg(n, cnyP(p), p.per), free = n * cnyP(p), all = one * N, lim = p.qty !== '' && p.qty != null;
    if (lim && all > p.qty) over += '<li>「' + cnyEsc(p.nm) + '」大約 ' + cnyF(all) + ' 張會被抽到，但只有 ' + p.qty + ' 張，送完後就改送小島裝飾。</li>';
    if (!lim) over += '<li>「' + cnyEsc(p.nm) + '」沒填全部幾張，來玩的人越多就送越多。</li>';
    return '<div class="cny-out"><div class="cny-big">' + cnyF(lim ? Math.min(all, p.qty) : all) + '<small> 張</small></div><div><b>' + p.ic + ' ' + cnyEsc(p.nm) + '</b>' +
      '<div class="cny-note">' + (lim ? '最多 ' + p.qty + ' 張' : '沒有上限') + '。如果不限制每人幾張，天天來的人平均會拿到 ' + cnyF(free) + ' 張。</div></div></div>';
  }).join('');
  var god = n * c.god.prizes.reduce(function(a, p){ return a + (p.type === 'bonus' ? cnyP(p) * (+p.v || 0) : 0) }, 0);
  var cap = Math.min(+c.pointCap || 0, days * (+c.pointDay || 0));
  return cnyCard('如果每個人都天天來玩，最多會送出多少',
    '<div class="cny-line">假設有 <input type="number" min="1" max="5000" value="' + N + '" aria-label="幾位會員天天來玩" style="width:84px" onchange="cnyPeople=Math.max(1,Math.min(5000,Math.round(+this.value)||1));renderCny()"> 位會員，' + days + ' 天都來</div>' +
    '<div class="cny-out"><div class="cny-big">' + (c.free.on ? c.free.winners : 0) + '<small> 位</small></div><div><b>🎨 免費課</b><div class="cny-note">整個活動只在元宵抽，扭蛋和財神爺都抽不到。</div></div></div>' + rows +
    '<div class="cny-out"><div class="cny-big">' + (cap * N).toLocaleString() + '<small> 點</small></div><div><b>💰 紅利</b><div class="cny-note">每位最多 ' + cap + ' 點，所有遊戲加起來算。光財神爺，天天來的人平均就有 ' + cnyF(god) + ' 點，所以要有上限。</div></div></div>' +
    '<div class="cny-out"><div class="cny-big">不限</div><div><b>🏮 小島裝飾</b><div class="cny-note">遊戲裡的東西，不用成本，最常抽到的就是它。</div></div></div>' +
    (over ? '<div class="cny-tip"><b>要注意</b><ul>' + over + '</ul></div>' : '') +
    '<div class="cny-note" style="margin-top:12px">這是往多的算，實際不會每個人都天天來。天宮集滿龍珠換的升級券要看上課次數，沒有算在裡面。</div>');
}

/* ── 財神爺 ── */
function cnyGodHtml(){
  var g = cnyDraft.god, tot = cnyRate(), n = cnySpins();
  var hr = function(k, v){ var o = ''; for (var x = 0; x < 24; x++) o += '<option value="' + x + '"' + (v === x ? ' selected' : '') + '>' + x + ':00</option>'; return '<select aria-label="' + (k === 'from' ? '開始時間' : '結束時間') + '" onchange="cnySet(\'god.' + k + '\',this)">' + o + '</select>' };
  var h = cnyCard('財神爺騎雲發紅包', cnyRow('開放', cnyChk('god.on', '晚上可以點財神爺領紅包'), '關掉的話財神爺照樣飛，只會說恭喜發財。') +
    cnyRow('時間', hr('from', g.from) + ' 到隔天 ' + hr('to', g.to)) + cnyRow('次數', '每人每晚 ' + cnyNum('god.perNight', '每人每晚幾次', 'max="10"') + ' 次'));
  var p = g.prizes.map(function(p, i){
    var k = 'god.prizes.' + i + '.', t = p.type === 'ticket';
    return '<div class="cny-pz"><div class="cny-pz-h"><span>' + p.ic + '</span>' + cnyIn(k + 'nm', p.nm, 'text', '100%', '獎品名稱', 'maxlength="30"') + '</div><div class="cny-line">' +
      '<label>機率 ' + cnyNum(k + 'w', p.nm + ' 機率', 'max="100"') + ' %</label>' +
      (t ? '<label>每人最多 ' + cnyNum(k + 'per', p.nm + ' 每人最多幾張') + ' 張</label><label>全部 ' + cnyNum(k + 'qty', p.nm + ' 全部幾張') + ' 張</label>'
         : '<label>送 ' + cnyNum(k + 'v', p.nm + ' 點數', 'max="20"') + ' 點</label>') +
      '<button class="btn btn-del btn-sm" onclick="cnyDel(' + i + ')">刪除</button></div></div>';
  }).join('');
  return h + cnyCard('紅包裡有什麼', p +
    '<div class="cny-pz" data-live><b>🏮 小島裝飾</b>　' + (tot <= 100 ? '剩下的 <b>' + cnyF(100 - tot) + '%</b> 都是它，不用填' : '<b style="color:var(--red)">上面加起來 ' + cnyF(tot) + '%，超過 100% 了，請調低</b>') + '</div>' +
    '<div class="row" style="margin-top:14px"><button class="btn btn-outline btn-sm" onclick="cnyAdd(\'bonus\')">＋ 加紅利</button><button class="btn btn-outline btn-sm" onclick="cnyAdd(\'ticket\')">＋ 加票券</button></div>' +
    '<div class="cny-note" style="margin-top:12px">「每人最多」和「全部」空白就是不限。送完或拿滿了，會自動改送小島裝飾，不會多送。<span data-live>整個活動每人最多可以抽 ' + n + ' 次。</span></div>');
}
function cnyAdd(t){ cnyDraft.god.prizes.push(t === 'bonus' ? { id:'x' + Date.now(), ic:'💰', nm:'紅利 1 點', type:t, v:1, w:1 } : { id:'x' + Date.now(), ic:'🎟️', nm:'新票券', type:t, w:1, per:1, qty:10 }); cnyKeep() }
function cnyDel(i){ if (confirm('要刪掉「' + cnyDraft.god.prizes[i].nm + '」嗎？')) { cnyDraft.god.prizes.splice(i, 1); cnyKeep() } }

/* ── 燈籠、天宮、遊戲 ── */
function cnyTownHtml(){
  var c = cnyDraft;
  return cnyCard('一起點亮老街燈籠', c.lamps.map(function(t, i){
      return cnyRow(CNY_ZONE[i], '累積 ' + cnyNum('lamps.' + i, CNY_ZONE[i] + ' 幾盞') + ' 盞，紅利 ' + cnyNum('lampPts.' + i, CNY_ZONE[i] + ' 紅利', 'max="20"') + ' 點') }).join('') +
      cnyRow('每天', '每人最多點 ' + cnyNum('lampDay', '每人每天幾盞') + ' 盞', '盞數是全部人加起來的。有點過燈的人才有獎，一段領一次。紅利填 0 就是送小島裝飾。')) +
    cnyCard('貔貅上天宮', cnyRow('誰能玩', '上課當天起 ' + cnyNum('sky.days', '上課當天起幾天') + ' 天，每次預約擲 ' + cnyNum('sky.rolls', '每次預約擲幾次') + ' 次') +
      cnyRow('龍珠', '集滿 ' + cnyNum('sky.balls', '集滿幾顆') + ' 顆換 1 張畫布升級券，每人最多 ' + cnyNum('sky.per', '天宮升級券每人最多') + ' 張', '有來上課才拿得到。')) +
    cnyCard('小遊戲和老闆', cnyRow('小遊戲', '每款每天送 ' + cnyNum('gameDay', '每款遊戲每天送幾樣') + ' 樣小島裝飾') + cnyRow('四位老闆', '每位每天送 ' + cnyNum('bossDay', '每位老闆每天送幾樣') + ' 樣小島裝飾'));
}

/* ── 元宵抽免費課 ── */
var CNY_DEMO = [['示範家長 A', 3, 1], ['示範家長 B', 4, 0], ['示範家長 C', 1, 0], ['示範家長 D', 0, 1]];
function cnyTickets(x){ return x[1] * (+cnyDraft.free.perClass || 0) + x[2] * (+cnyDraft.free.perPlan || 0) }
function cnyDraw(){
  var bag = []; CNY_DEMO.forEach(function(x){ for (var i = 0; i < cnyTickets(x); i++) bag.push(x[0]) });
  cnyWin = bag.length ? bag[Math.random() * bag.length | 0] : ''; renderCny();
}
function cnyFreeHtml(){
  var f = cnyDraft.free, tot = CNY_DEMO.reduce(function(a, x){ return a + cnyTickets(x) }, 0);
  return cnyCard('元宵抽一堂免費課', cnyRow('開放', cnyChk('free.on', '要辦這個抽獎')) + cnyRow('抽幾位', cnyNum('free.winners', '抽幾位', 'max="10"') + ' 位') +
      cnyRow('抽獎日', cnyIn('free.date', f.date, 'date', '170px', '抽獎日')) +
      cnyRow('抽獎券', '付費上課 1 次給 ' + cnyNum('free.perClass', '上課一次幾張') + ' 張，買方案給 ' + cnyNum('free.perPlan', '買方案幾張') + ' 張', '沒有消費就沒有抽獎券，系統自動算，不用手動發。')) +
    cnyCard('中獎的人可以上什麼課', cnyRow('指定課程', cnyIn('free.courses', f.courses, 'text', '100%', '指定課程', 'placeholder="還沒決定，例如：選圖繪畫" maxlength="80"')) +
      cnyRow('限制', cnyChk('free.weekday', '只能平日') + cnyChk('free.join', '那個時段要已經有別的客人'), '這樣不用為了他多排一位老師。')) +
    cnyCard('抽獎券名單（示範資料）', '<div data-live>' + CNY_DEMO.map(function(x){ var t = cnyTickets(x);
        return '<div class="cny-ppl' + (cnyWin === x[0] ? ' win' : '') + '"><b>' + x[0] + '</b><span>上課 ' + x[1] + ' 次・方案 ' + x[2] + ' 個</span><span>' + t + ' 張・' + (tot ? Math.round(t / tot * 100) : 0) + '%</span></div>' }).join('') + '</div>' +
      '<div class="row" style="margin-top:14px"><button class="btn btn-outline" onclick="cnyDraw()"' + (tot ? '' : ' disabled') + '>試抽一次</button><span aria-live="polite">' + (cnyWin ? '🎉 抽到 <b>' + cnyWin + '</b>' : '') + '</span></div>' +
      '<div class="cny-note" style="margin-top:10px">正式版當天由你在這裡按抽獎，抽出來會留紀錄，不能重抽。</div>');
}

/* ── 活動設定 ── */
function cnySetHtml(){
  var c = cnyDraft, days = cnyDays(c.start, c.end);
  return cnyCard('活動時間', cnyRow('開始', cnyIn('start', c.start, 'date', '170px', '開始日期')) + cnyRow('結束', cnyIn('end', c.end, 'date', '170px', '結束日期'), '<span data-live>' + (days ? '共 ' + days + ' 天' : '<b style="color:var(--red)">結束日要在開始日之後</b>') + '</span>') +
      cnyRow('票券用到', cnyIn('expiry', c.expiry, 'date', '170px', '票券期限'), '抽到的券在這天以前要用掉，過期就不能用。')) +
    cnyCard('每人最多拿多少紅利', cnyRow('會員', '每天 ' + cnyNum('pointDay', '會員每天紅利') + ' 點，整個活動 ' + cnyNum('pointCap', '會員整個活動紅利') + ' 點') +
      cnyRow('非會員', '每天 ' + cnyNum('pointDayNew', '非會員每天紅利') + ' 點，整個活動 ' + cnyNum('pointCapNew', '非會員整個活動紅利') + ' 點', '財神爺、燈籠、遊戲全部加起來算。拿滿後改送小島裝飾，客人不會看到「領滿了」。聖誕是會員 50、非會員 25。'));
}

var CNY_TABS = { sum:['會送出多少', cnySumHtml], god:['財神爺', cnyGodHtml], town:['燈籠・天宮', cnyTownHtml], free:['元宵抽課', cnyFreeHtml], set:['活動設定', cnySetHtml] };
function cnyGo(t){ cnyTab = t; renderCny(); scrollTo(0, 0) }
function renderCny(){
  var el = document.getElementById('cny-body'); if (!el) return;
  el.innerHTML = '<div class="cny-tabs">' + Object.keys(CNY_TABS).map(function(k){ return '<button class="btn btn-sm' + (k === cnyTab ? ' btn-gold' : '') + '" aria-pressed="' + (k === cnyTab) + '" onclick="cnyGo(\'' + k + '\')">' + CNY_TABS[k][0] + '</button>' }).join('') + '</div>' +
    CNY_TABS[cnyTab][1]() + '<div class="cny-save"><button class="btn btn-outline" onclick="cnyReset()">恢復原本的數字</button><button class="btn btn-gold" onclick="cnyCopy()">填好了，複製整份</button></div>' +
    '<div id="cny-msg" class="cny-msg" aria-live="polite"></div><textarea id="cny-out" class="cny-copy" readonly hidden rows="14" aria-label="填好的設定"></textarea>';
}
function cnyMsg(s){ document.getElementById('cny-msg').textContent = s }
/* 改一格時只換會跟著變的字（data-live），不整頁重畫：不然手機上接著點下一格會點空 */
function cnyLive(){
  var n = document.createElement('div'), now = document.querySelectorAll('#cny-body [data-live]'); n.innerHTML = CNY_TABS[cnyTab][1]();
  n.querySelectorAll('[data-live]').forEach(function(x, i){ if (now[i]) now[i].innerHTML = x.innerHTML });
  document.getElementById('cny-out').hidden = true;
}
function cnyKeep(one){
  var ok = true; try { localStorage.setItem(CNY_KEY, JSON.stringify(cnyDraft)) } catch(e) { ok = false }
  if (one) cnyLive(); else renderCny();
  cnyMsg(ok ? '✓ 已記在這支手機' : '這支手機記不住，填完請直接複製');
}
function cnyReset(){ if (confirm('你改過的數字會全部清掉，回到原本的數字，確定嗎？')) { cnyDraft = JSON.parse(JSON.stringify(CNY_DEFAULT)); cnyKeep() } }
/* 整份設定寫成看得懂的字，貼回對話用 */
function cnyText(){
  var c = cnyDraft, f = c.free, u = function(v){ return v === '' || v == null ? '不限' : v }, on = function(v){ return v ? '開' : '關' };
  return ['【過年活動設定】', '活動 ' + c.start + ' ～ ' + c.end + '，票券用到 ' + c.expiry,
    '紅利上限：會員每天 ' + u(c.pointDay) + '、全部 ' + u(c.pointCap) + '；非會員每天 ' + u(c.pointDayNew) + '、全部 ' + u(c.pointCapNew),
    '財神爺：' + on(c.god.on) + '，' + c.god.from + ':00～隔天 ' + c.god.to + ':00，每人每晚 ' + u(c.god.perNight) + ' 次'
  ].concat(c.god.prizes.map(function(p){ return '・' + p.nm + '：機率 ' + (p.w || 0) + '%，' + (p.type === 'ticket' ? '每人最多 ' + u(p.per) + ' 張，全部 ' + u(p.qty) + ' 張' : '送 ' + (p.v || 0) + ' 點') }),
    '・小島裝飾：剩下的 ' + cnyF(Math.max(0, 100 - cnyRate())) + '%',
    '燈籠：' + c.lamps.map(function(n, i){ return CNY_ZONE[i] + ' ' + n + ' 盞／紅利 ' + (c.lampPts[i] || 0) }).join('、') + '；每人每天最多 ' + u(c.lampDay) + ' 盞',
    '天宮：上課當天起 ' + c.sky.days + ' 天，每次預約擲 ' + c.sky.rolls + ' 次，龍珠 ' + c.sky.balls + ' 顆換升級券，每人最多 ' + u(c.sky.per) + ' 張',
    '每天送裝飾：小遊戲每款 ' + c.gameDay + ' 樣、老闆每位 ' + c.bossDay + ' 樣',
    '元宵免費課：' + on(f.on) + '，' + f.date + ' 抽 ' + f.winners + ' 位；上課 ' + f.perClass + ' 張、方案 ' + f.perPlan + ' 張；課程：' + (f.courses || '還沒填') + '；只能平日 ' + on(f.weekday) + '；要有別的客人 ' + on(f.join)).join('\n');
}
async function cnyCopy(){
  var o = document.getElementById('cny-out'), ok = true;
  o.value = cnyText(); o.hidden = false;
  try { await navigator.clipboard.writeText(o.value) } catch(e) { o.select(); ok = document.execCommand('copy') }
  cnyMsg(ok ? '✓ 已經複製好，回到對話貼上就可以' : '沒辦法自動複製，請長按下面的文字全選複製');
}
