/* ══════════════════════════════════════════════════════════
   財務：業績表 ＋ 現金流表（同一頁，上下排）

   這兩張表算的是不同東西，永遠不會相等，這是對的：
   ・業績＝賣了多少（含預收，錢不一定今天進來）
   ・現金流＝今天實際收到多少錢

   客人 8/1 買 15,000 方案 → 現金流 15,000、課程營收 0
   客人 8/15 用點數上課 1,800 → 課程營收 1,800、現金流 0

   資料來源
   ・otto2-2026/deductions  核銷（byWay 已按支付方式拆好）
   ・otto2-2026/deposits    訂金（收款那天記一筆，不跟核銷重複）
   ・salaryData.planSales   賣方案（預收）

   規則（2026-08 定案）
   ・預收記實付金額，贈點不計入，多出來的自然變成贈點成本
   ・堂數方案＝票券，點數方案＝儲值金
   ・折價券是贈送的，不記預收
   ・文化幣是政府核銷，不算現金，獨立列在「應收」
   ・不給「販售＋預收」的混合總數（會重複計算），夯客口徑另外用灰字附註
   ══════════════════════════════════════════════════════════ */
(function(){
"use strict";

var FN_URL = "https://otto2-2026-default-rtdb.asia-southeast1.firebasedatabase.app";
var fnf = function(p){ return FN_URL.replace(/\/$/,"")+p };

/* 現金流要分幾張卡就看這裡。文化幣不在內，它走應收 */
var FN_WAYS = [
  {k:"cash",    n:"現金"},
  {k:"card",    n:"信用卡"},
  {k:"linepay", n:"LINE Pay"},
  {k:"transfer",n:"匯款"}
];
var FN_CULTURE = "culture";   /* 文化幣 */
var FN_PLANPAY = {"現金":"cash","刷卡":"card","信用卡":"card","LINE Pay":"linepay","匯款":"transfer","文化幣":"culture"};
/* 這幾種是扣既有餘額，不是收錢，現金流完全不算 */
var FN_NONCASH = ["points","sessions","voucher","gift"];   /* gift＝🎁 贈送金折抵（2026-11-13） */

/* 手動補登可以選的類別。前兩個算販售，後兩個算預收 */
/* 補登的類別。預收（賣方案）不在這裡——那不是當日營業收入，只進現金流 */
var FN_CATS = [
  {k:"course", n:"課程營收"},
  {k:"goods",  n:"商品營收"},
  {k:"plan",   n:"賣方案（只進現金流）"}
];
/* 補登的收款方式。多了「不進現金流」給點數扣抵、贈送那種用 */
var FN_MWAYS = FN_WAYS.concat([
  {k:FN_CULTURE,n:"文化幣"},
  {k:"none",    n:"不進現金流"}
]);

var fnMode = "day";           /* day / month */
var fnDate = new Date();
var fnDed  = null;            /* 全部核銷紀錄 */
var fnDep  = null;            /* 全部訂金紀錄 */
var fnMan  = null;            /* 手動補登 */
var fnRec  = null;            /* 業績紀錄 salesData/records */
var fnOpen = "";              /* 課程排行展開中的那一門 */
var fnView = "menu";          /* menu / cash / sales */
var fnCat  = "";              /* course / goods / stored */
var fnItem = "";              /* 展開中的單筆 */
var fnErr  = "";

function fnPad(n){ return String(n).padStart(2,"0") }
function fnDs(d){ return d.getFullYear()+"/"+fnPad(d.getMonth()+1)+"/"+fnPad(d.getDate()) }
function fnNorm(s){ return String(s||"").replace(/-/g,"/") }
function fnEsc(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c] }) }
function fnMoney(n){ return "$"+Math.round(+n||0).toLocaleString() }
var FN_PAYNAME={points:"點數",sessions:"堂數",cash:"現金",card:"刷卡",
  linepay:"LINE Pay",transfer:"匯款",culture:"文化幣",gift:"贈送金"};
function fnWayName(k){ return FN_PAYNAME[k]||k||"—" }

/* 這個日期在不在目前選的範圍內 */
function fnInRange(dateStr){
  var s=fnNorm(dateStr); if(!s)return false;
  if(fnMode==="day")return s===fnDs(fnDate);
  return s.slice(0,7)===fnDs(fnDate).slice(0,7);
}
function fnRangeLabel(){
  var y=fnDate.getFullYear(), m=fnDate.getMonth()+1;
  if(fnMode==="day"){
    var wd=["日","一","二","三","四","五","六"][fnDate.getDay()];
    return y+"/"+fnPad(m)+"/"+fnPad(fnDate.getDate())+"（"+wd+"）";
  }
  return y+" 年 "+m+" 月";
}
function fnShift(step){
  if(fnMode==="day")fnDate.setDate(fnDate.getDate()+step);
  else fnDate.setMonth(fnDate.getMonth()+step);
  if(window.otto2SetMonth)otto2SetMonth(fnDate.getFullYear(),fnDate.getMonth()+1);
  fnRender();
}

/* ── 讀資料 ──
   deductions 和 deposits 都整包抓下來再在前端篩。
   資料量還小，這樣寫最單純；之後筆數大了再改成按月份分片。 */
async function fnLoad(force){
  if(fnDed&&fnDep&&fnMan&&fnRec&&!force)return;
  fnErr="";
  try{
    var a=await (await staffDb(fnf("/deductions.json"))).json();
    fnDed=[]; Object.keys(a||{}).forEach(function(k){
      var v=a[k]; if(!v||v.voided)return;
      if(v.source==="baoban"&&v.dept==="國圖")return;   /* 這份報表只看旗艦 */
      fnDed.push(v) });
  }catch(e){ fnDed=[]; fnErr+="核銷紀錄讀取失敗："+e.message+"　" }
  try{
    var b=await (await staffDb(fnf("/deposits.json"))).json();
    fnDep=[]; Object.keys(b||{}).forEach(function(k){
      var v=b[k]; if(!v||v.voided)return; fnDep.push(v) });
  }catch(e){ fnDep=[]; fnErr+="訂金紀錄讀取失敗："+e.message+"　" }
  try{
    var c=await (await staffDb(fnf("/manual.json"))).json();
    fnMan=[]; Object.keys(c||{}).forEach(function(k){
      var v=c[k]; if(!v||v.voided)return; fnMan.push(Object.assign({_id:k},v)) });
    fnMan.sort(function(x,y){ return String(x.date)<String(y.date)?-1:1 });
  }catch(e){ fnMan=[]; fnErr+="補登紀錄讀取失敗："+e.message }
  try{
    /* 開頁時 app.js 已經下載過同一份，有就直接用，按「重新讀取」才再抓一次 */
    var rr=window.fbSalesRaw||await (await fetch(fnf("/salesData/records.json"))).json();
    fnRec=(Array.isArray(rr)?rr:Object.values(rr||{})).filter(function(v){ return v&&!v.voided });
  }catch(e){ fnRec=[]; fnErr+="業績紀錄讀取失敗："+e.message }
}

