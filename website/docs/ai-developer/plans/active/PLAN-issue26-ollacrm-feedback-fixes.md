---
schema: urb-plan/1
kind: plan
ref: issue26-ollacrm-feedback-fixes
status: active
owner: sovdev-logger
investigation: issue26-ollacrm-feedback
started: 2026-12-03
---

# Plan: ollacrm feedback — severity, connectivity check, and the onboarding gaps

Ships the verified, no-design-ambiguity half of GitHub issue #26: the `TRACE`/`FATAL` severity collision (broadened 2026-12-03 — see addendum below; FATAL has the identical bug and the real fix is a different line than originally scoped), the connectivity check that reads a real success response as a failure, the three onboarding-doc gaps, the auto-instrumentation import-order warning, and consumer test-setup guidance — leaving the `sovdev-logger/register` preload entry point to its own follow-up plan.

> **IMPLEMENTATION RULES:** Before implementing this plan, read and follow:
> - [URB-WORKFLOW.md](../../URB-WORKFLOW.md) - The implementation process
> - [URB-PLANS.md](../../URB-PLANS.md) - Plan structure and best practices

**Goal**: Fix the two confirmed code bugs from issue #26 and close its five documentation gaps, with the cross-language severity question decided rather than discovered later by the comparator.

**Last Updated**: 2026-09-07

**Investigation**: [INVESTIGATE-issue26-ollacrm-feedback.md](../backlog/INVESTIGATE-issue26-ollacrm-feedback.md) — items 2, 3, 4 (Option 4A), 5, and 6 (Option 6A). Item 1 needs no code change, only a reply on the issue. Item 6's Option 6B (the preload entry point) is deliberately **not** in this plan; see "Explicitly out of scope".

