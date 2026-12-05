import { createLogger, ledger, monetary, networth, notifier, setting } from '@mintora/core';
import { collectPropertyTax, collectWealthTax } from '@mintora/core/tax/collect.js';
import { job } from '../scheduler.js';

const log = createLogger('jobs:economy');

/** Central bank: CPI, wages, policy rate, confidence, phase + snapshot. */
job('monetary-tick', '0 * * * *', async () => {
  const result = await monetary.monetaryTick();
  log.info(
    { cpi: result.cpi.toFixed(2), rate: result.rate.toFixed(3), phase: result.phase },
    'monetary tick',
  );
  return { cpi: result.cpi, phase: result.phase };
});

/** Ledger invariant audit — alerts staff if Σ balances ≠ supply. */
job('ledger-audit', '30 * * * *', async () => {
  const report = await ledger.auditLedger();
  if (!report.ok) {
    log.error({ report }, 'LEDGER INVARIANT VIOLATED');
    const channelId = setting('support').channels?.status ?? setting('support').channels?.modlog;
    if (channelId) {
      await notifier.notify('staff.alert', {
        channelId,
        locale: 'en',
        title: '🚨 Ledger invariant violated',
        body: `Σ balances = ${report.total}, supply = ${report.supply} (difference ${report.difference}); escrow ${report.escrow} vs obligations ${report.escrowObligations}`,
      });
    }
  }
  return { ok: report.ok };
});

/** Weekly population-based expansion (inflation-neutral up to the reference gap). */
job('monetary-expansion', '0 3 * * 1', async () => {
  const result = await monetary.checkExpansion();
  return result ? { expanded: true } : { expanded: false };
});

/** Daily crisis check: propose (or apply) a stimulus when the treasury is critically low. */
job('monetary-stimulus', '20 3 * * *', async () => {
  const result = await monetary.checkStimulus();
  return result ? { proposed: true } : { proposed: false };
});

job('wealth-tax', '0 22 * * 0', async () => {
  const result = await collectWealthTax();
  return { payers: result.payers, total: result.total.toString() };
});

job('property-tax', '30 22 * * 0', async () => {
  const result = await collectPropertyTax();
  return { owners: result.owners, total: result.total.toString() };
});

job('net-worth', '*/10 * * * *', async () => ({
  refreshed: await networth.refreshActiveNetWorths(null, { hours: 1 }),
}));
