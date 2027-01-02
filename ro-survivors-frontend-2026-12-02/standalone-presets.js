import { progressStorage } from "./save-storage.js";
import { saveKey, savePrefix } from "./save-slots.js";

// Each character carries its own presets. Older versions reject a save with an
// unknown entry, but load and write back unknown fields of a character.
const ROSTER = "ro-survivors.characters.v1";
// Before cloud presets, each browser kept v1 arrays by character outside the save.
const OLD = "ro-survivors.presets.v1";
export const STANDALONE_PRESET_SLOTS = 5;
const validSlot = slot => Number.isInteger(slot) && slot >= 0 && slot < STANDALONE_PRESET_SLOTS;

export function standalonePresetHelp(tr, unreadable = false) {
  if (unreadable) return tr(
    "No se pudieron leer los presets de este navegador.",
    "Could not read presets from this browser.",
    "無法讀取此瀏覽器的預設組合。",
    "Não foi possível ler os presets deste navegador.",
    "このブラウザーのプリセットを読み込めませんでした。"
  );
  const n = STANDALONE_PRESET_SLOTS;
  return tr(
    `Guarda hasta ${n} presets por personaje. Con la sesión iniciada se guardan en la nube y te siguen a otros dispositivos. Recupera gratis tus atributos, especializaciones, talentos, sellos de habilidades, equipo con cartas, cosméticos, tinte y mascota.`,
    `Save up to ${n} presets per character. When signed in, they are saved to the cloud and follow you to other devices. Restore stats, specializations, talents, skill seals, gear with cards, cosmetics, dye and pet for free.`,
    `每個角色可儲存 ${n} 組預設組合，免費換回素質、專精、天賦、技能封印、裝備與卡片、外觀、染色及寵物。登入後會存到雲端，換裝置也能使用。`,
    `Salve até ${n} presets por personagem. Com a sessão iniciada, eles ficam na nuvem e acompanham você em outros dispositivos. Restaure grátis atributos, especializações, talentos, selos de habilidades, equipamento com cartas, cosméticos, tintura e mascote.`,
    `キャラクターごとに${n}つのプリセットを保存できます。ログイン中はクラウドに保存され、他の端末でも使えます。ステータス、専門化、タレント、スキル封印、カード付き装備、コスチューム、染料、ペットを無料で戻せます。`
  );
}

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isStat = value => value == null || Number.isFinite(value);

