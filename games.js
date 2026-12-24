/* ══════════════════════════════════════════════════════════
   🎮 新設計遊戲（原「小遊戲成績」2026-11-12；2026-11-30 改成只放新設計遊戲＋可設定／新增）
   大熊：做完的每一款遊戲／活動，都要能在「藝術家小活動」看到所有資訊。
   一款遊戲一張卡：什麼時候、規則、獎品、送了什麼、玩家人數、排行榜（全名＋電話）、特別獎得主、每個人玩幾局。
   資料從伺服器 /staff/minigames 來；以後新增小遊戲是在 otto2-notify server.js 的 MG_GAMES 加一筆，這頁不用改。
   ══════════════════════════════════════════════════════════ */
function mgEsc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c] }) }
function mgTime(t){ return t ? new Date(t).toLocaleString('zh-TW', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false }) : '' }
function mgNum(n, label){
  return '<div class="card" style="margin:0;padding:12px;text-align:center"><div style="font-size:24px;font-weight:600">' + n + '</div>' +
    '<div class="muted" style="font-size:var(--fs-xs)">' + label + '</div></div>';
}
function mgTable(head, rows){
  if (!rows.length) return '<div class="muted" style="font-size:var(--fs-sm)">還沒有資料。</div>';
  return '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:var(--fs-sm);white-space:nowrap"><tr class="muted">' +
    head.map(function(h, i){ return '<th style="padding:5px;text-align:' + (i ? 'center' : 'left') + '">' + h + '</th>' }).join('') + '</tr>' +
    rows.map(function(r){ return '<tr style="border-top:1px solid var(--line,#eee);text-align:center">' + r.map(function(c, i){ return '<td style="padding:5px;' + (i ? '' : 'text-align:left') + '">' + c + '</td>' }).join('') + '</tr>' }).join('') + '</table></div>';
}
var MG_ST = { live:['🟢 進行中','#1f8a4c'], soon:['⏳ 未開放（還沒到日期）','#b7791f'], done:['已結束','#888'], off:['未開放','#888'] };
var mgOpen = {};
function mgToggle(id){ if (mgEdit === id) return; mgOpen[id] = !mgOpen[id]; renderGames(true) }
var mgData = null;
/* 2026-11-30 大熊：這頁只放新設計的遊戲（小遊戲預設移出），每款都能改設定、獎品要能自己填，新增一款；照 進行中 → 已結束 → 未開放 排。
   設定存在伺服器 mg/cfg（/staff/minigames/save、/delete）。注意：這裡改狀態、獎品只改後台看到的，不會真的開關遊戲或自動發獎。 */
