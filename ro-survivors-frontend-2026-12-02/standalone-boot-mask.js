// In these indexed body sheets the boots share RGB colors with the mount
// or long clothes. Filter by original palette slot before applying cloth dye.
// Each pair is an inclusive range. Other bodies can use their silhouette directly.
const slots = {
  knight_peco: [1,199],
  lord_knight_peco: [1,199],
  knight_m: [8,15,32,47],
  knight_f: [8,15,32,47,62,63],
  lord_knight: [32,47,64,72],
  crusader: [1,63],        // cape 64–71
  paladin: [1,79],         // cape 80–88
  wizard_f: [64,71],
  wizard_m: [64,71],        // robe trim 56–63
  mage_m: [35,38],        // exclude the robe lining and its dark seam (39)
  high_wizard_m: [24,39],
  high_priest_f: [16,39],
  priest_f: [16,63],
  professor_f: [16,31],
  professor_m: [64,71],
  rogue_f: [16,23],
};

// Only retain a single bit per pixel on the sheets that need one.
// Do not hold onto the much larger raw atlas after the part cache expires.
export function bootMask(path,indices) {
  const body = /^parts\/body_(.+)_([mf])\.json$/.exec(path);
  if (!body) return;
  const range = slots[body[1]+"_"+body[2]] ?? slots[body[1]];
  if (!range) return;
  const eligible = new Uint8Array(256);
  for (let i=0; i<range.length; i+=2) eligible.fill(1,range[i],range[i+1]+1);
  const pixels = indices.data;
  const mask = new Uint8Array(Math.ceil(pixels.length/32));
  for (let i=0; i<pixels.length; i+=4) {
    if (pixels[i+3] && eligible[pixels[i]]) mask[i>>5] |= 1 << (i>>2 & 7);
  }
  return mask;
}
