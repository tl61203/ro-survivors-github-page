// Combat poses for the original Mint Cat sheet. Its baked ready/attack poses
// separate the sleeves from the jacket. Keep the intact jacket and animate
// the cuff from the side view about the shoulder, once per loaded sheet.
// Coordinates are logical pixels relative to the feet, before atlas scaling.
const shoulders = [
  // Pivot and the jacket edge at the shoulder, underarm and waist.
  [-10, -56, [-10, -10, -10.5]],
  [-9, -55, [-10, -12, -11]],
  [-5, -56, null],
  [-7, -56, [-8, -4, -7.5]],
  [-10, -57, [-10, -7, -10.5]],
];
const poses = {
  // Shoulder angle, lean into the strike, dip, raise both hands when facing straight.
  wind: [33, -2, 2], reach: [75, 4, 1], strike: [92, 6, 0],
  recover: [47, 1, 1], charge: [58, -1, 2, true], cast: [112, 1, 0, true],
};
const sequences = {
  attack:  ["rest", "wind", "strike", "recover", "rest"],
  attack2: ["rest", "wind", "reach", "strike", "recover", "reach", "strike", "recover", "rest"],
  attack3: ["rest", "wind", "reach", "strike", "recover", "strike", "recover", "rest"],
  cast:    ["rest", "wind", "charge", "cast", "charge", "rest"],
};

function drawPose(ctx, body, dir, [angle, lean, dip, both]) {
  const mirror = dir > 4 ? -1 : 1, side = Math.min(dir, 8 - dir);
  const [sx, sy, edge] = shoulders[side];
  const reach = side === 0 || side === 4 ? (both ? 0 : .4) : Math.sin(side * Math.PI / 4);
  const dx = Math.round(-reach * lean) * mirror;
  const dy = dip + Math.round(Math.cos(side * Math.PI / 4) * lean * .4);
  function idle(d) {
    const [index] = body.action("idle").dirs[d][0];
    const { x, y, w, h, ox, oy } = body.frames[index], q = body.density;
    ctx.drawImage(body.canvas, x*q, y*q, w*q, h*q, -ox, -oy, w, h);
  }
  const arms = both && (side === 0 || side === 4) ? [1, -1] : [1];
  ctx.save();
  // The feet stay on the ground while the shoulders follow the strike.
  ctx.transform(1, 0, -dx/96, 1-dy/96, 0, 0);
  ctx.scale(mirror, 1);
  for (const sign of arms) {
    ctx.save();
    ctx.scale(sign, 1);
    ctx.translate(sx, sy);
    ctx.rotate(angle * Math.PI / 180);
    ctx.translate(0, 57);
    ctx.beginPath();
    ctx.moveTo(0, -63);
    for (const [x,y] of [[5,-60],[5,-55],[8,-48],[7,-41],[3,-36],[-1,-34],[-5,-36],[-6,-41],[-7,-47],[-3,-57]]) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.clip();
    idle(2);
    ctx.restore();
  }
  // Keep the braid and centre seam above the arm. The profile view moves
  // the far arm only, so the near sleeve needs no cutout.
  if (edge !== null) {
    ctx.beginPath();
    ctx.rect(-32, -100, 64, 104);
    const [top, seam, hem] = edge;
    for (const sign of arms) {
      ctx.moveTo(-28 * sign, -62);
      ctx.lineTo(top * sign, -62);
      ctx.lineTo(seam * sign, -51);
      ctx.lineTo(hem * sign, -39);
      ctx.lineTo(hem * sign, -35);
      ctx.lineTo(-28 * sign, -35);
      ctx.closePath();
    }
    ctx.clip("evenodd");
  }
  ctx.scale(mirror, 1);
  idle(dir);
  ctx.restore();
  return { dx, dy };
}

export function mintCombat(body, Sheet) {
  const width = 84, height = 102, scale = body.density;
  const canvas = document.createElement("canvas");
  canvas.width = 8 * width * scale;
  canvas.height = Object.keys(poses).length * height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const frames = [], replacements = [];
  for (let dir = 0; dir < 8; dir++) {
    const [idle] = body.action("idle").dirs[dir][0];
    const cells = { rest: { frame: idle, glow: idle } };
    let row = 0;
    for (const [name, pose] of Object.entries(poses)) {
      const x = dir * width, y = row++ * height;
      ctx.save();
      ctx.translate(x + width/2, y + 99);
      const { dx, dy } = drawPose(ctx, body, dir, pose);
      ctx.restore();
      const frame = frames.push([x, y, width, height, width/2, 99]) - 1;
      cells[name] = { frame, glow: idle, dx, dy, combat: true };
    }
    for (const [action, sequence] of Object.entries(sequences)) {
      body.action(action).dirs[dir].forEach(([index], i) => { replacements[index] = cells[sequence[i]]; });
    }
    const rest = body.action("idle").dirs[dir];
    body.action("ready").dirs[dir].forEach(([index], i) => {
      const [frame] = rest[i];
      replacements[index] = { frame, glow: frame };
    });
    for (const [index] of body.action("hurt").dirs[dir]) replacements[index] = cells.rest;
  }
  return { sheet: new Sheet(canvas, { frames, scale, actions: {} }), replacements };
}
