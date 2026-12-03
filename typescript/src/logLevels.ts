/**
 * Sovdev Logger - Log Levels
 *
 * Standard log levels following "Loggeloven av 2025" requirements
 * ERROR and FATAL levels trigger ServiceNow incidents
 */

export const SOVDEV_LOGLEVELS = {
  TRACE: 'trace', // Detailed trace information (very verbose). KNOWN LIMITATION:
  // written out as DEBUG everywhere (file, console, OTLP) -- Winston has no
  // built-in trace level and this hasn't been fixed yet. See
  // typescript/README.md's "Choosing a Log Level" section and
  // PLAN-issue26-ollacrm-feedback-fixes.md for why (a cross-language
  // conformance question, not a one-line fix).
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
