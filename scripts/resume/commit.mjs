// Commit one finished CoraFlow task, or a set of paths the orchestrator names.
//
//   node commit.mjs task <task-id> <glm|mixed> <handoff text>
//   node commit.mjs custom "<subject>" "<body>" <repo:path>... [--handoff <task-id>=<text>]... [--origin glm|mixed]
//
// "task" writes docs/plans/handoffs/<ID>.md (with the marker line that says GLM built and reviewed
// the task) and commits, in each repository, only the task's owned paths. "glm" means GLM built
// and reviewed it; "mixed" means the interrupted Claude Code session built it and GLM reviewed
// and fixed it.
//
// The commit is built in a private index file, so the shared index and the working tree are never
// touched, and two tasks can commit into one repository at the same moment without mixing files:
// the branch moves with a compare-and-swap and is rebuilt on the new HEAD if it moved meanwhile.
// After the commit the shared index is refreshed for exactly those paths, so `git status` is clean
// for them. Nothing is ever pushed here.
//
// The last line of stdout is "@@CF@@ {json}".
import fs from "node:fs";
import path from "node:path";
import { APP, PORTAL, WORK, currentBranch, emit, git, isSensitive, marker, readTask, tail, withLock } from "./lib.mjs";

const argv = process.argv.slice(2).filter((a) => a !== "--dry-run");
/** --dry-run shows what a "task" commit would contain and writes nothing. */
const DRY = process.argv.includes("--dry-run");
const mode = argv[0];
if (mode !== "task" && mode !== "custom") {
  console.error("usage: node commit.mjs task <id> <glm|mixed> <handoff> [--dry-run]  |  node commit.mjs custom <subject> <body> <repo:path>... [--handoff <id>=<text>]...");
  process.exit(2);
}

const REPOS = { app: APP, portal: PORTAL };
const TRAILERS = ["Assisted-By: GLM-5.4 via ZCode", "Re-Review: pending (Fable 5.2 and Opus 5.5, after 2026-11-28)"];
const problems = [];
const commits = [];

function cleanText(text, max) {
  return String(text ?? "")
    .replace(/\r/g, "")
    .replace(/[ \t]+$/gm, "")
    .trim()
    .slice(0, max);
}

function writeHandoff(taskId, text, origin) {
  const rel = `docs/plans/handoffs/${taskId}.md`;
  const abs = path.join(APP, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = `---\n# Handoff: ${taskId}\n\n${marker(origin)}\n\n${cleanText(text, 2500) || "No handoff text was reported."}\n---\n`;
  fs.writeFileSync(abs, body);
  return rel;
}

async function commitPaths(repo, paths, messageFile) {
  const repoDir = REPOS[repo];
  const wanted = [...new Set(paths)];
  const refused = wanted.filter(isSensitive);
  const safe = wanted.filter((p) => !isSensitive(p) && !p.startsWith("/") && !p.includes(".."));
  if (safe.length === 0) return { repo, skipped: true, reason: "no paths to commit", refused };

  const status = await git(repoDir, ["status", "--porcelain", "-z", "-uall", "--", ...safe]);
  if (status.code !== 0) {
    problems.push(`${repo}: git status exited ${status.code}: ${tail(status.stderr, 300)}`);
    return { repo, problem: "git status failed" };
  }
  if (status.stdout.length === 0) return { repo, skipped: true, reason: "nothing changed under the owned paths", refused };

  const branch = await currentBranch(repoDir);
  if (!branch) {
    problems.push(`${repo}: detached HEAD; nothing committed`);
    return { repo, problem: "detached HEAD" };
  }
  const indexFile = path.join(WORK, `index-${process.pid}-${Date.now()}.tmp`);
  const env = { GIT_INDEX_FILE: indexFile };

  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const headResult = await git(repoDir, ["rev-parse", "HEAD"]);
    const head = headResult.stdout.trim();
    fs.rmSync(indexFile, { force: true });
    const read = await git(repoDir, ["read-tree", head], { env });
    if (read.code !== 0) {
      problems.push(`${repo}: read-tree exited ${read.code}: ${tail(read.stderr, 300)}`);
      break;
    }
    const add = await git(repoDir, ["add", "-A", "--", ...safe], { env });
    if (add.code !== 0) {
      problems.push(`${repo}: git add exited ${add.code}: ${tail(add.stderr, 400)}`);
      break;
    }
    const tree = (await git(repoDir, ["write-tree"], { env })).stdout.trim();
    const commitResult = await git(repoDir, ["commit-tree", tree, "-p", head, "-F", messageFile]);
    if (commitResult.code !== 0) {
      problems.push(`${repo}: commit-tree exited ${commitResult.code}: ${tail(commitResult.stderr, 400)}`);
      break;
    }
    const commit = commitResult.stdout.trim();
    // The last argument is the compare-and-swap: the move fails when the branch is no longer at `head`.
    const moved = await git(repoDir, ["update-ref", `refs/heads/${branch}`, commit, head]);
    if (moved.code !== 0) {
      // Another task committed first: rebuild on the new HEAD.
      if (process.env.CF_DEBUG) console.error(`[commit] update-ref attempt ${attempt} exited ${moved.code}: ${tail(moved.stderr, 400)}`);
      continue;
    }

    // The shared index now differs from HEAD for these paths only; align it. The working tree is not touched.
    const reset = await git(repoDir, ["reset", "-q", "--", ...safe]);
    if (reset.code !== 0) problems.push(`${repo}: index refresh exited ${reset.code}: ${tail(reset.stderr, 300)}`);
    const names = (await git(repoDir, ["diff", "--name-only", head, commit])).stdout.split("\n").filter(Boolean);
    const stray = names.filter((n) => !isSensitive(n) && !safe.some((p) => n === p || n.startsWith(`${p}/`)));
    if (stray.length > 0) problems.push(`${repo}: commit ${commit.slice(0, 7)} holds paths outside the given list: ${stray.slice(0, 5).join(", ")}`);
    return { repo, branch, sha: commit.slice(0, 7), files: names.length, refused };
  }
  fs.rmSync(indexFile, { force: true });
  problems.push(`${repo}: the branch did not accept the commit in six attempts (see the lines above)`);
  return { repo, problem: "could not commit after six attempts" };
}

