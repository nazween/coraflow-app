// Shared code for the CoraFlow 3.0 resume tooling (ZCode run that started on 2026-11-24).
// Every helper is a plain Node script so a workflow can call it as `node <script> <args>`.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const APP = "D:\\N.DEV\\CoraFlow";
export const PORTAL = "D:\\N.DEV\\CoraFlow-portal";
export const PHP = "C:\\laragon\\bin\\php\\php-8.3.26-Win32-vs16-x64\\php.exe";
export const BASH = "C:\\Program Files\\Git\\bin\\bash.exe";
export const GH = '"/c/Program Files/GitHub CLI/gh.exe"';
export const PORTAL_GITHUB = "https://github.com/itcora-cell/coracoraportal.git";
export const PORTAL_BRANCH = "coraflow3-api";
/** Scratch folder for lock files, messages, smoke outputs and reports. Outside both repositories. */
export const WORK = path.join(os.tmpdir(), "coraflow3-resume");
/** Maldives time, as YYYY-MM-DD. The local clock is UTC+5 too, but this does not depend on it. */
export function mvtDate(now = new Date()) {
  return now.toLocaleDateString("sv-SE", { timeZone: "Indian/Maldives" });
}

export const RE_REVIEW_TAG = "Fable 5.2 / Opus 5.5 re-review: pending.";
/** The line every handoff written by this run carries, so a search finds every task GLM touched. */
export function marker(origin, now = new Date()) {
  const date = mvtDate(now);
  return origin === "mixed"
    ? `Built in the Claude Code session that the weekly limit interrupted; independently reviewed and fixed by GLM-5.4 in ZCode on ${date}. ${RE_REVIEW_TAG}`
    : `Built, independently reviewed and fixed by GLM-5.4 in ZCode on ${date}. ${RE_REVIEW_TAG}`;
}
/** Turn a Windows path into the form Git Bash understands. */
export function toPosix(p) {
  return p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, drive) => `/${drive.toLowerCase()}`);
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The last n characters of a string. */
export function tail(text, n) {
  const s = String(text ?? "");
  return s.length > n ? s.slice(-n) : s;
}

/**
 * Run a command to the end and capture its output. A non-zero exit is a value, not an error.
 * Only a spawn failure or a timeout rejects.
 */
export function run(cmd, args, { cwd, env, timeoutMs = 20 * 60_000, shell = false, input } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const out = { buf: "", dropped: 0 };
    const err = { buf: "", dropped: 0 };
    const keep = (slot, chunk) => {
      slot.buf += chunk;
      if (slot.buf.length > 800_000) {
        slot.buf = slot.buf.slice(-500_000);
        slot.dropped += 1;
      }
    };
    const plain = (text) => text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        env: { ...process.env, ...env },
        shell,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      reject(error);
      return;
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (chunk) => keep(out, plain(String(chunk))));
    child.stderr.on("data", (chunk) => keep(err, plain(String(chunk))));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({
        code,
        signal,
        timedOut,
        stdout: out.buf,
        stderr: err.buf,
        outputDropped: out.dropped + err.dropped,
        ms: Date.now() - started,
      });
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/**
 * A lock that spans processes: at most `slots` holders per name on this machine. Used so that two
 * agents' checks never run more heavy test processes at a time than the memory allows, and so that
 * two commits in one repository never interleave. A lock whose owner died and that is older than
 * `staleMs` is taken over.
 */
export async function withLock(name, fn, { maxWaitMs = 6 * 60 * 60_000, staleMs = 40 * 60_000, slots = 1 } = {}) {
  const root = path.join(WORK, "locks");
  fs.mkdirSync(root, { recursive: true });
  const waitedFrom = Date.now();
  let held = null;
  const trySlot = (dir) => {
    const ownerFile = path.join(dir, "owner.json");
    try {
      fs.mkdirSync(dir);
      fs.writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, at: Date.now() }));
      held = dir;
      return;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    let owner = null;
    try {
      owner = JSON.parse(fs.readFileSync(ownerFile, "utf8"));
    } catch {
      owner = null;
    }
    const age = owner && Number.isFinite(owner.at) ? Date.now() - owner.at : Infinity;
    const alive = owner && Number.isInteger(owner.pid) ? pidAlive(owner.pid) : false;
    if (age > staleMs && !alive) fs.rmSync(dir, { recursive: true, force: true });
  };
  for (;;) {
    for (let slot = 1; slot <= slots && held === null; slot += 1) {
      trySlot(path.join(root, slots === 1 ? `${name}.lock` : `${name}-${slot}.lock`));
    }
    if (held !== null) break;
    if (Date.now() - waitedFrom > maxWaitMs) {
      throw new Error(`lock "${name}" stayed busy for more than ${Math.round(maxWaitMs / 60_000)} minutes`);
    }
    await sleep(2500);
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(held, { recursive: true, force: true });
  }
}

