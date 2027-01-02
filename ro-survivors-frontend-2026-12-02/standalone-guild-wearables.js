import { walkingAnkles } from "./standalone-guild-ankles.js";

// A costume owns only the layers passed to the renderer. The character's real
// equipment, original animation clock, hit timing and rental stats stay intact.
const hammerJobs = new Set([
  "swordsman", "knight", "crusader", "lord_knight", "paladin",
  "acolyte", "priest", "monk", "high_priest", "champion",
  "merchant", "blacksmith", "alchemist", "whitesmith", "creator",
]);

export function canHoldGuildHammer(job) {
  return typeof job === "string" && hammerJobs.has(job.replace(/_peco$/, ""));
}

const hammers = new WeakMap(), boots = new WeakMap(), belts = new WeakMap();
function cached(cache, sheet, build) {
  if (!cache.has(sheet)) cache.set(sheet, build());
  return cache.get(sheet);
}

function surface(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", {willReadFrequently:true});
}

function plainHammer(sheet) {
  // The weapon's cyan lightning is baked into its indexed sprites. Strip it
  // and the adjoining white sparks only from the private rental texture.
  const c = surface(sheet.canvas.width, sheet.canvas.height);
  c.drawImage(sheet.canvas,0,0);
  const image = c.getImageData(0,0,c.canvas.width,c.canvas.height);
  const data = image.data, stride = image.width * 4;
  const offsets = [-4,4,-stride,stride,-stride-4,-stride+4,stride-4,stride+4];
  const remove = [];
  for (let j = 0; j < data.length; j += 4) {
    if (!data[j+3]) continue;
    const cyan = data[j] < 180 && data[j+1] > 172 && data[j+2] > 179 && data[j+1] - data[j] > 45;
    const spark = data[j] === 237 && data[j+1] === 237 && data[j+2] === 255;
    if (cyan || spark) {
      data[j+3] = 0;
      remove.push(j);
    }
  }
  // The thin white branches can be several pixels long. Keep the white
  // reflections inside the metal, which aren't connected to a spark.
  for (const j of remove) {
    for (const offset of offsets) {
      const k = j + offset;
      if (data[k+3] && data[k] === 255 && data[k+1] === 255 && data[k+2] === 255) {
        data[k+3] = 0;
        remove.push(k);
      }
    }
  }
  c.putImageData(image,0,0);
  const frames = sheet.frames.map(({x,y,w,h,ox,oy}) => [x,y,w,h,ox,oy]);
  return new sheet.constructor(c.canvas,{frames,actions:sheet.actions});
}

function hammerPose(sprite, index, compose) {
  const {base, parts, swing} = this;
  if (sprite.sheets !== base || !parts) return;
  const {actionName,dir,headDir,cartAhead} = sprite;
  const action = actionName === "idle" ? "ready" : actionName.startsWith("attack") ? swing : actionName;
  const sequence = parts.body.action(action);
  if (action === "ready") index = Math.floor(sprite.time / sequence.delay);
  else if (action !== actionName) {
    const original = base.body.action(actionName).dirs[dir];
    index = Math.floor(index * sequence.dirs[dir].length / original.length);
  }
  const pose = compose(parts,action,dir,index,headDir,cartAhead);
  // Male monk and champion lack rear ready frames. Reuse the first visible
  // grip from their own swing, aligned with the same shoulder.
  if (action === "ready" && !pose.layers.some(layer => layer.role === "weapon")) {
    const grip = parts.weapon.actions[swing]?.dirs[dir].find(([id]) => id >= 0);
    if (grip) {
      const [,x,y] = sequence.dirs[dir][index % sequence.dirs[dir].length];
      pose.layers.push({role:"weapon",sheet:parts.weapon,frame:grip[0],x:x-grip[1],y:y-grip[2]});
    }
  }
  return pose;
}

function bodyPose(sprite,index,compose) {
  if (this.base !== sprite.sheets || !this.parts) return;
  return compose(this.parts,sprite.actionName,sprite.dir,index,sprite.headDir,sprite.cartAhead);
}

