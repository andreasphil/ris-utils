---
name: maintain-cves
description: Audit existing CVE pins, overrides, and ignores across the project and remove any that are no longer needed because the vulnerability has been fixed upstream. Covers backend (Gradle pins and .trivyignore), frontend (pnpm overrides and .trivyignore), and api-docs (pnpm overrides and .trivyignore).
---

## What I do

Dependencies that were pinned or ignored because of a CVE eventually get fixed upstream. Left in place, those pins and ignores become dead weight that obscures the true state of the project. This skill finds every existing CVE mitigation, checks whether each is still necessary, and removes the stale ones. It is the inverse of `triage-cves`, which adds them.

Important: while we only gate CI on HIGH and CRITICAL, do not remove a mitigation if doing so re-introduces a CVE of **any** severity, including MEDIUM and LOW.

Discovery and the remove→rebuild→compare→restore-or-drop loop are scripted (`scripts/`) — the only judgment call left is asking before deleting a pnpm override that isn't CVE-related.

## Step 1: Find all existing CVE mitigations

Run:

```bash
bash .claude/skills/maintain-cves/scripts/audit.sh
```

This lists every candidate across all six locations (backend `libs.versions.toml` pins + their matching `build.gradle.kts` lines, all three `.trivyignore` files, and both `pnpm-workspace.yaml` `overrides:` blocks), and separately flags any pnpm override entry that has no `# CVE-`/`# GHSA-` comment — those need to be asked about before removal (see Notes). Most locations are usually empty; the script's output makes that immediately obvious rather than something you need to check file-by-file.

## Step 2: Check whether each candidate is still needed

For each candidate `audit.sh` lists, run `scripts/verify-pin.sh` with the mode matching its location. It handles the whole remove → rebuild/rescan → compare → restore-or-drop cycle and leaves the tree in the correct state on exit (removed if no longer needed, restored if still needed). It's slow (real gradle/pnpm/docker/trivy runs), so expect each candidate to take a while.

```bash
# backend/gradle/libs.versions.toml pins — both [libraries] pins and [versions]
# aliases used by an extra["...-bom.version"] override (the script detects which).
# One CVE comment can cover several aliases: check each alias separately.
bash .claude/skills/maintain-cves/scripts/verify-pin.sh backend <alias>

# frontend or api-docs pnpm overrides
bash .claude/skills/maintain-cves/scripts/verify-pin.sh pnpm <frontend|api-docs> <package>

# any of the three .trivyignore files
bash .claude/skills/maintain-cves/scripts/verify-pin.sh ignore <frontend|backend|api-docs> <cve-id>
```

It prints `DROP — ...` or `KEEP — ...` with the resolved version/scan result it observed — that line is exactly what Step 3's report needs.

### What each mode does, for troubleshooting

**`backend <alias>`**: removes the toml pin + its `build.gradle.kts` line (via `remove-pin.js`, so the file edits stay structurally correct), then runs

```bash
./gradlew dependencies --configuration productionRuntimeClasspath --write-locks | grep -i <artifact-name>
```

`productionRuntimeClasspath` is what `bootJar` packs into `BOOT-INF/lib`, i.e. exactly what the image scan sees. **`gradle.lockfile` pins every version independently of `libs.versions.toml`** (`dependencyLocking { lockAllConfigurations() }`), so without `--write-locks` the lockfile still injects the old version as a `{strictly <old>}` constraint and prints misleading lines like:

```
+--- io.netty:netty-codec-http:{strictly 4.2.17.Final} -> 4.2.15.Final (c)
\--- io.netty:netty-codec-http:4.2.17.Final FAILED
```

That still exits `BUILD SUCCESSFUL` — a naive read sees the old pinned version and wrongly concludes the pin is still needed. The script passes `--write-locks` and retries once if it still sees `FAILED`/`{strictly...}`; if that persists it restores the pin and asks for a manual check rather than guessing. The script finishes with a full `./gradlew :dependencies --write-locks` regeneration (a single `--configuration` run only rewrites that one configuration and leaves the lockfile internally inconsistent) — check `git diff --stat backend/gradle.lockfile` afterward. If you abandon the audit partway, `git checkout -- backend/gradle.lockfile backend/gradle/libs.versions.toml backend/build.gradle.kts` restores everything.

**`backend <alias>` for a BOM property override**: some families are pinned through a Spring dependency-management property instead of a dependency, e.g.

