// Each test has its own PostgreSQL cluster, with only a private local socket.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function temporaryPostgres(prefix, env = process.env) {
  const root = process.platform === "win32" ? tmpdir() : "/tmp";
  const folder = mkdtempSync(join(root, prefix)).replaceAll("\\", "/");
  const data = folder + "/pg";
  // A background postgres.exe can inherit a pipe and keep execFileSync waiting.
  const control = (...args) => execFileSync("pg_ctl", ["-D", data, ...args],
    { env, windowsHide: true, stdio: process.platform === "win32" ? "ignore" : "pipe" });
  let started = false;
  function close() {
    if (started) control("-m", "fast", "stop");
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
  try {
    execFileSync("initdb", ["-D", data, "-U", "postgres", "-E", "UTF8", "--no-locale",
      "--auth-local=trust", "--auth-host=reject"], { env, windowsHide: true, stdio: "pipe" });
    // Avoid platform-dependent quoting of pg_ctl -o and paths containing spaces.
    const escaped = folder.replaceAll("'", "''");
    appendFileSync(data + "/postgresql.conf",
      `\nlisten_addresses = ''\nunix_socket_directories = '${escaped}'\n`);
    control("-l", folder + "/pg.log", "start");
    started = true;
    return { folder, close };
  } catch (error) {
    close();
    throw error;
  }
}
