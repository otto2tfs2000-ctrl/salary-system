/* ══════════════════════════════════════════════════════════
   🧧 過年活動（2026-12-17）：「藝術家小活動」裡的一頁
   大熊：獎品、機率、數量都要能自己改；不要一開始就送太多、不要送出老師和耗材的東西；免費課整個活動只抽 1 位。
   設定存在雲端 cny/config，一律透過伺服器（/staff/cny、/staff/cny/save）讀寫；這裡的 CNY_DEFAULT 只是還沒存過時的起始數字。
   過年遊戲全部照這份設定發獎（伺服器 /cny/…）
   ══════════════════════════════════════════════════════════ */
var CNY_DEFAULT = {
  start:'2026-12-28', end:'2027-02-20', expiry:'2027-03-31',
  pointDay:2, pointCap:30, pointDayNew:1, pointCapNew:10,
  god:{ on:true, from:17, to:6, perNight:2, prizes:[
    { id:'b1', ic:'💰', nm:'紅利 1 點', type:'bonus', v:1, w:9 },
    { id:'b2', ic:'💰', nm:'紅利 2 點', type:'bonus', v:2, w:3.5 },
    { id:'b3', ic:'💰', nm:'紅利 3 點', type:'bonus', v:3, w:1.5 },
    { id:'d100', ic:'🎟️', nm:'課程折 $100（上過體驗課才能用，不和優惠價併用）', type:'ticket', w:2, per:1, qty:10 },
    { id:'d50', ic:'🎟️', nm:'課程折 $50（上過體驗課才能用，不和優惠價併用）', type:'ticket', w:4, per:1, qty:30 },
    { id:'up', ic:'🖼️', nm:'畫布升級券（限選圖繪畫）', type:'ticket', w:1, per:1, qty:20 } ] },
  lamps:[150,400,700,1050,1500], lampPts:[0,0,0,0,3], lampDay:10,
  sky:{ days:3, rolls:3, balls:3, per:1 }, bag:{ on:false, from:'2027-02-05', to:'2027-02-10', base:8, prizes:[{ id:'bag1', v:18, w:10, qty:10 },{ id:'bag2', v:88, w:3, qty:3 }] }, gameDay:1, bossDay:1, gacha:{ day:1, book:1 }, riddle:{ from:'2027-02-14', q:'', a:'', pts:0 },
  name:'過年小鎮', jumpPts:1, theme:{ jump:{ from:'2026-12-28', to:'2027-02-04' }, brick:{ from:'2027-02-05', to:'2027-02-20' } },
  garden:{ gacha:20, game:10, grow:1, day:1, until:'2027-03-31', expiry:'2027-04-30', prizes:[] },
  free:{ on:true, winners:1, date:'2027-02-20', perClass:1, perPlan:3, courses:'', weekday:true, join:true, min:50 }
};
var CNY_ZONE = ['牌樓前','布莊街','茶樓街','熱鬧夜市','池塘公園'];
var CNY_NAMES = ['年年有島','燈火人家','島上有人家','畫裡的小島','春暖小島','過年小鎮'];
var cnyDraft = null, cnyMeta = null, cnyStock = {}, cnyLamps = 0, cnyTk = null, cnyDirty = false, cnyTab = 'sum', cnyPeople = 100;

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
  else if (el.type === 'number') v = v === '' ? (k === 'per' || k === 'qty' ? '' : 0) : Math.max(+el.min || 0, Math.min(+el.max || 99999, +v || 0));
  else if (el.tagName === 'SELECT') v = +v;
  o[k] = v; if (el.type === 'number') el.value = v;
  cnyTouch(); cnyLive();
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

