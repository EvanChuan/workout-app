// 瀏覽器端對端測試，需要 Playwright：node test/e2e.cjs
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert');
const R=path.join(__dirname,'..'),D=fs.mkdtempSync(path.join(require('os').tmpdir(),'workout-')),T={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',png:'image/png',woff2:'font/woff2',webmanifest:'application/manifest+json'};
fs.mkdirSync(D+'/shots');
const sv=http.createServer((q,r)=>{let u=q.url.split('?')[0];if(u.endsWith('/'))u+='index.html';let f=path.join(R,u);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}let b=fs.readFileSync(f);if(u=='/js/main.js'&&global.demo)b="import '../demo/main.js'";r.writeHead(200,{'content-type':T[f.split('.').pop()]||'text/plain'});r.end(b)}).listen(8123);
(async()=>{const b=await chromium.launch();const errs=[];
const ctx=async()=>{const c=await b.newContext({viewport:{width:390,height:844},hasTouch:true,locale:'zh-TW',timezoneId:'Asia/Taipei'});c.setDefaultTimeout(4000);const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()=='error'&&errs.push(m.text()));return [c,p]};
const t=async(p,s,o)=>{await p.click(s,o);await p.waitForTimeout(90)};
const h1=p=>p.textContent('h1');let n=0;
const shot=async(p,k)=>{const o=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);if(o[0]>o[1])errs.push('橫向溢出 '+k+' '+o);await p.waitForTimeout(150);await p.screenshot({path:`${D}/shots/${k}.png`})};
const step=m=>console.log(++n,m);
try{
global.demo=true;let [c,p]=await ctx();await p.goto('http://localhost:8123/');await p.waitForSelector('.home');await p.waitForTimeout(800);await shot(p,'home');
await t(p,'button:has-text("推日 A")');await shot(p,'preview');await t(p,'text=照這份開始');assert.equal(await h1(p),'推日 A');step('從課表開始');
await t(p,'.row:has-text("槓鈴臥推")');await t(p,'.box >> nth=0');await t(p,'.box >> nth=1');assert.equal(await p.locator('.done').count(),2);
await t(p,'.line >> nth=2');await t(p,'[aria-label="公斤加 2.5"]');await t(p,'[aria-label="次減 1"]');assert.match(await p.textContent('.line >> nth=2'),/92\.5kg × 7/);
await p.fill('#in-w','95');await p.waitForTimeout(80);assert.match(await p.textContent('.line >> nth=2'),/95kg/);assert.ok(await p.isVisible('.rest'));await shot(p,'entry');step('打勾、展開、加減、直接輸入');
await t(p,'text=回到清單');await shot(p,'list');await t(p,'text=調整清單');
const g=p.locator('[data-drag]'),y=async i=>{const r=await g.nth(i).boundingBox();return[r.x+20,r.y+r.height/2]};
let first=await p.textContent('.ex b >> nth=3');let [x1,y1]=await y(3),[,y0]=await y(1);await p.mouse.move(x1,y1);await p.mouse.down();await p.mouse.move(x1,y0-20,{steps:6});await shot(p,'drag');await p.mouse.up();await p.waitForTimeout(150);assert.equal(await p.textContent('.ex b >> nth=1'),first);step('拖曳排序');await shot(p,'adjust');
await t(p,'.tools >> nth=0 >> text=更換');await shot(p,'swap');await t(p,'[data-a=choose] >> nth=0');await p.waitForTimeout(150);assert.equal(await p.locator('.ex').count(),6);step('更換動作並保留完成組');
await t(p,'.tools >> nth=5 >> text=移除');await t(p,'text=確定？');assert.equal(await p.locator('.ex').count(),5);step('移除動作');
await t(p,'text=加入動作');await p.fill('#q','squat');await p.waitForTimeout(100);await shot(p,'pick');await p.dblclick('[data-a=choose] >> nth=0');await p.waitForTimeout(250);assert.equal(await p.locator('.ex').count(),6);step('搜尋、連點只加一次');
await t(p,'.row:has-text("側平舉"),.plain:has-text("側平舉")');if(!await p.isChecked('#split'))await t(p,'.sw');await t(p,'.line >> nth=0');await t(p,'[data-k=r2][data-d="-1"]');await shot(p,'split');step('左右分開');
await p.goBack();await p.waitForTimeout(100);await p.reload();await p.waitForSelector('.now');await shot(p,'resume');await t(p,'.now');step('重新整理後可繼續');
await t(p,'text=結束訓練');await t(p,'[data-k=energy][data-v="4"]');await p.fill('#note','測試');await t(p,'[data-k=sleep][data-v="3"]');assert.equal(await p.inputValue('#note'),'測試');assert.ok(await p.isChecked('#upVal'));assert.ok(!await p.isChecked('#upStr'));await p.evaluate(()=>scrollTo(0,0));await shot(p,'finish');await t(p,'text=儲存訓練');await p.waitForSelector('.home');step('結束並儲存');
await t(p,'nav >> text=歷史');assert.equal(await p.locator('.ex').count(),4);await shot(p,'history');await t(p,'.row >> nth=0');await shot(p,'past');await t(p,'.row >> nth=0');await t(p,'.line >> nth=0');await t(p,'[data-k=r][data-d="1"]');await t(p,'text=返回');await p.fill('#note','改過');await t(p,'text=儲存修改');step('修改舊紀錄');
await t(p,'text=刪除這次訓練');await t(p,'text=確定刪除這次訓練');await p.waitForTimeout(150);assert.equal(await p.locator('.ex').count(),3);step('刪除紀錄');
await t(p,'nav >> text=設定');await shot(p,'settings-demo');await p.fill('#height','175');await p.fill('#weight','72.5');await t(p,'text=儲存身體資料');assert.match(await p.textContent('#view'),/BMI 23\.7/);await p.locator('.weights').scrollIntoViewIfNeeded();await shot(p,'body');
await p.evaluate(()=>{navigator.canShare=()=>false});const [dl]=await Promise.all([p.waitForEvent('download'),p.click('text=匯出紀錄成 Excel')]);await dl.saveAs(D+'/export.xlsx');
await p.evaluate(()=>{navigator.canShare=()=>true;navigator.share=async o=>{window.shared=o.files[0].name+o.files[0].size}});await t(p,'text=匯出紀錄成 Excel');step('身體資料與匯出 Excel，分享：'+await p.evaluate(()=>window.shared));
await p.reload();await p.waitForSelector('.home');await t(p,'nav >> text=設定');assert.equal(await p.inputValue('#height'),'175');await t(p,'.weights >> text=刪除');await t(p,'text=確定？');assert.equal(await p.locator('.weights').count(),0);step('身體資料會保留、可刪除');await c.close();
global.demo=false;[c,p]=await ctx();await p.goto('http://localhost:8123/');await p.waitForSelector('.home');await shot(p,'empty');await t(p,'nav >> text=設定');await t(p,'text=匯出紀錄成 Excel');assert.match(await p.textContent('#toast'),/還沒有紀錄/);step('沒有紀錄時匯出會提示');await t(p,'nav >> text=記錄');
await t(p,'text=空白開始');await p.fill('#q','臥推');await t(p,'[data-a=choose] >> nth=0');await p.waitForTimeout(150);await t(p,'.row >> nth=0');assert.match(await p.textContent('.line'),/待填/);await t(p,'.line >> nth=0');await p.fill('#in-w','60');await t(p,'.box >> nth=0');step('空白開始');
await t(p,'text=回到清單');await t(p,'text=加入動作');await p.fill('#q','我的機械');await t(p,'text=新增「我的機械」');await p.selectOption('#exGroup','背');await t(p,'text=儲存');await p.waitForTimeout(250);assert.equal(await p.locator('.ex').count(),2);step('自訂動作直接加入');
await t(p,'text=結束訓練');await t(p,'text=儲存訓練');await t(p,'text=新課表');await p.fill('#newName','背日');await t(p,'text=下一步');await p.fill('#q','划船');await t(p,'[data-a=choose] >> nth=0');await p.waitForTimeout(200);assert.equal(await h1(p),'背日');await p.fill('#tplName','背日B');await p.press('#tplName','Tab');await p.waitForTimeout(120);assert.equal(await h1(p),'背日B');await shot(p,'tpl');step('建立課表並改名');await t(p,'text=照這份開始');assert.equal(await h1(p),'背日B');await t(p,'.row >> nth=0');await t(p,'.box >> nth=0');assert.equal(await p.locator('.done').count(),1);await t(p,'text=回到清單');await t(p,'text=結束訓練');await p.uncheck('#upVal');await t(p,'text=儲存訓練');await p.waitForSelector('.home');await t(p,'nav >> text=歷史');assert.equal(await p.locator('.ex').count(),2);step('從課表編輯頁直接開始並存成紀錄');
await p.goto('http://localhost:8123/');await p.waitForSelector('.home');await t(p,'nav >> text=設定');await shot(p,'settings');assert.ok(!await p.isVisible('text=匯入'));step('設定頁沒有匯入');
await p.evaluate(()=>navigator.serviceWorker.ready);await p.waitForTimeout(500);sv.closeAllConnections();sv.close();await p.reload();await p.waitForSelector('.home');assert.ok(await p.isVisible('text=背日B'));step('離線開啟');
}catch(e){console.log('FAIL',e.message.slice(0,700));for(const c of b.contexts())for(const p of c.pages())await p.screenshot({path:D+'/shots/fail.png'});process.exitCode=1}
console.log('errors',errs,'截圖：'+D);if(errs.length)process.exitCode=1;await b.close();process.exit()})()
