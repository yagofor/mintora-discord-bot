import { refreshLeaderboards } from '@mintora/core/leaderboards/index.js';
import { purgeReminders, sendDueReminders } from '@mintora/core/progression/reminders.js';
import { rolloverSeason } from '@mintora/core/progression/season.js';
import { job } from '../scheduler.js';

/** Global leaderboards are cached every 5 minutes. */
job('leaderboards', '*/5 * * * *', async () => ({ boards: await refreshLeaderboards() }));

/** Closes finished seasons (prizes) and opens the next one. */
job('season-rollover', '*/10 * * * *', async () => {
  const result = await rolloverSeason();
  if (!result) return { rolled: false };
  return {
    rolled: Boolean(result.closed),
    opened: result.opened?.number ?? null,
    winners: result.winners?.length ?? 0,
  };
});

/** Opt-in DM reminders. */
job('reminders', '* * * * *', async () => sendDueReminders());

job('reminders-purge', '40 4 * * *', async () => {
  await purgeReminders();
  return {};
});
