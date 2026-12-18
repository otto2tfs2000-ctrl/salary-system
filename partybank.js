/* ══════════════════════════════════════════════════════════
   📚 餐敘問答題庫（2026-12-18）：在「🎲 餐敘遊戲」頁、題目下面。
   大熊要一個可以點選的題庫：照難度（⭐ 暖身 → ⭐⭐⭐⭐ 傳說）分好，點「＋ 加入」就放進今晚的題目，
   分數照難度給（10／20／30／50），加進去會自動照分數排（簡單→難）。加完一樣要按上面的「儲存題目」。
   ⚠ 是還要大熊確認的題目（答案要他選、或要先問過學員）；按「確認好了」才拿掉。
   題庫只有這支在用，存在 otto2-2026 的 partyBank（{ items:[…], at }），所有活動共用一份。
   雲端還沒存過就先顯示下面的 PB_SEED；讀不到雲端時不給存，免得蓋掉他改過的。
   ══════════════════════════════════════════════════════════ */
var PB_URL = 'https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app/partyBank.json';
var PB_LV = { 1: { n: '⭐ 暖身', pts: 10 }, 2: { n: '⭐⭐ 上過課的人', pts: 20 }, 3: { n: '⭐⭐⭐ 藝術小常識', pts: 30 }, 4: { n: '⭐⭐⭐⭐ 傳說', pts: 50 } };
var pbItems = null, pbFromSeed = false, pbLoadErr = '', pbDirty = false, pbMsg = '', pbFilter = 'all', pbEditId = null, pbDraft = null;

