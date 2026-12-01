// The strongest checks the two repositories have, run over the whole tree.
//
//   node wholecheck.mjs app [--only tsc,lint,jest,worklets]
//   node wholecheck.mjs portal [--only v1,all]
//
// app:    the four checks CI runs (npm run typecheck, npm run lint, npm test, npm run check:worklets),
//         called through node so no npm shell wrapper is needed. jest uses two workers to bound memory.
// portal: ops/coraflow/phpunit-baseline-check.php over tests/Feature/Api/V1, then over the rest of the suite,
//         one folder (or loose file) per run; both fail only on a failure that is not on the known baseline list.
//
// Exit code 0 only when every step that ran passed. The last line of stdout is "@@CF@@ {json}".
import fs from "node:fs";
import path from "node:path";
import { APP, PHP, PORTAL, WORK, emit, run, tail, withLock } from "./lib.mjs";

const target = process.argv[2];
const onlyIndex = process.argv.indexOf("--only");
const only = onlyIndex > 0 ? new Set(process.argv[onlyIndex + 1].split(",")) : null;
if (target !== "app" && target !== "portal") {
  console.error("usage: node wholecheck.mjs app|portal [--only a,b]");
  process.exit(2);
}
const want = (name) => only === null || only.has(name);

const result = { target, ok: true, steps: {} };
const HOUR = 60 * 60_000;

function jestSummary(text) {
  const tests = /Tests:\s+(?:(\d+) failed, )?(?:(\d+) skipped, )?(\d+) passed(?:, (\d+) total)?/.exec(text);
  const suites = /Test Suites:\s+(?:(\d+) failed, )?(?:(\d+) skipped, )?(\d+) passed/.exec(text);
  return { failed: Number(tests?.[1] ?? 0), passed: Number(tests?.[3] ?? 0), suitesFailed: Number(suites?.[1] ?? 0) };
}

function record(name, r, extra = {}) {
  result.steps[name] = { code: r.code, timedOut: r.timedOut, seconds: Math.round(r.ms / 1000), ...extra, tail: tail(`${r.stdout}\n${r.stderr}`, 7000) };
  if (r.code !== 0 || r.timedOut) result.ok = false;
  console.log(`${name}: exit ${r.code}${r.timedOut ? " (timed out)" : ""} in ${Math.round(r.ms / 1000)} s`);
}

if (target === "app") {
  await withLock("heavy", async () => {
    if (want("gen")) {
      const gen = await run("node", ["scripts/gen-modules.mjs"], { cwd: APP });
      if (gen.code !== 0) record("gen-modules", gen);
    }
    if (want("tsc")) record("tsc", await run("node", ["node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false"], { cwd: APP, timeoutMs: 30 * 60_000 }));
    if (want("lint")) {
      // What `expo lint` runs: eslint with the project's own flat config.
      record("lint", await run("node", ["node_modules/expo/bin/cli", "lint"], { cwd: APP, timeoutMs: 30 * 60_000 }));
    }
    if (want("jest")) {
      const jest = await run("node", ["node_modules/jest/bin/jest.js", "--maxWorkers=2", "--ci", "--silent"], { cwd: APP, timeoutMs: 4 * HOUR });
      record("jest", jest, jestSummary(jest.stdout));
    }
    if (want("worklets")) record("worklets", await run("node", ["scripts/check-worklets.cjs", "."], { cwd: APP, timeoutMs: 20 * 60_000 }));
  });
} else {
  // One phpunit process per folder (or per loose file). A single process over 650 test files grows towards
  // PHP's 1 GB memory limit, and a crash there would say nothing about the code. The baseline check is the
  // project's own script, run once per chunk.
  const baseline = path.join(APP, "docs", "research", "phpunit-baseline.md");
  const exists = (rel) => fs.existsSync(path.join(PORTAL, rel));
  const dirs = (rel) => (exists(rel) ? fs.readdirSync(path.join(PORTAL, rel), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${rel}/${e.name}`) : []);
  const files = (rel) => (exists(rel) ? fs.readdirSync(path.join(PORTAL, rel), { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith("Test.php")).map((e) => `${rel}/${e.name}`) : []);
  const v1 = "tests/Feature/Api/V1";
  const v1Chunks = dirs(v1).concat(files(v1));
  // Everything else: the whole suite minus the v1 folder, which the step before has just run.
  const otherChunks = [
    ...files("tests/Feature"),
    ...dirs("tests/Feature").filter((d) => d !== "tests/Feature/Api"),
    ...dirs("tests/Feature/Api").filter((d) => d !== v1),
    ...files("tests/Unit"),
    ...dirs("tests/Unit"),
  ].sort();
  const parse = (text) => {
    const m = /failed or errored: (\d+), on the baseline list: (\d+), new: (\d+)/.exec(text);
    const grab = /NEW failures \(not on the baseline list\):\r?\n((?:[ \t]+.*\r?\n?)+)/.exec(text);
    return {
      failed: Number(m?.[1] ?? -1),
      onBaseline: Number(m?.[2] ?? -1),
      fresh: Number(m?.[3] ?? -1),
      freshNames: grab ? grab[1].split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [],
    };
  };
  const runChunks = async (name, chunks) => {
    const started = Date.now();
    const total = { chunks: chunks.length, failedChunks: [], failed: 0, onBaseline: 0, fresh: 0, freshNames: [], tails: [] };
    for (const chunk of chunks) {
      const r = await run(PHP, ["ops/coraflow/phpunit-baseline-check.php", baseline, chunk], { cwd: PORTAL, timeoutMs: 40 * 60_000 });
      const p = parse(r.stdout);
      total.failed += Math.max(p.failed, 0);
      total.onBaseline += Math.max(p.onBaseline, 0);
      total.fresh += Math.max(p.fresh, 0);
      if (r.code !== 0 || r.timedOut || p.failed < 0) {
        total.failedChunks.push(`${chunk}${r.timedOut ? " (timed out)" : ""}`);
        total.freshNames.push(...p.freshNames.slice(0, 12));
        total.tails.push(`== ${chunk} (exit ${r.code}${r.timedOut ? ", timed out" : ""})\n${tail(`${r.stdout}\n${r.stderr}`, 2500)}`);
      }
    }
    const exit = total.failedChunks.length === 0 ? 0 : 1;
    result.steps[name] = { code: exit, seconds: Math.round((Date.now() - started) / 1000), chunks: total.chunks, failed: total.failed, onBaseline: total.onBaseline, fresh: total.fresh, newFailures: total.freshNames.slice(0, 40), tail: total.tails.join("\n\n").slice(-7000) };
    if (exit !== 0) result.ok = false;
    console.log(`${name}: ${total.chunks} chunks, ${total.failedChunks.length} with a new failure, in ${Math.round((Date.now() - started) / 1000)} s`);
  };
  if (want("v1")) await runChunks("phpunit-v1", v1Chunks);
  const first = result.steps["phpunit-v1"];
  if (want("all") && (!first || first.code === 0)) await runChunks("phpunit-all", otherChunks);
  else if (want("all")) result.steps["phpunit-all"] = { code: 1, skipped: true, reason: "the v1 folder has new failures; the rest of the suite waits until they are fixed" };
}

emit(result);
process.exit(result.ok ? 0 : 1);
