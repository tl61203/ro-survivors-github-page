// Numbers an administrator can change while the service is running. A change is
// written down before it applies, and the last one is in force again after a restart.
import { openCommands } from "./guild-war-settings.mjs";

// label: how the log names these settings.
// defaults, limits: the same keys, whole numbers, limits as [lowest, highest].
// check: what the limits alone cannot say.
// file: where to keep the changes, or null to keep them until the service stops.
export function createLiveSettings({ label, defaults, limits, check = () => true, file = null, now = Date.now, log = () => {} }) {
  const keys = Object.keys(defaults);
  const valid = rules => !!rules && typeof rules === "object" && Object.keys(rules).length === keys.length &&
    keys.every(key => Number.isInteger(rules[key]) && rules[key] >= limits[key][0] && rules[key] <= limits[key][1]) && check(rules);
  // Entries from before a rule existed: it had its starting value.
  const complete = rules => ({ ...defaults, ...rules });
  let rules = defaults, version = 0, journal = null, failed = false;
  if (file) try {
    journal = openCommands(file);
    const [last] = journal.recent();
    if (last) {
      version = Number(last.id);
      if (valid(complete(last.rules))) rules = Object.freeze(complete(last.rules));
      else log(`${label} settings are not valid, using the starting values`);
    }
  } catch (error) { failed = true; log(`${label} settings unavailable: ${error.message}`); }
  return {
    get rules() { return rules; },
    // request: {mode: "read"} or {mode: "now", version, rules}. version is the one the
    // administrator was looking at, so two of them cannot overwrite each other. An admin
    // page from before a rule existed does not send it, and it stays what it is.
    manage(actor, request = {}) {
      if (!actor) return { error: "denied" };
      if (failed) return { error: "unavailable" };
      try {
        if (request.mode !== "read") {
          const wanted = request.rules && typeof request.rules === "object" ? { ...rules, ...request.rules } : null;
          if (request.mode !== "now" || !valid(wanted)) return { error: "invalid" };
          if (request.version !== version) return { error: "changed" };
          if (keys.some(key => wanted[key] !== rules[key])) {
            const next = Object.freeze(Object.fromEntries(keys.map(key => [key, wanted[key]])));
            version = Number((journal ??= openCommands(null)).record(actor, now(), { mode: "now", rules: next }, rules).id);
            rules = next;
          }
        }
        return { version, now: now(), rules, defaults, limits,
          history: (journal?.recent() ?? []).map(({ id, actor, at, rules, prior }) => ({ id: Number(id), actor, at, rules: complete(rules), prior: complete(prior) })) };
      } catch (error) { log(`${label} settings save failed: ${error.message}`); return { error: "unavailable" }; }
    },
    valid,
    close() { journal?.close(); journal = null; },
  };
}