/* ── 試算：只算給老闆看，不能改、不用存；每一列帶他去真正能改的那頁 ── */
function cnyTo(t){ return ' <button class="btn btn-outline btn-sm" onclick="cnyGo(\'' + t + '\')">去「' + CNY_TABS[t][0] + '」改</button>' }
function cnySumHtml(){
  var c = cnyDraft, n = cnySpins(), N = cnyPeople, days = cnyDays(c.start, c.end), over = '';
  var rows = c.god.prizes.filter(function(p){ return p.type === 'ticket' }).map(function(p){
    var one = cnyAvg(n, cnyP(p), p.per), all = one * N, lim = p.qty !== '' && p.qty != null;
    if (lim && all > p.qty) over += '<li>「' + cnyEsc(p.nm) + '」可能不夠送：照現在的機率大約會抽到 ' + cnyF(all) + ' 張，你只準備 ' + p.qty + ' 張。送完後會改送小島裝飾，不會多送。</li>';
    if (!lim) over += '<li>「' + cnyEsc(p.nm) + '」沒填全部幾張，來玩的人越多就送越多。</li>';
    return '<div class="cny-out"><div class="cny-big">' + cnyF(lim ? Math.min(all, p.qty) : all) + '<small> 張</small></div><div><b>' + p.ic + ' ' + cnyEsc(p.nm) + '</b>' +
      '<div class="cny-note">' + (lim ? '你設定全部只有 ' + p.qty + ' 張，送完就沒有了。' : '你沒有設定全部幾張，來玩的人越多就送越多。') + cnyTo('god') + '</div></div></div>';
  }).join('');
  var cap = Math.min(+c.pointCap || 0, days * (+c.pointDay || 0));
  return cnyCard('照現在的設定，最多會送掉多少',
    '<div class="cny-tip" style="margin-bottom:12px">這一頁<b>只是試算，不用填</b>，讓你先知道最多會送掉多少。真正要改獎品和數量，在後面幾頁；那邊一改，這裡就跟著重算。</div>' +
    '<div class="cny-line">假設有 <input type="number" min="1" max="5000" value="' + N + '" aria-label="幾位會員天天來玩" style="width:84px" onchange="cnyPeople=Math.max(1,Math.min(5000,Math.round(+this.value)||1));renderCny()"> 位會員，' + days + ' 天每天都來（這個數字只用來試算）</div>' +
    '<div class="cny-out"><div class="cny-big">' + (c.free.on ? c.free.winners : 0) + '<small> 位</small></div><div><b>🎨 免費課</b><div class="cny-note">元宵抽的，扭蛋和財神爺都抽不到。' + cnyTo('free') + '</div></div></div>' +
    '<div class="cny-out"><div class="cny-big">2<small> 堂</small></div><div><b>🎨 開好運的水晶星辰課</b><div class="cny-note">「貔貅開好運」四色全中（1/1001）送的，全部最多 2 堂。另外會員中三色可以抽藝術提袋，最多 5 個。兩種都是會員專屬，全部玩家沒滿預定人數就不開放（人數在「元宵抽課」改，兩邊共用）。中過大獎、或以前玩遊戲中過整堂課的人，不會再中。要改跟 Claude 說。</div></div></div>' + rows +
    '<div class="cny-out"><div class="cny-big">' + (cap * N).toLocaleString() + '<small> 點</small></div><div><b>💰 紅利</b><div class="cny-note">你設定每位最多 ' + cap + ' 點（所有遊戲加起來），' + N + ' 位就是這麼多。' + cnyTo('set') + '</div></div></div>' +
    c.garden.prizes.filter(function(p){ return p.type === 'ticket' }).map(function(p){
      return '<div class="cny-out"><div class="cny-big">' + (p.qty === '' || p.qty == null ? '不限' : p.qty + '<small> 個</small>') + '</div><div><b>' + p.ic + ' ' + cnyEsc(p.nm) + '</b><div class="cny-note">花信深處用 ' + p.need + ' 朵花換。' + cnyTo('garden') + '</div></div></div>' }).join('') +
    '<div class="cny-out"><div class="cny-big">不限</div><div><b>🏮 小島裝飾</b><div class="cny-note">遊戲裡的東西，不用成本，最常抽到的就是它。</div></div></div>' +
    (over ? '<div class="cny-tip"><b>要注意</b><ul>' + over + '</ul></div>' : '') +
    '<div class="cny-note" style="margin-top:12px">這是算最多的情況，實際會比這個少。天宮集滿龍珠換的升級券要看上課次數，沒有算在裡面。</div>');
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
      (t ? '<label>每人最多 ' + cnyNum(k + 'per', p.nm + ' 每人最多幾張') + ' 張</label><label>全部 ' + cnyNum(k + 'qty', p.nm + ' 全部幾張') + ' 張</label><span class="cny-note">已送出 ' + (cnyStock[p.id] || 0) + ' 張</span>'
         : '<label>送 ' + cnyNum(k + 'v', p.nm + ' 點數', 'max="20"') + ' 點</label>') +
      '<button class="btn btn-del btn-sm" onclick="cnyDel(' + i + ')">刪除</button></div></div>';
  }).join('');
  return h + cnyCard('紅包裡有什麼', p +
    '<div class="cny-pz" data-live><b>🏮 小島裝飾</b>　' + (tot <= 100 ? '剩下的 <b>' + cnyF(100 - tot) + '%</b> 都是它，不用填' : '<b style="color:var(--red)">上面加起來 ' + cnyF(tot) + '%，超過 100% 了，請調低</b>') + '</div>' +
    '<div class="row" style="margin-top:14px"><button class="btn btn-outline btn-sm" onclick="cnyAdd(\'bonus\')">＋ 加紅利</button><button class="btn btn-outline btn-sm" onclick="cnyAdd(\'ticket\')">＋ 加票券</button></div>' +
    '<div class="cny-note" style="margin-top:12px">折 $100、折 $50 只有還不是會員的人抽得到，拿到起三個月內用；8 號、10 號畫布只有會員抽得到；其他大家都有。「每人最多」和「全部」空白就是不限。送完或拿滿了，會自動改送小島裝飾，不會多送。<span data-live>整個活動每人最多可以抽 ' + n + ' 次。</span></div>');
}
function cnyAdd(t){ cnyDraft.god.prizes.push(t === 'bonus' ? { id:'x' + Date.now(), ic:'💰', nm:'紅利 1 點', type:t, v:1, w:1 } : { id:'x' + Date.now(), ic:'🎟️', nm:'新票券', type:t, w:1, per:1, qty:10 }); cnyTouch(); renderCny() }
function cnyDel(i, g){ var l = cnyDraft[g || 'god'].prizes; if (confirm('要刪掉「' + l[i].nm + '」嗎？')) { l.splice(i, 1); cnyTouch(); renderCny() } }

