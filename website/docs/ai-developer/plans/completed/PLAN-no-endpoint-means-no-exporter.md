---
schema: urb-plan/1
kind: plan
ref: no-endpoint-means-no-exporter
status: completed
owner: sovdev-logger
created: 2026-12-03
work_items: [2455]
investigation: cli-short-lived-process-findings-from-urb-ollacrm-crm-fields
started: 2026-12-03
completed: 2026-12-03
---

# No-endpoint-means-no-exporter

Stop the trace/metrics/logs exporters from silently dialing a default `localhost:4318` when no OTLP endpoint is configured at all, while keeping trace_id/span_id generation (and everything that reads it from local file/console logs) working exactly as today.

> **IMPLEMENTATION RULES:** Before implementing this plan, read and follow:
> - [WORKFLOW.md](../../WORKFLOW.md) - The implementation process
> - [PLANS.md](../../PLANS.md) - Plan structure and best practices

**Goal**: A short-lived process with zero `OTEL_EXPORTER_OTLP_*` env vars set never dials out and never waits on shutdown.

**Last Updated**: 2026-12-03

**Investigation**: [INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md](../backlog/INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md), tier 3 (items 3 and 4), authorized directly in conversation (not a peer-relayed instruction) rather than left for further sign-off — the investigation's own caveats (migration risk for `crm-fields`'s stored queries, a shared dashboard `ollacrm` doesn't own) belong to tier 4 (the `trace`/`fatal` level-value work), not to this plan.

## What is wrong or wanted

**Item 3 (real remaining work).** Confirmed today by reading `configure_opentelemetry()`/`configure_metrics()` in `typescript/src/logger.ts`:

- Traces: `trace_exporter`/`BatchSpanProcessor` are created and attached unconditionally, defaulting the URL to `http://localhost:4318/v1/traces` when neither `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` nor the generic `OTEL_EXPORTER_OTLP_ENDPOINT` is set (lines ~1026-1051).
- Metrics: same pattern, unconditional, defaulting to `http://localhost:4318/v1/metrics` (lines ~933-956).
- Logs: *partially* guarded already — `if (log_endpoint || environment === 'development')` (line 1065) — but that condition still creates the exporter whenever `NODE_ENV !== 'production'`, i.e. the common case, even with zero endpoint vars set.

Net effect (confirmed live by `ollacrm`, bus #2459): a process that sets no OTLP env vars at all still tries to export to `localhost:4318` on flush/shutdown, and with nothing listening there, `sovdev_shutdown()`/`sovdev_flush()` can take up to the ~30s `exportTimeoutMillis` default to give up. For a CLI invoked thousands of times a day this is a real, currently-hit cost, not hypothetical.

**Item 4 (already shipped — verify and close out, not re-implement).** The investigation recorded this as still open, but Phase 1 of `PLAN-ship-safe-sovdev-logger-fixes-from-the-cli-short-lived-proce.md` already added the generic `OTEL_EXPORTER_OTLP_ENDPOINT` fallback for all three signals — confirmed today by reading the code directly (lines 934-935, 1027-1028, 1062-1063 of `logger.ts` all read `<SIGNAL>_ENDPOINT || OTEL_EXPORTER_OTLP_ENDPOINT || <default>`). Phase 1 of this plan is to confirm that and update the investigation doc's bookkeeping, not to write new code for it.

**What must NOT change:** `trace_id`/`span_id` generation and propagation into file/console log entries, which does not depend on an exporter being attached — only on a `TracerProvider` being registered (`trace.setGlobalTracerProvider`). A `BasicTracerProvider` with zero span processors still generates valid IDs and tracks the active span for the span's lifetime; only export on span-end is what must be skipped. Confirmed by reading `write_log()`'s span-context lookup (around line 695) and `sovdev_start_span()` (around line 1805) — neither depends on a processor/exporter existing.

Also confirmed safe to leave untouched: `globalMetrics`, `globalLoggerProvider`, and `globalTracerProvider` are already null-guarded at every call site (`flush_sovdev_logs()`, `shutdown_sovdev_logger()`, the span-close metrics recording around lines 721/750/768) — so skipping provider creation when unconfigured needs no new guard code, the guards already exist.

## Phase 1: Verify item 4, scope item 3 precisely — DONE

### Tasks

- [x] 1.1 Confirm the generic `OTEL_EXPORTER_OTLP_ENDPOINT` fallback is live for all three signals (traces/metrics/logs) by reading `logger.ts` directly — confirmed (lines 934-935, 1027-1028, 1062-1063).
- [x] 1.2 Confirm `trace_id`/`span_id` generation does not depend on a span processor/exporter being attached — confirmed (ID generation and active-span tracking happen in `BasicTracerProvider`/`tracer.startSpan()` independent of `spanProcessors`).
- [x] 1.3 Confirm every global provider reference used in flush/shutdown is already null-guarded — confirmed, no new guard code needed.
- [x] 1.4 Note the unrelated, lower-risk inconsistency found while reading this code: `createTransports()`'s `hasOtlpEndpoint` (line 428, drives `LOG_TO_CONSOLE`'s smart default) only checks `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`, not the generic fallback — someone who sets only the generic var gets console logging auto-enabled even though OTLP logs export is in fact configured. Fold the fix into Phase 2's shared helper rather than leaving it inconsistent, since both checks answer the same question ("is this signal's endpoint configured").

