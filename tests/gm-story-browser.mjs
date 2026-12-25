// Walk the real story maps. Do not steer the character or advance dialogue here.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const root = new URL("../",import.meta.url);
const game = new URL("ro-survivors-frontend-2026-12-02/",root);
const entry = (await readFile(new URL("index.html",game),"utf8")).match(/build\/main-[\w-]+\.js/)[0];
const source = await readFile(new URL(entry,game),"utf8");
const server = spawn(process.platform==="win32"?"python":"python3",["serve_local.py","--no-browser","--port","0"],{cwd:root});
let browser;
try {
  const url = await new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>reject(Error("Server startup timeout")),15000);
    server.stdout.on("data",chunk=>{
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if(match){clearTimeout(timer);resolve(match[0])}
    });
    server.once("error",reject);
  });
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH,args:["--enable-unsafe-swiftshader"]});
  const errors = [];
  const stages = {sunken_story:"drake",glast_heim:"duel",biolab_story:"finalBattle",prt_castle:"highorc"};
  for(const [stage,last] of Object.entries(stages)){
    if(process.argv.length>2&&!process.argv.slice(2).includes(stage))continue;
    const page = await browser.newPage({serviceWorkers:"block",locale:"zh-TW"});
    page.on("pageerror",error=>errors.push(error.message));
    page.on("console",m=>{if(m.text().startsWith("Story "))console.log(m.text())});
    await page.route("**/"+entry,route=>route.fulfill({contentType:"text/javascript",body:source+`
      window.storyTest = async (stage,last)=>{
        Gt.hide();Es.ticker.stop();
        const id="story-test",job=stage==="prt_castle"||stage==="sunken_story"?"swordsman":"knight";
        const hero={...OI(job),id,name:"Story",job,slot:0,look:{gender:"m",hair:1,hairColor:0,cloth:0},
          record:II(),createdAt:Date.now(),level:65,jobLevel:50,mvpsDefeated:["baphomet","timeholder"]};
        if(job==="knight")hero.promotion=job;
        if(stage===BIOLAB_STORY_ID)Object.assign(hero,{glastRescued:true,advancedJob:"lord_knight"});
        hero.inventory.push({...Lh(1105),uid:"main",refine:99});
        hero.equipped={weapon:"main"};
        io(hero);
        await Zi(st(id),undefined,{...An},stage);
        const g=W, story=g?.story??g?.glastStory;
        if(!story)throw Error("Story did not launch: "+stage);
        await g.world3d.whenReady();
        Es.ticker.stop();
        const player=g.player;
        if (!trainerStoryHunt(g) || !trainerBackgroundRunning(g)) throw Error("Not enabled for "+stage);
        for (const excluded of [{coop:{}},{standaloneParty:{}},{serverDrops:true},{guildWar:{}},
            {modScene:{}},{pvp:true},{replayMoves:[]},{raid:{remote:true}},{raid:{replica:true}}]) {
          if (trainerStoryHunt({...g,...excluded})) throw Error("Unexpected auto story "+JSON.stringify(excluded));
        }
        let spoken=0,previous,phaseAt=0,manual=false,active=false;
        let reached=false, choiceTicks=0;
        const advance=story.advance;
        story.advance=function(){
          if(this.typing||!this.sayDone)throw Error("Advanced without a complete line");
          spoken++;
          return advance.call(this);
        };
        const xy=p=>p&&[Math.round(p.x/ta),Math.round(p.y/ta)];
        const status=()=>JSON.stringify({stage,phase:story.phase,state:g.state,t:Math.floor(g.time),player:xy(player),
          target:xy(story.target),boss:g.gmHunt?.target?.def.id,guide:g.gmHunt?.route?.index,
          path:xy(g.gmHunt?.route?.points?.[g.gmHunt?.route?.index]),lines:spoken,
          cam:!!g.camFocus,active:g.gmHunt?.active,server:g.serverDrops,cast:story.defeated,
          princess:xy(story.princess),locks:story.locks?.map(l=>l.on),gate:g.gate});
        // Allow the full encounter timer for combat. Marker legs and choices
        // are checked separately so low DPS cannot be mistaken for a stuck path.
        const duration=Math.max(500,g.script.runLength+120);
        for(let i=0;i<60*duration;i++){
          if (g.state==="over") {
            if (stage===BIOLAB_STORY_ID && story.phase==="done") break;
            throw Error("Ended early "+status());
          }
          if(previous!==story.phase){
            previous=story.phase;phaseAt=i;
            console.log("Story "+status());
          }
          if(story.phase===last && (last==="highorc"||g.state==="playing"))reached=true;
          if(reached && g.state==="cutscene" && !document.getElementById("picker").classList.contains("hidden")){
            if(++choiceTicks===180)break;
          }
          if(story.target && i-phaseAt>60*180)throw Error("No travel progress "+status());
          if(g.state==="playing" && story.target && !manual && g.gmHunt?.route){
            g.keys.add("a");g.tick(1/60);g.keys.clear();
            if(g.gmHunt.active||g.gmHunt.route)throw Error("Manual override failed");
            manual=true;
          }
          if(g.state==="playing" && story.target && g.gmHunt?.active)active=true;
          g.tick(1/60);
          if(i%4===0 && story.target)story.render();
          if(i%60===0)await new Promise(resolve=>setTimeout(resolve,0));
          else if(g.state==="cutscene")await Promise.resolve();
        }
        if(!reached || (stage===BIOLAB_STORY_ID ? story.phase!=="done" : choiceTicks!==180))throw Error("Route did not finish "+status());
        return {stage,spoken,manual,active,phase:story.phase,choice:choiceTicks&&document.getElementById("pk-title").textContent};
      };
    `}));
    await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded"});
    await page.locator("#sp-play:enabled").waitFor({state:"attached",timeout:90000});
    const result=await page.evaluate(([stage,last])=>window.storyTest(stage,last),[stage,last]);
    assert.ok(result.spoken>0,stage+" skipped dialogue");
    if(stage!=="biolab_story")assert.match(result.choice,/獎勵|轉職|進階二轉/);
    if(stage!=="prt_castle")assert.ok(result.manual && result.active,stage+" did not resume guidance");
    console.log("Passed",result);
    await page.close();
  }
  assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill()}