/* ── 過年花園：肥料從哪裡拿、開的花換什麼 ── */
function cnyGardenHtml(){
  var g = cnyDraft.garden;
  return cnyCard('肥料（遊戲裡的道具）', cnyRow('扭蛋', '每扭一次，有 ' + cnyNum('garden.gacha', '扭蛋掉肥料機率', 'max="100"') + ' % 會多送一包') +
      cnyRow('小遊戲', '過關拿獎時，有 ' + cnyNum('garden.game', '小遊戲掉肥料機率', 'max="100"') + ' % 會多送一包', '跟著小島裝飾一起送，所以每款遊戲一天有機會的次數，跟「燈籠・天宮」那頁的小遊戲次數一樣。填 0 就不送。') +
      cnyRow('效果', '一包多長 ' + cnyNum('garden.grow', '一包肥料多長幾天', 'max="10"') + ' 天，每盆每天最多用 ' + cnyNum('garden.day', '每盆每天最多幾包', 'max="20"') + ' 包', '施肥之後，黃掉的葉子會馬上變綠。')) +
    cnyCard('開的花可以換什麼', '<div class="cny-tip">2026-12-24 起先不開放換禮物，花園就是單純養成。下面就算有填，客人也看不到。</div>' + (g.prizes.length ? '' : '<div class="cny-tip">還沒放禮物，客人現在看不到「換禮物」。按下面加第一個。</div>') + g.prizes.map(function(p, i){
      var k = 'garden.prizes.' + i + '.', t = p.type === 'ticket';
      return '<div class="cny-pz"><div class="cny-pz-h"><span>' + p.ic + '</span>' + cnyIn(k + 'nm', p.nm, 'text', '100%', '禮物名稱', 'maxlength="30"') + '</div><div class="cny-line"><label>要 ' + cnyNum(k + 'need', p.nm + ' 要幾朵花', 'max="48"') + ' 朵花</label>' +
        (t ? '<label>每人最多 ' + cnyNum(k + 'per', p.nm + ' 每人最多幾個') + ' 個</label><label>全部 ' + cnyNum(k + 'qty', p.nm + ' 全部幾個') + ' 個</label><span class="cny-note">已換走 ' + (cnyStock[p.id] || 0) + ' 個</span>'
           : '<label>送 ' + cnyNum(k + 'v', p.nm + ' 點數', 'max="20"') + ' 點</label>') +
        '<button class="btn btn-del btn-sm" onclick="cnyDel(' + i + ',\'garden\')">刪除</button></div></div>' }).join('') +
      '<div class="row" style="margin-top:14px"><button class="btn btn-outline btn-sm" onclick="cnyGAdd(\'ticket\')">＋ 加禮物</button><button class="btn btn-outline btn-sm" onclick="cnyGAdd(\'bonus\')">＋ 加紅利</button></div>' +
      '<div class="cny-note" style="margin-top:12px">一盆開花那天有 3 朵，之後每天多一朵，最多 12 朵，四盆全開是 48 朵。換掉的花只是扣數字，盆子裡的花不會不見。「每人最多」和「全部」空白就是不限。<br>禮物會變成一張票券，放進會員的票券，客人來店裡再核銷。紅利也算在每人紅利上限裡。</div>') +
    cnyCard('期限', cnyRow('換禮物到', cnyIn('garden.until', g.until, 'date', '170px', '換禮物期限'), '現在沒有開放換禮物，先不用管。花園本身：會員一直能澆，其他人到 2/28。') + cnyRow('票券用到', cnyIn('garden.expiry', g.expiry, 'date', '170px', '花園票券期限')));
}
function cnyGAdd(t){ cnyDraft.garden.prizes.push(t === 'bonus' ? { id:'g' + Date.now(), ic:'💰', nm:'紅利 1 點', type:t, v:1, need:3 } : { id:'g' + Date.now(), ic:'🎁', nm:'新禮物', type:t, need:12, per:1, qty:10 }); cnyTouch(); renderCny() }
function cnyName(n){ cnyDraft.name = n; cnyTouch(); renderCny() }

