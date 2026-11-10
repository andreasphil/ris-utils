import { readFileSync, writeFileSync } from "node:fs";
import { argv, exit } from "node:process";

// Structural removal of one CVE mitigation, for maintain-cves Step 2.
// Mirrors triage-cves/scripts/apply-fix.js in reverse. Prints the removed
// entry's details as JSON on stdout so a caller (verify-pin.sh) can decide
// whether to restore it.
//
// Usage:
//   remove-pin.js backend --alias <alias>
//   remove-pin.js backend-property --alias <version alias>
//   remove-pin.js pnpm --project <frontend|api-docs> --package <name>

/**
 * @param {string[]} args
 */
function parseFlags(args) {
  /** @type {Record<string, string>} */
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) continue;
    flags[a.slice(2)] = args[i + 1];
    i++;
  }
  return flags;
}

/**
 * @param {string} alias
 */
function removeBackendPin(alias) {
  const tomlPath = "backend/gradle/libs.versions.toml";
  const gradlePath = "backend/build.gradle.kts";

  const tomlLines = readFileSync(tomlPath, "utf-8").split("\n");
  const pinIdx = tomlLines.findIndex((l) => l.startsWith(`${alias} = `));
  if (pinIdx === -1) {
    console.error(`Alias '${alias}' not found in ${tomlPath}`);
    exit(1);
  }

  const pinLine = tomlLines[pinIdx];
  const module_ = pinLine.match(/module\s*=\s*"([^"]+)"/)?.[1];
  const version = pinLine.match(/version\s*=\s*"([^"]+)"/)?.[1];
  const cveLineIdx = pinIdx - 1;
  const cve = tomlLines[cveLineIdx]?.match(/^# ((?:CVE|GHSA)-\S+)/)?.[1];

  if (!module_ || !version || !cve) {
    console.error(`Could not fully parse pin for '${alias}' (module=${module_}, version=${version}, cve=${cve})`);
    exit(1);
  }

  const removeFrom = cveLineIdx;
  let removeTo = pinIdx;
  if (tomlLines[removeTo + 1]?.trim() === "") removeTo++;
  tomlLines.splice(removeFrom, removeTo - removeFrom + 1);
  writeFileSync(tomlPath, tomlLines.join("\n"));

  const accessor = `libs.${alias.replace(/-/g, ".")}`;
  const gradleLines = readFileSync(gradlePath, "utf-8").split("\n");
  const implIdx = gradleLines.findIndex((l) => l.includes(accessor));
  if (implIdx === -1) {
    console.error(`No implementation(...) line referencing ${accessor} found in ${gradlePath}`);
    exit(1);
  }
  const isBom = /platform\(/.test(gradleLines[implIdx]);

  let gRemoveFrom = implIdx;
  if (/^\s*\/\/ (CVE-|GHSA-)/.test(gradleLines[implIdx - 1] ?? "")) gRemoveFrom = implIdx - 1;
  let gRemoveTo = implIdx;
  gRemoveTo = extendOverDoubleBlank(gradleLines, gRemoveFrom, gRemoveTo);
  gradleLines.splice(gRemoveFrom, gRemoveTo - gRemoveFrom + 1);
  writeFileSync(gradlePath, gradleLines.join("\n"));

  console.log(JSON.stringify({ cve, alias, module: module_, version, isBom }));
}

/**
 * Returns the end index of a removal so that it doesn't leave two blank lines
 * in a row behind: if the lines on both sides of [from, to] are blank, the
 * blank line after the range is removed too.
 *
 * @param {string[]} lines
 * @param {number} from
 * @param {number} to
 */
function extendOverDoubleBlank(lines, from, to) {
  const blankBefore = from > 0 && lines[from - 1].trim() === "";
  const blankAfter = lines[to + 1]?.trim() === "";
  if (blankBefore && blankAfter) return to + 1;
  return to;
}

/**
 * Collects all CVE/GHSA IDs from a string.
 *
 * @param {string} text
 */
function findCveIds(text) {
  return text.match(/\b(?:CVE-\d{4}-\d+|GHSA(?:-[a-z0-9]{4}){3})\b/gi) ?? [];
}

/**
 * Removes a Spring BOM property override, the kind that pins a whole managed
 * dependency family by version instead of declaring a dependency:
 *
 *   # libs.versions.toml                # build.gradle.kts
 *   # CVE-1, CVE-2: ...                 // ... CVE-1 ...
 *   jackson2 = "2.22.3"                 extra["jackson-2-bom.version"] = libs.versions.jackson2.get()
 *   jackson3 = "3.2.3"                  extra["jackson-bom.version"] = libs.versions.jackson3.get()
 *
 * One comment can cover several consecutive version lines and several
 * consecutive extra[] lines. The comment is removed only together with the
 * last line it covers.
 *
 * @param {string} alias
 */
function removeBackendProperty(alias) {
  const tomlPath = "backend/gradle/libs.versions.toml";
  const gradlePath = "backend/build.gradle.kts";
  const accessor = `libs.versions.${alias.replace(/-/g, ".")}`;

  // build.gradle.kts: the extra["..."] line
  const gradleLines = readFileSync(gradlePath, "utf-8").split("\n");
  const extraPattern = /^\s*extra\["([^"]+)"\]\s*=/;
  const extraIdx = gradleLines.findIndex((l) => extraPattern.test(l) && l.includes(`${accessor}.get()`));
  if (extraIdx === -1) {
    console.error(`No extra["..."] = ${accessor}.get() line found in ${gradlePath}`);
    exit(1);
  }
  const property = gradleLines[extraIdx].match(extraPattern)?.[1];

  let commentStart = extraIdx;
  while (commentStart > 0 && extraPattern.test(gradleLines[commentStart - 1])) commentStart--;
  const firstExtraIdx = commentStart;
  while (commentStart > 0 && /^\s*\/\//.test(gradleLines[commentStart - 1])) commentStart--;
  let lastExtraIdx = extraIdx;
  while (extraPattern.test(gradleLines[lastExtraIdx + 1] ?? "")) lastExtraIdx++;
  const kotlinComment = gradleLines.slice(commentStart, firstExtraIdx).join("\n");

  const isLastExtra = firstExtraIdx === lastExtraIdx;
  let gRemoveFrom = isLastExtra ? commentStart : extraIdx;
  let gRemoveTo = extendOverDoubleBlank(gradleLines, gRemoveFrom, extraIdx);
  gradleLines.splice(gRemoveFrom, gRemoveTo - gRemoveFrom + 1);

  // libs.versions.toml: the version line, unless something else still uses it
  const tomlLines = readFileSync(tomlPath, "utf-8").split("\n");
  const versionPattern = /^[A-Za-z0-9_-]+\s*=\s*"[^"]*"\s*$/;
  const versionIdx = tomlLines.findIndex((l) => l.startsWith(`${alias} = `) && versionPattern.test(l));
  if (versionIdx === -1) {
    console.error(`Version alias '${alias}' not found in [versions] of ${tomlPath}`);
    exit(1);
  }
  const version = tomlLines[versionIdx].match(/"([^"]*)"/)?.[1];

  let tomlCommentIdx = versionIdx;
  while (tomlCommentIdx > 0 && versionPattern.test(tomlLines[tomlCommentIdx - 1])) tomlCommentIdx--;
  tomlCommentIdx--;
  const tomlComment = tomlLines[tomlCommentIdx]?.startsWith("#") ? tomlLines[tomlCommentIdx] : "";

  const cves = [...new Set([...findCveIds(tomlComment), ...findCveIds(kotlinComment)])];
  if (cves.length === 0) {
    console.error(`No CVE/GHSA comment found above '${alias}' in ${tomlPath} or above its extra[] line in ${gradlePath}`);
    exit(1);
  }

  const versionRefPattern = new RegExp(`version\\.ref\\s*=\\s*"${alias}"`);
  const usedInToml = tomlLines.some((l) => versionRefPattern.test(l));
  const usedInGradle = gradleLines.some((l) => l.includes(accessor));
  const keepVersionLine = usedInToml || usedInGradle;

  if (!keepVersionLine) {
    const groupStart = tomlCommentIdx + 1;
    let groupEnd = versionIdx;
    while (versionPattern.test(tomlLines[groupEnd + 1] ?? "")) groupEnd++;
    const isLastInGroup = groupStart === groupEnd && tomlComment !== "";
    const tRemoveFrom = isLastInGroup ? tomlCommentIdx : versionIdx;
    const tRemoveTo = extendOverDoubleBlank(tomlLines, tRemoveFrom, versionIdx);
    tomlLines.splice(tRemoveFrom, tRemoveTo - tRemoveFrom + 1);
  }

  writeFileSync(gradlePath, gradleLines.join("\n"));
  writeFileSync(tomlPath, tomlLines.join("\n"));

  console.log(JSON.stringify({ cve: cves.join(", "), alias, property, version, keptVersionLine: keepVersionLine }));
}