function writeMessage(subject, body) {
  const file = path.join(WORK, `message-${process.pid}-${Date.now()}.txt`);
  fs.writeFileSync(file, [cleanText(subject, 200), "", cleanText(body, 2000), "", ...TRAILERS, ""].join("\n"));
  return file;
}

const outcome = await withLock("commit", async () => {
  if (mode === "task") {
    const [taskId, originInput, handoffText] = argv.slice(1);
    const origin = originInput === "mixed" ? "mixed" : "glm";
    const task = readTask(taskId);
    if (DRY) {
      const preview = [];
      for (const [repo, paths] of [["app", [...task.paths.app, `docs/plans/handoffs/${taskId}.md`]], ["portal", task.paths.portal]]) {
        const status = paths.length > 0 ? await git(REPOS[repo], ["status", "--porcelain", "-uall", "--", ...paths]) : { stdout: "", code: 0 };
        preview.push({ repo, paths, changes: status.stdout.split(/\r?\n/).filter(Boolean).slice(0, 25), more: Math.max(0, status.stdout.split(/\r?\n/).filter(Boolean).length - 25) });
      }
      return { task: taskId, origin, dryRun: true, marker: marker(origin), handoff: cleanText(handoffText, 2500), preview, results: [] };
    }
    const handoffRel = writeHandoff(taskId, handoffText, origin);
    const messageFile = writeMessage(
      `${taskId}: ${task.title.replace(/"/g, "'")}`,
      `Resume run of 2026-11-24 (ZCode). ${
        origin === "mixed"
          ? "Built in the interrupted Claude Code session; independently reviewed and fixed by GLM-5.4."
          : "Built, independently reviewed and fixed by GLM-5.4."
      } Brief and acceptance list: docs/plans/tasks/${taskId}.md. The workflow script ran the task's own checks before this commit.`,
    );
    const out = [];
    if (task.paths.app.length > 0) out.push(await commitPaths("app", [...task.paths.app, handoffRel], messageFile));
    else out.push(await commitPaths("app", [handoffRel], messageFile));
    if (task.paths.portal.length > 0) out.push(await commitPaths("portal", task.paths.portal, messageFile));
    return { task: taskId, origin, results: out };
  }

  const positional = [];
  const handoffs = [];
  let origin = "glm";
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === "--handoff") {
      const equal = argv[i + 1].indexOf("=");
      handoffs.push({ id: argv[i + 1].slice(0, equal), text: argv[i + 1].slice(equal + 1) });
      i += 1;
    } else if (argv[i] === "--origin") {
      origin = argv[i + 1] === "mixed" ? "mixed" : "glm";
      i += 1;
    } else {
      positional.push(argv[i]);
    }
  }
  const [subject, body, ...specs] = positional;
  const grouped = { app: [], portal: [] };
  for (const spec of specs) {
    const colon = spec.indexOf(":");
    const repo = spec.slice(0, colon);
    if (!(repo in grouped)) {
      problems.push(`unknown repository prefix in "${spec}"`);
      continue;
    }
    grouped[repo].push(spec.slice(colon + 1).replace(/\\/g, "/").replace(/\/+$/, ""));
  }
  const messageFile = writeMessage(subject || "Resume run", body || "");
  const out = [];
  for (const h of handoffs) grouped.app.push(writeHandoff(h.id, h.text, origin));
  if (grouped.app.length > 0) out.push(await commitPaths("app", grouped.app, messageFile));
  if (grouped.portal.length > 0) out.push(await commitPaths("portal", grouped.portal, messageFile));
  return { task: null, origin, results: out };
});

for (const r of outcome.results) {
  if (r.sha) commits.push({ repo: r.repo, sha: r.sha, files: r.files, branch: r.branch });
  else if (r.refused && r.refused.length > 0) problems.push(`${r.repo}: refused to commit sensitive files: ${r.refused.join(", ")}`);
}
emit({ commits, problems, skipped: outcome.results.filter((r) => r.skipped).map((r) => `${r.repo}: ${r.reason}`), ...(outcome.dryRun ? { dryRun: outcome } : {}) });
process.exit(outcome.dryRun || commits.length > 0 || outcome.results.every((r) => r.skipped) ? 0 : 1);
