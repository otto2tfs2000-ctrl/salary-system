/* ══════════════════════════════════════════════════════════
   🎲 餐敘遊戲（2026-12-17，「坐下，聊花」起用）：活動卡片「🎲 餐敘遊戲」進來。
   全部在客人自己手機上玩：第一關・開場（認識教室問答，每題可設分數）、第二關・中場（疊花比高，畫的形狀就是接花的身體）。
   這裡設兩關的時間（活動當天，時間到自動打開，存 events/partyplan/{活動id}）、編題目（events/quiz/{活動id}）、拿客人連結／QR、開成績大螢幕、看結果。
   客人連結 = otto2-notify /party/p/{活動id}，直接打名字加入（12-18 起不用輸入電話）；試玩 /party/p/{活動id}-try 兩關直接打開、不記成績。
   成績 events/game/{活動id}/board（全名＋電話）。程式在 otto2-notify party.js；活動進行中不要部署 otto2-notify（成績會接回來，但畫的角色會不見）。
   ══════════════════════════════════════════════════════════ */
var pgEv = null, pgData = null, pgQs = null, pgDirty = false, pgMsg = '', pgPlanMsg = '';
async function pgOpen(id){
  pgEv = evData.list[id]; pgData = null; pgQs = null; pgDirty = false; pgMsg = ''; pgPlanMsg = ''; pgSv = null; pgSvDirty = false; pgSvMsg = '';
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
    (moved ? '<div style="background:#FFF1E6;border:1px solid #E8A87C;border-radius:8px;padding:10px 12px;font-size:var(--fs-sm);line-height:1.7;margin-bottom:6px"><b>⚠ 現在是彩排設定（' + E(dd) + '）。</b>彩排完要做兩件事：<br>① 日期改回 ' + E(e.date) + '、時間改回正式的，按「儲存今晚流程」<br>② 拉到最下面按「清空成績重來」，不然彩排的成績會留到正式那天</div>' : '') +
    lvRow('一', '開場', '認識教室問答', 't1', dr.t1, 'w1', +dr.w1 || 2) + lvRow('二', '中場', '疊花比高', 't2', dr.t2, 'w2', +dr.w2 || 3) +
    '<label style="display:flex;align-items:flex-start;gap:10px;padding:12px;margin-top:6px;border-radius:8px;cursor:pointer;' + (dr.off ? 'background:#FFF1E6;border:1px solid #E8A87C' : 'background:var(--bg2,#f7f4ee)') + '"><input type="checkbox" id="pg-off"' + (dr.off ? ' checked' : '') + ' onchange="pgPlanDirty()" style="width:20px;height:20px;margin-top:2px">' +
    '<span><b>遊戲結束，客人頁面只留問卷</b><br><span class="muted" style="font-size:var(--fs-sm)">勾起來按儲存：客人手機上的第一關、第二關會收起來，只剩「📝 今晚的感想」。成績都還在，成績大螢幕照常能看。取消勾選就恢復。</span></span></label>' +
    '<div style="padding:12px 0 4px;border-top:1px solid var(--line,#eee);margin-top:10px"><b>📷 今晚的照片連結</b><div class="muted" style="font-size:var(--fs-sm);margin:4px 0 8px;line-height:1.7">照片先傳到 Google 相簿（建立共享相簿 → 分享 → 複製連結）或 Google 雲端硬碟資料夾（共用 →「知道連結的任何人」可檢視），把連結貼在這裡按儲存。客人遊戲頁就會多一個「📷 今晚的照片」按鈕，點進去可以看、可以下載。空著就不會出現。</div>' +
    '<input id="pg-photos" type="url" value="' + E(dr.photos || '') + '" placeholder="https://photos.app.goo.gl/…" oninput="pgPlanDirty()" style="width:100%;max-width:560px;' + tin + '">' +
    (pl.photos ? '<div style="margin-top:6px;font-size:var(--fs-sm)">目前的連結：<a href="' + E(pl.photos) + '" target="_blank" rel="noopener" style="word-break:break-all">' + E(pl.photos) + '</a></div>' : '') + '</div>' +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap"><button class="btn btn-gold" id="pg-plan-save" onclick="pgPlanSave()">儲存今晚流程</button>' +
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
  return pgFold(h + pgSvEditHtml() + pgSurveyHtml() + pgResultHtml());
}
/* 每一張卡片點標題就能收起／打開，記在這台電腦（12-19 加的） */
function pgFoldSet(){ try { return JSON.parse(localStorage.getItem('pg-fold') || '{}') } catch(e) { return {} } }
function pgFold(h){
  var f = pgFoldSet(), n = 0;
  if (!document.getElementById('pg-fold-css')) { var st = document.createElement('style'); st.id = 'pg-fold-css';
    st.textContent = '.card.pg-fold>:not(.card-title){display:none!important}.pg-ft{cursor:pointer;user-select:none;display:flex!important;align-items:center;gap:8px}.pg-ft .pg-ar{flex:none;width:1.4em;text-align:center;color:var(--muted,#888);transition:transform .15s}.card.pg-fold .pg-ar{transform:rotate(-90deg)}.card.pg-fold{padding-bottom:12px}';
    document.head.appendChild(st); }
  h = h.replace(/<div class="card"( id="[^"]*")?><div class="card-title">([\s\S]*?)<\/div>/g, function(m, id, t){
    var k = t.replace(/<[^>]*>/g, '').replace(/[（(][^）)]*[）)]/g, '').replace(/[\d\s]/g, '').slice(0, 6);
    n++; return '<div class="card' + (f[k] ? ' pg-fold' : '') + '"' + (id || '') + ' data-fk="' + gcEsc(k) + '"><div class="card-title pg-ft" onclick="pgFoldT(this)"><span class="pg-ar">▾</span><span style="flex:1">' + t + '</span></div>';
  });
  var bar = '<div style="display:flex;gap:8px;justify-content:flex-end;margin:-4px 0 8px"><button class="btn btn-outline btn-sm" onclick="pgFoldAll(1)">全部收起</button><button class="btn btn-outline btn-sm" onclick="pgFoldAll(0)">全部打開</button></div>';
  var i = h.indexOf('<div class="card pg-fold') >= 0 || h.indexOf('<div class="card"') >= 0 ? h.search(/<div class="card( pg-fold)?"( id="[^"]*")? data-fk=/) : -1;
  return i > 0 ? h.slice(0, i) + bar + h.slice(i) : h;
}
function pgFoldT(el){ var c = el.parentNode, k = c.getAttribute('data-fk'), f = pgFoldSet(); c.classList.toggle('pg-fold'); if (c.classList.contains('pg-fold')) f[k] = 1; else delete f[k]; localStorage.setItem('pg-fold', JSON.stringify(f)) }
function pgFoldAll(on){ var f = {}; document.querySelectorAll('.card[data-fk]').forEach(function(c){ c.classList.toggle('pg-fold', !!on); if (on) f[c.getAttribute('data-fk')] = 1 }); localStorage.setItem('pg-fold', JSON.stringify(f)) }
function pgPlanDirty(){ pgData.planDraft = { d: document.getElementById('pg-d').value, t1: document.getElementById('pg-t1').value, t2: document.getElementById('pg-t2').value, w1: +document.getElementById('pg-w1').value, w2: +document.getElementById('pg-w2').value, off: document.getElementById('pg-off').checked, photos: document.getElementById('pg-photos').value.trim() }; pgPlanMsg = '還沒儲存'; var m = document.getElementById('pg-plan-msg'); if (m) m.textContent = pgPlanMsg }
async function pgPlanSave(){
  var t1 = document.getElementById('pg-t1').value, t2 = document.getElementById('pg-t2').value, d = document.getElementById('pg-d').value, w1 = +document.getElementById('pg-w1').value, w2 = +document.getElementById('pg-w2').value, off = document.getElementById('pg-off').checked, photos = document.getElementById('pg-photos').value.trim();
  if (d === pgEv.date) d = '';
  var msg = function(t){ pgPlanMsg = t; var m = document.getElementById('pg-plan-msg'); if (m) m.textContent = t };
  if (t1 && t2 && t2 <= t1) return msg('第二關（中場）的時間要比第一關晚');
  var b = document.getElementById('pg-plan-save'); b.disabled = true; msg('儲存中…');
  try {
    var j = await staffApi('/staff/party/plan/save', { id: pgEv.id, d: d, t1: t1, t2: t2, w1: w1, w2: w2, off: off, photos: photos });
    pgData.plan = j.plan; pgData.planDraft = null; pgPlanMsg = '✅ 存好了，客人手機半分鐘內會更新' + (j.plan && j.plan.off ? '（現在只顯示問卷）' : ''); pgRedraw();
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
var PG_NEXTK = ['call', 'self', 'maybe', 'no'], PG_MOOD = ['', '😞 不太好', '😐 普通', '🙂 不錯', '😊 很好', '🤩 超棒'];
var PG_SVT = { mood: '整體感覺（5 個表情，必填）', multi: '複選題', one: '單選題', text: '簡答題', next: '上課意願', when: '方便的時段（選「想」才出現）', phone: '留電話（選「請跟我聯絡」才出現）' };
var pgSv = null, pgSvDirty = false, pgSvMsg = '';
function pgSvQs(){ return pgData.surveyQ || pgData.surveyDefault || [] }
function pgNextLabel(k){ var q = pgSvQs().filter(function(x){ return x.type === 'next' })[0], i = PG_NEXTK.indexOf(k); return q && i >= 0 ? q.o[i] : (k || '') }
function pgSurveyList(){ return Object.values(pgData.survey || {}).filter(function(x){ return x && x.mood }).sort(function(a, b){ return String(a.at).localeCompare(String(b.at)) }) }
/* 問卷題目編輯 */
function pgSvEditHtml(){
  var E = gcEsc, inp = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:var(--fs-sm);box-sizing:border-box;font-family:inherit';
  if (!pgData.surveyQ) return '<div class="card"><div class="card-title">📝 問卷題目</div><div class="muted" style="font-size:var(--fs-sm)">遊戲伺服器還在更新，等一兩分鐘按最上面「↻ 重新讀取」。</div></div>';
  if (!pgSv) pgSv = JSON.parse(JSON.stringify(pgSvQs()));
  var hasNext = pgSv.some(function(q){ return q.type === 'next' }), n = pgSv.length;
  var h = '<div class="card"><div class="card-title">📝 問卷題目（客人在遊戲頁最下面「今晚的感想」看到的）</div>' +
    '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:10px;line-height:1.8">直接改字，改完按「儲存問卷」。選項一行一個。存好後客人<b>重新整理</b>遊戲頁就會看到新的題目；已經收到的答案不會不見。' +
    (pgSurveyList().length ? '<br><b>已經有 ' + pgSurveyList().length + ' 人填了</b>，改選項的字，舊答案會照舊的字統計。' : '') + '</div>';
  pgSv.forEach(function(q, i){
    var fixed = q.type === 'mood';
    h += '<div style="border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px">' +
      '<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap"><b>第 ' + (i + 1) + ' 題</b><span class="muted" style="flex:1;font-size:var(--fs-sm)">' + E(PG_SVT[q.type] || '') + '</span>' +
      '<button class="btn btn-outline btn-sm" onclick="pgSvMove(' + i + ',-1)"' + (i ? '' : ' disabled') + '>↑</button>' +
      '<button class="btn btn-outline btn-sm" onclick="pgSvMove(' + i + ',1)"' + (i < n - 1 ? '' : ' disabled') + '>↓</button>' +
      (fixed ? '' : '<button class="btn btn-del btn-sm" onclick="pgSvDel(' + i + ')">刪除</button>') + '</div>' +
      '<input value="' + E(q.t) + '" maxlength="60" placeholder="題目" oninput="pgSvSet(' + i + ',\'t\',this.value)" style="width:100%;max-width:520px;display:block;margin-bottom:6px;font-weight:600;' + inp + '">' +
      '<input value="' + E(q.sub || '') + '" maxlength="30" placeholder="小字說明（可以空著，例如：可以複選）" oninput="pgSvSet(' + i + ',\'sub\',this.value)" style="width:100%;max-width:520px;display:block;margin-bottom:6px;' + inp + '">';
    if (q.type === 'next') h += '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0">四個選項的順序固定：第 1 個＝請我們聯絡（會出現在「想上課的人」名單、問電話）、第 2 個＝自己約、第 3 個＝先看看、第 4 個＝不用。只改字就好。</div>' +
      q.o.map(function(o, k){ return '<input value="' + E(o) + '" maxlength="30" oninput="pgSvOpt(' + i + ',' + k + ',this.value)" style="width:100%;max-width:360px;display:block;margin-bottom:4px;' + inp + '">' }).join('');
    else if (q.o) h += '<div style="font-size:var(--fs-sm);margin:8px 0 4px"><b>選項</b>：每一格就是客人手機上的一顆按鈕，' + (q.type === 'multi' || q.type === 'when' ? '客人可以<b>點好幾顆</b>' : '客人<b>只能點一顆</b>') + '</div>' +
      q.o.map(function(o, k){ return '<div style="display:flex;gap:6px;align-items:center;margin-bottom:4px;max-width:420px"><span class="muted" style="width:22px;font-size:var(--fs-xs)">' + (k + 1) + '</span><input value="' + E(o) + '" maxlength="30" placeholder="按鈕上的字" oninput="pgSvOpt(' + i + ',' + k + ',this.value)" style="flex:1;' + inp + '"><button class="btn btn-del btn-sm" title="刪掉這個選項" onclick="pgSvOptDel(' + i + ',' + k + ')">×</button></div>' }).join('') +
      '<button class="btn btn-outline btn-sm" style="margin:2px 0 0 28px" onclick="pgSvOptAdd(' + i + ')">＋ 加一個選項</button>' +
      '<div class="muted" style="font-size:var(--fs-xs);margin:10px 0 4px">客人看到的樣子：</div><div id="pg-sv-pv' + i + '" style="display:flex;flex-wrap:wrap;gap:6px">' + pgSvPv(q) + '</div>';
    h += '</div>';
  });
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-outline" onclick="pgSvAdd(\'multi\')">＋ 複選題</button><button class="btn btn-outline" onclick="pgSvAdd(\'one\')">＋ 單選題</button><button class="btn btn-outline" onclick="pgSvAdd(\'text\')">＋ 簡答題</button>' +
    (hasNext ? '' : '<button class="btn btn-outline" onclick="pgSvAdd(\'next\')">＋ 上課意願（含時段、電話）</button>') + '</div>' +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap"><button class="btn btn-gold" id="pg-sv-save" onclick="pgSvSave()">儲存問卷</button>' +
    '<button class="btn btn-outline btn-sm" onclick="pgSvReset()">恢復成原本的題目</button>' +
    '<span id="pg-sv-msg" style="font-size:var(--fs-sm)">' + E(pgSvMsg || (pgSvDirty ? '還沒儲存' : '')) + '</span></div></div>';
  return h;
}
function pgSvMark(){ pgSvDirty = true; pgSvMsg = ''; var m = document.getElementById('pg-sv-msg'); if (m) m.textContent = '還沒儲存' }
function pgSvSet(i, f, v){ pgSv[i][f] = f === 'o' ? v.split('\n').map(function(x){ return x.trim() }).filter(Boolean) : v; pgSvMark() }
function pgSvOpt(i, k, v){ pgSv[i].o[k] = v; pgSvMark() ; if (pgSv[i].type !== 'next') { var e = document.getElementById('pg-sv-pv' + i); if (e) e.innerHTML = pgSvPv(pgSv[i]) } }
function pgSvPv(q){ var o = q.o.filter(function(x){ return String(x).trim() }); return o.length ? o.map(function(x){ return '<span style="padding:7px 14px;border:1.5px solid #EBC9D4;border-radius:999px;background:#fff;color:#7a3550;font-size:var(--fs-sm)">' + gcEsc(x) + '</span>' }).join('') : '<span class="muted" style="font-size:var(--fs-xs)">（還沒有選項）</span>' }
function pgSvOptAdd(i){ if (pgSv[i].o.length >= 12) return alert('最多 12 個選項'); pgSv[i].o.push(''); pgSvMark(); pgRedraw() }
function pgSvOptDel(i, k){ pgSv[i].o.splice(k, 1); pgSvMark(); pgRedraw() }
function pgSvMove(i, d){ var j = i + d, t = pgSv[i]; pgSv[i] = pgSv[j]; pgSv[j] = t; pgSvMark(); pgRedraw() }
function pgSvDel(i){
  var q = pgSv[i];
  if (q.type === 'next') { if (!confirm('刪掉「上課意願」，後面的「方便的時段」「留電話」也會一起刪掉。確定？')) return; pgSv = pgSv.filter(function(x){ return ['next', 'when', 'phone'].indexOf(x.type) < 0 }) }
  else { if (!confirm('刪掉第 ' + (i + 1) + ' 題「' + q.t + '」？')) return; pgSv.splice(i, 1) }
  pgSvMark(); pgRedraw();
}
function pgSvAdd(type){
  if (pgSv.length >= 13 && type === 'next' || pgSv.length >= 15) return alert('最多 15 題');
  var k = 'c' + Date.now().toString(36).slice(-6);
  if (type === 'next') { var d = pgData.surveyDefault || []; d.filter(function(x){ return ['next', 'when', 'phone'].indexOf(x.type) >= 0 }).forEach(function(x){ pgSv.push(JSON.parse(JSON.stringify(x))) }) }
  else pgSv.push(type === 'text' ? { k: k, type: type, t: '', sub: '可以不填' } : { k: k, type: type, t: '', sub: type === 'multi' ? '可以複選' : '', o: [] });
  pgSvMark(); pgRedraw();
}
async function pgSvSave(){
  var msg = function(t){ pgSvMsg = t; var m = document.getElementById('pg-sv-msg'); if (m) m.textContent = t };
  var b = document.getElementById('pg-sv-save'); b.disabled = true; msg('儲存中…');
  try { pgSv.forEach(function(q){ if (q.o && q.type !== 'next') q.o = q.o.map(function(x){ return String(x).trim() }).filter(Boolean) }); var j = await staffApi('/staff/party/survey/save', { id: pgEv.id, survey: pgSv }); pgData.surveyQ = j.surveyQ; pgSv = null; pgSvDirty = false; pgSvMsg = '✅ 存好了，客人重新整理遊戲頁就會看到'; pgRedraw() }
  catch(e) { msg('❌ 沒存成功：' + e.message) }
  b = document.getElementById('pg-sv-save'); if (b) b.disabled = false;
}
async function pgSvReset(){
  if (!confirm('把問卷恢復成原本的 7 題？你改過的題目會不見。')) return;
  try { var j = await staffApi('/staff/party/survey/save', { id: pgEv.id, reset: true }); pgData.surveyQ = j.surveyQ; pgSv = null; pgSvDirty = false; pgSvMsg = '✅ 已恢復原本的題目'; pgRedraw() }
  catch(e) { alert('沒成功：' + e.message) }
}
/* 問卷結果：照現在的題目一題一題統計 */
function pgSurveyHtml(){
  var E = gcEsc, L = pgSurveyList(), n = L.length, Q = pgSvQs();
  var h = '<div class="card"><div class="card-title">📊 問卷結果（' + n + ' 份）</div>';
  if (!n) return h + '<div class="muted" style="font-size:var(--fs-sm);line-height:1.8">客人填完會出現在這裡（試玩房填的不會記）。結束前在台上提醒大家：遊戲頁拉到最下面「📝 今晚的感想」。按上面「↻ 重新讀取」看最新的。</div></div>';
  var bars = function(t, list){
    if (!list.length) return '';
    var mx = Math.max.apply(null, list.map(function(r){ return r[1] }));
    return '<div style="margin-bottom:14px"><b>' + E(t) + '</b>' + list.map(function(r){ return '<div style="display:flex;align-items:center;gap:8px;margin-top:6px;font-size:var(--fs-sm)"><span style="width:190px;flex:none">' + E(r[0]) + '</span><span style="flex:1;background:#f1ece2;border-radius:6px;height:14px;overflow:hidden"><i style="display:block;height:100%;width:' + Math.round(r[1] / mx * 100) + '%;background:#2F6F75"></i></span><b style="width:44px;text-align:right">' + r[1] + '</b></div>' }).join('') + '</div>';
  };
  var tally = function(q){
    var m = {};
    L.forEach(function(x){ var v = x[q.k]; (Array.isArray(v) ? v : v ? [v] : []).forEach(function(o){ m[o] = (m[o] || 0) + 1 }) });
    var order = (q.o || []).filter(function(o){ return m[o] }).concat(Object.keys(m).filter(function(o){ return (q.o || []).indexOf(o) < 0 }));
    return order.map(function(o){ return [o, m[o]] });
  };
  Q.forEach(function(q){
    if (q.type === 'mood') {
      var avg = L.reduce(function(t, x){ return t + (+x.mood || 0) }, 0) / n;
      h += '<div style="font-size:var(--fs-lg,20px);font-weight:700;margin-bottom:12px">' + E(q.t) + '　平均 ' + avg.toFixed(1) + ' / 5</div>' +
        bars('', [5, 4, 3, 2, 1].map(function(m){ return [PG_MOOD[m], L.filter(function(x){ return +x.mood === m }).length] }).filter(function(r){ return r[1] }));
    } else if (q.type === 'next') h += bars(q.t, PG_NEXTK.map(function(k, i){ return [q.o[i], L.filter(function(x){ return x.next === k }).length] }).filter(function(r){ return r[1] }));
    else if (q.type === 'multi' || q.type === 'one' || q.type === 'when') h += bars(q.t, tally(q));
    else if (q.type === 'text') {
      var says = L.filter(function(x){ return x[q.k] });
      if (says.length) h += '<div style="margin-bottom:14px"><b>' + E(q.t) + '（' + says.length + '）</b>' + says.map(function(x){ return '<div style="border-left:3px solid #2F6F75;padding:4px 10px;margin-top:8px;font-size:var(--fs-sm);line-height:1.7;white-space:pre-wrap">' + E(x[q.k]) + '<div class="muted" style="font-size:var(--fs-xs)">— ' + E(x.name) + '</div></div>' }).join('') + '</div>';
    }
  });
  /* 2027 畫展 */
  var EXPO = { join: '想報名，請跟我聯絡', info: '想先了解', no: '先不用' };
  var ex = ['join', 'info', 'no'].map(function(k){ return [EXPO[k], L.filter(function(x){ return x.expo === k }).length] }).filter(function(r){ return r[1] });
  if (ex.length) {
    h += bars('🎨 2027 年度藝術聯展：想參加嗎', ex);
    var sz = {}; L.forEach(function(x){ (x.expoSize || []).forEach(function(v){ sz[v] = (sz[v] || 0) + 1 }) });
    h += bars('想畫的尺寸', Object.keys(sz).map(function(k){ return [k, sz[k]] }));
    var ej = L.filter(function(x){ return x.expo === 'join' });
    if (ej.length) h += '<div style="margin-bottom:14px"><b>想報名畫展的人（' + ej.length + '）</b><table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);margin-top:6px">' +
      ej.map(function(x){ return '<tr style="border-top:1px solid var(--line,#eee);background:#fbf6e8"><td style="padding:5px">' + E(x.name) + '</td><td style="padding:5px">' + E(x.tel || x.phone || '') + '</td><td style="padding:5px">' + E((x.expoSize || []).join('、')) + '</td></tr>' }).join('') + '</table></div>';
  }
  /* 周邊訂購 */
  var od = L.filter(function(x){ return x.order && x.order.total });
  if (od.length) {
    var sum = { coffee: 0, s55: 0, s70: 0, total: 0 };
    od.forEach(function(x){ ['coffee', 's55', 's70', 'total'].forEach(function(k){ sum[k] += +x.order[k] || 0 }) });
    var items = function(o){ return [o.coffee ? '咖啡包 ' + o.coffee + ' 包' : '', o.s55 ? '絲巾 55cm × ' + o.s55 : '', o.s70 ? '絲巾 70cm × ' + o.s70 : ''].filter(Boolean).join('、') };
    h += '<div style="margin-bottom:14px"><b>🛍 周邊訂購（' + od.length + ' 筆，合計 NT$' + sum.total.toLocaleString() + '）</b>' +
      '<div class="muted" style="font-size:var(--fs-xs)">咖啡包共 ' + sum.coffee + ' 包、絲巾 55cm 共 ' + sum.s55 + ' 條、絲巾 70cm 共 ' + sum.s70 + ' 條。金額是系統照單價算的（咖啡包 60 包以上每包 40），付款、取貨要另外跟客人確認。</div>' +
      '<table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);margin-top:6px">' +
      od.map(function(x){ return '<tr style="border-top:1px solid var(--line,#eee)"><td style="padding:5px">' + E(x.name) + '</td><td style="padding:5px">' + E(x.tel || x.phone || '') + '</td><td style="padding:5px">' + E(items(x.order)) + '</td><td style="padding:5px;text-align:right;white-space:nowrap">NT$' + (+x.order.total).toLocaleString() + '</td><td style="padding:5px">' + E(x.order.note || '') + '</td></tr>' }).join('') + '</table>' +
      ((sum.s55 + sum.s70) ? '<div style="margin-top:10px"><button class="btn btn-outline btn-sm" onclick="pgScarfImgs()">🧣 看絲巾參考圖</button><div id="pg-scarf-imgs"></div></div>' : '') + '</div>';
  }
  var call = L.filter(function(x){ return x.next === 'call' || x.next === 'self' });
  if (call.length) h += '<div style="margin-bottom:14px"><b>想上課的人（' + call.length + '）</b><div class="muted" style="font-size:var(--fs-xs)">「' + E(pgNextLabel('call')) + '」的排前面、有底色，業務可以直接照這張打電話</div><table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);margin-top:6px">' +
    call.sort(function(a, b){ return (a.next === 'call' ? 0 : 1) - (b.next === 'call' ? 0 : 1) }).map(function(x){ return '<tr style="border-top:1px solid var(--line,#eee);' + (x.next === 'call' ? 'background:#fbf6e8' : '') + '"><td style="padding:5px">' + E(x.name) + '</td><td style="padding:5px">' + E(x.phone || '') + '</td><td style="padding:5px">' + E(pgNextLabel(x.next)) + '</td><td style="padding:5px">' + E((x.when || []).join('、')) + '</td></tr>' }).join('') + '</table></div>';
  return h + '<button class="btn btn-outline" onclick="pgSurveyCsv()">⬇ 下載問卷（Excel 打得開）</button></div>';
}
/* 絲巾參考圖：按了才去拿（圖比較大），照人分組 */
async function pgScarfImgs(){
  var box = document.getElementById('pg-scarf-imgs'); if (!box) return;
  box.innerHTML = '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px">讀取中…</div>';
  try {
    var j = await staffApi('/staff/party/scarfimgs', { id: pgEv.id }), E = gcEsc, sv = pgData.survey || {};
    var who = Object.keys(j.imgs || {}).filter(function(pid){ return j.imgs[pid] && Object.keys(j.imgs[pid]).length });
    if (!who.length) { box.innerHTML = '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px">還沒有人傳參考圖。</div>'; return }
    box.innerHTML = who.map(function(pid){
      var L = Object.values(j.imgs[pid]).filter(function(x){ return x && x.img }), nm = (sv[pid] && sv[pid].name) || (L[0] && L[0].name) || '', tel = sv[pid] ? (sv[pid].tel || sv[pid].phone || '') : '';
      return '<div style="margin-top:12px"><b>' + E(nm) + '</b> <span class="muted" style="font-size:var(--fs-sm)">' + E(tel) + '・' + L.length + ' 張（點圖可以放大、右鍵另存）</span><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px">' +
        L.map(function(x){ return '<a href="' + x.img + '" download="' + E(nm || '參考圖') + '.jpg" onclick="this.firstChild.style.height=this.firstChild.style.height===\'360px\'?\'120px\':\'360px\';return false"><img src="' + x.img + '" style="height:120px;border-radius:8px;border:1px solid #eee;cursor:zoom-in"></a>' }).join('') + '</div></div>';
    }).join('');
  } catch(e) { box.innerHTML = '<div style="color:#c94d4d;margin-top:8px">讀不到：' + gcEsc(e.message) + '</div>' }
}
function pgSurveyCsv(){
  var q = function(v){ return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"' }, Q = pgSvQs();
  var val = function(x, s){ var v = x[s.k]; return s.type === 'next' ? pgNextLabel(v) : Array.isArray(v) ? v.join('、') : (v == null ? '' : v) };
  var EXPO = { join: '想報名，請跟我聯絡', info: '想先了解', no: '先不用' };
  var extraH = ['2027 畫展', '想畫的尺寸', '咖啡包(包)', '絲巾55cm(條)', '絲巾70cm(條)', '訂購金額', '訂購備註', '聯絡電話（訂購／報名）'];
  var extra = function(x){ var o = x.order || {}; return [EXPO[x.expo] || '', (x.expoSize || []).join('、'), o.coffee || '', o.s55 || '', o.s70 || '', o.total || '', o.note || '', x.tel || ''] };
  var rows = [['填寫時間', '名字'].concat(Q.map(function(s){ return s.type === 'mood' ? s.t + '(1-5)' : s.t })).concat(extraH)].concat(pgSurveyList().map(function(x){
    return [new Date(x.at).toLocaleString('zh-TW', { hour12: false }), x.name].concat(Q.map(function(s){ return val(x, s) })).concat(extra(x)) }));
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