/* ── 業績（當日營業扣課收入）──
   這裡算的是「今天實際上了多少課、值多少錢」，不是收到多少現金。

   ・現金／刷卡／LINE Pay 付的 → 收多少算多少
   ・點數扣抵 → 扣多少點算多少（1 點 1 元。優惠在賣方案時就給掉了）
   ・堂數扣抵 → 用那個人買的方案攤下來的單價
       30 堂 30,000 → 一堂 1,000　　70 堂 60,000 → 一堂約 857
   ・訂金已收的部分也算在核銷這天。課程 1,600 收訂金 900、當天再收 700，
     這天的營業收入就是 1,600。

   賣方案的錢不在這裡，那是預收，只出現在現金流。
   ── */
/* courseRev 是核銷當下算好的認列金額，舊資料沒有就退回課程費用。
   2026-11-05 堂數扣課查不到方案單價時，courseRev 存的是牌價（$933 的課記成 $1,200），
   改用核銷時的課程費用，跟月報總覽一致。課程費用是 0（行政歸零）才留牌價，不然這堂會變成沒營收。 */
function fnCourseRev(r){
  if(r.coursePay==="sessions"&&!(+r.sessionUnit)&&+r.courseAmt>0)return +r.courseAmt+(+r.courseAmt2||0);
  return (r.courseRev!=null)?(+r.courseRev||0):(+r.courseAmt||0);
}
function fnSales(){
  var o={course:0,goods:0,rows:[],est:0};
  var byCourse={};
  (fnDed||[]).forEach(function(r){
    if(!fnInRange(r.date))return;
    var rev=fnCourseRev(r);
    var estimated=(r.coursePay==="sessions"&&!(+r.sessionUnit));
    if(estimated)o.est++;
    o.course+=rev;
    /* 加購都是商品。畫布、公仔這些課程費用之外另計的東西 */
    (r.addons||[]).forEach(function(a){ o.goods+=(+a.amt||0) });

    var cs=r.courses&&r.courses.length
      ? r.courses
      : String(r.items||"").split("、").filter(Boolean).map(function(n){ return {name:n,qty:1} });
    if(!cs.length)cs=[{name:"（未指定課程）",qty:1}];
    /* 一張單有兩堂課的話金額平分，不然排行會重複計算 */
    var share=rev/cs.length;
    cs.forEach(function(c){
      var k=c.name||"（未指定課程）";
      if(!byCourse[k])byCourse[k]={name:k,amt:0,times:0,people:0,specs:{},logs:[]};
      var g=byCourse[k];
      g.amt+=share; g.times++; g.people+=(+c.qty||1);
      var sp=c.spec||"—";
      g.specs[sp]=(g.specs[sp]||0)+1;
      g.logs.push({date:r.date,name:r.customer||"",amt:Math.round(share),
        pay:r.coursePay||"",spec:c.spec||"",teacher:r.teacher||""});
    });
  });
  o.rows=Object.keys(byCourse).map(function(k){ return byCourse[k] })
    .sort(function(a,b){ return b.amt-a.amt });
  /* 手動補登也算進來 */
  (fnMan||[]).forEach(function(r){
    if(!fnInRange(r.date))return;
    var amt=+r.amount||0; if(!amt)return;
    if(r.cat==="course")o.course+=amt;
    else if(r.cat==="goods")o.goods+=amt;
    /* cat==="plan" 是賣方案，屬於預收，不算當日營業收入 */
  });
  o.total=o.course+o.goods;
  o.manual=(fnMan||[]).filter(function(r){ return fnInRange(r.date) });
  return o;
}

/* ── 業績紀錄（2026-11-05 大熊定調：實際收款和預收以這份為準，跟月報總覽同一份）──
   只看四樓，跟月報的「成人每日登記」一致。今年 10 月以前的舊紀錄沒有 year 欄，都算 2026。
   一筆可以分兩段付款（訂金＋尾款）：第一段 amount1／pay，第二段 pay2。
   少數紀錄兩段加起來不等於 amount，以 amount 為準，差額歸第二段，總數才會跟業績系統一樣。 */
var FN_RECWAYS = [
  {k:"cash",    n:"現金"},
  {k:"card",    n:"信用卡"},
  {k:"linepay", n:"LINE Pay"},
  {k:"transfer",n:"匯款"},
  {k:"online",  n:"線上藍新"},
  {k:"other",   n:"其他（小象線上購等）"}
];
var FN_RECPAY = {"現金":"cash","高鉅刷卡":"card","匯款":"transfer","4FLinepay":"linepay","國圖Linepay":"linepay",
                 "夯客Linepay":"linepay","線上藍新":"online","其他":"other"};
function fnRecDate(r){ return (r.year||2026)+"/"+fnPad(parseInt(r.month)||0)+"/"+fnPad(parseInt(r.day)||0) }
function fnRecs(){
  return (fnRec||[]).filter(function(r){ return r.dept==="4F"&&fnInRange(fnRecDate(r)) });
}
function fnRecParts(r){
  var amt=+r.amount||0;
  if(!r.pay2&&!(+r.amount2))return [{pay:r.pay||"",amt:amt}];
  var first=Math.min(+r.amount1||0,amt);
  return [{pay:r.pay||"",amt:first},{pay:r.pay2||r.pay||"",amt:amt-first}];
}
function fnIsPlanRec(r){ return String(r.category||"").indexOf("方案")===0 }

/* 結帳統計：這段時間實際收到多少錢 */
function fnCash(){
  var o={}, total=0, plan=0, pending=0, unknown={};
  FN_RECWAYS.forEach(function(w){ o[w.k]=0 });
  fnRecs().forEach(function(r){
    var amt=+r.amount||0;
    if(r.pending||r.pay==="未入帳"){ pending+=amt; return }
    total+=amt;
    if(fnIsPlanRec(r))plan+=amt;
    fnRecParts(r).forEach(function(p){
      var k=FN_RECPAY[p.pay];
      if(!k){ k="other"; if(p.pay)unknown[p.pay]=1 }
      o[k]+=p.amt;
    });
  });
  return {by:o,total:total,plan:plan,other:total-plan,pending:pending,
          notes:Object.keys(unknown).map(function(p){ return "業績紀錄有沒見過的付款方式："+p+"，先算在其他" })};
}

/* 營業收入：讀月報同一筆每日營收（每日填寫按儲存才會進來） */
function fnReportRev(){
  var daily=(typeof S!=="undefined"&&S&&S.daily)?S.daily:{};
  var y=fnDate.getFullYear(), m=fnDate.getMonth()+1, mKey=y+"-"+fnPad(m), sum=0;
  var days=fnMode==="day"?[fnDate.getDate()]:[];
  if(fnMode!=="day")for(var d=1;d<=new Date(y,m,0).getDate();d++)days.push(d);
  days.forEach(function(d){
    var rec=daily[dayKey("flagship",mKey,d)];
    sum+=(rec&&+rec.revenue)||0;
  });
  return sum;
}

