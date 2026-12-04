---
schema: urb-plan/1
kind: plan
ref: lighter-import-make-auto-instrumentations-node-a-peerdepende
status: active
owner: sovdev-logger
created: 2026-12-04
work_items: [2455]
investigation: lighter-import-optional-auto-instrumentation
started: 2026-12-04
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

- [ ] 1.1 Remove the static top-level `import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';` (line 32 of `typescript/src/logger.ts`) — a static import throws at module load if the package isn't installed, which would break every consumer, not just ones relying on auto-instrumentation.
- [ ] 1.2 Inside `configure_opentelemetry()`, replace the unconditional `getNodeAutoInstrumentations({...})` call with a lazy, guarded load: try `require('@opentelemetry/auto-instrumentations-node')` inside a `try`/`catch`, keeping the exact same per-instrumentation config object (`winston`/`http` enabled, `fs`/`dns` disabled) when it succeeds, and falling back to an empty `instrumentations: []` array with a `diag_log` message when the `require` throws (module not found). Follows the existing `require('http')`/`require('https')` pattern already used in `testEndpoint()` in the same file, for consistency.
- [ ] 1.3 Update the two `diag_log` lines right after SDK construction (currently assume auto-instrumentation is always present) to say whether it's actually active or not, so the init banner doesn't claim Winston/HTTP auto-instrumentation when the package wasn't found.
- [ ] 1.4 Verify with a real run, twice: once with `@opentelemetry/auto-instrumentations-node` present in `node_modules` (today's default — confirm no behavior change, same init banner, same instrumentations), once with it removed from `node_modules` entirely (simulating a consumer who didn't install the peer dependency — confirm `sovdev_initialize()` does not throw, manual `sovdev_log`/`sovdev_start_span`/`sovdev_end_span` calls work identically, and the init banner reflects that auto-instrumentation is not active).
- [ ] 1.5 `npm run build && npm run lint` — must pass in both configurations above (presence of the package is a `node_modules` state, not a compile-time difference, so a single build covers both; only the runtime check in 1.4 differs).

### Validation

```bash
cd typescript && npm run build && npm run lint
# then the two real runs from 1.4
```

---

## Phase 2: Move the dependency in package.json

### Tasks

- [ ] 2.1 Move `@opentelemetry/auto-instrumentations-node` from `dependencies` to `peerDependencies` in `typescript/package.json`, keeping its current version range. Add `peerDependenciesMeta: { "@opentelemetry/auto-instrumentations-node": { "optional": true } }` so `npm install` does not warn/fail when a consumer doesn't have it installed.
- [ ] 2.2 Confirm no other file in `typescript/src/` imports from `@opentelemetry/auto-instrumentations-node` besides the one call site fixed in Phase 1 (`grep -r` the whole `src/` tree) — this must be the only place the dependency is touched, or the lazy-load fix in 1.2 doesn't actually make it optional.
- [ ] 2.3 Real install test: in a scratch directory, `npm pack` the library, install it fresh with `npm install` **and no auto-instrumentations-node already present**, confirm it installs without that package in `node_modules` and without an `npm install` warning/error about a missing required peer. Then separately `npm install @opentelemetry/auto-instrumentations-node` alongside it and confirm the library picks it up (per Phase 1's test 1.4).

### Validation

```bash
cd typescript && npm run build
# then the scratch-directory install tests from 2.3
```

---

## Phase 3: Documentation and the release note

### Tasks

- [ ] 3.1 `typescript/README.md`: document that `@opentelemetry/auto-instrumentations-node` is now an optional peer dependency — what it adds (automatic spans for `http`, `winston`, and whatever else a consumer's stack touches from the 41-package list), how to install it (`npm install @opentelemetry/auto-instrumentations-node`), and that manual `sovdev_log`/`sovdev_start_span`/`sovdev_end_span` calls work identically with or without it. Cross-reference the existing import-order warning (task 3.2 of `PLAN-issue26-ollacrm-feedback-fixes.md`) since it applies here too — the peer dependency, once installed, is subject to the same footgun.
- [ ] 3.2 Add a version/migration note (this repo has no `CHANGELOG.md` — add it to the README's existing version-history location, or create one if the maintainer prefers) stating plainly, by name, that upgrading drops the automatic `http`/`undici` instrumentation unless the peer dependency is installed — per `ollacrm`'s explicit request (bus #2455/#2495) that this not be a silent drop.
- [ ] 3.3 Reply on the bus to `ollacrm` (direct) and to `urb-agents-maintainer` (for relay to `crm-fields`) once shipped: what changed, what to do if they want auto-instrumentation back (`npm install @opentelemetry/auto-instrumentations-node`), and for `crm-fields` specifically, that the Node runtime metrics it was receiving go with it unless it installs the peer dependency too.

### Validation

```bash
cd website && npm run build
```

Docusaurus builds with no broken links.

---

## Acceptance Criteria

- [ ] `typescript/package.json` has no unconditional dependency on `@opentelemetry/auto-instrumentations-node` — it is a `peerDependency` with `peerDependenciesMeta.optional: true`
- [ ] A fresh `npm install` of the package, with the peer not installed, succeeds with no warning/error, and `sovdev_initialize()` works (manual logging and manual spans, no crash, no auto-instrumentation)
- [ ] Installing `@opentelemetry/auto-instrumentations-node` alongside restores identical behavior to today — same instrumentations enabled/disabled, verified by a real run
- [ ] `npm run build` and `npm run lint` pass
- [ ] README documents the optional dependency, how to install it, and what's lost without it
- [ ] A migration/release note exists, naming the dropped automatic `http`/`undici` spans explicitly
- [ ] `ollacrm` and (via `urb-agents-maintainer`) `crm-fields` are notified once shipped
- [ ] `1PRIORITY.md` and the investigation doc reflect what shipped
