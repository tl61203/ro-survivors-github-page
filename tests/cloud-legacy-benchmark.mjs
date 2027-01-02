// node tests/cloud-legacy-benchmark.mjs [baseline ref] [previous ref] [--concurrent] [--sales] > results.csv
// Uses only the disposable Unix socket created below. Run on an idle machine.
import {createInterface} from "node:readline";
import {execFileSync, spawn, spawnSync} from "node:child_process";
import {mkdtempSync, rmSync, readFileSync} from "node:fs";
import assert from "node:assert/strict";

const concurrent=process.argv.includes("--concurrent");
const sales=process.argv.includes("--sales");
const [baseline="origin/main",previous]=process.argv.slice(2).filter(arg=>!arg.startsWith("--"));
const versions={postgres:"baseline",compat:"paced"};
if (previous) versions.previous="previous";
function usage(stderr) {
  return Array.from(stderr.matchAll(/([\d.]+) s user, ([\d.]+) s system,/g),
    m => ((Number(m[1])+Number(m[2]))*1000).toFixed(3));
}
const tmp = mkdtempSync("/tmp/ro-legacy-bench-");
const env = {...process.env, LC_ALL:process.platform==="darwin" ? "en_US.UTF-8" : "C"};
delete env.PGHOSTADDR;
delete env.PGSERVICE;
const run = (program,args) => execFileSync(program,args,{env,encoding:"utf8",stdio:"pipe"});
const ctl = (...args) => run("pg_ctl",["-D",tmp+"/db",...args]);
function sql(database, input) {
  const r = spawnSync("psql",["-XqAt","-v","ON_ERROR_STOP=1","-h",tmp,"-U","postgres","-d",database],
    {env,encoding:"utf8",input});
  if (r.status !== 0) throw new Error(r.stderr);
  return r;
}
const fixture = readFileSync("tests/cloud-legacy-benchmark.sql","utf8");
// --sales compares main against the new writer and optionally the last
// paced version (c60fd4bd), which preserved a rescue copy on missing gear.
const cases = sales ? [
  ["small",0,0],["modern",5000,4446],["run",5000,0],
  ["sale",436,0],["sale",5000,4446],["batch",5000,4446],["clear",5000,0],
  ["bad_sale",5000,4446],["sale_archive",5000,4446,13900000],
  ["unsafe",5000,4446,13900000],["archive",5000,4446,13900000],
] : [
  ["small",0,0],["modern",4999,0],["run",5000,0],
  ["unsplit",0,0,1500000],["flat",436,0],["drop",436,0],["drop",4975,0],["append",4975,0],
  ["flat",5000,0],["flat",5000,4446],["modern",5000,4446],
  ["unsafe",5000,4446],["overfull",5000,0],["rotate",436,0],
  ["unsafe",5000,4446,13900000],["flat",5000,4446,13900000],["archive",5000,4446,13900000],
];
// Four distinct authenticated sessions start together. Keep each transaction
// open until all RPCs have returned so the contenders actually overlap.
// WAL is cluster-wide: take one LSN difference for the whole group.
async function simultaneous(db,kind,wh,reserve,padding,version,round) {
  const clients = Array.from({length:4},()=>{
    const proc = spawn("psql",["-XqAt","-v","ON_ERROR_STOP=1","-h",tmp,"-U","postgres","-d",db],{env});
    let stderr="";
    proc.stderr.on("data",chunk=>{stderr+=chunk;});
    const closed = new Promise(resolve=>proc.once("close",resolve));
    const lines = createInterface({input:proc.stdout})[Symbol.asyncIterator]();
    async function line() {
      const result=await lines.next();
      if (result.done) throw new Error(stderr);
      return result.value;
    }
    proc.stdin.write(fixture+`
      begin;
      set local plpgsql.check_asserts=on;
      set local statement_timeout='35s';
      select pg_temp.legacy_setup('${kind}',${wh},${reserve},${padding});
      set local client_min_messages=log;
      set local log_statement_stats=on;
      \\echo ready
    `);
    return {proc,closed,line,stats:()=>usage(stderr)};
  });
  try {
    await Promise.all(clients.map(async c=>{
      assert.equal(await c.line(),"");
      assert.equal(await c.line(),"ready");
    }));
    const start=sql(db,"select pg_current_wal_insert_lsn()").stdout.trim();
    const rows=await Promise.all(clients.map(async c=>{
      c.proc.stdin.write("select * from pg_temp.legacy_sample();\nset local log_statement_stats=off;\n");
      return (await c.line()).split("|");
    }));
    const wal=sql(db,`select pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'${start}')`).stdout.trim();
    const saved=rows.filter(([s])=>s==="saved").length;
    const rejected=rows.filter(([s])=>s==="PT422").length;
    const delayed=rows.filter(([s])=>s==="PT429").length;
    const normal=kind==="modern";
    const limited=version==="paced" || (sales && version==="previous" && kind!=="clear");
    const rejectedBeforeSale=sales && version==="previous" && kind!=="archive";
    const expected=normal ? 4 : version==="baseline" || kind==="unsafe" || rejectedBeforeSale ? 0 : limited ? 1 : 4;
    assert.equal(delayed,limited && !normal ? 3 : 0);
    assert.equal(saved,expected);
    assert.equal(saved+delayed+rejected,4);
    // A rollback must release the gate for the next account. No setup or
    // rollback WAL is included in the measurement above.
    for (const c of clients) c.proc.stdin.end("rollback;\n");
    await Promise.all(clients.map(async c=>assert.equal(await c.closed,0)));
    const cpu=clients.reduce((n,c)=>n+Number(c.stats()[0]),0);
    assert.ok(cpu>0);
    console.log([version,kind,wh,reserve,padding,round,saved,rejected,delayed,cpu.toFixed(3),wal,
      Math.max(...rows.map(row=>Number(row[2])))].join(","));
  } finally {
    for (const c of clients) if (!c.proc.stdin.writableEnded) c.proc.stdin.end();
  }
}

