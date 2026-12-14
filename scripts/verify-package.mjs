import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = join(rootDir, "dist");
const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"));

const FORBIDDEN_PATTERNS = [
  { label: "react", regex: /["']react(?:\/[^"']*)?["']/ },
  { label: "react-dom", regex: /["']react-dom(?:\/[^"']*)?["']/ },
  { label: "zod", regex: /["']zod(?:\/[^"']*)?["']/ },
  { label: "zustand", regex: /["']zustand(?:\/[^"']*)?["']/ },
  { label: "@tanstack/react-query", regex: /["']@tanstack\/react-query(?:\/[^"']*)?["']/ },
  { label: "@connectrpc/connect-query", regex: /["']@connectrpc\/connect-query(?:\/[^"']*)?["']/ },
  { label: "node:*", regex: /["']node:[^"']+["']/ },
  { label: "proto/dashboard", regex: /proto\/dashboard|dashboard(?:\.[a-z0-9_]+)*\.v\d+/i },
];

const NODE_BUILTINS = new Set(
  builtinModules.flatMap((m) => {
    const bare = m.replace(/^node:/, "");
    return [bare, `node:${bare}`];
  }),
);
const DECLARED_DEPS = new Set(Object.keys(pkg.dependencies ?? {}));

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function extractImportSpecifiers(content) {
  const specifiers = new Set();
  const fromRe =
    /(?:^|[\s;}])(?:import|export)\s*(?:[^"'`;]*?\bfrom\s*)["']([^"']+)["']/gm;
  const sideEffectRe = /(?:^|[\s;}])import\s*["']([^"']+)["']/gm;
  const dynImportRe = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  const reqRe = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

  for (const re of [fromRe, sideEffectRe, dynImportRe, reqRe]) {
    for (const match of content.matchAll(re)) {
      if (match[1]) specifiers.add(match[1]);
    }
  }
  return [...specifiers];
}

function packageNameFromSpecifier(specifier) {
  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    return name ? `${scope}/${name}` : specifier;
  }
  return specifier.split("/")[0];
}

