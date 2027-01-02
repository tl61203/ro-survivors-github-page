// The question in front of a hunt, in the game page against a local battle service:
// wrong answer, right answer, cancel, pause, keyboard and a small phone.
//   node tests/battle-quiz-browser.mjs
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {createWorldBoss} from "../server/world-boss.mjs";
import {picture} from "../server/battle-quiz.mjs";

const root=new URL("../",import.meta.url),results=new URL("../test-results/battle-quiz/",import.meta.url);
await mkdir(results,{recursive:true});
let time=Date.UTC(2027,0,1,4,5),cells;
const now=()=>time;
const battle=createPartyServer({rateNow:now,worldBoss:createWorldBoss({now,times:"always",minutes:10,firstPool:1e6}),
  battleEntry:{quiz:{draw(list){cells=list;return picture(list);}}}}),battleURL=await battle.listen();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL+"/"],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
try{
  browser=await chromium.launch({headless:true,...existsSync(path)?{executablePath:path}:{}});
  for(const [name,lang,viewport,title] of [["desktop","zh-TW",{width:1280,height:720},"出戰確認"],["phone","es",{width:320,height:568},"Comprobación de combate"],["landscape","ja",{width:667,height:375},"出撃確認"]]){
    const context=await browser.newContext({viewport,hasTouch:name!=="desktop"}),page=await context.newPage(),errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.goto(url,{waitUntil:"domcontentloaded"});
    const enter=()=>page.evaluate(async([base,lang])=>{
      document.documentElement.lang=lang;
      const {loadUiText}=await import("./standalone-ui-text.js"),{enterBattle,battleMessage}=await import("./standalone-battle-entry.js");
      await loadUiText(lang);
      window.__entry=enterBattle(base,"dungeon",{accounts:false}).then(access=>({access}),error=>({error:error.message,text:battleMessage(error.message)}));
    },[battleURL+"/world-boss",lang]);
    const settled=()=>page.evaluate(()=>window.__entry);
    const fight=access=>page.evaluate(async([base,a])=>{
      await fetch(base,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind:"anon",id:a.pid,eventId:a.eventId,entry:a.entry,boss:(await import("./standalone-world-boss-protocol.js")).BOSS_MODES.dungeon.boss,liveRun:a.run})});
      (await import("./standalone-battle-entry.js")).leaveBattle(base,a.entry);
    },[battleURL+"/world-boss",access]);
    const dialog=page.locator("dialog.battle-quiz"),squares=dialog.locator(".battle-quiz-board button"),send=dialog.locator(".ro-btn.primary");
    const pick=async right=>{
      const {want}=await dialog.evaluate(()=>window.__want);
      const at=right?want.map(kind=>cells.indexOf(kind)):cells.map((kind,i)=>want.includes(kind)?-1:i).filter(i=>i>=0).slice(0,2);
      for(const i of at)await squares.nth(i).click();
      await send.click();
    };
    // Read what the service asked for from its own reply.
    page.on("response",async response=>{if(response.url().endsWith("/battle-entry")&&response.status()===409){const body=await response.json().catch(()=>null);if(body?.quiz)await page.evaluate(want=>{window.__want={want};},body.quiz.want).catch(()=>{});}});
    const asked=async wrong=>{await dialog.waitFor();await page.waitForFunction(w=>!!window.__want&&document.querySelector("dialog.battle-quiz .battle-quiz-note").classList.contains("wrong")===w,wrong);await page.waitForTimeout(80);};

    for(let i=1;i<=2;i++){
      await enter();
      const free=await settled();
      assert.ok(free.access?.entry,name+": hunt "+i+" asks nothing "+JSON.stringify(free));
      await fight(free.access);
      time+=3600000;
    }
    await enter();await asked(false);
    assert.equal(await dialog.locator("h3").textContent(),title);
    assert.equal(await squares.count(),9);
    assert.ok(await send.isDisabled());
    const box=await dialog.boundingBox(),button=await send.boundingBox(),square=await squares.first().boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height,name+": dialog fits "+JSON.stringify(box));
    assert.ok(button.y+button.height<=viewport.height&&button.height>=44&&square.width>=44,name+": targets are large enough "+JSON.stringify([button,square]));
    // A third square cannot be added, a chosen one can be taken back.
    for(const i of [0,1,2])await squares.nth(i).click();
    assert.equal(await dialog.locator('[aria-pressed="true"]').count(),2);
    await page.screenshot({path:fileURLToPath(new URL(name+".png",results))});
    for(const i of [0,1])await squares.nth(i).click();
    assert.ok(await send.isDisabled());
    const swap=dialog.locator(".battle-quiz-actions button").nth(1),before=await dialog.locator(".battle-quiz-board").getAttribute("style");
    await swap.click();
    await page.waitForFunction(old=>{const b=document.querySelector("dialog.battle-quiz .battle-quiz-board");return b&&b.getAttribute("style")!==old;},before);
    await asked(false);
    await pick(false);await asked(true);
    await page.screenshot({path:fileURLToPath(new URL(name+"-wrong.png",results))});
    await pick(true);
    const second=await settled();
    assert.ok(second.access?.entry,name+": the right answer opens the hunt "+JSON.stringify(second));
    assert.equal(await dialog.count(),0);
    await fight(second.access);

    time+=3600000;
    await enter();
    const third=await settled();
    assert.ok(third.access?.entry,name+": one answer lasts two hours "+JSON.stringify(third));
    await fight(third.access);
    time+=3600000;
    await enter();await asked(false);
    await page.keyboard.press("Escape");
    const left=await settled();
    assert.equal(left.error,"battle_quiz");
    assert.equal(await dialog.count(),0);
    await enter();await asked(false);
    for(let i=0;i<3;i++){await pick(false);if(i<2)await asked(true);}
    const paused=await settled();
    assert.equal(paused.error,"battle_quiz_wait");
    assert.match(paused.text,/5/);
    assert.deepEqual(errors,[]);
    await context.close();
    time+=3600000;
  }
  console.log("Battle question browser test passed");
}finally{await browser?.close();server.kill();await battle.close();}
