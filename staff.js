/* ══════════════════════════════════════════════════════════
   帳號與權限（老師設定分頁最上方）

   資料放在 otto2-2026：
   /staff/{LINE userId} = { name, role, tabs:[], active, addedAt, addedBy }
   /staffInvites/{token} = { role, name, createdAt, used, usedBy }

   做法是邀請制：你產生一組一次性連結給對方，對方用 LINE 打開、
   授權完成就自動綁定，你不需要知道任何人的 LINE ID。
   ══════════════════════════════════════════════════════════ */

/* ── 2026-08-09 這一版改了什麼 ──
   讀取全部搬到 Railway：
   ・員工名單＋未使用的邀請 → POST /staff/list（管理員限定）
   ・專屬連結的金鑰        → POST /staff/applink（管理員限定）

   為什麼一定要搬：名單裡存著 appKey，那是專屬連結的登入密碼。
   只要 otto2-2026 開放讀取，任何人撈走名單就能冒充任何一位員工。
   現在伺服器回名單前會把 appKey 拔掉，前端只看得到 hasKey。

   寫入（新增、編輯、移除、發邀請、作廢邀請）這一輪還是直連資料庫，
   等 .write 那輪一起搬。（2026-10-23 寫入也搬完了，STAFF_DB 已經沒人在用） */
var STAFF_DB  = "https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app";
var STAFF_URL = location.origin + location.pathname.replace(/[^\/]*$/, "");

/* 分頁清單，key 要跟 index.html 的 data-tab 一致 */
var STAFF_TABS = [
  { k:"today",       n:"今日排課" },
  { k:"sched",       n:"班表設定" },
  { k:"daily",       n:"每日填寫" },
  { k:"fbtrack",     n:"臉書追蹤" },
  { k:"member",      n:"會員" },
  { k:"preorder",    n:"商品預購" },
  { k:"onlinecourse", n:"線上課程" },
  { k:"gacha",       n:"扭蛋活動" },
  { k:"xmas",        n:"聖誕走格子" },
  { k:"cny",         n:"過年活動" },
  { k:"shop",        n:"選品館" },
  { k:"events",      n:"活動公告" },
  { k:"pets",        n:"寵物離家出走" },
  { k:"hallstats",   n:"講堂收聽紀錄" },
  { k:"games",       n:"新設計遊戲" },
  { k:"dinner",      n:"長桌晚餐" },
  { k:"fun",         n:"藝術家小活動（整組）" },
  { k:"monthly",     n:"月報總覽" },
  { k:"finance",     n:"報表" },
  { k:"consumables", n:"耗材記帳" },
  { k:"inventory",   n:"庫存盤點" },
  { k:"catalog",     n:"課程管理" },
  { k:"recipe",      n:"課程用料" },
  { k:"baoban",      n:"包班" },
  { k:"quote",       n:"報價" },
  { k:"salary",      n:"本月薪資" },
  { k:"settings",    n:"老師設定" }
];

/* 能按的動作，跟分頁分開管。
   看得到畫面不等於能動錢——核銷扣點數、作廢退庫存、賣方案是幾萬塊入帳。 */
var STAFF_ACTS = [
  { k:"checkout", n:"核銷",   d:"扣點數、扣材料、記當日營收" },
  { k:"void",     n:"作廢核銷", d:"回補點數與材料，改動已成立的帳" },
  { k:"sellPlan", n:"賣方案",  d:"發點數給客人，金額直接進業績" }
];

var STAFF_ROLES = {
  teacher: { n:"老師",   tabs:["today","monthly","recipe"], acts:[] },
  admin:   { n:"行政／業務",
             tabs:["today","sched","daily","member","monthly","consumables","inventory","recipe","baoban","fun","events","preorder","onlinecourse"],   /* 行政本來就一律看得到小活動，預設勾起來 */
             acts:["checkout","void","sellPlan"] },
  owner:   { n:"管理員", tabs:STAFF_TABS.map(function(t){ return t.k }),
             acts:STAFF_ACTS.map(function(a){ return a.k }) }
};

