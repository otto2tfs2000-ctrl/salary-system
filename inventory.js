// ── 週期 key 工具：用「該週週一」的 YYYY-MM-DD 當代表 ──────
function invMonday(d) {
  var dt = new Date(d);
  var day = dt.getDay(); // 0=Sun..6=Sat
  var diff = (day === 0 ? -6 : 1) - day; // 移到週一
  dt.setDate(dt.getDate() + diff);
  dt.setHours(0,0,0,0);
  return dt;
}
function invFmtDate(d) {
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function invWeekKey(d) { return invFmtDate(invMonday(d)); }
function invFmtDateTime(ts) {
  var d = new Date(ts);
  return (d.getMonth()+1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}
function invWeekLabel(weekKey) {
  var mon = new Date(weekKey + 'T00:00:00');
  var sun = new Date(mon); sun.setDate(mon.getDate()+6);
  var fmt = function(d){ return (d.getMonth()+1)+'/'+d.getDate(); };
  return fmt(mon) + ' ～ ' + fmt(sun);
}

let invCurWeek = invWeekKey(new Date());
/* 分類收合狀態。以前預設全部展開，要一個個手動點三角形收起來很麻煩，
   改成預設全部收合，需要看哪一類再點開。鍵值要跟 renderInvWeekTable
   裡 INV_GROUPS 的 key 對上。 */
var invGroupClosed = { canvas:true, board:true, parts:true, paint:true, gel:true, other:true, supply:true };
function toggleInvGroup(key) {
  invGroupClosed[key] = !invGroupClosed[key];
  renderInvWeekTable();
}

// 進貨登記、庫存統計這兩張卡片預設收合，點標題前的三角形展開/收合
function toggleInvCard(bodyId, arrowId) {
  var body = document.getElementById(bodyId);
  var arrow = document.getElementById(arrowId);
  if (!body) return;
  var open = body.style.display === 'none';
  body.style.display = open ? 'block' : 'none';
  if (arrow) arrow.textContent = open ? '▼' : '▶';
}
function toggleInvRestockCard() { toggleInvCard('inv-restock-body', 'inv-restock-arrow'); }
function toggleInvStatsCard() { toggleInvCard('inv-stats-body', 'inv-stats-arrow'); }

function invShiftWeek(dir) {
  var d = new Date(invCurWeek + 'T00:00:00');
  d.setDate(d.getDate() + dir*7);
  invCurWeek = invWeekKey(d);
  renderInventory();
}
function invGoToday() {
  invCurWeek = invWeekKey(new Date());
  renderInventory();
}

// ── 資料存取 ────────────────────────────────────────────
/* 兩間店的庫存完全分開（2026-12-23 大熊：只有會員點數共用）。
   庫存頁看的是 curStore.inventory；核銷、作廢、備料預警一律用 invWith(店別, …) 指定，
   不能跟著「庫存頁剛好停在哪間店」走，不然旗艦核銷會扣到國圖。 */
var _invForce = '';
function invStoreKey() { return _invForce || curStore.inventory; }
function invWith(store, fn) { var o = _invForce; _invForce = store; try { return fn(); } finally { _invForce = o; } }

function getInvStore() {
  if (!S.inventory) S.inventory = {};
  var store = invStoreKey();
  if (!S.inventory[store]) S.inventory[store] = { items: [], weeks: {} };
  if (!S.inventory[store].items) S.inventory[store].items = [];
  if (!S.inventory[store].weeks) S.inventory[store].weeks = {};
  if (!S.inventory[store].restocks) S.inventory[store].restocks = {}; // 進貨登記，獨立於 weeks，不影響既有盤點資料
  if (!S.inventory[store].autoUsed) S.inventory[store].autoUsed = {}; // 核銷自動耗用，同樣獨立於 weeks
  return S.inventory[store];
}

function getInvItems() {
  return getInvStore().items;
}
/* 要盤點、要警示、要訂貨的品項：排除「只算成本」的（膠、水晶、金箔、隱性耗材…這類只拿來算課程成本，
   不盤點也不扣庫存）。課程用料選單、成本計算仍然用 getInvItems()，看得到全部 */
function getStockItems() {
  return getInvStore().items.filter(function(m){ return !m.noStock; });
}

/* 盤法分四種（2026-10-22）：
   main＝主要材料，每週逐件盤（就是 noStock 沒勾的，原本那套全部照舊）
   pack＝固定要補的耗材，按「包／串」盤，例：紙杯一串 50 個、剩 2 串
   bulk＝散裝數不了的（水晶碎石），只點「充足／剩一點／快沒了」；膠、金箔數得出整包／整組，算 pack
   cost＝純算成本、不盤（例：每人次耗材費）
   pack/bulk/cost 一律 noStock=true：核銷不扣、不進週盤點表／建議訂購量，課程成本照算。
   舊資料沒有 tier 欄位，就用類別猜預設值，不用另外搬資料。 */
var INV_TIER_LABELS = { main:'主要材料（每週逐件盤）', pack:'耗材（按包／串盤）', bulk:'散裝（只看夠不夠）', cost:'只算成本（不盤）' };
function invTierOf(it) {
  if (!it.noStock) return 'main';
  if (it.tier && INV_TIER_LABELS[it.tier]) return it.tier;
  if (it.cat === '水晶') return 'bulk';
  if (/每人次/.test(it.name || '')) return 'cost';
  if (['膠體','金箔','紙杯','紙盤','熱熔膠','隱性耗材'].indexOf(it.cat) >= 0) return 'pack';
  return 'cost';
}
function invDefaultTierForCat(cat) {
  if (cat === '水晶') return 'bulk';
  if (['膠體','金箔','紙杯','紙盤','熱熔膠','隱性耗材'].indexOf(cat) >= 0) return 'pack';
  return 'main';
}
// 一包／一組：沒自己填過就照類別給預設，膠、金箔習慣講「組」、熱熔膠直接數「條」
function invPackUnit(it) {
  return it.packUnit || (it.cat === '膠體' || it.cat === '金箔' ? '組' : it.cat === '熱熔膠' ? '條' : '包');
}
// 盤點單位跟品項單位一樣（例：熱熔膠就數幾條）就不用設一包幾個
function invPackIsUnit(it) {
  var pu = invPackUnit(it);
  return pu === '條' || pu === it.unit;
}
// 耗材／散裝的盤點只留「最新一次」，存在 st.supplyCheck[itemId] = {packs, status, savedAt, by}
function getInvSupplyCheck(itemId) {
  var st = getInvStore();
  return (st.supplyCheck && st.supplyCheck[itemId]) || null;
}
// 回傳 'out'（該補了）/'low'（注意）/'ok'/null（還沒盤過）
function invSupplyLevel(it) {
  var rec = getInvSupplyCheck(it.id);
  if (!rec) return null;
  if (invTierOf(it) === 'bulk') return rec.status || null;
  if (typeof rec.packs !== 'number') return null;
  var safe = typeof it.packSafe === 'number' ? it.packSafe : 1;
  if (rec.packs <= safe) return 'out';
  if (rec.packs <= safe + 1) return 'low';
  return 'ok';
}
function saveInvSupply(itemId, field, value) {
  var st = getInvStore();
  if (!st.supplyCheck) st.supplyCheck = {};
  var prev = st.supplyCheck[itemId] || {};
  var rec = { packs: prev.packs, status: prev.status };
  if (field === 'packs') rec.packs = value === '' ? null : (parseFloat(value) || 0);
  else rec.status = value;
  if (rec.packs == null) delete rec.packs;
  if (!rec.status) delete rec.status;
  if (rec.packs == null && !rec.status) {
    tombstonePath('inventory.' + curStore.inventory + '.supplyCheck.' + itemId);
    delete st.supplyCheck[itemId];
  } else {
    rec.savedAt = Date.now();
    rec.by = (typeof ME !== 'undefined' && ME && ME.displayName) || '';
    st.supplyCheck[itemId] = rec;
  }
  save();
  renderInvWeekTable();
  var hint = document.getElementById('inv-save-hint');
  if (hint) { hint.textContent = '✓ 已自動儲存'; hint.style.color = 'var(--green)'; setTimeout(function(){ hint.textContent = ''; }, 2000); }
}
function invLevelBadge(level) {
  if (level === 'out') return '<span class="badge" style="background:rgba(224,85,85,0.15);color:var(--red);border:1px solid rgba(224,85,85,0.3)">該補了</span>';
  if (level === 'low') return '<span class="badge" style="background:rgba(224,158,77,0.15);color:#e09e4d;border:1px solid rgba(224,158,77,0.35)">剩一點</span>';
  if (level === 'ok') return '<span class="badge b-green">✓ 充足</span>';
  return '<span class="muted">尚未盤點</span>';
}
// 週盤點表下方的「耗材・散裝」區
function renderInvSupplySection() {
  var items = sortInvItems(getInvItems().filter(function(it){ var t = invTierOf(it); return t === 'pack' || t === 'bulk'; }));
  if (!items.length) return '';
  var need = items.filter(function(it){ return invSupplyLevel(it) === 'out'; }).length;
  var isOpen = !invGroupClosed.supply;
  var html = '<div style="margin:22px 0 12px">';
  html += '<div onclick="toggleInvGroup(\'supply\')" style="cursor:pointer;padding:10px 14px;background:rgba(120,140,110,0.08);border:1px dashed rgba(120,140,110,0.4);border-radius:8px;display:flex;align-items:center;gap:10px;user-select:none">';
  html += '<span style="font-size:14.5px;color:var(--gold2)">'+(isOpen?'▼':'▶')+'</span>';
  html += '<span style="font-size:16px;font-weight:600;color:var(--gold)">🧺 耗材・散裝</span>';
  html += '<span style="font-size:13.5px;color:var(--text3);margin-left:4px">('+items.length+' 項・不用每週盤，快沒了再看)</span>';
  if (need) html += '<span style="font-size:13.5px;color:var(--red);font-weight:600">⚠ '+need+' 項該補了</span>';
  html += '</div>';
  if (isOpen) {
    html += '<table style="table-layout:fixed;width:100%;margin-top:4px"><thead><tr>';
    html += '<th style="width:22%">品項</th><th style="width:150px">怎麼盤</th><th>現在剩多少</th><th style="width:100px">狀態</th><th style="width:120px">上次盤</th>';
    html += '</tr></thead><tbody>';
    items.forEach(function(it) {
      var rec = getInvSupplyCheck(it.id) || {};
      var tier = invTierOf(it);
      var how, input;
      if (tier === 'pack') {
        var pu = invPackUnit(it);
        how = invPackIsUnit(it) ? '直接數幾'+pu : it.packSize ? '1'+pu+'＝'+it.packSize+(it.unit||'個') : '<span style="color:#e09e4d">還沒設一'+pu+'幾'+(it.unit||'個')+'</span>';
        how += '<div class="muted" style="font-size:11px">剩 '+(typeof it.packSafe === 'number' ? it.packSafe : 1)+' '+pu+'以下提醒</div>';
        input = '<input class="in-num" type="number" min="0" step="0.5" style="width:80px" value="'+(typeof rec.packs === 'number' ? rec.packs : '')+'" onwheel="this.blur()" onchange="saveInvSupply('+it.id+',\'packs\',this.value)"> '+pu;
      } else {
        how = '散裝，看夠不夠';
        input = '<div style="display:flex;gap:6px;flex-wrap:wrap">';
        [['ok','充足'],['low','剩一點'],['out','快沒了']].forEach(function(o){
          var on = rec.status === o[0];
          input += '<button class="btn btn-sm '+(on?'btn-gold':'btn-outline')+'" onclick="saveInvSupply('+it.id+',\'status\',\''+(on?'':o[0])+'\')">'+o[1]+'</button>';
        });
        input += '</div>';
      }
      html += '<tr><td>'+it.name+'<div class="muted" style="font-size:11px">'+(INV_CAT_ICONS[it.cat]||'📌')+' '+it.cat+'</div></td>';
      html += '<td style="font-size:13px">'+how+'</td><td>'+input+'</td>';
      html += '<td>'+invLevelBadge(invSupplyLevel(it))+'</td>';
      html += '<td class="muted" style="font-size:12px">'+(rec.savedAt ? invFmtDateTime(rec.savedAt)+(rec.by?'・'+rec.by:'') : '—')+'</td></tr>';
    });
    html += '</tbody></table>';
  }
  html += '</div>';
  return html;
}

// 不依賴目前選的店，直接指定店別取資料（給跨店操作用）
function getInvStoreByName(store) {
  if (!S.inventory) S.inventory = {};
  if (!S.inventory[store]) S.inventory[store] = { items: [], weeks: {} };
  if (!S.inventory[store].items) S.inventory[store].items = [];
  if (!S.inventory[store].weeks) S.inventory[store].weeks = {};
  if (!S.inventory[store].restocks) S.inventory[store].restocks = {};
  return S.inventory[store];
}

// 一次性把「旗艦店」的品項清單複製一份到「國圖店」，方便國圖店開始第一次盤點。
// 只複製類別／名稱／單位／圖片／排序，不複製任何盤點紀錄；
// 安全庫存重設為 0，由國圖店依自己現場狀況填寫，不直接套用旗艦店的數字。
// 國圖店已有同名品項的會自動跳過，重複點擊不會造成重複新增。
function invCopyItem(it, id, order) {
  var o = { id: id, cat: it.cat, name: it.name, unit: it.unit || '個', safeStock: 0, order: order, image: it.image || '' };
  /* 「只算成本」的（膠、水晶…）要一起帶過去，不然國圖會變成每週要盤 */
  ['noStock', 'tier', 'packUnit', 'packSize', 'packSafe', 'cost'].forEach(function(k){ if (it[k] != null) o[k] = it[k] });
  return o;
}
function copyFlagshipItemsToGuotu() {
  var src = getInvStoreByName('flagship');
  if (src.items.length === 0) {
    alert('旗艦店目前沒有品項可複製。');
    return;
  }
  var dest = getInvStoreByName('guotu');
  var existNames = dest.items.map(function(it){ return invNameKey(it.name); });

  if (!confirm('確定要把「旗艦店」目前的 ' + src.items.length + ' 個品項清單，複製一份到「國圖店」嗎？\n只會複製類別／名稱／單位／圖片，不會複製盤點紀錄；安全庫存量會重設為 0，請依國圖店現場狀況自行填寫。\n（國圖店已有同名品項的會自動跳過，不會重複新增）')) return;

  var added = 0;
  src.items.forEach(function(it, idx) {
    if (existNames.indexOf(invNameKey(it.name)) !== -1) return;
    dest.items.push(invCopyItem(it, Date.now() + idx, typeof it.order === 'number' ? it.order : idx));
    added++;
  });

  save();
  if (curStore.inventory === 'guotu') {
    renderInvItemList();
    renderInventory();
  }
  alert(added > 0
    ? '已複製 ' + added + ' 個品項到國圖店。記得切換到國圖店，把每個品項的安全庫存填好，就可以開始第一次盤點了。'
    : '國圖店已經有相同名稱的品項了，沒有新增任何項目。');
}

// 取得某品項在某週的紀錄；若無則回傳 null
function getInvWeekRecord(itemId, weekKey) {
  var st = getInvStore();
  if (!st.weeks[weekKey]) return null;
  return st.weeks[weekKey][itemId] || null;
}

// 取得某品項「最近一筆有實際盤點值」的週（在指定週之前，含指定週）
function getInvLatestStockBefore(itemId, weekKey) {
  var st = getInvStore();
  var keys = Object.keys(st.weeks).filter(function(k){ return k <= weekKey; }).sort();
  for (var i = keys.length - 1; i >= 0; i--) {
    var rec = st.weeks[keys[i]][itemId];
    if (rec && typeof rec.stock === 'number') return { week: keys[i], stock: rec.stock };
  }
  return null;
}

// ── 進貨登記 ────────────────────────────────────────────
// 跟「週盤點」完全分開存放，存在 st.restocks，格式：{ "2026-06-25": [{itemId, qty, note, savedAt}, ...], ... }
// 任何一天到貨都能即時記錄，不用等到下週一盤點才回補，computeCurrentStock 會在算庫存時把它加回去。
function getInvRestockDateKey(d) {
  var dt = (d instanceof Date) ? d : new Date(d + 'T00:00:00');
  return invFmtDate(dt);
}

function addInvRestock(itemId, qty, dateStr, note) {
  if (!qty || qty <= 0) return false;
  var st = getInvStore();
  var dateKey = dateStr || invFmtDate(new Date());
  if (!st.restocks[dateKey]) st.restocks[dateKey] = [];
  st.restocks[dateKey].push({
    itemId: itemId,
    qty: parseFloat(qty),
    note: note || '',
    savedAt: Date.now()
  });
  save();
  return true;
}

var invRestockShown = {};   /* 進貨明細畫出來的是哪幾筆，見 app.js rowNow */
function deleteInvRestock(dateKey, idx) {
  var st = getInvStore();
  if (!st.restocks[dateKey]) return;
  idx = rowNow(st.restocks[dateKey], invRestockShown[dateKey], idx);
  if (idx < 0) { alert(ROW_GONE); return; }
  var removed = st.restocks[dateKey][idx];
  if (removed) tombstoneMark('inventory.' + curStore.inventory + '.restocks.' + dateKey, removed);
  st.restocks[dateKey].splice(idx, 1);
  // 故意不把清空的 dateKey 從 st.restocks 刪掉（維持空陣列）——如果整個 key 消失，
  // 下次存檔前補雲端缺的東西時，這個 key 本身會被判斷成「本機沒有的新東西」，
  // 把雲端那份還沒同步到這次刪除的整包舊資料原封不動補回來，等於白刪。
  // 只刪陣列裡的元素、留著空陣列，上面那行的墓碑才擋得住。
  save();
}

// 取得某品項在「某個時間點之後」登記的進貨總量（給「盤點完後又有新到貨」這種情境用）
// toDateKeyExclusive 選填：只算到某個日期之前（不含），沒填就算到現在為止全部
function getInvRestockQtyAfterTimestamp(itemId, sinceTimestamp, toDateKeyExclusive) {
  var st = getInvStore();
  var total = 0;
  Object.keys(st.restocks).forEach(function(dateKey) {
    if (toDateKeyExclusive && dateKey >= toDateKeyExclusive) return;
    st.restocks[dateKey].forEach(function(r) {
      if (String(r.itemId) === String(itemId) && (r.savedAt || 0) > (sinceTimestamp || 0)) total += r.qty;
    });
  });
  return total;
}

// 取得某品項在「某週一」到「下一個週一前一天」這段區間內，總共進貨多少
// rangeStartMonday：含；exclusiveEndMonday：不含（即下一週的週一）
function getInvRestockQtyInRange(itemId, rangeStartMonday, exclusiveEndMonday) {
  var st = getInvStore();
  var total = 0;
  Object.keys(st.restocks).forEach(function(dateKey) {
    if (dateKey < rangeStartMonday || dateKey >= exclusiveEndMonday) return;
    st.restocks[dateKey].forEach(function(r) {
      if (String(r.itemId) === String(itemId)) total += r.qty;
    });
  });
  return total;
}

// 列出某段日期區間內的所有進貨明細（給 UI 顯示用，依日期新到舊排序）
function listInvRestocks(fromDateKey, toDateKey) {
  var st = getInvStore();
  var out = [];
  Object.keys(st.restocks).forEach(function(dateKey) {
    if (fromDateKey && dateKey < fromDateKey) return;
    if (toDateKey && dateKey > toDateKey) return;
    st.restocks[dateKey].forEach(function(r, idx) {
      out.push({ dateKey: dateKey, idx: idx, itemId: r.itemId, qty: r.qty, note: r.note, savedAt: r.savedAt, src: r });
    });
  });
  out.sort(function(a,b){ return a.dateKey < b.dateKey ? 1 : (a.dateKey > b.dateKey ? -1 : b.savedAt - a.savedAt); });
  return out;
}

// ── 核銷自動耗用 ────────────────────────────────────────
// 跟「週盤點」「進貨登記」一樣分開存放，存在 st.autoUsed，
// 格式：{ "2026-08-04": [{itemId, qty, bookingId, course, savedAt}, ...], ... }
// 核銷一筆課程 → 依「課程用料」把材料記進來；修正核銷 → 依 bookingId 整筆撤掉。
// computeStockBreakdown 會在算庫存時扣掉，所以庫存數字當天就會反映，不用等週一盤點。
function getInvAutoUsedQtyAfterTimestamp(itemId, sinceTimestamp, toDateKeyExclusive) {
  var st = getInvStore();
  var total = 0;
  Object.keys(st.autoUsed).forEach(function(dateKey) {
    if (toDateKeyExclusive && dateKey >= toDateKeyExclusive) return;
    st.autoUsed[dateKey].forEach(function(r) {
      if (invUsedId(r) === String(itemId) && (r.savedAt || 0) > (sinceTimestamp || 0)) total += r.qty;
    });
  });
  return total;
}
function getInvAutoUsedQtyInRange(itemId, rangeStartMonday, exclusiveEndMonday) {
  var st = getInvStore();
  var total = 0;
  Object.keys(st.autoUsed).forEach(function(dateKey) {
    if (dateKey < rangeStartMonday || dateKey >= exclusiveEndMonday) return;
    st.autoUsed[dateKey].forEach(function(r) {
      if (invUsedId(r) === String(itemId)) total += r.qty;
    });
  });
  return total;
}
function listInvAutoUsed(fromDateKey, toDateKey) {
  var st = getInvStore();
  var out = [];
  Object.keys(st.autoUsed).forEach(function(dateKey) {
    if (fromDateKey && dateKey < fromDateKey) return;
    if (toDateKey && dateKey > toDateKey) return;
    st.autoUsed[dateKey].forEach(function(r, idx) {
      out.push({ dateKey: dateKey, idx: idx, itemId: invUsedId(r), qty: r.qty,
                 bookingId: r.bookingId, course: r.course, savedAt: r.savedAt });
    });
  });
  out.sort(function(a,b){ return a.dateKey < b.dateKey ? 1 : (a.dateKey > b.dateKey ? -1 : b.savedAt - a.savedAt); });
  return out;
}
// 把某筆預約的自動耗用整筆撤掉（修正核銷、取消核銷時用）
function releaseInvAutoUse(bookingId, inStore) {
  if (!bookingId) return 0;
  var store = inStore || 'flagship', st = invWith(store, getInvStore), removed = 0;
  Object.keys(st.autoUsed).forEach(function(dateKey) {
    var keep = st.autoUsed[dateKey].filter(function(r){
      if (String(r.bookingId) === String(bookingId)) {
        removed++;
        tombstoneMark('inventory.' + store + '.autoUsed.' + dateKey, r);
        return false;
      }
      return true;
    });
    // 空陣列留著、不刪 key，理由跟 deleteInvRestock 裡的註解一樣——刪掉整個 key
    // 會繞過上面剛留的墓碑，下次存檔補雲端缺的東西時整包舊資料會被原封不動補回來。
    st.autoUsed[dateKey] = keep;
  });
  return removed;
}
// 核銷時呼叫：items 是預約單上的課程 [{name,spec,qty}]
// 回傳 {ok:[{name,qty,unit}], miss:[課程名]}，讓核銷畫面可以告訴行政扣了什麼、哪些課還沒建材料表
/* 找出這張預約單會用到哪些「二選一」群組，給核銷畫面列出來讓老師選。
   回傳 [{key, course, grp, opts:[{id,name,unit}]}]。
   key 是課程加群組名，同一張單裡兩堂課各有畫布群組時才分得開。 */
function invRecipeGroups(items) {
  var out = [];
  if (!items || !items.length || !S.recipes) return out;
  items.forEach(function(it) {
    var name = String(it.name || '').trim();
    if (!name) return;
    var spec = String(it.spec || '').trim();
    var ck = name + (spec ? '|' + spec : '');
    var r = S.recipes[ck] || S.recipes[name];
    if (!r || !r.items) return;
    var seen = {};
    r.items.forEach(function(x) {
      var g = String(x.grp || '').trim();
      if (!g) return;
      if (!seen[g]) {
        seen[g] = { key: ck + '||' + g, course: name, grp: g, opts: [] };
        out.push(seen[g]);
      }
      var m = invRecipeMats().find(function(y){ return String(y.id) === String(x.id) });
      seen[g].opts.push({ id: x.id, name: m ? m.name : ('#' + x.id), unit: m ? (m.unit || '') : '' });
    });
  });
  /* 只有一個選項的群組不用問，跟沒分組一樣 */
  return out.filter(function(g){ return g.opts.length > 1 });
}

// 2026-10-22 畫布提醒（核銷時用）：有些課程（創作繪畫／選圖繪畫的「會員價」「單次原價」）
// 故意不建課程用料表，畫布尺寸看會員當場選，靠核銷時「加價項目」手動選才扣庫存。
// 這支只判斷「這個規格算不算要提醒」：自己沒配畫布、但同一門課其他規格有配畫布。
function recipeHasCanvasItem(r) {
  if (!r || !r.items) return false;
  return r.items.some(function(x) {
    var m = invRecipeMats().find(function(y){ return String(y.id) === String(x.id) });
    return m && m.cat === '畫布';
  });
}
function invNeedsCanvasReminder(name, spec) {
  if (!S.recipes || !name) return false;
  var ck = name + (spec ? '|' + spec : '');
  if (recipeHasCanvasItem(S.recipes[ck]) || recipeHasCanvasItem(S.recipes[name])) return false;
  // 這個規格有自己的用料（例如海洋流動的透明框、木板），核銷會照用料扣，不是漏扣，不提醒
  if (S.recipes[ck] && (S.recipes[ck].items || []).length) return false;
  return Object.keys(S.recipes).some(function(k) {
    if (k !== name && k.indexOf(name + '|') !== 0) return false;
    return recipeHasCanvasItem(S.recipes[k]);
  });
}

// picks: { 群組key: 選中的 itemId }。沒給就用群組裡的第一個。
// skipCats: 這筆訂單的加購裡已經另外扣過的東西（例如客人升級大尺寸畫布，加購已經扣了那張大的），用 invSwapSkips 產生。
//   字串＝整個分類不扣；{cat,qty,src}＝換掉幾張就只抵幾張（2026-12-29：4 位裡 2 位換尺寸，另外 2 位的照扣）。
// inStore：'flagship'（預設）或 'guotu'，只會動那一間店的庫存。
function consumeInvForBooking(bookingId, dateStr, items, picks, skipCats, inStore) {
  var res = { ok: [], miss: [], wait: [] }, store = inStore || 'flagship';
  if (!bookingId || !items || !items.length) return res;
  if (!S.recipes) return res;
  releaseInvAutoUse(bookingId, store);     // 先撤掉舊的，避免修正核銷時重複扣
  var plan = invUsePlan(items, picks, skipCats, store);
  res.miss = plan.miss;
  if (!plan.use.length) return res;
  var day = invUseDay(store, dateStr), now = Date.now();
  var courseTxt = items.map(function(i){ return i.name }).join('、');
  plan.use.forEach(function(u) {
    var rec = { itemId: u.id, qty: u.qty, bookingId: bookingId, course: courseTxt, savedAt: now };
    /* 國圖還沒對好的材料：itemId 留空，記下是哪個材料。之後對好，庫存會自動補扣 */
    if (store !== 'flagship') { rec.src = u.src; rec.name = u.name; }
    day.push(rec);
    (u.id ? res.ok : res.wait).push({ name: u.name, qty: u.qty, unit: u.unit });
  });
  save();
  return res;
}
/* 用料表（S.recipes）裡的品項編號一律是旗艦的，所以查品項都查旗艦那份 */
function invRecipeMats() { return getInvStoreByName('flagship').items; }
function invUseDay(store, dateStr) {
  var st = invWith(store, getInvStore), k = String(dateStr || '').replace(/\//g, '-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) k = invFmtDate(new Date());
  return st.autoUsed[k] || (st.autoUsed[k] = []);
}
/* 只算「這些課會用掉哪些材料」，不寫任何東西。核銷畫面預覽跟真的扣用同一份算法。
   回傳 {use:[{src 用料表編號, id 該店品項編號（空＝國圖還沒對好）, name, unit, qty}], miss:[沒建用料表的課]} */
function invUsePlan(items, picks, skipCats, inStore) {
  var out = { use: [], miss: [] };
  picks = picks || {};
  var skipSet = {};
  var offs = [];
  (skipCats || []).forEach(function(c){ if (c && c.cat) offs.push(c); else if (c) skipSet[c] = true });
  var matById = {};
  invRecipeMats().forEach(function(m){ matById[String(m.id)] = m });
  var pool = {};                           // itemId -> 合併後的用量
  (items || []).forEach(function(it) {
    var name = String(it.name || '').trim();
    if (!name) return;
    var spec = String(it.spec || '').trim();
    var ck = name + (spec ? '|' + spec : '');
    var r = (S.recipes || {})[ck] || (S.recipes || {})[name];
    if (!r || !r.items || !r.items.length) { out.miss.push(name + (spec ? '（' + spec + '）' : '')); return }
    var n = +it.qty || 1;
    /* 每個群組先決定要扣哪一項：行政選了就用選的，沒選就用第一個 */
    var chosen = {};
    r.items.forEach(function(x) {
      var g = String(x.grp || '').trim();
      if (!g || chosen[g] !== undefined) return;
      var k = ck + '||' + g;
      var want = picks[k];
      var hit = want != null && r.items.some(function(y){
        return String(y.grp || '').trim() === g && String(y.id) === String(want) });
      chosen[g] = hit ? String(want) : String(x.id);
    });
    r.items.forEach(function(x) {
      var g = String(x.grp || '').trim();
      if (g && chosen[g] !== String(x.id)) return;   // 這組沒選到它，不扣
      var mat = matById[String(x.id)];
      if (mat && mat.noStock) return;                 // 「只算成本」的材料（膠、水晶、金箔、隱性耗材…）不扣庫存
      if (mat && skipSet[mat.cat]) return;            // 加購已經扣過同分類的東西，這裡不重複扣
      var q = (+x.qty || 0) * n;
      if (q > 0) pool[x.id] = (pool[x.id] || 0) + q;
    });
  });
  /* 換尺寸：知道換掉哪一種的先抵那一種，剩下的抵同分類 */
  offs = offs.map(function(o) {
    var q = +o.qty || 0, k = o.src, t = k && pool[k] > 0 ? Math.min(pool[k], q) : 0;
    if (t) pool[k] -= t;
    return { cat: o.cat, qty: q - t };
  });
  offs.forEach(function(o) {
    Object.keys(pool).forEach(function(id) {
      if (!(o.qty > 0) || !matById[id] || matById[id].cat !== o.cat) return;
      var t = Math.min(pool[id], o.qty); pool[id] -= t; o.qty -= t;
    });
  });
  Object.keys(pool).forEach(function(id) {
    if (!(pool[id] > 0)) return;
    var m = matById[id], to = id, own = m;
    if (inStore === 'guotu') {
      to = invGtTarget(id);
      if (to === 'skip') return;
      own = to ? getInvStoreByName('guotu').items.find(function(x){ return String(x.id) === to }) : null;
      if (own && own.noStock) return;
    }
    own = own || m;
    out.use.push({ src: id, id: to, name: own ? own.name : INV_GONE, unit: own ? (own.unit || '') : '', qty: pool[id] });
  });
  return out;
}

/* ── 每個人用的畫布／框（2026-12-29）──
   核銷畫面一張一列，哪一位換尺寸就改哪一列。換掉的存成一筆加購，帶 swap:{key,src,who}：
   key 認得是哪一列、src 是原本那張（用料表的旗艦編號）、who 是給人看的「水晶漾花 第2位」。兩間店共用。 */
var INV_SWAP_CATS = ['畫布', '框木板'];
function invSwapRows(items, picks, inStore) {
  var out = [], cnt = {}, mats = invRecipeMats();
  (items || []).forEach(function(it) {
    var name = String(it.name || '').trim(), n = +it.qty || 1, seen = {};
    var ck = name + (String(it.spec || '').trim() ? '|' + String(it.spec).trim() : '');
    var r = (S.recipes || {})[ck] || (S.recipes || {})[name];
    if (!name || !r || !r.items) return;
    var grp = {};
    r.items.forEach(function(x) {
      var g = String(x.grp || '').trim(), w = (picks || {})[ck + '||' + g];
      if (!g) return;
      if (grp[g] === undefined) grp[g] = String(x.id);
      if (w != null && String(x.id) === String(w)) grp[g] = String(w);
    });
    r.items.forEach(function(x) {
      var g = String(x.grp || '').trim(), id = String(x.id);
      if (g && grp[g] !== id) return;
      var m = mats.find(function(y){ return String(y.id) === id });
      if (!m || m.noStock || INV_SWAP_CATS.indexOf(m.cat) < 0) return;
      var nm = m.name, own0 = id, q = Math.round((+x.qty || 0) * n * 100) / 100, per = +x.qty || 1;
      if (inStore === 'guotu') {
        var to = invGtTarget(id), own = to && to !== 'skip' && getInvStoreByName('guotu').items.find(function(y){ return String(y.id) === to });
        if (to === 'skip' || own && own.noStock) return;
        if (own) nm = own.name;
        own0 = own ? to : '';
      }
      if (q !== Math.floor(q) || q > 40) return;      /* 半張、地毯這類不是一人一張的，照用料表扣就好 */
      for (var i = 0; i < q; i++) {
        var ks = ck + '>' + id; cnt[ks] = (cnt[ks] || 0) + 1;
        out.push({ key: ks + '>' + cnt[ks], src: id, own: own0, cat: m.cat, name: nm, course: name,
          who: name + ' 第' + Math.ceil(cnt[ks] / Math.max(1, per)) + '位' });
      }
    });
  });
  return out;
}
/* 加購清單 → invUsePlan 的 skipCats。畫布、框木板換幾張抵幾張；其他（公仔、燈…）是多買的，不會取代課程附的，照扣。
   2026-12-29 以前是同分類整類不扣，加購一隻公仔，課程附的配件就全部漏扣。 */
function invSwapSkips(list, matOf) {
  return (list || []).map(function(a) {
    if (!a) return null;
    var m = a.materialId ? matOf(a.materialId) : null;
    if (!m) return !a.materialId && /畫布/.test(String(a.name || '')) ? { cat: '畫布', qty: +a.qty || 1 } : null;
    return INV_SWAP_CATS.indexOf(m.cat) >= 0 ? { cat: m.cat, qty: +a.qty || 1, src: a.swap && a.swap.src } : null;
  }).filter(Boolean);
}
/* 改了課程、人數，那一位不在了：他換的尺寸先收起來（不扣、不收費），改回來會自動恢復。list、off 直接改，回傳有沒有動到 */
function invSwapSync(rows, list, off) {
  var has = function(l, k){ return l.some(function(a){ return a.swap && a.swap.key === k }) }, n = 0, i, a;
  for (i = list.length - 1; i >= 0; i--) { a = list[i];
    if (a.swap && !rows.some(function(r){ return r.key === a.swap.key })) { list.splice(i, 1); off.push(a); n++ } }
  for (i = off.length - 1; i >= 0; i--) { a = off[i];
    if (rows.some(function(r){ return r.key === a.swap.key })) { off.splice(i, 1); n++; if (!has(list, a.swap.key)) list.push(a) } }
  return n > 0;
}
function invSwapHtml(rows, list, opts, h) {
  if (!rows.length) return '';
  var many = rows.some(function(r){ return r.course !== rows[0].course });
  return rows.map(function(r) {
    var a = list.filter(function(x){ return x.swap && x.swap.key === r.key })[0], has = false;
    var o = opts.filter(function(m){ return m.cat === r.cat && String(m.id) !== r.own }).map(function(m) {
      var on = a && String(a.materialId) === String(m.id); if (on) has = true;
      return '<option value="' + h(m.id) + '"' + (on ? ' selected' : '') + '>' + h(m.name) + '</option>' }).join('');
    if (a && !has) o = '<option value="' + h(a.materialId) + '" selected>' + h(a.name || '已選的品項') + '</option>' + o;
    return '<div class="bk-irow"><span style="flex:0 0 ' + (many ? '42%' : '64px') + ';font-size:14px;line-height:1.35">' + h(many ? r.who : r.who.slice(r.course.length + 1)) + '</span>' +
      '<select data-sw="' + h(r.key) + '"' + (a ? ' style="font-weight:700;border-color:#B8860B"' : '') + '><option value="">' + h(r.name) + '（原本附的）</option>' + o + '</select></div>' }).join('');
}

/* ── 國圖的材料對照（2026-12-23）──
   課程用料表填的是旗艦的品項，國圖有自己的品項清單，要知道「旗艦的 A 材料＝國圖的哪一個」。
   名稱一樣（只差空白、順序，例：4F  畫布＝4F畫布、A5 透明框＝透明框A5）自動對上；
   其他由人選，存在 S.inventory.guotu.map[旗艦品項編號] ＝ 國圖品項編號 或 'skip'（國圖不扣）。不猜。 */
var INV_GONE = '用料表裡的舊品項（旗艦清單已刪除）';
function invNameKey(n) {
  return (String(n || '').toLowerCase().replace(/[×*]/g, 'x').match(/[a-z0-9.]+|[^\sa-z0-9.]+/g) || []).sort().join('|');
}
function invGtTarget(src) {
  var st = getInvStoreByName('guotu'), v = st.map && st.map[src];
  if (v === 'skip') return 'skip';
  if (v && st.items.some(function(x){ return String(x.id) === String(v) })) return String(v);
  var m = invRecipeMats().find(function(x){ return String(x.id) === String(src) });
  if (!m) return '';   /* 用料表還留著、旗艦已刪掉的品項：沒名字可比，等人選 */
  var k = invNameKey(m.name), hit = st.items.filter(function(x){ return invNameKey(x.name) === k });
  return hit.length === 1 ? String(hit[0].id) : '';
}
/* 一筆耗用紀錄算在哪個品項頭上：國圖先記帳、後對照的，用現在的對照去找 */
function invUsedId(r) {
  if (r.itemId || !r.src) return String(r.itemId);
  var t = invGtTarget(r.src);
  return t === 'skip' ? '' : t;
}

// 加購項目（畫布、公仔等）的材料耗用。
// 跟課程用料共用 st.autoUsed，用 kind:'addon' 標出來源，修正核銷時一起被 releaseInvAutoUse 撤掉。
// 注意：這支「不會」自己先 release，因為呼叫端會在扣課程用料之前先撤一次；
// 這裡若再撤一次，剛寫進去的課程用料會被一起刪掉。
// addons 格式：[{materialId, name, qty}]。materialId 空的（行政手打的品名）直接跳過不扣。
function consumeInvForAddons(bookingId, dateStr, addons, inStore) {
  var res = { ok: [], skip: [] };
  if (!bookingId || !addons || !addons.length) return res;
  var store = inStore || 'flagship';
  var pool = {}, one = [];
  addons.forEach(function(a) {
    if (!a) return;
    if (!a.materialId) { if (a.name) res.skip.push(a.name); return; }
    var q = +a.qty || 0;
    if (!(q > 0)) return;
    /* 某一位換的尺寸自己一筆、記下是誰，以後查得到 */
    if (a.swap) one.push({ id: String(a.materialId), qty: q, swap: a.swap });
    else pool[a.materialId] = (pool[a.materialId] || 0) + q;
  });
  Object.keys(pool).forEach(function(id){ one.push({ id: id, qty: pool[id] }) });
  if (!one.length) return res;
  var day = invUseDay(store, dateStr), mats = getInvStoreByName(store).items;
  var now = Date.now();
  one.forEach(function(u) {
    var m = mats.find(function(x){ return String(x.id) === u.id });
    var rec = { itemId: u.id, qty: u.qty, bookingId: bookingId, course: '加購', kind: 'addon', savedAt: now };
    if (u.swap) { rec.swap = u.swap; rec.course = u.swap.who + ' 換尺寸'; }
    day.push(rec);
    res.ok.push({ name: m ? m.name : ('#' + u.id), qty: u.qty, unit: m ? (m.unit || '') : '' });
  });
  save();
  return res;
}

// 計算某品項目前的「庫存量」。
// 統一邏輯：找到「目標週或之前，最近一筆有實際盤點值」當基準（含 savedAt 時間戳記），
// 之後依時間序往前滾算：
//   - 每一週若有填「用掉量」，扣掉；若中途又出現新的盤點實際值，直接校準取代基準。
//   - 同時，任何「在基準 savedAt 之後、且發生時間落在目標週週日之前」的進貨，全部加回去——
//     不分是哪一週、不論該週有沒有填寫盤點資料，只看時間先後，避免重複或漏算。
// 回傳庫存的「組成明細」，讓畫面可以攤開成：基準盤點 －用掉 ＋進料 ＝ 目前庫存。
// computeCurrentStock 只是取其中的 total，兩者共用同一份算法，不會各算各的。
function computeStockBreakdown(itemId, weekKey) {
  var st = getInvStore();
  var targetMonday = new Date(weekKey + 'T00:00:00');
  var targetNextMonday = new Date(targetMonday); targetNextMonday.setDate(targetNextMonday.getDate()+7);
  var targetBoundary = invFmtDate(targetNextMonday); // 目標週週日24:00（=下週一00:00）之前都算

  var rec = getInvWeekRecord(itemId, weekKey);
  if (rec && typeof rec.stock === 'number') {
    // 目標週本身就有盤點實際值：採用該值，再加上盤點完成之後（同一週內）新登記的進貨、扣掉自動耗用
    var addNow = getInvRestockQtyAfterTimestamp(itemId, rec.savedAt || 0, targetBoundary);
    var autoNow = getInvAutoUsedQtyAfterTimestamp(itemId, rec.savedAt || 0, targetBoundary);
    return { total: Math.max(0, rec.stock + addNow - autoNow), base: rec.stock, baseWeek: weekKey,
             baseLabel: '本週盤點', usedTotal: 0, restock: addNow, autoUsed: autoNow };
  }

  var anchor = getInvLatestStockBefore(itemId, weekKey);
  if (!anchor) {
    // 從未盤點過，但若已經有進貨登記，至少能呈現「目前累積進貨量」，比完全沒有資料好
    var totalRestock = getInvRestockQtyAfterTimestamp(itemId, 0, targetBoundary);
    var totalAuto = getInvAutoUsedQtyAfterTimestamp(itemId, 0, targetBoundary);
    return { total: totalRestock > 0 ? Math.max(0, totalRestock - totalAuto) : null, base: null, baseWeek: null,
             baseLabel: '尚未盤點', usedTotal: 0, restock: totalRestock, autoUsed: totalAuto };
  }
  var anchorRec = getInvWeekRecord(itemId, anchor.week);
  var anchorSavedAt = (anchorRec && anchorRec.savedAt) || 0;

  var stock = anchor.stock;
  var baseVal = anchor.stock;
  var baseWeek = anchor.week;
  var usedTotal = 0;
  var cursor = new Date(anchor.week + 'T00:00:00');
  var target = new Date(weekKey + 'T00:00:00');
  cursor.setDate(cursor.getDate() + 7); // 從盤點基準週的下一週開始累減「用掉量」

  // 記錄目前滾算到哪一個時間點了，用來界定「下一段要加回去的進貨」範圍（避免重複計算）
  var lastSavedAt = anchorSavedAt;

  while (cursor <= target) {
    var ck = invWeekKey(cursor);
    var crec = st.weeks[ck] ? st.weeks[ck][itemId] : null;
    if (crec && typeof crec.stock === 'number') {
      stock = crec.stock; // 中途有盤點實際值，重新校準（取代累減，不需再疊加進貨）
      baseVal = crec.stock; baseWeek = ck; usedTotal = 0;
      lastSavedAt = crec.savedAt || lastSavedAt;
    } else if (crec && typeof crec.used === 'number') {
      var before = stock;
      stock = Math.max(0, stock - crec.used);
      usedTotal += (before - stock);
    }
    cursor.setDate(cursor.getDate() + 7);
  }

  // 把「lastSavedAt 之後、目標週週日之前」登記的所有進貨，一次性加回去——
  // 不論落在哪一週，時間軸上只算一次，不會跟前面任何一段重疊。
  var add = getInvRestockQtyAfterTimestamp(itemId, lastSavedAt, targetBoundary);
  var auto = getInvAutoUsedQtyAfterTimestamp(itemId, lastSavedAt, targetBoundary);
  return { total: Math.max(0, stock + add - auto), base: baseVal, baseWeek: baseWeek,
           baseLabel: '盤點 ' + baseWeek.slice(5).replace('-', '/'),
           usedTotal: usedTotal, restock: add, autoUsed: auto };
}

function computeCurrentStock(itemId, weekKey) {
  return computeStockBreakdown(itemId, weekKey).total;
}

// 「目前庫存」色塊的配色：紅＝低於安全庫存、橘＝進入注意線、綠＝充足、灰＝從未盤點過。
// 跟「本週建議訂購量」欄位共用同一條注意線（getInvCautionLine），兩處判斷才會一致。
function invStockColor(total, safeStock) {
  if (total === null) return { bg: 'rgba(160,156,150,.1)', border: 'var(--border)', text: 'var(--text2)' };
  var cautionLine = getInvCautionLine(safeStock);
  if (total <= safeStock) return { bg: 'rgba(214,69,69,.12)', border: 'rgba(214,69,69,.35)', text: 'var(--red)' };
  if (total <= cautionLine) return { bg: 'rgba(224,158,77,.15)', border: 'rgba(224,158,77,.4)', text: '#e09e4d' };
  return { bg: 'rgba(61,155,106,.12)', border: 'rgba(61,155,106,.3)', text: '#2f7a52' };
}

// 「目前庫存」那一格的 HTML，週盤點表跟自動存檔後的即時刷新共用同一份，
// 避免像先前那樣兩處各寫一次、即時刷新那份漏掉核銷那行。
// 改成色塊顯示（2026-08-20）：搬到最前面一欄，一眼就能掃過去看哪些偏紅，不用先讀完品名才看到數字。
function invCurCellHtml(bd, rec, weekKey, safeStock) {
  var c = invStockColor(bd.total, safeStock);
  var parts = [];
  if (bd.base !== null) parts.push(bd.baseLabel + ' ' + bd.base);
  if (bd.usedTotal > 0) parts.push('－用 ' + bd.usedTotal);
  if (bd.autoUsed > 0) parts.push('<span style="color:var(--gold2)">－核銷 ' + Math.round(bd.autoUsed*10)/10 + '</span>');
  if (bd.restock > 0) parts.push('<span style="color:var(--green)">＋進 ' + bd.restock + '</span>');
  var html = '<div style="background:' + c.bg + ';border:1px solid ' + c.border + ';border-radius:8px;padding:7px 10px;min-width:76px">'
           + '<div style="font-size:20px;font-weight:700;color:' + c.text + '">' + (bd.total === null ? '—' : bd.total) + '</div>';
  if (parts.length) html += '<div class="muted" style="font-size:11px;line-height:1.4;margin-top:2px">' + parts.join('<br>') + '</div>';
  /* 帳面 vs 實際：盤點數字填了就比對，差額標出來讓你追 */
  if (rec && typeof rec.stock === 'number' && bd.base !== null && bd.baseWeek !== weekKey) {
    var gap = rec.stock - bd.total;
    if (gap !== 0) {
      html += '<div style="font-size:11px;margin-top:3px;color:' + (gap < 0 ? 'var(--red)' : 'var(--green)') + '">'
        + (gap < 0 ? '⚠ 實際少 ' + Math.abs(gap) : '實際多 ' + gap) + '</div>';
    }
  }
  html += '</div>';
  return html;
}

// 計算品項過去 N 週的平均消耗量。
// 做法：用 computeCurrentStock 算出每一週「週末庫存」，
// 再取相鄰兩週的差值當作該週消耗量（若中途有手動填 used，直接採用該值，更準確）。
// 注意：若某週內有登記「進貨」，這週直接跳過不納入平均，避免進貨量混進消耗速度，
// 導致未來「建議訂購量」被低估或亂跳。
function computeAvgWeeklyUsage(itemId, uptoWeekKey, lookbackWeeks) {
  var st = getInvStore();
  var allWeeks = Object.keys(st.weeks).filter(function(k){ return k <= uptoWeekKey; }).sort();
  if (allWeeks.length === 0) return null;
  var n = lookbackWeeks || 6;
  var recent = allWeeks.slice(-1 * n);

  var usages = [];
  var prevWeekStock = null;
  var prevWeekKeyVal = null;
  recent.forEach(function(wk) {
    var rec = st.weeks[wk][itemId];
    if (!rec) return;
    var prevMon = new Date(wk + 'T00:00:00'); prevMon.setDate(prevMon.getDate()-7);
    var hadRestockThisWeek = getInvRestockQtyInRange(itemId, invFmtDate(prevMon), wk) > 0;
    if (hadRestockThisWeek) {
      // 這週有進貨，消耗量無法單純用差值或 used 推算得乾淨，跳過、但仍更新 prevWeekStock 當下一週的基準
      var sSkip = computeCurrentStock(itemId, wk);
      if (sSkip !== null) { prevWeekStock = sSkip; prevWeekKeyVal = wk; }
      return;
    }
    if (typeof rec.used === 'number' && rec.used >= 0) {
      usages.push(rec.used);
    } else if (prevWeekStock !== null) {
      var stockNow = computeCurrentStock(itemId, wk);
      if (stockNow !== null) {
        var diff = prevWeekStock - stockNow;
        if (diff >= 0) usages.push(diff);
      }
    }
    var sNow = computeCurrentStock(itemId, wk);
    if (sNow !== null) { prevWeekStock = sNow; prevWeekKeyVal = wk; }
  });
  if (usages.length === 0) return null;
  var sum = usages.reduce(function(a,b){ return a+b; }, 0);
  return sum / usages.length;
}

// 統一的品項顯示順序：依 order 欄位排序（小到大），整張表當一條序列，不受分類限制。
// 若品項是舊資料、還沒有 order 欄位，fallback 用「分類順序+id」算一個初始值，避免突然排序錯亂。
function getInvItemOrder(it) {
  if (typeof it.order === 'number') return it.order;
  var ca = INV_CATS.indexOf(it.cat); if (ca === -1) ca = 999;
  return ca * 1e15 + it.id;
}
// 從品項名稱提取前面的數字（例如 "10F畫布" → 10, "20*20方畫布" → 2020）
function extractLeadingNum(name) {
  var m = name.match(/^(\d+)\*?(\d*)/);
  if (!m) return 99999;
  return parseInt(m[1]) * 100 + (m[2] ? parseInt(m[2]) : 0);
}
function sortInvItems(items) {
  return items.slice().sort(function(a, b) {
    return getInvItemOrder(a) - getInvItemOrder(b);
  });
}

// ── 品項管理 ────────────────────────────────────────────
function openInvItemModal() {
  document.getElementById('inv-item-modal').style.display = 'block';
  document.getElementById('inv-modal-store').textContent = {'flagship':'旗艦店','guotu':'國圖店'}[curStore.inventory];
  renderInvItemList();
}
function closeInvItemModal() {
  document.getElementById('inv-item-modal').style.display = 'none';
}

// 重置本店庫存資料：清空品項清單與所有週次盤點記錄。
// 三重確認避免誤觸（這個動作無法復原）。
function resetInvStoreData() {
  var store = curStore.inventory;
  var storeName = {'flagship':'旗艦店','guotu':'國圖店'}[store];
  if (!confirm('⚠️ 警告：這會刪除「' + storeName + '」的【所有品項】和【所有週次盤點記錄】，無法復原！\n\n如果只想清除本週數字，請按「清除本週盤點」。\n\n確定要繼續嗎？')) return;
  var typed = prompt('最後確認：請輸入「' + storeName + '」以執行重置：');
  if (typed !== storeName) {
    if (typed !== null) alert('輸入不符，已取消重置。');
    return;
  }
  S.inventory[store] = { items: [], weeks: {} };
  save();
  closeInvItemModal();
  renderInventory();
  alert(storeName + ' 庫存資料已清空，請重新新增品項。');
}


// ── 一次性套用顏料罐照片（依品項名稱開頭數字對應）──────────
var PAINT_JAR_PHOTOS = {
  1:'images/paint-01.jpg',
  2:'images/paint-02.jpg',
  3:'images/paint-03.jpg',
  4:'images/paint-04.jpg',
  5:'images/paint-05.jpg',
  6:'images/paint-06.jpg',
  7:'images/paint-07.jpg',
  8:'images/paint-08.jpg',
  9:'images/paint-09.jpg',
  10:'images/paint-10.jpg',
  11:'images/paint-11.jpg',
  12:'images/paint-12.jpg',
  13:'images/paint-13.jpg',
  14:'images/paint-14.jpg',
  15:'images/paint-15.jpg',
  16:'images/paint-16.jpg',
  17:'images/paint-17.jpg',
  18:'images/paint-18.jpg',
  19:'images/paint-19.jpg',
  20:'images/paint-20.jpg',
  21:'images/paint-21.jpg',
  22:'images/paint-22.jpg',
  23:'images/paint-23.jpg',
  24:'images/paint-24.jpg',
  25:'images/paint-25.jpg',
  26:'images/paint-26.jpg',
  27:'images/paint-27.jpg',
  28:'images/paint-28.jpg',
  29:'images/paint-29.jpg',
  30:'images/paint-30.jpg',
  31:'images/paint-31.jpg',
  32:'images/paint-32.jpg',
  33:'images/paint-33.jpg',
  34:'images/paint-34.jpg',
  35:'images/paint-35.jpg',
  36:'images/paint-36.jpg',
  37:'images/paint-37.jpg',
  38:'images/paint-38.jpg',
  39:'images/paint-39.jpg',
  40:'images/paint-40.jpg',
  41:'images/paint-41.jpg',
  42:'images/paint-42.jpg',
  43:'images/paint-43.jpg',
  44:'images/paint-44.jpg',
  45:'images/paint-45.jpg',
  46:'images/paint-46.jpg',
  47:'images/paint-47.jpg',
  48:'images/paint-48.jpg',
  49:'images/paint-49.jpg',
  50:'images/paint-50.jpg',
  51:'images/paint-51.jpg',
  52:'images/paint-52.jpg',
  53:'images/paint-53.jpg',
  54:'images/paint-54.jpg'
};
function applyPaintJarPhotos() {
  var st = getInvStore();
  var targets = st.items.filter(function(it){
    if (it.cat !== '顏料') return false;
    var m = it.name.match(/^(\d+)/);
    if (!m) return false;
    return !!PAINT_JAR_PHOTOS[parseInt(m[1])];
  });
  if (targets.length === 0) {
    alert('沒有找到名稱開頭數字對應 1~54 的顏料品項。');
    return;
  }
  if (!confirm('確定要將 ' + targets.length + ' 個顏料品項的圖片，依名稱開頭數字套用對應的顏料罐照片嗎？\n（會覆蓋目前的圖片，無法復原）')) return;
  targets.forEach(function(it){
    var num = parseInt(it.name.match(/^(\d+)/)[1]);
    it.image = PAINT_JAR_PHOTOS[num];
  });
  save();
  renderInvItemList();
  renderInventory();
  alert('已為 ' + targets.length + ' 個顏料品項套用對應的顏料罐照片。');
}

// ── 一次性批次匯入品項（恢復用）──────────────────────
function batchImportItems() {
  var store = curStore.inventory;
  var storeName = {'flagship':'旗艦店','guotu':'國圖店'}[store];
  var st = getInvStore();
  if (st.items.length > 0) {
    if (!confirm(storeName + ' 已有 ' + st.items.length + ' 個品項，確定要再匯入預設清單？（不會刪除現有品項）')) return;
  }
  var batch = [
    // 畫布
    {cat:'畫布',name:'2F畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'3F畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'4F畫布',unit:'張',safeStock:10},
    {cat:'畫布',name:'5F畫布',unit:'張',safeStock:8},
    {cat:'畫布',name:'6F畫布',unit:'張',safeStock:6},
    {cat:'畫布',name:'6P畫布',unit:'張',safeStock:5},
    {cat:'畫布',name:'8F畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'8P畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'10F畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'10P畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'12F畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'15F畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'20F畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'20P畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'25F畫布',unit:'張',safeStock:3},
    {cat:'畫布',name:'30F畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'30P畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'40F畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'50F畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'20*20方畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'20*20含框畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'30*30圓畫布',unit:'張',safeStock:0},
    {cat:'畫布',name:'40*40圓畫布',unit:'張',safeStock:0},
    // 框木板
    {cat:'框木板',name:'30*30厚框方型',unit:'個',safeStock:0},
    {cat:'框木板',name:'40*40厚框方型',unit:'個',safeStock:0},
    {cat:'框木板',name:'透明框A4',unit:'個',safeStock:3},
    {cat:'框木板',name:'透明框A5',unit:'個',safeStock:3},
    {cat:'框木板',name:'圓鏡(流動鏡)',unit:'個',safeStock:3},
    {cat:'框木板',name:'時鐘(流動鐘)',unit:'個',safeStock:3},
    {cat:'框木板',name:'30*30方木板',unit:'個',safeStock:0},
    {cat:'框木板',name:'40*40方木板',unit:'個',safeStock:0},
    {cat:'框木板',name:'20*20圓木板(厚)',unit:'個',safeStock:0},
    {cat:'框木板',name:'20*20圓木板(薄)',unit:'個',safeStock:0},
    {cat:'框木板',name:'30*30圓木板(薄)',unit:'個',safeStock:0},
    {cat:'框木板',name:'圓托盤',unit:'個',safeStock:3},
    {cat:'框木板',name:'40cm圓鏡子',unit:'個',safeStock:0},
    // 飾品配件
    {cat:'飾品配件',name:'23cm流動熊',unit:'個',safeStock:0},
    {cat:'飾品配件',name:'33cm流動熊',unit:'個',safeStock:0},
    // 顏料
    {cat:'顏料',name:'1號顏料',unit:'罐',safeStock:4,image:'images/paint-01.jpg'},
    {cat:'顏料',name:'2號顏料',unit:'罐',safeStock:1,image:'images/paint-02.jpg'},
    {cat:'顏料',name:'3號顏料',unit:'罐',safeStock:1,image:'images/paint-03.jpg'},
    {cat:'顏料',name:'4號顏料',unit:'罐',safeStock:1,image:'images/paint-04.jpg'},
    {cat:'顏料',name:'5號顏料',unit:'罐',safeStock:1,image:'images/paint-05.jpg'},
    {cat:'顏料',name:'6號顏料',unit:'罐',safeStock:1,image:'images/paint-06.jpg'},
    {cat:'顏料',name:'7號顏料',unit:'罐',safeStock:1,image:'images/paint-07.jpg'},
    {cat:'顏料',name:'8號顏料',unit:'罐',safeStock:1,image:'images/paint-08.jpg'},
    {cat:'顏料',name:'9號顏料',unit:'罐',safeStock:1,image:'images/paint-09.jpg'},
    {cat:'顏料',name:'10號顏料',unit:'罐',safeStock:1,image:'images/paint-10.jpg'},
    {cat:'顏料',name:'11號顏料',unit:'罐',safeStock:1,image:'images/paint-11.jpg'},
    {cat:'顏料',name:'12號顏料',unit:'罐',safeStock:1,image:'images/paint-12.jpg'},
    {cat:'顏料',name:'13號顏料',unit:'罐',safeStock:2,image:'images/paint-13.jpg'},
    {cat:'顏料',name:'14號顏料',unit:'罐',safeStock:1,image:'images/paint-14.jpg'},
    {cat:'顏料',name:'15號顏料',unit:'罐',safeStock:1,image:'images/paint-15.jpg'},
    {cat:'顏料',name:'16號顏料',unit:'罐',safeStock:1,image:'images/paint-16.jpg'},
    {cat:'顏料',name:'17號顏料',unit:'罐',safeStock:1,image:'images/paint-17.jpg'},
    {cat:'顏料',name:'18號顏料',unit:'罐',safeStock:1,image:'images/paint-18.jpg'},
    {cat:'顏料',name:'19號顏料',unit:'罐',safeStock:1,image:'images/paint-19.jpg'},
    {cat:'顏料',name:'20號顏料',unit:'罐',safeStock:1,image:'images/paint-20.jpg'},
    {cat:'顏料',name:'21號顏料',unit:'罐',safeStock:1,image:'images/paint-21.jpg'},
    {cat:'顏料',name:'22號顏料',unit:'罐',safeStock:1,image:'images/paint-22.jpg'},
    {cat:'顏料',name:'23號顏料',unit:'罐',safeStock:1,image:'images/paint-23.jpg'},
    {cat:'顏料',name:'24號顏料',unit:'罐',safeStock:1,image:'images/paint-24.jpg'},
    {cat:'顏料',name:'25號顏料',unit:'罐',safeStock:1,image:'images/paint-25.jpg'},
    {cat:'顏料',name:'26號顏料',unit:'罐',safeStock:1,image:'images/paint-26.jpg'},
    {cat:'顏料',name:'27號顏料',unit:'罐',safeStock:1,image:'images/paint-27.jpg'},
    {cat:'顏料',name:'28號顏料',unit:'罐',safeStock:1,image:'images/paint-28.jpg'},
    {cat:'顏料',name:'29號顏料',unit:'罐',safeStock:1,image:'images/paint-29.jpg'},
    {cat:'顏料',name:'30號顏料',unit:'罐',safeStock:1,image:'images/paint-30.jpg'},
    {cat:'顏料',name:'31號顏料',unit:'罐',safeStock:1,image:'images/paint-31.jpg'},
    {cat:'顏料',name:'32號顏料',unit:'罐',safeStock:1,image:'images/paint-32.jpg'},
    {cat:'顏料',name:'33號顏料',unit:'罐',safeStock:1,image:'images/paint-33.jpg'},
    {cat:'顏料',name:'34號顏料',unit:'罐',safeStock:1,image:'images/paint-34.jpg'},
    {cat:'顏料',name:'35號顏料',unit:'罐',safeStock:1,image:'images/paint-35.jpg'},
    {cat:'顏料',name:'36號顏料',unit:'罐',safeStock:1,image:'images/paint-36.jpg'},
    {cat:'顏料',name:'37號顏料',unit:'罐',safeStock:1,image:'images/paint-37.jpg'},
    {cat:'顏料',name:'38號顏料',unit:'罐',safeStock:1,image:'images/paint-38.jpg'},
    {cat:'顏料',name:'39號顏料',unit:'罐',safeStock:1,image:'images/paint-39.jpg'},
    {cat:'顏料',name:'40號顏料',unit:'罐',safeStock:2,image:'images/paint-40.jpg'},
    {cat:'顏料',name:'41號顏料',unit:'罐',safeStock:1,image:'images/paint-41.jpg'},
    {cat:'顏料',name:'42號顏料',unit:'罐',safeStock:1,image:'images/paint-42.jpg'},
    {cat:'顏料',name:'43號顏料',unit:'罐',safeStock:1,image:'images/paint-43.jpg'},
    {cat:'顏料',name:'44號顏料',unit:'罐',safeStock:1,image:'images/paint-44.jpg'},
    {cat:'顏料',name:'45號顏料',unit:'罐',safeStock:1,image:'images/paint-45.jpg'},
    {cat:'顏料',name:'46號顏料',unit:'罐',safeStock:1,image:'images/paint-46.jpg'},
    {cat:'顏料',name:'47號顏料',unit:'罐',safeStock:1,image:'images/paint-47.jpg'},
    {cat:'顏料',name:'48號顏料',unit:'罐',safeStock:1,image:'images/paint-48.jpg'},
    {cat:'顏料',name:'49號顏料',unit:'罐',safeStock:1,image:'images/paint-49.jpg'},
    {cat:'顏料',name:'50號顏料',unit:'罐',safeStock:1,image:'images/paint-50.jpg'},
    {cat:'顏料',name:'51號顏料',unit:'罐',safeStock:1,image:'images/paint-51.jpg'},
    {cat:'顏料',name:'52號顏料',unit:'罐',safeStock:1,image:'images/paint-52.jpg'},
    {cat:'顏料',name:'53號顏料',unit:'罐',safeStock:1,image:'images/paint-53.jpg'},
    {cat:'顏料',name:'54號顏料',unit:'罐',safeStock:1,image:'images/paint-54.jpg'}
  ];
  var added = 0;
  var existNames = st.items.map(function(it){ return it.name; });
  batch.forEach(function(b, idx) {
    if (existNames.indexOf(b.name) !== -1) return; // 跳過已存在
    st.items.push({ id: Date.now() + idx, cat: b.cat, name: b.name, unit: b.unit, safeStock: b.safeStock, order: idx });
    added++;
  });
  save();
  renderInvItemList();
  renderInventory();
  alert('已匯入 ' + added + ' 個品項到「' + storeName + '」');
}

// ── 品項圖片 ──────────────────────────────────────────
function uploadInvImage(itemId, input) {
  if (!input.files || !input.files[0]) return;
  var file = input.files[0];
  if (file.size > 5 * 1024 * 1024) { alert('圖片太大，請選擇 5MB 以下的檔案'); return; }
  var reader = new FileReader();
  reader.onload = function(e) {
    // 壓縮圖片
    var img = new Image();
    img.onload = function() {
      var canvas = document.createElement('canvas');
      var maxW = 400, maxH = 400;
      var w = img.width, h = img.height;
      if (w > maxW || h > maxH) {
        var ratio = Math.min(maxW / w, maxH / h);
        w = Math.round(w * ratio); h = Math.round(h * ratio);
      }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      var compressed = canvas.toDataURL('image/jpeg', 0.7);
      updateInvItemField(itemId, 'image', compressed);
      renderInvItemList();
      renderInventory();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}
function removeInvImage(itemId) {
  updateInvItemField(itemId, 'image', '');
  renderInvItemList();
  renderInventory();
}
function showInvImage(itemId) {
  var items = getInvItems();
  var it = items.find(function(x){ return x.id === itemId; });
  if (!it || !it.image) return;
  var overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.85);z-index:9999;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px;cursor:pointer';
  overlay.onclick = function(){ document.body.removeChild(overlay); };
  var title = document.createElement('div');
  title.style.cssText = 'color:var(--gold);font-size:17px;font-weight:600';
  title.textContent = it.name;
  var img = document.createElement('img');
  img.src = it.image;
  img.style.cssText = 'max-width:90vw;max-height:80vh;border-radius:8px;border:2px solid var(--gold)';
  var hint = document.createElement('div');
  hint.style.cssText = 'color:var(--text3);font-size:13.5px';
  hint.textContent = '點擊任意處關閉';
  overlay.appendChild(title);
  overlay.appendChild(img);
  overlay.appendChild(hint);
  document.body.appendChild(overlay);
}

/* 一次貼上多筆品項：每行「類別，名稱，單位，單位成本[，只算成本]」，逗號或 Tab 分隔。
   名稱重複的跳過（不蓋掉）；沒成本的留空。膠體／水晶／金箔／熱熔膠／紙杯／紙盤／隱性耗材預設「只算成本」。 */
var INV_COST_ONLY_CATS = ['膠體','水晶','金箔','熱熔膠','紙杯','紙盤','隱性耗材'];
async function bulkImportInvItems(btn) {
  var ta = document.getElementById('inv-bulk-text');
  var lines = String(ta ? ta.value : '').split(/\r?\n/).map(function(l){ return l.trim(); }).filter(Boolean);
  if (!lines.length) { alert('請先貼上要匯入的品項'); return; }
  var st = getInvStore();
  var maxOrder = st.items.reduce(function(m, it){ return Math.max(m, getInvItemOrder(it)); }, -1);
  var added = [], skipped = [], errors = [], toAdd = [], stamp = Date.now();
  lines.forEach(function(line, i) {
    var f = line.split(/\t|,|，/).map(function(x){ return x.trim(); });
    var cat = f[0], name = f[1], unit = f[2] || '個', costRaw = f[3];
    if (!cat || !name) { errors.push('第 ' + (i + 1) + ' 行：缺少類別或名稱（' + line + '）'); return; }
    if (INV_CATS.indexOf(cat) === -1) { errors.push('第 ' + (i + 1) + ' 行：「' + cat + '」不是有效的類別（' + name + '）'); return; }
    var cost = costRaw === undefined || costRaw === '' ? 0 : parseFloat(costRaw);
    if (isNaN(cost)) { errors.push('第 ' + (i + 1) + ' 行：單位成本不是數字（' + name + '：' + costRaw + '）'); return; }
    if (st.items.some(function(it){ return it.name === name; })) { skipped.push(name); return; }
    var noStock = f[4] !== undefined && f[4] !== '' ? /^(1|y|yes|是|true|v|✓)$/i.test(f[4]) : INV_COST_ONLY_CATS.indexOf(cat) >= 0;
    maxOrder += 1;
    toAdd.push({ id: stamp + i, cat: cat, name: name, unit: unit, safeStock: 0, cost: cost, price: null, order: maxOrder, noStock: noStock });
    added.push(name);
  });
  if (errors.length) { alert('有 ' + errors.length + ' 行沒辦法匯入，整批都還沒存，請改完再按一次：\n\n' + errors.join('\n')); return; }
  toAdd.forEach(function(it){ st.items.push(it); });
  if (btn) { btn.disabled = true; btn.textContent = '儲存中…'; }
  var ok = await saveNow();
  if (btn) { btn.disabled = false; btn.textContent = '匯入這些品項'; }
  renderInvItemList();
  renderInventory();
  alert((ok ? '✅ 已匯入並存進雲端：' : '⚠️ 已匯入但雲端同步失敗（只留在這台電腦），請檢查網路後按「立即儲存並確認」：') + added.length + ' 項' +
    (skipped.length ? '\n已經有、略過：' + skipped.join('、') : ''));
}

async function addInvItem(btn) {
  var cat = document.getElementById('inv-new-cat').value;
  var name = document.getElementById('inv-new-name').value.trim();
  var unit = document.getElementById('inv-new-unit').value.trim() || '個';
  var safe = parseFloat(document.getElementById('inv-new-safe').value) || 0;
  var costEl = document.getElementById('inv-new-cost');
  var cost = costEl ? (parseFloat(costEl.value) || 0) : 0;
  if (!name) { alert('請填入品項名稱'); return; }
  var st = getInvStore();
  // 重複偵測
  var dup = st.items.find(function(it){ return it.name === name; });
  if (dup) {
    alert('⚠️ 品項「' + name + '」已經存在（類別：' + dup.cat + '），請勿重複登入！');
    return;
  }
  var sorted = sortInvItems(st.items);

  // 智慧插入：找到名稱最相近的品項，放在它後面
  var smartIdx = findSmartInsertPosition(name, cat, sorted);
  var newOrder;
  if (smartIdx >= 0 && sorted.length > 0) {
    var nearItem = sorted[smartIdx];
    var nearOrder = getInvItemOrder(nearItem);
    // 放在相近品項後面
    var nextOrder = (smartIdx + 1 < sorted.length) ? getInvItemOrder(sorted[smartIdx + 1]) : nearOrder + 2;
    newOrder = nearOrder + (nextOrder - nearOrder) / 2;
  } else {
    var maxOrder = st.items.reduce(function(m, it){ return Math.max(m, getInvItemOrder(it)); }, -1);
    newOrder = maxOrder + 1;
  }
  var tierEl = document.getElementById('inv-new-tier');
  var tier = tierEl ? tierEl.value : invDefaultTierForCat(cat);
  var newItem = { id: Date.now(), cat: cat, name: name, unit: unit, safeStock: safe,
                  cost: cost, price: null, order: newOrder, noStock: tier !== 'main' };
  if (tier !== 'main') newItem.tier = tier;
  st.items.push(newItem);
  /* 老闆反應過填完按「新增品項」，畫面看起來沒存到——原本只呼叫 save()，
     那是背景防抖，800ms 後才真的寫 Firebase，失敗的話只有角落一行小字提示，
     很容易錯過，看起來就像「明明填了卻不見」。這裡改成新增當下就立即存、
     等真正結果出來才放行，成功/失敗都用 alert 講清楚，不會再誤以為存好了。 */
  if (btn) { btn.disabled = true; btn.textContent = '儲存中…'; }
  var ok = await saveNow();
  if (btn) { btn.disabled = false; btn.textContent = '+ 新增品項'; }
  document.getElementById('inv-new-name').value = '';
  document.getElementById('inv-new-safe').value = '';
  if (costEl) costEl.value = '';
  renderInvItemList();
  renderInventory();
  if (!ok) {
    alert('「'+name+'」已經新增，但雲端同步失敗，目前只留在這台電腦裡！\n'+
          '請確認網路連線後重新整理頁面，再檢查這個品項還在不在，避免資料遺失。');
  }
}

/* 改表格裡既有欄位（成本／售價／安全庫存量…）是改完離開欄位就用 save()
   背景防抖自動存，不需要按這顆鈕。這顆是給改了一整批之後想「確認真的
   存進雲端了」的人按的：跳過防抖、立即存、用 alert 給明確結果，避免
   改了一堆卻不知道是不是還停留在背景等待寫入。 */
async function saveInvItemsNow(btn) {
  if (btn) { btn.disabled = true; btn.textContent = '儲存中…'; }
  var ok = await saveNow();
  if (btn) { btn.disabled = false; btn.textContent = '☁️ 立即儲存並確認'; }
  if (ok) {
    alert('✅ 已確認存進雲端。');
  } else {
    alert('⚠️ 雲端同步失敗，目前的修改只留在這台電腦裡！\n'+
          '請確認網路連線後再按一次「立即儲存並確認」。');
  }
}

// 拖拉排序完成後呼叫：傳入拖放後「完整、依序排列」的 id 陣列，
// 重新分配連續的 order 值（0,1,2...），整張表當一條序列、不受分類限制。
function reorderInvItems(orderedIds) {
  var st = getInvStore();
  var byId = {};
  st.items.forEach(function(it){ byId[it.id] = it; });
  orderedIds.forEach(function(id, idx) {
    if (byId[id]) byId[id].order = idx;
  });
  save();
  renderInvItemList();
  renderInventory();
}

// 品項排序上移/下移：跟序列中相鄰的品項互換 order 值，整張表當一條序列、不受分類限制。
function moveInvItem(id, dir) {
  var st = getInvStore();
  var sorted = sortInvItems(st.items);
  var idx = sorted.findIndex(function(x){ return x.id === id; });
  if (idx === -1) return;
  var targetIdx = idx + dir;
  if (targetIdx < 0 || targetIdx >= sorted.length) return; // 已經在頂端/底端

  var cur = sorted[idx];
  var target = sorted[targetIdx];
  var curOrder = getInvItemOrder(cur);
  var targetOrder = getInvItemOrder(target);

  // 確保兩者都有明確的 order 欄位（避免 fallback 值重複造成排序不穩定）
  cur.order = targetOrder;
  target.order = curOrder;
  save();
  renderInvItemList();
  renderInventory();
}

function delInvItem(id) {
  var st = getInvStore();
  var it = st.items.find(function(x){ return x.id === id; });
  var name = it ? it.name : ('#' + id);
  // 先數一下這個品項底下還掛著幾筆進貨，讓使用者知道會一起清掉什麼
  var restockCount = 0;
  Object.keys(st.restocks || {}).forEach(function(dk) {
    st.restocks[dk].forEach(function(r) { if (String(r.itemId) === String(id)) restockCount++; });
  });
  var msg = '刪除品項「' + name + '」？\n盤點歷史會保留但不再顯示。';
  if (restockCount > 0) msg += '\n另有 ' + restockCount + ' 筆進貨紀錄會一併刪除。';
  if (!confirm(msg)) return;

  var store = curStore.inventory;
  tombstoneMark('inventory.' + store + '.items', { id: id });
  Object.keys(st.restocks || {}).forEach(function(dk) {
    st.restocks[dk].forEach(function(r) {
      if (String(r.itemId) === String(id)) tombstoneMark('inventory.' + store + '.restocks.' + dk, r);
    });
  });
  st.items = st.items.filter(function(x){ return x.id !== id; });
  Object.keys(st.restocks || {}).forEach(function(dk) {
    // 空陣列留著、不刪 key，理由跟 deleteInvRestock 裡的註解一樣。
    st.restocks[dk] = st.restocks[dk].filter(function(r){ return String(r.itemId) !== String(id); });
  });
  save();
  renderInvItemList();
  renderInventory();
}

function updateInvItemField(id, field, value) {
  var st = getInvStore();
  var item = st.items.find(function(x){ return x.id === id; });
  if (!item) return;
  if (field === 'safeStock') item[field] = parseFloat(value) || 0;
  else if (field === 'cost') item[field] = value === '' ? 0 : (parseFloat(value) || 0);
  /* 售價：核銷加購時自動帶入的金額。跟 cost（進價）分成兩欄——
     一個算毛利，一個是跟客人收的錢，混在一起遲早會拿進價去跟客人收。
     留空代表沒設定，核銷那邊就維持原本讓行政手填的行為。 */
  else if (field === 'price') item[field] = value === '' ? null : (parseFloat(value) || 0);
  else if (field === 'estUsage') item[field] = value === '' ? null : (parseFloat(value) || 0);
  else if (field === 'tier') {
    // 改盤法：main 就是取消「只算成本」回到每週逐件盤；其他三種都不進週盤點表、核銷不扣
    if (value === 'main') { item.noStock = false; delete item.tier; }
    else { item.noStock = true; item.tier = value; }
    save(); renderInvItemList(); renderInventory();
    return;
  }
  else if (field === 'packSize' || field === 'packSafe') item[field] = value === '' ? null : (parseFloat(value) || 0);
  else item[field] = value;
  save();
  renderInventory();
}

let invDragId = null;

function invHandleDragStart(e, id) {
  invDragId = id;
  e.dataTransfer.effectAllowed = 'move';
  // 拖曳時讓整列半透明，視覺回饋
  e.currentTarget.style.opacity = '0.4';
}
function invHandleDragEnd(e) {
  e.currentTarget.style.opacity = '1';
  document.querySelectorAll('#inv-item-list tr.drag-over').forEach(function(tr){ tr.classList.remove('drag-over'); });
  invDragId = null;
}
function invHandleDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  var tr = e.currentTarget;
  document.querySelectorAll('#inv-item-list tr.drag-over').forEach(function(x){ if (x!==tr) x.classList.remove('drag-over'); });
  tr.classList.add('drag-over');
}
function invHandleDrop(e, targetId) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  if (invDragId === null || invDragId === targetId) return;

  var items = getInvItems();
  var sorted = sortInvItems(items);
  var ids = sorted.map(function(it){ return it.id; });

  var fromIdx = ids.indexOf(invDragId);
  var toIdx = ids.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) return;

  ids.splice(fromIdx, 1);
  var insertAt = ids.indexOf(targetId);
  ids.splice(insertAt, 0, invDragId);

  reorderInvItems(ids);
}

// ── 觸控拖移支援（手機用）──────────────────────────────
var touchDragEl = null, touchDragId = null, touchClone = null, touchStartY = 0;
function initTouchDrag(container) {
  if (!container) return;
  /* container 現在是分類清單外層那個固定不變的 <div id="inv-item-list">，
     每次 renderInvItemList() 只換裡面的 innerHTML，容器本身不會重建——
     以前傳進來的是每次 render 都重新生成的 tbody，監聽器會隨舊 tbody 一起
     被丟掉，不用擔心累加；換成固定容器後同一顆容器每次 render 都會被叫到，
     不加這個開關監聽器會越掛越多次。監聽器裡都是即時查 DOM（querySelectorAll
     找目前畫面上的列），掛一次就永遠抓得到最新內容，不需要重掛。 */
  if (container.dataset.touchDragInit) return;
  container.dataset.touchDragInit = '1';
  container.addEventListener('touchstart', function(e) {
    var tr = e.target.closest('tr[draggable]');
    if (!tr) return;
    touchDragId = parseInt(tr.dataset.invId);
    if (!touchDragId) return;
    touchDragEl = tr;
    touchStartY = e.touches[0].clientY;
    touchClone = tr.cloneNode(true);
    touchClone.style.cssText = 'position:fixed;z-index:999;opacity:0.85;pointer-events:none;background:var(--bg2);border:1px solid var(--gold);width:'+tr.offsetWidth+'px;left:'+tr.getBoundingClientRect().left+'px;top:'+tr.getBoundingClientRect().top+'px';
    document.body.appendChild(touchClone);
    tr.style.opacity = '0.3';
  }, {passive:true});
  container.addEventListener('touchmove', function(e) {
    if (!touchClone) return;
    e.preventDefault();
    var y = e.touches[0].clientY;
    touchClone.style.top = (y - 20) + 'px';
    var rows = container.querySelectorAll('tr[draggable]');
    rows.forEach(function(r){ r.classList.remove('drag-over'); });
    var target = document.elementFromPoint(e.touches[0].clientX, y);
    if (target) { var tr = target.closest('tr[draggable]'); if (tr && tr !== touchDragEl) tr.classList.add('drag-over'); }
  }, {passive:false});
  container.addEventListener('touchend', function(e) {
    if (!touchClone) return;
    if (touchClone.parentNode) touchClone.parentNode.removeChild(touchClone);
    if (touchDragEl) touchDragEl.style.opacity = '1';
    var rows = container.querySelectorAll('tr[draggable]');
    var targetId = null;
    rows.forEach(function(r){ if (r.classList.contains('drag-over')) { targetId = parseInt(r.dataset.invId); r.classList.remove('drag-over'); } });
    if (targetId && touchDragId && targetId !== touchDragId) {
      var items = getInvItems();
      var sorted = sortInvItems(items);
      var ids = sorted.map(function(it){ return it.id; });
      var fromIdx = ids.indexOf(touchDragId);
      var toIdx = ids.indexOf(targetId);
      if (fromIdx !== -1 && toIdx !== -1) { ids.splice(fromIdx, 1); ids.splice(ids.indexOf(targetId), 0, touchDragId); reorderInvItems(ids); }
    }
    touchDragEl = null; touchDragId = null; touchClone = null;
  }, {passive:true});
}

// ── 智慧插入：新品項自動找到名稱最接近的品項，放在它旁邊 ──
function findSmartInsertPosition(newName, newCat, sortedItems) {
  if (sortedItems.length === 0) return -1;
  // 把名稱拆成字元，計算相似度
  function similarity(a, b) {
    a = a.toLowerCase(); b = b.toLowerCase();
    // 共同字元數 + 類別相同加分
    var common = 0;
    var shorter = a.length < b.length ? a : b;
    var longer = a.length < b.length ? b : a;
    for (var i = 0; i < shorter.length; i++) {
      if (longer.indexOf(shorter[i]) !== -1) common++;
    }
    // 前綴匹配額外加分（例如 6P畫布 vs 6F畫布，前面的數字一樣）
    var prefixMatch = 0;
    for (var j = 0; j < Math.min(a.length, b.length); j++) {
      if (a[j] === b[j]) prefixMatch++; else break;
    }
    return common + prefixMatch * 2;
  }
  var bestIdx = -1, bestScore = 0;
  sortedItems.forEach(function(it, idx) {
    var catBonus = (it.cat === newCat) ? 5 : 0;
    var score = similarity(newName, it.name) + catBonus;
    if (score > bestScore) { bestScore = score; bestIdx = idx; }
  });
  return bestIdx;
}

/* 品項清單分類收合狀態，鍵是分類名稱（INV_CATS 裡的值）。
   預設全部收合，跟本週盤點那邊一樣，不用一個個手動點三角形關掉。 */
var invItemGroupClosed = {};
function invTierSelectHtml(it) {
  var cur = invTierOf(it);
  var h = '<select style="background:var(--bg3);border:1px solid var(--border);padding:3px 6px;border-radius:5px;font-size:13px;font-family:inherit" onchange="updateInvItemField('+it.id+',\'tier\',this.value)" title="主要材料每週逐件盤；其他三種不進週盤點表、核銷不扣庫存，但課程成本照算">';
  Object.keys(INV_TIER_LABELS).forEach(function(k){
    h += '<option value="'+k+'"'+(cur===k?' selected':'')+'>'+INV_TIER_LABELS[k]+'</option>';
  });
  return h + '</select>';
}
// 品項清單管理下方的「耗材・散裝」區：欄位跟主要材料不一樣（一包幾個、剩幾包提醒），所以分開一張表
function renderInvSupplyItemList(items) {
  if (!items.length) return '';
  var isOpen = invItemGroupClosed.__supply === false;
  var h = '<div style="margin-top:22px;margin-bottom:10px">';
  h += '<div class="sec-label">🧺 耗材・散裝・只算成本 <span class="hint">（不進每週盤點表、核銷不扣庫存，課程成本照算）</span></div>';
  h += '<div class="grp-head" onclick="toggleInvItemGroup(\'__supply\')">';
  h += '<span class="arrow">'+(isOpen?'▼':'▶')+'</span><span class="name">🧺 耗材・散裝</span><span class="count">'+items.length+' 項</span></div>';
  if (isOpen) {
    var inStyle = 'background:var(--bg3);border:1px solid var(--border);color:var(--gold2);padding:3px 6px;border-radius:5px;font-size:13.5px;font-family:inherit';
    h += '<table style="margin-top:4px"><thead><tr><th>類別</th><th>品項名稱</th><th>單位</th><th>單位成本</th><th>盤法</th><th title="例：紙杯 1 串 50 個，就填 50、串">一包幾個</th><th>剩幾包提醒</th><th></th></tr></thead><tbody>';
    items.forEach(function(it) {
      var tier = invTierOf(it);
      var catSel = '<select style="'+inStyle+'" onchange="updateInvItemField('+it.id+',\'cat\',this.value)">';
      INV_CATS.forEach(function(c){ catSel += '<option value="'+c+'"'+(it.cat===c?' selected':'')+'>'+(INV_CAT_ICONS[c]||'📌')+' '+c+'</option>'; });
      catSel += '</select>';
      h += '<tr><td>'+catSel+'</td>';
      h += '<td><input class="in-num" style="width:100%;min-width:150px;text-align:left" value="'+it.name.replace(/"/g,'&quot;')+'" onchange="updateInvItemField('+it.id+',\'name\',this.value)"></td>';
      h += '<td><input class="in-num" style="width:56px" value="'+it.unit+'" onchange="updateInvItemField('+it.id+',\'unit\',this.value)"></td>';
      h += '<td><input class="in-num" type="number" min="0" step="any" style="width:72px" value="'+(it.cost != null && it.cost !== '' ? it.cost : '')+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'cost\',this.value)"></td>';
      h += '<td>'+invTierSelectHtml(it)+'</td>';
      if (tier === 'pack') {
        h += '<td style="white-space:nowrap">1 <input class="in-num" style="width:44px" value="'+invPackUnit(it).replace(/"/g,'&quot;')+'" onchange="updateInvItemField('+it.id+',\'packUnit\',this.value)"> ＝ '
           + '<input class="in-num" type="number" min="0" style="width:64px" placeholder="幾個" value="'+(it.packSize != null ? it.packSize : '')+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'packSize\',this.value)"> '+it.unit+'</td>';
        h += '<td style="white-space:nowrap"><input class="in-num" type="number" min="0" step="0.5" style="width:60px" value="'+(typeof it.packSafe === 'number' ? it.packSafe : 1)+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'packSafe\',this.value)"> '+invPackUnit(it)+'</td>';
      } else {
        h += '<td class="muted">—</td><td class="muted" style="white-space:nowrap">'+(tier === 'bulk' ? '點「快沒了」' : '不盤')+'</td>';
      }
      h += '<td><button class="btn btn-del btn-sm" onclick="delInvItem('+it.id+')">刪除</button></td></tr>';
    });
    h += '</tbody></table>';
  }
  return h + '</div>';
}
function toggleInvItemGroup(cat) {
  invItemGroupClosed[cat] = invItemGroupClosed[cat] === false ? true : false;
  renderInvItemList();
}

function renderInvItemList() {
  var el = document.getElementById('inv-item-list');
  var items = getInvItems();
  if (items.length === 0) { el.innerHTML = '<div class="empty">尚無品項，請於上方新增</div>'; return; }
  var sorted = sortInvItems(items).filter(function(it){ return invTierOf(it) === 'main'; });

  // 依分類分組顯示，組內順序沿用原本拖曳排出來的順序；
  // 換分類是用列上的「類別」下拉選單，拖曳只在同一組內調整順序。
  var byCat = {};
  sorted.forEach(function(it) {
    var c = it.cat || '其他';
    (byCat[c] = byCat[c] || []).push(it);
  });
  var catOrder = INV_CATS.slice();
  Object.keys(byCat).forEach(function(c){ if (catOrder.indexOf(c) === -1) catOrder.push(c); });

  var html = '<div class="hint" style="margin-bottom:10px">🖐 按住每一列左側的「⠿」拖曳，可調整同分類內的順序；換分類請用「類別」下拉選單</div>';

  catOrder.forEach(function(cat) {
    var catItems = byCat[cat];
    if (!catItems || !catItems.length) return;
    var isOpen = invItemGroupClosed[cat] === false;
    var arrow = isOpen ? '▼' : '▶';

    html += '<div style="margin-bottom:10px">';
    html += '<div class="grp-head" onclick="toggleInvItemGroup(\''+cat+'\')">';
    html += '<span class="arrow">'+arrow+'</span>';
    html += '<span class="name">'+(INV_CAT_ICONS[cat]||'📌')+' '+cat+'</span>';
    html += '<span class="count">'+catItems.length+' 項</span>';
    html += '</div>';

    if (isOpen) {
      html += '<table style="margin-top:4px"><thead><tr><th style="width:36px"></th><th>類別</th><th>品項名稱</th><th>圖片</th><th>單位</th><th>單位成本</th><th>盤法</th><th>售價</th><th>安全庫存量</th><th>預估週消耗</th><th></th></tr></thead><tbody>';
      catItems.forEach(function(it) {
        html += '<tr draggable="true" data-inv-id="'+it.id+'" '+
          'ondragstart="invHandleDragStart(event,'+it.id+')" '+
          'ondragend="invHandleDragEnd(event)" '+
          'ondragover="invHandleDragOver(event)" '+
          'ondrop="invHandleDrop(event,'+it.id+')" '+
          'style="cursor:grab">';
        html += '<td style="text-align:center;color:var(--text2);font-size:17px;user-select:none">⠿</td>';
        var catSel = '<select style="background:var(--bg3);border:1px solid var(--border);color:var(--gold2);padding:3px 6px;border-radius:5px;font-size:13.5px;cursor:pointer;outline:none;font-family:inherit" onchange="updateInvItemField('+it.id+',\'cat\',this.value)">';
        INV_CATS.forEach(function(c){
          catSel += '<option value="'+c+'"'+(it.cat===c?' selected':'')+'>'+(INV_CAT_ICONS[c]||'📌')+' '+c+'</option>';
        });
        catSel += '</select>';
        html += '<td>'+catSel+'</td>';
        html += '<td><input class="in-num" style="width:100%;text-align:left" value="'+it.name.replace(/"/g,'&quot;')+'" onchange="updateInvItemField('+it.id+',\'name\',this.value)"></td>';
        // 圖片欄
        var imgHtml = '<label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px">';
        if (it.cat === '顏料') {
          imgHtml = '<span class="muted">—</span>';   /* 2026-10-25 顏料不放照片（整包資料太大），見 app.js stripPaintPhotos */
        } else if (it.image) {
          imgHtml += '<img src="'+it.image+'" style="width:32px;height:32px;object-fit:cover;border-radius:4px;border:1px solid var(--border)" onclick="event.preventDefault();showInvImage('+it.id+')">';
          imgHtml += '<input type="file" accept="image/*" style="display:none" onchange="uploadInvImage('+it.id+',this)">';
          imgHtml += '</label>';
          imgHtml += ' <button class="btn btn-del btn-sm" style="min-height:26px;padding:2px 8px" title="移除圖片" onclick="removeInvImage('+it.id+')">✕</button>';
        } else {
          imgHtml += '<span style="font-size:18px">📷</span>';
          imgHtml += '<input type="file" accept="image/*" style="display:none" onchange="uploadInvImage('+it.id+',this)">';
          imgHtml += '</label>';
        }
        html += '<td>'+imgHtml+'</td>';
        html += '<td><input class="in-num" style="width:60px" value="'+it.unit+'" onchange="updateInvItemField('+it.id+',\'unit\',this.value)"></td>';
        html += '<td><input class="in-num" type="number" min="0" step="any" style="width:78px" placeholder="選填" value="'+(it.cost != null && it.cost !== '' ? it.cost : '')+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'cost\',this.value)" title="這個品項一個單位多少錢，用來算課程成本與毛利"></td>';
        html += '<td>'+invTierSelectHtml(it)+'</td>';
        html += '<td><input class="in-num" type="number" min="0" step="any" style="width:78px" placeholder="選填" value="'+(it.price != null && it.price !== '' ? it.price : '')+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'price\',this.value)" title="核銷加購時跟客人收的金額，選到這個品項會自動帶入。留空就維持手動填寫"></td>';
        html += '<td><input class="in-num" type="number" min="0" style="width:70px" value="'+it.safeStock+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'safeStock\',this.value)"></td>';
        html += '<td><input class="in-num" type="number" min="0" step="any" style="width:70px" placeholder="選填" value="'+(it.estUsage != null && it.estUsage !== '' ? it.estUsage : '')+'" onwheel="this.blur()" onchange="updateInvItemField('+it.id+',\'estUsage\',this.value)" title="還沒累積夠盤點資料前，先用這個數字算建議訂購量；累積滿 '+INV_MIN_USAGE_SAMPLES_FOR_FORECAST+' 週實際資料後自動改用真實消耗速度"></td>';
        html += '<td><button class="btn btn-del btn-sm" onclick="delInvItem('+it.id+')">刪除</button></td>';
        html += '</tr>';
      });
      html += '</tbody></table>';
    }
    html += '</div>';
  });

  html += renderInvSupplyItemList(sortInvItems(items).filter(function(it){ return invTierOf(it) !== 'main'; }));
  el.innerHTML = html;
  // 初始化觸控拖移：整個清單容器一起掛，拖曳判斷本來就是靠 data-inv-id 查表，
  // 不吃 DOM 結構，分成多個 tbody 也一樣能動。
  initTouchDrag(document.getElementById('inv-item-list'));
}

// ── 建議訂購量 ──────────────────────────────────────────
// 邏輯：訂完之後庫存要能撐過「安全庫存」+「未來4週預估消耗」。
// 未來4週預估消耗 = 近6週平均週消耗 × 4。
// 若消耗資料不足（從未盤點過消耗速度），則只補到安全庫存，並標註資料不足。
const INV_LOOKAHEAD_WEEKS = 4;
const INV_MIN_USAGE_SAMPLES_FOR_FORECAST = 4;

function computeWeeklyUsageStats(itemId, uptoWeekKey, lookbackWeeks) {
  var st = getInvStore();
  var allWeeks = Object.keys(st.weeks).filter(function(k){ return k <= uptoWeekKey; }).sort();
  if (allWeeks.length === 0) return { avg: null, samples: 0, values: [] };
  var n = lookbackWeeks || 6;
  var recent = allWeeks.slice(-1 * n);

  var usages = [];
  var prevWeekStock = null;
  recent.forEach(function(wk) {
    var rec = st.weeks[wk][itemId];
    if (!rec) return;
    var prevMon = new Date(wk + 'T00:00:00'); prevMon.setDate(prevMon.getDate()-7);
    var hadRestockThisWeek = getInvRestockQtyInRange(itemId, invFmtDate(prevMon), wk) > 0;
    if (hadRestockThisWeek) {
      var sSkip = computeCurrentStock(itemId, wk);
      if (sSkip !== null) prevWeekStock = sSkip;
      return;
    }
    if (typeof rec.used === 'number' && rec.used >= 0) {
      usages.push(rec.used);
    } else if (prevWeekStock !== null) {
      var stockNow = computeCurrentStock(itemId, wk);
      if (stockNow !== null) {
        var diff = prevWeekStock - stockNow;
        if (diff >= 0) usages.push(diff);
      }
    }
    var sNow = computeCurrentStock(itemId, wk);
    if (sNow !== null) prevWeekStock = sNow;
  });
  if (usages.length === 0) return { avg: null, samples: 0, values: [] };
  var sum = usages.reduce(function(a,b){ return a+b; }, 0);
  return { avg: sum / usages.length, samples: usages.length, values: usages };
}

function computeInvRestockStats(itemId, uptoWeekKey) {
  var end = new Date(uptoWeekKey + 'T00:00:00');
  end.setDate(end.getDate() + 7);
  var start = new Date(end);
  start.setDate(start.getDate() - 90);
  var fromKey = invFmtDate(start);
  var toKey = invFmtDate(end);
  var rows = listInvRestocks(fromKey, toKey).filter(function(r){ return String(r.itemId) === String(itemId); });
  var qtys = rows.map(function(r){ return r.qty; }).filter(function(q){ return q > 0; });
  if (qtys.length === 0) return { count90: 0, avgQty: null, monthlyCalls: 0 };
  var total = qtys.reduce(function(a,b){ return a+b; }, 0);
  return { count90: qtys.length, avgQty: total / qtys.length, monthlyCalls: qtys.length / 3 };
}

function computeOrderQty(itemId, weekKey, safeStock) {
  var curStock = computeCurrentStock(itemId, weekKey);
  var usageStats = computeWeeklyUsageStats(itemId, weekKey, 6);
  var avgUsage = usageStats.avg;
  var restockStats = computeInvRestockStats(itemId, weekKey);

  // 人工預估週消耗：實際盤點資料還沒累積夠之前的過渡值。
  // 累積滿 INV_MIN_USAGE_SAMPLES_FOR_FORECAST 週真實資料後，這個值自動退場，改用真實消耗速度。
  var itemRec = getInvItems().find(function(x){ return String(x.id) === String(itemId); });
  var estUsage = (itemRec && itemRec.estUsage != null && parseFloat(itemRec.estUsage) > 0) ? parseFloat(itemRec.estUsage) : null;
  var restockCycleWeeks = (itemRec && parseFloat(itemRec.restockCycleWeeks) > 0) ? parseFloat(itemRec.restockCycleWeeks) : null;

  if (curStock === null) {
    // 從未盤點過，無法判斷，不建議數字
    return { qty: null, basis: 'none', curStock: null };
  }
  if (restockCycleWeeks) {
    // 例如畫布：兩週訂一次，目標就是維持兩週庫存量，不再額外疊加 4 週預估。
    var cycleUsage = (usageStats.samples >= INV_MIN_USAGE_SAMPLES_FOR_FORECAST && avgUsage && avgUsage > 0) ? avgUsage : estUsage;
    var cycleTarget = cycleUsage ? (cycleUsage * restockCycleWeeks) : safeStock;
    var cycleQty = Math.max(0, Math.ceil(cycleTarget - curStock));
    return {
      qty: cycleQty,
      basis: cycleUsage ? (usageStats.samples >= INV_MIN_USAGE_SAMPLES_FOR_FORECAST ? 'forecast' : 'estimate') : 'safe-only',
      avgUsage: cycleUsage,
      samples: usageStats.samples,
      curStock: curStock,
      restockStats: restockStats
    };
  }
  if (usageStats.samples < INV_MIN_USAGE_SAMPLES_FOR_FORECAST && estUsage) {
    // 資料不足但老闆有填預估週消耗 → 先照預估值算，邏輯跟正式預測一樣
    var targetE = safeStock + estUsage * INV_LOOKAHEAD_WEEKS;
    var qtyE = Math.max(0, Math.ceil(targetE - curStock));
    return { qty: qtyE, basis: 'estimate', avgUsage: estUsage, samples: usageStats.samples, curStock: curStock, restockStats: restockStats };
  }
  if (usageStats.samples > 0 && usageStats.samples < INV_MIN_USAGE_SAMPLES_FOR_FORECAST) {
    var qtyLearn = Math.max(0, safeStock - curStock);
    return { qty: qtyLearn, basis: 'learning', avgUsage: avgUsage, samples: usageStats.samples, curStock: curStock, restockStats: restockStats };
  }
  if (!avgUsage || avgUsage <= 0) {
    // 沒有消耗速度資料，只補到安全庫存
    var qtySafe = Math.max(0, safeStock - curStock);
    return { qty: qtySafe, basis: 'safe-only', curStock: curStock, samples: usageStats.samples, restockStats: restockStats };
  }
  var target = safeStock + avgUsage * INV_LOOKAHEAD_WEEKS;
  var qty = Math.max(0, Math.ceil(target - curStock));
  return { qty: qty, basis: 'forecast', avgUsage: avgUsage, samples: usageStats.samples, curStock: curStock, restockStats: restockStats };
}

// ── 本週盤點表 ──────────────────────────────────────────
function renderInvWeekTable() {
  var items = getStockItems();
  var weekKey = invCurWeek;
  document.getElementById('inv-week-label').textContent = invWeekLabel(weekKey);
  var el = document.getElementById('inv-week-table');
  if (items.length === 0) {
    el.innerHTML = '<div class="empty">尚無品項，請先點「管理品項清單」新增</div>';
    return;
  }
  // 四大分類群組
  var INV_GROUPS = [
    { key: 'canvas', label: '🖼 畫布', cats: ['畫布'] },
    { key: 'board', label: '🪞 木板／玻璃', cats: ['框木板'] },
    { key: 'parts', label: '⚙️ 配件', cats: ['飾品配件'] },
    { key: 'paint', label: '🎨 顏料', cats: ['顏料'] },
    { key: 'gel', label: '💎 膠體', cats: ['樹脂','溶劑'] },
    { key: 'other', label: '📌 其他', cats: ['紙張','筆刷','包裝','清潔','印刷','其他'] }
  ];
  var sorted = sortInvItems(items);
  var html = '';

  INV_GROUPS.forEach(function(grp) {
    var grpItems = sorted.filter(function(it){ return grp.cats.indexOf(it.cat) !== -1; });
    if (grpItems.length === 0) return;

    // 群組展開狀態（預設展開）
    var isOpen = !invGroupClosed[grp.key];
    var arrow = isOpen ? '▼' : '▶';

    html += '<div style="margin-bottom:12px">';
    html += '<div onclick="toggleInvGroup(\''+grp.key+'\')" style="cursor:pointer;padding:10px 14px;background:rgba(201,168,76,0.08);border:1px solid rgba(201,168,76,0.2);border-radius:8px;display:flex;align-items:center;gap:10px;user-select:none">';
    html += '<span style="font-size:14.5px;color:var(--gold2)">'+arrow+'</span>';
    html += '<span style="font-size:16px;font-weight:600;color:var(--gold)">'+grp.label+'</span>';
    html += '<span style="font-size:13.5px;color:var(--text3);margin-left:4px">('+grpItems.length+' 項)</span>';
    html += '</div>';

    if (isOpen) {
      html += '<table style="table-layout:fixed;width:100%;margin-top:4px"><thead><tr>';
      html += '<th style="width:110px">目前庫存</th><th style="width:18%">品項</th><th style="width:44px">圖片</th><th style="width:50px">單位</th><th style="width:70px">安全庫存</th><th style="width:110px">本週用掉</th><th style="width:130px">庫存盤點登記</th><th>本週建議訂購量</th>';
      html += '</tr></thead><tbody>';

      grpItems.forEach(function(it) {
        var rec = getInvWeekRecord(it.id, weekKey) || {};

        // 目前庫存：基準盤點 －用掉 ＋進料。進貨一登記，這格立刻反映。
        var bd = computeStockBreakdown(it.id, weekKey);
        var curCell = invCurCellHtml(bd, rec, weekKey, it.safeStock);

        // 本週盤點的填寫時間——填了才顯示，讓人知道這數字是什麼時候數的
        var stockAtTxt = typeof rec.savedAt === 'number' ? invFmtDateTime(rec.savedAt) + (rec.by ? '・' + rec.by : '') : '';

        // 本週用掉：不用手動填，直接顯示系統自動核銷（銷課／扣課／加購扣的材料）的數字。
        var wkEndDate = new Date(weekKey + 'T00:00:00'); wkEndDate.setDate(wkEndDate.getDate() + 7);
        var autoQty = getInvAutoUsedQtyInRange(it.id, weekKey, invFmtDate(wkEndDate));

        var order = computeOrderQty(it.id, weekKey, it.safeStock);
        var orderHtml = buildOrderStatusHtml(order, it);

        html += '<tr>';
        var imgInline = it.image ? '<img src="'+it.image+'" style="width:32px;height:32px;object-fit:cover;border-radius:4px;border:1px solid var(--border);cursor:pointer" onclick="showInvImage('+it.id+')">' : '<span class="muted">—</span>';
        html += '<td id="inv-cur-'+it.id+'">'+curCell+'</td>';
        html += '<td>'+it.name+'</td>';
        html += '<td style="text-align:center">'+imgInline+'</td>';
        html += '<td class="muted">'+it.unit+'</td>';
        html += '<td class="muted">'+it.safeStock+'</td>';
        html += '<td id="inv-auto-'+it.id+'"><div style="font-size:16px;font-weight:600">'+(Math.round(autoQty*10)/10)+'</div>'
              + '<div class="muted" style="font-size:11px;margin-top:2px">銷課／扣課／加購自動核銷</div></td>';
        html += '<td><input class="in-num" type="number" min="0" id="inv-stock-'+it.id+'" value="'+(typeof rec.stock==='number'?rec.stock:'')+'" onwheel="this.blur()" onchange="autoSaveInvItem('+it.id+')">'
              + '<div class="muted" style="font-size:11px;margin-top:2px" id="inv-stockat-'+it.id+'">'+stockAtTxt+'</div></td>';
        html += '<td id="inv-status-'+it.id+'">'+orderHtml+'</td>';
        html += '</tr>';
      });
      html += '</tbody></table>';
    }
    html += '</div>';
  });

  el.innerHTML = html + renderInvSupplySection();
}

// ── 清除本週盤點資料（只清數字，品項不動）──────────────
function clearInvWeek() {
  var weekKey = invCurWeek;
  var label = invWeekLabel(weekKey);
  if (!confirm('確定要清除「' + label + '」填入的用量和實際庫存數字？\n（品項清單不受影響）')) return;
  var st = getInvStore();
  if (st.weeks[weekKey]) {
    tombstonePath('inventory.' + curStore.inventory + '.weeks.' + weekKey);
    delete st.weeks[weekKey];
  }
  save();
  renderInventory();
  alert(label + ' 的盤點數字已歸零，品項清單不受影響。');
}

// ── 單品項自動儲存（填完即存）──────────────────────────
// 統一產生「本週建議訂購量」徽章：紅(要訂)/黃(注意)/綠(無需訂購)/灰(尚未盤點)
// renderInvWeekTable、autoSaveInvItem、renderInvStats 都呼叫這個，避免三色邏輯散落各處。
function buildOrderStatusHtml(order, it) {
  if (order.basis !== 'safe-only' && order.basis !== 'forecast' && order.basis !== 'learning' && order.basis !== 'estimate') {
    return '<span class="muted">尚未盤點</span>';
  }
  if (order.qty > 0) {
    var usageNote = order.basis === 'forecast' ? ' <span class="muted">(週耗≈'+order.avgUsage.toFixed(1)+')</span>' : '';
    if (order.basis === 'estimate') usageNote = ' <span class="muted">(人工預估週耗 '+order.avgUsage+')</span>';
    if (order.basis === 'learning') usageNote = ' <span class="muted">(累積中 '+order.samples+'/'+INV_MIN_USAGE_SAMPLES_FOR_FORECAST+')</span>';
    return '<span class="badge" style="background:rgba(224,85,85,0.15);color:var(--red);border:1px solid rgba(224,85,85,0.3)">訂 '+order.qty+' '+it.unit+'</span>'+usageNote;
  }
  if (order.basis === 'learning') {
    return '<span class="badge b-gray">先累積資料</span> <span class="muted">('+order.samples+'/'+INV_MIN_USAGE_SAMPLES_FOR_FORECAST+')</span>';
  }
  var cautionLine = getInvCautionLine(it.safeStock);
  if (order.curStock !== null && order.curStock > it.safeStock && order.curStock <= cautionLine) {
    return '<span class="badge" style="background:rgba(224,158,77,0.15);color:#e09e4d;border:1px solid rgba(224,158,77,0.35)">⚠ 注意（注意線 '+cautionLine+' '+it.unit+'）</span>';
  }
  return '<span class="badge b-green">✓ 無需訂購</span>';
}

// 盤點時間戳（savedAt）只在「實際庫存數字有變動」時才更新。
// 若每次存檔都重蓋成現在時間，那麼這段期間登記的進貨會被誤判成「盤點前就已到貨」而被扣掉不算，
// 造成使用者只是改了「用掉量」，先前登記的進料卻無聲無息消失。
function invKeepSavedAt(prevRec, newStock) {
  if (prevRec && typeof prevRec.savedAt === 'number' && prevRec.stock === newStock) return prevRec.savedAt;
  return Date.now();
}

// 跟 invKeepSavedAt 同一個邏輯：數字沒變就不要洗掉原本盤點的人，
// 不然誰只是重新整理頁面路過，也會被誤記成是他改的。
function invKeepBy(prevRec, newStock) {
  if (prevRec && prevRec.stock === newStock) return prevRec.by || '';
  return (typeof ME !== 'undefined' && ME && ME.displayName) || '';
}

function autoSaveInvItem(itemId) {
  var weekKey = invCurWeek;
  var st = getInvStore();
  if (!st.weeks[weekKey]) st.weeks[weekKey] = {};
  var stockEl = document.getElementById('inv-stock-'+itemId);
  var stock = stockEl && stockEl.value !== '' ? parseFloat(stockEl.value) : null;
  var existingBefore = st.weeks[weekKey][itemId];
  var used = existingBefore && typeof existingBefore.used === 'number' ? existingBefore.used : null; // 本週用掉不再手動填，保留舊資料就好
  if (used === null && stock === null) {
    // 兩欄都清空時刪除該筆記錄
    tombstonePath('inventory.' + curStore.inventory + '.weeks.' + weekKey + '.' + itemId);
    delete st.weeks[weekKey][itemId];
  } else {
    st.weeks[weekKey][itemId] = { used: used, stock: stock, savedAt: invKeepSavedAt(existingBefore, stock), by: invKeepBy(existingBefore, stock) };
  }
  save();
  var rec = st.weeks[weekKey][itemId] || {};
  // 同步刷新本週盤點的時間戳
  var stockAtEl = document.getElementById('inv-stockat-'+itemId);
  if (stockAtEl) stockAtEl.textContent = typeof rec.savedAt === 'number' ? invFmtDateTime(rec.savedAt) + (rec.by ? '・' + rec.by : '') : '';
  // 即時更新建議訂購量
  var items = getInvItems();
  var it = items.find(function(x){ return x.id === itemId; });
  if (it) {
    var order = computeOrderQty(itemId, weekKey, it.safeStock);
    var statusEl = document.getElementById('inv-status-'+itemId);
    if (statusEl) {
      statusEl.innerHTML = buildOrderStatusHtml(order, it);
    }
    // 同步刷新「目前庫存」那一格
    var curEl = document.getElementById('inv-cur-'+itemId);
    if (curEl) {
      var b = computeStockBreakdown(itemId, weekKey);
      curEl.innerHTML = invCurCellHtml(b, rec, weekKey, it.safeStock);
    }
  }
  // 提示已存
  var hint = document.getElementById('inv-save-hint');
  if (hint) { hint.textContent = '✓ 已自動儲存'; hint.style.color = 'var(--green)'; setTimeout(function(){ hint.textContent = ''; }, 2000); }
}

function saveInvWeek() {
  var items = getStockItems();
  var weekKey = invCurWeek;
  var st = getInvStore();
  if (!st.weeks[weekKey]) st.weeks[weekKey] = {};
  var savedCount = 0;
  items.forEach(function(it) {
    var stockEl = document.getElementById('inv-stock-'+it.id);
    var stock = stockEl && stockEl.value !== '' ? parseFloat(stockEl.value) : null;
    var existing = st.weeks[weekKey][it.id];
    var used = existing && typeof existing.used === 'number' ? existing.used : null; // 本週用掉不再手動填，保留舊資料就好
    if (used === null && stock === null) return;
    st.weeks[weekKey][it.id] = {
      used: used,
      stock: stock,
      savedAt: invKeepSavedAt(existing, stock),
      by: invKeepBy(existing, stock)
    };
    savedCount++;
  });
  save();
  renderInventory();
  alert('已儲存 ' + savedCount + ' 筆本週盤點紀錄');
}

var invCountOCRRows = [];

function printInvBlankSheet() {
  var items = sortInvItems(getStockItems());
  if (items.length === 0) { alert('尚無品項，請先新增品項。'); return; }
  var storeName = {'flagship':'旗艦店','guotu':'國圖店'}[curStore.inventory];
  var weekKey = invCurWeek;

  // 版面：一欄 ROWS 列（類別標題也佔一列），兩欄一張 A4，列高固定讓整張紙填滿
  var ROWS = 27;
  var ROW_MM = 9.2;

  // 攤平成「行」：類別換了就插一列標題；編號照 items 順序，拍照回填靠它對品項
  var lines = [], lastCat = null;
  items.forEach(function(it, i) {
    if (it.cat !== lastCat) { lines.push({ head: it.cat || '其他' }); lastCat = it.cat; }
    lines.push({ it: it, no: i + 1 });
  });

  // 切成一欄一欄：標題不放在欄底，欄頂若不是標題就補上「（續）」
  var cols = [], cur = [], curCat = null;
  lines.forEach(function(ln) {
    if (ln.head) curCat = ln.head;
    if (cur.length === ROWS || (ln.head && cur.length === ROWS - 1)) { cols.push(cur); cur = []; }
    if (cur.length === 0 && !ln.head) cur.push({ head: curCat + '（續）' });
    cur.push(ln);
  });
  if (cur.length) cols.push(cur);
  if (cols.length % 2) cols.push([]);

  /* 2026-11-10 重排：品項靠左對齊（置中會參差不齊）、單位縮成小字放進填寫格右下角，
     填寫格因此變寬（常會寫 3+15 這種加總）；格線改細灰線，只有外框和填寫格左邊用深線。
     「編號」「實際庫存」兩個欄名不能改，拍照回填的提示靠這兩個詞。 */
  function row(ln) {
    if (!ln) return '<tr><td class="no"></td><td class="nm"></td><td class="qty"></td></tr>';
    if (ln.head) return '<tr class="grp"><td colspan="3">'+escAttr(ln.head)+'</td></tr>';
    var name = String(ln.it.name || '').replace(/\s+/g, ' ').trim();
    var len = name.replace(/[\x00-\xff]/g, '').length + name.replace(/[^\x00-\xff]/g, '').length * 0.55;
    var cls = len > 12 ? 'nm xs' : 'nm';   // 字級統一，只有特別長的才縮小換行
    // 尺寸（2F、30x30、40cm）和品名拆成兩小欄：尺寸靠右、品名靠左，整塊放在格子中間，
    // 這樣每列的尺寸尾巴和品名開頭都對在同一條線上。不是數字開頭的品名直接放品名那欄。
    var m = name.match(/^(\d[0-9A-Za-z.*×]*)\s*(.+)$/);
    var sz = m ? m[1] : '', tx = m ? m[2] : name;
    return '<tr><td class="no">'+ln.no+'</td><td class="'+cls+'"><div class="nw"><span class="sz">'+escAttr(sz)+'</span>'+
           '<span class="tx">'+escAttr(tx)+'</span></div></td>'+
           '<td class="qty"><span class="u">'+escAttr(ln.it.unit)+'</span></td></tr>';
  }

  function block(col) {
    var body = '';
    for (var i = 0; i < ROWS; i++) body += row(col[i]);   // 不足的補空白列，臨時品項可手寫
    return '<table><colgroup><col class="c1"><col class="c2"><col class="c3"></colgroup>'+
      '<thead><tr><th>編號</th><th>品項</th><th>實際庫存</th></tr></thead>'+
      '<tbody>'+body+'</tbody></table>';
  }

  var pagesHtml = '', pageCount = cols.length / 2;
  for (var p = 0; p < pageCount; p++) {
    pagesHtml += '<div class="sheet">'+
      '<div class="head"><div><div class="brand">Otto2 ARTCLUB・'+storeName+'</div><h1>庫存盤點表</h1></div>'+
      '<div class="meta"><span>週次 <b>'+invWeekLabel(weekKey)+'</b></span>'+
      '<span>盤點人<i class="ln"></i></span><span>日期<i class="ln"></i></span>'+
      (pageCount > 1 ? '<span class="pg">'+(p+1)+' / '+pageCount+'</span>' : '')+'</div></div>'+
      '<div class="cols">'+block(cols[p*2])+block(cols[p*2+1])+'</div>'+
      '</div>';
  }

  var css = '@page{size:A4 portrait;margin:10mm 9mm}'+
    '*{box-sizing:border-box}'+
    'body{font-family:"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;color:#111;background:#fff;margin:0;padding:16px;'+
      'font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.sheet{width:192mm;page-break-after:always}.sheet:last-child{page-break-after:auto}'+
    '.head{height:13mm;border-bottom:1.5pt solid #111;margin-bottom:3mm;display:flex;align-items:flex-end;justify-content:space-between;padding-bottom:1.8mm}'+
    '.brand{font-size:10px;color:#666;line-height:1;margin-bottom:1.2mm}'+
    'h1{font-size:21px;font-weight:700;margin:0;line-height:1;white-space:nowrap}'+
    '.meta{font-size:12.5px;color:#333;display:flex;align-items:flex-end;gap:7mm;white-space:nowrap;line-height:1}'+
    '.meta b{font-weight:600;color:#111;margin-left:1.5mm}'+
    '.ln{display:inline-block;width:26mm;border-bottom:.75pt solid #111;margin-left:2mm}'+
    '.pg{color:#666;font-size:11.5px}'+
    '.cols{display:flex;gap:7mm;align-items:flex-start}'+
    'table{width:100%;border-collapse:collapse;table-layout:fixed;border:1pt solid #111}'+
    'th,td{border:.5pt solid #b5b5b5;overflow:hidden;vertical-align:middle}'+
    'th{font-size:11.5px;font-weight:700;color:#111;height:7.5mm;text-align:center;border-bottom:1pt solid #111}'+   // 不用黑底白字：印表機沒開背景圖形時字會消失

        'td{height:'+ROW_MM+'mm}'+
    '.c1{width:11%}.c2{width:54%}.c3{width:35%}'+
    '.no{color:#777;font-size:11.5px;text-align:center}'+
    '.nm{font-weight:500;font-size:14px;line-height:1.15;padding:0 1.5mm}'+
    '.nw{display:flex;align-items:center;justify-content:center}'+
    '.sz{flex:0 0 12.5mm;text-align:right;margin-right:1.8mm;white-space:nowrap}'+
    '.tx{flex:0 0 27mm;text-align:left;word-break:break-all}'+
    '.nm.xs{font-size:12px}'+
    '.qty{border-left:1pt solid #111;text-align:right;vertical-align:bottom;padding:0 1.6mm 1mm 0}'+
    '.u{font-size:10px;color:#888;line-height:1}'+
    'tr.grp td{background:#e9e9e9;font-size:12.5px;font-weight:700;text-align:left;padding-left:3mm;border-top:1pt solid #111;border-bottom:1pt solid #111}'+
    '@media print{.noprint{display:none}body{padding:0}}';

  var html = '<!doctype html><html><head><meta charset="utf-8"><title>庫存盤點空白表</title>'+
    '<style>'+css+'</style></head><body>'+
    '<button class="noprint" onclick="window.print()" style="margin-bottom:12px;padding:8px 14px">列印</button>'+
    pagesHtml+'</body></html>';

  var w = window.open('', '_blank');
  if (!w) { alert('瀏覽器阻擋了列印視窗，請允許彈出視窗後再試一次。'); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
}

function parseInvCountOCRText(text) {
  var items = sortInvItems(getStockItems());
  var rows = [];
  var lines = (text || '').split(/\n+/).map(function(l){ return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  lines.forEach(function(line) {
    var nums = line.match(/\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 2) return;
    var code = parseInt(nums[0], 10);
    if (!code || code < 1 || code > items.length) return;
    var item = items[code - 1];
    var stock = parseFloat(nums[1]);
    var used = nums.length >= 3 ? parseFloat(nums[2]) : null;
    rows.push({ code: code, itemId: item.id, itemName: item.name, unit: item.unit, stock: stock, used: used, include: true, raw: line });
  });
  return rows;
}

function handleInvCountPhoto(event) {
  var file = event.target.files && event.target.files[0];
  var area = document.getElementById('inv-count-ocr-area');
  if (!file || !area) return;
  area.innerHTML = '<div class="info-box">🤖 Claude AI 讀取手寫盤點表中（約 10~20 秒）。數字會先進預覽表，確認後才回填。</div>';

  var items = sortInvItems(getStockItems());

  fileToOCRBase64(file, 1568).then(function(b64) {
    return claudeOCR([b64], 'countsheet');
  }).then(function(res) {
    var rows = [];
    (res.rows || []).forEach(function(r) {
      var code = parseInt(r.code, 10);
      if (!code || code < 1 || code > items.length) return;
      var stock = (r.stock === null || r.stock === undefined || r.stock === '') ? null : parseFloat(r.stock);
      var used = (r.used === null || r.used === undefined || r.used === '') ? null : parseFloat(r.used);
      if (stock === null && used === null) return; // 整列空白就跳過
      if (stock !== null && isNaN(stock)) stock = null;
      if (used !== null && isNaN(used)) used = null;
      if (stock === null && used === null) return;
      var item = items[code - 1];
      rows.push({ code: code, itemId: item.id, itemName: item.name, unit: item.unit,
        stock: stock !== null ? stock : 0, used: used, include: true,
        raw: 'AI讀到：編號'+code+'／庫存 '+(stock!==null?stock:'—')+'／用掉 '+(used!==null?used:'—') });
    });
    invCountOCRRows = rows;
    renderInvCountOCRPreview('（Claude AI 直接讀出結構化數字，無原始文字）');
  }).catch(function(aiErr) {
    // 備援：Tesseract（印刷體勉強可以，手寫成功率低）
    console.warn('Claude 盤點辨識失敗，改用備援 Tesseract：', aiErr);
    area.innerHTML = '<div class="info-box">⚠️ AI 服務暫時連不上（'+escAttr(aiErr.message)+'），改用備援辨識，準確度較低...</div>';
    return loadTesseractScript().then(function() {
      return window.Tesseract.recognize(file, 'chi_tra+eng');
    }).then(function(result) {
      var text = (result && result.data && result.data.text) || '';
      invCountOCRRows = parseInvCountOCRText(text);
      renderInvCountOCRPreview(text);
    }).catch(function(err) {
      area.innerHTML = '<div class="info-box" style="color:var(--red)">✗ 盤點照片辨識失敗：'+escAttr(err.message)+'。可以先印空白表，填寫時把「編號」和「實際庫存」的數字寫清楚再拍一次。</div>';
    });
  }).finally(function() {
    event.target.value = '';
  });
}

function renderInvCountOCRPreview(rawText) {
  var area = document.getElementById('inv-count-ocr-area');
  if (!area) return;
  if (!invCountOCRRows.length) {
    area.innerHTML = '<div class="info-box" style="color:var(--red)">沒有讀到可回填的盤點數字。建議列印空白表後，在每列寫清楚「編號」和「實際庫存」再拍照。</div>'+
      '<details style="font-size:13.5px;color:var(--text3)"><summary>查看讀到的文字</summary><pre style="white-space:pre-wrap">'+escAttr(rawText || '')+'</pre></details>';
    return;
  }
  var html = '<div class="info-box">已讀到 '+invCountOCRRows.length+' 筆。請檢查數字，取消勾選的列不會回填。</div>';
  html += '<table><thead><tr><th style="width:34px"></th><th>編號</th><th>品項</th><th style="width:110px">目前實際庫存</th><th style="width:110px">本週用掉</th><th>原始文字</th></tr></thead><tbody>';
  invCountOCRRows.forEach(function(r, idx) {
    html += '<tr>';
    html += '<td><input type="checkbox" '+(r.include?'checked':'')+' onchange="invCountOCRRows['+idx+'].include=this.checked"></td>';
    html += '<td>'+r.code+'</td><td>'+escAttr(r.itemName)+' <span class="muted">('+escAttr(r.unit)+')</span></td>';
    html += '<td><input class="in-num" type="number" min="0" step="any" value="'+r.stock+'" oninput="invCountOCRRows['+idx+'].stock=this.value!==\'\'?parseFloat(this.value):null"></td>';
    html += '<td><input class="in-num" type="number" min="0" step="any" value="'+(r.used!==null?r.used:'')+'" oninput="invCountOCRRows['+idx+'].used=this.value!==\'\'?parseFloat(this.value):null"></td>';
    html += '<td class="muted">'+escAttr(r.raw)+'</td></tr>';
  });
  html += '</tbody></table><div style="display:flex;gap:10px;margin-top:12px"><button class="btn btn-gold" onclick="applyInvCountOCRRows()">✓ 確認回填盤點表</button><button class="btn btn-outline btn-sm" onclick="document.getElementById(\'inv-count-ocr-area\').innerHTML=\'\';invCountOCRRows=[]">清除</button></div>';
  area.innerHTML = html;
}

function applyInvCountOCRRows() {
  var count = 0;
  invCountOCRRows.forEach(function(r) {
    if (!r.include || r.stock === null || isNaN(r.stock)) return;
    var stockEl = document.getElementById('inv-stock-'+r.itemId);
    var usedEl = document.getElementById('inv-used-'+r.itemId);
    if (stockEl) stockEl.value = r.stock;
    if (usedEl && r.used !== null && !isNaN(r.used)) usedEl.value = r.used;
    autoSaveInvItem(r.itemId);
    count++;
  });
  document.getElementById('inv-count-ocr-area').innerHTML = '';
  invCountOCRRows = [];
  renderInventory();
  alert('已回填並儲存 '+count+' 筆盤點資料。');
}

// ── 進貨登記 UI ─────────────────────────────────────────
var invRestockLogOpen = true; // 預設展開，刪除鍵一眼看得到

function toggleInvRestockLog() {
  invRestockLogOpen = !invRestockLogOpen;
  renderInvRestockLog();
}

function renderInvRestockItemSelect() {
  var sel = document.getElementById('inv-restock-item');
  if (!sel) return;
  var items = sortInvItems(getStockItems());
  var keepVal = sel.value;
  if (items.length === 0) {
    sel.innerHTML = '<option value="">請先到「管理品項清單」新增品項</option>';
    return;
  }
  sel.innerHTML = items.map(function(it){
    return '<option value="'+it.id+'">'+(INV_CAT_ICONS[it.cat]||'📌')+' '+it.name+'（'+it.unit+'）</option>';
  }).join('');
  if (keepVal && items.some(function(it){ return String(it.id) === keepVal; })) sel.value = keepVal;
}

function submitInvRestock() {
  var sel = document.getElementById('inv-restock-item');
  var dateEl = document.getElementById('inv-restock-date');
  var qtyEl = document.getElementById('inv-restock-qty');
  var noteEl = document.getElementById('inv-restock-note');
  var hint = document.getElementById('inv-restock-hint');

  var itemId = sel ? sel.value : '';
  var qty = qtyEl && qtyEl.value !== '' ? parseFloat(qtyEl.value) : null;
  var dateStr = dateEl && dateEl.value ? dateEl.value : invFmtDate(new Date());

  if (!itemId) { if (hint){ hint.textContent = '請先選品項'; hint.style.color = 'var(--red)'; } return; }
  if (!qty || qty <= 0) { if (hint){ hint.textContent = '請輸入大於 0 的進貨數量'; hint.style.color = 'var(--red)'; } return; }

  var items = getInvItems();
  var it = items.find(function(x){ return String(x.id) === String(itemId); });

  addInvRestock(itemId, qty, dateStr, noteEl ? noteEl.value : '');

  if (qtyEl) qtyEl.value = '';
  if (noteEl) noteEl.value = '';
  if (hint) {
    hint.textContent = '✓ 已登記：'+(it?it.name:'')+' +'+qty+(it?it.unit:'')+'（'+dateStr+'）目前庫存已更新';
    hint.style.color = 'var(--green)';
    setTimeout(function(){ hint.textContent = ''; }, 3000);
  }

  renderInventory(); // 目前庫存、警示燈、建議訂購量立刻反映這筆進貨
  if (invRestockLogOpen) renderInvRestockLog();
}

function removeInvRestock(dateKey, idx) {
  if (!confirm('確定要刪除這筆進貨紀錄嗎？這不會動到任何盤點資料。')) return;
  deleteInvRestock(dateKey, idx);
  renderInventory();
  renderInvRestockLog();
}

function renderInvRestockLog() {
  var wrap = document.getElementById('inv-restock-log');
  var toggleLabel = document.getElementById('inv-restock-toggle-label');
  if (!wrap) return;
  if (!invRestockLogOpen) {
    wrap.style.display = 'none';
    if (toggleLabel) toggleLabel.textContent = '顯示最近進貨明細';
    return;
  }
  wrap.style.display = 'block';
  if (toggleLabel) toggleLabel.textContent = '隱藏進貨明細';

  var items = getInvItems();
  var list = listInvRestocks(); // 全部明細，新到舊
  if (list.length === 0) {
    wrap.innerHTML = '<div class="empty">尚無進貨紀錄</div>';
    return;
  }
  var html = '<table><thead><tr><th>日期</th><th>品項</th><th>進貨數量</th><th>備註</th><th></th></tr></thead><tbody>';
  invRestockShown = {};
  list.forEach(function(r){ (invRestockShown[r.dateKey] = invRestockShown[r.dateKey] || [])[r.idx] = r.src });
  list.slice(0, 50).forEach(function(r) {
    var it = items.find(function(x){ return String(x.id) === String(r.itemId); });
    html += '<tr>';
    html += '<td>'+r.dateKey+'</td>';
    html += '<td>'+(it?it.name:'(已刪除品項#'+r.itemId+')')+'</td>';
    html += '<td><span style="color:var(--green);font-weight:600">+'+r.qty+(it?(' '+it.unit):'')+'</span></td>';
    html += '<td class="muted">'+(r.note||'—')+'</td>';
    html += '<td><button class="btn-sm btn-del" onclick="removeInvRestock(\''+r.dateKey+'\','+r.idx+')">刪除</button></td>';
    html += '</tr>';
  });
  html += '</tbody></table>';
  if (list.length > 50) html += '<div class="muted" style="margin-top:8px">僅顯示最近 50 筆，完整紀錄已全部保存在資料庫中。</div>';
  wrap.innerHTML = html;
}

// ── 批次登記：文字解析 ──────────────────────────────────
var batchRestockOpen = false;
var batchParsedRows = []; // {raw, code, qty, unit, matchedItemId, dateKey}

function toggleBatchRestockBox() {
  batchRestockOpen = !batchRestockOpen;
  var box = document.getElementById('batch-restock-box');
  var label = document.getElementById('batch-restock-toggle-label');
  if (box) box.style.display = batchRestockOpen ? 'block' : 'none';
  if (label) label.textContent = batchRestockOpen ? '收合' : '展開';
  var dateEl = document.getElementById('batch-restock-date');
  if (dateEl && !dateEl.value) dateEl.value = invFmtDate(new Date());
}

// 中文數字（一～九十九）轉阿拉伯數字，給「木框要五個」這種沒寫阿拉伯數字的格式用
var CN_NUM_MAP = {'零':0,'〇':0,'一':1,'二':2,'兩':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};
function cnNumToInt(s) {
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (s.length === 1 && CN_NUM_MAP[s] !== undefined) return CN_NUM_MAP[s];
  if (s === '十') return 10;
  var m = s.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/);
  if (m) {
    var tens = m[1] ? CN_NUM_MAP[m[1]] : 1;
    var ones = m[2] ? CN_NUM_MAP[m[2]] : 0;
    return tens*10 + ones;
  }
  return null;
}

// 解析單行文字，回傳 {raw, code, qty, unit}；qty 解析不出來時為 null（需人工填）
function parseRestockLine(line) {
  line = line.trim();
  if (!line) return null;

  // 格式A：代號-數量單位，例如「4F-20張」「30P-3張」
  var mA = line.match(/^([A-Za-z0-9]+)[\s\-－:：—]+(\d+(?:\.\d+)?)\s*([\u4e00-\u9fa5A-Za-z]{0,4})\s*$/);
  if (mA) {
    return { raw: line, code: mA[1], qty: parseFloat(mA[2]), unit: mA[3] || '' };
  }

  // 格式B：自由文字＋中文或阿拉伯數字＋單位，例如「木框要五個」「白色顏料3瓶」
  var mB = line.match(/([一二三四五六七八九十]+|\d+(?:\.\d+)?)\s*(個|支|片|塊|組|份|張|瓶|包|捲|盒|台|罐|條)/);
  if (mB) {
    var qty = cnNumToInt(mB[1]);
    if (qty !== null) {
      var codeGuess = line.replace(mB[0], '').replace(/[,，。.]/g, ' ').trim();
      return { raw: line, code: codeGuess || line, qty: qty, unit: mB[2] };
    }
  }

  return { raw: line, code: line, qty: null, unit: '' };
}

// 用代號去比對現有品項清單：先試完全比對（去空白/底線/破折號後相同），再試互相包含
function normalizeCodeStr(s) {
  return (s || '').toUpperCase().replace(/[\s\-－_]/g, '');
}
function matchItemByCode(items, code) {
  var nc = normalizeCodeStr(code);
  if (!nc) return null;
  var exact = items.find(function(it){ return normalizeCodeStr(it.name) === nc; });
  if (exact) return exact;
  var sub = items.find(function(it){
    var nn = normalizeCodeStr(it.name);
    return nn.indexOf(nc) !== -1 || nc.indexOf(nn) !== -1;
  });
  return sub || null;
}

function parseBatchRestockText() {
  var textEl = document.getElementById('batch-restock-text');
  var dateEl = document.getElementById('batch-restock-date');
  var text = textEl ? textEl.value : '';
  var defaultDate = (dateEl && dateEl.value) ? dateEl.value : invFmtDate(new Date());
  var items = getInvItems();

  var lines = text.split('\n').map(function(l){ return l.trim(); }).filter(function(l){ return l; });
  if (lines.length === 0) {
    alert('請先貼上文字內容');
    return;
  }

  batchParsedRows = lines.map(function(line) {
    var parsed = parseRestockLine(line);
    if (!parsed) return null;
    var matched = matchItemByCode(items, parsed.code);
    return {
      raw: parsed.raw,
      codeGuess: parsed.code,
      qty: parsed.qty,
      unit: parsed.unit,
      matchedItemId: matched ? matched.id : '',
      dateKey: defaultDate,
      include: true
    };
  }).filter(Boolean);

  renderBatchRestockPreview();
}

function renderBatchRestockPreview() {
  var wrap = document.getElementById('batch-restock-preview');
  if (!wrap) return;
  if (batchParsedRows.length === 0) {
    wrap.innerHTML = '';
    return;
  }
  var items = sortInvItems(getStockItems());
  var itemOptions = '<option value="">— 未對應，請手動選 —</option>' + items.map(function(it){
    return '<option value="'+it.id+'">'+(INV_CAT_ICONS[it.cat]||'📌')+' '+it.name+'（'+it.unit+'）</option>';
  }).join('');

  var html = '<div class="info-box">請檢查每一行解析結果，品項對不對、數量對不對，確認沒問題再按下方「確認登記」。沒被勾選的行不會被登記。</div>';
  html += '<table><thead><tr><th style="width:34px"></th><th>原始文字</th><th style="width:220px">對應品項</th><th style="width:90px">數量</th><th style="width:120px">日期</th></tr></thead><tbody>';
  batchParsedRows.forEach(function(row, idx) {
    html += '<tr>';
    html += '<td><input type="checkbox" '+(row.include?'checked':'')+' onchange="batchParsedRows['+idx+'].include=this.checked"></td>';
    html += '<td class="muted">'+row.raw+'</td>';
    html += '<td><select onchange="batchParsedRows['+idx+'].matchedItemId=this.value">' +
      itemOptions.replace('value="'+row.matchedItemId+'"', 'value="'+row.matchedItemId+'" selected') + '</select></td>';
    html += '<td><input type="number" class="in-num" value="'+(row.qty!==null?row.qty:'')+'" min="0" step="any" onwheel="this.blur()" oninput="batchParsedRows['+idx+'].qty=this.value!==\'\'?parseFloat(this.value):null"></td>';
    html += '<td><input type="date" value="'+row.dateKey+'" onchange="batchParsedRows['+idx+'].dateKey=this.value"></td>';
    html += '</tr>';
  });
  html += '</tbody></table>';
  html += '<button class="btn btn-gold" style="margin-top:14px" onclick="confirmBatchRestock()">✓ 確認登記以上項目</button>';
  wrap.innerHTML = html;
}

function confirmBatchRestock() {
  var toSave = batchParsedRows.filter(function(r){ return r.include; });
  var problems = toSave.filter(function(r){ return !r.matchedItemId || !r.qty || r.qty <= 0; });
  if (problems.length > 0) {
    if (!confirm('有 '+problems.length+' 行沒選品項或數量無效，這些行會被跳過，其他正常的行繼續登記，確定要送出嗎？')) return;
  }
  var savedCount = 0;
  toSave.forEach(function(r) {
    if (!r.matchedItemId || !r.qty || r.qty <= 0) return;
    addInvRestock(r.matchedItemId, r.qty, r.dateKey, '批次登記：'+r.raw);
    savedCount++;
  });
  batchParsedRows = [];
  document.getElementById('batch-restock-text').value = '';
  document.getElementById('batch-restock-preview').innerHTML = '';
  renderInventory();
  if (invRestockLogOpen) renderInvRestockLog();
  alert('已登記 '+savedCount+' 筆進貨紀錄');
}

// ── Claude AI 影像辨識（主力）────────────────────────────
// 走 Railway 上的 LINE Bot 後端 /api/ocr，用 Claude 視覺模型讀照片，
// 收據、淘寶截圖（簡體字）、手寫盤點表都讀得懂。
// Tesseract 降級為備援：AI 服務連不上時才啟用。
var OCR_API_URL = 'https://line-ai-helper-production.up.railway.app/api/ocr';

// 照片先在瀏覽器端縮到長邊 1568px、JPEG 85%，
// 上傳量從好幾 MB 降到幾百 KB，辨識速度快、也不會撞到 API 的圖片大小上限。
function fileToOCRBase64(file, maxSide) {
  maxSide = maxSide || 1568;
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    reader.onerror = function(){ reject(new Error('照片讀取失敗')); };
    reader.onload = function(e) {
      var img = new Image();
      img.onerror = function(){ reject(new Error('照片格式無法解析')); };
      img.onload = function() {
        var w = img.width, h = img.height;
        if (w > maxSide || h > maxSide) {
          var ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.round(w * ratio); h = Math.round(h * ratio);
        }
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// mode: 'receipt'（記帳收據/購物截圖）或 'countsheet'（手寫盤點表）
function claudeOCR(base64List, mode) {
  var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timer = ctl ? setTimeout(function(){ ctl.abort(); }, 90000) : null;
  return fetch(OCR_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: mode, images: base64List }),
    signal: ctl ? ctl.signal : undefined
  }).then(function(r) {
    if (timer) clearTimeout(timer);
    if (!r.ok) throw new Error('AI 服務回應 ' + r.status);
    return r.json();
  }).then(function(j) {
    if (j.error) throw new Error(j.error);
    return j;
  }).catch(function(err) {
    if (timer) clearTimeout(timer);
    if (err.name === 'AbortError') throw new Error('AI 辨識逾時（90秒）');
    throw err;
  });
}

// ── 截圖 OCR（瀏覽器端備援，無需金鑰）─────────────────
var tesseractLoaded = false;
function loadTesseractScript() {
  return new Promise(function(resolve, reject) {
    if (tesseractLoaded && window.Tesseract) { resolve(); return; }
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = function(){ tesseractLoaded = true; resolve(); };
    s.onerror = function(){ reject(new Error('OCR 函式庫載入失敗，請檢查網路連線')); };
    document.head.appendChild(s);
  });
}

function handleBatchRestockImage(event) {
  var file = event.target.files && event.target.files[0];
  var statusEl = document.getElementById('batch-ocr-status');
  if (!file) return;
  if (statusEl) { statusEl.textContent = '⏳ 載入辨識引擎中（第一次使用會比較久）...'; statusEl.style.color = 'var(--gold2)'; }

  loadTesseractScript().then(function() {
    if (statusEl) statusEl.textContent = '⏳ 辨識中，請稍候...';
    return window.Tesseract.recognize(file, 'chi_tra+eng');
  }).then(function(result) {
    var text = (result && result.data && result.data.text) || '';
    var textEl = document.getElementById('batch-restock-text');
    if (textEl) {
      textEl.value = (textEl.value ? textEl.value + '\n' : '') + text.trim();
    }
    if (statusEl) {
      statusEl.textContent = '✓ 辨識完成，請務必檢查下方文字是否正確（OCR 不保證 100% 準確），確認無誤再按「解析文字」';
      statusEl.style.color = 'var(--green)';
    }
  }).catch(function(err) {
    if (statusEl) { statusEl.textContent = '✗ 辨識失敗：' + err.message + '（你仍可以直接手動把文字打進下面的文字框）'; statusEl.style.color = 'var(--red)'; }
  });
}

// ── 統計與警示 ──────────────────────────────────────────
// 安全庫存的「注意」緩衝線：安全庫存的1.3倍（無條件捨去）。
// 用捨去而不是進位，是因為安全庫存很小（1~3）時，30%緩衝根本不到1罐，
// 這種小數量品項就不該有注意區間，直接維持「夠/不夠」二分就好；
// 安全庫存較大時（例如20），才會出現有意義的緩衝區間。
function getInvCautionLine(safeStock) {
  return Math.floor(safeStock * 1.3);
}

// 把所有品項依目前庫存狀況分成三層，回傳 {lowStock, caution, runningOut}
// 這是共用邏輯：renderInvSummaryBar（大字摘要）跟 renderInvAlerts（詳細清單）都呼叫這個，
// 確保兩處顯示的數字永遠一致，不會出現「摘要寫3項要訂貨，下面清單卻列出4項」這種對不上的情況。
function classifyInvItems() {
  var items = getStockItems();
  var weekKey = invCurWeek;
  var lowStock = [];
  var caution = [];
  var runningOut = [];

  items.forEach(function(it) {
    var curStock = computeCurrentStock(it.id, weekKey);
    if (curStock === null) return;
    var order = computeOrderQty(it.id, weekKey, it.safeStock);

    if (curStock <= it.safeStock) {
      if (order.qty !== null && order.qty > 0) lowStock.push({ item: it, stock: curStock, order: order });
      return;
    }
    if (order.qty !== null && order.qty > 0) {
      runningOut.push({ item: it, stock: curStock, order: order });
      return;
    }
    var cautionLine = getInvCautionLine(it.safeStock);
    if (curStock <= cautionLine) {
      caution.push({ item: it, stock: curStock, cautionLine: cautionLine });
    }
  });

  return { lowStock: lowStock, caution: caution, runningOut: runningOut };
}

// 大字摘要列：放在頁面最上面，平時也會顯示（包含全部是0的時候），
// 讓人三秒內確認「現在有沒有事要處理」，不用往下捲去看清單。
function renderInvSummaryBar() {
  var el = document.getElementById('inv-summary-bar');
  if (!el) return;
  var c = classifyInvItems();
  var items = getStockItems();

  function block(label, count, colorVar) {
    var color = count > 0 ? colorVar : 'var(--text3)';
    return '<div style="flex:1;min-width:110px;background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:14px 16px;text-align:center">' +
      '<div style="font-size:28px;font-weight:700;color:'+color+'">'+count+'</div>' +
      '<div style="font-size:13.5px;color:var(--text3);margin-top:2px">'+label+'</div>' +
      '</div>';
  }

  var html = '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">';
  html += block('🚨 要訂貨', c.lowStock.length, 'var(--red)');
  html += block('⚠️ 注意', c.caution.length, 'var(--gold2)');
  html += block('📉 建議訂購', c.runningOut.length, 'var(--gold2)');
  html += block('📦 在管品項', items.length, 'var(--text2)');
  html += '</div>';
  el.innerHTML = html;
}

function renderInvAlerts() {
  var c = classifyInvItems();
  var items = getStockItems();
  var lowStock = c.lowStock, caution = c.caution, runningOut = c.runningOut;

  var el = document.getElementById('inv-alert-area');
  if (lowStock.length === 0 && caution.length === 0 && runningOut.length === 0) {
    el.innerHTML = '';
    return;
  }

  // 依類別排序（照畫布→框木板→...的固定順序），同類別放一起，訂貨時照分類處理比較順手
  function byCat(a, b) {
    var ca = INV_CATS.indexOf(a.item.cat); if (ca === -1) ca = 999;
    var cb = INV_CATS.indexOf(b.item.cat); if (cb === -1) cb = 999;
    return ca - cb;
  }
  lowStock.sort(byCat);
  caution.sort(byCat);
  runningOut.sort(byCat);

  // 同一層級的清單依類別分段，每段前面放一個類別小標題，段內只放精簡的一行文字
  function renderGroupedList(list, badgeStyle, lineFn) {
    var out = '';
    var lastCat = null;
    list.forEach(function(x) {
      if (x.item.cat !== lastCat) {
        if (lastCat !== null) out += '</div>';
        lastCat = x.item.cat;
        out += '<div style="margin:10px 0 6px;font-size:13.5px;color:var(--text3)">'+(INV_CAT_ICONS[lastCat]||'📌')+' '+lastCat+'</div>';
        out += '<div style="display:flex;flex-wrap:wrap;gap:8px">';
      }
      out += '<span class="badge" style="'+badgeStyle+'">'+lineFn(x)+'</span>';
    });
    if (lastCat !== null) out += '</div>';
    return out;
  }

  var html = '<div class="card" style="border-color:rgba(224,85,85,0.3)">';
  html += '<div class="card-title" style="color:var(--red)">🚨 庫存要注意</div>';

  if (lowStock.length > 0) {
    html += '<div style="margin-bottom:0;font-size:14.5px;color:var(--text2)">已低於安全庫存，本週要訂貨：</div>';
    html += renderGroupedList(lowStock, 'background:rgba(224,85,85,0.15);color:var(--red);border:1px solid rgba(224,85,85,0.3)', function(x) {
      return x.item.name+'：剩 '+x.stock+' '+x.item.unit+' → 建議訂 '+x.order.qty+' '+x.item.unit;
    });
  }

  if (caution.length > 0) {
    html += '<div style="margin:14px 0 0;font-size:14.5px;color:var(--text2)">還沒低於安全庫存，但已經逼近，可以提早留意：</div>';
    html += renderGroupedList(caution, 'background:rgba(224,158,77,0.15);color:#e09e4d;border:1px solid rgba(224,158,77,0.35)', function(x) {
      return x.item.name+'：剩 '+x.stock+' '+x.item.unit+'（安全庫存 '+x.item.safeStock+'，注意線 '+x.cautionLine+'）';
    });
  }

  if (runningOut.length > 0) {
    html += '<div style="margin:14px 0 0;font-size:14.5px;color:var(--text2)">目前還在安全庫存之上，但照消耗速度，建議這週順便訂一些：</div>';
    html += renderGroupedList(runningOut, 'background:rgba(201,168,76,0.12);color:var(--gold2);border:1px solid rgba(201,168,76,0.25)', function(x) {
      return x.item.name+'：剩 '+x.stock+' '+x.item.unit+' → 建議訂 '+x.order.qty+' '+x.item.unit;
    });
  }

  html += '</div>';
  el.innerHTML = html;
}

// ── 未來材料短缺預警 ──────────────────────────────────────
// 跟核銷時扣庫存（booking.js 的 consumeInvForBooking）共用同一份材料配方
// S.recipes，差別是這裡完全唯讀：只加總「未來 N 天已經約進來、還沒取消
// 的預約」會需要多少材料，跟目前庫存比對，不會寫 autoUsed、不會 save()。
// 配方的品項 id 是照旗艦店材料表建的（recipe.js 寫死 RC_STORE='flagship'），
// 所以這裡固定抓旗艦店庫存，不看目前 UI 選的是哪家店，避免國圖店 id 對不起來。
var SHORTAGE_FC_DAYS = 7;
/* 國圖未來幾天的預約，一天問一次伺服器，記一分鐘 */
var _gtFc = { at: 0, list: null };
async function invGtUpcoming(dates) {
  if (_gtFc.list && Date.now() - _gtFc.at < 60000) return _gtFc.list;
  var days = await Promise.all(dates.map(function(d){ return staffApi('/staff/guotu', { op: 'get', date: d.replace(/\//g, '-') }) }));
  var out = {};
  for (var i = 0; i < days.length; i++) {
    if (!days[i] || !days[i].ok) throw new Error((days[i] && days[i].error) || '國圖預約讀取失敗');
    var l = (days[i].day && days[i].day.list) || {};
    for (var k in l) if (!l[k].cancelledAt && !l[k].checkout) out[k] = { date: dates[i], items: await window.bkGt.parse(l[k]) };
  }
  _gtFc = { at: Date.now(), list: out };
  return out;
}
async function computeUpcomingShortages(days, inStore) {
  var gt = inStore === 'guotu';
  days = days || SHORTAGE_FC_DAYS;
  var fmt = function(d){ var p=function(n){return String(n).padStart(2,"0")};
    return d.getFullYear()+"/"+p(d.getMonth()+1)+"/"+p(d.getDate()) };
  var start = new Date(); start.setHours(0,0,0,0);
  var dates = [], dateSet = {};
  for (var i=0;i<days;i++){ var d=new Date(start); d.setDate(d.getDate()+i);
    var f=fmt(d); dates.push(f); dateSet[f]=true; }

  var all;
  try {
    // 今日排課（booking.js 的 bkLoad）剛抓過的話直接用那份，不重複下載整包預約
    var snap = window.bkBookingsSnap;
    if (gt) all = await invGtUpcoming(dates);
    else if (snap && Date.now() - snap.at < 30000) all = snap.all;
    else {
      /* 只跟伺服器拿（預約資料庫不開放直接讀）。沒讀到要講，不能算成「沒有預約、材料都夠」 */
      if (typeof window.bkFetchAll === 'function') all = await window.bkFetchAll();
      if (!all) throw new Error('預約資料沒讀到');
    }
  } catch(e){ return { error: e.message||"讀取預約失敗", dates:dates, shortages:[], bookingCount:0, missCourses:[] }; }
  all = all || {};

  var bookings = Object.keys(all).map(function(k){ var o=all[k]; o.id=k; return o })
    .filter(function(b){ return dateSet[b.date] && b.status!=="cancelled" && b.status!=="expired"; });

  var recipes = S.recipes || {};
  var pool = {}; // materialId -> {qty, bookingIds:{}}
  var missCourses = {};
  bookings.forEach(function(b){
    (b.items||[]).forEach(function(it){
      if (!it || !it.name) return;
      var name=String(it.name).trim(), spec=String(it.spec||"").trim();
      var ck = name+(spec?"|"+spec:"");
      var r = recipes[ck]||recipes[name];
      if (!r || !r.items || !r.items.length){ missCourses[ck]=true; return; }
      var n = +it.qty||1, seenGrp = {};
      r.items.forEach(function(row){
        if (row.grp){ if (seenGrp[row.grp]) return; seenGrp[row.grp]=true; }
        if (!pool[row.id]) pool[row.id] = { qty:0, bookingIds:{} };
        pool[row.id].qty += (+row.qty||0)*n;
        pool[row.id].bookingIds[b.id]=true;
      });
    });
  });

  if (gt) {   /* 換成國圖自己的品項；還沒對好的不列，下面的對照區會提醒 */
    var own = {};
    Object.keys(pool).forEach(function(id){
      var t = invGtTarget(id); if (!t || t === 'skip') return;
      if (!own[t]) own[t] = { qty: 0, bookingIds: {} };
      own[t].qty += pool[id].qty; Object.assign(own[t].bookingIds, pool[id].bookingIds);
    });
    pool = own;
  }
  var st = getInvStoreByName(gt ? "guotu" : "flagship");
  var byId = {}; (st.items||[]).forEach(function(m){ byId[m.id]=m });
  var round1 = function(n){ return Math.round(n*10)/10 };
  var shortages = [];
  Object.keys(pool).forEach(function(id){
    var m = byId[id]; if (!m || (gt && m.noStock)) return;
    var need = pool[id].qty;
    var cur = invWith(gt ? 'guotu' : 'flagship', function(){ return computeCurrentStock(id, invCurWeek) });
    if (cur==null) return; /* 從沒盤點過，沒有基準可以比，不列入 */
    var short = need-cur;
    if (short>0) shortages.push({ id:id, name:m.name, unit:m.unit, cat:m.cat,
      need:round1(need), current:round1(cur), short:round1(short),
      orderQty: Math.ceil(short + (+m.safeStock||0)),
      bookingCount:Object.keys(pool[id].bookingIds).length });
  });
  shortages.sort(function(a,b){ return b.short-a.short });
  return { dates:dates, bookingCount:bookings.length, shortages:shortages, missCourses:Object.keys(missCourses) };
}
window.computeUpcomingShortages = computeUpcomingShortages;

async function renderInvShortageForecast() {
  var el = document.getElementById("inv-shortage-forecast");
  if (!el) return;
  el.innerHTML = '<div class="card"><div class="card-title">📦 '+(curStore.inventory==='guotu'?'國圖':'旗艦')+'未來備料預警</div>'+
    '<div style="font-size:13.5px;color:var(--text3)">讀取未來預約中…</div></div>';
  var fcStore = curStore.inventory;
  var r = await computeUpcomingShortages(SHORTAGE_FC_DAYS, fcStore);
  if (fcStore !== curStore.inventory) return; /* 等待期間切到另一間店了 */
  el = document.getElementById("inv-shortage-forecast"); if (!el) return; /* 等待期間可能切頁了 */
  var rangeTxt = r.dates && r.dates.length ? r.dates[0].slice(5)+"～"+r.dates[r.dates.length-1].slice(5) : "";
  if (r.error){
    el.innerHTML = '<div class="card" style="border-color:rgba(224,85,85,0.3)">'+
      '<div class="card-title" style="color:var(--red)">📦 '+(curStore.inventory==='guotu'?'國圖':'旗艦')+'未來備料預警</div>'+
      '<div style="font-size:13.5px;color:var(--text2)">讀取未來 '+SHORTAGE_FC_DAYS+' 天預約失敗：'+r.error+'</div></div>';
    return;
  }
  if (!r.shortages.length){
    el.innerHTML = '<div class="card"><div class="card-title">📦 '+(curStore.inventory==='guotu'?'國圖':'旗艦')+'未來備料預警（'+rangeTxt+'，共 '+r.bookingCount+' 組預約）</div>'+
      '<div style="font-size:13.5px;color:var(--text3)">目前庫存足夠應付未來 '+SHORTAGE_FC_DAYS+' 天已經約進來的課程，沒有材料短缺。</div></div>';
    return;
  }
  function byCat(a,b){
    var ca=INV_CATS.indexOf(a.cat); if (ca===-1) ca=999;
    var cb=INV_CATS.indexOf(b.cat); if (cb===-1) cb=999;
    return ca-cb;
  }
  r.shortages.sort(byCat);
  var html = '<div class="card" style="border-color:rgba(224,85,85,0.3)">';
  html += '<div class="card-title" style="color:var(--red)">📦 '+(curStore.inventory==='guotu'?'國圖':'旗艦')+'未來備料預警（'+rangeTxt+'，共 '+r.bookingCount+' 組預約）</div>';
  html += '<div style="font-size:14.5px;color:var(--text2);margin-bottom:8px">照未來 '+SHORTAGE_FC_DAYS+' 天已約進來的課程加總，這些材料不夠用：</div>';
  var lastCat = null;
  r.shortages.forEach(function(x){
    if (x.cat!==lastCat){
      if (lastCat!==null) html += '</div>';
      lastCat = x.cat;
      html += '<div style="margin:10px 0 6px;font-size:13.5px;color:var(--text3)">'+(INV_CAT_ICONS[lastCat]||'📌')+' '+(lastCat||'未分類')+'</div>';
      html += '<div style="display:flex;flex-wrap:wrap;gap:8px">';
    }
    html += '<span class="badge" style="background:rgba(224,85,85,0.15);color:var(--red);border:1px solid rgba(224,85,85,0.3)">'+
      x.name+'：需要 '+x.need+' '+x.unit+'，現有 '+x.current+' '+x.unit+' → 還差 '+x.short+' '+x.unit+
      '（'+x.bookingCount+' 組預約用到）→ 建議訂 '+x.orderQty+' '+x.unit+'</span>';
  });
  if (lastCat!==null) html += '</div>';
  if (r.missCourses.length){
    html += '<div style="margin-top:12px;font-size:12.5px;color:var(--text3)">這些課程/規格還沒設定材料配方，沒有算進去：'+r.missCourses.join('、')+'</div>';
  }
  html += '</div>';
  el.innerHTML = html;
}

function renderInvStats() {
  var items = getStockItems();
  var weekKey = invCurWeek;
  var st = getInvStore();
  var allWeeks = Object.keys(st.weeks).sort();

  var el = document.getElementById('inv-stats-area');
  if (items.length === 0) { el.innerHTML = '<div class="empty">尚無品項資料</div>'; return; }

  var totalItems = items.length;
  var lowCount = 0, cautionCount = 0;
  items.forEach(function(it){
    var s = computeCurrentStock(it.id, weekKey);
    if (s === null) return;
    if (s <= it.safeStock) lowCount++;
    else if (s <= getInvCautionLine(it.safeStock)) cautionCount++;
  });

  var html = '<div class="stat-grid">';
  html += '<div class="stat-card"><div class="lbl">品項總數</div><div class="val">'+totalItems+'</div></div>';
  html += '<div class="stat-card"><div class="lbl">已累積盤點週數</div><div class="val">'+allWeeks.length+'</div></div>';
  html += '<div class="stat-card"><div class="lbl">目前低於安全庫存</div><div class="val" style="color:'+(lowCount>0?'var(--red)':'var(--gold2)')+'">'+lowCount+'</div></div>';
  html += '<div class="stat-card"><div class="lbl">目前需要注意</div><div class="val" style="color:'+(cautionCount>0?'#e09e4d':'var(--gold2)')+'">'+cautionCount+'</div></div>';
  html += '</div>';

  // 各品項消耗趨勢表
  html += '<table><thead><tr><th>類別</th><th>品項</th><th style="width:44px">圖片</th><th>目前庫存</th><th>安全庫存</th><th>近6週平均週消耗</th><th>近90天叫貨</th><th>預估還能撐</th><th>本週建議訂購量</th></tr></thead><tbody>';
  sortInvItems(items).forEach(function(it) {
    var curStock = computeCurrentStock(it.id, weekKey);
    var usageStats = computeWeeklyUsageStats(it.id, weekKey, 6);
    var avgUsage = usageStats.avg;
    var restockStats = computeInvRestockStats(it.id, weekKey);
    var estU = (it.estUsage != null && parseFloat(it.estUsage) > 0) ? parseFloat(it.estUsage) : null;
    var weeksLeftStr = '—';
    if (curStock !== null && avgUsage && avgUsage > 0) {
      weeksLeftStr = (curStock / avgUsage).toFixed(1) + ' 週';
    } else if (curStock !== null && estU && usageStats.samples < INV_MIN_USAGE_SAMPLES_FOR_FORECAST) {
      weeksLeftStr = (curStock / estU).toFixed(1) + ' 週 <span class="muted">(預估)</span>';
    }
    var order = computeOrderQty(it.id, weekKey, it.safeStock);
    var orderStr = '<span class="muted">—</span>';
    if (order.qty !== null) {
      if (order.basis === 'estimate') {
        orderStr = order.qty > 0
          ? '<span style="color:var(--red);font-weight:600">'+order.qty+' '+it.unit+'</span> <span class="muted">依人工預估，實際資料 '+order.samples+'/'+INV_MIN_USAGE_SAMPLES_FOR_FORECAST+'</span>'
          : '<span style="color:var(--green)">0</span> <span class="muted">依人工預估</span>';
      } else if (order.basis === 'learning') {
        orderStr = order.qty > 0
          ? '<span style="color:var(--red);font-weight:600">'+order.qty+' '+it.unit+'</span> <span class="muted">先補安全庫存，累積中 '+order.samples+'/'+INV_MIN_USAGE_SAMPLES_FOR_FORECAST+'</span>'
          : '<span class="muted">先累積資料 '+order.samples+'/'+INV_MIN_USAGE_SAMPLES_FOR_FORECAST+'</span>';
      } else if (order.qty > 0) {
        orderStr = '<span style="color:var(--red);font-weight:600">'+order.qty+' '+it.unit+'</span>';
      } else {
        var cautionLine2 = getInvCautionLine(it.safeStock);
        orderStr = (order.curStock !== null && order.curStock > it.safeStock && order.curStock <= cautionLine2)
          ? '<span style="color:#e09e4d;font-weight:600">0（注意線 '+cautionLine2+'）</span>'
          : '<span style="color:var(--green)">0</span>';
      }
    }
    html += '<tr>';
    html += '<td><span class="badge b-gold">'+(INV_CAT_ICONS[it.cat]||'📌')+' '+it.cat+'</span></td>';
    var imgInline2 = it.image ? '<img src="'+it.image+'" style="width:32px;height:32px;object-fit:cover;border-radius:4px;border:1px solid var(--border);cursor:pointer" onclick="showInvImage('+it.id+')">' : '<span class="muted">—</span>';
    html += '<td>'+it.name+'</td>';
    html += '<td style="text-align:center">'+imgInline2+'</td>';
    html += '<td>'+(curStock !== null ? curStock+' '+it.unit : '<span class="muted">未盤點</span>')+'</td>';
    html += '<td class="muted">'+it.safeStock+'</td>';
    var usageCell;
    if (avgUsage !== null) usageCell = avgUsage.toFixed(1)+' '+it.unit+' <span class="muted">('+usageStats.samples+'筆)</span>';
    else if (estU) usageCell = '<span style="color:var(--gold2)">'+estU+' '+it.unit+'</span> <span class="muted">(人工預估)</span>';
    else usageCell = '<span class="muted">資料不足</span>';
    html += '<td>'+usageCell+'</td>';
    html += '<td>'+(restockStats.count90 > 0 ? restockStats.monthlyCalls.toFixed(1)+' 次/月，均 '+restockStats.avgQty.toFixed(1)+' '+it.unit : '<span class="muted">尚無</span>')+'</td>';
    html += '<td>'+weeksLeftStr+'</td>';
    html += '<td>'+orderStr+'</td>';
    html += '</tr>';
  });
  html += '</tbody></table>';
  el.innerHTML = html;
}

/* 國圖庫存頁最上面：核銷會扣到哪個國圖品項。沒對好的排前面，選一次就好 */
var _gtMapRows = null, _gtMapOpen = false;
async function renderGtMap() {
  var el = document.getElementById('inv-gt-map'); if (!el) return;
  if (curStore.inventory !== 'guotu') { el.innerHTML = ''; return; }
  if (!_gtMapRows || Date.now() - _gtMapRows.at > 300000 || (window.bkCatDirty || 0) > _gtMapRows.at) {
    try { _gtMapRows = { at: Date.now(), list: await window.bkGt.courses('guotu') }; } catch (e) { _gtMapRows = null; }
    el = document.getElementById('inv-gt-map'); if (!el || curStore.inventory !== 'guotu') return;
  }
  if (!_gtMapRows || !_gtMapRows.list.length) { el.innerHTML = '<div class="card"><div class="card-title">🔗 國圖核銷會扣哪些材料</div><div class="muted">課程資料讀取失敗，重新整理再試一次。</div></div>'; return; }
  var st = getInvStore(), mats = {}, use = {};
  invRecipeMats().forEach(function(m){ mats[String(m.id)] = m });
  var matOf = function(id){ return mats[id] || (mats[id] = { id: +id || 0, name: INV_GONE, unit: '', cat: '', gone: 1 }) };
  _gtMapRows.list.forEach(function(c) {
    var k = c.name + (c.spec ? '|' + c.spec : ''), r = (S.recipes || {})[k] || (S.recipes || {})[c.name];
    ((r && r.items) || []).forEach(function(x) {
      var m = matOf(String(x.id)); if (m.noStock) return;
      (use[x.id] = use[x.id] || []).push(c.name + (c.spec ? '（' + c.spec + '）' : ''));
    });
  });
  var pend = {};
  Object.keys(st.autoUsed).forEach(function(d){ st.autoUsed[d].forEach(function(r) {
    if (r.itemId || !r.src) return;
    matOf(String(r.src));
    if (invGtTarget(r.src) === '') pend[r.src] = (pend[r.src] || 0) + r.qty;
    if (!use[r.src]) use[r.src] = [];
  }) });
  var own = sortInvItems(st.items.filter(function(x){ return !x.noStock && x.cat !== '顏料' })), todo = [], done = [], he = function(v){ return String(v).replace(/[&<>"]/g, function(c){ return '&#' + c.charCodeAt(0) + ';' }) };
  Object.keys(use).sort(function(a, b){ return getInvItemOrder(mats[a]) - getInvItemOrder(mats[b]) }).forEach(function(id) {
    var to = invGtTarget(id), m = mats[id], c = use[id].filter(function(x, i, a){ return a.indexOf(x) === i });
    (to ? done : todo).push('<div style="padding:10px 0;border-top:1px solid var(--border)"><div><b>' + he(m.name) + '</b>' +
      (pend[id] ? '　<span style="color:var(--red);font-size:13px">已用掉 ' + pend[id] + ' ' + he(m.unit || '個') + '，等你選好就補扣</span>' : '') + '</div>' +
      '<div class="muted" style="font-size:12.5px;margin:2px 0 6px">用在：' + he(c.slice(0, 2).join('、')) + (c.length > 2 ? ' 等 ' + c.length + ' 種' : '') + '</div>' +
      '<select data-gtmap="' + he(id) + '" onchange="gtMapSet(this.dataset.gtmap,this.value)" style="width:100%;max-width:420px">' +
        (to ? '' : '<option value="">請選國圖是哪一個…</option>') +
        (m.gone ? '' : '<option value="new">＋ 國圖清單沒有，新增「' + he(m.name) + '」</option>') + '<option value="skip"' + (to === 'skip' ? ' selected' : '') + '>國圖不扣這個</option>' +
        own.map(function(x){ return '<option value="' + x.id + '"' + (String(x.id) === to ? ' selected' : '') + '>' + he(x.name) + '</option>' }).join('') + '</select></div>');
  });
  el.innerHTML = '<div class="card"><div class="card-title">🔗 國圖核銷會扣哪些材料</div>' +
    '<div class="muted" style="margin-bottom:8px">國圖核銷只扣國圖這份庫存，不會動到旗艦。' +
      (todo.length ? '下面 <b style="color:var(--red)">' + todo.length + ' 項</b> 兩店名稱不一樣，要你選一次；還沒選之前先記著，選好會自動補扣。' : '全部都對好了 ✓') + '</div>' +
    todo.join('') + (todo.length > 1 ? '<button class="btn btn-outline btn-sm" style="margin-top:10px" onclick="gtMapNewAll()">剩下的國圖都沒有，全部新增</button>' : '') +
    (done.length ? '<details style="margin-top:12px"' + (_gtMapOpen ? ' open' : '') + ' ontoggle="_gtMapOpen=this.open"><summary style="cursor:pointer">已對好 ' + done.length + ' 項（點開可以改）</summary>' + done.join('') + '</details>' : '') + '</div>';
}
function gtMapPut(src, v) {
  var st = getInvStoreByName('guotu');
  if (v === 'new') {
    var m = invRecipeMats().find(function(x){ return String(x.id) === String(src) }); if (!m) return;
    var dup = st.items.find(function(x){ return x.name === m.name });
    if (dup) v = dup.id;
    else {
      var id = Date.now(); while (st.items.some(function(x){ return x.id === id })) id++;
      st.items.push(invCopyItem(m, id, st.items.reduce(function(a, x){ return Math.max(a, typeof x.order === 'number' ? x.order : -1) }, -1) + 1)); v = id;
    }
  }
  if (!st.map) st.map = {};
  st.map[src] = String(v);
}
function gtMapSet(src, v) { if (!v) return; gtMapPut(src, v); save(); renderInventory(); }
function gtMapNewAll() {
  var l = Array.prototype.map.call(document.querySelectorAll('[data-gtmap]'), function(e){ return e.dataset.gtmap }).filter(function(id){ return invGtTarget(id) === '' && invRecipeMats().some(function(m){ return String(m.id) === id }) });
  if (!l.length || !confirm('把這 ' + l.length + ' 個材料都新增到國圖的品項清單？\n\n國圖清單裡其實有、只是名稱不同的，請先在上面選好再按這裡，免得重複。')) return;
  l.forEach(function(id){ gtMapPut(id, 'new') }); save(); renderInventory();
}

function renderInventory() {
  renderGtMap();
  renderInvSummaryBar();
  renderInvAlerts();
  renderInvShortageForecast();
  renderInvRestockItemSelect();
  renderInvWeekTable();
  renderInvStats();
  renderInvRestockLog();
}

function dlInventoryExcel() {
  var items = getStockItems();
  var st = getInvStore();
  var storeName = {'flagship':'旗艦店','guotu':'國圖店'}[curStore.inventory];
  var weekKey = invCurWeek;
  var wb = XLSX.utils.book_new();

  // 本週盤點工作表
  var sheet1 = [['Otto2 ARTCLUB '+storeName+' 庫存盤點 '+invWeekLabel(weekKey)],[],
    ['類別','品項','單位','安全庫存','目前庫存','近6週平均週消耗','預估還能撐(週)','本週建議訂購量']];
  sortInvItems(items).forEach(function(it) {
    var curStock = computeCurrentStock(it.id, weekKey);
    var avgUsage = computeAvgWeeklyUsage(it.id, weekKey, 6);
    var weeksLeft = (curStock !== null && avgUsage) ? (curStock/avgUsage).toFixed(1) : '';
    var order = computeOrderQty(it.id, weekKey, it.safeStock);
    sheet1.push([it.cat, it.name, it.unit, it.safeStock, curStock !== null ? curStock : '', avgUsage !== null ? avgUsage.toFixed(1) : '', weeksLeft, order.qty !== null ? order.qty : '']);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet1), '本週庫存狀態');

  // 歷史盤點明細
  var allWeeks = Object.keys(st.weeks).sort();
  var sheet2 = [['歷史盤點紀錄 — '+storeName],[],['週次','品項','本週用掉','盤點實際庫存']];
  allWeeks.forEach(function(wk) {
    Object.keys(st.weeks[wk]).forEach(function(itemId) {
      var item = items.find(function(x){ return String(x.id) === String(itemId); });
      var rec = st.weeks[wk][itemId];
      sheet2.push([invWeekLabel(wk), item ? item.name : ('(已刪除#'+itemId+')'), rec.used !== null && rec.used !== undefined ? rec.used : '', rec.stock !== null && rec.stock !== undefined ? rec.stock : '']);
    });
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet2), '歷史盤點明細');

  // 進貨明細
  var sheet3 = [['進貨登記明細 — '+storeName],[],['日期','品項','進貨數量','單位','備註']];
  listInvRestocks().forEach(function(r) {
    var item = items.find(function(x){ return String(x.id) === String(r.itemId); });
    sheet3.push([r.dateKey, item ? item.name : ('(已刪除#'+r.itemId+')'), r.qty, item ? item.unit : '', r.note || '']);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet3), '進貨明細');

  XLSX.writeFile(wb, 'Otto2_庫存盤點_'+storeName+'_'+weekKey+'.xlsx');
}