### Validation

Re-read against the live file before Phase 2 starts, in case another plan touched these lines since PLAN-ship-safe-sovdev-logger-fixes-from-the-cli-short-lived-proce.md shipped.

---

## Phase 2: Guard each signal's exporter behind its own endpoint check — DONE

### Tasks

- [x] 2.1 Added the shared helper `has_signal_endpoint(signal_endpoint)` next to the endpoint-resolution code (`typescript/src/logger.ts`, above `configure_metrics()`).
- [x] 2.2 Traces: `tracer_provider` creation and `trace.setGlobalTracerProvider()` stayed unconditional; `trace_exporter`/`BatchSpanProcessor` are now only built when `has_signal_endpoint(OTEL_EXPORTER_OTLP_TRACES_ENDPOINT)` is true, `spanProcessors: []` otherwise.
- [x] 2.3 Metrics: `configure_metrics()` now returns `null` immediately, before building anything, when `has_signal_endpoint(OTEL_EXPORTER_OTLP_METRICS_ENDPOINT)` is false — every caller's existing null-check already handled this.
- [x] 2.4 Logs: `if (log_endpoint || environment === 'development')` replaced with `if (has_signal_endpoint(process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT))` — the dev-mode forced branch (and the now-unused `environment` local) is gone.
- [x] 2.5 `createTransports()`'s `hasOtlpEndpoint` (line 428) and the init banner's `has_otlp_endpoint` (line ~1661) both switched to `has_signal_endpoint()`, so `LOG_TO_CONSOLE`'s smart default, the init banner, and the actual logs-export decision all agree.
- [x] 2.6 `diag_log` lines updated to say "export disabled" / "no endpoint configured" instead of implying a signal was configured when it was skipped; the init banner's OTLP line changed from `'⚠️  Not configured (using localhost:4318)'` to `'⚠️  Not configured (export disabled)'`, since that's no longer true once 2.7 below landed.
- [x] 2.7 **Root-cause finding made during Phase 2 validation, not foreseen when this plan was drafted:** disabling this file's own `trace_exporter`/`metric_exporter`/`log_exporter` (2.2-2.4) did NOT fix the hang — a first validation run still measured `sovdev_shutdown(5000)` timing out at 5001ms with zero endpoint vars set. Root cause: `new NodeSDK({ resource, instrumentations: [...] })` was never given explicit `spanProcessors`/`metricReaders`/`logRecordProcessors`, so `@opentelemetry/sdk-node` auto-configures its OWN independent trace/metrics/logs pipelines straight from `OTEL_TRACES_EXPORTER`/`OTEL_METRICS_EXPORTER`/`OTEL_LOGS_EXPORTER` (each defaulting to `"otlp"` against the standard OTLP env vars when unset) — entirely separate from, and redundant with, the providers this file builds and globally registers itself. `otelSDK.shutdown()` awaits those hidden pipelines. Confirmed by reading `node_modules/@opentelemetry/sdk-node/build/src/sdk.js` directly (its `start()`/`shutdown()` methods). Fix: pass `spanProcessors: [], metricReaders: [], logRecordProcessors: []` explicitly to `new NodeSDK(...)` — unconditionally, not gated on endpoint config, since this file's own manually-managed providers are the only ones that were ever meant to do real exporting; NodeSDK's own pipelines were pure redundant overhead even when an endpoint *was* configured.

