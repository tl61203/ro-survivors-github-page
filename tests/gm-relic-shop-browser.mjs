// Check relic slots, legacy equipment and live boss stock in a fresh browser save.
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
    import {progressStorage as testStore} from "../save-storage.js";
    { const id="stock-test";
    window.stockTest={
      init(){
        Gt.hide();
        const hero={...OI("swordsman"),id,name:"Stock",slot:0,job:"swordsman",level:65,jobLevel:45,
          record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()};
        io(hero);
        st(id);
        const stash=Pt();
        const piece=(uid,quality,tier)=>({...Lh(1105,ig(1105,quality)),uid,quality,tier,ilvl:50,affixes:[]});
        stash.inventory.push(
          {...piece("legacy",4,4),cards:Array(6).fill(4115),refine:10,jewels:["r.bash.4"]},
          {...piece("relic",5,4),cards:Array(6).fill(4115),refine:10,jewels:["g.str.4","r.bash.4"]},
          piece("low",5,2)
        );
        stash.cards[4115]=3;
        stash.jewels={"r.bash.4":4};
        Yo(stash);
        const all=Object.values(Ae).filter(def=>!def.starter);
        for(const def of all)for(const tier of [1,2,3,4])for(let quality=0;quality<=5;quality++){
          const cards=guestGearCardSlots({itemId:def.id,quality,tier});
          if(cards!==(quality===5?6:ig(def.id,quality))||ub(tier,quality)!==(quality===5?6:tier>=3?1:0))
            throw Error([def.id,quality,tier,cards,ub(tier,quality)]);
        }
        return all.length;
      },
      read(){
        const hero=st(id),stash=Pt();
        const item=uid=>hero.inventory.find(i=>i.uid===uid);
        const gear=item("relic");
        return {album:stash.cards[4115],legacy:item("legacy"),gear,low:item("low").cards.length,
          bag:stash.jewels["r.bash.4"]??0,score:Xo(gear,hero.job,hero),
          ruby:itemBonuses(gear,gearSkillOptions(hero).rules).get("bash")};
      },
      open(){QU(id,()=>{})},
      vendor(){
        Gt.hide();
        const ids=trainerBossCardIds(),stash=Pt();
        ids.forEach((id,i)=>stash.cards[id]=i%5===0?0:i%5===1?11:i%5===2?2:i%5===3?20:103);
        Yo(stash);
        VU(id);
      },
      change(card,n){const stash=Pt();stash.cards[card]=n;Yo(stash)},
      count(card){return Pt().cards[card]??0},
      async flush(){await testStore.flush()}
    }; }`}));
  const ready=()=>page.waitForFunction(()=>window.stockTest&&!document.querySelector("#sp-play").disabled);
  page.setDefaultTimeout(8500);
  const click=selector=>page.locator(selector).click();
  await page.goto(url+"?trainer=1");
  await ready();
  const items=await page.evaluate(()=>stockTest.init());
  const read=()=>page.evaluate(()=>stockTest.read());
  const original=await read();
  assert.equal(original.album,5);
  assert.equal(original.legacy.cards.length,4);
  assert.deepEqual(original.legacy.jewels,["r.bash.4"]);
  assert.equal(original.legacy.refine,10);
  assert.equal(original.gear.cards.length,6);
  assert.equal(original.low,6);
  assert.deepEqual(await read(),original);
  await page.evaluate(()=>stockTest.open());
  const select=uid=>click('#jw-content [data-uid="'+uid+'"]');
  const holes=page.locator("#jw-content .jw-hole");
  await select("legacy");
  assert.equal(await holes.count(),1);
  await select("low");
  assert.equal(await holes.count(),6);
  await select("relic");
  assert.equal(await holes.count(),6);
  for(let i=2;i<6;i++){
    await click('#jw-content [data-key="r.bash.4"]');
    await click("#npc-options .primary");
    await page.locator('#jw-content [data-unset="'+i+'"]').waitFor();
  }
  const full=await read();
  assert.deepEqual(full.gear.jewels,["g.str.4",...Array(5).fill("r.bash.4")]);
  assert.equal(full.bag,0);
  assert.ok(full.score>original.score&&full.ruby>original.ruby);
  assert.ok(Math.abs(full.ruby-5*original.ruby)<1e-7);
  const sizes=[{width:1280,height:870},{width:390,height:844}];
  for(const size of sizes){
    await page.setViewportSize(size);
    await page.locator('#jw-content [data-unset="5"]').scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll("#jw-content .jw-hole")].every(el=>el.scrollWidth<=el.clientWidth+1)));
    // Jewel view
  }
  await click("#jw-close");
  await page.evaluate(()=>stockTest.flush());
  await page.reload();
  await ready();
  assert.deepEqual(await read(),full);
  await page.setViewportSize(sizes[0]);
  await page.evaluate(()=>stockTest.vendor());
  const openShop=()=>click("[data-trainer-boss-cards]");
  await openShop();
  const search=page.locator("[data-sc-search]"),qty=page.locator("[data-sc-quantity]");
  const stock=page.locator("#sc-boss-stock");
  const rows=()=>stock.locator(".sc-item-row").evaluateAll(list=>list.map(row=>({
    card:Number(row.querySelector("button").dataset.scBuy),n:Number(row.querySelector("[data-owned]").dataset.owned)
  })));
  const sorted=list=>list.every(({n},i)=>!i||list[i-1].n<=n);
  const initial=await rows();
  for(const id of [4146,4121]) assert.equal(initial.filter(row=>row.card===id).length,1,"Hunt boss card "+id);
  for(const id of [4145,4440,4441]) assert.equal(initial.filter(row=>row.card===id).length,1,"Abbey boss card "+id);
  for(const id of [4319,4246,4305]) assert.equal(initial.filter(row=>row.card===id).length,1,"Turtle Island boss card "+id);
  assert.ok(initial.length>10&&sorted(initial)&&initial[0].n===0);
  assert.equal(await qty.inputValue(),"20");
  const button=card=>stock.locator('[data-sc-buy="'+card+'"]');
  const card=initial[0].card;
  await button(card).click();
  assert.equal(await page.evaluate(id=>stockTest.count(id),card),20);
  const bought=await rows();
  assert.ok(sorted(bought)&&bought.findIndex(e=>e.card===card)>0);
  assert.equal(bought.find(e=>e.card===card).n,20);
  await qty.fill("3");
  const middle=bought[Math.floor(bought.length/2)];
  await button(middle.card).evaluate(el=>el.scrollIntoView({block:"center"}));
  const top=await stock.evaluate(el=>el.scrollTop);
  assert.ok(top>0);
  await button(middle.card).click();
  assert.ok(Math.abs((await stock.evaluate(el=>el.scrollTop))-top)<=2);
  assert.equal((await rows()).find(e=>e.card===middle.card).n,middle.n+3);
  assert.ok(sorted(await rows()));
  await page.evaluate(id=>stockTest.change(id,1234),middle.card);
  assert.equal((await rows()).at(-1).card,middle.card);
  assert.equal(await qty.inputValue(),"3");
  await search.fill(String(middle.card));
  assert.equal((await rows()).length,1);
  await button(middle.card).click();
  assert.equal((await rows())[0].n,1237);
  assert.equal(await search.inputValue(),String(middle.card));
  assert.equal(await qty.inputValue(),"3");
  await click("#npc-options .primary");
  await openShop();
  assert.equal(await qty.inputValue(),"20");
  for(const size of sizes){
    await page.setViewportSize(size);
    await stock.evaluate(el=>{el.scrollTop=0});
    await page.waitForFunction(()=>document.querySelector("#sc-boss-stock img")?.naturalWidth>0);
    assert.ok(await stock.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    // Shop view
  }
  assert.deepEqual(errors,[]);
  console.log("GM relic and shop passed",{items,bossCards:initial.length,holes:6,stock:1237});
} finally { await browser?.close();server.kill(); }