// Called for both the local actor and South Gate peers. A late weapon fetch
// may finish after a recall, a job change, or a different rental.
export function syncGuildOutfit(sprite, item, loadHammer, loadHelmet) {
  const base = sprite.sheets;
  const next = (item === 2410 && canShowBoots(base)) || item === 2629 || (item === 5022 && base.headTopId !== 5022 && loadHelmet) ||
    (item === 1530 && canHoldGuildHammer(base.bodyJob)) ? item : undefined;
  const previous = sprite.guildOutfit;
  if (previous?.item === next && (!previous || previous.base === base)) return;
  sprite.guildOutfit = undefined;
  if (previous) sprite.refresh();
  if (!next) return;
  const outfit = {base, item:next, pose:next === 1530 ? hammerPose : bodyPose};
  sprite.guildOutfit = outfit;
  if (next === 1530) {
    outfit.loading = loadGuildHammer(sprite,outfit,loadHammer);
  } else if (next === 5022) {
    outfit.loading = loadGuildHelmet(sprite,outfit,loadHelmet);
  } else {
    const body = cached(next === 2410 ? boots : belts, base.body,
      () => dressBody(base,next));
    outfit.parts = {...base,body};
    sprite.refresh();
  }
}

// Battle overlays leave the ordinary equipment and the combat kit intact.
// Town sheets can already contain the helm, and must not draw a second one.
async function loadGuildHelmet(sprite,outfit,loadHelmet) {
  const {base}=outfit;
  let helmet;
  try { helmet=await loadHelmet(base.gender); } catch { return; }
  if (!helmet || sprite.destroyed || sprite.guildOutfit!==outfit || sprite.sheets!==base) return;
  outfit.parts={...base,headgear:[base.headLow,helmet].filter(Boolean)};
  sprite.refresh();
}

async function loadGuildHammer(sprite,outfit,loadHammer) {
  const {base} = outfit;
  let sheet;
  try {
    sheet = await loadHammer(base.bodyJob,base.gender);
  } catch {
    // Leave the equipped weapon visible if the optional texture is unavailable.
    return;
  }
  if (!sheet || sprite.destroyed || sprite.guildOutfit !== outfit || sprite.sheets !== base) return;
  const weapon = cached(hammers,sheet,() => plainHammer(sheet));
  outfit.swing = weapon.actions.attack2.dirs.some(dir => dir.some(([id]) => id >= 0)) ? "attack2" : "attack3";
  outfit.parts = {...base,weapon};
  sprite.refresh();
}

// A few poses reuse a body frame for opposite facings, e.g. the male
// rogue's ready stance. Split just those frames in the boot sheet. Keep
// the original motion, head offsets and all shared sheet data untouched.
function outfitFrames(body,boots) {
  const sources = body.frames.map((_,id) => id);
  const poses = [], opposite = new Map();
  const actions = {...body.actions};
  for (const [action,sequence] of Object.entries(body.actions)) {
    if (action === "dead" || action.startsWith("freeze")) continue;
    const {dirs} = sequence;
    const paired = dirs[0][0][0] === dirs[1][0][0];
    for (const [i,steps] of dirs.entries()) {
      const dir = paired ? (i|1) : i;
      for (const [step,[frame,x,y]] of steps.entries()) {
        let id = frame;
        if (boots && poses[frame] && (poses[frame].dir > 4) !== (dir > 4)) {
          if (!opposite.has(frame)) opposite.set(frame,sources.push(frame)-1);
          id = opposite.get(frame);
          if (actions[action] === sequence) {
            actions[action] = {...sequence,dirs:dirs.map(steps => steps.slice())};
          }
          actions[action].dirs[i][step] = [id,x,y];
        }
        poses[id] ??= {action,dir,x,y,step};
      }
    }
  }
  return {sources,poses,actions};
}

// Pack the existing frames into a private sheet. Leave room outside each
// silhouette for the little feathers. Never write into a shared body palette.
function dressBody({body,bodyJob,gender},item) {
  const pad = item === 2410 ? 11 : 0;
  const width = Math.max(1024,body.canvas.width);
  let left = 0, top = 0, height = 0;
  const {sources,poses,actions} = outfitFrames(body,item === 2410);
  const frames = sources.map(source => {
    let {w,h,ox,oy} = body.frames[source];
    w += 2*pad;
    if (left + w > width) { left = 0; top = height; }
    const frame = [left,top,w,h,ox+pad,oy];
    left += w+1;
    height = Math.max(height,top+h+1);
    return frame;
  });
  const c = surface(width,height);
  const ankles = mountedBoots[bodyJob]?.[gender];
  const walkAnchors = [];
  function beginFrame([x,y,w,h,ox,oy]) {
    c.save();
    c.beginPath();
    c.rect(x,y,w,h);
    c.clip();
    c.translate(x+ox,y+oy);
  }
  for (const [id,source] of sources.entries()) {
    const f = body.frames[source];
    const [x,y,,,ox,oy] = frames[id];
    c.drawImage(body.canvas,f.x,f.y,f.w,f.h,x+pad,y,f.w,f.h);
    if (!poses[id]) continue;
    beginFrame(frames[id]);
    if (item === 2629) belt(c,poses[id],gender);
    else if (ankles) stirrups(c,body,ankles,source,poses[id],x+ox,y+oy);
    else {
      const anchors = fitBoots(c,body,x+pad,y,source,poses[id],bodyJob,gender);
      if (anchors) walkAnchors[id] = anchors;
    }
    c.restore();
  }
  // Decide for a whole direction after fitting the visible boots. A covered
  // ankle in one stride must not suppress wings in other directions.
  if (walkAnchors.length) {
    for (const steps of actions.walk.dirs) {
      const count = walkAnchors[steps[0][0]]?.length;
      if (!count || !steps.every(([id]) => walkAnchors[id]?.length === count)) continue;
      for (const [id] of steps) {
        beginFrame(frames[id]);
        for (const point of walkAnchors[id]) wing(c,...point);
        c.restore();
      }
    }
  }
  return new body.constructor(c.canvas,{frames,actions});
}

