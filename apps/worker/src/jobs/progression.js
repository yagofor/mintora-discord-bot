import { refreshLeaderboards } from '@mintora/core/leaderboards/index.js';
import { purgeReminders, sendDueReminders } from '@mintora/core/progression/reminders.js';
import { rolloverSeason } from '@mintora/core/progression/season.js';
import { seasonEndCard } from '@mintora/discord-ui';
import { job } from '../scheduler.js';
import { announceToGuilds } from './announce.js';

/** Global leaderboards are cached every 5 minutes. */
job('leaderboards', '*/5 * * * *', async () => ({ boards: await refreshLeaderboards() }));

/** Closes finished seasons (prizes) and opens the next one. */
job('season-rollover', '*/10 * * * *', async () => {
  const result = await rolloverSeason();
  if (!result) return { rolled: false };
  // servers that picked an announcement channel get the season results
  const announced = result.closed
    ? await announceToGuilds((i18n) =>
        seasonEndCard(i18n, {
          season: result.closed.number,
          next: result.opened?.number ?? null,
          winners: result.winners ?? [],
        }),
      )
    : null;
  return {
    announced: announced?.sent ?? 0,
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
