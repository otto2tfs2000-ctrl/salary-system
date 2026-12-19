/* ══════════════════════════════════════════════════════════
   🎲 餐敘遊戲（2026-12-17，「坐下，聊花」起用）：活動卡片「🎲 餐敘遊戲」進來。
   全部在客人自己手機上玩：第一關・開場（認識教室問答，每題可設分數）、第二關・中場（疊花比高，畫的形狀就是接花的身體）。
   這裡設兩關的時間（活動當天，時間到自動打開，存 events/partyplan/{活動id}）、編題目（events/quiz/{活動id}）、拿客人連結／QR、開成績大螢幕、看結果。
   客人連結 = otto2-notify /party/p/{活動id}，直接打名字加入（12-18 起不用輸入電話）；試玩 /party/p/{活動id}-try 兩關直接打開、不記成績。
   成績 events/game/{活動id}/board（全名＋電話）。程式在 otto2-notify party.js；活動進行中不要部署 otto2-notify（成績會接回來，但畫的角色會不見）。
   ══════════════════════════════════════════════════════════ */
var pgEv = null, pgData = null, pgQs = null, pgDirty = false, pgMsg = '', pgPlanMsg = '';
async function pgOpen(id){
  pgEv = evData.list[id]; pgData = null; pgQs = null; pgDirty = false; pgMsg = ''; pgPlanMsg = '';
  renderEvents();
  try { pgData = await staffApi('/staff/party/quiz', { id: id }) }
  catch(e) { alert('讀不到餐敘遊戲：' + e.message); pgEv = null; renderEvents(); return }
  pgQs = pgData.quiz.map(function(q){ return { q: q.q, options: q.options.concat(['', '', '', '']).slice(0, 4), answer: q.answer, pts: q.pts || 10, note: q.note || '' } });
  if (typeof pbLoad === 'function') await pbLoad();   /* 📚 題庫（partybank.js） */
  renderEvents();
}
function pgBack(){
  if (pgDirty && !confirm('題目還沒儲存，確定離開？')) return;
  if (typeof pbDirty !== 'undefined' && pbDirty && !confirm('題庫改過還沒儲存，確定離開？')) return;
  pgEv = null; renderEvents();
}
function pgHtml(){
  var e = pgEv, E = gcEsc;
  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">' +
    '<button class="btn btn-outline btn-sm" onclick="pgBack()">← 活動公告</button><span>🎲 餐敘遊戲・' + E(e.title) + '</span></div>';
  if (!pgData) return h + '<div class="empty">載入中…</div></div>';
  var link = AUTH_API + '/party/p/' + e.id;
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:12px">全部在客人自己的手機上玩，不用主持人按。把下面的連結或 QR 給客人（LINE 群、桌卡都可以），他們打上自己的名字就能加入。' +
    '兩關到了下面設的時間會自動打開。最後要公布時再按「📺 成績大螢幕」投影。</div>' +
    '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">' +
    '<img src="' + AUTH_API + '/party/qr.svg?u=' + encodeURIComponent(link) + '" alt="客人加入的 QR code" style="width:150px;height:150px;border:1px solid var(--border);border-radius:10px;padding:6px;background:#fff">' +
    '<div style="flex:1;min-width:200px;display:flex;flex-direction:column;gap:8px"><b>客人連結</b><input readonly value="' + E(link) + '" onclick="this.select()" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);width:100%;box-sizing:border-box">' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-outline btn-sm" onclick="pgCopy()">📋 複製連結</button>' +
    '<button class="btn btn-outline btn-sm" onclick="window.open(\'' + AUTH_API + '/party/qr.svg?u=' + encodeURIComponent(link) + '\')">🖨 QR 放大（印桌卡）</button></div>' +
    '<span id="pg-copy" class="muted" style="font-size:var(--fs-xs)"></span></div></div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px">' +
    '<button class="btn btn-outline" onclick="window.open(\'' + link + '-try\')">🧪 先試玩看看（兩關直接打開、不記成績）</button>' +
    '<button class="btn btn-gold" onclick="pgScreen()">📺 成績大螢幕</button>' +
    '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="pgOpen(pgEv.id)">↻ 重新讀取</button></div></div>';
  var pl = pgData.plan || {}, dr = pgData.planDraft || pl, tin = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-md,16px);font-family:inherit';
  var winSel = function(f, v){ var o = ''; for (var i = 1; i <= 10; i++) o += '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + i + ' 人</option>'; return '<label style="display:flex;align-items:center;gap:6px">得獎人數 <select id="pg-' + f + '" onchange="pgPlanDirty()" style="' + tin + '">' + o + '</select></label>'; };
  var lvRow = function(n, when, name, f, v, wf, wv){
    return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--line,#eee)">' +
      '<b style="min-width:120px">第' + n + '關・' + when + '</b><span style="flex:1;min-width:110px">' + name + '</span>' +
      '<label style="display:flex;align-items:center;gap:6px">幾點開始 <input type="time" id="pg-' + f + '" value="' + E(v || '') + '" oninput="pgPlanDirty()" style="' + tin + '"></label>' + winSel(wf, wv) + '</div>';
  };
  var dd = dr.d || e.date || '', moved = e.date && dd && dd !== e.date;
  h += '<div class="card"><div class="card-title">🕐 今晚流程</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:4px">時間到客人手機上那一關會<b>自動打開</b>，打開後誰都可以玩。還沒到的時候，客人看得到「幾點打開」。日期平常就是活動那天（' + E(e.date || '活動日期') + '）；想先完整彩排，就把日期改成今天、時間改成幾分鐘後。</div>' +
    '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 0"><b style="min-width:120px">哪一天開</b>' +
    '<input type="date" id="pg-d" value="' + E(dd) + '" oninput="pgPlanDirty()" style="' + tin + '"></div>' +
    (moved ? '<div style="background:#FFF1E6;border:1px solid #E8A87C;border-radius:8px;padding:10px 12px;font-size:var(--fs-sm);line-height:1.7;margin-bottom:6px"><b>⚠ 現在是彩排設定（' + E(dd) + '）。</b>彩排完要做兩件事：<br>① 日期改回 ' + E(e.date) + '、時間改回正式的，按「儲存時間和得獎人數」<br>② 拉到最下面按「清空成績重來」，不然彩排的成績會留到正式那天</div>' : '') +
    lvRow('一', '開場', '認識教室問答', 't1', dr.t1, 'w1', +dr.w1 || 2) + lvRow('二', '中場', '疊花比高', 't2', dr.t2, 'w2', +dr.w2 || 3) +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap"><button class="btn btn-gold" id="pg-plan-save" onclick="pgPlanSave()">儲存時間和得獎人數</button>' +
    '<span id="pg-plan-msg" style="font-size:var(--fs-sm)">' + E(pgPlanMsg) + '</span></div></div>';
  h += '<div class="card"><div class="card-title">第一關・開場：認識教室問答（' + pgQs.length + ' 題）' + (pl.t1 ? '・' + E(pl.t1) + ' 開始' : '') + '</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:10px">每題 2～4 個選項，點左邊的字母選正確答案（變綠色）。難的題目分數給高一點（例如 20、30 分），大家都答對時才分得出名次。存好後半分鐘內客人那邊就換成新題目（已經有人開始作答就不會換，避免答到一半題目變了）。' +
    (pgData.isDefault ? '<br><b style="color:var(--red2,#c94d4d)">現在是預設草稿，還沒存過。</b>' : '') + '</div><div id="pg-qs">' + pgQs.map(pgQHtml).join('') + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-outline" onclick="pgAdd()">＋ 新增一題</button>' +
    (pgQs.length > 1 ? '<button class="btn btn-outline" onclick="pgSortPts()">↕ 照分數排（簡單→難）</button>' : '') + '</div>' +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap"><button class="btn btn-gold" id="pg-save" onclick="pgSave()">儲存題目</button>' +
    '<span id="pg-msg" style="font-size:var(--fs-sm)">' + E(pgMsg || (pgDirty ? '還沒儲存' : '')) + '</span></div></div>';
  if (typeof pbHtml === 'function') h += pbHtml();   /* 📚 題庫 */
  h += '<div class="card"><div class="card-title">第二關・中場：疊花比高' + (pl.t2 ? '・' + E(pl.t2) + ' 開始' : '') + '</div>' +
    '<div style="font-size:var(--fs-sm);line-height:1.9">時間到自動打開。每個人先在手機上畫一個角色：<b>畫的線就是身體</b>，花會真的掉在線上，畫盆子、U 形接得比較多；角色有慣性，急停花會滑出去。<br>' +
    '畫好按「開始玩」就直接開始：<b>先試玩 12 秒（不算分）</b>，接著自動進入正式局 30 秒。手指按住畫面左右滑就能移動。小人砸下來會把附近的花炸飛。<br>每人最多 2 局（第二局可以不玩），算每一局<b>疊到最高的高度</b>、取最好的那一局，一個人大約 1 分鐘玩完。得獎人數在上面「今晚流程」設定，名次記在下面的遊戲結果。這一關不用設定。</div></div>';
  return h + pgSurveyHtml() + pgResultHtml();
}
function pgPlanDirty(){ pgData.planDraft = { d: document.getElementById('pg-d').value, t1: document.getElementById('pg-t1').value, t2: document.getElementById('pg-t2').value, w1: +document.getElementById('pg-w1').value, w2: +document.getElementById('pg-w2').value }; pgPlanMsg = '還沒儲存'; var m = document.getElementById('pg-plan-msg'); if (m) m.textContent = pgPlanMsg }
async function pgPlanSave(){
  var t1 = document.getElementById('pg-t1').value, t2 = document.getElementById('pg-t2').value, d = document.getElementById('pg-d').value, w1 = +document.getElementById('pg-w1').value, w2 = +document.getElementById('pg-w2').value;
  if (d === pgEv.date) d = '';
  var msg = function(t){ pgPlanMsg = t; var m = document.getElementById('pg-plan-msg'); if (m) m.textContent = t };
  if (t1 && t2 && t2 <= t1) return msg('第二關（中場）的時間要比第一關晚');
  var b = document.getElementById('pg-plan-save'); b.disabled = true; msg('儲存中…');
  try {
    var j = await staffApi('/staff/party/plan/save', { id: pgEv.id, d: d, t1: t1, t2: t2, w1: w1, w2: w2 });
    pgData.plan = j.plan; pgData.planDraft = null; pgPlanMsg = '✅ 存好了，客人手機半分鐘內會更新'; pgRedraw();
  } catch(e) { msg('❌ 沒存成功：' + e.message) }
  b = document.getElementById('pg-plan-save'); if (b) b.disabled = false;
}
function pgQHtml(q, i){
  var E = gcEsc, inp = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);box-sizing:border-box';
  return '<div style="border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px">' +
    '<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap"><b>第 ' + (i + 1) + ' 題</b>' +
    '<label style="flex:1;display:flex;align-items:center;gap:4px;font-size:var(--fs-sm)">答對得 <input type="number" min="1" max="100" step="1" value="' + (+q.pts || 10) + '" oninput="pgSet(' + i + ',\'pts\',this.value)" style="width:64px;' + inp + '"> 分</label>' +
    '<button class="btn btn-outline btn-sm" onclick="pgMove(' + i + ',-1)"' + (i ? '' : ' disabled') + '>↑</button>' +
    '<button class="btn btn-outline btn-sm" onclick="pgMove(' + i + ',1)"' + (i < pgQs.length - 1 ? '' : ' disabled') + '>↓</button>' +
    '<button class="btn btn-del btn-sm" onclick="pgDel(' + i + ')">刪除</button></div>' +
    '<textarea rows="2" maxlength="80" placeholder="題目，例如：我們教室在幾樓？" oninput="pgSet(' + i + ',\'q\',this.value)" style="width:100%;max-width:520px;' + inp + ';font-family:inherit;line-height:1.6;display:block;margin-bottom:8px">' + E(q.q) + '</textarea>' +
    q.options.map(function(o, k){
      var ok = q.answer === k;
      return '<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px">' +
        '<button type="button" title="設成正確答案" onclick="pgAns(' + i + ',' + k + ')" style="flex:none;width:36px;height:36px;border-radius:18px;font-weight:700;cursor:pointer;border:2px solid ' + (ok ? '#2F6F75;background:#2F6F75;color:#fff' : 'var(--border);background:#fff;color:inherit') + '">' + 'ABCD'[k] + '</button>' +
        '<input value="' + E(o) + '" maxlength="30" placeholder="' + (k < 2 ? '選項' : '選項（可以空著）') + '" oninput="pgSet(' + i + ',' + k + ',this.value)" style="flex:1;max-width:470px;' + inp + (ok ? ';border-color:#2F6F75;background:#EAF3F2' : '') + '"></div>';
    }).join('') +
    '<input value="' + E(q.note) + '" maxlength="60" placeholder="公布答案時補一句（可以空著）" oninput="pgSet(' + i + ',\'note\',this.value)" style="width:100%;max-width:520px;' + inp + ';margin-top:4px"></div>';
}
function pgMark(){ pgDirty = true; pgMsg = ''; var m = document.getElementById('pg-msg'); if (m) m.textContent = '還沒儲存' }
function pgSet(i, f, v){ if (f === 'q' || f === 'note' || f === 'pts') pgQs[i][f] = v; else pgQs[i].options[f] = v; pgMark() }
function pgRedraw(){ var y = window.scrollY; renderEvents(); window.scrollTo(0, y) }
function pgAns(i, k){ pgQs[i].answer = k; pgMark(); pgRedraw() }
function pgMove(i, d){ var j = i + d; if (j < 0 || j >= pgQs.length) return; var t = pgQs[i]; pgQs[i] = pgQs[j]; pgQs[j] = t; pgMark(); pgRedraw() }
function pgDel(i){ if (!confirm('刪掉第 ' + (i + 1) + ' 題？')) return; pgQs.splice(i, 1); pgMark(); pgRedraw() }
function pgSortPts(){ pgQs = pgQs.map(function(q, i){ return { q: q, i: i } }).sort(function(x, y){ return (+x.q.pts || 0) - (+y.q.pts || 0) || x.i - y.i }).map(function(x){ return x.q }); pgMark(); pgRedraw() }
function pgAdd(){ pgQs.push({ q: '', options: ['', '', '', ''], answer: 0, pts: 10, note: '' }); pgMark(); pgRedraw() }
async function pgSave(){
  var out = [], msg = function(t){ pgMsg = t; var m = document.getElementById('pg-msg'); if (m) m.textContent = t };
  for (var i = 0; i < pgQs.length; i++){
    var q = pgQs[i], opts = [];
    q.options.forEach(function(o, k){ if (o.trim()) opts.push({ o: o.trim(), k: k }) });
    if (!q.q.trim()) return msg('第 ' + (i + 1) + ' 題還沒打題目');
    if (opts.length < 2) return msg('第 ' + (i + 1) + ' 題至少要 2 個選項');
    var a = opts.findIndex(function(x){ return x.k === q.answer });
    if (a < 0) return msg('第 ' + (i + 1) + ' 題的正確答案是空的選項，請點有字的那個');
    var pts = Math.round(+q.pts);
    if (!(pts >= 1 && pts <= 100)) return msg('第 ' + (i + 1) + ' 題的分數要填 1～100');
    out.push({ q: q.q.trim(), options: opts.map(function(x){ return x.o }), answer: a, pts: pts, note: q.note.trim() });
  }
  if (!out.length) return msg('至少要有 1 題');
  var b = document.getElementById('pg-save'); b.disabled = true; msg('儲存中…');
  try { await staffApi('/staff/party/quiz/save', { id: pgEv.id, quiz: out }); pgDirty = false; pgData.isDefault = false; msg('✅ 存好了，共 ' + out.length + ' 題、滿分 ' + out.reduce(function(t, x){ return t + x.pts }, 0) + ' 分'); pgRedraw() }
  catch(e) { msg('❌ 沒存成功：' + e.message) }
  b = document.getElementById('pg-save'); if (b) b.disabled = false;
}
function pgCopy(){
  var link = AUTH_API + '/party/p/' + pgEv.id, m = document.getElementById('pg-copy');
  var ok = function(){ if (m) m.textContent = '✅ 複製好了，可以貼到 LINE 群' }, bad = function(){ if (m) m.textContent = '複製不了，長按上面的連結自己複製' };
  if (navigator.clipboard) navigator.clipboard.writeText(link).then(ok, bad); else bad();
}
/* 先開空白分頁再填網址：等伺服器回來才開，手機瀏覽器會當成彈窗擋掉 */
async function pgScreen(){
  var w = window.open('', '_blank');
  try {
    var j = await staffApi('/staff/party/open', { id: pgEv.id });
    var u = AUTH_API + '/party/host#c=' + encodeURIComponent(j.code) + '&k=' + encodeURIComponent(j.host);
    if (w) w.location.href = u; else location.href = u;
  } catch(e) { if (w) w.close(); alert('開不了成績大螢幕：' + e.message) }
}
async function pgReset(){
  if (!confirm('清掉所有人的成績和問卷重來？（舊的會另外備份，不會真的刪掉）')) return;
  if (!confirm('再確認一次：活動當天正式玩過之後不要按。確定清空？')) return;
  try { await staffApi('/staff/party/reset', { id: pgEv.id }); pgOpen(pgEv.id) } catch(e) { alert('清不掉：' + e.message) }
}
/* ── 今晚的問卷（客人在遊戲頁最下面「📝 今晚的感想」填的） ── */
var PG_NEXT = { call: '想，請跟我聯絡', self: '想，我自己約', maybe: '先看看', no: '暫時不用' }, PG_MOOD = ['', '😞 不太好', '😐 普通', '🙂 不錯', '😊 很好', '🤩 超棒'];
function pgSurveyList(){ return Object.values(pgData.survey || {}).filter(function(x){ return x && x.mood }).sort(function(a, b){ return String(a.at).localeCompare(String(b.at)) }) }
function pgSurveyHtml(){
  var E = gcEsc, L = pgSurveyList(), n = L.length;
  var h = '<div class="card"><div class="card-title">📝 今晚的問卷（' + n + ' 份）</div>';
  if (!n) return h + '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8">客人打開遊戲頁，最下面有「📝 今晚的感想」，填完會出現在這裡（試玩房填的不會記）。結束前在台上提醒大家填就好。按上面「↻ 重新讀取」看最新的。</div></div>';
  var cnt = function(k){ var m = {}; L.forEach(function(x){ (x[k] || []).forEach(function(v){ m[v] = (m[v] || 0) + 1 }) }); return Object.keys(m).map(function(v){ return [v, m[v]] }).sort(function(a, b){ return b[1] - a[1] }) };
  var bars = function(t, list){
    if (!list.length) return '';
    var mx = list[0][1];
    return '<div style="margin-bottom:14px"><b>' + t + '</b>' + list.map(function(r){ return '<div style="display:flex;align-items:center;gap:8px;margin-top:6px;font-size:var(--fs-sm)"><span style="width:190px;flex:none">' + E(r[0]) + '</span><span style="flex:1;background:#f1ece2;border-radius:6px;height:14px;overflow:hidden"><i style="display:block;height:100%;width:' + Math.round(r[1] / mx * 100) + '%;background:#2F6F75"></i></span><b style="width:44px;text-align:right">' + r[1] + '</b></div>' }).join('') + '</div>';
  };
  var avg = L.reduce(function(t, x){ return t + (+x.mood || 0) }, 0) / n, moods = [5, 4, 3, 2, 1].map(function(m){ return [PG_MOOD[m], L.filter(function(x){ return +x.mood === m }).length] }).filter(function(r){ return r[1] });
  var nx = ['call', 'self', 'maybe', 'no'].map(function(k){ return [PG_NEXT[k], L.filter(function(x){ return x.next === k }).length] }).filter(function(r){ return r[1] });
  var call = L.filter(function(x){ return x.next === 'call' || x.next === 'self' }), says = L.filter(function(x){ return x.say });
  h += '<div style="font-size:var(--fs-lg,20px);font-weight:700;margin-bottom:12px">整體感覺平均 ' + avg.toFixed(1) + ' / 5</div>' +
    bars('整體感覺', moods) + bars('最喜歡的時刻', cnt('like')) + bars('明年想一起做', cnt('want')) + bars('接下來想來上課嗎', nx) + bars('方便的時段', cnt('when'));
  if (call.length) h += '<div style="margin-bottom:14px"><b>想上課的人（' + call.length + '）</b><div class="muted" style="font-size:var(--fs-xs)">「請跟我聯絡」的排前面，業務可以直接照這張打電話</div><table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);margin-top:6px">' +
    call.sort(function(a, b){ return (a.next === 'call' ? 0 : 1) - (b.next === 'call' ? 0 : 1) }).map(function(x){ return '<tr style="border-top:1px solid var(--line,#eee);' + (x.next === 'call' ? 'background:#fbf6e8' : '') + '"><td style="padding:5px">' + E(x.name) + '</td><td style="padding:5px">' + E(x.phone || '') + '</td><td style="padding:5px">' + E(PG_NEXT[x.next]) + '</td><td style="padding:5px">' + E((x.when || []).join('、')) + '</td><td style="padding:5px">' + E((x.want || []).join('、')) + '</td></tr>' }).join('') + '</table></div>';
  if (says.length) h += '<div style="margin-bottom:14px"><b>想對我們說的話（' + says.length + '）</b>' + says.map(function(x){ return '<div style="border-left:3px solid #2F6F75;padding:4px 10px;margin-top:8px;font-size:var(--fs-sm);line-height:1.7;white-space:pre-wrap">' + E(x.say) + '<div class="muted" style="font-size:var(--fs-xs)">— ' + E(x.name) + '</div></div>' }).join('') + '</div>';
  return h + '<button class="btn btn-outline" onclick="pgSurveyCsv()">⬇ 下載問卷（Excel 打得開）</button></div>';
}
function pgSurveyCsv(){
  var q = function(v){ return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"' };
  var rows = [['填寫時間', '名字', '整體感覺(1-5)', '最喜歡的時刻', '明年想一起做', '想來上課嗎', '方便的時段', '電話', '想說的話']].concat(pgSurveyList().map(function(x){
    return [new Date(x.at).toLocaleString('zh-TW', { hour12: false }), x.name, x.mood, (x.like || []).join('、'), (x.want || []).join('、'), PG_NEXT[x.next] || '', (x.when || []).join('、'), x.phone || '', x.say || ''] }));
  var blob = new Blob(['\ufeff' + rows.map(function(r){ return r.map(q).join(',') }).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ((pgEv && pgEv.title) || '餐敘') + '-問卷.csv'; document.body.appendChild(a); a.click(); a.remove();
}
function pgResultHtml(){
  var E = gcEsc, ps = pgData.live || Object.values((pgData.board && pgData.board.players) || {});
  var row = function(p, no, prize, val){
    return '<tr style="border-top:1px solid var(--line,#eee);' + (no <= prize ? 'background:#fbf6e8;font-weight:600' : '') + '"><td style="padding:5px">' + (no <= prize ? '🎁 ' : '') + no + '</td><td style="padding:5px">' + E(p.name) + ((p.guest != null ? p.guest : !p.rid) ? ' <span class="muted">（自己打名字）</span>' : '') + '</td>' +
      '<td style="padding:5px;text-align:center">' + E(p.phone || '') + '</td><td style="padding:5px;text-align:center">' + val(p) + '</td></tr>';
  };
  var tbl = function(t, list, prize, col, val, emp){
    if (!list.length) return '<div style="margin-bottom:14px"><b>' + t + '</b><div class="muted" style="font-size:var(--fs-sm)">' + emp + '</div></div>';
    return '<div style="margin-bottom:16px"><b>' + t + '</b> <span class="muted" style="font-size:var(--fs-xs)">' + list.length + ' 人玩</span>' +
      '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);white-space:nowrap;margin-top:6px"><tr class="muted"><th style="text-align:left;padding:5px">名次</th><th style="text-align:left;padding:5px">姓名</th><th style="padding:5px">電話</th><th style="padding:5px">' + col + '</th></tr>' +
      list.slice(0, 15).map(function(p, i){ return row(p, i + 1, prize, val) }).join('') + '</table></div></div>';
  };
  var q = ps.filter(function(p){ return p.qi >= 0 || p.qdone }).sort(function(a, b){ return b.score - a.score || a.time - b.time || a.joined - b.joined });
  var st = ps.filter(function(p){ return p.tries > 0 }).sort(function(a, b){ return b.best - a.best || a.joined - b.joined });
  return '<div class="card"><div class="card-title">🏆 遊戲結果</div><div class="muted" style="font-size:var(--fs-sm);margin-bottom:10px">' + ps.length + ' 人加入。這裡是即時的，按「↻ 重新讀取」更新。</div>' +
    tbl('第一關・認識教室問答', q, +((pgData.plan || {}).w1) || 2, '分數', function(p){ return p.score + ' 分・對 ' + p.right + ' 題' + (p.qdone ? '' : ' <span class="muted">（作答中）</span>') }, '還沒有人作答。') +
    tbl('第二關・疊花比高', st, +((pgData.plan || {}).w2) || 3, '最高', function(p){ return (+p.best || 0).toFixed(2) + ' m <span class="muted">(' + p.tries + ' 局)</span>' }, '還沒有人玩。') +
    '<div class="muted" style="font-size:var(--fs-xs)">問答同分時，答對那幾題花的時間少的排前面。成績大螢幕和客人手機上名字中間會變〇（邱〇洲），這裡才看得到全名和電話。</div>' +
    '<div style="margin-top:12px"><button class="btn btn-del btn-sm" onclick="pgReset()">清空成績重來</button> <span class="muted" style="font-size:var(--fs-xs)">問卷也會一起清掉</span></div></div>';
}