const colors = {
  k:"#473342", c:"#c67b39", b:"#834634", g:"#f9b64d", w:"#fffdf9", s:"#b5cee1", n:"#829bb9",
  d:"#525c7d", a:"#dfedff", v:"#315893", t:"#2d9bd0", u:"#6cf2fb", h:"#ffdda4",
  B:"#593039", D:"#874330", H:"#b36b42", G:"#edab5d", I:"#ffdb81", L:"#fff3bc",
  C:"#fff8e9", J:"#c5644a", W:"#fffef1", Y:"#fff494", O:"#ffdf72", P:"#fff5bd",
};

function stamp(c,x,y,rows,side=1) {
  rows.forEach((row,j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === " ") continue;
      c.fillStyle = colors[row[i]];
      c.fillRect(x+i*side,y+j,1,1);
    }
  });
}

const buckle = ["    BBB    ","BBBGLWIGBBB","IHHYBBBOHGI","GHJICGHDJHG"," BHGIPIGDB ","    BBB    "];
const band = ["  BBBBBBB  ","BHIHGHIGHHB","GHBHBBBHGHG"," BHHGHGHHB ","    BBB    "];

function goldLight(c,x,y,w,h,color,alpha,halo=false) {
  c.save();
  c.translate(x,y);
  c.scale(w,h);
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = alpha;
  const light = c.createRadialGradient(0,0,0,0,0,1);
  const stops = halo ? [[0,0],[.1,.1],[.31,.88],[.55,.49],[.8,.1],[1,0]]
    : [[0,1],[.18,.86],[.4,.56],[.62,.26],[.8,.09],[1,0]];
  for (const [r,a] of stops) light.addColorStop(r,"rgba("+color+","+a+")");
  c.fillStyle = light;
  c.fillRect(-1,-1,2,2);
  c.restore();
}

function belt(c,{action,dir,x,y},gender) {
  const rear = dir >= 3 && dir <= 5, profile = dir === 2 || dir === 6;
  const sign = dir > 4 ? 1 : -1;
  const turn = dir === 0 || dir === 4 ? 0 : sign;
  const neckX = rear ? x + (dir === 5 ? 12 : -12) : x;
  const neckY = rear ? y + 16 : y;
  const crouching = action === "sit";
  const offset = crouching ? 14 : gender === "f" ? 18 : 19;
  const anchorX = Math.round(neckX * (action === "idle" ? 1 : .72)) + (profile ? turn*2 : 0);
  const anchorY = neckY + offset;
  c.translate(anchorX,anchorY);
  if (rear) {
    stamp(c,-5,-2,band);
    return;
  }
  if (profile) c.scale(sign*.57,1);
  stamp(c,-5,-3,buckle);
  goldLight(c,.5,-.4,12,8,"255,136,18",.46);
  for (const dx of [-2.1,3.1]) goldLight(c,dx,-.7,4.9,2.5,"255,173,43",.48);
  goldLight(c,0,-1.6,3,2.6,"255,228,122",.48);
  goldLight(c,.5,-.4,20,12,"255,144,22",.225,true);
  goldLight(c,.5,-.4,15.2,6,"255,191,44",.105,true);
}

