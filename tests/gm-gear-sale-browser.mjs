// Reproduce a lower bare GS winning after a swap, from expedition settlement to reload.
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

    import {progressStorage as saleStore} from "../save-storage.js";
    const testId="gm-sale", job="swordsman";
    const gear=(uid,itemId,affixes=[],tier=4,quality=5)=>{
      const item={itemId,uid,affixes,tier,ilvl:60,quality,refine:0};
      return {...Lh(itemId,guestGearCardSlots(item)),...item};
    };
    const boosted=item=>({...item,refine:10,cards:Array(6).fill(4115),jewels:Array(6).fill("g.str.4")});
    const hero=()=>st(testId);
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    const raw=item=>Xo({...item,refine:0,cards:[],jewels:[]},job);
    const score=item=>Xo(item,job);
    const greatsword=gear("blade",1163,[
      {stat:"str",value:4},{stat:"int",value:4},{stat:"crit",value:.04},
      {stat:"discovery",value:.12},{stat:"basic",value:.10}]);
    const spear=gear("spear",1477,[
      {stat:"str",value:6},{stat:"vit",value:4},{stat:"crit",value:.04},
      {stat:"spd",value:.04},{stat:"skill",value:.19,skill:"magnum"}],3);
    const fill=(h,items,slots)=>({...h,inventory:items,equipped:slots,cards:{}});
    const oldHands=(h,item)=>fill(h,[{...item,uid:"main"},{...item,uid:"off"}],{weapon:"main",shield:"off"});
    window.checkSales={
      init(){
        Es.ticker.stop();Gt.hide();
        io({...OI(job),id:testId,job,name:"Test",slot:0,level:65,jobLevel:45,
          record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
        Object.assign(globalThis.roBattleTrainer,{autoSellGear:true,autoSellCards:false,autoSellJewels:false});
      },
      cases(){
        const h=hero();
        const expect=(who,item,keep,label)=>{
          const before=JSON.stringify([who.inventory,who.equipped,item]),loot=[item];
          const sold=trainerSellExpeditionLoot(who,loot);
          check(JSON.stringify([who.inventory,who.equipped,item])===before,"Mutation "+label);
          check(sold.gear===(keep?0:1)&&loot.length===(keep?1:0)&&sold.kafra===(keep?0:Kd(item)),label);
        };
        expect(oldHands(h,greatsword),spear,false,"Future +10 alone cannot protect a downgrade");
        // The same-class roll replaces one slot before comparing GS. Do not
        // count both it and the new item's original roll, or mutate the drops.
        const set=smithClassRoll(1105,job,4).drawn;
        const trained=oldHands(h,{...gear("roll",1105,[set]),refine:10});
        const fresh=gear("fresh",1105,[{stat:"skill",value:.1,skill:"bash"}]);
        const better={...fresh,affixes:[...fresh.affixes,{stat:"str",value:1}]};
        const view=trainerGearPreview(trained);
        check(raw(better)<raw(trained.inventory[0])&&view("weapon",fresh).delta===0&&
          view("weapon",better).delta>0,"Rolled skill transfer fixture");
        expect(trained,fresh,false,"Equivalent after class affix transfer");
        expect(trained,better,true,"Improves only with class affix transfer");
        const blade=boosted(greatsword),pole=boosted(spear);
        const strong=oldHands(h,pole);
        check(raw(greatsword)>raw(pole)&&score(blade)<score(pole),"Bare score must reverse");
        expect(strong,greatsword,false,"Bare upgrade becomes a downgrade");
        const higher={...spear,affixes:[],tier:5};
        expect(strong,higher,false,"Higher tier alone cannot protect a downgrade");
        expect(strong,{...greatsword,safe:true},true,"Protected");
        expect(strong,{...greatsword,unid:true},true,"Unidentified");
        expect(strong,{...greatsword,owner:testId},true,"Owned");
        const batch=[greatsword,higher,spear].map(item=>({...item}));
        const sale=trainerSellExpeditionLoot(strong,batch);
        check(batch.length===0&&sale.gear===3&&sale.kafra===Kd(greatsword)+Kd(higher)+Kd(spear),"Three false positives");
        const partial={...spear,cards:[null],quality:4};
        const planned=trainerGearPreview(oldHands(h,blade))("weapon",partial);
        check(planned.movedCards===1&&planned.moved<6&&planned.delta<0,"Socket limit");
        expect(oldHands(h,blade),partial,false,"Not enough sockets");
        const swap={...blade,uid:"strong",affixes:[...blade.affixes,{stat:"str",value:15}]};
        for(const slot of ["weapon","shield"]){
          const slots=slot==="weapon"?{weapon:blade.uid,shield:swap.uid}:{weapon:swap.uid,shield:blade.uid};
          expect(fill(h,[blade,swap],slots),spear,true,"Upgrade only for "+slot);
        }
        expect(oldHands(h,pole),spear,false,"Equivalent after transfer");
        expect(oldHands(h,swap),spear,false,"Weaker after transfer");
        // At +10 alone the one-handed item still wins. A two-handed weapon
        // gets different weights for the very same six cards and six jewels.
        const one=gear("one",1138,[{stat:"int",value:3},{stat:"vit",value:3},
          {stat:"cd",value:.03},{stat:"flee",value:.03},{stat:"skill",value:.10,skill:"sword_dance"}],3);
        const two=gear("two",1117,[{stat:"agi",value:1},{stat:"str",value:1},
          {stat:"crit",value:.01},{stat:"armor",value:.2},{stat:"skill",value:.19,skill:"magnum"}],1);
        check(raw(one)>raw(two)&&score({...one,refine:10})>score({...two,refine:10})&&
          score(boosted(one))<score(boosted(two)),"Socket fixture");
        expect(oldHands(h,boosted(one)),two,true,"Card and gem reversal");
        expect(oldHands(h,{...one,refine:10}),two,false,"Do not invent socket bonuses");
        // Three more tenths of armor now reverses this even without sockets.
        const stronger={...two,affixes:two.affixes.map(a=>a.stat==="armor"?{...a,value:.5}:a)};
        check(raw(one)>raw(stronger)&&score({...stronger,refine:10})-score({...one,refine:10})===2,"Refine fixture");
        expect(oldHands(h,{...one,refine:10}),stronger,true,"Retain +10 upgrade before sockets");
        // A second copy becomes active on the other ring when the first
        // is removed. The item alone loses GS, but the character gains GS.
        const ring1=gear("ring-a",2603),ring2=gear("ring-b",2603,[{stat:"str",value:12}]);
        ring1.cards[0]=ring2.cards[0]=4324;
        const rings=fill(h,[ring1,ring2],{acc1:ring1.uid,acc2:ring2.uid});
        const replacement={...gear("no-sockets",2603,[{stat:"str",value:1}]),cards:[]};
        const wornAfter=fill(h,[replacement,ring2],{acc1:replacement.uid,acc2:ring2.uid});
        const diff=hl(wornAfter)-hl(rings);
        check(score(replacement)<score(ring1)&&diff>0,"Unique card reactivation fixture");
        check(trainerGearPreview(rings)("acc1",replacement).delta===diff,"Wrong unique card priority");
        expect(rings,replacement,true,"Reactivated unique in the other slot");
        const positions=[];
        for(const {id,gear:kind} of ua){
          const def=Object.values(Ae).find(d=>d.slot===kind&&!d.starter&&Ao(h,d));
          const old=gear("old",def.id),other=gear("other",def.id),drop=gear("drop",def.id);
          const slots={[id]:old.uid};
          if(kind==="weapon")slots.shield=other.uid;
          if(kind==="acc")slots[id==="acc1"?"acc2":"acc1"]=other.uid;
          const skill=value=>[{stat:"skill",value:value/100,skill:"bash"}];
          let k=10;
          for(;k<25;k++){
            old.affixes=skill(k);drop.affixes=skill(k+1);
            if(raw(old)===raw(drop)&&score({...old,refine:10})<score({...drop,refine:10}))break;
          }
          check(k<25,"No rounded GS tie for "+id);
          old.refine=other.refine=10;other.affixes=skill(30);
          const who=fill(h,[old,other],slots);
          expect(who,drop,true,"Same bare GS, better after transfer "+id);
          expect(who,{...drop,affixes:old.affixes},false,"True tie "+id);
          const higher={...drop,affixes:[],tier:5};
          expect(who,higher,score({...higher,refine:10})>score(old),"Tier alone is not decisive "+id);
          positions.push(id);
        }
        return positions;
      },
      async settle(){
        const h=hero(),worn=boosted(greatsword);
        h.inventory.push(worn,{...worn,uid:"off"});
        h.equipped={weapon:worn.uid,shield:"off"};
        io(h);
        const before=hero(),ids=new Set(before.inventory.map(x=>x.uid));
        const trash=gear("trash",1105,[],1,1);
        const loot=[spear,greatsword,trash].map(({itemId,quality,tier,ilvl,affixes})=>({id:itemId,quality,tier,ilvl,affixes}));
        const balance=()=>JSON.parse(saleStore.getItem(Ir)).kafra;
        const start=balance();
        const {sale}=Rw(hero(),{trainerExpedition:true,stage:"prontera",time:1,level:1,
          baseExp:0,jobExp:0,kills:0,skipped:true,win:false,loot,cards:[],jewels:[],balls:[]});
        const after=hero(),kept=after.inventory.filter(x=>!ids.has(x.uid));
        check(kept.length===1&&kept[0].itemId===spear.itemId,"Kept wrong items");
        check(sale.gear===2&&sale.kafra===Kd(greatsword)+Kd(trash)&&balance()-start===sale.kafra,"Wrong payout");
        check(JSON.stringify(before.inventory)===JSON.stringify(after.inventory.filter(x=>ids.has(x.uid))),"Worn item changed");
        const drop=kept[0],old=zo(after).find(x=>x.slot==="weapon").inst;
        const scoreBefore=hl(after);
        check(saveEquipmentChange(after,"weapon",drop.uid,true),"Real equip failed");
        const current=hero(),newItem=zo(current).find(x=>x.slot==="weapon").inst;
        check(newItem.refine===10&&newItem.cards.filter(Boolean).length===6&&
          newItem.jewels.filter(Boolean).length===6,"Incomplete transfer");
        check(hl(current)-scoreBefore===score(newItem)-score(old),"Total GS mismatch");
        await saleStore.flush();
        return {bare:[raw(old),raw(drop)],actual:[score(old),score(newItem)],sold:sale.gear,profit:sale.kafra};
      },
      async overflow(){
        // Fill both hands, the bag, and all but one warehouse slot. Only the
        // spear beats the upgraded outfit. Two lesser drops pay out each run.
        const h=hero();
        Object.assign(h,oldHands(h,boosted(greatsword)));
        const filler=gear("filler",1105,[],1,1);
        const rows=(tag,n)=>Array.from({length:n},(_,i)=>({...filler,uid:tag+i}));
        h.inventory.push(...rows("bag",1000));
        io(h);
        const [vault,pending]=STORAGE_KEYS.map(key=>xa(key));
        check(jw(vault,rows("vault",4999)),"Seed vault");
        const before=Lw(xa(Ir)).kafra, payout=Kd(greatsword)+Kd(filler);
        const run=()=>Rw(hero(),{trainerExpedition:true,stage:"prontera",time:1,level:1,
          baseExp:3,jobExp:2,kills:0,skipped:true,win:false,cards:[],jewels:[],balls:[],
          loot:[filler,greatsword,spear].map(({itemId,quality,tier,ilvl,affixes})=>({id:itemId,quality,tier,ilvl,affixes}))});
        for(let i=0;i<3;i++){
          const result=run();
          check(result.exp===600&&result.jobExp===40,"EXP at capacity");
          check(result.sale.gear===2&&result.sale.kafra===payout&&!result.overflowSold,"Incorrect full sale "+JSON.stringify({i,payout,result}));
          check(result.storageMove?.stored===(i?0:1)&&result.storageMove?.reserved===(i?1:0),"Wrong storage");
          check(Lw(xa(Ir)).kafra===before+(i+1)*payout,"Payout must apply once");
        }
        await saleStore.flush();
        return before+3*payout;
      },
      verifyOverflow(balance){
        const h=hero(), v=Lw(xa(STORAGE_KEYS[0])), p=Lw(xa(STORAGE_KEYS[1]));
        check(Lw(xa(Ir)).kafra===balance,"Real balance on reload");
        check(h.inventory.length===1002&&v.length===5000&&p.length===2,"Storage counts");
        check([v.at(-1),...p].every(x=>x.itemId===spear.itemId&&x.isNew),"Missing upgrades");
        check(new Set([...h.inventory,...v,...p].map(x=>x.uid)).size===6004,"Duplicate item");
        check(zo(h).filter(({inst})=>inst.refine===10&&inst.cards.every(Boolean)&&inst.jewels.every(Boolean)).length===2,"Lost upgrades");
        return [h.inventory.length-2,v.length,p.length];
      },
      openInventory(){
        const h=hero();
        const strong=gear("ring1",2603,[{stat:"str",value:9}]);
        const weak=gear("ring2",2603);
        h.inventory.push({...spear,uid:"new-pole",isNew:true},strong,weak,
          {...gear("new-ring",2603,[{stat:"str",value:5}]),isNew:true},
          {...gear("unid",2303),isNew:true,unid:true});
        h.equipped.acc1=strong.uid;
        h.equipped.acc2=weak.uid;
        io(h);
        Gt.hide();LG(testId,{onBack(){}});
      },
      verify(){
        const h=hero(),bySlot=Object.fromEntries(zo(h).map(g=>[g.slot,g.inst]));
        return [bySlot.weapon.itemId,bySlot.shield.itemId,score(bySlot.weapon),score(bySlot.shield)];
      }
    };
  `}));
  async function open(){
    await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
  }
  await open();
  await page.evaluate(()=>checkSales.init());
  const positions=await page.evaluate(()=>checkSales.cases());
  assert.equal(positions.length,10);
  const report=await page.evaluate(()=>checkSales.settle());
  assert.deepEqual(report.bare,[245,242]);
  assert.deepEqual(report.actual,[574,577]);
  await open();
  assert.deepEqual(await page.evaluate(()=>checkSales.verify()),[1477,1163,577,574]);
  await page.evaluate(()=>checkSales.openInventory());
  page.setDefaultTimeout(8000);
  const click=sel=>page.locator(sel).click();
  await click('#charpanel [data-tab="equip"]');
  const ups=()=>page.locator('#charpanel .equip-slot .gm-gs-up').evaluateAll(badges=>badges.map(b=>{
    const icon=b.parentElement.getBoundingClientRect(), tag=b.getBoundingClientRect();
    const slot=b.closest(".equip-slot"), box=slot.getBoundingClientRect();
    if(b.textContent!=="UP"||!tag.width||!tag.height||tag.top<box.top-1||tag.right>box.right||
        tag.left<box.left||tag.top>icon.top+1||tag.right<icon.right-1)throw Error("UP position "+slot.dataset.slot);
    return slot.dataset.slot;
  }).sort());
  assert.deepEqual(await ups(),["acc2","shield"]);
  await click('#charpanel .equip-slot[data-slot="weapon"]');
  const newPole='#cp-eq-list [data-uid="new-pole"]';
  await page.locator(newPole).hover();
  assert.match(await page.locator('#cp-eq-cmp [data-other-slot]').innerText(),/▲3 GS/);
  assert.equal(await page.locator(newPole+" .gs i").count(),0);
  await click('#charpanel .equip-slot[data-slot="shield"]');
  await click(newPole);
  assert.deepEqual(await ups(),["acc2","shield"],"Viewing the new item must not clear UP");
  assert.equal(await page.locator(newPole+" .new-tag").count(),0);
  assert.equal(await page.locator(newPole+" .gs .up").innerText(),"▲3");
  await page.locator(newPole).hover();
  assert.match(await page.locator("#cp-eq-cmp [data-preview-cards]").innerText(),/6/);
  const gs=async()=>Number(await page.locator("#cp-gs b").innerText());
  const before=await gs();
  await click(newPole+" .cand-eq");
  await click("#npc-options .primary");
  assert.equal(await gs()-before,3);
  assert.deepEqual(await ups(),["acc2"],"Equipping the upgrade must clear UP");
  await click('#charpanel .equip-slot[data-slot="acc2"]');
  await click('#cp-eq-list [data-uid="new-ring"] .cand-eq');
  assert.deepEqual(await ups(),[]);
  const balance=await page.evaluate(()=>checkSales.overflow());
  await open();
  const storage=await page.evaluate(value=>checkSales.verifyOverflow(value),balance);
  assert.deepEqual(storage,[1000,5000,2]);
  console.log("Bag, warehouse and protected upgrades after reload",storage);
  assert.deepEqual(errors,[]);
  console.log("Verified",positions.length,"slots, transfer, settlement, payout and reload",report);
}finally{await browser?.close();server.kill()}