/** Print one machine-readable line; every helper ends with this. */
export function emit(result) {
  process.stdout.write(`@@CF@@ ${JSON.stringify(result)}\n`);
}

const SENSITIVE_NAME =
  /(^|\/)(\.env(\..*)?|\.signing\/.*|credentials[^/]*|google-services\.json|GoogleService-Info\.plist|client_secret[^/]*|[^/]*\.(p8|p12|pfx|jks|keystore|mobileprovision|cer|pem|key))$/i;
export function isSensitive(relPath) {
  return SENSITIVE_NAME.test(relPath.replace(/\\/g, "/"));
}

/** Read a task brief and split its "Owns" list into repository paths. */
export function readTask(taskId) {
  const briefPath = path.join(APP, "docs", "plans", "tasks", `${taskId}.md`);
  const brief = fs.readFileSync(briefPath, "utf8");
  const title = /^#\s+[^:]+:\s*(.+)$/m.exec(brief)?.[1]?.trim() ?? taskId;
  const ownsBlock = /^## Owns[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(brief)?.[1] ?? "";
  const paths = { app: [], portal: [] };
  const live = [];
  for (const line of ownsBlock.split(/\r?\n/)) {
    const item = /^\s*-\s+`([^`]+)`/.exec(line);
    if (!item) continue;
    const colon = item[1].indexOf(":");
    if (colon < 0) continue;
    const repo = item[1].slice(0, colon).trim();
    // The path ends where a free-text note starts: "(...)", " (...)" or a double space.
    const rel = item[1]
      .slice(colon + 1)
      .replace(/\s*\([^)]*$/, "")
      .replace(/\s+.*$/, "")
      .replace(/\/\*\*$/, "")
      .replace(/\/+$/, "")
      .trim();
    if (repo === "live" || repo === "vps") {
      live.push(item[1]);
    } else if ((repo === "app" || repo === "portal") && rel && !rel.startsWith("..")) {
      paths[repo].push(rel);
    }
  }
  for (const key of ["app", "portal"]) paths[key] = [...new Set(paths[key])];
  return { id: taskId, title, paths, live };
}

const TEST_FILE = /(^|\/)__tests__\/[^/]+\.(js|jsx|ts|tsx|mjs|cjs)$|\.(test|spec)\.(js|jsx|ts|tsx|mjs|cjs)$/;
const CODE_FILE = /\.(js|jsx|ts|tsx|mjs|cjs)$/;

function walk(repoDir, rel, out) {
  const abs = path.join(repoDir, rel);
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    return;
  }
  if (stat.isDirectory()) {
    const base = path.basename(abs);
    if (base === "node_modules" || base === ".git" || base === ".expo") return;
    for (const entry of fs.readdirSync(abs)) walk(repoDir, `${rel}/${entry}`, out);
    return;
  }
  out.push(rel);
}

/** Files that exist under a task's owned paths in one repository, in stable order. */
export function listOwned(repoDir, relPaths) {
  const files = [];
  for (const rel of relPaths) walk(repoDir, rel, files);
  return [...new Set(files)].sort();
}

export const isTestFile = (rel) => TEST_FILE.test(rel) && !rel.endsWith(".d.ts");
export const isCodeFile = (rel) => CODE_FILE.test(rel) && !rel.endsWith(".d.ts");
export const isPhpFile = (rel) => rel.endsWith(".php");

/** git with pathspecs taken literally (route files such as [id].tsx contain glob characters). */
export function git(repoDir, args, options) {
  return run("git", ["--literal-pathspecs", "-C", repoDir, ...args], options);
}

/** The name of the branch a repository has checked out, or null when detached. */
export async function currentBranch(repoDir) {
  const ref = await git(repoDir, ["symbolic-ref", "--quiet", "HEAD"]);
  return ref.code === 0 ? ref.stdout.trim().replace(/^refs\/heads\//, "") : null;
}
