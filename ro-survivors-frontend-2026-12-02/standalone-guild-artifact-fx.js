// Shared by the lobby and expedition renderers. Town appearances only select
// a visual here. The expedition gets its own authenticated artifact ID.
import { canHoldGuildHammer, syncGuildOutfit } from "./standalone-guild-wearables.js";

const PENDANT = 0, PROFILE = 1, CLASP = 2, HAMMER = 3;
const CELL = 128, ROW = 2;
const WHITE = 0xffffff;

// Two samples per character pixel keep the cut of the stone legible at town zoom.
function paintNecklace(c, view) {
  const colors = view === PENDANT ? {
    k:"#552b37", b:"#985139", g:"#dd9853", y:"#ffdf8d", l:"#fff9d4",
    d:"#61082c", r:"#a50932", s:"#d70835", v:"#ff2441", p:"#ff8491", w:"#fffdf5",
  } : {
    k:"#713441", b:"#ad5d34", g:"#ec9c3b", y:"#ffdc79", l:"#fff6c6",
    d:"#770f30", r:"#af002c", s:"#dc052c", v:"#ff1c3d", p:"#ff6270", w:"#fff7ec",
  };
  function stamp(x, y, rows) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === " ") continue;
        c.fillStyle = colors[row[i]];
        c.fillRect(x + i, y + j, 1, 1);
      }
    });
  }
  c.translate(32,32);
  if (view === CLASP) {
    stamp(-11,-3,[
      "bk                  kb",
      " ygbb            bbgy ",
      "  kyylgggbyybggglyyk  ",
      "     bbbbgyygbbbb     ",
      "         kggk         ",
    ]);
    return;
  }
  // Draw the diffused light first so it cannot wash out the ruby facets.
  c.save();
  if (view === PROFILE) c.scale(.52,.61);
  else c.scale(1,.78);
  const glow = c.createRadialGradient(0,0,0,0,0,32);
  for (const [r,color] of [[0,"#fff2ac"],[.23,"#ffe2eed9"],[.43,"#ff89ac99"],[.68,"#ff587b42"],[1,"#ff286000"]]) {
    glow.addColorStop(r,color);
  }
  c.fillStyle = glow;
  c.fillRect(-32,-32,64,64);
  c.restore();
  if (view === PROFILE) {
    stamp(-3,-12,[
      "                gb", "             bgyyk", "          bgyylgb",
      "       bgyylgb", "     gyyygb", "   gylgb", "  yygb",
      " gyb", "byvg", "gwvgb", "gvsrb", "gsrdb", "brdg",
      " byb", "  gb", "  yb", "  g", "  b",
    ]);
    return;
  }
  // Fine chain and paired gold leaves. Keep open space around the drop.
  for (const sign of [1,-1]) {
    c.save();
    c.scale(sign,1);
    stamp(0,-12,[
      "          yb", "          lg", "         yb", "        lg",
      "       yb", "      lg", "     yg  yb", "    glgygb",
      "    gbyg", "    lg bb", "     yg", "     bb",
    ]);
    c.restore();
  }
  stamp(-5,-5,[
    "   lyyy   ",
    "  grssrg  ",
    " yppwvsrb ",
    " lwppvsrb ",
    "ypvvsrrrdg",
    " yvsrrdsg ",
    " grrrsvrb ",
    "  brsrrb  ",
    "   bygb   ",
    "    gb    ",
    "    yb    ",
    "   glyg   ",
    "    gb    ",
    "    b     ",
  ]);
}

