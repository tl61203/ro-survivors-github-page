// Test the actual jeweler UI with isolated GM and standard saves.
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
    import {progressStorage as batchStorage} from "../save-storage.js";
    {
      const id="craft-test";
      const original=batchStorage.setItem;
      let writes=0, fail=false;
      window.batchTest={
        open(){
          Gt.hide();
          if(!st(id)){
            io({...OI("swordsman"),id,name:"Craft",slot:0,job:"swordsman",level:65,jobLevel:45,
              record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
            const player=st(id);
            const item={...Lh(1105,6),uid:"legend",refine:99,tier:4,quality:5,affixes:[],
              jewels:Array(6).fill("r.bash.4")};
            player.inventory.push(item,{...Lh(1105,6),uid:"spare",tier:4,quality:5,affixes:[],jewels:["g.str.4"]});
            player.equipped.weapon=item.uid;
            io(player);
            const saved=JSON.parse(originalRead());
            original.call(batchStorage,Ir,JSON.stringify({...saved,dust:31,kafra:718,jewels:{"g.str.4":2}}));
          }
          QU(id,()=>{});
          batchStorage.setItem=function(key,value){
            if(key===Ir) {
              if(fail)throw new DOMException("full","QuotaExceededError");
              writes++;
            }
            return original.call(this,key,value);
          };
        },
        read(){
          const stash=JSON.parse(originalRead());
          const item=stash.inventory.find(i=>i.uid==="legend");
          return {dust:stash.dust,kafra:stash.kafra,jewels:stash.jewels,equipped:item.jewels,spare:stash.inventory.find(i=>i.uid==='spare').jewels,writes};
        },
        settle(expedition,jewels){
          return Rw(st(id),{trainerExpedition:expedition,stage:"prontera",time:2,kills:1,level:1,
            skipped:true,win:false,cards:[],eggs:[],loot:[],mvps:[],baseExp:0,jobExp:0,jewels}).sale;
        },
        fail(value){fail=value},
        async flush(){await batchStorage.flush()}
      };
      function originalRead(){return batchStorage.getItem(Ir)}
    }`}));
  page.setDefaultTimeout(10000);
  const ready=()=>page.waitForFunction(()=>window.batchTest&&!document.querySelector("#sp-play").disabled);
  const click=selector=>page.locator(selector).click();
  const read=()=>page.evaluate(()=>batchTest.read());
  const open=async()=>{await ready();await page.evaluate(()=>batchTest.open());await click('#jw-tabs [data-tab="craft"]')};
  await page.goto(url+"?trainer=1");
  await open();
  const input=page.locator("#jw-quantity"),go=page.locator("#jw-go");
  assert.equal(await input.inputValue(),"1");
  const initial=await read();
  const times=[];
  for(const value of ["","0","-1","0.5","1000000001"]){
    await input.fill(value);
    assert.ok(await go.isDisabled(),value);
  }
  assert.deepEqual(await read(),initial);
  const craft=async count=>{
    const before=await read();
    assert.equal(await input.inputValue(),String(count));
    assert.ok(await go.isEnabled());
    const start=await page.evaluate(()=>{
      const button=document.querySelector("#jw-go"),start=performance.now();
      button.click(); button.click();
      return performance.now()-start;
    });
    times.push(start);
    await page.locator("#jw-content .jw-got").waitFor();
    const after=await read();
    assert.equal(after.writes,before.writes+1);
    assert.deepEqual(after.equipped,initial.equipped);
    assert.equal(after.kafra,718);
    assert.equal(after.dust,31);
    const changes=Object.entries(after.jewels).filter(([key,n])=>n!==before.jewels[key]);
    assert.equal(changes.length,1);
    const [[key,n]]=changes;
    assert.equal(n-(before.jewels[key]??0),count);
    assert.ok(key.endsWith(".4"));
    assert.equal(await page.locator(".jw-stock b").innerText(),n.toLocaleString("zh-TW"));
    return key;
  };
  await click('[data-jw-count="6"]');
  assert.equal(await craft(6),"g.str.4");
  await click('[data-jw-count="20"]');
  await click('[data-col="r"]');
  assert.ok((await craft(20)).startsWith("r."));
  await click('[data-col="y"]');
  await click('[data-jw-count="100"]');
  assert.ok((await craft(100)).startsWith("y."));
  for(const size of [{width:1280,height:870},{width:390,height:844}]){
    await page.setViewportSize(size);
    await input.scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll(".jw-batch, #jw-go")].every(el=>{
      const rect=el.getBoundingClientRect();
      return rect.width>0&&rect.left>=-1&&rect.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
    })));
    // Batch controls
  }
  await click('[data-col="b"]');
  await input.fill("37");
  assert.ok((await craft(37)).startsWith("b."));
  await click('[data-col="o"]');
  await input.fill("10000");
  assert.ok((await craft(10000)).startsWith("o."));
  const before=await read();
  await page.evaluate(()=>batchTest.fail(true));
  await go.click();
  await page.locator("#jw-content .ref-result.fail").waitFor();
  assert.equal(await page.locator(".jw-got").count(),0);
  assert.deepEqual(await read(),before);
  await page.evaluate(async()=>{batchTest.fail(false);await batchTest.flush()});
  await page.reload();
  await ready();
  const {writes,...saved}=before;
  assert.deepEqual(await read(),{...saved,writes:0});
  assert.equal(await page.locator('#trainer-settings input[type="checkbox"]').count(),0);
  const settle=(expedition,jewels=[])=>page.evaluate(([expedition,jewels])=>batchTest.settle(expedition,jewels),[expedition,jewels]);
  await page.evaluate(()=>batchTest.open());
  assert.equal(await page.evaluate(()=>roBattleTrainer.autoSellJewels),true);
  assert.equal(await settle(false,["g.str.0"]),null);
  assert.deepEqual((await read()).jewels,{...before.jewels,"g.str.0":1});
  await page.evaluate(()=>localStorage.setItem("ro-survivors.battle-trainer.settings.v1",
    JSON.stringify({autoSellJewels:false})));
  await page.evaluate(()=>batchTest.flush());
  await page.reload();
  await ready();
  assert.equal(await page.evaluate(()=>roBattleTrainer.autoSellJewels),true);
  await page.evaluate(()=>batchTest.open());
  assert.equal(await settle(false,["g.str.1"]),null);
  const prior=await read();
  assert.deepEqual(prior.jewels,{...before.jewels,"g.str.0":1,"g.str.1":1});
  await page.evaluate(()=>batchTest.fail(true));
  const failed=await settle(true);
  assert.equal(failed.failed,true);
  assert.equal(failed.jewels,0);
  assert.deepEqual(await read(),prior);
  await page.evaluate(()=>batchTest.fail(false));
  const sale=await settle(true,["g.str.2","g.str.2","g.str.3"]);
  const legendary=2+6+20+100+37+10000;
  assert.deepEqual(sale,{gear:0,cards:0,jewels:legendary+5,kafra:legendary*160+20+40+70*2+100});
  const after=await read();
  assert.deepEqual(after,{...prior,jewels:{},kafra:prior.kafra+sale.kafra,writes:prior.writes+1});
  assert.deepEqual(after.equipped,Array(6).fill("r.bash.4"));
  assert.deepEqual(after.spare,["g.str.4"]);
  assert.equal((await settle(true)).kafra,0);
  await page.evaluate(()=>batchTest.flush());
  await page.reload();
  await ready();
  assert.deepEqual(await read(),{...after,writes:0});
  console.log("GM jewel auto-sale passed",sale);
  await page.goto(url);
  await open();
  assert.equal(await input.count(),0);
  assert.ok(await go.isDisabled());
  assert.deepEqual(errors,[]);
  console.log("GM jewel batch passed", {writes,colors:5,largeBatch:10000,clickTimes:times});
} finally {await browser?.close();server.kill()}
