// Regression checks for the local GM save, run only in a disposable browser context.
import assert from "node:assert/strict";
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
  const page = await browser.newPage({serviceWorkers:"block"});
  const errors = [];
  page.on("pageerror", error => console.error(error.message));
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/"+entry,route => route.fulfill({
    contentType:"text/javascript",
    body:main+`
      window.nestTest={
        async open(){
          Gt.hide();
          const job="knight";
          io({...OI(job), id:"gm-nest",name:"GM",job,promotion:job,slot:0,look:{gender:"m",hair:1,hairColor:0,cloth:0},
            record:II(),createdAt:Date.now(),level:50,jobLevel:50});
          await os("gm-nest");
          await ce.world3d.whenReady();
          zV("gm-nest");
        },
        ready(){return !X0&&W?.stageId===ANT_NEST_STAGE},
        async battle(){
          Es.ticker.stop();
          const run=W;
          await run.world3d.whenReady();
          const check=(ok,message)=>{if(!ok)throw Error(message)};
          check(run.script.gmSoloNest&&!run.script.worldRun&&!run.coop&&run.localStageLoot&&!run.wbRun,"Unexpected world hunt");
          check(run.map.name==="anthell02"&&run.maxSkills===8,"Incorrect map or skill slots");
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
          check(resumed.time<arrival&&!resumed.bosses.length&&!resumed.mvpTimed,"Maya spawned early after resume");
          advance(resumed,2);
          const queen=resumed.bosses.find(e=>e.def.id==="maya");
          check(queen&&!queen.hpFloor&&!queen.wbInit&&resumed.nextBoss===1,"Solo queen unavailable");
          check(resumed.mvpTimed&&Math.abs(resumed.secsToTimeUp()-180)<0.05,"Wrong MVP countdown");
          queen.hp=Math.floor(queen.maxHp*.6);
          check(Ts(),"No checkpoint");
          const save=Ah("gm-nest");
          check(save.difficulty.gmSoloNest&&save.stage==="ant_nest","Missing solo marker");
          cl();
          await Zi(st("gm-nest"),save,undefined,save.stage);
          const g=W;
          await g.world3d.whenReady();
          const restored=g.bosses.find(e=>e.def.id==="maya");
          check(g.script.gmSoloNest&&!g.wbRun&&restored&&restored.hp===queen.hp,"Wrong encounter after resuming");
          check(g.mvpUntil===save.mvpUntil&&g.bosses.length===1,"Resume reset the MVP timer or duplicated Maya");
          g.state="playing";
          // Delay the GM attack only while testing both low-HP phases.
          // Maxed tower stats can otherwise kill Maya on the first swing.
          const attack=g.updateRunWeapons;
          g.updateRunWeapons=()=>{};
          for(let i=0;i<120;i++){g.state="playing";g.tick(1/60);}
          check(g.enemies.some(e=>e.def.id==="ant_egg"),"Queen did not lay eggs");
          restored.hp=Math.round(restored.maxHp*.3);
          for(let i=0;i<720&&restored.sprite.sheet!==re.sheets.get("maya_enraged");i++){g.state="playing";g.tick(1/60);}
          check(restored.sprite.sheet===re.sheets.get("maya_enraged"),"Queen did not enrage");
          g.updateRunWeapons=attack;
          restored.hp=1;
          for(let i=0;i<600&&!restored.dead;i++){g.state="playing";g.tick(1/60);}
          check(restored.dead,"Attacks cannot defeat the queen");
          g.killEnemy(restored);
          check(!g.pickups.some(p=>p.src==="maya"||p.kind==="card"&&p.ref===MAYA_CARD),"Duplicate prizes on ground");
          check(g.runCards.filter(id=>id===MAYA_CARD).length===20,"Missing GM card stack");
          check(!g.pickups.some(p=>p.kind==="egg"&&p.ref===9149),"Duplicate Maya egg");
          for(let i=0;i<240&&g.state!=="over";i++){
            g.state="playing";
            g.tick(1/60);
            if(g.lootUntil>0&&g.runCards.includes(MAYA_CARD)&&g.runLoot.some(it=>it.src==="maya"))g.finishLoot();
          }
          check(g.state==="over"&&!g.wbRun,"Solo hunt did not end");
          const loot=g.runLoot.filter(it=>it.src==="maya");
          check(loot.length===1&&loot[0].tier===4&&loot[0].ilvl===60,"Incorrect world gear tier");
          check(Pt().cards[MAYA_CARD]===20&&st("gm-nest").record.wins===1,"Settlement did not persist");
          const savedGear=st("gm-nest").inventory.filter(it=>it.src==="maya");
          check(savedGear.length===1&&savedGear[0].itemId===loot[0].id&&savedGear[0].quality===loot[0].quality&&savedGear[0].cards.length===(loot[0].quality===5?6:ig(loot[0].id,loot[0].quality??0)),"Incorrect boss gear sockets");
          check(!Ah("gm-nest"),"Checkpoint still open");
          return {arrival,countdown:g.script.mvpTime,gear:loot[0].id,cards:Pt().cards[MAYA_CARD],wins:st("gm-nest").record.wins};
        },
        saved(){return {cards:Pt().cards[MAYA_CARD],wins:st("gm-nest").record.wins,gear:st("gm-nest").inventory.find(it=>it.src==="maya")?.itemId}}
      };
    `
  }));
  const external=[];
  await page.route("https://**",route=>{
    if(/world-boss|worldboss|\/hunt/i.test(route.request().url()))external.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(()=>localStorage.setItem("ro-survivors:settings",JSON.stringify({lang:"zh-TW",muted:true})));
  const ready=()=>page.waitForFunction(()=>window.nestTest&&!document.querySelector("#sp-play").disabled);
  await page.goto(url+"?trainer=1");
  await ready();
  await page.evaluate(()=>nestTest.open());
  const card=page.locator('#sd-list [data-stage="ant_nest"]'),go=page.locator("#sd-go");
  assert.equal(await card.locator(".stg-state").textContent(),"單人模式");
  const shared=page.locator('#sd-list [data-stage="shared_boss"]');
  await shared.click();
  assert.ok(await go.isDisabled());
  assert.equal(await page.locator("#sd-detail [data-world]").count(),0);
  assert.equal(await shared.locator(".stg-state").textContent(),"南門限定");
  await card.click();
  assert.equal(await go.textContent(),"單人挑戰");
  assert.ok(await go.isEnabled());
  assert.equal(await page.locator("#sd-detail [data-world]").count(),0);
  assert.equal(await page.locator("#sd-detail [data-prize]").count(),4);
  assert.match(await page.locator("#sd-detail [data-nest-rules]").textContent(),/蟻群.*12:00.*03:00/);
  assert.match(await page.locator('#sd-detail .stg-boss[data-mob="maya"] small').textContent(),/12:00$/);
  await page.locator('#sd-list [data-stage="mvp_arena"]').click();
  assert.notEqual(await go.textContent(),"單人挑戰");
  await card.click();
  for(const [width,height] of [[390,844],[1280,800]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(200);
    const box=await go.boundingBox();
    assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1,JSON.stringify(box));
    await page.screenshot({path:"test-results/solo-nest-"+width+".png"});
  }
  await go.click();
  await page.waitForFunction(()=>nestTest.ready(),undefined,{timeout:60000});
  const result=await page.evaluate(()=>nestTest.battle());
  console.log("Solo Maya",result);
  // Settlement updates the in-memory view synchronously. Wait for the real
  // IndexedDB transaction before destroying the page, then verify a cold read.
  await page.evaluate(async()=>{
    const {progressStorage}=await import("./save-storage.js");
    await progressStorage.flush();
  });
  await page.reload();
  await ready();
  assert.deepEqual(await page.evaluate(()=>nestTest.saved()),{cards:20,wins:1,gear:result.gear});
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill();}
