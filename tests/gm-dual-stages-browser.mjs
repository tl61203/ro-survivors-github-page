// Check both attacks across local dungeons and tower checkpoints in a disposable browser.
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

    import {progressStorage as towerStore} from "../save-storage.js";
    window.probeDungeon=async(stage,mode="")=>{
      Es.ticker.stop();Gt.hide();globalThis.roBattleTrainer.autoTower=false;
      const id="dungeon-test",job="knight";
      const check=(ok,msg)=>{if(!ok)throw Error(stage+" "+mode+": "+msg)};
      const resume=mode==="resume";
      if(!resume){
        io({...OI(job),id,job,promotion:job,name:"Dual",level:79,jobLevel:50,slot:0,record:II(),
          look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now(),
          stagesCleared:Object.keys(pt),mvpsDefeated:[...Ps.map(p=>p.mvp.id),BIOLAB_PREREQUISITE],
          advancedJob:'lord_knight',glastRescued:true,endless:{skills:["bash"]}});
        const hero=st(id);
        hero.inventory.push({...Lh(1117),uid:"main"},{...Lh(1105),uid:"second"});
        hero.equipped={weapon:"main",shield:"second"};io(hero);
      }
      const run=resume?standaloneTower.info(id).suspended?.run:null;
      check(!resume||run,"missing saved session");
      const diff=isRaidStage(stage)?raidTrip(stage).diff:stage===ANT_NEST_STAGE?{...An,gmSoloNest:true}:{...An};
      await Zi(st(id),undefined,diff,stage,null,1,null,run,mode==="floors"?{rechoose:true}:null);
      const w=W;
      check(w?.stageId===stage,"wrong stage "+w?.stageId);
      await w.world3d.whenReady();
      Es.ticker.stop();
      check(trainerDualWield(w)&&w.loadout.trainerOffhand?.itemId===1105,"offhand missing");
      const tower=w.endless;
      const artifacts=w.trainerGuildStats;
      check(artifacts && !w.guildArtifact,"missing personal artifacts");
      const enhanced=w.startStats();
      w.trainerGuildStats=undefined;
      const plain=w.startStats();
      w.trainerGuildStats=artifacts;
      check(enhanced.speedMult>plain.speedMult && enhanced.damageMult>plain.damageMult &&
        enhanced.maxHp>plain.maxHp,"missing stat bonus");
      check(tower?Rf.every(({id})=>w.endlessUps?.[id]===yv(id)):w.endlessUps==null,
        "tower upgrades applied in wrong mode");
      const choose=()=>{
        for(let k=0;tower.offer&&k<100;k++){rf();tower.choose(0)}
        rf();
      };
      // Keep the real tick loop intact for a full floor. Compare every
      // deterministic check, the score and the kill count after a cold reload.
      const snapshot=()=>({wave:tower.wave.n,kills:w.kills,score:tower.score,ticks:w.ticks,checks:w.checks});
      if(mode==="save"){
        for(let k=0;k<100;k++)w.tick(Is.STEP);
        choose();
        for(let k=0;k<7500&&tower.wave.n===1&&tower.state!=="done";k++)w.tick(Is.STEP);
        check(tower.wave.n===2&&w.kills>0&&w.checks.length>0,"did not finish floor one");
        check(Qt.checkpoint()&&tower.resumeTick()===w.ticks,"no floor two checkpoint");
        const saved=snapshot();
        await QV();
        await towerStore.flush();
        return saved;
      }
      const recovered=resume?snapshot():null;
      if(resume)check(!w.replayMoves&&!w.trainerTowerRestore,"restore flag leaked");
      if(tower){choose();tower.startWave_()}
      function attack(){
        const previous=w.logDamage,hits=[];
        w.logDamage=function(id,part,amount,...args){
          if(amount>0)hits.push([id,part,amount]);
          return previous.call(this,id,part,amount,...args);
        };
        const weapons=w.weapons,slots=w.slots;
        w.state="playing";w.time=Math.max(3,w.time);
        w.stats.doubleChance=w.stats.critChance=w.stats.fireMirror=w.stats.burnCrit=0;
        w.stats.ext.towerTargets=w.stats.ext.towerProj=0;
        // Use the real Dark Lord and his shield, and a poring elsewhere.
        // Increase target HP in the test so a lethal first hit cannot mask a swing.
        const dark=stage===DARK_LORD_RAID;
        if(dark){w.pendingLevelUps=0;w.spawn(.05)}
        const mob=dark?w.raid.boss:w.spawnEnemy("poring",1,false,{x:w.player.x+35,y:w.player.y});
        check(mob,"missing target");
        mob.hp=mob.maxHp=1e10;
        mob.x=w.player.x+35;mob.y=w.player.y;w.rebuildGrid();
        const basic=weapons.find(p=>p.id===w.basicAttack);
        check(basic,"no basic "+weapons.map(p=>p.id));
        w.weapons=[basic];w.slots=[];
        basic.timer=0;const initial=mob.hp;
        w.updateRunWeapons(.016);
        const swings=hits.filter(([id])=>id?.startsWith("atk_"));
        const expected=[bj(Ae[1117].wtype),bj(Ae[1105].wtype)];
        const sum=rows=>rows.reduce((n,h)=>n+h[2],0);
        check(swings.map(h=>h[0]).join()===expected.join()&&initial-mob.hp===sum(swings),
          "basic "+JSON.stringify([hits,initial-mob.hp,expected,w.basicAttack]));
        hits.length=0;
        w.weapons=[];w.slots=[];w.addWeapon("bash");
        const skill=w.weapons[0];skill.timer=0;
        const before=mob.hp;
        w.updateRunWeapons(.016);
        const pair=hits.filter(([id])=>id==="bash");
        check(skill.casts===1&&pair.length===2&&pair[1][1]==="副手"&&pair[0][2]===pair[1][2]&&before-mob.hp===sum(pair),
          "skill "+JSON.stringify([hits,before-mob.hp,skill.casts,skill.timer]));
        hits.length=0;
        if(dark){
          const raid=w.raid,s=raid.state,hp=mob.hp;
          raid.update(w,s.barrier-s.time);
          const capacity=s.shield;
          check(capacity>0,"no barrier");
          const hit=damage=>w.damageEnemy(mob,damage,{src:"bash",final:true,bossTaken:true});
          hit(10);
          check(hits.length===2&&hits[1][1]==="副手"&&s.shield>0&&
            capacity-s.shield===sum(hits)&&mob.hp===hp,"barrier did not count both hits");
          hit(capacity);
          check(hits.length===4&&!s.shield&&s.stun>s.time&&
            hp-mob.hp===sum(hits)-capacity,"incorrect barrier overflow");
        }else mob.hp=0;
        w.logDamage=previous;w.weapons=weapons;w.slots=slots;
        return [swings.map(h=>h[2]),pair.map(h=>h[2])];
      }
      const result=[attack()];
      if(tower){
        const first=tower.wave.n;
        tower.clearWave();choose();tower.startWave_();
        check(tower.wave.n===first+1,"did not advance");
        result.push(attack());
      }
      return {stage,mode,recovered,result};
    };
    window.roster=[...new Set([...Object.keys(pt),DARK_LORD_RAID,...FLOOR_RAIDS])];
  `}));
  async function open(){
    await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
  }
  await open();
  const stages=await page.evaluate(()=>window.roster);
  assert.ok(stages.includes("in_sphinx5")&&stages.includes("endless")&&stages.includes("dark_lord_raid")&&stages.includes("abyss_03")&&stages.includes("abbey_03"));
  let saved;
  const failures=[];
  for(const stage of stages){
    for(const mode of stage==="endless"?["score","floors","save","resume"]:[""]){
      if(stage!==stages[0]||mode)await open();
      try{
        const result=await page.evaluate(([stage,mode])=>window.probeDungeon(stage,mode),[stage,mode]);
        if(mode==="save")saved=result;
        if(mode==="resume")assert.deepEqual(result.recovered,saved);
        console.log(stage,mode,JSON.stringify(result.result??[saved.wave,saved.kills,saved.score,saved.ticks]));
      }catch(e){console.log(e.message.slice(0,390));failures.push(stage+" "+mode)}
    }
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(failures,[]);
}finally{await browser?.close();server.kill()}