// Draw the little sprites once. Animation only changes the quad transforms,
// opacity and tint, even in a crowd of players with the same artifact.
function makeAtlas({ Texture, hammer }) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CELL * ROW;
  const c = canvas.getContext("2d");
  function tile(id, draw) {
    c.save();
    c.translate(id % ROW * CELL, Math.floor(id / ROW) * CELL);
    c.scale(CELL / 64, CELL / 64);
    c.beginPath();
    c.rect(0, 0, 64, 64);
    c.clip();
    c.fillStyle = c.strokeStyle = "#fff";
    c.lineJoin = "round";
    draw();
    c.restore();
  }
  for (const view of [PENDANT, PROFILE, CLASP]) tile(view, () => paintNecklace(c,view));
  const texture = new Texture(canvas);
  // The front-facing blacksmith pose includes an unobstructed grip
  // and pommel. Reuse its lightning in the last cell, without changing the
  // weapon sheet or loading it for a scene that only displays necklaces.
  let loading, ready = false, disposed = false;
  async function loadHammer() {
    let sheet;
    try { sheet = await hammer("blacksmith","f"); } catch { return; }
    if (!sheet || disposed) return;
    const id = sheet.actions.ready?.dirs[0]?.[0]?.[0];
    const frame = sheet.frames[id];
    if (!frame) return;
    const {x,y,w,h} = frame;
    tile(HAMMER, () => {
      c.imageSmoothingEnabled = false;
      c.drawImage(sheet.canvas,x,y,w,h,(64-w)/2,(64-h)/2,w,h);
    });
    texture.needsUpdate = true;
    ready = true;
  }
  return {
    texture,
    hammerReady() {
      loading ??= loadHammer();
      return ready;
    },
    destroy() { disposed = true; texture.dispose(); },
  };
}

function makeFeatherAtlas({Texture}) {
  const image = new Image();
  const texture = new Texture(image);
  image.onload = () => { texture.needsUpdate = true; };
  image.src = new URL("./assets/fxtex/guild-feather-steps.svg",import.meta.url).href;
  return { texture, destroy() { image.onload = null; texture.dispose(); } };
}

// Keep trails behind all riders and necklaces in front of their clothing.
function makeBatch(world, resources, footsteps = false) {
  const { Geometry, Attribute, Material, Mesh, DoubleSide } = resources;
  const atlas = footsteps ? makeFeatherAtlas(resources) : makeAtlas(resources);
  const { camRight, camUp, camBack } = world.shared;
  const material = new Material({
    uniforms: { camRight, camUp, camBack, atlas: { value: atlas.texture } },
    side: DoubleSide, transparent: true, depthWrite: false,
    vertexShader: `
      uniform vec3 camRight, camUp, camBack;
      attribute vec3 offset;
      attribute vec4 tint;
      varying vec4 vTint;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vTint = tint;
        vec3 p = position + camRight * offset.x + camUp * offset.y + camBack * offset.z;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec4 vTint;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(atlas, vUv) * vTint;
      }`,
  });
  let count = 0, capacity = 64;
  function allocate(previous) {
    const geometry = new Geometry(), indices = [];
    for (let i = 0; i < capacity * 4; i += 4) indices.push(i,i+1,i+2,i,i+2,i+3);
    geometry.setIndex(indices);
    for (const [name,size] of [["position",3],["offset",3],["uv",2],["tint",4]]) {
      const attr = new Attribute(new Float32Array(capacity * 4 * size), size);
      if (previous) attr.array.set(previous.attributes[name].array);
      geometry.setAttribute(name,attr);
    }
    previous?.dispose();
    return geometry;
  }
  const mesh = new Mesh(allocate(),material);
  mesh.name = footsteps ? "guild-feather-steps" : "guild-artifact-fx";
  mesh.frustumCulled = false;
  mesh.renderOrder = footsteps ? 1.95 : 2.45;
  mesh.visible = false;
  world.scene.add(mesh);
  let x, y, z;
  function center(px, pz, lift = 0) {
    x = px;
    z = pz;
    y = world.heightAt(x,z) + lift;
  }
  function draw(tile, dx, dy, width, height, color, alpha, depth, angle = 0) {
    if (alpha <= .005) return;
    if (count === capacity) {
      capacity *= 2;
      mesh.geometry = allocate(mesh.geometry);
    }
    const { position, offset, uv, tint } = mesh.geometry.attributes;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (let corner = 0; corner < 4; corner++) {
      const i = count * 4 + corner;
      const right = +(corner === 1 || corner === 2), top = +(corner >= 2);
      const u = (right - .5) * width, v = (top - .5) * height;
      position.setXYZ(i,x,y,z);
      offset.setXYZ(i,dx+u*cos-v*sin,dy+v*cos+u*sin,depth);
      uv.setXY(i,(tile % ROW + right) / ROW,1 - (Math.floor(tile / ROW) + 1 - top) / ROW);
      tint.setXYZW(i,(color >> 16)/255,((color >> 8)&255)/255,(color&255)/255,alpha);
    }
    count++;
  }
  function flush() {
    mesh.visible = count > 0 && (!footsteps || atlas.texture.image.naturalWidth > 0);
    mesh.geometry.setDrawRange(0,count * 6);
    if (!count) return;
    for (const attr of Object.values(mesh.geometry.attributes)) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,count * 4 * attr.itemSize);
      attr.needsUpdate = true;
    }
    count = 0;
  }
  function destroy() {
    world.scene.remove(mesh);
    mesh.geometry.dispose();
    material.dispose();
    atlas.destroy();
  }
  return { center, draw, flush, destroy, hammerReady:atlas.hammerReady };
}

