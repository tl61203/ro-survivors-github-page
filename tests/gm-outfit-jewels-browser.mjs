// Exercise both whole-outfit jewel pickers against a disposable local save.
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
      const id="gem-batch",hero=()=>st(id),write=bag.setItem;
      const make=(uid,itemId)=>({...Lh(itemId,6),uid,quality:5,ilvl:60,tier:4,refine:10,
        cards:Array(6).fill(gmMerchantCard.id),affixes:[{stat:"str",value:3},smithClassRoll(itemId,"swordsman",4).drawn]});
      let writes=0,fail=false;
      window.socketTest={
        open(){
          Gt.hide();
          if(!hero()){
            for(const [slot,name] of [id,"other"].entries()){
              io({...OI("swordsman"),id:name,name,job:"swordsman",slot,level:65,jobLevel:45,
                record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
            }
            const alt=st("other");
            alt.inventory.push(make("other-weapon",1105));
            alt.equipped={weapon:"other-weapon"};io(alt);
            const c=hero(), codes=[2207,2201,2262,2303,1105,1117,2502,2402,2603,2604];
            c.equipped={};
            ua.forEach(({id:slot},i)=>{
              const piece=make(slot,codes[i]);
              if(slot==="armor")piece.jewels=[null,"b.hp.4"];
              c.inventory.push(piece);c.equipped[slot]=slot;
            });
            c.inventory.push({...make("spare",1105),jewels:["g.str.4"]});
            io(c);
            this.stock({"g.area.4":64,"g.area.2":3,"r.firebolt.4":5,"r.bash.4":10,"r.bash.2":2});
          }
          bag.setItem=function(key,value){
            if(key===Ir){
              if(fail)throw new DOMException("full","QuotaExceededError");
              writes++;
            }
            return write.call(this,key,value);
          };
        },
        stock(jewels){
          const stash=Lw(Ir);
          write.call(bag,Ir,JSON.stringify({...stash,jewels}));
        },
        change(){
          const raw=Lw(Ir);
          raw.inventory.find(i=>i.uid==="weapon").jewels=["g.str.4"];
          write.call(bag,Ir,JSON.stringify(raw));
        },
        panel(){LG(id,{onBack(){}})},
        vendor(){QU(id,()=>{})},
        fail(value){fail=value},
        read(){
          const c=hero(),raw=Lw(Ir);
          return {writes,gs:hl(c),equipped:c.equipped,kafra:raw.kafra,loose:raw.jewels,
            gear:Object.fromEntries(raw.inventory.map(i=>[i.uid,i]))};
        },
        sell(){
          return Rw(hero(),{trainerExpedition:true,stage:"prontera",time:1,kills:0,level:1,skipped:true,
            win:false,cards:[],eggs:[],loot:[],mvps:[],baseExp:0,jobExp:0,jewels:[]}).sale;
        },
        flush(){return bag.flush()}
      };
    }
  `}));
  page.setDefaultTimeout(12000);
  const read=()=>page.evaluate(()=>socketTest.read());
  const click=sel=>page.locator(sel).click();
  const stock=gems=>page.evaluate(gems=>socketTest.stock(gems),gems);
  const open=async(gm=true)=>{
    await page.evaluate(()=>window.socketTest?.flush());
    await page.goto(url+(gm?"?trainer=1":""),{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    await page.evaluate(()=>socketTest.open());
  };
  const show=async()=>{
    await page.evaluate(()=>socketTest.panel());
    await click('#charpanel [data-tab="equip"]');
  };
  const vendor=async()=>{
    await page.evaluate(()=>socketTest.vendor());
    await click('#jw-tabs [data-tab="set"]');
  };
  const gems='#cp-socket-kinds [data-kind="gems"]';
  const select=page.locator("#cp-gem-choice"),fit=page.locator("#cp-fit-gems");
  const picker=page.locator(".jw-fit-outfit select"),apply=page.locator(".jw-fit-outfit button");
  const all=state=>Object.values(state.equipped).flatMap(uid=>state.gear[uid].jewels??[]).filter(Boolean);
  const area="g.area.4";
  await open();await show();
  assert.ok(await page.locator("#cp-card-choice").isVisible());
  await click(gems);
  assert.ok(await page.locator("#cp-strip-all").isHidden());
  assert.ok(await fit.isDisabled());
  const options=await select.locator("option").evaluateAll(nodes=>nodes.map(n=>[n.value,n.textContent]));
  assert.deepEqual(options.map(o=>o[0]).sort(),["",area,"r.bash.2","r.bash.4"].sort());
  assert.notEqual(...options.filter(([key])=>key.startsWith("r.bash.")).map(([,text])=>text.split(" ×")[0]));
  await select.selectOption(area);
  assert.match(await fit.innerText(),/×59$/);
  await click('#cp-socket-kinds [data-kind="cards"]');
  assert.ok(await fit.isHidden());
  await click(gems);
  assert.equal(await select.inputValue(),area);
  const fits=async sel=>page.locator(sel).evaluateAll(nodes=>nodes.length>0&&nodes.every(el=>{
    const box=el.getBoundingClientRect();
    return box.width>0&&box.left>=-1&&box.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
  }));
  for(const width of [320,390,701,1280,3840]){
    await page.setViewportSize({width,height:900});
    assert.ok(await fits("#cp-socket-kinds, #cp-fit-gems, #cp-remove-gems, #cp-outfit-gems label"),"panel at "+width);
  }
  await page.setViewportSize({width:1280,height:900});
  const initial=await read();
  assert.equal(initial.loose[area],67);
  await stock({...initial.loose,[area]:68});
  const updated=await read();
  await fit.click();await click("#npc-options .primary");
  assert.deepEqual(await read(),updated,"even a larger stale stack must require a refresh");
  await page.evaluate(()=>socketTest.fail(true));
  await fit.click();await click("#npc-options .primary");
  assert.deepEqual(await read(),updated,"no debit after failed write");
  await page.evaluate(()=>socketTest.fail(false));
  await fit.evaluate(b=>{b.click();b.click()});
  const filled=await read();
  assert.deepEqual(filled.loose,{...updated.loose,[area]:9});
  assert.equal(filled.writes,updated.writes+1);
  assert.ok(filled.gs>updated.gs);
  assert.equal(filled.kafra,updated.kafra);
  assert.equal(all(filled).length,60);
  for(const [uid,piece] of Object.entries(updated.gear)){
    if(Object.values(filled.equipped).includes(uid)){
      piece.jewels=Array.from({length:6},(_,i)=>piece.jewels?.[i]??area);
    }
    assert.deepEqual(filled.gear[uid],piece,uid);
  }
  assert.ok(await fit.isDisabled());
  assert.equal(await page.locator("#cp-gs b").innerText(),String(filled.gs));
  await open();await show();await click(gems);
  assert.deepEqual(await read(),{...filled,writes:0});
  assert.equal((await page.evaluate(()=>socketTest.sell())).jewels,26);
  const sold=await read();
  assert.deepEqual(sold.loose,{});
  assert.deepEqual(sold.gear,filled.gear);
  await open();await show();await click(gems);
  await click("#cp-remove-gems");await click("#npc-options .primary");
  const empty=await read();
  assert.deepEqual(empty.loose,{[area]:59,"b.hp.4":1});
  assert.equal(all(empty).length,0);
  await stock({"r.bash.4":15,"o.area.4":18,"b.hp.4":20,"y.magnum.area.4":12});
  await open();await vendor();
  // Looking at a spare weapon must not restrict the picker to weapons.
  await click('#jw-pieces [data-uid="spare"]');
  await picker.selectOption("o.area.4");
  for(const width of [320,390,760,1280]){
    await page.setViewportSize({width,height:900});
    assert.ok(await fits(".jw-fit-outfit, .jw-fit-outfit label, .jw-fit-outfit button"),"jeweler at "+width);
  }
  for(const [key,slots] of [["o.area.4",["head_top","head_mid","head_low"]],
      ["r.bash.4",["weapon","shield"]],["b.hp.4",["armor","garment","shoes"]],["y.magnum.area.4",["acc1","acc2"]]]){
    await picker.selectOption(key);
    assert.ok((await apply.innerText()).endsWith("×"+slots.length*6));
    const before=await read();
    await apply.click();
    const after=await read();
    assert.equal(after.writes,before.writes+1);
    for(const uid of slots){
      assert.deepEqual(after.gear[uid].jewels,Array(6).fill(key));
    }
    assert.deepEqual(after.gear.spare,initial.gear.spare);
    assert.deepEqual(after.gear["other-weapon"],initial.gear["other-weapon"]);
  }
  assert.deepEqual((await read()).loose,{"r.bash.4":3,"b.hp.4":2});
  assert.ok(await apply.isDisabled());
  await click('[data-jw-remove="worn"]');
  await stock({[area]:60});await click('#jw-pieces [data-uid="armor"]');
  await picker.selectOption(area);
  assert.match(await apply.innerText(),/×60$/);
  await apply.click();
  const full=await read();
  assert.deepEqual(all(full),Array(60).fill(area));
  assert.deepEqual(full.loose,{});
  await click('[data-jw-remove="worn"]');
  await stock({[area]:7});
  await open();await show();await click(gems);
  assert.match(await fit.innerText(),/×7$/);
  await fit.click();
  const fewer=await read();
  assert.deepEqual(all(fewer),Array(7).fill(area));
  assert.deepEqual(fewer.loose,{});
  await stock({[area]:2});await open();await vendor();
  await page.evaluate(()=>socketTest.change());
  const stale=await read();
  await apply.click();
  assert.deepEqual(await read(),stale,"do not write over a changed socket");
  assert.ok(await page.locator(".jw-fit-outfit .fail").isVisible());
  await open(false);await show();
  assert.ok(await page.locator("#cp-socket-kinds").isHidden());
  assert.ok(await fit.isHidden());
  await open(false);await vendor();
  assert.equal(await apply.count(),0);
  assert.deepEqual(errors,[]);
  console.log("Worn jewels: both panels, 60 slots, 5 colors, 7 partial, GS, offhand, stale data, rollback, sale, reload and ordinary mode passed");
}finally{await browser?.close();server.kill()}
