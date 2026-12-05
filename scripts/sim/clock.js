/**
 * Virtual clock for the economy simulator. Must be imported before anything
 * else: argument-less `new Date()` and `Date.now()` return real time plus an
 * offset, so cooldowns, streaks and schedules all see simulated time. The SQL
 * side (`sim.now()`) reads the same offset from the `sim.clock` table.
 */
const RealDate = Date;
let offset = 0;

class SimDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }

  static now() {
    return RealDate.now() + offset;
  }
}

globalThis.Date = SimDate;

export const clock = {
  now: () => RealDate.now() + offset,
  get offset() {
    return offset;
  },
  /** Jumps the virtual clock to `ms` (epoch milliseconds); returns the new offset. */
  setTime(ms) {
    offset = Math.max(offset, ms - RealDate.now());
    return offset;
  },
};
