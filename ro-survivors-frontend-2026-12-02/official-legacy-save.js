// Only loaded by the official frame for mirrors without warehouse support.
// A cache belongs to one MessagePort. It is never persisted or shared.
import {BAG, BAG_LIMIT, WAREHOUSE, WAREHOUSE_LIMIT, RESERVE, STORAGE_KEYS, bagCount, wornGear, isStarterGear} from "./kafra-storage.js";
import {expandWarehouse, progressDigest} from "./cloud-save-sync.js";
import {accountQuery} from "./official-account.js";

const heroes = "ro-survivors.characters.v1";

export async function legacyRead(client, owner, row, state) {
  const {data} = row.save;
  if (!STORAGE_KEYS.some(key => Object.hasOwn(data, key))) return row;
  const full = await expandWarehouse(row.save, async digest => {
    const result = await accountQuery(client, owner, "warehouseParts", digest);
    if (result.error) throw new Error("Storage unavailable");
    return result.data;
  });
  const account = full.data[BAG];
  const inventory = [...(account?.inventory ?? [])];
  const refs = {};
  for (const key of STORAGE_KEYS) {
    for (const item of full.data[key] ?? []) inventory.push(item);
    if (data[key]) refs[key] = data[key];
    delete full.data[key];
  }
  full.data[BAG] = {...account, inventory};
  // History previews cannot establish a base for the current revision.
  if (state && account?.inventory && Object.values(refs).every(ref => ref.digest)) {
    state.base = await checkpoint(row.revision, refs, account.inventory.length, full.data);
  }
  return {...row, save:full};
}

async function checkpoint(revision, refs, count, data) {
  const {inventory} = data[BAG];
  const order = inventory.map(piece => piece.uid);
  if (!count || new Set(order).size !== inventory.length || count > 1200 || !Array.isArray(data[heroes])) return;
  const worn = wornGear(data[heroes]);
  if (inventory.slice(count).some(piece => worn.has(piece.uid))) return;
  const used = bagCount(inventory.slice(0,count), worn);
  if (used > BAG_LIMIT) return;
  return {revision, refs, count, used, order, length:inventory.length,
    digest:await progressDigest(inventory), equipment:JSON.stringify(data[heroes].map(c => c.equipped))};
}

// Use the normal revision-checked bag delta only after verifying the entire
// observed prefix. Edits, sales, missing pieces, cold sessions and ambiguous
// uploads go to the database as-is for reconciliation or isolated recovery.
async function plan(base, save) {
  const data = save?.data;
  const inventory = data?.[BAG]?.inventory;
  if (save?.format !== "ro-survivors-save" || save.version !== 1 ||
      !Array.isArray(inventory) || inventory.length < base.length ||
      !Array.isArray(data[heroes]) || data[heroes].some(c => !c || Object.hasOwn(c,"inventory")) ||
      STORAGE_KEYS.some(key => Object.hasOwn(data,key)) ||
      JSON.stringify(data[heroes].map(c => c.equipped)) !== base.equipment) return;
  const extra = inventory.slice(base.length);
  const vault = base.refs[WAREHOUSE];
  if (extra.length && (base.used !== BAG_LIMIT || !vault?.count || base.refs[RESERVE]?.count ||
      vault.count + extra.length > WAREHOUSE_LIMIT || extra.some(piece => !piece?.uid || piece.safe || isStarterGear(piece)))) return;
  if (await progressDigest(extra.length ? inventory.slice(0,base.length) : inventory) !== base.digest) return;
  let next = base;
  if (extra.length) {
    const items = inventory.slice(base.count);
    const refs = {...base.refs, [WAREHOUSE]:{count:items.length, digest:await progressDigest(items)}};
    next = await checkpoint(base.revision, refs, base.count, data);
    if (!next) return;
  }
  const wire = {...data, ...next.refs, [BAG]:{...data[BAG], inventory:{base:base.revision,count:base.count}}};
  if (extra.length) wire[WAREHOUSE] = {...next.refs[WAREHOUSE], base:vault.digest, append:extra};
  // A huge run or other non-gear data can dominate even after removing
  // every item. Keep those full uploads on the database's paced path.
  const compact = {...save,data:wire};
  const body = JSON.stringify(compact);
  if (body.length >= 1048576 || (body.length * 3 >= 1048576 && new Blob([body]).size >= 1048576)) return;
  return {next, save:compact};
}

// A sale itself always takes the full, server-verified path. Resume deltas
// only after acknowledgement and only when every survivor is still in its
// original order. Cache UIDs, never a second copy of the equipment objects.
async function afterSale(base, save, revision) {
  const data = save?.data;
  const inventory = data?.[BAG]?.inventory;
  if (save?.format !== "ro-survivors-save" || save.version !== 1 ||
      !Array.isArray(inventory) || inventory.length >= base.length ||
      STORAGE_KEYS.some(key => Object.hasOwn(data,key))) return;
  const refs = {...base.refs};
  const original = refs[WAREHOUSE]?.count ?? 0;
  let cursor = 0, count = 0, stored = 0;
  for (const item of inventory) {
    while (cursor < base.length && base.order[cursor] !== item.uid) cursor++;
    if (cursor === base.length) return;
    if (cursor < base.count) count++;
    else if (cursor < base.count + original) stored++;
    cursor++;
  }
  if (inventory.length - count - stored !== (refs[RESERVE]?.count ?? 0)) return;
  if (stored !== original) {
    refs[WAREHOUSE] = {count:stored, digest:await progressDigest(inventory.slice(count,count+stored))};
  }
  return checkpoint(revision,refs,count,data);
}

export async function legacyCommit(client, args, state) {
  const base = state.base;
  if (!base || base.revision !== args?.p_revision || args.p_manual !== false || args.p_restore !== null)
    return client.rpc("ro_cloud_commit", args);
  const prepared = await plan(base, args.p_save);
  const response = await client.rpc("ro_cloud_commit", prepared ? {...args,p_save:prepared.save} : args);
  const revision = response.data?.revision;
  if (!response.error && revision && state.base === base) {
    let next = prepared?.next ?? (args.p_save?.format === "ro-survivors-run-v1" ? base : null);
    // A failed local digest must never turn a committed sale into an error.
    if (!next) next = await afterSale(base,args.p_save,revision).catch(() => undefined);
    if (state.base === base) state.base = next ? {...next, revision} : undefined;
  }
  return response;
}
