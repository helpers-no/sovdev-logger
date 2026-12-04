"""
Sovdev Logger - Log Levels

Defines log levels matching OpenTelemetry severity numbers.
"""

from enum import Enum
from typing import Union


class SOVDEV_LOGLEVELS(str, Enum):
    """
    Log levels matching OpenTelemetry severity numbers.

    Subclasses str to allow use as string literals.
    """

    TRACE = "trace"  # OTel's own enum has Severity 1 for TRACE, but this
    # implementation emits Severity 5 (DEBUG) for it -- permanently, by
    # design, not as an unfixed bug. Python's standard OTel logging bridge
    # (opentelemetry.sdk._logs._internal.std_to_otel()) hard-floors any
    # level number below 10 (DEBUG) to SeverityNumber.UNSPECIFIED, with no
    # override hook; representing a real TRACE would mean bypassing the
    # standard LoggingHandler entirely. TypeScript's implementation emits a
    # real, distinct TRACE (fixed 2026-12-04) -- this is a recorded
    # cross-language conformance exception, not a parity gap to close later.
    # See PLAN-issue26-ollacrm-feedback-fixes.md for the decision record.
    DEBUG = "debug"  # Severity: 5  (OpenTelemetry)
    INFO = "info"  # Severity: 9  (OpenTelemetry)
    WARN = "warn"  # Severity: 13 (OpenTelemetry)
    ERROR = "error"  # Severity: 17 (OpenTelemetry)
    FATAL = "fatal"  # Severity: 21 (OpenTelemetry)


# Type alias for log levels (accepts both enum and string)
SovdevLogLevel = Union[SOVDEV_LOGLEVELS, str]
