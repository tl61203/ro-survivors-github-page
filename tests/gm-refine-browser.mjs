// Exercise the real blacksmith in disposable GM and ordinary browser contexts.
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
    const ores=[Ut.phracon,Ut.emveretarcon,Ut.oridecon,Ut.elunium];
    const samples=[2207,2201,2262,2303,1105,2102,2502,2402,2603,2604,1101,2101,2301,1601,2619,2629,2630];
    window.refineTest={
      setup(){
        Gt.hide();
        const id="refine";
        io({...OI("swordsman"),id,name:"GM",job:"swordsman",slot:0,level:60,jobLevel:40,
          record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
        st(id);
        const stash=Pt();
        for(const itemId of samples)stash.inventory.push({
          ...Lh(itemId,0),uid:"test-"+itemId,tier:1,ilvl:1,quality:0,affixes:[],refine:0,
          ...(Ae[itemId].starter?{owner:id}:{})
        });
        Yo(stash);
        const player=st(id);
        player.equipped=Object.fromEntries(ua.map(({id},i)=>[id,"test-"+samples[i]]));
        io(player);
        return samples;
      },
      rules(){
        const all=Object.values(Ae),player=st("refine");
        return {cap:refineLimit(),safe:j_(),rates:[4,5,10,11,99,100].map(ic),
          multipliers:Array.from({length:100},(_,i)=>ed(i)),
          stats:[10,11,12,99].map(refine=>{
            const item={itemId:1105,refine,tier:1,quality:0,affixes:[],cards:[]};
            return {base:B_(item).atk,attack:kn(item).atk,gs:Xo(item,player.job,player)};
          }),
          missing:all.filter(item=>!au(item)).map(i=>i.id),
          unchanged:trainerUnlimitedPoints()?all.filter(item=>{
            const gear={itemId:item.id,quality:0,tier:1,refine:10,affixes:[],cards:[]};
            const base={...gear,refine:0};
            return (JSON.stringify(kn(gear))===JSON.stringify(kn(base)) &&
              JSON.stringify(wn(Ri(gear)))===JSON.stringify(wn(Ri(base)))) ||
              Xo(gear,player.job,player)<=Xo(base,player.job,player);
          }).map(item=>item.id):[],total:all.length};
      },
      open({free,guarantee=true,levels={},materials=null}){
        if(globalThis.roBattleTrainer)Object.assign(roBattleTrainer,{freeRefine:free,refine:guarantee});
        const stash=Pt();
        for(const [id,n] of Object.entries(levels))stash.inventory.find(i=>i.uid==="test-"+id).refine=n;
        if(materials)ores.forEach((ore,i)=>stash.materials[ore]=materials[i]);
        Yo(stash);
        WU("refine",()=>{});
      },
      rerollSetup(){
        Gt.hide();
        const stash=Pt(), item=stash.inventory.find(i=>i.uid==="test-1105");
        Object.assign(item,{quality:5,tier:4,ilvl:60,cards:Array(6).fill(4115),jewels:Array(6).fill("g.str.4"),
          affixes:[{stat:"str",value:3},{stat:"skill",value:.2,skill:"bash"}]});
        Yo(stash);
        WU("refine",()=>{});
      },
      rerollRead(){
        const stash=Lw(xa(Ir));
        return {kafra:stash.kafra,item:stash.inventory.find(i=>i.uid==="test-1105")};
      },
      classEffects(){
        const player=st("refine"), weapon=player.inventory.find(i=>i.uid==="test-1105");
        const affix=weapon.affixes.find(isClassAffix);
        if(!affix || weapon.affixes.length!==2)throw Error("Skill affix duplicated or lost");
        const check=(job,itemId,slot,tier,refine)=>{
          const gear={...weapon,itemId,refine,tier,affixes:[affix],cards:[],jewels:[]};
          const normal={...gear,affixes:[]};
          const build=item=>({...player,job,promotion:undefined,inventory:[item],equipped:{[slot]:item.uid}});
          const mods=yg(build(gear)).mods, base=yg(build(normal)).mods;
          const changes={};
          for(const k of Object.keys(mods)){
            const delta=mods[k].dmg-(base[k]?.dmg??0);
            if(Math.abs(delta)>1e-8)changes[k]=Number(delta.toFixed(4));
          }
          const filter=Object.fromEntries(gearSkillOptions(build(gear)).rules.affixes(gear).map(
            ({skill,dmg})=>[skill,Number(dmg.toFixed(4))]));
          return {changes,filter,gs:hl(build(gear))-hl(build(normal))};
        };
        return {
          sword:check("swordsman",1105,"weapon",4,10), knight:check("knight",1105,"weapon",4,10),
          ring:check("knight",2603,"acc1",4,0), wizard:check("wizard",2603,"acc1",4,0),
          earlier:check("wizard",2603,"acc1",2,0)
        };
      },
      legacy(){
        const stash=Lw(xa(Ir)), item=stash.inventory.find(i=>i.uid==="test-1105");
        item.refine=99;
        item.jewels=["g.area.0",null,"o.area.2","g.area.3","g.dex.4","y.magnum.area.4"];
        item.cards=Array(6).fill(gmMerchantCard.id);
        const bag={...item,uid:"legacy-spare",refine:65};
        stash.inventory.push(bag);
        const vault=[{...item,uid:"legacy-vault",refine:54},{...item,uid:"legacy-7",refine:7}];
        const pending=[{...item,uid:"legacy-pending",refine:11}];
        jw(xa(Ir),stash);
        jw(xa(STORAGE_KEYS[0]),vault);
        jw(xa(STORAGE_KEYS[1]),pending);
        return [item,bag,...vault,...pending].map(x=>({...x,refine:Math.min(x.refine,10),
          jewels:["g.area.4",null,"o.area.2","g.area.4","g.dex.4","y.magnum.area.4"]}));
      },
      legacyRead(){
        const hero=st("refine"), stash=Lw(xa(Ir));
        if(hero.equipped.weapon!=="test-1105")throw Error("Lost weapon");
        return [stash.inventory.find(i=>i.uid==="test-1105"),stash.inventory.find(i=>i.uid==="legacy-spare"),
          ...STORAGE_KEYS.flatMap(k=>Lw(xa(k)))];
      },
      stored(){
        const stash=Pt();
        return {equipped:ua.map(({id})=>st("refine").equipped[id]),levels:stash.inventory.filter(i=>i.uid.startsWith("test-")).map(i=>i.refine),
          ores:ores.map(id=>stash.materials[id]??0)};
      },
      max(){
        const write=Yo,step=D_,button=document.querySelector("#smith-max"),target=document.querySelector("#smith-detail");
        let writes=0,steps=0;
        const observer=new MutationObserver(()=>{});
        observer.observe(target,{childList:true});
        try{
          Yo=(...args)=>{writes++;return write(...args)};
          D_=(...args)=>{steps++;return step(...args)};
          const start=performance.now();
          button.click();
          const duration=performance.now()-start;
          button.click();
          return {writes,steps,renders:observer.takeRecords().length,duration,disabled:button.disabled};
        }finally{Yo=write;D_=step;observer.disconnect()}
      }
    };`}));
  const ready=()=>page.waitForFunction(()=>window.refineTest&&!document.querySelector("#sp-play").disabled);
  await page.goto(url+"?trainer=1");
  await ready();
  const ids=await page.evaluate(()=>refineTest.setup());
  const open=opts=>page.evaluate(opts=>refineTest.open(opts),opts);
  const select=id=>page.locator('#smith-list [data-uid="test-'+id+'"]').click({timeout:5000});
  const close=()=>page.locator("#smith-close").click();
  const max=page.locator("#smith-max"),go=page.locator("#smith-go"),target=page.locator("#smith-target");
  const saved=()=>page.evaluate(()=>refineTest.stored());
  const rules=()=>page.evaluate(()=>refineTest.rules());
  const times=[];
  async function refine(){
    assert.ok(await max.isEnabled());
    const {duration,...counts}=await page.evaluate(()=>refineTest.max());
    assert.deepEqual(counts,{writes:1,steps:0,renders:1,disabled:true});
    times.push(duration);
    assert.ok(await go.isDisabled()&&await target.isDisabled());
    assert.equal(await page.locator("#smith-detail .ref-ladder span").count(),10);
    assert.match(await page.locator("#smith-detail .ref-ladder span:last-child").textContent(),/^\+10/);
    assert.equal(await page.locator("#smith-list .sel .gs b").textContent(),await page.locator("#smith-detail .gs b").textContent());
  }
  await open({free:false,guarantee:false,materials:[4,3,2,3]});
  const gm=await rules();
  assert.equal(gm.cap,10);
  assert.deepEqual(gm.rates,[100,90,20,0,0,0]);
  assert.deepEqual(gm.missing,[]);
  assert.deepEqual(gm.unchanged,[]);
  for(const [i,level] of [10,11,12,99].entries()){
    const factor=1.70,stat=gm.stats[i];
    assert.equal(gm.multipliers[level],factor);
    assert.ok(stat.base>0);
    assert.equal(stat.attack,Math.round(stat.base*factor));
    if(i)assert.deepEqual(stat,gm.stats[0]);
  }
  console.log("GM refine levels 10, 11, 12, 99",gm.stats);
  for(let n=0;n<=99;n++){
    const percent=100+4*Math.min(n,4)+6*Math.min(3,Math.max(0,n-4))+12*Math.min(3,Math.max(0,n-7));
    assert.ok(Math.abs(gm.multipliers[n]-percent/100)<1e-8,"level "+n);
  }
  await select(1105);
  assert.equal(await target.inputValue(),"4");
  assert.ok(await max.isDisabled());
  const before=await saved();
  await max.evaluate(b=>b.click());
  assert.deepEqual(await saved(),before);
  await close();
  await open({free:false,materials:[4,3,3,3]});
  await select(1105);
  assert.equal(await target.inputValue(),"10");
  assert.match(await max.textContent(),/\+10/);
  await refine();
  assert.deepEqual((await saved()).ores,[0,0,0,3]);
  await close();
  await open({free:false,levels:{2303:7}});
  await select(2303);
  await refine();
  assert.deepEqual((await saved()).ores,[0,0,0,0]);
  await close();
  await open({free:true,levels:{2201:8,2262:9}});
  for(const id of [2201,2262]){
    await select(id);
    await go.click();
    const index=ids.indexOf(id);
    assert.equal((await saved()).levels[index],id===2201?9:10);
  }
  await page.setViewportSize({width:390,height:844});
  await select(2603);
  const fits=await page.evaluate(()=>["#smith-max","#smith-go","#smith-close","#smith-target"].every(sel=>{
    const r=document.querySelector(sel).getBoundingClientRect();
    return r.width>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1;
  }));
  assert.ok(fits,"mobile smith controls");
  await page.setViewportSize({width:1280,height:850});
  for(const id of ids.filter(id=>![1105,2303,2262].includes(id))){
    await select(id);
    await refine();
  }
  await close();
  const result=await saved();
  assert.deepEqual(result.levels,ids.map(()=>10));
  assert.deepEqual(result.equipped,ids.slice(0,10).map(id=>"test-"+id));
  assert.deepEqual(result.ores,[0,0,0,0]);
  await page.evaluate(async()=>{await (await import("./save-storage.js")).progressStorage.flush()});
  await page.reload();
  await ready();
  assert.deepEqual(await saved(),result);
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>refineTest.rerollSetup());
  const readRoll=()=>page.evaluate(()=>refineTest.rerollRead());
  const start=await readRoll();
  assert.ok(start.kafra<100000);
  await page.locator('#smith-modes [data-mode="reroll"]').click();
  await page.locator('#smith-modes [data-mode="reroll"][aria-pressed="true"]').waitFor();
  await select(1105);
  assert.equal(await max.isVisible(),false);
  assert.equal(await go.textContent(),"免費洗鍊");
  assert.equal(await page.locator("#smith-detail .smith-pool span").count(),5);
  assert.ok(!(await page.locator("#smith-detail").innerText()).includes("100,000"));
  assert.match(await page.locator("#smith-detail .smith-pool summary").textContent(),/本職全詞綴（100%）/);
  for(const keep of [true,false,false]){
    await go.click();
    await page.locator("#npc-options button.primary").click();
    assert.match(await page.locator("#npc-text .smith-paid").textContent(),/100% · 不消耗/);
    await page.getByRole("button",{name:keep?"保留原詞綴":"使用新詞綴",exact:true}).click({timeout:7000});
    const roll=await readRoll();
    assert.equal(roll.kafra,start.kafra);
    assert.equal(roll.item.refine,10);
    assert.deepEqual(roll.item.cards,start.item.cards);
    assert.deepEqual(roll.item.jewels,start.item.jewels);
    assert.deepEqual(roll.item.affixes[0],start.item.affixes[0]);
    if(keep)assert.deepEqual(roll,start);
    else assert.deepEqual(roll.item.affixes[1],{stat:"skill",value:.2,skill:"gm_class_all"});
  }
  await page.locator('#smith-modes [data-mode="refine"]').click();
  await select(1105);
  assert.ok(await max.isVisible());
  await close();
  console.log("GM reroll: keep, apply, +10, sockets and real balance passed");
  const effects=await page.evaluate(()=>refineTest.classEffects());
  for(const {changes,filter,gs} of Object.values(effects)){
    assert.deepEqual(changes,filter);
    assert.ok(gs>0);
  }
  const {sword,knight,ring,wizard,earlier}=effects;
  assert.deepEqual(sword.changes,{basic:.34,bash:.34,magnum:.34,sword_dance:.34,shield_bash:.34});
  assert.equal(sword.gs,102);
  assert.equal(knight.changes.bowling_bash,.34);
  assert.ok(!knight.changes.pierce);
  assert.equal(ring.changes.pierce,.2);
  assert.equal(wizard.changes.meteor_storm,.2);
  assert.ok(!wizard.changes.bash&&!earlier.changes.meteor_storm);
  assert.equal(earlier.changes.firebolt,.2);
  assert.equal(earlier.changes.basic,.1);
  console.log("Class roll combat/GS counts:",Object.values(effects).map(e=>[Object.keys(e.changes).length,e.gs]));
  const legacy=await page.evaluate(()=>refineTest.legacy());
  for(let i=0;i<2;i++){
    await page.evaluate(async()=>{await (await import("./save-storage.js")).progressStorage.flush()});
    await page.reload();await ready();
    assert.deepEqual(await page.evaluate(()=>refineTest.legacyRead()),legacy);
    assert.deepEqual(await page.evaluate(()=>refineTest.classEffects()),effects);
  }
  console.log("Legacy +99 weapon, bag, warehouse and pending gear capped with affixes and sockets intact");
  await page.goto(url);
  await ready();
  const standard=await rules();
  assert.equal(standard.cap,10);
  assert.equal(standard.multipliers[99],1.70);
  assert.deepEqual(standard.stats[3],standard.stats[0]);
  assert.equal(standard.safe,4);
  assert.deepEqual(standard.rates,[100,90,20,0,0,0]);
  assert.ok([1101,2201,2262,2603].every(id=>standard.missing.includes(id)));
  assert.deepEqual(await saved(),result);
  assert.deepEqual(errors,[]);
  console.log("GM refine +10",JSON.stringify({items:gm.total,samples:ids.length,clicks:times.length,
    writesPerClick:1,intermediateSteps:0,detailUpdates:1,minMs:Math.min(...times),maxMs:Math.max(...times)}));
} finally { await browser?.close();server.kill(); }
