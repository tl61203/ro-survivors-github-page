// Verify automatic upgrade transfer using disposable saves and the actual equipment UI.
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
    import {progressStorage as swapStorage} from "../save-storage.js";
    const swapID="swap-test";
    const swapItems=[2207,2201,2262,2303,1105,2102,2502,2402,2603,2604];
    const getHero=()=>st(swapID);
    const readGear=()=>{
      const hero=getHero();
      return {equipped:hero.equipped,items:Object.fromEntries(hero.inventory
        .filter(i=>i.uid.startsWith("swap-")).map(i=>[i.uid.slice(5),{
          level:i.refine??0,jewels:Array.from({length:ub(i.tier,i.quality)},(_,k)=>i.jewels?.[k]??null),cards:i.cards.filter(Boolean)
        }]))};
    };
    window.swapTest={
      init(){
        Gt.hide();
        io({...OI("swordsman"),id:swapID,name:"Swap",slot:0,job:"swordsman",level:65,jobLevel:45,
          record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
        const hero=getHero();
        hero.equipped={};
        function add(key,id,refine,jewels,extra={}){
          hero.inventory.push({...Lh(id,ig(id,5)),tier:4,ilvl:60,quality:5,affixes:[],uid:"swap-"+key,
            refine,...(jewels?{jewels}:{}),...extra});
        }
        ua.forEach(({id},i)=>{
          add(id,swapItems[i],10,["g.str.4","g.area.4"]);
          add("new-"+id,swapItems[i],i);
          hero.equipped[id]="swap-"+id;
        });
        for(const item of hero.inventory.filter(g=>g.uid.startsWith("swap-"))){
          item.affixes=item.uid.startsWith("swap-new-")
            ? [{stat:"basic",value:.15},{stat:"vit",value:3}]
            : [{stat:"str",value:4},smithClassRoll(item.itemId,hero.job,item.tier).drawn];
        }
        const sword=hero.inventory.find(i=>i.uid==="swap-weapon");
        sword.refine=10;
        sword.jewels=["r.bash.4","g.agi.4","g.dex.4","g.str.4","g.vit.4","g.area.4"];
        sword.cards=Array(6).fill(4115);
        add("better",1108,10,["g.vit.4",null]);
        add("one",1104,2,null,{quality:4});
        add("full",1105,0,Array(6).fill("g.dex.4"));
        add("none",1105,1,null,{tier:2,quality:4});
        add("high",1105,9);
        io(hero);
        return readGear();
      },
      read:readGear,
      rolls(){
        const hero=getHero();
        return Object.fromEntries(hero.inventory.filter(g=>g.uid.startsWith("swap-")).map(g=>[g.uid.slice(5),g.affixes]));
      },
      estimate(){
        const hero=getHero(), target=hero.inventory.find(i=>i.uid==="swap-new-weapon");
        return hl(hero)+trainerGearPreview(hero)("weapon",target).delta;
      },
      gs(){return hl(getHero())},
      staleAffix(){
        const hero=getHero(), stash=Pt(), target=stash.inventory.find(i=>i.uid==="swap-new-weapon");
        target.affixes[0].value=.18;Yo(stash);
        const result=saveEquipmentChange(hero,"weapon",target.uid,true);
        const after=this.rolls()["new-weapon"][0].value;
        target.affixes[0].value=.15;Yo(stash);
        return [result,after];
      },
      open(){LG(swapID,{onBack(){}})},
      equip(slot,name,move=false){return saveEquipmentChange(getHero(),slot,name?"swap-"+name:null,move)},
      preset(slots){
        const hero=getHero(), data=v9(hero);
        for (const [slot,name] of Object.entries(slots)){
          const item=hero.inventory.find(i=>i.uid==="swap-"+name);
          data.e[slot]=[item.uid,item.itemId];
        }
        w9(hero,data);
        return readGear();
      },
      stale(){
        const stash=Pt();
        stash.inventory.find(i=>i.uid==="swap-weapon").jewels[0]="r.firebolt.3";
        Yo(stash);
      },
      block(key){
        const original=swapStorage.setItem;
        this.restore=()=>{swapStorage.setItem=original};
        swapStorage.setItem=function(k,v){
          if (k===(key==="character"?Cw:Ir)) throw new DOMException("full","QuotaExceededError");
          return original.call(this,k,v);
        };
      },
      async flush(){await swapStorage.flush()}
    }; `}));
  const ready=()=>page.waitForFunction(()=>window.swapTest&&!document.querySelector("#sp-play").disabled);
  page.setDefaultTimeout(7000);
  await page.goto(url+"?trainer=1");
  await ready();
  const read=()=>page.evaluate(()=>swapTest.read());
  const equip=(slot,name,move)=>page.evaluate(([s,n,c])=>swapTest.equip(s,n,c),[slot,name,move]);
  const preset=data=>page.evaluate(data=>swapTest.preset(data),data);
  const initial=await page.evaluate(()=>swapTest.init());
  const slots=Object.keys(initial.equipped);
  assert.equal(slots.length,10);
  const totals=state=>({
    levels:Object.values(state.items).map(i=>i.level).sort((a,b)=>a-b),
    gems:Object.values(state.items).flatMap(i=>i.jewels.filter(Boolean)).sort(),
    cards:Object.values(state.items).flatMap(i=>i.cards).sort()
  });
  const rolls=()=>page.evaluate(()=>swapTest.rolls());
  const beforeRolls=await rolls();
  const checkRolls=async moved=>{
    const current=await rolls();
    for(const name of slots){
      const old=current[name], fresh=current["new-"+name];
      assert.deepEqual(old[0],beforeRolls[name][0]);
      assert.deepEqual(fresh[1],beforeRolls["new-"+name][1]);
      assert.deepEqual([old[1],fresh[0]],moved.includes(name)
        ? [beforeRolls["new-"+name][0],beforeRolls[name][1]]
        : [beforeRolls[name][1],beforeRolls["new-"+name][0]]);
    }
  };
  assert.deepEqual(await page.evaluate(()=>swapTest.staleAffix()),[null,.18]);
  const original=totals(initial);
  assert.equal(initial.items.weapon.cards.length,6);
  assert.equal(initial.items.weapon.jewels.length,6);
  const click=sel=>page.locator(sel).click();
  await page.evaluate(()=>swapTest.open());
  await click('#charpanel [data-tab="equip"]');
  await click('#cp-slots-right [data-slot="weapon"]');
  const candidate='#cp-eq-list [data-uid="swap-new-weapon"]';
  await page.locator(candidate).hover();
  assert.match(await page.locator("#cp-eq-cmp").innerText(),/\+10/);
  assert.deepEqual(await read(),initial,"preview must never mutate gear");
  await click(candidate+" .cand-eq");
  await click("#npc-options button:first-of-type");
  assert.deepEqual(await read(),initial,"cancel preserves both items");
  await click('#charpanel [data-tab="inv"]');
  await click('#cp-inv-filters [data-f="weapon"]');
  await click('#cp-inventory [data-uid="swap-new-weapon"]');
  const replace=()=>click('#cp-inv-detail [data-equip-slot="weapon"]');
  const confirm=()=>click("#npc-options .primary");
  for (const key of ["character","account"]){
    await replace();
    await page.evaluate(k=>swapTest.block(k),key);
    try { await confirm(); } finally { await page.evaluate(()=>swapTest.restore()); }
    await confirm();
    assert.deepEqual(await read(),initial,"failed "+key+" write must roll back");
  }
  await replace();
  await page.evaluate(()=>swapTest.stale());
  const changed=await read();
  await checkRolls([]);
  const expectedGS=await page.evaluate(()=>swapTest.estimate());
  await confirm();
  await confirm();
  assert.deepEqual(await read(),changed,"stale confirmation must not transfer newer gems");
  await replace();
  await confirm();
  const swapped=await read();
  assert.equal(await page.evaluate(()=>swapTest.gs()),expectedGS);
  await checkRolls(["weapon"]);
  assert.deepEqual(swapped.items["new-weapon"],changed.items.weapon);
  assert.deepEqual(swapped.items.weapon,{level:4,jewels:Array(6).fill(null),cards:[]});
  assert.equal(swapped.equipped.weapon,"swap-new-weapon");
  await page.evaluate(()=>swapTest.flush());
  await page.reload();
  await ready();
  assert.deepEqual(await read(),swapped);
  for (const slot of slots.filter(s=>s!=="weapon")){
    assert.equal(await equip(slot,"new-"+slot),true,slot);
    const after=await read();
    assert.deepEqual(after.items["new-"+slot],initial.items[slot]);
    assert.equal(after.items[slot].level,initial.items["new-"+slot].level);
    assert.deepEqual(totals(after),totals(changed));
  }
  const all=await read();
  await checkRolls(slots);
  const reversed=await preset({acc1:"new-acc2",acc2:"new-acc1",armor:"armor",shoes:"shoes"});
  assert.equal(reversed.equipped.acc1,"swap-new-acc2");
  for (const slot of ["new-acc1","new-acc2"]) assert.deepEqual(reversed.items[slot],all.items[slot]);
  for (const slot of ["armor","shoes"]) assert.deepEqual(reversed.items[slot],initial.items[slot]);
  assert.deepEqual(totals(reversed),totals(changed));
  await checkRolls(slots.filter(s=>s!=="armor"&&s!=="shoes"));
  assert.ok(await equip("weapon","one"));
  let state=await read();
  assert.deepEqual(state.items.one,{level:10,jewels:["r.firebolt.3"],cards:[]});
  assert.deepEqual(state.items["new-weapon"],{level:2,jewels:[null,...changed.items.weapon.jewels.slice(1)],cards:Array(6).fill(4115)});
  assert.ok(await equip("weapon","better"));
  assert.deepEqual((await read()).items.better.jewels,["g.vit.4","r.firebolt.3",null,null,null,null]);
  assert.ok(await equip("weapon","full"));
  assert.ok(await equip("weapon","none"));
  state=await read();
  assert.deepEqual(state.items.full.jewels,initial.items.full.jewels);
  assert.deepEqual(state.items.better.jewels,["g.vit.4","r.firebolt.3",null,null,null,null]);
  assert.equal(state.items.none.level,10);
  assert.deepEqual(state.items.none.jewels,[]);
  assert.deepEqual(totals(state),totals(changed));
  assert.ok(await equip("weapon",null));
  assert.ok(await equip("weapon","weapon"));
  assert.ok(await equip("weapon","high"));
  state=await read();
  assert.equal(state.items.high.level,9);
  assert.equal(state.items.weapon.level,4);
  assert.deepEqual(totals(state),totals(changed));
  await page.evaluate(()=>swapTest.flush());
  await page.goto(url);
  await ready();
  assert.ok(await equip("weapon","none"));
  assert.ok(await equip("armor","new-armor"));
  assert.deepEqual((await read()).items,state.items,"ordinary mode leaves upgrades on their items");
  assert.deepEqual(errors,[]);
  console.log("GM gear transfer passed", {slots:slots.length, gems:original.gems.length, rollback:true, reload:true});
} finally { await browser?.close();server.kill(); }
