// Check global area recipes, legacy saves, live stats and socket returns in a disposable browser.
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

    import {progressStorage as bag} from "../save-storage.js";
    {
      const id="jewel-test",hero=()=>st(id);
      const write=bag.setItem;
      let fail=false,writes=0;
      window.gemTest={
        open(){
          Gt.hide();
          if(!hero()){
            io({...OI("swordsman"),id,name:"Socket",job:"swordsman",slot:0,level:65,jobLevel:45,
              record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
            const c=hero();
            c.equipped={};
            for(const [uid,item] of [["weapon",1117],["head_top",2207],["armor",2303],["acc1",2603],["spare",1105]]){
              c.inventory.push({...Lh(item,6),uid,refine:10,quality:5,tier:4,ilvl:60,affixes:[],
                cards:[4115],jewels:uid==="spare"?["g.dex.4"]:[]});
              if(uid!=="spare")c.equipped[uid]=uid;
            }
            io(c);
          }
          QU(id,()=>{});
          bag.setItem=function(key,value){
            if(key===Ir){
              if(fail)throw new DOMException("full","QuotaExceededError");
              writes++;
            }
            return write.call(this,key,value);
          };
        },
        check(){
          for(const color of ["g","r","o","b","y"]){
            for(let q=0;q<5;q++){
              const jewel=na(color+".area."+q),orange=na("o.area."+q);
              if(!jewel||pg(orange)!==[.03,.04,.05,.06,.09][q])throw Error("orange area "+q);
              if(color==="g"){
                for(const scale of [1,2]){
                  const expected=.02*scale;
                  if(pg(jewel,scale)!==expected||!yi(jewel,scale).includes((2*scale)+"%")||
                    nI(f_(jewel),"swordsman",scale)!==Wu(gg(bc.area(expected),"swordsman")))
                    throw Error("green area "+q+" scale "+scale);
                }
              }else if(pg(jewel)!==pg(orange)||yi(jewel)!==yi(orange)||
                nI(f_(jewel),"swordsman")!==nI(f_(orange),"swordsman"))throw Error("area "+color+q);
            }
          }
          const legacy=na("y.magnum.area.4");
          if(!legacy||pg(legacy)!==.15||pg(na("g.str.4"))!==5)throw Error("skill-specific area changed");
        },
        seedTower(){
          const roster=Tn(),player=roster.find(c=>c.id===id);
          const weapon=Pt().inventory.find(item=>item.uid==="weapon");
          player.standaloneTower={session:{status:"active",char:{
            equipped:{weapon:weapon.uid},
            inventory:[{...weapon,jewels:["g.area.1",null,"g.area.3","g.str.2"]}]
          }}};
          sd(roster);
        },
        towerGems(){
          return Tn().find(c=>c.id===id).standaloneTower.session.char.inventory[0].jewels;
        },
        seedGreen(){
          const stash=JSON.parse(bag.getItem(Ir));
          stash.gmGreenAreaV2=true;
          stash.inventory.find(i=>i.uid==="weapon").jewels=["g.area.0",null,"g.str.2","g.area.3"];
          stash.inventory.find(i=>i.uid==="head_top").jewels=["o.area.1"];
          stash.inventory.find(i=>i.uid==="spare").jewels=[null,"g.area.1","o.area.2","g.area.2"];
          for(let q=0;q<4;q++)stash.jewels["g.area."+q]=q+1;
          write.call(bag,Ir,JSON.stringify(stash));
          writes=0;
          return stash;
        },
        seedLegacy(){
          const stash=JSON.parse(bag.getItem(Ir));
          delete stash.gmGreenAreaV2;
          const sockets={
            weapon:["r.area.4",null,"g.str.2","r.area.0"],
            head_top:["o.area.1"],armor:["b.area.2"],acc1:["y.area.3","y.magnum.area.4"],
            spare:Array(6).fill("r.area.4")
          };
          for(const item of stash.inventory)if(sockets[item.uid])item.jewels=sockets[item.uid];
          stash.inventory.push({...Lh(2103,6),uid:"shield",quality:5,tier:4,ilvl:60,refine:10,
            affixes:[],cards:Array(6).fill(null),jewels:["g.area.4"]});
          for(let q=0;q<5;q++){
            stash.jewels["r.area."+q]=10+q;
            stash.jewels["b.area."+q]=20+q;
            stash.jewels["y.area."+q]=30+q;
          }
          stash.jewels["y.magnum.area.4"]=3;
          write.call(bag,Ir,JSON.stringify(stash));
          writes=0;
          return stash;
        },
        reloadStash(){
          hero();
          return {writes,stash:JSON.parse(bag.getItem(Ir))};
        },
        async rejectRetiredArea(){
          for(const color of ["r","y","b"])for(const count of [1,6]){
            let rejected=false;
            try{await PB(color+".area",id,count)}catch{rejected=true}
            if(!rejected)throw Error("Retired area craft succeeded for "+color);
          }
        },
        async battle(){
          await Zi(hero(),undefined,{...An},"prontera");
          await W.world3d.whenReady();Es.ticker.stop();
          const area=W.stats.areaMult,c=hero();
          W.loadout=yg({...c,inventory:c.inventory.map(item=>({...item,jewels:[]}))});
          W.recomputeStats();
          return area-W.stats.areaMult;
        },
        stock(key,count){
          const stash=Pt();
          Yo({...stash,jewels:{...stash.jewels,[key]:count}});
        },
        fail(value){fail=value},
        flush(){return bag.flush()},
        read(){
          const stash=Pt();
          return {writes,loose:stash.jewels??{},gear:Object.fromEntries(stash.inventory
            .filter(i=>i.refine===10).map(i=>[i.uid,[i.jewels.filter(Boolean),i.cards[0]]]))};
        }
      };
    }
  `}));
  page.setDefaultTimeout(12000);
  const click=q=>page.locator(q).click();
  const read=()=>page.evaluate(()=>gemTest.read());
  async function open(gm=true){
    await page.goto(url+(gm?"?trainer=1":""),{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    await page.evaluate(()=>gemTest.open());
  }
  await open();
  await page.evaluate(()=>gemTest.check());
  await click('#jw-tabs [data-tab="craft"]');
  const slots=["weapon","head_top","armor","acc1"];
  for(const color of ["r","y","b"]){
    await click('[data-col="'+color+'"]');
    assert.equal(await page.locator('[data-what="area"]').count(),0);
    assert.ok(await page.locator("[data-what]").count()>0);
  }
  await click('[data-col="g"]');
  assert.deepEqual(await page.locator("[data-what]").evaluateAll(nodes=>nodes.map(n=>n.dataset.what)),
    ["str","agi","vit","int","dex","luk","area"]);
  const beforeCraft=await read();
  await page.evaluate(()=>gemTest.rejectRetiredArea());
  assert.deepEqual(await read(),beforeCraft);
  for(const color of ["g","o"]){
    await click('[data-col="'+color+'"]');
    await click('[data-what="area"]');
    const odds=page.locator("#jw-content .jw-odd");
    assert.equal(await odds.count(),color==="g"?1:5);
    if(color==="g"){
      assert.match(await odds.locator("span").innerText(),/傳說/);
      assert.match(await odds.locator("b").innerText(),/^100(?:[.,]0)?%$/);
      assert.match(await odds.locator("small").innerText(),/2%/);
    }
    await click('[data-jw-count="6"]');
    await click("#jw-go");
    await page.locator(".jw-got").waitFor();
    assert.equal((await read()).loose[color+".area.4"],6);
    assert.ok((await page.locator(".jw-got").innerText()).includes(color==="g"?"2%":"9%"));
  }
  await click('#jw-tabs [data-tab="set"]');
  const choose=uid=>click('#jw-pieces [data-uid="'+uid+'"]');
  const six=key=>page.locator('.jw-row[data-key="'+key+'"] [data-jw-six]');
  const stock=(key,count)=>page.evaluate(([key,count])=>gemTest.stock(key,count),[key,count]);
  const green="g.area.4";
  await choose("weapon");
  assert.equal(await six("o.area.4").count(),0);
  for(const width of [390,1280]){
    await page.setViewportSize({width,height:830});
    assert.ok(await six(green).evaluate(button=>{
      const r=button.getBoundingClientRect(),row=button.closest(".jw-row");
      return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&button.scrollWidth<=button.clientWidth+1&&row.scrollWidth<=row.clientWidth+1;
    }),"six-gem button overflow at "+width);
  }
  // The displayed quantity may have been changed by another action.
  await stock(green,5);
  const short=await read();
  await six(green).click();
  await page.locator("#jw-content .ref-result.fail").waitFor();
  assert.deepEqual(await read(),short);
  assert.ok(await six(green).isDisabled());
  await stock(green,7);
  await choose("weapon");
  const unchanged=await read();
  await page.evaluate(()=>gemTest.fail(true));
  await six(green).click();
  await page.locator("#jw-content .ref-result.fail").waitFor();
  assert.deepEqual(await read(),unchanged);
  await page.evaluate(()=>gemTest.fail(false));
  for(const [uid,key] of [...slots.map(uid=>[uid,green]),["head_top","o.area.4"]]){
    await choose(uid);
    const prev=await read();
    await six(key).click();
    await page.locator("#jw-content .ref-result.ok").waitFor();
    assert.ok(await page.locator("#npc-dialog").isHidden());
    const next=await read();
    assert.deepEqual(next.gear[uid],[Array(6).fill(key),4115]);
    assert.equal(next.writes,prev.writes+1);
    assert.equal(next.loose[key]??0,prev.loose[key]-6);
    if(uid==="weapon" || uid==="armor"){
      assert.ok(await six(green).isDisabled());
      await click("#jw-close");
      const bonus=await page.evaluate(()=>gemTest.battle());
      assert.ok(Math.abs(bonus-(uid==="weapon" ? .24 : .12))<1e-6,"six green gems on "+uid+" "+bonus);
      console.log("Six green gems",uid,"combat area bonus",bonus);
      await page.evaluate(()=>gemTest.flush());
      await open();
      assert.deepEqual(await read(),{...next,writes:0});
      await click('#jw-tabs [data-tab="set"]');
      await choose(uid);
    }
    await click('[data-jw-remove="piece"]');
    assert.deepEqual((await read()).loose,prev.loose);
  }
  await stock(green,6);
  await choose("spare");
  assert.ok(await six(green).isDisabled(),"existing jewel protected");
  console.log("Six gems in one write, green on every slot type and orange on headgear, stale count, occupied slot, rollback and reload passed");
  for(const uid of slots){
    await choose(uid);
    const key=uid==="head_top"?"o.area.4":green;
    const balance=(await read()).loose[key]-1;
    await click('.jw-row[data-key="'+key+'"]');
    await page.locator("#npc-dialog:not(.hidden) button").last().click();
    await page.waitForFunction(([key,n])=>gemTest.read().loose[key]===n,[key,balance]);
    assert.ok((await read()).gear[uid][0].includes(key));
  }
  await click("#jw-close");
  const delta=await page.evaluate(()=>gemTest.battle());
  // One green in a two-handed weapon, two regular greens and an orange head gem.
  assert.ok(Math.abs(delta-(.04+.02+.02+.09))<1e-6,"live area bonus "+delta);
  await page.evaluate(()=>gemTest.flush());
  await open();
  await click('#jw-tabs [data-tab="set"]');
  await choose("weapon");
  const piece='[data-jw-remove="piece"]',worn='[data-jw-remove="worn"]';
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:830});
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll("[data-jw-remove]")].every(b=>{
      const r=b.getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=innerWidth+1&&b.scrollWidth<=b.clientWidth+1;
    })),"layout "+width);
  }
  const before=await read();
  await page.evaluate(()=>gemTest.fail(true));
  await click(piece);
  await page.locator("#jw-content .ref-result.fail").waitFor();
  assert.deepEqual(await read(),before);
  await page.evaluate(()=>gemTest.fail(false));
  await click(piece);
  let after=await read();
  assert.equal(after.writes,1);
  assert.deepEqual(after.gear.weapon,[[],4115]);
  assert.equal(after.loose[green],4);
  assert.equal(after.loose["o.area.4"],5,"newly fitted orange stays orange after reload");
  assert.ok(await page.locator(piece).isDisabled());
  await click(worn);
  after=await read();
  assert.equal(after.writes,2);
  assert.ok(await page.locator(worn).isDisabled());
  assert.deepEqual(after.gear.spare,[["g.dex.4"],4115]);
  for(const slot of slots)assert.deepEqual(after.gear[slot],[[],4115]);
  assert.equal(after.loose[green],6);
  assert.equal(after.loose["o.area.4"],6);
  await choose("spare");
  await click('[data-unset="0"]');
  const single=await read();
  assert.equal(single.loose["g.dex.4"],1);
  assert.deepEqual(single.gear.spare,[[],4115]);
  assert.equal(single.writes,3);
  await page.evaluate(()=>gemTest.flush());
  await open();
  assert.deepEqual(await read(),{...single,writes:0});
  // Seed the old save format directly, including a nonempty orange stack.
  const old=await page.evaluate(()=>gemTest.seedLegacy());
  const converted=structuredClone(old);
  converted.gmGreenAreaV2=true;
  const expected={
    weapon:[green,null,"g.str.2",green],
    head_top:[green],armor:[green],acc1:[green,"y.magnum.area.4"],
    spare:Array(6).fill(green),shield:[green]
  };
  for(const item of converted.inventory)if(expected[item.uid])item.jewels=expected[item.uid];
  for(let q=0;q<5;q++){
    converted.jewels[green]=(converted.jewels[green]??0)+60+3*q;
    for(const color of ["r","b","y"])delete converted.jewels[color+".area."+q];
  }
  const reloadStash=()=>page.evaluate(()=>gemTest.reloadStash());
  await page.evaluate(()=>gemTest.fail(true));
  assert.deepEqual(await reloadStash(),{writes:0,stash:old});
  await page.evaluate(()=>gemTest.fail(false));
  assert.deepEqual(await reloadStash(),{writes:1,stash:converted});
  assert.deepEqual(await reloadStash(),{writes:1,stash:converted});
  await page.evaluate(()=>gemTest.flush());
  await open();
  assert.deepEqual(await reloadStash(),{writes:0,stash:converted});
  await click("#jw-close");
  const migratedBonus=await page.evaluate(()=>gemTest.battle());
  assert.ok(Math.abs(migratedBonus-(2*.04+3*.02))<1e-6,"migrated sockets in combat "+migratedBonus);
  console.log("Old area sockets and stacks converted once, five qualities, spare gear, failed save retry, live area",migratedBonus);
  // Current saves must retain fitted orange gems and every empty socket.
  await open();
  const originalGreen=await page.evaluate(()=>gemTest.seedGreen());
  const normalized=structuredClone(originalGreen);
  normalized.jewels[green]=(normalized.jewels[green]??0)+10;
  for(let q=0;q<4;q++)delete normalized.jewels["g.area."+q];
  normalized.inventory.find(i=>i.uid==="weapon").jewels=[green,null,"g.str.2",green];
  normalized.inventory.find(i=>i.uid==="spare").jewels=[null,green,"o.area.2",green];
  await page.evaluate(()=>gemTest.fail(true));
  assert.deepEqual(await reloadStash(),{writes:0,stash:originalGreen});
  await page.evaluate(()=>gemTest.fail(false));
  assert.deepEqual(await reloadStash(),{writes:1,stash:normalized});
  assert.deepEqual(await reloadStash(),{writes:1,stash:normalized});
  await page.evaluate(()=>gemTest.flush());
  await open();
  assert.deepEqual(await reloadStash(),{writes:0,stash:normalized});
  console.log("Legendary green preview and stack merge, mixed sockets, failed save, retry and reload passed");
  // An ongoing tower run keeps a snapshot of the equipped items, not extra stock.
  await page.evaluate(()=>gemTest.seedTower());
  assert.deepEqual(await reloadStash(),{writes:1,stash:normalized});
  const towerGems=()=>page.evaluate(()=>gemTest.towerGems());
  assert.deepEqual(await towerGems(),[green,null,green,"g.str.2"]);
  await page.evaluate(()=>gemTest.flush());
  await open();
  assert.deepEqual(await reloadStash(),{writes:0,stash:normalized});
  assert.deepEqual(await towerGems(),[green,null,green,"g.str.2"]);
  console.log("Tower snapshot upgraded in place without changing the shared bag");
  await open(false);
  await click('#jw-tabs [data-tab="craft"]');
  for(const color of ["g","r","y","b"]){
    await click('[data-col="'+color+'"]');
    assert.equal(await page.locator('[data-what="area"]').count(),0);
  }
  await click('#jw-tabs [data-tab="set"]');
  assert.equal(await page.locator("[data-jw-remove]").count(),0);
  assert.equal(await page.locator("[data-jw-six]").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Green and orange craftable, retired colors blocked, combat area delta",delta,"one write per return, rollback, spare item and reload passed");
}finally{await browser?.close();server.kill()}
