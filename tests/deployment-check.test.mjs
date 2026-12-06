import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";

function fixture(run){
  const root=mkdtempSync(join(tmpdir(),"ro-deployment-"));
  const files={
    "index.html":'<link rel="stylesheet" href="style.css"><script type="module" src="main.js"></script>',
    "app-manifest.json":"{}","status.json":"{}","assets/manifest.json":"{}",
    "package.json":'{"type":"module"}',"main.js":'import "./dependency.js";',
    "dependency.js":"export const value=1;","style.css":"body{color:navy}",
  };
  for(const [name,body] of Object.entries(files)){
    mkdirSync(dirname(join(root,name)),{recursive:true});writeFileSync(join(root,name),body);
  }
  const cache=(paths=Object.keys(files))=>{
    const hash=createHash("sha256"),entries=[];
    for(const name of paths){
      const body=readFileSync(join(root,name));entries.push([name,body.length]);
      hash.update(name);hash.update("\0");hash.update(body);
    }
    const data=Buffer.from(JSON.stringify(entries)).toString("base64");
    writeFileSync(join(root,"sw.js"),`const SHELL = 'ro-shell-${hash.digest("hex").slice(0,12)}';\nconst PRECACHE = JSON.parse(atob('${data}'));\n`);
  };
  const check=()=>spawnSync("python3",[fileURLToPath(new URL("../scripts/check-deployment.py",import.meta.url)),"--root",root],{encoding:"utf8"});
  cache();
  try{run({root,cache,check,paths:Object.keys(files)});}finally{rmSync(root,{recursive:true,force:true});}
}

test("lightweight checks accept a complete shell and ignore external fonts without fetching them",()=>fixture(({root,cache,check})=>{
  writeFileSync(join(root,"index.html"),readFileSync(join(root,"index.html"),"utf8")+'<link rel="stylesheet" href="https://invalid.example/font.css">');
  cache();const result=check();assert.equal(result.status,0,result.stderr);
}));

test("a same-size code change still requires a new offline cache identity",()=>fixture(({root,check})=>{
  writeFileSync(join(root,"dependency.js"),"export const value=2;");
  const result=check();assert.equal(result.status,1);assert.match(result.stderr,/shell identity/);
}));

test("a missing deployable file fails before publication",()=>fixture(({root,check})=>{
  rmSync(join(root,"style.css"));const result=check();assert.equal(result.status,1);assert.match(result.stderr,/Missing local resource/);
}));

test("invalid required JSON fails lightweight validation",()=>fixture(({root,cache,check})=>{
  writeFileSync(join(root,"status.json"),"{invalid}");cache();assert.equal(check().status,1);
}));

test("relative static and dynamic imports must exist",()=>{
  for(const body of ['import "./missing.js";','const load=()=>import("./missing.js");'])fixture(({root,cache,check})=>{
    writeFileSync(join(root,"main.js"),body);cache();const result=check();assert.equal(result.status,1);assert.match(result.stderr,/missing.js/);
  });
});

test("an existing imported module must also be available offline",()=>fixture(({cache,check,paths})=>{
  cache(paths.filter(name=>name!=="dependency.js"));const result=check();assert.equal(result.status,1);assert.match(result.stderr,/missing from offline precache/);
}));

test("syntax errors are caught even when the cache manifest is up to date",()=>fixture(({root,cache,check})=>{
  writeFileSync(join(root,"dependency.js"),"export const value=;");cache();const result=check();assert.equal(result.status,1);assert.match(result.stderr,/JavaScript syntax error/);
}));

test("root-relative resources are rejected to preserve fork Pages subpaths",()=>fixture(({root,cache,check})=>{
  writeFileSync(join(root,"index.html"),'<script src="/main.js"></script>');cache();const result=check();assert.equal(result.status,1);assert.match(result.stderr,/not portable/);
}));