var mgShowMini = false;
var mgEdit = null, mgDraft = null;   /* 正在改哪一款（'new'＝新增），表單內容暫存，按「＋ 加一項」重畫時才不會不見 */
var MG_GROUPS = [ ['live','🟢 進行中',['live']], ['done','已結束',['done']], ['off','未開放',['off','soon']] ];
var MG_IN = 'style="width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--border2,#ddd);border-radius:8px;font:inherit;font-size:var(--fs-sm);background:#fff"';
function mgBlankRow(){ return { who:'', what:'', n:0, note:'' } }
function mgStartEdit(id){
  var g = id === 'new' ? null : (mgData.games || []).filter(function(x){ return x.id === id })[0];
  var c = g ? g.cfg : { nm:'', ic:'🎮', day:'', time:'', start:'', end:'', status:'auto', kind:'new', rules:[], prizes:[mgBlankRow()], give:[], note:'' };
  mgDraft = JSON.parse(JSON.stringify(c));
  if (!mgDraft.prizes.length) mgDraft.prizes.push(mgBlankRow());
  mgEdit = id; if (g) mgOpen[id] = true;
  renderGames(true);
  setTimeout(function(){ var e = document.getElementById('mg-ed'); if (e) e.scrollIntoView({ behavior:'smooth', block:'start' }) }, 30);
}
function mgCancel(){ mgEdit = null; mgDraft = null; renderGames(true) }
function mgCapture(){
  if (!mgDraft) return;
  ['nm','ic','day','time','start','end','status','kind','note'].forEach(function(k){ var e = document.getElementById('mg-f-' + k); if (e) mgDraft[k] = e.value });
  var r = document.getElementById('mg-f-rules'); if (r) mgDraft.rules = r.value.split('\n').map(function(x){ return x.trim() }).filter(Boolean);
  ['prizes','give'].forEach(function(L){
    document.querySelectorAll('[data-mgl="' + L + '"]').forEach(function(e){ var row = mgDraft[L][+e.dataset.i]; if (row) row[e.dataset.k] = e.dataset.k === 'n' ? (+e.value || 0) : e.value });
  });
}
function mgRowAdd(L){ mgCapture(); mgDraft[L].push(mgBlankRow()); renderGames(true) }
function mgRowDel(L, i){ mgCapture(); mgDraft[L].splice(i, 1); renderGames(true) }
async function mgSave(){
  mgCapture();
  var d = mgDraft;
  if (!String(d.nm || '').trim()) { alert('請填遊戲名稱'); return }
  if (d.start && d.end && d.end < d.start) { alert('結束日期比開始日期早'); return }
  var b = document.getElementById('mg-save'); if (b) { b.disabled = true; b.textContent = '儲存中…' }
  try {
    var j = await staffApi('/staff/minigames/save', { id: mgEdit === 'new' ? '' : mgEdit, cfg: d });
    if (!j || !j.ok) throw new Error((j && j.error) || '存不進去');
    mgOpen[j.id] = true; mgEdit = null; mgDraft = null;
    await renderGames();
  } catch(e) { alert('存不進去：' + e.message); if (b) { b.disabled = false; b.textContent = '💾 儲存' } }
}
async function mgReset(id, custom){
  if (!confirm(custom ? '確定要刪掉這款遊戲？（只刪後台這張卡，刪了就沒有了）' : '確定要清掉改過的設定、回到原本的樣子？')) return;
  try {
    var j = await staffApi('/staff/minigames/delete', { id: id });
    if (!j || !j.ok) throw new Error((j && j.error) || '失敗');
    mgEdit = null; mgDraft = null; await renderGames();
  } catch(e) { alert('失敗：' + e.message) }
}
function mgToggleMini(){ mgShowMini = !mgShowMini; renderGames() }
function mgRowsEd(L, label, whoPh, whatPh){
  var rows = mgDraft[L] || [];
  return '<div style="font-weight:600;margin:12px 0 6px">' + label + '</div>' +
    '<div style="display:grid;grid-template-columns:minmax(110px,1.1fr) minmax(160px,2fr) 70px minmax(110px,1.2fr) 34px;gap:6px;align-items:center;font-size:var(--fs-xs)" class="muted">' +
    '<div>名次／條件</div><div>' + (L === 'prizes' ? '獎品內容' : '送什麼') + '</div><div>名額</div><div>備註</div><div></div></div>' +
    rows.map(function(r, i){
      var f = function(k, ph, type){ return '<input ' + MG_IN + ' data-mgl="' + L + '" data-i="' + i + '" data-k="' + k + '"' + (type ? ' type="' + type + '" min="0"' : '') + ' placeholder="' + ph + '" value="' + mgEsc(k === 'n' ? (r.n || '') : r[k]) + '">' };
      return '<div style="display:grid;grid-template-columns:minmax(110px,1.1fr) minmax(160px,2fr) 70px minmax(110px,1.2fr) 34px;gap:6px;align-items:center;margin-top:6px">' +
        f('who', whoPh) + f('what', whatPh) + f('n', '人', 'number') + f('note', '例：12/24 前領') +
        '<button class="btn-sm btn-outline" style="padding:4px;min-height:30px" title="刪掉這一項" onclick="mgRowDel(\'' + L + '\',' + i + ')">✕</button></div>';
    }).join('') +
    '<button class="btn-sm btn-outline" style="margin-top:8px" onclick="mgRowAdd(\'' + L + '\')">＋ 加一項' + (L === 'prizes' ? '獎品' : '') + '</button>';
}
function mgEditor(g){
  var d = mgDraft, isNew = !g;
  var opt = function(v, list){ return list.map(function(o){ return '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>' }).join('') };
  var lab = function(t, inner, span){ return '<label style="display:block' + (span ? ';grid-column:1/-1' : '') + '"><div class="muted" style="font-size:var(--fs-xs);margin-bottom:3px">' + t + '</div>' + inner + '</label>' };
  return '<div id="mg-ed" style="border:2px solid var(--gold,#c9a54a);border-radius:12px;padding:14px;margin:14px 0;background:#fffdf6">' +
    '<div style="font-weight:700;font-size:16px;margin-bottom:10px">' + (isNew ? '＋ 新增一款遊戲' : '⚙ 設定：' + mgEsc(g.nm)) + '</div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px">' +
      lab('圖示（一個表情符號）', '<input id="mg-f-ic" ' + MG_IN + ' maxlength="8" value="' + mgEsc(d.ic) + '">') +
      lab('遊戲名稱', '<input id="mg-f-nm" ' + MG_IN + ' maxlength="60" placeholder="例：庫斯馬斯小鎮第三關" value="' + mgEsc(d.nm) + '">') +
      lab('狀態', '<select id="mg-f-status" ' + MG_IN + '>' + opt(d.status, [['auto','自動（照日期）'],['live','🟢 進行中'],['done','已結束'],['off','未開放']]) + '</select>') +
      lab('放在哪', '<select id="mg-f-kind" ' + MG_IN + '>' + opt(d.kind, [['new','新設計遊戲（放在這頁）'],['mini','小遊戲（移出這頁）']]) + '</select>') +
      lab('開始日期', '<input id="mg-f-start" type="date" ' + MG_IN + ' value="' + mgEsc(d.start) + '">') +
      lab('結束日期', '<input id="mg-f-end" type="date" ' + MG_IN + ' value="' + mgEsc(d.end) + '">') +
      lab('日期顯示文字', '<input id="mg-f-day" ' + MG_IN + ' maxlength="40" placeholder="例：常駐、12/1～12/25" value="' + mgEsc(d.day) + '">') +
      lab('時間顯示文字', '<input id="mg-f-time" ' + MG_IN + ' maxlength="60" placeholder="例：10:00～23:59" value="' + mgEsc(d.time) + '">') +
      lab('玩法（一行一條）', '<textarea id="mg-f-rules" ' + MG_IN + ' rows="5" placeholder="一行寫一條規則">' + mgEsc((d.rules || []).join('\n')) + '</textarea>', true) +
    '</div>' +
    mgRowsEd('prizes', '🎁 獎品', '例：第一名、一局 300 分以上', '例：現金點數 111、A5 水彩繪本') +
    mgRowsEd('give', '玩完送什麼', '例：每天最好一局', '例：走格子禮物最多 20 個') +
    lab('備註（只有後台看得到）', '<textarea id="mg-f-note" ' + MG_IN + ' rows="2">' + mgEsc(d.note) + '</textarea>', true).replace('display:block', 'display:block;margin-top:12px') +
    '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px">這裡改的狀態和獎品是後台這頁看到的資料；遊戲本身要不要開、實際發什麼獎，還是在遊戲自己的程式裡。</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
      '<button id="mg-save" class="btn-sm btn-gold" onclick="mgSave()">💾 儲存</button>' +
      '<button class="btn-sm btn-outline" onclick="mgCancel()">取消</button>' +
      (g && g.custom ? '<button class="btn-sm btn-outline" style="margin-left:auto;color:#c0392b" onclick="mgReset(\'' + g.id + '\',true)">🗑 刪掉這款</button>' : '') +
      (g && !g.custom && g.edited ? '<button class="btn-sm btn-outline" style="margin-left:auto" onclick="mgReset(\'' + g.id + '\',false)">↺ 回到原本設定</button>' : '') +
    '</div></div>';
}

