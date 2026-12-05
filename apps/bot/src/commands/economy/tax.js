import { users } from '@mintora/core';
import { getStats } from '@mintora/core/progression/stats.js';
import { incomeTaxRate, taxTable } from '@mintora/core/tax/index.js';
import { card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

export default defineCommand({
  name: 'tax',
  module: 'economy',
  async run(ctx) {
    const { t, f } = ctx;
    const table = taxTable();
    const user = await users.getUser(ctx.userId);
    const stats = await getStats(null, user.id, ['taxes_paid']);
    const brackets = table.income
      .map(
        (entry) => `\`${f.pct(entry.rate).padStart(6)}\` ≥ ${f.money(entry.threshold, { compact: 'auto' })}`,
      )
      .join('\n');
    return ctx.reply(
      view(
        card({
          accent: 'economy',
          icon: '🧾',
          title: t('economy:tax.title'),
          subtitle: t('economy:tax.subtitle', { burn: f.pct(table.burnShare) }),
          body: [
            {
              fields: [
                [
                  `💸 ${t('economy:tax.transfer')}`,
                  t('economy:tax.transfer_value', {
                    rate: f.pct(table.transfer),
                    newRate: f.pct(table.transferNewAccount),
                    days: table.newAccountDays,
                  }),
                ],
                [`🛒 ${t('economy:tax.vat')}`, f.pct(table.vat)],
                [`📈 ${t('economy:tax.capital')}`, f.pct(table.capitalGains)],
                [`🏪 ${t('economy:tax.market')}`, f.pct(table.marketFee)],
                [
                  `🏦 ${t('economy:tax.wealth')}`,
                  t('economy:tax.wealth_value', {
                    rate: f.pct(table.wealth.rate),
                    threshold: f.money(table.wealth.minThreshold, { compact: true }),
                  }),
                ],
                [`🏠 ${t('economy:tax.property')}`, f.pct(table.property)],
              ],
            },
            '---',
            `**${t('economy:tax.income')}**\n${brackets}`,
            '---',
            t('economy:tax.your_bracket', { rate: f.pct(incomeTaxRate(user.netWorth)) }),
            `-# ${t('economy:tax.paid', { amount: f.money(BigInt(stats.taxes_paid ?? 0)) })}`,
          ],
          footer: economyFooter(ctx),
        }),
      ),
    );
  },
});
