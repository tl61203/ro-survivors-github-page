// The leader removes a member who is online: both pages, with the rest of the party simulated.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {WebSocket} from "ws";
import {createPartyServer} from "../server/party-server.mjs";
import {PARTY_VERSION,RAID_TRIP} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

const root=new URL("../",import.meta.url),results=new URL("../test-results/party-remove/",import.meta.url),front=new URL("../ro-survivors-frontend-2026-12-02/",import.meta.url);
await mkdir(results,{recursive:true});
const battle=createPartyServer(),battleURL=await battle.listen(),townBus=await townRealtimeFixture();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const main=await readFile(new URL("build/main-B5fPZH1M.js",front),"utf8");
const town=JSON.parse(await readFile(new URL("standalone-town-config.json",front),"utf8"));town.room+="-remove-"+crypto.randomUUID().slice(0,8);delete town.chatRelay;
const hook=`
Be.fpsCap=true;Be.fpsLimit=15;
window.__make=(name,job)=>{const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};io(c);window.dispatchEvent(new Event('ro-local-save-imported'));};`;
const errors=[],bots=[];let browser;
async function person(name,job,mobile=false){
  const context=await browser.newContext({locale:"zh-TW",viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
  await context.grantPermissions(["local-network-access"]);
  const page=await context.newPage();page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  await page.route("**/rest/v1/rpc/ro_online_count",r=>r.fulfill({json:2}));
  await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:townBus.vendorSource}));
  await page.route(url,async route=>{const response=await route.fetch(),headers={...response.headers()};headers["content-security-policy"]=headers["content-security-policy"].replace("connect-src 'self'",`connect-src 'self' ${townBus.address}`);await route.fulfill({response,headers});});
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__make&&!document.querySelector("#sp-play").disabled,null,{timeout:60000});
  await page.locator("#sp-play").click();await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(([name,job])=>window.__make(name,job),[name,job]);await page.locator("#btn-town").click();
  await page.locator("#loading").waitFor({state:"hidden",timeout:60000});await page.locator("#town-party").waitFor();
  return page;
}
async function post(path,name){
  const look={job:"acolyte",gender:"f",hair:2,hairColor:0,cloth:0,equip:{weapon:1501}};
  const response=await fetch(battleURL+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,profile:{name,look}})});
  const value=await response.json();assert.equal(response.status,201,JSON.stringify(value));return value;
}
async function bot(code,name){
  const {mid,token}=await post(`/rooms/${code}/join`,name),ws=new WebSocket(battleURL.replace(/^http/,"ws")+"/socket",{origin:"http://127.0.0.1"});
  bots.push(ws);await new Promise(resolve=>ws.once("open",resolve));ws.send(JSON.stringify({t:"hello",v:PARTY_VERSION,code,mid,token}));
  await new Promise(resolve=>ws.once("message",resolve));return ws;
}
const open=async page=>{if(!await page.locator(".standalone-party").isVisible())await page.locator("#town-party").click();await page.locator(".standalone-party").waitFor();};
const shot=(page,name)=>page.screenshot({path:fileURLToPath(new URL(name+".png",results)),animations:"disabled"});
const join=async(page,code)=>{
  await open(page);if(!await page.locator("#party-room-code").isVisible())await page.locator(".party-more summary").click();
  await page.locator("#party-room-code").fill(code);await page.locator('[data-party-action="join"]').click();
};
const fits=page=>page.evaluate(()=>[...document.querySelectorAll(".party-remove")].every(node=>{const r=node.getBoundingClientRect(),p=node.closest("li").getBoundingClientRect();return r.width>0&&r.left>=p.left-1&&r.right<=p.right+1&&node.scrollWidth<=node.clientWidth+1;}));
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
  const [a,b]=await Promise.all([person("踢人隊長","swordsman"),person("被踢隊員","mage",true)]);
  await open(a);await a.locator('[data-party-action="create"]').click();await a.locator('[data-party-action="confirm"]').click();
  await a.locator(".party-members").waitFor();
  const code=await a.locator("#party-current-code").inputValue();
  await join(b,code);await b.locator(".party-members li").nth(1).waitFor();
  const friend=await bot(code,"模擬隊員");
  await a.locator(".party-members li").nth(2).waitFor();
  const remove=a.locator("[data-party-remove]"),target=a.locator(".party-members li",{hasText:"被踢隊員"});
  // Everyone but the leader, next to their readiness, and only for the leader.
  assert.equal(await remove.count(),2);assert.match(await target.innerText(),/未準備/);
  assert.equal(await b.locator("[data-party-remove]").count(),0);
  assert.ok(await fits(a));await shot(a,"leader-desktop");
  await a.setViewportSize({width:390,height:844});assert.ok(await fits(a));await shot(a,"leader-phone");
  await a.setViewportSize({width:844,height:390});assert.ok(await fits(a));await shot(a,"leader-phone-landscape");
  await a.setViewportSize({width:1280,height:900});
  const button=target.locator("[data-party-remove]");
  await button.click();assert.equal(await button.textContent(),"確定移出？");assert.ok(await fits(a));await shot(a,"armed");
  // The menu is closed on the other page: it opens to say why.
  await b.locator('[data-party-action="close"]').click();
  await button.click();
  await b.getByText("你已被隊長移出這支隊伍，無法再次加入。").waitFor();await shot(b,"removed-phone");
  await a.waitForFunction(()=>document.querySelectorAll(".party-members li").length===2);
  assert.equal(await b.locator(".party-members").count(),0);
  await join(b,code);await b.getByText("你已被隊長移出這支隊伍，無法再次加入。").waitFor();
  assert.equal(await b.locator(".party-members").count(),0);
  friend.close();
  // Too many for an ordinary expedition: the older roster, on a narrow phone.
  for(const name of ["團員一","團員二","團員三"])await bot(code,name);
  await a.locator(".party-members li").nth(4).waitFor();
  await a.setViewportSize({width:360,height:740});assert.ok(await fits(a));await shot(a,"crowded-phone");
  // Five raid portraits leave the least room. The removed player can lead their own party.
  await b.route("**/rooms",route=>route.continue({postData:JSON.stringify({...route.request().postDataJSON(),trip:RAID_TRIP})}));
  await b.setViewportSize({width:360,height:740});await b.locator('[data-party-action="list"]').click();
  await b.locator('[data-party-action="create"]').click();await b.locator('[data-party-action="confirm"]').click();
  await b.locator(".pd-raid .party-members").waitFor();
  const raid=await b.locator("#party-current-code").inputValue();
  for(const name of ["團員四","團員五","團員六","團員七"])await bot(raid,name);
  await b.locator(".pd-raid [data-party-remove]").nth(3).waitFor();
  assert.ok(await fits(b));await shot(b,"raid-phone");
  await b.evaluate(()=>document.querySelectorAll(".party-remove").forEach((node,i)=>{node.textContent=["Remover do grupo","¿Expulsar?","Confirmar remoção?","本当に外す？"][i];}));
  assert.ok(await fits(b),"translated labels fit");await shot(b,"raid-phone-translated");
  assert.deepEqual(errors,[]);console.log("Party removal: OK");
}catch(error){
  console.error(error);process.exitCode=1;
  for(const [i,page] of (browser?.contexts()??[]).flatMap(c=>c.pages()).entries())await page.screenshot({path:fileURLToPath(new URL(`failure-${i}.png`,results))}).catch(()=>{});
}finally{
  for(const ws of bots)ws.terminate();
  await browser?.close();server.kill();await battle.close();await townBus.close();
}
process.exit();
