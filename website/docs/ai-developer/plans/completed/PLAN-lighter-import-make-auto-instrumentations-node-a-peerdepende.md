---
schema: urb-plan/1
kind: plan
ref: lighter-import-make-auto-instrumentations-node-a-peerdepende
status: completed
owner: sovdev-logger
created: 2026-12-04
work_items: [2455]
investigation: lighter-import-optional-auto-instrumentation
started: 2026-12-04
completed: 2026-12-04
---

# Lighter import: make auto-instrumentations-node a peerDependency

Stop bundling `@opentelemetry/auto-instrumentations-node` (80 `@opentelemetry` packages, 43MB, 41 of them instrumentation plugins) into every install; make it an optional peer dependency instead, since both known consumers' automatic spans never actually attach today anyway.

> **IMPLEMENTATION RULES:** Before implementing this plan, read and follow:
> - [WORKFLOW.md](../../WORKFLOW.md) - The implementation process
> - [PLANS.md](../../PLANS.md) - Plan structure and best practices

**Goal**: `npm install sovdev-logger` no longer pulls in `@opentelemetry/auto-instrumentations-node` or any of its 41 instrumentation plugins unless the consumer explicitly installs it themselves; manual logging and manual `sovdev_start_span`/`sovdev_end_span` spans keep working identically either way.

**Last Updated**: 2026-12-04

