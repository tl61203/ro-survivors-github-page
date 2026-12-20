import {rmSync} from "node:fs";
import {dirname} from "node:path";
import {createGuildWar as openGuildWar} from "../../server/guild-war.mjs";
import {createLedger as openLedger} from "./guild-war-ledger.mjs";

// Restart tests can keep several connections to the same journal. Release
// them all before deleting the temporary directory on Windows, without
// saving stale state over the newest instance.
const arenas = new Map();
function track(arena, file) {
  if (!file) return arena;
  arenas.set(arena, file);
  const close = arena.close.bind(arena);
  arena.close = (...args) => {
    try { close(...args); } finally { arenas.delete(arena); }
  };
  return arena;
}

export function createLedger(options = {}, live = false) {
  return track(openLedger(options, live), options.file);
}

export function createGuildWar(options = {}) {
  return track(openGuildWar(options), options.file);
}

export function cleanupArenaFiles(dir) {
  for (const [arena, file] of arenas) {
    if (dirname(file) === dir) arena.close({saveJournal: false});
  }
  rmSync(dir, {recursive: true, force: true});
}
