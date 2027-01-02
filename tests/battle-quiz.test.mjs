import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
import {PNG} from "pngjs";
import {battleEntryFromEnv,createBattleEntry} from "../server/battle-entry.mjs";
import {createBattleQuiz,QUIZ_KINDS} from "../server/battle-quiz.mjs";
import {quizDefaults} from "../server/battle-quiz-settings.mjs";
import {createGuildWar} from "../server/guild-war.mjs";
import {createPartyServer} from "../server/party-server.mjs";

const MIN=60_000, HOUR=60*MIN, host="http://localhost:8214";
// The picture is replaced by the list of its squares, so a test can solve it.
function world(options={}) {
  let time=Date.UTC(2027,0,1);
  const account=randomUUID(), guard=createBattleEntry({now:()=>time,redeem:async()=>account,quiz:{draw:cells=>cells},...options});
  const hunts={world:{id:"w1",boss:"maya"},dungeon:{id:"d1",boss:"phreeoni"}};
  const ask=(device,mode,extra={},ip="192.0.2.1")=>guard.enter({device,mode,quiz:true,fingerprint:"a".repeat(64),...extra},ip,host,m=>hunts[m]);
  let n=1;
  return {guard,ask,advance:ms=>{time+=ms;},
    // Fight until the next hunt asks a guest.
    async untilAsked(device){for(let i=0;i<2;i++){await this.play(device,"world");this.next("world");}},
    next(mode){hunts[mode]={...hunts[mode],id:mode[0]+ ++n};},
    // Enter the current hunt, fight and leave.
    async play(device,mode,extra){const seat=await ask(device,mode,extra);if(seat.entry){guard.joined(seat.entry);guard.release(seat.entry,"192.0.2.1");}return seat;}};
}
const solve=({quiz})=>({id:quiz.id,picks:quiz.want.map(kind=>quiz.image.indexOf(kind))});
const miss=({quiz})=>({id:quiz.id,picks:quiz.image.map((kind,i)=>quiz.want.includes(kind)?-1:i).filter(i=>i>=0).slice(0,2)});

test("a guest answers before the third hunt and every two hours after that",async()=>{
  const w=world(), me=w.guard.device();
  // Both kinds of hunt share one count and one answer.
  assert.ok((await w.play(me,"world")).entry);
  w.advance(30*MIN);
  assert.ok((await w.play(me,"dungeon")).entry);
  w.advance(30*MIN);w.next("world");
  const third=await w.ask(me,"world");
  assert.equal(third.error,"battle_quiz");
  assert.equal(third.entry,undefined);
  assert.ok((await w.play(me,"world",{answer:solve(third)})).entry);
  for(let i=0;i<3;i++){w.advance(30*MIN);w.next("dungeon");assert.ok((await w.play(me,"dungeon")).entry,"hunt "+i);}
  w.advance(30*MIN);w.next("world");
  assert.equal((await w.ask(me,"world")).error,"battle_quiz");
});

test("a two-hour rest gives a guest two free hunts again, answered before or not",async()=>{
  const w=world(), me=w.guard.device();
  const hunt=()=>{w.advance(30*MIN);w.next("world");return w.play(me,"world");};
  await hunt();
  for(let round=0;round<2;round++){
    w.advance(90*MIN);
    assert.ok((await hunt()).entry);
    assert.ok((await hunt()).entry);
    const due=await hunt();
    assert.equal(due.error,"battle_quiz");
    assert.ok((await w.play(me,"world",{answer:solve(due)})).entry);
    assert.ok((await hunt()).entry);
  }
});

test("waiting at an unanswered question is not a rest",async()=>{
  for(const account of [false,true]){
    const w=world(), me=w.guard.device(), extra=()=>account?{pass:randomUUID()}:{};
    for(let i=0;i<(account?3:2);i++){w.next("world");assert.ok((await w.play(me,"world",extra())).entry);}
    for(let i=0;i<20;i++){w.advance(30*MIN);w.next("world");assert.equal((await w.play(me,"world",extra())).error,"battle_quiz");}
    const due=await w.ask(me,"world",extra());
    assert.ok((await w.play(me,"world",{...extra(),answer:solve(due)})).entry);
    w.advance(30*MIN);w.next("world");
    assert.ok((await w.play(me,"world",extra())).entry);
  }
});

test("an account answers after three hunts in a row; a two-hour rest starts over",async()=>{
  const w=world(), me=w.guard.device(), pass=()=>({pass:randomUUID()});
  const hunt=()=>{w.advance(30*MIN);w.next("world");return w.play(me,"world",pass());};
  for(let i=0;i<3;i++)assert.ok((await hunt()).entry);
  const due=await hunt();
  assert.equal(due.error,"battle_quiz");
  assert.ok((await w.play(me,"world",{...pass(),answer:solve(due)})).entry);
  for(let i=0;i<2;i++)assert.ok((await hunt()).entry);
  // A rest before the question starts the count again.
  w.advance(90*MIN);
  for(let i=0;i<3;i++)assert.ok((await hunt()).entry);
  // The count follows the account to another browser.
  w.advance(30*MIN);w.next("world");
  assert.equal((await w.ask(w.guard.device(),"world",pass())).error,"battle_quiz");
});

