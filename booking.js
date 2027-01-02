/* ══════════════════════════════════════════════════════════
   Otto2 今日排課 ＋ 核銷
   資料來源：otto2-booking-f9ef7（預約、會員）
   寫出去：otto2-2026 的 deductions（每日登記讀得到）
   所有識別字加 bk 前綴，避免跟 app / consumables / inventory 撞名
   ══════════════════════════════════════════════════════════ */
(function(){
"use strict";

var BK_URL   = "https://otto2-booking-f9ef7-default-rtdb.asia-southeast1.firebasedatabase.app";
var SAL_URL  = "https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app";
var NOTIFY   = AUTH_API;   /* 跟 auth.js 同一個，後端網址只改一處 */
var LIFF_LINK = "https://liff.line.me/2010906803-FMDYktUN"; // 客人點這個連結，開一次就會自動綁定 LINE
var SLOTS    = ["10:00-12:00","13:30-15:30","16:00-18:00"];
/* ══ 晚上時段（2026-08-10）══════════════════════════════
   晚上不是每天都開，週一固定、其他時候看情況加開。所以它不是
   第四個固定時段，而是「那天有排才存在」。

   班表原本一天只存一個數字（老師數），三個時段共用。要讓晚上
   能單獨開關又不影響白天，那個位置改成也能放物件：

     3                → 白天 3 位、晚上不開（舊資料長這樣）
     { t:3, ev:1 }    → 白天 3 位、晚上 1 位

   舊的純數字照樣讀得懂，不用回頭改任何一天的班表。

   晚上的老師數獨立算容量——白天排 3 位不代表晚上也有 3 位，
   共用的話晚上會顯示可收 15 人，實際只有一位老師在。 */
var EVE_SLOT = "18:30-21:00";
/* 手動登記可以選的時段比表定多。SLOTS 拿來算表定容量，不能亂加，
   所以額外開一份給下拉選單用。半點開始的那幾個是現場常見的加開。 */
var SLOTS_MANUAL = ["09:30-11:30","10:00-12:00","10:30-12:30",
                    "13:30-15:30","14:00-16:00","14:30-16:30",
                    "15:00-17:00","15:30-17:30","16:00-18:00","16:30-18:30",
                    "18:30-21:00","19:00-21:00"];
/* 加開時段歸到哪個表定時段底下。老師是照表定三個時段排的，
   9:30 進來的人一樣佔用 10:00 那一場的老師，所以人數要算在一起，
   不然表定剩幾位會算錯，一路加到爆。 */
var SLOT_BASE = {
  "09:30-11:30":"10:00-12:00","09:30-12:00":"10:00-12:00",
  "10:00-12:00":"10:00-12:00","10:30-12:30":"10:00-12:00",
  "13:30-15:30":"13:30-15:30","14:00-16:00":"13:30-15:30","14:30-16:30":"13:30-15:30",
  "15:00-17:00":"13:30-15:30","15:30-17:30":"16:00-18:00",
  "16:00-18:00":"16:00-18:00","16:30-18:30":"16:00-18:00",
  "18:30-21:00":"18:30-21:00","19:00-21:00":"18:30-21:00"
};
/* 這個時段算在哪一場。
   2026-11-12：自訂的特殊時間（例如 11:00-13:00）以前對不到表，整筆掉到最下面
   「其他」那一區，排課板上看不到就容易忘記。現在照「幾點開始」歸到最近的表定
   時段，卡片和座位表上另外標出實際時間。完全看不出幾點的才回空字串，歸「其他」。 */
function bkSlotStartMin(sl){
  var t=String(sl||"").replace(/[０-９]/g,function(c){ return String.fromCharCode(c.charCodeAt(0)-65248) })
    .replace(/：/g,":");
  var h,mi,m=t.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if(m){ h=+m[1]; mi=+m[2] }
  else if((m=t.match(/(\d{1,2})\s*[點点時](半)?/))){ h=+m[1]; mi=m[2]?30:0 }
  else if((m=t.match(/(^|\D)(\d{2})(\d{2})(\D|$)/))){ h=+m[2]; mi=+m[3] }
  else return -1;
  if(h>23||mi>59)return -1;
  /* 「下午 2 點」「2:00」這種沒寫 24 小時制的，教室不會清晨上課，一律當下午 */
  if(h<8)h+=12;
  return h*60+mi;
}
function bkBase(sl){
  var k=String(sl||"").trim();
  if(SLOT_BASE[k])return SLOT_BASE[k];
  var st=bkSlotStartMin(k);
  if(st<0)return "";
  /* 分界跟 SLOT_BASE 那張表一致：15:00 算 13:30 那場、15:30 算 16:00 那場 */
  if(st<13*60)return "10:00-12:00";
  if(st<15*60+30)return "13:30-15:30";
  if(st<18*60+15)return "16:00-18:00";
  return EVE_SLOT;
}
/* 不是表定整點的時段（加開或自訂），要另外標出實際時間 */
function bkOddSlot(b){ if(b&&b.gt)return ""; /* 國圖自己的時段，不是加開 */
  var sl=String(b&&b.slot||"").trim(), base=bkBase(sl);
  return base&&base!==sl?sl:"";
}
/* 舊的寫死名單，只在「老師設定」還沒載入時當備援用 */
var TEACHERS_FALLBACK = ["大熊","羊羊","Ethan","77","蓁蓁","米雪","米妮"];
/* 老師名單一律讀「老師設定」（旗艦店＝四樓），
   這樣核銷寫進 deductions 的名字才跟每日填寫對得起來，人次才帶得進去。 */
function bkTeachers(){
  try{
    if(typeof getTeachers==="function"){
      var l=getTeachers("flagship").map(function(t){ return t.name }).filter(Boolean);
      if(l.length)return l;
    }
  }catch(e){}
  return TEACHERS_FALLBACK;
}
var PAYWAYS  = [
  {k:"points",  n:"點數扣抵", member:true },
  {k:"sessions",n:"堂數扣抵", member:true },
  {k:"cash",    n:"現金",     member:false},
  {k:"linepay", n:"LINE Pay", member:false},
  {k:"card",    n:"刷卡",     member:false},
  {k:"transfer",n:"匯款",     member:false},
  /* 文化幣是政府核銷，錢不是當下進帳戶。業績照算，
     現金流那邊會獨立列在「應收」，不混進當日總收款 */
  {k:"culture", n:"文化幣",   member:false}
];
var bkf  = function(p){ return BK_URL.replace(/\/$/,"")+p };
/* ── 🎁 贈送金（2026-11-13）──
   活動送的錢（例如雪地跳跳特別獎 1111），大熊要求「不可以併進儲值金」：
   另外放在 members/{電話}/gifts/{id} = {name, amt, exp, at, uses:{key:{amt,at,by,bookingId,voided}}}。
   餘額＝amt − 沒作廢的 uses；過了 exp 就當 0，不用刪、也不會動到儲值點。
   寫入一律走伺服器 /staff/gift（op use／undo），這裡只負責算和顯示。 */
function bkGiftInfo(m){
  var today=ds(new Date()).replace(/\//g,"-"), g=(m&&m.gifts)||{}, list=[], dead=[];
  Object.keys(g).forEach(function(id){
    var x=g[id]; if(!x||x.voided)return;
    var used=0, u=x.uses||{};
    Object.keys(u).forEach(function(k){ if(u[k]&&!u[k].voided)used+=(+u[k].amt||0) });
    var e=String(x.exp||"").replace(/\//g,"-");
    var row={id:id,name:x.name||"贈送金",amt:+x.amt||0,left:Math.max(0,(+x.amt||0)-used),exp:e};
    if(e&&e<today)dead.push(row); else if(row.left>0)list.push(row);
  });
  list.sort(function(a,b){ return (a.exp||"9999").localeCompare(b.exp||"9999") });
  return {bal:list.reduce(function(s,r){return s+r.left},0),list:list,expired:dead,exp:list[0]?list[0].exp:""};
}
function bkGiftText(gi){
  return "$"+gi.bal.toLocaleString()+(gi.exp?"・"+gi.exp.slice(5).replace("-","/")+" 前":"");
}
/* 會員以電話為主鍵，+886 開頭要轉回 0 才找得到 */
function mbPhone(p){
  var d=String(p==null?"":p).replace(/\D/g,"");
  if(d.indexOf("886")===0)d="0"+d.slice(3);
  return d;
}
/* ── 訂金 ──────────────────────────────────────────────
   客人在 LIFF 預約時就選好方式了，金額固定 900，
   所以行政只要按一顆「已收」，不用再打一次金額和方式。
   收款日期預設今天，但要能改——客人昨天匯、今天才確認很常見，
   現金流必須記在錢真的進來那一天。

   儲值金扣點不是收現金，不進現金流，核銷時照常扣點，
   所以那條路線不顯示按鈕，只標示狀態。
   ───────────────────────────────────────────────────── */
var DEPOSIT_AMT = 900;
function bkDepWay(m){
  var s=String(m||"").toLowerCase();
  if(s.indexOf("point")>=0||s.indexOf("儲值")>=0||s.indexOf("扣點")>=0)return "points";
  if(s.indexOf("line")>=0)return "linepay";
  if(s.indexOf("transfer")>=0||s.indexOf("bank")>=0||s.indexOf("匯")>=0)return "transfer";
  if(s.indexOf("cash")>=0||s.indexOf("現金")>=0)return "cash";
  if(s.indexOf("card")>=0||s.indexOf("刷")>=0)return "card";
  return "";
}
function bkWayName(k){
  if(k==="gift")return "贈送金";
  var p=PAYWAYS.filter(function(x){return x.k===k})[0];
  return p?p.n:"未指定";
}
/* ── 兩個 LINE Pay（2026-12-30 大熊：對帳分不出來）──
   sys ＝預約系統開的帳單，付完自動記；link＝跟匯款資料一起傳給家長的 LINE Pay 網址，同事手動登記。
   way 一律還是 "linepay"（報表、核銷都認這個），另外多存 lp 分是哪一個。
   改版前手動登記的沒有 lp，不猜，只寫「LINE Pay」。國圖有自己的收款碼，不分。 */
/* 名字用 LINE Pay 商店代號的開頭（大熊指定）：TX＝線上付款那間，CR＝收款碼那間 */
var LP_KINDS={sys:"TX LINE Pay",link:"CR LINE Pay"};
var LP_HINT={sys:"預約頁付的",link:"匯款附的網址"};
/* 系統收的那筆，訂單編號開頭 8 碼（LINE Pay 商家後台看得到同一個編號）。帳的 key 是 "LP"+訂單編號 */
function bkLpNo(d){ var m=/^LP(OT[A-Z0-9]{6})/.exec(String(d&&d.logId||"")); return m?m[1]:"" }
function bkLpOf(d){
  if(!d)return "";
  if(d.by==="LINE Pay 自動")return "sys";
  return LP_KINDS[d.lp]?d.lp:"";
}
function bkDepWayName(way,lp){ return way==="linepay"&&LP_KINDS[lp]||bkWayName(way) }
/* 收訂金兩個表單共用的付款方式按鈕：LINE Pay 拆成兩顆 */
function bkDepWaysDraw(boxId,way,lp,pick){
  var box=document.getElementById(boxId), l=[];
  PAYWAYS.forEach(function(p){
    if(p.member)return;
    if(p.k==="linepay")Object.keys(LP_KINDS).forEach(function(k){ l.push({k:p.k,lp:k,n:LP_KINDS[k]}) });
    else l.push({k:p.k,lp:"",n:p.n});
  });
  box.innerHTML=l.map(function(p,i){
    return '<div class="bk-way'+(way===p.k&&lp===p.lp?" on":"")+'" data-w="'+i+'">'+(p.lp?p.n+'<small style="display:block;font-size:11px;font-weight:400;opacity:.75">'+LP_HINT[p.lp]+"</small>":p.n)+'</div>' }).join("");
  box.querySelectorAll("[data-w]").forEach(function(el){
    el.onclick=function(){ var p=l[+el.dataset.w]; pick(p.k,p.lp) } });
}
var LP_ASK="請選是哪一個 LINE Pay：\n・TX：客人在預約頁付的\n・CR：跟匯款資料一起傳給家長的那個網址";
/* 訂金狀態：none（不用收）／points（預扣點數）／wait（待收）／paid（已收） */
function bkDepState(b){
  var d=b&&b.deposit;
  if(!d)return {s:"none"};
  var w=bkDepWay(d.method||d.name);
  /* 這筆訂金已經拿去抵方案了（member.js mbDepMarkUsed），核銷不能再扣一次 */
  if(d.usedPlan)return {s:"plan",way:bkDepWay(d.paidWay)||w,amt:+d.amount||0,plan:d.usedPlan.plan||""};
  /* 現場登記寫的是 method:"other"、amount:0，那種不用收訂金 */
  if(!w&&!(+d.amount>0)&&d.status!=="paid")return {s:"none"};
  if(w==="points")return {s:"points"};
  /* 行政手動登記的「待收訂金」，會員不用收（2026-12-22 老闆要求）：課費從點數、堂數扣 */
  if(d.method==="manual"&&d.status==="wait"&&bkIndexReady&&bkIsMember(b))return {s:"none"};
  var amt=(+d.amount>0)?+d.amount:DEPOSIT_AMT;
  if(d.status==="paid")
    return {s:"paid",way:bkDepWay(d.paidWay)||w,amt:amt,date:d.paidDate||"",by:d.by||"",last5:d.last5||"",lp:(bkDepWay(d.paidWay)||w)==="linepay"?bkLpOf(d):""};
  return {s:"wait",way:w,amt:amt};
}
/* 已收多少訂金可以在核銷時扣抵。預扣點數那條不算，它走點數流程 */
function bkDepPaid(b){
  var d=bkDepState(b);
  return d.s==="paid"?(+d.amt||0):0;
}
var salf = function(p){ return SAL_URL.replace(/\/$/,"")+p };
var bonusOf = function(a){ return Math.floor((+a||0)/500) };
/* 2026-12-11：3 萬、6 萬堂數方案每上 2 堂送 1 點紅利（其他堂數方案照舊不送）。
   用明細算這位付款人累計扣過幾堂，單數那堂留到下一次湊；redo＝修正核銷時要先扣掉的舊堂數 */
var BK_SE_BONUS_PRICES=[30000,60000];
function bkSeBonusOn(su){ return !!su&&!su.fromTicket&&BK_SE_BONUS_PRICES.indexOf(+su.price)>=0 }
function bkSeBonus(m,su,useSe,redo){
  if(!useSe||!su)return 0;
  /* 一次扣到兩個方案時，只算有送紅利的那個方案的堂數 */
  useSe=su.parts.reduce(function(s,p){ return s+(bkSeBonusOn(p.su)?p.n:0) },0);
  if(!useSe)return 0;
  var used=-(+redo||0),l=(m&&m.ledger)||{};
  Object.keys(l).forEach(function(k){ var r=l[k];
    if(r&&r.type==="sessions"&&/^(扣課|核銷修正沖銷|核銷作廢)/.test(r.reason||""))used-=(+r.delta||0) });
  used=Math.max(0,used);
  return Math.floor((used+useSe)/2)-Math.floor(used/2);
}
/* 權限判斷。auth.js 還沒載入時一律放行，避免整個畫面壞掉 */
function bkCan(k){ return (typeof can === "function") ? can(k) : true }
/* ── 加購項目可選的材料 ──
   直接讀「庫存盤點」旗艦店的品項，跟課程用料同一份資料，不另外維護一張表。
   顏料整類不列：那是課程本身在用的，不會單獨賣給客人。 */
function bkAddonMats(){
  try{
    var items=null;
    if(typeof getInvStoreByName==="function"){
      var st=getInvStoreByName("flagship"); items=st&&st.items;
    }
    if(!items&&typeof getInvItems==="function")items=getInvItems();
    if(!items||!items.length)return [];
    var cats=(typeof INV_CATS!=="undefined"&&INV_CATS&&INV_CATS.length)
      ?INV_CATS:["畫布","框木板","飾品配件","顏料"];
    /* 排序完全跟著「庫存盤點」那張表：先照類別、同類別內照品項自己的 order。
       所以順序要調整就去庫存盤點拖拉品項，這裡不另外排。 */
    var ordOf=(typeof getInvItemOrder==="function")
      ?getInvItemOrder:function(it){ return +it.id||0 };
    return items.filter(function(m){ return String(m.cat||"")!=="顏料" })
      .sort(function(a,b){
        var ca=cats.indexOf(a.cat); if(ca<0)ca=999;
        var cb=cats.indexOf(b.cat); if(cb<0)cb=999;
        if(ca!==cb)return ca-cb;
        return ordOf(a)-ordOf(b);
      });
  }catch(e){ return [] }
}
/* 品項的售價。沒設定就回 null，核銷那邊維持手動填寫的老行為。 */
function bkMatPrice(m){
  if(!m)return null;
  var v=m.price;
  if(v==null||v==="")return null;
  v=+v;
  return isNaN(v)?null:v;
}
function bkMatById(id){
  if(id==null||id==="")return null;
  return bkAddonMats().filter(function(m){ return String(m.id)===String(id) })[0]||null;
}
/* 加價項目選「其他（不扣庫存）」、品名手打含「畫布」＝訂做畫布（只有一張、不進庫存）。
   用了它就表示課程用料內附的標準畫布沒用到，核銷時不要再扣那張。 */
function ckIsCustomCanvas(a){
  return !!a&&!a.materialId&&/畫布/.test(String(a.name||""));
}
/* 加購給人看的名稱：某一位換尺寸的，前面帶「水晶漾花 第2位 換」 */
function bkAddonLabel(a){ return (a.swap&&a.swap.who?a.swap.who+" 換 ":"")+(a.name||"未命名") }
/* 舊核銷紀錄的加購只存了品名，開「修正核銷」時比對一次，對得上就自動接回庫存品項 */
function bkMatByName(nm){
  var k=String(nm==null?"":nm).replace(/\s/g,"").toLowerCase();
  if(!k)return null;
  return bkAddonMats().filter(function(m){
    return String(m.name||"").replace(/\s/g,"").toLowerCase()===k })[0]||null;
}
/* 電話正規化：+886912345678 → 0912345678，去掉空白破折號 */
var bkNorm = function(p){
  var d=String(p==null?"":p).replace(/\D/g,"");
  if(d.indexOf("886")===0) d="0"+d.slice(3);
  return d;
};
var esc = function(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c] }) };

var bkDate = new Date(), bkList = [], bkMembers = null, bkBusy = false;
var bkSlotClosed = {}; // 今日排課裡哪些時段被手動收起來了，key 是「日期|時段」，預設展開
var bkIndex = {}, bkIndexReady = false;
var SHEET_ID = "1QjiDwmPcwbmdhmNv9cz1A6veC_BbC75m1VJG85P3Q6M";
var CAP_PER_TEACHER = 5;          /* 每位老師可帶人數 */
var SEAT_CAP        = 17;         /* 單一時段人數天花板（平常的座位總數） */
/* 沒特別指定時，每個星期幾的預設可開課老師數（跟預約後台一致） */
var BK_BASE_WEEK = {0:0,1:2,2:2,3:2,4:2,5:2,6:3};
var bkCourses = null, bkSched = null;

/* 讀 Google 試算表（跟客人端同一份資料） */
async function bkGviz(sheet){
  var url="https://docs.google.com/spreadsheets/d/"+SHEET_ID+
    "/gviz/tq?sheet="+encodeURIComponent(sheet)+"&tqx=out:json";
  var t=await (await fetch(url)).text();
  var a=t.indexOf("{"), b=t.lastIndexOf("}");
  var j=JSON.parse(t.substring(a,b+1));
  if(!j.table)throw new Error("找不到工作表「"+sheet+"」");
  var out=j.table.rows.map(function(r){ return r.c.map(function(c){
    return c?(c.f==null?c.v:c.f):"" }) });
  /* 標題另外掛在陣列上（不可列舉，不影響 forEach/map），
     格式偵測（例如加購有沒有加規格欄）要靠這個判斷，不用亂猜資料形狀 */
  try{ Object.defineProperty(out,"__head",{value:(j.table.cols||[]).map(function(c){return String((c&&(c.label||c.id))||"").trim()}),enumerable:false}) }catch(e){}
  return out;
}
/* 兩人價：同課同尺寸每兩位算一次兩人價，落單的那位照原價。
   1800／兩人 3400 → 2 位 3400、3 位 5200。客人端 otto2artclub-booking
   index.html 的 pairTotal 是同一條公式，改這裡要一起改。 */
function bkPairTotal(unit,pair,qty){
  qty=+qty||0;
  return pair>0 ? Math.floor(qty/2)*pair+(qty%2)*unit : unit*qty;
}
function bkNum(v){
  var m=String(v==null?"":v).replace(/[^\d.]/g,"");
  return m?Math.round(parseFloat(m)):0;
}
/* 早鳥價（2026-10-13）：課程表有「早鳥價」「早鳥截止」兩欄，兩欄都填、今天（台灣時間）還沒過截止日，
   這個尺寸的單價就換成早鳥價（登記當天算）。客人端 index.html 的 earlyOn 是同一條規則，改這裡要一起改。 */
function bkEarlyDay(raw){
  var t=String(raw==null?"":raw).trim(), ty=new Date(Date.now()+288e5).toISOString().slice(0,10), m;
  if((m=t.match(/(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/)))return m[1]+"-"+("0"+m[2]).slice(-2)+"-"+("0"+m[3]).slice(-2);
  if((m=t.match(/Date\((\d{4}),(\d{1,2}),(\d{1,2})\)/)))return m[1]+"-"+("0"+(+m[2]+1)).slice(-2)+"-"+("0"+m[3]).slice(-2);
  if((m=t.match(/^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})$/)))return ty.slice(0,4)+"-"+("0"+m[1]).slice(-2)+"-"+("0"+m[2]).slice(-2);
  return "";
}
function bkEarlyOn(priceRaw,untilRaw){
  var d=bkEarlyDay(untilRaw);
  return bkNum(priceRaw)>0&&!!d&&new Date(Date.now()+288e5).toISOString().slice(0,10)<=d;
}
/* ══ 課程管理（2026-10-13）══════════════════════════════
   後台「📚 課程管理」是課程、價格、加購的新來源。伺服器 /liff/catalog 有總開關：沒開 → 照舊讀試算表；開了 → 讀課程管理。
   讀不到一律退回試算表。價格有三種（原價／會員價／初次體驗價），登記時預設照客人身分自動選，也可以每一列手動改。
   繪畫課（體驗價／會員價／單次原價三列）維持三列，價格都從「單次原價」那列的三個價格來，用料才對得上。 */
var bkCatLive=false, bkCatToday="", bkCatP=null;
function bkCatalogFetch(force){
  if(bkCatP&&!force)return bkCatP;
  bkCatP=(async function(){
    try{
      var ac=new AbortController(), tm=setTimeout(function(){ ac.abort() },3500);   /* 最多等 3.5 秒，慢就直接讀試算表 */
      var r=await fetch(NOTIFY+"/liff/catalog",
        {method:"POST",headers:{"Content-Type":"application/json"},body:"{}",signal:ac.signal});
      clearTimeout(tm);
      var j=await r.json();
      return (j&&j.ok&&j.live&&j.rows&&j.rows.length)?j:null;
    }catch(e){ return null }
  })();
  return bkCatP;
}
window.bkCatalogFetch=bkCatalogFetch;
window.bkCatEntries=function(j){ return bkCatEntries(j) };   /* recipe.js（課程用料）也要用 */
/* 課程管理的列 → 後台用的課程項目（形狀跟讀試算表時一樣，多幾個價別欄位） */
function bkCatEntries(j){
  var today=j.today||"", base={}, out=[];
  j.rows.forEach(function(r){ if(r.tier==="base")base[r.name]=r });
  j.rows.forEach(function(r){
    var b=base[r.name], orig=r.pOrig||r.price||0, price=orig, tiers=null;
    if(r.tier==="legacy"&&b){
      price=/體驗價/.test(r.spec)?(b.pFirst||r.price):/會員價/.test(r.spec)?(b.pMember||r.price):r.price;
    }else if(r.tier==="base"){ price=r.pOrig||r.price }
    else if(!(r.hourly>0)){
      tiers={orig:orig,member:r.pMember||orig,first:r.pFirst||r.pMember||orig};
      /* 本月主打：沒方案的人一律會員價，三種價別都一樣 */
      if(r.feat&&r.pMember)tiers={orig:r.pMember,member:r.pMember,first:r.pMember};
    }
    var early=!(r.hourly>0)&&r.early>0&&/^\d{4}-\d{2}-\d{2}$/.test(r.earlyUntil)&&String(today)<=r.earlyUntil;
    var origPrice=price;
    if(early){ price=r.early; if(tiers)tiers={orig:r.early,member:r.early,first:r.early}; }
    var pair=r.pair>=2*price?0:r.pair;
    out.push({cat:r.cat,name:r.name,spec:r.spec,dur:r.dur,price:price,early:early?1:0,origPrice:origPrice,
      seats:r.seats||0,hourly:r.hourly||0,pair:pair,label:r.name+(r.spec?"（"+r.spec+"）":""),
      tiers:tiers,_row:r});
  });
  return out;
}
async function bkLoadCourses(){
  if(bkCourses&&!window.bkCatDirty)return;
  if(bkCourses){   /* 剛在課程管理改過（catalog.js 會標記）：重抓一次，不用重新整理就看得到新尺寸 */
    var c2=await bkCatalogFetch(true);
    if(c2){ bkCatLive=true; bkCatToday=c2.today||""; bkCourses=bkCatEntries(c2) }
    if(Date.now()-window.bkCatDirty>90000)window.bkCatDirty=0;
    return;
  }
  try{
    var cat=await bkCatalogFetch();
    if(cat){ bkCatLive=true; bkCatToday=cat.today||""; bkCourses=bkCatEntries(cat); return }
  }catch(e){}
  try{
    var rows=await bkGviz("課程");
    /* 前十一欄照位置讀（沿用舊行為）；之後新增的欄位照標題找，
       這樣你在試算表要加在哪、順序怎麼排都不會弄壞。 */
    var head={}, first=rows.length?rows[0].map(function(x){return String(x||"").trim()}):[];
    /* gviz 認得出標題列時，標題不在資料裡，改從 __head 找（兩人價這種後加的欄要靠它） */
    if(first[0]!=="分類"&&rows.__head&&rows.__head[0]==="分類"){
      ["佔位","計時","兩人價","早鳥價","早鳥截止"].forEach(function(n){
        var i=rows.__head.indexOf(n); if(i>=0)head[n]=i });
    }
    if(first[0]==="分類"){
      ["佔位","計時","兩人價","早鳥價","早鳥截止"].forEach(function(n){
        var i=first.indexOf(n); if(i>=0)head[n]=i });
      rows.shift();
    }
    var out=[];
    rows.forEach(function(r){
      var name=String(r[1]||"").trim();
      var on=String(r[7]||"Y").trim().toUpperCase()!=="N";
      if(!name||!on)return;
      var spec=String(r[3]||"").trim();
      var eb=head["早鳥價"]!=null&&head["早鳥截止"]!=null&&bkEarlyOn(r[head["早鳥價"]],r[head["早鳥截止"]]);
      var pairV=head["兩人價"]!=null?bkNum(r[head["兩人價"]]):0;
      if(eb&&pairV>=2*bkNum(r[head["早鳥價"]]))pairV=0;   /* 早鳥價比兩人價每人還便宜，就不再套兩人價 */
      out.push({cat:String(r[0]||"").trim(),name:name,spec:spec,
        dur:String(r[4]||"").trim(),price:eb?bkNum(r[head["早鳥價"]]):bkNum(r[5]),early:eb?1:0,origPrice:bkNum(r[5]),
        /* 地毯這類課：一組不管幾個人都佔 3 位、按小時計價。
           客人端已經在用，後台以前讀不到，所以單價會顯示 $0。 */
        seats:head["佔位"]!=null?bkNum(r[head["佔位"]]):0,
        hourly:head["計時"]!=null?bkNum(r[head["計時"]]):0,
        /* 兩人價：大熊在課程表自己挑課填，同課同尺寸每兩位算一次，留空＝沒有同行優惠 */
        pair:pairV,
        label:name+(spec?"（"+spec+"）":"")});
    });
    bkCourses=out;
  }catch(e){ bkCourses=[]; }
}
/* 加購清單：跟客人端讀同一份「加購」工作表（課程名稱／規格／加購名稱／價格／排序），
   手動登記以前完全沒讀這份表，行政只能整堂課加開一列，選不到單一加購品項。
   規格留空＝不分尺寸都出現；填了＝只在選到那個規格時才出現（例如雙層流動依尺寸不同價）。 */
var bkAddons = null; // 課程名稱 -> [{name,price,sort,spec}]
async function bkLoadAddons(){
  if(bkAddons&&!window.bkCatDirty)return;
  try{
    var cat=await bkCatalogFetch();
    if(cat){
      var o2={};
      (cat.addons||[]).forEach(function(a){
        (o2[a.course]=o2[a.course]||[]).push({name:a.name,price:a.price,sort:a.sort||99,spec:a.spec||"",unit:a.unit||"fixed",maxQty:a.kind==="rush"?Math.max(99,a.maxQty||1):(a.maxQty||1)/* 急件一律照件算 */,kind:a.kind||"extra",desc:a.desc||""});
      });
      Object.keys(o2).forEach(function(k){ o2[k].sort(function(a,b){return a.sort-b.sort}) });
      bkAddons=o2; return;
    }
  }catch(e){}
  try{
    var rows=await bkGviz("加購");
    var first=rows.length?rows[0].map(function(x){return String(x||"").trim()}):[];
    if(first[0]==="課程名稱")rows.shift();
    /* 舊格式（課程名稱／加購名稱／價格／排序）表格還沒加規格欄也不會壞——
       照標題判斷，沒有「規格」欄就當全部尺寸通用 */
    var hasSpec=!!(rows.__head&&rows.__head[1]==="規格");
    var iSpec=hasSpec?1:-1, iName=hasSpec?2:1, iPrice=hasSpec?3:2, iSort=hasSpec?4:3;
    var out={};
    rows.forEach(function(r){
      var cname=String(r[0]||"").trim(), aname=String(r[iName]||"").trim();
      var spec=iSpec>=0?String(r[iSpec]||"").trim():"";
      if(!cname||!aname)return;
      (out[cname]=out[cname]||[]).push({name:aname,price:bkNum(r[iPrice]),sort:+r[iSort]||99,spec:spec});
    });
    Object.keys(out).forEach(function(k){ out[k].sort(function(a,b){return a.sort-b.sort}) });
    bkAddons=out;
  }catch(e){ bkAddons={}; }
}
/* 同一門課不同規格，加購清單可能不一樣（小尺寸可能沒有雙層選項）。
   渲染跟點擊都要用這支拿清單，索引才會對得起來。 */
function bkAddonsFor(c){
  if(!c||!bkAddons||!bkAddons[c.name])return [];
  return bkAddons[c.name].filter(function(a){ return !a.spec||a.spec===c.spec });
}
var BK_HOUR_MIN=2, BK_HOUR_MAX=4;
/* ══ 課程下拉依分類分組 ══════════════════════════════════
   課程有五十幾門，一長串平鋪下來要滑很久，還很容易選錯規格
   （A4／A5 只差一個字）。試算表第一欄本來就有分類，讀進來也
   一直留著，只是渲染時沒用上。

   用 optgroup 分組，分類的順序照試算表由上而下，不另外排序——
   你在試算表怎麼排，下拉就怎麼出現，改順序不用動程式。
   順便把價格帶進選項，選之前就看得到，不用選完再確認。 */
/* 預約存的課名＋尺寸 → 課程清單第幾項，找不到回 -1（2026-12-29）
   課程管理改過尺寸的寫法（「35x24cm」→「4號畫布（厚）（35x24cm）」），舊預約就對不上，核銷會顯示「課表裡沒有」、也不扣材料。
   先找一字不差的；沒有才比同一門課（這間店有開）的實際長寬。剛好只有一個符合、而且款式沒有衝突
   （一邊只寫尺寸，或兩邊其他字一樣；「薄」對「厚」不算）才認，不然寧可留給人選。 */
function bkSpecNorm(s){
  return String(s||"").normalize("NFKC").toLowerCase().replace(/[×*＊]/g,"x").replace(/\s+/g,"");
}
function bkSpecSize(s){
  var t=bkSpecNorm(s), m=t.match(/(\d+(?:\.\d+)?)(?:cm)?x(\d+(?:\.\d+)?)(?:cm)?/), sq=!m&&t.match(/(\d+(?:\.\d+)?)cm方形?/);
  if(!m)m=sq; if(!m)return null;
  return {k:m[1]+"x"+(sq?m[1]:m[2]), rest:t.replace(m[0],"").replace(/[()]/g,"")};
}
function bkCourseIdx(name,spec,store){
  var sp=String(spec||""), same=[], i;
  for(i=0;i<bkCourses.length;i++){
    if(bkCourses[i].name!==name)continue;
    if(String(bkCourses[i].spec||"")===sp)return i;
    if(bkInStore(bkCourses[i],store))same.push(i);
  }
  function only(f){ var h=same.filter(f); return h.length===1?h[0]:-1 }
  var n=bkSpecNorm(sp), z=bkSpecSize(sp), r;
  if(!n)return -1;
  r=only(function(k){ return bkSpecNorm(bkCourses[k].spec)===n });
  if(r<0&&z)r=only(function(k){ var y=bkSpecSize(bkCourses[k].spec); return y&&y.k===z.k&&(!y.rest||!z.rest||y.rest===z.rest) });
  /* 2027-01-01：這三堂的尺寸以前寫錯（4F 是 33x24、8F 是 45x38），舊預約存的還是舊數字，要認得 */
  var fix=z&&/^(水晶漾花|鎏金餘慶-金魚|馥桂雙魚)$/.test(name)&&{"35x24":"33x24","45x33":"45x38"}[z.k];
  if(r<0&&fix)r=only(function(k){ var y=bkSpecSize(bkCourses[k].spec); return y&&y.k===fix&&(!y.rest||!z.rest||y.rest===z.rest) });
  return r;
}
function bkCourseOptions(sel,store){
  var order=[], byCat={};
  bkCourses.forEach(function(c,i){
    if(!bkInStore(c,store)&&String(sel)!==String(i))return;   /* 這間店沒開的尺寸不列（已經選到的留著） */
    var k=c.cat||"未分類";
    if(!byCat[k]){ byCat[k]=[]; order.push(k) }
    byCat[k].push({c:c,i:i});
  });
  return order.map(function(k){
    return '<optgroup label="'+esc(k)+'">'+
      byCat[k].map(function(o){
        var tag=o.c.hourly?("　每小時 $"+o.c.hourly.toLocaleString())
                          :((o.c.tiers&&!o.c.early&&o.c.tiers.member<o.c.tiers.orig)?"　原價 $"+o.c.tiers.orig.toLocaleString()+"／會員 $"+o.c.tiers.member.toLocaleString()
                          :(o.c.price?"　$"+o.c.price.toLocaleString()+(o.c.early?"（早鳥，原價 $"+o.c.origPrice.toLocaleString()+"）":""):""));
        return '<option value="'+o.i+'"'+(String(sel)===String(o.i)?" selected":"")+'>'+
          esc(o.c.label)+tag+'</option>';
      }).join("")+'</optgroup>';
  }).join("");
}

/* Firebase /schedule 單日的原始值 → 後台用的格式（數字原樣，物件補齊欄位） */
function bkSchedNorm(v2){
  if(v2===null||v2===undefined||v2==="")return null;
  return (typeof v2==="object")?{t:Math.max(0,+v2.t||0),
    tPM:(v2.tPM==null?Math.max(0,+v2.t||0):Math.max(0,+v2.tPM||0)),
    ev:Math.max(0,+v2.ev||0),
    h:+v2.h||0, hPM:+v2.hPM||0, hEv:+v2.hEv||0, seat:v2.seat||null,
    capAM:v2.capAM!=null?Math.max(0,+v2.capAM||0):null,
    capPM:v2.capPM!=null?Math.max(0,+v2.capPM||0):null,
    capPM2:v2.capPM2!=null?Math.max(0,+v2.capPM2||0):null,
    capEve:v2.capEve!=null?Math.max(0,+v2.capEve||0):null,
    capPrev:(v2.capPrev&&typeof v2.capPrev==="object")?v2.capPrev:null}
                          :Math.max(0,+v2||0);
}
/* 試算表「班表」那層底值另外記一份，單日重抓 Firebase 發現被刪掉時才退得回去 */
var bkSchedSheet={}, bkSchedAt=0;
async function bkLoadSched(force){
  if(bkSched&&!force)return;
  var m={};
  /* 試算表「班表」跟 Firebase /schedule 是兩個互不相依的來源，
     以前先 await 試算表、等它整個跑完才開始打 Firebase，兩段延遲
     疊加起來。改成同時發出去，各自的等待時間會重疊，
     整體只要等比較慢的那一個，不用等兩個加起來。 */
  var schedP=bkGviz("班表").catch(function(){ return null });
  var fbP=fetch(bkf("/schedule.json")).then(function(r){ return r.json() }).catch(function(){ return null });
  /* 1) 試算表「班表」當底（第 3 欄是老師數） */
  try{
    var rows=await schedP;
    if(rows&&rows.length&&/日期|週/.test(String(rows[0][0])))rows.shift();
    if(rows)rows.forEach(function(r){
      var d=String(r[0]||"").trim().replace(/-/g,"/");
      var v=String(r[2]==null?"":r[2]).trim();
      if(d&&v!=="")m[d]=Math.max(0,bkNum(v));
    });
  }catch(e){}
  bkSchedSheet={}; for(var sk in m)bkSchedSheet[sk]=m[sk];
  /* 2) Firebase /schedule 蓋過去（預約後台按 ＋／− 存的就是這裡）
        值可能是數字（舊）或 {t,tPM,ev,capAM,capPM,capPM2,capEve}（上午/下午分開＋
        含晚上＋各時段手動上限），三種都原封不動收下，要用的時候再交給 bkSchedVal 正規化。
        2026-08-21 修正：這裡曾經漏轉 tPM，物件格式重建時只留了 t/ev，
        害每次重新整理，下午老師數都會被讀回跟上午一樣，等於改了也沒用——
        Firebase 裡其實一直是對的，只是這裡讀出來的時候被砍掉了。
        2026-08-27：capAM/capPM/capPM2/capEve 這幾個手動上限欄位也曾經漏轉，
        是同一種疏漏——重新整理後手動設的上限會看起來像沒設過，一起補上。 */
  try{
    var j=await fbP;
    if(j)for(var k in j){
      var nv=bkSchedNorm(j[k]);
      if(nv!=null)m[String(k).replace(/-/g,"/")]=nv;
    }
  }catch(e){}
  bkSched=m; bkSchedAt=Date.now();
}
/* ══ 改班表前一定要先重抓當天的雲端資料（2026-09-23 修）══
   以前班表只在開頁時讀一次，之後按老師＋／−、設上限，都是拿「開頁當下」
   那份記憶體裡的資料整包寫回去。只要頁面開著沒重整（另一台電腦、手機、
   同事的分頁），期間別人設的手動上限，一按＋／−就被舊資料蓋掉——
   9/28 上限設 5、老師 2 位，家長卻看到還能約 4 位（10 − 已約 6），就是這樣來的。
   現在每次寫入前先抓這一天最新的值，只改要改的那一欄，其他欄位保留雲端現況。 */
async function bkSchedFresh(dateStr){
  if(!bkSched)bkSched={};
  var r=await fetch(bkf("/schedule/"+dateStr.replace(/\//g,"-")+".json"));
  if(!r.ok)throw new Error("HTTP "+r.status);
  var nv=bkSchedNorm(await r.json());
  if(nv!=null)bkSched[dateStr]=nv;
  else if(bkSchedSheet[dateStr]!=null)bkSched[dateStr]=bkSchedSheet[dateStr];
  else delete bkSched[dateStr];
}
/* 讀不到最新資料就不要寫，寧可請使用者再按一次，也不要拿舊資料蓋掉別人的設定 */
async function bkSchedFreshOrStop(dateStr){
  try{ await bkSchedFresh(dateStr); return true }
  catch(e){ alert("讀取最新班表失敗，這次沒有儲存，請檢查網路後再按一次。"); return false }
}
/* 班表的值 → {t, ev}。數字就是舊格式，晚上一律當沒開。 */
/* tPM（下午老師數）2026-08-17 新增：老師常常早上有排、下午沒排，
   原本白天三個時段（10-12、14-16、16-18）共用同一個數字，沒辦法反映這種情況。
   舊資料只有 t，沒有 tPM 就直接沿用 t（等於維持舊行為：整個白天同一個數字）。 */
function bkSchedVal(d){
  var v=bkSched?bkSched[d]:null;
  if(v==null)return null;
  if(typeof v==="object")return {t:Math.max(0,+v.t||0),
    tPM:(v.tPM==null?Math.max(0,+v.t||0):Math.max(0,+v.tPM||0)),
    ev:Math.max(0,+v.ev||0),
    h:+v.h||0, hPM:+v.hPM||0, hEv:+v.hEv||0, seat:v.seat||null,
    capAM:v.capAM!=null?Math.max(0,+v.capAM||0):null,
    capPM:v.capPM!=null?Math.max(0,+v.capPM||0):null,
    capPM2:v.capPM2!=null?Math.max(0,+v.capPM2||0):null,
    capEve:v.capEve!=null?Math.max(0,+v.capEve||0):null,
    capPrev:(v.capPrev&&typeof v.capPrev==="object")?v.capPrev:null};
  return {t:Math.max(0,+v||0),tPM:Math.max(0,+v||0),ev:0,h:0,hPM:0,hEv:0,capAM:null,capPM:null,capPM2:null,capEve:null,capPrev:null};
}
/* 沒特別指定的日子，看星期幾 */
function bkBaseOn(d){
  var p=String(d).split("/").map(Number);
  var w=new Date(p[0],p[1]-1,p[2]).getDay();
  return BK_BASE_WEEK[w]==null?1:BK_BASE_WEEK[w];
}
function bkTeachersOn(d){ /* 上午（10:00-12:00） */
  var v=bkSchedVal(d);
  return v?v.t:bkBaseOn(d);
}
function bkTeachersOnPM(d){ /* 下午（13:30-15:30、16:00-18:00） */
  var v=bkSchedVal(d);
  return v?v.tPM:bkBaseOn(d);
}
/* 晚上有幾位老師。沒排就是 0，代表那天晚上不開。 */
function bkEveOn(d){ var v=bkSchedVal(d); return v?v.ev:0 }
/* 老師排班算出來的「理論上限」，不受手動降上限影響——設定手動上限的畫面
   要顯示這個當參考基準，不然大熊看到的會是降過的數字，搞不清楚老師排班本身收幾位 */
/* 老師×5＋協助人員×1，最多 SEAT_CAP；沒老師就是 0。server.js、客人端 index.html 同一條 */
function bkTeacherCap(t,h){ return t>0?Math.min(t*CAP_PER_TEACHER+(h||0),SEAT_CAP):0 }
/* k＝"h"（上午）／"hPM"（下午）／"hEv"（晚上） */
function bkHelpOn(d,k){ var v=bkSchedVal(d); return v?v[k]:0 }
function bkRawCapOf(d){ return bkTeacherCap(bkTeachersOn(d),bkHelpOn(d,"h")) }
function bkRawCapOfPM(d){ return bkTeacherCap(bkTeachersOnPM(d),bkHelpOn(d,"hPM")) }
function bkRawEveCap(d){ return bkTeacherCap(bkEveOn(d),bkHelpOn(d,"hEv")) }
/* 實際生效的上限＝老師排班上限，跟大熊手動設的上限，取比較小的那個。
   手動上限是用來處理「位子還夠，但這時段已經有比較需要顧的學員，先別再排更多人」
   的情況，跟老師排班是兩件獨立的事——不會互相蓋掉對方。 */
function bkCapOf(d){ var v=bkSchedVal(d),b=bkRawCapOf(d); return (v&&v.capAM!=null)?Math.min(b,v.capAM):b }
function bkCapOfPM(d){ var v=bkSchedVal(d),b=bkRawCapOfPM(d); return (v&&v.capPM!=null)?Math.min(b,v.capPM):b }
/* 16:00-18:00 專用的手動上限，跟 13:30-15:30 的 capPM 是各自獨立的欄位，
   老師排班算出來的天花板（bkRawCapOfPM）還是共用同一套，因為兩個時段
   physically 是同一批下午老師，只有「要不要先限縮這個時段」是分開決定的。 */
function bkCapOfPM2(d){ var v=bkSchedVal(d),b=bkRawCapOfPM(d); return (v&&v.capPM2!=null)?Math.min(b,v.capPM2):b }
function bkEveCap(d){ var v=bkSchedVal(d),b=bkRawEveCap(d); return (v&&v.capEve!=null)?Math.min(b,v.capEve):b }
/* 這一天實際存在的時段。晚上有排才會多一格，白天三格維持原本一律顯示
   （容量是 0 就顯示「休」，不是把格子整個藏起來）。 */
function bkSlotsOn(d){ return bkEveOn(d)>0?SLOTS.concat([EVE_SLOT]):SLOTS.slice() }
/* ══ 一筆預約可能橫跨好幾個時段（2026-08-10）══════════════
   有人一畫就是一整天，三個時段都要佔。原本只有 slot 和 slot2
   兩個欄位，裝不下第三個。

   改成存 slots 陣列，同時保留 slot／slot2＝前兩個，
   舊的報表、行事曆、通知卡片照樣讀得到，不用一次全部改完。
   讀取端一律走這支，兩種格式都認得。 */
function bkSlotsOf(b){
  if(b&&Array.isArray(b.slots)&&b.slots.length)
    return b.slots.filter(Boolean);
  return [b&&b.slot,b&&b.slot2].filter(Boolean);
}
/* 這筆預約有沒有佔到某個表定時段 */
function bkHitsSlot(b,slot){
  return bkSlotsOf(b).some(function(x){ return x===slot||bkBase(x)===slot });
}
/* 截圖辨識抓到的是客人講話的原始文字（例如「下午兩點」「14:00」），
   不是系統的時段按鈕格式，這裡盡量猜一個最接近的時段，猜不出來就
   回傳 null 讓行政自己點——寧可不猜，也不要選錯又沒人發現（截圖的
   原始文字會另外顯示在旁邊，方便對照，猜錯了一眼就看得出來）。 */
var BK_CN_NUM={"零":0,"一":1,"二":2,"兩":2,"两":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9,"十":10};
/* 「四點」「十一點」這種中文數字時刻，客人打字比打阿拉伯數字常見，
   一定要先試中文數字再退到粗略猜測，不然「下午四點」會被籠統的
   「下午→抓15點」蓋過去，四點該落在16:00-18:00卻猜成14:00-16:00。 */
function bkCnHour(s){
  if(/^十[一二兩两三四五六七八九]?$/.test(s))return 10+(s.length>1?BK_CN_NUM[s[1]]:0);
  return BK_CN_NUM[s]!=null?BK_CN_NUM[s]:null;
}
function bkGuessSlot(text,dateStr){
  text=String(text||"");
  var hour=null, m=text.match(/(\d{1,2})[:：](\d{2})/);
  if(m){ hour=+m[1]; if(/下午|晚上|pm|PM/.test(text)&&hour<12)hour+=12 }
  else{
    m=text.match(/(\d{1,2})\s*[點点]/);
    if(m){ hour=+m[1];
      if(/下午|pm|PM/.test(text)&&hour<12)hour+=12;
      else if(/晚上|晚間/.test(text)&&hour<12)hour+=12; }
    else{
      m=text.match(/([一二兩两三四五六七八九十]{1,3})\s*[點点]/);
      if(m){ var ch=bkCnHour(m[1]);
        if(ch!=null){ hour=ch;
          if(/下午|pm|PM/.test(text)&&hour<12)hour+=12;
          else if(/晚上|晚間/.test(text)&&hour<12)hour+=12; }
      }
    }
  }
  if(hour==null){
    if(/上午|早上/.test(text))hour=10;
    else if(/中午/.test(text))hour=12;
    else if(/下午/.test(text))hour=15;
    else if(/晚上|晚間/.test(text))hour=19;
  }
  if(hour==null)return null;
  var avail=bkSlotsOn(dateStr||"");
  if(hour>=18)return avail.indexOf(EVE_SLOT)>=0?EVE_SLOT:null;
  if(hour>=16)return avail.indexOf("16:00-18:00")>=0?"16:00-18:00":null;
  if(hour>=13)return avail.indexOf("13:30-15:30")>=0?"13:30-15:30":null;
  /* 12:00~13:59 落在「10-12」跟「14-16」中間的空檔，沒有對應的表定時段，
     硬塞進 10:00-12:00 比留白更糟——那個時段可能早就額滿或已經過了，
     畫面卻看起來「已經選好」，容易被忽略直接送出。猜不準就不選，
     讓人自己從「其他加開時段」或「自訂」挑，跟這支函式一貫的原則一致。 */
  if(hour>=9&&hour<12)return avail.indexOf("10:00-12:00")>=0?"10:00-12:00":null;
  return null;
}
/* 依開始時間排序，順序亂填也不影響 */
function bkSortSlots(list){
  return list.slice().sort(function(a,b){
    var f=function(x){ var m=String(x).match(/(\d{1,2}):(\d{2})/); return m?+m[1]*60+ +m[2]:9999 };
    return f(a)-f(b);
  });
}
/* 某個時段的容量。晚上走晚上的老師數，10-12 走上午，14-16／16-18 走下午。
   slot 可能是手動登記那種加開時段（例如 09:30-11:30），先用 bkBase 對回表定時段。 */
function bkRawCapOfSlot(d,slot){
  if(slot===EVE_SLOT)return bkRawEveCap(d);
  var base=bkBase(slot)||slot;
  return base==="10:00-12:00"?bkRawCapOf(d):bkRawCapOfPM(d);
}
function bkCapOfSlot(d,slot){
  if(slot===EVE_SLOT)return bkEveCap(d);
  var base=bkBase(slot)||slot;
  if(base==="10:00-12:00")return bkCapOf(d);
  if(base==="16:00-18:00")return bkCapOfPM2(d);
  return bkCapOfPM(d);
}
/* 三個數字（上午／下午／晚上）packing成要存進 Firebase 的格式：
   上午下午一樣、晚上沒開，就存成單一數字（維持舊格式，資料乾淨）；
   其他情況才用物件存三個欄位分開。 */
/* capPrev：時段「關閉預約」前原本設的上限，重新開放時還原用。
   只有後台自己看，客人端、伺服器建自己的物件時不讀這欄，不影響名額計算。 */
function bkSchedPack(tAM,tPM,ev,capAM,capPM,capEve,capPM2,capPrev,help){
  tAM=Math.max(0,+tAM||0); tPM=Math.max(0,+tPM||0); ev=Math.max(0,+ev||0);
  if(capPrev&&!Object.keys(capPrev).length)capPrev=null;
  help=help||{};
  var hasCap=capAM!=null||capPM!=null||capEve!=null||capPM2!=null||!!capPrev||!!(help.h||help.hPM||help.hEv)||!!(help.seat&&Object.keys(help.seat).length);
  if(tAM===tPM&&ev===0&&!hasCap)return tAM;
  var o={t:tAM,tPM:tPM,ev:ev};
  if(capAM!=null)o.capAM=capAM;
  if(capPM!=null)o.capPM=capPM;
  if(capPM2!=null)o.capPM2=capPM2;
  if(capEve!=null)o.capEve=capEve;
  if(capPrev)o.capPrev=capPrev;
  ["h","hPM","hEv"].forEach(function(k){ if(help[k])o[k]=help[k] });
  if(help.seat&&Object.keys(help.seat).length)o.seat=help.seat;
  return o;
}
/* 改上午老師數：先改本地讓畫面立刻反應，再寫回 Firebase */
async function bkSetTeachers(dateStr,val){
  if(!(await bkSchedFreshOrStop(dateStr)))return;
  if(val===null){ delete bkSched[dateStr] }
  else{
    var cur0=bkSchedVal(dateStr)||{};
    bkSched[dateStr]=bkSchedPack(val,bkTeachersOnPM(dateStr),bkEveOn(dateStr),cur0.capAM,cur0.capPM,cur0.capEve,cur0.capPM2,cur0.capPrev,cur0);
  }
  await bkSchedWrite(dateStr,val===null?null:bkSched[dateStr]);
}
/* 改下午老師數，上午跟晚上不動 */
async function bkSetTeachersPM(dateStr,val){
  if(!(await bkSchedFreshOrStop(dateStr)))return;
  var cur1=bkSchedVal(dateStr)||{};
  var packed=bkSchedPack(bkTeachersOn(dateStr),val,bkEveOn(dateStr),cur1.capAM,cur1.capPM,cur1.capEve,cur1.capPM2,cur1.capPrev,cur1);
  /* 三個都跟星期預設一樣、又沒設手動上限 → 整筆刪掉，格子回到「未指定」 */
  if(typeof packed==="number"&&packed===bkBaseOn(dateStr)&&bkSchedVal(dateStr)){
    delete bkSched[dateStr];
    await bkSchedWrite(dateStr,null);
    return;
  }
  bkSched[dateStr]=packed;
  await bkSchedWrite(dateStr,packed);
}
/* 只改晚上，上午下午不動 */
async function bkSetEve(dateStr,ev){
  if(!(await bkSchedFreshOrStop(dateStr)))return;
  var cur2=bkSchedVal(dateStr)||{};
  var packed=bkSchedPack(bkTeachersOn(dateStr),bkTeachersOnPM(dateStr),ev,cur2.capAM,cur2.capPM,cur2.capEve,cur2.capPM2,cur2.capPrev,cur2);
  /* 晚上關掉、上午下午又都是星期預設值、又沒設手動上限 → 整筆刪掉，格子回到「未指定」 */
  if(typeof packed==="number"&&packed===bkBaseOn(dateStr)&&bkSchedVal(dateStr)){
    delete bkSched[dateStr];
    await bkSchedWrite(dateStr,null);
    return;
  }
  bkSched[dateStr]=packed;
  await bkSchedWrite(dateStr,packed);
}
async function bkSetHelpers(dateStr,key,n){
  if(!(await bkSchedFreshOrStop(dateStr)))return;
  var c=bkSchedVal(dateStr)||{t:bkBaseOn(dateStr),tPM:bkBaseOn(dateStr),ev:0};
  c[key]=n;
  var packed=bkSchedPack(c.t,c.tPM,c.ev,c.capAM,c.capPM,c.capEve,c.capPM2,c.capPrev,c);
  if(typeof packed==="number"&&packed===bkBaseOn(dateStr)){
    delete bkSched[dateStr];
    return await bkSchedWrite(dateStr,null);
  }
  bkSched[dateStr]=packed;
  return await bkSchedWrite(dateStr,packed);
}
/* 某一天某時段的座位數。cfg 傳 null ＝恢復平常的數字。只影響座位表，不影響線上名額。 */
async function bkSetSeats(dateStr,slot,cfg){
  if(!(await bkSchedFreshOrStop(dateStr)))return false;
  var c=bkSchedVal(dateStr)||{t:bkBaseOn(dateStr),tPM:bkBaseOn(dateStr),ev:0};
  var seat=Object.assign({},c.seat);
  if(cfg)seat[bkCapKind(slot)]=cfg; else delete seat[bkCapKind(slot)];
  c.seat=seat;
  var packed=bkSchedPack(c.t,c.tPM,c.ev,c.capAM,c.capPM,c.capEve,c.capPM2,c.capPrev,c);
  if(typeof packed==="number"&&packed===bkBaseOn(dateStr)){
    delete bkSched[dateStr];
    return await bkSchedWrite(dateStr,null);
  }
  bkSched[dateStr]=packed;
  return await bkSchedWrite(dateStr,packed);
}
async function bkSchedWrite(dateStr,val){
  var path=bkf("/schedule/"+dateStr.replace(/\//g,"-")+".json");
  try{
    var r=(val===null)?await staffDb(path,{method:"DELETE"})
      :await staffDb(path,{method:"PUT",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(val)});
    if(!r.ok)throw new Error("HTTP "+r.status);
    return true;
  }catch(e){ alert("班表儲存失敗，請檢查網路連線"); return false }
}
/* 這個時段（10:00-12:00／13:30-15:30／16:00-18:00／晚上）對到 bkSchedVal
   裡哪一個手動上限欄位。13:30-15:30 跟 16:00-18:00 以前共用 capPM，
   2026-08-27 拆開成 capPM／capPM2，兩個時段的手動上限才能各自獨立設定
   （老師排班本身還是共用同一個下午老師數，這裡只拆手動上限這一層）。 */
function bkCapKind(slot){
  if(slot===EVE_SLOT)return "capEve";
  var base=bkBase(slot)||slot;
  if(base==="10:00-12:00")return "capAM";
  if(base==="16:00-18:00")return "capPM2";
  return "capPM";
}
/* 手動限某個時段最多收幾位，跟老師排班算出來的上限互相取較小值。
   用來處理「位子還夠，但這個時段已經有比較需要顧的學員，先別再排更多人進來」，
   跟老師人數是兩件獨立的事，不會互相蓋掉。這份資料跟客人線上預約共用同一個
   /schedule 節點，改了之後客人那邊看到的名額會馬上跟著變少。
   val 傳 null ＝清除這個時段的手動上限，恢復照老師排班算。 */
async function bkSetCap(dateStr,slot,val,closing){
  if(!(await bkSchedFreshOrStop(dateStr)))return;
  var cur=bkSchedVal(dateStr)||{t:bkBaseOn(dateStr),tPM:bkBaseOn(dateStr),ev:0,capAM:null,capPM:null,capPM2:null,capEve:null,capPrev:null};
  var kind=bkCapKind(slot);
  /* 關閉：記下原本的上限（沒設就記 -1 代表「不限」）；其他任何改上限的動作都清掉這筆記錄 */
  var capPrev={}; for(var pk in (cur.capPrev||{}))if(pk!==kind)capPrev[pk]=cur.capPrev[pk];
  if(closing&&cur[kind]!==0)capPrev[kind]=cur[kind]==null?-1:cur[kind];
  else if(closing&&cur.capPrev&&cur.capPrev[kind]!=null)capPrev[kind]=cur.capPrev[kind];
  var capAM=kind==="capAM"?val:cur.capAM;
  var capPM=kind==="capPM"?val:cur.capPM;
  var capPM2=kind==="capPM2"?val:cur.capPM2;
  var capEve=kind==="capEve"?val:cur.capEve;
  var packed=bkSchedPack(cur.t,cur.tPM,cur.ev,capAM,capPM,capEve,capPM2,capPrev,cur);
  if(typeof packed==="number"&&packed===bkBaseOn(dateStr)&&bkSchedVal(dateStr)){
    delete bkSched[dateStr];
    return await bkSchedWrite(dateStr,null);
  }
  bkSched[dateStr]=packed;
  return await bkSchedWrite(dateStr,packed);
}
/* ══ 時段關閉／重新開放預約（2026-09-23）══
   關閉＝把這個時段的手動上限設成 0。容量公式本來就是「老師排班 vs 手動上限取小」，
   所以客人線上預約頁、AI 客服查名額、後台三邊不用改就會一起把這格當成額滿，
   不會有哪一邊漏改對不起來的問題。已經約好的人不受影響，只是不再收新的。
   重新開放時還原成關閉前的上限（原本沒設就回到照老師排班）。 */
function bkIsClosed(d,sl){ var v=bkSchedVal(d); return !!(v&&v[bkCapKind(sl)]===0) }
async function bkToggleClosed(dsNow,sl){
  if(!(await bkSchedFreshOrStop(dsNow)))return;
  if(bkIsClosed(dsNow,sl)){
    var own=window.bbSlotOwner&&bbSlotOwner(dsNow,sl);
    if(own&&!confirm("這個時段是「"+own.org+"」包班擋掉的。\n\n確定要重新開放給客人線上預約嗎？"))return;
    var v=bkSchedVal(dsNow), prev=v&&v.capPrev?v.capPrev[bkCapKind(sl)]:null;
    /* 包班那筆也要跟著改，兩邊才對得起來 */
    if((await bkSetCap(dsNow,sl,(prev==null||prev<0)?null:prev))&&own){
      try{ await bbOnSlotReopened(dsNow,sl) }catch(e){ alert("時段已重新開放，但包班資料沒更新到，請到包班頁確認。") }
    }
  }else{
    var bbr=window.bbSlotPair?bbSlotPair(dsNow,sl,bkSlotsOn(dsNow)):null;
    if(!confirm(dsNow+" "+sl+(bbr?" 有「"+bbr.org+"」包班，":" ")+"要關閉線上預約嗎？\n\n客人和 AI 客服都會看到這個時段額滿，已經約好的人不受影響。"))return;
    if((await bkSetCap(dsNow,sl,0,true))&&bbr){
      try{ await bbOnSlotClosed(dsNow,sl) }catch(e){ alert("時段已關閉，但包班資料沒更新到，請到包班頁確認。") }
    }
  }
  bkRender();
}
/* ══ 包班擋名額（2026-10-29，baoban.js 用）══
   內場包班＝那個時段整個關閉線上預約，跟上面「關閉預約」同一套（手動上限設 0），
   客人頁、AI 客服、後台不用另外改。包班取消／改日期時才由 baoban.js 叫 reopen 還原。 */
/* 這個人有沒有權限看某個分頁（auth.js 沒權限的會設 display:none；自己在「整理選單」藏起來的不算） */
function bkTabAllowed(k){ var t=document.querySelector('.tabs .tab[data-tab="'+k+'"]'); return !!t&&t.style.display!=="none" }
window.bkBbApi={
  slotsOn:async function(dateStr){ await bkLoadSched(); return bkSlotsOn(dateStr) },
  isClosed:function(dateStr,sl){ return bkIsClosed(dateStr,sl) },
  slotsNow:function(dateStr){ return bkSlotsOn(dateStr) },
  /* 回傳 "closed"＝這次關的；"already"＝本來就關著（不是包班關的，之後不要替別人打開）；false＝失敗 */
  close:async function(dateStr,sl){
    if(!(await bkSchedFreshOrStop(dateStr)))return false;
    if(bkIsClosed(dateStr,sl))return "already";
    return (await bkSetCap(dateStr,sl,0,true))?"closed":false;
  },
  reopen:async function(dateStr,sl){
    if(!(await bkSchedFreshOrStop(dateStr)))return false;
    if(!bkIsClosed(dateStr,sl))return true;
    var v=bkSchedVal(dateStr), prev=v&&v.capPrev?v.capPrev[bkCapKind(sl)]:null;
    return !!(await bkSetCap(dateStr,sl,(prev==null||prev<0)?null:prev));
  },
  /* 這個時段已經約了哪些客人（擋之前先提醒，已約的人不會被取消） */
  booked:async function(dateStr,sl){
    var all=await bkFetchAll();
    if(!all)throw new Error("預約資料沒讀到");
    return Object.keys(all).map(function(k){ return all[k] }).filter(function(b){
      return b&&b.date===dateStr&&b.status!=="cancelled"&&b.status!=="expired"&&bkHitsSlot(b,sl) })
      .map(function(b){ return {name:(b.customer&&b.customer.name)||"—",people:+b.people||0} });
  },
  /* 今日排課已經畫出來過才重畫（還沒登入／還沒開過就不要搶先去抓預約） */
  render:function(){ var r=document.getElementById("bkRoot");
    if(r&&r.children.length&&document.getElementById("tab-today").classList.contains("active"))bkRender(true) }
};
function bkCapOpen(dsNow,sl){
  var kind=bkCapKind(sl);
  var cur=bkSchedVal(dsNow);
  var curCap=cur?cur[kind]:null;
  var rawCap=kind==="capEve"?bkRawEveCap(dsNow):(kind==="capAM"?bkRawCapOf(dsNow):bkRawCapOfPM(dsNow));
  bkSheet('<h3 style="margin:0 0 4px">'+esc(sl)+'　手動限人數</h3>'+
    '<div class="bk-hint" style="padding:0 2px 14px">老師排班算出來可收 '+rawCap+' 位。'+
    (curCap!=null
      ?(curCap<rawCap
        ?'目前手動限到 <b>'+curCap+'</b> 位，比排班上限少，正在生效中。'
        :'目前存的數字是 '+curCap+'，跟排班上限一樣多，等於沒有實際限制。')
      :'目前沒有額外限制。')+
    '<br>要打的數字要比 '+rawCap+' 小才會真的擋住新預約，例如已經約了幾位就先打幾位。'+
    '設定後這個時段的客人線上預約名額會馬上跟著變少，老師排班不受影響，'+
    '純粹是「這個時段先不要再排更多人進來」。</div>'+
    '<div class="bk-f"><label>手動上限（留空＝不限制，照老師排班的 '+rawCap+' 位）</label>'+
      '<input id="bkCapVal" inputmode="numeric" placeholder="例如 3" value="'+(curCap!=null?curCap:"")+'"></div>'+
    '<div class="bk-act"><button class="bk-cancel" id="bkCapX">取消</button>'+
      '<button class="bk-save" id="bkCapOK">儲存</button></div>');
  document.getElementById("bkCapX").onclick=bkClose;
  document.getElementById("bkCapOK").onclick=async function(){
    var raw=document.getElementById("bkCapVal").value.trim();
    var val=raw===""?null:Math.max(0,+raw||0);
    await bkSetCap(dsNow,sl,val);
    bkClose(); bkRender();
  };
}
/* 任一天的有效預約：bkList 只有畫面那天，表單選別天（例如「約下次」）要從整包裡撈 */
function bkDayRows(d){
  var all=window.bkBookingsSnap&&window.bkBookingsSnap.all;
  var src=all?Object.keys(all).map(function(k){ var o=all[k]; if(o)o.id=k; return o }):bkList;
  return src.filter(function(b){ return b&&b.date===d&&b.status!=="cancelled"&&b.status!=="expired" })
    .sort(function(a,c){ return String(a.slot).localeCompare(String(c.slot)) });
}
/* 那個時段還剩幾位 */
function bkSlotInfo(dateStr,slot,excludeId){
  var cap=bkCapOfSlot(dateStr,slot);
  var rows=bkDayRows(dateStr).filter(function(b){ return bkHitsSlot(b,slot)&&b.id!==excludeId });
  var used=rows.reduce(function(s,b){ return s+(+b.people||0) },0);
  return {cap:cap,used:used,left:cap-used,groups:rows.length,
    names:rows.map(function(b){ return (b.customer&&b.customer.name)||"—" })};
}
function bkLeft(dateStr,slot){ return bkSlotInfo(dateStr,slot).left }

function ds(d){ var p=function(n){return String(n).padStart(2,"0")};
  return d.getFullYear()+"/"+p(d.getMonth()+1)+"/"+p(d.getDate()) }
var WD=["日","一","二","三","四","五","六"];

async function jget(u){ try{ var r=await (await fetch(u)).json(); return (r&&r.error)?null:r }catch(e){ return null } }

/* ── 載入 ── */
/* strict=true：讀不到就丟錯、不動現有資料，讓今日排課顯示連線錯誤，
   不會畫出「0 組預約」讓人以為今天沒客人（2026-11-05）。 */
async function bkLoad(strict){
  var got=await bkMirGet();
  if(!got)got=await bkFetchAll();
  if(!got&&strict)throw new Error("預約資料沒讀到");
  /* 留一份給 inventory.js 的備料預警用，它剛好在畫完排課板後馬上要同一包預約，
     不用再下載一次（整包 400 多 KB，手機上很有感）。抓失敗就不留，讓它自己抓。 */
  if(got)window.bkBookingsSnap={at:Date.now(),all:got};
  var all=got||{};
  var d=ds(bkDate);
  var raw=Object.keys(all).map(function(k){ var o=all[k]; o.id=k; return o });
  /* 客人自己取消、還沒有人按「知道了」的，全部留著顯示在今日排課最上面。
     以前只跳一次桌面通知、卡片直接消失，沒注意到就等於沒發生過（2026-09-26 老闆回報）。
     已經過了上課日的就不用再提醒了。 */
  var todayK=ds(new Date());
  bkCustCancels=raw.filter(function(b){
    return b.status==="cancelled"&&b.cancelledBy==="customer"&&!b.cancelAck&&String(b.date||"")>=todayK })
    .sort(function(a,c){ return String(a.date+a.slot).localeCompare(String(c.date+c.slot)) });
  var arr=raw.filter(function(b){ return b.status!=="cancelled" && b.status!=="expired" });
  /* 每一天有幾組幾位。反正整包都抓回來了，順手算一算，
     日期月曆才有東西可以顯示，不用再跑一次資料庫。 */
  bkByDate={};
  arr.forEach(function(b){
    var k=String(b.date||""); if(!k)return;
    if(!bkByDate[k])bkByDate[k]={groups:0,people:0,done:0};
    bkByDate[k].groups++;
    bkByDate[k].people+=(+b.people||0);
    if(b.checkout)bkByDate[k].done++;
  });
  bkList=arr.filter(function(b){ return b.date===d })
    .sort(function(a,b){ return String(a.slot).localeCompare(String(b.slot)) });
  bkAllWeb=arr.filter(function(b){ return b.source==="web" });
  bkUnpaid=bkUnpaidFrom(raw,todayK);
  bkBuildHist(arr);
  /* 國圖的紀錄另外抓（伺服器 /staff/guotu op:hist），抓到了才補進來重畫，不擋排課板 */
  bkLoadGtHist().then(function(changed){ if(changed){ bkBuildHist(arr); bkRender(true) } });
  bkUpdateNewBadge();
  bkStartLiveWatch();
}

/* ══ 來店紀錄：這位客人之前哪幾天真的來上過課 ══
   二次來上體驗課要收原價（2026-09-23 老闆要求），排課當下就要看得到。
   「來過」＝有核銷或按過已報到，取消的、沒到的不算。
   電話跟手動配對的會員電話都當鑰匙，客人換格式填電話也對得起來。
   注意：預約系統 2026/07/30 才開始用，那之前（夯客時代）的來店紀錄這裡查不到。 */
var bkHist={};
function bkKeysOf(b){
  var ks=[bkNorm(b.customer&&b.customer.phone),bkNorm(b.memberPhone)].filter(Boolean);
  /* 沒留電話的（ks 是空的）要回空陣列，不能回 [undefined]，
     不然所有沒電話的客人會被當成同一個人，互相算成「來過」。 */
  return ks.length===2&&ks[0]===ks[1]?[ks[0]]:ks;
}
function bkBuildHist(arr){
  bkHist={};
  arr.forEach(function(b){
    if(!(b.checkout||b.attend==="in"))return;
    bkKeysOf(b).forEach(function(k){ (bkHist[k]=bkHist[k]||[]).push(b) });
  });
  bkGtHist.forEach(function(v){ var k=bkNorm(v.customer.phone); if(k)(bkHist[k]=bkHist[k]||[]).push(v) });
}
/* 國圖店的來店紀錄（2026-12-20 大熊：體驗價一人一次，不分哪一店）。
   國圖沒有報到／核銷，所以「上課日已經過了、沒取消」就當作來過。
   國圖的單只有一行課程文字「課名（規格）×1＋加購、課名…」，切成跟旗艦一樣的 items。 */
var bkGtHist=[], bkGtAt=0, bkGtP=null;
function bkGtItems(course){
  return String(course||"").split("、").map(function(t){
    var nm=t.replace(/[（(×＋].*$/,"").trim(), sp=(t.match(/[（(]([^）)]*)[）)]/)||[])[1]||"";
    return nm?{name:nm,spec:sp}:null }).filter(Boolean);
}
function bkLoadGtHist(){
  if(bkGtP)return bkGtP.then(function(){ return false });
  if(Date.now()-bkGtAt<5*60000||typeof staffApi!=="function")return Promise.resolve(false);
  var today=ds(new Date()).replace(/\//g,"-");
  bkGtP=staffApi("/staff/guotu",{op:"hist",date:today}).then(function(j){
    if(!j||!j.ok||!Array.isArray(j.list))return false;
    bkGtHist=j.list.filter(function(x){ return x.date<today&&x.phone }).map(function(x){
      return {id:"gt:"+x.date+":"+x.id, gt:1, date:x.date.replace(/-/g,"/"), customer:{name:x.name||"",phone:x.phone}, items:bkGtItems(x.course)} });
    bkGtAt=Date.now(); return true;
  }).catch(function(){ return false }).then(function(r){ bkGtP=null; return r });
  return bkGtP;
}
/* 這筆預約之前（日期更早）的來店紀錄，新的排前面 */
function bkPastVisits(b){
  var seen={}, out=[];
  bkKeysOf(b).forEach(function(k){ (bkHist[k]||[]).forEach(function(v){
    if(v.id===b.id||seen[v.id]||!(String(v.date)<String(b.date)))return;
    seen[v.id]=1; out.push(v);
  }) });
  return out.sort(function(x,y){ return String(y.date).localeCompare(String(x.date)) });
}
function bkIsTrial(b){
  return (b.items||[]).some(function(i){ return /體驗/.test(String(i.name||"")+String(i.spec||"")) });
}
/* 繪畫＝試算表「我想學畫畫」那一類（選圖繪畫、創作繪畫、邏輯素描），其他都算多媒材。
   優先照試算表分類判斷，課程表還沒載入就用名稱比對。 */
function bkIsPainting(v){
  var it=v.items||[]; if(!it.length)return false;
  return it.every(function(i){
    var c=(bkCourses||[]).filter(function(x){ return x.name===i.name })[0];
    return c?c.cat==="我想學畫畫":/^(選圖繪畫|創作繪畫|邏輯素描|零基礎繪畫)/.test(String(i.name||"")) });
}
/* 單一品項是繪畫還是多媒材（2026-10-25 價格分兩類用，跟伺服器 catGroupOf 同一條） */
function bkItemGrp(i){
  var nm=String(i&&i.name||""), c=(bkCourses||[]).filter(function(x){ return x.name===nm })[0];
  var cat=c?((c._row&&c._row.home)||c.cat):"";
  return (cat==="我想學畫畫"||/^(選圖繪畫|創作繪畫|邏輯素描|零基礎繪畫)/.test(nm))?"paint":"mixed";
}
/* 同一支電話可能是一家人（兄弟姊妹共用爸媽的電話），
   上次來的如果不是這次這位，前面標出名字，才不會把哥哥的紀錄當成弟弟的。 */
function bkVisitWho(v,b){
  var a=String(v.customer&&v.customer.name||"").trim(), c=String(b&&b.customer&&b.customer.name||"").trim();
  return a&&c&&a!==c?"【"+a+"】":"";
}
function bkVisitItems(v){
  return (v.items||[]).map(function(i){ return i.name+(i.spec?"("+i.spec+")":"") }).join("、");
}

/* ══ 客人自己用 LINE 預約的提醒紅點 ══════════════════════
   老闆不想收 LINE 個人／群組推播，改成後台這裡直接顯示：
   距離上次點開「已讀」，客人自己送出的新預約（source==="web"，
   手動登記的 source==="manual" 不算，那些是自己打的，不用提醒自己）
   有幾筆。用 ts（送出時間的 ISO 字串）比字典序就能判斷先後，
   不用額外存 id 對照表。 */
var bkAllWeb=[];
/* 待收訂金（2026-12-21 老闆要求：沒付訂金也要登記，但要在後台提醒）。
   上課日是今天以後、還沒核銷、訂金狀態是「待收」的都算。
   LINE Pay 超過時限沒付、被 /cron/release 標成 expired 的也列出來，不然人就不見了。 */
var bkUnpaid=[];
function bkUnpaidFrom(raw,todayK){
  var live={};
  raw.forEach(function(b){ if(b.status!=="cancelled"&&b.status!=="expired")
    live[bkNorm((b.customer&&b.customer.phone)||"")+"|"+b.date]=1 });
  return raw.filter(function(b){
    if(b.status==="cancelled"||b.checkout||String(b.date||"")<todayK)return false;
    if(bkDepState(b).s!=="wait")return false;
    /* 放掉之後客人又重約同一天的，只留新的那筆 */
    var ph=bkNorm((b.customer&&b.customer.phone)||"");
    return !(b.status==="expired"&&ph&&live[ph+"|"+b.date]);
  }).sort(function(a,c){ return String(a.date+a.slot).localeCompare(String(c.date+c.slot)) });
}
/* 登記超過一天（要提醒客人了）、兩天內就要上課、或名額已放掉 → 亮紅 */
function bkUnpaidUrgent(b){
  var soon=new Date(); soon.setDate(soon.getDate()+2);
  return b.status==="expired"||String(b.date)<=ds(soon)||
    (b.ts&&ds(new Date(b.ts))<ds(new Date()));
}
/* 預約和會員名單是同時載入的，清單可能比名單早算好，畫的時候再濾一次會員 */
function bkUnpaidNow(){ return bkUnpaid.filter(function(b){ return bkDepState(b).s==="wait" }) }
function bkUnpaidHtml(){
  return bkUnpaidNow().map(function(b){
    var c=b.customer||{}, dp=bkDepState(b), at=b.ts?new Date(b.ts):null;
    return '<div class="bk-prow"><span><b>'+esc(c.name||"客人")+'</b>'+(c.phone?'　'+esc(c.phone):'')+
      (bkUnpaidUrgent(b)?'　<b class="bk-shred">'+(b.status==="expired"?"名額已放掉":"要提醒")+'</b>':'')+
      '<small>'+esc(b.date)+' '+esc(b.actualTime||b.slot||"")+'　'+(+b.people||1)+' 位・$'+dp.amt.toLocaleString()+
      (at?'・'+(at.getMonth()+1)+'/'+at.getDate()+' 登記':'')+(b.createdBy?' '+esc(b.createdBy):'')+'</small></span>'+
      '<button class="bk-shedit" data-upday="'+esc(b.date)+'">看當天</button>'+
      (b.source==="manual"?'<button class="bk-shedit" data-upfree="'+esc(b.id)+'">不用收</button>':'')+
      '<button class="bk-shgo" data-updep="'+esc(b.id)+'">收訂金</button></div>';
  }).join("");
}
var bkCustCancels=[];
function bkCancelBannerHtml(){
  if(!bkCustCancels.length)return "";
  return '<div class="bk-cxbar"><div class="bk-cxh">⚠️ 客人自己取消了 '+bkCustCancels.length+
    ' 筆預約，確認過（材料、老師人力調整好）再按「知道了」</div>'+
    bkCustCancels.map(function(b){
      var dp=String(b.date||"").split("/"), d=new Date(+dp[0],(+dp[1]||1)-1,+dp[2]||1);
      var at=b.cancelledAt?new Date(b.cancelledAt):null;
      return '<div class="bk-cxrow"><span><b>'+esc((b.customer&&b.customer.name)||"客人")+'</b>　'+
        esc(b.date)+'（'+WD[d.getDay()]+'）'+esc(b.actualTime||b.slot||"")+'　'+(+b.people||"?")+' 位'+
        (at?'<small>取消於 '+(at.getMonth()+1)+'/'+at.getDate()+' '+
          ("0"+at.getHours()).slice(-2)+':'+("0"+at.getMinutes()).slice(-2)+'</small>':'')+
        '</span><button class="bk-cxok" data-cxok="'+esc(b.id)+'">知道了</button></div>';
    }).join("")+'</div>';
}
/* ══ 先收訂金、時間待約（2026-09-29）════════════════════
   家長常常先付訂金、之後才決定哪天來。以前沒有日期就沒辦法登記，
   錢收了卻沒有任何紀錄。

   不另開新資料表：直接寫進現金流本來就在讀的 otto2-2026/deposits，
   多標一個 hold:true、bookingId 留空。這樣收款那天的現金流馬上就對，
   不用等排好時間。之後按「排時間」開一般的登記表單，登記完把
   bookingId 補上，預約單的 deposit 也標成已收，核銷時照常扣抵。
   刻意不在 /bookings 建一筆沒有日期的預約——客服機器人、提醒推播、
   容量計算都是讀那一包，塞一筆沒日期的進去不知道哪邊會壞。 */
var bkHolds=[];
async function bkLoadHolds(){
  try{
    var r=await staffDb(salf("/deposits.json")); if(!r.ok)return;
    var all=await r.json()||{};
    bkHolds=Object.keys(all).map(function(k){ var o=all[k]; if(o)o.id=k; return o })
      .filter(function(o){ return o&&o.hold&&!o.bookingId&&!o.voided })
      .sort(function(a,c){ return String(a.date||"").localeCompare(String(c.date||"")) });
  }catch(e){ /* 抓失敗就留著上次的清單，不要整塊消失讓人以為錢不見了 */ }
}
function bkHoldBannerHtml(){
  if(!bkHolds.length)return "";
  return '<div class="bk-hdbar"><div class="bk-hdh">💰 已收訂金、還沒約時間：'+bkHolds.length+' 位</div>'+
    bkHolds.map(function(h){
      var ppl=(+h.adults||0)+(+h.kids||0);
      return '<div class="bk-hdrow"><span><b>'+esc(h.customer||"客人")+'</b>'+
        (h.phone?'　'+esc(h.phone):'')+
        '<small>訂金 $'+(+h.amount||0).toLocaleString()+'・'+esc(bkDepWayName(h.way,bkLpOf(h)))+
          (h.last5?'（末五碼 '+esc(h.last5)+'）':'')+'・'+esc(h.date||"")+' 收'+
          (ppl?'・'+ppl+' 位':'')+(h.by?'・'+esc(h.by)+' 登記':'')+
          (h.note?'<br>'+esc(h.note):'')+'</small></span>'+
        '<button class="bk-hdedit" data-hded="'+esc(h.id)+'">修改</button>'+
        '<button class="bk-hdgo" data-hdgo="'+esc(h.id)+'">排時間</button></div>';
    }).join("")+'</div>';
}
/* 新增或修改一筆待約訂金。holdId 沒帶就是新增 */
function bkHoldSheet(holdId){
  var h=holdId?bkHolds.filter(function(x){ return x.id===holdId })[0]:null;
  if(holdId&&!h)return;
  var way=(h&&h.way)||"linepay", lp=way==="linepay"?bkLpOf(h):"";
  function needsLast5(w){ return w==="linepay"||w==="transfer" }
  var today=ds(new Date()).replace(/\//g,"-");
  bkSheet(
   '<h3>'+(h?"修改待約訂金":"先收訂金（還沒約時間）")+'</h3>'+
   '<div class="bk-sh2">錢先記進現金流，之後在今日排課最上面按「排時間」補上日期時段就好</div>'+
   '<div class="bk-f2"><div class="bk-f"><label>姓名 *</label><input id="hdName" value="'+esc(h&&h.customer||"")+'"></div>'+
     '<div class="bk-f"><label>電話</label><input id="hdPhone" inputmode="tel" value="'+esc(h&&h.phone||"")+'"></div></div>'+
   '<div class="bk-f2"><div class="bk-f"><label>大人（知道的話）</label>'+
       '<input id="hdAdult" inputmode="numeric" value="'+(h?(+h.adults||0):1)+'"></div>'+
     '<div class="bk-f"><label>小孩</label><input id="hdKid" inputmode="numeric" value="'+(h?(+h.kids||0):0)+'"></div></div>'+
   '<div class="bk-f"><label>訂金金額 *</label><input id="hdAmt" inputmode="numeric" value="'+(h?(+h.amount||0):DEPOSIT_AMT)+'"></div>'+
   '<div class="bk-f"><label>實際收款方式</label><div class="bk-ways" id="hdWays"></div></div>'+
   '<div class="bk-f" id="hdLast5Wrap" style="display:none"><label id="hdLast5Label">末五碼</label>'+
     '<input id="hdLast5" inputmode="numeric" maxlength="5" placeholder="例如 12345" value="'+esc(h&&h.last5||"")+'"></div>'+
   '<div class="bk-f"><label>收款日期</label>'+
     '<input id="hdDate" type="date" value="'+(h&&h.date?String(h.date).replace(/\//g,"-"):today)+'"></div>'+
   '<div class="bk-f"><label>備註</label><textarea id="hdNote" rows="2" placeholder="例：想上兒童課，大概下個月，週末">'+
     esc(h&&h.note||"")+'</textarea></div>'+
   '<div class="bk-act">'+
     (h?'<button class="bk-cancel" id="hdDel">作廢</button>':'')+
     '<button class="bk-cancel" id="hdX">關閉</button>'+
     '<button class="bk-save" id="hdOK">'+(h?"儲存修改":"確認已收")+'</button></div>');
  document.getElementById("hdX").onclick=bkClose;
  function drawWays(){
    bkDepWaysDraw("hdWays",way,lp,function(k,l){ way=k; lp=l; drawWays() });
    var wrap=document.getElementById("hdLast5Wrap");
    if(needsLast5(way)){
      wrap.style.display="block";
      document.getElementById("hdLast5Label").textContent=bkWayName(way)+" 末五碼";
    }else wrap.style.display="none";
  }
  drawWays();
  var del=document.getElementById("hdDel");
  if(del)del.onclick=async function(){
    if(!confirm("作廢這筆訂金？現金流那邊會一起撤掉（等於沒收過）。\n客人真的退款、或是登記錯了才按。"))return;
    this.disabled=true;
    try{
      var r=await staffDb(salf("/deposits/"+h.id+".json"),{method:"PATCH",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({voided:true,voidAt:new Date().toISOString(),
          voidBy:(typeof ME!=="undefined"&&ME&&ME.displayName)||""})});
      if(!r.ok)throw new Error("HTTP "+r.status);
      bkClose(); await bkLoadHolds(); bkRender(true);
    }catch(e){ alert("作廢失敗："+e.message); this.disabled=false }
  };
  document.getElementById("hdOK").onclick=async function(){
    var g=function(id){ return String(document.getElementById(id).value||"").trim() };
    var a=Math.round(+g("hdAmt")||0), d=g("hdDate");
    if(!g("hdName")){ alert("姓名必填"); return }
    if(!(a>0)){ alert("訂金金額要大於 0"); return }
    if(!d){ alert("請填收款日期"); return }
    if(way==="linepay"&&!lp){ alert(LP_ASK); return }
    var dstr=d.replace(/-/g,"/");
    if(dstr>ds(new Date())&&!confirm("收款日期比今天還晚，確定嗎？"))return;
    var btn=this; btn.disabled=true; btn.textContent="處理中…";
    var rec={date:dstr,bookingId:"",hold:true,dept:"4F",kind:"deposit",
      customer:g("hdName"),phone:g("hdPhone"),
      adults:+g("hdAdult")||0,kids:+g("hdKid")||0,note:g("hdNote"),
      amount:a,way:way,lp:lp||null,wayName:bkDepWayName(way,lp),last5:needsLast5(way)?g("hdLast5"):"",
      classDate:"",slot:"",voided:false};
    try{
      var r;
      if(h){
        rec.editedAt=new Date().toISOString();
        rec.editedBy=(typeof ME!=="undefined"&&ME&&ME.displayName)||"";
        r=await staffDb(salf("/deposits/"+h.id+".json"),{method:"PATCH",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(rec)});
      }else{
        rec.by=(typeof ME!=="undefined"&&ME&&ME.displayName)||"";
        rec.at=new Date().toISOString();
        r=await staffDb(salf("/deposits.json"),{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(rec)});
      }
      if(!r.ok)throw new Error("HTTP "+r.status);
      bkClose(); await bkLoadHolds(); bkRender(true);
    }catch(e){
      alert("存檔失敗："+e.message);
      btn.disabled=false; btn.textContent=h?"儲存修改":"確認已收";
    }
  };
}

/* ══ 寄送（2026-09-30）══════════════════════════════════
   有些客人的作品要用寄的（畫還沒乾、住外縣市）。老師當下就要能把
   收件資料記下來、拍作品照片，之後不管哪位老師去寄，對著照片都不會寄錯人。

   資料放 otto2-2026（跟訂金、核銷同一個資料庫）：
   ・/shipments/{id}    一筆寄送（純文字，很小）
   ・/shipPhotos/{id}   那筆的照片（壓縮過的 JPEG），只有打開那一筆才讀
   照片刻意跟寄送資料分開放，更不能塞進 salaryData——庫存照片放在
   salaryData 裡已經讓整個系統開頁變慢（1.3MB），寄送照片只會越積越多。

   狀態：pending（待寄）→ shipped（已寄出）→ done（客人收到了）；作廢＝voided。
   運費選「已收」會同時寫一筆 /manual（財務的手動補登，算商品營收），
   現金流才對得上；之後改金額或改成沒收，那筆補登跟著改／作廢。 */
var SHIP_WAYS=[
  {k:"home", n:"宅配",        addr:true, carrier:""},
  {k:"711",  n:"7-11 店到店",            carrier:"7-11 交貨便"},
  {k:"fami", n:"全家店到店",             carrier:"全家店到店"},
  {k:"post", n:"郵局",        addr:true, carrier:"中華郵政"},
  {k:"other",n:"其他",        addr:true, carrier:""}
];
var SHIP_FEES=[
  {k:"paid",  n:"已收"},
  {k:"unpaid",n:"還沒收"},
  {k:"cod",   n:"貨到付款"},
  {k:"shop",  n:"店家吸收"}
];
/* 運費收款方式：只給會進現金流的四種，扣點扣堂不適用 */
var SHIP_FEEWAYS=["cash","linepay","card","transfer"];
var SHIP_KINDS=[{k:"work",n:"作品照"},{k:"pack",n:"打包照"},{k:"label",n:"託運單"}];
function shipWay(k){ return SHIP_WAYS.filter(function(x){ return x.k===k })[0]||null }
function shipWayName(k){ var w=shipWay(k); return w?w.n:"未選" }
function shipIsAddr(k){ var w=shipWay(k); return !w||!!w.addr }
function shipKindName(k){ var x=SHIP_KINDS.filter(function(v){ return v.k===k })[0]; return x?x.n:"照片" }
function shipWho(){ return (typeof ME!=="undefined"&&ME&&ME.displayName)||"" }
function shipDayDiff(a,b){
  var pa=String(a).split("/"), pb=String(b).split("/");
  return Math.round((new Date(+pb[0],+pb[1]-1,+pb[2])-new Date(+pa[0],+pa[1]-1,+pa[2]))/86400000);
}
function shipAddDays(n){ var d=new Date(); d.setDate(d.getDate()+n); return ds(d) }
function shipFeeText(s){
  var f=+s.fee||0;
  if(s.feeStatus==="paid")return f?'・運費 $'+f.toLocaleString()+' 已收':'';
  if(s.feeStatus==="unpaid")return '・<b class="bk-shred">運費'+(f?' $'+f.toLocaleString():'')+' 還沒收</b>';
  if(s.feeStatus==="cod")return '・運費貨到付款';
  return "";
}
function shipJSON(method,body){
  return {method:method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
}

var bkShips=[];            /* 最近 300 筆寄送（含已完成，給寄送紀錄搜尋用） */
var bkShipSentOpen=true;   /* 「已寄出」那段要不要展開 */
async function bkLoadShips(){
  try{
    /* 用 $key 排序取最後 300 筆：push 產生的 key 本身就照時間排，不用另外設索引 */
    var r=await staffDb(salf("/shipments.json?orderBy="+encodeURIComponent('"$key"')+"&limitToLast=300"));
    if(!r.ok)return;
    var all=await r.json()||{};
    bkShips=Object.keys(all).map(function(k){ var o=all[k]; if(o)o.id=k; return o }).filter(Boolean);
  }catch(e){ /* 抓失敗就留著上次的清單，不要整塊消失讓人以為沒有要寄的 */ }
}
function bkShipOfBooking(bid){
  return bkShips.filter(function(s){ return s.bookingId===bid&&!s.voided })[0]||null;
}

/* 今日排課最上面的待寄清單（不管看哪一天都顯示），跟待約訂金同一種做法 */
function bkShipBannerHtml(){
  var live=bkShips.filter(function(s){ return !s.voided&&s.status!=="done" });
  if(!live.length)return "";
  var today=ds(new Date());
  var pend=live.filter(function(s){ return s.status!=="shipped" })
    .sort(function(a,c){ return String(a.expectDate||"9").localeCompare(String(c.expectDate||"9")) });
  var sent=live.filter(function(s){ return s.status==="shipped" })
    .sort(function(a,c){ return String(c.shippedDate||"").localeCompare(String(a.shippedDate||"")) });
  function who(s){ return (s.store==="guotu"?'【國圖】':'')+'<b>'+esc(s.recipient||s.customer||"客人")+'</b>' }
  var h='<div class="bk-shbar"><span class="bk-shhist" data-shhist="1">寄送紀錄 ›</span>';
  if(pend.length){
    h+='<div class="bk-shbh">📦 待寄送：'+pend.length+' 件</div>'+pend.map(function(s){
      var late=(s.expectDate&&s.expectDate<today)?shipDayDiff(s.expectDate,today):0;
      var when=!s.expectDate?"":(late?'<b class="bk-shred">逾期 '+late+' 天</b>'
        :(s.expectDate===today?'<b class="bk-shtdy">今天要寄</b>'
          :'<span class="bk-shwhen">預計 '+esc(s.expectDate.slice(5))+' 寄</span>'));
      var nP=Object.keys(s.photos||{}).length;
      return '<div class="bk-shrow"><span>'+who(s)+'　'+when+
        '<small>'+esc(shipWayName(s.way))+(s.dest?'・'+esc(s.dest):'')+
          (s.items?'・'+esc(s.items):'')+(nP?'・📷 '+nP+' 張':'・<b class="bk-shred">還沒拍照</b>')+
          shipFeeText(s)+(s.createdBy?'・'+esc(s.createdBy)+' 登記':'')+'</small></span>'+
        '<button class="bk-shedit" data-shed="'+esc(s.id)+'">查看</button>'+
        '<button class="bk-shgo" data-shgo="'+esc(s.id)+'">已寄出</button></div>';
    }).join("");
  }
  if(sent.length){
    h+='<div class="bk-shsub" data-shsent="1">'+(bkShipSentOpen?"▼":"▶")+
      ' 🚚 已寄出、等客人收到：'+sent.length+' 件</div>'+
      (!bkShipSentOpen?"":sent.map(function(s){
        return '<div class="bk-shrow"><span>'+who(s)+
          '<small>'+esc(s.shippedDate?s.shippedDate.slice(5):"")+' 寄出・'+esc(shipWayName(s.way))+
            (s.trackingNo?'・單號 '+esc(s.trackingNo):'')+
            (s.shippedBy?'・'+esc(s.shippedBy)+' 寄':'')+
            (s.notified?'・已傳 LINE':'')+shipFeeText(s)+'</small></span>'+
          '<button class="bk-shedit" data-shed="'+esc(s.id)+'">查看</button>'+
          '<button class="bk-shgo bk-shok" data-shdone="'+esc(s.id)+'">完成</button></div>';
      }).join(""));
  }
  return h+'</div>';
}
function bkShipBind(root){
  root.querySelectorAll("[data-shed]").forEach(function(el){ el.onclick=function(){ bkShipSheet(el.dataset.shed) } });
  root.querySelectorAll("[data-shgo]").forEach(function(el){ el.onclick=function(){ bkShipSend(el.dataset.shgo) } });
  root.querySelectorAll("[data-shdone]").forEach(function(el){ el.onclick=function(){ bkShipDone(el.dataset.shdone) } });
  root.querySelectorAll("[data-shsent]").forEach(function(el){ el.onclick=function(){ bkShipSentOpen=!bkShipSentOpen; bkRender(true) } });
  root.querySelectorAll("[data-shhist]").forEach(function(el){ el.onclick=bkShipHistory });
  var add=document.getElementById("bkAddShip"); if(add)add.onclick=function(){ bkShipSheet() };
  root.querySelectorAll("[data-sh]").forEach(function(el){ el.onclick=function(){
    var s=bkShipOfBooking(el.dataset.sh);
    if(s)bkShipSheet(s.id); else bkShipSheet(null,el.dataset.sh);
  } });
}

/* ══ 作品備忘（2026-11-11）→ 作品紀錄（2026-11-28）═══════════════
   學生畫到一半的作品、或在 LINE 說下次想畫什麼：拍照／截圖＋一句話，掛在這位學生（電話）身上。
   下次不管約哪天、哪位老師，卡片上都看得到。
   資料跟照片都走伺服器（/staff/memos，照片放 Cloudinary），不直接讀寫資料庫。
   整包很小，一分鐘最多問一次；問不到就留著上次的，不要讓備忘整塊消失。

   11/28 改成「作品紀錄」：課後拍照時選狀態，紀錄留著變成這位學生的作品履歷。
   ・done 完成帶走：只進履歷
   ・wip  未完成：卡片上一直標著，到「處理好了」為止
   ・keep 留在教室（水晶花、聖誕樹要晾乾）：進今日排課上方的「待取作品」，到「已取走」為止
   ・note 舊備忘（沒有 kind 的）：跟 wip 一樣當待辦
   以前「已完成」會連照片刪掉；現在只標處理好了，真的要刪（拍錯人）到履歷裡按「刪除」。 */
var bkMemos={}, bkMemoAt=0, bkMemoCld=true, bkPickOpen=true;
var MEMO_KINDS=[
  {k:"done",n:"完成帶走",ic:"✅",ph:"例如：海邊夕陽，已經帶回家"},
  {k:"wip", n:"未完成",  ic:"✏️",ph:"例如：畫到一半，背景還沒上色"},
  {k:"keep",n:"留在教室晾乾",ic:"🕐",ph:"例如：水晶花兩盆，放在窗邊第二層"}
];
var MEMO_KEEP_DAYS=2;   /* 留在教室的作品，預設上課日加幾天可以來拿 */
var MEMO_LATE_DAYS=7;   /* 可以拿之後放超過幾天標紅 */
function memoKindName(k){ if(k==="note")return "備忘"; var x=MEMO_KINDS.filter(function(v){ return v.k===k })[0]; return x?x.n:"備忘" }
function memoKindIc(k){ if(k==="note")return "📌"; var x=MEMO_KINDS.filter(function(v){ return v.k===k })[0]; return x?x.ic:"📌" }
async function bkLoadMemos(force){
  if(!force&&bkMemoAt&&Date.now()-bkMemoAt<60000)return;
  try{
    var j=await staffApi("/staff/memos",{});
    if(j&&j.ok){ bkMemos=j.memos||{}; bkMarks=j.marks||{}; bkMemoCld=j.cloudinary!==false; bkMemoAt=Date.now() }
  }catch(e){}
}
/* ══ 客戶標記（2026-12-14）══
   標記跟著電話走（伺服器 custMarks/{電話}），下次再約自動出現；沒留電話的只能存在那一筆預約的 mark。
   座位表只放顏色和圖案，原因只在卡片上——客人坐吧台看得到螢幕。 */
var bkMarks={};
var MARK_KINDS=[
  {k:"star", n:"留意",  ic:"⭐",ph:"例如：怕吵，排教室"},
  {k:"warn", n:"警告",  ic:"❗",ph:"例如：對松節油過敏"},
  {k:"heart",n:"好客人",ic:"💙",ph:"例如：常介紹朋友來（可以不寫）"}
];
function bkMarkKind(m){ return m&&MARK_KINDS.filter(function(v){ return v.k===m.k })[0] }
function bkMarkOf(b){ var p=bkNorm(bkResolvedPhone(b)); return (p&&bkMarks[p])||b.mark||null }
function bkMarkTag(b){
  var m=bkMarkOf(b), x=bkMarkKind(m);
  return '<button type="button" class="bk-tag bk-mark'+(x?" mk-"+x.k:"")+'" data-mark="'+esc(b.id)+'">'+
    (x?x.ic+" "+esc(m.why||x.n):"＋標記")+'</button>';
}
/* 國圖的預約（2026-12-23 大熊：國圖卡片要跟旗艦一模一樣）：guotu.js 把國圖預約轉成跟旗艦一樣的格式放這裡（gt:1），
   卡片、作品紀錄、標記、寄送直接共用旗艦這一套；收訂金、核銷、報到、修改、取消由 guotu.js 自己處理（資料在 guotuBoard）。 */
var bkGtList=[];
function bkAnyBk(id){ return bkList.concat(bkGtList).filter(function(x){ return x.id===id })[0] }
window.bkGt={
  card:function(b){ return bkCard(b) },
  set:function(list){ bkGtList=list },
  load:function(){ return Promise.all([bkLoadIndex().catch(function(){}),bkLoadMemos(),bkLoadShips()]) },
  bind:function(root){
    bkMemoBind(root); bkShipBind(root);
    root.querySelectorAll("[data-sp]").forEach(function(el){ el.onclick=function(){
      var b=bkAnyBk(el.dataset.sp); if(b)bkSellPlanFor(bkResolvedPhone(b),b.customer.name,"guotu") } });
    root.querySelectorAll(".bk-nm").forEach(function(el){ el.onclick=function(){
      var b=bkAnyBk(el.dataset.bid); if(b)bkShowBalance(bkResolvedPhone(b),b.customer.name,b) } });
  },
  /* 國圖登記、核銷的課程欄位：跟旗艦同一套 */
  items:async function(o){
    await Promise.all([bkLoadCourses(), bkLoadAddons(), bkLoadMembers()]);
    if(o.text&&!(o.tmpl&&o.tmpl.items&&o.tmpl.items.length))o.tmpl={items:bkTextItems(o.text,o.people())};
    return bkItemsUI(o) },
  /* 國圖庫存用：這間店有開哪些課、一筆預約是哪些品項（舊的只有文字，拆回品項） */
  courses:async function(k){ await bkLoadCourses(); return bkCourses.filter(function(c){ return bkInStore(c,k) }).map(function(c){ return {name:c.name,spec:c.spec||""} }) },
  parse:async function(b){ if(b.items&&b.items.length)return b.items; if(!b.course)return []; await Promise.all([bkLoadCourses(),bkLoadAddons()]); return bkTextItems(b.course,+b.people||1) },
  dep:bkDepState, way:bkWayName, ways:PAYWAYS, amt:DEPOSIT_AMT
};
function bkMarkSheet(id){
  var b=bkAnyBk(id); if(!b)return;
  var p=bkNorm(bkResolvedPhone(b)), m=bkMarkOf(b), kind=m?m.k:"";
  bkSheet('<h3>客戶標記</h3><div class="bk-sh2">'+esc(b.customer&&b.customer.name||"")+'　'+
      (p?"標一次，以後這支電話的預約都會出現，客人看不到":"這筆沒有電話，標記只會留在這一次預約")+
      (m?"<br>"+esc(m.by||"")+" "+esc(isoDay(m.at))+" 標的":"")+'</div>'+
    '<div class="bk-mk">'+MARK_KINDS.map(function(v){
      return '<button type="button" data-mkk="'+v.k+'">'+v.ic+'<br>'+v.n+'</button>' }).join("")+'</div>'+
    '<textarea id="mkWhy" class="bk-memo-ta" rows="2" maxlength="60" aria-label="原因" placeholder="先選上面的標記">'+esc(m&&m.why||"")+'</textarea>'+
    '<div class="bk-act"><button class="bk-cancel" id="mkX">取消</button>'+
      (m?'<button class="bk-cancel" id="mkDel">拿掉標記</button>':'')+
      '<button class="bk-save" id="mkOK">儲存</button></div>');
  var why=document.getElementById("mkWhy"), bs=document.querySelectorAll("#bkSheet [data-mkk]");
  function draw(){
    bs.forEach(function(x){ x.className=x.dataset.mkk===kind?"on mk-"+kind:"" });
    var v=bkMarkKind({k:kind}); if(v)why.placeholder=v.ph;
  }
  bs.forEach(function(x){ x.onclick=function(){ kind=x.dataset.mkk; draw() } });
  draw();
  async function save(btn,k){
    var w=why.value.trim();
    if(k&&!w&&k!=="heart"){ alert("請寫一句原因，老師才知道要注意什麼"); why.focus(); return }
    btn.disabled=true;
    try{
      if(p){
        var j=await staffApi("/staff/marks/set",{phone:p,k:k,why:w});
        if(j.mark)bkMarks[p]=j.mark; else delete bkMarks[p];
      }
      /* 沒電話時標的、後來補了電話：那筆預約上的舊標記要清掉，不然拿不掉 */
      if(!p||b.mark){
        var nm=k&&!p?{k:k,why:w,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"",at:new Date().toISOString()}:null;
        if(b.gt)await window.gtMark(id,nm);
        else{
          var r=await bkPatch("/bookings/"+id+".json",{mark:nm});
          if(!r.ok)throw new Error("HTTP "+r.status);
        }
        b.mark=nm;
      }
      bkClose(); bkRender(true);
    }catch(e){ alert("標記沒有存成功："+e.message); btn.disabled=false }
  }
  document.getElementById("mkX").onclick=bkClose;
  document.getElementById("mkOK").onclick=function(){ if(!kind){ alert("請先選一種標記"); return } save(this,kind) };
  if(m)document.getElementById("mkDel").onclick=function(){ if(confirm("確定要拿掉這位客人的標記嗎？"))save(this,"") };
}
/* 2026-12-22：家長不留電話也要能存作品。沒電話的掛在這筆預約上（b_預約編號），不用姓名認人，免得同名的混在一起。
   讀的時候兩邊一起看（用 + 串起來），之後補了電話，當時存的那幾件還是看得到。 */
function bkMemoSaveKey(b){
  var p=String(bkResolvedPhone(b)||"").replace(/\D/g,"");
  return /^\d{6,15}$/.test(p)?p:"b_"+b.id;
}
function bkMemoPhone(b){
  var k=bkMemoSaveKey(b), own="b_"+b.id;
  return k!==own&&bkMemos[own]?k+"+"+own:k;
}
function memoHasPhone(m){ return !/^b_/.test(m.phone) }
function memoPhTxt(m){ return memoHasPhone(m)?m.phone:"沒留電話" }
function bkMemoRec(phone,k,m){
  m=m||{};
  return {id:k,phone:phone,url:m.url||"",urls:Array.isArray(m.urls)&&m.urls.length?m.urls:(m.url?[m.url]:[]),link:m.link||"",text:m.text||"",name:m.name||"",at:m.at||"",by:m.by||"",
    kind:m.kind||"note",date:m.date||"",course:m.course||"",bookingId:m.bookingId||"",readyDate:m.readyDate||"",
    resolvedAt:m.resolvedAt||"",resolvedBy:m.resolvedBy||"",pickedAt:m.pickedAt||"",pickedBy:m.pickedBy||"",
    notifiedAt:m.notifiedAt||"",notifiedBy:m.notifiedBy||""};
}
/* 排序用的日期：有上課日就用上課日，舊備忘只有建立時間 */
function isoDay(s){ var d=new Date(s||""); return isNaN(d)?"":ds(d) }
function memoDay(m){ return m.date||isoDay(m.at) }
function bkMemoList(phone){
  var out=[];
  String(phone).split("+").forEach(function(ph){
    var o=bkMemos[ph]||{};
    Object.keys(o).forEach(function(k){ out.push(bkMemoRec(ph,k,o[k])) });
  });
  return out
    .sort(function(a,c){ return (memoDay(c)+c.at).localeCompare(memoDay(a)+a.at) });
}
/* 還要人處理的：未完成／舊備忘還沒處理好、留教室還沒取走 */
function memoOpen(m){
  if(m.kind==="keep")return !m.pickedAt;
  if(m.kind==="wip"||m.kind==="note")return !m.resolvedAt;
  return false;
}
function bkMemoThumb(url){ return String(url).replace("/image/upload/f_auto,q_auto/","/image/upload/f_auto,q_auto,w_200,h_200,c_fill/") }
function memoMD(d){ return String(d||"").slice(5,10).replace("-","/") }
/* 待取作品現在的狀態字：還沒乾／可以拿了／放太久 */
function memoReadyText(m){
  var today=ds(new Date());
  if(!m.readyDate)return "";
  if(m.readyDate>today)return '<span class="bk-shwhen">'+esc(memoMD(m.readyDate))+' 可以拿</span>';
  var d=shipDayDiff(m.readyDate,today);
  if(d>=MEMO_LATE_DAYS)return '<b class="bk-shred">可以拿了・已經放 '+d+' 天</b>';
  return '<b class="bk-shtdy">'+(d?'可以拿了（'+d+' 天）':'今天起可以拿')+'</b>';
}
function memoImg(m,cls){
  return m.url?'<img class="'+(cls||"")+'" src="'+esc(bkMemoThumb(m.url))+'" data-mmv="'+esc(m.url)+'" alt="作品照片" loading="lazy">':'';
}
/* 2026-11-30：一筆最多 6 張照片＋一個雲端連結。第一張照舊當封面，其他的排在說明下面 */
var MEMO_MAX_IMGS=6;
function memoMorePics(m,attr){
  var more=(m.urls||[]).slice(1);
  return more.length?'<div class="bk-mpics">'+more.map(function(u){
    return '<img src="'+esc(bkMemoThumb(u))+'" '+(attr||"data-mmv")+'="'+esc(u)+'" alt="作品照片" loading="lazy">' }).join("")+'</div>':'';
}
function memoLinkHtml(m){
  return m.link?'<a class="bk-mlink" href="'+esc(m.link)+'" target="_blank" rel="noopener">📁 雲端相簿（更多照片）↗</a>':'';
}
/* 排課板上的小列只寫幾張、有沒有連結，不攤開 */
function memoCountTxt(m){
  var n=(m.urls||[]).length;
  return (n>1?'・📷 '+n+' 張':'')+(m.link?'・📁 有雲端連結':'');
}

/* 卡片右下角：最近一件作品（點開作品履歷） */
function bkMemoHtml(b){
  var ph=bkMemoPhone(b); if(!ph)return "";
  var list=bkMemoList(ph); if(!list.length)return "";
  /* 2026-11-29：還沒處理的那幾則不再整塊攤在卡片上，改成名字旁的小標籤（bkMemoChips），點開看 */
  var last=list[0];
  return '<div class="bk-last" data-mmh="'+esc(ph)+'">'+
    (last.url?'<img src="'+esc(bkMemoThumb(last.url))+'" alt="">':'<i>'+memoKindIc(last.kind)+'</i>')+
    '<span><b>'+(memoDay(last)<(b.date||"")?"上次作品":"最近作品")+'</b> '+esc(memoMD(memoDay(last)))+'・'+esc(memoKindName(last.kind))+
      (last.course?'・'+esc(last.course):'')+'<small>看全部 '+list.length+' 件 ›</small></span></div>';
}
/* 名字旁的標籤：🎁 有作品可帶走／還在晾、✏️ 有未完成的 */
function bkMemoChips(b){
  var ph=bkMemoPhone(b); if(!ph)return "";
  var open=bkMemoList(ph).filter(memoOpen); if(!open.length)return "";
  var today=ds(new Date());
  var keep=open.filter(function(m){ return m.kind==="keep" });
  var ready=keep.filter(function(m){ return !m.readyDate||m.readyDate<=today }).length;
  var wip=open.length-keep.length;
  return (keep.length?'<span class="bk-tag wk'+(ready?" rd":"")+'" data-mmo="'+esc(ph)+'">🎁 '+
      (ready?'有 '+ready+' 件可帶走':keep.length+' 件還在晾')+'</span>':'')+
    (wip?'<span class="bk-tag wk" data-mmo="'+esc(ph)+'">✏️ 未完成 '+wip+' 件</span>':'');
}
/* 點標籤：這位學生還沒處理的作品，可以直接按已取走／處理好了 */
function bkMemoOpenSheet(ph){
  var open=bkMemoList(ph).filter(memoOpen);
  if(!open.length){ bkClose(); return }
  var who=(open.filter(function(m){ return m.name })[0]||{}).name||"";
  bkSheet('<h3>還沒處理的作品</h3><div class="bk-sh2">'+esc(who)+'　點照片可以放大</div>'+
    bkMemoOpenBox(ph,open)+
    '<div class="bk-act"><button class="bk-cancel" id="mmOH">看作品履歷</button><button class="bk-cancel" id="mmOX">關閉</button></div>');
  var sh=document.getElementById("bkSheet");
  document.getElementById("mmOX").onclick=bkClose;
  document.getElementById("mmOH").onclick=function(){ bkMemoHist(ph) };
  sh.querySelectorAll("[data-mmv]").forEach(function(el){ el.onclick=function(){
    el.classList.toggle("big"); if(el.classList.contains("big"))el.src=el.dataset.mmv } });
  sh.querySelectorAll("[data-mmu]").forEach(function(el){ el.onclick=async function(){
    await bkMemoUpdate(el); bkMemoOpenSheet(ph) } });
}
function bkMemoOpenBox(ph,open){
  var h="";
  if(open.length){
    h+='<div class="bk-memo">'+open.map(function(m){
      var keep=m.kind==="keep";
      return '<div class="bk-memo-i">'+memoImg(m)+
        '<div class="bk-memo-t"><b>'+memoKindIc(m.kind)+' '+esc(keep?"有作品要帶走":memoKindName(m.kind))+'</b>　'+
          (m.course?esc(m.course)+'　':'')+esc(m.text||(m.url||m.link?"":"（沒有說明）"))+
          memoMorePics(m)+memoLinkHtml(m)+
          '<span>'+esc(memoMD(memoDay(m)))+(m.name?'・'+esc(m.name):'')+(m.by?'・'+esc(m.by):'')+
            (keep&&m.readyDate?'・'+memoReadyText(m):'')+'</span></div>'+
        '<button class="bk-memo-x" data-mmu="'+esc(m.phone)+'|'+esc(m.id)+'|'+(keep?"pickup":"resolve")+'">'+(keep?"已取走":"處理好了")+'</button></div>';
    }).join("")+'</div>';
  }
  return h;
}

/* 今日排課最上面：所有還留在教室、還沒取走的作品（不管看哪一天都顯示） */
function bkPickupList(){
  var out=[];
  Object.keys(bkMemos||{}).forEach(function(ph){
    bkMemoList(ph).forEach(function(m){ if(m.kind==="keep"&&!m.pickedAt)out.push(m) });
  });
  return out.sort(function(a,c){ return String(a.readyDate||"9").localeCompare(String(c.readyDate||"9")) });
}
/* 所有學生還沒處理好的「未完成」（含舊備忘），新的在上面 */
function bkWipList(){
  var out=[];
  Object.keys(bkMemos||{}).forEach(function(ph){
    bkMemoList(ph).forEach(function(m){ if((m.kind==="wip"||m.kind==="note")&&!m.resolvedAt)out.push(m) });
  });
  return out.sort(function(a,c){ return (memoDay(c)+c.at).localeCompare(memoDay(a)+a.at) });
}
/* 待取：可以拿了卻還沒通知、或放太久，就算要處理 */
function memoPickWarn(m){
  if(memoShipOf(m))return false;
  var today=ds(new Date());
  if(!m.readyDate||m.readyDate>today)return false;
  return !m.notifiedAt||shipDayDiff(m.readyDate,today)>=MEMO_LATE_DAYS;
}
/* 這件寄放作品有沒有登記寄送（還沒作廢的） */
function memoShipOf(m){
  return bkShips.filter(function(s){ return !s.voided&&Array.isArray(s.works)&&
    s.works.some(function(w){ return w.phone===m.phone&&w.id===m.id }) })[0]||null;
}
function memoPickRow(m){
  var sh=memoShipOf(m);
  if(sh)return '<div class="bk-pkrow">'+memoImg(m)+
    '<span><b>'+esc(m.name||"學生")+'</b>　<b class="bk-shtdy">📦 '+(sh.status==="pending"?"待寄送":"已寄出")+'</b>'+
    '<small>'+esc(memoMD(memoDay(m)))+' 做的'+(m.course?'・'+esc(m.course):'')+(m.text?'・'+esc(m.text):'')+memoCountTxt(m)+
      '・'+esc(memoPhTxt(m))+'</small></span>'+
    '<button class="bk-shedit" data-shed="'+esc(sh.id)+'">看寄送</button></div>';
  return '<div class="bk-pkrow">'+memoImg(m)+
    '<span><b>'+esc(m.name||"學生")+'</b>　'+memoReadyText(m)+
    '<small>'+esc(memoMD(memoDay(m)))+' 做的'+(m.course?'・'+esc(m.course):'')+(m.text?'・'+esc(m.text):'')+memoCountTxt(m)+
      '・'+esc(memoPhTxt(m))+(m.by?'・'+esc(m.by)+' 登記':'')+
      (m.notifiedAt?'・已通知 '+esc(memoMD(isoDay(m.notifiedAt)))+(m.notifiedBy?' '+esc(m.notifiedBy):''):'・<b class="bk-shred">還沒通知</b>')+
    '</small></span>'+
    (m.notifiedAt?'':'<button class="bk-shedit" data-mmu="'+esc(m.phone)+'|'+esc(m.id)+'|notified">已通知</button>')+
    '<button class="bk-shedit" data-mmship="'+esc(m.phone)+'|'+esc(m.id)+'">寄送</button>'+
    '<button class="bk-shgo" data-mmu="'+esc(m.phone)+'|'+esc(m.id)+'|pickup">已取走</button></div>';
}
function memoWipRow(m){
  return '<div class="bk-pkrow">'+(m.url?memoImg(m):'<i class="bk-pkic">'+memoKindIc(m.kind)+'</i>')+
    '<span><b>'+esc(m.name||"學生")+'</b>　<span class="bk-shwhen">'+esc(memoMD(memoDay(m)))+' 上課</span>'+
    '<small>'+(m.course?esc(m.course)+'・':'')+esc(m.text||(m.url||m.link?"":"（沒有說明）"))+memoCountTxt(m)+
      '・'+esc(memoPhTxt(m))+(m.by?'・'+esc(m.by)+' 登記':'')+'</small></span>'+
    '<button class="bk-shedit" data-mmh="'+esc(m.phone)+'">履歷</button>'+
    '<button class="bk-shgo" data-mmu="'+esc(m.phone)+'|'+esc(m.id)+'|resolve">處理好了</button></div>';
}
function bkWorksPanelHtml(){
  var pick=bkPickupList(), wip=bkWipList();
  if(!pick.length&&!wip.length)return '<div class="bk-pempty">沒有待取或未完成的作品</div>';
  return (pick.length?'<div class="bk-psec">🎁 留在教室・待取 '+pick.length+' 件</div>'+pick.map(memoPickRow).join(""):'')+
    (wip.length?'<div class="bk-psec">✏️ 未完成・下次繼續 '+wip.length+' 件</div>'+wip.map(memoWipRow).join(""):'');
}

/* ══ 今日排課上方的四個方塊（2026-11-29）══════════════════════
   以前訂金、包班、寄送、待取作品各自一大條橫幅疊在上面，佔掉半個螢幕。
   改成一排四格只放數字，有事要處理才變紅／變金；點一格在下面展開那一格的清單，
   再點一次（或按收起）就關掉。一次只開一格。 */
var bkTile="";
/* 備料（未來 7 天可能不夠的材料）：inventory.js 算，算完存這裡給第五格用。
   null＝還沒算完；{n:-1}＝沒有材料配方功能（inventory.js 沒載入） */
var bkShort=null, bkShortKey="";
function bkShortItemHtml(x){
  return '<div class="bk-prow"><span><b>'+esc(x.name)+'</b>　<b class="bk-shred">差 '+esc(x.short)+' '+esc(x.unit||"")+'</b>'+
    '<small>未來 '+BK_SHORTAGE_DAYS+' 天要用 '+esc(x.need)+'・現在剩 '+esc(x.current)+'・'+esc(x.bookingCount)+' 筆預約會用到'+
    (x.orderQty?'・建議叫 '+esc(x.orderQty)+' '+esc(x.unit||""):'')+'</small></span></div>';
}
function bkTilesHtml(dsNow){
  var today=ds(new Date());
  /* 訂金待排 */
  var hN=bkHolds.length, hOld=hN?bkHolds[0].date:"";
  /* 包班 */
  var bb=window.bbUpInfo?bbUpInfo(dsNow):{n:0,warn:false,next:"",when:""};
  /* 寄送 */
  var live=bkShips.filter(function(s){ return !s.voided&&s.status!=="done" });
  var pend=live.filter(function(s){ return s.status!=="shipped" });
  var sent=live.length-pend.length;
  var shLate=pend.filter(function(s){ return s.expectDate&&s.expectDate<=today }).length;
  /* 作品 */
  var pick=bkPickupList(), wip=bkWipList();
  var pkWarn=pick.filter(memoPickWarn).length;
  /* 備料 */
  var sh=bkShort, shN=sh&&sh.list?sh.list.length:0;
  /* 2026-11-29 老闆在設計稿上排的順序：訂金 → 寄送 → 包班 → 備料 → 作品；包班按鈕從頂列搬到格子底部 */
  var uNow=bkUnpaidNow(), uN=uNow.length, uHot=uNow.filter(bkUnpaidUrgent).length;
  var T=[
    {k:"unpaid",lb:"待收訂金",n:uN,
      sub:uN?(uHot?'<strong>'+uHot+' 筆要提醒</strong>':'還沒付款'):'沒有',st:uHot?"warn":(uN?"attn":"")},
    {k:"hold",lb:"訂金待排時間",n:hN,
      sub:hN?'最早 '+esc(String(hOld).slice(5))+' 收':'沒有',st:hN?"attn":"",
      add:'<button type="button" class="bk-tadd" id="bkAddHold">＋ 先收訂金</button>'},
    {k:"ship",lb:"寄送",n:live.length,
      sub:live.length?(shLate?'<strong>'+shLate+' 件今天要寄</strong>':'待寄 '+pend.length+'・已寄 '+sent):'沒有',st:shLate?"warn":(pend.length?"attn":""),
      add:'<button type="button" class="bk-tadd" id="bkAddShip">＋ 登記寄送</button>'},
    {k:"bb",lb:"接下來包班",n:bb.n,
      sub:bb.n?esc(bb.next)+(bb.when?'・'+esc(bb.when):''):'沒有',st:bb.warn?"warn":"",
      add:(window.bbNew&&bkTabAllowed("baoban")?'<button type="button" class="bk-tadd" id="bkAddBb">＋ 新增包班</button>':'')},
    {k:"mat",lb:"備料・未來 "+BK_SHORTAGE_DAYS+" 天",n:sh?(sh.n<0?"—":shN):"…",
      sub:!sh?'計算中':(sh.n<0?'沒有材料配方資料':(sh.err?'讀不到預約':(shN?'<strong>'+shN+' 項可能不夠</strong>':'都夠'))),
      st:shN?"warn":"",zero:!shN},
    {k:"work",lb:"作品",n:pick.length+wip.length,
      sub:(pick.length+wip.length)?(pkWarn?'<strong>'+pkWarn+' 件該通知取件</strong>':'待取 '+pick.length+'・未完成 '+wip.length):'沒有',st:pkWarn?"warn":""}
  ];
  if(bkTile&&!T.some(function(t){ return t.k===bkTile }))bkTile="";
  var h='<div class="bk-tiles">'+T.map(function(t){
    var zero=t.zero!=null?t.zero:!t.n;
    return '<div class="bk-tile'+(zero?" zero":"")+(t.st?" "+t.st:"")+(bkTile===t.k?" on":"")+'">'+
      '<button type="button" class="bk-tmain" data-tile="'+t.k+'" aria-expanded="'+(bkTile===t.k)+'">'+
        '<span class="bk-tlb">'+esc(t.lb)+'</span>'+
        '<b class="bk-tn">'+t.n+'</b><small>'+t.sub+'</small></button>'+(t.add||"")+'</div>';
  }).join("")+'</div>';
  if(!bkTile)return h;
  var cur=T.filter(function(t){ return t.k===bkTile })[0], body="", act="";
  if(bkTile==="unpaid")body=uN?bkUnpaidHtml():'<div class="bk-pempty">沒有待收的訂金</div>';
  else if(bkTile==="hold")body=hN?bkHoldBannerHtml():'<div class="bk-pempty">沒有還沒約時間的訂金</div>';
  else if(bkTile==="bb")body=(window.bbDayHtml&&bbDayHtml(dsNow,false,"up"))||'<div class="bk-pempty">沒有接下來的包班</div>';
  else if(bkTile==="ship"){ body=live.length?bkShipBannerHtml():'<div class="bk-pempty">沒有寄送中的作品</div>';
    act='<span class="bk-plink" data-shhist="1">寄送紀錄 ›</span>' }
  else if(bkTile==="work")body=bkWorksPanelHtml();
  else if(bkTile==="mat"){
    body=!sh?'<div class="bk-pempty">計算中…</div>':(shN?sh.list.map(bkShortItemHtml).join(""):'<div class="bk-pempty">'+(sh.n<0?'沒有材料配方資料':'未來 '+BK_SHORTAGE_DAYS+' 天的預約，材料都夠')+'</div>');
    act='<span class="bk-plink" id="bkShortageGo">到庫存盤點看 ›</span>';
  }
  return h+'<div class="bk-panel"><div class="bk-ph"><b>'+esc(cur.lb)+'</b>'+act+
    '<button type="button" class="bk-px" data-tile="'+cur.k+'">收起 ▴</button></div>'+
    '<div class="bk-pb">'+body+'</div></div>';
}

function bkMemoView(url){
  bkSheet('<h3>照片</h3><img src="'+esc(url)+'" alt="照片" style="width:100%;border-radius:10px;display:block">'+
    '<div class="bk-act"><button class="bk-cancel" id="mmVX">關閉</button></div>');
  document.getElementById("mmVX").onclick=bkClose;
}
async function bkMemoUpdate(el){
  var a=el.dataset.mmu.split("|");
  var ask={pickup:"作品已經被拿走了嗎？",resolve:"這則已經處理好了嗎？\n紀錄跟照片會留在作品履歷裡。"}[a[2]];
  if(ask&&!confirm(ask))return;
  var old=el.textContent; el.disabled=true; el.textContent="處理中…";
  try{
    var j=await staffApi("/staff/memos/update",{phone:a[0],id:a[1],action:a[2]});
    if(!j||!j.ok)throw new Error((j&&j.error)||"沒有存成功");
    if(!bkMemos[a[0]])bkMemos[a[0]]={};
    bkMemos[a[0]][a[1]]=j.memo;
    bkRender(true);
  }catch(e){ alert("沒有存成功："+e.message); el.disabled=false; el.textContent=old }
}
function bkMemoBind(root){
  root.querySelectorAll("[data-mm]").forEach(function(el){ el.onclick=function(){ bkMemoSheet(el.dataset.mm) } });
  root.querySelectorAll("[data-mmv]").forEach(function(el){ el.onclick=function(e){ e.stopPropagation(); bkMemoView(el.dataset.mmv) } });
  root.querySelectorAll("[data-mmu]").forEach(function(el){ el.onclick=function(){ bkMemoUpdate(el) } });
  root.querySelectorAll("[data-mmh]").forEach(function(el){ el.onclick=function(){ bkMemoHist(el.dataset.mmh) } });
  root.querySelectorAll("[data-mmship]").forEach(function(el){ el.onclick=function(){ bkShipSheet(null,null,el.dataset.mmship) } });
  root.querySelectorAll("[data-pkopen]").forEach(function(el){ el.onclick=function(){ bkPickOpen=!bkPickOpen; bkRender(true) } });
  root.querySelectorAll("[data-mark]").forEach(function(el){ el.onclick=function(){ bkMarkSheet(el.dataset.mark) } });
  root.querySelectorAll("[data-mmo]").forEach(function(el){ el.onclick=function(e){ e.stopPropagation(); bkMemoOpenSheet(el.dataset.mmo) } });
  root.querySelectorAll("[data-updep]").forEach(function(el){ el.onclick=function(){ bkDeposit(el.dataset.updep) } });
  root.querySelectorAll("[data-upday]").forEach(function(el){ el.onclick=function(){
    bkDate=new Date(el.dataset.upday.replace(/\//g,"-")+"T00:00:00"); bkTile=""; bkRefresh() } });
  root.querySelectorAll("[data-upfree]").forEach(function(el){ el.onclick=async function(){
    if(!confirm("這筆不用收訂金嗎？\n會從待收清單拿掉，預約保留。"))return;
    el.disabled=true;
    try{
      var r=await bkPatch("/bookings/"+el.dataset.upfree+".json",{deposit:null});
      if(!r.ok)throw new Error("HTTP "+r.status);
      bkRefresh();
    }catch(e){ alert("沒有存成功："+e.message); el.disabled=false }
  } });
  root.querySelectorAll("[data-tile]").forEach(function(el){ el.onclick=function(){ bkTile=bkTile===el.dataset.tile?"":el.dataset.tile; bkRender(true) } });
}

/* 作品履歷：這位學生所有的作品紀錄，新的在上面 */
function bkMemoHist(phone){
  var list=bkMemoList(phone);
  var who=(list.filter(function(m){ return m.name })[0]||{}).name||"";
  bkSheet('<h3>作品履歷</h3><div class="bk-sh2">'+esc(who)+'　共 '+list.length+' 件，點照片可以放大</div>'+
    '<div class="bk-hist">'+(list.length?list.map(function(m){
      var st="";
      if(m.kind==="keep")st=m.pickedAt?'已取走 '+esc(memoMD(isoDay(m.pickedAt)))+(m.pickedBy?' '+esc(m.pickedBy):'')
        :'還在教室・'+memoReadyText(m);
      else if(m.kind==="wip"||m.kind==="note")st=m.resolvedAt?'處理好了 '+esc(memoMD(isoDay(m.resolvedAt))):'<b class="bk-shtdy">還沒處理</b>';
      return '<div class="bk-hrow">'+(m.url?'<img src="'+esc(bkMemoThumb(m.url))+'" data-big="'+esc(m.url)+'" alt="">':'<i>'+memoKindIc(m.kind)+'</i>')+
        '<div class="bk-memo-t"><b>'+esc(memoMD(memoDay(m)))+'　'+memoKindIc(m.kind)+' '+esc(memoKindName(m.kind))+'</b>'+
          (m.course?'　'+esc(m.course):'')+(m.text?'<br>'+esc(m.text):'')+
          memoMorePics(m,"data-big")+memoLinkHtml(m)+
          '<span>'+(m.by?esc(m.by)+' 登記':'')+(st?'・'+st:'')+
            '　<a href="#" class="bk-hdel" data-hdel="'+esc(m.phone+"|"+m.id)+'">刪除</a></span></div></div>';
    }).join(""):'<div class="bk-shmsg">還沒有紀錄</div>')+'</div>'+
    '<div class="bk-act"><button class="bk-cancel" id="mmHX">關閉</button></div>');
  document.getElementById("mmHX").onclick=bkClose;
  var sh=document.getElementById("bkSheet");
  sh.querySelectorAll("[data-big]").forEach(function(el){ el.onclick=function(){ el.classList.toggle("big");
    if(el.classList.contains("big"))el.src=el.dataset.big; } });
  sh.querySelectorAll("[data-hdel]").forEach(function(el){ el.onclick=async function(e){
    e.preventDefault();
    if(!confirm("確定要刪掉這筆作品紀錄嗎？\n照片會一起刪掉，不能復原。\n（只在拍錯人、拍錯照片時用；處理好了請按卡片上的按鈕）"))return;
    el.textContent="刪除中…";
    var a=el.dataset.hdel.split("|");
    try{
      var j=await staffApi("/staff/memos/done",{phone:a[0],id:a[1]});
      if(!j||!j.ok)throw new Error((j&&j.error)||"沒有刪成功");
      if(bkMemos[a[0]])delete bkMemos[a[0]][a[1]];
      bkRender(true); bkMemoHist(phone);
    }catch(err){ alert("沒有刪成功："+err.message); el.textContent="刪除" }
  } });
}

/* 課後登記作品：選狀態＋拍照＋一句話 */
function bkMemoSheet(bid){
  var b=bkAnyBk(bid); if(!b)return;
  var ph=bkMemoSaveKey(b), noPh=/^b_/.test(ph);
  var who=(b.customer&&(b.customer.childName||b.customer.name))||"";
  var course=(b.items||[]).filter(Boolean).map(function(i){ return i.name||"" }).filter(Boolean).join("、");
  if(b.gt)course="【國圖】"+course;   /* 作品履歷、待取作品兩店共用，要看得出東西放在哪一店 */
  var day=b.date||ds(new Date());
  var rd=(function(){ var p=String(day).split("/"); var d=new Date(+p[0],+p[1]-1,+p[2]); d.setDate(d.getDate()+MEMO_KEEP_DAYS); return ds(d) })();
  var pics=[], kind="";
  bkSheet('<h3>作品紀錄</h3><div class="bk-sh2">'+esc(who)+'　'+esc(day)+(course?'・'+esc(course):'')+'<br>'+(noPh?'沒留電話也可以存，會留在這一天的預約上':'下次來上課，卡片上會看到這次的作品')+'</div>'+
    '<div class="bk-mk">'+MEMO_KINDS.map(function(k){
      return '<button type="button" data-mk="'+k.k+'">'+k.ic+'<br>'+esc(k.n)+'</button>' }).join("")+'</div>'+
    '<div id="mmKeep" class="bk-mkeep" style="display:none">可以來拿的日期 <input type="date" id="mmReady" value="'+esc(rd.replace(/\//g,"-"))+'">'+
      '<small>會出現在今日排課上方的「待取作品」，取走前一直提醒</small></div>'+
    (bkMemoCld?'<div class="bk-mmgrid" id="mmGrid"></div>'+
      '<label class="bk-memo-pick" id="mmPick"><input type="file" id="mmFile" accept="image/*" multiple style="display:none">'+
      '<span id="mmPickT"></span></label>'
      :'<div class="bk-memo-warn">伺服器還沒設定圖片空間，暫時只能存文字跟連結。</div>')+
    '<input type="url" id="mmLink" class="bk-mmlink" placeholder="照片超過 '+MEMO_MAX_IMGS+' 張：貼 Google 雲端資料夾連結（https://…）">'+
    '<textarea id="mmText" class="bk-memo-ta" rows="3" maxlength="300" placeholder="先選上面的狀態"></textarea>'+
    '<div class="bk-act"><button class="bk-cancel" id="mmX">取消</button><button class="bk-save" id="mmOK">存紀錄</button></div>');
  document.getElementById("mmX").onclick=bkClose;
  document.querySelectorAll("#bkSheet [data-mk]").forEach(function(el){ el.onclick=function(){
    kind=el.dataset.mk;
    document.querySelectorAll("#bkSheet [data-mk]").forEach(function(x){ x.classList.toggle("on",x===el) });
    document.getElementById("mmKeep").style.display=kind==="keep"?"":"none";
    var k=MEMO_KINDS.filter(function(v){ return v.k===kind })[0];
    document.getElementById("mmText").placeholder=k?k.ph:"";
  } });
  var f=document.getElementById("mmFile");
  function drawPics(){
    var g=document.getElementById("mmGrid"); if(!g)return;
    g.innerHTML=pics.map(function(d,i){
      return '<div class="bk-mmcell"><img src="'+d+'" alt=""><button type="button" data-mmdel="'+i+'" aria-label="拿掉這張">×</button></div>' }).join("");
    g.querySelectorAll("[data-mmdel]").forEach(function(el){ el.onclick=function(){ pics.splice(+el.dataset.mmdel,1); drawPics() } });
    var left=MEMO_MAX_IMGS-pics.length;
    document.getElementById("mmPick").style.display=left>0?"":"none";
    document.getElementById("mmPickT").textContent=pics.length
      ?'📷 再加照片（還可以 '+left+' 張）'
      :'📷 拍作品照（或 LINE 對話截圖），最多 '+MEMO_MAX_IMGS+' 張';
  }
  drawPics();
  if(f)f.onchange=async function(){
    var files=Array.prototype.slice.call(f.files||[]); f.value="";
    if(!files.length)return;
    var left=MEMO_MAX_IMGS-pics.length;
    if(files.length>left)alert("照片最多 "+MEMO_MAX_IMGS+" 張，這次只加前 "+left+" 張。\n其他的請放 Google 雲端，把連結貼在下面。");
    var t=document.getElementById("mmPickT"); t.textContent="處理照片中…";
    for(var i=0;i<Math.min(files.length,left);i++){
      try{ pics.push(await shipCompress(files[i])) }catch(e){ alert(e.message) }
    }
    drawPics();
  };
  document.getElementById("mmOK").onclick=async function(){
    var btn=this, text=document.getElementById("mmText").value.trim();
    var link=document.getElementById("mmLink").value.trim();
    if(!kind){ alert("請先選：完成帶走／未完成／留在教室晾乾"); return }
    if(link&&!/^https:\/\/\S+$/.test(link)){ alert("連結要是 https:// 開頭的網址（Google 雲端按「分享」→「複製連結」）"); return }
    if(!pics.length&&!text&&!link){ alert("照片、連結、文字至少要有一樣"); return }
    var ready="";
    if(kind==="keep"){
      ready=String(document.getElementById("mmReady").value||"").replace(/-/g,"/");
      if(!/^\d{4}\/\d{2}\/\d{2}$/.test(ready)){ alert("請選可以來拿的日期"); return }
    }
    btn.disabled=true; btn.textContent="上傳中…";
    try{
      var j=await staffApi("/staff/memos/add",{phone:ph,name:who,text:text,dataUrls:pics.length?pics:undefined,link:link||undefined,
        kind:kind,date:day,course:course,bookingId:b.id,readyDate:ready||undefined});
      if(!j||!j.ok)throw new Error((j&&j.error)||"沒有存成功");
      if(!bkMemos[ph])bkMemos[ph]={};
      bkMemos[ph][j.id]=j.memo;
      bkClose(); bkRender(true);
    }catch(e){ alert("紀錄沒有存成功："+e.message); btn.disabled=false; btn.textContent="存紀錄" }
  };
}

/* 照片壓到長邊 1000px、JPEG 0.7，一張大約 80~150KB。
   要看得出是哪一幅畫、託運單上的字，不用到原圖畫質。 */
function shipCompress(file){
  return new Promise(function(resolve,reject){
    var rd=new FileReader();
    rd.onerror=function(){ reject(new Error("照片讀取失敗")) };
    rd.onload=function(e){
      var img=new Image();
      img.onerror=function(){ reject(new Error("照片格式無法解析")) };
      img.onload=function(){
        var w=img.width,h=img.height,max=1000;
        if(w>max||h>max){ var r=Math.min(max/w,max/h); w=Math.round(w*r); h=Math.round(h*r) }
        var c=document.createElement("canvas"); c.width=w; c.height=h;
        c.getContext("2d").drawImage(img,0,0,w,h);
        resolve(c.toDataURL("image/jpeg",0.7));
      };
      img.src=e.target.result;
    };
    rd.readAsDataURL(file);
  });
}
function shipNewKey(){ return "p"+Date.now().toString(36)+Math.random().toString(36).slice(2,6) }

/* 找這位客人的 LINE：預約單上的 > 會員檔案上的（預約電話、收件電話都試） */
async function shipFindUid(s,b){
  if(s&&s.lineUserId)return s.lineUserId;
  if(b&&b.line&&b.line.userId)return b.line.userId;
  var phones=[b&&(b.memberPhone||(b.customer&&b.customer.phone)),s&&s.custPhone,s&&s.phone]
    .map(mbPhone).filter(function(p,i,a){ return p&&a.indexOf(p)===i });
  for(var i=0;i<phones.length;i++){
    var m=await bkMember(phones[i]);
    if(m&&m.lineUserId)return m.lineUserId;
  }
  return "";
}

/* 照片存檔：新的 PUT、刪掉的 DELETE，最後把「有哪些照片」的清單寫回寄送那筆
   （清單只有種類跟時間，沒有圖，待寄清單才能顯示張數又不用讀圖） */
async function shipSavePhotos(id,photos){
  var meta={};
  for(var i=0;i<photos.length;i++){
    var p=photos[i], path=salf("/shipPhotos/"+id+"/"+p.key+".json");
    if(p.del){ if(!p.isNew){ var rd=await staffDb(path,{method:"DELETE"}); if(!rd.ok)throw new Error("刪照片 HTTP "+rd.status) } continue }
    if(p.isNew){
      var r=await staffDb(path,shipJSON("PUT",{kind:p.kind,data:p.data,at:new Date().toISOString(),by:shipWho()}));
      if(!r.ok)throw new Error("上傳照片 HTTP "+r.status);
      p.isNew=false;
    }
    meta[p.key]={kind:p.kind};
  }
  var r2=await staffDb(salf("/shipments/"+id+"/photos.json"),shipJSON("PUT",Object.keys(meta).length?meta:null));
  if(!r2.ok)throw new Error("照片清單 HTTP "+r2.status);
  photos.splice(0,photos.length,...photos.filter(function(p){ return !p.del }));
  return meta;
}

/* 運費跟現金流同步：已收＝寫／改一筆 /manual；不是已收＝把舊的那筆作廢。回傳補登 id */
async function shipSyncFee(id,rec,old){
  var mid=(old&&old.feeManualId)||"";
  if(rec.feeStatus==="paid"&&rec.fee>0){
    var body={date:rec.feeDate,cat:"goods",amount:rec.fee,way:rec.feeWay,
      note:"運費・"+(rec.recipient||""),dept:"4F",shipId:id,voided:false};
    var r;
    if(mid)r=await staffDb(salf("/manual/"+mid+".json"),shipJSON("PATCH",body));
    else{
      body.by=shipWho(); body.at=new Date().toISOString();
      r=await staffDb(salf("/manual.json"),shipJSON("POST",body));
      if(r.ok)mid=(await r.json()).name;
    }
    if(!r.ok)throw new Error("運費記帳 HTTP "+r.status);
  }else if(mid){
    var r3=await staffDb(salf("/manual/"+mid+".json"),shipJSON("PATCH",
      {voided:true,voidAt:new Date().toISOString(),voidBy:shipWho()}));
    if(!r3.ok)throw new Error("撤掉運費記帳 HTTP "+r3.status);
    mid="";
  }
  return mid;
}

/* 新增或查看／修改一筆寄送。
   shipId 有帶＝打開既有的；沒帶、帶 bookingId＝從預約卡片開新的（姓名電話自動帶入）；
   兩個都沒帶＝沒有預約的寄送（網路訂單、補寄）。 */
async function bkShipSheet(shipId,bookingId,memoRef){
  var s=shipId?bkShips.filter(function(x){ return x.id===shipId })[0]:null;
  if(shipId&&!s)return;
  var bid=s?s.bookingId:(bookingId||"");
  var b=bid?bkAnyBk(bid):null;
  var cust=(b&&b.customer)||{};
  var gt=s?s.store==="guotu":!!(b&&b.gt);   /* 國圖的寄送：運費不記進旗艦的現金流 */
  var way=(s&&s.way)||"home", fee=(s&&s.feeStatus)||"unpaid", feeWay=(s&&s.feeWay)||"cash";
  var photos=[]; /* {key,kind,data,isNew,del}；data 是壓縮過的照片，或寄放作品的照片網址 */
  var works=(s&&Array.isArray(s.works))?s.works.slice():[]; /* 帶入的寄放作品 [{phone,id}] */
  var sent=s&&(s.status==="shipped"||s.status==="done");
  var stTxt=!s?"":(s.voided?"已作廢":(s.status==="done"?"✅ 完成（客人收到了）":
    (s.status==="shipped"?"🚚 已寄出":"📦 待寄送")));
  bkSheet(
   '<h3>'+(s?"寄送資料":"寄送登記")+'</h3>'+
   '<div class="bk-sh2">'+(s
     ?stTxt+(s.createdBy?'・'+esc(s.createdBy)+' 登記':'')+(s.shippedBy?'・'+esc(s.shippedBy)+' 寄出':'')
     :(b?'來自 '+esc(b.date)+' '+esc(b.slot||"")+' '+esc(cust.name||"")+' 的預約・':'')+
       '填好收件資料、拍作品照片，之後哪位老師寄都對得起來')+'</div>'+
   (s?"":'<div class="bk-shmsg" style="margin:-10px 0 14px"><span class="bk-shhist2" id="shHist">🔍 查以前的寄送紀錄</span></div>'+
     '<label class="bk-shocr"><input type="file" accept="image/*" id="shOcr" style="display:none">'+
     '📷 客人傳了地址？截圖上傳，AI 自動填</label><div id="shOcrMsg" class="bk-shmsg"></div>')+
   '<div class="bk-f2"><div class="bk-f"><label>收件人 *</label><input id="shName" value="'+
       esc(s?s.recipient:(cust.name||""))+'"></div>'+
     '<div class="bk-f"><label>收件人電話 *</label><input id="shPhone" inputmode="tel" value="'+
       esc(s?s.phone:(cust.phone||""))+'"></div></div>'+
   (s?'':'<div id="shWorks" class="bk-shworks"></div>')+
   '<div class="bk-f"><label>寄送方式</label><div class="bk-ways" id="shWays"></div></div>'+
   '<div class="bk-f"><label id="shDestL">地址</label><input id="shDest" value="'+esc(s&&s.dest||"")+'"></div>'+
   '<div class="bk-f"><label>寄什麼</label><input id="shItems" placeholder="例：油畫 30×40 一幅、黏土公仔 2 個" value="'+
     esc(s&&s.items||"")+'"></div>'+
   '<div class="bk-f"><label>預計寄出日</label><div class="bk-shdate">'+
     '<input id="shDate" type="date" value="'+String((s&&s.expectDate)||ds(new Date())).replace(/\//g,"-")+'">'+
     '<span data-shd="0">今天</span><span data-shd="3">3 天後</span><span data-shd="7">1 週後</span></div></div>'+
   '<div class="bk-f"><label>運費</label><div class="bk-shfee">'+
     '<input id="shFee" inputmode="numeric" placeholder="金額" value="'+(s&&+s.fee?+s.fee:"")+'">'+
     '<div class="bk-ways" id="shFees"></div></div>'+
     '<div id="shFeeWayBox" style="display:none;margin-top:8px"><div class="bk-ways" id="shFeeWays"></div>'+
     '<div class="bk-shmsg">'+(gt?"國圖的運費只記在這筆寄送上，不會進旗艦的現金流":"收了會自動記進現金流（財務的手動補登），不用另外記")+'</div></div></div>'+
   (sent?'<div class="bk-f2"><div class="bk-f"><label>物流</label><input id="shCarrier" value="'+esc(s.carrier||"")+'"></div>'+
     '<div class="bk-f"><label>單號</label><input id="shTrk" value="'+esc(s.trackingNo||"")+'"></div></div>':'')+
   '<div class="bk-f"><label>照片（對照用，不會寄給客人）</label>'+
     '<div class="bk-shpbtns">'+SHIP_KINDS.map(function(k){
       return '<label class="bk-shpadd">＋'+k.n+'<input type="file" accept="image/*" multiple data-kind="'+k.k+
         '" style="display:none"></label>' }).join("")+'</div>'+
     '<div id="shPhotos" class="bk-shphotos">'+(s&&s.photos?'<div class="bk-shmsg">照片載入中…</div>':'')+'</div></div>'+
   '<div class="bk-f"><label>備註（內部看的）</label><textarea id="shNote" rows="2" placeholder="例：畫還沒乾，週五後再寄">'+
     esc(s&&s.note||"")+'</textarea></div>'+
   '<div id="shBig" class="bk-shbig" style="display:none"><img id="shBigImg" alt=""><div>點一下關閉</div></div>'+
   '<div class="bk-act">'+
     (s&&!s.voided?'<button class="bk-cancel" id="shDel">作廢</button>':'')+
     '<button class="bk-cancel" id="shX">關閉</button>'+
     (s&&!s.voided&&s.status==="pending"?'<button class="bk-save bk-shsendbtn" id="shSend">已寄出 →</button>':'')+
     (s&&s.voided?'':'<button class="bk-save" id="shOK">'+(s?"儲存修改":"登記寄送")+'</button>')+'</div>');
  document.getElementById("shX").onclick=bkClose;
  var hl=document.getElementById("shHist"); if(hl)hl.onclick=bkShipHistory;

  function drawWays(){
    document.getElementById("shWays").innerHTML=SHIP_WAYS.map(function(w){
      return '<div class="bk-way'+(way===w.k?" on":"")+'" data-w="'+w.k+'">'+w.n+'</div>' }).join("");
    document.querySelectorAll("#shWays [data-w]").forEach(function(el){
      el.onclick=function(){ way=el.dataset.w; drawWays() } });
    var addr=shipIsAddr(way);
    document.getElementById("shDestL").textContent=addr?"地址":"取件門市（名稱＋店號）";
    document.getElementById("shDest").placeholder=addr?"例：台中市南屯區干城街…":"例：南屯門市 123456";
  }
  function drawFees(){
    document.getElementById("shFees").innerHTML=SHIP_FEES.map(function(f){
      return '<div class="bk-way'+(fee===f.k?" on":"")+'" data-f="'+f.k+'">'+f.n+'</div>' }).join("");
    document.querySelectorAll("#shFees [data-f]").forEach(function(el){
      el.onclick=function(){ fee=el.dataset.f; drawFees() } });
    document.getElementById("shFeeWayBox").style.display=fee==="paid"?"block":"none";
    document.getElementById("shFeeWays").innerHTML=SHIP_FEEWAYS.map(function(k){
      return '<div class="bk-way'+(feeWay===k?" on":"")+'" data-fw="'+k+'">'+bkWayName(k)+'</div>' }).join("");
    document.querySelectorAll("#shFeeWays [data-fw]").forEach(function(el){
      el.onclick=function(){ feeWay=el.dataset.fw; drawFees() } });
  }
  function drawPhotos(){
    var box=document.getElementById("shPhotos"); if(!box)return;
    var vis=photos.filter(function(p){ return !p.del });
    box.innerHTML=vis.length?vis.map(function(p){
      return '<div class="bk-shph"><img src="'+esc(p.data)+'" data-big="'+p.key+'" alt="">'+
        '<span>'+shipKindName(p.kind)+'</span><b data-rm="'+p.key+'">×</b></div>' }).join("")
      :'<div class="bk-shmsg">還沒有照片。建議至少拍一張作品照，寄的時候對照才不會寄錯人。</div>';
    box.querySelectorAll("[data-big]").forEach(function(el){ el.onclick=function(){
      var p=photos.filter(function(x){ return x.key===el.dataset.big })[0]; if(!p)return;
      document.getElementById("shBigImg").src=p.data;
      document.getElementById("shBig").style.display="flex";
    } });
    box.querySelectorAll("[data-rm]").forEach(function(el){ el.onclick=function(){
      var p=photos.filter(function(x){ return x.key===el.dataset.rm })[0]; if(!p)return;
      if(!p.isNew&&!confirm("刪掉這張照片？按「儲存修改」後才會真的刪。"))return;
      p.del=true; drawPhotos();
    } });
  }
  drawWays(); drawFees();
  if(!s||!s.photos)drawPhotos();

  /* 寄放作品（2026-12-16）：打姓名或電話，跳出留在教室的作品，點一下把
     姓名、電話、寄什麼、作品照片都帶進來。同一位學生好幾件可以一件一件加。 */
  function workKey(m){ return m.phone+"|"+m.id }
  function workAdded(m){ return works.some(function(w){ return w.phone===m.phone&&w.id===m.id }) }
  function findWorks(){
    var nm=String(document.getElementById("shName").value||"").replace(/\s+/g,"").toLowerCase();
    var dg=String(document.getElementById("shPhone").value||"").replace(/\D/g,"");
    if(!nm&&dg.length<3)return [];
    var keep=[], other=[], since=shipAddDays(-120);
    Object.keys(bkMemos||{}).forEach(function(ph){
      bkMemoList(ph).forEach(function(m){
        var n=String(m.name||"").replace(/\s+/g,"").toLowerCase();
        var hit=(nm&&n&&(n.indexOf(nm)>=0||nm.indexOf(n)>=0))||(dg.length>=3&&!/^b_/.test(ph)&&String(ph).replace(/\D/g,"").indexOf(dg)>=0);
        if(!hit)return;
        if(m.kind==="keep"&&!m.pickedAt)keep.push(m);
        else if(memoDay(m)>=since)other.push(m);
      });
    });
    return keep.concat(other).slice(0,6);
  }
  function drawWorks(){
    var box=document.getElementById("shWorks"); if(!box)return;
    var list=findWorks();
    if(!list.length){ box.innerHTML=""; return }
    box.innerHTML='<div class="bk-shwh">🎁 寄放的作品，點一下帶入姓名、電話、照片</div>'+list.map(function(m){
      var on=workAdded(m), keep=m.kind==="keep"&&!m.pickedAt;
      return '<div class="bk-shwk'+(on?" on":"")+'" data-wk="'+esc(workKey(m))+'">'+
        (m.url?'<img src="'+esc(bkMemoThumb(m.url))+'" alt="">':'<i>'+memoKindIc(m.kind)+'</i>')+
        '<span><b>'+esc(m.name||"學生")+'</b>'+(keep?'':'　<em>'+esc(memoKindName(m.kind))+'</em>')+
        '<small>'+esc(memoMD(memoDay(m)))+(m.course?'・'+esc(m.course):'')+(m.text?'・'+esc(m.text):'')+'・'+esc(memoPhTxt(m))+
          ((m.urls||[]).length?'・📷 '+m.urls.length+' 張':'')+'</small></span>'+
        '<b class="bk-shwkb">'+(on?"✓ 已帶入":"帶入")+'</b></div>';
    }).join("");
    box.querySelectorAll("[data-wk]").forEach(function(el){ el.onclick=function(){
      var a=el.dataset.wk.split("|"), o=bkMemos[a[0]]&&bkMemos[a[0]][a[1]]; if(!o)return;
      var m=bkMemoRec(a[0],a[1],o);
      if(workAdded(m))return;
      useWork(m); drawWorks();
    } });
  }
  function useWork(m){
    works.push({phone:m.phone,id:m.id});
    var nmEl=document.getElementById("shName"), phEl=document.getElementById("shPhone"), itEl=document.getElementById("shItems");
    if(m.name&&(!nmEl.value.trim()||works.length===1))nmEl.value=m.name;
    if(!memoHasPhone(m)){}
    else if(m.phone&&!phEl.value.replace(/\D/g,""))phEl.value=m.phone;
    else if(m.phone&&works.length===1)phEl.value=m.phone;
    var it=[m.course,m.text].filter(Boolean).join(" ").trim()||"作品";
    if(itEl.value.indexOf(it)<0)itEl.value=itEl.value.trim()?itEl.value.trim()+"、"+it:it;
    (m.urls||[]).forEach(function(u){
      if(photos.some(function(p){ return !p.del&&p.data===u }))return;
      photos.push({key:shipNewKey(),kind:"work",data:u,isNew:true});
    });
    drawPhotos();
  }
  if(!s){
    ["shName","shPhone"].forEach(function(id){ document.getElementById(id).addEventListener("input",drawWorks) });
    await bkLoadMemos();
    if(memoRef){
      var mr=String(memoRef).split("|"), mo=bkMemos[mr[0]]&&bkMemos[mr[0]][mr[1]];
      if(mo)useWork(bkMemoRec(mr[0],mr[1],mo));
    }
    drawWorks();
  }
  document.getElementById("shBig").onclick=function(){ this.style.display="none" };
  document.querySelectorAll("[data-shd]").forEach(function(el){ el.onclick=function(){
    document.getElementById("shDate").value=shipAddDays(+el.dataset.shd).replace(/\//g,"-") } });
  document.querySelectorAll(".bk-shpadd input").forEach(function(inp){ inp.onchange=async function(){
    var files=[].slice.call(this.files||[]), kind=this.dataset.kind; this.value="";
    for(var i=0;i<files.length;i++){
      try{ photos.push({key:shipNewKey(),kind:kind,data:await shipCompress(files[i]),isNew:true}) }
      catch(e){ alert(e.message) }
    }
    drawPhotos();
  } });
  /* 舊照片另外讀，表單先出來，不用等圖 */
  if(s&&s.photos){
    try{
      var pr=await staffDb(salf("/shipPhotos/"+s.id+".json")); var all=pr.ok?(await pr.json()||{}):{};
      Object.keys(all).sort().forEach(function(k){ var v=all[k]; if(v&&v.data)photos.push({key:k,kind:v.kind,data:v.data}) });
    }catch(e){}
    drawPhotos();
  }

  var ocr=document.getElementById("shOcr");
  if(ocr)ocr.onchange=async function(){
    var file=this.files&&this.files[0]; this.value=""; if(!file)return;
    var msg=document.getElementById("shOcrMsg");
    msg.style.color="#9A7433"; msg.textContent="⏳ 辨識中…";
    try{
      var j=await claudeOCR([await fileToOCRBase64(file)],"shipping");
      var x=j.shipping||{}, filled=[];
      function put(id,v,label){ if(v){ document.getElementById(id).value=v; filled.push(label) } }
      put("shName",x.name,"收件人"); put("shPhone",x.phone,"電話");
      if(x.way&&shipWay(x.way)){ way=x.way; drawWays(); filled.push("寄送方式") }
      put("shDest",shipIsAddr(way)?(x.address||x.store):(x.store||x.address),shipIsAddr(way)?"地址":"門市");
      put("shItems",x.items,"物品");
      if(x.note){ var n=document.getElementById("shNote"); if(!n.value){ n.value=x.note; filled.push("備註") } }
      msg.style.color=filled.length?"#12805C":"#C9453B";
      msg.textContent=filled.length?"✅ 已帶入："+filled.join("、")+"。AI 可能抓錯字，送出前請再看一次"
        :"⚠️ 這張截圖沒抓到收件資料，請手動填寫";
    }catch(e){ msg.style.color="#C9453B"; msg.textContent="❌ 辨識失敗："+e.message+"，請手動填寫" }
  };

  var del=document.getElementById("shDel");
  if(del)del.onclick=async function(){
    if(!confirm("作廢這筆寄送？"+(s.feeManualId?"\n運費那筆現金流也會一起撤掉。":"")+"\n登記錯、或客人改成自己來拿才按。"))return;
    this.disabled=true;
    try{
      if(s.feeManualId)await shipSyncFee(s.id,{feeStatus:"void"},s);
      var r=await staffDb(salf("/shipments/"+s.id+".json"),shipJSON("PATCH",
        {voided:true,voidAt:new Date().toISOString(),voidBy:shipWho(),feeManualId:""}));
      if(!r.ok)throw new Error("HTTP "+r.status);
      bkClose(); await bkLoadShips(); bkRender(true);
    }catch(e){ alert("作廢失敗："+e.message); this.disabled=false }
  };

  async function save(){
    var g=function(id){ var el=document.getElementById(id); return el?String(el.value||"").trim():"" };
    if(!g("shName")){ alert("收件人必填"); return null }
    if(!g("shPhone")){ alert("收件人電話必填（超商取件、宅配都會用到）"); return null }
    if(!g("shDest")&&!confirm((shipIsAddr(way)?"地址":"取件門市")+"還沒填，先存起來之後再補？"))return null;
    var feeAmt=Math.round(+g("shFee")||0);
    if(fee==="paid"&&!(feeAmt>0)){ alert("運費選了「已收」，請填金額"); return null }
    var rec={recipient:g("shName"),phone:g("shPhone"),way:way,wayName:shipWayName(way),dest:g("shDest"),
      items:g("shItems"),expectDate:g("shDate").replace(/-/g,"/"),
      fee:feeAmt,feeStatus:fee,feeWay:fee==="paid"?feeWay:"",
      feeDate:(fee==="paid")?((s&&s.feeStatus==="paid"&&s.feeDate)||ds(new Date())):"",
      note:g("shNote")};
    if(sent){ rec.carrier=g("shCarrier"); rec.trackingNo=g("shTrk") }
    var id;
    if(s){
      id=s.id;
      rec.editedAt=new Date().toISOString(); rec.editedBy=shipWho();
      var r=await staffDb(salf("/shipments/"+id+".json"),shipJSON("PATCH",rec));
      if(!r.ok)throw new Error("HTTP "+r.status);
    }else{
      rec.bookingId=bid; rec.classDate=b?b.date:""; rec.slot=b?(b.slot||""):"";
      rec.customer=cust.name||rec.recipient;
      rec.custPhone=(b&&(b.memberPhone||cust.phone))||"";
      rec.lineUserId=await shipFindUid(null,b)||"";
      if(!rec.lineUserId){ var m=await bkMember(mbPhone(rec.phone)); if(m&&m.lineUserId)rec.lineUserId=m.lineUserId }
      if(works.length)rec.works=works;
      if(gt)rec.store="guotu";
      rec.status="pending"; rec.voided=false;
      rec.createdBy=shipWho(); rec.createdAt=new Date().toISOString();
      var r2=await staffDb(salf("/shipments.json"),shipJSON("POST",rec));
      if(!r2.ok)throw new Error("HTTP "+r2.status);
      id=(await r2.json()).name;
    }
    /* 照片、運費記帳失敗不能當成整筆失敗——寄送資料本身已經存好了，
       要講清楚是哪一段沒成功，不然又變成沒人知道的靜默失敗 */
    var warn=[];
    try{ await shipSavePhotos(id,photos) }catch(e){ warn.push("照片沒存成功（"+e.message+"），請打開這筆重新加照片") }
    try{
      var mid=gt?"":await shipSyncFee(id,rec,s);
      if(mid!==((s&&s.feeManualId)||""))await staffDb(salf("/shipments/"+id+".json"),shipJSON("PATCH",{feeManualId:mid}));
    }catch(e){ warn.push("運費沒記進現金流（"+e.message+"），請到財務手動補登") }
    if(warn.length)alert("寄送資料已經存好了，但是：\n・"+warn.join("\n・"));
    await bkLoadShips();
    return id;
  }
  var ok=document.getElementById("shOK");
  if(ok)ok.onclick=async function(){
    var btn=this; btn.disabled=true; btn.textContent="存檔中…";
    try{ var id=await save(); if(!id){ btn.disabled=false; btn.textContent=s?"儲存修改":"登記寄送"; return }
      bkClose(); bkRender(true) }
    catch(e){ alert("存檔失敗："+e.message); btn.disabled=false; btn.textContent=s?"儲存修改":"登記寄送" }
  };
  var go=document.getElementById("shSend");
  if(go)go.onclick=async function(){
    var btn=this; btn.disabled=true; btn.textContent="存檔中…";
    try{ var id=await save(); if(!id){ btn.disabled=false; btn.textContent="已寄出 →"; return }
      bkShipSend(id) }
    catch(e){ alert("存檔失敗："+e.message); btn.disabled=false; btn.textContent="已寄出 →" }
  };
}

/* 按「已寄出」：填單號（可以拍託運單讓 AI 抓）、傳 LINE 通知客人 */
async function bkShipSend(id){
  var s=bkShips.filter(function(x){ return x.id===id })[0]; if(!s)return;
  var b=s.bookingId?bkAnyBk(s.bookingId):null;
  var w=shipWay(s.way), label=null;
  bkSheet(
   '<h3>已寄出：'+esc(s.recipient||"")+'</h3>'+
   '<div class="bk-sh2">'+esc(shipWayName(s.way))+(s.dest?'・'+esc(s.dest):'')+(s.items?'・'+esc(s.items):'')+'</div>'+
   (Object.keys(s.photos||{}).length?'<div class="bk-shmsg" style="margin-bottom:12px">📷 寄之前可以先按「查看」對一下作品照片</div>':'')+
   '<label class="bk-shocr"><input type="file" accept="image/*" id="ssOcr" style="display:none">'+
     '📷 拍託運單／寄件單（AI 自動抓單號，照片也會存起來）</label><div id="ssOcrMsg" class="bk-shmsg"></div>'+
   '<div class="bk-f2"><div class="bk-f"><label>物流</label><input id="ssCarrier" placeholder="黑貓、新竹物流…" value="'+
       esc(s.carrier||(w&&w.carrier)||"")+'"></div>'+
     '<div class="bk-f"><label>單號</label><input id="ssTrk" value="'+esc(s.trackingNo||"")+'"></div></div>'+
   '<div class="bk-f"><label>寄出日期</label><input id="ssDate" type="date" value="'+ds(new Date()).replace(/\//g,"-")+'"></div>'+
   '<div id="ssNotify" class="bk-shmsg">查詢客人的 LINE…</div>'+
   '<div class="bk-act"><button class="bk-cancel" id="ssX">關閉</button>'+
     '<button class="bk-save" id="ssOK">確認已寄出</button></div>');
  document.getElementById("ssX").onclick=bkClose;
  var uid=await shipFindUid(s,b);
  var nb=document.getElementById("ssNotify"); if(!nb)return;
  nb.innerHTML=uid
    ?'<label style="display:flex;align-items:center;gap:7px;font-size:14.5px;color:#333">'+
      '<input type="checkbox" id="ssTell" checked style="width:16px;height:16px"> 傳 LINE 通知客人（含單號）</label>'
    :'<div class="bk-warn">⚠ 這位客人沒綁 LINE，不會收到寄出通知，記得用別的方式把單號給他。</div>';
  nb.className="";
  document.getElementById("ssOcr").onchange=async function(){
    var file=this.files&&this.files[0]; this.value=""; if(!file)return;
    var msg=document.getElementById("ssOcrMsg");
    msg.style.color="#9A7433"; msg.textContent="⏳ 辨識中…";
    try{
      label={key:shipNewKey(),kind:"label",data:await shipCompress(file),isNew:true};
      var j=await claudeOCR([await fileToOCRBase64(file)],"shipping");
      var x=j.shipping||{};
      if(x.trackingNo)document.getElementById("ssTrk").value=x.trackingNo;
      msg.style.color=x.trackingNo?"#12805C":"#C9453B";
      msg.textContent=x.trackingNo?"✅ 抓到單號，請跟託運單對一下":"⚠️ 沒抓到單號，請手動輸入（照片還是會存起來）";
    }catch(e){ msg.style.color="#C9453B"; msg.textContent="❌ 辨識失敗："+e.message+"，請手動輸入單號" }
  };
  document.getElementById("ssOK").onclick=async function(){
    var g=function(k){ return String(document.getElementById(k).value||"").trim() };
    var trk=g("ssTrk"), d=g("ssDate").replace(/-/g,"/");
    if(!d){ alert("請填寄出日期"); return }
    if(!trk&&!confirm("還沒填單號，客人收到的通知裡就不會有單號。確定先這樣寄出嗎？"))return;
    var tell=document.getElementById("ssTell"), wantTell=!!(uid&&tell&&tell.checked);
    var btn=this; btn.disabled=true; btn.textContent="處理中…";
    try{
      var upd={status:"shipped",shippedDate:d,shippedAt:new Date().toISOString(),shippedBy:shipWho(),
        trackingNo:trk,carrier:g("ssCarrier"),notified:false};
      if(uid)upd.lineUserId=uid;
      var r=await staffDb(salf("/shipments/"+id+".json"),shipJSON("PATCH",upd));
      if(!r.ok)throw new Error("HTTP "+r.status);
      var warn=[];
      if(label){
        try{
          var pr=await staffDb(salf("/shipPhotos/"+id+"/"+label.key+".json"),
            shipJSON("PUT",{kind:"label",data:label.data,at:new Date().toISOString(),by:shipWho()}));
          if(!pr.ok)throw new Error("HTTP "+pr.status);
          await staffDb(salf("/shipments/"+id+"/photos/"+label.key+".json"),shipJSON("PUT",{kind:"label"}));
        }catch(e){ warn.push("託運單照片沒存成功（"+e.message+"）") }
      }
      /* 帶入過的寄放作品：寄出去了，就從「待取」拿掉 */
      if(Array.isArray(s.works)&&s.works.length){
        for(var wi=0;wi<s.works.length;wi++){
          var wk=s.works[wi], wo=bkMemos[wk.phone]&&bkMemos[wk.phone][wk.id];
          if(wo&&wo.pickedAt)continue;
          try{
            var wj=await staffApi("/staff/memos/update",{phone:wk.phone,id:wk.id,action:"pickup"});
            if(!wj||!wj.ok)throw new Error((wj&&wj.error)||"沒有存成功");
            if(bkMemos[wk.phone])bkMemos[wk.phone][wk.id]=wj.memo;
          }catch(e){ warn.push("寄放作品沒從「待取」拿掉（"+e.message+"），請到作品那格按「已取走」") }
        }
      }
      if(wantTell){
        try{
          var nr=await fetch(NOTIFY+"/notify/shipment",shipJSON("POST",{lineUserId:uid,
            recipient:s.recipient,wayName:shipWayName(s.way),isStore:!shipIsAddr(s.way),dest:s.dest,
            items:s.items,trackingNo:trk,carrier:upd.carrier,shippedDate:d}));
          var nj=await nr.json().catch(function(){ return {} });
          if(!nr.ok||!nj.ok)throw new Error(nj.error||nj.skip||("HTTP "+nr.status));
          await staffDb(salf("/shipments/"+id+".json"),shipJSON("PATCH",{notified:true,notifiedAt:new Date().toISOString()}));
        }catch(e){ warn.push("LINE 通知沒送出去（"+e.message+"），請用 LINE 手動把單號傳給客人") }
      }
      if(warn.length)alert("已經標成寄出了，但是：\n・"+warn.join("\n・"));
      bkClose(); await bkLoadShips(); bkRender(true);
    }catch(e){ alert("存檔失敗："+e.message); btn.disabled=false; btn.textContent="確認已寄出" }
  };
}

async function bkShipDone(id){
  var s=bkShips.filter(function(x){ return x.id===id })[0]; if(!s)return;
  if(!confirm((s.recipient||"這位客人")+" 已經收到了？\n按確定就從清單上拿掉（寄送紀錄裡還查得到）。"))return;
  try{
    var r=await staffDb(salf("/shipments/"+id+".json"),shipJSON("PATCH",
      {status:"done",doneAt:new Date().toISOString(),doneBy:shipWho()}));
    if(!r.ok)throw new Error("HTTP "+r.status);
    await bkLoadShips(); bkRender(true);
  }catch(e){ alert("存檔失敗："+e.message) }
}

/* 寄送紀錄：姓名、電話、單號都能搜，查「某某寄了沒」用 */
function bkShipHistory(){
  var st={pending:"待寄",shipped:"已寄出",done:"完成"};
  bkSheet('<h3>寄送紀錄</h3><div class="bk-sh2">最近 300 筆，點一筆看詳細和照片</div>'+
    '<div class="bk-f"><input id="shQ" placeholder="搜尋姓名、電話、單號、地址"></div>'+
    '<div id="shList"></div>'+
    '<div class="bk-act"><button class="bk-cancel" id="shHX">關閉</button></div>');
  document.getElementById("shHX").onclick=bkClose;
  function draw(){
    var q=String(document.getElementById("shQ").value||"").trim().toLowerCase();
    var rows=bkShips.filter(function(s){ return !s.voided }).filter(function(s){
      if(!q)return true;
      return [s.recipient,s.customer,s.phone,s.custPhone,s.trackingNo,s.dest,s.items].join(" ").toLowerCase().indexOf(q)>=0;
    }).sort(function(a,c){ return String(c.createdAt||"").localeCompare(String(a.createdAt||"")) });
    document.getElementById("shList").innerHTML=rows.length?rows.map(function(s){
      return '<div class="bk-shhrow" data-shh="'+esc(s.id)+'"><span class="bk-shst '+esc(s.status)+'">'+
        (st[s.status]||"")+'</span><div><b>'+esc(s.recipient||"")+'</b>　'+esc(s.phone||"")+
        '<small>'+(s.createdAt?esc(ds(new Date(s.createdAt)).slice(5))+' 登記・':'')+esc(shipWayName(s.way))+
        (s.trackingNo?'・單號 '+esc(s.trackingNo):'')+(s.items?'・'+esc(s.items):'')+'</small></div></div>' }).join("")
      :'<div class="bk-empty" style="padding:24px">找不到符合的寄送</div>';
    document.querySelectorAll("[data-shh]").forEach(function(el){ el.onclick=function(){ bkShipSheet(el.dataset.shh) } });
  }
  document.getElementById("shQ").oninput=draw;
  draw();
}

var BK_SEEN_KEY="otto2_bk_lastSeenTs";
function bkIsNewWeb(b){
  return !!(b&&(b.source==="web"||b.source==="ai-chat")&&String(b.ts||"")>(localStorage.getItem(BK_SEEN_KEY)||""));
}
function bkUpdateNewBadge(){
  var badge=document.getElementById("bk-new-badge"); if(!badge)return;
  /* 2026-11-05 已讀時間存在瀏覽器、每個網址各一份。換網址或換裝置第一次開時沒有紀錄，
     不能把歷史預約全算成新的（會顯示 99+），從這次開始算。 */
  if(localStorage.getItem(BK_SEEN_KEY)===null&&bkAllWeb.length){
    localStorage.setItem(BK_SEEN_KEY,bkAllWeb.reduce(function(m,b){ return String(b.ts||"")>m?String(b.ts):m },""));
  }
  var lastSeen=localStorage.getItem(BK_SEEN_KEY)||"";
  var n=bkAllWeb.filter(function(b){ return String(b.ts||"")>lastSeen }).length;
  if(n>0){ badge.textContent=n>99?"99+":n; badge.style.display="inline-block" }
  else badge.style.display="none";
}
function bkClearNewBadge(){
  var maxTs=bkAllWeb.reduce(function(m,b){ return String(b.ts||"")>m?String(b.ts):m },
    localStorage.getItem(BK_SEEN_KEY)||"");
  localStorage.setItem(BK_SEEN_KEY,maxTs);
  bkUpdateNewBadge();
  bkRender(); /* 讓卡片上的 NEW 標籤跟著消失 */
}
window.bkClearNewBadge=bkClearNewBadge;

/* ══ 即時監聽：後台開著就馬上跳提醒 ══════════════════════
   原本紅點只有在手動整理頁面時才會更新，等於還是要自己想到要看。
   這裡改用 Firebase REST 的即時串流（帶 Accept:text/event-stream
   的 GET 請求會變成 SSE），瀏覽器原生 EventSource 就能接，
   不用另外載入完整的 Firebase SDK。斷線瀏覽器會自動重連，不用自己處理。
   （2026-10-25 起改接伺服器轉出來的串流，見下面） */
var bkSSE=null;
/* 2026-10-25 預約資料庫這個月快用完免費下載量（9.34GB／10GB）：串流改接伺服器轉出來的
   （/staff/bookings/stream，格式跟 Firebase 一樣），開頁、手機醒來重連都不再從 Firebase 整包下載。
   2026-12-25 預約資料要鎖起來（以前沒登入也讀得到客人姓名電話）：一律走伺服器，不再退回直接連 Firebase。
   伺服器連不上（重新部署中、登入過期）就一直隔 10 秒再試。 */
function bkStartLiveWatch(){
  if(bkSSE||typeof EventSource==="undefined")return;
  try{
    if(typeof ME==="undefined"||!ME||!ME.token||typeof AUTH_API==="undefined")return;
    var es=new EventSource(AUTH_API+"/staff/bookings/stream?token="+encodeURIComponent(ME.token));
    bkSSE=es;
    es.addEventListener("put",bkHandleSSE);
    es.addEventListener("patch",bkHandleSSE);
    es.addEventListener("keep-alive",function(){ bkMir.last=Date.now() });
    es.addEventListener("error",function(){
      bkMir.ok=false;
      /* 伺服器回 401／503 時瀏覽器不會自己重連（CLOSED），要自己重開 */
      if(es.readyState===2&&bkSSE===es){
        bkSSE=null; setTimeout(bkStartLiveWatch,10000);
      }
    });
  }catch(e){ console.warn("即時監聽新預約失敗：",e&&e.message); }
}
/* 要「現在這一刻的整包預約」時跟伺服器拿（伺服器記憶體裡的副本，不算 Firebase 下載量）。
   失敗隔一下再試一次，還是不行回 null＝「沒讀到」，呼叫的地方不能當成「沒有預約」。 */
async function bkFetchAll(){
  for(var i=0;i<2;i++){
    if(typeof staffApi!=="function"||typeof ME==="undefined"||!ME||!ME.token)return null;
    try{ var j=await staffApi("/staff/bookings",{}); if(j&&j.bookings)return j.bookings }catch(e){}
    if(!i)await new Promise(function(r){ setTimeout(r,1500) });
  }
  return null;
}
window.bkFetchAll=bkFetchAll;

/* ══ 預約即時副本（2026-10-22）══════════════════════════
   預約資料庫是免費方案，每月下載上限 10GB，超過整個停到下個月。
   以前每次畫排課板（換日期、核銷完、改座位…）都整包重抓一次（750KB 還在長），
   但上面這條即時串流本來就把每一筆變動推過來了。
   現在把串流收到的變動套到記憶體裡的一份副本，畫面直接用副本，不再重抓。
   自己剛寫的東西要等串流回報（通常不到 0.3 秒）才用副本，等不到 1.5 秒就照舊下載；
   串流斷線、90 秒沒收到任何訊號、按「重新讀取」、新增預約之後，也都照舊下載。 */
var bkMir={data:null,ok:false,last:0,writing:0,pend:{},fly:{},force:false};   /* fly：正在寫的，串流可能比「存好了」先到，先到就記 1 */
function bkMirKey(path){ return String(path).replace(/^\/bookings/,"").replace(/\.json$/,"") }
function bkMirExpect(path,ok){
  bkMir.writing=Math.max(0,bkMir.writing-1);
  var k=bkMirKey(path), got=bkMir.fly[k]; delete bkMir.fly[k];
  if(!ok)bkMir.force=true; else if(!got)bkMir.pend[k]=Date.now();
}
function bkMirApply(type,path,d){
  var seg=String(path||"/").split("/").filter(Boolean);
  if(!seg.length){
    if(type==="put"){ bkMir.data=(d&&typeof d==="object")?d:{}; return }
    Object.keys(d||{}).forEach(function(k){ if(d[k]===null)delete bkMir.data[k]; else bkMir.data[k]=d[k] });
    return;
  }
  var o=bkMir.data;
  for(var i=0;i<seg.length-1;i++){
    if(!o[seg[i]]||typeof o[seg[i]]!=="object"){ if(d===null)return; o[seg[i]]={} }
    o=o[seg[i]];
  }
  var last=seg[seg.length-1];
  if(type==="put"){ if(d===null)delete o[last]; else o[last]=d; return }
  if(!o[last]||typeof o[last]!=="object")o[last]={};
  Object.keys(d||{}).forEach(function(k){ if(d[k]===null)delete o[last][k]; else o[last][k]=d[k] });
}
function bkMirReady(){ return bkMir.ok&&bkMir.data&&Date.now()-bkMir.last<90000 }
/* 回傳副本的複本（畫面程式會在預約物件上加 id 之類的欄位，不能改到副本本身）；
   不能用就回 null，讓呼叫的地方自己下載。第一次開頁會先開串流、等它送來整包（最多 4 秒），
   這樣開頁只下載一次，不是「整包下載＋串流再送一次整包」兩次。 */
async function bkMirGet(){
  if(bkMir.force){ bkMir.force=false; return null }
  if(!bkSSE){
    bkStartLiveWatch();
    for(var w=0;w<20&&!bkMirReady();w++)await new Promise(function(r){ setTimeout(r,200) });
  }
  for(var t=0;t<15&&(bkMir.writing||Object.keys(bkMir.pend).length);t++)
    await new Promise(function(r){ setTimeout(r,100) });
  if(bkMir.writing||Object.keys(bkMir.pend).length){ bkMir.pend={}; return null }
  if(!bkMirReady()||bkMir.force){ bkMir.force=false; return null }
  return JSON.parse(JSON.stringify(bkMir.data));
}

function bkHandleSSE(e){
  var msg; try{ msg=JSON.parse(e.data); }catch(err){ return }
  bkMir.last=Date.now();
  if(e.type==="put"&&msg.path==="/")bkMir.ok=true;
  if(bkMir.data||(e.type==="put"&&msg.path==="/")){
    try{ bkMirApply(e.type,msg.path,msg.data) }catch(err){ bkMir.ok=false }
  }
  /* 串流回報的路徑跟自己剛寫的一樣（或在它底下）就算收到了 */
  var hit=function(k){ return msg.path===k||msg.path.indexOf(k+"/")===0||k.indexOf(msg.path==="/"?"/":msg.path+"/")===0 };
  Object.keys(bkMir.pend).forEach(function(k){ if(hit(k))delete bkMir.pend[k] });
  Object.keys(bkMir.fly).forEach(function(k){ if(hit(k))bkMir.fly[k]=1 });
  var path=msg.path, data=msg.data;
  var fresh=[];
  if(path==="/"){
    /* 剛連上線，Firebase 會先送整包現有資料當基準 */
    Object.keys(data||{}).forEach(function(k){ var b=data[k]; if(b){ b=Object.assign({},b,{id:k}); fresh.push(b) } });
  }else{
    /* 之後只會送有變動的那一小段，path 類似 "/-Nabc123"（整筆新增/覆蓋）
       或 "/-Nabc123/checkout"（只改了子欄位）。只有整筆那一層才算「新增一筆預約」，
       只改子欄位（例如核銷、報到）不算新預約，不用再跳一次提醒。 */
    var parts=path.replace(/^\//,"").split("/");
    if(parts.length===1&&parts[0]&&data&&typeof data==="object"){
      fresh.push(Object.assign({},data,{id:parts[0]}));
    }
  }
  /* 客人自己取消（/liff/cancelBooking 寫的 cancelledBy:"customer"）跟「新預約」
     是不同的事件，不能塞進下面 freshWeb 那條——那條只認整包完整預約物件、
     而且要 source==="web" 且 ts 比上次看到的新，客人取消時 patch 進來的
     data 通常只有 status/cancelledAt/cancelledBy 這幾個欄位，沒有 source/ts，
     會被那條的條件擋掉，行政永遠不會知道客人自己把預約取消了。 */
  if(data&&typeof data==="object"&&data.cancelledBy==="customer"){
    var cancelId=path.replace(/^\//,"").split("/")[0]||"";
    var known=bkList.filter(function(x){ return x.id===cancelId })[0];
    var nm=(known&&known.customer&&known.customer.name)||"客人";
    var when=known?(known.date+"　"+(known.actualTime||known.slot)):"";
    bkList=bkList.filter(function(x){ return x.id!==cancelId });
    if(known&&!bkCustCancels.some(function(x){ return x.id===cancelId }))
      bkCustCancels.push(Object.assign({},known,data));
    bkNotifyCancelDesktop(nm,when);
    var todayTab2=document.querySelector('.tab[data-tab="today"]');
    if(todayTab2&&todayTab2.classList.contains("active")&&!bkBusy)bkRender();
  }
  var lastSeen=localStorage.getItem(BK_SEEN_KEY)||"";
  var freshWeb=fresh.filter(function(b){
    return b&&b.source==="web"&&b.status!=="cancelled"&&b.status!=="expired"&&String(b.ts||"")>lastSeen&&
      /* 2026-10-26 串流斷線重連會再送一次整包，整筆改寫也會送整筆；已經在 bkAllWeb 的就是看過的舊預約，
         不能再跳「有 N 筆新預約」、也不能再加一次月曆人數 */
      !bkAllWeb.some(function(x){ return x.id===b.id }); });
  if(!freshWeb.length)return;
  var today=ds(bkDate);
  freshWeb.forEach(function(b){
    if(!bkAllWeb.some(function(x){ return x.id===b.id }))bkAllWeb.push(b);
    /* 直接把 SSE 推來的這筆併進目前看的清單，不用整頁重新讀取——
       如果剛好碰到另一次 bkRender() 還沒讀完（bkBusy），
       整頁重畫會被那次的忙碌鎖擋掉、悄悄漏接這筆，所以不能只靠呼叫 bkRender() 了事。 */
    if(b.date===today&&!bkList.some(function(x){ return x.id===b.id })){
      bkList.push(b);
      bkList.sort(function(a,c){ return String(a.slot).localeCompare(String(c.slot)) });
    }
    var dk=String(b.date||"");
    if(dk){
      if(!bkByDate[dk])bkByDate[dk]={groups:0,people:0,done:0};
      bkByDate[dk].groups++;
      bkByDate[dk].people+=(+b.people||0);
    }
  });
  bkUpdateNewBadge();
  bkNotifyDesktop(freshWeb);
  /* 如果現在正好停在「今日排課」，直接重畫一次，新卡片跟 NEW 標籤馬上跳出來，
     不用手動按重新讀取；已經有其他 bkRender() 在跑的話就不用重複觸發，
     等那次跑完自然就會用上面剛併好的資料畫出來。 */
  var todayTab=document.querySelector('.tab[data-tab="today"]');
  if(todayTab&&todayTab.classList.contains("active")&&!bkBusy)bkRender();
}

/* ══ 桌面通知 ══════════════════════════════════════════
   要瀏覽器授權過才能跳系統通知，第一次用要點一下「開啟」按鈕
   （不能頁面一載入就自己彈權限視窗，Chrome 會擋，體驗也不好）。
   使用者按「✕」關掉提示的話記住起來，不會每次開後台都再問一次。 */
var BK_NOTIF_DISMISS_KEY="otto2_bk_notifDismissed";
function bkNotifDismissed(){ return !!localStorage.getItem(BK_NOTIF_DISMISS_KEY) }
function bkNotifBannerHtml(){
  if(typeof Notification==="undefined")return "";
  if(Notification.permission!=="default"||bkNotifDismissed())return "";
  return '<div class="bk-notifbar"><span>🔔 開啟桌面通知，有新預約後台開著就會馬上跳提醒</span>'+
    '<button class="bk-notifbtn" id="bkNotifOn">開啟</button>'+
    '<button class="bk-notifx" id="bkNotifX">✕</button></div>';
}
function bkNotifyDesktop(list){
  if(typeof Notification==="undefined"||Notification.permission!=="granted")return;
  try{
    if(list.length===1){
      var b=list[0], nm=(b.customer&&b.customer.name)||"客人";
      new Notification("新預約："+nm,{body:(b.date||"")+"　"+(b.slot||"")+"　"+(b.people||"?")+" 位"});
    }else{
      new Notification("有 "+list.length+" 筆新預約",{body:"點開後台「今日排課」查看"});
    }
  }catch(e){}
}
/* 客人自己取消預約，行政不能完全不知道，不然材料人力還是照舊準備 */
function bkNotifyCancelDesktop(name,when){
  if(typeof Notification==="undefined"||Notification.permission!=="granted")return;
  try{
    new Notification("客人自己取消了預約："+name,{body:when||"點開今日排課確認"});
  }catch(e){}
}
var bkByDate={};
/* 月曆每格的「幾組幾位」：一般預約＋已確認的內場包班（2026-11-04） */
function bkDayStat(k){
  var st=bkByDate[k], bb=window.bbDayStat?bbDayStat(k):null;
  if(!bb||!bb.groups)return st;
  return {groups:(st?st.groups:0)+bb.groups,people:(st?st.people:0)+bb.people,done:st?st.done:0};
}

/* ══ 日期月曆（2026-08-10）══════════════════════════════
   原本只能一天一天按 ‹ ›，要看月底得按二十幾次。
   點日期就攤開整個月，每一格顯示那天幾組幾位，直接跳過去。

   數字是 bkLoad 順手算的，不另外查資料庫。 */
function bkDatePick(){
  var cur=new Date(bkDate.getTime());
  function draw(){
    var y=cur.getFullYear(), m=cur.getMonth();
    var first=new Date(y,m,1), pad=(first.getDay()+6)%7, days=new Date(y,m+1,0).getDate();
    var todayK=ds(new Date()), selK=ds(bkDate);
    var h='<div class="bk-sheet-h"><b>選日期</b>'+
      '<button class="bk-x" id="dpX">✕</button></div>'+
      '<div class="bk-cbar">'+
        '<button class="bk-nav" id="dpPrev">‹</button>'+
        '<div class="bk-ctitle">'+y+' 年 '+(m+1)+' 月</div>'+
        '<button class="bk-nav" id="dpNext">›</button>'+
        '<button class="bk-nav bk-tdy" id="dpToday">今天</button>'+
      '</div><div class="bk-cgrid">';
    ["一","二","三","四","五","六","日"].forEach(function(w){
      h+='<div class="bk-cwd">'+w+'</div>' });
    for(var i=0;i<pad;i++)h+='<div class="bk-mday void"></div>';
    for(var i2=1;i2<=days;i2++){
      var k=y+"/"+String(m+1).padStart(2,"0")+"/"+String(i2).padStart(2,"0");
      var st=bkDayStat(k);
      var cls="bk-mday"+(k===todayK?" now":"")+(k===selK?" set":"")+(st?"":" off");
      h+='<button class="'+cls+'" data-d="'+k+'">'+
         '<span class="d">'+i2+'</span>'+
         (st?'<span class="n">'+st.groups+'</span><span class="c">'+st.people+' 位</span>'
            :'<span class="n">·</span><span class="c">—</span>')+
         '</button>';
    }
    h+='</div><div class="bk-cfoot">數字是「幾組・幾位」，包班也算在內。點任一天直接跳過去。</div>';
    bkSheet(h);
    document.getElementById("dpX").onclick=bkClose;
    document.getElementById("dpPrev").onclick=function(){ cur.setMonth(cur.getMonth()-1); draw() };
    document.getElementById("dpNext").onclick=function(){ cur.setMonth(cur.getMonth()+1); draw() };
    document.getElementById("dpToday").onclick=function(){ cur=new Date(); draw() };
    document.querySelectorAll(".bk-cgrid .bk-mday[data-d]").forEach(function(el){
      el.onclick=function(){
        var p2=el.dataset.d.split("/");
        bkDate=new Date(+p2[0],+p2[1]-1,+p2[2]);
        bkClose(); bkRender();
      } });
  }
  draw();
}
/* ══ 掛在單一欄位旁邊的整月月曆（2026-09-17）══════════════
   跟 bkDatePick 同一套外觀，但不能用 bkSheet：bkSheet 只有一個全域
   遮罩，若拿來挑「手動登記」表單裡的日期，會把整張還沒存的表單
   直接蓋掉。這裡改成獨立浮出一小塊面板，貼著呼叫它的按鈕，
   選完自己收掉，不動到底下表單的任何內容。 */
function bkDayPop(anchor,iso,onPick){
  bkDayPopClose();
  var cur=iso?new Date(iso+"T00:00:00"):new Date();
  var pop=document.createElement("div");
  pop.id="bkDayPop"; pop.className="bk-daypop";
  document.body.appendChild(pop);
  function draw(){
    var y=cur.getFullYear(), m=cur.getMonth();
    var first=new Date(y,m,1), pad=(first.getDay()+6)%7, days=new Date(y,m+1,0).getDate();
    var todayK=ds(new Date()), selK=iso?iso.replace(/-/g,"/"):"";
    var h='<div class="bk-cbar">'+
      '<button type="button" class="bk-nav" id="pvPrev">‹</button>'+
      '<div class="bk-ctitle">'+y+' 年 '+(m+1)+' 月</div>'+
      '<button type="button" class="bk-nav" id="pvNext">›</button>'+
      '</div><div class="bk-cgrid">';
    ["一","二","三","四","五","六","日"].forEach(function(w){
      h+='<div class="bk-cwd">'+w+'</div>' });
    for(var i=0;i<pad;i++)h+='<div class="bk-mday void"></div>';
    for(var i2=1;i2<=days;i2++){
      var k=y+"/"+String(m+1).padStart(2,"0")+"/"+String(i2).padStart(2,"0");
      var st=bkDayStat(k);
      var cls="bk-mday"+(k===todayK?" now":"")+(k===selK?" set":"")+(st?"":" off");
      h+='<button type="button" class="'+cls+'" data-d="'+k+'">'+
         '<span class="d">'+i2+'</span>'+
         (st?'<span class="n">'+st.groups+'</span><span class="c">'+st.people+' 位</span>'
            :'<span class="n">·</span><span class="c">—</span>')+
         '</button>';
    }
    h+='</div>';
    pop.innerHTML=h;
    pop.querySelector("#pvPrev").onclick=function(e){ e.stopPropagation(); cur.setMonth(cur.getMonth()-1); draw() };
    pop.querySelector("#pvNext").onclick=function(e){ e.stopPropagation(); cur.setMonth(cur.getMonth()+1); draw() };
    pop.querySelectorAll(".bk-mday[data-d]").forEach(function(el){
      el.onclick=function(e){ e.stopPropagation(); onPick(el.dataset.d.replace(/\//g,"-")); bkDayPopClose() };
    });
  }
  draw();
  /* 貼著呼叫它的按鈕，但不超出視窗右邊/下面。
     寬度不能用寫死的數字算——CSS 那邊手機會用 max-width 把彈窗縮到
     比 320px 窄，這裡如果還照 320 去算「不超出右邊」的位置，等於是
     拿一個比實際寬的尺寸去算，算出來的 left 會太靠右，彈窗還是會
     被切到。直接讀瀏覽器排版完的 offsetWidth，兩邊永遠對得起來。 */
  var r=anchor.getBoundingClientRect(), pw=pop.offsetWidth;
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-pw-8))+"px";
  pop.style.top=Math.min(r.bottom+6,window.innerHeight-360)+"px";
  var onDoc=function(e){ if(!pop.contains(e.target)&&e.target!==anchor)bkDayPopClose() };
  var sheetEl=document.getElementById("bkSheet");
  setTimeout(function(){ document.addEventListener("click",onDoc) },0);
  pop._cleanup=function(){
    document.removeEventListener("click",onDoc);
    if(sheetEl)sheetEl.removeEventListener("scroll",bkDayPopClose);
  };
  if(sheetEl)sheetEl.addEventListener("scroll",bkDayPopClose,{once:true});
}
function bkDayPopClose(){
  var p=document.getElementById("bkDayPop");
  if(p){ if(p._cleanup)p._cleanup(); p.remove() }
}
/* 之前有 if(bkMembers)return，一整個分頁只抓一次、之後全部吃快取。
   問題是：姓名搜尋（bkSearch）只查這份快取，電話查會員（bkMember）卻是
   每次都直接打伺服器。行政開著同一頁很久，中途才新建檔的會員，
   用姓名搜尋會查不到（快取裡沒有這個人），改用電話查卻查得到、
   名字也顯示得出來——兩條路徑一個吃快取一個不吃，才會對不起來。
   這裡改成每次呼叫都重新抓，讓姓名搜尋跟電話查詢看到的是同一份最新名單。 */
async function bkLoadMembers(){
  /* 改成跟 Railway 要，理由同 member.js（2026-08-09） */
  var j=await staffMembers(false)||{};
  bkMembers=Object.keys(j).map(function(p){ var m=j[p]||{}; var c=m.cache||{};
    return {phone:p,name:m.name||"",points:+c.points||0,sessions:+c.sessions||0,bonus:+c.bonus||0} });
  bkBuildIndex(j);
}
/* 卡片上的「會員／新客」照老闆的定義（2026-09-23）：
   手上還有點數、堂數、或沒過期的票券，才算會員；
   有建檔但全部用完的、從沒建檔的，一律算新客。
   所以光看「電話在不在會員資料庫」不夠（1500 多筆裡只有 400 多筆還有餘額），
   要抓完整資料看餘額。完整資料約 600KB，每分鐘最多重抓一次，
   賣完方案、核銷完回到畫面時餘額才會跟著變。 */
var bkMemBal={}, bkIndexAt=0, BK_INDEX_TTL=60000;
function bkBuildIndex(j){
  var today=ds(new Date()).replace(/\//g,"-");
  bkIndex={}; bkMemBal={};
  Object.keys(j).forEach(function(p){
    var k=bkNorm(p); if(!k)return;
    bkIndex[k]=p;
    var m=j[p]||{}, c=m.cache||{};
    var t=m.tickets||[]; if(!Array.isArray(t))t=Object.keys(t).map(function(x){return t[x]});
    /* 扭蛋活動抽到的券（src:"gacha"）不算——新客抽到一張折價券不代表他是會員 */
    var tkt=t.filter(function(x){ return x&&x.src!=="gacha"&&+x.qty>0&&!(x.expiry&&x.expiry<today) })
      .reduce(function(s,x){ return s+(+x.qty||0) },0);
    /* 會員暫停／期限（2026-11-12）：規則寫在 member.js，這裡只借來用 */
    var pz="", ex="";
    try{
      if(typeof mbPauseOn==="function"&&mbPauseOn(m))pz=m.pause.until;
      if(typeof mbExpEff==="function"){ var ee=mbExpEff(m); if(ee.date&&ee.date<today)ex=ee.date }
    }catch(e){}
    var gi=m.gifts?bkGiftInfo(m):null;
    bkMemBal[p]={points:+c.points||0,sessions:+c.sessions||0,tkt:tkt,pz:pz,ex:ex,gift:gi&&gi.bal>0?bkGiftText(gi):"",
      store:m.store==="guotu"||m.store==="both"?m.store:"flagship"};
  });
  bkIndexReady=true; bkIndexAt=Date.now();
}
/* 會員歸屬店（2026-12-20 大熊）：約到「不是自己那一店」的課，卡片要標是哪一店的會員。
   members/{電話}/store 沒填＝旗艦，both＝兩店都是（不標）。國圖預約表（guotu.js）也借這份名單查，不用再抓一次。 */
var BK_HOME={flagship:"旗",guotu:"國"};   /* 2026-12-20 大熊：只要一個字 */
function bkHomeTag(phone,here){
  var p=bkIndex[bkNorm(phone)], x=p&&bkMemBal[p];
  if(!x||x.store===here||!BK_HOME[x.store])return "";
  return '<span class="bk-tag" style="background:'+(x.store==="guotu"?"#FCE4EC;color:#AD1457;border:1.5px solid #E91E63":"#E3F2FD;color:#1565C0;border:1.5px solid #1E88E5")+';font-weight:700" title="這位是'+(x.store==="guotu"?"國圖":"旗艦")+'店的會員">'+BK_HOME[x.store]+'</span>';
}
window.bkHomeTag=function(phone,here){ return bkIndexReady?bkHomeTag(phone,here):"" };
/* 國圖核銷視窗用：查這支電話的會員和即時點數，查不到回 null */
window.bkHomeMember=async function(phone){
  var p=await bkFindPhone(phone); if(!p)return null;
  var m=await staffMember(p); return m?{phone:p,name:m.name||"",points:+(m.cache&&m.cache.points)||0,sessions:+(m.cache&&m.cache.sessions)||0}:null;
};
async function bkLoadIndex(){
  if(bkIndexReady&&Date.now()-bkIndexAt<BK_INDEX_TTL)return;
  bkBuildIndex(await staffMembers(false)||{});
}
/* 用任何格式的電話找出會員的主鍵電話，找不到回 "" */
async function bkFindPhone(raw){
  var k=bkNorm(raw); if(!k)return "";
  await bkLoadIndex();
  return bkIndex[k]||"";
}
function bkIsMember(b){ return bkPhoneIsMember(bkResolvedPhone(b)) }
function bkPhoneIsMember(p){
  var x=bkMemBal[p];
  return !!(x&&(x.points>0||x.sessions>0||x.tkt>0));
}
/* 這筆預約真正對得到會員資料庫的電話：優先用手動登記時already配對好的
   memberPhone，沒有的話就正規化客人自己填的電話去比對索引，
   兩邊都沒有就傳回客人填的原始電話（讓 bkMember 自己去查，查不到就查不到）。 */
function bkResolvedPhone(b){
  if(b.memberPhone)return b.memberPhone;
  var k=bkNorm(b.customer&&b.customer.phone);
  if(k&&bkIndex[k])return bkIndex[k];
  return (b.customer&&b.customer.phone)||"";
}
/* 點客人姓名看目前餘額，不用切去會員分頁或等核銷完才看得到 */
/* 視窗裡的核銷紀錄跟會員分頁共用 member.js 那一塊。這筆預約留的電話和綁的會員電話都算這位的，
   客人換格式填電話、或手動配對過的，紀錄才不會漏。 */
function bkRecBox(){ return '<div id="bkRecBox" style="margin:10px 0 12px"></div>' }
function bkRecFill(phone,name,b){
  if(typeof mbRecFill!=="function")return;
  var keys=[phone].concat(b?bkKeysOf(b):[]);
  mbRecFill("bkRecBox",keys,String(name||"").trim());
}
async function bkShowBalance(phone,name,b){
  if(!phone){ alert("這筆沒有留可對應的電話，查不到會員資料。"); return }
  bkSheet('<h3 style="margin:0 0 2px">查詢中…</h3>');
  var m=await bkMember(phone);
  if(!m){
    bkSheet('<h3 style="margin:0 0 2px">'+esc(name||"")+'</h3>'+
      '<div class="bk-info">'+esc(phone)+'　查無會員資料，可能還沒建檔。</div>'+
      bkRecBox()+
      '<div class="bk-act"><button class="bk-cancel" id="bkBalX">關閉</button></div>');
    document.getElementById("bkBalX").onclick=bkClose;
    bkRecFill(phone,name,b);
    return;
  }
  var c=m.cache||{};
  /* 防止行政休假時老闆代發點數、隔天行政沒看到標記又重發一次：
     一點進名字就把入會時間、上次發放點數時間攤在最上面，36小時內發過的用紅字警示。 */
  var lastSell=(typeof mbLastSell==="function")?mbLastSell(m):null;
  var noteLine="";
  if(m.createdAt)noteLine+="入會 "+mbFmtAt(m.createdAt);
  if(lastSell){
    var hrs=mbHoursSince(lastSell.at);
    noteLine+=(noteLine?"　・　":"")+
      (hrs<=36
        ?'<span style="color:var(--red);font-weight:700">⚠ '+Math.round(hrs)+' 小時前發過點數</span>'
        :"上次發放 "+mbFmtAt(lastSell.at))+
      "・"+esc(lastSell.by||"");
  }
  bkSheet('<h3 style="margin:0 0 2px">'+esc(m.name||name||"")+'</h3>'+
    '<div class="bk-sh2">'+esc(phone)+'</div>'+
    (noteLine?'<div class="muted" style="font-size:12.5px;margin-top:2px">'+noteLine+'</div>':'')+
    '<div class="bk-stat" style="margin:14px 0">'+
      '<div><b>'+(+c.points||0).toLocaleString()+'</b><span>點數</span></div>'+
      '<div><b>'+(+c.sessions||0)+'</b><span>堂數</span></div>'+
      '<div><b>'+(+c.bonus||0).toLocaleString()+'</b><span>紅利</span></div>'+
    '</div>'+
    /* 2026-11-21 大熊：遊戲抽到的獎項在這裡就看得到、直接核銷兌換（member.js mbPrizeCardHtml） */
    (typeof mbPrizeCardHtml==="function"?mbPrizeCardHtml(m,phone):"")+
    bkRecBox()+
    '<div class="bk-act">'+
      (bkCan("sellPlan")?'<button class="bk-save" id="bkBalSell">賣方案</button>':'')+
      (typeof mbDetail==="function"?'<button class="bk-cancel" id="bkBalDet">會員明細</button>':'')+
      '<button class="bk-cancel" id="bkBalX">關閉</button></div>');
  document.getElementById("bkBalX").onclick=bkClose;
  var detBtn=document.getElementById("bkBalDet");
  if(detBtn)detBtn.onclick=async function(){
    detBtn.disabled=true; detBtn.textContent="開啟中…";
    var p=(typeof mbNorm==="function")?mbNorm(phone):phone;
    if(typeof mbList==="undefined"||!mbList||!mbList.some(function(x){return x.phone===p})){
      if(typeof mbLoad==="function")await mbLoad();
    }
    if(!mbList.some(function(x){return x.phone===p})){ alert("會員清單裡找不到 "+p+"，請到會員分頁搜尋看看。"); detBtn.disabled=false; detBtn.textContent="會員明細"; return }
    bkClose();
    mbDetail(p);
  };
  bkRecFill(phone,m.name||name,b);
  var sellBtn=document.getElementById("bkBalSell");
  if(sellBtn)sellBtn.onclick=async function(){ await bkSellPlanFor(phone) };
}
/* 賣方案抵了訂金：member.js 通知這邊。不能只等下次重抓——手上這份 bkList 沒更新的話，
   馬上按核銷還是會看到訂金可以扣，同一筆就抵兩次了。 */
window.bkDepositMoved=function(list,info){
  bkMir.force=true;
  list.forEach(function(o){
    bkList.forEach(function(b){
      if(b.id===o.bookingId&&b.deposit)b.deposit.usedPlan=info });
  });
  bkLoadHolds().then(function(){ window.bkBbApi.render() });
};
/* 銷課旁邊的「賣方案」快捷鈕，直接借用會員分頁那套介面，
   member.js 沒有另外包 IIFE，這裡可以直接呼叫 mbSell。
   注意：mbSell 只認 mbList 裡已經存在的會員，找不到就直接 return、完全沒反應——
   新客（預約卡片上有 NEW 標籤）通常還沒建過會員檔，按這顆鈕會像沒反應一樣，
   容易被誤會成系統壞掉。這裡改成找不到會員就先用預約單上的姓名電話幫他建一筆，
   跟手動走「新增會員」再賣方案的結果完全一樣，只是省掉多開一個表單重打一次電話姓名。 */
async function bkSellPlanFor(phone,name,store){
  if(!phone){ alert("這筆沒有留可對應的電話，沒辦法賣方案，請先在「修改」裡幫客人補電話。"); return }
  if(typeof mbLoad==="function")await mbLoad();
  if(typeof mbSell!=="function"){ alert("會員模組還沒載入，請重新整理頁面再試一次。"); return }
  var p=mbNorm(phone);
  if(!mbList.some(function(m){return m.phone===p})){
    var rec={phone:p,name:name||"",note:"",createdAt:mbNow(),cache:{points:0,sessions:0,bonus:0}};
    if(store)rec.store=store;
    try{
      await staffDb(mbf("/members/"+p+".json"),{method:"PUT",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(rec)});
    }catch(e){ alert("這位客人還沒有會員資料，系統想幫他自動建立但失敗了，沒辦法賣方案：\n"+e.message); return }
    mbList.push({phone:p,name:name||"",note:"",store:store||"",points:0,sessions:0,bonus:0,ledger:{},createdAt:rec.createdAt});
  }
  bkClose();
  mbSell(p);
}
function bkSearch(q){
  if(!bkMembers||!q||q.trim().length<2)return[];
  var s=q.trim(), d=s.replace(/\D/g,"");
  return bkMembers.filter(function(m){
    return (d.length>=3&&m.phone.indexOf(d)>=0)||(m.name&&m.name.indexOf(s)>=0) }).slice(0,8);
}
/* 一堂課值多少錢。堂數方案的單價各不相同——
   30 堂 30,000 是一堂 1,000、70 堂 60,000 是一堂約 857，
   所以要看這位客人當初買的是哪一個方案，用買的金額除以堂數。
   回傳 null 代表算不出來（舊資料匯入的沒有購買紀錄）。 */
/* ══ 夯客舊票券的方案單價對照表 ════════════════════════
   從夯客校正進來的堂數，明細裡只有堂數沒有金額。核銷時
   算不出「這一堂認列多少」，就會退而用當天的課程牌價
   （例如 1,300）當業績——對散客沒錯，對方案客人完全錯，
   人家那一堂是一次買斷攤下來的。

   夯客沒有給購買日期，但給了到期日，而效期是固定的，
   所以「到期日 − 效期」就推得出購買日，價格改版才分得開。
   高階30堂 2026 年 3 月改版：三月前 28,500、三月起 30,000。

   這張表只服務夯客帶進來的舊票券。以後在系統裡賣的方案，
   明細本來就會寫 price，走上面那條原本的路，不會進到這裡。
   ═════════════════════════════════════════════════════ */
/* 內建值只是備援。試算表有「舊方案單價」這個分頁就以那邊為準——
   價格會隨著查證陸續修正（45 堂原本以為 40,500，實際是 42,000），
   每次都要改程式太慢，而且改錯了你也看不出來。 */
var BK_TKT_PLAN_BUILTIN = [
  { name:"高階30堂",      months:12, mult:1,
    rules:[ { from:"2026-03-01", qty:30, price:30000 },
            {                    qty:30, price:28500 } ] },
  { name:"高階30堂(0.5)", months:12, mult:0.5,
    rules:[ { from:"2026-03-01", qty:30, price:30000 },
            {                    qty:30, price:28500 } ] },
  { name:"高階45堂",      months:15, mult:1,
    rules:[ { qty:45, price:42000 } ] },
  { name:"高階70堂",      months:24, mult:1,
    rules:[ { qty:70, price:60000 } ] },
  { name:"高階70堂(0.5)", months:24, mult:0.5,
    rules:[ { qty:70, price:60000 } ] }
];
var BK_TKT_PLAN = BK_TKT_PLAN_BUILTIN;
var bkTktPlanSrc = "內建";
var bkTktPlansLoaded = false; /* 沒快取以前，每開一次手動登記／核銷都會重打一次「舊方案單價」試算表，
                                  白白多等 0.3~0.5 秒，同一批客人排隊登記時這個延遲會一直重複發生 */

/* ══ 從試算表讀舊方案單價 ══════════════════════════════
   分頁名稱：舊方案單價
   欄位（順序固定，標題列會自動略過）：
     A 票券名稱   ← 要跟夯客票券上的名稱一字不差
     B 總價       ← 這個方案賣多少
     C 堂數       ← 總共幾堂
     D 效期月數   ← 用來從到期日回推購買日
     E 生效日起   ← 空白＝一直有效；填 2026-03-01 代表那天起改這個價
     F 單堂價     ← 填了就直接用，不再拿總價除堂數（處理除不盡的狀況）
     G 備註       ← 給人看的，程式不讀

   同一個方案改過價，就多寫一列、填不同的生效日。
   系統會挑「生效日 ≤ 推估購買日」裡最晚的那一條。

   名稱帶 (0.5) 的自動當成半堂，單價自動對半，不用另外填。 */
async function bkLoadTktPlans(){
  if(bkTktPlansLoaded)return;
  var rows=[];
  try{ rows=await bkGviz("舊方案單價") }catch(e){ return }   /* 分頁不存在就沿用內建 */
  bkTktPlansLoaded=true;
  if(!rows.length)return;
  if(String(rows[0][0]||"").indexOf("票券")>=0||String(rows[0][0]||"").indexOf("名稱")>=0)rows.shift();

  var byName={}, order=[];
  rows.forEach(function(r){
    var name=String(r[0]||"").trim();
    if(!name)return;
    var price=bkNum(r[1]), qty=bkNum(r[2]);
    var unit=bkNum(r[5]);
    if(!qty&&!unit)return;                       /* 兩個都沒有就算不出單價 */
    if(!byName[name]){
      byName[name]={ name:name, months:bkNum(r[3])||0,
                     mult:/\(0?\.5\)/.test(name)?0.5:1, rules:[] };
      order.push(name);
    }
    if(!byName[name].months&&bkNum(r[3]))byName[name].months=bkNum(r[3]);
    byName[name].rules.push({
      from:String(r[4]||"").trim().replace(/\//g,"-"),
      qty:qty||1, price:price, unit:unit||0 });
  });
  if(!order.length)return;

  /* 生效日晚的排前面，比對時由上往下取第一個符合的 */
  order.forEach(function(n){
    byName[n].rules.sort(function(a,b){ return String(b.from||"").localeCompare(String(a.from||"")) });
  });
  BK_TKT_PLAN=order.map(function(n){ return byName[n] });
  bkTktPlanSrc="試算表";
}

/* 到期日往回推效期＝推估購買日。曾經展延過效期的人會偏後，
   所以顯示的時候一定要標「推估」，不要讓人以為是夯客給的。 */
function bkTktBuyDate(expiry, months){
  if(!expiry||!months)return "";
  var p=String(expiry).split("-");
  if(p.length<3)return "";
  var d=new Date(+p[0],+p[1]-1,+p[2]);
  d.setMonth(d.getMonth()-months);
  var z=function(n){ return String(n).padStart(2,"0") };
  return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate());
}
function bkTktPlanOf(name){
  for(var i=0;i<BK_TKT_PLAN.length;i++)
    if(BK_TKT_PLAN[i].name===name)return BK_TKT_PLAN[i];
  return null;
}
/* 一個人可能有好幾張票券，取到期日最晚的那張——那是最近買的，
   最能代表他現在手上的堂數是什麼價。 */
function bkTktUnit(m){
  var ts=(m&&Array.isArray(m.tickets))?m.tickets:[];
  var best=null, bestPlan=null;
  ts.forEach(function(t){
    if(!t||t.kind!=="session")return;
    var pl=bkTktPlanOf(t.name); if(!pl)return;
    if(!best||String(t.expiry||"")>String(best.expiry||"")){ best=t; bestPlan=pl }
  });
  if(!best){
    /* 有堂數票券但完全不在對照表裡的，直接用堂數去方案設定比對 */
    var any=null;
    ts.forEach(function(t){ if(!any&&t&&t.kind==="session"&&/\d+\s*堂/.test(t.name||""))any=t });
    return any?bkPlanBySessions(any.name):null;
  }
  var buy=bkTktBuyDate(best.expiry,bestPlan.months);
  var rule=null;
  for(var i=0;i<bestPlan.rules.length;i++){
    var r=bestPlan.rules[i];
    if(!r.from){ rule=r; break }
    if(buy&&buy>=r.from){ rule=r; break }
  }
  if(!rule){
    /* 對照表沒這個方案 → 用堂數去方案設定找 */
    var byS=bkPlanBySessions(best.name);
    if(byS){ byS.buy=buy; return byS }
    return null;
  }
  /* 有填單堂價就直接用——42,000 ÷ 45 = 933.33，除不盡的自己指定比較準 */
  var unit=rule.unit?rule.unit:(rule.price/rule.qty);
  return { unit:Math.round(unit*(bestPlan.mult||1)),
           plan:best.name, qty:rule.qty, price:rule.price,
           buy:buy, src:bkTktPlanSrc, fromTicket:true };
}
/* ══ 用堂數去比對「方案設定」裡的方案 ══════════════════
   夯客的票券叫「高階45堂」，你在方案設定建的叫「純繪畫45堂」，
   名稱對不起來，但堂數是同一個數字。

   票券名稱裡的數字就是堂數，拿它去方案設定找堂數相同的方案，
   找到就用那個方案的售價算單堂。這樣你在方案設定維護價格，
   舊票券自動跟著走，不用再維護第二份對照表。

   只在「明細沒金額、試算表也沒填」的時候才會走到這裡。
   同一個堂數有好幾個方案（例如改過價各留一筆）就取售價最高的——
   寧可認列高一點被你發現去修，也不要默默少算。 */
function bkPlanBySessions(name){
  var m=String(name||"").match(/(\d+(?:\.\d+)?)\s*堂/);
  if(!m)return null;
  var want=+m[1];
  if(!want)return null;
  var half=/\(0?\.5\)/.test(String(name));
  var list=[];
  try{
    if(typeof mbPlans==="function")list=mbPlans()||[];
    else if(typeof S==="object"&&S&&S.plans)list=S.plans;
  }catch(e){ return null }
  var best=null;
  list.forEach(function(p){
    if(!p||p.active===false)return;
    if((+p.sessions||0)!==want)return;
    if(!(+p.price>0))return;
    if(!best||+p.price>+best.price)best=p;
  });
  if(!best)return null;
  return { unit:Math.round((+best.price)/want*(half?0.5:1)),
           plan:best.name||("方案 "+want+" 堂"), qty:want, price:+best.price,
           src:"方案設定", fromTicket:true, buy:"" };
}

/* 有票券但表上查不到價的，至少把方案名稱講出來，
   別只丟一句「查不到」讓人不知道要去補什麼。 */
function bkTktNameOnly(m){
  var ts=(m&&Array.isArray(m.tickets))?m.tickets:[];
  for(var i=0;i<ts.length;i++)
    if(ts[i]&&ts[i].kind==="session")return ts[i].name||"";
  return "";
}

/* ══ 堂數先進先出（2026-12-22 老闆要求）══════════════════
   舊方案還沒上完就先買了下一個方案的會員，要先把舊的堂數用完再用新的。
   30 堂、70 堂的單價不一樣，以前一律抓「最近買的那個」，續約當天起
   剩下的舊堂數就全部被當成新方案的價錢認列。

   做法：把每次買進的堂數排成一排（夯客匯入、補登的舊方案在最前面，其他照購買時間），
   淨扣掉幾堂就往後走幾格。不另外存「剩幾堂」，明細怎麼改都不會對不起來。 */
function bkLotUnit(r){
  var qty=+r.delta, price=+r.price;
  /* 補登舊方案：delta 是「剩下幾堂」，price 卻是整套的售價，要除以整套的堂數 */
  if(r.backfill){
    var pl=null;
    try{ if(typeof mbPlans==="function")pl=mbPlans().filter(function(p){ return p&&p.name===r.planName&&+p.sessions>0 })[0] }catch(e){}
    var n=pl?+pl.sessions:+((String(r.planName||"").match(/(\d+(?:\.\d+)?)\s*堂/)||[])[1]||0);
    if(n>0)qty=n;
  }
  return {unit:Math.round(price/qty),plan:r.planName||"",qty:qty,price:price};
}
function bkSessionLots(m){
  var l=(m&&m.ledger)||{}, lots=[];
  Object.keys(l).forEach(function(k){
    var r=l[k], d=+(r&&r.delta)||0;
    if(!r||r.type!=="sessions"||d<=0)return;
    var old=!!(r.imported||r.backfill), priced=+r.price>0;
    if(!old&&!priced)return;                 /* 沖銷、手動加回的不是買來的 */
    var at=String(r.at||"");
    if(priced){ lots.push({k:k,n:d,at:at,old:old,su:bkLotUnit(r)}); return }
    /* 夯客匯入：手上好幾張堂數票券、張數加起來剛好等於匯入堂數，就照到期日一張一張用 */
    var ts=(Array.isArray(m.tickets)?m.tickets:[]).filter(function(t){ return t&&t.kind==="session"&&+t.qty>0 })
      .sort(function(x,y){ var p=x.expiry||"9999",q=y.expiry||"9999"; return p<q?-1:p>q?1:0 });
    if(ts.length>1&&ts.reduce(function(s,t){ return s+(+t.qty) },0)===d)
      ts.forEach(function(t){ lots.push({k:k,n:+t.qty,at:at,old:old,su:bkTktUnit({tickets:[t]})}) });
    else lots.push({k:k,n:d,at:at,old:old,su:bkTktUnit(m)});
  });
  lots.sort(function(a,b){ return a.old!==b.old?(a.old?-1:1):(a.at<b.at?-1:a.at>b.at?1:0) });
  /* 舊堂數查不到單價：用排在後面、最近的那個方案估，都沒有就 null（退回牌價） */
  for(var i=lots.length-2;i>=0;i--)
    if(!lots[i].su&&lots[i+1].su)lots[i].su=Object.assign({},lots[i+1].su,{guess:true});
  return lots;
}
/* 這位會員在這次核銷之前，總共淨用掉幾堂。
   修正核銷時（bid 這筆還扣著），要站回它當初的位置算：它自己和之後才扣的都不算，
   不然修一筆舊的核銷，會被算成現在的方案。 */
function bkSessionUsed(m,lots,bid){
  var l=(m&&m.ledger)||{}, isLot={}, rows=[], first={}, net=0, used=0;
  lots.forEach(function(x){ isLot[x.k]=1 });
  Object.keys(l).forEach(function(k){
    var r=l[k]; if(!r||r.type!=="sessions"||isLot[k])return;
    var at=String(r.at||""), b=r.bookingId||"";
    rows.push({d:+r.delta||0,at:at,b:b});
    if(b&&(!first[b]||at<first[b]))first[b]=at;
    if(bid&&b===bid)net+=+r.delta||0;
  });
  var cut=(bid&&net<0)?first[bid]:"";
  rows.forEach(function(x){
    if(cut&&(x.b===bid||(x.b?first[x.b]:x.at)>cut))return;
    used-=x.d;
  });
  return Math.max(0,used);
}
/* 這次扣 n 堂各是哪個方案的。跨過舊方案最後一堂時會分成兩段。
   amount 是這次該認列的總額，parts 是每一段，left 是舊方案扣完這次還剩幾堂。 */
function bkSessionUnit(m,n,bid){
  n=+n||1;
  var lots=bkSessionLots(m);
  if(!lots.length){
    var t=bkTktUnit(m);                      /* 明細沒有買進紀錄，改用夯客票券的方案對照表 */
    return t?Object.assign({},t,{amount:t.unit*n,parts:[{su:t,n:n}],left:0,next:null}):null;
  }
  var skip=bkSessionUsed(m,lots,bid), need=n, parts=[], left=0, next=null;
  lots.forEach(function(x,i){
    var have=x.n, s=Math.min(have,skip); have-=s; skip-=s;
    var take=Math.min(have,need);
    if(i===lots.length-1&&need>take)take=need;   /* 扣超過了，超過的照最後一個方案算 */
    if(take>0){ parts.push({su:x.su,n:take}); need-=take; left=Math.max(0,have-take); next=lots[i+1]||null }
  });
  if(parts.some(function(p){ return !p.su }))return null;
  var amount=parts.reduce(function(s,p){ return s+p.su.unit*p.n },0);
  if(parts.length===1)
    return Object.assign({},parts[0].su,{amount:amount,parts:parts,left:left,next:next&&next.su});
  return {unit:Math.round(amount/n),amount:amount,parts:parts,left:left,next:next&&next.su,
    plan:parts.map(function(p){ return (p.su.plan||"堂數方案")+" "+p.n+" 堂" }).join("＋"),
    qty:parts[0].su.qty,price:parts[0].su.price};
}

async function bkMember(phone){
  if(!phone)return null;
  var m=null; try{ m=await staffMember(phone) }catch(e){}
  if(m)m.phone=phone;
  return m;
}

/* ── 畫面 ── */
/* noReload=true：只是收合/展開這類純畫面切換，資料沒變，不用重抓 430KB 的整包預約。 */
var bkDrawnDate="";
var BK_LOAD_TIMEOUT=30000;
/* 會員資料只能經過 Railway 讀，預約資料讀不到 Railway 時還能直接讀資料庫。
   所以 Railway 連不上時排課板照開，只有會員資料先不顯示（2026-11-05）。 */
var bkMemberDown=false;
function bkLoadIndexSoft(){
  var tm=null;
  return Promise.race([
    bkLoadIndex(),
    new Promise(function(_,no){ tm=setTimeout(function(){ no(new Error("等太久沒有回應")) },12000) })
  ]).then(function(){ bkMemberDown=false },function(){ bkMemberDown=true })
    .then(function(){ clearTimeout(tm) });
}
function bkMemberDownHtml(){
  if(!bkMemberDown)return "";
  return '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 12px;padding:10px 14px;background:#fdf1ef;border:1px solid #e0a59c;border-radius:8px;color:#8f2f22;font-size:14.5px">'+
    '<span style="flex:1;min-width:200px">⚠️ 連不上伺服器：下面的預約是最新的，但會員資料沒讀到，'+
    (bkIndexReady?'會員標籤是上次讀到的。':'會員／新客標籤先不顯示。')+
    '核銷、賣方案、手動登記這類動作可能會失敗，請等連線恢復再做。</span>'+
    '<button type="button" id="bkMemberRetry" style="padding:8px 18px;background:#fff;color:#8f2f22;border:1px solid #c9776a;border-radius:7px;font:inherit;font-weight:600;cursor:pointer">重新連線</button></div>';
}
/* 讀取失敗的畫面（2026-11-05）。以前任何一種資料讀失敗，畫面就永遠停在「載入中…」。
   同一天的排課板已經畫過：留著舊資料，上面加提醒；
   其他情況：不畫排課板，因為空的排課板看起來就像今天沒有預約。 */
function bkShowLoadError(root,err){
  var old=document.getElementById("bkLoadErr"); if(old)old.remove();
  var keepBoard=!!root.querySelector("#bkPrev")&&bkDrawnDate===ds(bkDate);
  var why=esc(String(err&&err.message||err||""));
  var box=document.createElement("div");
  box.id="bkLoadErr";
  box.style.cssText=keepBoard
    ?"display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 12px;padding:10px 14px;background:#fdf1ef;border:1px solid #e0a59c;border-radius:8px;color:#8f2f22;font-size:14.5px"
    :"text-align:center;margin:28px auto;max-width:460px;padding:26px 20px;background:#fdf1ef;border:1px solid #e0a59c;border-radius:10px;color:#8f2f22;font-size:14.5px;line-height:1.7";
  box.innerHTML=(keepBoard
    ?'<span style="flex:1;min-width:200px">⚠️ 連不上伺服器，下面是上次讀到的資料，可能不是最新的。</span>'
    :'<div style="font-size:17px;font-weight:700;margin-bottom:6px">⚠️ 連不上伺服器，預約資料沒讀到</div>'+
     '<div>這不代表今天沒有預約。請確認網路後再試，一直不行可以先換手機熱點。</div>'+
     (why?'<div style="font-size:12.5px;color:#a8695f;margin:6px 0 14px">（'+why+'）</div>':'<div style="height:14px"></div>'))+
    '<button type="button" id="bkLoadRetry" style="padding:8px 18px;background:#fff;color:#8f2f22;border:1px solid #c9776a;border-radius:7px;font:inherit;font-weight:600;cursor:pointer">重新讀取</button>';
  if(keepBoard)root.insertBefore(box,root.firstChild);
  else{ bkDrawnDate=""; root.innerHTML=""; root.appendChild(box) }
  document.getElementById("bkLoadRetry").onclick=function(){
    this.disabled=true; this.textContent="讀取中…";
    bkMir.force=true; bkRefresh();
  };
}
async function bkRender(noReload){
  var root=document.getElementById("bkRoot"); if(!root)return;
  if(window.gtRedraw)gtRedraw();   /* 正在看國圖：作品、標記、寄送存好後，國圖卡片也要跟著更新 */
  /* 第一次載入還沒結束：等它畫就好，先畫會是一塊空的排課板 */
  if(bkBusy&&!bkDrawnDate)return;
  if(!bkBusy&&!(noReload===true&&bkDrawnDate)){ bkBusy=true;
    /* 以前每次重抓都先把整塊清成「載入中…」再畫回來，手機上看起來就是閃一下。
       已經畫過排課板的話，舊畫面留著等新資料直接換上去；
       只有換日期（舊畫面是別天的）才淡化，免得誤看成這天的資料。 */
    if(!root.querySelector("#bkPrev"))root.innerHTML='<div class="bk-empty">載入中…</div>';
    else if(bkDrawnDate!==ds(bkDate))root.style.opacity=".45";
    /* 這三個來源互不相依，以前排隊一個等一個做，開分頁的延遲是三段加總。
       同時發出去，只要等最慢的那一個，開「今日排課」明顯變快。 */
    var loadErr=null, loadTm=null;
    try{ await Promise.race([
      Promise.all([bkLoad(true), bkLoadIndexSoft(), bkLoadSched(Date.now()-bkSchedAt>30000), bkLoadCourses(), bkLoadHolds(), bkLoadShips(), bkLoadMemos()]),
      new Promise(function(_,no){ loadTm=setTimeout(function(){ no(new Error("等太久沒有回應")) },BK_LOAD_TIMEOUT) })
    ]); }
    catch(e){ loadErr=e||new Error("讀取失敗") }
    finally{ clearTimeout(loadTm); bkBusy=false; root.style.opacity=""; }
    if(window.gtRedraw)gtRedraw();
    if(loadErr){ bkShowLoadError(root,loadErr); return } }
  bkDrawnDate=ds(bkDate);
  var d=bkDate, today=ds(new Date())===ds(d);
  var dsNow=ds(d);
  var tOn=bkTeachersOn(dsNow), tOnPM=bkTeachersOnPM(dsNow), tSet=!!(bkSched&&bkSched[dsNow]!=null);
  var totalPeople=bkList.reduce(function(s,b){return s+(+b.people||0)},0);
  var doneCount=bkList.filter(function(b){return b.checkout}).length;
  var sum=bkList.reduce(function(s,b){return s+(b.checkout?(+b.checkout.total||0):0)},0);
  var totKid=bkList.reduce(function(s,b){ var x=bkAK(b); return s+(+x.k||0) },0);
  var pplSub=totKid?"含小孩 "+totKid:"";
  /* 有沒有哪個時段爆掉。上午下午容量可能不一樣了，訊息裡把每個爆掉的
     時段各自的上限列出來，不能再用單一個 capNow 帶過。 */
  var slotsNow=bkSlotsOn(dsNow), eveNow=bkEveOn(dsNow);
  var overDetail=slotsNow.filter(function(s){
    return bkSlotInfo(dsNow,s).used>bkCapOfSlot(dsNow,s);
  }).map(function(s){ return s+"（上限"+bkCapOfSlot(dsNow,s)+"）" });

  root.innerHTML=
   bkMemberDownHtml()+
   bkNotifBannerHtml()+
   bkCancelBannerHtml()+
   /* 2026-11-29 老闆排的順序：日期＋三顆按鈕 → 五格 → 老師與人數 → 時段 */
   /* 2026-11-29 頂列：排版照老闆給的設計稿（左邊日期＋今天，右邊一排按鈕、主按鈕在最右）；
      找客人框＋老闆定的三顆按鈕：查有沒有來上課、包班、手動登記。先收訂金、登記寄送在格子底部
      同日第四版：「查有沒有來上課」併進找客人框（按放大鏡或 Enter 都會開），包班搬到包班格子底部，頂列改官網深藍 */
   '<div class="bk-bar">'+
     '<button class="bk-nav" id="bkPrev" aria-label="前一天">‹</button>'+
     '<button type="button" class="bk-date" id="bkDatePick" title="點一下開整個月">'+
       '<b>'+(d.getMonth()+1)+' 月 '+d.getDate()+' 日</b><span class="bk-wd">週'+WD[d.getDay()]+'</span></button>'+
     '<button type="button" class="bk-todaychip'+(today?' on':'')+'" id="bkToday">'+(today?'今天':'回今天')+'</button>'+
     '<button class="bk-nav" id="bkNext" aria-label="後一天">›</button>'+
     '<button class="bk-nav bk-rl" id="bkReload" aria-label="重新讀取" title="重新讀取">↻</button>'+
     '<span class="bk-barsp"></span>'+
     '<div class="bk-topacts">'+
       '<div class="bk-search"><button type="button" class="bk-sgo" id="bkFindBtn" aria-label="查有沒有來上課">⌕</button>'+
         '<input type="search" id="bkSearchQ" placeholder="找客人／查有沒有來上課" aria-label="找客人或查有沒有來上課" autocomplete="off"></div>'+
       '<button type="button" class="bk-hbtn pri" id="bkAdd">＋ 手動登記</button>'+
     '</div>'+
   '</div>'+
   bkTilesHtml(dsNow)+
   /* 正在看的那天有包班：跟這天直接有關，照舊常駐，不收進方塊 */
   (window.bbDayHtml?bbDayHtml(dsNow,today,"day"):"")+
   '<div class="bk-stat">'+
     '<div class="bk-tcard"><b>'+
       '<button class="bk-tbtn" id="bkTMinusAM">−</button>'+
       '<span class="bk-tnum">'+tOn+'</span>'+
       '<button class="bk-tbtn" id="bkTPlusAM">＋</button></b>'+
       '<span>上午老師・'+(tSet?"已指定":"預設")+'</span></div>'+
     '<div class="bk-tcard"><b>'+
       '<button class="bk-tbtn" id="bkTMinusPM">−</button>'+
       '<span class="bk-tnum">'+tOnPM+'</span>'+
       '<button class="bk-tbtn" id="bkTPlusPM">＋</button></b>'+
       '<span>下午老師・'+(tSet?"已指定":"預設")+
         (eveNow?'<br>晚上 '+eveNow+' 位':'')+'</span></div>'+
     '<div><b>'+bkList.length+'</b><span>預約組數</span></div>'+
     '<div><b>'+totalPeople+'</b><span>總人數'+(pplSub?"・"+pplSub:"")+'</span></div>'+
     '<div><b>'+doneCount+'/'+bkList.length+'</b><span>已核銷</span></div>'+
     '<div><b>$'+sum.toLocaleString()+'</b><span>本日核銷金額</span></div>'+
   '</div>'+
   (overDetail.length?'<div class="bk-over">⚠️ '+overDetail.join("、")+
     ' 超過表定上限，請確認人手。</div>':"")+
   (function(){ var ci=0;
    /* 晚上沒排的日子，就算有人被登記到晚上時段也要看得到——
       所以這裡用「當天時段 ∪ 實際有預約的時段」，不會有預約被藏起來。 */
    var show=slotsNow.slice();
    if(show.indexOf(EVE_SLOT)<0&&bkList.some(function(b){
      return bkHitsSlot(b,EVE_SLOT) }))show.push(EVE_SLOT);
    return show.concat(["其他"]).map(function(sl){
      var g=bkList.filter(function(b){
        return sl==="其他"
          ? (!bkBase(b.slot)&&SLOTS.indexOf(b.slot)<0&&b.slot!==EVE_SLOT)
          : bkHitsSlot(b,sl) });
      /* 沒人約的時段以前整個不顯示，結果想先關掉還沒人約的時段（例如 16:00 那場）
         找不到按鈕可以按。現在只要是當天有開的時段都列出來，沒人約的只顯示標題列。 */
      if(!g.length&&sl==="其他")return "";
      /* 2026-11-29 每個時段一個方格，顏色固定跟著時段走（2026-11-29 老闆說顏色太多太亂，藍色也不要，改用官網輔色暖灰米 #D6D1BB 由淺到深：10 點最淺、14 點就是 #D6D1BB 那一階、16 點最深；晚上用淡藍底深藍標籤，跟白天分開），一眼分得出來 */
      var cls="bk-slot c"+(ci++%2)+" "+(sl===SLOTS[0]?"sl-a":sl===SLOTS[1]?"sl-b":sl===SLOTS[2]?"sl-c":sl===EVE_SLOT?"sl-e":"sl-o");
      var n=g.reduce(function(s,b){return s+(+b.people||0)},0);
      var capS=bkCapOfSlot(dsNow,sl);
      var full=sl!=="其他"&&n>capS;
      /* 大人／小孩合計：跟 bkPplText 同一套算法，湊出這個時段的組成 */
      var aSum=0,kSum=0,akKnown=false;
      g.forEach(function(b){ var x=bkAK(b); if(x.a!=null||x.k!=null){akKnown=true; aSum+=(+x.a||0); kSum+=(+x.k||0)} });
      var akText=akKnown?("（大人 "+aSum+(kSum?"・小孩 "+kSum:"")+"）"):"";
      /* 2026-08-27：時段標題字放大＋座位表姓名/課程永遠顯示，不用點
         （見下面 bkSeatBoardHtml）；電話/按鈕收在「內容」三角形，見下面
         data-cardtoggle。標題旁邊原本拿掉的三角形，大熊在手機上看
         覺得每個時段都整組展開太佔畫面、東西太擠，要求加回來，可以
         整段收合——預設還是展開（一打開頁面照樣看得到座位表，不用點），
         只是多給一個「不需要的時段先收起來」的選項。 */
      var slKey=dsNow+"|"+sl;
      var open=bkSlotClosed[slKey]!==true;
      var cardOpen=sl==="其他"||!!bkSeatDetailOpen[slKey];
      var svNow=sl!=="其他"?bkSchedVal(dsNow):null;
      /* 存過手動上限不代表真的有限制到——設的數字如果跟老師排班算出來的
         上限一樣大，其實完全沒有生效，不該顯示🔒讓人誤會「已經鎖住了」 */
      var capIsSet=sl!=="其他"&&svNow&&svNow[bkCapKind(sl)]!=null&&svNow[bkCapKind(sl)]<bkRawCapOfSlot(dsNow,sl);
      var closed=sl!=="其他"&&bkIsClosed(dsNow,sl);
      return '<div class="'+cls+'"><div class="bk-sh" data-slk="'+esc(slKey)+'" style="cursor:pointer;user-select:none">'+
        '<span style="display:inline-block;width:16px">'+(open?"▼":"▶")+'</span><b class="bk-slt">'+sl+'</b>'+
        (sl===EVE_SLOT?'<span class="bk-tag t">晚上</span>':'')+
        '<span'+(full?' class="bk-shfull"':'')+'>'+
        (closed
          ?n+' 位'+akText
          :n+(sl==="其他"?"":" / "+capS)+' 位'+(capIsSet?'🔒':'')+akText+(full?"・超載":""))+'</span>'+
        (sl!=="其他"&&window.bbSlotTag&&bbSlotTag(dsNow,sl,slotsNow,closed)?'<span class="bk-tag bk-closedtag">'+esc(bbSlotTag(dsNow,sl,slotsNow,closed))+'</span>':'')+
        (closed?'<span class="bk-tag bk-closedtag">'+(window.bbSlotOwner&&bbSlotOwner(dsNow,sl)?'🏫 包班・已關閉預約':'已關閉預約')+'</span>':'')+
        (sl!=="其他"?'<span class="bk-sbtns">':'')+
        (sl!=="其他"?'<span class="bk-capbtn" data-seatcfg="'+esc(slKey)+'">調整座位數</span>':'')+
        (sl!=="其他"?'<span class="bk-closebtn'+(closed?' on':'')+'" data-closebtn="'+esc(slKey)+'">'+
          (closed?"重新開放":"關閉預約")+'</span>':'')+
        (sl!=="其他"&&!closed?'<span class="bk-capbtn" data-capbtn="'+esc(slKey)+'">'+(capIsSet?"改上限":"設上限")+'</span>':'')+
        (sl!=="其他"?'</span>':'')+
        '</div>'+
        (!open||!g.length?"":(sl!=="其他"?bkSeatBoardHtml(dsNow,sl,g):"")+
        (sl==="其他"?"":'<div class="bk-seat-toggle" data-cardtoggle="'+esc(slKey)+'">'+
          '<span style="display:inline-block;width:12px">'+(cardOpen?"▼":"▶")+'</span>'+
          (cardOpen?"收合內容":"展開內容（電話、課程、報到／收訂金／核銷）")+
        '</div>')+
        (cardOpen?g.map(bkCard).join(""):""))+'</div>';
    }).join("");
   })()+
   (bkList.length?"":'<div class="bk-empty">這天沒有預約</div>');

  root.querySelectorAll("[data-cxok]").forEach(function(el){ el.onclick=async function(){
    el.disabled=true; el.textContent="…";
    var id=el.dataset.cxok;
    try{ await bkPatch("/bookings/"+id+".json",{cancelAck:true,cancelAckAt:new Date().toISOString(),
      cancelAckBy:(typeof ME!=="undefined"&&ME&&ME.displayName)||""}) }
    catch(e){ alert("沒有存成功："+e.message); el.disabled=false; el.textContent="再按一次"; return }
    bkCustCancels=bkCustCancels.filter(function(x){ return x.id!==id });
    bkRender(true);
  } });
  var nOn=document.getElementById("bkNotifOn");
  if(nOn)nOn.onclick=function(){ Notification.requestPermission().then(function(){ bkRender(true) }) };
  var nX=document.getElementById("bkNotifX");
  if(nX)nX.onclick=function(){ localStorage.setItem(BK_NOTIF_DISMISS_KEY,"1"); bkRender(true) };
  var dpEl=document.getElementById("bkDatePick");
  if(dpEl)dpEl.onclick=bkDatePick;
  document.getElementById("bkPrev").onclick=function(){ bkDate.setDate(bkDate.getDate()-1); bkTellMonth(bkDate.getFullYear(),bkDate.getMonth()+1); bkRender() };
  document.getElementById("bkNext").onclick=function(){ bkDate.setDate(bkDate.getDate()+1); bkTellMonth(bkDate.getFullYear(),bkDate.getMonth()+1); bkRender() };
  document.getElementById("bkToday").onclick=function(){ bkDate=new Date(); bkTellMonth(bkDate.getFullYear(),bkDate.getMonth()+1); bkRender() };
  document.getElementById("bkReload").onclick=function(){ bkMir.force=true; bkRefresh() };
  var bkMemRetry=document.getElementById("bkMemberRetry");
  if(bkMemRetry)bkMemRetry.onclick=function(){ this.disabled=true; this.textContent="連線中…"; bkMir.force=true; bkRefresh() };
  /* ＋／− 以雲端最新的老師數為準加減，不是畫面上可能已經過時的數字 */
  var bkTStep=async function(pm,delta){
    if(!(await bkSchedFreshOrStop(dsNow)))return;
    var cur=pm?bkTeachersOnPM(dsNow):bkTeachersOn(dsNow);
    var nv=Math.max(0,Math.min(6,cur+delta));
    if(pm)await bkSetTeachersPM(dsNow,nv); else await bkSetTeachers(dsNow,nv);
    bkRender();
  };
  document.getElementById("bkTMinusAM").onclick=function(){ bkTStep(false,-1) };
  document.getElementById("bkTPlusAM").onclick=function(){ bkTStep(false,1) };
  document.getElementById("bkTMinusPM").onclick=function(){ bkTStep(true,-1) };
  document.getElementById("bkTPlusPM").onclick=function(){ bkTStep(true,1) };
  /* 不能直接掛 bkManual：onclick 會把事件物件當成第一個參數傳進去，
     被當成「要修改的預約 id」，找不到就整個結束，按了沒反應。 */
  document.getElementById("bkAdd").onclick=function(){ bkManual() };
  var ah=document.getElementById("bkAddHold"); if(ah)ah.onclick=function(){ bkHoldSheet() };
  var sg=document.getElementById("bkShortageGo"); if(sg)sg.onclick=function(){ if(typeof switchTab==="function")switchTab("inventory") };
  var fb=document.getElementById("bkFindBtn"); if(fb)fb.onclick=function(){ bkFindSheet() };
  /* 找客人：打名字或電話按 Enter，直接開「查有沒有來上課」並帶入打的字 */
  var sq=document.getElementById("bkSearchQ");
  if(sq)sq.onkeydown=function(e){ if(e.key==="Enter"){ e.preventDefault(); var v=sq.value.trim(); sq.value=""; bkFindSheet(v) } };
  if(fb&&sq)fb.onclick=function(e){ e.preventDefault(); var v=sq.value.trim(); sq.value=""; bkFindSheet(v) };
  /* 包班在自己的分頁填，日期先帶這一天 */
  var bbBtn=document.getElementById("bkAddBb"); if(bbBtn)bbBtn.onclick=function(){ bbNew(dsNow.replace(/\//g,"-")) };
  root.querySelectorAll("[data-hded]").forEach(function(el){ el.onclick=function(){ bkHoldSheet(el.dataset.hded) } });
  root.querySelectorAll("[data-hdgo]").forEach(function(el){ el.onclick=function(){ bkManual(null,null,el.dataset.hdgo) } });
  bkShipBind(root); bkMemoBind(root);
  root.querySelectorAll("[data-slk]").forEach(function(el){ el.onclick=function(){
    var k=el.dataset.slk;
    bkSlotClosed[k]=bkSlotClosed[k]!==true; bkRender(true);
  } });
  root.querySelectorAll("[data-closebtn]").forEach(function(el){ el.onclick=function(e){
    e.stopPropagation(); /* 不要連帶觸發外層時段收合 */
    var slk=el.dataset.closebtn, i=slk.indexOf("|");
    bkToggleClosed(slk.slice(0,i),slk.slice(i+1));
  } });
  root.querySelectorAll("[data-capbtn]").forEach(function(el){ el.onclick=function(e){
    e.stopPropagation(); /* 不要連帶觸發外層時段收合 */
    var slk=el.dataset.capbtn, i=slk.indexOf("|");
    bkCapOpen(slk.slice(0,i),slk.slice(i+1));
  } });
  root.querySelectorAll("[data-seatcfg]").forEach(function(el){ el.onclick=function(e){
    e.stopPropagation(); /* 不要連帶觸發外層時段收合 */
    bkSeatCfgOpen(el.dataset.seatcfg);
  } });
  root.querySelectorAll("[data-cardtoggle]").forEach(function(el){ el.onclick=function(e){
    e.stopPropagation(); /* 不要連帶觸發外層時段收合 */
    bkSeatDetailOpen[el.dataset.cardtoggle]=!bkSeatDetailOpen[el.dataset.cardtoggle]; bkRender(true);
  } });
  bkSeatBind(root);
  root.querySelectorAll("[data-at]").forEach(function(el){ el.onclick=function(){
    /* 再點一次已經亮著的那顆，變回「都沒標」，方便誤按了可以直接清掉，
       不用被迫選另一個將就。 */
    var cur=bkList.filter(function(x){return x.id===el.dataset.at})[0];
    var next=(cur&&cur.attend===el.dataset.v)?null:el.dataset.v;
    bkPatch("/bookings/"+el.dataset.at+".json",{attend:next}).then(bkRefresh,function(e){ alert("報到沒有存成功："+e.message) }) } });
  root.querySelectorAll("[data-ed]").forEach(function(el){ el.onclick=function(){ bkManual(el.dataset.ed) } });
  root.querySelectorAll("[data-rp]").forEach(function(el){ el.onclick=function(){ bkManual(null,el.dataset.rp) } });
  root.querySelectorAll("[data-dp]").forEach(function(el){ el.onclick=function(){ bkDeposit(el.dataset.dp) } });
  root.querySelectorAll("[data-ck]").forEach(function(el){ el.onclick=function(){ bkCheckout(el.dataset.ck) } });
  root.querySelectorAll("[data-vd]").forEach(function(el){ el.onclick=function(){ bkVoid(el.dataset.vd) } });
  root.querySelectorAll("[data-cx]").forEach(function(el){ el.onclick=function(){ bkCancel(el.dataset.cx) } });
  root.querySelectorAll("[data-sp]").forEach(function(el){ el.onclick=function(){
    var b=bkList.filter(function(x){return x.id===el.dataset.sp})[0]; if(!b)return;
    bkSellPlanFor(bkResolvedPhone(b),b.customer&&b.customer.name);
  } });
  root.querySelectorAll(".bk-nm").forEach(function(el){ el.onclick=function(){
    var b=bkList.filter(function(x){return x.id===el.dataset.bid})[0]; if(!b)return;
    bkShowBalance(bkResolvedPhone(b),(b.customer&&b.customer.name)||"",b);
  } });
  bkRenderShortageBanner();
}
window.bkRender=bkRender;
/* bkDate 是這個 IIFE 內部的變數，外面（app.js 的月份選單）碰不到，
   要跳月只能透過這支公開出去的函式改，改完由呼叫端自己決定要不要 bkRender()。 */
/* 回傳有沒有真的換日期。已經在這個月就不動，不然用 ‹ › 跨月時會被拉回 1 號；選到本月就回今天 */
window.bkGoToMonth=function(y,m){
  if(bkDate.getFullYear()===y&&bkDate.getMonth()+1===m)return false;
  var t=new Date();
  bkDate=(t.getFullYear()===y&&t.getMonth()+1===m)?t:new Date(y,m-1,1);
  return true;
};
window.bkCalGoToMonth=function(y,m){
  if(bkCalY===y&&bkCalM===m)return false;
  bkCalY=y; bkCalM=m;
  return true;
};
function bkTellMonth(y,m){ if(window.otto2SetMonth)otto2SetMonth(y,m) }

/* 未來備料預警的精簡版，放在今日排課最上面每次開頁都看得到（不用特地跑去庫存盤點分頁）。
   實際的加總/比對邏輯在 inventory.js 的 computeUpcomingShortages，這裡只負責顯示摘要，
   不重複算一次——不然公式改了要記得兩邊一起改，之前容量公式就在三個檔案重複實作吃過虧。 */
var BK_SHORTAGE_DAYS=7;
async function bkRenderShortageBanner(){
  /* 2026-11-29：不再畫一條紅字，改成今日排課上方的第五格「備料」。這裡只負責算，算完有變才重畫 */
  var r;
  if(typeof computeUpcomingShortages!=="function")r={n:-1};
  else{
    try{ var x=await computeUpcomingShortages(BK_SHORTAGE_DAYS);
      r=x&&x.error?{err:x.error,list:[]}:{list:(x&&x.shortages)||[]};
    }catch(e){ r={err:e.message||"算不出來",list:[]} }
  }
  var key=JSON.stringify(r);
  if(key===bkShortKey)return;
  bkShort=r; bkShortKey=key;
  if(document.getElementById("bkRoot")&&document.querySelector("#bkRoot .bk-tiles"))bkRender(true);
}

/* 人數組成：2 位（大人 1・小孩 1）；沒填過就只顯示總數 */
function bkAK(b){
  var c=b.checkout||{}, p=b.party||{};
  var a=(c.adults!=null)?c.adults:(b.adults!=null?b.adults:(p.adults!=null?p.adults:null));
  var k=(c.kids  !=null)?c.kids  :(b.kids  !=null?b.kids  :(p.kids  !=null?p.kids  :null));
  return {a:a,k:k,bands:(p.kidBands||[]).join("、")};
}
function bkPplText(b){
  var x=bkAK(b);
  var n=(x.a!=null||x.k!=null)?((+x.a||0)+(+x.k||0)):(+b.people||1);
  if(x.a==null&&x.k==null)return n+" 位";
  var parts=[];
  if(+x.a)parts.push("大人 "+(+x.a));
  if(+x.k)parts.push("小孩 "+(+x.k)+(x.bands?"・"+x.bands:""));
  return n+" 位"+(parts.length?"（"+parts.join("・")+"）":"");
}

/* ══ 座位表（2026-08-14）══════════════════════════════════
   每個時段各自一張，人不會跨時段撞位子。
   規則（2026-12-08 老闆定案）：繪畫（含黑光畫）先排，坐吧台→畫架；
   接著多媒材（水晶漾花、微光聖誕樹、透明框、流動類），只坐吧台或教室，
   同一門整批坐一起；其他課程最後補吧台→畫架；臨時桌都是最後才用。
   5-7 歲小朋友上選圖，不管吧台滿不滿都優先排吧台方便照顧
   （這只是建議值，畫面上還是能整個拖去別區）。
   手動登記沒有存 kidBands，這條規則只會對客人自己填的預約生效。
   指定過的位子存在 booking.seatArea，之後都以這個為準，
   不會因為別人異動又被重新建議洗掉。 */
/* cap＝平常的位子數，opts＝某天某時段可以調成的數字 */
var SEAT_AREAS=[{k:"吧台",cap:6,opts:[6,7]},{k:"畫架",cap:5},{k:"教室",cap:5,opts:[5,6]},{k:"臨時桌",cap:1,opts:[1,2,3,4]}];
/* 臨時桌跟畫架共用空間：臨時桌開幾位 → 畫架剩幾位 */
var SEAT_EASEL={1:5,2:4,3:3,4:3};
function bkSeatAreasFrom(cfg){
  cfg=cfg||{};
  var easel=SEAT_EASEL[cfg["臨時桌"]||1];
  return SEAT_AREAS.map(function(a){ return {k:a.k,cap:a.k==="畫架"?easel:(cfg[a.k]||a.cap),opts:a.opts} });
}
function bkSeatCfg(d,sl){ var v=bkSchedVal(d); return (v&&v.seat&&v.seat[bkCapKind(sl)])||null }
function bkSeatItemsName(b){
  return (b.items||[]).map(function(i){ return i.name||"" }).join("、");
}
/* 回傳 {byId:{bookingId:area}, counts:{area:人數}}。
   g 要是同一個時段裡的預約清單，順序就是畫面上排的順序。 */
/* 一組預約可能不只一位（例如媽媽帶兩個小孩一起訂），要佔掉的是
   「這麼多張椅子」，不是「這一筆預約」，所以人數要照 people 算，
   不能每筆都當成佔 1 個名額——不然兩位的預約看起來只佔一張椅子，
   吧台明明滿了畫面卻還說有空位。 */
function bkSeatPpl(b){
  var x=bkAK(b);
  return (x.a!=null||x.k!=null)?Math.max(1,(+x.a||0)+(+x.k||0)):Math.max(1,+b.people||1);
}
/* placements: {bookingId:[{area,n}, ...]}。平常一筆預約只會有一個 {area,n}，
   n＝整組人數；只有手動拆過位（seatSplit）的預約才會有 2 筆以上，
   同一張卡片會分別出現在好幾個區塊裡，各自只顯示那個區塊分到的人數。 */
var SEAT_MULTI_RE=/水晶漾花|微光聖誕樹|透明框|流動|水晶星辰/;
/* 2026-12-09 老闆定案：每類課程各自一份優先順序（前面的先排）。
   選圖繪畫（體驗/會員/原價都一樣）不坐畫架；創作繪畫、邏輯素描優先畫架；
   地毯只能教室；多媒材人少（≤2）先臨時桌、人多進教室。 */
var SEAT_ORDER={
  sel:["吧台","臨時桌"], easel:["畫架","吧台","臨時桌"], blk:["吧台","畫架","臨時桌"],
  multi:["吧台","教室","臨時桌"], town:["吧台","臨時桌","教室"], carpet:["教室"],
  art4:["吧台","畫架","臨時桌"], other:["吧台","教室","臨時桌"]
};
function bkSeatKind(i){
  var n=String(i&&i.name||"");
  if(/地毯/.test(n))return "carpet";
  if(SEAT_MULTI_RE.test(n))return "multi";
  if(/毛孩藝術家|凡爾賽國王椅|極光繪畫|藍眼淚/.test(n))return "art4";
  if(/雪景小鎮|聖誕小鎮|半糖午後|春藝盎然|油畫浮雕花藝|壓花托盤|壓克力肌理之花/.test(n))return "town";
  if(/選圖/.test(n))return "sel";
  if(/黑光畫/.test(n))return "blk";
  if(/創作繪畫|邏輯素描/.test(n)||bkItemGrp(i)==="paint")return "easel";
  return "other";
}
/* 一筆有好幾門課時，只能坐每一門都能坐的區；交集是空的就照第一門 */
function bkSeatInfo(b){
  var items=b.items||[], kinds=items.map(bkSeatKind), k0=kinds[0]||"other";
  var allow=SEAT_ORDER[k0].filter(function(a){
    return kinds.every(function(x){ return SEAT_ORDER[x].indexOf(a)>=0 }) });
  if(!allow.length)allow=SEAT_ORDER[k0];
  var paint=kinds.some(function(x){ return x==="sel"||x==="easel"||x==="blk" });
  var m=items[kinds.indexOf("multi")];
  return {kind:paint?"paint":(m?"multi":"other"),allow:allow,course:m?String(m.name):""};
}
function bkSeatAssign(g,areas){
  var counts={}, cap={}; areas.forEach(function(a){ counts[a.k]=0; cap[a.k]=a.cap });
  var placements={};
  function put(b,area,n){ placements[b.id]=[{area:area,n:n}]; counts[area]+=n }
  function fit(list,n){ return list.filter(function(k){ return counts[k]+n<=cap[k] })[0] }
  /* 整組人要坐在一起，所以挑「這組人塞得下」的區。都塞不下就放到還有空椅子的區，
     人數超過會標紅，讓老師自己用✂️拆或搬。 */
  function one(b,allow){
    var n=bkSeatPpl(b);
    put(b,fit(allow,n)||allow.filter(function(k){ return counts[k]<cap[k] })[0]||(allow.indexOf("臨時桌")>=0?"臨時桌":allow[0]),n);
  }
  /* 先算已經手動指定過的（含拆位），佔掉名額 */
  g.forEach(function(b){
    if(b.seatSplit){
      var arr=[];
      areas.forEach(function(a){
        var n=+b.seatSplit[a.k]||0;
        if(n>0){ arr.push({area:a.k,n:n}); counts[a.k]+=n }
      });
      if(arr.length){ placements[b.id]=arr; return }
    }
    if(b.seatArea&&counts[b.seatArea]!=null)put(b,b.seatArea,bkSeatPpl(b));
  });
  /* 剩下的才自動建議 */
  var rest=g.filter(function(b){ return !placements[b.id] });
  rest.forEach(function(b){
    if((bkAK(b).bands||"").indexOf("5-7 歲")>=0&&/選圖/.test(bkSeatItemsName(b)))put(b,"吧台",bkSeatPpl(b));
  });
  rest.forEach(function(b){
    if(!placements[b.id]&&bkSeatInfo(b).kind==="paint")one(b,bkSeatInfo(b).allow);
  });
  var batch={};
  rest.forEach(function(b){
    var i=bkSeatInfo(b);
    if(!placements[b.id]&&i.kind==="multi")(batch[i.course]=batch[i.course]||[]).push(b);
  });
  function total(list){ return list.reduce(function(s,b){ return s+bkSeatPpl(b) },0) }
  Object.keys(batch).sort(function(x,y){ return total(batch[y])-total(batch[x]) }).forEach(function(c){
    var list=batch[c], allow=bkSeatInfo(list[0]).allow;
    var n=total(list);
    /* 人少（≤2）可以先坐臨時桌，人多才進教室 */
    if(n<=2)allow=["吧台","臨時桌","教室"].filter(function(k){ return allow.indexOf(k)>=0 });
    /* 同一門已經有人被搬到教室了，其他人跟過去 */
    var inRoom=g.some(function(b){ return (placements[b.id]||[]).some(function(p){ return p.area==="教室" })&&bkSeatInfo(b).course===c });
    if(inRoom)allow=["教室"].concat(allow.filter(function(k){ return k!=="教室" }));
    var whole=fit((n<=2||inRoom)?allow:allow.filter(function(k){ return k!=="臨時桌" }),n);
    list.forEach(function(b){ if(whole)put(b,whole,bkSeatPpl(b)); else one(b,allow) });
  });
  rest.forEach(function(b){ if(!placements[b.id])one(b,bkSeatInfo(b).allow) });
  return {placements:placements,counts:counts};
}
async function bkSeatSet(id,area){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  b.seatArea=area;
  delete b.seatSplit; /* 用一般搬移（不是拆位）指定整組去某一區，之前拆過的就取消 */
  try{ await bkPatch("/bookings/"+id+".json",{seatArea:area,seatSplit:null}) }
  catch(e){ alert("座位存檔失敗，重新整理後再拖一次："+e.message) }
}
/* 把同一組人拆到不同區。split：{區名:人數}，總和要等於這組總人數。
   總和不符、或只剩一區有人（等於沒拆），呼叫端要自己擋掉，這裡只負責存檔。 */
async function bkSeatSplitSave(id,split){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  var areas=Object.keys(split);
  if(areas.length<2){
    b.seatArea=areas[0]||b.seatArea; delete b.seatSplit;
    try{ await bkPatch("/bookings/"+id+".json",{seatArea:b.seatArea,seatSplit:null}) }
    catch(e){ alert("座位存檔失敗，重新整理後再試："+e.message) }
    return;
  }
  b.seatSplit=split;
  try{ await bkPatch("/bookings/"+id+".json",{seatSplit:split}) }
  catch(e){ alert("座位存檔失敗，重新整理後再試："+e.message) }
}
async function bkSeatSplitClear(id){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  delete b.seatSplit;
  try{ await bkPatch("/bookings/"+id+".json",{seatSplit:null}) }
  catch(e){ alert("座位存檔失敗，重新整理後再試："+e.message) }
}
/* from＝從哪一區的卡片點✂️。那一區是「原本的座位」：別區填幾位，它就自動少幾位。 */
function bkSeatSplitOpen(id,slk2,from){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  var total=bkSeatPpl(b);
  var cur=b.seatSplit||null;
  if(!from)from=(cur&&Object.keys(cur)[0])||b.seatArea||SEAT_AREAS[0].k;
  var rowsHtml=SEAT_AREAS.map(function(a){
    var v=cur?(+cur[a.k]||0):(a.k===from?total:0);
    return '<div class="bk-split-row"><span>'+esc(a.k)+(a.k===from?'（原本）':'')+'</span>'+
      '<input class="bk-split-n" data-area="'+esc(a.k)+'" type="number" min="0" inputmode="numeric" placeholder="0" value="'+(v||"")+'"></div>';
  }).join("");
  bkSheet('<h3 style="margin:0 0 10px">拆分座位　'+esc(b.customer&&b.customer.name||"")+'</h3>'+
    '<div class="muted" style="margin-bottom:6px;font-size:13px">這組共 '+total+' 位，填要換到別區的人數，'+esc(from)+'會自動扣掉</div>'+
    rowsHtml+
    '<div id="bkSplitSum" style="margin-top:8px;font-size:13px"></div>'+
    '<div class="bk-act">'+
      (cur?'<button class="bk-cancel" id="bkSplitClear">取消拆位</button>':'<button class="bk-cancel" id="bkSplitX">取消</button>')+
      '<button class="bk-save" id="bkSplitSave">儲存</button></div>');
  function sumNow(){
    var s=0; document.querySelectorAll(".bk-split-n").forEach(function(el){ s+=(+el.value||0) });
    var el=document.getElementById("bkSplitSum");
    el.textContent="目前總和："+s+" / "+total;
    el.style.color=(s===total)?"#3d9b6a":"#d64545";
    return s;
  }
  sumNow();
  document.querySelectorAll(".bk-split-n").forEach(function(el){
    el.oninput=function(){
      if(el.dataset.area!==from){
        var others=0, home=null;
        document.querySelectorAll(".bk-split-n").forEach(function(x){
          if(x.dataset.area===from)home=x; else others+=(+x.value||0) });
        if(home)home.value=Math.max(0,total-others)||"";
      }
      sumNow();
    };
  });
  var xBtn=document.getElementById("bkSplitX"); if(xBtn)xBtn.onclick=bkClose;
  var clearBtn=document.getElementById("bkSplitClear");
  if(clearBtn)clearBtn.onclick=async function(){ bkSeatPin(slk2,id); await bkSeatSplitClear(id); bkClose(); bkSeatRefresh(slk2) };
  document.getElementById("bkSplitSave").onclick=async function(){
    var s=sumNow();
    if(s!==total){ alert("總和要等於 "+total+" 人，目前是 "+s+"，請調整後再存。"); return }
    var split={};
    document.querySelectorAll(".bk-split-n").forEach(function(el){
      var n=+el.value||0; if(n>0)split[el.dataset.area]=n;
    });
    bkSeatPin(slk2,id);
    await bkSeatSplitSave(id,split);
    bkClose(); bkSeatRefresh(slk2);
  };
}
/* 原本做拖曳（pointer events＋setPointerCapture），實測在老闆的手機上
   按下去完全拖不動、放開也沒反應——拖曳這件事在不同手機瀏覽器上的
   相容性本來就不穩，猜了兩輪都沒猜中是哪裡不相容，與其繼續猜，
   改成「點兩下」：先點要搬的卡片，卡片會亮起來，再點要搬去的那一區，
   就搬過去存檔。全部用最普通的 click 事件，手機、電腦、什麼瀏覽器
   都是同一套行為，沒有觸控手勢辨識、沒有 pointer capture，不會有
   「這台裝置不支援」的問題。 */
var bkSeatPicked=null; // 目前選取、準備搬動的預約 id
var bkSeatFrom=null;   // 是從哪一區點的（拆開坐的組，只搬點到的那一份）
/* 座位表明細展開狀態，key 是 日期|時段。預設收合（false）：只看得到每區的
   人數（吧台 3/7 這種），不會被每張卡片的姓名、課程細節塞滿畫面。
   只是要掃一眼哪一區還有空位時很好用，需要看是誰、要不要拖位子的時候，
   點小三角形展開就好，收合期間拖位子的功能也先不能用（反正看不到卡片）。 */
var bkSeatDetailOpen={};
function bkSeatBoardHtml(dsNow,sl,g){
  if(!g.length)return "";
  var areas=bkSeatAreasFrom(bkSeatCfg(dsNow,sl));
  var r=bkSeatAssign(g,areas);
  var byArea={}; SEAT_AREAS.forEach(function(a){ byArea[a.k]=[] });
  /* 拆過位的預約會有 2 筆以上 placement，同一張卡片因此會分別出現在
     好幾個區塊裡，各自只顯示那個區塊分到的人數（不是整組人數）。 */
  g.forEach(function(b){
    (r.placements[b.id]||[]).forEach(function(p){ byArea[p.area].push({b:b,n:p.n}) });
  });
  var key=dsNow+"|"+sl;
  /* 2026-08-27：以前姓名/課程要點「展開學員預約詳細資料」才看得到，
     光看「2/7」這種數字誰知道是誰、上什麼課——改成姓名跟課程永遠
     顯示，不用點。電話、訂金狀態、核銷按鈕這些更詳細的內容才收在
     外層的「內容」三角形裡（見 bkRender 裡的 data-cardtoggle）。 */
  return '<div class="bk-seat" data-slk2="'+esc(key)+'">'+
    areas.map(function(a){
      var n=r.counts[a.k]||0, over=n>a.cap;
      return '<div class="bk-seat-col" data-area="'+esc(a.k)+'">'+
        '<div class="bk-seat-h'+(over?" over":"")+'">'+esc(a.k)+'<span>'+n+'/'+a.cap+'</span></div>'+
        '<div class="bk-seat-list" data-area="'+esc(a.k)+'">'+
        (byArea[a.k]||[]).map(function(x){
          var b=x.b, ppl=x.n;
          var totalPpl=bkSeatPpl(b);
          var isSplit=totalPpl!==ppl||b.seatSplit;
          var picked=bkSeatPicked===b.id&&(!b.seatSplit||bkSeatFrom===a.k);
          var mk=bkMarkKind(bkMarkOf(b));
          return '<div class="bk-seat-chip'+(picked?" picked":"")+(isSplit?" split":"")+(mk?" mk-"+mk.k:"")+'" data-bid="'+esc(b.id)+'">'+
            '<span class="bk-seat-split" data-bid="'+esc(b.id)+'" title="拆分座位">✂️</span>'+
            (mk?'<span role="img" aria-label="'+mk.n+'">'+mk.ic+'</span> ':'')+
            esc(b.customer&&b.customer.name||"—")+
            (b.customer&&b.customer.childName?'（'+esc(b.customer.childName)+'）':'')+
            '　<b class="bk-seat-ppl">'+ppl+(isSplit?'/'+totalPpl:'')+'位</b>'+
            (bkOddSlot(b)?'<span class="bk-seat-odd">⏰ '+esc(bkOddSlot(b))+'</span>':'')+
            '<small>'+esc(bkSeatItemsName(b))+'</small></div>';
        }).join("")+
        '</div>'+
        '</div>';
    }).join("")+
    '<div class="bk-seat-note">'+(bkSeatPicked
      ?'已選取，點要搬去的區塊完成搬移（拆開坐的只搬點到的那幾位），或點同一張卡片取消。'
      :'點一下卡片，再點要搬去的區塊，就能整組換位子；點卡片上的✂️可以把同一組人拆到不同區坐。')+'</div>'+
    '</div>';
}
/* 找出這個節點所在的座位表區塊是哪個「日期｜時段」，換位子時只重畫這一小塊，
   不用整頁重新讀資料、重新畫——之前點一下卡片畫面就整個閃一下，
   就是因為原本呼叫的 bkRender() 會先蓋成「載入中…」再重抓一次全部資料。 */
function bkSeatBoardKey(el){
  var board=el.closest(".bk-seat");
  return board?board.dataset.slk2:null;
}
function bkSeatRefresh(slk2){
  if(!slk2)return bkRender(); /* 保底：真的找不到脈絡才整頁重畫 */
  var i=slk2.indexOf("|"), dsNow=slk2.slice(0,i), sl=slk2.slice(i+1);
  var board=document.querySelector('.bk-seat[data-slk2="'+CSS.escape(slk2)+'"]');
  if(!board)return bkRender();
  var g=bkSeatGroup(sl);
  var tmp=document.createElement("div"); tmp.innerHTML=bkSeatBoardHtml(dsNow,sl,g);
  var newBoard=tmp.firstChild;
  board.replaceWith(newBoard);
  bkSeatBind(newBoard);
}
function bkSeatGroup(sl){
  return bkList.filter(function(b){
    return sl==="其他"
      ? (!bkBase(b.slot)&&SLOTS.indexOf(b.slot)<0&&b.slot!==EVE_SLOT)
      : bkHitsSlot(b,sl) });
}
/* 手動動任何一組之前，先把同時段其他「自動排」的組釘在現在畫面上的位子。
   不釘的話每次重畫都重新自動排，搬一個人、其他人跟著跳。（「重新自動排」可以解除） */
function bkSeatPin(slk2,skipId){
  if(!slk2)return;
  var i=slk2.indexOf("|"), d=slk2.slice(0,i), sl=slk2.slice(i+1);
  var g=bkSeatGroup(sl);
  var r=bkSeatAssign(g,bkSeatAreasFrom(bkSeatCfg(d,sl)));
  g.forEach(function(b){
    var p=r.placements[b.id];
    if(b.id===skipId||!p||p.length!==1||b.seatSplit||b.seatArea===p[0].area)return;
    bkSeatSet(b.id,p[0].area);
  });
}
function bkSeatMove(id,area,slk2){
  var from=bkSeatFrom;
  bkSeatPicked=null;
  var b=bkList.filter(function(x){return x.id===id})[0];
  var part=b&&b.seatSplit&&+b.seatSplit[from]||0;
  if(!(part&&area===from)){
    bkSeatPin(slk2,id);
    /* 不等網路存檔完成，本地資料已經先改好了，畫面立刻更新 */
    if(part){
      var split=Object.assign({},b.seatSplit);
      split[area]=(+split[area]||0)+part; delete split[from];
      bkSeatSplitSave(id,split);
    }else bkSeatSet(id,area);
  }
  bkSeatRefresh(slk2);
}
function bkSeatManual(d,sl){
  return bkDayRows(d).filter(function(b){ return bkHitsSlot(b,sl)&&(b.seatArea||b.seatSplit) });
}
function bkSeatCfgOpen(slk2){
  var i=slk2.indexOf("|"), d=slk2.slice(0,i), sl=slk2.slice(i+1);
  var cfg=Object.assign({},bkSeatCfg(d,sl));
  bkSheet('<h3 style="margin:0 0 6px">座位數　'+esc(d)+' '+esc(sl)+'</h3>'+
    '<div class="muted" style="margin-bottom:10px;font-size:13px">只改這一天這個時段，不影響線上可約名額。</div>'+
    '<div id="bkScBody"></div>'+
    (bkSeatManual(d,sl).length?'<button type="button" class="bk-fxbtn" id="bkScAuto" style="margin-top:12px">重新自動排（取消 '+bkSeatManual(d,sl).length+' 組手動搬移）</button>':'')+
    '<div class="bk-act"><button class="bk-cancel" id="bkScX">取消</button><button class="bk-save" id="bkScOK">儲存</button></div>');
  function draw(){
    var areas=bkSeatAreasFrom(cfg);
    document.getElementById("bkScBody").innerHTML=areas.map(function(a){
      return '<div class="bk-f"><label>'+a.k+(a.opts?'':'　'+a.cap+' 位（跟著臨時桌）')+'</label>'+
        (a.opts?'<div class="bk-ways">'+a.opts.map(function(n){
          return '<button type="button" class="bk-way'+(a.cap===n?" on":"")+'" aria-pressed="'+(a.cap===n)+'" data-a="'+a.k+'" data-n="'+n+'">'+n+' 位</button>' }).join("")+'</div>':'')+
        '</div>';
    }).join("")+'<div style="font-size:13px">合計 '+areas.reduce(function(s,a){ return s+a.cap },0)+' 位</div>';
    document.querySelectorAll("#bkScBody [data-a]").forEach(function(el){
      el.onclick=function(){ cfg[el.dataset.a]=+el.dataset.n; draw() } });
  }
  draw();
  document.getElementById("bkScX").onclick=bkClose;
  var auto=document.getElementById("bkScAuto");
  if(auto)auto.onclick=async function(){
    var list=bkSeatManual(d,sl);
    if(!confirm(d+" "+sl+" 有 "+list.length+" 組是手動排的座位，取消後改回自動排。確定嗎？"))return;
    auto.disabled=true;
    for(var n=0;n<list.length;n++){
      var b=list[n];
      try{
        var r=await bkPatch("/bookings/"+b.id+".json",{seatArea:null,seatSplit:null});
        if(!r.ok)throw new Error("HTTP "+r.status);
        delete b.seatArea; delete b.seatSplit;
      }catch(e){ alert("座位存檔失敗，重新整理後再試："+e.message); break }
    }
    bkClose(); bkRender(true);
  };
  document.getElementById("bkScOK").onclick=async function(){
    var out={};
    SEAT_AREAS.forEach(function(a){ if(a.opts&&cfg[a.k]&&cfg[a.k]!==a.cap)out[a.k]=cfg[a.k] });
    this.disabled=true;
    if(!(await bkSetSeats(d,sl,Object.keys(out).length?out:null))){ this.disabled=false; return }
    bkClose(); bkRender(true);
  };
}
function bkSeatBind(root){
  root.querySelectorAll(".bk-seat-split").forEach(function(icon){
    icon.onclick=function(e){
      e.stopPropagation();
      bkSeatSplitOpen(icon.dataset.bid,bkSeatBoardKey(icon),icon.closest(".bk-seat-col").dataset.area);
    };
  });
  root.querySelectorAll(".bk-seat-chip").forEach(function(chip){
    chip.onclick=function(e){
      e.stopPropagation();
      if(e.target.closest(".bk-seat-split"))return; /* ✂️ 自己的 onclick 已經處理過 */
      var id=chip.dataset.bid, slk2=bkSeatBoardKey(chip);
      var at=chip.closest(".bk-seat-col").dataset.area;
      if(bkSeatPicked===id&&bkSeatFrom===at){ bkSeatPicked=null; bkSeatRefresh(slk2); return } /* 再點一次＝取消 */
      if(!bkSeatPicked){ bkSeatPicked=id; bkSeatFrom=at; bkSeatRefresh(slk2); return } /* 第一次點＝選取 */
      /* 已經選好一張要搬的了，這次點到別張卡片＝搬去這張卡片所在的區 */
      var col=chip.closest(".bk-seat-col");
      if(col&&col.dataset.area)bkSeatMove(bkSeatPicked,col.dataset.area,slk2);
      else{ bkSeatPicked=null; bkSeatRefresh(slk2) }
    };
  });
  root.querySelectorAll(".bk-seat-col").forEach(function(col){
    col.onclick=function(e){
      if(!bkSeatPicked)return;
      if(e.target.closest(".bk-seat-chip"))return; /* 卡片自己的 onclick 已經處理過 */
      bkSeatMove(bkSeatPicked,col.dataset.area,bkSeatBoardKey(col));
    };
  });
}
function bkCard(b){
  var c=b.checkout, dp=bkDepState(b);
  var unpaid=dp.s==="wait"&&!c;
  var depPaid=dp.s==="paid"&&!c;
  var items=(b.items||[]).map(function(i){
    var ad=(i.addons||[]).map(function(a){return a.name+(+a.qty>1?"×"+a.qty:"")}).join("、");
    return esc(i.name)+(i.spec?"("+esc(i.spec)+")":"")+" ×"+(i.qty||1)+(ad?"　加購："+(/急件|當天帶/.test(ad)?'<b style="color:var(--red)">⚡'+esc(ad)+"</b>":esc(ad)):"") }).join("、");
  if(b.itemsText!=null)items=esc(b.itemsText);   /* 國圖的課程是一行文字，照原文顯示 */
  /* 待收就把方式一起寫出來，行政才知道要去 LINE Pay 還是銀行對帳，不用點進去看 */
  var depTag="";
  if(dp.s==="wait")
    depTag='<span class="bk-tag w">待收 $'+dp.amt.toLocaleString()+(dp.way?'・'+esc(bkWayName(dp.way)):'')+'</span>';
  else if(dp.s==="paid")
    depTag='<span class="bk-tag d">訂金 $'+dp.amt.toLocaleString()+'・'+esc(bkDepWayName(dp.way,dp.lp))+
      (dp.lp==='sys'&&bkLpNo(b.deposit)?'・'+bkLpNo(b.deposit):'')+(dp.last5?'・末'+esc(dp.last5):'')+
      (dp.date?'　'+esc(dp.date.slice(5)):'')+'</span>';
  else if(dp.s==="points")
    depTag='<span class="bk-tag s">'+(b.gt&&/堂/.test(b.deposit.name)?"堂數扣抵":"訂金・儲值金預扣")+'</span>';
  else if(dp.s==="plan")
    depTag='<span class="bk-tag d">訂金 $'+dp.amt.toLocaleString()+' 已抵方案'+(dp.plan?'・'+esc(dp.plan):'')+'</span>';
  var doneHtml="";
  if(b.gt)doneHtml=b.doneHtml||"";
  else if(c){
    var lines='<div class="bk-dline"><span>課程'+(+c.courseAmt2?"・"+esc(bkWayName(c.coursePay)):"")+
      '</span><b>$'+(+c.courseAmt||0).toLocaleString()+'</b></div>';
    if(+c.courseAmt2)
      lines+='<div class="bk-dline"><span>課程・'+esc(bkWayName(c.coursePay2))+'</span><b>$'+
        (+c.courseAmt2).toLocaleString()+'</b></div>';
    (c.addons||[]).forEach(function(a){
      lines+='<div class="bk-dline"><span>加購・'+esc(bkAddonLabel(a))+'</span><b>$'+
        (+a.amt||0).toLocaleString()+'</b></div>';
    });
    if(+c.depositAmt)
      lines+='<div class="bk-dline"><span>已收訂金・'+esc(bkDepWayName(c.depositWay,dp.lp))+'</span><b>−$'+
        (+c.depositAmt).toLocaleString()+'</b></div>';
    if(+c.useGift)
      lines+='<div class="bk-dline"><span>🎁 贈送金折抵</span><b>−$'+(+c.useGift).toLocaleString()+'</b></div>';
    lines+='<div class="bk-dline tot"><span>'+(+c.depositAmt?"當日應收":"合計")+'</span><b>$'+
      ((+c.depositAmt)?(+c.due||0):(+c.total||0)).toLocaleString()+'</b></div>';
    doneHtml='<div class="bk-done"><div class="bk-dhead">已核銷'+
      (c.teacher?'<span>'+esc(c.teacher)+'</span>':'')+
      /* teacher 是誰教的，這裡另外標「誰按核銷收款」，兩個角色常常不是同一人 */
      (c.by?'<span class="bk-cap">'+esc(c.by)+' 收款</span>':'')+'</div>'+lines+
      '<div class="bk-dpay">'+esc(c.summary||"")+
      (c.bonus?'　·　紅利 +'+c.bonus:'')+'</div></div>';
  }
  return '<div class="bk-card'+(c?" ok":(unpaid?" wait":(depPaid?" dep":"")))+'">'+
    '<div class="bk-who"><b class="bk-nm" data-bid="'+b.id+'" title="點一下看目前餘額">'+
      esc(b.customer&&b.customer.name||"—")+'</b>'+
      (b.customer&&b.customer.childName?'<span class="bk-childname">・小朋友 '+esc(b.customer.childName)+'</span>':'')+
      ' '+bkPplText(b)+
      /* 卡片上不再標 NEW（2026-09-23 老闆要求），分頁旁的紅點提醒照舊 */
      (!bkIndexReady?'':bkIsMember(b)?'<span class="bk-tag m">會員</span>':'<span class="bk-tag nc">新客</span>')+
      (bkIndexReady?bkHomeTag(bkResolvedPhone(b),b.gt?"guotu":"flagship"):"")+
      /* 從哪裡來的（2026-12-20）：廣告簡易版帶的代號 adLink，或預約頁記下的 App（via）。看廣告實際帶來幾筆預約用 */
      (function(){
        var t=b.adLink?"📣 廣告 "+b.adLink:b.via==="fb"?"📣 臉書進來":b.via==="ig"?"📣 IG 進來":"";
        return t?'<span class="bk-tag" style="background:#FFF3E0;color:#E65100;border:1.5px solid #FB8C00" title="客人是從這裡打開預約頁的">'+esc(t)+'</span>':"";
      })()+
      /* 🎁 贈送金（2026-11-13）：還有沒用完、沒過期的就掛金色標籤，核銷時記得問要不要用 */
      (function(){
        var x=bkIndexReady&&bkMemBal[bkResolvedPhone(b)];
        return x&&x.gift?'<span class="bk-tag" style="background:#FFE9A8;color:#7A4B00;border:1.5px solid #D9A520;font-weight:700">🎁 贈送金 '+esc(x.gift)+'</span>':"";
      })()+
      /* 暫停中／會員期限已過（2026-11-12）：只提醒，不擋核銷 */
      (function(){
        var x=bkIndexReady&&bkMemBal[bkResolvedPhone(b)]; if(!x)return "";
        return (x.pz?'<span class="bk-tag" style="background:#E4E9F2;color:#3D5A80;font-weight:600" title="會員暫停到 '+esc(x.pz)+'">⏸ 暫停中</span>':'')+
          (x.ex&&bkIsMember(b)?'<span class="bk-tag" style="background:#C9453B;color:#fff;font-weight:700" title="會員期限 '+esc(x.ex)+' 已過">已過期 '+esc(x.ex.slice(5).replace("-","/"))+'</span>':'');
      })()+
      /* 二次體驗（2026-09-23 老闆定的規則）：沒有方案（點、券、堂都沒有）但之前來過的，
         一律標出上次來的日期跟上了什麼。灰色＝上次上繪畫課，黃色＝上次上多媒材。
         有方案的會員不用看這個，不顯示。這次又約體驗價的，後面加註「收原價」。 */
      (function(){
        if(!bkIndexReady||bkIsMember(b))return "";
        var pv=bkPastVisits(b); if(!pv.length)return "";
        var tip=pv.map(function(v){ return v.date+" "+(v.gt?"【國圖】":"")+bkVisitWho(v,b)+bkVisitItems(v) }).join("\n");
        var lv=pv[0], paint=bkIsPainting(lv);
        return '<span class="bk-tag '+(paint?"vp":"vm")+'" title="'+esc(tip)+'">二次體驗・上次 '+(lv.gt?'國圖 ':'')+
          esc(String(lv.date).slice(5))+' '+(paint?"繪畫":"多媒材")+'・'+esc(bkVisitWho(lv,b)+bkVisitItems(lv))+
          (pv.length>1?'（來過 '+pv.length+' 次）':'')+
          ((function(){
            /* 2026-10-25：只有之前上過「同一類」（繪畫／多媒材）才收原價
               2026-12-01：客人自己在 LINE 約、拿到「新客優惠價」的（items[].tier==="first"，例如水晶漾花的第一次上課價）也要算。
               以前只認名稱有「體驗」兩個字，新的課程管理價格不叫體驗價，現場登記過的客人再用 LINE 約就漏掉。 */
            var tr=(b.items||[]).filter(function(i){ return i.tier==="first"||/體驗/.test(String(i.name||"")+String(i.spec||"")) });
            if(!tr.length)return false;
            var gs=tr.map(bkItemGrp);
            return pv.some(function(v){ return (v.items||[]).some(function(i){ return gs.indexOf(bkItemGrp(i))>=0 }) });
          })()?'<b class="bk-rt">收原價</b>':'')+'</span>';
      })()+
      depTag+
      (b.fixed?'<span class="bk-tag fx" title="'+esc((b.fixed.dates||[]).join("、"))+'">固定 '+
        (+b.fixed.i||1)+'/'+(+b.fixed.n||1)+'・預扣 '+(+b.fixed.pts||FIXED_PTS)+' 點</span>':'')+
      (bkOddSlot(b)
        ?(SLOT_BASE[bkOddSlot(b)]
          ?'<span class="bk-tag t">'+esc(b.slot)+'</span>'
          :'<span class="bk-tag sp">⏰ 特殊時間 '+esc(b.slot)+'</span>'):'')+
      (b.gtTags||"")+
      (b.source==="manual"?'<span class="bk-tag s">現場登記</span>':'')+
      (b.source==="ai-chat"?'<span class="bk-tag ai">AI待確認</span>':'')+
      bkMarkTag(b)+bkMemoChips(b)+'</div>'+
    '<div class="bk-sub">'+esc(b.customer&&b.customer.phone||"")+(items?"　"+items:"")+
      (b.createdBy?'　<span class="bk-cap">'+esc(b.createdBy)+' 登記</span>':'')+'</div>'+
    (b.customer&&b.customer.note?'<div class="bk-note">備註：'+esc(b.customer.note)+'</div>':'')+
    (b.refImages&&b.refImages.length?'<div class="bk-note" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">想畫的圖'+
      b.refImages.map(function(u){ return '<img src="'+esc(bkMemoThumb(u))+'" data-mmv="'+esc(u)+'" alt="想畫的圖" loading="lazy" style="width:56px;height:56px;object-fit:cover;border-radius:8px;cursor:pointer">' }).join("")+
      '</div>':'')+
    (b.fixed&&b.attend==="no"&&!c?'<div class="bk-warn">固定時段沒事先取消、未到：請按「核銷」扣 '+
      (+b.fixed.pts||FIXED_PTS)+' 點</div>':'')+
    bkMemoHtml(b)+
    doneHtml+
    '<div class="bk-btns">'+
      '<button class="bk-b'+(b.attend==="in"?" on":"")+'" data-at="'+b.id+'" data-v="in">已報到</button>'+
      '<button class="bk-b'+(b.attend==="no"?" no":"")+'" data-at="'+b.id+'" data-v="no">未到</button>'+
      /* 手動登記打錯很常見，客人自己訂的也可能訂錯要幫忙改。
         核銷後就不給改了，那時金額已經寫進帳。 */
      (!c
        ?'<button class="bk-b ed" data-ed="'+b.id+'">修改</button>':"")+
      /* 訂金只在還沒核銷前能改。核銷後那筆金額已經寫進扣課明細，
         這裡再動就會跟每日填寫對不起來。
         現場登記預設是「不用收」（none），但口頭約、電話約的客人
         行政也常常會請對方先付訂金，所以 none 也要能補登，
         不然只能寫在備註欄，錢收了卻沒進帳、核銷時也不會自動扣抵。 */
      ((!c&&(dp.s==="wait"||dp.s==="paid"||dp.s==="none")&&bkCan("checkout"))
        ?'<button class="bk-b dp'+(dp.s==="paid"?" done":"")+'" data-dp="'+b.id+'">'+
          (dp.s==="paid"?"訂金 ✓":"收訂金")+'</button>':"")+
      /* 核銷會扣點數、作廢會退帳，沒有權限的人不顯示這兩顆 */
      (bkCan("checkout")?'<button class="bk-b ck" data-ck="'+b.id+'">'+(c?"修正核銷":"核銷")+'</button>':"")+
      /* 核銷前後都可能想順手賣方案（核銷前先加點折抵、核銷後續約），不綁核銷狀態 */
      (bkCan("sellPlan")?'<button class="bk-b sp" data-sp="'+b.id+'">賣方案</button>':"")+
      (c&&bkCan("void")?'<button class="bk-b vd" data-vd="'+b.id+'">作廢</button>':"")+
      /* 上完這次課、當場約下次：帶著這筆的會員/課程/人數/時段直接開一張
         新的登記表單，日期先幫忙抓下週同一天，行政確認沒問題再送出，
         不用整組資料重打一次。 */
      '<button class="bk-b" data-rp="'+b.id+'">約下次</button>'+
      /* 作品要寄的：按這顆直接帶姓名電話開寄送登記；已經登記過就打開那一筆 */
      (function(){ var sh=bkShipOfBooking(b.id);
        return '<button class="bk-b shp'+(sh?" on":"")+'" data-sh="'+b.id+'">'+
          (!sh?"寄送":(sh.status==="pending"?"📦 待寄":(sh.status==="done"?"寄送 ✓":"🚚 已寄")))+'</button>' })()+
      /* 畫到一半的作品、下次想畫什麼：拍照或截圖留給下次的老師看 */
      '<button class="bk-b mm" data-mm="'+b.id+'">📸 作品紀錄</button>'+
      '<button class="bk-b cx" data-cx="'+b.id+'">取消</button>'+
    '</div></div>';
}

/* ── 寫入小工具 ── */
function bkPatch(path,data){
  var bp=/^\/bookings\//.test(path);
  if(bp){ bkMir.writing++; bkMir.fly[bkMirKey(path)]=0 }
  return staffDb(bkf(path),{method:"PATCH",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})
    .then(function(r){ if(bp)bkMirExpect(path,r.ok); return r },
          function(e){ if(bp)bkMirExpect(path,false); throw e }) }
/* 自己編鍵名用 PUT：網路斷在一半重送，還是同一筆，不會扣兩次點 */
function bkLedger(phone,e){ return staffDb(bkf("/members/"+phone+"/ledger/bk_"+Date.now().toString(36)+Math.random().toString(36).slice(2,8)+".json"),{method:"PUT",
  headers:{"Content-Type":"application/json"},body:JSON.stringify(e)}) }
async function bkCache(phone,type,delta){
  /* 直接讀餘額那一格，讀不到會丟錯；以前讀不到就安靜跳過，明細有扣、餘額沒動 */
  var c=Object.assign({points:0,sessions:0,bonus:0},await (await staffDb(bkf("/members/"+phone+"/cache.json"))).json()||{});
  c[type]=(+c[type]||0)+delta;
  await bkPatch("/members/"+phone+"/cache.json",c);
}
/* bkRender 自己就會重抓預約；以前這裡先 bkLoad() 再 bkRender()，同一包預約抓兩次。
   只有剛好另一次 bkRender 正在載入（bkBusy，它不會再抓）時才需要自己補抓。 */
async function bkRefresh(){ bkMembers=null; bkSchedAt=0; if(bkBusy)await bkLoad(); return bkRender() }

/* ══ 班表設定（獨立分頁・月曆）════════════════════════
   一格 = 一天。中間大字是可開課老師數，下面是該時段名額。
   沒手動指定的日子照 BK_BASE_WEEK 走，格子會淡一點。
   ════════════════════════════════════════════════════ */
var bkCalY=null, bkCalM=null;
function bk2(n){ return String(n).length<2?"0"+n:String(n) }

async function bkSchedRender(){
  var root=document.getElementById("schedRoot"); if(!root)return;
  if(bkCalY==null){ var t=new Date(); bkCalY=t.getFullYear(); bkCalM=t.getMonth()+1 }
  if(!bkSched){ root.innerHTML='<div class="bk-empty">載入班表中…</div>'; await bkLoadSched() }
  else if(Date.now()-bkSchedAt>30000) await bkLoadSched(true);

  var first=new Date(bkCalY,bkCalM-1,1), days=new Date(bkCalY,bkCalM,0).getDate();
  var lead=(first.getDay()+6)%7;                  /* 月曆從週一起算 */
  var todayK=ds(new Date());
  var h='<div class="bk-cbar">'+
    '<button class="bk-nav" id="bkCPrev">‹</button>'+
    '<div class="bk-ctitle">'+bkCalY+' 年 '+bkCalM+' 月</div>'+
    '<button class="bk-nav" id="bkCNext">›</button>'+
    '<button class="bk-nav bk-tdy" id="bkCNow">本月</button></div>'+
    '<button type="button" class="bk-mbtn" id="bkCMonth">🗓️ 整個月一起排</button>';
  h+='<div class="bk-cgrid">';
  ["一","二","三","四","五","六","日"].forEach(function(w){
    h+='<div class="bk-cwd">'+w+'</div>' });
  var i, seats=0, openDays=0, eveDays=0;
  for(i=0;i<lead;i++)h+='<div class="bk-mday void"></div>';
  for(i=1;i<=days;i++){
    var k=bkCalY+"/"+bk2(bkCalM)+"/"+bk2(i);
    var t2=bkTeachersOn(k), tPM2=bkTeachersOnPM(k), cap=bkCapOf(k), capPM=bkCapOfPM(k);
    var ev=bkEveOn(k), evCap=bkEveCap(k);
    var set=bkSched&&bkSched[k]!=null;
    var same=t2===tPM2;
    /* 上午一個時段、下午兩個時段，容量不一樣了不能再用 cap*3 概算 */
    if(t2>0||tPM2>0){ seats+=cap*1+capPM*2; openDays++ }
    if(ev>0){ seats+=evCap; eveDays++ }
    h+='<button class="bk-mday'+(t2===0&&tPM2===0&&ev===0?" off":"")+(set?" set":"")+
       (k===todayK?" now":"")+'" data-d="'+k+'">'+
       '<span class="d">'+i+'</span>'+
       '<span class="n">'+(t2===0&&tPM2===0?"休":(same?String(t2):t2+"/"+tPM2))+'</span>'+
       '<span class="c">'+(t2===0&&tPM2===0?"不開課":(same?cap+" 位":cap+"・"+capPM+" 位"))+'</span>'+
       (ev>0?'<span class="bk-eve">夜 '+evCap+'</span>':'')+'</button>';
  }
  h+='</div>';
  h+='<div class="bk-cfoot">本月開課 '+openDays+' 天・可容納 '+seats.toLocaleString()+' 人次'+
     '（白天每天 '+SLOTS.length+' 個時段'+(eveDays?'，另有 '+eveDays+' 天加開晚上':'')+'）<br>'+
     '中間數字「上午/下午」不一樣才會分開顯示，一樣就只顯示一個。<br>'+
     '金色粗框代表你手動指定過，細框是照星期幾的預設值。點任一天可以改。<br>'+
     '格子右下角有「夜」的，代表那天有加開 '+EVE_SLOT+'。</div>';
  root.innerHTML=h;

  document.getElementById("bkCPrev").onclick=function(){
    bkCalM--; if(bkCalM<1){ bkCalM=12; bkCalY-- } bkTellMonth(bkCalY,bkCalM); bkSchedRender() };
  document.getElementById("bkCNext").onclick=function(){
    bkCalM++; if(bkCalM>12){ bkCalM=1; bkCalY++ } bkTellMonth(bkCalY,bkCalM); bkSchedRender() };
  document.getElementById("bkCNow").onclick=function(){
    var t=new Date(); bkCalY=t.getFullYear(); bkCalM=t.getMonth()+1; bkTellMonth(bkCalY,bkCalM); bkSchedRender() };
  document.getElementById("bkCMonth").onclick=function(){ bkSchedMonth(bkCalY,bkCalM) };
  root.querySelectorAll("[data-d]").forEach(function(el){
    el.onclick=function(){ bkSchedPick(el.dataset.d) } });
}

/* ══ 整個月一起排（2026-12-23）══
   先一次把整個月排好，之後點單日微調。只改有選的日子、有選數字的時段，
   協助人員、手動上限、關閉預約、座位數都照舊保留。
   過去的日子不能選；目前是「休」的日子預設不勾，免得把公休、請假一起打開。 */
function bkSchedMonth(y,m,keep){
  var days=new Date(y,m,0).getDate(), lead=(new Date(y,m-1,1).getDay()+6)%7, today=ds(new Date());
  var all=[], picked={}, val=keep||{am:null,pm:null,ev:null}, i, n;
  for(i=1;i<=days;i++){ var k0=y+"/"+bk2(m)+"/"+bk2(i); if(k0>=today)all.push(k0) }
  if(!all.length){ alert(y+" 年 "+m+" 月已經過完了，請先按 › 換到要排的月份。"); return }
  function isOff(k){ return !bkTeachersOn(k)&&!bkTeachersOnPM(k)&&!bkEveOn(k) }
  all.forEach(function(k){ picked[k]=!isOff(k) });

  var tn=new Date(), isNow=y===tn.getFullYear()&&m===tn.getMonth()+1;
  var h='<h3>整個月一起排</h3><div class="bk-mnav">'+
    '<button type="button" id="bkMPrev"'+(isNow?" disabled":"")+'>‹ 上個月</button>'+
    '<b>'+y+' 年 '+m+' 月</b><button type="button" id="bkMNext">下個月 ›</button></div>'+
    '<div class="bk-mh">① 要改哪幾天</div>'+
    '<div class="bk-mnote">點日期可以勾或取消，點上面的「一、二、三」整排一起。目前是「休」的日子先不勾。</div>'+
    '<div class="bk-mgrid">';
  ["一","二","三","四","五","六","日"].forEach(function(w,wi){
    h+='<button type="button" class="bk-mw" data-mw="'+((wi+1)%7)+'">'+w+'</button>' });
  for(i=0;i<lead;i++)h+='<span></span>';
  for(i=1;i<=days;i++){
    var k=y+"/"+bk2(m)+"/"+bk2(i), a=bkTeachersOn(k), b=bkTeachersOnPM(k), e=bkEveOn(k);
    h+='<button type="button" class="bk-md" data-md="'+k+'"'+(k<today?" disabled":"")+'>'+i+
      '<small>'+(isOff(k)?"休":(a===b?a:a+"/"+b)+(e?"夜":""))+'</small></button>';
  }
  h+='</div><div class="bk-mquick"><button type="button" data-mq="open">有開課的</button>'+
    '<button type="button" data-mq="all">全部</button><button type="button" data-mq="none">全部取消</button></div>'+
    '<div class="bk-mh">② 排幾位老師</div>';
  [["am","上午 10:00-12:00",6,"休"],["pm","下午 13:30-15:30、16:00-18:00",6,"休"],["ev","晚上 "+EVE_SLOT,4,"不開"]].forEach(function(x){
    h+='<div class="bk-mlab">'+x[1]+'</div><div class="bk-mopts"><button type="button" class="on" data-mk="'+x[0]+'" data-mv="">不改</button>';
    for(n=0;n<=x[2];n++)h+='<button type="button" data-mk="'+x[0]+'" data-mv="'+n+'">'+(n===0?x[3]:n)+'</button>';
    h+='</div>';
  });
  h+='<div class="bk-act"><button type="button" class="bk-cancel" onclick="bkClose()">取消</button>'+
    '<button type="button" class="bk-mgo" id="bkMGo"></button></div>'+
    '<div class="bk-mnote" style="margin-top:12px">套用後客人端名額馬上更新。之後哪天不一樣，回月曆點那天單獨改就好。'+
    '協助人員、手動上限、已關閉的時段都不會動到。</div>';
  bkSheet(h);
  var box=document.getElementById("bkSheet"), go=document.getElementById("bkMGo"), busy=false;
  box.scrollTop=0;
  function q(sel,fn){ box.querySelectorAll(sel).forEach(fn) }
  function chosen(){ return all.filter(function(k){ return picked[k] }) }
  function paint(){
    q("[data-md]",function(el){ el.classList.toggle("on",!!picked[el.dataset.md]); el.setAttribute("aria-pressed",!!picked[el.dataset.md]) });
    q("[data-mk]",function(el){ var on=String(val[el.dataset.mk]==null?"":val[el.dataset.mk])===el.dataset.mv;
      el.classList.toggle("on",on); el.setAttribute("aria-pressed",on) });
    var c=chosen().length, any=val.am!=null||val.pm!=null||val.ev!=null;
    go.disabled=busy||!c||!any;
    go.textContent=busy?"儲存中…":!c?"還沒選日期":!any?"還沒選幾位老師":"套用到 "+c+" 天";
  }
  q("[data-md]",function(el){ el.onclick=function(){ picked[el.dataset.md]=!picked[el.dataset.md]; paint() } });
  q("[data-mw]",function(el){ el.onclick=function(){
    var ks=all.filter(function(k){ var p=k.split("/"); return new Date(+p[0],p[1]-1,+p[2]).getDay()===+el.dataset.mw });
    var on=!ks.every(function(k){ return picked[k] });
    ks.forEach(function(k){ picked[k]=on }); paint() } });
  q("[data-mq]",function(el){ el.onclick=function(){
    var t=el.dataset.mq; all.forEach(function(k){ picked[k]=t==="all"||(t==="open"&&!isOff(k)) }); paint() } });
  q("[data-mk]",function(el){ el.onclick=function(){ val[el.dataset.mk]=el.dataset.mv===""?null:+el.dataset.mv; paint() } });
  /* 換月：後面的月曆一起換，選好的老師數留著，日子照新的月份重新勾 */
  function move(n){
    if(busy)return;
    var d=new Date(y,m-1+n,1); bkCalY=d.getFullYear(); bkCalM=d.getMonth()+1;
    bkTellMonth(bkCalY,bkCalM); bkSchedRender(); bkSchedMonth(bkCalY,bkCalM,val);
  }
  document.getElementById("bkMPrev").onclick=function(){ move(-1) };
  document.getElementById("bkMNext").onclick=function(){ move(1) };
  go.onclick=async function(){
    if(busy)return;
    busy=true; paint();
    var ks=chosen(), v={am:val.am,pm:val.pm,ev:val.ev}, ok=false;
    try{ ok=await bkSchedMonthSave(ks,v) }finally{ busy=false; if(go.isConnected)paint() }
    if(!ok)return;
    if(go.isConnected)bkClose();
    bkSchedRender();
    if(ks.indexOf(ds(bkDate))>=0&&document.getElementById("bkRoot"))bkRender();
  };
  paint();
}
/* 照雲端最新的班表算出每一天要存的值，回傳 {日期:值} */
async function bkSchedMonthBuild(ks,v){
  var r=await fetch(bkf("/schedule.json"));
  if(!r.ok)throw new Error("HTTP "+r.status);
  var j=await r.json()||{}, out={};
  ks.forEach(function(k){
    var nv=bkSchedNorm(j[k.replace(/\//g,"-")]);
    if(nv!=null)bkSched[k]=nv;
    else if(bkSchedSheet[k]!=null)bkSched[k]=bkSchedSheet[k];
    else delete bkSched[k];
    var c=bkSchedVal(k)||{};
    out[k]=bkSchedPack(v.am==null?bkTeachersOn(k):v.am, v.pm==null?bkTeachersOnPM(k):v.pm, v.ev==null?bkEveOn(k):v.ev,
      c.capAM,c.capPM,c.capEve,c.capPM2,c.capPrev,c);
  });
  return out;
}
async function bkSchedMonthSave(ks,v){
  var plan;
  try{ plan=await bkSchedMonthBuild(ks,v) }
  catch(e){ alert("讀取最新班表失敗，這次沒有儲存，請檢查網路後再按一次。"); return false }
  /* 名額變少、已約的人超過新名額的時段，先列出來 */
  var over=[], read=true;
  try{ await bkLoad(true) }catch(e){ read=false }
  if(read)ks.forEach(function(k){
    var had=k in bkSched, old=bkSched[k];
    SLOTS.concat([EVE_SLOT]).forEach(function(sl){
      var before=bkCapOfSlot(k,sl);
      bkSched[k]=plan[k]; var s=bkSlotInfo(k,sl);
      if(had)bkSched[k]=old; else delete bkSched[k];
      if(s.cap<before&&s.used>s.cap)over.push(k.slice(5)+" "+sl+"　已約 "+s.used+" 位，改完只收 "+s.cap+" 位");
    });
  });
  var t=function(n,z){ return n===0?z:n+" 位老師" }, msg="要套用到 "+ks.length+" 天嗎？\n";
  if(v.am!=null)msg+="\n上午："+t(v.am,"休");
  if(v.pm!=null)msg+="\n下午："+t(v.pm,"休");
  if(v.ev!=null)msg+="\n晚上："+t(v.ev,"不開");
  msg+="\n\n這幾天原本排的老師數會被換掉。";
  if(!read)msg+="\n\n⚠️ 預約資料沒讀到，沒辦法幫你檢查有沒有時段會超載。";
  if(over.length)msg+="\n\n⚠️ 這些時段會超載（已約的人不會被取消）：\n"+over.slice(0,8).join("\n")+
    (over.length>8?"\n…還有 "+(over.length-8)+" 個時段":"");
  if(!confirm(msg))return false;
  /* 看確認視窗的時候別人可能又改了，寫之前再抓一次；整包一次送出，不會只存到一半 */
  try{
    plan=await bkSchedMonthBuild(ks,v);
    var body={}; ks.forEach(function(k){ body[k.replace(/\//g,"-")]=plan[k] });
    var r=await staffDb(bkf("/schedule.json"),{method:"PATCH",
      headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!r.ok)throw new Error("HTTP "+r.status);
  }catch(e){ alert("班表儲存失敗，請檢查網路後再按一次。"); return false }
  ks.forEach(function(k){ bkSched[k]=plan[k] });
  return true;
}

/* 點某一天，跳出 休／1～6 讓你選。上午下午分開設定（2026-08-17），
   老師常常早上有排、下午沒排，原本白天共用一個數字反映不出來。 */
function bkSchedPick(k){
  var p=k.split("/").map(Number);
  var cur=bkTeachersOn(k), curPM=bkTeachersOnPM(k), base=bkBaseOn(k), isSet=!!(bkSched&&bkSched[k]!=null);
  var helpRow=function(key){
    var now=bkHelpOn(k,key), s='<div class="bk-hint" style="padding:10px 0 6px">協助人員（每位多收 1 位，最多收到 '+SEAT_CAP+' 位）</div><div class="bk-nopts">';
    for(var i=0;i<=2;i++)s+='<button type="button" class="bk-nopt'+(i===now?" on":"")+'" data-hk="'+key+'" data-hn="'+i+'" aria-pressed="'+(i===now)+'">'+i+'<small>位</small></button>';
    return s+'</div>';
  };
  var h='<h3 style="margin:0 0 4px">'+k+'（'+WD[new Date(p[0],p[1]-1,p[2]).getDay()]+'）</h3>';
  h+='<div class="bk-hint" style="padding:0 2px 14px">上午下午分開設定'+(isSet?"（已手動指定）":"（目前照星期預設）")+'。</div>';

  h+='<div style="font-size:14px;font-weight:600;margin-bottom:2px">上午時段 10:00-12:00</div>';
  h+='<div class="bk-hint" style="padding:0 0 10px">目前 '+cur+' 位老師・可收 '+bkCapOf(k)+' 位</div>';
  h+='<div class="bk-nopts">';
  for(var n=0;n<=6;n++){
    var cap=bkTeacherCap(n,bkHelpOn(k,"h"));
    h+='<button class="bk-nopt'+(n===cur?" on":"")+'" data-n="'+n+'">'+
       (n===0?"休":n)+'<small>'+(n===0?"不開課":cap+" 位")+'</small></button>';
  }
  h+='</div>'+helpRow("h");

  h+='<div style="margin-top:18px;padding-top:14px;border-top:1px solid #E8E3DA">'+
     '<div style="font-size:14px;font-weight:600;margin-bottom:2px">下午時段 13:30-15:30、16:00-18:00</div>'+
     '<div class="bk-hint" style="padding:0 0 10px">目前 '+curPM+' 位老師・可收 '+bkCapOfPM(k)+' 位</div>';
  h+='<div class="bk-nopts">';
  for(var n2=0;n2<=6;n2++){
    var cap2=bkTeacherCap(n2,bkHelpOn(k,"hPM"));
    h+='<button class="bk-nopt'+(n2===curPM?" on":"")+'" data-npm="'+n2+'">'+
       (n2===0?"休":n2)+'<small>'+(n2===0?"不開課":cap2+" 位")+'</small></button>';
  }
  h+='</div>'+helpRow("hPM")+'</div>';

  /* 晚上時段：獨立的老師數，0 就是不開。
     跟白天分開是因為白天排 3 位不代表晚上也有 3 位。 */
  var evCur=bkEveOn(k);
  h+='<div style="margin-top:18px;padding-top:14px;border-top:1px solid #E8E3DA">'+
     '<div style="font-size:14px;font-weight:600;margin-bottom:2px">晚上時段 '+EVE_SLOT+'</div>'+
     '<div class="bk-hint" style="padding:0 0 10px">'+
     (evCur?'目前開放・'+evCur+' 位老師・可收 '+bkEveCap(k)+' 位'
           :'目前不開放，客人端不會看到這個時段')+'</div>';
  h+='<div class="bk-nopts">';
  for(var e2=0;e2<=4;e2++){
    var ecap=bkTeacherCap(e2,bkHelpOn(k,"hEv"));
    h+='<button class="bk-nopt'+(e2===evCur?" on":"")+'" data-ev="'+e2+'">'+
       (e2===0?"不開":e2)+'<small>'+(e2===0?"—":ecap+" 位")+'</small></button>';
  }
  h+='</div>'+(evCur?helpRow("hEv"):"")+'</div>';
  if(isSet)h+='<button class="bk-cancel" style="width:100%;margin-top:12px" id="bkNReset">'+
    '恢復全部預設（'+base+' 位）</button>';
  h+='<div class="bk-act"><button class="bk-cancel" onclick="bkClose()">關閉</button></div>';
  h+='<div class="bk-hint" style="padding:12px 2px 0">改完立即生效，客人端該日名額同步更新。'+
     '已經約進來的預約不會被取消，若因此超載，今日排課頁會顯示紅色警示。</div>';
  bkSheet(h);
  document.querySelectorAll(".bk-nopt[data-hk]").forEach(function(el){
    el.onclick=async function(){
      await bkSetHelpers(k,el.dataset.hk,+el.dataset.hn); bkClose(); bkSchedRender();
      if(ds(bkDate)===k&&document.getElementById("bkRoot"))bkRender();
    } });
  document.querySelectorAll(".bk-nopt[data-n]").forEach(function(el){
    el.onclick=async function(){
      await bkSetTeachers(k,+el.dataset.n); bkClose(); bkSchedRender();
      if(ds(bkDate)===k&&document.getElementById("bkRoot"))bkRender();
    } });
  document.querySelectorAll(".bk-nopt[data-npm]").forEach(function(el){
    el.onclick=async function(){
      await bkSetTeachersPM(k,+el.dataset.npm); bkClose(); bkSchedRender();
      if(ds(bkDate)===k&&document.getElementById("bkRoot"))bkRender();
    } });
  document.querySelectorAll(".bk-nopt[data-ev]").forEach(function(el){
    el.onclick=async function(){
      var ev=+el.dataset.ev;
      /* 關掉晚上之前先確認有沒有人已經約了，不然客人會撲空 */
      if(ev===0){
        var booked=bkList.filter(function(b){
          return b.date===k&&b.status!=="cancelled"&&b.status!=="expired"&&
            bkHitsSlot(b,EVE_SLOT) }).length;
        if(booked&&!confirm("這天晚上已經有 "+booked+" 組預約。\n\n"+
          "關掉只會讓客人端不能再約，已經約進來的不會被取消。\n確定嗎？"))return;
      }
      await bkSetEve(k,ev); bkClose(); bkSchedRender();
      if(ds(bkDate)===k&&document.getElementById("bkRoot"))bkRender();
    } });
  var rs=document.getElementById("bkNReset");
  if(rs)rs.onclick=async function(){
    await bkSetTeachers(k,null); bkClose(); bkSchedRender();
    if(ds(bkDate)===k&&document.getElementById("bkRoot"))bkRender();
  };
}
window.bkSchedRender=bkSchedRender;

/* ══ 查有沒有來上課 ══
   打名字或電話，把這個人「所有」預約列出來，取消的、沒核銷的也列，
   一眼看出每一筆到底有沒有來。會員明細的核銷紀錄只列有來的那幾筆，
   查不到取消或沒到的，也查不到不是會員的客人，所以另外做這個。
   彈窗不在 #bkRoot 裡，顏色一律寫死色碼。 */
function bkFindState(b,today){
  var c=b.checkout||null;
  if(c)return {k:"yes",t:"✅ 有來・已核銷",bg:"#E6F4EA",fg:"#1E7B3A"};
  if(b.status==="cancelled"){
    var by=b.cancelledBy==="customer"?"客人自己取消":"已取消";
    return {k:"cancel",t:"❌ "+by+(b.attend==="in"?"（曾按過報到）":""),bg:"#FDECEC",fg:"#B3261E"};
  }
  if(b.status==="expired")return {k:"cancel",t:"❌ 已失效（逾期沒付訂金）",bg:"#FDECEC",fg:"#B3261E"};
  if(b.attend==="in")return {k:"yes",t:"✅ 有報到・還沒核銷",bg:"#E6F4EA",fg:"#1E7B3A"};
  if(b.attend==="no")return {k:"no",t:"❌ 沒來（已標記未到）",bg:"#FDECEC",fg:"#B3261E"};
  var d=String(b.date||"");
  if(d>today)return {k:"future",t:"🗓 還沒到（之後的預約）",bg:"#EEF2F7",fg:"#44566C"};
  if(d===today)return {k:"future",t:"🗓 今天的預約・還沒核銷",bg:"#EEF2F7",fg:"#44566C"};
  return {k:"unknown",t:"⚠️ 沒有核銷紀錄（可能沒來，或來了沒核銷）",bg:"#FFF4DB",fg:"#8A5A00"};
}
function bkFindRows(all,q){
  q=String(q||"").trim().toLowerCase();
  var qd=q.replace(/\D/g,"");
  var rows=[];
  Object.keys(all||{}).forEach(function(id){
    var b=all[id]; if(!b||typeof b!=="object")return;
    var cu=b.customer||{}, c=b.checkout||{};
    var names=[cu.name,cu.childName].map(function(x){return String(x||"").toLowerCase()});
    var phones=[cu.phone,b.memberPhone,c.payerPhone].map(function(x){return String(x||"").replace(/\D/g,"")});
    var hit=names.some(function(n){return n&&n.indexOf(q)>=0})||
      (qd.length>=4&&phones.some(function(p){return p&&p.indexOf(qd)>=0}));
    if(hit)rows.push({id:id,b:b});
  });
  return rows.sort(function(x,y){ return String(y.b.date+y.b.slot).localeCompare(String(x.b.date+x.b.slot)) });
}
function bkFindHtml(rows){
  var today=ds(new Date());
  if(!rows.length)return '<div style="padding:16px 2px;color:#8a8580;font-size:14px">找不到這個名字或電話的預約。'+
    '<br>預約系統 2026/07/30 才開始用，更早的查不到；名字可以只打其中兩個字試試。</div>';
  var n={yes:0,cancel:0,no:0,unknown:0,future:0};
  var html=rows.map(function(r){
    var b=r.b, st=bkFindState(b,today), c=b.checkout||null, cu=b.customer||{};
    n[st.k]++;
    var items=(b.items||[]).filter(Boolean).map(function(i){
      return (i.name||"")+(i.spec?"（"+i.spec+"）":"")+(+i.qty>1?" ×"+i.qty:"") }).join("、")||"（沒有課程資料）";
    var sub=[];
    if(c){
      var ts=(c.teachers&&c.teachers.length?c.teachers:(c.teacher?[c.teacher]:[])).filter(Boolean);
      if(ts.length)sub.push("老師 "+ts.join("、"));
      if(c.summary)sub.push(c.summary);
      sub.push("$"+(+c.total||0).toLocaleString());
    }
    if(b.status==="cancelled"&&b.cancelledAt){
      var ca=new Date(b.cancelledAt), cds=ds(ca);
      sub.push(cds+" 取消"+(b.cancelReason?"・"+b.cancelReason:"")+(cds>String(b.date||"")?"（上課日過了才取消）":""));
    }
    return '<div data-findgo="'+esc(b.date||"")+'" style="padding:10px 4px;border-bottom:1px solid #ece8e1;cursor:pointer">'+
      '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">'+
        '<b style="font-size:15px;color:#2b2926">'+esc(b.date||"")+'　'+esc(b.slot||"")+'</b>'+
        '<span style="background:'+st.bg+';color:'+st.fg+';border-radius:999px;padding:3px 10px;font-size:13px;font-weight:600">'+esc(st.t)+'</span></div>'+
      '<div style="margin-top:3px;font-size:14px;color:#2b2926">'+esc(cu.name||"（沒名字）")+
        (cu.childName?'（'+esc(cu.childName)+'）':'')+'　'+esc(cu.phone||b.memberPhone||"")+
        '　・　'+(+b.people||1)+' 位</div>'+
      '<div style="margin-top:2px;font-size:14px;color:#55504a">'+esc(items)+'</div>'+
      (sub.length?'<div style="margin-top:2px;font-size:12.5px;color:#8a8580">'+esc(sub.join("　・　"))+'</div>':'')+
    '</div>';
  }).join("");
  var chip=function(v,l,fg){ return '<div><div style="font-size:20px;font-weight:700;color:'+fg+'">'+v+'</div><div style="font-size:12px;color:#8a8580">'+l+'</div></div>' };
  return '<div style="display:flex;gap:22px;flex-wrap:wrap;margin:4px 0 8px">'+
      chip(n.yes,"有來","#1E7B3A")+chip(n.cancel+n.no,"取消／沒來","#B3261E")+
      chip(n.unknown,"沒核銷紀錄","#8A5A00")+chip(n.future,"還沒到","#44566C")+'</div>'+
    '<div style="font-size:12px;color:#8a8580;margin-bottom:4px">共 '+rows.length+' 筆預約，點任何一筆可以跳到那一天的排課。</div>'+
    '<div style="border-top:1px solid #ece8e1">'+html+'</div>';
}
async function bkFindSheet(q0){
  bkSheet('<h3>查有沒有來上課</h3>'+
    '<div style="font-size:13px;color:#8a8580;margin-bottom:10px">打名字（兩個字以上）或電話（四碼以上），取消的、沒核銷的也會列出來。</div>'+
    '<input id="bkFindQ" type="search" autocomplete="off" placeholder="名字或電話" '+
      'style="width:100%;box-sizing:border-box;padding:11px 12px;font-size:16px;border:1px solid #d8d2c8;border-radius:10px;font-family:inherit">'+
    '<div id="bkFindOut" style="margin-top:10px"><div style="padding:14px 2px;color:#8a8580;font-size:14px">讀取預約資料中…</div></div>'+
    '<div style="margin-top:14px;text-align:right"><button type="button" id="bkFindClose" '+
      'style="background:#fff;color:#55504a;border:1px solid #d8d2c8;border-radius:10px;padding:9px 18px;font-size:14px;cursor:pointer;font-family:inherit">關閉</button></div>');
  document.getElementById("bkFindClose").onclick=bkClose;
  var qEl=document.getElementById("bkFindQ"), out=document.getElementById("bkFindOut");
  var all=null;
  var draw=function(){
    if(!document.getElementById("bkFindOut"))return;
    var q=qEl.value.trim(), qd=q.replace(/\D/g,"");
    if(!all){ return }
    if(q.length<2||(/^[\d\s-]+$/.test(q)&&qd.length<4)){
      out.innerHTML='<div style="padding:14px 2px;color:#8a8580;font-size:14px">請打名字或電話。</div>'; return }
    out.innerHTML=bkFindHtml(bkFindRows(all,q));
    out.querySelectorAll("[data-findgo]").forEach(function(el){ el.onclick=function(){
      var p=String(el.dataset.findgo).split("/"); if(p.length!==3)return;
      bkDate=new Date(+p[0],+p[1]-1,+p[2]); bkTellMonth(bkDate.getFullYear(),bkDate.getMonth()+1);
      bkClose(); bkRender();
    } });
  };
  if(q0)qEl.value=String(q0);
  qEl.oninput=draw; qEl.focus();
  var load=async function(){
    try{
      var snap=window.bkBookingsSnap;
      all=(snap&&snap.all&&Date.now()-snap.at<300000)?snap.all:await bkFetchAll();
      if(all&&!(snap&&snap.all===all))window.bkBookingsSnap={at:Date.now(),all:all};
    }catch(e){ all=null }
    if(!document.getElementById("bkFindOut")||out!==document.getElementById("bkFindOut"))return;
    if(!all){
      /* 讀失敗不能畫成「找不到」，看起來會像這個人沒約過 */
      out.innerHTML='<div style="padding:12px 2px;color:#B3261E;font-size:14px">⚠️ 連不上伺服器，預約資料沒讀到。 '+
        '<button type="button" id="bkFindRetry" style="background:#fff;color:#B3261E;border:1px solid #B3261E;border-radius:8px;padding:5px 12px;font-size:13px;cursor:pointer;font-family:inherit">重新讀取</button></div>';
      document.getElementById("bkFindRetry").onclick=load; return;
    }
    out.innerHTML='<div style="padding:14px 2px;color:#8a8580;font-size:14px">請打名字或電話。</div>';
    draw();
  };
  load();
}

/* ── 彈窗 ── */
function bkSheet(html){
  var m=document.getElementById("bkMask");
  if(!m){ m=document.createElement("div"); m.id="bkMask"; m.className="bk-mask";
    m.innerHTML='<div class="bk-sheet" id="bkSheet"></div>'; document.body.appendChild(m);
    /* 點外面關閉，要「按下」跟「放開」都真的在遮罩上才算數。
       以前只看放開那一刻的位置，在表單裡拖曳選字、滑鼠稍微滑出邊界
       再放開，就會被誤判成「點了外面」，整份還沒存的資料直接關掉消失。 */
    var downOnMask=false;
    m.onmousedown=function(e){ downOnMask=(e.target===m) };
    m.onclick=function(e){ if(e.target===m&&downOnMask)bkClose(); downOnMask=false }; }
  document.getElementById("bkSheet").innerHTML=html;
  m.classList.add("on");
}
function bkClose(){ var m=document.getElementById("bkMask"); if(m)m.classList.remove("on") }

/* ══ 訂金登記 ══
   一顆按鈕就能收完：金額、方式都從預約單帶過來，行政通常直接按確認。
   日期可以改，因為客人昨天匯款、今天才對到帳的情況很常見，
   現金流要記在錢真的進來那天，不是行政按按鈕那天。 */
async function bkDeposit(id){
  var b=bkList.concat(bkUnpaid).filter(function(x){return x.id===id})[0]; if(!b)return;
  var dp=bkDepState(b);
  if(dp.s!=="wait"&&dp.s!=="paid"&&dp.s!=="none")return;
  var amt=dp.amt||DEPOSIT_AMT;
  var way=dp.way||"linepay";
  var last5=dp.last5||"";
  var today=ds(new Date());
  var date=dp.date||today;
  var paid=dp.s==="paid";
  var lp=dp.lp||"";
  /* LINE Pay、匯款這兩種要另外填末五碼，才有辦法跟明細對帳；
     現金、刷卡、文化幣當面收就知道是誰，不用再填 */
  function needsLast5(w){ return w==="linepay"||w==="transfer" }

  bkSheet(
   '<h3>'+(paid?"訂金紀錄":"登記訂金")+'</h3>'+
   '<div class="bk-sh2">'+b.date+'　'+esc(b.actualTime||b.slot)+'　'+
     esc(b.customer&&b.customer.name||"")+'</div>'+
   (paid?'<div class="bk-warn">這筆已經登記過了。改完會覆蓋原本的紀錄。</div>'
        :dp.s==="wait"
        ?'<div class="bk-info">客人在預約時選的是 <b>'+esc(bkWayName(dp.way))+
          '</b>，請先確認錢真的收到了再按確認。'+(dp.way==="linepay"?'<br>在預約頁付的（TX）會自動變成已收；要在這裡手動按的，多半是付到匯款資料附的網址（CR）。':'')+'</div>'
        :'<div class="bk-info">這筆還沒有登記訂金，口頭約或電話約的客人也可以在這裡補登，'+
          '金額與方式請填實際收到的。</div>')+
   '<div class="bk-f"><label>訂金金額</label>'+
     '<input id="dpAmt" inputmode="numeric" value="'+amt+'"></div>'+
   '<div class="bk-f"><label>實際收款方式</label><div class="bk-ways" id="dpWays"></div></div>'+
   '<div class="bk-f" id="dpLast5Wrap" style="display:none"><label id="dpLast5Label">末五碼</label>'+
     '<input id="dpLast5" inputmode="numeric" maxlength="5" placeholder="例如 12345" value="'+esc(last5)+'">'+
     '<div class="bk-left" style="margin-top:5px">方便之後對帳用，沒有的話可以先空著。</div></div>'+
   '<div class="bk-f"><label>收款日期</label>'+
     '<input id="dpDate" type="date" value="'+date.replace(/\//g,"-")+'">'+
     '<div class="bk-left" style="margin-top:5px">客人哪天付的就填哪天，不是今天登記就填今天。</div></div>'+
   '<div class="bk-act">'+
     (paid?'<button class="bk-cancel" id="dpDel">取消收款</button>':'')+
     '<button class="bk-cancel" id="dpX">關閉</button>'+
     '<button class="bk-save" id="dpOK">'+(paid?"確認修改":"確認已收")+'</button></div>');

  document.getElementById("dpX").onclick=bkClose;

  function drawWays(){
    bkDepWaysDraw("dpWays",way,lp,function(k,l){ way=k; lp=l; drawWays() });
    var wrap=document.getElementById("dpLast5Wrap");
    if(needsLast5(way)){
      wrap.style.display="block";
      document.getElementById("dpLast5Label").textContent=bkWayName(way)+" 末五碼";
    }else wrap.style.display="none";
  }
  drawWays();

  var del=document.getElementById("dpDel");
  if(del)del.onclick=async function(){
    if(!confirm("要把這筆訂金改回「待收」嗎？現金流那邊也會一起撤掉。"))return;
    this.disabled=true;
    try{
      await bkPatch("/bookings/"+id+"/deposit.json",
        {status:"wait",lp:null,last5:null,paidWay:null,paidDate:null,paidAt:null,by:null});
      if(b.deposit&&b.deposit.logId)
        await staffDb(salf("/deposits/"+b.deposit.logId+".json"),{method:"PATCH",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({voided:true,voidAt:new Date().toISOString()})});
      await bkPatch("/bookings/"+id+"/deposit.json",{logId:null});
      bkClose(); bkRefresh();
    }catch(e){ alert("撤銷失敗："+e.message); this.disabled=false }
  };

  document.getElementById("dpOK").onclick=async function(){
    var a=Math.round(+document.getElementById("dpAmt").value||0);
    var d=document.getElementById("dpDate").value;
    var l5=needsLast5(way)?String(document.getElementById("dpLast5").value||"").trim():"";
    if(!(a>0)){ alert("訂金金額要大於 0"); return }
    if(!d){ alert("請填收款日期"); return }
    if(!way){ alert("請選收款方式"); return }
    if(way==="linepay"&&!lp){ alert(LP_ASK); return }
    var dstr=d.replace(/-/g,"/");
    if(dstr>ds(new Date())&&!confirm("收款日期比今天還晚，確定嗎？"))return;
    var revive=b.status==="expired";
    if(revive&&!confirm("這筆的名額已經放掉了，收款後會重新佔位。\n那個時段確定還有位子嗎？"))return;

    var btn=this; btn.disabled=true; btn.textContent="處理中…";
    var now=new Date().toISOString();
    try{
      /* 現金流要的是「哪天、用哪種方式、收到多少」，所以另外寫一筆帳，
         不能只存在預約單上——預約單會被核銷覆蓋，帳要留得住 */
      var logId=(b.deposit&&b.deposit.logId)||"";
      var log={date:dstr,bookingId:id,dept:"4F",kind:"deposit",
        customer:(b.customer&&b.customer.name)||"",
        phone:(b.customer&&b.customer.phone)||b.memberPhone||"",
        amount:a,way:way,lp:lp||null,wayName:bkDepWayName(way,lp),last5:l5,
        classDate:b.date,slot:b.actualTime||b.slot||"",
        by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"",at:now,voided:false};
      if(logId){
        await staffDb(salf("/deposits/"+logId+".json"),{method:"PUT",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(log)});
      }else{
        var r=await (await staffDb(salf("/deposits.json"),{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(log)})).json();
        logId=r&&r.name||"";
      }
      await bkPatch("/bookings/"+id+"/deposit.json",{
        status:"paid",amount:a,paidWay:way,lp:lp||null,paidDate:dstr,paidAt:now,last5:l5,
        by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"",logId:logId});
      if(revive)await bkPatch("/bookings/"+id+".json",{status:"new",expiredAt:null});
      bkClose(); bkRefresh();
    }catch(e){
      alert("登記失敗："+e.message);
      btn.disabled=false; btn.textContent=paid?"確認修改":"確認已收";
    }
  };
}

/* ══ 核銷 ══ */
async function bkCheckout(id){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  /* 核銷現在可以改課程，所以要先有課表。
     以前不需要——課程是預約時就選好的，核銷只照著結帳。
     少了這一行，沒先開過手動登記的人一按核銷就會整個視窗開不起來。 */
  await Promise.all([bkLoadCourses(), bkLoadTktPlans()]);
  var old=b.checkout;
  var payer=null;
  /* course: 課程本身；addons: 加價項目 */
  var course={amt:old?old.courseAmt:(b.total||0), way:old?old.coursePay:""};
  /* 固定時段：每次就是扣預扣的那 800 點，第一次核銷直接帶好 */
  if(!old&&b.fixed){ course.amt=+b.fixed.pts||FIXED_PTS; course.way="points" }
  /* ══ 堂數＋別的方式一起付（2026-11-09）══════════════════
     同一筆課有人用堂數、有人用點數（或堂數不夠、差的用點數補），
     以前課程付款方式只能選一種，只能拆好幾筆核銷。
     選了堂數扣抵之後可以再填「另一部分」的金額和付款方式，
     存成 courseAmt2／coursePay2，點數、紅利、營收、現金流都一起算。
     只在堂數扣抵時有效，切到其他方式就不算。 */
  course.amt2=old?(+old.courseAmt2||0):0;
  course.way2=old?(old.coursePay2||""):"";
  /* 牌價要另外留一份。堂數扣抵時「課程費用」會歸零——那堂課的錢
     客人買方案時就付了，今天沒收現金，收了就是同一堂課收兩次。
     但業績認列還是要有個底：查得到方案單價就用單價，查不到才退回牌價，
     所以牌價不能被歸零蓋掉。切回現金或刷卡時也要能還原。 */
  var courseList=+((old?old.courseAmt:b.total)||0);
  if(course.way==="sessions"&&old&&+old.courseRev)courseList=+old.courseRev;
  var ckAmtTouched=false;   /* 行政手動改過金額就不再自動歸零 */
  var addons=old&&old.addons?JSON.parse(JSON.stringify(old.addons)):[];
  /* 舊紀錄沒有 materialId，用品名回頭比對庫存品項，對得上就補回去，行政在畫面上看得到 */
  addons.forEach(function(a){
    if(!a)return;
    if(a.materialId==null&&a.name){
      var m=bkMatByName(a.name);
      if(m){ a.materialId=m.id; a.name=m.name; }
    }
    if(a.materialId&&!(+a.qty>0))a.qty=1;
  });
  /* ══ 老師可以複選（2026-08-10）══════════════════════════
     兩個人一起來不一定同一位老師帶。以前只存一位，另一位的
     人次就不見了——薪資是按人次算的，等於少算一場。

     存法：teachers 存陣列，teacher 仍然存一個字串（用頓號串起來）。
     舊的報表、卡片、每日登記都還在讀 teacher，不動它們就不會壞；
     要細算的時候讀 teachers 那個陣列。 */
  var teachers=(old&&Array.isArray(old.teachers)&&old.teachers.length)
    ?old.teachers.slice()
    :((old&&old.teacher)?String(old.teacher).split(/[、,／\/]/).map(function(x){return x.trim()}).filter(Boolean):[]);

  /* ══ 核銷時可以改課程與扣堂數（2026-08-10）══════════════
     兩個問題同源。

     一、扣堂數本來寫死 1，不管幾個人。兩個人一起上、都用堂數扣，
         系統只扣一堂、只認列一堂的營收。少扣的堂數客人賺到，
         少認的營收月報看不到，而且完全沒有跡象。
         改成預設跟著人數走，並且獨立成一個欄位讓人能改——
         兩個人來但只有一個人用堂數，這種狀況現場很常見。

     二、課程項目以前只能在「修改預約」改。可是客人是上課當下才
         改主意的，核銷才是那個當下。逼人先跳去修改預約再回來核銷，
         等於同一件事做兩遍。

     課程一改，用料表和庫存扣帳都要跟著改，所以下面 drawMats、
     consumeInvForBooking 全部改讀這份即時的品項，不再讀預約單。 */
  var ckItems=[], ckItemsDirty=false;
  (b.items||[]).forEach(function(it){
    var ci=bkCourseIdx(it.name,it.spec,"flagship");
    ckItems.push({ ci: ci>=0?String(ci):"", qty:+it.qty||1,
                   lostName: ci<0?(it.name||""):"", lostSpec: ci<0?(it.spec||""):"" });
  });
  if(!ckItems.length)ckItems.push({ci:"",qty:0,lostName:""});
  /* 這次要扣幾堂。修正核銷時沿用原本扣的，新核銷預設等於人數。 */
  var useSeN=(old&&old.useSessions!=null)?(+old.useSessions||0):0;
  var seTouched=!!(old&&old.useSessions!=null);
  /* 加購金額自動帶入：庫存品項上填了售價，選到就把「售價 × 數量」填進金額欄。
     行政自己動過金額的那一列就不再覆蓋——現場常有整組算便宜、
     或補差額的狀況，系統算的不該把人手改的蓋掉。
     修正核銷時載進來的舊加購一律當作手填，金額原封不動。 */
  addons.forEach(function(a){ if(!a)return;
    a.wayEdited=true;   /* 舊的付款方式照原本的 */
    if(+a.amt>0)a.amtEdited=true;
    /* 選了庫存品項又存成 $0 的，當初就是確定沒加收，修正核銷時不能被售價蓋掉，也不用再填一次 */
    else if(a.materialId){ a.amtEdited=true; a.amtZero=true }
  });
  /* 訂金已收就從當日應收扣掉。金額還是記全額（業績），
     只有現金流那邊分成兩天——訂金記收款那天，尾款記核銷這天。 */
  var depAmt=old?(+old.depositAmt||0):bkDepPaid(b);
  var depWay=old?(old.depositWay||""):(bkDepState(b).way||"");
  /* 二選一的材料。課程用料裡標了群組的，核銷時讓老師當場選一個，
     客人不用知道規格，庫存也不會兩個都被扣。 */
  var picks=(old&&old.matPicks)?JSON.parse(JSON.stringify(old.matPicks)):{};
  /* 尺寸改過寫法的舊核銷：當時選的材料跟著搬到新名稱底下，不然修正時會變回第一個 */
  (b.items||[]).forEach(function(it,i){
    var r=ckItems[i], c=r&&r.ci!==""?bkCourses[+r.ci]:null; if(!c||String(c.spec||"")===String(it.spec||""))return;
    var a=it.name+(it.spec?"|"+it.spec:"")+"||", z=c.name+(c.spec?"|"+c.spec:"")+"||";
    Object.keys(picks).forEach(function(k){ if(k.indexOf(a)===0&&picks[z+k.slice(a.length)]===undefined)picks[z+k.slice(a.length)]=picks[k] });
  });
  var autoMatched=false;
  var ppl=+b.people||1;
  var _ak=bkAK(b);
  var nKid=(old&&old.kids!=null)?+old.kids:(_ak.k!=null?+_ak.k:0);
  var nAdult=(old&&old.adults!=null)?+old.adults:(_ak.a!=null?+_ak.a:Math.max(0,ppl-nKid));

  bkSheet(
   '<h3>'+(old?"修正核銷":"核銷")+'</h3>'+
   '<div class="bk-sh2">'+b.date+'　'+esc(b.actualTime||b.slot)+'　'+esc(b.customer&&b.customer.name||"")+'　'+(b.people||1)+' 位</div>'+
   (old?'<div class="bk-warn">這筆已核銷過。按確認會先沖銷原本那筆，再寫入新的，原始紀錄不會消失。</div>':'')+
   (!old&&bkDepState(b).s==="plan"?'<div class="bk-info">訂金 $'+bkDepState(b).amt.toLocaleString()+
     ' 已經抵方案了，這筆課不會再扣訂金，課程費用請照實收或扣點。</div>':'')+
   '<div id="ckWho"></div>'+
   '<div class="bk-f2"><div class="bk-f"><label>大人</label>'+
       '<input id="ckAdult" inputmode="numeric" value="'+nAdult+'"></div>'+
     '<div class="bk-f"><label>小孩</label>'+
       '<input id="ckKid" inputmode="numeric" value="'+nKid+'"></div></div>'+
   '<div class="bk-left" id="ckPplHint" style="margin:-6px 0 11px"></div>'+
   '<div class="bk-f"><label>課程項目</label><div id="ckItems"></div>'+
     '<button type="button" class="bk-mini" id="ckItemAdd">＋ 再加一門課</button>'+
     '<div class="bk-left" id="ckItemSum"></div></div>'+
   '<div class="bk-f"><label>課程費用</label><input id="ckAmt" inputmode="numeric" value="'+(course.amt||"")+'"></div>'+
   '<div class="bk-f"><label>課程付款方式</label><div class="bk-ways" id="ckWays"></div></div>'+
   '<div class="bk-f" id="ckSeBox" style="display:none"><label>這次扣幾堂</label>'+
     '<input id="ckSe" inputmode="decimal" value=""><div class="bk-left" id="ckSeHint"></div></div>'+
   '<div class="bk-f" id="ckSplitBox" style="display:none"><label>另一部分用別的方式付（沒有就空著）</label>'+
     '<input id="ckAmt2" inputmode="numeric" placeholder="金額" value="'+(course.amt2||"")+'">'+
     '<div class="bk-ways" id="ckWays2" style="margin-top:8px"></div>'+
     '<div class="bk-left">例如兩人一起來，一人扣堂數、一人扣點數；或堂數不夠，差的用點數補。</div></div>'+
   '<div id="ckMats"></div>'+
   '<div class="bk-f"><label>加價項目（畫布、公仔、補差額等）</label><div id="ckAdd"></div>'+
     '<button class="bk-mini" id="ckAddNew">＋ 新增一項</button><div id="ckAddWarn"></div></div>'+
   '<div class="bk-f"><label style="display:flex;align-items:center;gap:7px">'+
     '<input type="checkbox" id="ckProxy" style="width:16px;height:16px"> 用其他會員的點數（朋友代扣）</label>'+
     '<div id="ckProxyBox"></div></div>'+
   '<div class="bk-f" id="ckGiftBox" style="display:none;background:#FFF6D6;border:1.5px solid #D9A520;border-radius:10px;padding:10px 12px">'+
     '<label>🎁 贈送金折抵（活動送的，不是儲值點；沒要用就空著）</label>'+
     '<input id="ckGift" inputmode="numeric" placeholder="這次要用多少" value="'+((old&&+old.useGift)||"")+'">'+
     '<button class="bk-mini" id="ckGiftAll" style="margin-top:6px">能折多少折多少</button>'+
     '<div class="bk-left" id="ckGiftHint"></div></div>'+
   '<div class="bk-f"><label>上課老師（可複選）</label><div class="bk-ways" id="ckTs"></div>'+
     '<div class="bk-left" id="ckTHint"></div></div>'+
   '<div class="bk-calc" id="ckCalc"></div>'+
   '<div class="bk-act"><button class="bk-cancel" id="ckX">取消</button>'+
     '<button class="bk-save" id="ckOK">'+(old?"確認修正":"確認核銷")+'</button></div>');

  document.getElementById("ckX").onclick=bkClose;

  function ckItemsOut(){
    var out=[];
    ckItems.forEach(function(r){
      if(r.ci===""){
        /* 課表上找不到的舊品項，原樣留著，不要因為核銷就把它弄丟 */
        if(r.lostName)out.push({name:r.lostName,spec:r.lostSpec||"",qty:+r.qty||1,price:0});
        return;
      }
      var c=bkCourses[+r.ci]; if(!c)return;
      var o={name:c.name,spec:c.spec,qty:+r.qty||1,price:+c.price||0};
      if(+c.pair>0&&!(+c.hourly>0))o.pair=+c.pair;
      out.push(o);
    });
    return out;
  }
  function ckItemsQty(){
    return ckItems.reduce(function(s,r){ return s+(r.ci===""&&!r.lostName?0:(+r.qty||0)) },0);
  }
  function ckDrawItems(){
    var box=document.getElementById("ckItems"); if(!box)return;
    box.innerHTML=ckItems.map(function(r,i){
      var c=r.ci===""?null:bkCourses[+r.ci];
      var opts='<option value="">（不指定）</option>'+
        (r.lostName?'<option value="" selected>'+esc(r.lostName+(r.lostSpec?'（'+r.lostSpec+'）':''))+'（原資料，課表裡沒有）</option>':'')+
        bkCourseOptions(r.ci,"flagship");
      return '<div class="bk-irow">'+
        '<select data-cr="'+i+'" data-cf="ci">'+opts+'</select>'+
        '<input data-cr="'+i+'" data-cf="qty" inputmode="numeric" value="'+(r.qty||0)+'" placeholder="位">'+
        (ckItems.length>1?'<button type="button" class="bk-idel" data-cdel="'+i+'">✕</button>'
                         :'<span class="bk-ipad"></span>')+
        '</div>'+
        (c?'<div class="bk-left bk-iinfo">單價 $'+(+c.price||0).toLocaleString()+
            (+c.pair>0&&!(+c.hourly>0)?"・兩人 $"+(+c.pair).toLocaleString():"")+
            (c.dur?"　時長 "+esc(bkDurTxt(c.dur)):"")+'</div>':'')+
        bkSizeHtml(r.ci,"flagship","csz",i)+
        (r.pdiff?'<div class="bk-left" style="color:#B3261E;font-weight:600">換到不同價錢的大小了，下面的「課程費用」不會自動改，請確認金額</div>':'');
    }).join("");
    box.querySelectorAll("[data-csz]").forEach(function(el){ el.onclick=function(){
      var r=ckItems[+el.dataset.csz], p=function(i){ return +((bkCourses[+i]||{}).price)||0 };
      if(r.p0===undefined)r.p0=p(r.ci);
      r.ci=el.dataset.ci; r.pdiff=p(r.ci)!==r.p0; ckItemsDirty=true; ckDrawItems(); drawMats(); calc() } });
    box.querySelectorAll("select[data-cf=ci]").forEach(function(el){
      el.onchange=function(){
        var r=ckItems[+el.dataset.cr];
        r.ci=el.value; r.lostName=""; r.p0=undefined; r.pdiff=false; ckItemsDirty=true;
        if(!(+r.qty>0))r.qty=1;
        ckDrawItems(); drawMats(); calc();
      } });
    box.querySelectorAll("input[data-cf=qty]").forEach(function(el){
      el.oninput=function(){
        ckItems[+el.dataset.cr].qty=+el.value||0; ckItemsDirty=true; drawMats(); calc();
      } });
    box.querySelectorAll("[data-cdel]").forEach(function(el){
      el.onclick=function(){
        ckItems.splice(+el.dataset.cdel,1); ckItemsDirty=true;
        if(!ckItems.length)ckItems.push({ci:"",qty:0,lostName:""});
        ckDrawItems(); drawMats(); calc();
      } });
  }
  document.getElementById("ckItemAdd").onclick=function(){
    ckItemsDirty=true;
    ckItems.push({ci:"",qty:1,lostName:""});
    ckDrawItems(); drawMats(); calc();
  };
  ckDrawItems();

  /* 課程用料裡標了群組的材料，一組列一行讓老師點選。
     沒標群組的課程完全不受影響，這一區直接不出現。 */
  /* 換尺寸的加價跟課程同一種付款方式；課程扣堂數的話，會員扣點、其他收現 */
  function ckSwWay(){ return course.way&&course.way!=="sessions"?course.way:(payer?"points":"cash") }
  var swTouch=false, swOff=[];
  function drawMats(){
    var box=document.getElementById("ckMats"); if(!box)return;
    var gs=[];
    try{
      if(typeof invRecipeGroups==="function")gs=invRecipeGroups(ckItemsOut())||[];
    }catch(e){ gs=[] }
    var h=gs.length?'<div class="bk-f"><label>材料選擇</label>':'';
    gs.forEach(function(g){
      if(picks[g.key]==null)picks[g.key]=String(g.opts[0].id);
      h+='<div class="bk-mgrp"><div class="bk-mgh">'+esc(g.grp)+
         '<span>'+esc(g.course)+'</span></div><div class="bk-ways">'+
         g.opts.map(function(o){
           return '<div class="bk-way'+(String(picks[g.key])===String(o.id)?" on":"")+
             '" data-mg="'+esc(g.key)+'" data-mo="'+esc(o.id)+'">'+esc(o.name)+'</div>' }).join("")+
         '</div></div>';
    });
    if(gs.length)h+='<div class="bk-left">扣庫存只扣選中的那一項。</div></div>';
    var its=ckItemsOut(), rows=invSwapRows(its,picks,"flagship"), plan=invUsePlan(its,picks,invSwapSkips(addons,bkMatById),"flagship"), sum={}, ord=[];
    if((ckItemsDirty||swTouch)&&invSwapSync(rows,addons,swOff)){ drawAddons(); plan=invUsePlan(its,picks,invSwapSkips(addons,bkMatById),"flagship") }
    var man=addons.reduce(function(s,a){ var m=!a.swap&&a.materialId?bkMatById(a.materialId):null; return s+(m&&m.cat==="畫布"?+a.qty||0:0) },0);
    if(rows.length)h+='<div class="bk-f"><label>每位用的畫布／框（有換尺寸就改那一位）</label>'+invSwapHtml(rows,addons,bkAddonMats(),esc)+
      '<div class="bk-left">換了會自動加到下面「加價項目」，記得看金額；不用再另外新增。'+
      (man?'<br>加價項目裡另外有手動加的畫布 '+man+' 張，會抵掉原本附的 '+man+' 張。':'')+
      (swOff.length?'<br><b style="color:#B3261E">課程或人數改了，這些換尺寸已取消：'+esc(swOff.map(bkAddonLabel).join("、"))+'</b>':'')+'</div></div>';
    plan.use.concat(addons.filter(function(a){ return a.materialId&&+a.qty>0 })).forEach(function(u){
      if(!sum[u.name]){ sum[u.name]=0; ord.push(u.name) } sum[u.name]+=+u.qty });
    if(ord.length||plan.miss.length)h+='<div class="bk-info"><b>這次會扣的庫存</b><br>'+(ord.length?ord.map(function(n){ return esc(n)+" ×"+Math.round(sum[n]*100)/100 }).join("、"):"沒有會自動扣的材料")+
      (plan.miss.length?'<br>還沒建用料表，不會扣：'+esc(plan.miss.join("、")):"")+'</div>';
    box.innerHTML=h;
    box.querySelectorAll("[data-sw]").forEach(function(el){ el.onchange=function(){
      var r=rows.filter(function(x){ return x.key===el.dataset.sw })[0], a=addons.filter(function(x){ return x.swap&&x.swap.key===el.dataset.sw })[0], m=bkMatById(el.value);
      if(!m){ if(a)addons.splice(addons.indexOf(a),1) }
      else{
        if(!a){ a={way:ckSwWay()}; addons.push(a) }
        a.swap={key:r.key,src:r.src,who:r.who}; a.materialId=m.id; a.name=m.name; a.qty=1;
        a.unitPrice=bkMatPrice(m); a.amtEdited=false; a.amtZero=false; a.amt=a.unitPrice!=null?a.unitPrice:0;
      }
      drawAddons(); drawMats(); calc() } });
    box.querySelectorAll("[data-mg]").forEach(function(el){
      el.onclick=function(){ picks[el.dataset.mg]=el.dataset.mo; swTouch=true; drawMats(); calc() } });
  }
  drawMats();

  function drawWho(){
    var w=document.getElementById("ckWho");
    if(!payer){ w.innerHTML='<div class="bk-warn">這支電話在會員檔案裡找不到，只能用現金類付款。要用朋友的點數請勾選下方。</div>'; }
    else{ var c=payer.cache||{};
      w.innerHTML='<div class="bk-info"><b>'+esc(payer.name||"（未填姓名）")+'</b> '+payer.phone+
        (autoMatched?'<span class="bk-tag m" style="margin-left:6px">電話自動比對</span>':'')+
        '<div>可用點數 <b>'+(+c.points||0).toLocaleString()+'</b>　堂數 <b>'+(+c.sessions||0)+
        '</b>　紅利 <b>'+(+c.bonus||0)+'</b></div>'+
        (function(){ var gi=bkGiftInfo(payer); return gi.bal>0
          ?'<div style="margin-top:4px;color:#7A4B00;font-weight:700">🎁 贈送金 '+esc(bkGiftText(gi))+'（另外記，不在點數裡）</div>':"" })()+
        '</div>'; }
  }
  function drawWays(){
    document.getElementById("ckWays").innerHTML=PAYWAYS.map(function(p){
      return '<div class="bk-way'+(course.way===p.k?" on":"")+(p.member&&!payer?" dis":"")+
        '" data-w="'+p.k+'">'+p.n+'</div>' }).join("");
    document.querySelectorAll("#ckWays [data-w]").forEach(function(el){
      el.onclick=function(){
        var prev=course.way, next=el.dataset.w;
        var amtEl=document.getElementById("ckAmt");
        if(next==="sessions"&&prev!=="sessions"){
          if(+amtEl.value>0)courseList=+amtEl.value;   /* 先把牌價收好 */
          amtEl.value=""; course.amt=0;
        }else if(prev==="sessions"&&next!=="sessions"){
          if(!(+amtEl.value>0)){ amtEl.value=courseList||""; course.amt=courseList||0 }
        }
        course.way=next; drawWays();
        addons.forEach(function(a){ if(a.swap&&!a.wayEdited)a.way=ckSwWay() }); drawAddons(); calc();
      } });
  }
  function drawAddons(){
    var mats=bkAddonMats();
    /* 每一列各自組一次選項，選中的那項直接標 selected，不用事後再設值 */
    function optsFor(sel){
      var s='<option value=""'+(sel?"":" selected")+'>其他（不扣庫存）</option>';
      var lastCat=null;
      mats.forEach(function(m){
        if(m.cat!==lastCat){ if(lastCat!==null)s+="</optgroup>";
          s+='<optgroup label="'+esc(m.cat||"未分類")+'">'; lastCat=m.cat }
        s+='<option value="'+esc(m.id)+'"'+(String(sel)===String(m.id)?" selected":"")+'>'+
           esc(m.name)+(m.unit?"（"+esc(m.unit)+"）":"")+'</option>';
      });
      if(lastCat!==null)s+="</optgroup>";
      return s;
    }
    document.getElementById("ckAdd").innerHTML=addons.map(function(a,i){
      var isOther=!a.materialId;
      return '<div class="bk-addon">'+
        (a.swap?'<div style="flex:1 0 100%;font-size:14px;font-weight:700">'+esc(a.swap.who)+' 換尺寸</div>':'')+
        '<select class="am" data-i="'+i+'">'+optsFor(a.materialId)+'</select>'+
        (isOther
          ? '<input class="an" data-i="'+i+'" placeholder="品名" value="'+esc(a.name||"")+'">'
          : '<input class="aq" data-i="'+i+'" inputmode="numeric" placeholder="數量"'+(a.swap?' disabled':'')+' value="'+(a.qty||1)+'">')+
        '<input class="av" data-i="'+i+'" inputmode="numeric" placeholder="金額" value="'+(a.amt||(a.amtZero?"0":""))+'">'+
        '<select class="aw" data-i="'+i+'">'+PAYWAYS.map(function(p){
          return '<option value="'+p.k+'"'+(a.way===p.k?" selected":"")+
            (p.member&&!payer?" disabled":"")+'>'+p.n+'</option>' }).join("")+'</select>'+
        '<span class="ax" data-i="'+i+'">✕</span>'+
        (isOther
          ? '<div class="bk-nodeduct">手打品名，不扣庫存</div>'
          : (a.unitPrice!=null
              ? '<div class="bk-nodeduct">售價 $'+a.unitPrice.toLocaleString()+' × '+(+a.qty||1)+
                (a.amtEdited?'，金額已手動調整':'')+'，沒加收填 0</div>'
              : '<div class="bk-nodeduct">這個品項還沒設售價，到「庫存盤點 → 品項管理」填一次，之後就會自動帶；沒加收填 0</div>'))+
        '</div>' }).join("");
    document.querySelectorAll("#ckAdd .am").forEach(function(el){ el.onchange=function(){
      var a=addons[+el.dataset.i];
      a.amtZero=false;
      if(a.swap){ var m0=bkMatById(a.materialId), m1=bkMatById(el.value); if(!m0||!m1||m0.cat!==m1.cat)delete a.swap }   /* 改成別類的東西就不是換尺寸了 */
      if(!el.value){ a.materialId=null; a.qty=0; a.unitPrice=null; }
      else{ var m=bkMatById(el.value);
        a.materialId=m?m.id:el.value; a.name=m?m.name:"";
        if(!(+a.qty>0))a.qty=1;
        /* 換品項＝重新開始，之前手改的金額不再沿用 */
        a.unitPrice=bkMatPrice(m); a.amtEdited=false;
        if(a.unitPrice!=null)a.amt=a.unitPrice*(+a.qty||1); }
      drawAddons(); drawMats(); calc() } });
    document.querySelectorAll("#ckAdd .an").forEach(function(el){ el.oninput=function(){ addons[+el.dataset.i].name=el.value; drawMats() } });
    document.querySelectorAll("#ckAdd .aq").forEach(function(el){ el.oninput=function(){
      var a=addons[+el.dataset.i];
      a.qty=+el.value||0;
      if(a.unitPrice!=null&&!a.amtEdited){
        a.amt=a.unitPrice*a.qty;
        var av=document.querySelector('#ckAdd .av[data-i="'+el.dataset.i+'"]');
        if(av)av.value=a.amt||"";
      }
      drawMats(); calc() } });
    document.querySelectorAll("#ckAdd .av").forEach(function(el){ el.oninput=function(){
      var a=addons[+el.dataset.i]; a.amt=+el.value||0; a.amtEdited=true;
      /* 空白＝忘了填，打 0＝確定沒加收，兩個都是 0 元但意思不一樣 */
      a.amtZero=el.value.trim()!==""&&a.amt===0;
      calc() } });
    document.querySelectorAll("#ckAdd .aw").forEach(function(el){ el.onchange=function(){ addons[+el.dataset.i].way=el.value; addons[+el.dataset.i].wayEdited=true; calc() } });
    document.querySelectorAll("#ckAdd .ax").forEach(function(el){ el.onclick=function(){ addons.splice(+el.dataset.i,1); drawAddons(); drawMats(); calc() } });
    var w=document.getElementById("ckAddWarn");
    if(w)w.innerHTML=mats.length?"":
      '<div class="bk-warn">庫存盤點還沒有品項（顏料不列入加購），現在加價只能手打品名，不會扣庫存。</div>';
  }
  document.getElementById("ckAddNew").onclick=function(){
    addons.push({materialId:null,name:"",qty:0,amt:0,way:payer?"points":"cash"}); drawAddons(); calc() };

  /* 這次要扣幾堂。人沒動過就跟著人數走，動過就聽人的。 */
  function ckSeNow(){
    if(!seTouched){
      var n=ckItemsQty()||(nAdult+nKid)||1;
      useSeN=n;
      var el=document.getElementById("ckSe");
      if(el&&String(el.value)!==String(n))el.value=n;
    }
    return Math.max(0,+useSeN||0);
  }
  /* ── 🎁 贈送金折抵（2026-11-13）──
     不是一種付款方式，是先折掉一部分、剩下的照原本選的方式付（可以只用一部分）。
     折抵順序：課程（堂數扣抵那部分沒收錢，跳過）→ 另一部分 → 加價項目。 */
  var giftIn=old?(+old.useGift||0):0;
  function ckGiftAvail(){
    if(!payer)return 0;
    var same=old&&old.payerPhone===payer.phone;   /* 修正核銷：上次用掉的會先退回來 */
    return bkGiftInfo(payer).bal+(same?(+old.useGift||0):0);
  }
  function ckGiftSplit(){
    var p2=ckPart2(), left=Math.min(Math.max(0,Math.round(+giftIn||0)),ckGiftAvail());
    var out={total:0,course:0,p2:0,addons:[]};
    function take(n){ var t=Math.min(left,Math.max(0,+n||0)); left-=t; out.total+=t; return t }
    if(course.way!=="sessions")out.course=take((+course.amt||0)-depAmt);
    if(p2)out.p2=take(p2.due);
    addons.forEach(function(a){ out.addons.push(take(+a.amt||0)) });
    return out;
  }
  function drawGift(){
    var box=document.getElementById("ckGiftBox"); if(!box)return;
    var av=ckGiftAvail();
    box.style.display=av>0?"":"none";
    if(!(av>0))return;
    var gi=bkGiftInfo(payer);
    document.getElementById("ckGiftHint").innerHTML="可用 <b>$"+av.toLocaleString()+"</b>"+
      (gi.exp?"，"+esc(gi.exp)+" 到期（過期自動失效）":"")+
      (gi.list.length?"　"+gi.list.map(function(r){ return esc(r.name) }).join("、"):"");
  }
  /* 第二部分付款：只有堂數扣抵、有填金額、有選方式才算數。
     訂金先抵課程費用，抵不完的再抵這一部分。 */
  function ckPart2(){
    if(course.way!=="sessions"||!(+course.amt2>0)||!course.way2)return null;
    var depLeft=Math.max(0,depAmt-(+course.amt||0));
    return {amt:+course.amt2, way:course.way2, due:Math.max(0,+course.amt2-depLeft)};
  }
  function drawWays2(){
    var box=document.getElementById("ckWays2"); if(!box)return;
    box.innerHTML=PAYWAYS.filter(function(p){ return p.k!=="sessions" }).map(function(p){
      return '<div class="bk-way'+(course.way2===p.k?" on":"")+(p.member&&!payer?" dis":"")+
        '" data-w2="'+p.k+'">'+p.n+'</div>' }).join("");
    box.querySelectorAll("[data-w2]").forEach(function(el){
      el.onclick=function(){
        var k=el.dataset.w2;
        course.way2=(course.way2===k)?"":k;   /* 再點一次取消 */
        drawWays2(); calc();
      } });
  }
  function drawSe(){
    var box=document.getElementById("ckSeBox"); if(!box)return;
    var on=(course.way==="sessions");
    box.style.display=on?"":"none";
    var sb=document.getElementById("ckSplitBox");
    if(sb){ sb.style.display=on?"":"none"; if(on)drawWays2(); }
    if(!on)return;
    var n=ckSeNow();
    var hint=document.getElementById("ckSeHint");
    if(hint)hint.innerHTML=seTouched
      ? "手動指定 "+n+" 堂"
      : "跟著課程人數走（目前 "+n+" 位）。只有部分人用堂數扣的話，直接改這格。";
  }
  /* 2026-08-27：堂數扣抵時，如果扣的堂數比目前填的人數還多（例如預約
     只寫 1 位，但這位客人現場畫了 3 幅、扣了 3 堂），代表這一位實際做了
     更多堂的量——人流、老師人次不該卡在原本預約的人數，要跟著堂數走，
     不然行政忙起來忘記手動改人數，這幾堂的人次/人流就會憑空少算，老師
     的業績、時薪費也會跟著算錯，而且完全沒有提示看得出來哪裡錯了。
     多出來的堂數優先併進小孩（現場最常是同一個小孩畫了好幾張），
     沒有小孩才併進大人。人數比堂數多的情況（兩人一起來，只有一人用
     堂數扣、另一人付現）維持不動，那是本來就該分開算、不能亂動的狀況。 */
  var pplAutoBumped=false;
  function syncPplToSessions(){
    pplAutoBumped=false;
    if(course.way!=="sessions")return;
    var seN=ckSeNow(), cur=nAdult+nKid;
    if(seN<=cur)return;
    var extra=seN-cur;
    if(nKid>0)nKid+=extra; else nAdult+=extra;
    document.getElementById("ckAdult").value=nAdult;
    document.getElementById("ckKid").value=nKid;
    pplAutoBumped=true;
  }

  function calc(){
    course.amt=+document.getElementById("ckAmt").value||0;
    drawSe();
    syncPplToSessions();
    pplHint();
    if(course.way==="sessions"&&course.amt>0&&!ckAmtTouched){
      /* 修正核銷時舊資料可能還帶著牌價，第一次算就歸零 */
      courseList=course.amt; course.amt=0;
      document.getElementById("ckAmt").value="";
    }
    var addTotal=addons.reduce(function(s,a){return s+(+a.amt||0)},0);
    var p2=ckPart2();
    drawGift();
    var gs=ckGiftSplit();
    var total=course.amt+(p2?p2.amt:0)+addTotal;
    var bonus=bonusOf(course.amt-gs.course), su=null; /* 加價項目不算紅利；贈送金折掉的也不算 */
    var h="課程 <b>$"+course.amt.toLocaleString()+"</b>";
    if(p2)h+="　另一部分 <b>$"+p2.amt.toLocaleString()+"</b>（"+esc(bkWayName(p2.way))+"）";
    if(course.way==="sessions"&&+course.amt2>0&&!course.way2)
      h='<div class="bk-err">另一部分填了 $'+(+course.amt2).toLocaleString()+'，還沒選付款方式</div>'+h;
    if(addTotal)h+="　加價 <b>$"+addTotal.toLocaleString()+"</b>";
    h+="　合計 <b>$"+total.toLocaleString()+"</b><br>";
    if(depAmt){
      h+="已收訂金 <b>−$"+depAmt.toLocaleString()+"</b>（"+esc(bkDepWayName(depWay,bkDepState(b).lp))+"）　"+
         "當日應收 <b>$"+Math.max(0,total-depAmt).toLocaleString()+"</b><br>";
      if(total-depAmt<0)
        h+='<div class="bk-err">訂金比總金額還多，請先確認課程費用有沒有填錯</div>';
    }
    if(gs.total||(+giftIn>0&&payer)){
      if(gs.total)h+='<span style="color:#7A4B00">🎁 贈送金折抵 <b>−$'+gs.total.toLocaleString()+'</b>，贈送金剩 <b>$'+
        (ckGiftAvail()-gs.total).toLocaleString()+'</b>　其餘 <b>$'+Math.max(0,total-depAmt-gs.total).toLocaleString()+
        '</b> 照下面的方式付</span><br>';
      if(Math.round(+giftIn||0)>gs.total)
        h+='<div class="bk-err">贈送金這次最多只能折 $'+gs.total.toLocaleString()+'（填了 $'+Math.round(+giftIn).toLocaleString()+'），會照 $'+gs.total.toLocaleString()+' 算</div>';
    }
    if(payer){
      var usePt=(course.way==="points"?Math.max(0,course.amt-gs.course):0)+(p2&&p2.way==="points"?p2.due-gs.p2:0)+
        addons.reduce(function(s,a,i){return s+(a.way==="points"?(+a.amt||0)-(gs.addons[i]||0):0)},0);
      var useSe=(course.way==="sessions")?ckSeNow():0;
      /* 修正核銷時，payer.cache 是「上一次核銷扣完」的餘額，存檔當下
         會先把舊的扣法加回去、再扣新的（沖銷再重扣），淨影響通常只有
         差額。但這裡預覽算的時候如果直接拿目前餘額去減新數字，畫面
         看起來會像是「又要扣一次」，行政會誤以為是重複扣款的 bug。
         同一個付款人才能加回去，換人付就不能算在這個人頭上。 */
      var oldSamePayer=old&&payer&&old.payerPhone===payer.phone;
      var refundPt=oldSamePayer?(+old.usePoints||0):0;
      var refundSe=oldSamePayer?(+old.useSessions||0):0;
      if(usePt){ var left=(payer.cache&&payer.cache.points||0)+refundPt-usePt;
        h+="扣點數 <b>"+usePt.toLocaleString()+"</b>，剩 <b>"+left.toLocaleString()+"</b>"+
          (refundPt?'　<span class="bk-cap">（已扣回原本 '+refundPt.toLocaleString()+' 點，這是修正後的淨餘額）</span>':"")+"<br>";
        if(left<0)h+='<div class="bk-err">點數不足，還差 '+Math.abs(left).toLocaleString()+' 點</div>'; }
      if(useSe){ var l2=(payer.cache&&payer.cache.sessions||0)+refundSe-useSe;
        h+="扣堂數 <b>"+useSe+"</b>，剩 <b>"+l2+"</b>"+
          (refundSe?'　<span class="bk-cap">（已扣回原本 '+refundSe+' 堂，這是修正後的淨餘額）</span>':"")+"<br>";
        if(!course.amt&&courseList)
          h+='<span class="bk-cap">牌價 $'+courseList.toLocaleString()+
             ' 不另收，這堂的錢買方案時已經付過</span><br>';
        if(l2<0)h+='<div class="bk-err">堂數不足</div>';
        /* 堂數方案的一堂值多少，跟課程標價不一樣。
           業績要認列的是方案攤下來的單價，不是牌價。 */
        su=bkSessionUnit(payer,useSe,oldSamePayer?id:"");
        if(su){
          h+=(useSe!==1||su.parts.length>1?"認列":"這堂認列")+" <b>$"+su.amount.toLocaleString()+"</b><br>";
          su.parts.forEach(function(p){
            h+=esc(p.su.plan||"堂數方案")+"（"+p.su.qty+" 堂 $"+p.su.price.toLocaleString()+"）："+
              p.n+" 堂 × $"+p.su.unit.toLocaleString()+
              (p.su.guess?'<span class="bk-cap">　舊堂數查不到單價，先用這個方案估</span>':"")+
              (p.su.fromTicket?'<span class="bk-cap">　夯客票券・推估 '+esc(p.su.buy||"")+' 購買・單價來自'+
                esc(p.su.src||"內建")+'</span>':"")+"<br>";
          });
          if(su.next&&!oldSamePayer)
            h+='<span class="bk-cap">先用舊方案：'+(su.left?"扣完舊的還剩 "+su.left+" 堂，用完才換「":"舊的剛好用完，下次換「")+
              esc(su.next.plan||"下一個方案")+'」</span><br>';
        }else{
          var tn=bkTktNameOnly(payer);
          h+='<div class="bk-warn">'+
             (tn?("「"+esc(tn)+"」還沒有單價，"):"查不到這位客人的堂數方案，")+
             '業績先用牌價 $'+(courseList||0).toLocaleString()+' 認列。'+
             '<br><span class="bk-cap">補法二選一：方案設定建一個堂數相同的方案，'+
             '或在試算表「舊方案單價」分頁填一列。（票券單價來源：'+esc(bkTktPlanSrc)+'）</span></div>';
        } }
      /* 堂數扣抵是用會員自己的堂數卡上課，不是這次花新的錢，不算紅利。
         紅利只在真的收到錢（現金／點數／LINE Pay 等）時才給。 */
      if(course.way==="sessions"){
        var seB=bkSeBonus(payer,su,useSe,refundSe);
        bonus=(p2?bonusOf(p2.amt-gs.p2):0)+seB;
        h+=seB?("堂數方案每 2 堂送 1 點，這次紅利 <b>+"+seB+"</b> 點"+(p2?"；":""))
              :(su&&su.parts.some(function(p){ return bkSeBonusOn(p.su) })?"這堂湊滿 2 堂才送 1 點紅利"+(p2?"；":""):(p2?"堂數那部分不累積紅利，":"堂數扣抵不累積紅利"));
        if(p2)h+="另一部分紅利 <b>+"+bonusOf(p2.amt-gs.p2)+"</b> 點（"+p2.amt.toLocaleString()+" ÷ 500）";
      }else{
        bonus=bonusOf(course.amt-gs.course);
        h+="紅利回饋 <b>+"+bonus+"</b> 點（課程 "+(course.amt-gs.course).toLocaleString()+" ÷ 500，加價"+(gs.course?"和贈送金折抵":"")+"不計）";
      }
    } else h+="未綁會員，不累積紅利";
    document.getElementById("ckCalc").innerHTML=h;
  }
  document.getElementById("ckAmt").oninput=function(){ ckAmtTouched=true; calc() };
  document.getElementById("ckAmt2").oninput=function(){ course.amt2=+this.value||0; calc() };
  document.getElementById("ckGift").oninput=function(){ giftIn=+this.value||0; calc() };
  document.getElementById("ckGiftAll").onclick=function(){
    giftIn=ckGiftAvail(); giftIn=ckGiftSplit().total;
    document.getElementById("ckGift").value=giftIn||""; calc() };
  document.getElementById("ckSe").oninput=function(){
    seTouched=true; useSeN=+this.value||0; calc() };
  function drawTeachers(){
    var box=document.getElementById("ckTs"); if(!box)return;
    box.innerHTML=bkTeachers().map(function(t){
      return '<div class="bk-way'+(teachers.indexOf(t)>=0?" on":"")+'" data-t="'+esc(t)+'">'+
        esc(t)+'</div>' }).join("");
    box.querySelectorAll("[data-t]").forEach(function(el){
      el.onclick=function(){
        var t=el.dataset.t, i=teachers.indexOf(t);
        if(i>=0)teachers.splice(i,1); else teachers.push(t);
        drawTeachers();
      } });
    var hint=document.getElementById("ckTHint");
    if(hint)hint.textContent=teachers.length>1
      ? "這場算 "+teachers.length+" 位老師的人次"
      : (teachers.length?"":"點一下選取，可以複選");
  }
  drawTeachers();

  function pplHint(){
    nAdult=+document.getElementById("ckAdult").value||0;
    nKid=+document.getElementById("ckKid").value||0;
    var s=nAdult+nKid, el=document.getElementById("ckPplHint");
    if(pplAutoBumped){
      el.innerHTML='<span class="bk-full">已依扣的 '+ckSeNow()+' 堂自動把人數帶到 '+s+
        ' 位（原本預約是 '+ppl+' 位）——這樣人流、老師人次才會算對，數字不對可以自己改</span>';
      return;
    }
    el.innerHTML = s===ppl
      ? "合計 "+s+" 位，與預約人數相同"
      : '<span class="bk-full">合計 '+s+' 位，預約時是 '+ppl+' 位，確認是否有變動</span>';
  }
  document.getElementById("ckAdult").oninput=function(){ pplAutoBumped=false; pplHint() };
  document.getElementById("ckKid").oninput=function(){ pplAutoBumped=false; pplHint() };
  pplHint();

  async function setPayer(phone){
    payer=phone?await bkMember(phone):null;
    drawWho(); drawWays(); drawAddons(); calc();
  }
  document.getElementById("ckProxy").onchange=async function(){
    var box=document.getElementById("ckProxyBox");
    if(!this.checked){ box.innerHTML=""; await setPayer(b.memberPhone||""); return; }
    await bkLoadMembers();
    box.innerHTML='<input id="ckFind" placeholder="打電話或姓名找朋友的帳號"><div id="ckHits"></div>';
    document.getElementById("ckFind").oninput=function(){
      var r=bkSearch(this.value), h=document.getElementById("ckHits");
      if(this.value.trim().length<2){ h.innerHTML=""; return }
      h.innerHTML=r.length?r.map(function(m,i){
        return '<div class="bk-hit" data-pi="'+i+'"><b>'+esc(m.name||"（未填姓名）")+'</b> '+m.phone+
          '<div class="bk-bal">點數 '+m.points.toLocaleString()+'　堂數 '+m.sessions+'</div></div>' }).join("")
        :'<div class="bk-hint">查無此人</div>';
      h.querySelectorAll("[data-pi]").forEach(function(el){ el.onclick=async function(){
        h.innerHTML=""; document.getElementById("ckFind").value="";
        await setPayer(r[+el.dataset.pi].phone) } });
    };
  };
  /* 預約單沒綁會員時，用客人填的電話回頭比對一次（主鍵就是電話） */
  var ownPhone=b.memberPhone||"";
  if(!ownPhone){
    ownPhone=await bkFindPhone(b.customer&&b.customer.phone);
    if(ownPhone)autoMatched=true;
  }
  await setPayer(ownPhone);
  if(!old&&b.fixed&&!payer){ course.way=""; drawWays(); calc() }
  if(old&&old.payerPhone&&old.payerPhone!==ownPhone){
    document.getElementById("ckProxy").checked=true;
    document.getElementById("ckProxy").dispatchEvent(new Event("change"));
    await setPayer(old.payerPhone);
  }

  document.getElementById("ckOK").onclick=async function(){
    calc(); pplHint();
    if(!(nAdult+nKid)){ alert("大人和小孩不能都是 0"); return }
    var t=teachers.join("、");
    var cp=PAYWAYS.filter(function(p){return p.k===course.way})[0];
    if(!cp||!teachers.length){ alert("付款方式和上課老師都要填"); return }
    /* 堂數扣抵本來就不收錢，0 元是正常的，其他方式才要求填金額 */
    if(course.way!=="sessions"&&!course.amt){ alert("課程費用要填"); return }
    if(cp.member&&!payer){ alert("這個付款方式需要先選會員"); return }
    if(course.way==="sessions"){
      var seN=ckSeNow();
      if(!seN){ alert("堂數扣抵要大於 0，可以填 0.5 這種半堂"); return }
      var q=ckItemsQty();
      if(+course.amt2>0&&!course.way2){ alert("「另一部分」填了金額，要選付款方式"); return }
      var w2=PAYWAYS.filter(function(p){return p.k===course.way2})[0];
      if(+course.amt2>0&&w2&&w2.member&&!payer){ alert("另一部分用點數要先選會員"); return }
      if(q&&seN!==q&&!(+course.amt2>0)&&!confirm("課程項目合計 "+q+" 位，但這次只扣 "+seN+" 堂。\n\n"+
        "確定嗎？（部分人用堂數、其他人付現的話這樣是對的）"))return;
    }
    addons=addons.filter(function(a){ return a.materialId||a.name||a.amt });
    for(var i=0;i<addons.length;i++){
      var ap=PAYWAYS.filter(function(p){return p.k===addons[i].way})[0];
      if(addons[i].materialId&&!(+addons[i].qty>0)){
        alert("加價項目「"+(addons[i].name||"未命名")+"」的數量要大於 0"); return }
      /* 庫存品項打 0 可以過：畫布沒加收也要記到、扣到庫存。手打品名不扣庫存，還是要有金額。 */
      if(!addons[i].amt&&!(addons[i].materialId&&addons[i].amtZero)){
        alert("加價項目「"+(addons[i].name||"未命名")+"」沒有填金額"+(addons[i].materialId?"（沒加收請填 0）":"")); return }
      if(ap&&ap.member&&!payer){ alert("加價項目不能用點數，這筆沒有綁會員"); return }
    }
    /* 2026-10-22 畫布提醒：創作繪畫／選圖繪畫的會員價、單次原價沒有固定用料
       （尺寸當場選，而且接續上次的畫不會用新畫布），要在「加價項目」選畫布才會扣庫存。
       10 月這類核銷 97 筆有 70 筆沒選畫布，所以送出前問一次；只提醒、不擋，
       接續舊畫沒用新畫布的直接按確定。 */
    if(typeof invNeedsCanvasReminder==="function"){
      var needCanvasFor=[];
      ckItemsOut().forEach(function(it){
        if(!invNeedsCanvasReminder(it.name,it.spec))return;
        var label=it.name+(it.spec?"（"+it.spec+"）":"");
        if(needCanvasFor.indexOf(label)<0)needCanvasFor.push(label);
      });
      if(needCanvasFor.length){
        var hasCanvasAddon=addons.some(function(a){
          var m=a.materialId?bkMatById(a.materialId):null;
          return (m&&m.cat==="畫布")||(!m&&ckIsCustomCanvas(a));
        });
        if(!hasCanvasAddon&&!confirm(
          "「"+needCanvasFor.join("、")+"」這次有用新畫布嗎？\n\n"+
          "・有用新畫布 → 按「取消」，在「加價項目」選畫布（沒加收就把金額改成 0）\n"+
          "・接續上次的畫、沒用新畫布 → 按「確定」直接核銷"))return;
      }
    }
    var courseDue=Math.max(0,course.amt-depAmt);
    var p2=ckPart2();
    var gs=ckGiftSplit();
    var usePt=(course.way==="points"?courseDue-gs.course:0)+(p2&&p2.way==="points"?p2.due-gs.p2:0)+
      addons.reduce(function(s,a,i){return s+(a.way==="points"?(+a.amt||0)-(gs.addons[i]||0):0)},0);
    if(payer&&usePt>(payer.cache&&payer.cache.points||0)&&
       !confirm("點數不足，扣完會變成負數。確定嗎？"))return;

    var btn=this; btn.disabled=true; btn.textContent="處理中…";
    try{
      var now=new Date().toISOString();
      /* 修正：先沖銷 */
      if(old){
        if(old.payerPhone){
          if(old.usePoints){ await bkLedger(old.payerPhone,{type:"points",delta:old.usePoints,
            reason:"核銷修正沖銷",bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now}); await bkCache(old.payerPhone,"points",old.usePoints); }
          if(old.useSessions){ await bkLedger(old.payerPhone,{type:"sessions",delta:old.useSessions,
            reason:"核銷修正沖銷",bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now}); await bkCache(old.payerPhone,"sessions",old.useSessions); }
          if(old.bonus){ await bkLedger(old.payerPhone,{type:"bonus",delta:-old.bonus,
            reason:"核銷修正沖銷",bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now}); await bkCache(old.payerPhone,"bonus",-old.bonus); }
        }
        if(old.logId)await staffDb(salf("/deductions/"+old.logId+".json"),{method:"PATCH",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({voided:true,voidAt:now})});
        if(old.payerPhone&&old.giftUses&&old.giftUses.length){
          var gu=await staffApi("/staff/gift",{op:"undo",phone:old.payerPhone,uses:old.giftUses,reason:"核銷修正沖銷"});
          if(!gu||!gu.ok)throw new Error((gu&&gu.error)||"贈送金退回失敗");
        }
      }
      /* 🎁 贈送金：伺服器扣（最快到期的先扣），不夠會直接擋下來，不會扣成負的 */
      var giftUses=[];
      if(payer&&gs.total){
        var gj=await staffApi("/staff/gift",{op:"use",phone:payer.phone,amt:gs.total,bookingId:id,
          by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin"});
        if(!gj||!gj.ok)throw new Error((gj&&gj.error)||"贈送金扣除失敗");
        giftUses=gj.uses||[];
      }
      var proxy=payer&&b.memberPhone&&payer.phone!==b.memberPhone;
      var tail=proxy?"（代 "+(b.customer&&b.customer.name||"")+" 扣課）":"";
      var useSe=(course.way==="sessions")?ckSeNow():0;
      var outItems=ckItemsOut();
      /* 課程實際認列的營收。堂數扣抵要用方案單價，其餘就是收的金額。
         算好存起來，之後報表不用重算，客人再買新方案也不會回頭改到舊帳。 */
      var sUnit=useSe?bkSessionUnit(payer,useSe,old&&payer&&old.payerPhone===payer.phone?id:""):null;
      /* 查得到方案單價就「單堂 × 堂數」（舊方案先用，跨方案分段加總）；查不到才退回牌價——
         牌價本來就是整筆的總價，不能再乘一次堂數。 */
      /* 另一部分（點數、現金…）照收的金額認列；查不到單價退回牌價時，
         牌價是整筆的總價，已經包含另一部分，要扣掉才不會算兩次 */
      var p2Amt=p2?p2.amt:0;
      var courseRev=useSe
        ?(sUnit?sUnit.amount+p2Amt:Math.max(courseList||course.amt,p2Amt))
        :course.amt;
      /* 堂數扣抵不算紅利（用堂數卡上課，沒有新收錢），跟畫面預覽算法要一致，
         不然客人看到的跟實際入帳的會不一樣 */
      var bonus=useSe?(p2?bonusOf(p2.amt-gs.p2):0)+bkSeBonus(payer,sUnit,useSe,old&&payer&&old.payerPhone===payer.phone?old.useSessions:0):bonusOf(course.amt-gs.course);
      if(payer){
        if(usePt){ await bkLedger(payer.phone,{type:"points",delta:-usePt,
          reason:"扣課"+tail,bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now}); await bkCache(payer.phone,"points",-usePt); }
        if(useSe){ await bkLedger(payer.phone,{type:"sessions",delta:-useSe,
          reason:"扣課"+tail,bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now}); await bkCache(payer.phone,"sessions",-useSe); }
        if(bonus){ await bkLedger(payer.phone,{type:"bonus",delta:bonus,
          reason:"扣課回饋"+tail,bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now}); await bkCache(payer.phone,"bonus",bonus); }
      }
      /* 拆付款：每一種方式各記一筆金額，方便每日登記分流。
         訂金不寫在這裡——它已經在收款那天記過一筆 deposits，
         寫兩次現金流就會多算一筆。 */
      var byWay={}; if(courseDue-gs.course)byWay[course.way]=(byWay[course.way]||0)+courseDue-gs.course;
      if(p2&&p2.due-gs.p2)byWay[p2.way]=(byWay[p2.way]||0)+p2.due-gs.p2;
      addons.forEach(function(a,i){ var n=(+a.amt||0)-(gs.addons[i]||0); if(n||!gs.total)byWay[a.way]=(byWay[a.way]||0)+n });
      if(gs.total)byWay.gift=gs.total;   /* 贈送金不是收錢，現金流不算（finance.js FN_NONCASH） */
      var addTotal=addons.reduce(function(s,a){return s+(+a.amt||0)},0);
      var total=course.amt+p2Amt+addTotal;
      var due=Math.max(0,total-depAmt);
      var dt=new Date(b.date.replace(/\//g,"-")+"T00:00:00");
      var addonTxt=addons.map(function(a){
        return bkAddonLabel(a)+" $"+(+a.amt||0).toLocaleString() }).join("、");
      var log={date:b.date,month:dt.getMonth()+1,day:dt.getDate(),dept:"4F",
        customer:(b.customer&&b.customer.name)||"",phone:ownPhone||b.memberPhone||"",
        payerPhone:payer?payer.phone:"",teacher:t,teachers:teachers.slice(),
        people:nAdult+nKid,adults:nAdult,kids:nKid,
        courseAmt:course.amt,coursePay:course.way,
        courseAmt2:p2Amt,coursePay2:p2?p2.way:"",
        addons:addons,addonTotal:addTotal,addonText:addonTxt,
        total:total,byWay:byWay,bonus:bonus,useGift:gs.total,
        depositAmt:depAmt,depositWay:depWay,depositLp:(depAmt&&bkDepState(b).lp)||null,due:due,
        courseRev:courseRev,sessionUnit:sUnit?sUnit.unit:0,sessionPlan:sUnit?sUnit.plan:"",
        /* 課程排行要按課名分組，所以拆成陣列存，不要只存一串文字 */
        courses:outItems.map(function(i){
          return {name:i.name||"",spec:i.spec||"",qty:+i.qty||1} }),
        items:outItems.map(function(i){return i.name}).join("、"),
        bookingId:id,at:now,voided:false};
      var logId="";
      try{ var r=await (await staffDb(salf("/deductions.json"),{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(log)})).json();
        logId=r&&r.name||""; }
      catch(e){ alert("扣課明細寫入每日登記失敗，但餘額已扣。請截圖告知：\n"+e.message) }

      var sumTxt=PAYWAYS.filter(function(p){return byWay[p.k]}).map(function(p){
        return p.n+" $"+byWay[p.k].toLocaleString() }).join("＋");
      if(gs.total)sumTxt=(sumTxt?sumTxt+"＋":"")+"🎁贈送金 $"+gs.total.toLocaleString();
      if(depAmt)sumTxt=(sumTxt?sumTxt+"　·　":"")+"訂金 "+bkDepWayName(depWay,bkDepState(b).lp)+" $"+depAmt.toLocaleString();
      var patch={attend:"in",status:"done",adults:nAdult,kids:nKid,people:nAdult+nKid,
        /* 核銷時改過課程就寫回預約單，卡片、月報、用料才會一致 */
        items:outItems,
        checkout:{courseAmt:course.amt,coursePay:course.way,
          courseAmt2:p2Amt,coursePay2:p2?p2.way:"",addons:addons,addonTotal:addTotal,
          addonText:addonTxt,total:total,byWay:byWay,usePoints:usePt,useSessions:useSe,bonus:bonus,
          useGift:gs.total,giftUses:giftUses,
          depositAmt:depAmt,depositWay:depWay,depositLp:(depAmt&&bkDepState(b).lp)||null,due:due,matPicks:picks,
          courseRev:courseRev,sessionUnit:sUnit?sUnit.unit:0,sessionPlan:sUnit?sUnit.plan:"",
          adults:nAdult,kids:nKid,
          teacher:t,teachers:teachers.slice(),
          payerPhone:payer?payer.phone:"",summary:sumTxt,logId:logId,at:now,
          /* teacher 是「誰教」，這個是「誰按核銷收款」——兩件事分開記，
             行政收銀出問題才查得到是哪個人按的，不會跟教課老師搞混。 */
          by:(typeof ME!=="undefined"&&ME&&ME.displayName)||""}};
      /* 自動比對到的會員，順手綁回預約單，下次不用再找 */
      if(autoMatched&&ownPhone)patch.memberPhone=ownPhone;
      await bkPatch("/bookings/"+id+".json",patch);
      /* ── 扣材料庫存 ──
         先把這筆預約的舊耗用整筆撤掉（修正核銷會重跑一次），
         再依「課程用料」扣課程材料、依加購項目扣加購材料。兩段都寫進 autoUsed，
         庫存盤點當天就會反映，不用等週一。 */
      var invMsg="";
      try{
        if(typeof releaseInvAutoUse==="function")releaseInvAutoUse(id,"flagship");
        /* 加購裡如果已經有畫布類的品項（例如客人升級大尺寸畫布另外收費），
           表示規格內附的那張畫布沒被用到，課程用料就不要重複扣同一類。
           2026-11-09 手打品名含「畫布」（訂做畫布，不進庫存）也算：標準畫布一樣沒用到。 */
        /* 2026-12-29 改成換幾張抵幾張：3 位裡 1 位換尺寸，另外 2 位的照扣 */
        var skipCats=invSwapSkips(addons,bkMatById);
        var r1=(typeof consumeInvForBooking==="function")
          ?consumeInvForBooking(id,b.date,outItems,picks,skipCats,"flagship"):{ok:[],miss:[]};   /* picks：畫面上「材料選擇」選的那一項，之前漏傳，一律扣第一個 */
        var r2=(typeof consumeInvForAddons==="function")
          ?consumeInvForAddons(id,b.date,addons,"flagship"):{ok:[],skip:[]};
        if(typeof save==="function")save();
        if(r1&&r1.miss&&r1.miss.length)
          invMsg+="這些課還沒建材料表，沒扣料："+r1.miss.join("、")+"\n";
        if(r2&&r2.skip&&r2.skip.length)
          invMsg+="這些加購是手打品名，沒扣庫存："+r2.skip.join("、")+"\n";
      }catch(e){ invMsg+="材料扣帳出錯："+e.message+"\n" }
      if(typeof renderInventory==="function")try{ renderInventory() }catch(e){}
      bkClose(); bkRefresh();
      if(window.renderDaily)try{ renderDaily() }catch(e){}
      if(invMsg)alert(invMsg.trim());
    }catch(e){
      alert("核銷失敗："+e.message+"\n請重新整理後確認餘額是否已變動。");
      btn.disabled=false; btn.textContent="確認核銷";
    }
  };
}

/* ══ 作廢核銷 ══
   把整筆核銷退回「未核銷」：點數／堂數回補、紅利收回、每日登記那筆標作廢、
   材料庫存整筆撤掉。預約本身留著，不會消失，隨時可以重新核銷。
   ledger 用反向沖銷留軌跡，不刪舊紀錄。 */
async function bkVoid(id){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  var c=b.checkout;
  if(!c){ alert("這筆還沒核銷，不用作廢。"); return }
  var lines=["確定作廢這筆核銷？","",
    b.date+"　"+esc(b.customer&&b.customer.name||"—")+"　$"+(+c.total||0).toLocaleString()];
  if(c.payerPhone){
    if(+c.usePoints)  lines.push("・回補點數 "+(+c.usePoints).toLocaleString());
    if(+c.useSessions)lines.push("・回補堂數 "+(+c.useSessions));
    if(+c.bonus)      lines.push("・收回紅利 "+(+c.bonus));
    if(+c.useGift)    lines.push("・退回贈送金 $"+(+c.useGift).toLocaleString());
  }
  lines.push("・已扣的材料整筆退回庫存");
  lines.push("・每日登記那筆標成作廢，不再計入營收與人次");
  lines.push("","預約單會保留，可以重新核銷。");
  if(!confirm(lines.join("\n")))return;
  try{
    var now=new Date().toISOString();
    if(c.payerPhone){
      if(+c.usePoints){ await bkLedger(c.payerPhone,{type:"points",delta:+c.usePoints,
        reason:"核銷作廢",bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now});
        await bkCache(c.payerPhone,"points",+c.usePoints) }
      if(+c.useSessions){ await bkLedger(c.payerPhone,{type:"sessions",delta:+c.useSessions,
        reason:"核銷作廢",bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now});
        await bkCache(c.payerPhone,"sessions",+c.useSessions) }
      if(+c.bonus){ await bkLedger(c.payerPhone,{type:"bonus",delta:-c.bonus,
        reason:"核銷作廢",bookingId:id,by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"admin",at:now});
        await bkCache(c.payerPhone,"bonus",-c.bonus) }
      if(c.giftUses&&c.giftUses.length){
        var gu=await staffApi("/staff/gift",{op:"undo",phone:c.payerPhone,uses:c.giftUses,reason:"核銷作廢"});
        if(!gu||!gu.ok)throw new Error((gu&&gu.error)||"贈送金退回失敗");
      }
    }
    if(c.logId)await staffDb(salf("/deductions/"+c.logId+".json"),{method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({voided:true,voidAt:now,voidReason:"作廢核銷"})});
    try{
      if(typeof releaseInvAutoUse==="function"){
        releaseInvAutoUse(id,"flagship");
        if(typeof save==="function")save();
        if(typeof renderInventory==="function")renderInventory();
      }
    }catch(e){}
    await bkPatch("/bookings/"+id+".json",
      {status:"new",checkout:null,voidedCheckout:Object.assign({},c,{voidedAt:now})});
    /* 每日明細與月報讀的是存檔過的當日營收快照，不是 deductions，
       所以作廢之後要主動叫它重算，否則數字會一直停在原地 */
    if(typeof recalcDayRevenue==="function")await recalcDayRevenue(b.date);
    bkRefresh();
    if(window.renderDaily)try{ renderDaily() }catch(e){}
  }catch(e){
    alert("作廢失敗："+e.message+"\n請重新整理後確認餘額是否已變動。");
  }
}

/* ══ 取消 ══ */
async function bkCancel(id){
  var b=bkList.filter(function(x){return x.id===id})[0]; if(!b)return;
  if(b.checkout&&!confirm("這筆已經核銷過，取消預約不會自動退還點數。\n請先用「修正核銷」處理餘額。仍要取消嗎？"))return;
  var bound=!!(b.line&&b.line.userId);
  if(!confirm("確定取消 "+((b.customer&&b.customer.name)||"這筆")+" 的預約？\n名額會立刻釋出。"+
     (bound?"":"\n這位客人沒綁 LINE，不會收到通知。")))return;
  var reason=prompt("取消原因（可留空，會顯示在客人的通知裡）","")||"";
  /* 現場臨時改時段、行政自己按錯這種，發通知只會讓客人緊張，所以問一句 */
  var tellHim=bound?confirm("要傳 LINE 通知告訴客人已取消嗎？\n按取消就只釋出名額，不發通知。"):false;
  try{ await bkPatch("/bookings/"+id+".json",{status:"cancelled",cancelledAt:new Date().toISOString(),cancelReason:reason}) }
  catch(e){ alert("取消沒有成功，預約還在："+e.message); return }
  if(bound&&tellHim)fetch(NOTIFY+"/notify/cancel",{method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify(Object.assign({},b,{reason:reason||undefined}))}).catch(function(){});
  bkRefresh();
}

/* ══ 固定時段（2026-10-03 老闆要求）══════════════════════
   有些學生每週固定同一天同一時段上課，跟「約下次」一次只約一堂不同：
   一次排好接下來最多一個月（4 次），每次預扣 800 點、最多 3,200 點。
   「預扣」是排的當下先檢查點數夠不夠、卡片標上「預扣」，點數照舊等
   核銷才真的扣（老闆選的做法），取消就不用退點，不會重複扣款。
   沒事先取消、當天沒來，一樣核銷扣 800 點。
   同一組存同一個 fixed.gid，每筆是獨立的預約，客人可以單獨取消其中一次。 */
var FIXED_PTS=800, FIXED_MAX=4;
function bkFixedDates(dateStr){
  var d0=new Date(String(dateStr).replace(/\//g,"-")+"T00:00:00"), out=[];
  for(var i=0;i<FIXED_MAX;i++){ var d=new Date(d0); d.setDate(d0.getDate()+7*i); out.push(ds(d)) }
  return out;
}
function bkFixedMsg(name,dates,slots){
  var wd=dates.length?WD[new Date(dates[0].replace(/\//g,"-")+"T00:00:00").getDay()]:"";
  var n=dates.length, tot=FIXED_PTS*n;
  return (name?name+" 您好！":"您好！")+"已為您保留固定上課時段：\n"+
    "每週"+wd+"　"+slots.join("、")+"\n"+
    "日期："+dates.map(function(x){ return x.slice(5) }).join("、")+"，共 "+n+" 次\n\n"+
    "📌 固定時段說明\n"+
    "・固定時段會先預扣點數，每次 "+FIXED_PTS+" 點，這次共 "+tot.toLocaleString()+" 點（最多一個月 "+FIXED_MAX+" 次、"+(FIXED_PTS*FIXED_MAX).toLocaleString()+" 點）。\n"+
    "・如需請假，請在上課前事先告知小編，或從 LINE 預約頁自行取消，取消的那次不扣點。\n"+
    "・沒有事先取消、當天未到課，該次仍會扣除 "+FIXED_PTS+" 點。\n"+
    "期待每週見到您！";
}
/* 別天的名額：bkSlotInfo 只看畫面那天的 bkList，這裡拿 bkLoad 留的整包預約來算 */
function bkSlotUsedOn(dateStr,slot){
  var all=(window.bkBookingsSnap&&window.bkBookingsSnap.all)||{};
  return Object.keys(all).reduce(function(s,k){ var b=all[k];
    if(!b||b.date!==dateStr||b.status==="cancelled"||b.status==="expired"||!bkHitsSlot(b,slot))return s;
    return s+(+b.people||0) },0);
}

/* ══ 手動登記（代客人預約）══ */
/* ══ 品項表單（兩店共用，2026-12-23 大熊：旗艦有的國圖要一模一樣）══
   選課程、件數、價別、大小、加購都在這裡，旗艦手動登記和國圖的登記／核銷呼叫同一份，改一次兩邊都改。
   o：store 哪一店（只列那店有開的尺寸）、tmpl 帶入的預約、keepAmt／total 沿用原本金額、repeat 約下次（照現價重算）、
      box／sum／add 三個元素 id、people()／phone()／date()／who() 讀表單、onSum(合計) 金額變動時通知。 */
function bkItemsUI(o){
  var tmpl=o.tmpl;
  var mItems=[], mItemsDirty=false;
  if(tmpl&&tmpl.items&&tmpl.items.length){
    tmpl.items.forEach(function(it){
      var ci=bkCourseIdx(it.name,it.spec,o.store);
      var qty=+it.qty||1, price=+it.price||0;
      mItems.push({ ci: ci>=0?String(ci):"", qty:qty, amt:bkPairTotal(price,+it.pair||0,qty),
                    hours:+it.hours||0,
                    qtyManual:true, amtManual:false,
                    lostName: ci<0 ? (it.name||"") : "",
                    addons:(it.addons||[]).map(function(a){var o={name:a.name,price:+a.price||0}; if(+a.qty>1){o.qty=+a.qty;o.unit=+a.unit||0} if(a.perHour)o.perHour=1; return o}) });
    });
  }
  if(!mItems.length) mItems.push({ ci:"", qty:0, amt:0, qtyManual:false, amtManual:false, lostName:"", addons:[] });
  /* 編輯既有預約時，金額以原本存的為準，不要被單價重算蓋掉。
     「約下次」則相反：故意不鎖，讓 mDraw 用目前的課程單價重算，
     不要沿用上一次可能已經過期的報價。 */
  if(o.keepAmt) mItems.forEach(function(r){ r.amtManual=true });
  if(o.keepAmt&&mItems.length===1) mItems[0].amt=o.total||mItems[0].amt;
  /* 約下次：品項套用上一筆選的課程，但金額用「現在」的單價重算，
     不要照抄上次存的舊金額（課程可能後來調過價）。mRowPrice／
     mAddonsTotal 是下面才宣告的 function，函式宣告會整段 hoist，
     這裡先呼叫沒問題。 */
  if(o.repeat) mItems.forEach(function(r){
    if(r.ci!=="")r.amt=mRowCourse(r)+mAddonsTotal(r);
  });

  function mPplNow(){
    return o.people();
  }
  /* 這位客人預設用哪個價（課程管理開著才有用）：有方案／點數堂數的會員 → 會員價；
     2026-10-25 起分兩類看：這一列是繪畫還是多媒材，之前上過同一類 → 原價，沒上過 → 初次體驗價；
     有會員檔案但系統裡沒有來店紀錄（7/30 以前的老客人）、還沒填電話 → 原價。每一列可以手動改。跟客人端 index.html 的 catStatus 同一條規則。 */
  function mAutoKind(r){
    var ph0=o.phone(), ph=bkNorm(ph0), who=o.who?o.who():null;
    if(!who&&bkMembers&&ph)who=bkMembers.filter(function(m){ return bkNorm(m.phone)===ph })[0]||null;
    if(who&&(+who.points>0||+who.sessions>0||+who.tkt>0))return "member";
    if(!ph&&!who)return "orig";                       /* 還沒填電話，先照原價，行政再改 */
    var pb={id:"",date:(o.date()||"").replace(/-/g,"/")||new Date(Date.now()+288e5).toISOString().slice(0,10).replace(/-/g,"/"),customer:{phone:ph0},memberPhone:""};
    var pv=[]; try{ pv=bkPastVisits(pb) }catch(e){}
    if(who&&!pv.length)return "orig";                 /* 有會員檔案、但查不到上過什麼 */
    var c=r&&r.ci!==""?bkCourses[+r.ci]:null;
    if(!c)return pv.length?"orig":"first";
    var g=bkItemGrp(c);
    return pv.some(function(v){ return (v.items||[]).some(function(i){ return bkItemGrp(i)===g }) })?"orig":"first";
  }
  var BK_KIND_NM={orig:"原價",member:"會員價",first:"初次體驗價"};
  function mKindOf(r){ return (r.kind&&r.kind!=="auto")?r.kind:mAutoKind(r) }
  function mRowPrice(r){
    if(r.ci==="")return 0;
    var c=bkCourses[+r.ci]; if(!c)return 0;
    /* 計時課的單價＝每小時 × 時數 */
    if(+c.hourly>0)return (+c.hourly)*(+r.hours||BK_HOUR_MIN);
    if(c.tiers)return +c.tiers[mKindOf(r)]||+c.price||0;
    return +c.price||0;
  }
  /* 認到會員／改了電話或日期以後，沒手動改過金額的列照新的價別重算 */
  function mReprice(){
    if(!bkCatLive||typeof mItems==="undefined"||!mItems)return;
    var any=false;
    mItems.forEach(function(r){
      if(r.ci!==""&&!r.amtManual&&(!r.kind||r.kind==="auto")){ r.amt=mRowCourse(r)+mAddonsTotal(r); any=true }
    });
    if(any)mDraw();
  }
  /* 這一列的課程費（不含加購）：有兩人價就每兩件算一次兩人價 */
  function mRowCourse(r){
    var c=r.ci===""?null:bkCourses[+r.ci];
    var pair=(c&&!(+c.hourly>0))?(+c.pair||0):0;
    var unit=mRowPrice(r);
    if(c&&c.tiers&&pair>=2*unit)pair=0;              /* 兩人價沒有比兩個單人價便宜就不套（跟客人端一樣） */
    return bkPairTotal(unit,pair,+r.qty||0);
  }
  /* 加購是一組客人加一次（不管幾位），不隨件數倍增，跟客人端算法一致 */
  /* 加購每一項存「這一項的總額」price（客人端、核銷加總都靠它）；有單價 unit 的（課程管理的加購）照
     單價 ×［每小時的乘小時數］× 數量 重算，改了小時數或數量會跟著變 */
  /* auto：急件照作品算，沒手動改過數量就跟著這一列的件數走 */
  function mAddonRecalc(r){
    (r.addons||[]).forEach(function(a){
      if(a&&a.auto)a.qty=Math.max(1,Math.min(a.max||1,+r.qty||1));
      if(a&&a.unit>0){
        var c=r.ci===""?null:bkCourses[+r.ci], hrs=(c&&+c.hourly>0)?(+r.hours||BK_HOUR_MIN):1;
        a.price=(+a.unit)*(a.perHour?hrs:1)*(+a.qty||1);
      }
    });
  }
  function mAddonsTotal(r){
    mAddonRecalc(r);
    return (r.addons||[]).reduce(function(s,a){return s+(+a.price||0)},0);
  }
  function mRecalc(){
    var t=0; mItems.forEach(function(r){ t+=+r.amt||0 });
    if(o.onSum)o.onSum(t);   /* 旗艦：換課程，「會排到哪區」跟著變 */
    var sum=document.getElementById(o.sum); if(!sum)return;
    var q=0, chosen=0;
    mItems.forEach(function(r){ q+=+r.qty||0; if(r.ci!=="")chosen++ });
    var ppl=mPplNow();
    if(!chosen&&mItems.length===1){ sum.innerHTML="不指定課程時，直接在右邊的金額欄手動填。"; return }
    /* 這個數字是「件數」不是「人數」。一個人畫一整天做三件作品
       就該填 3，用料也是照件數扣的。所以只有「件數比人數少」才
       值得提醒——那通常是漏填；件數多於人數是正常的。 */
    var h="品項合計 <b>"+q+"</b> 件・<b>$"+t.toLocaleString()+"</b>";
    if(mItems.length>1||q!==ppl){
      if(q<ppl)
        h+='　<span class="bk-full">現場有 '+ppl+' 位，但只填了 '+q+' 件，'+
           '少的那 '+(ppl-q)+' 位不會扣到用料</span>';
      else if(q>ppl)
        h+='　<span class="bk-cap">'+ppl+' 位做 '+q+' 件（用料扣 '+q+' 份）</span>';
      else
        h+='　<span class="bk-ok">'+ppl+' 位各一件</span>';
    }
    sum.innerHTML=h;
  }
  /* ══ 加購（2026-12-23）══ 跟客人預約頁同一套：加內容／急件，放同一個框。大小在 bkSizeHtml 選。
     加購價格一組客人算一次；可選數量的照數量算；急件預設跟著件數走。 */
  function mPriceAs(r,ci){ return mRowPrice(Object.assign({},r,{ci:String(ci)})) }
  function mUpgradeHtml(r,i,c){
    if(!c)return "";
    var ads=bkAddonsFor(c), btn='style="font-size:12.5px;padding:7px 11px"';
    if(!ads.length)return "";
    var sec=[["size","⬆ 加大尺寸"],["extra","➕ 加內容"],["rush","⚡ 急件"]].map(function(k){
      var h="";
      h+=ads.map(function(a,ai){
        if((a.kind||"extra")!==k[0])return "";
        var cur=(r.addons||[]).filter(function(x){return x.name===a.name})[0], on=!!cur, mx=a.maxQty||1;
        return '<button type="button" class="bk-way'+(on?' on':'')+'" title="'+esc(a.desc||"")+'" data-addon-i="'+i+'" data-addon-ai="'+ai+'" '+btn+'>'+
          esc(a.name)+'　+$'+a.price.toLocaleString()+(a.unit==="hour"?'／小時':'')+(mx>1?(k[0]==="rush"?'／件':'／個'):'')+'</button>'+
          (on&&mx>1
            ? '<span style="display:inline-flex;align-items:center;gap:4px;font-size:12.5px">數量'+
              '<button type="button" class="bk-way" data-aq-i="'+i+'" data-aq-ai="'+ai+'" data-d="-1" style="padding:3px 9px">−</button><b'+(cur.auto?' data-aqn="'+i+'"':'')+'>'+(+cur.qty||1)+'</b>'+
              '<button type="button" class="bk-way" data-aq-i="'+i+'" data-aq-ai="'+ai+'" data-d="1" style="padding:3px 9px">＋</button>'+
              (k[0]==="rush"?'件':'<span class="bk-cap">最多 '+mx+'</span>')+'</span>'
            : '');
      }).join("");
      return h?'<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:7px"><span style="flex:0 0 76px;font-size:12.5px">'+k[1]+'</span>'+h+'</div>':"";
    }).join("");
    return '<div class="bk-left bk-iinfo" style="margin-top:6px;padding:9px 11px;border:1px solid #E8C874;border-radius:9px;background:#FFFBF0"><b>加購</b>（客人有要才按，再按一次取消）'+sec+'</div>';
  }
  /* 已經勾的加購：新尺寸也有的留著（換成新尺寸的價），沒有的拿掉 */
  function mKeepAddons(r){
    var nl=bkAddonsFor(bkCourses[+r.ci]);
    r.addons=(r.addons||[]).filter(function(x){
      var a=nl.filter(function(y){return y.name===x.name})[0]; if(!a)return false;
      x.unit=a.price; x.perHour=a.unit==="hour"?1:0; return true });
  }
  function mDraw(){
    var box=document.getElementById(o.box); if(!box)return;
    /* 只有一列而且沒手動改過人數時，人數跟著大人＋小孩走 */
    if(mItems.length===1&&!mItems[0].qtyManual){
      mItems[0].qty=mPplNow()||1;
      if(mItems[0].ci!==""&&!mItems[0].amtManual)
        mItems[0].amt=mRowCourse(mItems[0])+mAddonsTotal(mItems[0]);
    }
    box.innerHTML=mItems.map(function(r,i){
      var c=r.ci===""?null:bkCourses[+r.ci];
      var opts='<option value="">（不指定，手動填金額）</option>'+
        (r.lostName?'<option value="" selected>'+esc(r.lostName)+'（原資料，清單裡沒有）</option>':'')+
        bkCourseOptions(r.ci,o.store);
      return '<div class="bk-irow">'+
        '<select data-ir="'+i+'" data-f="ci">'+opts+'</select>'+
        '<input data-ir="'+i+'" data-f="qty" inputmode="numeric" value="'+(r.qty||0)+'" placeholder="件">'+
        '<input data-ir="'+i+'" data-f="amt" inputmode="numeric" value="'+(r.amt||"")+'" placeholder="小計">'+
        (mItems.length>1?'<button type="button" class="bk-idel" data-del="'+i+'">✕</button>':'<span class="bk-ipad"></span>')+
        '</div>'+
        /* 計時課才出現時數欄。金額＝每小時 × 時數 × 件數 */
        (c&&+c.hourly>0
          ? '<div class="bk-left bk-iinfo">上幾小時：'+
            '<input data-ir="'+i+'" data-f="hours" inputmode="numeric" style="width:64px;margin:0 6px" '+
            'value="'+(+r.hours||BK_HOUR_MIN)+'">小時　每小時 $'+(+c.hourly).toLocaleString()+
            '　佔 '+(+c.seats||1)+' 個位子</div>'
          : "")+
        (c&&c.tiers&&!c.early&&(c.tiers.member!==c.tiers.orig||c.tiers.first!==c.tiers.orig)
          ? '<div class="bk-left bk-iinfo">價別：<select data-ir="'+i+'" data-f="kind" style="margin:0 6px">'+
            '<option value="auto"'+((!r.kind||r.kind==="auto")?" selected":"")+'>自動（目前判斷：'+BK_KIND_NM[mAutoKind(r)]+'）</option>'+
            ["orig","member","first"].map(function(k){ return '<option value="'+k+'"'+(r.kind===k?" selected":"")+'>'+BK_KIND_NM[k]+' $'+(+c.tiers[k]).toLocaleString()+'</option>' }).join("")+
            '</select></div>':'')+
        (c?'<div class="bk-left bk-iinfo">單價 $'+mRowPrice(r).toLocaleString()+
            (+c.pair>0&&!(+c.hourly>0)?"・兩人 $"+(+c.pair).toLocaleString():"")+
            (c.dur?"　時長 "+esc(bkDurTxt(c.dur)):"")+
            (+c.seats>0&&!(+c.hourly>0)?"　佔 "+(+c.seats)+" 個位子":"")+'</div>':'')+
        bkSizeHtml(r.ci,o.store,"iz",i,function(ci){ return mPriceAs(r,ci) })+
        mUpgradeHtml(r,i,c);
    }).join("");

    box.querySelectorAll("select[data-f=ci]").forEach(function(el){
      el.onchange=function(){
        var r=mItems[+el.dataset.ir];
        r.ci=el.value; r.lostName=""; r.amtManual=false; mItemsDirty=true;
        r.addons=[]; /* 換課程，舊課程的加購清單對不上了 */
        if(!r.qty) r.qty=mItems.length===1?(mPplNow()||1):1;
        r.amt=mRowCourse(r)+mAddonsTotal(r);
        mDraw();
      };
    });
    /* 換尺寸：同價的金額不動，價錢不同的照新的算；加購照名稱對到新尺寸 */
    box.querySelectorAll("[data-iz]").forEach(function(el){
      el.onclick=function(){
        var r=mItems[+el.dataset.iz], p0=mRowPrice(r); r.ci=el.dataset.ci; r.lostName=""; mItemsDirty=true; mKeepAddons(r);
        if(mRowPrice(r)!==p0)r.amtManual=false;
        if(!r.amtManual)r.amt=mRowCourse(r)+mAddonsTotal(r);
        mDraw();
      };
    });
    box.querySelectorAll("select[data-f=kind]").forEach(function(el){
      el.onchange=function(){
        var r=mItems[+el.dataset.ir];
        r.kind=el.value; r.amtManual=false; mItemsDirty=true;
        r.amt=mRowCourse(r)+mAddonsTotal(r);
        mDraw();
      };
    });
    box.querySelectorAll("[data-aq-i]").forEach(function(el){
      el.onclick=function(){
        var r=mItems[+el.dataset.aqI], c=bkCourses[+r.ci], a=bkAddonsFor(c)[+el.dataset.aqAi];
        var cur=(r.addons||[]).filter(function(x){return x.name===a.name})[0]; if(!cur)return;
        cur.auto=0; if(!(cur.unit>0))cur.unit=a.price;   /* 存檔時只有 1 個的不會留單價，要補回來才算得對 */
        cur.qty=Math.max(1,Math.min(a.maxQty||1,(+cur.qty||1)+(+el.dataset.d)));
        mItemsDirty=true;
        if(!r.amtManual)r.amt=mRowCourse(r)+mAddonsTotal(r);
        mDraw();
      };
    });
    box.querySelectorAll("input[data-f=hours]").forEach(function(el){
      el.oninput=function(){
        var r=mItems[+el.dataset.ir];
        r.hours=Math.max(BK_HOUR_MIN,Math.min(BK_HOUR_MAX,+el.value||BK_HOUR_MIN));
        if(!r.amtManual)r.amt=mRowCourse(r)+mAddonsTotal(r);
        mItemsDirty=true; mRecalc();
        var ae=box.querySelector('input[data-f=amt][data-ir="'+el.dataset.ir+'"]');
        if(ae&&!r.amtManual)ae.value=r.amt||"";
      };
      el.onblur=function(){ mDraw() };
    });
    box.querySelectorAll("input[data-f=qty]").forEach(function(el){
      el.oninput=function(){
        var r=mItems[+el.dataset.ir];
        r.qty=+el.value||0; r.qtyManual=true; mItemsDirty=true;
        if(r.ci!==""&&!r.amtManual){
          r.amt=mRowCourse(r)+mAddonsTotal(r);
          var ae=box.querySelector('input[data-f=amt][data-ir="'+el.dataset.ir+'"]');
          if(ae)ae.value=r.amt||"";
        }
        mAddonRecalc(r);
        var an=box.querySelector('[data-aqn="'+el.dataset.ir+'"]'), au=(r.addons||[]).filter(function(x){return x.auto})[0];
        if(an&&au)an.textContent=au.qty;
        mRecalc();
      };
    });
    box.querySelectorAll("input[data-f=amt]").forEach(function(el){
      el.oninput=function(){
        var r=mItems[+el.dataset.ir];
        r.amt=+el.value||0; r.amtManual=true; mItemsDirty=true; mRecalc();
      };
    });
    box.querySelectorAll("[data-addon-i]").forEach(function(el){
      el.onclick=function(){
        var r=mItems[+el.dataset.addonI];
        var c=bkCourses[+r.ci];
        var a=bkAddonsFor(c)[+el.dataset.addonAi];
        r.addons=r.addons||[];
        var idx=r.addons.findIndex(function(x){return x.name===a.name});
        if(idx>=0)r.addons.splice(idx,1);
        else r.addons.push(a.unit==="hour"||(a.maxQty||1)>1?{name:a.name,price:a.price,qty:1,unit:a.price,perHour:a.unit==="hour"?1:0,auto:a.kind==="rush"?1:0,max:a.maxQty||1}:{name:a.name,price:a.price});
        mItemsDirty=true;
        if(!r.amtManual)r.amt=mRowCourse(r)+mAddonsTotal(r);
        mDraw();
      };
    });
    box.querySelectorAll("[data-del]").forEach(function(el){
      el.onclick=function(){
        mItems.splice(+el.dataset.del,1); mItemsDirty=true;
        if(!mItems.length)mItems.push({ci:"",qty:mPplNow()||1,amt:0,qtyManual:false,amtManual:false,lostName:"",addons:[]});
        mDraw();
      };
    });
    mRecalc();
  }
  document.getElementById(o.add).onclick=function(){
    mItemsDirty=true;
    /* 加第二列時，第一列的人數就得定下來，不然它還會跟著總人數跑 */
    if(mItems.length===1) mItems[0].qtyManual=true;
    mItems.push({ci:"",qty:1,amt:0,qtyManual:true,amtManual:false,lostName:"",addons:[]});
    mDraw();
  };
  function mItemsOut(){
    var out=[];
    mItems.forEach(function(r){
      if(r.ci==="")return;
      var c=bkCourses[+r.ci]; if(!c)return;
      var row={name:c.name,spec:c.spec,qty:+r.qty||1,price:mRowPrice(r)};
      if(c.tiers){ var kd=mKindOf(r); if(kd!=="orig"&&!c.early){ row.tier=kd; row.origPrice=+c.tiers.orig||0 } if(c.early){ row.early=1; row.origPrice=+c.origPrice||0 } }
      if(+c.pair>0&&!(+c.hourly>0))row.pair=+c.pair;
      if(+c.hourly>0)row.hours=+r.hours||BK_HOUR_MIN;
      if(+c.seats>0)row.seats=+c.seats;
      mAddonRecalc(r);
      if(r.addons&&r.addons.length)row.addons=r.addons.map(function(a){
        var o={name:a.name,price:+a.price||0}; if(+a.qty>1){ o.qty=+a.qty; o.unit=+a.unit||0 } if(a.perHour)o.perHour=1; return o });
      out.push(row);
    });
    /* 沒動過品項就別把原本的資料洗掉（「約下次」也一樣，套用來源那筆） */
    if(!out.length&&tmpl&&!mItemsDirty)return tmpl.items||[];
    return out;
  }
  /* 國圖舊的預約只有一段文字和總額，差額補在第一列，合計才會等於原本的金額 */
  if(o.fit&&o.keepAmt){
    var had=0; mItems.forEach(function(r){ had+=+r.amt||0 });
    mItems[0].amt=(+mItems[0].amt||0)+(o.total||0)-had;
  }
  function mText(){
    return mItems.map(function(r){
      var c=r.ci===""?null:bkCourses[+r.ci]; if(!c)return r.lostName||"";
      var ad=(r.addons||[]).map(function(a){ return a.name+(+a.qty>1?"×"+a.qty:"") });
      return c.name+(c.spec?"（"+c.spec+"）":"")+"×"+(+r.qty||1)+(ad.length?"＋"+ad.join("＋"):"") }).filter(Boolean).join("、");
  }
  return { items:mItems, text:mText, draw:mDraw, out:mItemsOut, reprice:mReprice, dirty:function(){ return mItemsDirty } };
}
/* 這個尺寸這間店有沒有開；讀舊試算表時沒有店別，一律當有 */
function bkInStore(c,k){ var v=(c&&c._row&&c._row.store)||(c&&c._row?"flagship":"both"); return !k||v==="both"||v===k }
/* 同一門課的所有尺寸，照價錢分成小／中／大（sizeGroups 在 catalog.js，跟課程管理、客人預約頁同一條規則）：點一下就換，用料跟著換 */
function bkSizes(ci,k){
  var c=ci===""||ci==null?null:bkCourses[+ci]; if(!c||!c.spec||+c.hourly>0||!c._row||c._row.tier)return [];
  var l=bkCourses.map(function(x,i){ return {x:x,i:i} }).filter(function(o){ return o.x.name===c.name&&o.x.spec&&o.x._row&&!o.x._row.tier&&(o.x===c||bkInStore(o.x,k)) });
  return l.length<2?[]:sizeGroups(l.map(function(o){ return Object.assign({},o.x._row,{_i:o.i,_c:o.x}) }));
}
/* 尺寸按鈕，時間不一樣的一起標出來；priceOf＝這位客人的價，沒給就用單價 */
function bkSizeHtml(ci,k,attr,i,priceOf){
  var gs=bkSizes(ci,k); if(!gs.length)return '';
  var all=[].concat.apply([],gs.map(function(g){ return g.rows })), diff=all.some(function(o){ return o._c.dur!==all[0]._c.dur }), one=gs.length<2;
  return '<div class="bk-left" style="margin:4px 0">'+(one?'尺寸（同價，可以直接換）':'大小（點一下就換）')+'</div>'+gs.map(function(g){
    return '<div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">'+(one?'':'<div style="flex:0 0 62px;font-size:13px;line-height:1.35">'+(g.name?'<b style="font-size:15px">'+g.name+'</b><br>':'')+'$'+(+(priceOf?priceOf(g.rows[0]._i):g.rows[0]._c.price)||0).toLocaleString()+'</div>')+
      '<div class="bk-ways" style="flex:1;min-width:0">'+g.rows.map(function(o){ return '<div class="bk-way'+(String(o._i)===String(ci)?" on":"")+'" data-'+attr+'="'+i+'" data-ci="'+o._i+'">'+esc(o._c.spec)+
        (diff&&o._c.dur?'<div style="font-size:12px;font-weight:400;opacity:.8">'+esc(bkDurTxt(o._c.dur))+'</div>':'')+'</div>' }).join("")+'</div></div>' }).join("");
}
/* 國圖以前只存「課名（尺寸）×2＋加購」這段文字，拆回品項；認不得的原樣留著 */
function bkTextItems(t,ppl){
  var out=[];
  String(t).split("、").forEach(function(s){
    s=s.trim(); if(!s)return;
    var m=s.match(/^(.*?)(?:\s*[×x]\s*(\d+))?\s*(?:＋(.*))?$/), nm=(m?m[1]:s).trim();
    var c=bkCourses.filter(function(x){ return x.label===nm })[0]||
      bkCourses.filter(function(x){ return x.name===nm&&(!x.spec||(x._row&&x._row.tier==="base")) })[0]||
      bkCourses.filter(function(x){ return x.name===nm })[0];
    var last=out[out.length-1], ad=function(c0,l){ return bkAddonsFor(c0).filter(function(a){ return l.indexOf(a.name)>=0 }).map(function(a){ return {name:a.name,price:a.price} }) };
    if(!c&&last&&last._c&&ad(last._c,[nm]).length){ last.addons=last.addons.concat(ad(last._c,[nm])); return }   /* 加購也是用「、」隔開的 */
    out.push({name:c?c.name:s,spec:c?c.spec:"",qty:m&&m[2]?+m[2]:0,price:0,addons:c&&m&&m[3]?ad(c,m[3].split("＋")):[],_c:c});
  });
  out.forEach(function(x){ if(!x.qty)x.qty=out.length===1?(ppl||1):1; delete x._c });
  return out;
}
function bkDurTxt(d){ d=String(d||"").trim(); return /^[\d.\s~～-]+$/.test(d)&&d?d+" 小時":d }
async function bkManual(editId,repeatId,holdId){
  var mIt=null;
  /* 帶 editId 就是改一筆既有的。手動登記常常打錯人數或選錯時段，
     原本只能取消重開，客人的 LINE 通知會再發一次。 */
  var eb=editId?bkList.filter(function(x){return x.id===editId})[0]:null;
  if(editId&&!eb)return;
  /* 帶 repeatId 是「約下次」：不是改這一筆，是拿這一筆的內容開一張
     全新的登記表單（會重新發通知、會重新檢查名額），日期預設抓
     下週同一天，金額用目前的課程單價重算，避免用到舊報價。 */
  var rp=(!eb&&repeatId)?bkList.filter(function(x){return x.id===repeatId})[0]:null;
  if(repeatId&&!eb&&!rp)return;
  /* 帶 holdId 是「先收了訂金、現在才排時間」：資料從待約訂金帶進來，
     日期預設畫面正在看的那天，登記完訂金自動掛到這筆預約上。 */
  var hd=(!eb&&!rp&&holdId)?bkHolds.filter(function(x){return x.id===holdId})[0]:null;
  if(holdId&&!eb&&!rp&&!hd)return;
  var tmpl=eb||rp||(hd?{date:ds(bkDate),adults:(+hd.adults||0)||((+hd.kids||0)?0:1),kids:+hd.kids||0,
    customer:{name:hd.customer||"",phone:hd.phone||"",note:hd.note||""}}:null);
  var initDateIso=ds(bkDate).replace(/\//g,"-");
  if(tmpl){
    initDateIso=String(tmpl.date).replace(/\//g,"-");
    if(rp){
      var nd=new Date(initDateIso+"T00:00:00");
      nd.setDate(nd.getDate()+7);
      initDateIso=ds(nd).replace(/\//g,"-");
    }
  }
  /* ══ 表單順序（2026-09-22，大熊指定的順序）══════════════════
     截圖→姓名電話（打姓名或電話都會自動比對會員，不用另外找一個
     地方搜）→日期時段→課程→備註。課程／加購原本收合過，大熊說
     「這不用對折，直接大開就好」，改回一律展開；底下 qty/amt/addons
     那一整套 mDraw／mRecalc 邏輯完全沒動，只是外層不再包收合容器。 */
  bkSheet('<h3>'+(eb?"修改預約":(rp?"約下次上課":(hd?"排上課時間（已收訂金）":"手動登記預約")))+'</h3><div class="bk-sh2">'+
   (eb?"改完會直接覆蓋，不會重發通知":hd?"已收訂金 $"+(+hd.amount||0).toLocaleString()+"（"+esc(bkDepWayName(hd.way,bkLpOf(hd)))+"，"+esc(hd.date||"")+
     " 收），選好日期時段按登記，訂金會自動掛到這筆預約，核銷時扣抵":(rp?"已經帶入這筆的資料，日期先抓下週同一天，金額用目前課程價格重算，確認沒問題再送出":"代客人預約、現場加開"))+'</div>'+
   (eb||hd?'':'<div class="bk-f" id="mPhotoBox">'+
     '<label>📷 有客人的對話截圖嗎？上傳試著自動抓姓名/電話/時段，上課內容會放進下面備註（選填，AI 抓完一定要再檢查一次）</label>'+
     '<input type="file" id="mPhotoInput" accept="image/*" style="font-size:13px">'+
     '<div id="mPhotoStatus" style="font-size:12.5px;margin-top:6px;color:var(--bkMute,#948e83)"></div></div>')+
   '<div class="bk-f2"><div class="bk-f"><label>姓名 *</label><input id="mName" value="'+
       esc(tmpl&&tmpl.customer&&tmpl.customer.name||"")+'" autocomplete="off"></div>'+
     '<div class="bk-f"><label>電話</label><input id="mPhone" inputmode="tel" value="'+
       esc(tmpl&&tmpl.customer&&tmpl.customer.phone||"")+'"></div></div>'+
   '<div id="mNameHits"></div>'+
   '<div id="mPick"></div><div id="mMark"></div>'+
   '<div class="bk-f2"><div class="bk-f"><label>大人 *</label>'+
       '<input id="mAdult" inputmode="numeric" value="'+(tmpl?(+tmpl.adults||0):1)+'"></div>'+
     '<div class="bk-f"><label>小孩</label>'+
       '<input id="mKid" inputmode="numeric" value="'+(tmpl?(+tmpl.kids||0):0)+'"></div></div>'+
   '<input type="hidden" id="mPeople" value="1">'+
   '<div class="bk-f" id="mChildNameBox" style="display:'+((tmpl?(+tmpl.kids||0):0)>0?"":"none")+'">'+
     '<label>小朋友姓名（選填）</label><input id="mChildName" placeholder="方便老師點名、稱呼小朋友" value="'+
       esc(tmpl&&tmpl.customer&&tmpl.customer.childName||"")+'"></div>'+
   '<div class="bk-f2"><div class="bk-f"><label>日期</label>'+
       '<button type="button" id="mDateBtn" class="bk-datebtn"></button>'+
       '<input type="hidden" id="mDate" value="'+initDateIso+'"></div>'+
     '<div class="bk-f"><label>時段（可複選，畫一整天就多選幾個）</label>'+
       '<div class="bk-ways" id="mSlots"></div>'+
       '<div class="bk-f" id="mSlotOtherBox" style="display:none;margin-top:8px">'+
         '<input id="mSlotOther" placeholder="自訂時段，例如 09:00-13:00"></div>'+
       '<div class="bk-left" id="mLeft"></div></div></div>'+
   '<div id="mSeat"></div>'+
   (hd?'':'<div class="bk-f" id="mFixedBox"></div>')+
   '<div class="bk-f"><label>課程</label><div id="mItems"></div>'+
     '<button type="button" id="mAddItem" class="bk-additem">＋ 再加一門課</button>'+
     '<div class="bk-left" id="mItemSum"></div></div>'+
   '<div class="bk-f"><label>金額</label><input id="mAmt" inputmode="numeric" value="'+(eb?(+eb.total||0):"")+'">'+
     '<div class="bk-left">選課程後自動帶入，不選也能直接手打</div></div>'+
   (!hd&&(!eb||bkDepState(eb).s==="none"||(bkDepState(eb).s==="wait"&&eb.source==="manual"))
     ?'<div class="bk-f" id="mWaitBox"><label style="display:flex;gap:8px;align-items:center;cursor:pointer">'+
      '<input type="checkbox" id="mWaitDep" style="width:auto"'+(!eb||bkDepState(eb).s==="wait"?' checked':'')+'>'+
      '訂金 $'+DEPOSIT_AMT+' 還沒收（列入「待收訂金」提醒）</label>'+
      '<div class="bk-left">現場當場結帳的客人，取消勾選</div></div>':'')+
   '<div class="bk-f"><label>備註</label><textarea id="mNote" rows="2" placeholder="例：想畫自己的貓">'+
       esc(tmpl&&tmpl.customer&&tmpl.customer.note||"")+'</textarea></div>'+
   '<div class="bk-f"><label>🖼 客人想畫的圖（選填，最多 3 張）</label>'+
     '<input type="file" id="mRefInput" accept="image/*" multiple style="font-size:13px">'+
     '<div id="mRefList" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"></div></div>'+
   '<div class="bk-f" id="mNotifyBox"></div>'+
   '<div class="bk-act"><button class="bk-cancel" id="mX">取消</button>'+
     '<button class="bk-save" id="mOK">'+(eb?"儲存修改":"登記")+'</button>'+
     /* 收訂金只對「新登記」有意義——改既有預約通常訂金早就處理過了，
        混進編輯流程反而容易讓人搞混是要改訂金還是改預約內容。 */
     (eb||hd?"":'<button class="bk-save bk-save-gold" id="mOKDep">登記＋收訂金</button>')+
     '</div>');
  document.getElementById("mX").onclick=bkClose;
  /* 參考圖：refKeep＝這筆原本就有的網址，refNew＝這次新選的；預約存好才上傳 */
  var refKeep=(eb&&eb.refImages||[]).slice(), refNew=[], refDirty=false;
  function refDraw(){
    var box=document.getElementById("mRefList"); if(!box)return;
    box.innerHTML=refKeep.concat(refNew).map(function(u,i){
      return '<span style="position:relative;display:inline-block">'+
        '<img src="'+esc(bkMemoThumb(u))+'" alt="參考圖" style="width:72px;height:72px;object-fit:cover;border-radius:8px;display:block">'+
        '<button type="button" data-refx="'+i+'" aria-label="移除這張圖" style="position:absolute;top:-6px;right:-6px;width:22px;height:22px;border-radius:50%;border:0;background:#333;color:#fff">×</button></span>';
    }).join("");
    box.querySelectorAll("[data-refx]").forEach(function(el){ el.onclick=function(){
      var i=+el.dataset.refx;
      if(i<refKeep.length)refKeep.splice(i,1); else refNew.splice(i-refKeep.length,1);
      refDirty=true; refDraw();
    } });
  }
  refDraw();
  document.getElementById("mRefInput").onchange=async function(){
    var files=Array.prototype.slice.call(this.files); this.value="";
    for(var i=0;i<files.length;i++){
      if(refKeep.length+refNew.length>=3){ alert("最多 3 張"); break }
      try{ refNew.push(await shipCompress(files[i])); refDirty=true }catch(e){ alert(e.message) }
    }
    refDraw();
  };
  var picked=null, pickedUid=null;
  /* 這張表單已經確認過「要幫他預約」的電話。改既有預約時，原本那位不再問 */
  var markOk={};
  if(eb)[eb.memberPhone,eb.customer&&eb.customer.phone].forEach(function(p){ if(p)markOk[bkNorm(p)]=1 });

  /* 時段：可複選。有人一畫就是一整天，三個時段都要佔。 */
  var mSlots=tmpl?bkSlotsOf(tmpl):[];
  var extraSlots=mSlots.filter(function(x){ return SLOTS_MANUAL.indexOf(x)<0 });
  /* 編輯時如果真的改了日期或時段，「通知客人」預設不勾就太危險了——
     客人會像這次一樣，直到前一天提醒才第一次看到改過的時間，
     搞不清楚哪個才對。改動當下自動幫忙勾起來，備註、金額這種
     不影響時間的修改則不動，維持原本「不用每次都發通知」的設計。 */
  function mScheduleChanged(){
    if(!eb)return false;
    var d=(document.getElementById("mDate").value||"").replace(/-/g,"/");
    if(d&&d!==eb.date)return true;
    var orig=bkSortSlots(bkSlotsOf(eb)).join(",");
    var now=bkSortSlots(mSlots).join(",");
    return orig!==now;
  }
  function syncNotifyDefault(){
    var cb=document.getElementById("mNotify");
    if(cb&&mScheduleChanged())cb.checked=true;
  }
  /* 以前一次列出全部 12+1 個時段按鈕，客人講的通常就是表定的那 3～4 個
     （晚上有排才會有第 4 個），卻要在一排密密麻麻的按鈕裡找。改成預設
     只顯示當天實際排班的時段，半點加開那些收進「其他加開時段…」，
     點開才出現。已經選到的時段（例如編輯舊資料、或截圖猜到加開時段）
     一定要顯示出來，不能因為收合就讓人看不到自己選了什麼。 */
  var mShowAllSlots=false;
  function drawSlots(){
    var box=document.getElementById("mSlots"); if(!box)return;
    var d=(document.getElementById("mDate").value||"").replace(/-/g,"/");
    var primary=bkSlotsOn(d);
    var extra=SLOTS_MANUAL.concat(extraSlots).filter(function(x){ return primary.indexOf(x)<0 });
    extra=extra.filter(function(x,i){ return extra.indexOf(x)===i });
    var hasHiddenSelected=mSlots.some(function(x){ return primary.indexOf(x)<0 });
    var showAll=mShowAllSlots||hasHiddenSelected;
    var show=primary.concat(showAll?extra:[]);
    box.innerHTML=show.map(function(sl){
      return '<div class="bk-way'+(mSlots.indexOf(sl)>=0?" on":"")+'" data-sl="'+esc(sl)+'">'+
        esc(sl)+'</div>' }).join("")+
      (!showAll&&extra.length?'<div class="bk-way" data-moreslots="1">其他加開時段…</div>':"")+
      '<div class="bk-way" data-slother="1">自訂…</div>';
    box.querySelectorAll("[data-sl]").forEach(function(el){
      el.onclick=function(){
        var sl=el.dataset.sl, i=mSlots.indexOf(sl);
        if(i>=0)mSlots.splice(i,1); else mSlots.push(sl);
        mSlots=bkSortSlots(mSlots);
        drawSlots(); showLeft(); syncNotifyDefault(); drawFixed();
      } });
    var moreBtn=box.querySelector("[data-moreslots]");
    if(moreBtn)moreBtn.onclick=function(){ mShowAllSlots=true; drawSlots(); };
    box.querySelector("[data-slother]").onclick=function(){
      var b=document.getElementById("mSlotOtherBox");
      b.style.display=b.style.display==="none"?"":"none";
      if(b.style.display==="")document.getElementById("mSlotOther").focus();
    };
  }
  document.getElementById("mSlotOther").onchange=function(){
    var v=this.value.trim();
    if(!v)return;
    if(mSlots.indexOf(v)<0){ mSlots.push(v); mSlots=bkSortSlots(mSlots);
      extraSlots.push(v); }
    this.value="";
    document.getElementById("mSlotOtherBox").style.display="none";
    drawSlots(); showLeft(); syncNotifyDefault();
  };
  drawSlots();
  function showLeft(){
    var d=document.getElementById("mDate").value.replace(/-/g,"/");
    var el=document.getElementById("mLeft");
    drawSeat();
    if(!mSlots.length){ el.innerHTML='<span class="bk-cap">還沒選時段</span>'; return }
    var ppl=+document.getElementById("mPeople").value||1;
    /* 每個選到的時段各看一次。一整天的預約在每個時段都要佔位，
       只看第一格會以為還有空位。 */
    var seen={}, out=[];
    mSlots.forEach(function(sl){
      var base=bkBase(sl)||sl;
      if(seen[base])return; seen[base]=1;
      var s=bkSlotInfo(d,base,editId);
      /* 實際人數永遠擺第一位。老師現場可能已自行超收，
         行政若只記得表定數字會再加上去，容易一路加到爆。 */
      var line='<div style="margin-top:4px"><b>'+esc(base)+'</b>　'+
        (base!==sl?'<span class="bk-cap">（'+esc(sl)+' 加開，算這一場）</span>':"")+
        '<span class="bk-cnt">已預約 <b>'+s.used+'</b> 位</span>';
      if(s.cap>0){
        line+='<span class="bk-cap">上限 '+s.cap+'</span>';
        if(s.left<0)        line+='<span class="bk-full">超過 '+Math.abs(s.left)+' 位</span>';
        else if(s.left===0) line+='<span class="bk-full">已達上限，仍可加開</span>';
        else if(s.left<ppl) line+='<span class="bk-full">剩 '+s.left+' 位，這筆要 '+ppl+' 位</span>';
        else                line+='<span class="bk-ok">剩 '+s.left+' 位</span>';
      }else{
        line+='<span class="bk-cap">班表沒排老師，無上限</span>';
      }
      if(s.names.length)line+='<div class="bk-names">已約：'+s.names.map(esc).join("、")+'</div>';
      out.push(line+'</div>');
    });
    el.innerHTML=out.join("");
  }
  /* 座位：不選＝自動排。手動搬過座位的舊預約，打開時帶出原本那一區。
     沒點過按鈕就不寫 seatArea，改備註、金額不會動到原本排好的位子。 */
  var mSeat=(eb&&!eb.seatSplit&&eb.seatArea)||"", mSeatTouched=false;
  function drawSeat(){
    var box=document.getElementById("mSeat"); if(!box)return;
    var d=document.getElementById("mDate").value.replace(/-/g,"/");
    var ppl=+document.getElementById("mPeople").value||1;
    var bases=mSlots.map(function(sl){ return bkBase(sl)||sl }).filter(function(x,i,a){
      return a.indexOf(x)===i&&(SLOTS.indexOf(x)>=0||x===EVE_SLOT) });
    if(!bases.length){ box.innerHTML=""; return }
    box.innerHTML='<div class="bk-f"><label>座位（不選就自動排，再點一次取消）</label>'+bases.map(function(sl){
      var g=bkDayRows(d).filter(function(b){ return bkHitsSlot(b,sl)&&b.id!==editId });
      var areas=bkSeatAreasFrom(bkSeatCfg(d,sl));
      /* 選了區就把這筆一起算進去，看得到加上之後各區變怎樣 */
      var items=(mIt?mIt.items:[]).map(function(x){
        var c=x.ci===""?null:bkCourses[+x.ci]; return {name:c?c.name:x.lostName||""} }).filter(function(x){ return x.name });
      var mine={id:"_new",people:ppl,items:items,seatArea:mSeat};
      var res=bkSeatAssign(g.concat(mine),areas), auto=res.placements._new[0].area;
      var r=mSeat?res:bkSeatAssign(g,areas);
      return '<div class="bk-left">'+esc(sl)+'　'+(mSeat?'加上這筆之後':'目前人數；不選的話這筆排到'+auto)+'</div>'+
        '<div class="bk-ways">'+areas.map(function(a){
          var n=r.counts[a.k]||0;
          return '<button type="button" class="bk-way'+(mSeat===a.k?" on":"")+'" aria-pressed="'+(mSeat===a.k)+'" data-seat="'+a.k+'">'+
            a.k+' <span'+(n>a.cap?' class="bk-full"':'')+'>'+n+'/'+a.cap+(n>a.cap?' 超過':'')+'</span></button>';
        }).join("")+'</div>';
    }).join("")+'</div>';
    box.querySelectorAll("[data-seat]").forEach(function(el){
      el.onclick=function(){ mSeat=mSeat===el.dataset.seat?"":el.dataset.seat; mSeatTouched=true; drawSeat() } });
  }
  document.getElementById("mDate").onchange=async function(){
    /* 換日期要重抓那天的預約才算得準 */
    var keep=bkDate; bkDate=new Date(this.value+"T00:00:00");
    await bkLoad(); bkDate=keep; drawSlots(); showLeft(); syncNotifyDefault(); drawFixed();
  };
  /* 日期欄改用整月月曆挑選（原生 <input type="date"> 的彈出視窗是瀏覽器
     自己畫的，網站的 CSS 完全套不上去，字體、對齊都調不動）。
     真正的值還是存在隱藏的 #mDate 裡，挑完日期後手動觸發它原本的
     onchange，其餘讀值/存檔的程式碼完全不用動。 */
  function syncDateBtn(){
    var v=document.getElementById("mDate").value;
    document.getElementById("mDateBtn").textContent=
      v?v.replace(/-/g,"/")+"　週"+WD[new Date(v+"T00:00:00").getDay()]:"選擇日期";
  }
  syncDateBtn();
  document.getElementById("mDateBtn").onclick=function(){
    var md=document.getElementById("mDate");
    bkDayPop(this,md.value,function(iso){
      md.value=iso; syncDateBtn();
      if(md.onchange)md.onchange.call(md);
    });
  };
  function syncPpl(){
    var a=+document.getElementById("mAdult").value||0;
    var k=+document.getElementById("mKid").value||0;
    document.getElementById("mPeople").value=(a+k)||0;
    /* 沒有小孩就不用問小朋友姓名，隱藏起來畫面比較乾淨；
       欄位本身還留在畫面上（只是藏起來），存檔讀值不會撲空。 */
    var box=document.getElementById("mChildNameBox");
    if(box)box.style.display=k>0?"":"none";
    showLeft(); if(mIt)mIt.draw();
  }
  document.getElementById("mAdult").oninput=syncPpl;
  document.getElementById("mKid").oninput=syncPpl;
  /* 直接手動打電話（沒有走「找會員」搜尋）離開欄位時也查一次，
     不然這個客人就算早就綁過 LINE，系統也查不到。 */
  document.getElementById("mPhone").onchange=function(){ if(!picked)showNotify() };

  /* ══ 截圖自動填（2026-09-22）══════════════════════════════
     客人常常是在 LINE 上先把時段/姓名/電話都講完，行政卻還要重新
     照著螢幕一個字一個字打進表單。借用 inventory.js 已經在用的
     claudeOCR（同一支 Railway 後端 /api/ocr，剛加了 booking 模式），
     上傳那段對話截圖，AI 抓姓名/電話/日期/時段/人數回來預填。
     這只是「幫忙填」不是「自動送出」——填完人還是要按登記，
     AI 抓錯最壞情況就是多改幾個字，不會有錯的預約被悄悄建立。 */
  var photoInput=document.getElementById("mPhotoInput");
  if(photoInput)photoInput.onchange=async function(){
    var file=this.files&&this.files[0]; if(!file)return;
    var statusEl=document.getElementById("mPhotoStatus");
    statusEl.style.color="var(--bkGold,#c9a84c)"; statusEl.textContent="⏳ 辨識中…";
    try{
      var b64=await fileToOCRBase64(file);
      var j=await claudeOCR([b64],"booking");
      var b=j.booking||{};
      var filled=[];
      if(b.name){ document.getElementById("mName").value=b.name; filled.push("姓名") }
      if(b.phone){ document.getElementById("mPhone").value=b.phone; showNotify(); filled.push("電話") }
      if(b.date){
        var dEl=document.getElementById("mDate");
        dEl.value=b.date; syncDateBtn();
        if(dEl.onchange)await dEl.onchange.call(dEl);
      }
      if(b.adults!=null&&+b.adults>0)document.getElementById("mAdult").value=b.adults;
      if(b.kids!=null)document.getElementById("mKid").value=b.kids;
      syncPpl();
      if(b.note){ var noteEl=document.getElementById("mNote"); if(!noteEl.value)noteEl.value=b.note }
      var slotGuess=b.time?bkGuessSlot(b.time,(document.getElementById("mDate").value||"").replace(/-/g,"/")):null;
      if(slotGuess&&mSlots.indexOf(slotGuess)<0){ mSlots.push(slotGuess); mSlots=bkSortSlots(mSlots); filled.push("時段（猜的，請確認）") }
      drawSlots(); showLeft(); syncNotifyDefault();
      var msg=filled.length?("✅ 已帶入："+filled.join("、")):"⚠️ 這張截圖沒抓到明確的姓名/電話/時段，請手動填寫";
      if(b.time)msg+="　｜截圖原文時段：「"+b.time+"」，時段按鈕記得對一下";
      statusEl.style.color=filled.length?"var(--bkOk,#12805C)":"var(--bkRed,#C9453B)";
      statusEl.textContent=msg;
    }catch(err){
      statusEl.style.color="var(--bkRed,#C9453B)";
      statusEl.textContent="❌ 辨識失敗："+err.message+"，請手動填寫";
    }
  };

  /* 課程／班表／加購／會員清單五個來源互不相依，同時發出去等最慢的
     那個就好——這是打開「手動登記」表單最常被抱怨很慢的地方，客人
     電話/時段/姓名都講完了，卻要多等好幾百毫秒表單才跳出來。課程/
     班表/加購第二次以後都有快取，真正每次都要重打網路的只剩「舊
     方案單價」（已經另外加了快取）跟會員清單。會員清單併進來一起等，
     下面電話欄「打電話自動比對會員」才能一開表單就緒，不用等使用者
     打完電話那一刻才臨時再去抓一次名單。 */
  await Promise.all([bkLoadCourses(), bkLoadSched(), bkLoadTktPlans(), bkLoadAddons(), bkLoadMembers()]);

  /* ══ 品項清單（2026-08-09）══════════════════════════════
     一組客人一起來，各上各的課——三個人來，一個畫流動畫、
     兩個做透明框，本來只能選一種課，金額和用料都對不起來。

     為什麼不拆成三筆預約：他們是同一組、同一個時段、同一支
     電話。拆開的話那個時段的「預約組數」會變成 3，跟現場
     實際狀況對不上，客人也會收到三封通知。

     資料結構本來就撐得住——items 一直是陣列，核銷的課程排行、
     用料表 invRecipeGroups、扣庫存 consumeInvForBooking
     全部都是掃整個陣列。只有這張表單以前做不出第二列而已。
     所以下游一支都不用改。

     每一列：ci＝bkCourses 的索引（空字串＝不指定）、
             qty＝這門課幾個人、amt＝這一列的小計。
     只有一列的時候 qty 自動跟著大人＋小孩走，維持舊習慣；
     加到第二列就得自己填，畫面會比對合計對不對得起來。
     ═════════════════════════════════════════════════════ */
  /* 整套品項表單在 bkItemsUI，國圖的手動登記、核銷也用同一套（2026-12-23） */
  mIt=bkItemsUI({ store:"flagship", tmpl:tmpl, keepAmt:!!eb, total:eb?+eb.total||0:0, repeat:!!rp,
    box:"mItems", sum:"mItemSum", add:"mAddItem",
    people:function(){ return (+document.getElementById("mAdult").value||0)+(+document.getElementById("mKid").value||0) },
    phone:function(){ var el=document.getElementById("mPhone"); return (el&&el.value)||"" },
    date:function(){ var el=document.getElementById("mDate"); return (el&&el.value)||"" },
    who:function(){ return picked },
    onSum:function(t){ drawSeat(); var el=document.getElementById("mAmt"); if(el)el.value=t||"" } });
  mIt.draw();
  showLeft();

  /* 會員搜尋。bkLoadMembers() 已經併進上面那個 Promise.all 提早載入過了，
     這裡不用也不該再呼叫一次——它沒有快取旗標，再叫一次會整包重抓、
     白白浪費一次網路請求。 */
  /* 會員卡片渲染共用一份，「找會員」點選結果、「約下次」帶入來源會員、
     電話欄自動比對，三個地方以前各自複製一份一樣的 HTML，容易改一個
     忘記改另一個。 */
  /* 會員（還有點數、堂數或票券）不用收訂金，那一格和「登記＋收訂金」整個不出現 */
  function mIsMember(){
    var k=bkNorm(document.getElementById("mPhone").value);
    return bkPhoneIsMember(picked?picked.phone:(bkIndex[k]||(!k&&eb&&eb.memberPhone)||""));
  }
  function syncWaitDep(){
    var hide=mIsMember()?"none":"";
    ["mWaitBox","mOKDep"].forEach(function(i){ var el=document.getElementById(i); if(el)el.style.display=hide });
  }
  function renderPickCard(){
    syncWaitDep();
    if(mIt)mIt.reprice();
    document.getElementById("mPick").innerHTML=picked?
      '<div class="bk-info"><b>'+esc(picked.name||"（未填姓名）")+'</b> '+picked.phone+
      '<div>可用點數 <b>'+picked.points.toLocaleString()+'</b>　堂數 <b>'+picked.sessions+
      '</b>　紅利 <b>'+picked.bonus+'</b></div>'+
      (picked.name?"":'<div class="bk-warn">這位會員沒有姓名，請在下方補填，登記後會寫回會員檔案。</div>')+
      '</div>':"";
    drawFixed();
  }
  /* ── 固定時段 ── 表單日期就是第一次，往後每週同一天排到滿一個月 */
  var fixedOn=false, fixedOff={};
  function fixedPicked(){
    var d=(document.getElementById("mDate").value||"").replace(/-/g,"/");
    return bkFixedDates(d).filter(function(x,i){ return i===0||!fixedOff[x] });
  }
  function drawFixed(){
    var box=document.getElementById("mFixedBox"); if(!box)return;
    if(eb&&eb.fixed){
      box.innerHTML='<div class="bk-fxinfo">📌 這筆是固定時段 '+(+eb.fixed.i||1)+'/'+(+eb.fixed.n||1)+
        '（'+esc((eb.fixed.dates||[]).map(function(x){ return String(x).slice(5) }).join("、"))+
        '），每次預扣 '+(+eb.fixed.pts||FIXED_PTS)+' 點。這裡改只會改這一次。</div>';
      return;
    }
    if(!fixedOn){
      box.innerHTML='<button type="button" class="bk-fxbtn" id="mFixedOn">📌 固定時段（每週同一時段，最多一個月）</button>';
      document.getElementById("mFixedOn").onclick=function(){ fixedOn=true; drawFixed() };
      return;
    }
    var d=(document.getElementById("mDate").value||"").replace(/-/g,"/");
    var all=bkFixedDates(d), use=fixedPicked(), need=FIXED_PTS*use.length;
    var h='<div class="bk-fx"><div class="bk-fxhd"><b>📌 固定時段</b>'+
      '<button type="button" class="bk-fxx" id="mFixedOff">不要固定</button></div>'+
      '<div class="bk-left" style="margin:0 0 8px">每週'+WD[new Date(d.replace(/\//g,"-")+"T00:00:00").getDay()]+
      ' '+esc(mSlots.join("、")||"（先選時段）")+'，不要的那週點掉。第一次就是上面選的日期。</div>'+
      '<div class="bk-ways">'+all.map(function(x,i){
        return '<div class="bk-way'+(i===0||!fixedOff[x]?" on":"")+'" data-fx="'+x+'"'+(i===0?' style="cursor:default"':'')+'>'+
          x.slice(5)+'（'+WD[new Date(x.replace(/\//g,"-")+"T00:00:00").getDay()]+'）</div>' }).join("")+'</div>'+
      '<div style="margin-top:8px;font-size:14px">共 <b>'+use.length+'</b> 次，預扣 '+FIXED_PTS+' × '+use.length+
        ' = <b>'+need.toLocaleString()+'</b> 點</div>';
    /* 修改預約時 picked 是空的，用電話欄回頭找會員看點數 */
    var who=picked;
    if(!who&&bkMembers){
      var pk=bkNorm((document.getElementById("mPhone").value||"")||(eb&&eb.memberPhone)||"");
      who=pk?bkMembers.filter(function(m){ return bkNorm(m.phone)===pk })[0]:null;
    }
    if(who){
      h+=who.points>=need
        ?'<div class="bk-left">會員目前 '+who.points.toLocaleString()+' 點，夠用。點數等每次核銷才扣。</div>'
        :'<div class="bk-warn">⚠ 會員目前只有 '+who.points.toLocaleString()+' 點，不夠 '+need.toLocaleString()+' 點，記得請家長先儲值。</div>';
    }else{
      h+='<div class="bk-warn">⚠ 還沒配對到會員，查不到點數。請先打電話或姓名配對會員。</div>';
    }
    var msg=bkFixedMsg((document.getElementById("mName").value||"").trim(),use,mSlots);
    h+='<div class="bk-left" style="margin-top:10px">給家長的說明（有綁 LINE 會自動傳，沒綁可以複製去傳）：</div>'+
      '<pre class="bk-fxmsg" id="mFixedMsg">'+esc(msg)+'</pre>'+
      '<button type="button" class="bk-cancel" style="padding:5px 10px;font-size:12.5px" id="mFixedCopy">複製說明</button></div>';
    box.innerHTML=h;
    document.getElementById("mFixedOff").onclick=function(){ fixedOn=false; drawFixed() };
    document.getElementById("mFixedCopy").onclick=function(){ stCopy(document.getElementById("mFixedMsg").textContent) };
    box.querySelectorAll("[data-fx]").forEach(function(el,i){ if(i===0)return;
      el.onclick=function(){ fixedOff[el.dataset.fx]=!fixedOff[el.dataset.fx]; drawFixed() } });
  }
  drawFixed();
  if(eb)showNotify();
  /* 「約下次」：來源那筆如果有綁會員，直接比照「找會員」點選的結果，
     不用行政再手動搜一次同一個人。找不到（例如電話格式對不起來）
     就維持空白，行政自己搜。 */
  if(rp){
    var rpPhone=rp.memberPhone||(rp.customer&&rp.customer.phone)||"";
    var rpKey=bkNorm(rpPhone);
    var rpMatch=rpKey?bkMembers.filter(function(m){return bkNorm(m.phone)===rpKey})[0]:null;
    if(rpMatch){ picked=rpMatch; renderPickCard() }
    showNotify();
  }
  if(hd){ tryPhoneMatch(); showNotify() }
  /* ══ 電話自動比對會員（2026-09-22）══════════════════════════
     大熊指出：以前打電話欄跟「找會員」是兩條互不相通的路——直接把
     電話打進電話欄，系統完全不會去比對是不是舊會員，要另外點開
     「找會員」再打一次同一支電話才查得到。現在打電話欄滿一組完整
     手機格式，直接比照「找會員」點下去的效果：帶入姓名、顯示點數/
     堂數/紅利卡片、設定 picked。只在姓名欄還空著時才覆蓋姓名，
     行政已經手動打了別的姓名就不去動它，只顯示卡片讓人自己判斷。 */
  function tryPhoneMatch(){
    if(picked||!bkMembers)return;
    var key=bkNorm(document.getElementById("mPhone").value);
    if(!key)return;
    var hit=bkMembers.filter(function(m){ return bkNorm(m.phone)===key })[0];
    if(!hit)return;
    picked=hit;
    var nameEl=document.getElementById("mName");
    if(!nameEl.value.trim())nameEl.value=hit.name||"";
    renderPickCard();
    showNotify();
  }
  document.getElementById("mPhone").addEventListener("input",function(){
    if(picked&&bkNorm(this.value)!==bkNorm(picked.phone)){
      /* 已經比對到一個人之後又把電話改掉，舊的卡片跟 picked 要一起清掉，
         不然會變成「畫面顯示甲會員，實際存檔卻可能用了乙的電話」。 */
      picked=null; renderPickCard();
    }
    tryPhoneMatch();
    syncWaitDep();
    drawMark();
    if(mIt)mIt.reprice();
  });
  /* ══ 姓名欄直接搜會員（2026-09-22，取代原本另外收合的「找會員」）══
     大熊回報：打了姓名（例如「邱宗洲」）什麼都沒發生，還要另外點開
     一個收合區塊、把同一個名字再打一次才查得到，兩個欄位沒同步。
     改成姓名欄本身就是搜尋框：打兩個字以上直接查、列出候選人點選，
     跟電話欄自動比對是同一套邏輯（共用 renderPickCard()），姓名/電話
     不管先填哪一個都查得到，不用再另外找一個地方搜第二次。
     只在還沒 picked 的時候才搜——已經配對到人（不管是點名字候選、
     還是電話欄自動比對成功）之後，繼續在姓名欄打字只是單純改名字，
     不該因為打字就把已經配對到的會員關係洗掉；真的要換人，改電話欄
     （電話欄自己會偵測「跟 picked 對不上」而清掉配對）比較準。 */
  function runNameSearch(){
    if(picked)return;
    var nameEl=document.getElementById("mName");
    var r=bkSearch(nameEl.value), h=document.getElementById("mNameHits");
    if(nameEl.value.trim().length<2){ h.innerHTML=""; return }
    h.innerHTML=r.length?r.map(function(m,i){
      return '<div class="bk-hit" data-i="'+i+'"><b>'+esc(m.name||"（未填姓名）")+'</b> '+m.phone+
        '<div class="bk-bal">點數 '+m.points.toLocaleString()+'　堂數 '+m.sessions+'　紅利 '+m.bonus+'</div></div>' }).join("")
      :'<div class="bk-hint">查無此人，可直接照打的繼續填，當新客人登記</div>';
    h.querySelectorAll("[data-i]").forEach(function(el){ el.onclick=function(){
      picked=r[+el.dataset.i];
      nameEl.value=picked.name;
      document.getElementById("mPhone").value=picked.phone;
      h.innerHTML="";
      renderPickCard();
      showNotify();
    } });
  }
  var nameEl=document.getElementById("mName");
  nameEl.addEventListener("input",runNameSearch);
  nameEl.addEventListener("input",function(){ if(fixedOn)drawFixed() });
  /* 有些來源（例如從 LINE 對話裡複製名字貼過來）貼上時不會照一般
     輸入觸發 input 事件，導致畫面看起來貼了名字卻沒有跳出點數，
     要行政再手動打一個字才會出現。貼上事件另外接一次，
     用 setTimeout 等瀏覽器真的把值塞進欄位後再查一次，兜底。 */
  nameEl.addEventListener("paste",function(){ setTimeout(runNameSearch,0) });
  /* 有標記的客人，登記當下就提醒，才來得及安排位子和老師 */
  function markKey(){ return bkNorm(picked?picked.phone:document.getElementById("mPhone").value||(eb&&eb.memberPhone)) }
  /* 留意／警告的客人要按過「確定預約」才算數：認出人的當下問一次，同一位不重複問；
     用 Esc 關掉或標記晚到沒問到的，送出時會再問。回傳可不可以繼續。 */
  function markAsk(){
    var key=markKey(), m=bkMarks[key], x=bkMarkKind(m);
    if(!x||x.k==="heart"||markOk[key])return Promise.resolve(true);
    if(document.querySelector(".bk-markask"))return Promise.resolve(false);
    return new Promise(function(done){
      var dl=document.createElement("dialog"); dl.className="bk-markask";
      dl.setAttribute("aria-labelledby","mkAskT");
      dl.innerHTML='<h3 id="mkAskT">這位客人比較特殊</h3>'+
        '<div class="bk-sh2">'+esc((picked&&picked.name)||document.getElementById("mName").value.trim()||"這位客人")+'　'+esc(key)+'</div>'+
        '<div class="bk-markbar mk-'+x.k+'">'+x.ic+' <b>'+x.n+'</b><div>'+esc(m.why||"")+'</div></div>'+
        '<p>確定要幫這位客人預約嗎？</p>'+
        '<div class="bk-act"><button type="button" class="bk-cancel" value="no">先不預約</button>'+
        '<button type="button" class="bk-save" value="ok">確定預約</button></div>';
      dl.querySelectorAll("button").forEach(function(bt){ bt.onclick=function(){ end(bt.value) } });
      /* 瀏覽器的 close 事件會晚到，可能關到下一張表單，所以按下去當場處理 */
      dl.oncancel=function(e){ e.preventDefault(); end("") };
      function end(v){
        dl.close(); dl.remove();
        if(v==="ok")markOk[key]=1;
        if(v==="no")bkClose();
        done(v==="ok");
      }
      document.body.appendChild(dl); dl.showModal();
    });
  }
  function drawMark(){
    var m=bkMarks[markKey()]||(eb&&eb.mark);
    var x=bkMarkKind(m);
    document.getElementById("mMark").innerHTML=x?'<div class="bk-markbar mk-'+x.k+'">'+x.ic+' <b>'+x.n+'</b>　'+esc(m.why||"")+'</div>':"";
    markAsk();
  }
  drawMark();
  async function showNotify(){
    syncWaitDep();
    drawMark();
    var box=document.getElementById("mNotifyBox");
    /* 沒透過「找會員」點選、直接手動打電話的情況，以前完全不會查 LINE 綁定，
       這裡補上：沒有 picked 也沒有 eb 的話，就拿手動填的電話去查。 */
    var typedPhone=(document.getElementById("mPhone").value||"").trim();
    var ph=picked?picked.phone:(eb?(eb.memberPhone||(eb.customer&&eb.customer.phone)||""):typedPhone);
    if(!ph){
      box.innerHTML=eb?'<div class="bk-left">這筆沒有綁定會員，改完不會發通知。</div>':"";
      pickedUid=null; return;
    }
    var m=await bkMember(mbPhone(ph));
    pickedUid=(m&&m.lineUserId)||(eb&&eb.line&&eb.line.userId)||null;
    if(!pickedUid&&m)pickedUid=await staffMemberLine(mbPhone(ph))||null;
    if(!pickedUid){
      box.innerHTML='<div class="bk-warn">⚠ 這位會員還沒綁定 LINE，'+
        (eb?"改完":"登記後")+'不會收到通知。現場可以請他點下面的連結開一次就會自動綁定：'+
        '<div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">'+
        '<code style="font-size:12px;word-break:break-all">'+LIFF_LINK+'</code>'+
        '<button type="button" class="bk-cancel" style="padding:5px 10px;font-size:12.5px" '+
        'onclick="stCopy(\''+LIFF_LINK+'\')">複製連結</button>'+
        '</div></div>';
      return;
    }
    /* 修改預設不勾。客人已經收過一次確認，再收一封一樣格式的容易以為又多訂了一筆，
       真的改了日期時間才值得通知。 */
    box.innerHTML='<label style="display:flex;align-items:center;gap:7px;font-size:14.5px;color:#333">'+
      '<input type="checkbox" id="mNotify"'+(eb?"":" checked")+' style="width:16px;height:16px"> '+
      (eb?"儲存後傳 LINE 通知告訴客人改了":"登記後傳 LINE 通知給客人")+'</label>'+
      (eb?'<div class="bk-left">通知內容跟第一次預約的確認訊息一樣，會帶新的日期時段。</div>':"");
  }

  async function submitManual(alsoDeposit){
    var g=function(id){ return document.getElementById(id).value.trim() };
    var nA=+g("mAdult")||0, nK=+g("mKid")||0;
    document.getElementById("mPeople").value=nA+nK;
    if(!g("mName")||!(nA+nK)){ alert("姓名和人數必填"); return }
    if(!(await markAsk()))return;
    var ppl=nA+nK;
    var amt=+g("mAmt")||0;
    var outItems=mIt.out();
    if(outItems.length>1){
      var iq=outItems.reduce(function(a,x){ return a+(+x.qty||0) },0);
      /* 件數多於人數是正常的（一個人做好幾件），少於才可疑 */
      if(iq<ppl&&!confirm("現場有 "+ppl+" 位，但品項只填了 "+iq+" 件。\n\n"+
                          "用料是照件數扣的，少的那 "+(ppl-iq)+" 位不會扣到材料。\n確定要這樣存嗎？"))return;
    }
    var d=g("mDate").replace(/-/g,"/");
    /* 2026-10-22 擋日期：9/27 有三筆登記年份變成 2025（多半是截圖自動填猜錯年），
       排課板和名額都看不到，一個月後才發現。新登記不能選過去的日期；
       修改舊預約時，日期沒動就照舊可以存，有改日期才不能改到過去。
       年份只接受今年或明年，而且不能超過一年以後。
       2026-10-25 大熊要能補登（當天來不及登記的）：過去的日期不擋了，改成跳確認視窗把日期講清楚；
       60 天以前的再多提醒一次年份。 */
    var todayK=ds(new Date());
    if(!/^\d{4}\/\d{2}\/\d{2}$/.test(d)){ alert("請選上課日期"); return }
    var dY=+d.slice(0,4), nowY=+todayK.slice(0,4);
    var yearLater=new Date(); yearLater.setFullYear(yearLater.getFullYear()+1);
    var sameAsBefore=!!(eb&&d===eb.date);
    var yearAgo=new Date(); yearAgo.setFullYear(yearAgo.getFullYear()-1);
    if(!sameAsBefore&&(dY<nowY-1||dY>nowY+1||d>ds(yearLater)||d<ds(yearAgo))){
      alert("上課日期是 "+d+"，年份看起來不對。\n請重新選日期（截圖自動填的日期也要檢查年份）。"); return }
    if(d<todayK&&!sameAsBefore){
      var ago=Math.round((new Date(todayK.replace(/\//g,"-"))-new Date(d.replace(/\//g,"-")))/864e5);
      if(!confirm("上課日期 "+d+" 是 "+ago+" 天前（今天 "+todayK+"）。\n\n確定是要補登過去的預約嗎？"+
        (ago>60?"\n\n⚠ 已經超過兩個月，請再看一次年份對不對。":"")))return }
    if(!mSlots.length){ alert("請選時段"); return }
    var useSlots=bkSortSlots(mSlots);
    /* 每個時段都要檢查，一整天的預約在每一格都會佔位 */
    var warned={}, stop=false;
    useSlots.forEach(function(sl){
      if(stop)return;
      var sBase=bkBase(sl); if(!sBase||warned[sBase])return;
      warned[sBase]=1;
      var si=bkSlotInfo(d,sBase,editId);
      /* 關閉預約只擋客人線上約，行政現場登記照樣可以，但先問一聲 */
      if(bkIsClosed(d,sBase)){
        if(!confirm(sBase+" 已經關閉線上預約（目前 "+si.used+" 位）。\n確定還是要登記這筆 "+ppl+" 位嗎？"))stop=true;
        return;
      }
      if(si.cap>0&&si.left<ppl&&
         !confirm(sBase+" 目前已預約 "+si.used+" 位，表定上限 "+si.cap+" 位。\n"+
                  "登記這筆 "+ppl+" 位之後會變成 "+(si.used+ppl)+" 位，超過表定。\n確定要登記嗎？"))stop=true;
      else if(si.cap<=0&&si.used>0&&
         !confirm(sBase+" 班表沒排老師，目前已預約 "+si.used+" 位。\n"+
                  "登記這筆 "+ppl+" 位之後會變成 "+(si.used+ppl)+" 位。\n確定要登記嗎？"))stop=true;
    });
    if(stop)return;
    /* 固定時段：只勾一次就等於一般預約，不另外標 */
    var fxDates=(fixedOn&&!(eb&&eb.fixed))?fixedPicked():[];
    if(fxDates.length<2)fxDates=[];
    if(fxDates.length){
      var fxWarn=[];
      fxDates.slice(1).forEach(function(dx){
        useSlots.forEach(function(sl){
          var sb=bkBase(sl); if(!sb)return;
          if(bkIsClosed(dx,sb)){ fxWarn.push(dx.slice(5)+" "+sb+" 已關閉線上預約"); return }
          var cap=bkCapOfSlot(dx,sb), used=bkSlotUsedOn(dx,sb);
          if(cap>0&&used+ppl>cap)fxWarn.push(dx.slice(5)+" "+sb+" 已約 "+used+" 位，上限 "+cap+" 位");
        });
      });
      if(!confirm("固定時段會一次登記 "+fxDates.length+" 次：\n"+
          fxDates.map(function(x){ return x.slice(5) }).join("、")+"　"+useSlots.join("、")+"\n"+
          "每次預扣 "+FIXED_PTS+" 點，共 "+(FIXED_PTS*fxDates.length).toLocaleString()+" 點（核銷時才扣）。"+
          (fxWarn.length?"\n\n⚠ 這幾天會超過名額：\n"+fxWarn.join("\n"):"")+
          "\n\n確定要登記嗎？"))return;
    }
    /* 佔位＝同一時刻佔掉多少空間，跟件數是兩件事。
       一個人畫一整天做三件，他在每個時段還是只佔一個位子。

       有標「佔位」的課用它的數字（一組不管幾個人）；
       剩下沒被那些課涵蓋的人，一人一位。
         地毯1件・1人          → 3
         地毯1件＋繪畫1件・2人  → 3 +(2-1) = 4
         繪畫3件・1人          → 0 + 1    = 1 */
    var seatSum=0, seatQty=0;
    outItems.forEach(function(it){
      if(+it.seats>0){ seatSum += +it.seats; seatQty += (+it.qty||0) }
    });
    var seats = seatSum + Math.max(0, ppl - seatQty);
    if(!seats)seats=ppl;
    var recHours=0;
    outItems.forEach(function(it){ if(+it.hours>recHours)recHours=+it.hours });

    var rec={date:d,
      /* slots 是完整清單；slot／slot2 保留前兩個，
         讓還沒改的報表、行事曆、通知卡片照樣讀得到 */
      slots:useSlots, slot:useSlots[0], slot2:useSlots[1]||"",
      people:ppl,adults:nA,kids:nK,seats:seats,hours:recHours,
      items:outItems,
      total:amt,
      customer:{name:g("mName"),phone:g("mPhone"),note:g("mNote"),childName:g("mChildName")},
      status:"new",source:"manual",ts:new Date().toISOString(),
      /* 哪位員工幫客人登記的——只在「新建」這筆時定案，編輯既有預約
         不該追認成編輯的人登記的，下面 eb 分支會把這欄刪掉再 PATCH。 */
      createdBy:(typeof ME!=="undefined"&&ME&&ME.displayName)||""};
    /* 現場登記常常是全新客人，不是每次都會從「找會員」點選既有會員。
       picked 是 null 的時候以前完全不會處理會員檔案——預約存進去了，
       但 /members/{phone} 從頭到尾沒建過，這個人等於不存在於會員系統，
       之後不管是客人自己用 LIFF 查點數/預約、還是行政再次搜尋，都會撲空。
       這裡用手動填的電話去查一次索引：查得到就接到既有會員身上，
       查不到、且電話格式看起來是合法手機號碼，就順手建一筆新會員。
       格式看起來不對（例如漏一碼）寧可不建，避免又製造一筆髒資料。 */
    var newMemberPhone=null;
    if(picked){
      rec.memberPhone=picked.phone;
    }else{
      var typedKey=bkNorm(g("mPhone"));
      if(/^09\d{8}$/.test(typedKey)){
        var existingKey=await bkFindPhone(typedKey);
        if(existingKey)rec.memberPhone=existingKey;
        else{ rec.memberPhone=typedKey; newMemberPhone=typedKey }
      }
    }
    if(mSeatTouched){ rec.seatArea=mSeat||null; rec.seatSplit=null }
    var wantNotify=document.getElementById("mNotify");
    if(pickedUid)rec.line={userId:pickedUid};
    var fxBase=null;
    if(fxDates.length){
      rec.fixed={gid:"fx"+Date.now().toString(36),n:fxDates.length,i:1,pts:FIXED_PTS,dates:fxDates};
      /* 後面幾週是全新的預約，要在下面 eb 分支刪掉 status/ts/createdBy 之前先留一份 */
      fxBase=JSON.parse(JSON.stringify(rec));
    }
    var btn=document.getElementById(alsoDeposit?"mOKDep":"mOK");
    var otherBtn=document.getElementById(alsoDeposit?"mOK":"mOKDep");
    var btnLabel=eb?"儲存修改":(alsoDeposit?"登記＋收訂金":"登記");
    btn.disabled=true; btn.textContent=eb?"儲存中…":"登記中…";
    if(otherBtn)otherBtn.disabled=true;
    /* 待收訂金：method 刻意用 "manual"，/cron/release 只放掉 linepay 的，這種不會被自動取消 */
    var wd=document.getElementById("mWaitDep");
    if(wd){
      var isMem=bkPhoneIsMember(rec.memberPhone||"")||mIsMember();
      var waitRec={method:"manual",name:"訂金",amount:DEPOSIT_AMT,status:"wait"};
      if(eb){
        var was=bkDepState(eb).s==="wait";
        if(wd.checked&&!was&&!isMem)rec.deposit=waitRec;
        else if(!wd.checked&&was)rec.deposit=null;
      }else if(wd.checked&&!fxDates.length&&!isMem)rec.deposit=waitRec;
    }
    var newId=null;
    try{
      if(eb){
        /* 用 PATCH 不用 PUT：核銷、訂金、報到那些欄位要留著，
           這裡只改行政填的那幾格。 */
        delete rec.status; delete rec.ts; delete rec.createdBy;
        rec.editedAt=new Date().toISOString();
        rec.editedBy=(typeof ME!=="undefined"&&ME&&ME.displayName)||"";
        /* 客人自己在網頁上約的那筆，原本存了 actualTime（實際上課時間，
           跟 slot 分開存是為了處理提早到館這種情況）。行政在這裡真的改了
           日期或時段，如果沒有順便清掉舊的 actualTime，它會一直卡著改之前
           的時間——確認通知跟前一天提醒兩邊讀時段都是 actualTime||slot 優先，
           畫面就會一直顯示改之前的舊時間，跟這次改的新時段對不起來，
           客人會搞不清楚哪個才是真的。日期或時段真的變了才清，
           只是改備註、金額這種不影響時間的，不動 actualTime。 */
        if(d!==eb.date||useSlots.join(",")!==bkSortSlots(bkSlotsOf(eb)).join(","))
          rec.actualTime=null;
        /* 2026-11-11：以前沒看資料庫有沒有收下，被拒絕（額度用完、規則改了、伺服器出錯）
           表單照樣關掉、看起來像存好了，其實沒存。沒成功就丟錯，讓下面跳「儲存失敗」、表單留著。 */
        var er=await bkPatch("/bookings/"+editId+".json",rec);
        if(!er.ok)throw new Error("資料庫沒有收下（"+er.status+"），這次修改沒有存進去");
      }else{
        bkMir.force=true;
        var pr0=await staffDb(bkf("/bookings.json"),{method:"POST",
          headers:{"Content-Type":"application/json"},body:JSON.stringify(rec)});
        var rr=null; try{ rr=await pr0.json() }catch(pe){}
        newId=rr&&rr.name;
        if(!pr0.ok||!newId)throw new Error("資料庫沒有收下（"+pr0.status+"），這筆預約沒有登記進去");
        if(hd&&newId){
          /* 把待約訂金掛到這筆預約上。預約本身已經存好了，這段失敗
             不能讓人以為整筆登記失敗，單獨警告、講清楚要手動補什麼。 */
          try{
            var now=new Date().toISOString(), who=(typeof ME!=="undefined"&&ME&&ME.displayName)||"";
            var r1=await bkPatch("/bookings/"+newId+"/deposit.json",{
              method:hd.way,name:bkWayName(hd.way),amount:+hd.amount||0,
              status:"paid",paidWay:hd.way,paidDate:hd.date,paidAt:hd.at||now,
              last5:hd.last5||"",lp:bkLpOf(hd)||null,by:hd.by||who,logId:hd.id});
            if(!r1.ok)throw new Error("HTTP "+r1.status);
            var r2=await staffDb(salf("/deposits/"+hd.id+".json"),{method:"PATCH",
              headers:{"Content-Type":"application/json"},
              body:JSON.stringify({bookingId:newId,classDate:d,slot:useSlots[0]||"",
                scheduledAt:now,scheduledBy:who})});
            if(!r2.ok)throw new Error("HTTP "+r2.status);
            bkHolds=bkHolds.filter(function(x){ return x.id!==hd.id });
          }catch(hdErr){
            alert("預約已經登記成功，但訂金沒有掛上去（"+hdErr.message+"）。\n"+
                  "請在這筆預約按「收訂金」手動補登 $"+(+hd.amount||0)+"，"+
                  "補完再把上面「待約訂金」那筆按「修改」→「作廢」，不然現金流會重複算。");
          }
        }
      }
      var refId=eb?editId:newId;
      if(refDirty&&refId){
        btn.textContent="圖片上傳中…";
        try{
          var rj=await staffApi("/staff/refimg",{bookingId:refId,keep:refKeep,images:refNew});
          if(!rj||!rj.ok)throw new Error((rj&&rj.error)||"沒有存成功");
        }catch(refErr){ alert("預約已經存好，但圖片沒有傳上去（"+refErr.message+"）。\n請在這筆預約按「修改」再放一次。") }
      }
      /* 固定時段後面幾週。第一筆已經存好了，後面失敗只警告，不當成整筆失敗 */
      var fxFail=[];
      for(var fi=1;fi<fxDates.length;fi++){
        try{
          bkMir.force=true;
          var fr=await staffDb(bkf("/bookings.json"),{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify(Object.assign({},fxBase,{date:fxDates[fi],ts:new Date().toISOString(),
              fixed:Object.assign({},fxBase.fixed,{i:fi+1})}))});
          if(!fr.ok)throw new Error("HTTP "+fr.status);
        }catch(fxErr){ fxFail.push(fxDates[fi].slice(5)) }
      }
      if(fxFail.length)alert("第一次已經登記好，但這幾週沒登記成功："+fxFail.join("、")+
        "\n請在那幾天用「手動登記」補登（不用再勾固定時段）。");
      /* 固定時段的說明一定要傳給家長（老闆要求），取代一般的預約確認，
         不然家長會同時收到一張確認加一張說明。沒綁 LINE 或沒送出去，
         下面會跳出說明文字讓行政複製去傳。 */
      var fxMsg=fxDates.length?bkFixedMsg(g("mName"),fxDates,useSlots):"", fxSent=false;
      if(fxDates.length&&pickedUid){
        try{
          var nr=await fetch(NOTIFY+"/notify/fixed",{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({line:{userId:pickedUid},name:g("mName"),dates:fxDates,slots:useSlots,
              items:outItems,people:ppl,pts:FIXED_PTS})});
          fxSent=nr.ok&&!!(await nr.json()).ok;
        }catch(nErr){}
      }else if(pickedUid&&wantNotify&&wantNotify.checked){
        fetch(NOTIFY+"/notify/booking",{method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify(Object.assign({},rec,{
            total:amt,
            deposit:{method:"other",name:"由小編為你登記",amount:0}
          }))}).catch(function(){});
      }
      /* 這裡失敗不能直接丟給外層 catch——預約本身已經存成功了，
         不該讓行政以為整筆登記失敗。失敗只代表會員檔案沒補上姓名，
         要單獨警告，不然又會變成沒人知道的靜默失敗（跟以前 salaryData
         沒寫進 Firebase 同一種坑）。成功的話順便更新本機快取的
         picked.name，同一次頁面內馬上再搜這個人就找得到姓名。 */
      if(picked&&!picked.name&&g("mName")){
        try{
          var nameRes=await bkPatch("/members/"+picked.phone+".json",{name:g("mName")});
          if(!nameRes.ok)throw new Error("HTTP "+nameRes.status);
          picked.name=g("mName");
        }catch(nameErr){
          alert("預約已經登記成功，但姓名補寫回會員檔案失敗（"+nameErr.message+"）。\n"+
                "這位會員（電話 "+picked.phone+"）之後可能搜不到姓名，"+
                "請到「會員」分頁手動補上姓名：「"+g("mName")+"」。");
        }
      }
      /* 全新客人（沒有從「找會員」點選）：補建一筆會員檔案，
         欄位照抄 member.js 的 mbNewMember／mbSaveMember，
         這樣客人自己用 LIFF 查點數/預約、行政下次搜尋才找得到人。 */
      if(newMemberPhone&&g("mName")){
        try{
          var newRec={phone:newMemberPhone,name:g("mName"),note:"",
            createdAt:new Date().toISOString(),cache:{points:0,sessions:0,bonus:0}};
          var mkRes=await bkPatch("/members/"+newMemberPhone+".json",newRec);
          if(!mkRes.ok)throw new Error("HTTP "+mkRes.status);
          bkIndex[bkNorm(newMemberPhone)]=newMemberPhone;
          if(bkMembers)bkMembers.push({phone:newMemberPhone,name:g("mName"),points:0,sessions:0,bonus:0});
        }catch(mkErr){
          alert("預約已經登記成功，但幫這位新客人建會員檔案失敗（"+mkErr.message+"）。\n"+
                "這位客人（電話 "+newMemberPhone+"、姓名「"+g("mName")+"」）之後可能查不到自己的預約，"+
                "請到「會員」分頁用「＋新增會員」手動補建一筆。");
        }
      }
      bkClose();
      bkDate=new Date(d.replace(/\//g,"-")+"T00:00:00");
      /* 「登記＋收訂金」要等 bkRefresh 把這筆新預約重新抓進 bkList，
         bkDeposit(newId) 才查得到人——跟訂金分頁點單筆預約收訂金
         是同一支函式，不用另外寫一份收訂金邏輯。 */
      await bkRefresh();
      if(fxDates.length&&!fxSent){
        bkSheet('<h3>把固定時段說明傳給家長</h3><div class="bk-sh2">'+
          (pickedUid?"LINE 沒有傳送成功":"這位家長沒綁 LINE")+'，請複製下面這段，用 LINE 或簡訊傳給家長。</div>'+
          '<pre class="bk-fxmsg" id="fxMsgOut">'+esc(fxMsg)+'</pre>'+
          '<div class="bk-act"><button class="bk-cancel" id="fxMsgX">關閉</button>'+
          '<button class="bk-save" id="fxMsgCp">複製說明</button></div>');
        document.getElementById("fxMsgX").onclick=bkClose;
        document.getElementById("fxMsgCp").onclick=function(){ stCopy(fxMsg) };
      }else if(alsoDeposit&&newId)bkDeposit(newId);
    }catch(e){ alert((eb?"儲存":"登記")+"失敗："+e.message);
      btn.disabled=false; btn.textContent=btnLabel;
      if(otherBtn)otherBtn.disabled=false;
    }
  }
  document.getElementById("mOK").onclick=function(){ submitManual(false) };
  var mOKDepBtn=document.getElementById("mOKDep");
  if(mOKDepBtn)mOKDepBtn.onclick=function(){ submitManual(true) };
}

/* ── 樣式 ── */
var css=document.createElement("style");
css.textContent=
":root,#bkRoot{--bkNavy:#2b2926;--bkGold:#c9a84c;--bkInk:#2b2926;--bkMute:#948e83;"+
  "--bkLine:#ece7dc;--bkSoft:#f7f5f0;--bkOk:#12805C;--bkOkBg:#EAF6F1;--bkRed:#C9453B}"+
".bk-bar{display:flex;align-items:center;gap:8px;margin-bottom:18px}"+
".bk-nav{background:#fff;border:1px solid #e2ddd2;box-shadow:none;border-radius:8px;"+
  "width:38px;height:38px;font-size:18px;color:#6b665e;cursor:pointer;transition:.15s}"+
".bk-nav:hover{background:#f0ece2}"+
".bk-tdy{font-size:14.5px;width:auto;padding:0 15px;color:#a67c28;font-weight:600}"+
".bk-date{flex:1;text-align:center}"+
".bk-date b{font-size:19px;color:var(--bkInk);letter-spacing:.3px}"+
".bk-date span{font-size:13.5px;color:var(--bkMute);margin-left:6px}"+
".bk-stat{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:22px}"+
".bk-stat div{flex:1;min-width:84px;background:#fff;border:0;border-radius:14px;"+
  "padding:15px 10px;text-align:center;box-shadow:0 1px 3px rgba(43,41,38,.06)}"+
".bk-stat b{display:block;font-size:25px;font-weight:700;color:var(--bkNavy);line-height:1.15}"+
".bk-stat span{font-size:12.5px;color:var(--bkMute);margin-top:3px;display:block}"+
".bk-slot{margin-bottom:22px;border-radius:16px;padding:12px 12px 14px;"+
  "border-left:6px solid transparent}"+
/* 可開課老師計數卡 */
".bk-tcard>b{display:flex;align-items:center;justify-content:center;gap:9px}"+
".bk-tbtn{width:32px;height:32px;border-radius:8px;border:1px solid #e2ddd2;"+
  "background:#fff;color:#6b665e;font-size:16px;line-height:1;cursor:pointer;"+
  "font-family:inherit;transition:.15s;flex:0 0 auto;padding:0}"+
".bk-tbtn:hover{background:#fbf6e8;border-color:#c9a84c}"+
".bk-tbtn:active{transform:scale(.94)}"+
"#bkRoot .bk-stat .bk-tcard .bk-tnum{display:block!important;min-width:50px;"+
  "text-align:center;margin-top:0!important;font-size:26px!important;"+
  "font-weight:700!important;color:var(--bkNavy)!important;line-height:1.15!important;"+
  "font-variant-numeric:tabular-nums}"+
/* 超載警示 */
".bk-over{background:#FBEAE8;color:#C9453B;border-radius:12px;padding:12px 15px;"+
  "font-size:14.5px;line-height:1.6;margin-bottom:16px;font-weight:500}"+
".bk-add-top{margin:0 0 20px}"+
/* 新預約標籤、桌面通知授權提示 */
".bk-tag.new{background:#C9453B;color:#fff;font-weight:700}"+
".bk-tag.ai{background:#F1EBFB;color:#6B4EA6;font-weight:700}"+
".bk-notifbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;"+
  "background:#f3efe6;color:#6b665e;border-radius:12px;padding:11px 15px;"+
  "font-size:13.5px;line-height:1.5;margin-bottom:16px}"+
".bk-notifbar span{flex:1;min-width:180px}"+
".bk-notifbtn{background:#c9a84c;color:#2b2410;border:0;border-radius:6px;"+
  "padding:6px 14px;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit}"+
".bk-notifx{background:none;border:0;color:#948e83;font-size:15px;cursor:pointer;padding:0 4px}"+
".bk-cxbar{background:#FDECEA;border:1.5px solid #E7A39C;border-radius:12px;padding:12px 15px;"+
  "margin-bottom:16px;color:#8E2A22;font-size:13.5px;line-height:1.5}"+
".bk-cxh{font-weight:700;margin-bottom:6px}"+
".bk-cxrow{display:flex;align-items:center;gap:10px;padding:6px 0;border-top:1px dashed #F0C4BF}"+
".bk-cxrow span{flex:1;min-width:0}"+
".bk-cxrow small{display:block;color:#A8625B;font-size:12px}"+
".bk-cxok{flex:0 0 auto;background:#C9453B;color:#fff;border:0;border-radius:8px;"+
  "padding:6px 14px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}"+
".bk-hdbar{background:#FFF6E3;border:1.5px solid #E8C77A;border-radius:12px;padding:12px 15px;"+
  "margin-bottom:16px;color:#7A5410;font-size:13.5px;line-height:1.5}"+
".bk-hdh{font-weight:700;margin-bottom:6px}"+
".bk-hdrow{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px dashed #EBD29B}"+
".bk-hdrow span{flex:1;min-width:0}"+
".bk-hdrow small{display:block;color:#9A7433;font-size:12px}"+
".bk-hdgo,.bk-hdedit{flex:0 0 auto;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:600;"+
  "cursor:pointer;font-family:inherit}"+
".bk-hdgo{background:#c9a84c;color:#fff;border:0}"+
".bk-hdedit{background:#fff;color:#9A7433;border:1px solid #E8C77A}"+
".bk-addrow{display:flex;gap:8px;flex-wrap:wrap}"+
".bk-addrow .bk-add{flex:1 1 200px}"+
/* 一排只留一顆金色主按鈕，其他兩顆用白底框線 */
".bk-add.bk-add-hold{background:#fff;border-color:rgba(201,168,76,.6);color:#8a6a1f}"+
".bk-add.bk-add-hold:hover{background:#fbf6e8;border-color:#c9a84c;color:#8a6a1f}"+
".bk-add.bk-add-ship{background:#fff;border-color:#9CC9C1;color:#2F6B63}"+
".bk-add.bk-add-bb{background:#fff;border-color:#D9C48A;color:#7A5A12}"+
".bk-add.bk-add-bb:hover{background:#F4EEDD;border-color:#c9a84c;color:#7A5A12}"+
".bk-add.bk-add-ship:hover{background:#F4FAF9;border-color:#3E7C74;color:#2F6B63}"+
/* 寄送清單＋寄送彈窗。彈窗不在 #bkRoot 底下，顏色一律寫死，不用 var(--bk…) */
".bk-shbar{position:relative;background:#EAF4F2;border:1.5px solid #9CC9C1;border-radius:12px;padding:12px 15px;"+
  "margin-bottom:16px;color:#1F5A52;font-size:13.5px;line-height:1.5}"+
".bk-shbh{font-weight:700;margin-bottom:6px;padding-right:80px}"+
".bk-shhist{position:absolute;right:14px;top:12px;font-size:12.5px;color:#3E7C74;cursor:pointer;text-decoration:underline}"+
".bk-shhist2{color:#3E7C74;cursor:pointer;text-decoration:underline}"+
".bk-shsub{font-weight:600;padding:8px 0 4px;border-top:1px dashed #B9DAD4;cursor:pointer;user-select:none}"+
".bk-shrow{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px dashed #B9DAD4}"+
".bk-shrow span{flex:1;min-width:0}"+
".bk-shrow small{display:block;color:#4E7F78;font-size:12px}"+
".bk-shred{color:#C9453B}.bk-shtdy{color:#B7791F}.bk-shwhen{color:#4E7F78;font-size:12.5px}"+
".bk-shgo,.bk-shedit{flex:0 0 auto;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:600;"+
  "cursor:pointer;font-family:inherit}"+
".bk-shgo{background:#3E7C74;color:#fff;border:0}"+
".bk-shgo.bk-shok{background:#12805C}"+
".bk-shedit{background:#fff;color:#3E7C74;border:1px solid #9CC9C1}"+
".bk-b.shp{background:#fff;border-color:#9CC9C1;color:#2F6B63;font-weight:600}"+
".bk-b.shp.on{background:#EAF4F2;border-color:#3E7C74;color:#1F5A52}"+
".bk-b.mm{background:#fff;border-color:#D9C48A;color:#7A5A12;font-weight:600}"+
".bk-memo{margin-top:10px;background:#FFF9E8;border:1px solid #EBDDB0;border-radius:10px;padding:10px 12px}"+
".bk-memo-h{font-size:13px;font-weight:700;color:#7A5A12;margin-bottom:6px}"+
".bk-memo-i{display:flex;gap:10px;align-items:center;padding:6px 0}"+
".bk-memo-i+.bk-memo-i{border-top:1px dashed #EBDDB0}"+
".bk-memo-i img{width:64px;height:64px;object-fit:cover;border-radius:8px;cursor:pointer;flex:none;background:#f0ece2}"+
".bk-memo-t{flex:1;min-width:0;font-size:14.5px;color:#2b2926;line-height:1.5;word-break:break-word}"+
".bk-memo-t span{display:block;font-size:12.5px;color:#948e83;margin-top:2px}"+
".bk-memo-x{flex:none;background:#fff;border:1px solid #d0c9ba;border-radius:8px;padding:8px 10px;font-size:13px;color:#6b665e;cursor:pointer}"+
".bk-memo-pick{display:block;border:1.5px dashed #d0c9ba;border-radius:10px;padding:16px 12px;text-align:center;font-size:14.5px;color:#6b665e;cursor:pointer;margin-bottom:12px}"+
".bk-memo-ta{width:100%;box-sizing:border-box;border:1px solid #d0c9ba;border-radius:8px;padding:11px 12px;font:inherit;font-size:16px;color:#2b2926;resize:vertical}"+
".bk-memo-warn{background:#FBF6E8;border:1px solid #EBDDB0;border-radius:8px;padding:10px 12px;font-size:13.5px;color:#7A5A12;margin-bottom:12px}"+
/* 作品紀錄（2026-11-28）：卡片右下角最近作品、狀態三選一、作品履歷、待取作品 */
".bk-last{display:flex;align-items:center;gap:8px;margin:8px 0 0 auto;width:fit-content;max-width:100%;background:#F6F3EC;border:1px solid #E3DCCB;border-radius:10px;padding:5px 10px 5px 5px;cursor:pointer;font-size:13px;color:#4a463f}"+
".bk-last img,.bk-last i{width:40px;height:40px;object-fit:cover;border-radius:7px;flex:none;background:#ebe5d8;font-style:normal;display:flex;align-items:center;justify-content:center;font-size:18px}"+
".bk-last small{display:block;color:#8a8479;font-size:12px}"+
".bk-mk{display:flex;gap:8px;margin:4px 0 12px}"+
".bk-mk button{flex:1;background:#fff;border:1.5px solid #d0c9ba;border-radius:10px;padding:10px 4px;font:inherit;font-size:14px;color:#4a463f;cursor:pointer;line-height:1.5}"+
".bk-mk button.on{border-color:#B7791F;background:#FFF4DC;color:#7A4B00;font-weight:700}"+
".bk-mkeep{background:#FFF4DC;border:1px solid #EBD3A0;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:14px;color:#7A4B00}"+
".bk-mkeep input{font:inherit;font-size:16px;padding:4px 6px;border:1px solid #d0c9ba;border-radius:6px;margin-left:6px}"+
".bk-mkeep small{display:block;margin-top:4px;color:#9a7a3c;font-size:12px}"+
".bk-hist{max-height:60vh;overflow:auto;margin-bottom:8px}"+
".bk-mpics{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 2px}"+
".bk-mpics img,.bk-hrow .bk-mpics img{width:48px;height:48px;object-fit:cover;border-radius:7px;cursor:pointer;background:#f0ece2;flex:none}"+
".bk-mpics img.big,.bk-hrow .bk-mpics img.big{width:100%;height:auto;max-height:70vh;object-fit:contain}"+
".bk-mlink{display:inline-block;margin:6px 0 2px;font-size:13.5px;color:#1f3b63;text-decoration:underline;word-break:break-all}"+
".bk-mmgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}"+
".bk-mmgrid:empty{display:none}"+
".bk-mmcell{position:relative;aspect-ratio:1;border-radius:8px;overflow:hidden;background:#f0ece2}"+
".bk-mmcell img{width:100%;height:100%;object-fit:cover;display:block}"+
".bk-mmcell button{position:absolute;top:4px;right:4px;width:26px;height:26px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:17px;line-height:26px;padding:0;cursor:pointer}"+
".bk-mmlink{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d0c9ba;border-radius:10px;font-size:14.5px;margin-bottom:12px}"+
".bk-hrow{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px dashed #E3DCCB}"+
".bk-hrow:first-child{border-top:0}"+
".bk-hrow img,.bk-hrow i{width:64px;height:64px;object-fit:cover;border-radius:8px;flex:none;background:#f0ece2;cursor:pointer;font-style:normal;display:flex;align-items:center;justify-content:center;font-size:22px}"+
".bk-hrow img.big{width:100%;height:auto;max-height:70vh;object-fit:contain}"+
".bk-hrow:has(img.big){flex-direction:column}"+
".bk-hdel{color:#C9453B;font-size:12px;margin-left:4px}"+
".bk-pkbar{background:#FFF4DC;border:1.5px solid #E2BE73;border-radius:12px;padding:12px 15px;margin-bottom:12px;color:#5c4512}"+
".bk-pkh{font-weight:700;cursor:pointer}"+
".bk-pkh small{font-weight:400;font-size:12.5px;margin-left:8px;color:#8a6a2a}"+
".bk-pkrow{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px dashed #EBD3A0;margin-top:6px}"+
".bk-pkrow img{width:44px;height:44px;object-fit:cover;border-radius:7px;flex:none;cursor:pointer}"+
".bk-pkrow span{flex:1;min-width:0}"+
".bk-pkrow small{display:block;color:#8a6a2a;font-size:12px}"+
/* 今日排課上方四個方塊＋展開的清單（2026-11-29） */
".bk-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin-bottom:14px}"+
".bk-tmain{font:inherit;color:inherit;text-align:left;background:none;border:0;padding:12px 14px 11px;cursor:pointer;"+
  "display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;width:100%}"+
".bk-tadd{font:inherit;font-size:13px;font-weight:700;cursor:pointer;min-height:38px;border:0;border-top:1px dashed #E2D6BA;"+
  "background:#faf7f0;color:#6b5b40;border-radius:0 0 13px 13px}"+
".bk-tadd:hover{background:#f3ecdd}"+
".bk-barsp{flex:1}"+
"#bkRoot .bk-bar .bk-date{flex:none;text-align:left;white-space:nowrap}"+
".bk-topacts{display:flex;gap:8px;flex-wrap:wrap}"+
".bk-topacts .bk-add{width:auto;margin:0;padding:10px 18px;font-size:15px}"+
".bk-bar{flex-wrap:wrap}"+
"@media(max-width:1100px){.bk-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}"+
".bk-tile{position:relative;text-align:left;background:#fff;border:1px solid #ece7dc;border-radius:14px;"+
  "font-family:inherit;color:#2b2926;transition:.15s;"+
  "box-shadow:0 1px 2px rgba(43,41,38,.04);display:flex;flex-direction:column;gap:2px;min-width:0}"+
".bk-tile:hover{border-color:#d9c48a;box-shadow:0 4px 14px rgba(43,41,38,.08);transform:translateY(-1px)}"+
".bk-tlb{font-size:13px;color:#8a8479;font-weight:500;display:flex;align-items:center;gap:6px;white-space:nowrap}"+
".bk-tlb i{font-style:normal;font-size:15px}"+
".bk-tile .bk-tn{font-size:28px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums;letter-spacing:-.5px}"+
".bk-tile small{font-size:12px;color:#8a8479;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"+
".bk-tile.zero .bk-tn{color:#cfc9bd}.bk-tile.zero small{color:#bdb7ab}"+
".bk-tile.attn{border-color:#E8D49A;background:linear-gradient(180deg,#FFFCF3,#fff)}"+
".bk-tile.attn .bk-tn{color:#9A7020}"+
".bk-tile.warn{border-color:#EDB8B1;background:linear-gradient(180deg,#FFF6F4,#fff)}"+
".bk-tile.warn .bk-tn{color:#C9453B}.bk-tile.warn small{color:#C9453B}"+
".bk-tile.warn::after{content:'';position:absolute;top:12px;right:12px;width:8px;height:8px;border-radius:50%;"+
  "background:#C9453B;box-shadow:0 0 0 3px rgba(201,69,59,.15)}"+
".bk-tile.on{border-color:#2b2926;box-shadow:0 0 0 1px #2b2926,0 4px 14px rgba(43,41,38,.1)}"+
".bk-panel{background:#fff;border:1px solid #ece7dc;border-radius:14px;padding:4px 16px 8px;margin:-2px 0 16px;"+
  "box-shadow:0 4px 18px rgba(43,41,38,.06);font-size:13.5px;line-height:1.5;color:#2b2926}"+
".bk-ph{display:flex;align-items:center;gap:12px;padding:10px 0 8px;border-bottom:1px solid #f0ece2}"+
".bk-ph>b{flex:1;font-size:15px}"+
".bk-plink{font-size:12.5px;color:#3E7C74;cursor:pointer}"+
".bk-plink:hover{text-decoration:underline}"+
".bk-px{background:none;border:0;color:#948e83;font:inherit;font-size:12.5px;cursor:pointer;padding:4px 2px}"+
".bk-px:hover{color:#2b2926}"+
".bk-pb{max-height:420px;overflow:auto}"+
".bk-pempty{padding:18px 0;text-align:center;color:#b3ada3}"+
".bk-psec{font-size:12.5px;font-weight:700;color:#8a8479;letter-spacing:.3px;padding:12px 0 2px}"+
/* 原本各自一大條的橫幅，放進面板後拿掉外框、背景跟重複的標題 */
".bk-panel .bk-hdbar,.bk-panel .bk-shbar{background:none;border:0;padding:0;margin:0;color:inherit}"+
".bk-panel .bk-hdh,.bk-panel .bk-shhist{display:none}"+
".bk-panel .bk-shbh,.bk-panel .bk-shsub{font-size:12.5px;color:#8a8479;padding:12px 0 2px;border:0;margin:0}"+
".bk-panel .bk-hdrow,.bk-panel .bk-shrow,.bk-panel .bk-pkrow,.bk-prow{display:flex;align-items:center;gap:10px;"+
  "padding:9px 0;margin:0;border-top:1px solid #f3f0e9}"+
".bk-panel .bk-psec+.bk-pkrow,.bk-panel .bk-shbh+.bk-shrow,.bk-panel .bk-shsub+.bk-shrow{border-top:0}"+
".bk-panel .bk-hdrow:first-child,.bk-pb>.bk-prow:first-child{border-top:0}"+
".bk-panel .bk-hdrow small,.bk-panel .bk-shrow small,.bk-panel .bk-pkrow small,.bk-prow small{display:block;color:#948e83;font-size:12px}"+
".bk-prow>span:first-child{flex:1;min-width:0}"+
".bk-prow:hover{background:#faf8f3}"+
".bk-pgo{color:#c9c2b4;font-size:18px}"+
".bk-pkic{width:44px;height:44px;border-radius:7px;flex:none;background:#f3efe6;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:18px}"+
".bk-panel .bk-hdgo,.bk-panel .bk-shgo{background:#2b2926;color:#fff;border:0}"+
".bk-panel .bk-shgo.bk-shok{background:#12805C}"+
".bk-panel .bk-hdedit,.bk-panel .bk-shedit{background:#fff;color:#4a463f;border:1px solid #e2ddd2}"+
/* 卡片名字旁的作品標籤 */
".bk-tag.wk{background:#F3EFE6;color:#5c574e;cursor:pointer;font-weight:600}"+
".bk-tag.wk.rd{background:#FFF1D6;color:#8A5A00;box-shadow:inset 0 0 0 1px #E9C67A}"+
".bk-tag.wk:hover{filter:brightness(.96)}"+
".bk-memo-i img.big{width:100%;height:auto;max-height:70vh;object-fit:contain}"+
".bk-memo-i:has(img.big){flex-direction:column;align-items:stretch}"+
"@media(max-width:560px){.bk-tiles{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.bk-tiles>.bk-tile:last-child:nth-child(odd){grid-column:1/-1}"+
  ".bk-barsp{display:none}.bk-topacts{width:100%}.bk-topacts .bk-add{flex:1 1 auto;padding:10px 8px}"+
  ".bk-stat .bk-tcard{flex:1 1 calc(50% - 10px)}"+
  ".bk-tmain{padding:10px 12px}.bk-tile .bk-tn{font-size:24px}.bk-panel{padding:2px 12px 6px}}"+
".bk-shocr{display:block;text-align:center;padding:11px;border:1.5px dashed #9CC9C1;border-radius:10px;"+
  "color:#2F6B63;background:#F4FAF9;cursor:pointer;font-size:14.5px;margin-bottom:6px}"+
".bk-shmsg{font-size:12.5px;color:#948e83;min-height:4px;margin-bottom:10px}"+
".bk-shworks:empty{display:none}"+
".bk-shworks{margin:-6px 0 14px;padding:8px 10px;border:1px solid #EBD3A0;border-radius:10px;background:#FFFAF0}"+
".bk-shwh{font-size:12.5px;color:#8a6a2a;margin-bottom:4px}"+
".bk-shwk{display:flex;align-items:center;gap:9px;padding:7px 0;border-top:1px dashed #EBD3A0;cursor:pointer}"+
".bk-shwh+.bk-shwk{border-top:0}"+
".bk-shwk img,.bk-shwk i{width:44px;height:44px;object-fit:cover;border-radius:7px;flex:none;font-style:normal;"+
  "display:flex;align-items:center;justify-content:center;background:#fff;font-size:20px}"+
".bk-shwk span{flex:1;min-width:0;font-size:14px;color:#333}"+
".bk-shwk em{font-style:normal;font-size:12px;color:#948e83}"+
".bk-shwk small{display:block;color:#8a6a2a;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"+
".bk-shwkb{flex:none;font-size:13px;padding:6px 10px;border-radius:8px;background:#2F6B63;color:#fff}"+
".bk-shwk.on .bk-shwkb{background:#E6F2EF;color:#2F6B63}"+
".bk-shdate{display:flex;gap:6px;align-items:center;flex-wrap:wrap}"+
".bk-shdate input{flex:1 1 150px}"+
".bk-shdate span,.bk-shpadd{padding:8px 11px;border:1px solid #e2ddd2;border-radius:8px;font-size:13.5px;"+
  "cursor:pointer;color:#6b665e;background:#fbfaf6}"+
".bk-shfee input{margin-bottom:8px}"+
".bk-shpbtns{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}"+
".bk-shpadd{color:#2F6B63;border-color:#9CC9C1;background:#F4FAF9;font-weight:600}"+
".bk-shphotos{display:flex;gap:8px;flex-wrap:wrap}"+
".bk-shph{position:relative;width:96px}"+
".bk-shph img{width:96px;height:96px;object-fit:cover;border-radius:8px;display:block;cursor:zoom-in;border:1px solid #e2ddd2}"+
".bk-shph span{display:block;font-size:11.5px;color:#6b665e;text-align:center;margin-top:2px}"+
".bk-shph b{position:absolute;top:-6px;right:-6px;width:22px;height:22px;border-radius:50%;background:#C9453B;"+
  "color:#fff;font-size:14px;line-height:22px;text-align:center;cursor:pointer}"+
".bk-shbig{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.85);flex-direction:column;"+
  "align-items:center;justify-content:center;gap:10px;color:#fff;font-size:13px;cursor:zoom-out}"+
".bk-shbig img{max-width:94vw;max-height:84vh;border-radius:6px}"+
".bk-shsendbtn{background:#3E7C74 !important}"+
".bk-shhrow{display:flex;gap:10px;align-items:flex-start;padding:10px 4px;border-top:1px solid #ece7dc;cursor:pointer}"+
".bk-shhrow:hover{background:#faf7ef}"+
".bk-shhrow div{flex:1;min-width:0;font-size:14px;color:#2b2926}"+
".bk-shhrow small{display:block;color:#948e83;font-size:12px}"+
".bk-shst{flex:0 0 auto;font-size:12px;font-weight:600;border-radius:99px;padding:2px 9px;background:#f0ece2;color:#6b665e}"+
".bk-shst.pending{background:#FFF1D6;color:#8A6400}.bk-shst.shipped{background:#EAF4F2;color:#2F6B63}"+
".bk-shst.done{background:#E6F4EC;color:#12805C}"+
".bk-shfull{color:#C9453B;font-weight:600}"+
".bk-capbtn{margin-left:auto;flex:0 0 auto;font-size:12.5px;font-weight:500;color:#948e83;"+
  "border:1px solid #e2ddd2;border-radius:99px;padding:2px 10px;cursor:pointer}"+
".bk-capbtn:hover{color:#6b665e;border-color:#d0c9ba}"+
".bk-closebtn{margin-left:auto;flex:0 0 auto;font-size:12.5px;font-weight:600;color:#B23A30;"+
  "border:1px solid #F0C9C4;background:#fff;border-radius:99px;padding:2px 10px;cursor:pointer}"+
".bk-closebtn.on{color:#1F7A4D;border-color:#BFE0CC}"+
".bk-closebtn+.bk-capbtn{margin-left:6px}"+
"#bkRoot .bk-sbtns{display:flex;gap:6px;margin-left:auto}#bkRoot .bk-sbtns>span{margin-left:0}"+
".bk-tag.bk-closedtag{background:#C9453B;color:#fff;font-weight:700}"+
/* 班表設定月曆 */
".bk-mbtn{display:block;width:100%;margin:0 0 16px;padding:13px;border:1px solid #c9a84c;border-radius:11px;background:#f7f0de;"+
  "color:#6b5216;font-size:16px;font-weight:700;font-family:inherit;cursor:pointer}"+
".bk-mnav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}"+
".bk-mnav b{font-size:17px;color:#2b2926;white-space:nowrap}"+
".bk-mnav button{min-height:44px;padding:0 12px;border:1px solid #c9a84c;border-radius:9px;background:#f7f0de;color:#6b5216;font-size:15px;font-weight:700;font-family:inherit;cursor:pointer;white-space:nowrap}"+
".bk-mnav button:disabled{opacity:.35;cursor:default}"+
".bk-mh{font-size:16px;font-weight:700;color:#2b2926;margin:16px 0 4px}"+
".bk-mnote{font-size:13.5px;color:#7a746a;line-height:1.6}"+
".bk-mgrid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;margin-top:8px}"+
".bk-mgrid button,.bk-mquick button,.bk-mopts button{font-family:inherit;cursor:pointer;border:1px solid #e2ddd2;border-radius:9px;background:#fff;color:#2b2926;padding:0}"+
".bk-mgrid .bk-mw{min-height:36px;background:#f3f0ea;font-size:14px;color:#6b665e}"+
".bk-mgrid .bk-md{min-height:48px;font-size:16px;font-weight:600}"+
".bk-md small{display:block;font-size:12px;font-weight:400;color:#7a746a}"+
".bk-mgrid .bk-md:disabled{opacity:.35;cursor:default}"+
".bk-mgrid .bk-md.on,.bk-mopts button.on{background:#c9a84c;border-color:#c9a84c;color:#2b2410;font-weight:700}"+
".bk-md.on small{color:#4a3c14}"+
".bk-mquick{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-top:9px}"+
".bk-mquick button{min-height:42px;font-size:14px}"+
".bk-mlab{font-size:14px;font-weight:600;color:#2b2926;margin:12px 0 6px}"+
".bk-mopts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}"+
".bk-mopts button{min-height:44px;font-size:16px}"+
".bk-mgo{flex:2;padding:13px;border:0;border-radius:8px;background:#2b2926;color:#fff;font-size:16px;font-weight:700;font-family:inherit;cursor:pointer}"+
".bk-mgo:disabled{background:#d0c9ba;color:#6b665e;cursor:default}"+
".bk-cbar{display:flex;align-items:center;gap:10px;margin-bottom:16px}"+
".bk-ctitle{flex:1;text-align:center;font-size:19px;font-weight:700;color:#2b2926}"+
/* minmax(0,1fr) 不是 1fr：格子裡「20 位」這種文字有自己的最小寬度，
   單純 1fr 遇到 7 欄塞不下時，欄位會被撐大到超出整個格線的容器，
   多出來的欄位會直接溢到容器外面（在小尺寸的 bk-daypop 上很明顯，
   後面三欄整個跑出白色卡片，蓋到頁面其他地方去）。加 minmax(0,..)
   讓瀏覽器可以把欄位縮到比文字本身還窄，情願裁切或換行，也不會撐爆版面。 */
".bk-cgrid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:7px}"+
".bk-cwd{text-align:center;font-size:15px;color:#948e83;padding-bottom:4px}"+
".bk-mday{display:flex;flex-direction:column;align-items:center;justify-content:center;"+
  "gap:1px;aspect-ratio:1/1.12;border:1px solid #e2ddd2;border-radius:12px;"+
  "background:#fff;cursor:pointer;font-family:inherit;transition:.15s;padding:4px}"+
".bk-mday:hover{border-color:#c9a84c;background:#faf7ef}"+
".bk-mday .d{font-size:15px;color:#948e83}"+
".bk-mday .n{font-size:24px;font-weight:700;color:#2b2926;line-height:1.15}"+
".bk-mday .c{font-size:13.5px;color:#b3ada3}"+
".bk-mday.set{border-color:#c9a84c;border-width:2px;background:#f7f0de}"+
".bk-mday.off{background:#f3f0ea;opacity:.6}"+
".bk-mday.off .n{color:#948e83;font-size:20px}"+
".bk-mday.now .d{color:#a67c28;font-weight:700}"+
".bk-mday.void{border:1px dashed #ece7dc;background:transparent;cursor:default}"+
".bk-mday.void:hover{border-color:#ece7dc;background:transparent}"+
".bk-cfoot{margin-top:18px;font-size:13.5px;color:#948e83;line-height:1.8}"+
".bk-nopts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}"+
".bk-nopt{display:flex;flex-direction:column;align-items:center;gap:2px;padding:13px 4px;"+
  "border:1px solid #e2ddd2;border-radius:11px;background:#fff;cursor:pointer;"+
  "font-size:18px;font-weight:600;color:#2b2926;font-family:inherit;transition:.15s}"+
".bk-nopt:hover{border-color:#c9a84c;background:#faf7ef}"+
".bk-nopt small{font-size:12px;font-weight:400;color:#948e83}"+
".bk-nopt.on{background:#c9a84c;color:#2b2410;border-color:#c9a84c}"+
".bk-nopt.on small{color:#5a4a1c}"+
"@media(max-width:560px){.bk-cgrid{gap:4px}.bk-mday .n{font-size:21px}"+
  ".bk-mday .c{font-size:13px}.bk-nopts{grid-template-columns:repeat(3,1fr)}"+
  /* 2026-08-27：手機版座位表跟按鈕列以前用 flex-wrap 硬擠，
     4 個座位區、7 顆按鈕擠在窄螢幕上會擠成大小不一、東倒西歪的樣子。
     改用固定欄數的 grid，寬度平均分配，看起來才整齊。 */
  /* 2026-12-01：上面那兩行一直沒生效——檔案後面的 .bk-seat{display:flex} 寫在
     這段之後，同樣權重、後寫的贏，手機上還是 flex 硬擠成三欄，名字和「1位」被拆
     成兩行。加上 #bkRoot 提高權重，不管寫在哪裡都蓋得過。說明文字要橫跨兩欄。 */
  "#bkRoot .bk-seat{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}"+
  "#bkRoot .bk-seat-col{min-width:0}"+
  "#bkRoot .bk-seat-note{grid-column:1/-1}"+
  /* 上方數字卡：四張擠一排，每張只剩 84px，「$44,886」會凸出卡片、「本日核銷金額」
     斷成兩行。改成兩張一排，跟上面老師卡同寬。 */
  "#bkRoot .bk-stat>div{flex:1 1 calc(50% - 10px)}"+
  ".bk-btns{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}"+
  ".bk-b{min-width:0;padding:11px 4px;font-size:14px}"+
  ".bk-card{padding:14px}"+
  "}"+
".bk-slot.c0{background:#f1eee7;border-left-color:#d0c9ba}"+
".bk-slot.c1{background:#FAF1E4;border-left-color:#E2C293}"+
".bk-sh{position:sticky;top:0;z-index:5;font-size:26px;font-weight:800;color:#2b2926;"+
  "letter-spacing:.4px;margin:-12px -12px 6px;padding:12px 12px 12px 16px;"+
  "border:0;border-radius:16px 16px 0 0;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}"+
".bk-slot.c0>.bk-sh{background:#f1eee7}"+
".bk-slot.c1>.bk-sh{background:#FAF1E4}"+
".bk-sh span{font-weight:500;letter-spacing:0;font-size:15.5px;color:#7a746a}"+
".bk-card{background:#fff;border:0;border-radius:14px;padding:16px 17px;margin-top:10px;"+
  "box-shadow:0 1px 3px rgba(43,41,38,.06);transition:.15s}"+
".bk-card:hover{box-shadow:0 3px 10px rgba(43,41,38,.09)}"+
".bk-card.ok{background:#FBFDFC;box-shadow:0 1px 3px rgba(43,41,38,.06),inset 3px 0 0 var(--bkOk)}"+
".bk-card.wait{box-shadow:0 1px 3px rgba(43,41,38,.06),inset 3px 0 0 var(--bkGold)}"+
/* 收了訂金但還沒核銷：藍色。掃一眼就分得出誰完全還沒收到錢 */
".bk-card.dep{box-shadow:0 1px 3px rgba(43,41,38,.06),inset 3px 0 0 #4C6FB1}"+
".bk-seat{display:flex;gap:8px;margin-top:2px;flex-wrap:wrap;position:relative}"+
".bk-seat-toggle{width:100%;font-size:12.5px;color:#948e83;cursor:pointer;user-select:none;"+
  "display:flex;align-items:center;gap:4px;padding:2px 0 4px}"+
".bk-seat-toggle:hover{color:#6b665e}"+
".bk-seat-col{flex:1;min-width:110px;background:#fff;border-radius:12px;padding:9px;"+
  "box-shadow:0 1px 3px rgba(43,41,38,.06)}"+
".bk-seat-h{font-size:13.5px;font-weight:700;color:#2b2926;display:flex;justify-content:space-between;"+
  "margin-bottom:7px;padding-bottom:6px;border-bottom:1px solid #ece7dc}"+
".bk-seat-h span{font-weight:500;color:#948e83}"+
".bk-seat-h.over span{color:#C9453B;font-weight:700}"+
".bk-seat-list{min-height:40px;display:flex;flex-direction:column;gap:6px}"+
".bk-seat-chip{background:#f7f5f0;border:1.5px solid #e2ddd2;border-radius:9px;padding:6px 9px;"+
  "font-size:13px;font-weight:600;color:#2b2926;cursor:pointer;user-select:none;transition:.12s}"+
".bk-seat-chip:hover{border-color:#d0c9ba}"+
".bk-seat-chip small{display:block;font-weight:400;color:#948e83;font-size:11.5px;margin-top:1px}"+
".bk-seat-ppl{color:#C9453B;font-size:12px;white-space:nowrap}"+
".bk-seat-chip.picked{border-color:#c9a84c;background:#f7f0de;"+
  "box-shadow:0 0 0 2px rgba(201,168,76,.22)}"+
".bk-seat-col{cursor:default}"+
".bk-seat-note{width:100%;font-size:11.5px;color:#b3ada3;margin-top:2px}"+
".bk-seat-chip.split{border-style:dashed}"+
".bk-seat-split{float:right;cursor:pointer;opacity:.55;font-size:12px}"+
".bk-seat-split:hover{opacity:1}"+
".bk-split-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid #ece7dc}"+
".bk-split-row span{font-size:14px;color:#2b2926}"+
".bk-split-n{width:70px;padding:7px;border:1px solid #e2ddd2;border-radius:8px;font-size:14px;text-align:center}"+
".bk-b.dp,.bk-b.sp{border-color:rgba(201,168,76,.55);color:#8a6a1f;font-weight:600}"+
".bk-b.dp:hover,.bk-b.sp:hover{background:#fbf6e8;border-color:#c9a84c}"+
".bk-b.dp.done{background:#fff;border-color:rgba(61,155,106,.45);color:#2f7a52;font-weight:500}"+
".bk-who b{font-size:17px;color:var(--bkInk);font-weight:600}"+
".bk-who b.bk-nm{cursor:pointer}"+
".bk-who b.bk-nm:hover{text-decoration:underline}"+
".bk-childname{font-size:13.5px;color:var(--bkMute);font-weight:500;margin-left:2px}"+
".bk-tag{display:inline-block;font-size:12.5px;padding:2.5px 9px;border-radius:99px;"+
  "margin-left:6px;vertical-align:1.5px;font-weight:500}"+
".bk-tag.m{background:#f7f0de;color:#8a6a1f}"+
".bk-tag.nc{background:#E8F5EC;color:#1F7A4D}"+
".bk-tag.vp{background:#ece7dc;color:#6b665e;font-weight:600}"+
".bk-tag.vm{background:#FCEFC7;color:#7A5A00;font-weight:600}"+
".bk-tag .bk-rt{margin-left:6px;padding:0 6px;border-radius:99px;background:#C9453B;color:#fff}"+
".bk-tag.w{background:#FDF4E3;color:#8A6400}"+
".bk-tag.s{background:#f0ece2;color:#6b665e}"+
".bk-tag.fx{background:#EEF0FB;color:#3B4A8C;font-weight:600}"+
/* 固定時段區塊在彈窗裡，不在 #bkRoot 底下，顏色一律寫死 */
".bk-fxbtn{width:100%;padding:11px;border:1.5px dashed #6B7BC4;border-radius:10px;background:#F6F7FD;color:#3B4A8C;font-size:14.5px;font-weight:600;cursor:pointer}"+
".bk-fx{border:1.5px solid #C9CFEE;border-radius:12px;padding:12px 14px;background:#F8F9FE}"+
".bk-fxhd{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;color:#3B4A8C;font-size:15px}"+
".bk-fxx{border:0;background:none;color:#948e83;font-size:13px;cursor:pointer;text-decoration:underline}"+
".bk-fxmsg{white-space:pre-wrap;font-family:inherit;font-size:13px;line-height:1.6;background:#fff;border:1px solid #e2ddd2;border-radius:8px;padding:10px;margin:6px 0 8px;color:#333}"+
".bk-fxinfo{font-size:13.5px;color:#3B4A8C;background:#F6F7FD;border-radius:10px;padding:10px 12px}"+
/* 加開時段的實際時間。同一區裡混著 9:30 和 10:00 的人，要看得出來 */
".bk-tag.t{background:#f3efe6;color:#6b665e;font-variant-numeric:tabular-nums}"+
".bk-tag.sp{background:#FBE3D0;color:#A8480F;font-weight:700;font-variant-numeric:tabular-nums}"+
".bk-seat-odd{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:6px;background:#FBE3D0;color:#A8480F;font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums}"+
".bk-mgrp{margin-bottom:11px}"+
".bk-mgh{font-size:13.5px;font-weight:600;color:var(--bkInk);margin-bottom:6px;"+
  "display:flex;align-items:baseline;gap:7px}"+
".bk-mgh span{font-size:12.5px;font-weight:400;color:var(--bkMute)}"+
".bk-tag.d{background:var(--bkOkBg);color:var(--bkOk)}"+
".bk-sub{font-size:14.5px;color:var(--bkMute);margin-top:5px;line-height:1.6}"+
".bk-note{font-size:13.5px;color:#8A6400;margin-top:5px}"+
".bk-done{margin-top:12px;background:var(--bkOkBg);padding:11px 13px;border-radius:10px}"+
".bk-dhead{font-size:13.5px;font-weight:700;color:var(--bkOk);letter-spacing:.6px;"+
  "margin-bottom:7px;display:flex;justify-content:space-between}"+
".bk-dhead span{font-weight:500;color:#4F7A6A}"+
".bk-dline{display:flex;justify-content:space-between;font-size:14.5px;color:#3F5A50;padding:2.5px 0}"+
".bk-dline b{color:#1B5E48;font-weight:600}"+
".bk-dline.tot{border-top:1px solid #CFE6DC;margin-top:5px;padding-top:6px;font-weight:600}"+
".bk-dline.tot b{font-size:16px;color:var(--bkOk)}"+
".bk-dpay{font-size:12.5px;color:#6B8C7F;margin-top:7px}"+
".bk-btns{display:flex;gap:7px;margin-top:13px;flex-wrap:wrap}"+
/* 卡片按鈕照共用規則：白底灰框＝次要、金底＝主要（核銷）、紅框＝取消 */
".bk-b{flex:1;min-width:70px;min-height:38px;padding:8px 6px;font-size:14.5px;font-weight:500;background:#fff;"+
  "border:1px solid #e4dfd3;border-radius:10px;color:#5c574e;cursor:pointer;transition:.15s;font-family:inherit}"+
".bk-b:hover{border-color:#c9a84c;color:#a67c28;background:#fffcf4}"+
/* 已報到＝狀態不是動作，用綠色；一排裡金底只留給「核銷」 */
".bk-b.on{background:#EAF6F1;border-color:rgba(61,155,106,.45);color:#2f7a52;font-weight:600}"+
".bk-b.no{background:#f7f5f0;border-color:#e2ddd2;color:#b3ada3}"+
".bk-b.ck{background:#c9a84c;border-color:#c9a84c;color:#2b2410;font-weight:600}"+
".bk-b.ck:hover{background:#a67c28;border-color:#a67c28;color:#fff}"+
".bk-b.cx{background:#fff;border-color:#e8c9c5;color:#b5473a}"+
".bk-b.cx:hover{background:#fdf1ef;border-color:#d64545;color:#d64545}"+
".bk-add{width:100%;margin-top:18px;padding:13px;background:#c9a84c;color:#2b2410;"+
  "border:1px solid #c9a84c;border-radius:8px;font-size:15.5px;font-weight:600;cursor:pointer;"+
  "font-family:inherit;transition:.15s}"+
".bk-add:hover{background:#a67c28;border-color:#a67c28;color:#fff}"+
".bk-empty{text-align:center;color:#b3ada3;padding:44px 20px;font-size:14.5px}"+
".bk-mask{position:fixed;inset:0;background:rgba(28,26,22,.42);display:none;z-index:900;"+
  "align-items:flex-end;justify-content:center;backdrop-filter:blur(2px)}"+
".bk-mask.on{display:flex}"+
".bk-sheet{background:#fff;width:100%;max-width:560px;max-height:92vh;overflow:auto;"+
  "border-radius:20px 20px 0 0;padding:24px 20px 30px;box-shadow:0 -6px 28px rgba(43,41,38,.16)}"+
".bk-sheet h3{font-size:19px;color:#2b2926;margin:0 0 4px;font-weight:600}"+
".bk-sh2{font-size:14.5px;color:#948e83;margin-bottom:18px}"+
".bk-f{margin-bottom:14px}.bk-f2{display:flex;gap:10px}.bk-f2 .bk-f{flex:1}"+
".bk-f label{display:block;font-size:13.5px;color:#948e83;margin-bottom:6px;font-weight:500}"+
".bk-f input,.bk-f select,.bk-f textarea,#ckFind,#mFind{width:100%;padding:11px 13px;"+
  "border:1px solid #e2ddd2;border-radius:10px;font-size:16px;font-family:inherit;"+
  "box-sizing:border-box;background:#fbfaf6;transition:.15s;color:#2b2926}"+
".bk-f input:focus,.bk-f select:focus,.bk-f textarea:focus,#ckFind:focus,#mFind:focus{"+
  "outline:0;border-color:#c9a84c;background:#fff;box-shadow:0 0 0 3px rgba(201,168,76,.13)}"+
".bk-datebtn{width:100%;padding:11px 13px;border:1px solid #e2ddd2;border-radius:10px;"+
  "font-size:16px;font-family:inherit;box-sizing:border-box;background:#fbfaf6;color:#2b2926;"+
  "text-align:left;cursor:pointer;transition:.15s}"+
".bk-datebtn:hover{border-color:#c9a84c}"+
".bk-daypop{position:fixed;z-index:950;width:320px;max-width:calc(100vw - 24px);background:#fff;"+
  "border-radius:14px;box-shadow:0 10px 32px rgba(43,41,38,.24);border:1px solid #e2ddd2;"+
  "padding:14px;box-sizing:border-box;overflow:hidden}"+
/* 這個小彈窗塞不下跟整頁月曆（班表設定用）一樣大的字，這裡另外縮小，
   用 .bk-daypop 前綴限定範圍，不會動到共用的 .bk-cgrid/.bk-mday 樣式。
   手機螢幕窄，彈窗本身也會跟著 max-width 縮，7 欄一縮，文字不跟著
   縮小會直接爆版（這次「約下次」的月曆選日期在手機上跑版就是這樣）。 */
".bk-daypop .bk-cgrid{gap:4px}"+
".bk-daypop .bk-mday{padding:2px;gap:0}"+
".bk-daypop .bk-mday .d{font-size:11px}"+
".bk-daypop .bk-mday .n{font-size:16px}"+
".bk-daypop .bk-mday .c{font-size:9.5px}"+
".bk-daypop .bk-cwd{font-size:12px;padding-bottom:2px}"+
".bk-daypop .bk-ctitle{font-size:16px}"+
".bk-ways{display:flex;gap:8px;flex-wrap:wrap}"+
".bk-way{flex:1 1 30%;min-width:92px;text-align:center;padding:11px 5px;border:1px solid #e2ddd2;"+
  "border-radius:10px;background:#fbfaf6;font-size:14.5px;cursor:pointer;color:#6b665e;transition:.15s}"+
".bk-way:hover{border-color:#d0c9ba}"+
".bk-way.on{border-color:#c9a84c;background:#f7f0de;color:#2b2926;font-weight:600;"+
  "box-shadow:0 0 0 2px rgba(201,168,76,.18)}"+
".bk-way.dis{opacity:.3;pointer-events:none}"+
".bk-addon{display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap}"+
".bk-eve{position:absolute;right:5px;bottom:4px;font-size:10.5px;line-height:1;"+
  "background:#8a6a1f;color:#fff;padding:2px 5px;border-radius:5px}"+
".bk-mday{position:relative}"+
".bk-irow{display:flex;gap:6px;align-items:center;margin-bottom:7px}"+
".bk-irow>select{flex:1;min-width:0}"+
".bk-irow>input{width:64px;text-align:right}"+
".bk-irow>input[data-f=amt]{width:86px}"+
".bk-idel{width:30px;height:36px;border:1px solid #E3D6D4;border-radius:8px;"+
  "background:#fff;color:#C25E4A;cursor:pointer;font-size:14px;flex:none}"+
".bk-ipad{width:30px;flex:none}"+
".bk-iinfo{margin:-3px 0 9px}"+
".bk-additem{border:1px dashed #c9a84c;background:transparent;"+
  "color:#a67c28;border-radius:8px;padding:7px 12px;font-size:13.5px;"+
  "cursor:pointer;font-family:inherit;margin-bottom:6px}"+
".bk-addon .am{flex:2 1 132px}.bk-addon .an{flex:2 1 108px}.bk-addon .aq{flex:0 1 60px}"+
".bk-addon .av{flex:1 1 70px}.bk-addon .aw{flex:1 1 88px}"+
".bk-addon input,.bk-addon select{padding:8px;border:1px solid #e2ddd2;border-radius:7px;"+
  "font-size:14.5px;box-sizing:border-box;background:#fff;font-family:inherit}"+
".bk-nodeduct{flex-basis:100%;font-size:12.5px;color:#b3ada3;margin:-3px 0 0 2px}"+
".bk-b.vd{border-color:rgba(201,168,76,.55);color:#8a6a1f}"+
".bk-b.vd:hover{background:#fbf6e8;border-color:#c9a84c}"+
".ax{color:#C9453B;cursor:pointer;padding:0 4px;font-size:16px}"+
".bk-mini{background:#fff;border:1px dashed #d0c9ba;border-radius:7px;padding:7px 12px;font-size:13.5px;cursor:pointer;width:100%}"+
".bk-info{background:#f7f0de;border:0;border-radius:12px;padding:13px 15px;margin-bottom:14px;"+
  "font-size:14.5px;color:#8a6a1f;line-height:1.7}"+
".bk-info b{color:#2b2926;font-weight:600}"+
".bk-warn{background:#FDF4E3;color:#8A6400;font-size:14.5px;padding:11px 13px;"+
  "border-radius:10px;margin:9px 0;line-height:1.6}"+
".bk-err{background:#FBEAE8;color:#C9453B;font-size:14.5px;padding:10px 12px;"+
  "border-radius:10px;margin-top:8px}"+
".bk-calc{font-size:14.5px;color:#6b665e;line-height:2;margin:14px 0;background:#f7f5f0;"+
  "padding:13px 15px;border-radius:12px}"+
".bk-calc b{color:#2b2926;font-size:16px;font-weight:600}"+
".bk-hit{padding:11px 13px;border:1px solid #e2ddd2;border-radius:10px;margin-top:7px;"+
  "background:#fff;cursor:pointer;transition:.15s}"+
".bk-hit:hover{background:#f7f5f0;border-color:#d0c9ba}"+
".bk-hit b{color:#2b2926}.bk-bal{font-size:13.5px;color:#948e83;margin-top:3px}"+
".bk-hint{font-size:14.5px;color:#b3ada3;padding:10px 2px}"+
".bk-left{font-size:13.5px;color:#948e83;margin-top:5px;line-height:1.6}"+
".bk-names{font-size:13.5px;color:#b3ada3;margin-top:4px}"+
".bk-ok{color:#12805C;font-weight:500}.bk-full{color:#C9453B;font-weight:600}"+
".bk-cnt{display:inline-block;font-size:15.5px;color:#2b2926;font-weight:600;margin-right:9px}"+
".bk-cnt b{font-size:19px;color:#2b2926;font-weight:700;vertical-align:-1px}"+
".bk-cap{display:inline-block;font-size:13.5px;color:#948e83;margin-right:8px}"+
".bk-act{display:flex;gap:10px;margin-top:22px}"+
".bk-cancel{flex:1;padding:13px;background:#fff;border:1px solid #d0c9ba;border-radius:8px;"+
  "font-size:15.5px;cursor:pointer;color:#6b665e;font-family:inherit;transition:.15s}"+
".bk-cancel:hover{border-color:#c9a84c;color:#a67c28}"+
".bk-save{flex:2;padding:13px;background:#c9a84c;color:#2b2410;border:1px solid #c9a84c;border-radius:8px;"+
  "font-size:15.5px;font-weight:600;cursor:pointer;font-family:inherit;transition:.15s}"+
".bk-save:hover{background:#a67c28;border-color:#a67c28;color:#fff}"+
".bk-save:disabled{background:#d8d2c6;border-color:#d8d2c6;color:#fff;cursor:default}"+
/* 這裡不能用 var(--bkGold)：那個變數是在 #bkRoot 上定義的，
   但彈窗（#bkMask/#bkSheet）是直接掛在 document.body 底下、不在
   #bkRoot 子樹裡，變數在這裡讀不到會直接失效（背景退回透明），
   結果字是白的（繼承 .bk-save 的 color:#fff）疊在透明底上，
   整顆按鈕看起來像消失了，其實還在、也點得到，只是看不見。
   跟 .bk-save 本身一樣，直接寫死色碼。 */
/* 「登記＋收訂金」：跟主按鈕並排，改成金框白底，一排只留一顆金底 */
".bk-save-gold{background:#fff;border-color:rgba(201,168,76,.6);color:#8a6a1f}"+
".bk-save-gold:hover{background:#fbf6e8;border-color:#c9a84c;color:#8a6a1f}"+
".bk-save-gold:disabled{background:#f7f5f0;border-color:#e2ddd2;color:#b3ada3;cursor:default}"+
/* ══ 今日排課外觀・專業版（2026-11-29 第三版）══════════════
   老闆看過畫室感（米色、襯線、粗框）後說顏色太重，這頁是給自己人用的，
   要清楚、專業、好懂。改成：白底、細灰框、無襯線字、黑色主按鈕；
   顏色只拿來表示狀態（紅＝要處理、綠＝完成、金＝等待中），不拿來裝飾。
   只動 #bkRoot 底下，彈窗不受影響。 */
"body:has(#tab-today.active){background:#fff}"+
"#bkRoot{--ink:#1F2328;--mute:#5F6670;--line:#E4E6EA;--soft:#F5F6F8;--red:#C4352B;--ok:#1A7F4B;color:var(--ink)}"+
/* 頂列 */
"#bkRoot .bk-bar{flex-wrap:wrap;gap:10px;margin-bottom:20px}"+
"#bkRoot .bk-nav{width:40px;height:40px;border-radius:10px;border:1px solid var(--line);background:#fff;color:#3A4048;font-size:18px}"+
"#bkRoot .bk-nav:hover{background:var(--soft)}"+
"#bkRoot .bk-rl{font-size:17px;color:var(--mute)}"+
"#bkRoot .bk-date{flex:none;display:flex;align-items:baseline;gap:8px;background:none;border:0;padding:0 4px;cursor:pointer;font-family:inherit;color:inherit}"+
"#bkRoot .bk-date b{font-size:26px;font-weight:700;letter-spacing:.3px;color:var(--ink);white-space:nowrap}"+
"#bkRoot .bk-wd{font-size:14.5px;color:var(--mute);margin:0}"+
"#bkRoot .bk-todaychip{font-family:inherit;font-size:12.5px;font-weight:700;border-radius:99px;padding:3px 11px;cursor:pointer;"+
  "border:1px solid var(--line);background:#fff;color:#3A4048}"+
"#bkRoot .bk-todaychip.on{background:var(--ink);border-color:var(--ink);color:#fff;cursor:default}"+
"#bkRoot .bk-barsp{flex:1}"+
"#bkRoot .bk-topacts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}"+
"#bkRoot .bk-search{display:flex;align-items:center;gap:8px;height:40px;padding:0 12px;border:1px solid var(--line);border-radius:10px;"+
  "background:#fff;min-width:230px;color:var(--mute);box-sizing:border-box}"+
"#bkRoot .bk-search:focus-within{border-color:#9AA1AB}"+
"#bkRoot .bk-search input{border:0;outline:0;font:inherit;font-size:14px;flex:1;min-width:0;background:transparent;color:var(--ink)}"+
"#bkRoot .bk-hbtn{height:40px;padding:0 15px;border-radius:10px;border:1px solid var(--line);background:#fff;color:#2B3036;"+
  "font-family:inherit;font-size:14px;font-weight:500;cursor:pointer;white-space:nowrap}"+
"#bkRoot .bk-hbtn:hover{border-color:#9AA1AB}"+
"#bkRoot .bk-hbtn.pri{background:var(--ink);border-color:var(--ink);color:#fff;font-weight:700}"+
"#bkRoot .bk-hbtn.pri:hover{background:#000}"+
/* 五格 */
"#bkRoot .bk-tiles{gap:12px;margin-bottom:12px}"+
"#bkRoot .bk-tile{background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:none}"+
"#bkRoot .bk-tile:hover{border-color:#C9CDD3;box-shadow:0 4px 14px rgba(31,35,40,.06);transform:none}"+
"#bkRoot .bk-tmain{padding:14px 16px 13px}"+
"#bkRoot .bk-tlb{font-size:13px;color:var(--mute);font-weight:500}"+
"#bkRoot .bk-tile .bk-tn{font-size:30px;font-weight:700;color:var(--ink);letter-spacing:-.3px}"+
"#bkRoot .bk-tile small{font-size:12.5px;color:var(--mute)}"+
"#bkRoot .bk-tile.zero .bk-tn{color:#C3C8CF}#bkRoot .bk-tile.zero small{color:#9AA1AB}"+
"#bkRoot .bk-tile.attn{background:#fff;border-color:var(--line)}#bkRoot .bk-tile.attn .bk-tn{color:#8A6417}"+
"#bkRoot .bk-tile.warn{background:#fff;border-color:var(--line)}"+
"#bkRoot .bk-tile.warn .bk-tn,#bkRoot .bk-tile.warn small{color:var(--red)}#bkRoot .bk-tile.warn small strong{font-weight:600}"+
"#bkRoot .bk-tile.warn::after{content:'';position:absolute;top:14px;right:14px;width:8px;height:8px;border-radius:50%;background:var(--red);box-shadow:none}"+
"#bkRoot .bk-tile.on{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}"+
"#bkRoot .bk-tadd{background:var(--soft);color:#2B3036;border-top:1px solid var(--line);border-radius:0 0 13px 13px;font-weight:600;min-height:38px}"+
"#bkRoot .bk-tadd:hover{background:#ECEEF1}"+
"#bkRoot .bk-tile.warn .bk-tadd{background:var(--soft)}"+
"#bkRoot .bk-panel{background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 6px 20px rgba(31,35,40,.05)}"+
"#bkRoot .bk-ph{border-bottom:1px solid var(--line)}#bkRoot .bk-ph>b{font-size:15px;font-weight:700}"+
"#bkRoot .bk-panel .bk-hdrow,#bkRoot .bk-panel .bk-shrow,#bkRoot .bk-panel .bk-pkrow,#bkRoot .bk-prow{border-top-color:#EEF0F2}"+
"#bkRoot .bk-panel .bk-hdgo,#bkRoot .bk-panel .bk-shgo{background:var(--ink);color:#fff;border-radius:8px}"+
"#bkRoot .bk-panel .bk-hdedit,#bkRoot .bk-panel .bk-shedit{background:#fff;border:1px solid var(--line);color:#2B3036;border-radius:8px}"+
"#bkRoot .bk-plink{color:#2F5FA8}"+
/* 老師與人數 */
"#bkRoot .bk-stat{gap:10px;margin-bottom:18px}"+
"#bkRoot .bk-stat div{background:var(--soft);border:0;border-radius:12px;box-shadow:none;padding:12px 10px}"+
"#bkRoot .bk-stat b{font-size:22px;font-weight:700;color:var(--ink)}#bkRoot .bk-stat span{color:var(--mute);font-size:12.5px}"+
"#bkRoot .bk-stat .bk-tcard .bk-tnum{font-size:22px!important}"+
"#bkRoot .bk-tbtn{width:30px;height:30px;border-radius:8px;border:1px solid var(--line);background:#fff;color:#3A4048}"+
"#bkRoot .bk-over{border-radius:10px;font-size:14px}"+
/* 時段 */
"#bkRoot .bk-slot{border-left:0;border-radius:16px;padding:12px 14px 14px;margin-bottom:18px}"+
"#bkRoot .bk-slot.c0,#bkRoot .bk-slot.c1,#bkRoot .bk-slot.c0>.bk-sh,#bkRoot .bk-slot.c1>.bk-sh{background:var(--soft)}"+
"#bkRoot .bk-sh{font-size:21px;font-weight:700;color:var(--ink);margin:-12px -14px 8px;padding:12px 14px 10px;border-radius:16px 16px 0 0}"+
"#bkRoot .bk-sh span{font-size:14px;color:var(--mute)}"+
"#bkRoot .bk-seat-col{background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:none}"+
"#bkRoot .bk-seat-chip{background:var(--soft);border-color:var(--line)}"+
/* 預約卡：白卡細框，左邊一條色條表示狀態 */
"#bkRoot .bk-card{background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:none;padding:16px 18px;margin-top:10px}"+
"#bkRoot .bk-card:hover{box-shadow:0 4px 14px rgba(31,35,40,.06)}"+
"#bkRoot .bk-card.ok{background:#fff;box-shadow:inset 4px 0 0 var(--ok)}"+
"#bkRoot .bk-card.wait{box-shadow:inset 4px 0 0 #C9A84C}"+
"#bkRoot .bk-card.dep{box-shadow:inset 4px 0 0 #3D6BB3}"+
"#bkRoot .bk-who b{font-size:18px;font-weight:700;color:var(--ink)}"+
"#bkRoot .bk-sub{color:var(--mute);font-size:14px}"+
"#bkRoot .bk-tag{border-radius:6px;font-size:12.5px;padding:2px 8px}"+
"#bkRoot .bk-tag.wk{background:var(--soft);color:#3A4048;box-shadow:inset 0 0 0 1px var(--line)}"+
"#bkRoot .bk-tag.wk.rd{background:#FFF4DB;color:#7A4B00;box-shadow:inset 0 0 0 1px #F0D28C;font-weight:600}"+
"#bkRoot .bk-last{background:var(--soft);border:0;border-radius:10px}"+
"#bkRoot .bk-btns{gap:6px}"+
"#bkRoot .bk-b{border-radius:8px;border:1px solid var(--line);background:#fff;color:#2B3036;font-weight:500;"+
  "white-space:nowrap;min-height:38px;padding:6px 12px;flex:1 1 auto;min-width:0}"+
"#bkRoot .bk-b:hover{border-color:#9AA1AB;color:var(--ink);background:#fff}"+
"#bkRoot .bk-b.ck{background:var(--ink);border-color:var(--ink);color:#fff;font-weight:700}"+
"#bkRoot .bk-b.ck:hover{background:#000;color:#fff}"+
"#bkRoot .bk-b.on{background:#E8F4EC;border-color:#A9D3B7;color:var(--ok);font-weight:600}"+
"#bkRoot .bk-b.no{background:var(--soft);border-color:var(--line);color:#8A9099}"+
"#bkRoot .bk-b.cx{border-color:#F0C9C5;color:var(--red)}"+
"#bkRoot .bk-b.cx:hover{background:#FDF1F0;border-color:var(--red);color:var(--red)}"+
"#bkRoot .bk-done{border-radius:10px}"+
"@media(max-width:560px){#bkRoot .bk-date b{font-size:22px}#bkRoot .bk-search{min-width:0;flex:1 1 100%}"+
  "#bkRoot .bk-topacts{width:100%}#bkRoot .bk-hbtn{flex:1 1 auto;padding:0 10px}#bkRoot .bk-tile .bk-tn{font-size:26px}"+
  "#bkRoot .bk-sh{font-size:19px}#bkRoot .bk-who b{font-size:17px}}"+
/* ══ 第四版・官網配色（2026-11-29 晚）══════════════════════
   老闆說全白太空、太醜。改用官網 otto2artclub.com.tw 的兩個顏色：
   深海軍藍 #042C4C（logo、價格、標題）當主色，暖灰米 #D6D1BB 當點綴。
   頁面底改很淡的暖灰，格子和卡片維持白色，才分得出一塊一塊。
   頂列整條深藍；主要動作（核銷）深藍；手動登記、今天用暖灰米。紅色只留給「要處理」。
   2026-11-30 老闆對照官方 LINE 圖文選單，覺得後台的藍太亮、底太灰：藍改成 LINE 圖上的午夜藍 #0C1A33，
   底改奶油色 #F7F0EA，時段方格跟著改奶油色由淺到深；日期大字改明體，跟 LINE 圖的標題同一種感覺。 */
"body:has(#tab-today.active){background:#F7F0EA}"+
"#bkRoot{--navy:#0C1A33;--beige:#D6D1BB;--line:#EADFD6;--soft:#FBF6F2}"+
"#bkRoot .bk-bar{background:var(--navy);color:#fff;border-radius:14px;padding:12px 16px;gap:10px}"+
"#bkRoot .bk-nav{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.22);color:#fff}"+
"#bkRoot .bk-nav:hover{background:rgba(255,255,255,.2)}"+
"#bkRoot .bk-rl{color:#C3CFDB}"+
"#bkRoot .bk-date b{color:#fff;font-family:'Noto Serif TC',serif;font-weight:700;letter-spacing:1px}#bkRoot .bk-wd{color:#B9C6D3}"+
"#bkRoot .bk-todaychip{background:transparent;border-color:rgba(255,255,255,.35);color:#fff}"+
"#bkRoot .bk-todaychip.on{background:var(--beige);border-color:var(--beige);color:var(--navy)}"+
"#bkRoot .bk-search{border:0;min-width:300px;padding:0 12px 0 4px}"+
"#bkRoot .bk-search:focus-within{box-shadow:0 0 0 3px rgba(214,209,187,.6)}"+
"#bkRoot .bk-sgo{width:32px;height:32px;border:0;background:none;color:#7A808A;font-size:16px;cursor:pointer;border-radius:8px;flex:none}"+
"#bkRoot .bk-sgo:hover{background:#F7F0EA;color:var(--navy)}"+
"#bkRoot .bk-hbtn.pri{background:var(--beige);border-color:var(--beige);color:var(--navy)}"+
"#bkRoot .bk-hbtn.pri:hover{background:#E4E0CF}"+
"#bkRoot .bk-tile{border-color:var(--line);border-radius:12px}"+
"#bkRoot .bk-tile .bk-tn{color:var(--navy)}"+
"#bkRoot .bk-tile.attn .bk-tn{color:var(--navy)}"+
"#bkRoot .bk-tile.warn .bk-tn,#bkRoot .bk-tile.warn small{color:var(--red)}"+
"#bkRoot .bk-tile.zero .bk-tn{color:#C3C8CF}"+
"#bkRoot .bk-tile.on{border-color:var(--navy);box-shadow:inset 0 0 0 1px var(--navy)}"+
"#bkRoot .bk-tadd{background:#F7F0EA;color:var(--navy);border-top-color:var(--line);border-radius:0 0 11px 11px}"+
"#bkRoot .bk-tadd:hover,#bkRoot .bk-tile.warn .bk-tadd:hover{background:#EFE4DA}"+
"#bkRoot .bk-tile.warn .bk-tadd{background:#F7F0EA}"+
"#bkRoot .bk-panel{border-color:var(--line)}"+
"#bkRoot .bk-panel .bk-hdgo,#bkRoot .bk-panel .bk-shgo{background:var(--navy)}"+
"#bkRoot .bk-stat div{background:#fff;border:1px solid var(--line)}"+
"#bkRoot .bk-slot.c0,#bkRoot .bk-slot.c1{background:transparent}"+
/* 時段標題會黏在畫面上方（sticky），底色要跟頁面一樣，不然往下捲時卡片會透出來 */
"#bkRoot .bk-slot.c0>.bk-sh,#bkRoot .bk-slot.c1>.bk-sh{background:#F7F0EA}"+
"#bkRoot .bk-slot{padding:0;margin-bottom:22px}"+
"#bkRoot .bk-sh{margin:0 0 4px;padding:4px 0;border-radius:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}"+
"#bkRoot .bk-slt{background:var(--navy);color:#fff;font-size:15px;font-weight:700;border-radius:7px;padding:4px 11px;font-variant-numeric:tabular-nums}"+
"#bkRoot .bk-card{border-color:var(--line)}"+
/* 時段方格：淡色底＋同色系細框，時間標籤用深一點的同色。紅色留給「要處理」，所以不用紅 */
"#bkRoot .bk-slot{--sb:#FBF6F2;--sl:#EADFD6;--sp:var(--navy);border:1px solid var(--sl);border-radius:16px;padding:12px 14px 14px;margin-bottom:18px}"+
"#bkRoot .bk-slot.c0,#bkRoot .bk-slot.c1,#bkRoot .bk-slot.c0>.bk-sh,#bkRoot .bk-slot.c1>.bk-sh{background:var(--sb)}"+
"#bkRoot .bk-slot>.bk-sh{margin:-12px -14px 6px;padding:12px 14px 8px;border-radius:16px 16px 0 0}"+
"#bkRoot .bk-slot .bk-slt{background:var(--sp)}"+
"#bkRoot .bk-slot.sl-a{--sb:#FDFAF7;--sl:#EEE3DA;--sp:#8C7563}"+
"#bkRoot .bk-slot.sl-b{--sb:#F3E8DE;--sl:#E0CFC0;--sp:#6E5747}"+
"#bkRoot .bk-slot.sl-c{--sb:#E9DACC;--sl:#D0BAA6;--sp:#4D3B2F}"+
"#bkRoot .bk-slot.sl-e{--sb:#E7EAF1;--sl:#BCC3D3;--sp:#0C1A33}"+
"#bkRoot .bk-tag.mb,#bkRoot .bk-tag.m{background:#EEF2F6;color:var(--navy)}"+
"#bkRoot .bk-b.ck{background:var(--navy);border-color:var(--navy)}"+
"#bkRoot .bk-b.ck:hover{background:#050C1A}"+
"@media(max-width:560px){#bkRoot .bk-bar{padding:12px;gap:6px}#bkRoot .bk-search{min-width:0}"+
  "#bkRoot .bk-nav{width:34px;height:34px;font-size:16px}#bkRoot .bk-date{padding:0 2px;gap:5px}#bkRoot .bk-date b{font-size:20px}#bkRoot .bk-wd{font-size:13px}"+
  "#bkRoot .bk-todaychip{padding:3px 8px}#bkRoot .bk-topacts{margin-top:4px}"+
  "#bkRoot .bk-hbtn.pri{flex:1 1 100%}#bkRoot .bk-slt{font-size:14px}}"+
/* ══ 第五版・LINE 圖風格（2026-11-30）══════════════════════
   老闆看了只換色的版本說「跟原本一樣」，要明顯不一樣，選了照官方 LINE 圖文選單的風格：
   奶油底、午夜藍字、細金線、標題與數字用明體、大圓角卡片＋柔和陰影、膠囊按鈕、圓圈箭頭。
   頂列不再是整條深藍色塊；深藍只留給字、核銷、手動登記、今天。紅色只留給「要處理」。
   寫在最後面，蓋掉前面幾版同名的規則。 */
"#bkRoot{--navy:#0C1A33;--gold:#B8975A;--goldt:#8A6A2E;--line:#EADFD6;--mute:#6E6A66;--red:#B23A2E;--ok:#2E7D57}"+
"#bkRoot .bk-sf,#bkRoot .bk-date b,#bkRoot .bk-tile .bk-tn,#bkRoot .bk-stat b,#bkRoot .bk-slt,#bkRoot .bk-who b{font-family:'Noto Serif TC',serif}"+
/* 頂列：奶油底，日期明體大字，下面一條漸淡的細金線 */
"#bkRoot .bk-bar{background:linear-gradient(90deg,var(--gold),rgba(184,151,90,0)) left bottom/280px 2px no-repeat;color:var(--navy);border-radius:0;padding:0 0 16px;gap:12px;margin-bottom:22px}"+
"#bkRoot .bk-nav{width:38px;height:38px;border-radius:50%;background:transparent;border:1.5px solid var(--navy);color:var(--navy);font-size:17px}"+
"#bkRoot .bk-nav:hover{background:#fff}"+
"#bkRoot .bk-rl{border-color:#D8CABC;color:var(--mute)}"+
"#bkRoot .bk-date b{color:var(--navy);font-size:40px;font-weight:900;letter-spacing:2px}"+
"#bkRoot .bk-wd{color:var(--mute);font-family:'Noto Serif TC',serif;font-size:17px;font-weight:700}"+
"#bkRoot .bk-todaychip{background:#fff;border-color:#E2D5C8;color:var(--navy);padding:4px 12px}"+
"#bkRoot .bk-todaychip.on{background:var(--navy);border-color:var(--navy);color:#fff}"+
"#bkRoot .bk-search{border:1px solid #E2D5C8;border-radius:99px;height:42px;padding:0 16px 0 6px}"+
"#bkRoot .bk-search:focus-within{border-color:var(--gold);box-shadow:0 0 0 3px rgba(184,151,90,.18)}"+
"#bkRoot .bk-sgo{border-radius:50%}#bkRoot .bk-sgo:hover{background:#F7F0EA}"+
"#bkRoot .bk-hbtn{border-radius:99px;height:42px;padding:0 20px}"+
"#bkRoot .bk-hbtn.pri{background:var(--navy);border-color:var(--navy);color:#fff}"+
"#bkRoot .bk-hbtn.pri:hover{background:#050C1A}"+
/* 五格：大圓角白卡＋柔和陰影，數字明體；右下角圓圈箭頭（要處理的變紅），加一筆的按鈕改成金棕色文字 */
"#bkRoot .bk-tiles{gap:14px;margin-bottom:14px}"+
"#bkRoot .bk-tile{border:0;border-radius:20px;background:#fff;box-shadow:0 1px 2px rgba(12,26,51,.04),0 10px 26px -16px rgba(12,26,51,.28);overflow:visible}"+
"#bkRoot .bk-tile:hover{box-shadow:0 1px 2px rgba(12,26,51,.05),0 14px 30px -14px rgba(12,26,51,.32);transform:translateY(-1px)}"+
"#bkRoot .bk-tmain{padding:16px 18px 46px}"+
"#bkRoot .bk-tlb{color:var(--mute);letter-spacing:1px}"+
"#bkRoot .bk-tile .bk-tn{font-size:38px;font-weight:700;color:var(--navy);letter-spacing:0}"+
"#bkRoot .bk-tile small{color:#8A857F}"+
"#bkRoot .bk-tile.attn .bk-tn{color:var(--navy)}"+
"#bkRoot .bk-tile.zero .bk-tn{color:#C9BFB3}"+
"#bkRoot .bk-tile.warn{background:#fff}#bkRoot .bk-tile.warn .bk-tn,#bkRoot .bk-tile.warn small{color:var(--red)}"+
"#bkRoot .bk-tile::after,#bkRoot .bk-tile.warn::after{content:'→';position:absolute;right:16px;bottom:14px;top:auto;width:28px;height:28px;border-radius:50%;"+
  "border:1.5px solid var(--navy);color:var(--navy);background:none;box-shadow:none;font-size:14px;line-height:25px;text-align:center;box-sizing:border-box;pointer-events:none}"+
"#bkRoot .bk-tile.warn::after{border-color:var(--red);color:var(--red)}"+
"#bkRoot .bk-tile.zero::after{border-color:#D8CEC3;color:#C9BFB3}"+
"#bkRoot .bk-tile.on{box-shadow:0 0 0 2px var(--navy),0 10px 26px -16px rgba(12,26,51,.28)}"+
"#bkRoot .bk-tile.on::after{content:'↓'}"+
"#bkRoot .bk-tadd,#bkRoot .bk-tile.warn .bk-tadd{position:absolute;left:8px;bottom:9px;min-height:0;height:36px;padding:0 10px;border:0;border-radius:99px;"+
  "background:none;color:var(--goldt);font-size:13.5px;font-weight:700;text-align:left;width:auto}"+
"#bkRoot .bk-tadd:hover,#bkRoot .bk-tile.warn .bk-tadd:hover{background:#F7F0EA}"+
"#bkRoot .bk-panel{border:0;border-radius:20px;box-shadow:0 10px 26px -16px rgba(12,26,51,.28)}"+
"#bkRoot .bk-panel .bk-hdgo,#bkRoot .bk-panel .bk-shgo{background:var(--navy);border-radius:99px}"+
"#bkRoot .bk-panel .bk-hdedit,#bkRoot .bk-panel .bk-shedit{border-radius:99px}"+
/* 老師與人數 */
"#bkRoot .bk-stat div{background:#fff;border:0;border-radius:16px;box-shadow:0 1px 2px rgba(12,26,51,.04)}"+
"#bkRoot .bk-stat b{font-size:24px;color:var(--navy)}"+
"#bkRoot .bk-tbtn{border-radius:50%;border-color:#E2D5C8;color:var(--navy)}"+
/* 時段：大圓角奶油色方格，時間明體大字，下面細金線 */
"#bkRoot .bk-slot{border-radius:22px;padding:16px 20px 20px;margin-bottom:20px}"+
"#bkRoot .bk-slot>.bk-sh{margin:-16px -20px 10px;padding:16px 20px 14px;border-radius:22px 22px 0 0}"+
"#bkRoot .bk-slot.c0>.bk-sh,#bkRoot .bk-slot.c1>.bk-sh{"+
  "background:linear-gradient(90deg,var(--gold),rgba(184,151,90,0)) 20px calc(100% - 4px)/150px 2px no-repeat,var(--sb)}"+
"#bkRoot .bk-slot .bk-slt{background:none;color:var(--navy);font-size:26px;font-weight:900;letter-spacing:1px;padding:0}"+
"#bkRoot .bk-sh span{color:var(--mute)}"+
"#bkRoot .bk-slot.sl-a{--sb:#FDFAF6;--sl:#EEE3DA}"+
"#bkRoot .bk-slot.sl-b{--sb:#F3E8DE;--sl:#E0CFC0}"+
"#bkRoot .bk-slot.sl-c{--sb:#E9DACC;--sl:#D0BAA6}"+
"#bkRoot .bk-slot.sl-e{--sb:#E7EAF1;--sl:#BCC3D3}"+
"#bkRoot .bk-seat-col{border:0;border-radius:16px}"+
"#bkRoot .bk-seat-chip{border-radius:12px}"+
/* 預約卡 */
"#bkRoot .bk-card{border:0;border-radius:16px;box-shadow:0 1px 2px rgba(12,26,51,.05)}"+
"#bkRoot .bk-card.ok{box-shadow:inset 4px 0 0 var(--ok),0 1px 2px rgba(12,26,51,.05)}"+
"#bkRoot .bk-card.wait{box-shadow:inset 4px 0 0 var(--gold),0 1px 2px rgba(12,26,51,.05)}"+
"#bkRoot .bk-card.dep{box-shadow:inset 4px 0 0 #3D6BB3,0 1px 2px rgba(12,26,51,.05)}"+
"#bkRoot .bk-who b{font-size:19px;color:var(--navy)}"+
"#bkRoot .bk-tag{border-radius:99px;padding:2px 10px}"+
/* 客戶標記：星星黃、驚嘆號紅、愛心粉藍 */
"#bkRoot .bk-mark{border:1px dashed #b3ada3;background:#fff;color:#6b665e;font-family:inherit;cursor:pointer;text-align:left}"+
"#bkRoot .bk-mark[class*=mk-]{border-style:solid;font-weight:700}"+
"#bkRoot .mk-star,.bk-mk button.mk-star,.bk-markbar.mk-star{background:#FFE98A;border-color:#D9A900;color:#5C4400}"+
"#bkRoot .mk-warn,.bk-mk button.mk-warn,.bk-markbar.mk-warn{background:#FFC9C2;border-color:#C9453B;color:#7D1C14}"+
"#bkRoot .mk-heart,.bk-mk button.mk-heart,.bk-markbar.mk-heart{background:#CFE8FB;border-color:#6FB1E0;color:#1D4E75}"+
"#bkRoot .bk-seat-chip[class*=mk-] small{color:inherit}"+
"#bkRoot .bk-seat-chip[class*=mk-].picked{box-shadow:0 0 0 3px #0C1A33}"+
".bk-markbar{border:1.5px solid;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:15px}"+
".bk-markask{box-sizing:border-box;margin:auto;width:min(400px,calc(100vw - 32px));border:0;border-radius:14px;padding:20px;font-family:inherit;color:#333}"+
".bk-markask::backdrop{background:rgba(20,20,20,.6)}"+
".bk-markask h3{margin:0 0 4px;font-size:20px}.bk-markask p{margin:14px 0 0;font-size:17px;font-weight:700}"+
".bk-markask .bk-markbar{font-size:18px;line-height:1.5;overflow-wrap:anywhere;margin:12px 0 0}"+
"#bkRoot .bk-b{border-radius:99px;border-color:#E2D5C8;color:var(--navy)}"+
"#bkRoot .bk-b:hover{border-color:var(--gold);color:var(--navy)}"+
"#bkRoot .bk-b.ck{background:var(--navy);border-color:var(--navy);color:#fff}"+
"#bkRoot .bk-b.ck:hover{background:#050C1A;color:#fff}"+
"#bkRoot .bk-b.on{background:#E8F3EC;border-color:#B5D8C2;color:var(--ok)}"+
"#bkRoot .bk-b.cx{border-color:#EBC6BF;color:var(--red)}"+
"#bkRoot .bk-last{border-radius:12px}"+
"@media(max-width:560px){#bkRoot .bk-date b{font-size:25px;letter-spacing:.5px}#bkRoot .bk-wd{font-size:13px}#bkRoot .bk-date{gap:4px;padding:0 2px}"+
  "#bkRoot .bk-nav{width:32px;height:32px;font-size:14px}#bkRoot .bk-bar{background-size:180px 2px;gap:6px}#bkRoot .bk-todaychip{padding:3px 8px}"+
  "#bkRoot .bk-tile .bk-tn{font-size:32px}#bkRoot .bk-tmain{padding:13px 14px 44px}"+
  "#bkRoot .bk-slot{padding:14px 14px 16px}#bkRoot .bk-slot>.bk-sh{margin:-14px -14px 8px;padding:14px 14px 12px}#bkRoot .bk-slot.c0>.bk-sh,#bkRoot .bk-slot.c1>.bk-sh{background-position:14px calc(100% - 4px),0 0;background-size:110px 2px,auto}"+
  "#bkRoot .bk-slot .bk-slt{font-size:22px}#bkRoot .bk-who b{font-size:18px}}";
document.head.appendChild(css);

document.addEventListener("DOMContentLoaded",function(){ setTimeout(bkRender,400) });

/* ══ 後台有新版時，提醒還開著舊版的頁面重新整理（2026-09-23）══
   index.html 裡每支 .js 都帶 ?v=版本號。定期重抓一次 index.html，
   跟自己這頁載入時的版本號比，不一樣就在最上面跳紅條請使用者重新整理。
   起因：班表上限被舊頁面蓋掉，就是有裝置一直開著舊版沒重整。
   不直接自動重新整理，因為別的分頁（薪資、會員）可能有還沒存的輸入。 */
function bkVerSig(list){
  var out=[];
  list.forEach(function(src){ var m=String(src||"").match(/([\w-]+\.js)\?v=([\w.-]+)/); if(m)out.push(m[1]+"="+m[2]) });
  return out.sort().join("&");
}
/* 自己的版本要等整頁載入完才算：booking.js 執行當下，排在它後面的
   member.js、finance.js…還沒被讀到，太早算會少掉那幾支，永遠跟線上對不起來。 */
var bkMyVer="", bkVerShown=false, bkVerLast=Date.now();
function bkMySig(){
  if(!bkMyVer&&document.readyState!=="loading")
    bkMyVer=bkVerSig([].map.call(document.scripts,function(x){ return x.getAttribute("src") }));
  return bkMyVer;
}
async function bkVerCheck(){
  if(bkVerShown||!bkMySig()||Date.now()-bkVerLast<60000)return;
  bkVerLast=Date.now();
  try{
    var r=await fetch(location.pathname+"?_vc="+Date.now(),{cache:"no-store"});
    if(!r.ok)return;
    var html=await r.text(), srcs=[], re=/<script[^>]+src="([^"]+)"/g, m;
    while((m=re.exec(html)))srcs.push(m[1]);
    var remote=bkVerSig(srcs);
    if(!remote||remote===bkMyVer)return;
    bkVerShown=true;
    var bar=document.createElement("div");
    /* 在 #bkRoot 外面，CSS 變數讀不到，顏色一律寫死 */
    bar.style.cssText="position:fixed;top:0;left:0;right:0;z-index:99999;background:#C9453B;color:#fff;"+
      "font-size:15px;font-weight:700;text-align:center;padding:12px 16px;cursor:pointer;"+
      "box-shadow:0 2px 10px rgba(0,0,0,.2);font-family:inherit";
    bar.textContent="⚠️ 後台系統已更新，這個頁面是舊版。請先把正在填的東西存好，再點這裡重新整理";
    bar.onclick=function(){ location.reload() };
    document.body.appendChild(bar);
  }catch(e){}
}
setInterval(bkVerCheck,5*60000);
document.addEventListener("visibilitychange",function(){ if(document.visibilityState==="visible")bkVerCheck() });
window.addEventListener("focus",bkVerCheck);
})();