### Validation

```bash
cd typescript
npm run build
npm run lint
```
Both passed.

Manual run, zero `OTEL_EXPORTER_OTLP_*` vars set:
```
└── OTLP: ⚠️  Not configured (export disabled)
FINAL_SHUTDOWN_MS 5
{"...","trace_id":"e472e2b1cf51451fbf6e86fa91d2cacf"}
```
`sovdev_shutdown(5000)` returned in **5ms** (was timing out at 5001ms before the 2.7 fix), and the written file log entry still carries a populated, non-zero `trace_id`.

Manual run, `OTEL_EXPORTER_OTLP_ENDPOINT` set but nothing listening there — confirms the *configured* path is untouched:
```
SHUTDOWN_MS (configured, nothing listening) 3002
```
Still respects the caller's timeout exactly as before this plan (a configured-but-down collector costs up to the timeout, not zero) — only the genuinely-unconfigured case got fast.

User (real conversation user, same session) reviewed this output directly as it was produced.

---

## Phase 3: Conformance and docs — DONE

### Tasks

- [x] 3.1 Checked `tools/validation/validators/compare-log-files.py` and `tools/validation/schemas/log-entry-schema.json` directly (`grep -n "4318\|localhost\|exporter configured\|endpoint"`, no matches) — neither assumes an exporter is always configured; both operate purely on file-log entries. No change needed.
- [x] 3.2 Rewrote the three endpoint rows (`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`/`_METRICS_ENDPOINT`/`_TRACES_ENDPOINT`) in `typescript/README.md`'s Configuration Reference table: default is now "none — export is off", not `http://localhost:4318/v1/<signal>`; Effect column states plainly that with neither the signal-specific var nor the generic fallback set, nothing is ever dialed for that signal.
- [x] 3.3 Rewrote point 1 of "Short-Lived Programs / CLI Tools" into three explicit cases (no endpoint set at all → a few ms; configured and reachable → ~16-18ms; configured but unreachable → up to the exporter timeout) instead of only describing the reachable/unreachable split.

### Validation

`grep -n "4318" typescript/README.md` after the edit — every remaining mention is either the Configuration Reference row explaining the now-off-by-default behavior, or an example of a real configured collector URL in the Scenario walkthroughs; none implies a signal is always dialed by default.

---

## Acceptance Criteria

- [x] With zero `OTEL_EXPORTER_OTLP_*` env vars set, no network call is attempted for any of traces/metrics/logs, and `sovdev_shutdown()`/`sovdev_flush()` return in milliseconds, not ~30s. Measured: 5ms (see Phase 2 validation).
- [x] `trace_id`/`span_id` still appear, non-zero, in file/console log entries with zero `OTEL_EXPORTER_OTLP_*` env vars set — correlation is unaffected. Confirmed in the same Phase 2 run.
- [x] Setting only `OTEL_EXPORTER_OTLP_ENDPOINT` (the generic var) still exports all three signals there — item 4's existing behavior is unchanged. Confirmed: the configured-but-unreachable run in Phase 2 logged "Flushing OpenTelemetry traces/metrics/logs" for all three and correctly waited the full configured timeout (3002ms for a 3000ms bound), exactly the pre-existing behavior for a configured-but-down collector.
- [x] `LOG_TO_CONSOLE`'s smart default and the logs-export decision use the same "is this signal configured" check. Both `createTransports()` and the init banner now call `has_signal_endpoint()`.
- [x] README's Configuration Reference and Short-Lived Programs sections match the corrected behavior.
- [x] `npm run build` passes; the manual shutdown-timing check in Phase 2 is run and its output recorded in this plan before closing. `npm run lint` also run and passed (not originally required, added since Phase 2 touched several functions).

## Files to Modify

- `typescript/src/logger.ts`
- `typescript/README.md`
- `website/docs/ai-developer/plans/backlog/INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md` (mark items 3 and 4 resolved, link this plan)
- `website/docs/ai-developer/plans/backlog/1PRIORITY.md` (re-rank if this changes the investigation's remaining scope)

## How it ended

completed