/* 2026-11-11 大熊：勾選清單看不懂（名字跟左邊對不上、小活動還拆成一堆小項）。
   改成跟左邊選單一模一樣：順序、名字（含整理選單改過的）都跟著左邊；小活動只有一格大標題，
   裡面的項目不再各自一格，除非它被獨立放到左邊（那它就是左邊的一格）。
   存檔時 tabs 會帶 '_v2'，代表之後完全照勾選（fun.js funPerm）。 */
function stFunKeys(){ return (window.FUN_ITEMS || []).map(function(x){ return x.tab }) }
function stOnLeft(k){ return Array.isArray(window.mnSolo) && mnSolo.indexOf(k) >= 0 }
function stTabList(){
  var fk = stFunKeys(), base = {}, out = [];
  STAFF_TABS.forEach(function(t){ base[t.k] = t.n });
  var order = [].slice.call(document.querySelectorAll('.tabs .tab[data-tab]')).map(function(t){ return t.dataset.tab });
  STAFF_TABS.forEach(function(t){ if (order.indexOf(t.k) < 0) order.push(t.k) });
  order.forEach(function(k){
    if (!base[k]) return;
    if (fk.indexOf(k) >= 0 && !stOnLeft(k)) return;                                   /* 收在小活動裡的小項：不列 */
    if (k === 'fun' && fk.length && fk.every(function(x){ return window.funSolo && funSolo(x) })) return;   /* 全部都搬到左邊了，入口沒東西 */
    var n = (window.mnName && document.querySelector('.tabs .tab[data-tab="' + k + '"]') && mnName(k)) || base[k];
    out.push({ k:k, n:n.replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, '').trim() || base[k] });
  });
  return out;
}
function stFunInside(){ return (window.FUN_ITEMS || []).filter(function(x){ return !(window.funSolo && funSolo(x.tab)) }).map(function(x){ return x.nm + (stOnLeft(x.tab) ? '的島上設定' : '') }) }
/* 這個人這一格算不算有：存過新版的照 tabs；舊帳號把舊規則換算過來 */
function stHas(s, k){
  var a = s.tabs || [], fk = stFunKeys();
  if (a.indexOf('_v2') >= 0 || (k !== 'fun' && fk.indexOf(k) < 0)) return a.indexOf(k) >= 0;
  if (s.role === 'admin' || s.role === 'owner' || a.indexOf('fun') >= 0) return true;
  return k === 'fun' ? fk.some(function(x){ return a.indexOf(x) >= 0 && !(window.funSolo && funSolo(x)) }) : a.indexOf(k) >= 0;
}

var stList = null, stInvites = null, stLoading = false, stErr = "";

function stEsc(s){ return String(s == null ? "" : s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c] }) }

/* ★重要★ 舊版失敗時是 stList = stList || []，也就是讀不到就當成空名單。
   而空名單會觸發「把我設為管理員」那顆按鈕——資料庫一鎖起來，
   任何登入的人打開這一頁都會看到那顆按鈕。
   現在分成三種狀態：讀到了、真的空（bootstrap）、讀失敗（stErr）。
   讀失敗就明講讀失敗，絕不假裝是空名單。 */
async function stLoad(force){
  if (stLoading) return;
  if (stList && !force) return;
  stLoading = true;
  stErr = "";
  try {
    var j = await staffApi("/staff/list");
    stList    = j.staff   || [];
    stInvites = j.invites || [];
  } catch(e){
    /* 名單整個是空的時候沒有人拿得到憑證，這裡本來就會失敗。
       先問伺服器是不是真的空，是的話才讓第一個人把自己設成管理員。 */
    var empty = false;
    try { empty = await authCheckBootstrap() } catch(e2){}
    if (empty){ stList = []; stInvites = [] }
    else { stList = null; stInvites = null; stErr = (e && e.message) || "讀不到員工名單" }
  }
  stLoading = false;
}

async function stRetry(){
  stErr = ""; stList = null; stInvites = null;
  var box = document.getElementById("staff-body");
  if (box) box.innerHTML = '<div class="empty">載入帳號中…</div>';
  await stLoad(1);
  renderStaff();
}

/* 目前登入者是不是管理員。沒有任何帳號時，先讓第一個人有辦法把自己設進去 */
function stIsOwner(){
  if (!ME || !ME.userId) return false;
  var me = (stList || []).filter(function(s){ return s.uid === ME.userId })[0];
  return !!(me && me.role === "owner" && me.active !== false);
}
function stNobodyYet(){ return !stList || !stList.length }

