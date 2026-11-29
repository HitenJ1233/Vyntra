export class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function formatEnvelope(code, message, details = []) {
  return {
    message,
    error: {
      code,
      message,
      details
    },
    timestamp: new Date().toISOString()
  };
}

function conflictMessage(err) {
  const keys = Object.keys(err.keyPattern || err.keyValue || {});
  if (keys.includes('email')) return 'An account with this email already exists.';
  if (keys.includes('handle')) return 'This channel handle is already taken.';
  if (keys.includes('subscriber') && keys.includes('channel')) return 'Already subscribed to this channel.';
  return 'Resource already exists.';
}

export function notFound(req, res) {
  const message = `Route not found: ${req.method} ${req.originalUrl}`;
  res.status(404).json(formatEnvelope('NOT_FOUND', message));
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    return res.status(err.status).json(formatEnvelope(err.code, err.message, err.details));
  }
  if (err.name === 'MulterError') {
    return res.status(400).json(formatEnvelope('UPLOAD_ERROR', err.message));
  }
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map(item => ({
      field: item.path,
      message: item.message
    }));
    return res.status(400).json(formatEnvelope('VALIDATION_ERROR', err.message, details));
  }
  if (err.name === 'CastError') {
    return res.status(400).json(formatEnvelope('BAD_REQUEST', `Invalid identifier for ${err.path || 'parameter'}.`));
  }
  if (err.code === 11000) {
    return res.status(409).json(formatEnvelope('CONFLICT', conflictMessage(err)));
  }

  const status = err.status || 500;
  if (process.env.NODE_ENV !== 'test' || status >= 500) {
    console.error(err);
  }
  const code = status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR';
  return res.status(status).json(formatEnvelope(code, err.message || 'Unexpected server error.'));
}