/* ── 手動補登 ──
   兩個用途：夯客時期的舊帳補回來、純賣材料那種沒有預約單的收入。
   一筆同時餵兩張表：類別決定算哪種業績，收款方式決定進哪個現金流欄位。
   點數扣抵、贈送那種選「不進現金流」，業績算、錢不算。 */
async function fnManAdd(){
  var d=document.getElementById("fnMDate").value;
  var ce=document.getElementById("fnMCat");
  var cat=ce?ce.value:(fnCat||"course");
  var amt=Math.round(+document.getElementById("fnMAmt").value||0);
  var way=document.getElementById("fnMWay").value;
  var note=document.getElementById("fnMNote").value.trim();
  if(!d){ alert("請選日期"); return }
  if(!(amt>0)){ alert("金額要大於 0"); return }
  var btn=document.getElementById("fnMAdd");
  btn.disabled=true; btn.textContent="存檔中…";
  try{
    await staffDb(fnf("/manual.json"),{method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({date:d.replace(/-/g,"/"),cat:cat,amount:amt,way:way,
        note:note,dept:"4F",
        by:(typeof ME!=="undefined"&&ME&&ME.displayName)||"",
        at:new Date().toISOString(),voided:false})});
    fnMan=null; await fnLoad(true); fnRender();
  }catch(e){
    alert("存檔失敗："+e.message);
    btn.disabled=false; btn.textContent="新增";
  }
}
async function fnManDel(id){
  if(!confirm("刪掉這筆補登？兩張表的數字都會跟著變。"))return;
  try{
    await staffDb(fnf("/manual/"+id+".json"),{method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({voided:true,voidAt:new Date().toISOString()})});
    fnMan=null; await fnLoad(true); fnRender();
  }catch(e){ alert("刪除失敗："+e.message) }
}

/* ── 畫面 ── */
function fnBar(pct,cls){
  return '<div class="fn-bar"><i class="'+cls+'" style="width:'+Math.max(0,Math.min(100,pct))+'%"></i></div>';
}

/* ── 明細：一筆核銷用掉哪些材料 ──
   庫存那邊核銷時會寫進 autoUsed，帶著 bookingId，直接撈回來就是實際扣的，
   不用再去對課程用料表猜。二選一選了哪個也已經反映在裡面。 */
function fnMaterials(bookingId){
  var out=[];
  try{
    var st=S&&S.inventory&&S.inventory.flagship;
    if(!st||!st.autoUsed||!bookingId)return out;
    var items=(st.items||[]);
    Object.keys(st.autoUsed).forEach(function(dk){
      (st.autoUsed[dk]||[]).forEach(function(r){
        if(String(r.bookingId)!==String(bookingId))return;
        var m=items.filter(function(x){ return String(x.id)===String(r.itemId) })[0];
        out.push({name:m?m.name:("#"+r.itemId),qty:r.qty,
          unit:m?(m.unit||""):"",kind:r.kind||"course"});
      });
    });
  }catch(e){}
  return out;
}

/* 這筆核銷的付款方式與金額，逐項列出 */
function fnPayLines(r){
  var out=[];
  var bw=r.byWay||{};
  Object.keys(bw).forEach(function(k){
    if(+bw[k])out.push({way:fnWayName(k),amt:+bw[k],tag:""});
  });
  if(+r.depositAmt)out.push({way:r.depositWay==="linepay"&&{sys:"預約頁 LINE Pay",link:"匯款網址 LINE Pay"}[r.depositLp]||fnWayName(r.depositWay),amt:+r.depositAmt,tag:"訂金（另一天收）"});
  return out;
}

/* ── 三大類的資料 ── */
function fnCatData(cat){
  var list=[];
  if(cat==="course"){
    (fnDed||[]).forEach(function(r,idx){
      if(!fnInRange(r.date))return;
      var rev=fnCourseRev(r);
      list.push({id:"d"+idx,src:"ded",date:r.date,name:r.customer||"—",
        amt:rev,pay:r.coursePay||"",raw:r});
    });
    (fnMan||[]).forEach(function(r){
      if(!fnInRange(r.date)||r.cat!=="course")return;
      list.push({id:"m"+r._id,src:"man",date:r.date,name:r.note||"手動補登",
        amt:+r.amount||0,pay:r.way||"",raw:r});
    });
  }
  if(cat==="goods"){
    (fnDed||[]).forEach(function(r,idx){
      if(!fnInRange(r.date))return;
      (r.addons||[]).forEach(function(a,ai){
        if(!(+a.amt))return;
        list.push({id:"d"+idx+"a"+ai,src:"addon",date:r.date,
          name:(a.name||"加購")+"　"+(r.customer||""),amt:+a.amt||0,pay:a.way||"",raw:r,addon:a});
      });
    });
    (fnMan||[]).forEach(function(r){
      if(!fnInRange(r.date)||r.cat!=="goods")return;
      list.push({id:"m"+r._id,src:"man",date:r.date,name:r.note||"手動填寫",
        amt:+r.amount||0,pay:r.way||"",raw:r});
    });
  }
  if(cat==="stored"){
    fnRecs().forEach(function(r,i){
      if(!fnIsPlanRec(r))return;
      var ps=fnRecParts(r).map(function(p){ return p.pay }).filter(function(v,j,arr){ return arr.indexOf(v)===j });
      list.push({id:"r"+i,src:"rec",date:fnRecDate(r),name:(r.customer||"—")+"　"+(r.note||r.category||""),
        amt:+r.amount||0,pay:ps.join("＋"),raw:r});
    });
  }
  list.sort(function(a,b){ return a.date<b.date?-1:(a.date>b.date?1:0) });
  return list;
}
var FN_CATNAME={course:"扣課資料",goods:"商品",stored:"預收儲值金"};
var FN_CATNOTE={
  course:"當天上了哪些課、值多少錢。付款方式標在右邊",
  goods:"現金販售的畫布、公仔等，含核銷加購與手動填寫",
  stored:"業績紀錄裡四樓方案類的金額"
};