async function renderStaff(){
  var el = document.getElementById("staff-body");
  if (!el) return;
  if (!stList && !stErr){ el.innerHTML = '<div class="empty">載入帳號中…</div>'; await stLoad(); }

  var h = '<div class="card">';
  h += '<div class="card-title">🔑 帳號與權限</div>';

  if (stErr){
    h += '<div class="info-box" style="border-color:rgba(192,57,43,.3)">' +
         '<b>讀不到員工名單</b><div style="font-size:var(--fs-sm);margin-top:6px">' + stEsc(stErr) + '</div>' +
         '<div class="muted" style="font-size:var(--fs-xs);margin-top:8px;line-height:1.7">' +
         '常見原因：登入憑證過期、Railway 沒醒、或這個帳號不是管理員。<br>' +
         '這裡刻意不會退回「名單是空的」那個畫面——讀失敗跟真的沒人是兩回事，' +
         '混在一起會讓任何人都看到「把我設為管理員」。</div>' +
         '<div style="margin-top:10px;display:flex;gap:8px">' +
         '<button class="btn btn-outline btn-sm" onclick="stRetry()">重試</button>' +
         '<button class="btn btn-outline btn-sm" onclick="authClear()">重新登入</button>' +
         '</div></div></div>';
    el.innerHTML = h;
    return;
  }

  if (stNobodyYet()){
    h += '<div class="info-box">還沒有任何帳號。先把自己設成管理員，之後才能發邀請給其他人。' +
         '<div style="margin-top:10px"><button class="btn btn-gold btn-sm" onclick="stMakeMeOwner()">' +
         '把我設為管理員</button></div></div>';
  } else if (!stIsOwner()){
    h += '<div class="info-box">只有管理員能管理帳號。</div></div>';
    el.innerHTML = h;
    return;
  }

  if (!stNobodyYet()){
    h += '<table><thead><tr><th>姓名</th><th style="width:88px">身分</th>' +
         '<th>看得到的分頁</th><th style="width:150px">可執行動作</th><th style="width:60px">狀態</th>' +
         '<th style="width:150px"></th></tr></thead><tbody>';
    stList.forEach(function(s, i){
      var names = stTabList().filter(function(t){ return stHas(s, t.k) })
                             .map(function(t){ return t.n });
      h += '<tr>' +
        '<td>' + stEsc(s.name || "（未命名）") +
          (ME && s.uid === ME.userId ? '<span class="muted" style="font-size:var(--fs-xs)">（你）</span>' : '') + '</td>' +
        '<td><span class="badge ' + (s.role === "owner" ? "b-gold" : s.role === "admin" ? "b-blue" : "b-gray") + '">' +
          ((STAFF_ROLES[s.role] || {}).n || s.role || "—") + '</span></td>' +
        '<td style="font-size:var(--fs-sm);color:var(--text2)">' + (names.join("、") || "—") + '</td>' +
        '<td style="font-size:var(--fs-sm);color:var(--text2)">' +
          (STAFF_ACTS.filter(function(a){ return (s.acts||[]).indexOf(a.k) >= 0 })
                     .map(function(a){ return a.n }).join("、") || "—") + '</td>' +
        '<td>' + (s.active === false ? '<span class="badge b-red">停用</span>'
                                     : '<span class="badge b-green">啟用</span>') + '</td>' +
        '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn btn-outline btn-sm" onclick="stAppLink(' + i + ')">APP 連結</button>' +
          '<button class="btn btn-outline btn-sm" onclick="stEdit(' + i + ')">編輯</button>' +
          (ME && s.uid === ME.userId ? '' :
            '<button class="btn btn-del btn-sm" onclick="stRemove(' + i + ')">移除</button>') +
        '</div></td></tr>';
    });
    h += '</tbody></table>';

    /* 邀請 */
    h += '<div style="margin-top:20px;padding-top:18px;border-top:1px solid var(--border)">';
    h += '<div style="font-size:var(--fs-md);font-weight:600;color:var(--gold2);margin-bottom:12px">邀請新帳號</div>';
    h += '<div class="row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">';
    h += '<div class="fg" style="flex:1;min-width:150px"><label>姓名</label>' +
         '<input id="st-inv-name" placeholder="例：蓁蓁"></div>';
    h += '<div class="fg" style="flex:0 0 150px"><label>身分</label><select id="st-inv-role">' +
         '<option value="teacher">老師</option><option value="admin">行政</option>' +
         '<option value="owner">管理員</option></select></div>';
    h += '<button class="btn btn-gold" onclick="stMakeInvite()">產生邀請連結</button>';
    h += '</div>';
    h += '<div class="muted" style="font-size:var(--fs-sm);margin-top:8px">' +
         '連結傳給對方，對方用 LINE 打開、授權完成就綁定好了。一組連結只能用一次。</div>';
    h += '<div id="st-inv-out" style="margin-top:12px"></div>';

    if (stInvites && stInvites.length){
      h += '<div style="margin-top:14px"><div class="muted" style="font-size:var(--fs-sm);margin-bottom:6px">' +
           '還沒被使用的邀請 ' + stInvites.length + ' 組</div>';
      stInvites.forEach(function(iv, k){
        h += '<div style="display:flex;align-items:center;gap:10px;padding:7px 0;' +
             'border-bottom:1px solid var(--border);font-size:var(--fs-sm)">' +
             '<span>' + stEsc(iv.name || "—") + '</span>' +
             '<span class="badge b-gray">' + ((STAFF_ROLES[iv.role] || {}).n || iv.role) + '</span>' +
             '<button class="btn btn-outline btn-sm" style="margin-left:auto" ' +
               'onclick="stCopyInvite(\'' + iv.token + '\')">複製連結</button>' +
             '<button class="btn btn-del btn-sm" onclick="stKillInvite(' + k + ')">作廢</button>' +
             '</div>';
      });
      h += '</div>';
    }
    h += '</div>';
  }

  h += '</div>';
  el.innerHTML = h;
}

