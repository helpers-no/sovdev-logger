---
schema: urb-plan/1
kind: investigation
ref: lighter-import-optional-auto-instrumentation
status: backlog
owner: sovdev-logger
created: 2026-12-03
work_items: [2455]
---

# Lighter import / optional auto-instrumentation

Whether `sovdev-logger` should stop pulling in every `@opentelemetry/auto-instrumentations-node` plugin unconditionally, and if so, by what packaging shape — spun out from item 7 of `INVESTIGATE-cli-short-lived-process-findings-from-urb-ollacrm-crm-fields.md` (tier 5 there) since it's a real design decision, not a bug fix, and the parent investigation's other items are all shipped or separately tracked.

> **IMPLEMENTATION RULES:** Before implementing this plan, read and follow:
> - [WORKFLOW.md](../../WORKFLOW.md) - The implementation process
> - [PLANS.md](../../PLANS.md) - Plan structure and best practices

**Goal**: Decide whether a lighter-weight import path is worth building, and if so, which shape (optional peerDependency, second entry point, or neither) — not to implement anything yet.

**Last Updated**: 2026-12-03

**Decision on timing (Terje, 2026-12-03):** explicitly deprioritized — "we will optimize when all it working." This investigation is written now (while the context from bus #2455/#2459 is fresh) so the research isn't lost, but implementation is deferred until the rest of the library's functional gaps are closed. Tier 4 in `1PRIORITY.md` (investigated, decision on *whether/when* intentionally deferred, not blocked on a prerequisite).

## Questions to answer

- **[Q1]** Does removing or making optional `@opentelemetry/auto-instrumentations-node` fit this library's current single-entry-point design (one `sovdev_initialize()` call, zero config to get manual logging working), or does it need a second package/export path?
- **[Q2]** Of the 41 instrumentation plugins it currently bundles, how many consumers plausibly need auto-instrumentation at all, versus doing all correlation manually via `sovdev_start_span`/`sovdev_end_span`?
- **[Q3]** If optional, what's the mechanism — a `peerDependency` the consumer installs themselves, a subpath export (`sovdev-logger/full`), a constructor/env-var flag, or dropping auto-instrumentation entirely in favor of documenting the manual-span pattern as the primary path?

## What is true today

Verified directly against the live package (not restated from the original report):

- `typescript/package.json`'s `dependencies` includes `@opentelemetry/auto-instrumentations-node` unconditionally — there is no way to install this package without it.
- `node_modules/@opentelemetry` alone is **43MB** across **80 packages** right now (measured via `du -sh`/`find`, 2026-12-03) — this is a live, current measurement, not the original report's 2026-07 numbers (106 packages/144MB total install), which weren't independently re-verified but are consistent in shape.
- Of those, **41 are `instrumentation-*` packages** pulled in by `auto-instrumentations-node` regardless of whether the consuming app uses any of what they instrument: `amqplib, aws-lambda, aws-sdk, bunyan, cassandra-driver, connect, cucumber, dataloader, dns, express, fs, generic-pool, graphql, grpc, hapi, host-metrics, http, ioredis, kafkajs, knex, koa, lru-memoizer, memcached, mongodb, mongoose, mysql, mysql2, nestjs-core, net, openai, oracledb, pg, pino, redis, restify, router, runtime-node, socket.io, tedious, undici, winston`.
- `configure_opentelemetry()` in `typescript/src/logger.ts` wires these in via a single call: `instrumentations: [getNodeAutoInstrumentations({...})]`, with only `http`/`winston` explicitly enabled and `fs`/`dns` explicitly disabled — the other 37 are enabled by that function's own defaults.
- `ollacrm` (bus #2459, and the original item 7 finding) has no direct `@opentelemetry/*` dependency of their own and doesn't rely on auto-instrumentation for business-level correlation — all of that comes from ~145 manual `sovdev_start_span`/`sovdev_end_span`/`sovdev_log` call sites. **However, the with/without caveat they'd left open is now settled, and it reverses the earlier "zero overlap" reading** (bus #2495, 2026-12-04, answered via static analysis of the installed package's own init code, not a live Grafana diff — method flagged by `ollacrm` itself as the one gap in an otherwise direct read of the running code): `configure_opentelemetry()` passes `getNodeAutoInstrumentations({...})` with only 4 of ~40 instrumentations given an explicit override (`winston`/`http` enabled, `fs`/`dns` disabled) — **everything else, including `instrumentation-undici`, is left at the bundle's own default, which is enabled.** `ollacrm`'s server (`@hono/node-server` → Node's native `http.createServer`) gets an automatic root server span per inbound request from `instrumentation-http`; every outbound `fetch()` call to Google's APIs gets an automatic client span from `instrumentation-undici`. Both are present in every trace today, stacked with the manual spans, not instead of them. `ollacrm` has not audited whether any Grafana dashboard/alert keys off those automatic spans specifically, and explicitly asked that dropping `auto-instrumentations-node` be an **opt-in, release-noted** change for them, not silent — so they can check before or right after upgrading.
- **`crm-fields` (relayed by `urb-agents-maintainer`, bus #2497, 2026-12-04 — read from that service's own written record, dated 2026-11-13, not a live Grafana query):** no spans would be lost — all its trace correlation is manual (`tool.<name>` spans, its own start/end calls), and its record states **the library's automatic HTTP instrumentation does not attach in that server at all**, because its ES modules load before the library initializes — the same import-order footgun already confirmed and tracked separately (`INVESTIGATE-issue26-ollacrm-feedback.md` item 6, `PLAN-issue26-ollacrm-feedback-fixes.md` task 3.2). One thing that is not a span and should not be assumed free to drop: it does receive `nodejs.eventloop.*`/`v8js.memory.*`/`v8js.gc.duration` metrics from the runtime-metrics instrumentation (likely `host-metrics` or `runtime-node` from the 41-package list), unused in its own dashboards/code as far as its record shows, but present. No with/without diff has actually been run for `crm-fields` either — this is a read of its own notes, not a live check.
- **A discrepancy that needs resolving before deciding anything, not glossed over:** `crm-fields`' record says "the record notes that `ollacrm` found the same" — i.e., that `ollacrm` also hit the import-order problem and its automatic HTTP instrumentation does not actually attach. That's consistent with `ollacrm`'s own original, independent finding in issue #26 (the import-order footgun item 6, confirmed real and still unfixed). But `ollacrm`'s #2495 answer above concluded the opposite — that automatic `http`/`undici` spans **are** present today — and that conclusion came from reading `getNodeAutoInstrumentations()`'s config defaults, not from confirming the patches actually took effect at runtime given their own import order. **Static config says "enabled"; the import-order bug can make "enabled" never attach.** Those two `ollacrm` data points (the #2495 config read vs. the original issue #26 import-order finding) have not been reconciled with each other, let alone with `crm-fields`'. Before shipping any option, this needs one live check: does `ollacrm`'s server actually emit an automatic HTTP server span today, yes or no — not what the config says should happen.
- **Implication for the options below:** `http`/`undici` are not a narrow, rarely-needed pair — they fire for any Node service that does inbound HTTP or outbound `fetch()`, which is close to "every consumer," *if the import-order bug doesn't silently prevent them from attaching in the first place.* The original "0 of 41 apply to `ollacrm`" reading only held for the DB/queue/cloud-SDK instrumentations (Postgres, Redis, gRPC, AWS SDK, etc.) either way. Whether dropping the dependency wholesale (Option B as originally framed) removes spans a consumer currently has, or removes nothing because those spans were never attaching to begin with, is now the open question — not whether `http`/`undici` matter in principle.
- Today's `PLAN-no-endpoint-means-no-exporter.md` (shipped same day) already stopped `NodeSDK` from auto-configuring its *own* independent, unused trace/metrics/logs pipelines — a related but separate problem (redundant exporters, not package weight). That fix is orthogonal to this one: it didn't touch `instrumentations`, so the 41-package footprint is unaffected by it.

## Options

### Option A: Leave as-is
**Pros:** Zero work, zero risk, "it just works" for any consumer who does happen to use an instrumented library (Postgres, Express, etc.) with no setup.
**Cons:** Every consumer pays the full install/bundle cost regardless of need — directly relevant for `urb`-style short-lived CLI tools where cold-start/install size matters, and already confirmed unnecessary for at least one real production consumer (`ollacrm`).

### Option B: `peerDependency` — make `@opentelemetry/auto-instrumentations-node` optional, consumer installs it themselves
**Pros:** Smallest core install for anyone who doesn't need it; consumers who do need auto-instrumentation opt in explicitly.
**Cons:** Two things to keep in sync (this package's expectations vs. whatever version the consumer installs); a consumer who forgets to install the peer dependency gets a runtime error or silently-missing instrumentation instead of a clear signal at `npm install` time, unless carefully handled; breaking change for any current consumer relying on it being bundled automatically.

### Option C: A second, lighter entry point (e.g. `sovdev-logger/manual` or similar)
**Pros:** No breaking change to the existing default import — the heavy path stays the default, a new explicit lighter path exists alongside it.
**Cons:** Two entry points to maintain and document; doesn't reduce weight for anyone who doesn't know to switch; adds surface area to a library whose README already documents a single, consistent snake_case API.

### Option D: Drop the 37 defaults, keep only `http`/`winston` enabled, document the rest as available-but-opt-in via config
**Pros:** No packaging change at all — `@opentelemetry/auto-instrumentations-node` stays a single dependency (it already supports per-instrumentation enable/disable, as `configure_opentelemetry()` already does for `fs`/`dns`), just flips the defaults for the other 37 from enabled to disabled. Keeps the single-entry-point design `ollacrm`'s own usage pattern (manual spans, no auto-instrumentation reliance) already assumes is fine.
**Cons:** Doesn't reduce install size or bundled module count at all — the packages are still downloaded and bundled, only their *runtime behavior* changes. Doesn't actually answer what item 7 asked (a lighter *import*), only a lighter *footprint at runtime*. Also a real behavior change for any consumer currently and unknowingly benefiting from one of the 37 (can't rule this out — same caveat `ollacrm` raised about not having diffed with/without).

## Recommendation

Not yet decided — this needs the maintainer's input on [Q1]/[Q3] before picking an option, and per the 2026-12-03 timing decision above, that input is explicitly deferred until the library's other functional gaps are closed. Recorded here so the research isn't lost in the meantime.

## Next Steps

- [ ] Revisit once the maintainer says the library is "all working" (per the 2026-12-03 deferral) — promote from Tier 4 to Tier 1/2 in `1PRIORITY.md` at that point, or reject and record why.
- [ ] Before implementing whichever option is chosen, settle the `ollacrm` with/without-auto-instrumentation diff caveat above — it affects whether Option D (or dropping auto-instrumentation from Option A/B) silently removes spans a consumer is currently (even if unknowingly) depending on.