/**
 * @param {string} project
 * @param {string} pkg
 */
function removePnpmOverride(project, pkg) {
  const yamlPath = `${project}/pnpm-workspace.yaml`;
  const lines = readFileSync(yamlPath, "utf-8").split("\n");
  // Scoped names are quoted in YAML ("@scope/name": ...), and may contain
  // regex metacharacters like "." — escape and allow optional quotes.
  const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const keyPattern = new RegExp(`^\\s+(["']?)${escaped}\\1:`);
  const idx = lines.findIndex((l) => keyPattern.test(l));
  if (idx === -1) {
    console.error(`Package '${pkg}' not found under overrides: in ${yamlPath}`);
    exit(1);
  }

  const line = lines[idx];
  const version = line.match(/:\s*"([^"]+)"/)?.[1];
  const cve = line.match(/#\s*((?:CVE|GHSA)-\S+)/)?.[1] ?? null;

  lines.splice(idx, 1);

  // An "overrides:" key with no entries left parses as null, which makes
  // pnpm install crash ("Cannot convert undefined or null to object").
  // Drop the key, plus the blank line after it, once its last entry is gone.
  const overridesIdx = lines.findIndex((l) => l === "overrides:");
  const nextLine = lines[overridesIdx + 1] ?? "";
  const overridesEmpty = overridesIdx !== -1 && !/^\s+\S/.test(nextLine);
  if (overridesEmpty) {
    const removeCount = nextLine.trim() === "" ? 2 : 1;
    lines.splice(overridesIdx, removeCount);
  }

  writeFileSync(yamlPath, lines.join("\n"));

  console.log(JSON.stringify({ cve, package: pkg, version }));
}

function main() {
  const [mode, ...rest] = argv.slice(2);
  const flags = parseFlags(rest);

  if (mode === "backend") {
    if (!flags.alias) {
      console.error("Usage: remove-pin.js backend --alias <alias>");
      exit(1);
    }
    removeBackendPin(flags.alias);
  } else if (mode === "backend-property") {
    if (!flags.alias) {
      console.error("Usage: remove-pin.js backend-property --alias <version alias>");
      exit(1);
    }
    removeBackendProperty(flags.alias);
  } else if (mode === "pnpm") {
    if (!flags.project || !flags.package) {
      console.error("Usage: remove-pin.js pnpm --project <frontend|api-docs> --package <name>");
      exit(1);
    }
    removePnpmOverride(flags.project, flags.package);
  } else {
    console.error("Usage: remove-pin.js <backend|backend-property|pnpm> ...");
    exit(1);
  }
}

main();