// Use the neck socket of the displayed body frame. The head can turn on its
// own while idle, so following the hair texture would move the necklace too.
export function drawGuildNecklace(sprite, draw, alpha) {
  const body = sprite.sprites.get("body");
  if (!sprite.visible || !body?.visible || sprite.actionName === "dead") return;
  const sheet = sprite.sheets.body;
  const { dirs } = sheet.action(sprite.actionName);
  const frames = dirs[sprite.dir % dirs.length];
  const frame = frames.find(([id]) => sheet.textures[id] === body.texture);
  if (!frame) return;
  // The combat animations reuse the same diagonal view for two directions.
  const dir = dirs[0][0][0] === dirs[1][0][0] ? (sprite.dir | 1) : sprite.dir;
  const [,neckX,neckY] = frame;
  const side = dir > 4 ? 1 : -1;
  const rear = dir >= 3 && dir <= 5;
  const profile = dir === 2 || dir === 6;
  // Same 0.6 spacing as World3D.emit. Sit between clothing and hair/gear,
  // including when a shield, cart or falcon occupies a layer behind the body.
  let depth = 28.3;
  for (const layer of sprite.children) {
    if (layer === body) break;
    if (layer.visible && layer.alpha > 0) depth += .6;
  }
  if (rear) {
    // Rear-facing RO frames anchor at the upper corner of the head.
    draw(CLASP, neckX + (dir === 5 ? 12 : -12), -neckY - 20, 32, 32, WHITE, alpha, depth);
  } else if (profile) {
    draw(PROFILE, neckX + side * 3, -neckY - 6, -side * 32, 32, WHITE, alpha, depth);
  } else {
    draw(PENDANT, neckX - .5, -neckY - 6, dir === 0 ? 32 : 25, 32, WHITE, alpha, depth);
  }
}

const FEATHER_LIFE = 1.55;
const featherFrames = [0,2,0,1,2,0,2,1];