/* ── 燈籠、天宮、遊戲 ── */
function cnyTownHtml(){
  var c = cnyDraft;
  return cnyCard('一起點亮老街燈籠', '<div class="cny-tip">目前全店點了 <b>' + cnyLamps + '</b> 盞（員工測試的不算）</div>' + c.lamps.map(function(t, i){
      return cnyRow(CNY_ZONE[i], '累積 ' + cnyNum('lamps.' + i, CNY_ZONE[i] + ' 幾盞') + ' 盞，紅利 ' + cnyNum('lampPts.' + i, CNY_ZONE[i] + ' 紅利', 'max="20"') + ' 點') }).join('') +
      cnyRow('每天', '每人最多點 ' + cnyNum('lampDay', '每人每天幾盞') + ' 盞', '盞數是全部人加起來的。有點過燈的人才有獎，一段領一次。紅利填 0 就是送小島裝飾。客人點一下，就把今天的份一次點完。')) +
    cnyCard('貔貅上天宮', cnyRow('誰能玩', '上課當天起 ' + cnyNum('sky.days', '上課當天起幾天') + ' 天，每次預約擲 ' + cnyNum('sky.rolls', '每次預約擲幾次') + ' 次') +
      cnyRow('龍珠', '集滿 ' + cnyNum('sky.balls', '集滿幾顆') + ' 顆換 1 張畫布升級券，每人最多 ' + cnyNum('sky.per', '天宮升級券每人最多') + ' 張', '有來上課才拿得到。目前送出 ' + (cnyStock.skyup || 0) + ' 張。標「未到」的不能玩。')) +
    cnyCard('過年扭蛋', cnyRow('每天', '每人免費扭 ' + cnyNum('gacha.day', '每天免費扭幾次', 'max="20"') + ' 次，當天線上約課再多 ' + cnyNum('gacha.book', '線上約課多扭幾次', 'max="20"') + ' 次', '扭到的是小島裝飾，有時多一包肥料（機率在「花園」那頁改），不扣紅利。')) +
    cnyCard('元宵猜燈謎', cnyRow('哪天開始', cnyIn('riddle.from', cnyDraft.riddle.from, 'date', '170px', '燈謎開始日期'), '每天自動換 3 題，跟畫畫有關，不用出題。員工隨時都能先玩。') +
      cnyRow('店裡的題目', cnyIn('riddle.q', cnyDraft.riddle.q, 'text', '100%', '店裡的題目', 'placeholder="例如：吧台上那隻貔貅是什麼顏色？" maxlength="80"') + cnyIn('riddle.a', cnyDraft.riddle.a, 'text', '100%', '答案', 'placeholder="答案。兩種寫法都算對就用 / 隔開，例如：藍色/藍" maxlength="60"'), '答案要來店裡才找得到，客人在手機看不到答案。題目空著就不會出現。') +
      cnyRow('答對送', '紅利 ' + cnyNum('riddle.pts', '店裡題答對送幾點', 'max="20"') + ' 點', '每人整個活動送一次，也算在每人紅利上限裡。填 0 就送小島裝飾。')) +
    cnyCard('主題遊戲（限時拿紅利）', cnyRow('貔貅跳跳', cnyIn('theme.jump.from', c.theme.jump.from, 'date', '170px', '貔貅跳跳開始日期') + ' 到 ' + cnyIn('theme.jump.to', c.theme.jump.to, 'date', '170px', '貔貅跳跳結束日期'), '日期內過關才有紅利，日期外照樣能玩，只送小島裝飾。') +
      cnyRow('打磚頭', cnyIn('theme.brick.from', c.theme.brick.from, 'date', '170px', '打磚頭開始日期') + ' 到 ' + cnyIn('theme.brick.to', c.theme.brick.to, 'date', '170px', '打磚頭結束日期'), '開始日之前是灰的，不能玩。員工隨時能先玩。') +
      cnyRow('紅利', '每款一天最多 ' + cnyNum('jumpPts', '主題遊戲一天最多幾點', 'max="20"') + ' 點', '一天只算第一次，也算在每人紅利上限裡。')) +
    cnyCard('小遊戲和老闆', cnyRow('小遊戲', '每款每天送 ' + cnyNum('gameDay', '每款遊戲每天送幾樣') + ' 樣小島裝飾', '填 0 就不送。') + cnyRow('四位老闆', '每位每天送 ' + cnyNum('bossDay', '每位老闆每天送幾樣') + ' 樣小島裝飾'));
}

