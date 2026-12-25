// 存檔合併（app.js mergeFromCloud）的測試。執行：node test/merge.test.js
const fs=require('fs'),assert=require('assert');const s=fs.readFileSync(__dirname+'/../app.js','utf8');const i=s.indexOf('function canonItem'),j=s.indexOf('async function doSave');
const M=new Function('var S;'+s.slice(i,j)+';return {mark:(l,p,x)=>{S=l;tombstoneMark(p,x)},path:(l,p)=>{S=l;tombstonePath(p)},merge:(l,c,b)=>{S=l;mergeFromCloud(S,c,b);return S}}')();
const C=x=>JSON.parse(JSON.stringify(x));let n=0;
// 真的 Firebase 不存空的
const store=x=>{const f=v=>{if(v==null)return;if(Array.isArray(v)){const a=v.map(f);return a.some(q=>q!==undefined)?a:undefined}if(typeof v!='object')return v;const o={};let h=0;for(const k of Object.keys(v).sort()){const q=f(v[k]);if(q!==undefined){o[k]=q;h=1}}return h?o:undefined};return f(x)||{}};
class Dev{constructor(net){this.net=net;this.load()}load(){this.S=C(this.net.v);this.base=C(this.net.v)}save(noBase){M.merge(this.S,C(this.net.v),noBase?null:this.base);this.base=C(this.S);this.net.v=store(C(this.S))}
 del(arr,k,p,pred){const x=arr().find(pred);M.mark(this.S,p,x);arr().splice(arr().indexOf(x),1)}}