// Leave each print at its world position. Distance rejects idle animation
// and network jitter, while the time limit bounds the trail at high speed.
function drawFootsteps(scene, parts, player, now, quality) {
  const trails = scene.guildTrails ??= new WeakMap();
  const {x,y,view,sprite} = player;
  const trail = trails.get(player);
  const dx = trail ? x - trail.x : 0, dy = trail ? y - trail.y : 0;
  const distance = Math.hypot(dx,dy);
  if (!trail || distance > 128 || now - trail.seen > .5 || now < trail.seen) {
    trails.set(player,{x,y,seen:now,last:-Infinity,index:0,steps:[]});
    return;
  }
  trail.seen = now;
  const {steps} = trail;
  while (steps.length && now - steps[0].time >= FEATHER_LIFE) steps.shift();
  if (distance >= 32 && now - trail.last >= .18) {
    const index = trail.index++ % featherFrames.length;
    const side = index % 2 ? -1 : 1;
    steps.push({
      x:trail.x-side*dy*4/distance, y:trail.y+side*dx*4/distance,
      lift:view.groundLift, time:now, side, index,
    });
    trail.x = x;
    trail.y = y;
    trail.last = now;
  }
  if (!steps.length) return;
  if (!scene.guildFeathers) {
    scene.guildFeathers = makeBatch(scene.world3d,parts,true);
    scene.cleanup.push(scene.guildFeathers.destroy);
  }
  const {center,draw} = scene.guildFeathers;
  const alpha = view.alpha * sprite.alpha;
  for (const step of steps) {
    const {side,index} = step;
    const q = (now-step.time)/FEATHER_LIFE;
    const fade = alpha * Math.min(1,q*7,(1-q)*3);
    const size = (26+5*Math.sin(q*Math.PI)+side*2) * Math.min(1,.62+q*2.3);
    center(step.x,step.y,step.lift);
    draw(featherFrames[index],side*5*Math.sin(6*q),5+(side===1?24:34)*Math.sin(2.8*q),
      side*size,size,WHITE,fade,2,side*(.35-.65*Math.cos(6*q))-.4);
    if (quality === "low") continue;
    for (let j=0; j<4; j++) {
      const t = q*1.35-j*.093;
      if (t<=0 || t>=1) continue;
      const wave = Math.sin(Math.PI*t), radius = (j%2 ? 4 : 8)*wave;
      draw(3,Math.sin(index*4+j*2)*13*t,4+(12+((index+j)%5)*4)*Math.sqrt(t),
        radius,radius,WHITE,fade*wave*(.64+.36*Math.cos(13*t)),2);
    }
  }
}

export function renderGuildArtifacts(scene, resources, ownItem, others, quality, personalFx = false) {
  const now = scene.guildExpedition ? scene.time : performance.now()/1000;
  // Only the local player can opt into both visuals. Never synthesize a loan
  // or attach the cosmetic flag to a town look or a party member.
  function render(player,item,localFx = false) {
    const sprite = player?.sprite;
    const footsteps = (localFx || item === 2410) && quality !== "off" && !player?.dead &&
      player?.view?.visible && player.view.alpha > 0 && sprite?.visible &&
      sprite.alpha > 0 && sprite.actionName !== "dead";
    if (!footsteps) scene.guildTrails?.delete(player);
    if (!sprite || (!localFx && !item && !sprite.guildOutfit)) return;
    const parts = scene.guildFxResources ??= resources();
    // The floating hammer leaves both weapon layers free, even on melee jobs.
    syncGuildOutfit(sprite,localFx && item === 1530 ? undefined : item,parts.hammer,parts.helmet);
    if (footsteps) drawFootsteps(scene,parts,player,now,quality);
    const floating = localFx || (item === 1530 && !!sprite.sheets.bodyJob && !canHoldGuildHammer(sprite.sheets.bodyJob));
    if ((!floating && item !== 2630) || player.dead || !player.view?.visible || !player.view.alpha ||
        !sprite.visible || sprite.actionName === "dead") return;
    if (!scene.guildFx) {
      scene.guildFx = makeBatch(scene.world3d,parts);
      scene.cleanup.push(scene.guildFx.destroy);
    }
    scene.guildFx.center(player.x,player.y,player.view.groundLift);
    if (item === 2630) drawGuildNecklace(sprite,scene.guildFx.draw,player.view.alpha);
    if (floating && scene.guildFx.hammerReady()) {
      // Stay on the same screen side through turns. Follow the actor origin,
      // independent of walk frames and the equipped weapon's attack clock.
      const phase = now * Math.PI;
      // All floating hammers use the same height and outward grip as the
      // bow pose, so swapping weapons cannot move or flip the hammer.
      const height = sprite.actionName === "sit" ? 34 : 84;
      const side = localFx && sprite.sheets.falcon ? 88 : 44;
      scene.guildFx.draw(HAMMER,side,height + 4*Math.sin(phase),-50,50,
        WHITE,player.view.alpha*sprite.alpha,27,.07*Math.cos(phase));
    }
  }
  if (others) for (const peer of others.values()) {
    // Battle rosters carry verified costumes outside the player-supplied look.
    if (peer.avatar) render(peer.avatar.player,peer.artifact);
    else render(peer.player,peer.look?.artifact);
  }
  render(scene.player,ownItem,personalFx && quality !== "off");
  scene.guildFx?.flush();
  scene.guildFeathers?.flush();
}