/* ── 第一個管理員 ── */
async function stMakeMeOwner(){
  if (!ME || !ME.userId){ alert("請先登入"); return }
  if (!confirm("把「" + (ME.displayName || "你") + "」設為管理員？\n\n管理員看得到全部分頁，也能管理其他人的權限。")) return;
  await stSave(ME.userId, {
    name: ME.displayName || "管理員", role: "owner",
    tabs: STAFF_ROLES.owner.tabs, acts: STAFF_ROLES.owner.acts, active: true,
    addedAt: new Date().toISOString(), addedBy: "self"
  });
  await stLoad(1); renderStaff();
  alert("已設定完成。重新整理後權限就會生效。");
}

/* ★改動★ 以前是 PUT——整包覆蓋。
   現在名單是從伺服器拿的，裡面沒有 appKey 這個欄位，
   PUT 下去會連帶把對方的專屬連結金鑰洗掉，害他下次開 APP 進不來。
   改成 PATCH，只更新有帶的欄位，沒帶的原封不動。 */
async function stSave(uid, obj){
  return await stApiOk("/staff/save", { uid: uid, data: obj });
}
/* 2026-10-23 寫入也搬到 Railway：/staff、/staffInvites 在資料庫規則鎖起來了，瀏覽器直接寫會被擋 */
async function stApiOk(path, body){
  try { return await staffApi(path, body) }
  catch (e) { alert("儲存失敗：" + e.message); throw e }
}