**Source**: [Issue #26](https://github.com/helpers-no/sovdev-logger/issues/26), still open, last updated 2026-07-14.

**Priority**: High — Tier 1 of [1PRIORITY.md](../backlog/1PRIORITY.md), and the connectivity bug has been known and unfixed since issue #23.

---

## Problem

Five things, all re-verified against `main` on 2026-09-07 rather than taken from the July investigation:

1. **`TRACE` collapses into `DEBUG` on export.** `typescript/src/logger.ts:203` maps `trace: SeverityNumber.DEBUG`. `SOVDEV_LOGLEVELS.TRACE` is a real, public, distinct level (`typescript/src/logLevels.ts:9`), and the OTel enum this file already imports has `TRACE = 1` (confirmed in `@opentelemetry/api-logs`'s `LogRecord.d.ts:7`). So a consumer who logs at TRACE gets DEBUG severity in the backend, and no error anywhere.

2. **`sovdev_test_otlp_connection()` reports a working endpoint as unreachable.** `typescript/src/logger.ts:1266` accepts `200` and `202`, special-cases `404` and `400`, and drops everything else — including `204 No Content`, which is what Grafana Cloud actually returns for a successful OTLP logs push — into the `else` branch as `reachable: false`. A consumer's first connectivity check fails against a backend that is in fact working.

3. **Three onboarding-doc gaps**, all still absent from `website/docs/using/onboarding/index.md` (95 lines, checked field by field): bundle size (~7 MB, which matters for any bundled or size-constrained deploy), `LOG_TO_FILE` (which matters on an ephemeral filesystem such as Cloud Run), and the ERROR/FATAL → ServiceNow-incident warning. The third exists only at `typescript/README.md:1398`, inside the Compliance section — not where someone about to send their first test log will see it.

4. **No consumer-facing testing guidance.** `sovdev_log()` throws when called before `sovdev_initialize()`. The README's only Testing section is scoped to this library's own contributors, so a consumer unit-testing a pure helper that logs internally has nothing to follow.

5. **The auto-instrumentation import-order footgun is documented only in a code comment** (`typescript/test/e2e/company-lookup/company-lookup.ts`), not in the onboarding guide or the quick-start.

### The thing the investigation did not catch

**Fixing item 1 in TypeScript alone breaks cross-language conformance.** `python/src/logger.py:480` maps `"trace": logging.DEBUG` with the comment *"Python doesn't have TRACE, map to DEBUG"*, while `python/src/log_levels.py:18` documents TRACE as *"Severity: 1 (OpenTelemetry)"* — the same contradiction between the documented table and the emitted value that TypeScript has. Python's stdlib has no TRACE level, and OTel's `LoggingHandler` derives severity from the Python level number, so this is not a one-line change on that side.

That makes item 1 a **conformance decision, not a one-line fix**: change TypeScript alone and the two implementations emit different severities for the same call, which is exactly what `tools/validation/uis/compare-with-master.sh` exists to refuse. Phase 1 decides it before any code changes.

### 2026-12-03 addendum: this plan's own root-cause location is wrong, and its scope is half the bug

Found while triaging bus #2455 (`urb-agents-maintainer`, a new CLI consumer) against this plan, re-verified directly in `typescript/src/logger.ts` on `main` today — **the fix target above (`logger.ts:203`'s `severity_map`) is dead code, not the bug.**

`severity_map['trace']`/`['fatal']` can never run. `write_log()` calls `baseLogger.log(this.map_to_winston_level(level), log_entry)` (line 625) — and `map_to_winston_level()` (line 663) *already* collapses `trace→'debug'` and `fatal→'error'` before Winston's `.log()` is even called. By the time `open_telemetry_winston_transport.log()` reads `const log_level = info.level` (line 213) and looks it up in `severity_map`, `log_level` can only ever be `'debug'`/`'info'`/`'warn'`/`'error'` — never literally `'trace'` or `'fatal'`. So Phase 2.1's planned one-line change to `severity_map` would ship and visibly do nothing: the OTel severityNumber would stay `DEBUG` for TRACE regardless, because the real collapse happens earlier, in `map_to_winston_level`, not in the map this plan points at.

**And it's not TRACE-only.** `map_to_winston_level` collapses `fatal→'error'` with the exact same pattern (line 675-676), and `severity_map['fatal']` is equally dead code. This also isn't just an OTel-severityNumber problem: `map_to_winston_level`'s return value becomes `info.level` for *every* transport — it's the `"level"` field written to `./logs/dev.log` and the `severityText` sent over OTLP, not only the `severityNumber` this plan's Problem section describes. A consumer logging at `fatal` today gets `level:"error"` everywhere, indistinguishable on disk from a real `error` call — which directly undercuts `logLevels.ts`'s own stated purpose for the two levels ("ERROR and FATAL levels trigger ServiceNow incidents" — if a caller specifically reached for FATAL to signal something worse than ERROR, that distinction is silently lost).

**What this changes for Phase 1/2, once picked up:**
- The real fix is in `map_to_winston_level()` (and almost certainly needs Winston configured with custom levels — `trace`/`fatal` aren't in Winston's default level set at all, which is presumably *why* the collapse was written there in the first place), not a one-line edit to `severity_map`.
- Phase 1's decision (1.1-1.4) needs to cover **both** TRACE and FATAL together, not TRACE alone — they're the same bug, fixing one without the other leaves the codebase in a half-fixed, harder-to-reason-about state, and FATAL has no Python-side equivalent question to block on (Python's `fatal` mapping wasn't checked here — worth doing in the same pass).
- `severity_map`'s now-genuinely-dead `trace`/`fatal` entries (assuming the real fix moves to `map_to_winston_level`) should either start being reachable (if Winston gets custom levels) or be deleted — don't leave unreachable code pretending to be the fix.

Not blocking Phase 1 from starting — just changing where Phase 2 actually edits, and widening the decision in 1.2 to name both levels. Cross-referenced from the new `INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md` (item 6), which hit the same wire-format question from a different consumer and should not spawn a second, duplicate fix for this.

### 2026-12-04 addendum: Phase 1 is answered — FATAL is TypeScript-only, and task 1.1's question has a definitive answer

Checked both languages side by side directly (`typescript/src/logger.ts`'s `map_to_winston_level` vs. `python/src/logger.py:477-487`'s `map_to_python_level`), rather than assuming the bug is symmetric as the 2026-12-03 addendum above feared:

**FATAL is not a cross-language bug — it's TypeScript-only.** Python already maps `"fatal"` → `logging.CRITICAL` (50), and `opentelemetry-sdk`'s own `std_to_otel()` (verified below) maps `CRITICAL` → `SeverityNumber.FATAL` correctly. Only TypeScript's Winston-level collapse (`fatal`→`'error'`, since Winston has no built-in `fatal` level) loses this distinction. **This means fixing FATAL needs no Python change and carries zero cross-language conformance risk — it can ship on its own, any time, independent of the TRACE decision below.**

**Task 1.1 answered, definitively, not assumed.** Installed `opentelemetry-sdk` 1.45.3 in a scratch venv and read `opentelemetry.sdk._logs._internal`'s actual `std_to_otel()` and `LoggingHandler._translate()` source directly:

```python
def std_to_otel(levelno: int) -> SeverityNumber:
    if levelno < 10:
        return SeverityNumber.UNSPECIFIED
    if levelno > 53:
        return SeverityNumber.FATAL4
    return _STD_TO_OTEL[levelno]
```

Confirmed empirically (`std_to_otel(5)` → `SeverityNumber.UNSPECIFIED`, same for any value 1-9): **a custom Python level registered below `DEBUG` (10) via `logging.addLevelName()` does NOT reach the exporter as `TRACE` — it is hard-floored to `UNSPECIFIED`.** There is also no override hook: `_translate()` always computes `severity_number = std_to_otel(record.levelno)` with no way to pass an explicit `SeverityNumber` through the standard `LoggingHandler`. One extra trap worth naming: `severity_text` is derived separately from `record.levelname`, so a custom level named `"TRACE"` would show correct *text* ("TRACE") alongside an incorrect, uninformative *number* (`UNSPECIFIED`) — arguably a worse, more confusing state than today's honest `DEBUG`/`DEBUG`.

**What this means for 1.2:** Option (a) ("fix both levels, both languages" via a Python custom level number) **is not achievable through the standard `LoggingHandler`** — it would need bypassing `logging.Logger`/`LoggingHandler` entirely for TRACE calls and constructing an OTel `LogRecord` by hand with an explicit `severity_number=SeverityNumber.TRACE`, which is a materially bigger, more invasive change than "register a custom level" — not scoped or estimated here. The realistic choices for TRACE are now narrower:
- **(a')** the hand-built-LogRecord approach above, scoped as its own follow-up if the maintainer wants true parity badly enough to justify bypassing the standard logging-to-OTel bridge in Python
- **(b)** fix TypeScript only, document the Python TRACE→DEBUG mapping as a recorded, permanent (not just temporary) conformance exception — now the pragmatic default, since (a) was over-estimated as "more work," not "needs a different mechanism entirely"
- **(c)** don't fix TRACE at all, correct the docs

FATAL, independently, should just be fixed in TypeScript now — it was never blocked by any of the above.

### 2026-12-04: FATAL shipped in TypeScript; TRACE deliberately left as a documented, not-yet-fixed limitation

Terje, directly in conversation: fix FATAL now, and document the TRACE problem so developers are aware of it. **This is not yet a decision between (a')/(b)/(c) above for a TRACE code fix** — that remains genuinely open. It is a narrower, immediate call: ship the zero-risk FATAL fix, and make the known TRACE limitation visible to anyone using the library today instead of leaving it a silent surprise while the bigger TRACE decision waits.

**What shipped (`typescript/src/logger.ts`):**
- Added `sovdev_winston_levels` (`{ fatal: 0, error: 1, warn: 2, info: 3, debug: 4 }`, with matching `winston.addColors()`) and passed it to `winston.createLogger({ levels: ... })`. Root logger threshold and the OTel transport's per-transport threshold both changed from the now-nonexistent `'silly'` to `'debug'` (the least severe level actually used — `trace` still collapses into it).
- `map_to_winston_level()`'s `case 'fatal'` now returns `'fatal'` instead of `'error'`. The `severity_map` entry `fatal: SeverityNumber.FATAL` (already present, previously dead code) is now live and correctly reached.
- Verified end-to-end with a real run, all 5 reachable levels (`debug`/`info`/`warn`/`error`/`fatal`): the file log's `"level"` field now shows `"fatal"` literally (was `"error"`), the dedicated error-only file (`ERROR_LOG_PATH`, threshold `level: 'error'`) still correctly includes `fatal` entries (priority 0 ≤ error's priority 1), and console output colors `fatal` distinctly (bold red vs. error's plain red). `npm run build` and `npm run lint` both pass.
- `TRACE` is untouched — still collapses to `debug` everywhere, exactly as before. Not a regression, not a fix; the Python-side blocker from task 1.1 above still applies to it alone.

**Docs (`typescript/README.md`):** added a warning paragraph directly under the "Choosing a Log Level" table: TRACE silently writes out as DEBUG today (file, console, and OTLP, no error raised), the fix is tracked but not scheduled, and FATAL had the identical problem until 2026-12-04 but is now fixed and distinct everywhere.

**Not done, deliberately out of scope for this specific instruction:** no unit test was added (task 2.3) — this repo has no unit-test harness today (`npm test` is E2E-only, confirmed earlier this session), so matching this session's established pattern, the fix was verified with a real manual run instead, recorded above. Item 2 (the 204-connectivity bug) and Phase 3's documentation gaps (items 3-5) are completely untouched — this was a narrowly-scoped request, not "finish the plan." Phase 4's live-backend verification (a real TRACE/FATAL log read back from Grafana Cloud) has not been done; what's recorded above is a local run only.

### 2026-12-04, later the same day: item 2 (204-connectivity bug) also shipped

Terje asked directly whether item 2 should be done too. It's an isolated, zero-ambiguity bug (no cross-language decision, no behavior change for any currently-passing case — 204 was simply misclassified into the generic error branch), so it shipped: see task 2.2 and the matching Acceptance Criterion above for the fix and how it was verified. Phase 3 (onboarding docs) and Phase 4 (live-backend verification, both for this item and for TRACE/FATAL) remain untouched.

### 2026-12-04, later still: the TRACE decision made — Option (b), fixed in TypeScript

Terje asked directly to decide the TRACE question from Phase 1's (a')/(b)/(c). Decided **(b)**: fix TRACE in TypeScript, record Python's `TRACE`→`DEBUG` mapping as a permanent, recorded conformance exception rather than a pending bug. Reasoning: (a') requires bypassing Python's standard OTel logging bridge entirely (`LoggingHandler`/`std_to_otel()` hard-floor anything below `DEBUG` to `UNSPECIFIED`, confirmed by reading the real `opentelemetry-sdk` source, task 1.1) — a materially larger, riskier change for a verbosity level nobody has asked to filter by exact severity value (`ollacrm` confirmed no exact-level filters, task 1.3). (c) throws away a now-trivial TypeScript-side fix, since the custom Winston levels infrastructure already exists from the FATAL fix.

**Checked before deciding, not assumed:** the fixed E2E comparison scenario (`typescript/test/e2e/company-lookup/company-lookup.ts`) only calls `sovdev_log()` at `INFO`/`ERROR` — never `TRACE` — confirmed by `grep`. So `compare-with-master.sh python` cannot see a TRACE divergence from this change; there is no comparator exception to record in CI, only in documentation. (`dct-exec`/devcontainer-toolbox isn't available in this environment, so the comparator itself wasn't run — this is a static-code conclusion, not a live-run confirmation; flagging the method.)

**What shipped (`typescript/src/logger.ts`):**
- `sovdev_winston_levels` gained `trace: 5` (below `debug: 4`) and a `trace: 'gray'` color.
- Root logger threshold and the OTel transport's per-transport threshold both changed from `'debug'` to `'trace'` (the new least-severe level actually used).
- `map_to_winston_level()`'s `case 'trace'` now returns `'trace'` instead of `'debug'`.
- `severity_map`'s `trace` entry changed from `SeverityNumber.DEBUG` to `SeverityNumber.TRACE` (now live and correctly reached, same as `fatal`'s entry already was).
- Verified end-to-end with a real run, all 6 levels: `dev.log`'s `"level"` field shows `"trace"` literally (was `"debug"`); `error.log` (threshold `level: 'error'`) correctly still excludes it (priority 5 > error's priority 1).

