// Buy the exclusive GM card and verify its actual effects on an isolated character.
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
    import {operatorFrom as tdOperator} from "../standalone-tower-defense-rules.js";
    import {cardGachaPool, looseCards} from "../standalone-card-gacha.js";
    {
      const id="gm-shop-test", key=gmMerchantCard.id;
      const stats=["str","agi","vit","int","dex","luk"];
      const hero=()=>st(id);
      const snapshot=()=>{
        const c=hero(), battle=K5(c);
        return {gs:hl(c),values:stats.map(k=>battle[k]),hp:battle.maxHp,bag:c.cards[key]??0,
          crit:battle.critChance,mult:battle.critMult,double:battle.doubleChance,damage:battle.damageMult,
          pierce:battle.pierceChance,cap:projectilePierceLimit(battle),
          elite:battle.bossEliteMult,undead:battle.bossUndeadMult,
          td:tdOperator({job:c.job,stats:battle}),
          slots:zo(c).map(({slot,inst})=>[slot,inst.cards.filter(n=>n===key).length])};
      };
      window.gmShopTest={
        init(){
          Gt.hide();
          if(!hero()){
            io({...OI("swordsman"),id,name:"Socket",job:"swordsman",slot:0,level:65,jobLevel:45,
              record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
            const c=hero();
            c.equipped={};
            const gear=[2207,2201,2262,2303,1117,2102,2502,2402,2603,2604];
            ua.forEach(({id:slot},i)=>{
              c.inventory.push({...Lh(gear[i],6),tier:4,quality:5,refine:99,ilvl:60,affixes:[],
                uid:slot,cards:Array(6).fill(null)});
              c.equipped[slot]=slot;
            });
            io(c);
          }
          VU(id);
          return {key,slots:ua.map(e=>e.id),twoHanded:Vo(Ae[1117]),name:jt(key),tip:rd(key),
            scores:["swordsman","archer","mage"].map(job=>Wl(key,job)),
            inOtherPools:trainerBossCardIds().includes(key)||Object.values(dg).includes(key)||
              cardGachaPool(Zt).includes(key)||looseCards({[key]:1},Zt).length>0};
        },
        async battle(){
          Gt.hide();
          const c=hero();
          c.job="archer";
          const bow={...Lh(1701,0),uid:"bow",affixes:[],cards:[]};
          const ring=c.inventory.find(item=>item.uid==="acc1");
          ring.cards=[key,null,null,null,null,null];
          ring.refine=0;
          c.inventory=[bow,ring];
          c.equipped={weapon:"bow",acc1:ring.uid};
          await Zi(c,undefined,{...An},"prontera");
          const run=W;
          await run.world3d.whenReady();
          Es.ticker.stop();
          run.state="playing";run.time=3;run.spawnHold=true;
          run.openingDue=false;run.buffs.clear();run.walk=null;
          const target=run.spawnEnemy("poring",1,false,{x:run.player.x+70,y:run.player.y});
          target.hp=target.maxHp=1e11;
          run.rebuildGrid();
          const arrow=run.weapons.find(w=>w.id==="atk_bow");
          if (!arrow) throw Error("Bow attack not equipped: "+run.weapons.map(w=>w.id));
          const shots=[];
          const add=run.addProjectile.bind(run);
          run.addProjectile=p=>{shots.push(p.pierce);add(p)};
          for(let i=0;i<12;i++){
            if (!arrow.release(run)||!arrow.echo)throw Error("Missing double cast on arrow "+i);
            arrow.timer=10;
            arrow.step(arrow.echo.left+.001,run);
            if(arrow.echo)throw Error("Echo still queued");
          }
          const def=target.def;
          const damage=(elite=false,undead=false,boss=false)=>{
            target.def={...def,undead,boss:boss?"mvp":undefined};
            target.elite=elite;
            const hp=target.hp;
            run.damageEnemy(target,10000,{src:"atk_bow",final:true,bossTaken:true});
            return hp-target.hp;
          };
          const hits=[damage(),damage(true),damage(false,true),damage(false,false,true)];
          return {shots,hits,mult:run.damageMultiplier(),elite:run.stats.bossEliteMult,undead:run.stats.bossUndeadMult};
        },
        checkRules(){
          const c=hero();
          const weapon=c.inventory.find(i=>i.uid==="weapon");
          const raw={...weapon,cards:[4115,null,null,null,null,null]};
          const mixed={...weapon,cards:[4115,key,null,null,null,null]};
          const delta=Xo(mixed,c.job,c)-Xo(raw,c.job,c);
          const count=c.cards[key];
          c.cards[4115]=1;
          const blocked=!!vb(c,"armor",0,4115)&&!!vb(c,"armor",6,key);
          const allowed=vb(c,"armor",0,key)===null;
          return {blocked,allowed,delta,spent:count-c.cards[key]};
        },
        open(){LG(id,{onBack(){}})},
        read:snapshot,
        flush(){return bag.flush()}
      };
    }
  `}));
  page.setDefaultTimeout(11000);
  const click=q=>page.locator(q).click();
  const read=()=>page.evaluate(()=>gmShopTest.read());
  const open=async(gm=true)=>{
    await page.goto(url+(gm?"?trainer=1":""),{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    return page.evaluate(()=>gmShopTest.init());
  };
  const {key,slots,twoHanded,name,tip,scores,inOtherPools}=await open();
  assert.equal(name,"無法辨識");
  assert.equal(inOtherPools,false);
  assert.equal(slots.length,10);
  assert.ok(twoHanded);
  assert.deepEqual(scores,[1800,1840,1720]); // melee, ranged, magic with standard card weights
  const melee=scores[0];
  assert.match(tip,/\+50% 爆擊/);
  assert.match(tip,/\+100% 爆擊傷害/);
  assert.match(tip,/全裝備部位/);
  assert.match(tip,/全素質 \+100/);
  assert.equal(await page.locator("#npc-text button").count(),2);
  assert.equal(await page.locator("[data-standalone-collection],[data-weapon]").count(),0);
  await click("[data-trainer-boss-cards]");
  const buy=page.locator("[data-sc-buy]"),quantity=page.locator("[data-sc-quantity]");
  const bossCount=await buy.count();
  assert.ok(bossCount>1);
  assert.equal(await quantity.inputValue(),"20");
  assert.equal(await page.locator('[data-sc-buy="'+key+'"]').count(),0);
  await click("#npc-options .primary");
  await click("[data-trainer-gm-cards]");
  assert.equal(await page.locator("#npc-name").textContent(),"GM 卡專賣店");
  assert.equal(await buy.count(),1);
  assert.equal(await page.locator(".gm-card-meta b").textContent(),"GS "+melee);
  const effects=await page.locator(".gm-card-effects b").allTextContents();
  assert.equal(effects.length,7);
  for(const effect of ["+50% 爆擊","+100% 爆擊傷害","+100% 雙重詠唱","+100% 傷害","+100% 貫穿機率",
      "對菁英怪與頭目傷害 +100%","+100% 對頭目與不死族傷害"]){
    assert.ok(effects.includes(effect),effects.join(", "));
    assert.ok(tip.includes(effect),tip);
  }
  assert.equal(await buy.getAttribute("data-sc-buy"),String(key));
  assert.equal(await quantity.inputValue(),"6");
  const color=async selector=>{
    const label=page.locator(selector+" .gm-card-name").first();
    assert.equal(await label.textContent(),name);
    return label.evaluate(el=>getComputedStyle(el).color);
  };
  const jade=await color(".gm-card-stock");
  assert.equal(jade,"rgb(0, 117, 107)");
  await page.locator(".gm-card-stock img").evaluate(img=>img.decode());
  const stock=page.locator(".gm-card-stock [data-owned]");
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:840});
    assert.ok(await page.locator("#sc-boss-stock").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  await quantity.fill("0");
  assert.ok(await buy.isDisabled());
  await quantity.fill("6");
  await buy.click();
  assert.equal(await stock.getAttribute("data-owned"),"6");
  await quantity.fill("54");
  await buy.click();
  assert.equal(await stock.getAttribute("data-owned"),"60");
  assert.deepEqual(await page.evaluate(()=>gmShopTest.checkRules()),{blocked:true,allowed:true,delta:Math.round(melee*1.6),spent:1});
  await click("#npc-options .primary");
  await click("#npc-options .primary");
  await page.evaluate(()=>gmShopTest.open());
  const initial=await read();
  assert.equal(initial.cap,.75);
  const verifyEffects=(x,n)=>{
    assert.equal(x.cap,1);
    assert.equal(x.td.double,1);
    assert.equal(x.td.pierce,1);
    // Double cast also receives 10% from DEX and 5% from LUK per card.
    assert.ok(Math.abs(x.double-initial.double-1.15*n)<1e-8);
    for(const k of ["damage","pierce","elite","undead"])assert.ok(Math.abs(x[k]-initial[k]-n)<1e-8,k);
  };
  assert.equal(initial.bag,60);
  await click('#charpanel [data-tab="cards"]');
  await page.locator("#cp-card-filters [data-f]").first().waitFor();
  const filters=await page.locator("#cp-card-filters [data-f]").evaluateAll(a=>a.map(b=>b.dataset.f));
  assert.equal(filters.length,8);
  for(const filter of filters){
    await click('#cp-card-filters [data-f="'+filter+'"]');
    assert.equal(await page.locator('#cp-cards [data-card="'+key+'"]').count(),1);
  }
  await click('#cp-cards [data-card="'+key+'"]');
  assert.equal(await color("#cp-card-detail"),jade);
  assert.match(await page.locator("#cp-card-detail .album-source").innerText(),/GM 卡專賣店/);
  await click('#charpanel [data-tab="equip"]');
  const row='.sock-card[data-id="'+key+'"]';
  let expectedGS=0;
  for (const [i,slot] of slots.entries()){
    await click('#charpanel .equip-slot[data-slot="'+slot+'"]');
    await click("#cp-add-cards");
    assert.equal(await color(row),jade);
    if(i===0){
      await click(row+" .gm-card-name");
      const one=await read();
      assert.equal(one.gs-initial.gs,melee);
      // One card gives 50 percentage points directly, plus 30 from LUK.
      assert.ok(Math.abs(one.crit-initial.crit-.8)<1e-8);
      assert.ok(Math.abs(one.mult-initial.mult-1)<1e-8);
      assert.deepEqual(one.values,initial.values.map(n=>n+100));
      assert.ok(one.hp>initial.hp);
      verifyEffects(one,1);
      await click('#cp-sock [data-i="0"]');
      await click("#cp-sock-remove");
      assert.deepEqual(await read(),initial);
    }
    await click(row+" [data-card-six]");
    const current=await read(),n=6*(i+1);
    expectedGS+=6*melee*(slot==="weapon"?1.6:1);
    assert.equal(current.gs-initial.gs,expectedGS,slot);
    assert.ok(Math.abs(current.crit-initial.crit-.8*n)<1e-8);
    assert.ok(Math.abs(current.mult-initial.mult-n)<1e-8);
    verifyEffects(current,n);
    assert.equal(current.bag,60-n);
    const total=page.locator("#cp-sock .gm-card-total");
    assert.equal(await total.count(),1);
    assert.ok((await total.innerText()).includes("×6") && (await total.innerText()).includes("+600%"));
    assert.deepEqual(current.values,initial.values.map(v=>v+100*n));
    assert.equal(await page.locator("#cp-sock .sock.filled").count(),6);
    assert.equal(await color("#cp-sock .sock.filled"),jade);
    await click("#cp-sock-done");
  }
  const full=await read();
  assert.ok(full.slots.length===10&&full.slots.every(([,n])=>n===6));
  await page.evaluate(()=>gmShopTest.flush());
  await open();
  assert.deepEqual(await read(),full);
  const fight=await page.evaluate(()=>gmShopTest.battle());
  assert.equal(fight.shots.length,24);
  assert.ok(fight.shots.every(n=>n===8),JSON.stringify(fight));
  assert.ok(fight.mult>=2);
  const [base,elite,undead,boss]=fight.hits;
  assert.ok(base>0);
  assert.ok(Math.abs(elite/base-fight.elite)<.001);
  assert.ok(Math.abs(undead/base-fight.undead)<.001);
  assert.ok(Math.abs(boss/base-fight.elite*fight.undead)<.001);
  console.log("GM card archery",fight);
  await open(false);
  assert.equal(await page.locator("[data-trainer-gm-cards],[data-trainer-boss-cards]").count(),0);
  assert.equal(await page.locator("[data-standalone-collection]").count(),1);
  assert.ok(await page.locator("[data-weapon]").count()>0);
  assert.deepEqual(errors,[]);
  console.log("GM card: shops, filters, socketing, removal, stats and reload passed",
    {bossCount,scores,slots:full.slots,gsGain:full.gs-initial.gs,statGain:full.values.map((n,i)=>n-initial.values[i])});
}finally{await browser?.close();server.kill()}