function resolveRelativeChunk(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier);
  for (const candidate of [base, `${base}.mjs`, `${base}.js`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function measureTransitive(entryFile) {
  const visited = new Set();
  const queue = [entryFile];
  const buffers = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    const buf = readFileSync(current);
    buffers.push(buf);
    const content = buf.toString("utf8");
    for (const spec of extractImportSpecifiers(content)) {
      if (!spec.startsWith("./") && !spec.startsWith("../")) continue;
      const resolved = resolveRelativeChunk(current, spec);
      if (resolved && !visited.has(resolved)) {
        queue.push(resolved);
      }
    }
  }

  const combined = Buffer.concat(buffers);
  return {
    files: visited.size,
    raw: combined.length,
    gzip: gzipSync(combined).length,
  };
}

function formatKb(bytes) {
  return (bytes / 1024).toFixed(2).padStart(6);
}

const distFiles = walkFiles(distDir);
if (distFiles.length === 0) {
  console.error("FAIL: dist/ is empty. Run build first.");
  process.exit(1);
}

let failures = 0;

// 1. Scan all built JS/MJS/DTS files for forbidden references
for (const file of distFiles) {
  if (!/\.(?:m?js|d\.m?ts)$/.test(file)) continue;
  const content = readFileSync(file, "utf8");
  for (const { label, regex } of FORBIDDEN_PATTERNS) {
    if (regex.test(content)) {
      console.error(`FAIL: Forbidden reference (${label}) found in ${relative(rootDir, file)}`);
      failures++;
    }
  }
}

// 2. Validate all non-relative external imports across dist/**/*.{js,mjs} (including shared chunks)
for (const file of distFiles) {
  if (!/\.m?js$/.test(file)) continue;
  const content = readFileSync(file, "utf8");
  for (const spec of extractImportSpecifiers(content)) {
    if (spec.startsWith("./") || spec.startsWith("../")) continue;
    const bareRoot = spec.replace(/^node:/, "").split("/")[0];
    if (spec.startsWith("node:") || NODE_BUILTINS.has(spec) || NODE_BUILTINS.has(bareRoot)) {
      console.error(
        `FAIL: Node builtin import "${spec}" found in ${relative(rootDir, file)}`,
      );
      failures++;
      continue;
    }
    const pkgName = packageNameFromSpecifier(spec);
    if (!DECLARED_DEPS.has(pkgName)) {
      console.error(
        `FAIL: Undeclared external import "${spec}" (package "${pkgName}") found in ${relative(rootDir, file)}`,
      );
      failures++;
    }
  }
}

// 3. Verify all subpath exports resolve cleanly in both ESM and CJS
const require = createRequire(import.meta.url);
const subpaths = Object.entries(pkg.exports).filter(([key]) => key !== "./package.json");

console.log("\nSubpath export verification & bundle sizes (entry / transitive, gzip):");
console.log("─".repeat(120));

for (const [subpath, target] of subpaths) {
  const esmPath = resolve(rootDir, target.import.default);
  const cjsPath = resolve(rootDir, target.require.default);
  const esmDts = resolve(rootDir, target.import.types);
  const cjsDts = resolve(rootDir, target.require.types);

  for (const p of [esmPath, cjsPath, esmDts, cjsDts]) {
    try {
      statSync(p);
    } catch {
      console.error(`FAIL: Missing file for export "${subpath}": ${relative(rootDir, p)}`);
      failures++;
    }
  }

  let esmExports = [];
  let cjsExports = [];
  try {
    const esmMod = await import(pathToFileURL(esmPath).href);
    esmExports = Object.keys(esmMod).sort();
  } catch (err) {
    console.error(`FAIL: ESM import failed for "${subpath}":`, err);
    failures++;
  }

  try {
    const cjsMod = require(cjsPath);
    cjsExports = Object.keys(cjsMod).sort();
  } catch (err) {
    console.error(`FAIL: CJS require failed for "${subpath}":`, err);
    failures++;
  }

  const esmSet = new Set(esmExports);
  const cjsSet = new Set(cjsExports);
  const onlyInEsm = esmExports.filter((k) => !cjsSet.has(k));
  const onlyInCjs = cjsExports.filter((k) => !esmSet.has(k));
  if (onlyInEsm.length > 0 || onlyInCjs.length > 0) {
    console.error(
      `FAIL: ESM/CJS export mismatch for "${subpath}": onlyInEsm=[${onlyInEsm.join(", ")}] onlyInCjs=[${onlyInCjs.join(", ")}]`,
    );
    failures++;
  }

  const esmBytes = readFileSync(esmPath);
  const esmGzip = gzipSync(esmBytes).length;
  const esmTotal = measureTransitive(esmPath);

  const cjsBytes = readFileSync(cjsPath);
  const cjsGzip = gzipSync(cjsBytes).length;
  const cjsTotal = measureTransitive(cjsPath);

  console.log(
    `${subpath.padEnd(13)} ESM entry:${formatKb(esmBytes.length)} KB (${formatKb(esmGzip)} KB gz) total:${formatKb(esmTotal.raw)} KB (${formatKb(esmTotal.gzip)} KB gz, ${esmTotal.files}f) | CJS entry:${formatKb(cjsBytes.length)} KB (${formatKb(cjsGzip)} KB gz) total:${formatKb(cjsTotal.raw)} KB (${formatKb(cjsTotal.gzip)} KB gz, ${cjsTotal.files}f) | exports: ${esmExports.length}/${cjsExports.length}`,
  );
}

console.log("─".repeat(120));

if (failures > 0) {
  console.error(`\nverify-package FAILED with ${failures} error(s).`);
  process.exit(1);
}

console.log("\nverify-package PASSED: zero forbidden references, all external imports declared, ESM & CJS exports match.");
