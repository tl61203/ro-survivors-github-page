// Browser checks for GM progression, combat, and tower behavior on a fresh profile.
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

    import { progressStorage as auditStorage } from "../save-storage.js";
    {
      const id="gm-check";
      const check=(ok,message)=>{if(!ok)throw Error(message)};
      const hero=()=>st(id);
      const gm=()=>globalThis.roBattleTrainer;
      window.gmAudit={
        init(){
          Es.ticker.stop();
          Gt.hide();
          const job="knight";
          if(!hero())io({...OI(job),id,name:"Test",slot:0,job,promotion:job,
            look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),
            level:60,jobLevel:50,stagesCleared:["prt_castle"],mvpsDefeated:Ps.map(p=>p.mvp.id)});
        },
        open(){LG(id,{onBack:()=>{}})},
        async start(stage="prontera"){
          await Zi(hero(),undefined,{...An},stage,null,1,null,null,null);
          await W.world3d.whenReady();
          Es.ticker.stop();
        },
        flush:()=>auditStorage.flush(),
        progress(){
          const a=hero(), plan=nativeTowerSkills(a,[]);
          const dyes=towerDyeRewards().map(reward=>$h().find(row=>reward.name===row.name));
          check(dyes.every(row=>row&&!Lv(a.job,a.look,row.row,0)),"Locked tower dye");
          check(Object.keys(_a).every(key=>Jv().has(+key)),"Locked costume");
          check(da.every(({id})=>a.stats[id]===ul),"Incomplete stats");
          const max=trainerMaxTalents(a);
          check(Mv(a).length===3&&Object.keys(max).length>70&&Object.entries(max).every(([k,v])=>a.talents[k]===v),"Missing talents or specializations");
          check(trainerStatBalance(a)===Infinity&&trainerTalentBudget(a)===Infinity&&kb(wa())===Infinity,"Limited GM points");
          check(plan.max===8&&!plan.fixed.length&&!plan.equipped.length,"Locked tower choices");
          const manual=plan.pool.slice(-8);
          localTowerSkills(id,manual);
          check(JSON.stringify(Xn(hero()).skills)===JSON.stringify(manual),"Tower choices lost");
          const perk=Bi.find(p=>Yu(wa(),p.id)<p.cost.length),previous=Yu(wa(),perk.id);
          check(PI(perk.id)&&Yu(wa(),perk.id)===previous+1,"Deed purchase");
          return {stats:a.stats,talents:Object.keys(max).length,dyes:dyes.length,costumes:Jv().size};
        },
        checkDrops(){
          let closed=0,done=0;
          const drop={kind:"gear",id:1105,quality:1,affixes:[],closed(){closed++}};
          const reveal=yt.battleControls;
          reveal.update();
          check(!reveal.reveal({...drop,roll:true},()=>done++),"Skipped a roll");
          check(reveal.reveal(drop,()=>done++)&&closed===1&&done===1,"Drop not settled once");
          check(document.querySelector(".battle-drop-line"),"Lost saved skip setting");
        },
        checkRun(){
          const r=W, upgrades=r.endlessUps;
          const artifacts=r.trainerGuildStats;
          check(artifacts && !r.guildArtifact,"Missing independent GM artifact bonuses");
          const enhanced=r.startStats();
          r.trainerGuildStats=undefined;
          const normal=r.startStats();
          r.trainerGuildStats=artifacts;
          check(enhanced.maxHp>normal.maxHp && enhanced.damageMult>normal.damageMult &&
            enhanced.speedMult>normal.speedMult,"Missing expedition/tower artifact multipliers");
          const hp=r.stats.maxHp;
          if(r.endless){
            check(Rf.every(({id})=>upgrades[id]===yv(id)),"Tower bonuses incomplete");
            r.endlessUps=null;
            r.recomputeStats();
            check(r.stats.maxHp<hp,"Tower HP bonus missing");
          }else{
            check(upgrades==null,"Tower upgrades outside the tower");
            r.endlessUps=maxTowerUpgrades();
            r.recomputeStats();
            check(r.stats.maxHp>hp,"Expedition was already buffed");
          }
          r.endlessUps=upgrades;
          r.recomputeStats();
          check(r.stats.maxHp===hp,"HP changed on recompute");
          const name=document.querySelector("#hud-name .trainer-gm-name");
          check(name&&getComputedStyle(name,":after").content.includes("GM")&&getComputedStyle(name).color==="rgb(255, 220, 53)","GM name");
          check(r.maxSkills===8,"Wrong skill limit");
          if(!r.endless){
            check(!r.slots.length,"Pre-filled expedition skills");
            return {hp,upgrades:0};
          }
          const tower=r.endless;
          check(Xn(hero()).skills.join()===r.slots.join()&&r.slots.length===8&&Lp(Xn(hero()))===Infinity,"Tower skill loadout or budget");
          check(tower.state==="pick"&&tower.offer,"No tower choice");
          gm().autoTower=false;
          tower.beforeTick();
          check(tower.state==="pick","Auto tower cannot be turned off");
          gm().autoTower=true;
          tower.beforeTick();
          check(tower.state!=="pick"&&tower.picks.length>0&&!tower.offer,"Auto tower stalled");
          return {hp,towerPicks:tower.picks.length/2,slots:r.slots.length};
        },
        defense(){
          const r=W,settings=gm();
          r.time=3;r.god=false;r.pickShieldUntil=0;r.spawnHold=true;
          const max=r.hp=r.stats.maxHp;
          settings.absoluteEvade=true;
          for (const magic of [false,true])r.hurtPlayer(max*10,null,true,magic);
          r.applyDarkLordSilence(10);
          r.addBuff("slow",.8,10,"enemy");
          r.trapAt=r.time;
          r.step(1/60);
          check(!r.player.dead && r.hp===max && !r.buffValue("silence")&&!r.buffValue("slow")&&r.trapAt<0,"Damage or trap immunity");
          settings.absoluteEvade=false;
          r.stats.flee=0;
          r.hurtPlayer(max*.4,null,true,true);
          check(r.hp<max,"Damage was blocked even without evade");
          settings.absoluteEvade=true;
          r.hp=1;
          settings.fullHpRegen=false;
          for(let i=0;i<15;i++)r.step(1/60);
          check(r.hp<max/2,"Regen toggle");
          settings.fullHpRegen=true;
          for(let i=0;i<60;i++)r.step(1/60);
          check(r.hp===max,"Incomplete healing");
          r.addBuff("blessing",1,3,"blessing");
          const t=r.time;
          r.time+=600;
          check(r.buffValue("blessing")>0,"Player buff expired");
          r.time=t;
          r.clearBuff("blessing");
          return {healed:r.hp,evaded:true};
        },
        async background(){
          const r=W;
          gm().background=true;
          check(trainerBackground(r),"Background unavailable");
          const offers=r.rollChoices(),choice=offers.find(x=>x.isNew);
          check(choice&&r.focusCard(choice)&&r.focused.has(choice.id),"Focus did not apply");
          const redraw=r.rerollDeck(offers);
          check(redraw?.length>0,"Failed to reroll");
          r.banishCard(choice,offers);
          check(r.banished.has(choice.id)&&trainerUnlimitedCardPerks.every(k=>r.perksLeft[k]===Infinity),"Banish or limits");
          r.pendingLevelUps=1;
          r.openLevelUp();
          await Promise.resolve();
          check(!r.pendingLevelUps&&r.slots.length===1&&r.state==="playing","Background skill choice");
          r.zeny=100000;
          const chest={dead:false};
          r.tryOpenChest(chest);
          await Promise.resolve();
          check([...r.runItems.slots.keys()].some(k=>k!=="skill")&&r.state==="playing","Background chest");
          if(!r.runItems.skillDeity())r.addWeapon("bash");
          const attack=r.runItems.skillDeity()?.item;
          check(attack&&trainerDeityAttack(attack)&&r.runItems.deityLevel(attack)===Math.ceil(r.level/10),"Background deity");
          r.level=Hu.level;r.recomputeStats();
          check(!r.askSkillDeity()&&r.state==="playing"&&r.runItems.deityLevel(attack)===2,"Repeated deity prompt");
          const start=r.time;
          // Trigger the browser visibility event and let the real worker run.
          Object.defineProperty(document,"hidden",{configurable:true,value:true});
          try{
            document.dispatchEvent(new Event("visibilitychange"));
            for(let i=0;i<80&&r.time<start+.2;i++)await new Promise(resolve=>setTimeout(resolve,50));
            check(r.time>start&&trainerWorker&&r.state==="playing","Background timer stalled");
          }finally{
            delete document.hidden;
            document.dispatchEvent(new Event("visibilitychange"));
          }
          check(!trainerWorker,"Worker still active");
          return {choice:r.slots[0],chests:r.chestsOpened,ticks:r.ticks};
        },
        sale(){
          const a=hero();
          const sword={...Lh(1105),quality:3,tier:3,ilvl:40,affixes:[],refine:30};
          const weak={...sword,uid:"weak",quality:1,tier:2,refine:0};
          const upgraded={...sword,uid:"better",quality:5,refine:0};
          const higherTier={...weak,uid:"tier",tier:4};
          const safe={...weak,uid:"safe",safe:true};
          a.inventory.push(sword);
          a.equipped={};
          check(!trainerSellExpeditionLoot(a,[weak]).gear,"Sold into empty slot");
          a.equipped.weapon=sword.uid;
          check(!trainerSellExpeditionLoot(a,[weak]).gear,"Sold into empty off hand");
          const second={...sword,uid:"second",tier:1};
          a.inventory.push(second);
          a.equipped.shield=second.uid;
          check(!trainerSellExpeditionLoot(a,[weak]).gear,"Sold off-hand tier upgrade");
          second.tier=sword.tier;
          check(Xo({...upgraded,refine:sword.refine},a.job)>Xo(sword,a.job),"Test gear has no post-transfer gain");
          const drops=[weak,upgraded,higherTier,safe];
          const result=trainerSellExpeditionLoot(a,drops);
          check(result.gear===1&&result.kafra===Kd(weak)&&drops.map(i=>i.uid).join()==="better,tier,safe","Gear auto-sale");
          gm().autoSellGear=false;
          check(!trainerSellExpeditionLoot(a,[weak]).gear,"Disabled gear sale");
          gm().autoSellGear=true;
        },
        cards(){
          this.sale();
          const bag=Pt();
          bag.cards[4235]=35;
          Yo(bag);
          KU(()=>{},id);
        },
        cardCount:()=>Pt().cards[4235],
        effects(){
          const r=W;
          const expected={meteor_storm:.2,storm_gust:.2,signum_crucis:.2,benedictio:.2,shield_bash:.2,desperado:.2,spread_attack:.2,magnus_exorcismus:.05,firebolt:1};
          for(const [skill,opacity] of Object.entries(expected)){
            const view=new ja(),effect={view,update(){view.alpha=.7;return true}};
            r.renderSkillEffects(we[skill],()=>r.addFx(effect));
            check(Math.abs(view.alpha-opacity)<.00001,skill+" initial opacity "+view.alpha);
            effect.update(16);
            check(Math.abs(view.alpha-.7*opacity)<.00001,skill+" animated opacity "+view.alpha);
            r.fx.splice(r.fx.indexOf(effect),1);view.destroy();
          }
          const jobs=new Set(Object.values(It).map(n=>n.job));
          let checked=0;
          for(const job of jobs){
            if(!_e(job)||!ao(job).length)continue;
            const c={...hero(),job,promotion:_e(job).rank===2?job:undefined};
            c.talents=trainerMaxTalents(c);
            const loadout=trainerFlexibleSkillLoadout(yg(c));
            const plan=nativeTowerSkills(c,[]);
            check(!loadout.starts.length&&plan.max===8&&!plan.fixed.length,"Locked slots for "+job);
            checked++;
          }
          return {jobs:checked,opacity:expected};
        }
      };
    }
  `}));
  page.setDefaultTimeout(15000);
  const ready=async()=>{
    await page.waitForFunction(()=>window.gmAudit&&!document.querySelector("#sp-play").disabled,null,{timeout:60000});
    await page.evaluate(()=>gmAudit.init());
  };
  const click=selector=>page.locator(selector).click();
  await page.goto(url+"?trainer=1");
  await ready();
  await page.evaluate(()=>gmAudit.open());
  for(const tab of ["stats","talents","cos"]){
    await click('#charpanel [data-tab="'+tab+'"]');
    if(tab!=="cos")await click(tab==="stats"?"#cp-stat-max":"#cp-talent-max");
  }
  console.log(await page.evaluate(()=>gmAudit.progress()));
  await click("#cp-back");await page.evaluate(()=>gmAudit.flush());
  await page.reload();await ready();console.log(await page.evaluate(()=>gmAudit.progress()));
  await page.evaluate(()=>gmAudit.cards());
  await click('#shop-filters [data-f="cards"]');
  await click('#shop-items [data-card="4235"]');
  await click('[data-card-limit="max"]');
  assert.equal(await page.locator("[data-card-sale-count]").inputValue(),"35");
  await click('[data-card-limit="min"]');
  assert.equal(await page.locator("[data-card-sale-count]").inputValue(),"1");
  await click('[data-card-bulk="duplicates"]');
  await click('#shop-sell-btn');await click('#npc-options button.primary');
  assert.equal(await page.evaluate(()=>gmAudit.cardCount()),20);
  await click('#shop-close');
  await page.evaluate(()=>{
    localStorage.setItem("ro-survivors:battle-compact-drops","skip");
    localStorage.setItem("ro-survivors:battle-toolbar-hidden","0");
    localStorage.setItem("ro-survivors:battle-auto-open","1");
    return gmAudit.start();
  });
  console.log(await page.evaluate(()=>gmAudit.effects()));
  await page.evaluate(()=>gmAudit.checkDrops());
  const viewport=page.viewportSize(),dps=page.locator("#dps"),map=page.locator("#minimap");
  if(!await dps.isVisible())await page.keyboard.press("k");
  const checkLayout=async folded=>{
    assert.equal(await page.locator("#battle-controls").isVisible(),false);
    assert.equal(await page.locator("#battle-controls > *, .battle-menu").count(),0);
    assert.equal(await page.locator("#hud.has-battle-controls").count(),0);
    const stats=await dps.boundingBox(),anchor=await (folded?page.locator("#dps-toggle"):map).boundingBox();
    assert.ok(stats&&anchor&&stats.x>=0,"Damage panel and map must remain on screen");
    const gap=anchor.x-stats.x-stats.width;
    assert.ok(gap>0&&gap<=(await map.boundingBox()).width*(folded ? .25 : .1),JSON.stringify({stats,anchor,gap}));
    console.log("GM HUD",page.viewportSize().width,folded?"folded":"open","gap",gap);
  };
  for(const [width,height] of [[1024,768],[1920,1080],[3840,2160]]){
    await page.setViewportSize({width,height});
    await checkLayout(false);
    await click("#minimap-toggle");
    await checkLayout(true);
    await click("#minimap-toggle");
  }
  await page.setViewportSize(viewport);
  await page.keyboard.press("k");
  assert.equal(await dps.isVisible(),false);
  await click("#dps-toggle");
  assert.equal(await dps.isVisible(),true);
  console.log(await page.evaluate(()=>gmAudit.checkRun()));
  console.log(await page.evaluate(()=>gmAudit.defense()));
  console.log(await page.evaluate(()=>gmAudit.background()));
  await page.reload();await ready();await page.evaluate(()=>gmAudit.start("endless"));console.log(await page.evaluate(()=>gmAudit.checkRun()));
  console.log("GM gameplay passed");
  assert.deepEqual(errors,[]);
} finally {await browser?.close();server.kill()}
