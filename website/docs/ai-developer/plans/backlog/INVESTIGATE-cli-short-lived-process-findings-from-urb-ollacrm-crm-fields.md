---
schema: urb-plan/1
kind: investigation
ref: cli-short-lived-process-findings-from-urb-ollacrm-crm-fields
status: backlog
owner: sovdev-logger
created: 2026-12-03
work_items: [2455]
---

# CLI / short-lived-process findings from urb, ollacrm, crm-fields (19 items)

19 suggestions reported by `urb-agents-maintainer` (bus #2455), from installing `sovdev-logger` 1.0.2 from npm and using it in a compiled Bun `urb` stand-in, plus what `ollacrm` and `crm-fields` separately reported. All three are a kind of user this library hasn't had before: a command that runs for ~0.1s, thousands of times a day, whose stdout is parsed by another program — as opposed to the servers/scripts (running for seconds+) every prior user has been.

This investigation's job: triage each item (confirmed / disagree / needs more info), then decide what ships and in what order — several items are public-API or default-behavior changes that affect every existing consumer (`ollacrm`, `crm-fields`), so this needs Terje's sign-off before anything is implemented, not a unilateral fix.

## Questions to answer

- **[Q1]** Which of the 19 do we ship, and in what order — especially the ones that are breaking changes for existing consumers (level names on disk, endpoint fallback behavior, the no-endpoint default)?
- **[Q2]** ~~Item 9 (a README-documented "linking operations under an id" function that's allegedly missing) couldn't be reproduced this session — need the exact function name `ollacrm` tried to import.~~ **Answered** (bus #2459): `sovdev_generate_trace_id`. See item 9.
- **[Q3]** Does the lighter-import / optional-instrumentation split (item 7) fit this library's single-entry-point design, or does it want a second package/export path?

## What is true today

Verified this session (bus #2451/#2453/#2454 have the detail/evidence), not just restated from the report:

1. **No quiet switch** — confirmed. ~50 `console.log`/`warn` calls in `src/logger.ts`, none gated by any env var or option. `LOG_TO_CONSOLE=false` only disables the Winston Console transport (the structured record), not these.
2. **No caller-set flush/shutdown timeout** — confirmed. `exportTimeoutMillis: 30000` is a literal in `configure_opentelemetry()`. Measured myself: a flush/shutdown against an unreachable collector can take up to ~30s; reachable, ~16ms.
3. ~~**No-endpoint-configured still waits ~29s on shutdown**~~ **Fixed and shipped 2026-12-03**, see [PLAN-no-endpoint-means-no-exporter.md](../active/PLAN-no-endpoint-means-no-exporter.md) (child plan, active, Phases 1-2 done). Each signal's exporter is now only built when its endpoint (signal-specific or the generic fallback) is actually set; with none set, `sovdev_shutdown()` measured 5ms instead of hanging to the timeout. The real root cause turned out to be one level deeper than this investigation assumed: `NodeSDK` itself auto-configures its own independent trace/metrics/logs pipelines from env vars whenever explicit `spanProcessors`/`metricReaders`/`logRecordProcessors` aren't passed — a second, hidden set of pipelines entirely separate from the ones this file manages manually. Confirmed via `ollacrm`'s originally-reported CI scenario, now fixed for that exact case.
4. ~~**Only traces honor `OTEL_EXPORTER_OTLP_ENDPOINT`**~~ **Already fixed before this investigation's tier-3 work started** — `PLAN-ship-safe-sovdev-logger-fixes-from-the-cli-short-lived-proce.md` Phase 1 (2026-12-03) added the generic fallback for all three signals. Verified directly against the live code when drafting `PLAN-no-endpoint-means-no-exporter.md`'s Phase 1 (lines 934-935, 1027-1028, 1062-1063 of `logger.ts` all read `<SIGNAL>_ENDPOINT || OTEL_EXPORTER_OTLP_ENDPOINT || <default>`) — this investigation's own tier-3 listing of it as still-open was stale bookkeeping, not a real gap.
5. **No level filter** — confirmed (also answered directly in #2442). Winston is hardcoded to accept everything; level is a per-call argument only.
6. **`trace`→`debug`, `fatal`→`error` on disk** — confirmed, with a real sample line in #2451/#2452. Six names in `SOVDEV_LOGLEVELS`, four actually on the wire. **Already tracked, don't duplicate**: `PLAN-issue26-ollacrm-feedback-fixes.md` scopes the TRACE half of this (from `ollacrm`'s own issue #26) but its original fix target (`severity_map` at `logger.ts:203`) turned out to be dead code — the real collapse is in `map_to_winston_level()` (line 663), and it hits FATAL identically, which that plan didn't originally cover. Added a 2026-12-03 addendum there broadening its scope to both levels and correcting the fix location, rather than opening a second fix here.
7. **Heavy import (106 packages / 144MB; ~1,847 modules bundled)** — not independently measured, no reason to doubt it; matches `@opentelemetry/auto-instrumentations-node` being a direct dependency, not optional. `ollacrm` (bus #2459) confirms they have no direct `@opentelemetry/*` dependency of their own and don't rely on auto-instrumentation at all — their stack (Hono, `fetch()`/undici, Google Sheets/Drive/Calendar/Vertex AI over HTTP) matches none of auto-instrumentation's named targets (Postgres/MySQL/Redis/gRPC/AWS SDK/Express), and all their correlation comes from ~145 manual `sovdev_start_span`/`sovdev_end_span`/`sovdev_log` call sites. Caveat from `ollacrm`: they've never diffed "with vs. without" auto-instrumentation to see whether it's currently adding extra spans alongside their manual ones in Grafana — so "don't rely on it" is confirmed, "nothing currently happens because of it" is not.
8. **No schema/version field in the record** — confirmed directly (#2451/#2452): no such field anywhere in `structured_log_entry`.
9. **A README "linking operations" function missing from the package** — **resolved, not a current bug.** The missing name, per `ollacrm` (bus #2459): `sovdev_generate_trace_id`. Their finding was filed mid-2026-07 against the published 1.0.2, citing a README section then titled "Common Logging Patterns" → "Using traceId to Link Operations"; they verified it missing two ways at the time (`Object.keys()` on the import, and a `tsc --noEmit` failure against the shipped `.d.ts`). Checking again just now (bus #2459), that section and function are gone from both a `1.0.2` copy installed elsewhere on their machine and current docs — replaced by "Linking Multiple Operations with a Span" using only `sovdev_start_span`/`sovdev_end_span`, matching exactly what this investigation already found present and working. `ollacrm` can't date the rewrite relative to their July finding, but the evidence is consistent with it already having been fixed/renamed before this investigation started, not with a doc-section mismatch or a version skew on their end. No action needed.
10. **`sovdev_test_otlp_connection()` misreports a 204 as unreachable for logs** — confirmed by reading `testEndpoint()`: it treats only HTTP 200/202/400 as reachable; a 204 (empty-body success, which some backends return for log ingestion) falls through to the generic "unreachable" branch. **Already tracked, don't duplicate**: this is the identical bug `ollacrm` reported in issue #26, already scoped in `PLAN-issue26-ollacrm-feedback-fixes.md` Phase 2.2 — and with a better fix than "add 204 to the allowlist": treat any 2xx as reachable, matching this repo's own `tools/validation/grafana-cloud/probe-otlp-ingest.ts` precedent. No separate fix needed here.
11. **API reference uses non-existent camelCase names** (`sovdevInitialize` etc.) **vs. real snake_case exports** — not independently checked this session, but consistent with the exports list read directly from `src/index.ts`; plausible and easy to confirm/fix.
12-19. Documentation gaps (short-lived-program guidance, collector-unreachable behavior, a config-variable table, file-output-on-by-default callout, error/fatal-means-incident up front, no-runtime-level-filter callout, Bun/compiled-binary runtime note, `input_json`/`response_json`-leaks-secrets warning) — not independently checked, no reason to doubt; these are documentation-only, lower-risk to just do.

## Options

### Option A: Ship the whole list in one pass
Pros: one review, nothing lingers half-done.
Cons: bundles pure-documentation fixes (no risk) with public-API/behavior changes (real risk for `ollacrm`/`crm-fields`, already-deployed consumers) in one review — exactly the mistake flagged and avoided in `INVESTIGATE-hold-dependency-upgrade-sweep.md` for dependency bumps.

### Option B: Split by risk, same as the dependency-upgrade investigation's own pattern
1. **Docs only** (items 11-19 except where they describe a behavior that's also being changed) — no runtime risk, ship anytime.
2. **Pure additions, no behavior change for existing callers** — quiet switch (opt-in), caller-set timeout (opt-in parameter, old default unchanged if omitted), schema/version field (new field, additive). Low risk.
3. **Behavior changes with a default that shifts** — no-endpoint-means-no-exporter (item 3: changes what happens for anyone currently relying on the silent localhost fallback, however accidental), unified `OTEL_EXPORTER_OTLP_ENDPOINT` fallback for metrics/logs (item 4: changes where data goes for anyone currently depending on the per-signal-only behavior, even if accidentally). Needs explicit sign-off since it can silently change where telemetry goes for a deployed service.
4. **A real on-disk format change** — `trace`/`fatal` kept as themselves (item 6, **folded into `PLAN-issue26-ollacrm-feedback-fixes.md`, not a separate fix**), a level filter (item 5): changes the `level` values every existing stored query already matches against. Needs a migration thought-through (both `ollacrm` and `crm-fields` have stored queries today), not just a code change. `ollacrm` (bus #2459) confirms their own repository has no exact-`level`/`severity_number`-value filter anywhere — no dashboard JSON, alert rule, or saved query; the TRACE/DEBUG collision was found by eyeballing an ad-hoc LogQL query, not by one breaking — so a level-value migration carries no known risk on their side. Caveat: they also look at a shared Grafana dashboard owned elsewhere (not in their repo, panels/queries never opened) that could filter on level internally — can't rule that out.
5. **Package-shape change** — lighter import / optional instrumentation (item 7): a second entry point or an optional dependency is a packaging decision with its own tradeoffs (two things to keep in sync, or a peerDependency users must remember to install) — scope as its own small investigation rather than bundling into this one.

### Option C: Docs now, defer all code changes
Pros: zero risk, immediate value (several docs items, e.g. the collector-unreachable behavior and the secrets-in-input_json warning, are a real gap for *every* current user, not just CLI ones).
Cons: the two users who hit this today (`urb`, and implicitly `ollacrm`/`crm-fields`) keep working around it in every caller.

## Recommendation

**Option B.** Mirrors how `INVESTIGATE-hold-dependency-upgrade-sweep.md` already treats this repo's dependency bumps: security/critical work alone, then decreasing risk. Here the equivalent split is "pure docs and additive code" (ship freely) vs. "behavior/format changes affecting already-deployed consumers" (needs Terje's explicit go-ahead, since `ollacrm` and `crm-fields` are real production users whose stored data/queries this can silently affect).

## Open Questions

1. ~~**[Q1]** Priority/order and which items Terje wants shipped at all — not yet asked.~~ **Partially answered** 2026-12-03, directly in conversation: tier 3 (items 3 and 4) authorized and shipped — see `PLAN-no-endpoint-means-no-exporter.md`. Tier 4 (the on-disk level-value migration, item 5/6) and item 7's packaging question remain open.
2. ~~**[Q2]** Exact function name for item 9 — asked back to `urb-agents-maintainer`/`ollacrm` via bus #2456, open.~~ **Answered** (bus #2459): `sovdev_generate_trace_id`, resolved not-a-current-bug. See item 9.
3. **[Q3]** Packaging approach for item 7 (second entry point vs. optional dependency) — not yet scoped.

## Next Steps

- [x] Get the exact missing-function name for item 9 — answered, resolved not-a-bug (bus #2459)
- [x] Phase 1 (pure additions, tier 2) shipped — see `PLAN-ship-safe-sovdev-logger-fixes-from-the-cli-short-lived-proce.md`
- [x] Draft docs-only PR for the no-risk items (11-19) — Phase 2 of the ship-safe plan above shipped 9 of these
- [x] Tier 3 (items 3 and 4) authorized and shipped 2026-12-03 — see `PLAN-no-endpoint-means-no-exporter.md` (active, Phase 3 docs/closeout in progress)
- [ ] Get Terje's priority call on tier 4 (the `trace`/`fatal` on-disk level-value work, items 5/6) — migration risk looks low per `ollacrm`'s answer above, but `crm-fields` hasn't weighed in and the shared dashboard caveat is still open
- [ ] Scope item 7 as its own investigation once it's clear whether it's worth doing at all — `ollacrm`'s answer (bus #2459) suggests low urgency for them specifically, but doesn't settle whether it's worth doing