**Investigation**: [INVESTIGATE-lighter-import-optional-auto-instrumentation.md](../backlog/INVESTIGATE-lighter-import-optional-auto-instrumentation.md) — Option B, decided 2026-12-04. No backward-compatibility constraint (Terje wrote both current consuming programs). Both `ollacrm` and `crm-fields` confirmed, via live checks (bus #2495/#2497/#2503), that their automatic HTTP/undici spans never actually attach today — an import-order bug (tracked separately, `PLAN-issue26-ollacrm-feedback-fixes.md` task 3.2) silently prevents the patches from taking effect for both of them. So this change removes nothing real for either known consumer.

## What is wrong or wanted

`typescript/package.json`'s `dependencies` includes `@opentelemetry/auto-instrumentations-node` unconditionally (confirmed: `grep` of `package.json`). `configure_opentelemetry()` in `typescript/src/logger.ts` imports it with a static top-level `import` (line 32) and calls `getNodeAutoInstrumentations({...})` unconditionally (line ~1162) to build the `NodeSDK`'s `instrumentations` array. There is no way today to install this package, or to run it, without also downloading and bundling all 41 instrumentation plugins (`amqplib`, `aws-sdk`, `mongodb`, `redis`, `express`, etc. — see the investigation's full list), regardless of whether the consumer's stack touches any of them.

**One thing that must not regress:** a consumer who *does* install the peer dependency must see identical behavior to today — same two instrumentations explicitly enabled (`winston`, `http`), same two explicitly disabled (`fs`, `dns`), same defaults for the rest. This plan changes *whether the package is required*, not what it does when present.

**One thing to decide, not special-case:** `crm-fields` gets unused-but-present Node runtime metrics (`nodejs.eventloop.*`/`v8js.memory.*`/`v8js.gc.duration`) from a package bundled inside `auto-instrumentations-node` today. The investigation left this open; this plan's answer is **no special-casing** — it goes with the rest of the peer dependency. If `crm-fields` wants those metrics back, installing the peer dependency restores them along with everything else, same as any other consumer who wants auto-instrumentation.

## Phase 1: Make the dependency optional in code

### Tasks

- [x] 1.1 Removed the static top-level import.
- [x] 1.2 Replaced with a lazy `require()` inside `try`/`catch` in `configure_opentelemetry()`, same per-instrumentation config (`winston`/`http` enabled, `fs`/`dns` disabled) when it succeeds, `instrumentations: []` plus a `diag_log` fallback message when it's missing. Matches the existing `require('http')`/`require('https')` pattern in `testEndpoint()`.
- [x] 1.3 Init banner now says "Auto-instrumentation includes Winston and HTTP integration" only when the require succeeded, and a distinct "not installed" message when it didn't.
- [x] 1.4 Verified with real runs, both ways: with the package present, output is byte-for-byte the same banner as before this change; with it physically removed from `node_modules` (not just unconfigured), `sovdev_initialize()`, `sovdev_log()`, `sovdev_start_span()`/`sovdev_end_span()`, and `sovdev_shutdown()` all completed cleanly, exit code 0, correct fallback diagnostic printed.
- [x] 1.5 `npm run build && npm run lint` both pass.

### Validation

```bash
cd typescript && npm run build && npm run lint
# then the two real runs from 1.4
```

---

## Phase 2: Move the dependency in package.json

### Tasks

- [x] 2.1 Moved to `peerDependencies` (same version range, `^0.78.0`), added `peerDependenciesMeta.optional: true`. Also added as a `devDependency` (same version) so this repo's own `npm install`, build, lint, and E2E tests keep having it available — a published package's `devDependencies` are never installed for consumers, so this doesn't undo the optionality.
- [x] 2.2 Confirmed by `grep -rn "auto-instrumentations-node" src/` — only the one call site in `logger.ts` (the comment, the `require`, and the fallback message).
- [x] 2.3 Real `npm pack` + fresh install in two scratch directories: without the peer, 124 packages installed, 92MB `node_modules`, no npm warning, `sovdev_initialize()`/`sovdev_log()`/`sovdev_shutdown()` all worked. With `@opentelemetry/auto-instrumentations-node` installed alongside, 126MB `node_modules`, identical init banner to before this change.

### Validation

```bash
cd typescript && npm run build
# then the scratch-directory install tests from 2.3
```

---

## Phase 3: Documentation and the release note

### Tasks

- [x] 3.1 Added a new "Automatic Instrumentation (Optional)" section to `typescript/README.md`, right after Quick Start: what the peer dependency adds, how to install it, that manual calls are unaffected, why the change was made (with both consumers' actual findings cited), and the import-order caveat stated in prose (the other plan's dedicated README section doesn't exist yet, so this doesn't link to a nonexistent anchor).
- [x] 3.2 Created `typescript/CHANGELOG.md` (none existed) — an "Unreleased" entry naming the dropped automatic spans explicitly and linking back to the README section, per `ollacrm`'s request that this not be silent.
- [x] 3.3 Sent: bus #2504 to `ollacrm` directly, bus #2505 to `urb-agents-maintainer` for relay to `crm-fields` (naming the one real loss for them — the free runtime metrics — explicitly, not glossed over).

### Validation

```bash
cd website && npm run build
```

Docusaurus builds with no broken links.

---

## Acceptance Criteria

- [x] `typescript/package.json` has no unconditional dependency on `@opentelemetry/auto-instrumentations-node` — it is a `peerDependency` with `peerDependenciesMeta.optional: true`
- [x] A fresh `npm install` of the package, with the peer not installed, succeeds with no warning/error, and `sovdev_initialize()` works (manual logging and manual spans, no crash, no auto-instrumentation) — verified in a scratch consumer directory
- [x] Installing `@opentelemetry/auto-instrumentations-node` alongside restores identical behavior to today — same instrumentations enabled/disabled, verified by a real run
- [x] `npm run build` and `npm run lint` pass
- [x] README documents the optional dependency, how to install it, and what's lost without it
- [x] A migration/release note exists (`typescript/CHANGELOG.md`), naming the dropped automatic `http`/`undici` spans explicitly
- [x] `ollacrm` and (via `urb-agents-maintainer`) `crm-fields` are notified once shipped (bus #2504, #2505)
- [x] `1PRIORITY.md` and the investigation doc reflect what shipped (updated when the decision was made, 1e5219e)

## How it ended

completed
