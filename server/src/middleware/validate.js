import { AppError } from './errors.js';

/**
 * Validates request body, params, and query against Zod schemas.
 */
export function validate(schemas = {}) {
  return (req, res, next) => {
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            location: part,
            field: issue.path.join('.') || part,
            message: issue.message
          });
        }
      } else {
        req[part] = result.data;
      }
    }

    if (details.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', details[0].message, details));
    }
    return next();
  };
}
