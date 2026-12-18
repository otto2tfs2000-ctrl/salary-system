/* ══════════════════════════════════════════════════════════
   📽 今晚的簡報（2026-12-18，「坐下，聊花」起用）：活動卡片「🏠 現場」那半邊的「📽 今晚的簡報」。
   全螢幕播投影片圖片；翻到成績那幾步，同一個畫面直接換成「📺 成績大螢幕」（iframe 嵌 otto2-notify /party/host），
   不開新分頁、不跳頁。成績大螢幕自己會看進度切畫面：有人在疊花→即時畫面，有疊花成績→第二關，否則第一關；
   它上方的按鈕也能直接點。
   換頁：→ 空白 Enter PageDown／點畫面右邊 = 下一步；← PageUp／點畫面左邊 = 上一步；Esc = 離開。簡報筆送的是 PageDown/PageUp。
   投影片是從 Claude 簡報輸出的圖片，放在 images/party-show/<活動id>/。改內容在簡報那邊改好，再重新輸出圖片換掉。
   ══════════════════════════════════════════════════════════ */
var PS_SHOWS = {
  /* 坐下，聊花（2026-12-19）。'board' = 這一步顯示成績大螢幕 */
  evmv3x0tr3: { n: 19, ver: '20261218b', steps: [1,2,3,4,5,6,7,8,9,10,11,'board',12,13,14,15,'board',16,'board',17,18,19] }
};
var ps = null;
function psHas(id){ return !!PS_SHOWS[id] }
function psImg(id, k){ var s = PS_SHOWS[id]; return 'images/party-show/' + id + '/' + (k < 10 ? '0' : '') + k + '.jpg?v=' + s.ver }
async function psOpen(id){
  var s = PS_SHOWS[id]; if (!s || ps) return;
  var root = document.createElement('div');
  root.id = 'ps-root'; root.tabIndex = -1;
  root.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#14ADF5;outline:none;cursor:none;user-select:none;-webkit-user-select:none';
  root.innerHTML =
    '<img id="ps-img" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#14ADF5">' +
    '<div id="ps-board" style="position:absolute;inset:0;display:none;background:#FFFDF8"><iframe id="ps-frame" title="成績大螢幕" style="border:0;width:100%;height:100%"></iframe>' +
    '<div id="ps-bmsg" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:28px;color:#555">成績大螢幕載入中…</div></div>' +
    '<div id="ps-nav" style="position:absolute;right:16px;bottom:14px;display:flex;gap:8px;align-items:center;opacity:0;transition:opacity .3s;font:14px sans-serif;color:#fff">' +
    '<span id="ps-no" style="background:rgba(0,0,0,.35);padding:6px 10px;border-radius:14px"></span>' +
    '<button onclick="psGo(-1)" style="' + psBtn() + '">‹</button><button onclick="psGo(1)" style="' + psBtn() + '">›</button><button onclick="psClose()" style="' + psBtn() + '">✕</button></div>';
  document.body.appendChild(root);
  ps = { id: id, s: s, i: 0, root: root, boardReady: false, hideT: 0, focusT: 0 };
  for (var k = 1; k <= s.n; k++){ var pre = new Image(); pre.src = psImg(id, k) }   /* 先全部載進來，換頁不會等 */
  root.addEventListener('click', psClick);
  root.addEventListener('mousemove', psShowNav);
  document.addEventListener('keydown', psKey, true);
  document.addEventListener('fullscreenchange', psFsChange);
  window.addEventListener('blur', psRefocus);   /* 點了成績大螢幕裡的按鈕後，把鍵盤（簡報筆）拉回來 */
  try { if (root.requestFullscreen) await root.requestFullscreen(); } catch(e) {}
  root.focus();
  psShow();
  psBoardLoad();
}
function psBtn(){ return 'border:0;border-radius:16px;width:34px;height:32px;background:rgba(0,0,0,.35);color:#fff;font-size:18px;cursor:pointer' }
async function psBoardLoad(){
  var msg = document.getElementById('ps-bmsg');
  try {
    var j = await staffApi('/staff/party/open', { id: ps.id });
    var f = document.getElementById('ps-frame');
    f.onload = function(){ if (msg) msg.style.display = 'none' };
    f.src = AUTH_API + '/party/host#c=' + encodeURIComponent(j.code) + '&k=' + encodeURIComponent(j.host);
    ps.boardReady = true;
  } catch(e) {
    if (msg) msg.innerHTML = '成績大螢幕開不了：' + gcEsc(e.message) + '<br><small>按 → 繼續下一張投影片</small>';
  }
}
function psShow(){
  var st = ps.s.steps[ps.i], board = st === 'board';
  document.getElementById('ps-board').style.display = board ? '' : 'none';
  var img = document.getElementById('ps-img');
  if (!board) img.src = psImg(ps.id, st);
  ps.root.style.cursor = board ? 'default' : 'none';
  var no = document.getElementById('ps-no');
  if (no) no.textContent = board ? '成績大螢幕' : st + ' / ' + ps.s.n;
}
function psGo(d){
  if (!ps) return;
  var i = Math.max(0, Math.min(ps.s.steps.length - 1, ps.i + d));
  if (i !== ps.i){ ps.i = i; psShow() }
  ps.root.focus();
}
function psKey(e){
  if (!ps) return;
  var k = e.key;
  if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'Enter' || k === 'ArrowDown'){ e.preventDefault(); psGo(1) }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'ArrowUp' || k === 'Backspace'){ e.preventDefault(); psGo(-1) }
  else if (k === 'Escape'){ e.preventDefault(); psClose() }
}
function psClick(e){
  if (!ps || e.target.closest('#ps-nav') || ps.s.steps[ps.i] === 'board') return;
  psGo(e.clientX < window.innerWidth / 3 ? -1 : 1);
}
function psShowNav(){
  var n = document.getElementById('ps-nav'); if (!n) return;
  n.style.opacity = '1'; clearTimeout(ps.hideT);
  ps.hideT = setTimeout(function(){ if (n) n.style.opacity = '0' }, 2000);
}
function psRefocus(){
  if (!ps) return;
  clearTimeout(ps.focusT);
  ps.focusT = setTimeout(function(){ if (ps && document.activeElement && document.activeElement.tagName === 'IFRAME') ps.root.focus() }, 400);
}
function psFsChange(){ if (ps && !document.fullscreenElement && ps.wasFs) psClose(); if (ps && document.fullscreenElement) ps.wasFs = true }
function psClose(){
  if (!ps) return;
  document.removeEventListener('keydown', psKey, true);
  document.removeEventListener('fullscreenchange', psFsChange);
  window.removeEventListener('blur', psRefocus);
  clearTimeout(ps.hideT); clearTimeout(ps.focusT);
  var r = ps.root; ps = null;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});
  if (r && r.parentNode) r.parentNode.removeChild(r);
}
