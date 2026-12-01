// Push a repository to GitHub with the itcora-cell account, and nothing else.
//
//   node push.mjs app        app repository, branch main, to origin (itcora-cell/coraflow-app)
//   node push.mjs portal     portal clone, branch coraflow3-api, to itcora-cell/coracoraportal as a branch of
//                           the same name (the portal's main branch is never touched here)
//
// A plain push: never forced, so it fails if the remote has commits this clone does not have.
// This machine's git asks the GitHub CLI for credentials, so the itcora-cell token is handed to
// git through the GH_TOKEN variable of the child process only (the way `gh` itself does it). It is
// never written to disk or printed.
// The last line of stdout is "@@CF@@ {json}".
import { APP, BASH, GH, PORTAL, PORTAL_BRANCH, PORTAL_GITHUB, emit, run } from "./lib.mjs";

const target = process.argv[2];
const spec = {
  app: { repo: APP, remote: "origin", branch: "main" },
  portal: { repo: PORTAL, remote: PORTAL_GITHUB, branch: `${PORTAL_BRANCH}:refs/heads/${PORTAL_BRANCH}` },
}[target];
if (!spec) {
  console.error("usage: node push.mjs app|portal");
  process.exit(2);
}

const asked = await run(BASH, ["-c", `${GH} auth token --user itcora-cell 2>/dev/null`]);
const token = asked.stdout.trim();
if (asked.code !== 0 || token.length < 20) {
  emit({ ok: false, target, reason: "could not get the itcora-cell token from the gh CLI" });
  process.exit(1);
}

const pushed = await run("git", ["-C", spec.repo, "push", spec.remote, spec.branch], {
  env: { GIT_TERMINAL_PROMPT: "0", GH_TOKEN: token },
  timeoutMs: 10 * 60_000,
});
const head = await run("git", ["-C", spec.repo, "rev-parse", "--short", "HEAD"]);
const remoteLine = pushed.stderr
  .split(/\r?\n/)
  .find((line) => /\s(main|coraflow3-api)\s*->\s*/.test(line) || line.includes("Everything up-to-date"));
emit({
  ok: pushed.code === 0,
  target,
  head: head.stdout.trim(),
  summary: (remoteLine ?? "").trim().slice(0, 200),
  detail: pushed.code === 0 ? "" : pushed.stderr.split(/\r?\n/).filter((line) => /fatal|rejected|error|remote:/.test(line)).join("\n").slice(-1200),
});
process.exit(pushed.code === 0 ? 0 : 1);
