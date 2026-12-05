import { sql } from 'drizzle-orm';
import { bigint, bigserial, timestamp } from 'drizzle-orm/pg-core';

/** timestamptz column mapped to JS Date. */
export const ts = (name) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Whole-coin amount (BIGINT ↔ JS BigInt). */
export const money = (name) => bigint(name, { mode: 'bigint' });

/** Large integer counters that stay well under 2^53 (BIGINT ↔ JS number). */
export const big = (name) => bigint(name, { mode: 'number' });

export const id = () => bigserial('id', { mode: 'number' }).primaryKey();

export const createdAt = () => ts('created_at').notNull().defaultNow();
export const updatedAt = () => ts('updated_at').notNull().defaultNow();

export const zero = sql`0`;
