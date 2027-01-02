// Exercise the real character composer and flight sprites in a disposable local battle.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const root = new URL("../", import.meta.url);
const server = spawn(process.platform === "win32" ? "python" : "python3",
  ["serve_local.py", "--no-browser", "--port", "0"], {cwd:root});
let browser;
try {
  const url = await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(Error("Server timeout")),15000);
    server.stdout.on("data",chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once("error",reject);
  });
  const html = await readFile(new URL("ro-survivors-frontend-2026-12-02/index.html",root),"utf8");
  const entry = html.match(/build\/main-[\w-]+\.js/)[0];
  const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/"+entry, root),"utf8");
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH, args:["--enable-unsafe-swiftshader"]});
  const page = await browser.newPage({serviceWorkers:"block"});
  const errors = [], requested = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("request", req => {
    if (req.url().includes("/sniper_falcon/")) requested.push(req.url().split("/").pop());
  });
  await page.route("**/*",route => {
    const target = route.request().url();
    return target.startsWith(url) && !target.includes("/bgm/") ? route.continue() : route.abort();
  });
  await page.route("**/"+entry,route => route.fulfill({
    contentType:"text/javascript",
    body:main+`
      window.testBird = {
        hero(advanced, talent, gender) {
          return {...OI("hunter"), id:"bird", name:"Falcon", slot:0, job:"hunter", promotion:"hunter",
            ...(advanced ? {advancedJob:"sniper"} : {}), level:80, jobLevel:50, record:II(),
            look:{gender,hair:1,hairColor:0,cloth:0}, createdAt:Date.now(),
            talents: talent ? {"hunter.0.blitz":1} : {}};
        },
        compose:hero=>Ta(Cn(hero),characterSpriteLook(hero),Qs(hero)),
        townLook:hero=>Yf(hero),
        specialize(id) {
          const hero = st("bird");
          W.loadout = yg({...hero,talents:{"hunter.0.blitz":1,["hunter.0."+id]:1}});
          W.recomputeStats();
        },
        sheet:name=>NP(re.manifest.characters[name],0),
        async fight(hero) {
          io(hero); Gt.hide(); Ws();
          await Zi(st(hero.id),undefined,{...An},"prontera");
          await W.world3d.whenReady(); W.god=true;
          return W;
        }
      };`,
  }));
  await page.goto(url+"?trainer=1",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.testBird && !document.querySelector("#sp-play").disabled);
  await page.evaluate(async () => {
    const t = window.testBird;
    if ((await t.compose(t.hero(true,false,"m"))).falcon) throw Error("Falcon without Blitz Beat");
    if ((await t.compose(t.hero(false,true,"f"))).falcon !== await t.sheet("falcon")) throw Error("Hunter changed");
  });
  assert.deepEqual(requested, [], "Non-Snipers and characters without the talent must not preload the new sheet");
  const checkBattle = async isSniper => {
    const t = window.testBird, check = (ok,msg) => { if (!ok) throw Error(msg); };
    const sniper = await t.sheet("sniperFalcon"), hunter = await t.sheet("falcon");
    for (const gender of ["m","f"]) {
      for (const advanced of [true,false,true]) {
        const hero = t.hero(advanced,true,gender);
        const sheets = await t.compose(hero), advertised = t.townLook(hero);
        check(sheets.falcon === (advanced ? sniper : hunter), "Falcon leaked across job change");
        check(advertised.equip.falcon && !!advertised.advancedOutfit === advanced, "Town look disagrees");
      }
    }
    const expected = isSniper ? sniper : hunter, other = isSniper ? hunter : sniper;
    const dressed = t.hero(isSniper,true,"f");
    dressed.look.costume="mint";
    const costume = await t.compose(dressed);
    check(costume.custom && costume.falcon === expected, "Costume lost the falcon skill sheet");
    const w = await t.fight(t.hero(isSniper,true,isSniper ? "f" : "m")), view = w.player.sprite;
    check(view.sheets.falcon === expected, "Wrong battle falcon");
    const visible = () => ["falconFront","falconBack"].filter(role => view.sprites.get(role).visible);
    const {perch,glide,land} = expected.actions;
    let samples = 0;
    for (let dir=0; dir<8; dir++) {
      const role = dir>=5 ? "falconBack" : "falconFront";
      view.dir=dir; view.falconTime=0; view.refresh();
      check(visible().join() === role, "Wrong shoulder in direction "+dir);
      for (const [frame] of perch.dirs[dir]) {
        check(view.sprites.get(role).texture === expected.textures[frame], "Wrong wing frame in direction "+dir);
        view.update(perch.delays[dir]);
        samples++;
      }
    }
    for (const enemy of w.enemies) enemy.setState("dead");
    const target = w.spawnEnemy("orc_warrior",1,false,{x:w.player.x+220,y:w.player.y-40});
    target.speedMult=0; target.hp=target.maxHp=1e9; w.rebuildGrid();
    const isFlying = new Set(glide.dirs.flat().map(([id])=>expected.textures[id]));
    const isDiving = new Set(land.dirs.flat().map(([id])=>expected.textures[id]));
    const flights = [];
    const skills = ["blitz_beat","detecting","auto_blitz","deadly_dive"];
    if (isSniper) skills.push("advanced_falcon_assault");
    for (const skill of skills) {
      const start = w.fx.length;
      if (skill === "auto_blitz" || skill === "deadly_dive") t.specialize(skill);
      if (skill === "auto_blitz") {
        w.stats.luk=300; // Trigger Free Falcon deterministically.
        w.damageEnemy(target,1,{src:"atk_bow"});
      } else {
        const id = skill === "deadly_dive" ? "blitz_beat" : skill;
        if (!w.weapons.some(weapon=>weapon.id===id)) w.addWeapon(id);
        const weapon = w.weapons.find(weapon=>weapon.id===id);
        if (skill === "deadly_dive") check(w.stats.ext.deadlyDive, "Missing Deadly Dive talent");
        check(weapon.fire(w), "Cannot cast "+skill);
      }
      const flight = w.fx.slice(start).filter(fx=>fx.cancelVisual && fx.visualOnly);
      check(view.falconFlights>0 && flight.length===view.falconFlights, "No flight for "+skill);
      let out=false, dive=false, back=false;
      for (let tick=0;tick<160 && view.falconFlights;tick++) {
        for (const fx of flight) fx.update(10);
        view.update(10);
        if (!view.falconFlights) break;
        check(!visible().length,"Double falcon during "+skill);
        const textures = w.fxLayer.children.map(child=>child.texture).filter(tex=>tex);
        check(!textures.some(tex=>other.textures.includes(tex)), "Wrong texture during "+skill);
        if (textures.some(tex=>isDiving.has(tex))) dive=true;
        if (textures.some(tex=>isFlying.has(tex))) { if (dive) back=true; else out=true; }
      }
      check(out && dive && back && !view.falconFlights && visible().length===1, "Incomplete flight for "+skill);
      check(expected.textures.includes(view.sprites.get(visible()[0]).texture), "Wrong falcon after landing");
      flights.push(skill);
    }
    return {samples,flights};
  };
  for (const isSniper of [false,true]) {
    if (isSniper) {
      await page.reload({waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>window.testBird && !document.querySelector("#sp-play").disabled);
    }
    const result = await page.evaluate(checkBattle,isSniper);
    assert.equal(result.samples,64);
    console.log(isSniper ? "Sniper" : "Hunter",result);
  }
  assert.deepEqual([...new Set(requested)].sort(),["falcon.json","falcon.pal.png","falcon.png"]);
  // Simulate an older offline cache without the new Sniper atlas.
  let blocked = false;
  await page.route("**/sniper_falcon/falcon.json",route => {
    blocked=true;
    return route.abort();
  });
  await page.reload({waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.testBird && !document.querySelector("#sp-play").disabled);
  assert.ok(await page.evaluate(async () => {
    const t = window.testBird, sheets = await t.compose(t.hero(true,true,"m"));
    return sheets.falcon === await t.sheet("falcon");
  }), "Missing Sniper asset should fall back to the Hunter");
  assert.ok(blocked);
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  server.kill();
}
