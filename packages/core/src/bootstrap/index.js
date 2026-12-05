import { getDb } from '../db.js';
import { loadSettings } from '../settings/index.js';
import { runGenesis, seedOwners } from './genesis.js';

export { GENESIS_ALLOCATIONS, runGenesis, seedOwners } from './genesis.js';

/** Content syncs registered by modules (items, companies, seasons…). Executed in order. */
const contentSteps = [];

export function registerSeedStep(name, fn) {
  if (!contentSteps.some((step) => step.name === name)) contentSteps.push({ name, fn });
}

/** Full idempotent bootstrap: genesis, owners and all game content. */
export async function seedAll({ db = getDb() } = {}) {
  await loadSettings(db);
  const report = {};
  const genesis = await runGenesis({ db });
  report.genesis = genesis.created ? `minted ${genesis.state.totalSupply}` : 'already initialised';
  report.owners = await seedOwners({ db });
  const { syncAllContent } = await import('../content/sync.js');
  Object.assign(report, await syncAllContent(db));
  for (const step of contentSteps) report[step.name] = await step.fn(db);
  return report;
}