/* ── 元宵抽免費課 ── */
function cnyFreeHtml(){
  var f = cnyDraft.free;
  return cnyCard('元宵抽一堂免費課', cnyRow('開放', cnyChk('free.on', '要辦這個抽獎')) + cnyRow('抽幾位', cnyNum('free.winners', '抽幾位', 'max="10"') + ' 位') +
      cnyRow('滿幾位才抽', '全部玩家滿 ' + cnyNum('free.min', '滿幾位才抽') + ' 位', '沒滿就不抽，「開好運」的大獎也不開放。條件會寫在客人看得到的規則裡。') +
      cnyRow('抽獎日', cnyIn('free.date', f.date, 'date', '170px', '抽獎日')) +
      cnyRow('抽獎券', '付費上課 1 次給 ' + cnyNum('free.perClass', '上課一次幾張') + ' 張，買方案給 ' + cnyNum('free.perPlan', '買方案幾張') + ' 張', '沒有消費就沒有抽獎券，系統自動算，不用手動發。')) +
    cnyCard('中獎的人可以上什麼課', cnyRow('指定課程', cnyIn('free.courses', f.courses, 'text', '100%', '指定課程', 'placeholder="還沒決定，例如：選圖繪畫" maxlength="80"')) +
      cnyRow('限制', cnyChk('free.weekday', '只能平日') + cnyChk('free.join', '那個時段要已經有別的客人'), '這樣不用為了他多排一位老師。')) +
    cnyCard('抽獎券名單', '<div id="cny-tk"><div class="cny-note">讀取中…</div></div>');
}

