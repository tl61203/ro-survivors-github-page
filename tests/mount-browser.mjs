import assert from "node:assert/strict";

// Knights and Crusaders ride their Peco once they take the first talent of
// their first tree (騎乘術 / 神聖大嘴鳥), and the riding sprites load.
export async function verifyMount(page) {
  const report = await page.evaluate(async () => {
    const t = window.__roTest, check = (ok, message) => { if (!ok) throw Error(message); };
    const out = {};
    for (const job of ["knight", "crusader"]) {
      const id = `${job}.0.p0`;
      check(t.It[id], `${id} is missing from the talent tree`);
      const plain = t.make(job, `mount-plain-${job}`);
      check(t.Cn(plain) === job, `A ${job} without ${id} rides a Peco`);
      const rider = t.make(job, `mount-${job}`);
      rider.talents[id] = 1; t.io(rider);
      const saved = t.st(`mount-${job}`);
      check(t.Cn(saved) === `${job}_peco`, `Taking ${id} does not put the ${job} on a Peco`);
      const sheets = await t.Ta(t.Cn(saved), saved.look, t.Qs(saved));
      check(sheets.body?.actions?.idle, `The ${job} riding sprite does not load`);
      out[job] = t.Cn(saved);
    }
    return out;
  });
  assert.deepEqual(report, { knight: "knight_peco", crusader: "crusader_peco" });
  return report;
}
