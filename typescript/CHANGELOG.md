# Changelog

## Unreleased

### Changed

- **`@opentelemetry/auto-instrumentations-node` is now an optional peer dependency, not bundled automatically.** `npm install sovdev-logger` no longer installs it or its 41 instrumentation plugins (~43MB, ~80 `@opentelemetry` packages) unless you install it yourself: `npm install @opentelemetry/auto-instrumentations-node`.
  - **If you depend on automatic spans** (HTTP server spans, outbound `fetch()`/`undici` client spans, or any of the other instrumented libraries) **and have not explicitly installed the peer dependency, you will lose them on upgrade.** Manual `sovdev_log()`, `sovdev_start_span()`, and `sovdev_end_span()` calls are unaffected either way.
  - See the README's "Automatic Instrumentation (Optional)" section for what the peer dependency adds and how to install it.

- **`FATAL` and `TRACE` are now real, distinct levels** on disk and in OTLP (`severityNumber`), not collapsed into `ERROR`/`DEBUG`.
  - **`FATAL`** (fixed 2026-12-03): the `"level"` field and `severityNumber` now show `fatal`/`FATAL` instead of `error`/`ERROR`. If you query or alert on exact level/severity values, a call previously indistinguishable from `ERROR` is now its own value.
  - **`TRACE`** (fixed 2026-12-04, **TypeScript only**): the `"level"` field and `severityNumber` now show `trace`/`TRACE` instead of `debug`/`DEBUG`. The Python implementation still emits `TRACE` as `DEBUG` — a permanent, recorded cross-language exception (Python's OTel logging bridge can't represent a level below `DEBUG` without bypassing it entirely). If you query across both languages by exact severity value, `TRACE` calls diverge between them; `FATAL` does not.
