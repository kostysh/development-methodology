import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { add, config, fixture, git, makeEnv, mod, operate } from "./train-runtime-fixture.ts";

// Build the fixture from the installed Node runtime and its libraries, offline.
let nodeFixture: { tag: string; id: string } | undefined;
before(() => {
  const root = mkdtempSync(join(tmpdir(), "methodology-node-fixture-"));
  const image = join(root, "image");
  const archive = join(root, "fixture.tar");
  const tag = "methodology-train-isolation-" + root.split("-").at(-1)!.toLowerCase();
  try {
    mkdirSync(image);
    copyFileSync(process.execPath, join(image, "node"));
    const dependencies = execFileSync("ldd", [process.execPath], { encoding: "utf8" });
    for (const [, path] of dependencies.matchAll(/^[ \t]*(?:\S+[ \t]+=>[ \t]+)?(\/.+?)[ \t]+\(/gm)) {
      const target = join(image, path.slice(1));
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(path, target);
    }
    copyFileSync(fileURLToPath(new URL("./oci-node-probe.ts", import.meta.url)), join(image, "probe.ts"));
    execFileSync("tar", ["--owner=0", "--group=0", "--mode=a+rX", "-cf", archive, "-C", image, "."]);
    const id = execFileSync("docker", ["import", "--change", 'ENTRYPOINT ["/node","/probe.ts"]', archive, tag],
      { encoding: "utf8" }).trim();
    nodeFixture = { tag, id };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

after(() => {
  if (nodeFixture) execFileSync("docker", ["image", "rm", nodeFixture.tag], { stdio: "pipe" });
});

test("the actual OCI verifier sees the exact files without writer credentials, host Git data or writable candidate/authority", async t => {
  const root=fixture(); t.after(()=>rmSync(root,{recursive:true,force:true}));
  const c=config(root);
  c.suiteImage=nodeFixture!.id;
  add(root,1,"content","accepted $Id$ bytes");
  const sentinel=join(root,"writer-secret"); writeFileSync(sentinel,"writer only");
  const author=join(root,"author"); symlinkSync(sentinel,join(author,"outside-secret"));
  writeFileSync(join(author,".gitattributes"),"content ident\n");
  git(author,"add",".gitattributes","outside-secret"); git(author,"commit","-m","reference outside candidate");
  git(author,"push",join(root,"remote.git"),"HEAD:refs/pull/1/head");
  const {runSuite}=await mod("suite");
  const env = makeEnv(root,()=>{throw new Error("unreachable");}); env.suite=runSuite;
  const previous = process.env.GH_TOKEN; process.env.GH_TOKEN="disposable-fixture-secret";
  const oldMask=process.umask(0o077);
  try {
    const r=await operate(c,{},env); assert.deepEqual(r.incidents,[]);
    assert.deepEqual(r.integrated,[1]); assert.deepEqual(r.attempts.map(a=>a.result),[{result:"pass"}]);
  } finally { process.umask(oldMask); if(previous === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN=previous; }
});

test("the packaged verifier exercises fresh PostgreSQL on full and targeted runs and releases its resources",async t=>{
  const {realpathSync,cpSync,readFileSync}=await import("node:fs");
  const {randomUUID}=await import("node:crypto");
  const {Objects}=await import("./train-runtime-fixture.ts");
  const root=fixture();t.after(()=>rmSync(root,{recursive:true,force:true}));
  const src=process.env.METHODOLOGY_TRAIN_BIN?resolve(dirname(realpathSync(process.env.METHODOLOGY_TRAIN_BIN)),"../assets/train/verifier"):
    fileURLToPath(new URL("../assets/train/verifier/",import.meta.url));
  const base=readFileSync(join(src,"Dockerfile"),"utf8").match(/^ARG VERIFY_BASE=(\S+)/m)![1];
  const docker=(...args:string[])=>execFileSync("docker",args,{encoding:"utf8",stdio:["ignore","pipe","pipe"],
    env:{...process.env,BUILDX_CONFIG:join(root,"buildx")}}).trim();
  const c=config(root);
  c.suiteImage=docker("build","--network=none","-q",src);
  c.postgresImage=base;
  const dir=join(root,"run","git");mkdirSync(dir,{recursive:true});
  const obj=new Objects(dir,join(root,"remote.git"),"main",Date.now()+100000);obj.init();
  const edit=join(root,"author");
  writeFileSync(join(edit,"README.md"),"Reference\n");writeFileSync(join(edit,"products.csv"),"id,price_cents\n1,125\n");
  git(edit,"add","README.md","products.csv");git(edit,"commit","-m","contract input");git(edit,"push",obj.remote,"HEAD:main");
  const sha=obj.base(),id=randomUUID(); const {runSuite}=await mod("suite");
  assert.deepEqual(runSuite(c,obj,id,"full",sha,[]),{result:"pass"});
  writeFileSync(join(edit,"products.csv"),"id,price_cents\n1,999\n");git(edit,"add","products.csv");git(edit,"commit","-m","different observed value");
  git(edit,"push",obj.remote,"HEAD:main");
  // The final postmaster can exist before its socket accepts connections. Make
  // its first real pg_isready probe use a missing socket, then probe normally.
  const probeContext=join(root,"postgres-readiness");mkdirSync(probeContext);
  writeFileSync(join(probeContext,"Dockerfile"),`FROM ${base}
COPY --chmod=0555 pg_isready /test-probe/pg_isready
ENV PATH="/test-probe:\${PATH}"
`);
  writeFileSync(join(probeContext,"pg_isready"),`#!/bin/sh
PATH=\${PATH#/test-probe:}
log=/socket/readiness-codes
if [ ! -e "$log" ]; then
  set -- -q -h /socket/absent -U postgres
fi
pg_isready "$@"
status=$?
printf '%s %s\\n' "$(cat /proc/1/comm)" "$status" >> "$log"
exit "$status"
`);
  const probeImage=docker("build","--network=none","--label","methodology.test="+id,"-q",probeContext);
  t.after(()=>docker("image","rm",probeImage));
  const targeted=runSuite({...c,postgresImage:probeImage},obj,id,"targeted",obj.base(),["postgres-roundtrip"]);
  const probes=readFileSync(join(root,"run","db-socket","readiness-codes"),"utf8").trim().split("\n");
  assert.equal(probes[0],"postgres 2");
  assert.deepEqual(targeted,{result:"fail",tests:["postgres-roundtrip"]},`PostgreSQL readiness probes: ${probes.join(", ")}`);
  assert.equal(probes.at(-1),"postgres 0");
  assert.deepEqual(runSuite(c,obj,id,"docs",sha,[]),{result:"pass"});
  // The trusted oracle contacts the separately running candidate over
  // loopback and observes the bytes served from the exact selected tree.
  c.serviceImage=nodeFixture!.id;
  const oracle=join(root,"oracle");cpSync(src,oracle,{recursive:true});
  writeFileSync(join(oracle,"full.list"),"service-readback\n");
  writeFileSync(join(oracle,"cases","service-readback"),`#!/bin/bash
for i in 1 2 3 4 5; do
  if exec 3<>/dev/tcp/127.0.0.1/8098; then grep -qx '1,125' <&3; exit $?; fi
  sleep 0.1
done
exit 2
`,{mode:0o755});
  c.suiteImage=docker("build","--network=none","--label","methodology.test="+id,"-q",oracle);
  t.after(()=>docker("image","rm",c.suiteImage));
  assert.deepEqual(runSuite(c,obj,id,"targeted",sha,["service-readback"]),{result:"pass"});
  assert.equal(docker("ps","-aq","--filter","label=methodology.train.run="+id),"");
});
