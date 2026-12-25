// Loads one costume and draws its layers. All layers share the body's foot point.
export const artURL = (id, file, version) => new URL(`./art/${id}/${file}?v=${version}`, import.meta.url).href;

const loading = new Map(), ready = new Map();
// Unused costumes can be collected; one that is worn anywhere stays shared.
function once(key, load) {
  const kept = ready.get(key)?.deref();
  if (kept) return Promise.resolve(kept);
  if (!loading.has(key)) loading.set(key, load().then(value => {
    ready.set(key, new WeakRef(value));
    return value;
  }).finally(() => loading.delete(key)));
  return loading.get(key);
}

async function picture(response) {
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export async function compose(look, version, Sheet, assets) {
  const id = look.costume, key = `${id}/${version}/`, file = name => artURL(id, name, version);
  const info = await once(key + "info", () => assets.read(file("costume.json"), response => response.json()));
  const sheet = name => info[name] ? once(key + name, async () => {
    const { image, scale, frames } = info[name], canvas = await assets.read(file(image), picture);
    const actions = Object.fromEntries(Object.entries(info.actions).map(([action, { delay, dirs }]) =>
      [action, { delay, dirs: dirs.map(dir => dir.map(frame => [frame, 0, 0])) }]));
    return new Sheet(canvas, { frames, scale, actions });
  }) : null;
  const effects = look.costumeFx !== false;
  const [body, glow, portrait, aura, hit] = await Promise.all([
    sheet("body"), sheet("glow"), once(key + "portrait", () => assets.read(file("portrait.webp"), picture)),
    effects ? sheet("aura") : null, effects ? sheet("hit") : null,
  ]);
  return { body, custom: createLook({ id, info, body, glow, aura, hit, portrait }) };
}

const facing = dir => ((Math.round(dir) % 8) + 8) % 8;
const frameOf = (dirs, dir, index) => { const line = dirs[facing(dir) % dirs.length]; return line[index % line.length]; };

// The glow layer flashes for a moment every two seconds and fades out.
export function glowAlpha(now) {
  const ms = now % 2000;
  return ms < 90 ? 1 : ms < 340 ? 1 - (ms - 90) / 250 : 0;
}

// What the engine asks of a custom look. See "Custom looks" in docs/extensions.md.
export function createLook({ id, info, body, glow, aura, hit, portrait }) {
  // Attack flashes belong to one character, while the art is shared by all of them.
  const flashes = new WeakMap();
  return {
    id, portrait, ownWalkSpeed: true,
    pose(action, dir, index, now) {
      const { delay, dirs } = body.action(action), line = dirs[facing(dir) % dirs.length];
      const [frame] = line[Math.max(0, Math.floor(index)) % line.length];
      const layers = [{ role: "body", sheet: body, frame, x: 0, y: 0 }];
      if (aura && action !== "dead") {
        layers.unshift({ role: "customBack", sheet: aura, frame: frameOf(info.aura.dirs, dir, Math.floor(now / info.aura.delay)), x: 0, y: 0 });
      }
      if (glow) layers.push({ role: "customFront", sheet: glow, frame, x: 0, y: 0, alpha: glowAlpha(now) });
      return { layers, count: line.length, delay };
    },
    // Basic attacks go through the hit variants in turn; every other skill has its own.
    cue(sprite, kind, now) {
      if (!hit) return;
      const last = flashes.get(sprite)?.step ?? -1, step = kind === "attack" && info.hit.basic.length ? (last + 1) % info.hit.basic.length : last;
      flashes.set(sprite, { step, start: now, dir: sprite.dir, dirs: (kind === "attack" && info.hit.basic[step]) || info.hit.skill });
    },
    overlay(sprite, now) {
      const flash = hit && sprite.actionName !== "dead" && flashes.get(sprite);
      if (!flash) return null;
      const line = flash.dirs[facing(flash.dir) % flash.dirs.length], index = Math.floor((now - flash.start) / info.hit.delay);
      return line[index] === undefined ? null : { role: "customTop", sheet: hit, frame: line[index], x: 0, y: 0 };
    },
  };
}