// Presets can now arrive in an imported save. The window prints these fields.
function validPreset(data) {
  return data?.v === 1
    && (data.s === undefined || Array.isArray(data.s) && data.s.every(isStat))
    && (data.t === undefined || isRecord(data.t) && Object.values(data.t).every(isStat))
    && (data.e === undefined || isRecord(data.e)
      && Object.values(data.e).every(gear => Array.isArray(gear) && Number.isFinite(gear[1])))
    && (data.p == null || typeof data.p === "string" && !/[<>"'&]/.test(data.p));
}

function entries(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(entry => validSlot(entry?.slot) && validPreset(entry.data)
    && (entry.name == null || typeof entry.name === "string"));
}

// Presets already in the save stay in place. The old browser copy takes its own
// slot if that is free, otherwise the first free one. The save time identifies
// a preset that was merged before.
function merge(saved, old) {
  const list = entries(saved);
  for (const entry of entries(old)) {
    if (list.some(other => other.at === entry.at)) continue;
    const free = slot => !list.some(other => other.slot === slot);
    const slot = [entry.slot, ...Array(STANDALONE_PRESET_SLOTS).keys()].find(free);
    if (slot === undefined) break;
    list.push({ ...entry, slot });
  }
  return list.sort((a, b) => a.slot - b.slot);
}

const moved = new Set();
function oldPresets(keyFor) {
  function parse() {
    const all = JSON.parse(localStorage.getItem(keyFor(OLD)) ?? "{}");
    if (!isRecord(all)) throw new Error("Invalid preset store");
    return all;
  }
  const mark = id => keyFor(OLD) + ":" + id;
  return {
    read: () => Object.fromEntries(Object.entries(parse()).filter(([id]) => !moved.has(mark(id)))),
    // The character must be on disk first. Ignore the old copy from here on,
    // so a slot cleared in the meantime does not come back.
    drop(ids) {
      const key = keyFor(OLD);
      if (!ids.length || localStorage.getItem(key) === null) return;
      for (const id of ids) moved.add(mark(id));
      Promise.resolve(progressStorage.flush?.()).then(() => {
        const rest = JSON.parse(localStorage.getItem(key) ?? "{}");
        for (const id of ids) delete rest[id];
        if (Object.keys(rest).length) localStorage.setItem(key, JSON.stringify(rest));
        else localStorage.removeItem(key);
      }).catch(error => console.warn("Move presets", error));
    }
  };
}

// Call this only once the identity's cloud save is settled. Presets written
// earlier would be replaced with the rest of the save by a cloud restore.
export function moveOldPresets(prefix = savePrefix()) {
  const keyFor = key => prefix + key;
  try {
    createStandalonePresets(progressStorage, keyFor, oldPresets(keyFor)).moveOld();
  } catch (error) {
    // A damaged copy stays where it is.
    console.warn("Move presets", error);
  }
}

export const eraseOldPresets = () => localStorage.removeItem(saveKey(OLD));

// A save from before cloud presets says nothing about them. Importing or
// restoring one keeps the presets of the characters it contains. An empty list
// means that they were cleared.
export function keepPresets(data, previous) {
  const presets = new Map();
  try {
    for (const hero of JSON.parse(previous.get(ROSTER) ?? "[]")) {
      if (entries(hero.presets).length) presets.set(hero.id, hero.presets);
    }
  } catch { return data; }
  const keeps = hero => hero.presets === undefined && presets.has(hero.id);
  if (!data[ROSTER].some(keeps)) return data;
  return { ...data, [ROSTER]: data[ROSTER].map(hero => keeps(hero) ? { ...hero, presets: presets.get(hero.id) } : hero) };
}

export function createStandalonePresets(storage, keyFor, old = oldPresets(saveKey)) {
  // Resolve the active save namespace on each operation. Never replace a
  // damaged or inaccessible roster with an empty one on the next write.
  function read() {
    const roster = JSON.parse(storage.getItem(keyFor(ROSTER)) ?? "[]");
    if (!Array.isArray(roster)) throw new Error("Invalid characters");
    return roster;
  }
  const write = roster => storage.setItem(keyFor(ROSTER), JSON.stringify(roster));
  const list = (hero, before) => hero ? merge(hero.presets, before[hero.id]) : [];

  function update(id, slot, change) {
    if (!validSlot(slot)) throw new RangeError("Invalid preset slot");
    const roster = read();
    const hero = roster.find(hero => hero?.id === id);
    if (!hero) throw new Error("Missing character");
    const saved = list(hero, old.read());
    const next = change(saved.find(entry => entry.slot === slot));
    const rest = saved.filter(entry => entry.slot !== slot);
    if (next) rest.push(next);
    hero.presets = rest.sort((a, b) => a.slot - b.slot);
    write(roster);
    old.drop([id]);
  }

  return {
    list: id => list(read().find(hero => hero?.id === id), old.read()),
    save(id, slot, data) {
      update(id, slot, current => data && {
        slot, at: Date.now(), ...(current?.name ? { name: current.name } : {}), data
      });
    },
    rename(id, slot, text) {
      const name = text.trim().slice(0, 20) || null;
      update(id, slot, current => {
        if (!current) throw new Error("Missing preset");
        if (name) current.name = name;
        else delete current.name;
        return current;
      });
      return name;
    },
    // Deleting a character removes its presets too. Only old copies are left.
    forget: id => old.drop([id]),
    reset: () => old.drop(Object.keys(old.read())),
    moveOld() {
      const before = old.read();
      if (!Object.keys(before).length) return;
      const roster = read();
      const heroes = roster.filter(hero => entries(before[hero?.id]).length);
      for (const hero of heroes) hero.presets = list(hero, before);
      if (heroes.length) write(roster);
      old.drop(heroes.map(hero => hero.id));
    }
  };
}