```kotlin
extra["jackson-2-bom.version"] = libs.versions.jackson2.get()
```

with `jackson2 = "2.22.3"` in `[versions]`. There is no module coordinate to grep for, and the managed group (`com.fasterxml.jackson` here, `tools.jackson` for `jackson3`) isn't written down anywhere. So the script records every resolved artifact on `productionRuntimeClasspath`, removes the `extra[...]` line (and the toml version line if nothing else uses it), resolves again, and reports KEEP if **any** artifact resolves lower. The shared comments in both files are removed only together with the last line they cover.

**`pnpm <project> <package>`**: backs up `pnpm-workspace.yaml` and `pnpm-lock.yaml`, removes the override (via `remove-pin.js`), runs `pnpm install`, then scans the lockfile:

```bash
trivy fs . --skip-dirs node_modules --ignorefile .trivyignore --include-dev-deps --format table
```

A bare `trivy fs .` would scan `node_modules` and bury the real findings in noise. **`--include-dev-deps` is required**: without it trivy drops every dev-only package from the lockfile, so a CVE in build tooling never shows up and every override for it looks unnecessary. (In api-docs, glob and minimatch come in only through vitepress as dev dependencies.) CI's frontend source scan doesn't include dev dependencies, but the "no CVE of any severity" rule applies anyway. The script greps the scan output for the override's CVE ID, or for the bare package name if the entry has no CVE comment. On KEEP it restores both files exactly and runs `pnpm install --frozen-lockfile`.

This mode works for api-docs too. CI runs no `fs` scan for api-docs, and its image ships only the built static site on nginx (no `node_modules`), so `ignore` mode can't see these packages. The lockfile scan is the only check that can.

**`ignore <app> <cve-id>`**: removes the entry from `<app>/.trivyignore`, builds the image, and scans it:

```bash
docker build -t ris-<app>-check ./<app>
trivy image ris-<app>-check --ignorefile <app>/.trivyignore --format table
```

`frontend/.trivyignore` feeds **both** the frontend source scan and the frontend image scan. For a frontend entry the script therefore also runs the `trivy fs` scan above (with dev dependencies) and says KEEP if either scan still shows the CVE.

In every mode, a failed `trivy` run aborts and restores the entry. An empty scan result always means "no findings", never "the scan didn't run".

## Step 3: Report what changed

```md
## CVE maintenance summary

### Removed (no longer needed)
- `some-library` pin (CVE-2025-12345) — Spring Boot BOM now resolves 2.3.4
- `serialize-javascript` override — no longer flagged by the source scan
- CVE-2026-12345 from frontend/.trivyignore — absent from the image scan

### Kept (still needed)
- `netty-codec-http` pin (CVE-2026-55831) — resolves to 4.2.15.Final without the pin
- CVE-2026-59871 in frontend/.trivyignore — still present via npm's node-tar

### Not checked
- api-docs overrides / api-docs .trivyignore — empty, nothing to audit
```

State the resolved version/scan result `verify-pin.sh` actually observed for anything you kept — its DROP/KEEP output line has this. "Still needed" without a version is not verifiable later.

## Notes

- **Do the whole audit in one session** so the picture stays consistent, and leave the tree clean: either commit the removals or `git checkout --` the scratch edits.
- **Overrides and `.trivyignore` serve different purposes.** Overrides fix vulnerabilities in the app's own dependency graph; `.trivyignore` suppresses findings from the base image or from a package manager's bundled deps that app code cannot reach. Check them independently.
- **Don't remove a non-CVE override.** `audit.sh` flags any `pnpm-workspace.yaml` entry that has no `# CVE-`/`# GHSA-` comment. If removing one of those causes no CVE to reappear, it may still exist for compatibility or stability reasons — ask before deleting it.

## scripts/

- `audit.sh` — Step 1: lists every existing CVE mitigation across all six locations, and flags non-CVE pnpm overrides.
- `remove-pin.js backend --alias <alias>` / `remove-pin.js backend-property --alias <version alias>` / `remove-pin.js pnpm --project <frontend|api-docs> --package <name>` — structural removal of one entry (used internally by `verify-pin.sh`); prints the removed entry's CVE/version as JSON.
- `verify-pin.sh <backend|pnpm|ignore> ...` — Step 2: the full remove → rebuild/rescan → compare → restore-or-drop loop for one candidate.
