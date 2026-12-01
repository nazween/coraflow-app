// Per-task gate: run the checks that can decide a CoraFlow task, and print one JSON line.
//
//   node check.mjs <task-id>
//   node check.mjs <repo:path> [<repo:path>...]      the same checks over paths the orchestrator names
//
// App task:      gen-modules, tsc (errors counted only under the task's owned paths), eslint on the
//                owned source files, jest on the owned test files. Run under a machine-wide lock, so
//                two tasks never run heavy test processes at the same time.
// Portal task:   php -l on every owned PHP file, phpunit on the owned test files and folders.
// Docs task:     nothing can be checked by a command; the independent review is the check.
//
// Exit code 0 only when every check that ran passed. The last line of stdout is "@@CF@@ {json}".
import fs from "node:fs";
import path from "node:path";
import {
  APP,
  PHP,
  PORTAL,
  emit,
  isCodeFile,
  isPhpFile,
  isTestFile,
  listOwned,
  readTask,
  run,
  tail,
  withLock,
} from "./lib.mjs";

const argv = process.argv.slice(2);
if (argv.length === 0) {
  console.error("usage: node check.mjs <task-id> | node check.mjs <repo:path>...");
  process.exit(2);
}

/** A task id has no colon; "app:src/x" names repository paths directly (several may be given). */
function readTaskOrPaths(args) {
  if (!args[0].includes(":")) return readTask(args[0]);
  const task = { id: "custom", title: "", paths: { app: [], portal: [] }, live: [] };
  for (const spec of args) {
    const colon = spec.indexOf(":");
    const repo = spec.slice(0, colon);
    if (repo === "app" || repo === "portal") {
      task.paths[repo].push(spec.slice(colon + 1).replace(/\\/g, "/").replace(/\/+$/, ""));
    }
  }
  return task;
}

const JEST_TIMEOUT = 25 * 60_000;
const TSC_TIMEOUT = 12 * 60_000;

function under(rel, prefixes) {
  return prefixes.some((p) => rel === p || rel.startsWith(`${p}/`));
}

function jestSummary(text) {
  const tests = /Tests:\s+(?:(\d+) failed, )?(?:(\d+) skipped, )?(\d+) passed(?:, (\d+) total)?/.exec(text);
  const suites = /Test Suites:\s+(?:(\d+) failed, )?(?:(\d+) skipped, )?(\d+) passed/.exec(text);
  return {
    failed: Number(tests?.[1] ?? 0),
    passed: Number(tests?.[3] ?? 0),
    suitesFailed: Number(suites?.[1] ?? 0),
  };
}

function phpunitSummary(text) {
  const ok = /\bOK \((\d+) tests?, (\d+) assertions?\)/.exec(text);
  if (ok) return { ok: true, tests: Number(ok[1]), failures: 0, errors: 0 };
  const bad = /Tests: (\d+), Assertions: (\d+),(?: Failures: (\d+))?(?:, Errors: (\d+))?/.exec(text);
  return { ok: false, tests: Number(bad?.[1] ?? 0), failures: Number(bad?.[3] ?? 0), errors: Number(bad?.[4] ?? 0) };
}

const task = readTaskOrPaths(argv);
const taskId = task.id;
const result = { ok: true, task: taskId, note: "", app: null, portal: null };

const appOwned = listOwned(APP, task.paths.app);
const appCode = appOwned.filter(isCodeFile);
const appTests = appOwned.filter(isTestFile);

