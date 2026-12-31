// Test Mint Cat poses and Gunslinger effects with a disposable local save.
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
  await page.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
  await page.route("**/cloud-save-config.json",route=>route.fulfill({json:{}}));
  await page.route("**/"+entry,route=>route.fulfill({contentType:"text/javascript",body:source+`

    window.fight=async()=>{
      Gt.hide();
      const job="gunslinger",id="mint-fx";
      io({...OI(job),id,name:"Hero",job,slot:0,look:{gender:"f",costume:"mint",hair:1,hairColor:0,cloth:0},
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
      const player=run.player, sprite=player.sprite, {body,custom}=sprite.sheets;
      if(custom?.id!=="mint") throw Error("Mint Cat failed to load");
      player.update(0,0,0);
      const check=(ok,why)=>{ if(!ok) throw Error(why) };
      const near=(a,b)=>Math.abs(a-b)<1e-5;
      const cells=new Set();
      let frames=0;
      for (let dir=0;dir<8;dir++) {
        for (const action of ["attack","attack2","attack3","cast"]) {
          const original=body.action(action);
          const count=original.dirs[dir].length;
          for (let i=0;i<count;i++) {
            const pose=custom.pose(action,dir,i,0);
            check(pose.delay===original.delay && pose.count===count,"Changed attack timing");
            const part=pose.layers.find(layer=>layer.role==="body");
            const glow=pose.layers.find(layer=>layer.role==="customFront");
            check(glow.frame===body.action("idle").dirs[dir][0][0],"Glow and ears out of sync");
            if(i===0||i===count-1) {
              check(part.sheet===body && part.frame===glow.frame,"Attack must end in a clean pose");
            } else {
              check(part.sheet!==body,"Damaged combat art was reused");
              if(!cells.has(part.frame)) {
                const {x,y,w,h,ox,oy}=part.sheet.frames[part.frame],q=part.sheet.density;
                const ctx=part.sheet.canvas.getContext("2d");
                const pixels=ctx.getImageData(x*q,y*q,w*q,h*q).data;
                const alpha=(u,v)=>pixels[((oy+v)*w*q+ox+u)*q*4+3];
                for(let v=-64;v<=-39;v++) {
                  // The torso must stay solid through the swing, including the waist.
                  const u=Math.round(-glow.x*v/96);
                  check(alpha(u,v)>200,"Hole in Mint Cat "+[dir,action,i,u,v]);
                }
                for(let v=-oy;v<h-oy;v++) {
                  check(!alpha(-ox,v)&&!alpha(w-ox-1,v),"Sleeve clipped at atlas edge");
                }
                cells.add(part.frame);
              }
            }
            frames++;
          }
        }
        for (const action of ["idle","walk","sit","dead"]) {
          const part=custom.pose(action,dir,0,0).layers.find(layer=>layer.role==="body");
          check(part.sheet===body && part.frame===body.action(action).dirs[dir][0][0],"Changed "+action);
        }
      }
      check(cells.size===48,"Missing directional poses");

      // Both skills use the same halo. Their first rings overlap, then
      // Desperado continues alone. Inspect the actual draw of every new ring.
      const skills=[we.desperado.create(),we.spread_attack.create()];
      run.weapons=skills;
      for (const skill of skills) skill.timer=0;
      const bursts=new Map([[re.sheet("fx_desperado"),0],[re.sheet("fx_spread"),0]]);
      const seen=new Set(), alphas=[];
      for (let tick=0;tick<30;tick++) {
        const hp=enemy.hp;
        run.step(1/60);
        for (const skill of skills) if(skill.casts) skill.timer=100;
        const added=[];
        for (const fx of run.fx) {
          const sheet=fx.view.children[0]?.sheet;
          if (!bursts.has(sheet)) continue;
          check(near(fx.view.alpha,.2),"Wrong burst opacity at tick "+tick);
          if (seen.has(fx)) continue;
          seen.add(fx);
          bursts.set(sheet,bursts.get(sheet)+1);
          added.push(sheet);
        }
        if (!added.length) continue;
        check(enemy.hp<hp,"Missed pulse");
        if (!alphas.length) check(new Set(added).size===2,"Expected simultaneous opening bursts");
        const rings=run.world3d.groundSprites.filter(r=>r.tint===skills[0].cfg.halo&&!seen.has(r));
        check(rings.length===added.length,"Missing ground ring");
        const draws=rings.map(ring=>{
          seen.add(ring);
          const mesh=ring.mesh,before=mesh.onBeforeRender;
          let drawn;
          mesh.onBeforeRender=function(...args){
            before.apply(this,args);
            drawn=this.material.opacity;
          };
          return ()=>{
            mesh.onBeforeRender=before;
            check(ring.alpha>0&&near(drawn,ring.alpha*.2),"Wrong first ring opacity at tick "+tick);
            check(near(mesh.material.opacity,ring.alpha),"Material not restored");
            alphas.push([tick,drawn]);
          };
        });
        sprite.refresh();
        run.renderScene();
        for (const read of draws) read();
      }
      check(bursts.get(re.sheet("fx_desperado"))===4&&bursts.get(re.sheet("fx_spread"))===1,"Wrong pulse count");
      const opacity=(id,scene=run)=>run.renderSkillEffects.call(scene,{id},()=>scene.trainerAttackFx||1);
      check(opacity("shield_bash")===.2 && opacity("magnus_exorcismus")===.05,"Existing GM opacity changed");
      for (const {id} of skills)
        check(opacity(id,{coop:{}})===1&&opacity(id,{replayMoves:[]})===1,"Out-of-scope opacity changed");
      check(opacity(run.basicAttack)===1 && !run.trainerAttackFx,"GM opacity leaked");
      return {frames,cells:cells.size,alphas};
    };
  `}));
  await page.goto(url+"?trainer=1");
  await page.waitForFunction(()=>window.fight&&!document.querySelector("#sp-play").disabled);
  const report=await page.evaluate(()=>window.fight());
  assert.equal(report.frames,224);
  console.log("GM combat visuals passed",JSON.stringify(report));
  assert.deepEqual(errors,[]);
} finally {await browser?.close();server.kill()}
