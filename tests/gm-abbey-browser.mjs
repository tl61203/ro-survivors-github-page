// Exercise the local expedition, including both timed gates, in an isolated save.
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
  const exercise=source+`
    window.testAbbey=async(high)=>{
      Gt.hide();Es.ticker.stop();
      const job="knight",id="abbey-gm";
      io({...OI(job),id,job,promotion:job,name:"Abbey",level:99,jobLevel:50,slot:0,record:II(),
        look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
      const hero=st(id);
      if(high){
        // Ten relics with six GM cards each make a real Bash exceed 10^12.
        const gear=[2207,2201,2262,2303,1117,1105,2502,2402,2603,2604];
        hero.equipped={};
        ua.forEach(({id:slot},i)=>{
          hero.inventory.push({...Lh(gear[i],6),tier:4,quality:5,refine:10,ilvl:60,affixes:[],
            uid:slot,cards:Array(6).fill(gmMerchantCard.id)});
          hero.equipped[slot]=slot;
        });
      }else{
        hero.inventory.push({...Lh(1117),uid:"main"},{...Lh(1105),uid:"second"});
        hero.equipped={weapon:"main",shield:"second"};
      }
      io(hero);
      await Zi(st(id),undefined,raidTrip(ABBEY_RAID,{raid:3}).diff,ABBEY_RAID);
      const w=W, raid=w.raid, s=raid.state, results=[];
      await w.world3d.whenReady();
      Es.ticker.stop();
      const check=(ok,msg)=>{if(!ok)throw Error("Abbey "+(s.floor+1)+": "+msg)};
      check(trainerDualWield(w)&&trainerBonusLoot(w)&&raid.effects.assistEnemyShield(),"GM settings");
      check(w.endlessUps==null&&w.maxSkills===8&&w.difficulty.raid===3,"build or difficulty");
      w.state="playing";w.difficulty.bank=1;
      w.walk.updateFlow(w.player.x,w.player.y);
      // Advance the wave and shield clocks, but use real hits, HP, gates and loot.
      if(high){w.weapons=[];w.slots=[]}
      const heavyStrike=(boss,floor)=>{
        const hud=document.querySelector("#dark-lord-raid header progress");
        const strike=()=>{
          boss.x=w.player.x+35;boss.y=w.player.y;w.rebuildGrid();
          w.addWeapon("bash");w.weapons[0].timer=0;
          // Keep exercising extreme overkill even as the GM equipment bonuses change.
          const mult=w.damageMultiplier;
          w.damageMultiplier=()=>1e14;
          try{w.updateRunWeapons(.016)}finally{w.damageMultiplier=mult}
          w.weapons=[];w.slots=[];
        };
        const half=Math.floor(boss.maxHp/2);
        strike();
        raid.render();
        check(boss.hp===half&&boss.tierFury&&hud.value===half/boss.maxHp,"half HP lock");
        strike();
        check(boss.hp===half,"invulnerability bypassed");
        w.time+=.7;raid.tick(.7);
        if(floor!==2){
          raid.tick(s.barrier-s.time+.01);
          check(s.shield===raid.shieldHp&&s.shield>0,"missing shield");
          if(floor===0){
            raid.tick(s.expires-s.time-.9);
            check(!s.shield&&s.stun>s.time&&boss.hp===half&&s.hit===0,"automatic break");
            w.damageEnemy(boss,10,{src:w.basicAttack,final:true,bossTaken:true});
            raid.render();
            check(boss.hp>0&&boss.hp<half&&hud.value<.5,"HP bar stuck after break");
          }
        }
        // 1F: immediately after an assisted break. B1: through the shield.
        // B2: right after fury, before the first shield opens.
        strike();
        raid.render();
        check(!s.shield&&boss.dead&&boss.hp<=0&&hud.hidden,"overkill lost "+[boss.hp,s.shield,hud.value]);
        if(floor===1)check(s.stun>s.time,"lethal strike missed the shield");
      };
      const drops=[],drop=w.dropPickup;
      w.dropPickup=function(...args){
        if(args[0]==="card"||args[0]==="loot")drops.push(args);
        return drop.apply(this,args);
      };
      const tick=()=>w.tick(.05);
      for(const [floor,mob,card] of [[0,"necromancer",4440],[1,"fallen_bishop",4441],[2,"beelzebub",4145]]){
        check(s.floor===floor&&w.state==="playing","did not change floors");
        s.floorAt=s.time-180;
        tick();
        const boss=raid.boss;
        check(boss?.def.id===mob,"boss "+boss?.def.id);
        drops.length=0;
        if(high)heavyStrike(boss,floor);
        else for(let i=0;i<6&&!boss.dead;i++){
          w.damageEnemy(boss,boss.maxHp*2,{src:"bash",final:true,bossTaken:true});
          for(let j=0;j<20&&!boss.dead;j++)tick();
        }
        check(boss.dead,"boss survived");
        const gear=drops.filter(d=>d[0]==="loot"&&d[6]===mob).map(d=>d[4]);
        const table=qi[mob].filter(({id})=>!Du(id)).map(({id})=>id);
        check(gear.length===boss.def.lootRolls+raid.scale.rolls&&gear.every(id=>table.includes(id)),"gear rolls "+gear);
        // Nightmare has two extra rolls. Only after exhausting the pool can an item recur.
        for(let start=0;start<gear.length;start+=table.length){
          const cycle=gear.slice(start,start+table.length);
          check(new Set(cycle).size===cycle.length,"early duplicate "+gear);
        }
        check(drops.some(d=>d[0]==="card"&&d[4]===card&&d[3]===20),"boss cards "+JSON.stringify(drops));
        const result={mob,card,gear};
        results.push(result);
        tick();
        if(floor===2)break;
        check(s.gateAt>s.time&&!s.moveAt,"no timed gate");
        const [x,y]=[[212,283],[641,198]][floor],cell=raid.effects.cell;
        Object.assign(w.player,{x:(x+.5)*cell,y:(y+.5)*cell});
        w.walk.updateFlow(w.player.x,w.player.y);
        w.keys.add("a");tick();w.keys.delete("a");
        check(!w.gmHunt?.active,"manual movement did not take over");
        const start=s.time;
        for(let i=0;i<1800&&!s.moveAt&&w.state==="playing";i++)tick();
        result.seconds=+(s.time-start).toFixed(1);
        check(s.moveAt&&raid.inGate(w.player)&&result.seconds<90,"missed gate "+JSON.stringify(result));
        for(let i=0;i<200&&s.floor===floor;i++)tick();
      }
      if(high)check(w.dmgMax.get("bash|Golpe")>1e12,"fixture no longer hits the validation limit");
      check(w.closeAt>0,"no loot countdown");
      // Press Finish immediately, while the last card stack is still in flight.
      w.finishLoot();tick();
      check(st(id).stagesCleared.includes(ABBEY_ID),"clear not saved");
      return {high,results,cards:results.map(({card})=>Pt().cards[card])};
    };
  `;
  for(const high of [true,false]){
    const page=await browser.newPage({serviceWorkers:"block",locale:"zh-TW"});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/"+entry,route=>route.fulfill({contentType:"text/javascript",body:exercise}));
    await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    const report=await page.evaluate(value=>window.testAbbey(value),high);
    console.log(JSON.stringify(report));
    assert.deepEqual(report.cards,[20,20,20]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
