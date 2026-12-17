/* ══════════════════════════════════════════════════════════
   🎲 餐敘遊戲（2026-12-17，「坐下，聊花」起用）：活動卡片「🎲 餐敘遊戲」進來。
   認識教室問答（題目在這裡自己打）＋中場疊花比高；客人掃大螢幕 QR、輸入電話末三碼對報名名單。
   畫面分「第一關・開場（問答）」「第二關・中場（疊花）」，最上面設兩關幾點開始（存 events/partyplan/{活動id}，加入的客人手機上看得到）。
   題目存 f9ef7 events/quiz/{活動id}；結果 events/game/{活動id}；透過 otto2-notify /staff/party/* 讀寫（程式在 otto2-notify party.js）。
   大螢幕開 otto2-notify 的 /party/host（「📺 開大螢幕」帶鑰匙進去）。活動進行中不要部署 otto2-notify，會清空房間。
   ══════════════════════════════════════════════════════════ */
var pgEv = null, pgData = null, pgQs = null, pgDirty = false, pgMsg = '', pgPlanMsg = '';
async function pgOpen(id){
  pgEv = evData.list[id]; pgData = null; pgQs = null; pgDirty = false; pgMsg = ''; pgPlanMsg = '';
  renderEvents();
  try { pgData = await staffApi('/staff/party/quiz', { id: id }) }
  catch(e) { alert('讀不到餐敘遊戲：' + e.message); pgEv = null; renderEvents(); return }
  pgQs = pgData.quiz.map(function(q){ return { q: q.q, options: q.options.concat(['', '', '', '']).slice(0, 4), answer: q.answer, pts: q.pts || 10, note: q.note || '' } });
  renderEvents();
}
function pgBack(){
  if (pgDirty && !confirm('題目還沒儲存，確定離開？')) return;
  pgEv = null; renderEvents();
}
var PG_PH = { lobby: '等大家加入', quiz: '問答進行中', quizEnd: '問答結束', draw: '畫角色中', stack: '疊花進行中', stackEnd: '疊花結束' };
function pgHtml(){
  var e = pgEv, E = gcEsc;
  var h = '<div class="card"><div class="card-title" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px">' +
    '<button class="btn btn-outline btn-sm" onclick="pgBack()">← 活動公告</button><span>🎲 餐敘遊戲・' + E(e.title) + '</span></div>';
  if (!pgData) return h + '<div class="empty">載入中…</div></div>';
  var live = pgData.live;
  h += '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8;margin-bottom:12px">開場「認識教室」問答＋中場「疊花比高」。筆電接投影按「📺 開大螢幕」，客人用手機掃 QR、輸入報名電話末三碼，名字和桌號自動帶出來；攜伴、貴賓對不到電話就自己打名字。<br>' +
    '問答前兩名、疊花前三名會記在最下面「遊戲結果」，有全名和電話。<b>活動進行中不要叫工程改伺服器</b>，一更新房間就清空。</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
    '<button class="btn btn-gold" onclick="pgScreen(false)">📺 開大螢幕</button>' +
    '<button class="btn btn-outline" onclick="pgScreen(false, true)">🧪 先試玩看看（不記成績）</button>' +
    (live ? '<span style="font-size:var(--fs-sm)">房號 <b>' + E(live.code) + '</b>・' + E(PG_PH[live.phase] || live.phase) + '・' + live.players + ' 人</span>' +
      '<button class="btn btn-outline btn-sm" onclick="pgScreen(true)">重開一間（清掉現在的人）</button>' : '<span class="muted" style="font-size:var(--fs-sm)">還沒開</span>') +
    '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="pgOpen(pgEv.id)">↻ 重新讀取</button></div></div>';
  var pl = pgData.plan || {}, dr = pgData.planDraft || pl, tin = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-md,16px);font-family:inherit';
  var lvRow = function(n, when, name, f, v){
    return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--line,#eee)">' +
      '<b style="min-width:120px">第' + n + '關・' + when + '</b><span style="flex:1;min-width:110px">' + name + '</span>' +
      '<label style="display:flex;align-items:center;gap:6px">幾點開始 <input type="time" id="pg-' + f + '" value="' + E(v || '') + '" oninput="pgPlanDirty()" style="' + tin + '"></label></div>';
  };
  h += '<div class="card"><div class="card-title">🕐 今晚流程</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:4px">客人一加入，手機上就看得到這兩關和時間，大螢幕等人的畫面也會顯示。時間是給大家看的預告，時間到了還是要在大螢幕按「開始」才會開始（晚餐拖到時間也不會自己跑掉）。</div>' +
    lvRow('一', '開場', '認識教室問答', 't1', dr.t1) + lvRow('二', '中場', '疊花比高', 't2', dr.t2) +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap"><button class="btn btn-gold" id="pg-plan-save" onclick="pgPlanSave()">儲存時間</button>' +
    '<span id="pg-plan-msg" style="font-size:var(--fs-sm)">' + E(pgPlanMsg) + '</span></div></div>';
  h += '<div class="card"><div class="card-title">第一關・開場：認識教室問答（' + pgQs.length + ' 題）' + (pl.t1 ? '・' + E(pl.t1) + ' 開始' : '') + '</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:10px">每題 2～4 個選項，點左邊的字母選正確答案（變綠色）。難的題目分數給高一點（例如 20、30 分），大家都答對時才分得出名次。存好後，下一次在大螢幕按「開始問答」就用新題目。' +
    (pgData.isDefault ? '<br><b style="color:var(--red2,#c94d4d)">現在是預設草稿，還沒存過。</b>' : '') + '</div><div id="pg-qs">' + pgQs.map(pgQHtml).join('') + '</div>' +
    '<button class="btn btn-outline" onclick="pgAdd()">＋ 新增一題</button>' +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap"><button class="btn btn-gold" id="pg-save" onclick="pgSave()">儲存題目</button>' +
    '<span id="pg-msg" style="font-size:var(--fs-sm)">' + E(pgMsg || (pgDirty ? '還沒儲存' : '')) + '</span></div></div>';
  h += '<div class="card"><div class="card-title">第二關・中場：疊花比高' + (pl.t2 ? '・' + E(pl.t2) + ' 開始' : '') + '</div>' +
    '<div style="font-size:var(--fs-sm);line-height:1.9">問答結束後，在大螢幕按「中場：開始畫角色」：每個人在手機上畫自己（60 秒）。<br>' +
    '畫完按「開始疊花」：90 秒，花從天上掉下來疊在角色頭上，小人掉下來會把最上面的花炸飛。<br>' +
    '比的是<b>時間到那一刻疊多高</b>，前三名記在下面的遊戲結果。這一關不用設定，時間填在上面就好。</div></div>';
  return h + pgResultHtml();
}
function pgPlanDirty(){ pgData.planDraft = { t1: document.getElementById('pg-t1').value, t2: document.getElementById('pg-t2').value }; pgPlanMsg = '還沒儲存'; var m = document.getElementById('pg-plan-msg'); if (m) m.textContent = pgPlanMsg }
async function pgPlanSave(){
  var t1 = document.getElementById('pg-t1').value, t2 = document.getElementById('pg-t2').value;
  var msg = function(t){ pgPlanMsg = t; var m = document.getElementById('pg-plan-msg'); if (m) m.textContent = t };
  if (t1 && t2 && t2 <= t1) return msg('第二關（中場）的時間要比第一關晚');
  var b = document.getElementById('pg-plan-save'); b.disabled = true; msg('儲存中…');
  try {
    var j = await staffApi('/staff/party/plan/save', { id: pgEv.id, t1: t1, t2: t2 });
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
/* 先開空白分頁再填網址：等伺服器回來才開，手機瀏覽器會當成彈窗擋掉 */
async function pgScreen(fresh, practice){
  if (fresh && !confirm('重開一間會清掉現在加入的人和成績（已經存下來的結果不會刪）。確定？')) return;
  var w = window.open('', '_blank');
  try {
    var j = await staffApi('/staff/party/open', { id: pgEv.id, fresh: !!fresh, practice: !!practice });
    var u = AUTH_API + '/party/host#c=' + encodeURIComponent(j.code) + '&k=' + encodeURIComponent(j.host);
    if (w) w.location.href = u; else location.href = u;
    pgOpen(pgEv.id);
  } catch(e) { if (w) w.close(); alert('開不了大螢幕：' + e.message) }
}
function pgResultHtml(){
  var g = pgData.game || {}, E = gcEsc;
  var last = function(o){ var ks = Object.keys(o || {}).sort(); return ks.length ? { rec: o[ks[ks.length - 1]], n: ks.length } : null };
  var tbl = function(t, x, prize, col, val){
    if (!x) return '<div style="margin-bottom:14px"><b>' + t + '</b><div class="muted" style="font-size:var(--fs-sm)">還沒玩過。</div></div>';
    var r = x.rec, when = new Date(r.at).toLocaleString('zh-TW', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false });
    return '<div style="margin-bottom:16px"><b>' + t + '</b> <span class="muted" style="font-size:var(--fs-xs)">' + when + '・' + r.players + ' 人玩' + (x.n > 1 ? '・這是第 ' + x.n + ' 局（只列最後一局）' : '') + '</span>' +
      '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);white-space:nowrap;margin-top:6px"><tr class="muted"><th style="text-align:left;padding:5px">名次</th><th style="text-align:left;padding:5px">姓名</th><th style="padding:5px">桌</th><th style="padding:5px">電話</th><th style="padding:5px">' + col + '</th></tr>' +
      (r.rank || []).slice(0, 10).map(function(p){
        return '<tr style="border-top:1px solid var(--line,#eee);' + (p.no <= prize ? 'background:#fbf6e8;font-weight:600' : '') + '"><td style="padding:5px">' + (p.no <= prize ? '🎁 ' : '') + p.no + '</td><td style="padding:5px">' + E(p.name) + (p.guest ? ' <span class="muted">（自己打名字）</span>' : '') + '</td>' +
          '<td style="padding:5px;text-align:center">' + E(p.table || '') + '</td><td style="padding:5px;text-align:center">' + E(p.phone || '') + '</td><td style="padding:5px;text-align:center">' + val(p) + '</td></tr>';
      }).join('') + '</table></div></div>';
  };
  return '<div class="card"><div class="card-title">🏆 遊戲結果</div>' +
    tbl('第一關・認識教室問答', last(g.quiz), 2, '分數', function(p){ return (p.right != null ? p.score + ' 分・對 ' + p.right + ' 題' : p.score + ' 題') + (p.sec ? ' <span class="muted">(' + p.sec + ' 秒)</span>' : '') }) +
    tbl('第二關・疊花比高', last(g.stack), 3, '高度', function(p){ return (+p.height || 0).toFixed(1) + ' m' }) +
    '<div class="muted" style="font-size:var(--fs-xs)">同分時，答對那幾題花的時間少的排前面。大螢幕和客人手機上名字中間會變〇（邱〇洲），這裡才看得到全名。疊花比的是時間到那一刻的高度。</div></div>';
}