/* 抽獎券名單：伺服器照核銷和賣方案的紀錄當場算；照「已儲存」的設定，不是畫面上改到一半的 */
async function cnyTkLoad(){
  try { cnyTk = await staffApi('/staff/cny/tickets', {}) } catch(e) { cnyTk = { err: e.message } }
  cnyTkShow();
}
function cnyTkShow(){
  var el = document.getElementById('cny-tk'); if (!el || !cnyTk) return;
  if (cnyTk.err) { el.innerHTML = '<div class="cny-note">' + cnyEsc(cnyTk.err) + '</div><button class="btn btn-outline btn-sm" style="margin-top:10px" onclick="cnyTkLoad()">再讀一次</button>'; return }
  var l = cnyTk.list || [], d = cnyTk.draw, sum = l.reduce(function(a, x){ return a + x.n }, 0), who = function(x){ return cnyEsc(x.name || '沒有名字') + '　' + cnyEsc(x.phone) + '（' + x.n + ' 張）' };
  var win = d ? Object.values(d.winners || {}) : [], miss = win.some(function(x){ return !x.sent });
  el.innerHTML = (d ? '<div class="cny-tip"><b>🎉 中獎的人</b><br>' + win.map(function(x){ return who(x) + (x.sent ? '，免費課的券已經放進會員票券' : '，<b style="color:var(--red)">券還沒發成功</b>') }).join('<br>') + '<div class="cny-note">系統不會自動通知，請自己告訴他。</div></div>' : '') +
    '<div class="cny-line">目前 <b>' + l.length + '</b> 位，共 <b>' + sum + '</b> 張</div><div id="cny-try" class="cny-note" role="status"></div>' +
    '<div class="row" style="margin:12px 0"><button class="btn btn-outline btn-sm" onclick="cnyDrawGo(this,true)">試抽看看（不算數）</button>' + (!d || miss ? '<button class="btn btn-gold btn-sm" onclick="cnyDrawGo(this)">' + (d ? '補發沒成功的券' : '正式抽獎') + '</button>' : '') + '</div>' +
    l.slice(0, 200).map(function(x){ return '<div class="cny-tk"><span>' + cnyEsc(x.name || '沒有名字') + ' <small>' + cnyEsc(x.phone) + '</small></span><span><b>' + x.n + ' 張</b> <small>上課 ' + x.c + '・方案 ' + x.p + '</small></span></div>' }).join('') + (l.length > 200 ? '<div class="cny-note">只列出前 200 位，抽獎會算全部的人。</div>' : '');
}
async function cnyDrawGo(b, test){
  if (!test && !(cnyTk && cnyTk.draw) && !confirm('正式抽獎只能抽一次，抽完會直接把免費課的券發給中獎的人。\n\n確定現在抽嗎？')) return;
  b.disabled = true;
  try {
    var j = await staffApi('/staff/cny/draw', { test: !!test });
    if (test) document.getElementById('cny-try').textContent = '試抽結果：' + Object.values(j.draw.winners).map(function(x){ return (x.name || x.phone) + '（' + x.n + ' 張）' }).join('、');
    else return cnyTkLoad();
  } catch(e) { document.getElementById('cny-try').textContent = e.message; if (!test) cnyTkLoad() }
  b.disabled = false;
}

