---
schema: urb-plan/1
kind: plan
ref: ship-safe-sovdev-logger-fixes-from-the-cli-short-lived-proce
status: backlog
owner: sovdev-logger
created: 2026-12-03
work_items: [2455]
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

## Phase 1: Additive code (opt-in, default behavior unchanged)

### Tasks

- [ ] 1.1 Quiet switch — new env var (e.g. `SOVDEV_LOG_QUIET` or an `sovdev_initialize()` option) that redirects the library's own `console.log`/`warn` diagnostic lines (session banner, settings box, flush/shutdown steps — not the structured records) to stderr or nowhere. Unset = today's behavior.
- [ ] 1.2 `sovdev_flush(timeoutMs?)` / `sovdev_shutdown(timeoutMs?)` — optional parameter, falls back to the current `exportTimeoutMillis: 30000` / exporter default when omitted. Honor `OTEL_EXPORTER_OTLP_TIMEOUT` if set and no explicit parameter given.
- [ ] 1.3 Metrics and logs exporters fall back to `OTEL_EXPORTER_OTLP_ENDPOINT` the same way the trace exporter already does, with the per-signal var still taking priority.
- [ ] 1.4 `SOVDEV_LOG_LEVEL` minimum-level env var — filter before `create_log_entry()` builds anything, so a dropped call costs nothing. Unset = accept everything (today's behavior).
- [ ] 1.5 Add a schema/version field to `structured_log_entry` (additive — existing readers ignore an unknown field).

### Validation

```bash
npm run build && npm run lint
```
Manual check: run the sample-script pattern from #2451/#2453 with each new switch set and unset, confirm default-unset behavior is byte-for-byte what 1.0.2 does today.

## Phase 2: Documentation (9 items, no code change)

### Tasks

- [ ] 2.1 Fix API reference: replace `sovdevInitialize`/`sovdevLog`/`sovdevFlush`/`sovdevShutdown` headings with the real exported names (`sovdev_initialize` etc.)
- [ ] 2.2 Add a "short-lived programs / CLI tools" section: the real costs (flush ~16-18ms reachable, up to ~30s unreachable without 1.2's timeout), and that stdout carries the library's own diagnostic lines until 1.1 ships.
- [ ] 2.3 Document what happens when the collector can't be reached (doesn't block/fail per-call; flush/shutdown can take up to the configured timeout).
- [ ] 2.4 One table of every config variable: name, default, effect, which are required for anything to be sent.
- [ ] 2.5 Document that file output (`./logs/dev.log`, `./logs/error.log`) is on by default and is for local testing; a deployed service sets `LOG_TO_FILE=false`. (Complements, doesn't duplicate, `PLAN-issue26-ollacrm-feedback-fixes.md` Phase 3.1, which puts the same fact in the onboarding guide for first-contact readers — this is the README/reference-side copy.)
- [ ] 2.6 State up front (not just in a type comment) that `error`/`fatal` are meant to open an incident, and why — so a new call site picks `warn` vs `error` correctly from the start. (Same cross-reference as 2.5 — `PLAN-issue26-ollacrm-feedback-fixes.md` Phase 3.1 covers the onboarding-guide placement; this is the README placement.)
- [ ] 2.7 One sentence: there is no runtime level filter today (cross-reference 1.4 once it ships, then remove this line).
- [ ] 2.8 State supported runtimes: Node ≥22 per `engines`; plain logging calls (not automatic instrumentation) confirmed working under Bun / `bun build --compile` on macOS arm64, unverified elsewhere.
- [ ] 2.9 Add a warning on `sovdev_log()`'s reference entry: `input_json`/`response_json` are serialized as passed (not redacted) and an exception's stack trace can contain local file paths — don't pass secrets or raw request bodies through them.

### Validation

User (Terje) reviews the diff; docs build (`npm run build` in `website/`) stays green.

## Acceptance Criteria

- [ ] All 5 Phase 1 items ship with their default-unset behavior unchanged from 1.0.2 (verified, not assumed)
- [ ] All 9 Phase 2 doc items land
- [ ] Nothing in this plan touches the items left in the investigation (trace/fatal-on-disk — now tracked in `PLAN-issue26-ollacrm-feedback-fixes.md`, not here; no-endpoint-means-no-exporter; lighter import; the still-open "missing function" question) — those stay gated on `ollacrm`/`crm-fields` coordination, or on that other plan
- [ ] `npm run build`, `npm run lint`, `npm test` all pass

## Files to Modify

- `typescript/src/logger.ts` (1.1-1.5)
- `typescript/README.md` (2.1-2.2, 2.5-2.9)
- A new or existing docs page for 2.3-2.4 if the README is already long enough to warrant splitting it out — AI's judgement call at implementation time, flag if splitting
