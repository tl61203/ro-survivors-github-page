// Select and persist the new profile emblem through the normal roster UI.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root=new URL("../",import.meta.url);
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
  const pick=page.locator("#pb-portrait");
  const portrait=pick.locator("canvas");
  const grid=page.locator("#pb-grid");
  const emblem=grid.locator('[data-id="gm-blossom"]');
  const active=grid.locator(".pb-tile.active");
  const enter=async()=>{
    await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded",timeout:60000});
    await page.locator("#sp-play:enabled").click({timeout:90000});
    await pick.waitFor({timeout:15000});
    assert.equal(await page.locator("#pb-name.gm-roster-name").innerText(),"GM");
    assert.match(await page.locator("#pb-kind").innerText(),/角色\s*\d+\/20/);
  };
  // SVG edge antialiasing can vary when a new document recreates the canvas.
  const pixels=locator=>locator.evaluate(canvas=>{
    const rgba=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
    let filled=0,white=0,teal=0;
    for(let i=0;i<rgba.length;i+=4){
      if(rgba[i+3]<=128)continue;
      filled++;
      if(Math.min(rgba[i],rgba[i+1],rgba[i+2])>245)white++;
      if(rgba[i+1]>120&&rgba[i+1]-rgba[i]>60)teal++;
    }
    return {id:canvas.dataset.portrait,size:canvas.width,filled,white,teal};
  });
  const ready=async locator=>page.waitForFunction(selector=>{
    const image=document.querySelector(selector);
    return image?.width===384 && image.getContext("2d").getImageData(192,192,1,1).data[3]===255;
  },locator);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await enter();
  const badge=page.locator("#pb-name");
  const colors=await badge.evaluate(el=>{
    const glow=el.getAnimations().find(a=>a.animationName==="gm-roster-glow");
    glow.pause();
    const color=time=>{glow.currentTime=time;return getComputedStyle(el).color};
    return [color(0),color(4000),getComputedStyle(el).fontWeight];
  });
  assert.deepEqual(colors,["rgb(255, 227, 97)","rgb(121, 255, 239)","900"]);
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.deepEqual(await badge.evaluate(el=>[getComputedStyle(el).animationName,getComputedStyle(el).color]),
    ["none","rgb(255, 227, 97)"]);
  // A regular account keeps its own name and never inherits the local badge.
  assert.ok(await page.evaluate(async()=>{
    const {renderRosterName}=await import("./cloud-save.js");
    const el=document.createElement("b");
    renderRosterName(el,null,"訪客");
    if(el.textContent!=="GM"||!el.classList.contains("gm-roster-name"))return false;
    renderRosterName(el,"TestPlayer","訪客");
    if(el.textContent!=="TestPlayer"||el.classList.contains("gm-roster-name"))return false;
    document.body.classList.add("cloud-player");
    try {
      renderRosterName(el,null,"訪客");
      return el.textContent==="訪客"&&!el.classList.contains("gm-roster-name");
    } finally {document.body.classList.remove("cloud-player")}
  }));
  await pick.click();
  assert.equal(await active.getAttribute("data-id"),"poring");
  assert.equal(await grid.locator(".pb-tile").count(),4);
  await ready('#pb-grid [data-id="gm-blossom"] canvas');
  for(const [width,height] of [[1280,820],[390,820],[320,600],[640,360]]){
    await page.setViewportSize({width,height});
    assert.ok(await grid.evaluate(g=>{
      const {left,right}=g.getBoundingClientRect();
      return left>=0&&right<=innerWidth+1&&g.scrollWidth<=g.clientWidth+1&&[...g.children].every(b=>{
        const r=b.getBoundingClientRect();
        return r.width>=42&&Math.abs(r.width-r.height)<2&&r.left>=left-1&&r.right<=right+1;
      });
    }),"Portrait overflow "+width);
  }
  await page.setViewportSize({width:1280,height:820});
  const image=await pixels(emblem.locator("canvas"));
  assert.equal(image.id,"gm-blossom");
  assert.ok(image.filled>95000&&image.white>10000&&image.teal>1000,JSON.stringify(image));
  const verifySelection=async()=>{
    await ready("#pb-portrait canvas");
    const shown=await pixels(portrait);
    assert.equal(shown.id,image.id);
    for(const channel of ["filled","white","teal"]){
      assert.ok(Math.abs(shown[channel]-image[channel])<=image[channel]*0.02,
        JSON.stringify({channel,image,shown}));
    }
  };
  await emblem.click();
  await verifySelection();
  await enter();
  await verifySelection();
  await pick.click();
  assert.equal(await active.getAttribute("data-id"),"gm-blossom");
  assert.equal(await active.getAttribute("aria-pressed"),"true");
  await grid.locator('[data-id="drops"]').click();
  await page.waitForFunction(()=>document.querySelector("#pb-portrait canvas").width===128);
  const original=await pixels(portrait);
  assert.equal(original.id,"drops");
  assert.ok(original.filled>1000);
  await enter();
  await pick.click();
  assert.equal(await active.getAttribute("data-id"),"drops");
  assert.deepEqual(errors,[]);
  console.log("GM name, motion preferences, account isolation, profile emblem, four responsive layouts, selection, reload and original portrait passed");
}finally{await browser?.close();server.kill()}