/* ── 過年紅包：會員每人一次（2026-12-24） ── */
function cnyBagHtml(){
  var b = cnyDraft.bag, N = cnyPeople, extra = b.prizes.reduce(function(a, x){ return a + Math.max(0, x.v - b.base) * Math.min(+x.qty || 0, N * (+x.w || 0) / 100) }, 0), tot = Math.round(N * b.base + extra);
  return cnyCard('過年紅包', '<div class="cny-tip">會員每人領一次，按鈕會出現在「遊戲島」右上角。非會員看不到。員工現在就看得到，可以先試，不會入帳。</div>' +
      cnyRow('開放', cnyChk('bag.on', '讓客人領紅包')) + cnyRow('日期', cnyIn('bag.from', b.from, 'date', '170px', '紅包開始日期') + ' 到 ' + cnyIn('bag.to', b.to, 'date', '170px', '紅包結束日期'))) +
    cnyCard('紅包裡放多少', cnyRow('人人有', cnyNum('bag.base', '人人有幾點', 'max="200"') + ' 點') +
      b.prizes.map(function(x, i){ var k = 'bag.prizes.' + i + '.'; return cnyRow('限量 ' + (i + 1), cnyNum(k + 'v', '限量幾點', 'max="200"') + ' 點，機率 ' + cnyNum(k + 'w', '限量機率', 'max="100"') + ' %，共 ' + cnyNum(k + 'qty', '限量幾個') + ' 個', '已送出 ' + (cnyStock[x.id] || 0) + ' 個。送完就給人人有的點數。') }).join('') +
      '<div class="cny-note" style="margin-top:12px" data-live>以 ' + N + ' 位會員都來領估算，大約送出 <b>' + tot.toLocaleString() + ' 點</b>，照選品館儲值點換算約 ' + Math.round(tot * 7.1).toLocaleString() + '～' + Math.round(tot * 9.1).toLocaleString() + ' 元。紅包不佔會員每月 15 點。</div>');
}
/* ── 活動設定 ── */
function cnySetHtml(){
  var c = cnyDraft, days = cnyDays(c.start, c.end);
  return cnyCard('小鎮的名字', '<div class="cny-tabs">' + CNY_NAMES.map(function(n){ return '<button class="store-btn' + (n === c.name ? ' active' : '') + '" aria-pressed="' + (n === c.name) + '" onclick="cnyName(\'' + n + '\')">' + n + '</button>' }).join('') + '</div>' +
      cnyRow('或自己取', cnyIn('name', c.name, 'text', '100%', '小鎮的名字', 'maxlength="10"'), '最多 10 個字。儲存後，小鎮最上面的大標題和歡迎詞就會換成這個名字。')) +
    cnyCard('活動時間', cnyRow('開始', cnyIn('start', c.start, 'date', '170px', '開始日期')) + cnyRow('結束', cnyIn('end', c.end, 'date', '170px', '結束日期'), '<span data-live>' + (days ? '共 ' + days + ' 天' : '<b style="color:var(--red)">結束日要在開始日之後</b>') + '</span>') +
      cnyRow('票券用到', cnyIn('expiry', c.expiry, 'date', '170px', '票券期限'), '抽到的券在這天以前要用掉，過期就不能用。')) +
    cnyCard('每人最多拿多少紅利', cnyRow('會員', '每天 ' + cnyNum('pointDay', '會員每天紅利') + ' 點，整個活動 ' + cnyNum('pointCap', '會員整個活動紅利') + ' 點') +
      cnyRow('非會員', '每天 ' + cnyNum('pointDayNew', '非會員每天紅利') + ' 點，整個活動 ' + cnyNum('pointCapNew', '非會員整個活動紅利') + ' 點', '財神爺、燈籠、遊戲全部加起來算。拿滿後改送小島裝飾，客人不會看到「領滿了」。<br><b>另外有每月上限：會員 15 點（一週一週放）、非會員 5 點</b>，所有遊戲合計，12/28～1/31 算一個月。這兩個數字寫在伺服器，要改跟 Claude 說。')) +
    cnyCard('員工測試', '<div class="cny-note" style="margin-bottom:12px">員工玩過年遊戲全部算測試：次數、上限照這裡的設定算，但不會進會員帳，也不會用掉正式的張數。點燈籠測試時一次點 150 盞、不限次數，扭蛋和天宮也不限次數，很快就能看完全部。次數用完想再試，按下面清空。</div><button class="btn btn-outline" onclick="cnyResetTest(this)">清空測試紀錄</button>');
}