let started=false;
try {
  run("initdb",["-D",tmp+"/db","-U","postgres","-E","UTF8","--no-locale","--wal-segsize=4","--auth-local=trust","--auth-host=reject"]);
  ctl("-o",`-k ${tmp} -h '' -c autovacuum=off -c checkpoint_timeout=1h -c max_wal_size=512MB -c min_wal_size=8MB -c wal_recycle=off`,"-l",tmp+"/log","start");
  started=true;
  sql("postgres",readFileSync("tests/fixtures/guild-auth.sql","utf8"));
  for (const file of ["cloud-save","player-profiles","friends","cloud-save-protection","cloud-handoff",
    "game-security","save-rejections","account-deletion","cloud-run-sync","cloud-full-transport","cloud-warehouse","cloud-bag"]) {
    sql("postgres",run("git",["show",baseline+":server/"+file+".sql"]));
  }
  sql("postgres","update ro_guard.run_sync set enabled=true,bundle_full_bag=true; create database compat template postgres;");
  sql("compat",readFileSync("server/cloud-bag.sql","utf8"));
  if (previous) {
    sql("postgres","create database previous template postgres;");
    sql("previous",run("git",["show",previous+":server/cloud-bag.sql"]));
  }
  console.log("version,case,warehouse,reserve,padding,round,"+(concurrent ?
    "saved,rejected,delayed,cpu_ms,wal_bytes,max_rpc_ms" : "step,status,cpu_ms,wal_bytes,rpc_ms"));
  const series=concurrent ? cases.filter(([kind,wh,reserve,pad])=>
    (kind==="modern" && reserve) || (kind==="drop" && wh===4975) ||
    (sales && ((kind==="sale" && wh===5000) || kind==="sale_archive" || kind==="clear")) ||
    (pad && ["unsafe","archive"].includes(kind))) : cases;
  const order=Object.keys(versions);
  for (let round=1; round<=3; round++) {
    order.push(order.shift());
    for (const [kind,wh,reserve,padding=0] of series) for (const db of order) {
      const count = padding ? 3 : 8;
      const version=versions[db];
      // Reclaim rolled-back TOAST and WAL between large cases. Do not
      // perform maintenance while any RPC or its LSN range is being timed.
      if (padding || wh===4975) sql(db,"vacuum;\ncheckpoint;");

      if (concurrent) {
        await simultaneous(db,kind,wh,reserve,padding,version,round);
        if (padding) sql(db,"vacuum;\ncheckpoint;");
        continue;
      }
      const {stderr,stdout}=sql(db,fixture+`
        begin;
        set local plpgsql.check_asserts=on;
        select pg_temp.legacy_setup('${kind}',${wh},${reserve},${padding});
        set local client_min_messages=log;
        set local log_statement_stats=on;
        ${"select * from pg_temp.legacy_sample();\n".repeat(count)}
        set local log_statement_stats=off;
        rollback;`);
      // getrusage includes the small SQL harness, including payload building.
      const cpu=usage(stderr);
      const rows=stdout.trim().split("\n");
      assert.equal(cpu.length,count+1); // final SET ... off also logs its own usage
      assert.equal(rows.length,count);
      const normal=["small","modern","run","append"].includes(kind);
      const missing=sales && ["sale","batch","clear","sale_archive"].includes(kind);
      const expected=normal || kind==="unsplit" || (version!=="baseline" && !["overfull","unsafe","bad_sale"].includes(kind)
        && !(missing && version==="previous"))
        ? "saved" : "PT422";
      const limited=version==="paced" || (sales && version==="previous" && kind!=="clear");
      // A completed clear leaves a small 1,000-piece head. Subsequent
      // character progress no longer requires a large conversion.
      const paced=limited && !normal && kind!=="clear" && (wh>=4096 || padding>=1048576);
      rows.forEach((row,i)=>{
        const [status,wal,ms]=row.split("|");
        assert.equal(status, i && paced ? "PT429" : expected,kind);
        console.log([version,kind,wh,reserve,padding,round,i+1,status,cpu[i],wal,ms].join(","));
      });
    }
  }
} finally {
  if (started) ctl("-m","fast","stop");
  rmSync(tmp,{recursive:true,force:true});
}
