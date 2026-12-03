---
schema: urb-plan/1
kind: plan
ref: ship-safe-sovdev-logger-fixes-from-the-cli-short-lived-proce
status: completed
owner: sovdev-logger
created: 2026-12-03
work_items: [2455]
investigation: cli-short-lived-process-findings-from-urb-ollacrm-crm-fields
started: 2026-12-03
completed: 2026-12-03
---

# Ship safe sovdev-logger fixes from the CLI/short-lived-process findings

Ships the 5 code items and 9 doc items from bus #2455 that are additive or docs-only — no behavior/format change for existing consumers (`ollacrm`, `crm-fields`), so no coordination gate before merging. (Originally 7 code items; the 204/connectivity-check fix turned out to already be scoped, better, in `PLAN-issue26-ollacrm-feedback-fixes.md` Phase 2.2 — not duplicated here.)

> **IMPLEMENTATION RULES:** Before implementing this plan, read and follow:
> - [WORKFLOW.md](../../WORKFLOW.md) - The implementation process
> - [PLANS.md](../../PLANS.md) - Plan structure and best practices

**Goal**: Ship the no-coordination-needed items from `INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md` (quiet switch, caller-set timeout, unified endpoint fallback, level filter, schema field, test-connection fix, nine doc fixes), leaving the format/behavior-changing items (trace/fatal on disk, no-endpoint-means-no-exporter, lighter import) in that investigation pending `ollacrm`/`crm-fields` coordination.

**Last Updated**: 2026-12-03

**Investigation**: [INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md](../backlog/INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md)

---

## Problem Summary