var CNY_TABS = { sum:['試算（只看）', cnySumHtml], god:['財神爺', cnyGodHtml], town:['燈籠・天宮', cnyTownHtml], garden:['花園', cnyGardenHtml], bag:['過年紅包', cnyBagHtml], free:['元宵抽課', cnyFreeHtml], set:['活動設定', cnySetHtml] };
function cnyGo(t){ cnyTab = t; renderCny() }
function cnyMsg(s, bad){ var m = document.getElementById('cny-msg'); if (m) { m.textContent = s; m.style.color = bad ? 'var(--red)' : '' } }
function cnyTouch(){ cnyDirty = true }
/* 改一格時只換會跟著變的字（data-live），不整頁重畫：不然手機上接著點下一格會點空 */
function cnyLive(){
  var n = document.createElement('div'), now = document.querySelectorAll('#cny-body [data-live]'); n.innerHTML = CNY_TABS[cnyTab][1]();
  n.querySelectorAll('[data-live]').forEach(function(x, i){ if (now[i]) now[i].innerHTML = x.innerHTML });
  cnyMsg('有改過的數字還沒儲存');
}
function cnyUse(cfg){
  var d = JSON.parse(JSON.stringify(CNY_DEFAULT));
  cnyMeta = cfg; cnyDraft = cfg ? Object.assign(d, JSON.parse(JSON.stringify(cfg))) : d;
  cnyDraft.garden.prizes = cnyDraft.garden.prizes || [];
  cnyDraft.bag.prizes = cnyDraft.bag.prizes || [];
  if (cnyDraft.free.min == null) cnyDraft.free.min = 50;
  if (cfg) cnyDraft.god.prizes = cnyDraft.god.prizes || [];   /* 獎品全刪掉時，資料庫不會留空清單 */
  cnyDirty = false;
}
/* 12-17 晚上的預覽頁曾經把數字記在手機裡；雲端還沒存過就接過來，存檔後清掉 */
var CNY_OLD = 'otto2_cny_admin_draft', cnyFromOld = false;
async function cnyLoad(){
  var j = await staffApi('/staff/cny', {});
  cnyStock = j.stock || {}; cnyLamps = j.lamps || 0; cnyUse(j.cfg);
  if (cnyMeta) return;
  try { var o = JSON.parse(localStorage.getItem(CNY_OLD)); if (o && o.god && Array.isArray(o.god.prizes)) { Object.assign(cnyDraft, o); cnyDirty = cnyFromOld = true } } catch(e) {}
}
/* 每次點進來都重新讀（別台可能改過）；自己還有沒存的就留著 */
async function cnyOpen(){
  var el = document.getElementById('cny-body'); if (!el) return;
  if (!cnyDirty) {
    el.innerHTML = '<div class="empty">載入過年活動設定中…</div>';
    try { await cnyLoad() } catch(e) { el.innerHTML = '<div class="empty">讀不到設定：' + cnyEsc(e.message) + '<br><button class="btn btn-outline btn-sm" style="margin-top:12px" onclick="cnyOpen()">再試一次</button></div>'; return }
  }
  renderCny();
}
function renderCny(){
  var el = document.getElementById('cny-body'); if (!el || !cnyDraft) return;
  var m = cnyMeta, at = m && m.updatedAt ? new Date(m.updatedAt).toLocaleString('zh-TW', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false }) : '';
  el.innerHTML = '<div class="cny-tip" style="margin-bottom:14px">' + (m ? '上次儲存：' + at + '・' + cnyEsc(m.updatedBy) : '還沒儲存過，現在看到的是起始數字，改好按最下面的「儲存」。') +
      (cnyFromOld ? '<br>你剛才在預覽頁填的數字已經帶進來了，記得按儲存。' : '') + (m && new Date().toLocaleDateString('sv') >= m.start ? '<br>活動進行中，儲存後客人那邊馬上照新的算。' : '<br>過年遊戲 12/28 才換上，現在改不會影響客人。') + '</div>' +
    '<div class="cny-tabs">' + Object.keys(CNY_TABS).map(function(k){ return '<button class="store-btn' + (k === cnyTab ? ' active' : '') + '" aria-pressed="' + (k === cnyTab) + '" onclick="cnyGo(\'' + k + '\')">' + CNY_TABS[k][0] + '</button>' }).join('') + '</div>' +
    CNY_TABS[cnyTab][1]() + '<div class="cny-save"' + (cnyTab === 'sum' && !cnyDirty ? ' hidden style="display:none"' : '') + '><span id="cny-msg" aria-live="polite">' + (cnyDirty ? '有改過的數字還沒儲存' : '') + '</span><button class="btn btn-outline" onclick="cnyUndo()">放棄修改</button><button class="btn btn-gold" id="cny-go" onclick="cnySave()">💾 儲存</button></div>';
  if (cnyTab === 'free') { cnyTkShow(); cnyTkLoad() }
}
async function cnyResetTest(b){
  b.disabled = true;
  try { await staffApi('/staff/cny/reset-test', {}); cnyMsg('✓ 測試紀錄清空了，可以重新試') } catch(e) { cnyMsg('沒有清成功：' + e.message, true) }
  b.disabled = false;
}
function cnyUndo(){ if (!cnyDirty || confirm('還沒儲存的修改會不見，確定嗎？')) { cnyUse(cnyMeta); cnyFromOld = false; renderCny() } }
async function cnySave(){
  var b = document.getElementById('cny-go'); b.disabled = true; cnyMsg('儲存中…');
  try {
    var j = await staffApi('/staff/cny/save', { cfg: cnyDraft });
    cnyUse(j.cfg); cnyFromOld = false; try { localStorage.removeItem(CNY_OLD) } catch(e) {}
    renderCny(); cnyMsg('✓ 已儲存，換手機或電腦看到的都一樣');
  } catch(e) { b.disabled = false; cnyMsg('沒有存成功：' + e.message, true) }
}
