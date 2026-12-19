/* ══════════════════════════════════════════════════════════
   📽 今晚的簡報（2026-12-18，「坐下，聊花」起用）：活動卡片「🏠 現場」那半邊的「📽 今晚的簡報」。
   全螢幕播投影片圖片；翻到成績那幾步，同一個畫面直接換成「📺 成績大螢幕」（iframe 嵌 otto2-notify /party/host），
   不開新分頁、不跳頁。成績大螢幕自己會看進度切畫面：有人在疊花→即時畫面，有疊花成績→第二關，否則第一關；
   它上方的按鈕也能直接點。
   換頁：→ 空白 Enter PageDown／點畫面右邊 = 下一步；← PageUp／點畫面左邊 = 上一步；Esc = 離開。簡報筆送的是 PageDown/PageUp。
   'video' 這一步播 YouTube（播放清單或單支影片，循環播放）：連結在播放時那一步貼上，存在這台電腦（localStorage ps-yt-<活動id>）。
   投影片是從 Claude 簡報輸出的圖片，放在 images/party-show/<活動id>/。改內容在簡報那邊改好，再重新輸出圖片換掉。
   ══════════════════════════════════════════════════════════ */
var PS_SHOWS = {
  /* 坐下，聊花（2026-12-19）。'board' = 成績大螢幕；'video' = YouTube 循環播放（開場等候、用餐中；第 1、14 張投影片換成影片；第 11 張是萬神殿） */
  evmv3x0tr3: { n: 19, ver: '20261218g', steps: ['video',2,3,4,5,6,7,8,9,10,11,12,'board',13,'video',15,16,'board',17,18,19] }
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
    '<div id="ps-video" style="position:absolute;inset:0;display:none;background:#000"></div>' +
    '<div id="ps-nav" style="position:absolute;right:16px;bottom:14px;display:flex;gap:8px;align-items:center;opacity:0;transition:opacity .3s;font:14px sans-serif;color:#fff">' +
    '<span id="ps-no" style="background:rgba(0,0,0,.35);padding:6px 10px;border-radius:14px"></span>' +
    '<button id="ps-ytbtn" onclick="psYtAsk()" style="' + psBtn() + ';width:auto;padding:0 12px;font-size:14px;display:none">換影片連結</button>' +
    '<button onclick="psGo(-1)" style="' + psBtn() + '">‹</button><button onclick="psGo(1)" style="' + psBtn() + '">›</button><button onclick="psClose()" style="' + psBtn() + '">✕</button></div>';
  document.body.appendChild(root);
  ps = { id: id, s: s, i: 0, root: root, boardReady: false, hideT: 0, focusT: 0 };
  for (var k = 1; k <= s.n; k++){ if (s.steps.indexOf(k) < 0) continue; var pre = new Image(); pre.src = psImg(id, k) }   /* 先全部載進來，換頁不會等 */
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
  var st = ps.s.steps[ps.i], board = st === 'board', video = st === 'video';
  document.getElementById('ps-board').style.display = board ? '' : 'none';
  var img = document.getElementById('ps-img');
  if (!board && !video) img.src = psImg(ps.id, st);
  psVideo(video);
  ps.root.style.cursor = board || video ? 'default' : 'none';
  document.getElementById('ps-ytbtn').style.display = video ? '' : 'none';
  var no = document.getElementById('ps-no');
  if (no) no.textContent = board ? '成績大螢幕' : video ? '影片' : st + ' / ' + ps.s.n;
}
/* YouTube：貼播放清單或單支影片的網址都可以，循環播放。離開這一步就把影片拿掉（聲音才會停） */
function psYtKey(){ return 'ps-yt-' + ps.id }
function psYtEmbed(u){
  u = String(u || '').trim(); if (!u) return '';
  var list = (/[?&]list=([A-Za-z0-9_-]+)/.exec(u) || [])[1];
  var vid = (/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/.exec(u) || [])[1];
  var q = 'autoplay=1&loop=1&rel=0&playsinline=1&modestbranding=1';
  if (list) return 'https://www.youtube.com/embed/videoseries?list=' + list + '&' + q;
  if (vid) return 'https://www.youtube.com/embed/' + vid + '?playlist=' + vid + '&' + q;
  return '';
}
var psYtApi = null, psYtTok = 0;
function psYtList(u){ return (/[?&]list=([A-Za-z0-9_-]+)/.exec(String(u || '')) || [])[1] || '' }
function psYtLoad(){
  if (window.YT && YT.Player) return Promise.resolve(true);
  if (psYtApi) return psYtApi;
  psYtApi = new Promise(function(res){
    var done = false, prev = window.onYouTubeIframeAPIReady;
    function fin(ok){ if (done) return; done = true; if (!ok) psYtApi = null; res(ok) }
    window.onYouTubeIframeAPIReady = function(){ if (prev) try { prev() } catch (e) {} fin(true) };
    var sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api';
    sc.onerror = function(){ fin(false) }; document.head.appendChild(sc);
    setTimeout(function(){ fin(!!(window.YT && YT.Player)) }, 5000);
  });
  return psYtApi;
}
function psYtFrame(box, src){
  box.innerHTML = '<iframe src="' + gcEsc(src) + '" title="影片" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen style="border:0;width:100%;height:100%"></iframe>';
}
/* 播放清單：用 YouTube 的播放器打開「隨機播放」，再從隨機一部開始；載不到播放器就照原本順序播 */
function psYtShuffle(p, tries){
  var list = null; try { list = p.getPlaylist() } catch (e) {}
  if ((!list || !list.length) && tries < 12) return setTimeout(function(){ psYtShuffle(p, tries + 1) }, 500);
  try {
    p.setLoop(true); p.setShuffle(true);
    var n = list ? list.length : 0;
    if (n > 1) p.playVideoAt(Math.floor(Math.random() * n)); else p.playVideo();
  } catch (e) {}
}
function psVideo(on){
  var box = document.getElementById('ps-video');
  if (!on){ psYtTok++; if (box.innerHTML) box.innerHTML = ''; box.style.display = 'none'; return }
  box.style.display = '';
  var raw = localStorage.getItem(psYtKey()), src = psYtEmbed(raw);
  if (!src) return psYtAsk();
  if (box.querySelector('iframe') || box.querySelector('#ps-ytp')) return;
  var list = psYtList(raw);
  if (!list) return psYtFrame(box, src);
  var tok = ++psYtTok;
  box.innerHTML = '<div id="ps-ytp" style="width:100%;height:100%"></div>';
  psYtLoad().then(function(ok){
    if (tok !== psYtTok || !box.querySelector('#ps-ytp')) return;
    if (!ok) return psYtFrame(box, src);
    try {
      new YT.Player('ps-ytp', { width: '100%', height: '100%',
        playerVars: { listType: 'playlist', list: list, autoplay: 1, loop: 1, rel: 0, playsinline: 1, modestbranding: 1 },
        events: { onReady: function(e){ psYtShuffle(e.target, 0) } } });
    } catch (e) { psYtFrame(box, src) }
  });
}
function psYtAsk(){
  var box = document.getElementById('ps-video'); if (!box) return;
  box.style.display = '';
  box.innerHTML = '<div id="ps-ytform" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#14ADF5;color:#fff;font:20px sans-serif;padding:24px;text-align:center">' +
    '<div style="font-size:30px;font-weight:700">貼上 YouTube 連結</div>' +
    '<div style="opacity:.9">播放清單或單支影片的網址都可以，會一直循環播放。只要貼一次，這台電腦會記住。</div>' +
    '<input id="ps-ytin" value="' + gcEsc(localStorage.getItem(psYtKey()) || '') + '" placeholder="https://www.youtube.com/playlist?list=…" style="width:min(720px,90vw);font-size:20px;padding:12px 14px;border-radius:10px;border:0;color:#222">' +
    '<div style="display:flex;gap:12px"><button id="ps-ytok" style="font-size:20px;padding:10px 26px;border-radius:10px;border:0;background:#fff;color:#0A5A9C;font-weight:700;cursor:pointer">開始播放</button></div>' +
    '<div id="ps-yterr" style="min-height:1.4em;color:#FFF2A6"></div></div>';
  var inp = document.getElementById('ps-ytin');
  var ok = function(){
    var v = inp.value.trim();
    if (!psYtEmbed(v)){ document.getElementById('ps-yterr').textContent = '看不懂這個連結，請貼 YouTube 影片或播放清單的網址'; return }
    localStorage.setItem(psYtKey(), v); box.innerHTML = ''; psVideo(true); ps.root.focus();
  };
  document.getElementById('ps-ytok').onclick = function(e){ e.stopPropagation(); ok() };
  inp.onkeydown = function(e){ if (e.key === 'Enter'){ e.preventDefault(); ok() } };
  inp.onclick = function(e){ e.stopPropagation() };
  setTimeout(function(){ inp.focus() }, 50);
}
function psGo(d){
  if (!ps) return;
  var i = Math.max(0, Math.min(ps.s.steps.length - 1, ps.i + d));
  if (i !== ps.i){ ps.i = i; psShow() }
  ps.root.focus();
}
function psKey(e){
  if (!ps) return;
  if (e.target && e.target.id === 'ps-ytin') return;   /* 正在貼影片連結，按鍵不要拿去換頁 */
  var k = e.key;
  if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'Enter' || k === 'ArrowDown'){ e.preventDefault(); psGo(1) }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'ArrowUp' || k === 'Backspace'){ e.preventDefault(); psGo(-1) }
  else if (k === 'Escape'){ e.preventDefault(); psClose() }
}
function psClick(e){
  if (!ps || e.target.closest('#ps-nav') || e.target.closest('#ps-ytform') || ps.s.steps[ps.i] === 'board' || ps.s.steps[ps.i] === 'video') return;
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
