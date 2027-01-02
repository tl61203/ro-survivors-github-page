import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {gameRequest} from "../ro-survivors-frontend-2026-12-02/official-game-access.js";
import {warehouseUpload, expandWarehouse, progressDigest} from "../ro-survivors-frontend-2026-12-02/cloud-save-sync.js";
import {BAG, WAREHOUSE, RESERVE} from "../ro-survivors-frontend-2026-12-02/kafra-storage.js";

// Called after the complete migration and reinstallation tests. Cross-check
// SQL digests against the actual browser reader, including ordered segments.
export async function verifyLegacySave(sql) {
  const player = randomUUID();
  sql(`insert into auth.users(id) values ('${player}')`);
  const login = `set role authenticated; set request.method='POST';
    set request.jwt.claims='{"sub":"${player}","session_id":"${randomUUID()}"}';`;
  const query = statement => JSON.parse(sql(login + "select " + statement));
  const quoted = value => "'" + JSON.stringify(value).replaceAll("'","''") + "'::jsonb";
  const token = query(`ro_cloud_claim('${randomUUID()}')`).lease_id;
  const row = () => query("jsonb_build_object('revision',revision,'save',save) from public.ro_cloud_saves");
  const read = digest => query(`jsonb_build_object('parts',parts) from public.ro_cloud_warehouse_parts where digest='${digest}'`);
  const commit = (revision, save, lease = token) => query(
    `ro_cloud_commit('${lease}',${revision ? "'" + revision + "'" : "null"},${quoted(save)},null,false)`);
  const rescue = () => sql(`select candidate from ro_guard.legacy_save_rescue where owner_id='${player}'`);
  const piece = uid => ({uid, itemId:1105, cards:[]});
  const items = Array.from({length:1446},(_,i) => piece("g"+i));
  items[1122].affixes = [{value:1.25, stat:"a:b, \"卡\"\\\n"}];
  const heroes = "ro-survivors.characters.v1";
  const save = {format:"ro-survivors-save", version:1, exportedAt:"2027-01-01T12:00:00Z",
    data:{[BAG]:{inventory:items.slice(0,1010), kafra:12}, [WAREHOUSE]:items.slice(1010),
      [heroes]:[{id:"hero", slot:0, level:5, jobLevel:1,
        equipped:Object.fromEntries(items.slice(0,10).map((g,i)=>["slot"+i,g.uid]))}]}};
  const initial = commit(null, await warehouseUpload(save)).revision;
  assert.ok(initial);
  let sent;
  const client = {
    gameQuery(op,digest) {
      if (op === "save" || op === "revision") return {data:row()};
      assert.equal(op,"warehouseParts");
      return {data:read(digest)};
    },
    rpc(name,args) {
      assert.equal(name,"ro_cloud_commit");
      sent=args.p_save;
      return {data:commit(args.p_revision, sent, args.p_lease)};
    },
  };
  const current = (await gameRequest(client,player,"save")).data;
  assert.equal(current.save.data[WAREHOUSE].count,436);
  assert.deepEqual(await expandWarehouse(current.save,read),save);
  const state = {};
  const legacy = (await gameRequest(client,player,"save",null,state)).data;
  const flat = legacy.save;
  assert.deepEqual(flat.data[BAG].inventory,items);
  assert.ok(!Object.hasOwn(flat.data,WAREHOUSE));
  assert.equal(commit(initial,flat).revision,initial);
  assert.equal(rescue(),"");
  const viaFrame = async revision => (await gameRequest(client,player,"rpc",{name:"ro_cloud_commit",
    args:{p_lease:token,p_revision:revision,p_manual:false,p_restore:null,p_save:flat}},state)).data;
  flat.data[heroes][0].level++;
  const next = (await viaFrame(initial)).revision;
  assert.ok(next && next!==initial);
  assert.deepEqual(sent.data[BAG].inventory,{base:initial,count:1010});
  flat.data[BAG].inventory.push(piece("drop"));
  const after = (await viaFrame(next)).revision;
  assert.ok(after && after!==next);
  assert.deepEqual(sent.data[WAREHOUSE].append,[piece("drop")]);
  assert.deepEqual((await gameRequest(client,player,"revision",initial,state)).data.save,flat);
  assert.equal(state.base.revision,after);
  assert.deepEqual(await viaFrame(initial),{conflict:true});
  assert.equal(state.base.revision,after);
  flat.data[BAG].inventory.push({...piece("cold"),safe:false, quality:2, jewels:[], custom:{x:null}});
  // Cold upload with no cached read, including a changed active item.
  flat.data[BAG].inventory[10].refine=3;
  const cold = commit(after,flat).revision;
  assert.ok(cold && cold!==after);
  const expanded = await expandWarehouse(row().save,read);
  assert.deepEqual(expanded.data[BAG].inventory.concat(expanded.data[WAREHOUSE]),flat.data[BAG].inventory);
  assert.equal(expanded.data[BAG].inventory.length,1010);
  assert.equal(expanded.data[WAREHOUSE].length,438);
  assert.equal(row().save.data[WAREHOUSE].digest,await progressDigest(expanded.data[WAREHOUSE]));
  const before = row();
  const missing = structuredClone(flat);
  missing.data[BAG].inventory.pop();
  assert.deepEqual(commit(after,missing),{conflict:true});
  assert.deepEqual(commit(cold,missing,randomUUID()),{locked:true});
  assert.equal(rescue(),"");
  const history = () => sql(`select count(*) from public.ro_cloud_history where owner_id='${player}'`);
  const count = history();
  for (const issue of ["missing","duplicate","mutate","equip","identity","partial","amount"]) {
    const bad = structuredClone(flat);
    const bag = bad.data[BAG].inventory;
    if (issue==="missing") bag.pop();
    if (issue==="duplicate") bag.push(bag[1010]);
    if (issue==="mutate") bag[1010].refine=9;
    if (issue==="equip") bad.data[heroes][0].equipped.slot0=bag[1010].uid;
    if (issue==="identity") bag[12].itemId=1101;
    if (issue==="partial") bad.data[RESERVE]={count:0,digest:"c".repeat(64),items:[]};
    if (issue==="amount") bad.data[BAG].kafra="invalid";
    assert.equal(commit(cold,bad).code,"PT422",issue);
  }
  assert.deepEqual(row(),before);
  assert.deepEqual(JSON.parse(rescue()),missing);
  assert.equal(history(),count);
  assert.equal(sql(`select has_table_privilege('authenticated','ro_guard.legacy_save_rescue','select')
    or has_table_privilege('anon','ro_guard.legacy_save_rescue','insert')`),"f");
  sql(`update ro_guard.legacy_save_rescue set next_at='-infinity' where owner_id='${player}'`);
  missing.data[BAG].kafra++;
  assert.equal(commit(cold,missing).code,"PT422");
  assert.deepEqual(JSON.parse(rescue()),missing);
  assert.deepEqual(row(),before);
  await assert.rejects(gameRequest({gameQuery:op=>({data:op==="save" ? before : {parts:[[]]}})},player,"save",null,{}),
    /Missing warehouse version/);
  // A compact bag does not hide a large run. A throttled automatic
  // upload stays unacknowledged on the port. A later, newer save wins.
  const freshState={};
  const large=(await gameRequest(client,player,"save",null,freshState)).data.save;
  large.data[heroes][0].padding="x".repeat(1048576);
  const request={name:"ro_cloud_commit",args:{
    p_lease:token,p_revision:cold,p_manual:false,p_restore:null,p_save:large,
  }};
  const busy = await gameRequest({rpc(name,args) {
    assert.equal(name,"ro_cloud_commit");
    assert.ok(Array.isArray(args.p_save.data[BAG].inventory));
    return {error:{code:"PT429"},status:429};
  }},player,"rpc",request,freshState);
  assert.deepEqual(busy,{error:{code:"PT429",status:429}});
  assert.equal(freshState.base.revision,cold);
  const huge=commit(cold,large).revision;
  assert.ok(huge && huge!==cold);
  large.data[heroes][0].level++;
  assert.throws(()=>commit(huge,large),/Retry legacy save later/);
  assert.equal(row().revision,huge);
  assert.deepEqual(JSON.parse(rescue()),missing);
  sql(`update ro_guard.legacy_save_pacing set next_at='-infinity' where owner_id='${player}'`);
  const newest=commit(huge,large).revision;
  assert.ok(newest && newest!==huge);
  assert.equal(row().save.data[heroes][0].level,large.data[heroes][0].level);
  sql(`delete from auth.users where id='${player}'`);
  assert.equal(rescue(),"");

  // Reuse the authenticated RPC and the real official frame on a fresh
  // account. No private inventory state or sale flag comes from the mirror.
  sql(`insert into auth.users(id) values ('${player}')`);
  const merchant=query(`ro_cloud_claim('${randomUUID()}')`).lease_id;
  const socketed={...piece("socketed"),cards:[4001,4001],quality:2,refine:8,tier:2,
    affixes:[{stat:"atk",value:2}]};
  const saleSave={...save,data:{
    [BAG]:{inventory:[piece("worn"),piece("bag")],kafra:500,cards:{4001:1}},
    [WAREHOUSE]:[piece("first"),socketed,{...piece("protected"),safe:true},
      {...piece("starter"),itemId:1101},piece("last")],
    [RESERVE]:[piece("pending")],
    [heroes]:[{id:"hero",slot:0,level:5,jobLevel:1,equipped:{weapon:"worn"}}],
  }};
  const base=commit(null,await warehouseUpload(saleSave),merchant).revision;
  const frame={};
  const original=(await gameRequest(client,player,"save",null,frame)).data;
  assert.equal(original.revision,base);
  const sale=(ids,gain,cards={4001:1})=>{
    const next=structuredClone(original.save);
    const bag=next.data[BAG];
    bag.inventory=bag.inventory.filter(item=>!ids.includes(item.uid));
    bag.kafra+=gain;
    bag.cards=cards;
    return next;
  };
  const beforeSale=row();
  const invalid=[
    sale(["first"],0),sale(["first"],19),sale(["first"],21),
    sale(["first","protected"],40),sale(["first","starter"],20),
    sale(["first","pending"],40),sale(["first","worn"],40),
    sale(["socketed"],487),sale(["socketed"],487,{4001:4}),
    sale(["first","bag"],20),sale(["first"],20,{4001:2}),
  ];
  for(const bad of invalid) assert.equal(commit(base,bad,merchant).code,"PT422");
  assert.deepEqual(row(),beforeSale);
  // A mixed basket of two vault items, one bag item and a loose Poring
  // card. The old merchant returns both socketed cards before paying.
  const basket=sale(["first","socketed","bag"],20+487+20+150,{4001:2});
  const submit=async (p_revision,p_save)=>(await gameRequest(client,player,"rpc",{name:"ro_cloud_commit",
    args:{p_lease:merchant,p_revision,p_manual:false,p_restore:null,p_save}},frame)).data;
  const sold=(await submit(base,basket)).revision;
  assert.ok(sold && sold!==base);
  assert.ok(Array.isArray(sent.data[BAG].inventory));
  assert.equal(frame.base.revision,sold);
  assert.deepEqual(frame.base.refs[WAREHOUSE],row().save.data[WAREHOUSE]);
  assert.deepEqual(await submit(base,basket),{conflict:true});
  assert.equal(commit(sold,basket,merchant).revision,sold);
  const received=await expandWarehouse(row().save,read);
  assert.deepEqual(received.data[BAG],{inventory:[piece("worn")],kafra:1177,cards:{4001:2}});
  assert.deepEqual(received.data[WAREHOUSE],saleSave.data[WAREHOUSE].slice(2));
  assert.deepEqual(received.data[RESERVE],saleSave.data[RESERVE]);
  assert.deepEqual((await gameRequest(client,player,"save",null,{})).data.save,basket);
  const progress=structuredClone(basket);
  progress.data[heroes][0].jobExp=123;
  const afterSale=(await submit(sold,progress)).revision;
  assert.ok(afterSale && afterSale!==sold);
  assert.deepEqual(sent.data[BAG].inventory,{base:sold,count:1});
  assert.deepEqual(sent.data[WAREHOUSE],row().save.data[WAREHOUSE]);
  const more=structuredClone(progress);
  more.data[BAG].inventory=more.data[BAG].inventory.filter(item=>item.uid!=="last");
  more.data[BAG].kafra+=20;
  const again=(await submit(afterSale,more)).revision;
  assert.ok(again && again!==afterSale);
  assert.equal(frame.base.revision,again);
  assert.deepEqual((await expandWarehouse(row().save,read)).data[WAREHOUSE],saleSave.data[WAREHOUSE].slice(2,4));
  assert.deepEqual(await expandWarehouse(beforeSale.save,read),saleSave);
  sql(`delete from auth.users where id='${player}'`);
}
