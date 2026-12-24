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
    const boosted=item=>({...item,refine:99,cards:Array(6).fill(4115),jewels:Array(6).fill("g.str.4")});
    const hero=()=>st(testId);
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    const raw=item=>trainerBaseGearScore(item,job);
    const score=item=>Xo(item,job);
    const greatsword=gear("blade",1163,[
      {stat:"str",value:4},{stat:"int",value:4},{stat:"crit",value:.04},
      {stat:"discovery",value:.12},{stat:"basic",value:.2}]);
    const spear=gear("spear",1477,[
      {stat:"str",value:4},{stat:"vit",value:4},{stat:"crit",value:.04},
      {stat:"spd",value:.04},{stat:"skill",value:.15,skill:"magnum"}]);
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
        expect(oldHands(h,greatsword),spear,true,"Future +99 upgrade");
        const blade=boosted(greatsword),pole=boosted(spear);
        const swap={...blade,uid:"strong",affixes:[...blade.affixes,{stat:"str",value:15}]};
        for(const slot of ["weapon","shield"]){
          const slots=slot==="weapon"?{weapon:blade.uid,shield:swap.uid}:{weapon:swap.uid,shield:blade.uid};
          expect(fill(h,[blade,swap],slots),spear,true,"Upgrade only for "+slot);
        }
        expect(oldHands(h,pole),spear,false,"Equivalent after transfer");
        expect(oldHands(h,swap),spear,false,"Weaker after transfer");
        // At +99 alone the one-handed item still wins. A two-handed weapon
        // gets different weights for the very same six cards and six jewels.
        const one=gear("one",1138,[{stat:"int",value:3},{stat:"vit",value:3},
          {stat:"cd",value:.03},{stat:"flee",value:.03},{stat:"skill",value:.19,skill:"sword_dance"}],3);
        const two=gear("two",1117,[{stat:"agi",value:1},{stat:"str",value:1},
          {stat:"crit",value:.01},{stat:"armor",value:.4},{stat:"skill",value:.19,skill:"magnum"}],1);
        check(raw(one)>raw(two)&&score({...one,refine:99})>score({...two,refine:99})&&
          score(boosted(one))<score(boosted(two)),"Socket fixture");
        expect(oldHands(h,boosted(one)),two,true,"Card and gem reversal");
        expect(oldHands(h,{...one,refine:99}),two,false,"Do not invent socket bonuses");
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
            if(raw(old)===raw(drop)&&score({...old,refine:99})<score({...drop,refine:99}))break;
          }
          check(k<25,"No rounded GS tie for "+id);
          old.refine=other.refine=99;other.affixes=skill(30);
          const who=fill(h,[old,other],slots);
          expect(who,drop,true,"Same bare GS, better after transfer "+id);
          expect(who,{...drop,affixes:old.affixes},false,"True tie "+id);
          expect(who,{...drop,affixes:[],tier:5},true,"Higher tier "+id);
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
        check(newItem.refine===99&&newItem.cards.filter(Boolean).length===6&&
          newItem.jewels.filter(Boolean).length===6,"Incomplete transfer");
        check(hl(current)-scoreBefore===score(newItem)-score(old),"Total GS mismatch");
        await saleStore.flush();
        return {bare:[raw(old),raw(drop)],actual:[score(old),score(newItem)],sold:sale.gear,profit:sale.kafra};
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
  assert.deepEqual(report.bare,[254,253]);
  assert.deepEqual(report.actual,[2831,2842]);
  await open();
  assert.deepEqual(await page.evaluate(()=>checkSales.verify()),[1477,1163,2842,2831]);
  assert.deepEqual(errors,[]);
  console.log("Verified",positions.length,"slots, transfer, settlement, payout and reload",report);
}finally{await browser?.close();server.kill()}
