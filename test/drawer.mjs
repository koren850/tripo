// Drawer gesture test with real touch events (CDP) on a 375px phone. Usage:
//   test/local.sh drawer    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/drawer.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE=(process.env.BASE || "http://localhost:8788"), tok=Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE||".tokens-sample.json","utf8"))).find(([,v])=>v==="Anna")[0];
fs.mkdirSync("test/shots",{recursive:true});
let fails=0;const ok=(n,c,i='')=>{console.log(`${c?'  ✓':'  ✗'} ${n}${i?' — '+i:''}`);if(!c)fails++};
const b=await chromium.launch();const ctx=await b.newContext({ serviceWorkers: "block", ...devices['Pixel 7'],viewport:{width:375,height:740},bypassCSP:true});
const pg=await ctx.newPage();pg.on('pageerror',e=>{console.log('ERR',e.message);fails++});
await pg.goto(`${BASE}/join/${tok}`);await pg.waitForFunction(()=>document.querySelectorAll('#scroll .card').length>100);await pg.evaluate(()=>{try{localStorage.setItem("hint1","1")}catch{}});await pg.reload();await pg.waitForFunction(()=>document.querySelectorAll('#scroll .card').length>100);await pg.waitForTimeout(800);
const cdp=await ctx.newCDPSession(pg);const W=375,H=740;
const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y])=>({x,y,id:1}))});
async function drag(x,y1,y2,ms=250){const n=Math.max(4,Math.round(ms/16));await touch('touchStart',[[x,y1]]);for(let i=1;i<=n;i++){await touch('touchMove',[[x,y1+(y2-y1)*i/n]]);await pg.waitForTimeout(16)}await touch('touchEnd',[]);await pg.waitForTimeout(450)}
async function tap(x,y){await touch('touchStart',[[x,y]]);await pg.waitForTimeout(40);await touch('touchEnd',[]);await pg.waitForTimeout(450)}
const st=()=>pg.evaluate(()=>{const s=document.getElementById('sheet'),r=s.getBoundingClientRect(),sc=document.getElementById('scroll');return{vis:Math.round(innerHeight-r.top),top:Math.round(r.top),dragging:s.classList.contains('dragging'),scroll:Math.round(sc.scrollTop),view:document.querySelector('.dtitle')?'detail':'list'}});
const snaps=async()=>{const s=await st();return s};
let s=await st();console.log('start',s);const HALF=s.vis;
// 1 drag up from list at half -> full
const cardY=(await pg.locator('#scroll .card').first().boundingBox()).y+30;
await drag(200,cardY,cardY-320);s=await st();ok('drag up on the list at half → full',s.vis>H*0.8,JSON.stringify(s));
// 2 at full, list scrolls natively
await drag(200,600,250,300);s=await st();ok('at full, dragging up scrolls the list (sheet stays full)',s.vis>H*0.8&&s.scroll>50,JSON.stringify(s));
// 3 pull down while scrolled: scrolls back, sheet stays full
await drag(200,250,600,300);s=await st();ok('pulling down a scrolled list scrolls it, sheet stays',s.vis>H*0.8,JSON.stringify(s));
await pg.evaluate(()=>document.getElementById('scroll').scrollTop=0);await pg.waitForTimeout(100);
// 4 at top, pull down on list → collapses
await drag(200,300,620,300);s=await st();ok('at top, pulling the list down collapses the sheet',s.vis<H*0.8,JSON.stringify(s));
// 5 fling down from header → closed
let hy=(await pg.locator('#sheethead').boundingBox()).y+10;await drag(200,hy,hy+500,120);s=await st();await pg.screenshot({path:'test/shots/drawer-closed.png'});ok('fling down → thin handle only',s.vis<=34,JSON.stringify(s));const PEEK=s.vis;
// 6 taps on header cycle: closed→half→full→half
hy=(await pg.locator('#grab').boundingBox()).y+12;await tap(187,hy);s=await st();await pg.screenshot({path:'test/shots/drawer-closed-after.png'});ok('tap handle when down → half',Math.abs(s.vis-HALF)<30,JSON.stringify(s));
hy=(await pg.locator('#sheethead').boundingBox()).y+15;await tap(320,hy);s=await st();ok('tap header at half → full',s.vis>H*0.8,JSON.stringify(s));
hy=(await pg.locator('#sheethead').boundingBox()).y+15;await tap(320,hy);s=await st();ok('tap header at full → half',Math.abs(s.vis-HALF)<30,JSON.stringify(s));
// 7 tap a card at half still opens detail (no drag)
const cb=await pg.locator('#scroll .card').first().boundingBox();await tap(cb.x+cb.width/2,cb.y+20);s=await st();ok('tap a card at half opens it',s.view==='detail',JSON.stringify(s));
// 8 drag that starts on a card doesn't open it
await pg.locator('#back').click();await pg.waitForTimeout(300);
const cb2=await pg.locator("#scroll .card").first().boundingBox();await drag(200,cb2.y+15,cb2.y+215,200);s=await st();ok("dragging down from a card collapses, does not open it",s.view==="list"&&s.vis<110,JSON.stringify(s));
// 9 stress: random drags/flings/taps, always ends at a snap, never stuck
let bad=0;for(let k=0;k<40;k++){const r=await st();const y=Math.min(H-20,Math.max(r.top+10,r.top+20+Math.random()*Math.max(10,r.vis-40)));const kind=Math.random();
  if(kind<0.2){const h=(await pg.locator('#grab').boundingBox());await tap(187,Math.min(H-8,h.y+12))}
  else await drag(150+Math.random()*100,y,Math.max(10,Math.min(H-5,y+(Math.random()-0.5)*700)),60+Math.random()*400);
  if((await st()).view==='detail'){await pg.locator('#back').click();await pg.waitForTimeout(250)}
  const e=await st();const atSnap=[PEEK,HALF].some(v=>Math.abs(e.vis-v)<6)||e.vis>H*0.85;if(!atSnap||e.dragging){bad++;console.log('   off-snap',JSON.stringify(e))}}
ok('40 random gestures: always settles on a snap, never stuck',bad===0,`${bad} bad`);
// 10 still recoverable: header tap works after stress
let h=(await pg.locator('#grab').boundingBox());await tap(187,Math.min(H-8,h.y+12));const a=await st();h=(await pg.locator('#grab').boundingBox());await tap(187,Math.min(H-8,h.y+12));const c=await st();ok('header tap still responds after stress',a.vis!==c.vis,`${a.vis}→${c.vis}`);
await pg.screenshot({path:'test/shots/drawer-end.png'});console.log(fails?`${fails} FAILED`:'ALL PASS');await b.close();process.exitCode=fails?1:0;
