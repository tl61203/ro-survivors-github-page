// Check solo dual wield and the actual second-floor shield in a disposable browser.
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

    window.testShield=async({level,tank})=>{
      Gt.hide();
      const job="swordsman",id="hydro-test";
      io({...OI(job),id,job,name:"Hydro",level:79,jobLevel:50,slot:0,record:II(),
        look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
      const hero=st(id);
      hero.inventory.push({...Lh(1117),uid:"main"},{...Lh(1105),uid:"second"});
      hero.equipped={weapon:"main",shield:"second"};
      io(hero);
      await Zi(st(id),undefined,{...raidTrip(ABYSS_ID,{raid:level}).diff,raidTank:tank},ABYSS_ID);
      const w=W;
      await w.world3d.whenReady();
      Es.ticker.stop();
      const raid=w.raid,s=raid.state;
      w.state="playing";
      w.walk.updateFlow(w.player.x,w.player.y);
      w.nextBoss=s.floor=1;
      raid.enterFloor();
      s.floorAt=s.time-180;
      w.tick(.05);
      const boss=raid.boss;
      if(boss?.def.id!=="hydrolancer")throw Error("Second floor boss "+boss?.def.id);
      const hp=boss.maxHp,half=Math.floor(hp/2);
      const hit=(damage)=>w.damageEnemy(boss,damage,{src:"bash",final:true,bossTaken:true});
      const check=(ok,msg)=>{if(!ok)throw Error(msg)};
      check(raid.tank===tank && w.difficulty.raid===level,"Wrong difficulty or stance");
      check(trainerDualWield(w) && w.loadout.trainerOffhand?.itemId===1105,"Missing solo offhand");
      const context={loadout:w.loadout,stageId:ABYSS_ID,raid};
      for(const flag of ["coop","standaloneParty","guildWar","replayMoves"]){
        check(!trainerDualWield({...context,[flag]:true}),"Dual enabled in "+flag);
      }
      check(!trainerDualWield({...context,raid:{remote:1}}),"Remote damage replay");
      check(!trainerDualWield({...context,stageId:"unknown"}),"Unrelated raid");
      const dark={...context,stageId:DARK_LORD_RAID};
      check(trainerDualWield(dark),"Local Dark Lord raid");
      for(const flag of ["remote","replica"]){
        check(!trainerDualWield({...dark,raid:{[flag]:true}}),"Dark Lord "+flag);
      }
      const advanceTo=time=>{while(time>s.time+1e-8)raid.tick(Math.min(.05,time-s.time));};
      const opens=s.barrier;
      check(Math.abs(opens-s.time-25)<.1,"First shield time");
      advanceTo(opens+.01);
      const capacity=s.shield;
      check(capacity===Math.round(hp*.04),"Invalid shield");
      const hits=[], log=w.logDamage;
      w.logDamage=function(id,part,amount,...rest){
        if(id==="bash")hits.push(amount);
        return log.call(this,id,part,amount,...rest);
      };
      hit(1000);
      const lost=capacity-s.shield;
      check(hits.length===2 && hits[0]===hits[1] && hits[0]*2===lost && boss.hp===hp,"Dual attack "+hits);
      const single=w.loadout;
      w.loadout={...single,trainerOffhand:null};
      const before=s.shield;
      hit(1000);
      check(before-s.shield===hits[0] && hits.length===3,"Extra strike without weapon");
      w.loadout=single;
      check(Math.abs(s.expires-opens-10)<.1,"Wrong shield duration");
      advanceTo(s.expires+.01);
      check(s.hit===1 && s.attack==="rupture" && !s.shield && !s.stun,"Insufficient damage must still fail");
      // One HP above frenzy: originally, even a million damage only removed
      // a single shield point because the HP cap ran before shield absorption.
      boss.hp=half+1;
      advanceTo(s.barrier+.01);
      check(s.shield===capacity,"Second barrier missing");
      hit(capacity*2);
      check(!s.shield && s.stun>s.time+4.9 && s.hit===1,"Shield did not break");
      check(boss.hp===half && boss.tierFury && !boss.dead,"Skipped fury");
      hit(capacity*2);
      check(boss.hp===half && s.hit===1,"Damaged during fury lock");
      return {level,tank,hp,capacity,lost,half,shield:s.shield,stun:Math.round(s.stun-s.time)};
    };
  `}));
  const results=[];
  for (const [level,tank] of [[0,false],[1,false],[1,true],[2,false]]){
    await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    const report=await page.evaluate(args=>window.testShield(args),{level,tank});
    console.log("Hydrolancer",JSON.stringify(report));
    results.push(report);
  }
  assert.ok(results[0].hp<results[1].hp && results[1].hp<results[3].hp);
  assert.equal(results[2].lost,2*Math.round(results[1].lost/2*.8));
  assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill()}