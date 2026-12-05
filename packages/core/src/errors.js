/**
 * Domain errors carry an i18n key + interpolation variables so every surface
 * (bot, panel) can render a localized, friendly message.
 */
export class AppError extends Error {
  /**
   * @param {string} key i18n key, e.g. `errors.insufficient_funds`
   * @param {Record<string, unknown>} [vars]
   * @param {{ cause?: unknown, level?: 'error'|'warning'|'info' }} [options]
   */
  constructor(key, vars = {}, options = {}) {
    super(key, options.cause ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.key = key;
    this.vars = vars;
    this.level = options.level ?? 'error';
    this.expected = true;
  }
}

export class InsufficientFundsError extends AppError {
  constructor(vars = {}) {
    super(vars.account === 'bank' ? 'errors.insufficient_bank' : 'errors.insufficient_funds', vars);
    this.name = 'InsufficientFundsError';
  }
}

export class TreasuryDepletedError extends AppError {
  constructor(vars = {}) {
    super('errors.treasury_depleted', vars, { level: 'warning' });
    this.name = 'TreasuryDepletedError';
  }
}

export class CooldownError extends AppError {
  /** @param {Date} expiresAt */
  constructor(expiresAt, vars = {}) {
    super('errors.cooldown', { ...vars, expiresAt }, { level: 'warning' });
    this.name = 'CooldownError';
    this.expiresAt = expiresAt;
  }
}

export class ValidationError extends AppError {
  constructor(key = 'errors.invalid_input', vars = {}) {
    super(key, vars, { level: 'warning' });
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(key = 'errors.not_found', vars = {}) {
    super(key, vars, { level: 'warning' });
    this.name = 'NotFoundError';
  }
}

export class PermissionError extends AppError {
  constructor(key = 'errors.no_permission', vars = {}) {
    super(key, vars);
    this.name = 'PermissionError';
  }
}

export class LockedError extends AppError {
  constructor(key = 'errors.locked', vars = {}) {
    super(key, vars, { level: 'warning' });
    this.name = 'LockedError';
  }
}

export class DuplicateOperationError extends AppError {
  constructor(operationId) {
    super('errors.duplicate_operation', { operationId }, { level: 'warning' });
    this.name = 'DuplicateOperationError';
  }
}

export const isAppError = (error) => error instanceof AppError;
