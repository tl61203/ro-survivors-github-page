// Dual-wield skill selection, talent gates and damage in disposable GM runs.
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

    window.dualSkillTest=async()=>{
      Gt.hide();
      const check=(condition,what)=>{if(!condition)throw Error(what)};
      const job="acolyte",id="dual-skill-test",talent="acolyte.2.smite_dmg";
      io({...OI(job),job,id,name:"Duo",slot:0,look:{gender:"m",hair:1,hairColor:0,cloth:0},
        record:II(),createdAt:Date.now(),level:55,jobLevel:45});
      const hero=st(id);
      hero.inventory.push({...Lh(1602),uid:"rod",tier:3},{...Lh(1502),uid:"mace",tier:3},
        {...Lh(1502),uid:"spare",tier:3},{...Lh(2103),uid:"guard",tier:3});
      hero.equipped={weapon:"rod",shield:"mace"};
      hero.talents[talent]=1;
      io(hero);
      const saved=st(id),smite="holy_smite",rule=It[talent];
      const snapshot=JSON.stringify(saved);
      for(const [weapon,shield,active] of [["rod","mace",true],["mace","rod",true],["mace","spare",true],
        ["rod","guard",false],["rod",null,false],["rod","rod",false],[null,"mace",false]]){
        const profile={...saved,equipped:{weapon,shield}},load=yg(profile);
        const tower=nativeTowerSkills(profile,[]);
        check(tower.pool.filter(x=>x===smite).length===Number(active),"Tower eligibility "+[weapon,shield]);
        check((load.mods[smite]?.dmg??0)===(active ? .06 : 0),"One talent bonus "+[weapon,shield]);
        check(zf(profile,rule,true).includes("tip-weapon on")===active,"Talent hint "+[weapon,shield]);
        check(matchesLoadout({needsShield:true},load)===(shield==="guard"),"Shield requirement");
      }
      check(!yg(saved,false).trainerOffhand&&!yg({...saved,pvpWeapon:Ae[1602]}).trainerOffhand,"outside solo");
      check(!yg(saved,false).mods[smite],"Mode isolation");
      check(JSON.stringify(saved)===snapshot,"Skill preview changed save");
      const sword={...OI("swordsman"),job:"swordsman",id,look:saved.look,
        inventory:[{...Lh(1117),uid:"a"},{...Lh(1502),uid:"b"}],equipped:{weapon:"a",shield:"b"}};
      check(!!yg(sword).trainerOffhand,"Two-handed main");
      check(!nativeTowerSkills(sword,[]).pool.includes(smite),"Foreign class skill");
      const knight={...sword,inventory:[{...Lh(1104),uid:"a"},{...Lh(1117),uid:"b"}]};
      check(matchesLoadout(It["swordsman.0.two_hand"],yg(knight)),"Two-handed offhand talent");
      // Both lance types count in either hand. A real shield, two swords
      // or a non-GM loadout must not unlock a spear-gated skill.
      for(const [left,right,allowed] of [[1104,1402,true],[1117,1477,true],[1402,2103,true],[1104,2103,false],[1104,1117,false]]){
        const profile={...knight,job:"knight",level:99,inventory:[{...Lh(left),uid:"a"},{...Lh(right),uid:"b"}]};
        const load=yg(profile);
        for(const rule of [we.spear_boomerang,we.pierce,It["knight.1.s2af"]]){
          check(matchesLoadout(rule,load)===allowed,"Spear rule "+[left,right,rule.id]);
          check(matchesLoadout(rule,yg(profile,false))===(left===1402),"Single-hand rules changed");
        }
      }
      await Zi(saved,undefined,{...An},"prontera");
      const run=W;
      await run.world3d.whenReady();Es.ticker.stop();
      run.state="playing";run.time=3;run.walk=null;run.spawnHold=true;run.openingDue=false;
      run.stats.doubleChance=run.stats.critChance=run.stats.fireMirror=run.stats.burnCrit=0;
      run.stats.ext.towerTargets=run.stats.ext.towerProj=0;
      check(!run.slots.length && run.weapons.length===1,"Extra skill slot");
      check(run.freshChoices().filter(x=>x.id===smite).length===1,"Dungeon offer");
      const original=run.loadout;
      run.loadout=yg({...saved,equipped:{weapon:"rod"}});
      check(!run.freshChoices().some(x=>x.id===smite),"Stale offer after removal");
      run.loadout=original;
      const enemy=run.spawnEnemy("poring",1,false,{x:run.player.x+35,y:run.player.y});
      enemy.hp=enemy.maxHp=1e10;run.rebuildGrid();
      const hits=[],log=run.logDamage;
      run.logDamage=function(src,part,damage,...rest){
        if(damage>0)hits.push([src,part,damage]);
        return log.call(this,src,part,damage,...rest);
      };
      const basic=run.weapons[0];
      basic.timer=0;run.updateRunWeapons(.016);
      check(basic.casts===1 && basic.cdTotal===1 && hits.filter(h=>h[0]==="atk_blunt").length===1,"Mace swing");
      run.addWeapon(smite);
      const skill=run.weapons.at(-1);
      skill.timer=0;run.updateRunWeapons(.016);
      check(skill.casts===1 && skill.cdTotal===.5 && run.slots.length===1,"Smite cast");
      check(hits.filter(h=>h[0]===smite).length===2,"Expected exactly two smite hits "+JSON.stringify(hits));
      check(!run.freshChoices().some(x=>x.id===smite),"Duplicate offer");
      return {basic:basic.id,second:run.loadout.trainerOffhand.itemId,hits};
    };
  `}));
  await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.dualSkillTest&&!document.querySelector("#sp-play")?.disabled,null,{timeout:75000});
  console.log("GM dual skill unlock",JSON.stringify(await page.evaluate(()=>window.dualSkillTest())));
  assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill()}