const t=(name,init,fn)=>{const net={v:store(init)};fn(net,new Dev(net),new Dev(net));n++;console.log('OK ',name)};
const init={cm:{m:[{id:1,a:1},{id:2,a:2}]},d:{x:{entries:[{note:'甲'},{note:'乙'}]}},w:{k1:{s:5},k2:{s:6}},base:{z:30000,y:20000}};
const ids=(net)=>((net.v.cm||{}).m||[]).map(x=>x.id);
t('別台刪掉，不復活',init,(net,A,B)=>{A.del(()=>A.S.cm.m,0,'cm.m',x=>x.id==2);A.save();B.save();B.save();A.save();assert.deepEqual(ids(net),[1])});
t('沒編號的刪掉，不復活',init,(net,A,B)=>{A.del(()=>A.S.d.x.entries,0,'d.x.entries',x=>x.note=='甲');A.save();B.save();assert.deepEqual(net.v.d.x.entries,[{note:'乙'}])});
t('刪到一筆不剩，不復活',init,(net,A,B)=>{for(const q of ['甲','乙'])A.del(()=>A.S.d.x.entries,0,'d.x.entries',x=>x.note==q);A.save();B.save();assert.equal(net.v.d,undefined)});
t('刪掉後再加一模一樣的，兩台都留得住',init,(net,A,B)=>{A.del(()=>A.S.d.x.entries,0,'d.x.entries',x=>x.note=='甲');A.save();A.S.d.x.entries.push({note:'甲'});A.save();B.save();A.save();B.load();B.save();assert.equal(net.v.d.x.entries.length,2)});
t('加回來又刪掉，刪得掉',init,(net,A,B)=>{const e=()=>A.S.d.x.entries;A.del(e,0,'d.x.entries',x=>x.note=='甲');A.save();e().push({note:'甲'});A.save();A.del(e,0,'d.x.entries',x=>x.note=='甲');A.save();B.save();assert.equal(net.v.d.x.entries.length,1)});
t('一台刪、另一台同時新增',init,(net,A,B)=>{A.del(()=>A.S.cm.m,0,'cm.m',x=>x.id==1);B.S.cm.m.push({id:3,a:3});A.save();B.save();A.save();assert.deepEqual(ids(net).sort(),[2,3])});
t('改成已撥款，不被舊畫面改回去',init,(net,A,B)=>{A.S.cm.m[0].a=9;A.save();B.S.cm.m[1].a=8;B.save();A.save();assert.deepEqual(net.v.cm.m.map(x=>x.a),[9,8])});
t('改底薪，不被舊畫面改回去；各改各的都留',init,(net,A,B)=>{A.S.base.z=1;A.save();B.S.base.y=2;B.save();A.save();assert.deepEqual(net.v.base,{y:2,z:1})});
t('兩台都改同一格：後存的算數',init,(net,A,B)=>{A.S.base.z=1;A.save();B.S.base.z=2;B.save();assert.equal(net.v.base.z,2)});
t('清掉一週盤點，不復活',init,(net,A,B)=>{M.path(A.S,'w.k1');delete A.S.w.k1;A.save();B.save();assert.deepEqual(net.v.w,{k2:{s:6}})});
t('一台清掉、另一台剛好在填：填的留著',init,(net,A,B)=>{M.path(A.S,'w.k1');delete A.S.w.k1;A.save();B.S.w.k1.s=7;B.save();assert.equal(net.v.w.k1.s,7)});
t('清掉後重新盤點，別台看得到也不會弄丟',init,(net,A,B)=>{M.path(A.S,'w.k1');delete A.S.w.k1;A.save();A.S.w.k1={s:1};A.save();B.save();A.save();assert.equal(net.v.w.k1.s,1);B.load();assert.equal(B.S.w.k1.s,1)});
t('本機莫名少一筆（沒有刪除紀錄）：補回來',init,(net,A,B)=>{A.S.cm.m.pop();A.S.base={};A.save();assert.deepEqual(ids(net),[1,2]);assert.equal(net.v.base.z,30000)});
t('重整後補存（沒有上次的樣子）：別台刪的一樣不復活、自己加的留著',init,(net,A,B)=>{A.del(()=>A.S.cm.m,0,'cm.m',x=>x.id==2);A.save();B.S.cm.m.push({id:5,a:5});B.save(true);assert.deepEqual(ids(net),[1,5])});
// 亂數：很多台隨便加、改、刪、存、重整，最後要跟「每個動作照順序做」一樣（同一筆不重複、刪了不回來、沒刪的不會少）
for(let seed=1;seed<=400;seed++){let q=seed*7919,ops=[0,0,0,0];const R=m=>{q=(q+0x6D2B79F5)|0;let t=Math.imul(q^q>>>15,1|q);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)%m};const so=o=>((o||{}).m||[]).slice().sort((a,b)=>a.id-b.id);const net={v:store({l:{m:[{id:1,v:0},{id:2,v:0}]}})},D=[0,1,2].map(()=>new Dev(net)),all=new Set([1,2]),dead=new Set();let nid=3;
 for(let k=0;k<60;k++){const d=D[R(3)],L=()=>(d.S.l=d.S.l||{}).m=d.S.l.m||[];const op=R(4);ops[op]++;switch(op){case 0:L().push({id:nid,v:0});all.add(nid++);break;case 1:if(L().length){const x=L()[R(L().length)];M.mark(d.S,'l.m',x);d.S.l.m=L().filter(y=>y!==x);dead.add(x.id)}break;case 2:if(L().length)L()[R(L().length)].v=k;break;default:d.save()}}
 for(let z=0;z<2;z++)D.forEach(d=>d.save());const got=((net.v.l||{}).m||[]).map(x=>x.id).sort((a,b)=>a-b),want=[...all].filter(x=>!dead.has(x)).sort((a,b)=>a-b);assert.deepEqual(got,want,'seed '+seed);D.forEach(d=>assert.deepEqual(so(store(d.S).l),so(net.v.l),'同步 '+seed));if(seed==1)console.log('第一局：加/刪/改/存',ops,'剩',got.length,'刪了',dead.size) }
console.log('OK  亂數 400 局、三台隨便加改刪');