/* ── 畫面：選單 → 業績統計 → 分類 → 單筆 ── */
function fnDateBar(){
  return '<div class="fn-head">'+
     '<div class="fn-seg">'+
       '<button class="fn-sg'+(fnMode==="day"?" on":"")+'" id="fnDay">每日</button>'+
       '<button class="fn-sg'+(fnMode==="month"?" on":"")+'" id="fnMon">每月</button>'+
     '</div>'+
     '<div class="fn-nav"><button id="fnPrev">‹</button>'+
       '<b>'+fnRangeLabel()+'</b>'+
       '<button id="fnNext">›</button>'+
       '<button class="fn-today" id="fnNow">今天</button></div>'+
     '<button class="fn-re" id="fnRe">重新讀取</button></div>';
}
function fnCrumb(items){
  return '<div class="fn-crumb">'+items.map(function(it,i){
    return i===items.length-1
      ? '<span class="cur">'+fnEsc(it.n)+'</span>'
      : '<a data-go="'+fnEsc(it.k)+'">'+fnEsc(it.n)+'</a><span class="sep">›</span>';
  }).join("")+'</div>';
}

function fnRender(){
  var root=document.getElementById("fnRoot"); if(!root)return;
  if(!fnDed||!fnDep||!fnMan||!fnRec){
    root.innerHTML='<div class="fn-load">讀取中…</div>';
    fnLoad().then(fnRender); return;
  }
  var h="";

  if(fnView==="menu"){
    h+='<div class="fn-sec"><div class="fn-st">報表</div>'+
       '<div class="fn-menu" data-go="cash"><div class="ic">💵</div><div>'+
         '<b>結帳統計</b><i>以支付方式看四樓實際收到多少錢，和業績紀錄同一份</i></div><span>›</span></div>'+
       '<div class="fn-menu" data-go="sales"><div class="ic">📊</div><div>'+
         '<b>業績統計</b><i>當天扣了多少課、賣了多少商品與方案，可以往下看到每一筆</i></div><span>›</span></div>'+
       '</div>';
    root.innerHTML=h;
    root.querySelectorAll("[data-go]").forEach(function(el){
      el.onclick=function(){ fnView=el.dataset.go; fnCat=""; fnItem=""; fnRender() } });
    return;
  }

  h+=fnCrumb(fnView==="cash"
      ? [{k:"menu",n:"報表"},{n:"結帳統計"}]
      : (fnCat
          ? [{k:"menu",n:"報表"},{k:"sales",n:"業績統計"},{n:FN_CATNAME[fnCat]}]
          : [{k:"menu",n:"報表"},{n:"業績統計"}]));
  h+=fnDateBar();
  if(fnErr)h+='<div class="fn-warn">'+fnEsc(fnErr)+'</div>';

  if(fnView==="cash"){
    h+=fnCashHtml();
    root.innerHTML=h; fnBind(root); return;
  }

  /* 業績統計 */
  var s=fnSales();
  if(!fnCat){
    var stored=fnCatData("stored").reduce(function(a,x){ return a+x.amt },0);
    var rev=fnReportRev(), gap=Math.round(s.total-rev);
    h+='<div class="fn-total"><span>營業收入</span><b>'+fnMoney(rev)+'</b></div>';
    h+='<div class="fn-block">'+
       fnCatRow("course","扣課資料",s.course)+
       fnCatRow("goods","商品",s.goods)+
       fnCatRow("stored","預收儲值金",stored)+
       (gap?'<div class="fn-note">營業收入和月報總覽同一筆。扣課和商品是核銷明細，加起來比營業收入'+
         (gap>0?'多 ':'少 ')+fnMoney(Math.abs(gap))+
         '，通常是還沒在每日填寫存營收，或明細含運費。</div>':'')+
       '<div class="fn-note">預收儲值金是業績紀錄裡四樓方案類的金額，不算在營業收入裡——'+
       '那堂課還沒上，之後扣課才會認列。</div></div>';
    if(s.est)
      h+='<div class="fn-warn">有 '+s.est+' 筆堂數扣課查不到方案單價，先用課程費用認列。</div>';
    h+=fnRankHtml(s);
    root.innerHTML=h; fnBind(root); return;
  }

  /* 分類明細 */
  var list=fnCatData(fnCat);
  var sum=list.reduce(function(a,x){ return a+x.amt },0);
  h+='<div class="fn-st" style="margin-bottom:10px">'+FN_CATNAME[fnCat]+
     '<span>'+FN_CATNOTE[fnCat]+'</span></div>';
  h+='<div class="fn-total"><span>'+FN_CATNAME[fnCat]+'合計　'+list.length+' 筆</span><b>'+
     fnMoney(sum)+'</b></div>';
  if(fnCat==="goods")h+=fnAddBox(fnCat);
  h+='<div class="fn-block">';
  if(!list.length)h+='<div class="fn-none">這個範圍沒有資料</div>';
  list.forEach(function(x){
    var open=fnItem===x.id;
    h+='<div class="fn-irow'+(open?" on":"")+'" data-i="'+fnEsc(x.id)+'">'+
       '<span class="d">'+fnEsc(String(x.date).slice(5))+'</span>'+
       '<span class="n">'+fnEsc(x.name)+'</span>'+
       '<span class="w">'+fnEsc(fnWayName(x.pay))+'</span>'+
       '<span class="a">'+fnMoney(x.amt)+'</span></div>';
    if(open)h+=fnDetailHtml(x);
  });
  h+='</div>';
  root.innerHTML=h; fnBind(root);
}

function fnCatRow(k,n,amt){
  return '<div class="fn-crow" data-cat="'+k+'">'+
    '<span class="n" style="flex:1">'+fnEsc(n)+'</span>'+
    '<span class="a">'+fnMoney(amt)+'</span>'+
    '<span style="flex:0 0 14px;color:var(--fnMute)">›</span></div>';
}

