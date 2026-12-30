// Regression checks for the local GM save, run only in a disposable browser context.
import assert from "node:assert/strict";
import { checkMapMusic } from "./helpers/map-music.mjs";
import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const root = new URL("../", import.meta.url);
const server = spawn(process.platform === "win32" ? "python" : "python3",
  ["serve_local.py", "--no-browser", "--port", "0"], {cwd:root});
let browser;
try {
  const url = await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(Error("Server timeout")),15000);
    server.stdout.on("data",chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once("error",reject);
  });
  const html = await readFile(new URL("ro-survivors-frontend-2026-12-02/index.html",root),"utf8");
  const entry = html.match(/build\/main-[\w-]+\.js/)[0];
  const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/"+entry, root),"utf8");
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH, args:["--enable-unsafe-swiftshader"]});
  for(const [stage,mob,map] of [["ant_nest","maya","anthell02"],["sograt_desert","phreeoni","moc_fild17"]])
    await checkDungeon(stage,mob,map);
  async function checkDungeon(stage,mob,map){
  const page = await browser.newPage({serviceWorkers:"block"});
  const errors = [];
  page.on("pageerror", error => console.error(error.message));
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/"+entry,route => route.fulfill({
    contentType:"text/javascript",
    body:main+`
      const testMob = ${JSON.stringify(mob)}, testSpec = BOSSES[testMob];
      window.nestTest={
        audio: () => H.bgmEl,
        async open(){
          Gt.hide();
          const job="knight";
          io({...OI(job), id:"gm-nest",name:"GM",job,promotion:job,slot:0,look:{gender:"m",hair:1,hairColor:0,cloth:0},
            record:II(),createdAt:Date.now(),level:50,jobLevel:50});
          await os("gm-nest");
          await ce.world3d.whenReady();
          zV("gm-nest");
        },
        reopen(){Gt.hide();zV("gm-nest");},
        ready(){return !X0&&W?.stageId===testSpec.stage},
        async battle(){
          Es.ticker.stop();
          const run=W;
          if (qc!==1 || run.banking) throw Error("Solo hunt speed or upgrade mode changed");
          await run.world3d.whenReady();
          const check=(ok,message)=>{if(!ok)throw Error(message)};
          check(run.script.gmSoloNest&&!run.script.worldRun&&!run.coop&&run.localStageLoot&&!run.wbRun,"Unexpected world hunt");
          check(run.map.name===${JSON.stringify(map)}&&run.maxSkills===8,"Incorrect map or skill slots");
          check(run.script.bgm===(testMob==="maya"?"ant_hell":"sograt_desert"),"Wrong hunt soundtrack");
          check(!worldBossRunArmed()&&!currentWorldBossRun(),"Online runtime attached");
          const arrival=pt.prontera.bosses.at(-1).t;
          check(run.script.bosses.length===1&&run.script.bosses[0].t===arrival&&arrival===720,"Wrong solo schedule");
          check(run.script.runLength===pt.prontera.runLength&&run.script.mvpTime===180,"Wrong hunt duration");
          const advance=(game,frames)=>{
            for(let i=0;i<frames;i++){game.state="playing";game.tick(1/60);}
          };
          // Keep the GM from killing the test enemies before we can inspect them.
          run.updateRunWeapons=()=>{};
          advance(run,180);
          check(!run.bosses.length&&!run.mvpTimed&&run.nextBoss===0,"Boss on entry");
          check(run.enemies.some(e=>!e.dead&&run.script.waves[0].pool.includes(e.def.id)),"Empty opening wave");
          run.debugStart(arrival-1,false);
          check(Ts(),"No pre-boss checkpoint");
          const early=Ah("gm-nest");
          cl();
          await Zi(st("gm-nest"),early,undefined,early.stage);
          const resumed=W;
          await resumed.world3d.whenReady();
          resumed.updateRunWeapons=()=>{};
          advance(resumed,59);
          check(resumed.time<arrival&&!resumed.bosses.length&&!resumed.mvpTimed,"Boss spawned early after resume");
          advance(resumed,2);
          const boss=resumed.bosses.find(e=>e.def.id===testMob);
          check(boss&&!boss.hpFloor&&!boss.wbInit&&resumed.nextBoss===1,"Solo boss unavailable");
          check(resumed.mvpTimed&&Math.abs(resumed.secsToTimeUp()-180)<0.05,"Wrong MVP countdown");
          boss.hp=Math.floor(boss.maxHp*.6);
          check(Ts(),"No checkpoint");
          const save=Ah("gm-nest");
          check(save.difficulty.gmSoloNest&&save.stage===testSpec.stage,"Missing solo marker");
          cl();
          await Zi(st("gm-nest"),save,undefined,save.stage);
          const g=W;
          await g.world3d.whenReady();
          const restored=g.bosses.find(e=>e.def.id===testMob);
          check(g.script.gmSoloNest&&!g.wbRun&&restored&&restored.hp===boss.hp,"Wrong encounter after resuming");
          check(g.mvpUntil===save.mvpUntil&&g.bosses.length===1,"Resume reset the MVP timer or duplicated boss");
          g.state="playing";
          if(testMob==="maya"){
            // Delay the GM attack only while testing both low-HP phases.
            // Maxed tower stats can otherwise kill Maya on the first swing.
            const attack=g.updateRunWeapons;
            g.updateRunWeapons=()=>{};
            for(let i=0;i<120;i++){g.state="playing";g.tick(1/60);}
            check(g.enemies.some(e=>e.def.id==="ant_egg"),"Queen did not lay eggs");
            restored.hp=Math.round(restored.maxHp*.3);
            for(let i=0;i<720&&restored.sprite.sheet!==re.sheets.get("maya_enraged");i++){g.state="playing";g.tick(1/60);}
            check(restored.sprite.sheet===re.sheets.get("maya_enraged"),"Queen did not enrage");
            // Even with an egg closer than the boss, an active solo hunt
            // should swing at the boss. Manual movement restores normal aim.
            const strike=g.weapons.find(w=>w.id===g.basicAttack);
            const egg=g.enemies.find(e=>e.def.id==="ant_egg"&&!e.dead);
            check(egg&&g.gmHunt?.active&&g.gmHunt.target===restored,"Boss pursuit did not resume");
            // Freeze the range for this targeting check. The enrage animation
            // can finish before the player enters melee range.
            const {x,y}=egg, player={x:g.player.x,y:g.player.y};
            g.player.x=restored.x+30;g.player.y=restored.y;
            egg.x=g.player.x;egg.y=g.player.y;
            check(strike.aim(g)?.e===restored,"Melee targeted egg instead of Maya");
            g.gmHunt.active=false;
            check(strike.aim(g)?.e===egg,"Manual aim changed");
            g.gmHunt.active=true;
            egg.x=x;egg.y=y;Object.assign(g.player,player);
            g.updateRunWeapons=attack;
          }
          restored.hp=1;
          for(let i=0;i<600&&!restored.dead;i++){g.state="playing";g.tick(1/60);}
          check(restored.dead,"Attacks cannot defeat "+testMob+" distance "+Math.round(Math.hypot(g.player.x-restored.x,g.player.y-restored.y)));
          g.killEnemy(restored);
          check(!g.pickups.some(p=>p.src===testMob||p.kind==="card"&&p.ref===testSpec.card),"Duplicate prizes on ground");
          check(g.runCards.filter(id=>id===testSpec.card).length===20,"Missing GM card stack");
          check(!g.pickups.some(p=>p.kind==="egg"&&p.ref===testSpec.egg),"Duplicate boss egg");
          for(let i=0;i<240&&g.state!=="over";i++){
            g.state="playing";
            g.tick(1/60);
            if(g.lootUntil>0&&g.runCards.includes(testSpec.card)&&g.runLoot.some(it=>it.src===testMob))g.finishLoot();
          }
          check(g.state==="over"&&!g.wbRun,"Solo hunt did not end");
          const loot=g.runLoot.filter(it=>it.src===testMob);
          check(testSpec.gear.some(item=>item.id===loot[0]?.id),"Wrong gear pool");
          check(loot.length===1&&loot[0].tier===4&&loot[0].ilvl===60,"Incorrect world gear tier");
          check(Pt().cards[testSpec.card]===20&&st("gm-nest").record.wins===1,"Settlement did not persist");
          const savedGear=st("gm-nest").inventory.filter(it=>it.src===testMob);
          check(savedGear.length===1&&savedGear[0].itemId===loot[0].id&&savedGear[0].quality===loot[0].quality&&savedGear[0].cards.length===(loot[0].quality===5?6:ig(loot[0].id,loot[0].quality??0)),"Incorrect boss gear sockets");
          check(!Ah("gm-nest"),"Checkpoint still open");
          return {arrival,countdown:g.script.mvpTime,gear:loot[0].id,cards:Pt().cards[testSpec.card],wins:st("gm-nest").record.wins};
        },
        saved(){return {cards:Pt().cards[testSpec.card],wins:st("gm-nest").record.wins,gear:st("gm-nest").inventory.find(it=>it.src===testMob)?.itemId}}
      };
    `
  }));
  const external=[];
  await page.route("https://**",route=>{
    if(/world-boss|worldboss|\/hunt/i.test(route.request().url()))external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(muted=>localStorage.setItem("ro-survivors:settings",JSON.stringify({lang:"zh-TW",muted})),mob==="maya");
  const ready=()=>page.waitForFunction(()=>window.nestTest&&!document.querySelector("#sp-play").disabled);
  await page.goto(url+"?trainer=1");
  await ready();
  await page.evaluate(()=>nestTest.open());
  const card=page.locator(`#sd-list [data-stage="${stage}"]`),go=page.locator("#sd-go");
  assert.equal(await card.locator(".stg-state").textContent(),"單人模式");
  const shared=page.locator('#sd-list [data-stage="shared_boss"]');
  await shared.click();
  assert.ok(await go.isDisabled());
  assert.equal(await page.locator("#sd-detail [data-world]").count(),0);
  assert.equal(await shared.locator(".stg-state").textContent(),"南門限定");
  await card.click();
  const bossName=mob==="maya"?"蟻后":"皮里恩";
  assert.equal((await card.locator(".stg-card-info small").textContent()).trim(),"MVP "+bossName);
  assert.equal(await page.locator("#sd-detail .stg-banner-mvp").getAttribute("data-mvp"),mob);
  assert.equal(await go.textContent(),"單人挑戰");
  assert.ok(await go.isEnabled());
  assert.equal(await page.locator("#sd-detail [data-world]").count(),0);
  assert.equal(await page.locator("#sd-detail [data-prize]").count(),mob==="maya"?4:6);
  const ids=await page.locator("#sd-detail [data-prize]").evaluateAll(items=>items.map(el=>+el.dataset.prize));
  assert.deepEqual(ids,mob==="maya"?[2234,2235,2615,4146]:[2288,2248,2615,2604,1219,4121]);
  assert.match(await page.locator("#sd-detail .wb-prizes").textContent(),mob==="maya"?/蟻后卡片 20 張/:/皮里恩卡片 20 張/);
  assert.match(await page.locator("#sd-detail [data-nest-rules]").textContent(),mob==="maya"?/蟻群.*12:00.*03:00/:/沙漠魔物.*12:00.*皮里恩.*03:00/);
  assert.match(await page.locator(`#sd-detail .stg-boss[data-mob="${mob}"] small`).textContent(),/12:00$/);
  await page.locator('#sd-list [data-stage="mvp_arena"]').click();
  assert.notEqual(await go.textContent(),"單人挑戰");
  await card.click();
  for(const [width,height] of [[390,844],[1280,800]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(200);
    const box=await go.boundingBox();
    assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1,JSON.stringify(box));
    await page.screenshot({path:"test-results/solo-"+mob+"-"+width+".png"});
  }
  await go.click();
  await page.waitForFunction(()=>nestTest.ready(),undefined,{timeout:60000});
  if (mob === "phreeoni") await checkMapMusic(page, "nestTest", "sograt_desert", 143.91);
  const result=await page.evaluate(()=>nestTest.battle());
  console.log("Solo",mob,result);
  // Settlement updates the in-memory view synchronously. Wait for the real
  // IndexedDB transaction before destroying the page, then verify a cold read.
  await page.evaluate(async()=>{
    const {progressStorage}=await import("./save-storage.js");
    await progressStorage.flush();
  });
  await page.reload();
  await ready();
  assert.deepEqual(await page.evaluate(()=>nestTest.saved()),{cards:20,wins:1,gear:result.gear});
  await page.evaluate(()=>nestTest.reopen());
  assert.equal(await page.locator("#sd-list .sel").getAttribute("data-stage"),stage);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  await page.close();
  }
}finally{await browser?.close();server.kill();}
