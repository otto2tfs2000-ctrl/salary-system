// 每位換畫布：扣庫存的算法（inventory.js）。執行：node test/swap.test.js
const fs=require('fs'),assert=require('assert');const s=fs.readFileSync(__dirname+'/../inventory.js','utf8');
const cut=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b));
const src=cut('function invUsePlan','function invNameKey')+cut('function invNameKey','function invGtTarget');
const mats=[['1','4F','畫布'],['2','6F','畫布'],['3','12F','畫布'],['4','LED','飾品配件'],['5','A4框','框木板'],['6','A5框','框木板']].map(([id,name,cat])=>({id,name,cat}));
const S={recipes:{'水晶|4F':{items:[{id:'1',qty:1},{id:'4',qty:1}]},'雙框':{items:[{id:'5',qty:1},{id:'6',qty:1}]},'兩張':{items:[{id:'1',qty:2}]}}};
const M=new Function('S','invRecipeMats','invGtTarget','getInvStoreByName',src+';return {invUsePlan,invSwapRows,invSwapSkips,invSwapSync}')(S,()=>mats,x=>x,()=>({items:mats}));
const by=id=>mats.find(m=>m.id==id);
const use=(items,ad)=>Object.fromEntries(M.invUsePlan(items,{},M.invSwapSkips(ad,by),'flagship').use.map(u=>[u.name,u.qty]));
const C=[{name:'水晶',spec:'4F',qty:4}],R=M.invSwapRows(C,{});
assert.deepEqual(R.map(r=>r.who),['水晶 第1位','水晶 第2位','水晶 第3位','水晶 第4位']);
const sw=(r,id)=>({materialId:id,qty:1,swap:{key:r.key,src:r.src,who:r.who}});
assert.deepEqual(use(C,[]),{'4F':4,LED:4});
assert.deepEqual(use(C,[sw(R[0],'3'),sw(R[2],'2')]),{'4F':2,LED:4});            // 大熊的例子：12F×1、6F×1、4F×2
assert.deepEqual(use(C,[{materialId:'3',qty:1}]),{'4F':3,LED:4});                // 舊做法（手動加）也是換幾張抵幾張
assert.deepEqual(use(C,[{materialId:'3',qty:9}]),{LED:4});                       // 不會扣成負的
assert.deepEqual(use(C,[{name:'訂做畫布',qty:0}]),{'4F':3,LED:4});
assert.deepEqual(use(C,[{materialId:'4',qty:1}]),{'4F':4,LED:4});                // 加購配件不會讓課程附的配件漏扣
const W=[{name:'雙框',qty:1}],Q=M.invSwapRows(W,{});assert.equal(Q.length,2);
assert.deepEqual(use(W,[sw(Q[1],'5')]),{A4框:1});                                // 只抵被換掉的那個框
assert.deepEqual(M.invSwapRows([{name:'兩張',qty:2}],{}).map(r=>r.who.slice(-3)),['第1位','第1位','第2位','第2位']);
const T=M.invSwapRows([{name:'水晶',spec:'4F',qty:1},{name:'水晶',spec:'4F',qty:1}],{});assert.equal(new Set(T.map(r=>r.key)).size,2);
// 4 位改 3 位：第4位換的收起來，改回 4 位會恢復
const L=[sw(R[3],'3'),{name:'x',qty:1}],off=[];assert(M.invSwapSync(R.slice(0,3),L,off));assert.equal(L.length,1);assert.equal(off.length,1);
assert(M.invSwapSync(R,L,off));assert.equal(L.length,2);assert.equal(off.length,0);assert(!M.invSwapSync(R,L,off));
console.log('OK');
