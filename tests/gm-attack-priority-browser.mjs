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

    window.priorityTest=async(killCheck=false)=>{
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
      // Outside the tower, a low-DEX character may still be casting at
      // the end of a cooldown test. Finish only the already-started cast.
      const finishCast=w=>{
        if(!w.casts&&w.casting){
          const remaining=w.casting.left;
          if(!(remaining>0&&remaining<=12))throw Error("Invalid cast time "+w.id);
          tick(Math.ceil(remaining*60)+2);
        }
      };
      const check=(ok,message)=>{if(!ok)throw Error(message)};
      if (killCheck) {
        // Test damage attribution through real ticks. Magnum's first impact
        // is queued even when its delay is zero.
        run.loadout.missingWeapon=false;
        run.spawnHold=true;
        run.openingDue=false;
        run.walk=null;
        run.stats.areaMult=1;run.stats.areaRun=0;
        run.stats.ext.towerTargets=0;run.stats.ext.towerProj=0;
        const packs=[];
        for(const moves of [["atk_infused_melee","bash","magnum"],["atk_infused_melee","bash"]]){
          const weapons=equip(...moves);
          enemy.x=run.player.x+900;
          for(const w of weapons)w.timer=0;
          const kills=[];
          const damage=run.damageEnemy;
          run.damageEnemy=function(e,d,options){
            const alive=!e.dead;
            const result=damage.call(this,e,d,options);
            if(alive&&e.dead)kills.push(options.src);
            return result;
          };
          for(let i=0;i<4;i++){
            const e=run.spawnEnemy("poring",1,false,{x:run.player.x+53+i*4,y:run.player.y+3*i});
            e.hp=e.maxHp=1;
          }
          run.rebuildGrid();
          for(let j=0;j<3;j++){run.state="playing";run.tick(1/60)}
          run.damageEnemy=damage;
          packs.push(kills);
        }
        return packs;
      }
      const baseline=equip("atk_sword")[0];
      tick(240);
      check(baseline.casts===4 && baseline.cdTotal===1,"Missing basic fallback or wrong interval");
      const [support,blessing]=equip("atk_sword","blessing");
      tick(240);
      check(blessing.casts===1 && support.casts>0,"Support locked the weapon or was recast");

      const casts={};
      for(const id of ["magnum","meteor_storm","fire_wall","sight","shield_bash","storm_gust"]){
        const [basic,skill]=equip("atk_sword",id);
        tick(240);
        finishCast(skill);
        check(basic.casts===0,id+" allowed "+basic.casts+" basic attacks between casts");
        check(skill.casts>0,id+" did not attack");
        casts[id]=skill.casts;
      }
      for(const id of ["bash","firebolt","advanced_spiral","call_homunculus"]){
        const [basic,skill]=equip("atk_infused_melee",id);
        tick(240);
        check(basic.casts===4,id+" prevented normal fallback");
        finishCast(skill);
        check(skill.casts>0,id+" did not finish casting");
        casts[id]=skill.casts;
      }
      // Record successful attacks, not just the arrangement of HUD slots.
      const order=(...ids)=>{
        const weapons=equip(...ids),events=[];
        for(const w of weapons){
          const fire=w.fire;
          w.fire=function(...args){
            const hit=fire.apply(this,args);
            if(hit)events.push(this.id);
            return hit;
          };
        }
        return ()=>{
          events.length=0;
          for(const w of weapons)w.timer=0;
          tick(2);
          check(weapons.map(w=>w.id).join()===ids.join(),"Slot order changed");
          return events.join();
        };
      };
      const ext=run.stats.ext;
      const targets=ext.towerTargets,proj=ext.towerProj;
      ext.towerTargets=ext.towerProj=0;
      const sword=order("atk_sword","bash");
      check(sword()==="bash,atk_sword","Ordinary basic beat the direct skill");
      run.weapons[0].up.count++;
      check(sword()==="atk_sword,bash","Added target did not give the basic priority");
      run.weapons[0].up.count--;
      check(sword()==="bash,atk_sword","Removed target kept stale priority");
      const originalMod=run.skillMod;
      run.skillMod=function(id){
        const mod=originalMod.call(this,id);
        return id==="atk_sword"?{...mod,splash:.4,splashR:70}:mod;
      };
      check(sword()==="atk_sword,bash","Splash upgrade lost priority");
      run.skillMod=originalMod;
      check(order("atk_infused_melee","bash")()==="atk_infused_melee,bash","Natural cone attack lost priority");
      ext.towerTargets=targets;ext.towerProj=proj;
      const shoot=order("atk_bow","bash");
      check(shoot()==="bash,atk_bow","Single-arrow bow inherited tower priority");
      run.weapons[0].up.count++;
      check(shoot()==="atk_bow,bash","Multi-target bow lost priority");
      const rotation=order("atk_infused_melee","bash","magnum");
      check(rotation()==="magnum,bash","Area skill did not get first use of its targets");
      // A skill waiting for a target must get the first try before a
      // ready basic, even on the first frame after changing weapons.
      for(const id of Object.keys(we).filter(key=>bn(key)&&we[key].create)){
        const [basic,skill]=equip(id,"magnum");
        basic.timer=0;
        tick(120);
        check(!basic.casts && skill.casts>=3,"Basic leaked on "+id);
      }
      const {areaRun,areaMult}=run.stats;
      run.stats.areaRun=0;run.stats.areaMult=1;
      const [bow,melee]=equip("atk_bow","magnum");
      enemy.x=run.player.x+330;
      run.rebuildGrid();
      tick(28);
      check(bow.casts===1 && !melee.casts && melee.waiting,"No fallback outside melee range");
      enemy.x=run.player.x+35;
      run.rebuildGrid();
      bow.timer=0;
      tick();
      check(bow.casts===1 && melee.casts===1,"Basic beat the target scan");
      Object.assign(run.stats,{areaRun,areaMult});

      const [pending]=equip("atk_sword");
      pending.timer=0;
      run.stats.doubleChance=1;
      tick();
      check(pending.echo && pending.casts===1,"Basic repeat not prepared");
      run.stats.doubleChance=0;
      run.addWeapon("magnum");
      let repeats=0;
      pending.fireEcho=()=>{repeats++};
      tick(120);
      check(!pending.echo && !repeats && pending.casts===1 && run.weapons[1].casts>0,"Stale basic repeat fired");

      const [movementFallback,disabled]=equip("atk_sword","charge_attack");
      run.disabledSkills=new Set(["charge_attack"]);
      tick(120);
      check(!disabled.casts && movementFallback.casts>0,"Disabled movement skill interfered with basic attacks");
      run.disabledSkills.clear();
      tick(60);
      check(disabled.casts===1 && disabled.cdTotal===10,"Re-enabled charge lost its GM cooldown");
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
      finishCast(spell);
      check(muted.casts===1 && spell.casts>0,"Normal attack after the silence ended");
      const [frozen]=equip("atk_sword");
      run.timeStopUntil=run.time+2;
      tick(60);
      check(!frozen.casts,"Attacked during time stop");
      run.timeStopUntil=0;

      const [tower,towerSkill]=equip("atk_infused_melee","magnum");
      run.endless={cdMult:1};
      tick(120);
      run.endless=null;
      check(!tower.casts && towerSkill.casts>0,"Basic leaked in tower");
      for(const mode of ["replayMoves","standaloneParty","wbRun","guildWar","modScene"]){
        const [basic,skill]=equip("atk_sword","magnum");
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
        finishCast(w);
        check(w.casts>0||w.activeLeft>0,"Attack inactive: "+id);
        if(w.trainerAttackPhase()===0&&!long&&id!=="auto_counter")
          check(!normal.casts,"Basic attack during "+id);
        if(w.trainerAttackPhase()===1)
          check(normal.casts>0,"Direct skill blocked fallback: "+id);
        attacks++;
      }
      check(!enemy.dead,"Target died too early");
      // Four weak enemies together versus an isolated, closer boss. Verify
      // real kills as well as the aim points of four different weapons.
      const [basic,blast,storm,arrows,holy]=equip("atk_sword","advanced_magic_crasher","meteor_storm","arrow_shower","holy_light");
      run.stats.areaMult=1;run.stats.areaRun=0;
      run.walk=null;run.spawnHold=true;
      const p=run.player,group=[];
      enemy.x=p.x-80;
      enemy.def={...enemy.def,boss:true};
      for(let i=0;i<4;i++){
        const e=run.spawnEnemy("poring",1,false,{x:p.x+210+i*7,y:p.y+(i%2)*9});
        e.hp=e.maxHp=1;
        group.push(e);
      }
      run.rebuildGrid();
      run.aimer=storm;
      check(storm.aim(run)?.x>p.x,"Ground spell chose lone boss");
      run.aimer=holy;
      check(group.includes(holy.aim(run)?.e),"Splash strike chose lone boss");
      run.aimer=arrows;
      check(arrows.aim(run)?.all.length===4,"Cone chose lone boss");
      run.aimer=blast;
      run.standaloneParty={};
      check(blast.aim(run)?.e===enemy,"Changed party aiming");
      run.standaloneParty=null;
      check(group.includes(blast.aim(run)?.e),"Blast did not aim for group");
      run.aimer=null;
      storm.timer=arrows.timer=holy.timer=99;
      storm.waiting=arrows.waiting=holy.waiting=false;
      blast.timer=0;
      const hp=enemy.hp;
      tick(30);
      const groupKills=group.filter(e=>e.dead).length;
      check(groupKills===4&&enemy.hp===hp&&!basic.casts,"Blast did not clear the group first");
      return {baseline:baseline.casts,casts,attacks,groupKills,basicTypes:Object.keys(we).filter(key=>bn(key)&&we[key].create).length};
    };
  `}));
  await page.goto(url+"?trainer=1");
  await page.waitForFunction(()=>window.priorityTest&&!document.querySelector("#sp-play").disabled);
  const packs=await page.evaluate(()=>window.priorityTest(true));
  assert.deepEqual(packs,[Array(4).fill("magnum"),Array(4).fill("atk_infused_melee")]);
  await page.reload();
  await page.waitForFunction(()=>window.priorityTest&&!document.querySelector("#sp-play").disabled);
  const report=await page.evaluate(()=>window.priorityTest());
  assert.ok(report.basicTypes>=18&&report.attacks>=151);
  console.log("GM attack priority passed",JSON.stringify({...report,packs}));
  assert.deepEqual(errors,[]);
} finally {await browser?.close();server.kill()}