test("only a joined hunt counts, and returning to it never asks",async()=>{
  const w=world(), me=w.guard.device();
  const unused=await w.ask(me,"world");
  w.guard.release(unused.entry,"192.0.2.1");
  for(let i=0;i<2;i++){
    w.next("world");
    for(let again=0;again<3;again++)assert.ok((await w.play(me,"world")).entry);
  }
  w.next("world");
  assert.equal((await w.ask(me,"world")).error,"battle_quiz");
  // A dungeon hunt counts from its first live report.
  const other=w.guard.device();
  for(let i=0;i<2;i++){
    const seat=await w.ask(other,"dungeon");
    assert.ok(w.guard.report({entry:seat.entry,id:seat.pid,eventId:seat.eventId,liveRun:seat.run},"dungeon","192.0.2.1",{boss:"phreeoni"}));
    w.guard.release(seat.entry,"192.0.2.1");
    w.next("dungeon");
  }
  assert.equal((await w.ask(other,"dungeon")).error,"battle_quiz");
});

test("an answer works once, for its own player and network, within two minutes",async()=>{
  const w=world(), me=w.guard.device(), other=w.guard.device();
  await w.untilAsked(me);await w.untilAsked(other);
  const mine=await w.ask(me,"world"), answer=solve(mine);
  assert.equal((await w.ask(other,"world",{answer})).error,"battle_quiz");
  assert.equal((await w.ask(me,"world",{answer},"198.51.100.9")).error,"battle_quiz");
  // Asking again replaced the question.
  assert.equal((await w.ask(me,"world",{answer})).error,"battle_quiz");
  const late=await w.ask(me,"world");
  w.advance(2*MIN);
  assert.equal((await w.ask(me,"world",{answer:solve(late)})).error,"battle_quiz");
  for(const bad of ["x",{},{id:1},{id:"none",picks:[0,1]}])assert.equal((await w.ask(me,"world",{answer:bad})).error,"battle_quiz");
  const good=await w.ask(me,"world");
  assert.ok((await w.play(me,"world",{answer:solve(good)})).entry);
});

test("three wrong answers pause the questions, longer each time until one is right",async()=>{
  const w=world(), me=w.guard.device();
  await w.untilAsked(me);
  let quiz=await w.ask(me,"world");
  assert.equal(quiz.quiz.wrong,undefined);
  // Selecting every square is not an answer.
  quiz=await w.ask(me,"world",{answer:{id:quiz.quiz.id,picks:[0,1,2,3,4,5,6,7,8]}});
  assert.equal(quiz.quiz.wrong,true);
  quiz=await w.ask(me,"world",{answer:miss(quiz)});
  assert.equal((await w.ask(me,"world",{answer:miss(quiz)})).error,"battle_quiz_wait");
  w.advance(5*MIN-1);
  assert.equal((await w.ask(me,"world")).error,"battle_quiz_wait");
  w.advance(1);
  // Every further three misses wait longer, two hours at most.
  const fail=async()=>{let q=await w.ask(me,"world");for(let i=0;i<3;i++)q=await w.ask(me,"world",{answer:miss(q)});return q;};
  for(const minutes of [30,120,120]){
    assert.deepEqual(await fail(),{error:"battle_quiz_wait",minutes});
    w.advance(minutes*MIN-1);
    assert.deepEqual(await w.ask(me,"world"),{error:"battle_quiz_wait",minutes:1});
    w.advance(1);
  }
  const again=await w.ask(me,"world");
  assert.ok((await w.play(me,"world",{answer:solve(again)})).entry);
  w.advance(2*HOUR);w.next("world");
  await w.untilAsked(me);
  assert.equal((await fail()).minutes,5);
});

test("an unclear question can be swapped without counting as wrong",async()=>{
  const w=world(), me=w.guard.device();
  await w.untilAsked(me);
  let quiz=await w.ask(me,"world");
  for(let i=0;i<5;i++){
    const next=await w.ask(me,"world",{answer:{id:quiz.quiz.id,skip:true}});
    assert.equal(next.error,"battle_quiz");
    assert.equal(next.quiz.wrong,undefined);
    assert.notEqual(next.quiz.id,quiz.quiz.id);
    quiz=next;
  }
  // Swapping never opens the hunt and does not clear earlier misses.
  for(let i=0;i<2;i++)quiz=await w.ask(me,"world",{answer:miss(quiz)});
  quiz=await w.ask(me,"world",{answer:{id:quiz.quiz.id,skip:true}});
  assert.deepEqual(await w.ask(me,"world",{answer:miss(quiz)}),{error:"battle_quiz_wait",minutes:5});
});