`urb-agents-maintainer` (bus #2455), using `sovdev-logger` 1.0.2 in a compiled Bun CLI, found 19 real gaps against a kind of user the library hasn't had before: a command running ~0.1s thousands of times a day, stdout parsed by another program. 7 of the 19 are pure additions or bugfixes in diagnostic-only code; 9 are documentation gaps. None of these 16 change what the library writes to disk, over the wire, or does by default for an existing caller that doesn't opt in to the new surface.

## Phase 1: Additive code (opt-in, default behavior unchanged) — DONE

### Tasks

- [x] 1.1 Quiet switch — `SOVDEV_LOG_QUIET=true` gates every diagnostic `console.log` (session banner, settings box, flush/shutdown steps) via a new `diag_log()` helper. Real warnings/errors (`console.warn`/`console.error`) and the write_log() error-fallback print are never gated. Verified: 0 stdout lines with it set, record still written to file. ✓
- [x] 1.2 `sovdev_flush(timeoutMs?)` / `sovdev_shutdown(timeoutMs?)` — added via `with_optional_timeout()`; omitted falls back to `OTEL_EXPORTER_OTLP_TIMEOUT` then to today's unbounded behavior. Verified: `sovdev_shutdown(300)` against a black-holed address returned in 301ms; `sovdev_shutdown()` with no argument against the same address ran past 35s uninterrupted (no regression to the default path). ✓
- [x] 1.3 Metrics and logs exporters now fall back to `OTEL_EXPORTER_OTLP_ENDPOINT`, same shape as the existing trace fallback (no `/v1/<signal>` auto-append, consistent with how trace already reads it — see note below). Verified: all three signals report the generic endpoint when only it is set. ✓
- [x] 1.4 `SOVDEV_LOG_LEVEL` minimum-level filter, checked in `should_log()` before `create_log_entry()` runs in all three public methods (`log`, `log_job_status`, `log_job_progress`). Unrecognized value warns once and is ignored (logs everything). Verified: `SOVDEV_LOG_LEVEL=warn` dropped debug/info, kept warn/error. ✓
- [x] 1.5 `schema_version: "1"` added to `structured_log_entry` (constant `SOVDEV_LOG_SCHEMA_VERSION`) and to the OTLP attributes object separately (same two-list pattern the `client_name` miss warned about — not repeated here). Verified present in both file output and would be present in the OTLP path. Also updated the cross-language validation tooling this field touches: added `schema_version` to `log-entry-schema.json`'s `properties` (deliberately NOT `required` — Python doesn't have it yet, and this schema validates Python's output too), added it to `compare-log-files.py`'s `EXCLUDED_FIELDS` (TypeScript-only, same as `client_name`/`service_principal`/`acting_user`), and regenerated `python/src/field_names.py` via `tools/codegen/generate-field-constants.py` (which also fixed a pre-existing staleness: 3 unrelated fields were already missing from it). Verified: schema is valid JSON; a TS-style sample (with the field) and a Python-style sample (without it) both pass the updated `properties`/`required`/`additionalProperties:false` rules. ✓

**Note on 1.3**: the generic var is read as a complete URL (as trace already does), not spec's "base + `/v1/<signal>`" convention — changing trace's existing interpretation would itself be a behavior change for a Phase-1-scoped "no behavior change" plan, so left as-is for consistency across all three signals; worth a separate decision later if the spec-correct behavior is wanted.

### Validation

```bash
npm run build && npm run lint
```
Both pass. Ran real scripts (not just the type-checker) against the built `dist/`, covering: default/unset (schema_version is the only addition, everything else identical), quiet mode, level filter, endpoint fallback, and both a capped and an uncapped shutdown timeout against an unreachable address.

## Phase 2: Documentation (9 items, no code change) — DONE

### Tasks

- [x] 2.1 Fix API reference: `### sovdevInitialize`/`sovdevLog`/`sovdevLogJobStatus`/`sovdevLogJobProgress`/`sovdevFlush`/`sovdevShutdown` headings replaced with the real exported names. `sovdev_flush`/`sovdev_shutdown`'s signatures and parameter docs also updated to show the `timeoutMs` argument 1.2 added (the reference was stale otherwise, not just misnamed). ✓
- [x] 2.2 Added "Short-Lived Programs / CLI Tools" section (before API Reference): flush/shutdown cost (~16-18ms reachable, up to ~30s unreachable, how to bound it with 1.2's `timeoutMs`), a down collector never fails `sovdev_log()` itself, and the `SOVDEV_LOG_QUIET` switch from 1.1 for stdout-parsing consumers. ✓
- [x] 2.3 Covered in the same new section (point 2: "A down collector never fails your call" — doesn't block/fail per-call, the wait only shows up at flush/shutdown, bounded by the configured/explicit timeout). ✓
- [x] 2.4 Added "Configuration Reference" table under `## Configuration`: every env var `logger.ts` reads (verified by grep, not assumed), its default, its effect, and whether it's required for OTLP export — including 1.1/1.2/1.4/1.5's new vars (`SOVDEV_LOG_QUIET`, `OTEL_EXPORTER_OTLP_TIMEOUT`, `SOVDEV_LOG_LEVEL`). ✓
- [x] 2.5 Scenario 1 section rewritten: file output on by default is now stated as being for local development, with an explicit "set `LOG_TO_FILE=false` in any deployed environment" callout (previously implied, not said), plus corrected the example's default path (was `./logs/app.log`, actual default is `./logs/dev.log`). Complements, doesn't duplicate, `PLAN-issue26-ollacrm-feedback-fixes.md` Phase 3.1's onboarding-guide copy. ✓
- [x] 2.6 Added a new "Choosing a Log Level" section (before Common Logging Patterns) stating up front that `ERROR`/`FATAL` open a ServiceNow incident, with a table and a one-line heuristic for picking `WARN` vs `ERROR`; cross-referenced from `sovdev_log()`'s `level` parameter doc and from the Next Steps table. Same cross-reference to `PLAN-issue26-ollacrm-feedback-fixes.md` Phase 3.1 as 2.5. ✓
- [x] 2.7 Not a separate line — `SOVDEV_LOG_LEVEL` is documented in the new Configuration Reference table (2.4) as part of shipping 1.4, since adding a line saying "no filter exists" would already be false by the time this phase landed (1.4 shipped in the same plan, Phase 1). ✓
- [x] 2.8 Added "Supported Runtimes" section (before Compliance): Node ≥22 per `engines`; Bun / `bun build --compile` on macOS arm64 confirmed for manual logging calls only (not auto-instrumentation), per a real compiled-CLI consumer; unverified elsewhere — cross-references `ollacrm`'s bus #2459 answer (no auto-instrumentation reliance, never diffed with/without). ✓
- [x] 2.9 Added a warning directly under `sovdev_log()`'s parameter list: `inputJSON`/`responseJSON` serialized exactly as passed (no redaction), exception stack traces can contain local file paths — don't pass secrets/tokens/raw bodies through either. ✓

All 9 items landed in `typescript/README.md` only — confirmed canonical, self-contained placement per `INVESTIGATE-readme-vs-docusaurus-policy.md` (README has an audience, npm, Docusaurus can't reach); no Docusaurus page needed splitting out, so the "new docs page" fallback wasn't used.

### Validation

Every new/changed anchor link (`#choosing-a-log-level`, `#short-lived-programs--cli-tools`, `#configuration-reference`, `#scenario-1-local-development-console--file-only`) verified against the real GitHub slugger (`website/node_modules/github-slugger`), not assumed. Every env var in the new table verified against `logger.ts` by `grep -n "process\.env\."`, not restated from memory. `npx tsc --noEmit` / `npm run lint` re-run clean after the README edits (no code touched, but confirmed anyway). Still pending: User (Terje) reviews the diff.

## Acceptance Criteria

- [x] All 5 Phase 1 items ship with their default-unset behavior unchanged from 1.0.2 (verified, not assumed — see each task's verification note)
- [x] All 9 Phase 2 doc items land
- [x] Nothing in this plan touches the items left in the investigation (trace/fatal-on-disk — now tracked in `PLAN-issue26-ollacrm-feedback-fixes.md`, not here; no-endpoint-means-no-exporter; lighter import; the "missing function" question — now answered and resolved as not-a-bug, see the investigation doc) — those stay gated on `ollacrm`/`crm-fields` coordination, or on that other plan
- [x] `npm run build`, `npm run lint` pass (re-verified after every edit round). `npm test` is `package.json`'s only test script, and it runs the `test/e2e/company-lookup` E2E suite directly — it **could not be run** in this environment (needs a devcontainer and real OTLP backend credentials, neither available here); not claimed as passing. **Separate discovery, out of this plan's scope, flagged not fixed**: the README's own "Testing (for Contributors)" section documents `npm run test:unit`/`test:integration`/`test:e2e`/`test:all` — none of these four scripts exist in `package.json` (confirmed: only `test`, `build`, `lint`, `lint:fix`, `dev`, `clean` do). That section is stale independent of anything in this plan; worth its own small fix, not bundled in here.

## Files to Modify

- `typescript/src/logger.ts` (1.1-1.5)
- `typescript/src/logLevels.ts` (1.4 — `SOVDEV_LOGLEVEL_RANK`)
- `tools/validation/schemas/log-entry-schema.json` (1.5 — `schema_version` property, not required)
- `tools/validation/validators/compare-log-files.py` (1.5 — `schema_version` added to `EXCLUDED_FIELDS`)
- `python/src/field_names.py` (1.5 — regenerated; also fixed pre-existing unrelated staleness)
- `typescript/README.md` (2.1-2.9 — all nine landed here; no split-out page was needed, confirmed against `INVESTIGATE-readme-vs-docusaurus-policy.md`'s canonical-README rule)

## How it ended

completed