/* ── 編輯 ── */
function stEdit(i){
  var s = stList[i]; if (!s) return;
  var tabs = s.tabs || [];
  var h = '<h3 style="margin:0 0 4px">' + stEsc(s.name || "（未命名）") + '</h3>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-bottom:16px;word-break:break-all">' + s.uid + '</div>';
  h += '<div class="fg" style="margin-bottom:14px"><label>姓名</label>' +
       '<input id="st-e-name" value="' + stEsc(s.name || "") + '"></div>';
  h += '<div class="fg" style="margin-bottom:14px"><label>身分（換身分會套用預設分頁）</label>' +
       '<select id="st-e-role" onchange="stRoleChanged()">';
  Object.keys(STAFF_ROLES).forEach(function(k){
    h += '<option value="' + k + '"' + (s.role === k ? " selected" : "") + '>' + STAFF_ROLES[k].n + '</option>';
  });
  h += '</select></div>';
  h += '<div class="fg"><label>看得到的分頁</label><div id="st-e-tabs" style="display:grid;' +
       'grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;margin-top:6px">';
  stTabList().forEach(function(t){
    h += '<label style="display:flex;align-items:center;gap:8px;font-size:var(--fs-md);cursor:pointer">' +
         '<input type="checkbox" value="' + t.k + '"' + (stHas(s, t.k) ? " checked" : "") +
         ' style="width:16px;height:16px;min-width:16px;flex:0 0 16px;margin:0">' +
         '<span style="white-space:nowrap">' + stEsc(t.n) + '</span></label>';
  });
  h += '</div>';
  var inside = stFunInside();
  h += '<div class="muted" style="font-size:var(--fs-xs);line-height:1.7;margin-top:10px">這裡的名字和順序跟左邊選單一樣。' +
       (inside.length ? '<br>「藝術家小活動」打勾＝裡面全部看得到：' + stEsc(inside.join('、')) + '。' : '') + '</div>';
  h += '</div>';
  h += '<div class="fg" style="margin-top:16px"><label>可執行的動作</label>' +
       '<div id="st-e-acts" style="margin-top:6px">';
  STAFF_ACTS.forEach(function(a){
    h += '<label style="display:flex;align-items:flex-start;gap:9px;font-size:var(--fs-md);' +
         'cursor:pointer;padding:7px 0">' +
         '<input type="checkbox" value="' + a.k + '"' +
         ((s.acts || []).indexOf(a.k) >= 0 ? " checked" : "") +
         ' style="width:16px;height:16px;min-width:16px;flex:0 0 16px;margin:3px 0 0">' +
         '<span style="flex:1;min-width:0">' + a.n +
         '<span class="muted" style="display:block;font-size:var(--fs-xs);line-height:1.5;margin-top:2px">' +
         a.d + '</span></span>' +
         '</label>';
  });
  h += '</div></div>';
  h += '<label style="display:flex;align-items:center;gap:8px;font-size:var(--fs-md);margin-top:16px;cursor:pointer">' +
       '<input type="checkbox" id="st-e-active"' + (s.active !== false ? " checked" : "") +
       ' style="width:16px;height:16px;min-width:16px;flex:0 0 16px;margin:0">' +
       '<span style="white-space:nowrap">啟用這個帳號</span></label>';
  /* 2026-12-22 國圖的新預約／取消改傳給國圖店長（伺服器 pushGuotu 讀 gtNotify） */
  h += '<label style="display:flex;align-items:flex-start;gap:8px;font-size:var(--fs-md);margin-top:14px;cursor:pointer">' +
       '<input type="checkbox" id="st-e-gtnotify"' + (s.gtNotify === true ? " checked" : "") +
       ' style="width:16px;height:16px;min-width:16px;flex:0 0 16px;margin:3px 0 0">' +
       '<span style="flex:1;min-width:0">收國圖預約通知' +
       '<span class="muted" style="display:block;font-size:var(--fs-xs);line-height:1.5;margin-top:2px">' +
       '國圖有新預約或客人取消時，用官方帳號傳 LINE 給這個人。要先加官方帳號好友。沒有人勾就傳給老闆。</span></span></label>';
  h += '<div class="row" style="margin-top:20px;display:flex;gap:8px">' +
       '<button class="btn btn-outline" onclick="mbClose()">取消</button>' +
       '<button class="btn btn-gold" style="margin-left:auto" onclick="stSaveEdit(' + i + ')">儲存</button></div>';
  mbModal(h);
}

/* ══ 加到主畫面用的專屬連結 ═════════════════════════════
   iPhone 把「主畫面 APP」和 Safari 當成兩個分開的容器。
   LINE 登入是整頁跳去 access.line.me，一離開本站就會被丟到
   Safari，授權完人也留在 Safari，主畫面 APP 收不到登入結果
   → 每次開都要重登。

   這條連結全程不離開本站，在哪個容器開就存在哪個容器，
   所以加到主畫面之後就不用再登入了。
   ══════════════════════════════════════════════════════ */
/* ★改動★ 金鑰以前是在瀏覽器產生、直接寫進資料庫，
   而且整份名單連同金鑰都在前端手上。
   現在改成跟伺服器要：產生、儲存、回傳都在 Railway，
   一次只拿得到這一個人的，其他人的金鑰前端看不到。 */
