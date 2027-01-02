import {BAG, clearGearDraft, transferGear, writeBag} from "./bag-changes.js";
export {BAG};

// The active stash still owns cards, jewels, materials and currency. Only
// whole gear objects (including their sockets and bindings) move between lists.
export const BAG_LIMIT = 1000;
export const RESERVE_BATCH = 128;
export const LOW_SPACE = 100;
export const WAREHOUSE_LIMIT = 5000;
export const WAREHOUSE = "ro-survivors.warehouse.v1";
export const RESERVE = "ro-survivors.reserve.v1";
export const STORAGE_KEYS = [WAREHOUSE, RESERVE];

// Match the gear catalogue's starter flag and ro_guard.unequipped_count.
// The save contains item IDs, not definitions. Other bound items still use slots.
const starterIds = new Set([1101,1201,1301,1501,1601,1701,1801,2101,2301,13101]);
export function isStarterGear(item) {
  return starterIds.has(item.itemId);
}

export function wornGear(characters) {
  return new Set(characters.flatMap(hero => Object.values(hero.equipped ?? {})).filter(Boolean));
}

export function usesBagSlot(item, worn) {
  return !worn.has(item.uid) && !isStarterGear(item);
}

export function bagCount(items, worn) {
  return items.reduce((n, item) => n + Number(usesBagSlot(item, worn)), 0);
}

export function splitBag(items, worn, released) {
  const excess = bagCount(items, worn) - BAG_LIMIT;
  if (excess <= 0) return null;
  // Keep protected items first during the initial migration. Otherwise retain
  // the original order, so later drops never displace existing equipment.
  const moved = new Set();
  // With a full bag, put the just-removed piece away before touching other gear.
  if (released) {
    for (let i = items.length - 1; i >= 0 && moved.size < excess; i--) {
      if (released.has(items[i].uid) && usesBagSlot(items[i], worn)) moved.add(i);
    }
  }
  for (const protectedItem of [false, true]) {
    for (let i = items.length - 1; i >= 0 && moved.size < excess; i--) {
      const item = items[i];
      if (usesBagSlot(item, worn) && Boolean(item.safe) === protectedItem) moved.add(i);
    }
  }
  const kept = [], stored = [];
  items.forEach((item, i) => (moved.has(i) ? stored : kept).push(item));
  return {kept, stored};
}

function parseGear(value) {
  const items = JSON.parse(value ?? "[]");
  if (!Array.isArray(items)) throw new Error("Invalid equipment storage");
  return items;
}

export function readGear(storage, key) {
  return parseGear(storage.getItem(key));
}

// IndexedDB batches same-turn writes in a single revision-checked transaction.
// On older browsers, shrink first and roll back both sides on quota failure.
export function writeLists(storage, changes) {
  const writes = changes.map(([key, value]) => ({key, inventory:value.inventory, next: JSON.stringify(value), old: storage.getItem(key)}));
  const growth = entry => entry.next.length - (entry.old?.length ?? 0);
  writes.sort((a,b) => growth(a) - growth(b));
  const done = [];
  try {
    for (const entry of writes) {
      if (entry.inventory) writeBag(storage, entry.key, entry.next, entry.inventory);
      else storage.setItem(entry.key, entry.next);
      done.push(entry);
    }
  } catch (error) {
    for (const {key, old} of done.reverse()) {
      if (old === null) storage.removeItem(key);
      else storage.setItem(key, old);
    }
    throw error;
  }
}