const feathers = [
  "        dd",
  "       dwnd",
  "      dwan",
  "     dwasd",
  "   ddwasndd",
  "  dawasndwd",
  " dwwasdwasd",
  " dwaadwasn",
  "dwaanaasdd",
  "dwandsddwd",
  "dssnssasn",
  " dnsnsnd",
  "  dndd",
];
const clasp = ["  kk  "," bgck ","kgutbk","kctvbk"," bgbk ","  kk  "];
// Left cuff, right cuff and split between feet for the base male swordsman.
// Only stationary poses specify anchors here. Walks use per-step ankle positions.
const swordsmanBoots = {
  0: [-14,-9,0,[-9,-11,-1],[11,-2,1]],
  1: [-15,-9,-3,[5,-2,1]],
  2: [-10,-12,0,[-2,-2,1]],
  4: [-13,-6,-1,[-10,-7,-1],[9,2,1]],
  6: [-12,-10,0,[1,-2,-1]],
  8: [-11,-7,0],
  9: [-13,-9,0],
  10: [-12,-7,0],
  11: [-8,-8,0],
  12: [-7,-11,0],
  13: [-9,-13,0],
  14: [-7,-12,0],
  15: [-8,-8,0],
  24: [-9,-9,0],
  25: [-10,-9,-3],
  26: [-12,-9,0],
  27: [-7,-10,-3],
  28: [-9,-13,0],
  29: [-11,-15,3],
  30: [-9,-14,0],
  31: [-10,-13,0],
};
const enamel = {
  0xffdebf:0xffffff, 0xebc4a8:0xfffdf7, 0xd7aa91:0xfffbee, 0xc3907a:0xfdf6e5,
  0xae7662:0xebe5e3, 0x8e5e4b:0xe1d8d7, 0x6e4634:0xa59cae, 0x4e2e1c:0x5d5162,
  0xb8a39b:0x7a87a0, 0x85676b:0x51516b, 0xcab7af:0xaac6de, 0xeedfd7:0xf3eeeb,
  0x543640:0x38354d, 0x5c253b:0x372c40
};

// For other palettes keep the original sprite's folds and shading.
function silver(data,i,leather) {
  const rgb = data[i] << 16 | data[i+1] << 8 | data[i+2];
  const value = (data[i]*3 + data[i+1]*6 + data[i+2]) / 10;
  let dye;
  if (leather === "mage_m") {
    // The palette mask already excludes the dark outline.
    dye = value < 80 ? 0xaac6de : 0xf3eeeb;
  } else if (leather === "wizard_f") {
    // The sheet alternates light and dark leather mid-stride. Compress
    // the highlights so a raised toe doesn't flash white.
    dye = value < 65 ? 0x45425a : value < 95 ? 0x8996b0 :
      value < 125 ? 0xa8b7cd : value < 165 ? 0xc0cfe1 : 0xd6e2f1;
  } else {
    dye = enamel[rgb] ?? (value < 48 ? 0x373349 : value < 73 ? 0x595775 :
      value < 95 ? 0x868aa8 : value < 125 ? 0xb2bfd7 : value < 150 ? 0xd2e0f3 :
      value < 185 ? 0xe9f0fa : value < 215 ? 0xf8fbff : 0xfffbed);
  }
  data[i] = dye >> 16;
  data[i+1] = dye >> 8 & 255;
  data[i+2] = dye & 255;
}

function wing(c,x,y,side) {
  stamp(c,x-side,y-12,feathers,side);
  stamp(c,x-3*side,y-3,clasp,side);
}

// Crusaders and Paladins ride with their boots hidden. Only mounted bodies
// with visible heels have anchors. The rental and footsteps are independent.
function canShowBoots({bodyJob,gender}) {
  return !bodyJob.endsWith("_peco") || !!mountedBoots[bodyJob]?.[gender];
}

