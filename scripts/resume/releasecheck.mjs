// Confirm that a TestFlight workflow run finished successfully from the expected commit.
//
//   node releasecheck.mjs <github-actions run id> <expected head sha>
//
// Asks the GitHub API with the itcora-cell account (read-only). Exit 0 only when the run is
// completed with conclusion "success" and was built from the expected commit.
// The last line of stdout is "@@CF@@ {json}".
import { APP, BASH, GH, emit, run } from "./lib.mjs";

const [runId, expectedSha] = process.argv.slice(2);
if (!/^\d+$/.test(runId ?? "") || !/^[0-9a-f]{7,40}$/i.test(expectedSha ?? "")) {
  console.error("usage: node releasecheck.mjs <run id> <expected head sha>");
  process.exit(2);
}

const local = await run("git", ["-C", APP, "rev-parse", expectedSha]);
const expected = local.code === 0 ? local.stdout.trim().toLowerCase() : expectedSha.toLowerCase();
// The token is read inside the shell and goes straight into gh's environment; it is never printed.
const view = await run(BASH, [
  "-c",
  `GH_TOKEN="$(${GH} auth token --user itcora-cell)" ${GH} run view "${runId}" --repo itcora-cell/coraflow-app --json status,conclusion,headSha,name,url`,
]);
let data = null;
try {
  data = JSON.parse(view.stdout);
} catch {
  data = null;
}
const built = typeof data?.headSha === "string" ? data.headSha.toLowerCase() : "";
const sameCommit = built === expected || expected.startsWith(built) || built.startsWith(expected);
const ok = view.code === 0 && data?.status === "completed" && data?.conclusion === "success" && sameCommit;
emit({
  ok,
  runId,
  status: data?.status ?? null,
  conclusion: data?.conclusion ?? null,
  headSha: built || null,
  expected,
  url: data?.url ?? null,
  detail: view.code === 0 ? "" : view.stderr.slice(-800),
});
process.exit(ok ? 0 : 1);