if (appCode.length > 0) {
  const app = { files: appOwned.length, testFiles: appTests.length, tsc: null, eslint: null, jest: null };
  result.app = app;
  // Two tasks may run their checks at the same time; a third waits for a free slot.
  await withLock("heavy", async () => {
    const gen = await run("node", ["scripts/gen-modules.mjs"], { cwd: APP });
    if (gen.code !== 0) {
      app.tsc = { ran: false, problem: `gen-modules exited ${gen.code}`, sample: tail(gen.stderr || gen.stdout, 2000) };
      return;
    }
    const tsc = await run("node", ["node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false"], {
      cwd: APP,
      timeoutMs: TSC_TIMEOUT,
    });
    const text = `${tsc.stdout}\n${tsc.stderr}`;
    const fileOf = (line) => /^([^\s(]+)\(\d+,\d+\): error TS\d+/.exec(line)?.[1]?.replace(/\\/g, "/");
    const all = text.split(/\r?\n/).map(fileOf).filter((file) => file !== undefined);
    const mine = all.filter((file) => under(file, task.paths.app));
    app.tsc = {
      ran: true,
      code: tsc.code,
      timedOut: tsc.timedOut,
      ownedErrors: mine.length,
      otherErrors: all.length - mine.length,
      sample: text
        .split(/\r?\n/)
        .filter((line) => {
          const file = fileOf(line);
          return file !== undefined && under(file, task.paths.app);
        })
        .slice(0, 30)
        .join("\n"),
    };
    const eslint = await run("node", ["node_modules/eslint/bin/eslint.js", ...appCode], { cwd: APP, timeoutMs: 10 * 60_000 });
    app.eslint = { code: eslint.code, timedOut: eslint.timedOut, tail: tail(`${eslint.stdout}\n${eslint.stderr}`, 4000) };
    if (appTests.length > 0) {
      const jest = await run(
        "node",
        ["node_modules/jest/bin/jest.js", "--runTestsByPath", ...appTests, "--maxWorkers=2", "--ci", "--silent"],
        { cwd: APP, timeoutMs: JEST_TIMEOUT },
      );
      app.jest = {
        code: jest.code,
        timedOut: jest.timedOut,
        seconds: Math.round(jest.ms / 1000),
        ...jestSummary(jest.stdout),
        tail: tail(`${jest.stdout}\n${jest.stderr}`, 6000),
      };
    }
  }, { slots: 2 });
  // A tsc that exits non-zero while listing no error at all (a config problem or a crash) is not a pass.
  const tscOk =
    app.tsc?.ran === true && app.tsc.ownedErrors === 0 && !app.tsc.timedOut && (app.tsc.code === 0 || app.tsc.otherErrors > 0);
  const eslintOk = app.eslint !== null && app.eslint.code === 0 && !app.eslint.timedOut;
  const jestOk = app.jest === null || (app.jest.code === 0 && !app.jest.timedOut);
  result.ok = tscOk && eslintOk && jestOk;
} else if (task.paths.app.length > 0) {
  result.note = "docs-only task: no command can check it; the independent review is the check";
}

const portalOwned = listOwned(PORTAL, task.paths.portal);
const portalPhp = portalOwned.filter((rel) => isPhpFile(rel) && !rel.startsWith("tests/"));
const portalTests = task.paths.portal.filter((rel) => rel.startsWith("tests/") && fs.existsSync(path.join(PORTAL, rel)));

if (portalOwned.length > 0) {
  const portal = { files: portalOwned.length, lintFailures: [], phpunit: null };
  result.portal = portal;
  for (const rel of portalPhp) {
    const lint = await run(PHP, ["-l", rel], { cwd: PORTAL });
    if (lint.code !== 0) portal.lintFailures.push(`${rel}: ${tail(lint.stdout, 300).trim()}`);
  }
  if (portalTests.length > 0) {
    const phpunit = await run(PHP, ["vendor/bin/phpunit", ...portalTests], { cwd: PORTAL, timeoutMs: 40 * 60_000 });
    portal.phpunit = {
      code: phpunit.code,
      timedOut: phpunit.timedOut,
      seconds: Math.round(phpunit.ms / 1000),
      ...phpunitSummary(phpunit.stdout),
      tail: tail(`${phpunit.stdout}\n${phpunit.stderr}`, 6000),
    };
  }
  result.ok =
    result.ok &&
    portal.lintFailures.length === 0 &&
    (portal.phpunit === null || (portal.phpunit.code === 0 && !portal.phpunit.timedOut));
}

if (result.app === null && result.portal === null) {
  result.note = result.note || "no owned repository files (deploy task): no command can check it here";
}

emit(result);
process.exit(result.ok ? 0 : 1);