test("a network proof is spent once even when the question is also due",async()=>{
  const proofs=new Set(["once"]);
  const w=world({sitekey:"site",verify:async proof=>proofs.delete(proof)}), me=w.guard.device();
  await w.untilAsked(me);
  assert.ok((await w.ask(w.guard.device(),"world")).entry);
  assert.equal((await w.ask(me,"world")).error,"battle_verify");
  const due=await w.ask(me,"world",{proof:"once"});
  assert.equal(due.error,"battle_quiz");
  const wrong=await w.ask(me,"world",{answer:miss(due)});
  assert.equal(wrong.error,"battle_quiz");
  assert.ok((await w.ask(me,"world",{answer:solve(wrong)})).entry);
});

test("a page from before the question passes and is logged once per hunt",async()=>{
  const lines=[], w=world({log:line=>lines.push(line)}), me=w.guard.device(), old={quiz:undefined};
  for(let i=0;i<5;i++){
    w.next("world");
    for(let again=0;again<2;again++)assert.ok((await w.play(me,"world",old)).entry);
    w.advance(30*MIN);
  }
  const logged=lines.map(line=>JSON.parse(line.replace("[battle quiz] ","")));
  assert.deepEqual(logged.map(l=>l.hunts),[3,4,5]);
  assert.deepEqual({...logged[0],at:0},{at:0,event:"unasked",mode:"world",player:"guest",hunts:3,site:"localhost:8214"});
  // After an update the same player is asked at once. Going back to an old page still passes.
  w.next("world");
  assert.equal((await w.ask(me,"world")).error,"battle_quiz");
  assert.ok((await w.play(me,"world",old)).entry);
  assert.equal(lines.length,4);
});

test("strict asks old pages too",async()=>{
  const {quizLevel}=battleEntryFromEnv({BATTLE_ENTRY:"on",BATTLE_QUIZ:"strict"});
  const lines=[], w=world({quizLevel,log:line=>lines.push(line)}), me=w.guard.device();
  await w.untilAsked(me);
  assert.equal((await w.ask(me,"world",{quiz:undefined})).error,"battle_quiz");
  assert.deepEqual(lines,[]);
});

test("PK never asks and the question can be switched off",async()=>{
  const w=world(), me=w.guard.device();
  for(let i=0;i<5;i++){const seat=await w.ask(me,"pk");assert.ok(seat.entry);w.guard.joined(seat.entry);w.guard.release(seat.entry,"192.0.2.1");}
  const off=world({quizLevel:battleEntryFromEnv({BATTLE_ENTRY:"on",BATTLE_QUIZ:"off"}).quizLevel}), d=off.guard.device();
  for(let i=0;i<5;i++){off.next("world");assert.ok((await off.play(d,"world")).entry);}
  for(const env of [{},{BATTLE_QUIZ:"on"},{BATTLE_QUIZ:"typo"}])assert.equal(battleEntryFromEnv({BATTLE_ENTRY:"on",...env}).quizLevel,1);
});

test("an administrator changes the numbers while it runs, and a restart keeps them",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"battle-quiz-")), quizFile=join(dir,"quiz");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const w=world({quizFile}), me=w.guard.device(), {control}=w.guard;
  const set=(change,version=control.manage("op",{mode:"read"}).version)=>control.manage("op",{mode:"now",version,rules:change});
  assert.deepEqual(control.manage("op",{mode:"read"}).rules,{...quizDefaults});
  assert.equal(control.manage("",{mode:"read"}).error,"denied");
  for(const bad of [{guestHunts:0},{guestHunts:1.5},{accountHunts:49},{breakMinutes:29},{guestMinutes:1441},{level:3},{extra:1},{level:"2"}])
    assert.equal(set(bad).error,"invalid",JSON.stringify(bad));
  // One hunt instead of two, from the next entry on.
  await w.play(me,"world");w.next("world");
  assert.equal(set({guestHunts:1}).version,1);
  assert.equal(set({guestHunts:5},0).error,"changed");
  const due=await w.ask(me,"world");
  assert.equal(due.error,"battle_quiz");
  assert.ok((await w.play(me,"world",{answer:solve(due)})).entry);
  // A shorter time for the answer applies to those who already gave one.
  w.advance(45*MIN);w.next("world");
  assert.ok((await w.play(me,"world")).entry);
  set({guestMinutes:45});w.next("world");
  assert.equal((await w.ask(me,"world")).error,"battle_quiz");
  // Off lets everybody in at once, and a question left unanswered is there again afterwards.
  set({level:0});
  const free=await w.ask(me,"world");
  assert.ok(free.entry);
  w.guard.release(free.entry,"192.0.2.1");
  set({level:2});
  assert.equal((await w.ask(me,"world",{quiz:undefined})).error,"battle_quiz");
  w.guard.close();
  const later=world({quizFile,quizLevel:1}), saved=later.guard.control.manage("op",{mode:"read"});
  assert.deepEqual(saved.rules,{level:2,guestHunts:1,guestMinutes:45,accountHunts:3,breakMinutes:120});
  assert.equal(saved.history.length,4);
  assert.deepEqual([saved.history[0].actor,saved.history[0].prior.level,saved.history[0].rules.level],["op",0,2]);
  later.guard.close();
  // An unreadable file stops changes, not the hunts.
  writeFileSync(join(dir,"bad.settings.sqlite"),"not a database, but long enough to be read as one".repeat(20));
  const lines=[], broken=world({quizFile:join(dir,"bad"),log:line=>lines.push(line)});
  assert.equal(broken.guard.control.manage("op",{mode:"read"}).error,"unavailable");
  assert.ok((await broken.play(broken.guard.device(),"world")).entry);
  assert.match(lines[0],/^Battle question settings unavailable/);
});

