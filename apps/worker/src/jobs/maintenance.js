import { bans, cooldowns, effects, logs, monetary, setting } from '@mintora/core';
import { expireSessions } from '@mintora/core/sessions/expiry.js';
import { job } from '../scheduler.js';

job('expire-bans', '* * * * *', async () => ({ expired: await bans.expireBans() }));

/** Refunds escrowed bets of abandoned interactive sessions (after restarts, timeouts…). */
job('expire-sessions', '* * * * *', async () => ({ expired: await expireSessions() }));

job('effects-refresh', '*/1 * * * *', async () => {
  await effects.refreshEffects();
});

job('purge-logs', '40 4 * * *', async () => {
  const cfg = setting('logs');
  await logs.purgeLogs({ commandDays: cfg.commandRetentionDays, errorDays: cfg.errorRetentionDays });
  await cooldowns.purgeExpiredCooldowns();
  await monetary.purgeActivity();
});