/* 單筆明細。扣課要看到課程、老師、材料 */
function fnDetailHtml(x){
  var h='<div class="fn-cdet">';
  if(x.src==="ded"){
    var r=x.raw;
    var cs=(r.courses&&r.courses.length)
      ? r.courses.map(function(c){ return c.name+(c.spec?"（"+c.spec+"）":"") }).join("、")
      : (r.items||"—");
    h+='<div class="fn-dl"><span>業績記入日期</span><b>'+fnEsc(r.date)+'</b></div>';
    h+='<div class="fn-dl"><span>課程</span><b>'+fnEsc(cs)+'</b></div>';
    h+='<div class="fn-dl"><span>上課老師</span><b>'+fnEsc(r.teacher||"—")+'</b></div>';
    h+='<div class="fn-dl"><span>客人</span><b>'+fnEsc(r.customer||"—")+
       (r.phone?'　<span style="font-weight:400;color:var(--fnMute)">'+fnEsc(r.phone)+'</span>':'')+'</b></div>';
    h+='<div class="fn-dl"><span>人數</span><b>'+((+r.people)||1)+' 位</b></div>';
    if(r.coursePay==="sessions")
      h+='<div class="fn-dl"><span>堂數折算</span><b>'+
         (r.sessionUnit?("一堂 "+fnMoney(r.sessionUnit)+(r.sessionPlan?"（"+fnEsc(r.sessionPlan)+"）":"")):"查不到方案單價")+
         '</b></div>';
    var pl=fnPayLines(r);
    h+='<div class="fn-dsub">付款</div>';
    if(!pl.length)h+='<div class="fn-dl"><span>—</span><b>—</b></div>';
    pl.forEach(function(p){
      h+='<div class="fn-dl"><span>'+fnEsc(p.way)+(p.tag?'　<i style="font-style:normal;color:var(--fnMute)">'+fnEsc(p.tag)+'</i>':'')+
         '</span><b>'+fnMoney(p.amt)+'</b></div>';
    });
    var mats=fnMaterials(r.bookingId);
    h+='<div class="fn-dsub">使用材料</div>';
    if(!mats.length)h+='<div class="fn-dl"><span>沒有扣料</span><b>—</b></div>';
    mats.forEach(function(m){
      h+='<div class="fn-dl"><span>'+fnEsc(m.name)+(m.kind==="addon"?"（加購）":"")+
         '</span><b>'+m.qty+' '+fnEsc(m.unit)+'</b></div>';
    });
    h+='<div class="fn-dl tot"><span>認列金額</span><b>'+fnMoney(x.amt)+'</b></div>';
  }else if(x.src==="addon"){
    h+='<div class="fn-dl"><span>日期</span><b>'+fnEsc(x.date)+'</b></div>';
    h+='<div class="fn-dl"><span>品項</span><b>'+fnEsc(x.addon.name||"加購")+'</b></div>';
    h+='<div class="fn-dl"><span>來自</span><b>核銷加購・'+fnEsc(x.raw.customer||"—")+'</b></div>';
    h+='<div class="fn-dl"><span>付款方式</span><b>'+fnEsc(fnWayName(x.pay))+'</b></div>';
    h+='<div class="fn-dl tot"><span>金額</span><b>'+fnMoney(x.amt)+'</b></div>';
  }else if(x.src==="rec"){
    var rr=x.raw;
    h+='<div class="fn-dl"><span>日期</span><b>'+fnEsc(x.date)+'</b></div>';
    h+='<div class="fn-dl"><span>客人</span><b>'+fnEsc(rr.customer||"—")+'</b></div>';
    h+='<div class="fn-dl"><span>種類</span><b>'+fnEsc(rr.category||"—")+'</b></div>';
    h+='<div class="fn-dl"><span>業務</span><b>'+fnEsc(rr.staff||"—")+'</b></div>';
    if(rr.note)h+='<div class="fn-dl"><span>備註</span><b>'+fnEsc(rr.note)+'</b></div>';
    h+='<div class="fn-dsub">付款</div>';
    fnRecParts(rr).forEach(function(p){
      h+='<div class="fn-dl"><span>'+fnEsc(p.pay||"—")+'</span><b>'+fnMoney(p.amt)+'</b></div>';
    });
    h+='<div class="fn-dl tot"><span>金額</span><b>'+fnMoney(x.amt)+'</b></div>';
  }else if(x.src==="plan"){
    var p=x.raw;
    h+='<div class="fn-dl"><span>日期</span><b>'+fnEsc(x.date)+'</b></div>';
    h+='<div class="fn-dl"><span>方案</span><b>'+fnEsc(p.plan||"—")+'</b></div>';
    h+='<div class="fn-dl"><span>客人</span><b>'+fnEsc(p.name||p.phone||"—")+'</b></div>';
    if(+p.points)  h+='<div class="fn-dl"><span>給點數</span><b>'+(+p.points).toLocaleString()+' 點</b></div>';
    if(+p.sessions)h+='<div class="fn-dl"><span>給堂數</span><b>'+(+p.sessions)+' 堂</b></div>';
    if(+p.voucher) h+='<div class="fn-dl"><span>表框折價金</span><b>'+fnMoney(p.voucher)+'</b></div>';
    h+='<div class="fn-dl"><span>付款方式</span><b>'+fnEsc(fnWayName(x.pay))+'</b></div>';
    if(+p.depositUsed){
      h+='<div class="fn-dl"><span>方案售價</span><b>'+fnMoney(x.amt)+'</b></div>';
      h+='<div class="fn-dl"><span>訂金抵扣</span><b>−'+fnMoney(p.depositUsed)+'</b></div>';
      h+='<div class="fn-dl tot"><span>當天實收</span><b>'+fnMoney(p.paid)+'</b></div>';
    }else
    h+='<div class="fn-dl tot"><span>實收金額</span><b>'+fnMoney(x.amt)+'</b></div>';
  }else{
    var m2=x.raw;
    h+='<div class="fn-dl"><span>日期</span><b>'+fnEsc(x.date)+'</b></div>';
    h+='<div class="fn-dl"><span>備註</span><b>'+fnEsc(m2.note||"—")+'</b></div>';
    h+='<div class="fn-dl"><span>付款方式</span><b>'+fnEsc(fnWayName(x.pay))+'</b></div>';
    h+='<div class="fn-dl"><span>登記人</span><b>'+fnEsc(m2.by||"—")+'</b></div>';
    h+='<div class="fn-dl tot"><span>金額</span><b>'+fnMoney(x.amt)+'</b></div>';
    h+='<div style="margin-top:10px"><button class="fn-del" data-del="'+fnEsc(m2._id)+
       '" style="width:auto;padding:0 12px">刪除這筆</button></div>';
  }
  h+='</div>';
  return h;
}

/* 商品與方案可以直接在這一頁補一筆 */
function fnAddBox(cat){
  var n=FN_CATNAME[cat];
  return '<div class="fn-block"><div class="fn-bt">手動新增一筆'+n+
    '<button class="fn-re" id="fnReAdd">重新讀取</button></div>'+
    '<div class="fn-mf">'+
     '<div class="fn-mi"><label>日期</label><input type="date" id="fnMDate"></div>'+
     '<div class="fn-mi"><label>金額</label><input id="fnMAmt" inputmode="numeric" placeholder="0"></div>'+
     '<div class="fn-mi"><label>收款方式</label><select id="fnMWay">'+
       FN_MWAYS.map(function(w){ return '<option value="'+w.k+'">'+w.n+'</option>' }).join("")+
     '</select></div>'+
     '<div class="fn-mi wide"><label>備註</label>'+
       '<input id="fnMNote" placeholder="'+(cat==="goods"?"例：賣畫布一張、公仔兩個":"例：補登夯客賣出的方案")+'"></div>'+
     '<div class="fn-mi"><label>&nbsp;</label>'+
       '<button class="fn-add" id="fnMAdd">新增</button></div>'+
    '</div><input type="hidden" id="fnMCat" value="'+cat+'"></div>';
}

