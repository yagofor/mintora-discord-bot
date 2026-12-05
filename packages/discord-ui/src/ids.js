/**
 * Custom id scheme: `prefix:action:owner:arg1:arg2…` (≤ 100 chars).
 * `owner` is the only user allowed to press the component ("0" = anyone).
 */
export const ANYONE = '0';

export function cid(prefix, action, owner = ANYONE, ...args) {
  const id = [prefix, action, owner ?? ANYONE, ...args.map((arg) => String(arg ?? ''))].join(':');
  if (id.length > 100) throw new Error(`customId too long (${id.length}): ${id}`);
  return id;
}

export function parseCid(customId) {
  const [prefix, action = '', owner = ANYONE, ...args] = String(customId).split(':');
  return { prefix, action, owner, args };
}

/** Builds ids for a single command/module. */
export const ids =
  (prefix) =>
  (action, owner, ...args) =>
    cid(prefix, action, owner, ...args);
