import test from "node:test";
import assert from "node:assert/strict";
import {WebSocket} from "ws";
import {createPartyServer} from "../server/party-server.mjs";
import {openParty,partyServerURL} from "../ro-survivors-frontend-2026-12-02/standalone-party-client.js";

const profile=name=>({name:"玩家"+name,look:{job:"swordsman",gender:"m",equip:{}}});
async function until(predicate){const end=Date.now()+5000;while(!predicate()){if(Date.now()>end)throw Error("party client did not converge");await new Promise(r=>setTimeout(r,10));}}

test("browser transport connects three guests, relays combat, and rejoins its original slot after a drop",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  const sockets=[],clients=[],events=[[],[],[]];
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});sockets.push(this);}}
  const make=async(index,code)=>{
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙","丙"][index]),code,WebSocketImpl:LocalSocket,
      onStart:room=>events[index].push({kind:"start",room}),onError:reason=>events[index].push({kind:"error",reason})});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const a=await make(0,null),b=await make(1,a.room.code),c=await make(2,a.room.code);
  await until(()=>a.room.members.length===3&&a.room.members.every(m=>m.online));
  for(const peer of clients)peer.ready(true);
  await until(()=>a.room.members.every(m=>m.ready));a.start();
  await until(()=>events.every(list=>list.some(e=>e.kind==="start")));
  const links=clients.map((peer,index)=>peer.createRunLink({
    welcome:(me,host,mates)=>events[index].push({kind:"welcome",me,host,mates}),host:mid=>events[index].push({kind:"host",mid}),
    join(){},leave(){},data:(from,data)=>events[index].push({kind:"data",from,data}),status(){},chat(){},fatal:reason=>events[index].push({kind:"fatal",reason}),
  }));
  await until(()=>links.every(link=>link.online));
  links[1].send({k:"me",x:100,y:200,f:0,hp:100,mhp:100});
  await until(()=>events[0].some(e=>e.kind==="data"&&e.from===2));
  sockets[0].terminate();
  await until(()=>events[1].some(e=>e.kind==="host"&&e.mid===2));
  await until(()=>events[0].filter(e=>e.kind==="welcome").length===2&&links[0].online);
  const rejoined=events[0].filter(e=>e.kind==="welcome").at(-1);
  assert.equal(rejoined.me,1);assert.equal(rejoined.host,2);
  assert.deepEqual(events.flat().filter(e=>["fatal","error"].includes(e.kind)),[]);
});

test("browser configuration permits secure endpoints and loopback development only",()=>{
  assert.equal(partyServerURL("https://battle.example.com").href,"https://battle.example.com/");
  assert.equal(partyServerURL("http://127.0.0.1:8787").protocol,"http:");
  for(const url of ["http://battle.example.com","javascript:alert(1)","https://user:password@battle.example.com","https://battle.example.com/?token=secret"])
    assert.throws(()=>partyServerURL(url));
});

test("a finished battle keeps the party: everyone returns to the lobby and can go again",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});}}
  const starts=[[],[]],errors=[];
  const make=async(index,code)=>{
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙"][index]),code,WebSocketImpl:LocalSocket,
      onStart:room=>starts[index].push(room.run),onError:reason=>errors.push(reason)});
    t.after(()=>client.close());await until(()=>client.online);return client;
  };
  const a=await make(0,null),b=await make(1,a.room.code),clients=[a,b];
  const run=async()=>{
    await until(()=>a.room.phase==="lobby"&&a.room.members.length===2&&a.room.members.every(m=>m.online));
    for(const peer of clients)peer.ready(true);
    await until(()=>a.room.members.every(m=>m.ready));
    const before=starts[0].length;a.start();await until(()=>starts.every(list=>list.length>before));
    const ended=[0,0];
    const links=clients.map((peer,index)=>peer.createRunLink({welcome(){},host(){},join(){},leave(){},status(){},chat(){},fatal(){},
      data:(from,data)=>{if(data.k==="over")ended[index]++;}}));
    await until(()=>links.every(link=>link.online));
    return {links,ended};
  };
  let {links,ended}=await run();
  links[0].send({k:"over",win:true});
  await until(()=>ended[1]===1&&a.room.phase==="finished");
  // Leader returns first, the room is ready for another run; the other still sees results.
  assert.equal(a.backToLobby(),true);links[0].close();
  await until(()=>b.room.phase==="lobby");
  assert.equal(a.closed,false);assert.equal(links[0].online,false,"the old battle link no longer speaks for the party");
  assert.equal(b.backToLobby(),true);links[1].close();
  assert.deepEqual(a.room.members.map(m=>m.ready),[false,false]);
  ({links}=await run());
  assert.equal(starts[0].length,2);assert.notEqual(starts[0][0],starts[0][1]);
  // Quitting mid-battle still leaves the party.
  assert.equal(b.backToLobby(),false);assert.equal(b.closed,true);
  await until(()=>a.room.members.length===1);
  assert.deepEqual(errors,[]);
});

test("browser transport reports a hidden tab so the room moves the battle host",async t=>{
  const app=createPartyServer(),url=await app.listen();t.after(()=>app.close());
  class LocalSocket extends WebSocket {constructor(url){super(url,{origin:"http://127.0.0.1"});}}
  class FakeDocument extends EventTarget {visibilityState="visible";}
  const docs=[new FakeDocument(),new FakeDocument()],events=[[],[]],clients=[];
  for(const [index,doc] of docs.entries()){
    const client=await openParty({serverUrl:url,profile:profile(["甲","乙"][index]),code:clients[0]?.room.code??null,WebSocketImpl:LocalSocket,documentImpl:doc,
      onStart:room=>events[index].push({kind:"start",room})});
    clients.push(client);t.after(()=>client.close());await until(()=>client.online);
  }
  await until(()=>clients[0].room.members.length===2&&clients[0].room.members.every(m=>m.online));
  for(const peer of clients)peer.ready(true);
  await until(()=>clients[0].room.members.every(m=>m.ready));clients[0].start();
  await until(()=>events.every(list=>list.some(e=>e.kind==="start")));
  const links=clients.map((peer,index)=>peer.createRunLink({
    welcome:(me,host)=>events[index].push({kind:"welcome",me,host}),host:(mid,why)=>events[index].push({kind:"host",mid,why}),
    join(){},leave(){},data(){},status(){},chat(){},fatal:reason=>events[index].push({kind:"fatal",reason}),
  }));
  await until(()=>links.every(link=>link.online));
  assert.equal(events[0].find(e=>e.kind==="welcome").host,1);
  docs[0].visibilityState="hidden";docs[0].dispatchEvent(new Event("visibilitychange"));
  await until(()=>events.every(list=>list.some(e=>e.kind==="host"&&e.mid===2&&e.why==="away")));
  docs[0].visibilityState="visible";docs[0].dispatchEvent(new Event("visibilitychange"));
  docs[1].visibilityState="hidden";docs[1].dispatchEvent(new Event("visibilitychange"));
  await until(()=>events[1].some(e=>e.kind==="host"&&e.mid===1&&e.why==="away"));
  assert.deepEqual(events.flat().filter(e=>e.kind==="fatal"),[]);
});