function fnRankHtml(s){
  var h='<div class="fn-block"><div class="fn-bt">課程排行'+
        '<span style="color:var(--fnMute)">點課名看明細</span></div>';
  if(!s.rows.length){ h+='<div class="fn-none">這個範圍還沒有核銷紀錄</div></div>'; return h }
  var base=s.rows[0].amt||1;
  s.rows.forEach(function(g,i){
    var open=fnOpen===g.name;
    h+='<div class="fn-crow'+(open?" on":"")+'" data-c="'+fnEsc(g.name)+'">'+
       '<span class="i">'+(i+1)+'</span>'+
       '<span class="n">'+fnEsc(g.name)+'</span>'+
       '<span class="b">'+fnBar(g.amt/base*100,"c1")+'</span>'+
       '<span class="t">'+g.times+' 堂・'+g.people+' 人</span>'+
       '<span class="a">'+fnMoney(g.amt)+'</span></div>';
    if(open){
      h+='<div class="fn-cdet">';
      var sp=Object.keys(g.specs);
      if(sp.length>1||(sp.length===1&&sp[0]!=="—"))
        h+='<div class="fn-cspec">規格：'+sp.map(function(k){
          return fnEsc(k)+' ×'+g.specs[k] }).join('　')+'</div>';
      h+='<table class="fn-ct"><thead><tr><th>日期</th><th>客人</th><th>付款</th>'+
         '<th>老師</th><th style="text-align:right">金額</th></tr></thead><tbody>';
      g.logs.slice().sort(function(x,y){ return x.date<y.date?-1:1 }).forEach(function(l){
        h+='<tr><td>'+fnEsc(String(l.date).slice(5))+'</td>'+
           '<td>'+fnEsc(l.name||"—")+'</td>'+
           '<td>'+fnEsc(fnWayName(l.pay))+'</td>'+
           '<td>'+fnEsc(l.teacher||"—")+'</td>'+
           '<td style="text-align:right">'+fnMoney(l.amt)+'</td></tr>';
      });
      h+='</tbody></table></div>';
    }
  });
  var tt=s.rows.reduce(function(a,g){ return a+g.times },0);
  var pp=s.rows.reduce(function(a,g){ return a+g.people },0);
  h+='<div class="fn-sub"><span>合計 '+tt+' 堂・'+pp+' 人</span><b>'+
     fnMoney(s.rows.reduce(function(a,g){ return a+g.amt },0))+'</b></div></div>';
  return h;
}

function fnCashHtml(){
  var c=fnCash();
  var h='<div class="fn-st" style="margin-bottom:10px">結帳統計'+
        '<span>'+(fnMode==="day"?"這天":"這個月")+'四樓實際收到的錢，和業績紀錄同一份</span></div>';
  h+='<div class="fn-total"><span>總收款</span><b>'+fnMoney(c.total)+'</b></div>';
  h+='<div class="fn-grid">'+
     '<div class="fn-kpi"><span>賣方案</span><b>'+fnMoney(c.plan)+'</b><i>方案、入會</i></div>'+
     '<div class="fn-kpi"><span>其他收款</span><b>'+fnMoney(c.other)+'</b><i>體驗、單堂、商品等</i></div></div>';
  FN_RECWAYS.forEach(function(w){
    var t=c.by[w.k];
    if(!t&&(w.k==="online"||w.k==="other"))return;
    h+='<div class="fn-block'+(t?"":" off")+'"><div class="fn-sub" style="border-top:0;margin-top:0;padding-top:0"><span>'+w.n+'</span><b>'+fnMoney(t)+'</b></div></div>';
  });
  if(c.pending)h+='<div class="fn-warn">還有 '+fnMoney(c.pending)+' 未入帳，沒有算進總收款。</div>';
  if(c.notes.length)h+='<div class="fn-warn">'+c.notes.map(fnEsc).join("<br>")+'</div>';
  return h;
}