async function stAppLink(i, regen){
  var s = stList[i]; if (!s) return;
  var key;
  try {
    var j = await staffApi("/staff/applink", { uid: s.uid, regen: !!regen });
    key = j.key;
  } catch(e){
    alert("產生失敗：" + ((e && e.message) || "請檢查網路連線"));
    return;
  }
  if (!key){ alert("伺服器沒有回傳金鑰，請再試一次"); return }
  s.hasKey = true;
  var link = STAFF_URL + "?k=" + s.uid + "." + key;
  var h = '<h3 style="margin:0 0 4px">' + stEsc(s.name || "（未命名）") + ' 的 APP 連結</h3>';
  h += '<div class="muted" style="font-size:var(--fs-sm);margin-bottom:14px">' +
       '這條連結等於這個人的帳號，開了就是已登入狀態。</div>';
  h += '<div style="background:#fff;border:1px solid var(--border);border-radius:7px;' +
       'padding:10px 12px;font-size:var(--fs-sm);word-break:break-all;margin-bottom:12px">' + link + '</div>';
  h += '<div class="info-box" style="margin:0 0 16px;font-size:var(--fs-sm);line-height:1.75">' +
       '<b>傳給對方時要交代：</b><br>' +
       '① 在 LINE 裡<b>長按連結、選複製</b>，貼到 Safari 開。<br>' +
       '　 直接點會用 LINE 內建瀏覽器，加不了主畫面。<br>' +
       '② 開起來會直接進系統，不用登入。<br>' +
       '③ 按下面分享鍵 → 加入主畫面。以後點那個圖示就好。<br>' +
       '④ 這條是他專屬的，不要轉給別人。</div>';
  h += '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap">' +
       '<button class="btn btn-outline" onclick="mbClose()">關閉</button>' +
       '<button class="btn btn-outline" onclick="stAppLink(' + i + ',1)">重新產生</button>' +
       '<button class="btn btn-gold" style="margin-left:auto" ' +
       'onclick="stCopy(\'' + link + '\')">複製連結</button></div>';
  h += '<div class="muted" style="font-size:var(--fs-xs);margin-top:12px;line-height:1.7">' +
       '重新產生會讓舊連結失效，但對方手機上<b>已經存好的登入狀態不受影響</b>。<br>' +
       '要真的擋住一個人，請在「編輯」裡取消勾選「啟用這個帳號」。</div>';
  mbModal(h);
}

/* 換身分時，分頁勾選跟著跳到該身分的預設值 */
function stRoleChanged(){
  var r = document.getElementById("st-e-role").value;
  var def = (STAFF_ROLES[r] || {}).tabs || [];
  document.querySelectorAll("#st-e-tabs input").forEach(function(c){
    c.checked = def.indexOf(c.value) >= 0;
  });
  var da = (STAFF_ROLES[r] || {}).acts || [];
  document.querySelectorAll("#st-e-acts input").forEach(function(c){
    c.checked = da.indexOf(c.value) >= 0;
  });
}

async function stSaveEdit(i){
  var s = stList[i]; if (!s) return;
  var tabs = [], acts = [];
  document.querySelectorAll("#st-e-tabs input:checked").forEach(function(c){ tabs.push(c.value) });
  document.querySelectorAll("#st-e-acts input:checked").forEach(function(c){ acts.push(c.value) });
  tabs.push("_v2");   /* 之後這個帳號完全照這次的勾選（fun.js funPerm） */
  var obj = Object.assign({}, s, {
    name: document.getElementById("st-e-name").value.trim() || s.name || "",
    role: document.getElementById("st-e-role").value,
    tabs: tabs,
    acts: acts,
    active: document.getElementById("st-e-active").checked,
    gtNotify: document.getElementById("st-e-gtnotify").checked
  });
  delete obj.uid;
  delete obj.hasKey;   /* 這是伺服器加的顯示欄位，不要寫回資料庫 */
  /* 不讓自己把自己鎖在外面。
     注意：obj 是從 s 複製的，而 s 已經沒有 appKey 了（伺服器拔掉的），
     所以這裡用 PATCH 而不是 PUT，才不會把對方的 appKey 洗掉。 */
  if (ME && s.uid === ME.userId && (obj.role !== "owner" || !obj.active)){
    if (!confirm("你正在調降自己的權限。\n儲存後可能就進不了這一頁了，確定嗎？")) return;
  }
  var saved = await stSave(s.uid, obj);
  mbClose(); await stLoad(1); renderStaff();
  if (obj.gtNotify && obj.active && saved && saved.gtReach === false)
    alert("已經存好，但 LINE 目前傳不到「" + obj.name + "」。\n請對方先加官方帳號好友（有封鎖要解除），再回來按一次儲存確認。\n在那之前，國圖通知會先傳給老闆。");
}

