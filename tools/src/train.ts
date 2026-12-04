#!/usr/bin/env node
import { parseArgs } from "node:util";
import packageInfo from "../package.json" with {type:"json"};
import { readConfig } from "./train/config.js";
import { evidence } from "./train/evidence.js";
import { publishReview } from "./train/publish-review.js";
import { ownerNotify, ownerTrain } from "./train/owner.js";
import { ownerScope } from "./train/owner-scope.js";
import { operate } from "./train/operate.js";
import { morning, observe } from "./train/report.js";
import { history } from "./train/state.js";

const usage = "Usage: methodology-train run PROFILE [--scheduled [--slot UTC_HOUR] | --pr NUMBER [--docs]]\n" +
  "       methodology-train report PROFILE FROM_UTC THROUGH_UTC\n" +
  "       methodology-train observations PROFILE\n" +
  "       methodology-train owner-prepare PROFILE BATCH\n" +
  "       methodology-train owner-check|owner-publish PROFILE BATCH CANDIDATE\n" +
  "       methodology-train owner-scope POLICY BARE_REPO BASE HEAD [--before PREVIOUS]\n" +
  "       methodology-train owner-notify PROFILE [DECISIONS]\n" +
  "       methodology-train identity|export-checks|admission POLICY PR HEAD REF\n" +
  "       methodology-train publish-review POLICY PR HEAD REF VERDICT [--owner-message REFERENCE]";
try {
  const { values, positionals } = parseArgs({allowPositionals:true, options:{help:{type:"boolean"},version:{type:"boolean"},
    "owner-message":{type:"string"},scheduled:{type:"boolean"},slot:{type:"string"},pr:{type:"string"},docs:{type:"boolean"},
    before:{type:"string"}}});
  if (process.argv.length === 3 && values.help) console.log(usage);
  else if (process.argv.length === 3 && values.version) console.log(packageInfo.version);
  else if (positionals[0] === "owner-scope") {
    if (positionals.length !== 5 || Object.keys(values).some(key => key !== "before")) throw new Error(usage);
    const [, policy, directory, base, head] = positionals;
    console.log(JSON.stringify(ownerScope(policy, directory, base, head, values.before)));
  }
  else if (positionals[0] === "owner-notify") {
    if (positionals.length < 2 || positionals.length > 3 || Object.keys(values).length) throw new Error(usage);
    const result = ownerNotify(positionals[1], positionals[2]);
    console.log(JSON.stringify(result));
    if (result.status === "hold") process.exitCode = 1;
  }
  else if (positionals[0] === "owner-prepare" || positionals[0] === "owner-check" || positionals[0] === "owner-publish") {
    const op = positionals[0];
    if (Object.keys(values).length || positionals.length !== (op === "owner-prepare" ? 3 : 4)) throw new Error(usage);
    const result = await ownerTrain(op, positionals[1], positionals[2], positionals[3]);
    console.log(JSON.stringify(result));
    if (result.status === "pending") process.exitCode = 75;
    if (result.status === "fail" || result.status === "hold") process.exitCode = 1;
  }
  else if (["identity","export-checks","admission"].includes(positionals[0]) && positionals.length === 5 && !Object.keys(values).length) {
    const [op,path,pr,head,ref] = positionals;
    console.log(JSON.stringify(evidence(op,path,pr,head,ref)));
  } else if (positionals[0] === "publish-review" && positionals.length === 6 && Object.keys(values).every(k=>k==="owner-message")) {
    const [,path,pr,head,ref,verdict] = positionals;
    console.log(JSON.stringify(publishReview(path,pr,head,ref,verdict,values["owner-message"])));
  } else {
    const [op, path, from, through] = positionals;
    if (values["owner-message"] !== undefined || values.before !== undefined || !path ||
      !["run","report","observations"].includes(op) || values.help || values.version ||
      positionals.length !== (op === "report" ? 4 : 2) ||
      (op !== "run" && Object.keys(values).length) || (values.docs && !values.pr) ||
      (values.slot !== undefined && !values.scheduled) || (values.scheduled && values.pr) || (values.pr !== undefined && (!/^[1-9]\d*$/.test(values.pr) || !Number.isSafeInteger(Number(values.pr)))))
      throw new Error(usage);
    const c = readConfig(path);
    if (op === "report") console.log(JSON.stringify(morning(c,from,through),null,2));
    else if (op === "observations") {
      if (!c.metrics) throw new Error("Missing bound metrics profile");
      for (const r of history(c)) observe(c,r);
    } else {
      const r = await operate(c,{pr: values.pr ? Number(values.pr):undefined, docs:values.docs, scheduled:values.scheduled, slot:values.slot});
      console.log(JSON.stringify(r,null,2));
      if (r.retryable) process.exitCode = 75;
      else if (r.incidents.length || r.decisions.length) process.exitCode = 1;
    }
  }
} catch (error) {
  console.error("methodology-train: " + (error as Error).message); process.exitCode = 2;
}