// Character reads are frequent. Skip parsing unchanged lists once we know
// they contain no starters. A restored backup is checked by content again.
const starterFree = new WeakMap();
export function returnStoredStarters(storage, keyFor, characters) {
  if (!characters.length) return 0;
  const keys = STORAGE_KEYS.map(keyFor);
  const raw = keys.map(key => storage.getItem(key));
  const checked = starterFree.get(storage);
  if (raw.every((value,i) => value === null || value === checked?.[i])) return 0;
  const lists = raw.map(parseGear);
  if (!lists.some(items => items.some(isStarterGear))) {
    starterFree.set(storage,raw);
    return 0;
  }

  const bagKey = keyFor(BAG);
  const stash = JSON.parse(storage.getItem(bagKey) ?? "null");
  if (!Array.isArray(stash?.inventory)) return 0;
  const owners = new Set(characters.map(hero => hero.id).filter(Boolean));
  const used = wornGear(characters);
  for (const item of stash.inventory) used.add(item.uid);
  // A duplicate in either storage list makes both copies ambiguous.
  const stored = new Set();
  for (const items of lists) for (const item of items) {
    if (stored.has(item.uid)) used.add(item.uid);
    stored.add(item.uid);
  }
  const returned = [], changes = [];
  for (const [index, items] of lists.entries()) {
    const kept = items.filter(item => {
      // Never guess an owner or activate a stale equipment reference.
      if (!isStarterGear(item) || !owners.has(item.owner) || !item.uid || used.has(item.uid)) return true;
      returned.push(item);
      return false;
    });
    if (kept.length !== items.length) changes.push([keys[index],kept]);
  }
  if (!returned.length) return 0;
  // Keep the original owner and item data. No character slots are written.
  const inventory = stash.inventory.concat(returned);
  transferGear(stash.inventory,inventory,returned,"withdraw");
  changes.push([bagKey,{...stash,inventory}]);
  writeLists(storage,changes);
  return returned.length;
}

// Character deletion also removes that character's bound starter pieces.
export function removeBoundGear(storage, keyFor, owner) {
  const changes = [];
  for (const name of STORAGE_KEYS) {
    const key = keyFor(name);
    const items = readGear(storage, key);
    const kept = items.filter(item => item.owner !== owner);
    if (kept.length !== items.length) changes.push([key, kept]);
  }
  writeLists(storage, changes);
}

// Count free slots across both destinations, including the unsplit items
// of a queued legacy account. A sale never frees a slot in the old reserve.
export function gearSpace(storage, keyFor, items, worn) {
  const used = bagCount(items, worn);
  return Math.max(0, BAG_LIMIT + WAREHOUSE_LIMIT - used - readGear(storage,keyFor(WAREHOUSE)).length);
}

export function markOverflow(loot, free) {
  let sold = 0;
  for (const item of loot) {
    if (item.autoSold || starterIds.has(item.id)) continue;
    if (free > 0) free--;
    else { item.autoSold = true; sold++; }
  }
  return sold;
}

export function storeExcess(storage, keyFor, stash, worn, released, migrate = false, keepUpgrades = false) {
  const split = splitBag(stash.inventory, worn, released);
  if (!split) return null;
  const warehouse = readGear(storage, keyFor(WAREHOUSE));
  const n = Math.min(split.stored.length, Math.max(0, WAREHOUSE_LIMIT - warehouse.length));
  // A lease can be admitted mid-run, before the next character-list read.
  if (n < split.stored.length && !migrate && !warehouse.length && !released) {
    const saved = JSON.parse(storage.getItem(keyFor(BAG)) ?? "{}");
    migrate = saved.inventory?.length >= stash.inventory.length;
  }
  // Only a local GM expedition may put already-filtered rewards into Unclaimed.
  // Manual moves, cloud saves and ordinary accounts keep their original limits.
  if (n < split.stored.length && !keepUpgrades && (!migrate || released || STORAGE_KEYS.some(name => storage.getItem(keyFor(name)) !== null))) {
    // Never sell a piece that was already owned (unequip, changing a
    // preset, etc.). The caller rolls back and asks for room first.
    throw new RangeError("Equipment storage full");
  }
  transferGear(stash.inventory, split.kept, split.stored, "overflow");
  const writes = [[keyFor(BAG), {...stash, inventory: split.kept}]];
  if (n) writes.push([keyFor(WAREHOUSE), warehouse.concat(split.stored.slice(0,n))]);
  if (n < split.stored.length) {
    const reserve = readGear(storage, keyFor(RESERVE));
    writes.push([keyFor(RESERVE), reserve.concat(split.stored.slice(n))]);
  }
  writeLists(storage, writes);
  clearGearDraft(stash.inventory);
  stash.inventory.splice(0, stash.inventory.length, ...split.kept);
  return {stored: n, reserved: split.stored.length - n, moved: split.stored};
}
