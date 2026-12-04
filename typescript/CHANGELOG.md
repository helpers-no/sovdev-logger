# Changelog

## Unreleased

### Changed

- **`@opentelemetry/auto-instrumentations-node` is now an optional peer dependency, not bundled automatically.** `npm install sovdev-logger` no longer installs it or its 41 instrumentation plugins (~43MB, ~80 `@opentelemetry` packages) unless you install it yourself: `npm install @opentelemetry/auto-instrumentations-node`.
  - **If you depend on automatic spans** (HTTP server spans, outbound `fetch()`/`undici` client spans, or any of the other instrumented libraries) **and have not explicitly installed the peer dependency, you will lose them on upgrade.** Manual `sovdev_log()`, `sovdev_start_span()`, and `sovdev_end_span()` calls are unaffected either way.
  - See the README's "Automatic Instrumentation (Optional)" section for what the peer dependency adds and how to install it.