test("the admin site sees how often it asked and which sites are behind, nobody's name",async()=>{
  const w=world(), me=w.guard.device(), other=w.guard.device();
  await w.untilAsked(me);
  const wrong=await w.ask(me,"world",{answer:miss(await w.ask(me,"world"))});
  assert.ok((await w.play(me,"world",{answer:solve(wrong)})).entry);
  for(let i=0;i<4;i++){w.next("world");await w.play(other,"world",{quiz:undefined});}
  const {counts,sites}=w.guard.control.manage("op",{mode:"read"});
  // Asking the same player again is one stop.
  assert.deepEqual({...counts,since:0},{since:0,asked:1,right:1,wrong:1,passed:2});
  assert.deepEqual(sites,[{site:"localhost:8214",hunts:2}]);
});

test("only the admin site with a fresh pass reaches the settings",async t=>{
  const origin="https://admin.example.test", passes=new Set(), pass=()=>{const id=randomUUID();passes.add(id);return id;};
  const app=createPartyServer({battleEntry:{},guildWar:{arena:createGuildWar({}),adminOrigin:origin,redeemAdmin:id=>passes.delete(id)?"operator":null}});
  t.after(()=>app.close());
  const url=await app.listen();
  const post=(data,from=origin)=>fetch(url+"/battle-entry/control",{method:"POST",headers:{origin:from,"content-type":"application/json"},body:JSON.stringify(data)});
  assert.equal((await post({mode:"read",pass:pass()},"https://elsewhere.invalid")).status,403);
  for(const bad of [undefined,"",randomUUID()])assert.equal((await post({mode:"read",pass:bad})).status,403);
  assert.equal((await fetch(url+"/battle-entry/control",{headers:{origin}})).status,405);
  const state=await (await post({mode:"read",pass:pass()})).json();
  assert.equal((await post({mode:"now",version:state.version,rules:{guestHunts:0},pass:pass()})).status,422);
  assert.equal((await post({mode:"now",version:state.version,rules:{guestHunts:4},pass:pass()})).status,200);
  assert.equal((await post({mode:"now",version:state.version,rules:{guestHunts:3},pass:pass()})).status,409);
  // A service without the entry check has no such page.
  const none=createPartyServer({guildWar:{arena:createGuildWar({}),adminOrigin:origin,redeemAdmin:()=>"operator"}});
  t.after(()=>none.close());
  const bare=await fetch(await none.listen()+"/battle-entry/control",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({mode:"read",pass:randomUUID()})});
  assert.equal(bare.status,403);
  assert.equal(bare.headers.get("access-control-allow-origin"),null,"the admin site sees a missing service, not a refused administrator");
});

test("the picture is a fresh image and the reply does not hold the answer",()=>{
  const quiz=createBattleQuiz(), seen=new Set();
  for(let i=0;i<5;i++){
    const {quiz:q}=quiz.ask("player",{});
    assert.deepEqual(Object.keys(q).sort(),["id","image","want"]);
    assert.equal(new Set(q.want).size,2);
    assert.ok(q.want.every(kind=>QUIZ_KINDS.includes(kind)));
    const png=PNG.sync.read(Buffer.from(q.image.replace("data:image/png;base64,",""),"base64"));
    assert.deepEqual([png.width,png.height],[264,264]);
    seen.add(q.image);
  }
  assert.equal(seen.size,5);
  execFileSync(process.execPath,[fileURLToPath(new URL("../scripts/build-battle-quiz.mjs",import.meta.url)),"--check"]);
});