async function stRemove(i){
  var s = stList[i]; if (!s) return;
  if (!confirm("移除「" + (s.name || s.uid) + "」的帳號？\n\n對方下次開後台就會被擋在登入畫面外。\n之後要再給權限，重發一次邀請即可。")) return;
  await stApiOk("/staff/remove", { uid: s.uid });
  await stLoad(1); renderStaff();
}

/* ── 邀請 ── */
/* openExternalBrowser=1 是 LINE 專用參數：
   從 LINE 對話點連結時，強制用手機的預設瀏覽器開，不要用 LINE 內建瀏覽器。
   LINE 內建瀏覽器跑不了 LINE Login，會直接報「無法正常執行」。 */
function stInviteLink(token){
  return STAFF_URL + "?invite=" + token + "&openExternalBrowser=1";
}
function stToken(){
  return "iv" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
async function stMakeInvite(){
  var name = document.getElementById("st-inv-name").value.trim();
  var role = document.getElementById("st-inv-role").value;
  if (!name){ alert("請先填姓名，之後名單才看得懂是誰"); return }
  var token = stToken();
  await stApiOk("/staff/invite", { invite: token, data: { name: name, role: role,
      tabs: (STAFF_ROLES[role] || {}).tabs || [], acts: (STAFF_ROLES[role] || {}).acts || [],
      createdBy: (ME && ME.displayName) || "" } });
  var link = stInviteLink(token);
  document.getElementById("st-inv-out").innerHTML =
    '<div class="info-box" style="margin:0"><div style="font-size:var(--fs-sm);margin-bottom:8px">' +
    '給 ' + stEsc(name) + ' 的連結（只能用一次）</div>' +
    '<div style="background:#fff;border:1px solid var(--border);border-radius:7px;padding:9px 11px;' +
    'font-size:var(--fs-sm);word-break:break-all;margin-bottom:9px">' + link + '</div>' +
    '<button class="btn btn-gold btn-sm" onclick="stCopy(\'' + link + '\')">複製連結</button></div>';
  document.getElementById("st-inv-name").value = "";
  /* 重畫一次，讓新產生的這組出現在「還沒被使用」清單，
     舊清單也不會被這段 HTML 蓋掉 */
  await stLoad(1);
  var keep = document.getElementById("st-inv-out").innerHTML;
  renderStaff().then(function(){
    var box = document.getElementById("st-inv-out");
    if (box) box.innerHTML = keep;
  });
}
function stCopy(txt){
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ alert("已複製，貼給對方即可") },
      function(){ prompt("手動複製：", txt) });
  } else prompt("手動複製：", txt);
}
function stCopyInvite(token){ stCopy(stInviteLink(token)) }
async function stKillInvite(k){
  var iv = stInvites[k]; if (!iv) return;
  if (!confirm("作廢給「" + (iv.name || "—") + "」的邀請連結？")) return;
  await stApiOk("/staff/invite", { invite: iv.token, remove: true });
  await stLoad(1); renderStaff();
}


/* ── 保險：自己盯著這一頁 ─────────────────────────────
   不依賴 app.js 的分頁切換，也不依賴點擊事件——
   直接每半秒看一次「老師設定是不是打開著、卡片是不是空的」，
   是的話就畫。畫完就停手，不會一直重畫。 */
(function(){
  var drawnFor = null;
  function tick(){
    var p = document.getElementById("tab-settings");
    var box = document.getElementById("staff-body");
    if (!p || !box) return;
    var on = p.classList.contains("active");
    if (!on){ drawnFor = null; return }
    if (drawnFor === "on" && box.innerHTML.trim()) return;
    drawnFor = "on";
    try { renderStaff() } catch(e){ console.log("renderStaff 失敗", e) }
  }
  setInterval(tick, 500);
  setTimeout(tick, 200);
})();