**Python (`python/src/logger.py`, `python/src/log_levels.py`):** no behavior change — `"trace": logging.DEBUG` mapping stays exactly as it was. Both files' comments rewritten to state this is a decided, permanent exception (with the reasoning and a pointer to this plan), not an unfixed gap matching a stale "Severity: 1" claim that never matched what Python actually emits.

**Docs (`typescript/README.md`, `typescript/CHANGELOG.md`):** README's TRACE warning rewritten — TypeScript is fixed, Python's divergence is named explicitly as a recorded exception, not a shared limitation. `CHANGELOG.md` gained an entry naming both the `FATAL` (already shipped 2026-12-03) and `TRACE` level changes by their exact field-value effect, for anyone who queries/alerts on exact severity values across both languages.

**Not done:** no unit test (same unit-test-harness gap as every other fix this session); Phase 4's live-backend verification (a real TRACE log read back from Grafana Cloud, task 4.2) — what's recorded above is a local run only, same caveat as the FATAL fix carried.

---

## Phase 1: Decide the TRACE severity question across both languages

Do this first. It is the only part of this plan with a real decision in it, and both code changes in Phase 2 depend on the answer.

### Tasks

- [x] 1.1 **Answered 2026-12-04** — see the addendum above. `opentelemetry-sdk` 1.45.3's `std_to_otel()` hard-floors any level number below 10 to `SeverityNumber.UNSPECIFIED`, with no override hook in `LoggingHandler._translate()`. A custom level below `DEBUG` does NOT reach the exporter as `TRACE`. Verified by installing the real package and reading its source, not assumed.
- [x] 1.2 **FATAL decided and shipped 2026-12-03.** **TRACE decided and shipped 2026-12-04** — Option (b): fix in TypeScript, record Python's mapping as a permanent conformance exception. See the later 2026-12-04 addendum above for the full fix and reasoning.
- [x] 1.3 **Answered, not fully re-verified against crm-fields specifically.** `ollacrm` confirmed no exact-level-value filter on their side (`INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md`); `crm-fields` never weighed in on this specific question (their later bus answers, #2497/relayed, were about auto-instrumentation spans, a different topic). Decided to proceed anyway: this is a narrow verbosity level, and the change is purely additive going forward (old stored records stay `debug`, only new TypeScript-origin TRACE calls emit `trace` from now on) — there is no migration of existing data, only a go-forward divergence for anyone who later writes an exact-severity query spanning both languages.
- [x] 1.4 Decision and reasoning recorded — see the 2026-12-04 addendum above.

### Validation

User confirms the decision. Nothing has been implemented yet, deliberately.

---

## Phase 2: The two code fixes

### Tasks

- [x] 2.1 **Both FATAL and TRACE fixed.** `map_to_winston_level()` fixed for both; `sovdev_winston_levels` covers all 6 levels (`fatal`/`error`/`warn`/`info`/`debug`/`trace`). See the two 2026-12-04 addenda above for exact detail.
- [x] 2.2 Item 2 (204-connectivity bug) — **fixed 2026-12-04**. `testEndpoint()`'s success check (`typescript/src/logger.ts`, the `res.on('end', ...)` handler) was `res.statusCode === 200 || res.statusCode === 202`; added `|| res.statusCode === 204`. Verified both ways with a real mock HTTP server: reverted the fix and confirmed `sovdev_test_otlp_connection()` reports `logs: { reachable: false, error: "HTTP 204: No Content" }` against a server returning 204 for `/v1/logs` (reproducing the bug exactly as described), then restored the fix and confirmed it reports `{ reachable: true }` for all three signals. `npm run build` and `npm run lint` both pass.
- [ ] 2.3 No unit test added — no unit-test harness exists in this repo today; verified with a real manual run instead (recorded in the 2026-12-04 addendum). Revisit if/when a unit-test harness is added for another reason.
- [x] 2.4 (for the FATAL fix only) `npm run build && npm run lint` in `typescript/` — both pass.

### Validation

```bash
cd typescript && npm run build && npm run lint && npm test
tools/validation/uis/compare-with-master.sh python
```

Phase 1 chose (b). The comparator was not run live (`dct-exec`/devcontainer-toolbox not available in this environment) — checked statically instead that the fixed E2E scenario never calls `sovdev_log()` at `TRACE`, so no divergence is expected in practice. If this is ever re-verified live and a TRACE divergence does appear, this addendum is the recorded exception that makes it acceptable — it must still be named in the output, not silently tolerated.

---

## Phase 3: The documentation gaps

### Tasks

- [ ] 3.1 Item 3, all three, into `website/docs/using/onboarding/index.md`: bundle size, `LOG_TO_FILE` and its ephemeral-filesystem consequence, and the ERROR/FATAL → ServiceNow warning. The warning goes **before** the first "send a test log" step, since its whole value is arriving before someone opens a real incident ticket.
- [ ] 3.2 Item 5 (Option 6A): the import-order warning, in both the onboarding guide and the README quick-start, with the dynamic-`import()` pattern the E2E example already uses. State plainly that this is a workaround and that a preload entry point is the real fix, with a pointer to the follow-up plan — a documented footgun should not read as a solved problem.
- [ ] 3.3 Item 4 (Option 4A): consumer test-setup guidance. **This answers [Q3]**: a new "Testing your integration" section, not a rewrite of the existing "Testing (for Contributors)" — two audiences, two sections, and the existing one is correctly scoped for the audience it names. Document calling `sovdev_initialize()` once in test setup, and say why the throw exists, so the guidance does not read as a workaround for a bug.
- [ ] 3.4 Item 1 of the investigation: reply on [issue #26](https://github.com/helpers-no/sovdev-logger/issues/26) confirming `sovdev_generate_trace_id` was already resolved — the README section was removed, `sovdev_start_span`/`sovdev_end_span` cover the same need. Cite back the positive findings too (the esbuild bundling result, the `company-lookup.ts` example); a consumer who files feedback this good should hear which parts landed.

### Validation

```bash
cd website && npm run build
```

Docusaurus builds with no broken links. User confirms the onboarding guide reads correctly to someone who has not integrated the library before — the gap this plan closes is a first-contact gap, so a build passing is necessary but not sufficient.

---

## Phase 4: Ship and verify against a real backend

### Tasks

- [ ] 4.1 Open the PR, let CI run: `test-typescript`, `code-quality`, and `grafana-cloud-consistency`.
- [ ] 4.2 Run a real TRACE-level log end to end and read it back — `tools/validation/grafana-cloud/full-consistency-check.sh`, plus a targeted `tools/validation/uis/query-loki.sh` for the severity field. A severity change is a change to emitted data; this repo's norm is to confirm it against a live backend, not to trust a unit test.
- [ ] 4.3 Run `sovdev-selftest` against a real endpoint and confirm the connectivity check now reports reachable where it previously reported unreachable. That is the whole point of item 2, and it is the one fix a unit test cannot really prove.
- [ ] 4.4 Update `1PRIORITY.md`: strike the shipped items from the Tier 1 row, leave the investigation open for item 6's follow-up, and note what remains.

### Validation

```bash
tools/validation/grafana-cloud/full-consistency-check.sh
```

User confirms the TRACE severity is correct in the live backend and that `sovdev-selftest` passes.

---

## Acceptance Criteria

- [ ] A TRACE-level **and** a FATAL-level log each arrive in a real backend with the severity the Phase 1 decision specifies — verified by reading it back, not by inspecting the map (local run done for both; live-backend read-back, task 4.2, still open)
- [x] `sovdev_test_otlp_connection()` reports reachable for any 2xx, verified against a real endpoint that returns 204 — **done 2026-12-04**, against a local mock server, not yet against a live backend (that's task 4.3, still open)
- [ ] `compare-with-master.sh python` passes, or fails only on a divergence recorded and dated in this plan — not run live (no `dct-exec` locally); statically confirmed the E2E scenario never exercises TRACE, so no divergence is expected
- [ ] All three onboarding gaps documented, with the ServiceNow warning ahead of the first test-log step
- [ ] Import-order warning in the onboarding guide and the README quick-start, framed as a workaround
- [ ] A "Testing your integration" section exists, separate from the contributor one
- [ ] Issue #26 has a reply covering every item, including the ones that needed no change
- [ ] No regression: `npm test`, `npm run lint`, and the website build all pass
- [ ] `1PRIORITY.md` reflects what shipped and what is left

---

## Explicitly out of scope

**Item 6's Option 6B — the `sovdev-logger/register` preload entry point.** Its own plan, and closer to ready than the investigation left it: **[Q5] is answered.** `typescript/package.json` has no `type` field (so the package is CommonJS) and **no `exports` map at all**, only `main: dist/index.js`. So a `sovdev-logger/register` subpath needs an `exports` map introduced, and adding one is itself a potentially breaking change for any consumer deep-importing a path inside the package today — that risk is the reason this belongs in a separate plan with its own validation, not bolted onto a bug-fix PR.

**Item 4's Option 4C** — the test-only escape hatch. Deliberately not built until Option 4A's documentation has shipped and failed to resolve the problem. Building a new public API for a problem a paragraph might solve is the wrong order.

---

## Files to Modify

- `typescript/src/logger.ts` — `map_to_winston_level` (line ~663, the actual collapse — see 2026-12-03 addendum), possibly Winston's level config to add custom `trace`/`fatal` levels, connectivity status check (line ~1266); the `severity_map` entries at line ~203/208 are dead code today and should either become reachable or be removed, not edited in place as if they were the fix
- `python/src/logger.py` — level mapping (line ~480), only if Phase 1 chooses (a); check the `fatal` mapping too, not just `trace`
- `python/src/log_levels.py` — the severity comment (line ~18), whichever way Phase 1 decides, since it is currently wrong either way
- `typescript/src/logLevels.ts` — TRACE/FATAL comments, if the decision changes what either level means
- `typescript/test/` — one unit test per fix
- `website/docs/using/onboarding/index.md` — three gaps plus the import-order warning
- `typescript/README.md` — import-order warning, new "Testing your integration" section
- `website/docs/ai-developer/plans/backlog/1PRIORITY.md` — re-rank after shipping
