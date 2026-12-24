// Exercise six-card socketing in the equipment dialog with an isolated save.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const root=new URL("../",import.meta.url);
const game=new URL("ro-survivors-frontend-2026-12-02/",root);
const entry=(await readFile(new URL("index.html",game),"utf8")).match(/build\/main-[\w-]+\.js/)[0];
const source=await readFile(new URL(entry,game),"utf8");
const server=spawn(process.platform==="win32"?"python":"python3",["serve_local.py","--no-browser","--port","0"],{cwd:root});
let browser;
try {
  const url=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error("Server startup timeout")),15000);
    server.stdout.on("data",chunk=>{
      const match=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if(match){clearTimeout(timeout);resolve(match[0])}
    });
    server.once("error",reject);
  });
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:["--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({serviceWorkers:"block",locale:"zh-TW"});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/"+entry,route=>route.fulfill({contentType:"text/javascript",body:source+`

    import {progressStorage as bag} from "../save-storage.js";
    {
      const id="six-card-test",hero=()=>st(id);
      const compatible=Object.keys(Zt).map(Number).filter(k=>Zt[k].compound===LE(Ae[1105].slot));
      const [main,other]=compatible.filter(k=>!Zt[k].uniquePerCharacter&&Wl(k,"swordsman")>0);
      const wrong=Object.keys(Zt).map(Number).find(k=>Zt[k].compound!==LE(Ae[1105].slot));
      let writes=0,fail=false;
      window.sixTest={
        init(){
          Gt.hide();
          if(!hero()){
            io({...OI("swordsman"),id,name:"Socket",job:"swordsman",slot:0,level:65,jobLevel:45,
              record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
            const c=hero();
            c.equipped={};
            for(const [slot,itemId] of [["weapon",1105],["shield",1117]]){
              c.inventory.push({...Lh(itemId,6),tier:4,refine:99,quality:5,ilvl:60,affixes:[],
                uid:slot,cards:Array(6).fill(null),jewels:["g.dex.4"]});
              c.equipped[slot]=slot;
            }
            c.cards={[main]:7,[other]:5,[wrong]:20};
            io(c);
          }
          LG(id,{onBack(){}});
          const write=bag.setItem;
          bag.setItem=function(key,value){
            if(key===Ir){
              if(fail)throw new DOMException("full","QuotaExceededError");
              writes++;
            }
            return write.call(this,key,value);
          };
          return {main,other,wrong,score:Wl(main,"swordsman")};
        },
        stock(key,count){
          const stash=Pt();
          Yo({...stash,cards:{...stash.cards,[key]:count}});
        },
        read(){
          const c=hero(),item=c.inventory.find(i=>i.uid==="weapon");
          return {writes,stock:c.cards,score:Xo(item,c.job,c),gear:Object.fromEntries(c.inventory
            .filter(i=>i.refine===99).map(i=>[i.uid,{cards:i.cards,jewels:i.jewels}]))};
        },
        fail(value){fail=value},
        flush(){return bag.flush()}
      };
    }
  `}));
  page.setDefaultTimeout(12000);
  const click=q=>page.locator(q).click();
  const read=()=>page.evaluate(()=>sixTest.read());
  const stock=(key,count)=>page.evaluate(([key,count])=>sixTest.stock(key,count),[key,count]);
  const row=id=>page.locator('.sock-card[data-id="'+id+'"]');
  const six=id=>row(id).locator("[data-card-six]");
  async function open(gm=true){
    await page.goto(url+(gm?"?trainer=1":""),{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    const ids=await page.evaluate(()=>sixTest.init());
    await click('#charpanel [data-tab="equip"]');
    return ids;
  }
  async function piece(slot){
    await click('#charpanel .equip-slot[data-slot="'+slot+'"]');
    await click("#cp-add-cards");
    await page.locator("#cp-sock:not(.hidden)").waitFor();
  }
  const {main,other,wrong,score}=await open();
  await piece("weapon");
  assert.equal(await row(wrong).count(),0);
  assert.ok(await six(other).isDisabled());
  assert.ok(await six(main).isEnabled());
  for(const width of [390,1280]){
    await page.setViewportSize({width,height:830});
    assert.ok(await six(main).evaluate(button=>{
      const r=button.getBoundingClientRect(),row=button.closest(".sock-card");
      return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&row.scrollWidth<=row.clientWidth+1;
    }),"button outside viewport "+width);
  }
  const closeError=()=>click("#npc-dialog:not(.hidden) #npc-options button");
  await stock(main,5);
  const stale=await read();
  await six(main).click();
  await closeError();
  assert.deepEqual(await read(),stale);
  assert.ok(await six(main).isDisabled());
  await stock(main,7);
  await stock(other,6);
  await page.evaluate(()=>sixTest.flush());
  await open();
  await piece("weapon");
  const before=await read();
  await page.evaluate(()=>sixTest.fail(true));
  await six(main).click();
  await closeError();
  assert.deepEqual(await read(),before);
  await page.evaluate(()=>sixTest.fail(false));
  await six(main).click();
  const after=await read();
  assert.equal(after.writes,before.writes+1);
  assert.deepEqual(after.gear.weapon,{cards:Array(6).fill(main),jewels:["g.dex.4"]});
  assert.equal(after.score-before.score,score*6);
  assert.deepEqual(after.stock,{...before.stock,[main]:1});
  assert.deepEqual(after.gear.shield,before.gear.shield);
  assert.ok(await six(other).isDisabled());
  assert.equal(await page.locator("#cp-sock .sock.filled").count(),6);
  await page.evaluate(()=>sixTest.flush());
  await open();
  await piece("weapon");
  assert.deepEqual(await read(),{...after,writes:0});
  await click("#cp-sock-strip");
  assert.deepEqual((await read()).stock,before.stock);
  await row(main).locator("b").first().click();
  assert.ok(await six(other).isDisabled());
  assert.deepEqual((await read()).gear.weapon.cards,[main,null,null,null,null,null]);
  await click('#cp-sock [data-i="0"]');
  await click("#cp-sock-remove");
  await click("#cp-sock-done");
  await piece("shield");
  const prev=await read();
  await six(other).evaluate(b=>{b.click();b.click()});
  const exact=await read();
  assert.equal(exact.writes,prev.writes+1);
  assert.equal(exact.stock[other],undefined);
  assert.deepEqual(exact.gear.shield.cards,Array(6).fill(other));
  assert.deepEqual(exact.gear.weapon,prev.gear.weapon);
  await click("#cp-sock-strip");
  assert.deepEqual((await read()).stock,before.stock);
  await page.evaluate(()=>sixTest.flush());
  await open(false);
  await piece("weapon");
  assert.equal(await page.locator("[data-card-six]").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Six cards: exact stock, surplus, offhand, GS, rollback, removal, reload, ordinary mode passed",{main,other,score});
}finally{await browser?.close();server.kill()}
