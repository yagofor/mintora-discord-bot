import { getEnv } from '@mintora/config';
import pino from 'pino';

const loggers = new Map();

/**
 * Structured logger. Pretty output in development, JSON in production.
 * @param {string} name
 */
export function createLogger(name = 'mintora') {
  if (loggers.has(name)) return loggers.get(name);
  const env = getEnv();
  const pretty = env.NODE_ENV === 'development' && process.stdout.isTTY;
  const instance = pino({
    name,
    level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    transport: pretty
      ? {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
        }
      : undefined,
  });
  loggers.set(name, instance);
  return instance;
}

export const logger = new Proxy(
  {},
  {
    get(_target, key) {
      const base = createLogger('mintora');
      const value = base[key];
      return typeof value === 'function' ? value.bind(base) : value;
    },
  },
);
