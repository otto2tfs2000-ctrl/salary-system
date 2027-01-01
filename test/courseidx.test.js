// 舊預約的尺寸寫法對到現在的課程（booking.js bkCourseIdx）。執行：node test/courseidx.test.js
const fs=require('fs'),assert=require('assert');const s=fs.readFileSync(__dirname+'/../booking.js','utf8');
const src=s.slice(s.indexOf('function bkSpecNorm'),s.indexOf('function bkCourseOptions'));
const C=[['水晶漾花','4號畫布（厚）（35x24cm）'],['水晶漾花','8號畫布（厚） (45x33cm）'],['壓克力肌理之花','35x24cm'],
['選圖繪畫','體驗價'],['選圖繪畫','會員價'],['選圖繪畫','單次原價'],
['海洋','A4透明框'],['海洋','30x30cm畫布'],['海洋','4F畫布（33x24cm）'],['海洋','8F畫布（45x38cm)'],
['初春','30cm圓畫布'],['初春','30x30 加木板畫布'],['時鐘','30cm圓形時鐘'],['時鐘','30cm圓形鏡子'],['重複','A（20x20cm）'],['重複','B（20x20cm）'],['地毯','']].map(([name,spec])=>({name,spec}));
C.push({name:'板',spec:'厚（35x24cm）'},{name:'板',spec:'30x30cm畫布'},{name:'國',spec:'畫布（20x20cm）',_row:{store:'guotu'}});
const f=new Function('bkCourses','bkInStore',src+';return bkCourseIdx')(C,(c,k)=>!k||!c._row||c._row.store===k);
const t=(n,sp,w)=>{const i=f(n,sp,'flagship');assert.equal(i<0?null:C[i].spec,w,n+'|'+sp)};
t('水晶漾花','35x24cm','4號畫布（厚）（35x24cm）');t('水晶漾花','35 × 24 cm','4號畫布（厚）（35x24cm）');t('水晶漾花','45x33cm','8號畫布（厚） (45x33cm）');
C.forEach(c=>t(c.name,c.spec,c.spec));
t('海洋','30cm方形','30x30cm畫布');t('海洋','45x33cm',null);t('初春','30cm圓','' ||null);t('時鐘','30cm',null);t('重複','20x20cm',null);
t('選圖繪畫','早鳥價',null);t('水晶漾花','',null);t('沒這課','35x24cm',null);t('地毯',undefined,'');t('水晶漾花','135x24cm',null);
t('板','薄（35x24cm）',null);t('板','35x24cm','厚（35x24cm）');t('板','30x30cm木板',null);t('國','20x20cm',null);
/* 尺寸改正後（4F 33x24、8F 45x38）：舊預約的舊數字要對到新的；別堂課不能跟著亂認 */
{const N=[['水晶漾花','4號畫布（厚）（33x24cm）'],['水晶漾花','8號畫布（厚） (45x38cm）'],['鎏金餘慶-金魚','30x30cm畫布'],['鎏金餘慶-金魚','4號畫布（33x24cm）'],['鎏金餘慶-金魚','8號畫布（45x38cm）'],['馥桂雙魚','4號畫布（33x24cm）'],['馥桂雙魚','8號畫布（45x38cm）'],['壓克力肌理之花','33x24cm'],['海洋','8F畫布（45x38cm)']].map(([name,spec])=>({name,spec}));
const g=new Function('bkCourses','bkInStore',src+';return bkCourseIdx')(N,()=>true),u=(n,sp,w)=>{const i=g(n,sp,'flagship');assert.equal(i<0?null:N[i].spec,w,n+'|'+sp)};
u('水晶漾花','35x24cm','4號畫布（厚）（33x24cm）');u('水晶漾花','4號畫布（厚）（35x24cm）','4號畫布（厚）（33x24cm）');u('水晶漾花','45x33cm','8號畫布（厚） (45x38cm）');u('水晶漾花','8號畫布（厚） (45x33cm）','8號畫布（厚） (45x38cm）');
u('鎏金餘慶-金魚','8號畫布（45x33cm）','8號畫布（45x38cm）');u('馥桂雙魚','8號畫布（45x33cm）','8號畫布（45x38cm）');u('鎏金餘慶-金魚','30x30cm畫布','30x30cm畫布');
u('水晶漾花','4號畫布（薄）（35x24cm）',null);u('壓克力肌理之花','35x24cm',null);u('海洋','45x33cm',null);N.forEach(c=>u(c.name,c.spec,c.spec));}
console.log('OK');
