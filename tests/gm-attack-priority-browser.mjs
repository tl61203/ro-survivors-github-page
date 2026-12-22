// Exercise the actual weapon loop in a disposable GM save. No real user data.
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

    window.priorityTest=async()=>{
      Gt.hide();
      const job="swordsman",id="gm-combat";
      io({...OI(job),id,name:"Hero",job,slot:0,look:{gender:"m",hair:1,hairColor:0,cloth:0},
        record:II(),createdAt:Date.now(),level:50,jobLevel:50});
      await Zi(st(id),undefined,{...An},"prontera");
      const run=W;
      await run.world3d.whenReady();
      Es.ticker.stop();
      run.state="playing";
      if (!trainerSolo(run)||!globalThis.roBattleTrainer) throw Error("GM run not active");
      const enemy=run.spawnEnemy("poring",1,false,{x:run.player.x+35,y:run.player.y});
      enemy.hp=enemy.maxHp=1e14;
      run.rebuildGrid();
      run.stats.doubleChance=0;
      run.stats.fireMirror=0;
      run.time=3;
      const equip=(...ids)=>{
        for(const w of run.weapons)w.clearScene(run);
        run.claims=[];
        run.buffs.clear();
        enemy.x=run.player.x+35;
        enemy.y=run.player.y;
        run.rebuildGrid();
        run.weapons=[];
        run.slots=[];
        run.basicAttack=ids[0];
        ids.forEach((id,i)=>run.addWeapon(id,i>0));
        return run.weapons;
      };
      const tick=(n=1)=>{for(let i=0;i<n;i++){
        run.time+=1/60;
        run.updateRunWeapons(1/60);
      }};
      const check=(ok,message)=>{if(!ok)throw Error(message)};
      const baseline=equip("atk_sword")[0];
      tick(240);
      check(baseline.casts===4 && baseline.cdTotal===1,"Missing basic fallback or wrong interval");
      const [support,blessing]=equip("atk_sword","blessing");
      tick(240);
      check(blessing.casts===1 && support.casts>0,"Support locked the weapon or was recast");

      const casts={};
      for(const id of ["bash","firebolt","meteor_storm","fire_wall","sight","advanced_spiral","summon_flora","call_homunculus"]){
        const [basic,skill]=equip("atk_sword",id);
        tick(240);
        check(basic.casts===0,id+" allowed "+basic.casts+" basic attacks between casts");
        check(skill.casts>0,id+" did not attack");
        casts[id]=skill.casts;
      }
      // The basic can become ready first after an upgrade, or while a
      // skill is idle between target scans. The skill gets the first try.
      for(const id of Object.keys(we).filter(key=>bn(key)&&we[key].create)){
        const [basic,skill]=equip(id,"bash");
        basic.timer=0;
        tick(120);
        check(!basic.casts && skill.casts>=3,"Basic leaked on "+id);
      }
      const [bow,melee]=equip("atk_bow","bash");
      enemy.x=run.player.x+330;
      run.rebuildGrid();
      tick(28);
      check(bow.casts===1 && !melee.casts && melee.waiting,"No fallback outside melee range");
      enemy.x=run.player.x+35;
      run.rebuildGrid();
      bow.timer=0;
      tick();
      check(bow.casts===1 && melee.casts===1,"Basic beat the target scan");

      const [pending]=equip("atk_sword");
      pending.timer=0;
      run.stats.doubleChance=1;
      tick();
      check(pending.echo && pending.casts===1,"Basic repeat not prepared");
      run.stats.doubleChance=0;
      run.addWeapon("bash");
      let repeats=0;
      pending.fireEcho=()=>{repeats++};
      tick(120);
      check(!pending.echo && !repeats && pending.casts===1 && run.weapons[1].casts>0,"Stale basic repeat fired");

      const [charge,strike]=equip("atk_sword","charge_attack");
      tick(240);
      check(strike.casts===1 && strike.cdTotal===10 && charge.casts>0,"Long cooldown blocked all fallback");
      const [muted,spell]=equip("atk_rod","meteor_storm");
      run.addBuff("silence",1,3,"dark_lord_silence");
      tick(60);
      check(muted.casts===1 && !spell.casts,"Silence locked normal attacks");
      run.buffs.clear();
      muted.timer=0;
      tick(120);
      check(muted.casts===1 && spell.casts>0,"Normal attack after the silence ended");
      const [frozen]=equip("atk_sword");
      run.timeStopUntil=run.time+2;
      tick(60);
      check(!frozen.casts,"Attacked during time stop");
      run.timeStopUntil=0;

      const [tower,towerSkill]=equip("atk_infused_melee","bash");
      run.endless={cdMult:1};
      tick(120);
      run.endless=null;
      check(!tower.casts && towerSkill.casts>0,"Basic leaked in tower");
      for(const mode of ["replayMoves","standaloneParty","wbRun","guildWar"]){
        const [basic,skill]=equip("atk_sword","bash");
        const old=run[mode];
        run[mode]={};
        tick(30);
        run[mode]=old;
        check(basic.casts && skill.casts,"Changed non-GM behavior for "+mode);
      }
      // An area heal shares the magic/aoe tags but uses its own recovery,
      // and must leave basic attacks available between heals.
      const [fallback,potion]=equip("atk_sword","advanced_slim_pitcher");
      const haste=run.stats.haste;
      run.stats.haste=0;
      run.hp=run.stats.maxHp;
      tick(60);
      check(!potion.casts&&!potion.isTrainerAttack()&&fallback.casts,"Heal counted as an attack at full HP");
      const before=fallback.casts;
      run.hp=1;
      tick(120);
      check(run.hp>1&&potion.casts===1&&potion.cdTotal>.5&&fallback.casts>before,"Heal blocked basic fallback");
      run.hp=run.stats.maxHp;
      run.stats.haste=haste;

      // Exercise the current catalog, including active orbs that only count
      // a cast when the effect expires, and hit-triggered counterattacks.
      let attacks=0;
      for(const id of Object.keys(we)){
        if(!we[id].create||bn(id))continue;
        const [normal,w]=equip("atk_sword",id);
        if(!w.isTrainerAttack())continue;
        const long=["charge_attack","summon_flora","call_homunculus"].includes(id);
        check(w.finalCooldown(run)===(long?10:.5),"Unexpected cooldown: "+id);
        if(id==="auto_counter"){
          w.timer=0;
          w.onPlayerHit(run,enemy);
        }
        tick(120);
        check(w.casts>0||w.activeLeft>0,"Attack inactive: "+id);
        // Charge has a long gap and a counter only fires in response to a hit.
        if(id!=="charge_attack"&&id!=="auto_counter")check(!normal.casts,"Basic attack during "+id);
        attacks++;
      }
      check(!enemy.dead,"Target died too early");
      return {baseline:baseline.casts,casts,attacks,basicTypes:Object.keys(we).filter(key=>bn(key)&&we[key].create).length};
    };
  `}));
  await page.goto(url+"?trainer=1");
  await page.waitForFunction(()=>window.priorityTest&&!document.querySelector("#sp-play").disabled);
  const report=await page.evaluate(()=>window.priorityTest());
  assert.ok(report.basicTypes>=18&&report.attacks>=151);
  console.log("GM attack priority passed",JSON.stringify(report));
  assert.deepEqual(errors,[]);
} finally {await browser?.close();server.kill()}