function pbClone(x){ return JSON.parse(JSON.stringify(x)) }
async function pbLoad(force){
  if (pbItems && !force) return;
  pbLoadErr = ''; pbDirty = false; pbMsg = ''; pbEditId = null;
  try {
    var r = await fetch(PB_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    var j = await r.json();
    if (j && j.items) { pbItems = Object.values(j.items).filter(Boolean).map(function(x){ x.o = Object.values(x.o || {}); return x }); pbFromSeed = false }
    else { pbItems = pbClone(PB_SEED); pbFromSeed = true }
  } catch(e) { pbItems = pbClone(PB_SEED); pbFromSeed = true; pbLoadErr = e.message || '連不上' }
}
function pbInQuiz(it){ return (pgQs || []).some(function(q){ return String(q.q).trim() === it.q.trim() }) }
function pbCount(f){ return pbItems.filter(function(it){ return pbMatch(it, f) }).length }
function pbMatch(it, f){ return f === 'all' ? true : f === 'chk' ? !!it.chk : it.lv === +f }

function pbHtml(){
  if (!pbItems) return '';
  var E = gcEsc, chip = function(f, label){
    return '<button class="btn btn-sm ' + (pbFilter === f ? 'btn-gold' : 'btn-outline') + '" onclick="pbSetFilter(\'' + f + '\')">' + label + '（' + pbCount(f) + '）</button>';
  };
  var picked = pbItems.filter(pbInQuiz).length;
  var h = '<div class="card" id="pb-card"><div class="card-title">📚 題庫（' + pbItems.length + ' 題，今晚用了 ' + picked + ' 題）</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:10px">點「＋ 加入」就放進上面今晚的題目，分數照難度給：暖身 10、上過課的人 20、藝術小常識 30、傳說 50，會自動照分數排好（簡單→難）。' +
    '<b>加完記得按上面的「儲存題目」</b>。<br>⚠ 是還要你確認的題目（答案要你選，或要先問過學員），改好按「確認好了」。改題庫要按最下面的「儲存題庫」。' +
    (pbLoadErr ? '<br><b style="color:var(--red2,#c94d4d)">讀不到雲端題庫（' + E(pbLoadErr) + '），先顯示預設題目，現在不能存。按「↻ 重新讀取」再試。</b>' :
      pbFromSeed ? '<br><b>這是預設題庫，還沒存過；按一次「儲存題庫」就會存進系統。</b>' : '') + '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' + chip('all', '全部') + chip('1', PB_LV[1].n) + chip('2', PB_LV[2].n) + chip('3', PB_LV[3].n) + chip('4', PB_LV[4].n) + chip('chk', '⚠ 待確認') + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn btn-outline btn-sm" onclick="pbPick()">🎲 幫我挑 10 題</button>' +
    '<button class="btn btn-outline btn-sm" onclick="pbNew()">＋ 新增一題到題庫</button></div>';
  var list = pbItems.filter(function(it){ return pbMatch(it, pbFilter) });
  if (!list.length) h += '<div class="empty">這一類沒有題目。</div>';
  [1, 2, 3, 4].forEach(function(lv){
    var sub = list.filter(function(it){ return it.lv === lv });
    if (!sub.length) return;
    h += '<div style="font-weight:700;margin:14px 0 6px">' + PB_LV[lv].n + '・每題 ' + PB_LV[lv].pts + ' 分</div>' + sub.map(pbRowHtml).join('');
  });
  h += '<div style="display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card,#fff);padding:8px 0">' +
    '<button class="btn btn-gold" id="pb-save" onclick="pbSave()"' + (pbLoadErr ? ' disabled' : '') + '>儲存題庫</button>' +
    '<button class="btn btn-outline btn-sm" onclick="pbReload()">↻ 重新讀取</button>' +
    '<span id="pb-msg" style="font-size:var(--fs-sm)">' + E(pbMsg || (pbDirty ? '題庫還沒儲存' : '')) + '</span></div></div>';
  return h;
}
function pbRowHtml(it){
  if (pbEditId === it.id) return pbEditHtml();
  var E = gcEsc, inQ = pbInQuiz(it);
  return '<div style="border:1px solid ' + (it.chk ? '#e0b44c' : 'var(--border)') + ';border-radius:12px;padding:10px 12px;margin-bottom:8px;' + (inQ ? 'background:#EAF3F2' : '') + '">' +
    '<div style="display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap">' +
    '<div style="flex:1;min-width:200px"><span class="muted" style="font-size:var(--fs-xs)">' + E(it.tag || '') + '</span><div style="font-weight:600;line-height:1.6">' + E(it.q) + '</div>' +
    '<div style="font-size:var(--fs-sm);line-height:1.8">' + it.o.map(function(o, k){
      return '<span style="margin-right:10px;' + (k === it.a ? 'color:#2F6F75;font-weight:700' : '') + '">' + 'ABCD'[k] + '. ' + E(o) + (k === it.a ? ' ✔' : '') + '</span>';
    }).join('') + '</div>' +
    (it.note ? '<div class="muted" style="font-size:var(--fs-xs)">💬 ' + E(it.note) + '</div>' : '') +
    (it.chk ? '<div style="font-size:var(--fs-xs);color:#9a6b00;font-weight:600">⚠ ' + E(it.chk) + '</div>' : '') + '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
    (inQ ? '<button class="btn btn-outline btn-sm" disabled>✓ 已加入</button>' : '<button class="btn btn-gold btn-sm" onclick="pbAdd(\'' + it.id + '\')">＋ 加入</button>') +
    '<button class="btn btn-outline btn-sm" onclick="pbEdit(\'' + it.id + '\')">✏️ 改</button>' +
    (it.chk ? '<button class="btn btn-outline btn-sm" onclick="pbOk(\'' + it.id + '\')">確認好了</button>' : '') +
    '</div></div></div>';
}
function pbEditHtml(){
  var E = gcEsc, d = pbDraft, inp = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);box-sizing:border-box;font-family:inherit';
  return '<div style="border:2px solid #2F6F75;border-radius:12px;padding:12px;margin-bottom:8px">' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"><select onchange="pbD(\'lv\',+this.value)" style="' + inp + '">' + [1, 2, 3, 4].map(function(l){
      return '<option value="' + l + '"' + (d.lv === l ? ' selected' : '') + '>' + PB_LV[l].n + '</option>' }).join('') + '</select>' +
    '<input value="' + E(d.tag) + '" maxlength="10" placeholder="分類，例如：教室" oninput="pbD(\'tag\',this.value)" style="width:130px;' + inp + '"></div>' +
    '<textarea rows="2" maxlength="80" placeholder="題目" oninput="pbD(\'q\',this.value)" style="width:100%;max-width:520px;display:block;margin-bottom:8px;line-height:1.6;' + inp + '">' + E(d.q) + '</textarea>' +
    d.o.map(function(o, k){
      var ok = d.a === k;
      return '<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><button type="button" title="設成正確答案" onclick="pbDA(' + k + ')" id="pb-a' + k + '" style="flex:none;width:36px;height:36px;border-radius:18px;font-weight:700;cursor:pointer;' + pbABtn(ok) + '">' + 'ABCD'[k] + '</button>' +
        '<input value="' + E(o) + '" maxlength="30" placeholder="' + (k < 2 ? '選項' : '選項（可以空著）') + '" oninput="pbDO(' + k + ',this.value)" style="flex:1;max-width:470px;' + inp + '"></div>';
    }).join('') +
    '<input value="' + E(d.note) + '" maxlength="60" placeholder="公布答案時補一句（可以空著）" oninput="pbD(\'note\',this.value)" style="width:100%;max-width:520px;margin:4px 0 6px;' + inp + '">' +
    '<input value="' + E(d.chk) + '" maxlength="60" placeholder="⚠ 還要確認什麼（確認好就清空）" oninput="pbD(\'chk\',this.value)" style="width:100%;max-width:520px;margin-bottom:8px;' + inp + '">' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-gold btn-sm" onclick="pbEditDone()">完成</button><button class="btn btn-outline btn-sm" onclick="pbEditCancel()">取消</button>' +
    '<button class="btn btn-del btn-sm" style="margin-left:auto" onclick="pbDel()">從題庫刪掉</button></div>' +
    '<div id="pb-emsg" style="font-size:var(--fs-sm);color:var(--red2,#c94d4d);margin-top:6px"></div></div>';
}
function pbABtn(ok){ return 'border:2px solid ' + (ok ? '#2F6F75;background:#2F6F75;color:#fff' : 'var(--border);background:#fff;color:inherit') }
function pbMark(){ pbDirty = true; pbMsg = '' }
function pbSetFilter(f){ pbFilter = f; pgRedraw() }
function pbReload(){
  if (pbDirty && !confirm('題庫改過還沒儲存，重新讀取會不見。確定？')) return;
  pbItems = null; pgRedraw(); pbLoad(true).then(pgRedraw);
}
function pbToQuiz(it){
  return { q: it.q, options: it.o.concat(['', '', '', '']).slice(0, 4), answer: it.a, pts: PB_LV[it.lv].pts, note: it.note || '' };
}
function pbSortQuiz(){
  pgQs = pgQs.map(function(q, i){ return { q: q, i: i } }).sort(function(x, y){ return (+x.q.pts || 0) - (+y.q.pts || 0) || x.i - y.i }).map(function(x){ return x.q });
}
function pbAdd(id){
  var it = pbItems.find(function(x){ return x.id === id });
  if (!it || pbInQuiz(it)) return;
  if (it.chk && !confirm('這題還要確認：' + it.chk + '\n\n還是要先加進今晚的題目嗎？')) return;
  if (pgQs.length >= 30) return alert('今晚最多 30 題，先刪掉幾題再加');
  pgQs.push(pbToQuiz(it)); pbSortQuiz(); pgMark(); pgRedraw();
}
function pbPick(){
  var want = { 1: 3, 2: 3, 3: 2, 4: 2 }, added = 0, skip = 0;
  [1, 2, 3, 4].forEach(function(lv){
    var pool = pbItems.filter(function(it){ return it.lv === lv && !it.chk && !pbInQuiz(it) });
    for (var n = 0; n < want[lv] && pool.length; n++){
      if (pgQs.length >= 30) { skip++; continue }
      var k = Math.floor(Math.random() * pool.length);
      pgQs.push(pbToQuiz(pool.splice(k, 1)[0])); added++;
    }
  });
  pbSortQuiz(); if (added) pgMark(); pgRedraw();
  pbMsg = added ? '加了 ' + added + ' 題到上面（⚠ 待確認的不會被挑），記得按「儲存題目」' : '沒有可以加的題目了'; pbShowMsg();
}
function pbShowMsg(){ var m = document.getElementById('pb-msg'); if (m) m.textContent = pbMsg }
function pbOk(id){ var it = pbItems.find(function(x){ return x.id === id }); if (!it) return; delete it.chk; pbMark(); pgRedraw() }
function pbEdit(id){
  if (pbEditId && !confirm('另一題還在改，先放棄那題的修改？')) return;
  var it = pbItems.find(function(x){ return x.id === id }); if (!it) return;
  pbEditId = id; pbDraft = { lv: it.lv, tag: it.tag || '', q: it.q, o: it.o.concat(['', '', '', '']).slice(0, 4), a: it.a, note: it.note || '', chk: it.chk || '' };
  pgRedraw();
}
function pbNew(){
  if (pbEditId && !confirm('另一題還在改，先放棄那題的修改？')) return;
  var id = 'n' + Date.now().toString(36);
  var lv = /^[1-4]$/.test(pbFilter) ? +pbFilter : 1;
  pbItems.unshift({ id: id, lv: lv, tag: '', q: '', o: ['', '', '', ''], a: 0, isNew: true });
  if (pbFilter === 'chk') pbFilter = 'all';
  pbEditId = id; pbDraft = { lv: lv, tag: '', q: '', o: ['', '', '', ''], a: 0, note: '', chk: '' };
  pgRedraw();
}
function pbD(f, v){ pbDraft[f] = v }
function pbDO(k, v){ pbDraft.o[k] = v }
function pbDA(k){
  pbDraft.a = k;
  for (var i = 0; i < 4; i++){ var b = document.getElementById('pb-a' + i); if (b) b.setAttribute('style', 'flex:none;width:36px;height:36px;border-radius:18px;font-weight:700;cursor:pointer;' + pbABtn(i === k)) }
}
function pbEditDone(){
  var d = pbDraft, em = document.getElementById('pb-emsg');
  var opts = []; d.o.forEach(function(o, k){ if (String(o).trim()) opts.push({ o: String(o).trim(), k: k }) });
  var a = opts.findIndex(function(x){ return x.k === d.a });
  var err = !String(d.q).trim() ? '還沒打題目' : opts.length < 2 ? '至少要 2 個選項' : a < 0 ? '正確答案是空的選項，請點有字的那個' : '';
  if (err) { if (em) em.textContent = err; return }
  var it = pbItems.find(function(x){ return x.id === pbEditId });
  var wasIn = it && !it.isNew && pbInQuiz(it);
  it.lv = +d.lv; it.tag = String(d.tag).trim(); it.q = String(d.q).trim(); it.o = opts.map(function(x){ return x.o }); it.a = a;
  if (String(d.note).trim()) it.note = String(d.note).trim(); else delete it.note;
  if (String(d.chk).trim()) it.chk = String(d.chk).trim(); else delete it.chk;
  delete it.isNew;
  pbEditId = null; pbDraft = null; pbMark(); pgRedraw();
  if (wasIn) { pbMsg = '提醒：這題已經在今晚的題目裡，那邊不會跟著改，要的話刪掉再加一次'; pbShowMsg() }
}
function pbEditCancel(){
  var it = pbItems.find(function(x){ return x.id === pbEditId });
  if (it && it.isNew) pbItems = pbItems.filter(function(x){ return x !== it });
  pbEditId = null; pbDraft = null; pgRedraw();
}
function pbDel(){
  var it = pbItems.find(function(x){ return x.id === pbEditId });
  if (!it) return;
  if (!it.isNew && !confirm('從題庫刪掉這題？（今晚題目裡已經加的不會被刪）')) return;
  pbItems = pbItems.filter(function(x){ return x !== it });
  pbEditId = null; pbDraft = null; if (!it.isNew) pbMark(); pgRedraw();
}
async function pbSave(){
  if (pbLoadErr) return;
  if (pbEditId) { pbMsg = '還有一題在改，先按「完成」或「取消」'; return pbShowMsg() }
  var b = document.getElementById('pb-save'); if (b) b.disabled = true;
  pbMsg = '儲存中…'; pbShowMsg();
  try {
    var items = pbItems.map(function(it){ var x = { id: it.id, lv: it.lv, tag: it.tag || '', q: it.q, o: it.o, a: it.a }; if (it.note) x.note = it.note; if (it.chk) x.chk = it.chk; return x });
    var r = await fetch(PB_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items, at: Date.now() }) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    pbDirty = false; pbFromSeed = false; pbMsg = '✅ 題庫存好了，共 ' + items.length + ' 題'; pgRedraw();
  } catch(e) { pbMsg = '❌ 沒存成功：' + e.message; pbShowMsg() }
  b = document.getElementById('pb-save'); if (b) b.disabled = false;
}

