/**
 * Structured JSON logger for API and transcoding worker processes.
 */
function formatLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: process.env.SERVICE_NAME || 'vyntra',
    message,
    ...meta
  };
  return JSON.stringify(entry);
}

export const logger = {
  info(message, meta) {
    if (process.env.NODE_ENV === 'test') return;
    console.log(formatLog('info', message, meta));
  },
  warn(message, meta) {
    if (process.env.NODE_ENV === 'test') return;
    console.warn(formatLog('warn', message, meta));
  },
  error(message, meta) {
    if (process.env.NODE_ENV === 'test' && !meta?.forceLog) return;
    console.error(formatLog('error', message, meta));
  },
  debug(message, meta) {
    if (process.env.NODE_ENV !== 'development') return;
    console.debug(formatLog('debug', message, meta));
  }
};
