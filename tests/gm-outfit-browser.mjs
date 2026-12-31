// Whole-outfit GM smith and card actions, using a private browser save.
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
      const id="outfit",hero=()=>st(id), marker=gmMerchantCard.id;
      const weapon=Object.keys(Zt).map(Number).find(k=>Zt[k].compound===LE("weapon")&&!Zt[k].uniquePerCharacter);
      const unique=Object.keys(Zt).map(Number).find(k=>Zt[k].uniquePerCharacter&&ua.some(p=>cardFits(Zt[k],LE(p.gear))));
      const make=(uid,itemId,stat)=>({...Lh(itemId,6),uid,quality:5,ilvl:60,tier:4,refine:10,
        cards:Array(6).fill(null),jewels:["g.dex.4"],affixes:[{stat:"str",value:3},stat]});
      let writes=0,fail=false;
      window.outfitTest={
        init(){
          Gt.hide();
          if(!hero()){
            for(const [slot,name] of [id,"other"].entries()){
              io({...OI("swordsman"),id:name,name,job:"swordsman",slot,level:60,jobLevel:40,
                record:II(),look:{gender:"m",hair:1,hairColor:0,cloth:0},createdAt:Date.now()});
            }
            const alt=st("other");
            alt.inventory.push(make("other-weapon",1105,{stat:"basic",value:.1}));
            alt.equipped={weapon:"other-weapon"};io(alt);
            const c=hero();
            c.equipped={};
            const ids=[2207,2201,2262,2303,1105,1117,2502,2402,2603,2604];
            ua.forEach(({id:slot},i)=>{
              const item=make(slot,ids[i],i%2?{stat:"basic",value:.18}:{stat:"skill",skill:"bash",value:.1});
              if(slot==="weapon")item.cards[1]=weapon;
              if(slot==="head_top")item.affixes.pop();
              if(slot==="armor")item.affixes[1]=smithClassRoll(item.itemId,c.job,4).drawn;
              c.inventory.push(item);c.equipped[slot]=slot;
            });
            c.inventory.push(make("spare",1105,{stat:"basic",value:.15}));
            c.cards={[marker]:60,[weapon]:6,[unique]:4};
            io(c);
          }
          const setter=bag.setItem;
          bag.setItem=function(key,value){
            if(key===Ir){
              if(fail)throw new DOMException("full","QuotaExceededError");
              writes++;
            }
            return setter.call(this,key,value);
          };
          return {marker,weapon,unique};
        },
        smith(){WU(id,()=>{})},
        panel(){LG(id,{onBack(){}})},
        stock(n){const stash=Pt();stash.cards[marker]=n;Yo(stash)},
        changeAffix(value){const stash=Pt();stash.inventory.find(i=>i.uid==="weapon").affixes[1].value=value;Yo(stash)},
        read(){
          const c=hero(),raw=Lw(xa(Ir));
          return {writes,gs:hl(c),equipped:c.equipped,kafra:raw.kafra,stock:raw.cards,
            gear:Object.fromEntries(raw.inventory.map(item=>[item.uid,item]))};
        },
        fail(value){fail=value},
        flush(){return bag.flush()}
      };
    }
  `}));
  page.setDefaultTimeout(12000);
  const click=selector=>page.locator(selector).click();
  const read=()=>page.evaluate(()=>outfitTest.read());
  const fail=value=>page.evaluate(value=>outfitTest.fail(value),value);
  const stock=n=>page.evaluate(n=>outfitTest.stock(n),n);
  const flush=()=>page.evaluate(()=>outfitTest.flush());
  const open=async(gm=true)=>{
    await page.goto(url+(gm?"?trainer=1":""),{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    return page.evaluate(()=>outfitTest.init());
  };
  const smith=async()=>{
    await page.evaluate(()=>outfitTest.smith());
    assert.ok(await roll.isHidden());
    await click('#smith-modes [data-mode="reroll"]');
    await page.locator('#smith-modes [data-mode="reroll"][aria-pressed="true"]').waitFor();
  };
  const equip=async()=>{
    await page.evaluate(()=>outfitTest.panel());
    await click('#charpanel [data-tab="equip"]');
  };
  const fit=page.locator("#cp-fit-all"),pick=page.locator("#cp-card-choice");
  const roll=page.locator("#smith-roll-all");
  const fits=async selectors=>page.evaluate(selectors=>selectors.every(s=>{
    const el=document.querySelector(s), box=el.getBoundingClientRect();
    return box.width>0&&box.left>=-1&&box.right<=innerWidth+1&&box.top>=-1&&box.bottom<=innerHeight+1;
  }),selectors);
  const {marker,weapon,unique}=await open();
  const initial=await read();
  assert.ok(initial.gear["other-weapon"]&&initial.gear.spare&&unique);
  assert.equal(Object.keys(initial.equipped).length,10);
  await smith();
  assert.match(await roll.innerText(),/一鍵洗鍊全身 ×8/);
  // No row needs to be selected. Updating the shared stash while the smith
  // is open must invalidate the displayed outfit rather than replace the edit.
  await page.evaluate(()=>outfitTest.changeAffix(.13));
  const edited=await read();
  await roll.click();
  assert.deepEqual(await read(),edited);
  assert.match(await page.locator("#smith-detail").innerText(),/裝備資料已變更/);
  await fail(true);await roll.click();
  assert.deepEqual(await read(),edited);
  assert.match(await page.locator("#smith-detail").innerText(),/無法儲存/);
  await fail(false);
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:850});
    assert.ok(await fits(["#smith-close","#smith-go","#smith-roll-all"]),"smith buttons "+width);
  }
  await roll.evaluate(b=>{b.click();b.click()});
  const rolled=await read();
  assert.equal(rolled.writes,edited.writes+1);
  assert.equal(rolled.kafra,edited.kafra);
  assert.deepEqual(rolled.stock,edited.stock);
  assert.ok(rolled.gs>edited.gs);
  assert.deepEqual(rolled.equipped,edited.equipped);
  for(const [uid,item] of Object.entries(edited.gear)){
    if(Object.values(edited.equipped).includes(uid)&&uid!=="head_top"&&uid!=="armor"){
      item.affixes[1]={stat:"skill",skill:"gm_class_all",value:.2};
    }
    assert.deepEqual(rolled.gear[uid],item,uid);
  }
  assert.ok(await roll.isDisabled());
  assert.match(await page.locator("#smith-detail").innerText(),/洗鍊完成 · 8 件 · 跳過 2 件/);
  await click('#smith-modes [data-mode="refine"]');
  assert.ok(await roll.isHidden());
  await click("#smith-close");
  await flush();await open();
  assert.deepEqual(await read(),{...rolled,writes:0});
  await equip();
  assert.equal(await pick.inputValue(),String(marker));
  assert.match(await fit.innerText(),/×59$/);
  for(const width of [320,390,768,1366]){
    await page.setViewportSize({width,height:850});
    assert.ok(await fits(["#cp-card-choice","#cp-fit-all","#cp-strip-all"]),"card buttons "+width);
  }
  await stock(57);
  const stale=await read();
  const closeError=()=>click("#npc-dialog:not(.hidden) #npc-options button");
  await fit.click();await closeError();
  assert.deepEqual(await read(),stale);
  assert.match(await fit.innerText(),/×57$/);
  await fail(true);await fit.click();await closeError();
  assert.deepEqual(await read(),stale);
  await fail(false);
  await pick.selectOption(String(weapon));
  await fit.evaluate(b=>{b.click();b.click()});
  const partial=await read();
  assert.equal(partial.writes,stale.writes+1);
  assert.deepEqual(partial.gear.weapon.cards,Array(6).fill(weapon));
  assert.deepEqual(partial.gear.shield.cards,[weapon,null,null,null,null,null]);
  assert.equal(partial.stock[weapon],undefined);
  assert.ok(await fit.isDisabled());
  await pick.selectOption(String(unique));
  assert.match(await fit.innerText(),/×1$/);
  await fit.click();
  const limited=await read();
  assert.equal(limited.stock[unique],3);
  assert.ok(await fit.isDisabled());
  await pick.selectOption(String(marker));
  assert.match(await fit.innerText(),/×52$/);
  await fit.click();
  const full=await read();
  assert.equal(full.writes,limited.writes+1);
  assert.equal(full.stock[marker],5);
  assert.ok(await fit.isDisabled());
  assert.equal(Number(await page.locator("#cp-gs b").innerText()),full.gs);
  for(const [uid,item] of Object.entries(limited.gear)){
    if(Object.values(limited.equipped).includes(uid))item.cards=item.cards.map(c=>c??marker);
    assert.deepEqual(full.gear[uid],item,uid);
  }
  await flush();await open();await equip();
  assert.deepEqual(await read(),{...full,writes:0});
  await click("#cp-strip-all");await click("#npc-options .primary");
  const empty=await read();
  assert.deepEqual(empty.stock,{[marker]:57,[unique]:4,[weapon]:7});
  assert.match(await fit.innerText(),/×57$/);
  await fit.click();
  const fewer=await read();
  assert.equal(fewer.stock[marker],undefined);
  assert.equal(Object.values(fewer.equipped).flatMap(uid=>fewer.gear[uid].cards).filter(c=>c===marker).length,57);
  await click("#cp-strip-all");await click("#npc-options .primary");
  await stock(60);await flush();await open();await equip();
  const all=await read();
  assert.match(await fit.innerText(),/×60$/);
  await fit.click();
  const maxed=await read();
  assert.equal(maxed.writes,all.writes+1);
  for(const uid of Object.values(maxed.equipped))assert.deepEqual(maxed.gear[uid].cards,Array(6).fill(marker));
  assert.equal(maxed.stock[marker],undefined);
  assert.deepEqual(maxed.gear.spare,initial.gear.spare);
  assert.deepEqual(maxed.gear["other-weapon"],initial.gear["other-weapon"]);
  await flush();await open(false);await smith();
  assert.ok(await roll.isHidden());
  await click("#smith-close");await equip();
  assert.ok(await pick.isHidden()&&await fit.isHidden());
  assert.ok(await page.locator("#cp-strip-all").isVisible());
  assert.deepEqual(errors,[]);
  console.log("GM outfit: 8 rolls, 2 skips, 1 write, 60 cards, offhand, unique, partial stock, stale data, rollback, reload, ordinary mode passed");
}finally{await browser?.close();server.kill()}