// Body-frame coordinates [ankleX, ankleY, optional second ankleX].
const mountedBoots = {
  knight_peco: {
    f: {
      0:[12,-30,-16], 1:[-8,-29], 2:[-17,-32], 3:[-16,-36],
      8:[12,-26,-16], 9:[13,-25,-17], 10:[12,-26,-16], 11:[13,-25,-17], 12:[-4,-22], 13:[-4,-21],
      14:[-4,-22], 15:[-4,-21], 16:[-11,-26], 17:[-11,-25], 18:[-11,-26], 19:[-11,-25],
      20:[-14,-28], 21:[-14,-27], 22:[-14,-28], 23:[-14,-27],
      40:[12,-13,-16], 41:[-7,-12], 42:[-16,-17], 43:[-19,-21],
      48:[-2,-32], 49:[-10,-14], 50:[-18,-32], 51:[-22,-23],
      56:[-3,-32], 57:[-3,-33], 58:[-2,-33], 59:[-2,-34], 60:[-2,-33], 61:[-3,-32],
      62:[-13,-34], 63:[-13,-35], 64:[-13,-36], 65:[-13,-37],
      76:[6,-35], 77:[6,-34], 78:[-3,-30], 79:[-10,-19], 80:[-10,-19], 81:[-7,-28],
      82:[-6,-27], 83:[-18,-29], 84:[-27,-26], 85:[-27,-26],
      96:[0,-32], 97:[1,-39], 98:[-14,-34], 99:[-8,-34],
      113:[8,-34], 114:[8,-34], 115:[-6,-29], 116:[-18,-17], 117:[-18,-17], 118:[-18,-17],
      119:[-7,-29], 120:[-14,-30], 121:[-29,-28], 122:[-29,-28], 123:[-29,-28],
    },
    m: {
      0:[15,-33,-18], 1:[2,-34], 2:[-6,-36], 3:[-15,-36],
      8:[15,-30,-19], 9:[15,-29,-19], 10:[15,-30,-19], 11:[15,-29,-19], 12:[3,-32], 13:[3,-31],
      14:[3,-32], 15:[3,-31], 16:[-5,-32], 17:[-6,-31], 18:[-6,-31], 19:[-5,-31],
      20:[-17,-34], 21:[-18,-34], 22:[-18,-33], 23:[-17,-33],
      40:[15,-16,-18], 41:[-3,-18], 42:[-11,-21], 43:[-20,-27],
      45:[19,-23], 46:[10,-17], 47:[2,-16], 48:[2,-32], 49:[-6,-15], 50:[-18,-36],
      51:[-23,-27],
      56:[1,-32], 57:[1,-33], 58:[2,-33], 59:[2,-34], 60:[2,-32], 61:[-15,-38],
      62:[-16,-37], 63:[-16,-38], 64:[-16,-39], 65:[-16,-38],
      76:[-3,-34], 77:[-3,-35], 78:[-13,-34], 79:[-23,-20], 80:[-23,-20], 81:[-14,-37],
      82:[-13,-36], 83:[-19,-35], 84:[-27,-32], 85:[-27,-32],
      96:[4,-32], 97:[-2,-37], 98:[-14,-38], 99:[-11,-41],
      112:[-1,-33], 113:[-1,-34], 114:[-1,-34], 115:[-11,-33], 116:[-22,-19], 117:[-22,-19],
      118:[-22,-19], 119:[-29,-34], 120:[-29,-34], 121:[-29,-33],
    },
  },
  lord_knight_peco: {
    f: {
      0:[12,-22,-16], 1:[-7,-22], 2:[-17,-28], 3:[-18,-35],
      8:[16,-17,-19], 9:[16,-16,-19], 10:[15,-17,-20], 11:[15,-16,-20], 12:[-3,-20], 13:[-3,-19],
      14:[-3,-20], 15:[-3,-19], 16:[-15,-20], 17:[-15,-19], 18:[-15,-20], 19:[-15,-19],
      20:[-22,-25], 21:[-22,-24], 22:[-22,-25], 23:[-22,-24],
      40:[12,-8,-16], 41:[-7,-8], 42:[-17,-14], 43:[-18,-21],
      48:[-7,-15], 49:[-7,-1], 50:[-19,-30], 51:[-19,-16],
      56:[4,-31], 57:[4,-32], 58:[5,-32], 59:[4,-33], 60:[5,-32], 61:[5,-31],
      62:[-8,-34], 63:[-9,-35], 64:[-9,-36], 65:[-9,-37],
      76:[-1,-31], 77:[-1,-31], 78:[-11,-30], 79:[-22,-17], 80:[-22,-16], 81:[-19,-43],
      82:[-19,-43], 83:[-25,-41], 84:[-34,-41], 85:[-34,-40],
      96:[-3,-20], 97:[-12,-22], 98:[-20,-35], 99:[-17,-37],
      112:[-1,-31], 113:[-22,-16], 114:[-10,-36], 115:[-10,-36], 116:[-16,-34], 117:[-28,-39],
      118:[-28,-38], 119:[-28,-38],
    },
    m: {
      0:[15,-19,-19], 1:[3,-17], 2:[-5,-20], 3:[-15,-26],
      8:[15,-26,-19], 9:[15,-25,-19], 10:[15,-26,-19], 11:[15,-25,-19], 12:[4,-25], 13:[4,-24],
      14:[4,-25], 15:[4,-24], 16:[-4,-28], 17:[-4,-27], 18:[-4,-28], 19:[-4,-27],
      20:[-17,-33], 21:[-17,-32], 22:[-17,-33], 23:[-17,-32],
      40:[15,-10,-19], 41:[3,-8], 42:[-5,-11], 43:[-15,-17],
      48:[3,-32], 49:[3,-23], 50:[-15,-36], 51:[-15,-27],
      56:[2,-32], 57:[2,-33], 58:[3,-33], 59:[3,-34], 60:[3,-33], 61:[3,-32],
      62:[-11,-37], 63:[-12,-36], 64:[-12,-37], 65:[-11,-38], 66:[-11,-36],
      78:[-2,-34], 79:[-2,-35], 80:[-12,-34], 81:[-25,-19], 82:[-24,-19], 83:[-14,-31],
      84:[-11,-34], 85:[-18,-29], 86:[-29,-30], 87:[-28,-30],
      98:[3,-35], 99:[-3,-40], 100:[-17,-40], 101:[-14,-43],
      115:[-1,-31], 116:[-1,-32], 117:[-1,-32], 118:[-11,-31], 119:[-22,-17], 120:[-22,-17],
      121:[-22,-17], 122:[-14,-30], 123:[-12,-33], 124:[-19,-28], 125:[-28,-31], 126:[-28,-31],
      127:[-28,-30],
    },
  },
};

