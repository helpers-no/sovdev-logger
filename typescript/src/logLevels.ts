/**
 * Sovdev Logger - Log Levels
 *
 * Standard log levels following "Loggeloven av 2025" requirements
 * ERROR and FATAL levels trigger ServiceNow incidents
 */

export const SOVDEV_LOGLEVELS = {
  TRACE: 'trace', // Detailed trace information (very verbose). Fixed in
  // TypeScript 2026-12-04: a real, distinct level everywhere (file, console,
  // OTLP severityNumber TRACE). The Python implementation maps this to DEBUG
  // permanently, by design, not as an unfixed bug -- its OTel logging bridge
  // can't represent a level below DEBUG without bypassing the standard
  // LoggingHandler entirely. See typescript/README.md's "Choosing a Log
  // Level" section and PLAN-issue26-ollacrm-feedback-fixes.md for the
  // decision record.
  DEBUG: 'debug', // Debug information for development
  INFO: 'info', // Informational messages
  WARN: 'warn', // Warning messages (potential issues)
  ERROR: 'error', // Error messages (triggers ServiceNow incident)
  FATAL: 'fatal', // Fatal errors (triggers ServiceNow incident)
} as const;

export type sovdev_log_level = (typeof SOVDEV_LOGLEVELS)[keyof typeof SOVDEV_LOGLEVELS];

/**
 * Severity ordering for the minimum-level filter (SOVDEV_LOG_LEVEL env var).
 * Not the same as any transport's own numbering (Winston's or OTel's
 * SeverityNumber) -- this one only has to be internally consistent to
 * compare "is this call at or above the configured minimum."
 */
export const SOVDEV_LOGLEVEL_RANK: Record<sovdev_log_level, number> = {
  [SOVDEV_LOGLEVELS.TRACE]: 0,
  [SOVDEV_LOGLEVELS.DEBUG]: 1,
  [SOVDEV_LOGLEVELS.INFO]: 2,
  [SOVDEV_LOGLEVELS.WARN]: 3,
  [SOVDEV_LOGLEVELS.ERROR]: 4,
  [SOVDEV_LOGLEVELS.FATAL]: 5,
};
