// check-worklets: CI/pre-build guard. Run: node scripts/check-worklets.cjs . (exits 1 on problems).
// Compile every src file with babel-preset-expo (which runs the worklets plugin) and flag worklets whose PARAMETER
// defaults read a value the worklet only receives through this.__closure. On the UI runtime such a default is
// evaluated in the parameter scope, before the body destructures __closure, so it throws a ReferenceError
// (staff 1.4.0 build 117 Profile crash, 2026-11-09: pullStretchScale(scrollY, max = PULL_STRETCH_MAX, ...)).
const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || process.cwd());
const babel = require(path.join(root, "node_modules/@babel/core"));
const preset = path.join(root, "node_modules/babel-preset-expo");

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules") walk(p);
    } else if (/\.(tsx?|jsx?)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(p);
  }
})(path.join(root, "src"));

const INIT = /_init_data\s*=\s*\{\s*code:\s*"((?:[^"\\]|\\.)*)"/g;
const HEAD = /^function\s*([\w$]*)\s*\(([^)]*)\)\s*\{\s*(?:const\s*\{([^}]*)\}\s*=\s*this\.__closure;)?/;
let worklets = 0;
const hits = [];
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  if (!src.includes("worklet") && !/useAnimated|Gesture\.|useFrameCallback|useDerivedValue|runOnUI|scheduleOnUI/.test(src)) continue;
  let code;
  try {
    code = babel.transformSync(src, {
      filename: f, cwd: root, babelrc: false, configFile: false,
      presets: [[preset, {}]],
      caller: { name: "metro", platform: "ios", bundler: "metro", isDev: false },
    }).code;
  } catch (e) {
    hits.push(`${path.relative(root, f)}: COMPILE ERROR ${String(e.message).slice(0, 160)}`);
    continue;
  }
  let m;
  INIT.lastIndex = 0;
  while ((m = INIT.exec(code))) {
    worklets++;
    let wc;
    try { wc = JSON.parse(`"${m[1]}"`); } catch { continue; }
    const head = wc.match(HEAD);
    if (!head) continue;
    const params = head[2] || "";
    const closure = (head[3] || "").split(",").map((s) => s.trim().split(":")[0].trim()).filter(Boolean);
    if (!params.includes("=") || closure.length === 0) continue;
    const bad = closure.filter((id) => new RegExp(`=[^,]*\\b${id.replace(/\$/g, "\\$")}\\b`).test(params));
    if (bad.length) hits.push(`${path.relative(root, f)}: ${head[1]}(${params.slice(0, 160)}) — defaults read closure vars: ${bad.join(", ")}`);
  }
}
console.log(`${path.basename(root)}: ${files.length} files, ${worklets} worklets compiled, ${hits.length} problem(s)`);
for (const h of hits) console.log("  " + h);
if (hits.length) process.exit(1);