function marked(mask,pixel) {
  return mask[pixel >> 3] & (1 << (pixel & 7));
}

// Work in the original body frame. The mount, reins and saddle use the
// upper palette indices even when their RGB values match the rider's.
function silverStirrup(c,body,f,ox,oy,x,y,side,front) {
  if (!body.bootMask) return;
  const left = Math.max(-f.ox, x-(front ? 8 : side===1 ? 18 : 6));
  const top = Math.max(-f.oy, y-6);
  const w = Math.min(f.w-f.ox, x+(front ? 8 : side===1 ? 6 : 18)+1)-left;
  const h = Math.min(f.h-f.oy, y+(front ? 14 : 11))-top;
  if (w <= 0 || h <= 0) return;
  const image = c.getImageData(ox+left,oy+top,w,h);
  for (let j=0; j<h; j++) {
    const row = (f.y+f.oy+top+j)*body.canvas.width+f.x+f.ox+left;
    for (let i=0; i<w; i++) {
      if (marked(body.bootMask,row+i)) silver(image.data,(j*w+i)*4);
    }
  }
  c.putImageData(image,ox+left,oy+top);
}

function stirrups(c,body,ankles,id,{action,dir,step},ox,oy) {
  // Right-facing frames mirror their opposite, except for the male knight's
  // seated poses. Those frames have their own entries.
  const mirror = dir > 4 && !ankles[id];
  const frame = mirror ? body.actions[action].dirs[8-dir][step][0] : id;
  const point = ankles[frame];
  if (!point) return;
  const [x,y,other] = point;
  const heel = mirror ? -x-1 : x;
  const side = dir > 4 ? -1 : 1;
  silverStirrup(c,body,body.frames[id],ox,oy,heel,y,side,other !== undefined);
  if (other !== undefined) silverStirrup(c,body,body.frames[id],ox,oy,other,y,-1,true);
  wing(c,heel,y,side);
  if (other !== undefined) wing(c,other,y,-1);
}

const robes = new Set(["priest","high_priest","wizard","high_wizard","professor",
  "crusader","soul_linker","gunslinger","alchemist","paladin"]);

// In these diagonal idle frames the rear toe is higher than the normal
// sole scan, sometimes joined to the front leg. [width from far edge,
// cuff height from bottom] is shared by the mirrored pose.
const raisedToes = {
  archer_m:[10,23], thief_m:[14,22], merchant_m:[13,23], bard_m:[12,20],
  hunter_m:[11,21], sniper_m:[11,21], swordsman_m:[12,23], swordsman_f:[12,19],
  archer_f:[12,20], wizard_f:[14,21], priest_f:[15,20],
};

// The robe lining and the soles can use the same palette slots. Only
// these male mage poses expose a shoe outside the hem (including mirrors).
function mageBootVisible(action, facing, step) {
  switch (action) {
    case "walk":
      if (facing === 0) return [2,3,5,6].includes(step);
      if (facing === 1) return step !== 0;
      return facing === 2 && step >= 2 && step !== 4;
    case "sit": return facing !== 0;
    case "attack": return facing === 1 && (step === 1 || step === 2);
    case "attack3": return facing === 1 || step >= 4;
    case "ready":
    case "attack2":
    case "cast": return facing === 1;
    default: return false;
  }
}

