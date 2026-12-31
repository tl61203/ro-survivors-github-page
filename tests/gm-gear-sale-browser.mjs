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
        // A single pass can see identical affixes on different tiers, one-
        // and two-handed weapons and multiple jobs. Compare with a complete
        // recomputation of each outfit, including unique-card priority.
        for (const who of [oldHands(h,blade),oldHands(h,boosted({...greatsword,affixes:[set]})),
                           {...oldHands(h,pole),job:"knight",promotion:"knight"}]){
          const compare=trainerGearPreview(who);
          const initial=hl(who);
          for(let i=0;i<96;i++){
            const id=[1105,1117,1163,1477][i%4];
            const candidate=gear("roll-"+i,id,[{stat:"str",value:1+i%11},
              {stat:"crit",value:.01*(i%9)},{stat:"skill",value:.04,skill:i%3?"bash":"magnum"}],1+Math.floor(i/4)%4);
            for(const slot of ["weapon","shield"]){
              const plan=compare(slot,candidate);
              const after={...who,inventory:[...who.inventory,plan.preview],equipped:{...who.equipped,[slot]:candidate.uid}};
              check(hl(after)-initial===plan.delta,"Cached GS mismatch "+who.job+" "+id+" "+slot);
            }
          }
        }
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
        // Fill both hands, the old bag cap, warehouse and reserve. Only the
        // spear beats the upgraded outfit. Two lesser drops pay out each run.
        const h=hero();
        Object.assign(h,oldHands(h,boosted(greatsword)));
        const filler=gear("filler",1105,[],1,1);
        const rows=(tag,n)=>Array.from({length:n},(_,i)=>({...filler,uid:tag+i}));
        h.inventory.push(...rows("bag",1000));
        io(h);
        const [vault,pending]=STORAGE_KEYS.map(key=>xa(key));
        check(jw(vault,rows("vault",5000))&&jw(pending,rows("pending",2)),"Seed storage");
        check(remainingGearSlots(hero())===Infinity,"Local GM capacity");
        const before=Lw(xa(Ir)).kafra, payout=Kd(greatsword)+Kd(filler);
        const run=()=>Rw(hero(),{trainerExpedition:true,stage:"prontera",time:1,level:1,
          baseExp:3,jobExp:2,kills:0,skipped:true,win:false,cards:[],jewels:[],balls:[],
          loot:[filler,greatsword,spear].map(({itemId,quality,tier,ilvl,affixes})=>({id:itemId,quality,tier,ilvl,affixes}))});
        for(let i=0;i<3;i++){
          const result=run();
          check(result.exp===3000&&result.jobExp===40,"EXP at capacity");
          check(result.sale.gear===2&&result.sale.kafra===payout&&!result.overflowSold,"Incorrect full sale "+JSON.stringify({i,payout,result}));
          check(!result.storageMove&&!result.sale.rechecked,"Unwanted move or previous sale");
          check(hero().inventory.length===1003+i,"Missing retained upgrade");
          check(Lw(xa(Ir)).kafra===before+(i+1)*payout,"Payout must apply once");
        }
        await saleStore.flush();
        return before+3*payout;
      },
      verifyOverflow(balance){
        const h=hero(), v=Lw(xa(STORAGE_KEYS[0])), p=Lw(xa(STORAGE_KEYS[1]));
        check(Lw(xa(Ir)).kafra===balance,"Real balance on reload");
        check(h.inventory.length===1005&&v.length===5000&&p.length===2,"Storage counts");
        const held=h.inventory.filter(x=>x.gmReviewFor);
        check(held.length===3&&held.every(x=>x.gmReviewFor===testId&&x.itemId===spear.itemId&&x.isNew),"Missing upgrades");
        check(v.every((x,i)=>x.uid==="vault"+i)&&p.every((x,i)=>x.uid==="pending"+i),"Previous storage moved");
        check(new Set([...h.inventory,...v,...p].map(x=>x.uid)).size===6007,"Duplicate item");
        check(zo(h).filter(({inst})=>inst.refine===10&&inst.cards.every(Boolean)&&inst.jewels.every(Boolean)).length===2,"Lost upgrades");
        return [h.inventory.length-2,v.length,p.length];
      },
      panel(){Es.ticker.stop();Gt.hide();LG(testId,{onBack(){}})},
      warehouse(){Es.ticker.stop();Gt.hide();k9(testId,()=>{})},
      async recheck(){
        const held=hero().inventory.filter(x=>x.gmReviewFor===testId);
        const run=(loot=[])=>Rw(hero(),{trainerExpedition:true,stage:"prontera",time:1,level:1,
          baseExp:0,jobExp:0,kills:0,skipped:true,win:false,loot,cards:[],jewels:[],balls:[]});
        const balance=()=>Lw(xa(Ir)).kafra;
        const start=balance();
        check(held.length===3,"Retention lost on reload");
        check(saveEquipmentChange(hero(),"weapon",held[0].uid,true),"Equip main");
        check(!run().sale.gear&&balance()===start,"One offhand upgrade remains possible");
        check(saveEquipmentChange(hero(),"shield",held[1].uid,true),"Equip offhand");
        const h=hero();
        check(zo(h).every(({inst})=>!inst.gmReviewFor),"Worn item still tracked");
        const guards=[{safe:true},{unid:true},{refine:1},{cards:[4115]},{jewels:["g.str.4"]},
          {gmReviewFor:"another"},{gmReviewFor:undefined,isNew:true}];
        guards.forEach((extra,i)=>h.inventory.push({...greatsword,uid:"protected"+i,gmReviewFor:testId,...extra}));
        io(h);
        const old=saleStore.setItem;
        try{
          saleStore.setItem=function(key,...args){
            if(key===Ir)throw new DOMException("full","QuotaExceededError");
            return old.call(this,key,...args);
          };
          check(run().sale.failed,"Save failure not detected");
        }finally{saleStore.setItem=old}
        check(balance()===start&&hero().inventory.some(x=>x.uid===held[2].uid),"Failed write changed inventory");
        const sold=run([{id:1105,quality:1,tier:1,ilvl:60,affixes:[]}]).sale;
        const expected=Kd(held[2])+Kd(gear("trash",1105,[],1,1));
        check(!sold.failed&&sold.rechecked===1&&sold.gear===2&&sold.kafra===expected,"Wrong recheck "+JSON.stringify(sold));
        check(!run().sale.gear&&balance()===start+expected,"Paid twice or incorrect payout");
        const kept=new Set(hero().inventory.map(x=>x.uid));
        check(!kept.has(held[2].uid)&&kept.has("main")&&kept.has("off"),"Wrong equipment sold");
        check(guards.every((_,i)=>kept.has("protected"+i)),"Protected gear sold");
        for(let i=0;i<1000;i++)check(kept.has("bag"+i),"Pre-existing bag changed");
        check(Lw(xa(STORAGE_KEYS[0])).length===5000&&Lw(xa(STORAGE_KEYS[1])).length===2,"Storage changed");
        await saleStore.flush();
        return start+expected;
      },
      async verifyWithdrawal(balance){
        const h=hero(),v=Lw(xa(STORAGE_KEYS[0])),p=Lw(xa(STORAGE_KEYS[1]));
        check(h.inventory.filter(x=>x.uid.startsWith("vault")).length===1&&v.length===4999&&p.length===2,"Withdrawal failed");
        check(Lw(xa(Ir)).kafra===balance,"Stored payout incorrect");
        const sample={...gear("bulk",1105,[],1,1),gmReviewFor:testId};
        const n=10002-h.inventory.length;
        h.inventory.push(...Array.from({length:n},(_,i)=>({...sample,uid:"bulk"+i})));
        io(h);
        check(hero().inventory.length===10002,"Large bag truncated");
        await saleStore.flush();
      },
      large(){
        const h=hero();
        check(h.inventory.length===10002&&remainingGearSlots(h)===Infinity,"Large bag reload");
        check(Lw(xa(STORAGE_KEYS[0])).length===4999&&Lw(xa(STORAGE_KEYS[1])).length===2,"Large bag overflow");
        const expected=h.inventory.filter(x=>x.uid.startsWith("bulk"));
        const balance=Lw(xa(Ir)).kafra, before=wa();
        const result=Rw(h,{trainerExpedition:true,stage:"prontera",time:1,level:1,
          baseExp:0,jobExp:0,kills:3,killsBy:{poring:3},win:false,loot:[],cards:[],jewels:[],balls:[]});
        const after=wa();
        check(!result.sale.failed&&result.sale.rechecked===expected.length&&result.sale.gear===expected.length,"Large sale count");
        check(Lw(xa(Ir)).kafra===balance+expected.reduce((sum,x)=>sum+Kd(x),0),"Large sale payout");
        check(hero().inventory.length===10002-expected.length,"Lost protected items");
        check(after.runs===before.runs+1&&after.totalKills===before.totalKills+3&&
          after.kills.poring===(before.kills.poring??0)+3,"Achievement counters on large settlement");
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
  assert.deepEqual(storage,[1003,5000,2]);
  await page.evaluate(()=>checkSales.panel());
  await click('#charpanel [data-tab="inv"]');
  assert.match(await page.locator("#cp-kafra").innerText(),/1003\/∞/);
  await open();
  const paid=await page.evaluate(()=>checkSales.recheck());
  await open();
  await page.evaluate(()=>checkSales.warehouse());
  await click("#ps-warehouse");
  await page.locator("#kafra-warehouse[open]").waitFor();
  assert.match(await page.locator('.kw-tabs [data-list="0"]').innerText(),/\/∞/);
  assert.match(await page.locator(".kw-summary").innerText(),/∞/);
  await page.locator(".kw-item").first().click();
  await click("#kw-move");
  await page.keyboard.press("Escape");
  await page.locator("#kafra-warehouse[open]").waitFor({state:"detached"});
  await click("#ps-close");
  await page.evaluate(value=>checkSales.verifyWithdrawal(value),paid);
  await open();
  await page.evaluate(()=>checkSales.large());
  console.log("10000 bag slots, protected storage, repeated sales, rollback, withdrawal and reload passed");
  assert.deepEqual(errors,[]);
  console.log("Verified",positions.length,"slots, transfer, settlement, payout and reload",report);
}finally{await browser?.close();server.kill()}
