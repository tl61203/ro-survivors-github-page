// Re-applying game-security.sql must not deadlock with a player's save.
// Uses a disposable PostgreSQL on a Unix socket. Skipped where it is absent.
import test from "node:test";
import assert from "node:assert/strict";
import {execFile, spawnSync} from "node:child_process";
import { temporaryPostgres } from "./fixtures/temporary-postgres.mjs";
import {promisify} from "node:util";

const missing = ["initdb", "pg_ctl", "psql"].some(name => spawnSync(name, ["--version"]).status !== 0);

test("game-security.sql can be applied while a save is being written", {skip: missing && "PostgreSQL is not installed"}, async () => {
  // macOS refuses to start PostgreSQL without a valid locale.
  const env = {...process.env, LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C"};
  const { folder, close } = temporaryPostgres("ro-security-test-", env);
  const options = ["-XqAt", "-v", "ON_ERROR_STOP=1", "-h", folder, "-U", "postgres", "-d", "postgres"];
  const psql = (...args) => promisify(execFile)("psql", [...options, ...args], {env});
  try {
    for (const file of ["tests/fixtures/guild-auth.sql", ...["cloud-save", "player-profiles", "friends",
      "cloud-save-protection", "cloud-handoff", "game-security", "save-rejections"].map(name => `server/${name}.sql`)]) {
      await psql("-f", file);
    }
    await psql("-c", "insert into auth.users(id) values('11111111-1111-1111-1111-111111111111')");

    // An upload locks the save first and records its warning afterwards.
    // Hold the first lock until the migration is waiting for it.
    const save = psql("-c", `do $$
      begin
        lock table public.ro_cloud_saves in row exclusive mode;
        perform pg_advisory_lock(1);
        for i in 1..250 loop
          exit when exists(select from pg_locks where relation='public.ro_cloud_saves'::regclass and not granted);
          perform pg_sleep(0.02);
        end loop;
        assert exists(select from pg_locks where relation='public.ro_cloud_saves'::regclass and not granted), 'Migration never waited';
        insert into ro_guard.save_rejections(owner_id,operation,reason,equipment,outcome)
          values('11111111-1111-1111-1111-111111111111','sync','Unknown card','[]','warning');
      end;
    $$`);
    const locked = "select count(*) from pg_locks where locktype='advisory' and granted";
    for (let i = 0; i < 250 && (await psql("-c", locked)).stdout.trim() === "0"; i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const results = await Promise.allSettled([save, psql("-f", "server/game-security.sql")]);
    assert.deepEqual(results.filter(result => result.status === "rejected").map(result => result.reason.stderr), []);
    assert.equal((await psql("-c", "select count(*) from ro_guard.save_rejections")).stdout.trim(), "1");
  } finally {
    close();
  }
});