// A seated character may tuck both feet under a skirt or behind a cape.
// Directions 0..4 go from front to back. The other three are mirrors.
const seatedHidden = {
  assassin_m:[0,1,2,3,4], high_priest_f:[0,1,2,3,4], wizard_f:[0,1,2,3,4],
  acolyte_m:[0,1], acolyte_f:[0,1], bard_f:[0], creator_f:[0], priest_f:[0],
  high_wizard_f:[0], sage_f:[0], professor_f:[0,4],
  knight_m:[3,4], lord_knight_m:[3,4], wizard_m:[3,4], high_wizard_m:[3,4],
  soul_linker_f:[3,4], monk_m:[3,4], taekwon_m:[3,4],
  alchemist_m:[4], assassin_cross_m:[4], assassin_cross_f:[4], assassin_f:[4],
  bard_m:[4], champion_m:[4], clown_m:[4], creator_m:[4], crusader_m:[4], crusader_f:[4],
  gunslinger_m:[4], gypsy_f:[4], high_priest_m:[4], mage_f:[4], paladin_m:[4], paladin_f:[4],
  rogue_f:[4], stalker_m:[4], stalker_f:[4], star_gladiator_f:[4], star_gladiator_m:[4],
  swordsman_f:[4],
};

function anklesCovered(job,gender,{action,dir,step}) {
  const facing = Math.min(dir,8-dir);
  if (job === "mage" && gender === "m") return !mageBootVisible(action,facing,step);
  if (action === "sit") return seatedHidden[job+"_"+gender]?.includes(facing) ?? false;
  if (job === "wizard") {
    if (gender === "m") return facing === 4;
    if (facing === 2 && action === "walk") return step === 0 || step === 4;
    return facing >= 3 && !(action === "attack2" && step >= 4);
  }
  if (facing < 3) return false;
  if (job === "high_wizard" && gender === "m") {
    if (action === "attack") return step < 3;
    if (action === "attack2" || action === "attack3") return step < 4;
    return action !== "hurt" && action !== "cast";
  }
  if (job === "crusader" || job === "paladin") {
    if (action === "hurt") return true;
    if (action === "idle") return facing === 4;
    if (action === "walk") return facing === 4 || step === 4 ||
      (job === "paladin" && gender === "m" && step >= 1 && step <= 5);
  }
  return false;
}

// Female wizard walk, in body coordinates [left top, right top, split x].
// Only palette slots in the boot mask below the cuff can be recolored.
const wizardCuffs = [
  [[-5,-11],[-9,-5],[-12,-2],[-13,3],[-11,-5],[-6,-10],[-2,-12],[3,-13]],
  [[-13,-4,-6],[-9,-7,-4],[-6,-7,-3],[-2,-7,-2],[-7],[-2],[0],[3]],
  [[-5],[-10],[-7],[-5],[-4],[-7],[-5],[-2]],
];

