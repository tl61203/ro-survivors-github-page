// Cuts the monsters of the hunts' picture question out of the game's sprites.
// node scripts/build-battle-quiz.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { PNG } from "pngjs";

// Kinds anyone can name without knowing the game. Each must be told apart at a glance.
const kinds = {poring:"poring",bat:"familiar",skeleton:"skeleton",wolf:"wolf",mushroom:"spore",tree:"willow",
  squirrel:"coco",crab:"vadon",ghost:"whisper",snake:"snake",frog:"toad",fly:"chonchon",cat:"leaf_cat",
  fish:"phen",egg:"peco_egg"};
const sprites = new URL("../ro-survivors-frontend-2026-12-02/assets/sprites/", import.meta.url);
const output = new URL("../server/battle-quiz-art.json", import.meta.url);

function cut(name) {
  const sheet = JSON.parse(readFileSync(new URL(name + ".json", sprites)));
  const png = PNG.sync.read(readFileSync(new URL(name + ".png", sprites)));
  const {idle, walk} = sheet.actions, poses = new Map();
  // The first direction faces the player. A few steps keep one monster from being one picture.
  for (const index of [...idle?.dirs[0] ?? [], ...walk?.dirs[0] ?? []]) {
    const [x, y, w, h] = sheet.frames[index];
    poses.set([x, y, w, h].join(), {x, y, w, h});
  }
  const all = [...poses.values()], step = Math.max(1, all.length / 4);
  return Array.from({length:Math.min(4, all.length)}, (_, i) => all[Math.floor(i * step)]).map(({x, y, w, h}) => {
    const pixels = Buffer.alloc(w * h * 4);
    for (let row = 0; row < h; row++) png.data.copy(pixels, row * w * 4, ((y + row) * png.width + x) * 4, ((y + row) * png.width + x + w) * 4);
    return [w, h, deflateSync(pixels, {level:9}).toString("base64")];
  });
}

const text = JSON.stringify(Object.fromEntries(Object.entries(kinds).map(([kind, name]) => [kind, cut(name)]))).replaceAll('],"', '],\n"') + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== text) { console.error("server/battle-quiz-art.json is out of date"); process.exit(1); }
} else writeFileSync(output, text);
