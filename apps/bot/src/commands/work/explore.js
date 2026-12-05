import { SCENARIO_MAP } from '@mintora/core/content/explore.js';
import { chooseExplore, EXPLORE_ENERGY, startExplore } from '@mintora/core/explore/index.js';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, progressLines } from '../../lib/ui.js';

export function scenarioView(ctx, scenario, session) {
  const { t } = ctx;
  return view(
    card({
      accent: 'work',
      icon: scenario.emoji,
      title: t(`work:explore.${scenario.key}.title`),
      subtitle: `⚡ −${EXPLORE_ENERGY}`,
      body: [t(`work:explore.${scenario.key}.desc`)],
      rows: [
        Object.keys(scenario.choices).map((choice) =>
          button({
            id: ctx.id('pick', session.id, choice),
            label: t(`work:explore.${scenario.key}.choices.${choice}`),
            style: 'primary',
          }),
        ),
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export function outcomeView(ctx, result) {
  const { t, f } = ctx;
  const scenario = SCENARIO_MAP.get(result.scenario);
  const lines = [t(`work:explore.${scenario.key}.outcomes.${result.outcome}`)];
  if (result.coins > 0n) lines.push(`💰 +${f.money(result.coins)}`);
  if (result.loss > 0n) lines.push(`💸 −${f.money(result.loss)}`);
  if (result.item) lines.push(`🎁 ${itemLabel(getItem(result.item.key), t, result.item.qty)}`);
  if (result.energy) lines.push(`⚡ ${result.energy > 0 ? '+' : ''}${result.energy}`);
  return view(
    card({
      accent: result.loss > 0n || result.energy < 0 ? 'warning' : 'success',
      icon: scenario.emoji,
      title: t(`work:explore.${scenario.key}.title`),
      body: [lines.join('\n'), progressLines(ctx, result.xp).join('\n') || null],
      rows: [
        [button({ id: ctx.id('again'), label: t('work:explore.again'), emoji: '🧭', style: 'primary' })],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

async function begin(ctx, update) {
  const { scenario, session } = await startExplore({ userId: ctx.userId, guildId: ctx.guildId });
  const payload = scenarioView(ctx, scenario, session);
  return update ? ctx.update(payload) : ctx.reply(payload);
}

export default defineCommand({
  name: 'explore',
  module: 'explore',
  guards: { level: 2, notJailed: true },
  async run(ctx) {
    return begin(ctx, false);
  },
  components: {
    async pick(ctx) {
      const [sessionId, choice] = ctx.args;
      const result = await chooseExplore({ userId: ctx.userId, sessionId, choice });
      return ctx.update(outcomeView(ctx, result));
    },
    async again(ctx) {
      return begin(ctx, true);
    },
  },
});