// Find the soles once per frame, not during animation. The gap between
// the two legs can move substantially during a stride or a melee attack.
function fitBoots(c,body,x,y,id,pose,job,gender) {
  const f = body.frames[id], mask = body.bootMask, stride = body.canvas.width;
  const {w,h,ox,oy} = f;
  const {dir,action} = pose;
  const seated = action === "sit";
  const walking = action === "walk";
  const covered = anklesCovered(job,gender,pose);
  const leather = job+"_"+gender;
  const wizard = leather === "wizard_f";
  // Her profile still shows part of the toe when the ankle is hidden.
  if (covered && !(wizard && walking && (dir === 2 || dir === 6))) return;
  const mage = job === "mage" && gender === "m";
  const image = c.getImageData(x,y,w,h);
  const {data} = image;
  const opaque = (a,b) => data[(b*w+a)*4+3] === 255;
  const boot = (i,j) => opaque(i,j) && (!mask || marked(mask,(f.y+j)*stride+f.x+i));
  // A knight's cape trim shares indices with the boot. At rest the
  // standing male shows just the soles below it.
  const knight = job === "knight" || job === "lord_knight";
  const cape = knight && gender === "m" && action === "idle" && dir >= 3 && dir <= 5;
  const toe = action === "idle" && (dir === 1 || dir === 7) && raisedToes[job+"_"+gender];
  const anchors = [];
  function dye(a,b,top,sole,raised=false) {
    let painted = false;
    if (cape) top = Math.max(top,h-11);
    for (let j = Math.max(0,top); j <= sole; j++) {
      for (let i = a; i < b; i++) {
        if (toe && !raised && (dir === 1 ? i : w-1-i) < toe[0]) continue;
        if (!boot(i,j)) continue;
        silver(data,(j*w+i)*4,leather);
        painted = true;
      }
    }
    return painted;
  }
  const known = job === "swordsman" && gender === "m" && swordsmanBoots[id];
  if (wizard && walking) {
    // The raised boot can sit above the lower boot's entire scan area.
    // Dye each cuff independently, mirroring the split for right views.
    const [l,r=l,split=0] = wizardCuffs[Math.min(dir,8-dir)][pose.step];
    const edge = ox + (dir > 4 ? -split : split);
    dye(0,edge,(dir > 4 ? r : l)+oy,h-1);
    dye(edge,w,(dir > 4 ? l : r)+oy,h-1);
  } else if (known) {
    const [l,r,split,...points] = known;
    dye(0,split+ox,l+oy,h-1);
    dye(split+ox,w,r+oy,h-1);
    anchors.push(...points);
  } else {
    const robe = robes.has(job) || mage ||
      (gender === "f" && ["swordsman","acolyte","gypsy"].includes(job));
    const height = seated ? 8 : robe ? 11 : 15;
    const profile = dir === 2 || dir === 6;
    const bottom = new Int16Array(w);
    // Never substitute the silhouette of a robe for a missing boot mask.
    let start = w, end = 0;
    bottom.fill(-1);
    for (let i = 0; i < w; i++) {
      // On a side stride only the leading foot emerges from the mage's robe.
      if (mage && walking && profile && (dir === 2 ? i : w-1-i) >= w/2) continue;
      for (let j = h-1; j >= Math.max(h-(cape ? 11 : 16),0); j--) {
        if (!boot(i,j)) continue;
        bottom[i] = j;
        start = Math.min(start,i);
        end = i+1;
        break;
      }
    }
    if (end-start < 6) return;
    const mid = (start+end)/2;
    let split = Math.floor(mid), score = -Infinity;
    for (let i = start+7; i < end-7; i++) {
      const gap = bottom[i] < 0 ? 18 : h-1-bottom[i];
      const value = gap - Math.abs(i-mid)*.7;
      if (value > score) { score = value; split = i; }
    }
    const separate = end-start >= 20 && (score > 3 || !profile && end-start >= 25);
    const straight = dir === 0 || dir === 4;
    const sections = separate ? [[start,split,-1],[split,end,1]] : [[start,end,0]];
    const feet = [];
    for (const [a,b,foot] of sections) {
      let sole = -1;
      for (let i = a; i < b; i++) sole = Math.max(sole,bottom[i]);
      if (sole < 0) continue;
      const ankle = Math.max(0,sole-Math.min(height-3,9));
      let left = b, right = a;
      for (let i = a; i < b; i++) {
        if (bottom[i] < sole-8 || !opaque(i,ankle)) continue;
        left = Math.min(left,i);
        right = i;
      }
      // The toe of the far foot can peek out without a visible ankle.
      // Include that toe, but stop before the trouser leg above it.
      const narrow = right-left < 3;
      const center = narrow ? Math.floor((a+b)/2) : Math.round((left+right)/2);
      const cuff = narrow ? 8 : height;
      if (!dye(Math.max(a,center-10),Math.min(b,center+11),sole-cuff+1,sole)) continue;
      if (walking) continue;
      // When the legs cross, the visible heel can change. The wing still
      // trails the character. Only straight front/back views fan out.
      const outward = foot || (center < ox ? -1 : 1);
      const side = straight ? outward : (dir > 4 ? -1 : 1);
      feet.push([center-ox+3*side,ankle-oy,side]);
    }
    if (straight || feet.length < 2) anchors.push(...feet);
    else {
      const near = dir > 4 ? 0 : 1;
      // Some poses cross their legs. Choose the lower heel when the
      // nominal near ankle is a full shoe above the other one.
      anchors.push(feet[near][1]+8 < feet[1-near][1] ? feet[1-near] : feet[near]);
    }
  }
  if (toe) {
    const [width,height] = toe;
    const start = dir === 1 ? 0 : w-width;
    dye(start,start+width,h-height,h-1,true);
  }
  c.putImageData(image,x,y);
  if (walking) {
    if (covered) return;
    return walkingAnkles(job,gender,dir,pose.step);
  }
  for (const point of anchors) wing(c,...point);
}
