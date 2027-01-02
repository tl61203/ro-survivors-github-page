// What an administrator can change in the PK arena while it is running.
// The starting values are the guild war's own.
import { defaults as WAR, limits as WAR_LIMITS } from "./guild-war-settings.mjs";
import { createLiveSettings } from "./live-settings.mjs";

const COMBAT = ["pvp", "pvpBurst", "pvpRefill", "respawn", "respawnStep", "respawnMax"];
export const pkDefaults = Object.freeze({ ...Object.fromEntries(COMBAT.map(key => [key, WAR[key]])),
  perAddress: 8,                        // players from one network at the same time
  openFrom: 1230, openUntil: 1380 });   // the public rooms: 20:30 to 23:00 in Taiwan, see pkHours()
export const pkLimits = Object.freeze({ ...Object.fromEntries(COMBAT.map(key => [key, WAR_LIMITS[key]])),
  pvp: [1, 100], perAddress: [1, 320], openFrom: [0, 1439], openUntil: [0, 1439] });

export function createPkSettings(options = {}) {
  const settings = createLiveSettings({ label: "PK arena", defaults: pkDefaults, limits: pkLimits,
    check: rules => rules.respawn <= rules.respawnMax, ...options });
  return {
    get rules() { return settings.rules; },
    respawnMs: defeats => 1000 * Math.min(settings.rules.respawnMax, settings.rules.respawn + settings.rules.respawnStep * Math.max(0, defeats - 1)),
    manage: settings.manage,
    close: settings.close,
  };
}
