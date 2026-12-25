import { rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createWorldBoss as start } from "../../server/world-boss.mjs";

// Restart tests can open several SQLite handles for the same snapshot.
// Close all outstanding handles before removing that test's directory on Windows.
const histories = new Map();

export function createWorldBoss(options) {
  const boss = start(options);
  if (options?.file && boss.history) {
    const dir = dirname(resolve(options.file));
    const opened = histories.get(dir) ?? new Set();
    histories.set(dir, opened);
    const history = boss.history;
    const close = history.close.bind(history);
    opened.add(history);
    history.close = () => {
      opened.delete(history);
      close();
    };
  }
  return boss;
}

export function removeBossFixture(folder) {
  const dir = resolve(folder);
  for (const history of histories.get(dir) ?? []) history.close();
  histories.delete(dir);
  rmSync(dir, { recursive: true, force: true });
}