async function renderGames(keep){
  var el = document.getElementById('games-body'); if (!el) return;
  if (!keep || !mgData) {
    el.innerHTML = '<div class="empty">載入小遊戲成績中…</div>';
    try { mgData = await staffApi('/staff/minigames', { withMini: mgShowMini }) } catch(e) { el.innerHTML = '<div class="empty">讀不到資料：' + mgEsc(e.message) + '</div>'; return }
  }
  if (mgEdit) mgCapture();   /* 重畫前先把表單打到一半的字收起來 */
  var d = mgData, all = d.games || [], mine = all.filter(function(g){ return g.kind !== 'mini' }), minis = all.filter(function(g){ return g.kind === 'mini' });
  var h = '<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap"><div class="muted" style="font-size:var(--fs-sm);flex:1;min-width:220px">新設計的遊戲都在這裡：照「進行中 → 已結束 → 未開放」排，每款按「⚙ 設定」可以改名稱、日期、狀態、玩法、獎品。員工／老闆帳號是示範模式，不會算進來。</div>' +
    '<button class="btn btn-outline btn-sm" style="flex:none" onclick="pfToggle()">📱 改會員電話</button>' +
    '<button class="btn btn-gold btn-sm" style="flex:none" onclick="mgStartEdit(\'new\')">＋ 新增遊戲</button>' +
    '<button class="btn btn-outline btn-sm" style="flex:none" onclick="renderGames()">↻ 重新讀取</button></div>';
  h += '<div id="pf-box"></div>';
  if (mgEdit === 'new') h += mgEditor(null);
  var first = true;
  MG_GROUPS.forEach(function(G){
    var gs = mine.filter(function(g){ return G[2].indexOf(g.status) >= 0 });
    h += '<div style="display:flex;align-items:baseline;gap:8px;margin:18px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--border2,#e5e0d0)"><span style="font-size:16px;font-weight:700">' + G[1] + '</span><span class="muted" style="font-size:var(--fs-xs)">' + gs.length + ' 款</span></div>';
    if (!gs.length) h += '<div class="muted" style="font-size:var(--fs-sm);margin:0 0 10px 2px">沒有。</div>';
    gs.forEach(function(g){ h += mgCard(g, first); first = false });
  });
  h += '<div style="margin:22px 0 8px"><button class="btn btn-outline btn-sm" onclick="mgToggleMini()">' + (mgShowMini ? '▲ 收起移出的小遊戲' : '▼ 看移出的小遊戲（' + minis.length + ' 款）') + '</button>' +
    '<span class="muted" style="font-size:var(--fs-xs);margin-left:8px">雪地跳跳、雪橇、點南瓜這類不放在上面；要放回來就在它的「⚙ 設定」把「放在哪」改成新設計遊戲。</span></div>';
  if (mgShowMini) minis.forEach(function(g){ h += mgCard(g, false) });
  el.innerHTML = h;
  pfDraw();
}
function mgCard(g, isFirst){
    var h = '';
    var st = MG_ST[g.status] || MG_ST.done, editing = mgEdit === g.id, open = editing || (mgOpen[g.id] != null ? mgOpen[g.id] : isFirst);
    h += '<div class="card" style="margin:0 0 14px' + (g.kind === 'mini' ? ';opacity:.85' : '') + '">';
    h += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;cursor:pointer" onclick="mgToggle(\'' + g.id + '\')">' +
      '<span style="font-size:26px">' + g.ic + '</span><div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:600">' + mgEsc(g.nm) + '</div>' +
      '<div class="muted" style="font-size:var(--fs-xs)">' + mgEsc(g.day) + (g.time ? '　' + mgEsc(g.time) : '') + (g.off ? '　' + mgEsc(g.off) : '') + '　玩家 ' + g.stats.players + ' 人・' + g.stats.plays + ' 局</div></div>' +
      '<span style="font-size:var(--fs-sm);font-weight:600;color:' + st[1] + '">' + st[0] + '</span>' +
      (editing ? '' : '<button class="btn-sm btn-outline" style="flex:none" onclick="event.stopPropagation();mgStartEdit(\'' + g.id + '\')">⚙ 設定</button>') +
      '<span class="muted">' + (open ? '▲' : '▼') + '</span></div>';
    if (!open) { h += '</div>'; return h }
    if (editing) h += mgEditor(g);
    if (g.note) h += '<div style="margin:10px 0 0;padding:8px 10px;background:#fbf7ea;border-radius:8px;font-size:var(--fs-sm)">📝 ' + mgEsc(g.note) + '</div>';
    if (g.edited && g.edited.at) h += '<div class="muted" style="font-size:var(--fs-xs);margin-top:6px">上次改設定：' + mgEsc(g.edited.by) + '・' + mgTime(g.edited.at) + '</div>';
    if (g.custom) {
      h += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin:14px 0 4px;font-size:var(--fs-sm);line-height:1.7">' +
        '<div><b>玩法</b><ul style="margin:4px 0;padding-left:18px">' + (g.rules.length ? g.rules.map(function(x){ return '<li>' + mgEsc(x) + '</li>' }).join('') : '<li class="muted">還沒填</li>') + '</ul></div>' +
        '<div><b>獎品</b><ul style="margin:4px 0;padding-left:18px">' + (g.prizes.length ? g.prizes.map(function(x){ return '<li>' + mgEsc(x) + '</li>' }).join('') : '<li class="muted">還沒填</li>') + '</ul>' +
        '<b>玩完送什麼</b><ul style="margin:4px 0;padding-left:18px">' + (g.give.length ? g.give.map(function(x){ return '<li>' + mgEsc(x) + '</li>' }).join('') : '<li class="muted">還沒填</li>') + '</ul></div></div>' +
        '<div class="muted" style="font-size:var(--fs-xs)">這款是後台新增的，遊戲做好、接上成績紀錄之後，玩家人數和排行榜才會出現。</div></div>';
      return h;
    }
    h += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px;margin:14px 0">' +
      mgNum(g.stats.players, '玩過的人') + mgNum(g.stats.plays, '總共玩了幾局') + mgNum(g.stats.board, '送上排行榜') +
      mgNum(g.stats.gifts, '送出走格子禮物') + mgNum(g.stats.bonus, '送出紅利點數') +
      (g.special ? mgNum(g.special.winners.length + ' / ' + g.special.slots, '特別獎得主') : '') +
      (g.extra || []).map(function(x){ return mgNum(x.n, mgEsc(x.label)) }).join('') + '</div>';   /* 2026-11-29 遊戲自己多帶的數字（例如庫斯馬斯小鎮的送禮物、投票） */
    h += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:14px;font-size:var(--fs-sm);line-height:1.7">' +
      '<div><b>玩法</b><ul style="margin:4px 0;padding-left:18px">' + g.rules.map(function(x){ return '<li>' + mgEsc(x) + '</li>' }).join('') + '</ul></div>' +
      '<div><b>獎品</b><ul style="margin:4px 0;padding-left:18px">' + g.prizes.map(function(x){ return '<li>' + mgEsc(x) + '</li>' }).join('') + '</ul>' +
      '<b>玩完送什麼</b><ul style="margin:4px 0;padding-left:18px">' + g.give.map(function(x){ return '<li>' + mgEsc(x) + '</li>' }).join('') + '</ul></div></div>';
    if (g.special) {
      h += '<div style="font-weight:600;margin:6px 0">✨ 特別獎（一局 ' + g.special.n + ' 個禮物，前 ' + g.special.slots + ' 位會員）</div>' +
        mgTable(['順序','名字','電話','分數','時間','獎品選擇'], g.special.winners.map(function(w, i){
          var c = w.choice ? (w.choice.c === 'pts' ? '✅ 贈送儲值點 1111（' + mgEsc(w.choice.exp) + ' 前用）' + (w.choice.expDone ? '・到期已扣 ' + (w.choice.expCut || 0) + ' 點' : '') + (w.choice.auto ? '・逾期自動' : '') : '✅ 展延 5 個月（' + mgEsc(w.choice.from) + ' → ' + mgEsc(w.choice.to) + '）')
            : w.notified === 'noLine' ? '⚠️ 沒有 LINE，要手動聯絡' : w.notified === 'fail' ? '⚠️ LINE 傳送失敗，要手動聯絡' : w.notified ? '已傳 LINE，等他選' : '明早 9 點傳 LINE';
          return [(i + 1), mgEsc(w.nm || '（沒有名字）'), mgEsc(w.ph), w.s, mgTime(w.at), c] }));
      var miss = g.special.reached.filter(function(r){ return !g.special.winners.some(function(w){ return w.ph === r.ph }) });
      if (miss.length) h += '<div class="muted" style="font-size:var(--fs-xs);margin:8px 0 4px">也達成但沒拿到（非會員或名額滿了）：</div>' +
        mgTable(['名字','電話','分數','會員','時間'], miss.map(function(r){ return [mgEsc(r.nm || '（沒有名字）'), mgEsc(r.ph), r.s, r.mem ? '是' : '否', mgTime(r.at)] }));
      h += '<div style="height:14px"></div>';
    }
    if (g.xtWin) h += mgXtWin(g.xtWin);
    (g.tables || []).forEach(function(t){ h += '<div style="font-weight:600;margin:6px 0">' + mgEsc(t.title) + '</div>' + mgTable(t.head.map(mgEsc), t.rows.map(function(r){ return r.map(mgEsc) })) + '<div style="height:14px"></div>' });
    h += '<div style="font-weight:600;margin:6px 0">🏆 排行榜（' + g.stats.board + ' 人上榜，前 30 名）</div>' +
      mgTable(['名次','名字','電話',mgEsc(g.rankLabel || '禮物'),'送出時間'], g.rank.map(function(r, i){ return [(r.sp ? '✨ 特別獎' : r.pl ? ['🥇','🥈','🥉'][r.pl - 1] : i + 1), mgEsc(r.nm || '（沒有名字）') + (r.staff ? ' <span class="muted">（員工）</span>' : ''), mgEsc(r.ph), r.s, mgTime(r.at)] })) + (g.special ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:4px">✨＝特別獎得主；特別獎得主和員工不列入前三名，🥇🥈🥉往下遞補給客人</div>' : '');
    h += '<div style="font-weight:600;margin:16px 0 6px">👥 每個人玩的情形（' + g.list.length + ' 人，最好的一局排前面）</div>' +
      mgTable(['名字','電話','玩了幾局',mgEsc(g.listLabel || '最好一局'),'拿到禮物','拿到紅利'], g.list.map(function(p){ return [mgEsc(p.nm || '（沒有名字）'), mgEsc(p.ph), p.plays, p.hi, p.best, p.bbest] }));
    h += '</div>';
    return h;
}

/* ── 2026-12-20 大熊：庫斯馬斯小鎮得獎名單，分數、獎品都要能自己改 ──
   改的存在伺服器 xt/adj（/staff/xt/adj），原本的成績不動；客人在遊戲裡看到的得獎名單會跟著變。
   分數改 0＝拿掉這個人、後面往前補；獎品空白＝照名次給。 */
var mgXtEd = null;
function mgXtWin(w){
  var h = '<div style="font-weight:600;margin:6px 0">🏆 得獎名單（看 ' + mgEsc(w.cut) + ' 當天結束前的最高分，沒綁電話的跳過，' + (w.closed ? '已結算' : '現在是暫定、還會變') + '）</div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:6px">按「改」可以改分數和獎品，客人在遊戲裡看到的得獎名單會一起變。分數改成 0＝拿掉這個人，後面的往前補；獎品空白＝照名次給。前 ' + w.n + ' 名才有獎，後面灰色的是候補。</div>';
  if (!w.rows.length) return h + '<div class="muted" style="font-size:var(--fs-sm)">還沒有資料。</div><div style="height:14px"></div>';
  var IN = 'style="width:100%;box-sizing:border-box;padding:8px;border:1px solid #ccc;border-radius:8px;font:inherit;font-size:16px;background:#fff"';
  w.rows.forEach(function(r){
    var win = r.rk && r.rk <= w.n, ed = mgXtEd === r.k, k = mgEsc(r.k);
    var sAdj = r.adj && r.adj.s !== undefined && r.adj.s !== null && r.adj.s !== '';
    h += '<div style="border:1px solid ' + (ed ? 'var(--gold,#c9a54a)' : 'var(--line,#eee)') + ';border-radius:10px;padding:10px 12px;margin-bottom:8px;font-size:var(--fs-sm)' + (win ? '' : ';color:#999;background:#fafafa') + '">' +
      '<div style="display:flex;align-items:center;gap:8px"><b style="min-width:2.2em">' + (r.rk ? r.rk + '.' : '拿掉') + '</b>' +
      '<div style="flex:1;min-width:0"><b>' + mgEsc(r.nm) + '</b> <span class="muted">' + mgEsc(r.ph) + '</span></div>' +
      (ed ? '' : '<button class="btn btn-outline btn-sm" style="flex:none" onclick="mgXtEd=\'' + k + '\';renderGames(true)">改</button>') + '</div>';
    if (ed) {
      h += '<label style="display:block;margin-top:8px"><div class="muted" style="font-size:var(--fs-xs)">分數（原本 ' + r.s0 + '，改 0＝拿掉）</div><input id="xt-s-' + k + '" type="number" min="0" inputmode="numeric" value="' + r.s + '" ' + IN + '></label>' +
        '<label style="display:block;margin-top:8px"><div class="muted" style="font-size:var(--fs-xs)">獎品（空白＝照名次' + (r.p0 ? '：' + mgEsc(r.p0) : '') + '）</div><input id="xt-p-' + k + '" maxlength="40" value="' + mgEsc(r.p) + '" placeholder="' + mgEsc(r.p0 || '照名次') + '" ' + IN + '></label>' +
        '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-gold btn-sm" id="xt-sv-' + k + '" onclick="mgXtSave(\'' + k + '\')">💾 存</button><button class="btn btn-outline btn-sm" onclick="mgXtEd=null;renderGames(true)">取消</button>' +
        (r.adj || r.p ? '<button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="mgXtSave(\'' + k + '\',1)">↺ 還原</button>' : '') + '</div>';
    } else {
      var pTxt = win ? (r.p ? mgEsc(r.p) + ' ✏️' : mgEsc(r.p0)) : (r.p ? '（' + mgEsc(r.p) + '，不在前 ' + w.n + ' 名不會發）' : '沒有獎');
      h += '<div style="margin-top:4px;padding-left:calc(2.2em + 8px)">分數 ' + r.s + (sAdj ? ' <span class="muted">✏️ 原本 ' + r.s0 + '</span>' : '') + '・' + pTxt + '</div>' +
        (r.adj && r.adj.by ? '<div class="muted" style="font-size:var(--fs-xs);padding-left:calc(2.2em + 8px)">' + mgEsc(r.adj.by) + ' 改的' + (r.adj.at ? '・' + mgTime(r.adj.at) : '') + '</div>' : '');
    }
    h += '</div>';
  });
  return h + '<div style="height:6px"></div>';
}
async function mgXtSave(k, reset){
  var sEl = document.getElementById('xt-s-' + k), pEl = document.getElementById('xt-p-' + k), b = document.getElementById('xt-sv-' + k);
  var body = { key: k, s: '', p: '' };
  if (!reset) {
    var row = null; (mgData.games || []).forEach(function(g){ if (g.xtWin) g.xtWin.rows.forEach(function(r){ if (r.k === k) row = r }) });
    var sv = String(sEl ? sEl.value : '').trim();
    if (sv !== '' && !/^\d+$/.test(sv)) { alert('分數要填 0 以上的整數'); return }
    body.s = row && sv !== '' && +sv === row.s0 ? '' : sv;   /* 跟原本一樣就不算改 */
    body.p = String(pEl ? pEl.value : '').trim();
    if (body.s === '0' && !confirm('分數改成 0，這個人會從得獎名單拿掉，後面的人往前補。確定？')) return;
  } else if (!confirm('清掉這個人的調整，回到原本的分數和獎品？')) return;
  if (b) { b.disabled = true; b.textContent = '存…' }
  try {
    var j = await staffApi('/staff/xt/adj', body);
    if (!j || !j.ok) throw new Error((j && j.error) || '存不進去');
    mgXtEd = null; await renderGames();
  } catch(e) { alert('存不進去：' + e.message); if (b) { b.disabled = false; b.textContent = '存' } }
}

/* ── 📱 改會員電話（2026-12-24 大熊）──
   客人玩遊戲時電話打錯，紅利、票券、進度全記到錯的號碼。員工在這裡找到人、填對的號碼，
   先看會搬什麼，再按確認。客人自己不能改。真正搬的動作在伺服器 otto2-notify/phonefix.js（/staff/phonefix/find、/move）。 */
var pfOn = false, pf = pfBlank();
function pfBlank(){ return { q:'', busy:'', err:'', list:null, total:0, recent:[], pick:null, to:'', pre:null, done:null } }
function pfToggle(){ pfOn = !pfOn; pf = pfBlank(); pfDraw(); if (pfOn) { var e = document.getElementById('pf-q'); if (e) e.focus() } }
function pfPhone(p){ p = String(p || ''); return p.length === 10 ? p.slice(0, 4) + '-' + p.slice(4, 7) + '-' + p.slice(7) : p }
function pfClean(p){ return String(p || '').replace(/\D/g, '').replace(/^886/, '0') }
function pfKeep(){ var a = document.getElementById('pf-q'), b = document.getElementById('pf-to'); if (a) pf.q = a.value; if (b) pf.to = b.value }
async function pfFind(){
  pfKeep(); if (pf.busy) return;
  pf = Object.assign(pfBlank(), { q: pf.q, busy: 'find' }); pfDraw();
  try { var j = await staffApi('/staff/phonefix/find', { q: pf.q }); pf.list = j.list || []; pf.total = j.total || 0; pf.recent = j.recent || [] }
  catch(e) { pf.err = e.message }
  pf.busy = ''; pfDraw();
}
function pfPick(i){ pf.pick = pf.list[i]; pf.to = ''; pf.pre = null; pf.err = ''; pfDraw(); var e = document.getElementById('pf-to'); if (e) e.focus() }
function pfBack(){ pf.pick = null; pf.pre = null; pf.err = ''; pfDraw() }
function pfUse(p){ pf.to = p; pf.pre = null; pf.err = ''; pfDraw() }
async function pfMove(go){
  pfKeep(); if (pf.busy) return;
  var to = go ? pf.pre.info.to.phone : pfClean(pf.to);
  pf.err = '';
  if (!/^09\d{8}$/.test(to)) { pf.err = '手機號碼要 09 開頭、共 10 碼'; pfDraw(); return }
  if (to === pf.pick.phone) { pf.err = '新號碼跟原本一樣'; pfDraw(); return }
  pf.busy = go ? 'go' : 'pre'; if (!go) pf.pre = null; pfDraw();
  try {
    var j = await staffApi('/staff/phonefix/move', { from: pf.pick.phone, to: to, go: !!go });
    if (go) { pf = Object.assign(pfBlank(), { done: j }) } else pf.pre = j;
  } catch(e) { pf.err = e.message }
  pf.busy = '';
  if (go && pf.done) await renderGames(); else pfDraw();
}
function pfTag(ok, t){ return '<span style="display:inline-block;font-size:var(--fs-xs);font-weight:600;padding:2px 8px;border-radius:99px;background:' + (ok ? '#e6f4ea;color:#1f7a42' : '#fdf0dc;color:#9a5b00') + '">' + t + '</span>' }
function pfWho(m){
  var n = mgEsc(m.name || '（沒有名字）');
  return m.real ? pfTag(true, '正式會員') + ' ' + n + '　點數 ' + m.points + '・堂數 ' + m.sessions + '・紅利 ' + m.bonus
    : m.exists ? pfTag(false, '只玩過遊戲') + ' ' + n + '　紅利 ' + m.bonus : pfTag(false, '系統裡沒有這支電話');
}
function pfDraw(){
  var el = document.getElementById('pf-box'); if (!el) return;
  if (!pfOn) { el.innerHTML = ''; return }
  var IN = 'style="flex:1;min-width:0;box-sizing:border-box;padding:10px;border:1px solid var(--border2,#ccc);border-radius:8px;font:inherit;font-size:16px;background:#fff"';
  var B = 'display:block;width:100%;box-sizing:border-box;text-align:left;border:1px solid var(--border2,#ddd);border-radius:10px;background:#fff;padding:10px 12px;margin-top:8px;font:inherit;font-size:var(--fs-sm);line-height:1.7;color:inherit;cursor:pointer';
  var dis = pf.busy ? ' disabled' : '';
  var h = '<div class="card" style="margin:0 0 14px;border:2px solid var(--gold,#c9a54a)">' +
    '<div style="display:flex;align-items:center;gap:8px"><b style="flex:1;font-size:16px">📱 改會員電話</b><button class="btn btn-outline btn-sm" onclick="pfToggle()">關閉</button></div>' +
    '<div class="muted" style="font-size:var(--fs-xs);margin:4px 0 10px">客人玩遊戲時電話打錯，在這裡改成對的。紅利、票券、遊戲進度會一起搬過去，客人自己不能改。</div>';
  if (pf.done) {
    var d = pf.done.info;
    h += '<div style="background:#e6f4ea;border-radius:10px;padding:12px;line-height:1.8"><b>✅ 改好了</b><br>' + mgEsc(d.from.player || d.from.name || '這位客人') + '：' + pfPhone(d.from.phone) + ' → <b>' + pfPhone(d.to.phone) + '</b><br>現在紅利共 ' + d.bonusAfter + ' 點。請客人把遊戲關掉重開。</div>' + pfBookings(pf.done) +
      '<button class="btn btn-outline btn-sm" style="margin-top:10px" onclick="pf=pfBlank();pfDraw()">再改一位</button></div>';
    el.innerHTML = h; return;
  }
  if (!pf.pick) {
    h += '<form style="display:flex;gap:8px" onsubmit="pfFind();return false"><input id="pf-q" ' + IN + ' placeholder="客人的名字、LINE 名稱或打錯的電話" value="' + mgEsc(pf.q) + '"><button class="btn btn-gold" style="flex:none"' + dis + '>' + (pf.busy ? '找…' : '找人') + '</button></form>';
    if (pf.err) h += pfErr();
    if (pf.list) {
      h += pf.list.length ? '<div class="muted" style="font-size:var(--fs-xs);margin-top:10px">找到 ' + pf.total + ' 位' + (pf.total > pf.list.length ? '，先列 ' + pf.list.length + ' 位，名字打完整一點會更準' : '') + '。點要改的那位：</div>' : '<div class="muted" style="margin-top:10px;font-size:var(--fs-sm)">找不到。換名字、LINE 名稱或電話後三碼再試試。</div>';
      pf.list.forEach(function(p, i){
        h += '<button type="button" style="' + B + '" onclick="pfPick(' + i + ')"><b>' + mgEsc(p.name || '（沒有名字）') + '</b>' + (p.line && p.line !== p.name ? ' <span class="muted">LINE：' + mgEsc(p.line) + '</span>' : '') + '<br>' + pfPhone(p.phone) + '　' +
          (p.member ? pfTag(true, '正式會員' + (p.memberName && p.memberName !== p.name ? '：' + mgEsc(p.memberName) : '')) : pfTag(false, '對不到正式會員')) + '　紅利 ' + p.bonus +
          (p.same.length ? '<br><span style="color:#9a5b00">會員裡有同名的：' + p.same.map(function(x){ return mgEsc(x.name) + ' ' + pfPhone(x.phone) }).join('、') + '</span>' : '') + '</button>';
      });
      if (pf.recent.length) h += '<div class="muted" style="font-size:var(--fs-xs);margin-top:12px;line-height:1.8">最近改過：<br>' + pf.recent.map(function(r){ return mgTime(r.at) + '　' + mgEsc(r.name || '（沒有名字）') + '　' + pfPhone(r.from) + ' → ' + pfPhone(r.to) + '（' + mgEsc(r.by) + '）' }).join('<br>') + '</div>';
    }
    el.innerHTML = h + '</div>'; return;
  }
  var k = pf.pick;
  h += '<div style="font-size:var(--fs-sm);margin-bottom:8px"><b>' + mgEsc(k.name || '（沒有名字）') + '</b>　現在是 ' + pfPhone(k.phone) + '</div>' +
    '<form style="display:flex;gap:8px" onsubmit="pfMove(false);return false"><input id="pf-to" ' + IN + ' inputmode="numeric" autocomplete="off" placeholder="對的手機號碼" value="' + mgEsc(pf.to) + '" oninput="pfTyping()"><button class="btn btn-gold" style="flex:none"' + dis + '>' + (pf.busy === 'pre' ? '查…' : '下一步') + '</button></form>';
  if (k.same.length && !pf.pre) h += '<div style="margin-top:8px;font-size:var(--fs-sm)">會員裡有同名的，是這位就直接點：' + k.same.map(function(x){ return ' <button type="button" class="btn btn-outline btn-sm" onclick="pfUse(\'' + mgEsc(x.phone) + '\')">' + mgEsc(x.name) + ' ' + pfPhone(x.phone) + '</button>' }).join('') + '</div>';
  if (pf.err) h += pfErr();
  if (pf.pre) h += '<div id="pf-pre">' + pfPreview(pf.pre) + '</div>';
  el.innerHTML = h + '<button class="btn btn-outline btn-sm" style="margin-top:10px"' + dis + ' onclick="pfBack()">← 換一位</button></div>';
}
/* 號碼又改了：剛剛看的結果作廢，要重新按下一步 */
function pfTyping(){ if (!pf.pre) return; pf.pre = null; var e = document.getElementById('pf-pre'); if (e) e.remove() }
function pfErr(){ return '<div style="color:var(--red,#c0392b);font-size:var(--fs-sm);margin-top:10px">' + mgEsc(pf.err) + '</div>' }
function pfBookings(j){ return (j.bookings || []).length ? '<div style="margin-top:8px;font-size:var(--fs-sm);color:#9a5b00">⚠ 還有預約單寫著舊電話（' + j.bookings.map(mgEsc).join('、') + '），預約不會跟著改，請到今日排課改。</div>' : '' }
function pfPreview(j){
  var d = j.info, li = [];
  if (d.bonus) li.push('紅利 <b>' + d.bonus + '</b> 點（搬過去後共 ' + d.bonusAfter + ' 點）');
  if (d.tickets.length) li.push('票券 ' + d.tickets.length + ' 張：' + d.tickets.map(mgEsc).join('、'));
  if (d.gold) li.push('黃金扭蛋金幣 ' + d.gold + ' 枚');
  if (d.silver) li.push('銀色扭蛋 ' + d.silver + ' 枚');
  if (d.gifts) li.push('走格子禮物 ' + d.gifts + ' 個');
  if (d.games.length) li.push('遊戲進度：' + d.games.map(mgEsc).join('、'));
  if (d.lines) li.push('LINE 綁定（' + d.lines + ' 個帳號）');
  var w = d.warn.map(mgEsc);
  if (d.from.real) w.unshift('舊號碼 ' + pfPhone(d.from.phone) + ' 是正式會員「' + mgEsc(d.from.name || '沒有名字') + '」。這裡只搬遊戲送的東西，點數、堂數、上課紀錄都不動。如果是他本人換號碼，請先到「會員」分頁換號，再回來改這裡。');
  if (!d.to.real) w.push('新號碼也對不到正式會員，請再跟客人核對一次。');
  if (d.family.length) w.push('用舊號碼一起玩的家人也會跟著換：' + d.family.map(mgEsc).join('、'));
  return '<div style="border:1px solid var(--border2,#ddd);border-radius:10px;padding:12px;margin-top:12px;font-size:var(--fs-sm);line-height:1.9">' +
    '<div class="muted">舊　' + pfPhone(d.from.phone) + '</div><div>' + pfWho(d.from) + '</div>' +
    '<div class="muted" style="margin-top:6px">新　' + pfPhone(d.to.phone) + '</div><div>' + pfWho(d.to) + '</div>' +
    '<div style="margin-top:8px"><b>會搬過去的</b><ul style="margin:2px 0;padding-left:20px">' + li.map(function(x){ return '<li>' + x + '</li>' }).join('') + '</ul></div>' +
    w.map(function(x){ return '<div style="background:#fdf0dc;border-radius:8px;padding:8px 10px;margin-top:6px;line-height:1.7">⚠ ' + x + '</div>' }).join('') + pfBookings(j) +
    '<button class="btn btn-gold" style="width:100%;margin-top:12px"' + (pf.busy ? ' disabled' : '') + ' onclick="pfMove(true)">' + (pf.busy === 'go' ? '搬家中…' : '確認改成 ' + pfPhone(d.to.phone)) + '</button></div>';
}