function fnBind(root){
  root.querySelectorAll("[data-go]").forEach(function(el){
    el.onclick=function(){ fnView=el.dataset.go; fnCat=""; fnItem=""; fnRender() } });
  root.querySelectorAll("[data-cat]").forEach(function(el){
    el.onclick=function(){ fnCat=el.dataset.cat; fnItem=""; fnRender() } });
  root.querySelectorAll("[data-i]").forEach(function(el){
    el.onclick=function(){ fnItem=(fnItem===el.dataset.i)?"":el.dataset.i; fnRender() } });
  root.querySelectorAll("[data-c]").forEach(function(el){
    el.onclick=function(){ fnOpen=(fnOpen===el.dataset.c)?"":el.dataset.c; fnRender() } });
  root.querySelectorAll("[data-del]").forEach(function(el){
    el.onclick=function(ev){ ev.stopPropagation(); fnManDel(el.dataset.del) } });
  var md=document.getElementById("fnMDate");
  if(md)md.value=(fnMode==="day"?fnDs(fnDate):fnDs(new Date())).replace(/\//g,"-");
  var ma=document.getElementById("fnMAdd");
  if(ma)ma.onclick=fnManAdd;
  var d1=document.getElementById("fnDay");
  if(d1)d1.onclick=function(){ fnMode="day"; fnItem=""; fnRender() };
  var d2=document.getElementById("fnMon");
  if(d2)d2.onclick=function(){ fnMode="month"; fnItem=""; fnRender() };
  var p1=document.getElementById("fnPrev");
  if(p1)p1.onclick=function(){ fnItem=""; fnShift(-1) };
  var p2=document.getElementById("fnNext");
  if(p2)p2.onclick=function(){ fnItem=""; fnShift(1) };
  var nw=document.getElementById("fnNow");
  if(nw)nw.onclick=function(){ fnDate=new Date(); fnItem="";
    if(window.otto2SetMonth)otto2SetMonth(fnDate.getFullYear(),fnDate.getMonth()+1);
    fnRender() };
  var re=document.getElementById("fnRe");
  if(re)re.onclick=function(){ fnDed=null; fnDep=null; fnMan=null; fnRec=null; window.fbSalesRaw=null; fnRender() };
  /* 手動新增表旁邊也放一顆，新增完不用捲回最上面才能刷新列表 */
  var reAdd=document.getElementById("fnReAdd");
  if(reAdd)reAdd.onclick=function(){ fnDed=null; fnDep=null; fnMan=null; fnRec=null; window.fbSalesRaw=null; fnRender() };
}
window.renderFinance=fnRender;
/* 右上角月份選到別的月：切到「每月」看整個月。已經在這個月就不動（回傳 false），才不會打斷用 ‹ › 一天天看 */
window.fnGoToMonth=function(y,m){
  if(fnDate.getFullYear()===y&&fnDate.getMonth()+1===m)return false;
  var t=new Date();
  fnDate=(t.getFullYear()===y&&t.getMonth()+1===m)?t:new Date(y,m-1,1);
  fnMode="month"; fnItem="";
  return true;
};

/* ── 樣式 ── */
(function(){
  var css=
  "#fnRoot{--fnNavy:#2b2926;--fnInk:#2b2926;--fnMute:#948e83;--fnLine:#ece7dc;"+
    "--fnSoft:#f7f5f0;--fnOk:#12805C;--fnGold:#c9a84c;color:var(--fnInk)}"+
  "#fnRoot *{box-sizing:border-box}"+
  ".fn-load{padding:40px 0;text-align:center;color:#948e83;font-size:var(--fs-md)}"+
  ".fn-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px}"+
  ".fn-seg{display:flex;background:#f0ece2;border-radius:10px;padding:3px}"+
  ".fn-sg{border:0;background:transparent;padding:7px 15px;border-radius:8px;font-size:var(--fs-md);"+
    "color:#6b665e;cursor:pointer;font-family:inherit}"+
  ".fn-sg.on{background:#fff;color:var(--fnNavy);font-weight:600;box-shadow:0 1px 2px rgba(43,41,38,.08)}"+
  ".fn-nav{display:flex;align-items:center;gap:6px}"+
  ".fn-nav button{width:32px;height:32px;border:1px solid #e2ddd2;background:#fff;border-radius:9px;"+
    "font-size:17px;color:#6b665e;cursor:pointer;line-height:1;font-family:inherit}"+
  ".fn-nav b{font-size:var(--fs-lg);min-width:172px;text-align:center;color:var(--fnInk)}"+
  ".fn-nav .fn-today{width:auto;padding:0 13px;font-size:var(--fs-md);color:#a67c28;font-weight:600}"+
  ".fn-re{margin-left:auto;border:1px solid #e2ddd2;background:#fff;border-radius:9px;"+
    "padding:7px 13px;font-size:var(--fs-sm);color:#6b665e;cursor:pointer;font-family:inherit}"+
  ".fn-sec{margin-bottom:30px}"+
  ".fn-st{font-size:var(--fs-lg);font-weight:600;color:var(--fnInk);margin-bottom:14px;"+
    "display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}"+
  ".fn-st span{font-size:var(--fs-sm);font-weight:400;color:var(--fnMute)}"+
  ".fn-grid{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px}"+
  ".fn-kpi{flex:1;min-width:150px;background:#fff;border-radius:14px;padding:15px 16px;"+
    "box-shadow:0 1px 3px rgba(43,41,38,.06);border:1px solid #e2ddd2}"+
  ".fn-kpi span{display:block;font-size:var(--fs-sm);color:var(--fnMute)}"+
  ".fn-kpi b{display:block;font-size:24px;font-weight:700;color:var(--fnNavy);"+
    "line-height:1.2;margin-top:4px;font-variant-numeric:tabular-nums}"+
  ".fn-kpi i{display:block;font-size:var(--fs-xs);color:var(--fnMute);font-style:normal;margin-top:3px}"+
  /* 合計：以前深藍底白字，整頁最搶眼卻跟系統其他地方不搭 → 改成淡金底，跟統計卡的重點格同一套 */
  ".fn-total{background:rgba(201,168,76,.08);border:1px solid rgba(201,168,76,.32);border-radius:14px;padding:16px 18px;margin-bottom:12px;"+
    "display:flex;align-items:baseline;justify-content:space-between}"+
  ".fn-total span{font-size:var(--fs-md);color:#8a6a1f;font-weight:600}"+
  ".fn-total b{font-size:28px;color:#2b2926;font-weight:700;font-variant-numeric:tabular-nums}"+
  ".fn-block{background:#fff;border-radius:14px;padding:14px 16px;margin-bottom:10px;"+
    "box-shadow:0 1px 3px rgba(43,41,38,.06);border:1px solid #e2ddd2}"+
  ".fn-block.off{opacity:.55}"+
  ".fn-block.cult{box-shadow:0 1px 3px rgba(43,41,38,.06),inset 3px 0 0 var(--fnGold)}"+
  ".fn-bt{font-size:var(--fs-md);font-weight:600;margin-bottom:10px;display:flex;align-items:baseline;gap:8px}"+
  ".fn-bt span{font-size:var(--fs-xs);font-weight:400;color:var(--fnGold)}"+
  ".fn-row{display:flex;align-items:center;gap:10px;padding:7px 0}"+
  ".fn-rl{flex:0 0 auto;min-width:150px;font-size:var(--fs-md)}"+
  ".fn-rb{flex:1;min-width:60px}"+
  ".fn-rp{flex:0 0 52px;text-align:right;font-size:var(--fs-sm);color:var(--fnMute);"+
    "font-variant-numeric:tabular-nums}"+
  ".fn-ra{flex:0 0 92px;text-align:right;font-size:var(--fs-md);font-weight:600;"+
    "font-variant-numeric:tabular-nums}"+
  ".fn-bar{height:7px;background:#f0ece2;border-radius:99px;overflow:hidden}"+
  ".fn-bar i{display:block;height:100%;border-radius:99px}"+
  ".fn-bar .c1{background:#4C6FB1}.fn-bar .c2{background:#3FA694}"+
  ".fn-bar .c3{background:#E0A93C}.fn-bar .c4{background:#8A7BC8}"+
  ".fn-line{display:flex;justify-content:space-between;padding:6px 0;font-size:var(--fs-md)}"+
  ".fn-line span{color:#6b665e}"+
  ".fn-line b{font-weight:500;font-variant-numeric:tabular-nums}"+
  ".fn-sub{display:flex;justify-content:space-between;padding:9px 0 0;margin-top:5px;"+
    "border-top:1px solid var(--fnLine);font-size:var(--fs-md)}"+
  ".fn-sub span{color:var(--fnNavy);font-weight:600}"+
  ".fn-sub b{color:var(--fnNavy);font-weight:700;font-variant-numeric:tabular-nums}"+
  ".fn-foot{font-size:var(--fs-sm);color:var(--fnMute);margin-top:8px;line-height:1.7}"+
  ".fn-hint{font-size:var(--fs-sm);color:var(--fnMute);margin-top:8px;line-height:1.7;"+
    "background:var(--fnSoft);border-radius:10px;padding:10px 13px}"+
  ".fn-note{font-size:var(--fs-xs);color:var(--fnMute);margin-top:8px;line-height:1.6}"+
  ".fn-warn{background:#FDF4E3;color:#8A6400;font-size:var(--fs-sm);padding:11px 13px;"+
    "border-radius:10px;margin-bottom:12px;line-height:1.7}"+
  ".fn-crow{display:flex;align-items:center;gap:10px;padding:9px 0;cursor:pointer;"+
    "border-bottom:1px solid #f3f0ea}"+
  ".fn-crow:hover{background:#fbfaf6}"+
  ".fn-crow.on{background:#faf7ef}"+
  ".fn-crow .i{flex:0 0 24px;font-size:var(--fs-sm);color:var(--fnMute);text-align:center}"+
  ".fn-crow .n{flex:0 0 205px;font-size:var(--fs-md);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"+
  ".fn-crow .b{flex:1;min-width:50px}"+
  ".fn-crow .t{flex:0 0 108px;text-align:right;font-size:var(--fs-sm);color:var(--fnMute)}"+
  ".fn-crow .a{flex:0 0 102px;text-align:right;font-size:var(--fs-md);font-weight:600;"+
    "font-variant-numeric:tabular-nums}"+
  ".fn-cdet{background:#faf7ef;border-radius:10px;padding:12px 14px;margin:2px 0 10px}"+
  ".fn-cspec{font-size:var(--fs-sm);color:var(--fnMute);margin-bottom:9px}"+
  ".fn-ct{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}"+
  ".fn-ct th{text-align:left;color:var(--fnMute);font-weight:400;padding:4px 6px;"+
    "border-bottom:1px solid #e2ddd2}"+
  ".fn-ct td{padding:5px 6px;border-bottom:1px solid #ece7dc}"+
  ".fn-menu{display:flex;align-items:center;gap:14px;background:#fff;border-radius:14px;"+
    "padding:18px 18px;margin-bottom:11px;cursor:pointer;box-shadow:0 1px 3px rgba(43,41,38,.06);border:1px solid #e2ddd2}"+
  ".fn-menu:hover{box-shadow:0 2px 10px rgba(43,41,38,.10)}"+
  ".fn-menu .ic{flex:0 0 40px;height:40px;border-radius:11px;background:#f7f0de;"+
    "display:flex;align-items:center;justify-content:center;font-size:19px}"+
  ".fn-menu b{display:block;font-size:var(--fs-lg);margin-bottom:3px}"+
  ".fn-menu i{font-style:normal;font-size:var(--fs-sm);color:var(--fnMute);line-height:1.6}"+
  ".fn-menu>span:last-child{margin-left:auto;color:var(--fnMute);font-size:20px}"+
  ".fn-crumb{display:flex;align-items:center;gap:8px;font-size:var(--fs-md);margin-bottom:16px;flex-wrap:wrap}"+
  ".fn-crumb a{color:#8a6a1f;cursor:pointer;font-weight:600;background:#f7f0de;"+
    "padding:6px 13px;border-radius:9px;text-decoration:none}"+
  ".fn-crumb a:hover{background:#efe4c8}"+
  ".fn-crumb .sep{color:var(--fnMute)}"+
  ".fn-crumb .cur{color:var(--fnMute)}"+
  ".fn-irow{display:flex;align-items:center;gap:10px;padding:10px 0;cursor:pointer;"+
    "border-bottom:1px solid #f3f0ea;font-size:var(--fs-md)}"+
  ".fn-irow:hover{background:#fbfaf6}.fn-irow.on{background:#faf7ef}"+
  ".fn-irow .d{flex:0 0 52px;color:var(--fnMute);font-variant-numeric:tabular-nums}"+
  ".fn-irow .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"+
  ".fn-irow .w{flex:0 0 80px;text-align:right;font-size:var(--fs-sm);color:var(--fnMute)}"+
  ".fn-irow .a{flex:0 0 98px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}"+
  ".fn-dl{display:flex;justify-content:space-between;gap:12px;padding:6px 0;font-size:var(--fs-md)}"+
  ".fn-dl span{color:#6b665e;flex:0 0 auto}"+
  ".fn-dl b{font-weight:500;text-align:right}"+
  ".fn-dl.tot{border-top:1px solid #e2ddd2;margin-top:6px;padding-top:9px}"+
  ".fn-dl.tot span,.fn-dl.tot b{color:var(--fnNavy);font-weight:700}"+
  ".fn-dsub{font-size:var(--fs-xs);color:var(--fnMute);margin-top:11px;padding-top:8px;"+
    "border-top:1px solid #e2ddd2}"+
  ".fn-mf{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;"+
    "align-items:end;margin-bottom:4px}"+
  ".fn-mi.wide{grid-column:span 2}"+
  ".fn-mi label{display:block;font-size:var(--fs-xs);color:var(--fnMute);margin-bottom:4px}"+
  ".fn-mi input,.fn-mi select{width:100%;height:38px;padding:0 10px;border:1px solid #e2ddd2;"+
    "border-radius:9px;font-size:var(--fs-md);font-family:inherit;background:#fff;color:var(--fnInk)}"+
  ".fn-add{width:100%;height:38px;border:1px solid #c9a84c;border-radius:8px;background:#c9a84c;"+
    "color:#2b2410;font-size:var(--fs-md);font-weight:600;cursor:pointer;font-family:inherit}"+
  ".fn-add:hover{background:#a67c28;border-color:#a67c28;color:#fff}"+
  ".fn-add:disabled{opacity:.6;cursor:default}"+
  ".fn-none{font-size:var(--fs-sm);color:var(--fnMute);padding:14px 0 2px}"+
  ".fn-mlist{margin-top:14px;border-top:1px solid var(--fnLine);padding-top:6px}"+
  ".fn-mrow{display:flex;align-items:center;gap:10px;padding:8px 0;font-size:var(--fs-md);"+
    "border-bottom:1px solid #f3f0ea}"+
  ".fn-mrow .d{flex:0 0 44px;color:var(--fnMute);font-variant-numeric:tabular-nums}"+
  ".fn-mrow .c{flex:0 0 84px}"+
  ".fn-mrow .w{flex:0 0 72px;color:var(--fnMute);font-size:var(--fs-sm)}"+
  ".fn-mrow .n{flex:1;min-width:0;color:var(--fnMute);font-size:var(--fs-sm);"+
    "overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"+
  ".fn-mrow .a{flex:0 0 84px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}"+
  ".fn-del{flex:0 0 auto;width:28px;height:28px;border:1px solid #e8c9c5;border-radius:6px;background:#fff;"+
    "color:#b5473a;font-size:var(--fs-sm);cursor:pointer;font-family:inherit;line-height:1}"+
  ".fn-del:hover{background:#fdf1ef;border-color:#d64545;color:#d64545}"+
  "@media(max-width:640px){.fn-rl{min-width:104px;font-size:var(--fs-sm)}"+
    ".fn-nav b{min-width:128px;font-size:var(--fs-md)}"+
    ".fn-crow .n{flex-basis:120px;font-size:var(--fs-sm)}.fn-crow .b{display:none}"+
    ".fn-crow .t{flex-basis:86px;font-size:var(--fs-xs)}.fn-crow .a{flex-basis:92px;font-size:var(--fs-md)}"+
    ".fn-irow .n{font-size:var(--fs-sm)}.fn-irow .w{flex-basis:64px;font-size:var(--fs-xs)}"+
    ".fn-irow .a{flex-basis:86px}"+
    ".fn-mf{grid-template-columns:1fr 1fr}.fn-mi.wide{grid-column:span 2}"+
    ".fn-mrow{flex-wrap:wrap;gap:6px 10px}.fn-mrow .n{flex:1 0 100%;order:9}}";
  var st=document.createElement("style");
  st.textContent=css; document.head.appendChild(st);
})();

})();
