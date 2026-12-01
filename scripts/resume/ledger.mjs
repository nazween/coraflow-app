// Write docs/plans/GLM-BUILD-LEDGER.md: every task GLM built, reviewed or deployed in the resume
// run, for the Fable 5.2 and Opus 5.5 re-review the owner asked for.
//
//   node ledger.mjs '<json array>'
//
// The array has one object per task of the run: { id, status, verdict, findings, majors, commits, note }.
// For every task the script also reads docs/plans/handoffs/<ID>.md, so the ledger lists every handoff
// that still carries the pending re-review tag, whichever run wrote it.
// The last line of stdout is "@@CF@@ {json}".
import fs from "node:fs";
import path from "node:path";
import { APP, RE_REVIEW_TAG, emit, mvtDate } from "./lib.mjs";

let rows = [];
try {
  rows = JSON.parse(process.argv[2] ?? "[]");
  if (!Array.isArray(rows)) throw new Error("not an array");
} catch (error) {
  console.error(`usage: node ledger.mjs '<json array>' (${error.message})`);
  process.exit(2);
}

const handoffDir = path.join(APP, "docs", "plans", "handoffs");
const handoffs = new Map();
for (const name of fs.readdirSync(handoffDir)) {
  if (!name.endsWith(".md")) continue;
  handoffs.set(name.slice(0, -3), fs.readFileSync(path.join(handoffDir, name), "utf8"));
}
const title = (text) => (/^#\s+[^:]+:\s*(.+)$/m.exec(text)?.[1] ?? "").trim();

// Every task this run touched, plus every earlier handoff that still waits for the re-review.
const ids = new Set(rows.map((r) => r.id));
for (const [id, text] of handoffs) if (text.includes(RE_REVIEW_TAG)) ids.add(id);

const table = (list) =>
  list.length === 0
    ? "_None._\n"
    : [
        "| Task | Title | Review | Findings (blocker or major / all) | Commits | Left open |",
        "|---|---|---|---|---|---|",
        ...list.map((r) => {
          const brief = (() => {
            try {
              return title(fs.readFileSync(path.join(APP, "docs", "plans", "tasks", `${r.id}.md`), "utf8"));
            } catch {
              return "";
            }
          })();
          const cell = (s) => String(s ?? "").replace(/\|/g, "/").replace(/\s+/g, " ").trim().slice(0, 220);
          return `| ${r.id} | ${cell(brief)} | ${cell(r.verdict ?? "")} | ${r.majors ?? 0} / ${r.findings ?? 0} | ${cell(r.commits)} | ${cell(r.note)} |`;
        }),
      ].join("\n") + "\n";

const byId = new Map(rows.map((r) => [r.id, r]));
const info = (id) => byId.get(id) ?? { id, status: "earlier run", verdict: "", findings: 0, majors: 0, commits: "", note: "see the handoff" };
const all = [...ids].map(info);
const isDeploy = (r) => /-DEP-\d+$/.test(r.id);
const builtByClaude = (r) => (handoffs.get(r.id) ?? "").includes("Built in the Claude Code session");
const unfinished = all.filter((r) => r.status !== "committed" && r.status !== "shipped" && r.status !== "earlier run");
const finished = all.filter((r) => !unfinished.includes(r));

const groups = {
  glm: finished.filter((r) => !isDeploy(r) && !builtByClaude(r)).sort((a, b) => a.id.localeCompare(b.id)),
  mixed: finished.filter((r) => !isDeploy(r) && builtByClaude(r)).sort((a, b) => a.id.localeCompare(b.id)),
  deploy: finished.filter((r) => isDeploy(r)).sort((a, b) => a.id.localeCompare(b.id)),
  unfinished: unfinished.sort((a, b) => a.id.localeCompare(b.id)),
  earlier: finished.filter((r) => r.status === "earlier run"),
};

const checks = JSON.parse(process.argv[3] ?? "[]");
const uncovered = JSON.parse(process.argv[4] ?? "[]");
const list = (items) => (items.length === 0 ? "_None._\n" : items.map((s) => `- ${s}`).join("\n") + "\n");

const count = groups.glm.length + groups.mixed.length + groups.deploy.length;
const markdown = `# GLM build ledger (resume of 2026-11-24)

The Claude Code session that was building CoraFlow 3.0 stopped on 2026-11-24 at 04:47 MVT on its weekly limit (it
resets on 2026-11-28). The build then continued in ZCode with GLM-5.4 in every role: implementer, independent
reviewer, fixer and deployer. The owner's rule is that Fable 5.2 reviews and Opus 5.5 corrects before work ships, so
the ${count} tasks below still need that pass. Written on ${mvtDate()}.

## How to re-review

1. For each row, read the brief \`docs/plans/tasks/<ID>.md\`, the handoff \`docs/plans/handoffs/<ID>.md\` and the commits named.
2. Fable 5.2 reviews the task against its brief, the master plan's section 1 and the contracts its wave plan names.
3. Opus 5.5 on high effort applies what Fable finds, then the task's own tests and the whole-tree checks run again.
4. When that is done, replace "${RE_REVIEW_TAG}" in the handoff with the date and the outcome.

Every handoff that still waits carries the tag, so this finds them all:
\`grep -l "Fable 5.2 / Opus 5.5 re-review: pending" docs/plans/handoffs\`.

## Built, reviewed and fixed by GLM-5.4 (${groups.glm.length})

${table(groups.glm)}
## Built by Claude, then reviewed and fixed by GLM-5.4 (${groups.mixed.length})

${table(groups.mixed)}
## Shipped to production by GLM-5.4 under the deploy rule (${groups.deploy.length})

Each of these ran with a smoke comparison of the live portal before and after, on both network paths, and an
independent read-only check of the live site.

${table(groups.deploy)}
## Not finished in this run (${groups.unfinished.length})

${table(groups.unfinished)}
## Carried over from an earlier resume run (${groups.earlier.length})

${table(groups.earlier)}
## What the workflow checked by command

${list(checks)}
## What no command checked

${list(uncovered)}
`;

const out = path.join(APP, "docs", "plans", "GLM-BUILD-LEDGER.md");
fs.writeFileSync(out, markdown);
emit({ ok: true, file: "docs/plans/GLM-BUILD-LEDGER.md", glm: groups.glm.length, mixed: groups.mixed.length, deploy: groups.deploy.length, unfinished: groups.unfinished.length, earlier: groups.earlier.length });
