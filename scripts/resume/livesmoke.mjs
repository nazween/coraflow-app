// Run the portal's own smoke list against production from this workstation, and compare two runs.
//
//   node livesmoke.mjs run <label>          request every line of the smoke list twice: straight to the
//                                          origin (the resort network path) and through the Cloudflare edge
//                                          (the 4G path). Saves both answers under the label. GET only.
//   node livesmoke.mjs compare <before> <after>
//                                          exit 0 only when both paths answer exactly as before.
//
// It is a wrapper around ops/coraflow/smoke.sh (the check the deploy rule names). It changes nothing
// on the server. Exit codes of "run": 0 both paths answered as the list expects; 1 otherwise.
// The last line of stdout is "@@CF@@ {json}".
import fs from "node:fs";
import path from "node:path";
import { BASH, PHP, PORTAL, WORK, emit, run, toPosix } from "./lib.mjs";

const BASE = "https://portal.coracoraresorts.com";
/** A Cloudflare edge address of the zone; the deploy log records it as the stand-in for the 4G path. */
const EDGE_RESOLVE = "--resolve portal.coracoraresorts.com:443:104.26.12.102";
const dir = path.join(WORK, "smoke");
const tool = path.join(WORK, "smoketool");
fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(tool, { recursive: true });

// A copy of the toolkit with CR stripped, so bash reads it however git checked the clone out.
for (const name of ["smoke.sh", "smoke-endpoints.txt"]) {
  const text = fs.readFileSync(path.join(PORTAL, "ops", "coraflow", name), "utf8").replace(/\r/g, "");
  fs.writeFileSync(path.join(tool, name), text);
}

async function smoke(label, networkPath) {
  const out = path.join(dir, `${label}-${networkPath}.txt`);
  const env = { PHP_BIN: PHP };
  if (networkPath === "edge") env.SMOKE_CURL_ARGS = EDGE_RESOLVE;
  const r = await run(BASH, [toPosix(path.join(tool, "smoke.sh")), "run", BASE], { env, timeoutMs: 15 * 60_000 });
  fs.writeFileSync(out, r.stdout);
  return { networkPath, exit: r.code, timedOut: r.timedOut, lines: r.stdout.split(/\r?\n/).filter((l) => l && !l.startsWith("smoke:")).length, stderr: r.stderr.slice(-1500), file: out };
}

const [command, a, b] = process.argv.slice(2);
if ((command === "run" || command === "after") && a) {
  const label = command === "after" ? `${a}-after` : a;
  const results = [];
  results.push(await smoke(label, "direct"));
  results.push(await smoke(label, "edge"));
  const ran = results.every((r) => r.exit === 0 && !r.timedOut && r.lines >= 10);
  let compared = null;
  if (command === "after" && ran) compared = await compare(a, label);
  emit({ ok: command === "after" ? compared?.ok === true : ran, label: a, results, compared });
  process.exit(command === "after" ? (compared?.ok === true ? 0 : 1) : ran ? 0 : 1);
}

async function compare(beforeLabel, afterLabel) {
  const results = [];
  for (const networkPath of ["direct", "edge"]) {
    const before = path.join(dir, `${beforeLabel}-${networkPath}.txt`);
    const after = path.join(dir, `${afterLabel}-${networkPath}.txt`);
    if (!fs.existsSync(before) || !fs.existsSync(after)) {
      results.push({ networkPath, exit: 2, note: "a saved run is missing", diff: "" });
      continue;
    }
    const r = await run(BASH, [toPosix(path.join(tool, "smoke.sh")), "compare", toPosix(before), toPosix(after)], { env: { PHP_BIN: PHP } });
    results.push({ networkPath, exit: r.code, diff: `${r.stdout}\n${r.stderr}`.trim().slice(0, 3000) });
  }
  return { ok: results.every((r) => r.exit === 0), before: beforeLabel, after: afterLabel, results };
}

if (command === "compare" && a && b) {
  const compared = await compare(a, b);
  emit({ ok: compared.ok, ...compared });
  process.exit(compared.ok ? 0 : 1);
}

console.error("usage: node livesmoke.mjs run <label> | node livesmoke.mjs after <label> | node livesmoke.mjs compare <before-label> <after-label>");
process.exit(2);