/* 預設題庫（雲端還沒存過時用）。a 是正確答案的位置（0=A）；chk 是還要大熊確認的事 */
var PB_SEED = [
  {"id":"b1","lv":1,"tag":"教室","q":"大人的課在幾樓上？","o":["一樓","二樓","三樓","四樓"],"a":3,"note":"二樓是小朋友的長期課"},
  {"id":"b2","lv":1,"tag":"教室","q":"Otto2 在台中哪一區？","o":["西屯區","南屯區","北屯區","大里區"],"a":1},
  {"id":"b3","lv":1,"tag":"教室","q":"我們的教室在哪一條街上？","o":["公益路","大墩路","干城街","文心路"],"a":2},
  {"id":"b4","lv":1,"tag":"教室","q":"門牌是干城街幾號？","o":["128 號","228 號","328 號","428 號"],"a":2},
  {"id":"b5","lv":1,"tag":"教室","q":"四樓哪一天公休？","o":["週一","週三","週六","週日"],"a":3},
  {"id":"b6","lv":1,"tag":"教室","q":"四樓週一晚上加開的時段是幾點？","o":["18:00","19:00","20:00","21:00"],"a":1},
  {"id":"b7","lv":1,"tag":"教室","q":"下面哪一個「不是」四樓白天的上課時段？","o":["10:00","12:00","13:30","16:00"],"a":1},
  {"id":"b8","lv":1,"tag":"教室","q":"來四樓上課，要先做什麼？","o":["先買會員","直接走進來","先考試","先預約"],"a":3,"note":"預約制小班。不過最資深的學員，當年是自己直接走上來的"},
  {"id":"b9","lv":1,"tag":"教室","q":"老闆大家都叫他什麼？","o":["阿熊","大熊","小熊","熊大"],"a":1},
  {"id":"b10","lv":1,"tag":"教室","q":"一堂體驗課大約要畫多久？","o":["半小時","1 小時","2～2.5 小時","一整天"],"a":2},
  {"id":"b11","lv":1,"tag":"教室","q":"完全沒畫過畫，最適合先上哪一堂？","o":["海洋透明框","樹脂與複合媒材","零基礎繪畫","要先考試才能上"],"a":2},
  {"id":"b12","lv":1,"tag":"課程","q":"下面哪一堂「不是」四樓的課？","o":["海洋透明框","流動畫","水晶星辰","陶藝拉坯"],"a":3,"chk":"確認四樓真的沒開過陶藝拉坯"},
  {"id":"b13","lv":1,"tag":"教室","q":"教室裡擺了一整排什麼收藏？","o":["鋼彈","哥吉拉","樂高","小熊公仔"],"a":1,"note":"有學員的先生來過一次，就站在那排前面研究哪幾隻他沒有"},
  {"id":"b14","lv":1,"tag":"顏色","q":"藍色加黃色，會調出什麼顏色？","o":["咖啡色","紫色","橘色","綠色"],"a":3},
  {"id":"b15","lv":1,"tag":"顏色","q":"紅色加黃色，會調出什麼顏色？","o":["橘色","紫色","粉紅色","綠色"],"a":0},
  {"id":"b16","lv":1,"tag":"顏色","q":"紅色加藍色，會調出什麼顏色？","o":["橘色","綠色","紫色","黃色"],"a":2},
  {"id":"b17","lv":1,"tag":"顏色","q":"黑色加白色，會變成什麼？","o":["咖啡色","藍色","灰色","還是黑色"],"a":2},
  {"id":"b18","lv":1,"tag":"顏色","q":"想讓顏色淺一點，最常加哪一色？","o":["白色","黃色","黑色","灰色"],"a":0},
  {"id":"b19","lv":1,"tag":"材料","q":"放顏料、調顏色的那塊板子叫什麼？","o":["畫架","調色盤","托盤","砧板"],"a":1},
  {"id":"b20","lv":1,"tag":"名畫","q":"《蒙娜麗莎》是誰畫的？","o":["畢卡索","莫內","達文西","梵谷"],"a":2},
  {"id":"b21","lv":1,"tag":"名畫","q":"《星夜》是誰畫的？","o":["梵谷","達文西","孟克","莫內"],"a":0},
  {"id":"b22","lv":1,"tag":"名畫","q":"草間彌生最有名的圖案是？","o":["條紋","圓點","格子","愛心"],"a":1,"note":"她的南瓜上也是滿滿的圓點"},
  {"id":"b23","lv":1,"tag":"大熊","q":"下面哪一件「不是」大熊在工作室做的事？","o":["研發新課程","投臉書廣告","教畫畫","外送便當"],"a":3},
  {"id":"b24","lv":2,"tag":"課程","q":"海洋透明框，顏料是畫在哪裡？","o":["帆布袋上","木頭桌面","玻璃框裡","陶盤上"],"a":2},
  {"id":"b25","lv":2,"tag":"課程","q":"透明框有哪兩種尺寸？","o":["A3 和 A4","A5 和 A4","A6 和 A5","只有一種"],"a":1},
  {"id":"b26","lv":2,"tag":"課程","q":"海洋透明框畫完，可以加購什麼？","o":["海洋流動效果","小燈泡","音樂盒","香氛"],"a":0},
  {"id":"b27","lv":2,"tag":"課程","q":"海洋透明框用的是哪一種顏料？","o":["色鉛筆","油畫顏料","蠟筆","水彩"],"a":1},
  {"id":"b28","lv":2,"tag":"材料","q":"樹脂作品為什麼不能當天帶回家？","o":["老師要打分數","太重了","要先拍照存檔","要等它乾"],"a":3,"note":"隔幾天再來拿，或選擇寄送"},
  {"id":"b29","lv":2,"tag":"課程","q":"壓花托盤的花，封進樹脂前要先怎麼處理？","o":["先冷凍","先上色","先壓乾","先泡水"],"a":2,"chk":"確認這個說法對"},
  {"id":"b30","lv":2,"tag":"課程","q":"壓花托盤最常被問的一句話是？","o":["可以裝食物嗎","要多少錢","可以洗嗎","這個難不難做"],"a":3,"note":"排花不用技術，知道自己喜歡密一點還是留白一點就好"},
  {"id":"b31","lv":2,"tag":"課程","q":"做壓花托盤，花要排密還是留白，誰決定？","o":["抽籤","老師","隔壁同學","自己"],"a":3},
  {"id":"b32","lv":2,"tag":"課程","q":"聖誕小鎮木框裡，前景的小房子是怎麼做的？","o":["畫在背景上","真的立起來","印刷","貼紙"],"a":1,"note":"背景是畫的，房子是立體的，疊起來才有景深"},
  {"id":"b33","lv":2,"tag":"課程","q":"雪景浮雕的「雪」為什麼會凸出來？","o":["真的雪","貼棉花","噴漆噴的","一層一層疊上去"],"a":3},
  {"id":"b34","lv":2,"tag":"課程","q":"藍色花卉樹脂畫上，哪一樣「沒有」出現？","o":["金色碎片","碎石","羽毛","銀色線條"],"a":2},
  {"id":"b35","lv":2,"tag":"課程","q":"零基礎繪畫體驗用哪一種顏料？","o":["水彩","粉彩","色鉛筆","壓克力"],"a":3},
  {"id":"b36","lv":2,"tag":"課程","q":"零基礎繪畫體驗用幾號畫布？","o":["1 號","4 號","10 號","50 號"],"a":1},
  {"id":"b37","lv":2,"tag":"課程","q":"零基礎繪畫體驗，要畫什麼？","o":["畫考卷","老師指定一顆蘋果","畫自畫像","從圖庫挑一張喜歡的"],"a":3},
  {"id":"b38","lv":2,"tag":"課程","q":"第一次上零基礎繪畫體驗，多少錢？","o":["500 元","900 元","1500 元","2500 元"],"a":1},
  {"id":"b39","lv":2,"tag":"材料","q":"壓克力顏料最大的特點是？","o":["乾得快，可以一層層疊","永遠不會乾","越乾顏色越亮","一定要加很多水"],"a":0},
  {"id":"b40","lv":2,"tag":"材料","q":"壓克力顏料要加什麼來稀釋？","o":["水","牛奶","松節油","酒精"],"a":0},
  {"id":"b41","lv":2,"tag":"材料","q":"壓克力顏料沾到衣服，什麼時候洗最好？","o":["過年再洗","用吹風機吹","趁還沒乾馬上洗","等乾了再洗"],"a":2,"note":"乾了就變防水，很難洗掉"},
  {"id":"b42","lv":2,"tag":"材料","q":"畫完壓克力的畫筆，要怎麼處理？","o":["泡在油裡","放著明天再洗","馬上用水洗乾淨","放冰箱"],"a":2},
  {"id":"b43","lv":2,"tag":"材料","q":"流動畫的顏色，是怎麼跑到畫布上的？","o":["用貼紙貼","用刷子刷","用噴槍噴","倒下去讓它自己流"],"a":3,"chk":"確認你們流動畫的做法"},
  {"id":"b44","lv":2,"tag":"材料","q":"流動畫裡一個個像泡泡的小圓圈，叫什麼？","o":["月亮","泡泡糖","細胞","甜甜圈"],"a":2,"note":"英文叫 cells，很多人做流動畫就是為了它"},
  {"id":"b45","lv":2,"tag":"顏色","q":"顏料的「三原色」是？","o":["金、銀、銅","紅、綠、藍","紅、黃、藍","黑、白、灰"],"a":2},
  {"id":"b46","lv":2,"tag":"顏色","q":"哪一組是「冷色」？","o":["紅、橘、黃","黑、白、灰","藍、綠、紫","金、銀、銅"],"a":2},
  {"id":"b47","lv":2,"tag":"顏色","q":"畫面上的「留白」是什麼意思？","o":["忘記畫了","用白色塗滿","刻意不畫，讓畫面透氣","畫錯擦掉"],"a":2},
  {"id":"b48","lv":2,"tag":"名畫","q":"梵谷最有名的花是？","o":["向日葵","玫瑰","蓮花","櫻花"],"a":0},
  {"id":"b49","lv":2,"tag":"名畫","q":"《蒙娜麗莎》現在在哪間美術館？","o":["大英博物館","故宮","紐約現代美術館","羅浮宮"],"a":3},
  {"id":"b50","lv":2,"tag":"遊樂島","q":"作品小屋可以認養哪兩種寵物？","o":["貓和狗","天竺鼠和青蛙","烏龜和金魚","兔子和倉鼠"],"a":1},
  {"id":"b51","lv":2,"tag":"遊樂島","q":"遊樂島的「藝享選品館」，用什麼換商品？","o":["紅利點數","貼紙","現金","自己的畫"],"a":0},
  {"id":"b52","lv":2,"tag":"遊樂島","q":"十月在預約頁可以玩什麼扭蛋？","o":["鯨魚扭蛋","哥吉拉扭蛋","南瓜扭蛋","黑熊扭蛋"],"a":3},
  {"id":"b53","lv":2,"tag":"遊樂島","q":"11～12 月預約頁上的聖誕遊戲是？","o":["拆禮物","接雪球","聖誕走格子","猜燈謎"],"a":2},
  {"id":"b54","lv":2,"tag":"遊樂島","q":"感恩節的小遊戲，要接什麼？","o":["蘋果","火雞","南瓜","月餅"],"a":1},
  {"id":"b55","lv":3,"tag":"名畫","q":"莫內的《睡蓮》，畫面裡畫最多的其實是什麼？","o":["小橋","池邊的樹","天空的倒影","睡蓮"],"a":2},
  {"id":"b56","lv":3,"tag":"名畫","q":"《睡蓮》水面上的顏色，哪一組最接近？","o":["綠、咖啡、土黃","黑、灰、白","藍、粉、淡紫","紅、橘、黃"],"a":2},
  {"id":"b57","lv":3,"tag":"名畫","q":"莫內畫水面時，顏色是怎麼處理的？","o":["一層層疊，讓眼睛自己混","用噴的","只用一種藍","在調色盤攪到很均勻"],"a":0,"note":"四樓壓克力課也做得到：先鋪天空底色，乾了再用乾筆掃倒影"},
  {"id":"b58","lv":3,"tag":"名畫","q":"莫內晚年反覆畫的池塘在哪裡？","o":["美術館後院","朋友家","自己家的花園","巴黎的公園"],"a":2},
  {"id":"b59","lv":3,"tag":"名畫","q":"這個冬天，莫內《睡蓮》真跡在哪裡展？","o":["高雄市立美術館","台中國美館","故宮","台北富邦美術館"],"a":3,"note":"展到 2027/4/13"},
  {"id":"b60","lv":3,"tag":"名畫","q":"莫內是哪一個畫派的代表？","o":["立體派","印象派","文藝復興","超現實主義"],"a":1},
  {"id":"b61","lv":3,"tag":"名畫","q":"「印象派」這個名字，是從哪一幅畫來的？","o":["《星夜》","《印象・日出》","《吶喊》","《睡蓮》"],"a":1},
  {"id":"b62","lv":3,"tag":"名畫","q":"霍克尼的泳池畫，水面彎彎的白線在畫什麼？","o":["魚","風","泳客的腳","光"],"a":3,"note":"畫水，其實是在畫光"},
  {"id":"b63","lv":3,"tag":"名畫","q":"霍克尼那幅泳池畫，用的是哪一種顏料？","o":["水彩","油畫","壓克力","蠟筆"],"a":2,"note":"跟四樓零基礎體驗課用的一樣"},
  {"id":"b64","lv":3,"tag":"名畫","q":"梵谷住在療養院時，畫了一整片什麼花？","o":["櫻花","蓮花","鳶尾花","玫瑰"],"a":2},
  {"id":"b65","lv":3,"tag":"名畫","q":"《吶喊》是誰畫的？","o":["莫內","孟克","達利","梵谷"],"a":1},
  {"id":"b66","lv":3,"tag":"名畫","q":"會融化的時鐘，是誰畫的？","o":["梵谷","莫內","畢卡索","達利"],"a":3},
  {"id":"b67","lv":3,"tag":"名畫","q":"畢卡索最有名的畫派是？","o":["印象派","寫實派","野獸派","立體派"],"a":3},
  {"id":"b68","lv":3,"tag":"名畫","q":"克林姆的《吻》，畫面上閃閃發亮的是什麼？","o":["鑽石","金箔","玻璃","亮片"],"a":1},
  {"id":"b69","lv":3,"tag":"名畫","q":"葛飾北齋最有名的那幅大浪，叫什麼？","o":["《海之歌》","《神奈川沖浪裏》","《富士山下》","《大浪來了》"],"a":1},
  {"id":"b70","lv":3,"tag":"顏色","q":"紅色的「互補色」是哪一色？","o":["綠色","紫色","黃色","藍色"],"a":0},
  {"id":"b71","lv":3,"tag":"材料","q":"壓克力顏料乾了以後碰到水，會怎樣？","o":["不會溶，變防水","變香","變成別的顏色","馬上溶掉"],"a":0},
  {"id":"b72","lv":3,"tag":"材料","q":"油畫顏料大概要多久，摸起來才會乾？","o":["10 秒","1 分鐘","幾天以上","永遠不會乾"],"a":2},
  {"id":"b73","lv":3,"tag":"遊樂島","q":"講堂「畫框背後」，哪一位畫家「沒有」自己的房間？","o":["畢卡索","葛飾北齋","莫內","梵谷"],"a":0},
  {"id":"b74","lv":3,"tag":"遊樂島","q":"作品小屋的寵物，主人幾天沒來就會肚子餓？","o":["1 天","3 天","7 天","30 天"],"a":1,"chk":"照後台「寵物離家出走」現在設的天數確認"},
  {"id":"b75","lv":3,"tag":"遊樂島","q":"寵物太久沒見到主人，會去旅行寄什麼回來？","o":["帳單","自拍照","伴手禮","明信片"],"a":3},
  {"id":"b76","lv":3,"tag":"遊樂島","q":"感恩節接完火雞，把自己的臉放進去，會坐到哪裡？","o":["作品島大樹旁的長桌","船上","屋頂上","摩天輪上"],"a":0},
  {"id":"b77","lv":3,"tag":"Otto2","q":"畫室帶學員一起去做過什麼？","o":["唱 KTV","烤肉","爬玉山","看展覽"],"a":3},
  {"id":"b78","lv":3,"tag":"Otto2","q":"去年的學員成果展叫什麼名字？","o":["《此刻》","《日常》","《相遇》","《花開》"],"a":0},
  {"id":"b79","lv":4,"tag":"Otto2","q":"Otto2 第一次辦「藝術家聚會」是哪一年？","o":["2019","2020","2021","2022"],"a":2},
  {"id":"b80","lv":4,"tag":"大熊","q":"大熊最喜歡畫哪一種動物？","o":["貓","海豚","熊","鯨魚"],"a":3},
  {"id":"b81","lv":4,"tag":"大熊","q":"大熊最怕聽到學員說哪一句？","o":["我真的沒有美術細胞","這個今天可以帶回家嗎","老師，我這邊好像弄壞了","我先拍照，等一下再畫"],"a":0,"chk":"答案要大熊選（點 ABCD），選好按「確認好了」"},
  {"id":"b82","lv":4,"tag":"大熊","q":"大熊最愛的怪獸是？","o":["金剛","王者基多拉","哥吉拉","摩斯拉"],"a":2},
  {"id":"b83","lv":4,"tag":"大熊","q":"哥吉拉第一次上大銀幕，是哪一年？","o":["1954","1964","1984","2014"],"a":0},
  {"id":"b84","lv":4,"tag":"大熊","q":"大熊手機裡養了一隻小怪獸，叫什麼？","o":["熊寶","小哥吉拉","蒲田君","皮卡丘"],"a":2,"chk":"這是大熊口袋裡的私人小遊戲，確定要公開再用"},
  {"id":"b85","lv":4,"tag":"大熊","q":"大熊最喜歡哪一位畫家？","o":["莫內","梵谷","霍克尼","畢卡索"],"a":0,"chk":"答案要大熊選"},
  {"id":"b86","lv":4,"tag":"Otto2","q":"Otto2 開業到今年，是第幾年？","o":["第 5 年","第 6 年","第 7 年","第 8 年"],"a":0,"chk":"答案要大熊改"},
  {"id":"b87","lv":4,"tag":"Otto2","q":"有位學員把一隻大鯨魚，畫成幾張一組？","o":["2 張","3 張","4 張","6 張"],"a":1,"chk":"先問過洪春"},
  {"id":"b88","lv":4,"tag":"Otto2","q":"有位學員的畫常常三張一組，原因是？","o":["三是幸運數字","家裡的牆很高","老師規定","畫布買一送二"],"a":1,"chk":"先問過洪春"},
  {"id":"b89","lv":4,"tag":"Otto2","q":"明年一月在彰化縣立美術館辦個展的學員，展名是？","o":["50+7，圓夢","此刻","六十歲的畫","春天來了"],"a":0,"chk":"先問過洪春"},
  {"id":"b90","lv":4,"tag":"Otto2","q":"畫室最資深的學員，當初是哪一天自己走上四樓的？","o":["颱風天","她生日","大年初一","國定假日"],"a":3,"chk":"先問過朱素嘻"},
  {"id":"b91","lv":4,"tag":"Otto2","q":"有位學員挑戰了很少人畫的海洋動物，是？","o":["章魚","海龜","鯊魚","水母"],"a":1,"chk":"先問過廖子鈴"},
  {"id":"b92","lv":4,"tag":"Otto2","q":"有位學員在成果展，把自己畫進一片什麼花海？","o":["油菜花","櫻花","薰衣草","向日葵"],"a":1,"chk":"先問過菊香姐"},
  {"id":"b93","lv":4,"tag":"名畫","q":"霍克尼那幅泳池畫，2018 年拍賣約多少美元？","o":["90 萬","900 萬","9000 萬","9 億"],"a":2,"note":"當時在世藝術家的拍賣紀錄"},
  {"id":"b94","lv":4,"tag":"名畫","q":"莫內晚年眼睛生了什麼病，畫的顏色跟著變了？","o":["色盲","近視","針眼","白內障"],"a":3},
  {"id":"b95","lv":4,"tag":"名畫","q":"莫內花園裡那座日本橋，漆成什麼顏色？","o":["紅色","黑色","綠色","白色"],"a":2},
  {"id":"b96","lv":4,"tag":"名畫","q":"《戴珍珠耳環的少女》是誰畫的？","o":["維梅爾","達文西","莫內","林布蘭"],"a":0},
  {"id":"b97","lv":4,"tag":"名畫","q":"林布蘭最有名的大畫是？","o":["《夜巡》","《吶喊》","《星夜》","《吻》"],"a":0},
  {"id":"b98","lv":4,"tag":"名畫","q":"第一位入選日本「帝展」的台灣藝術家是？","o":["陳澄波","黃土水","楊三郎","李石樵"],"a":1,"note":"他是雕塑家，1920 年入選"},
  {"id":"b99","lv":4,"tag":"名畫","q":"畫家陳澄波是哪裡人？","o":["台南","台中","花蓮","嘉義"],"a":3},
  {"id":"b100","lv":4,"tag":"教室","q":"台中的國立台灣美術館，在哪一條路上？","o":["五權西路","公益路","台灣大道","文心路"],"a":0}
];
