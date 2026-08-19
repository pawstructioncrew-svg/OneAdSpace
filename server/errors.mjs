export class AppError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, details?: Record<string, unknown> }} [options]
   */
  constructor(message, { code = 'APP_ERROR', status = 500, details = undefined } = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** @param {unknown} error */
export function isAppError(error) {
  return error instanceof AppError;
}
