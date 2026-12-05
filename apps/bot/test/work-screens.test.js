import { SCENARIOS } from '@mintora/core/content/explore.js';
import { JOBS } from '@mintora/core/content/jobs.js';
import { createContracts } from '@mintora/core/contracts/index.js';
import { RECIPES } from '@mintora/core/crafting/index.js';
import { addItem } from '@mintora/core/items/index.js';
import { createGame, playGame } from '@mintora/core/minigames/index.js';
import { updateUser } from '@mintora/core/users/index.js';
import { inspectPayload } from '@mintora/discord-ui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTestUser,
  dbAvailable,
  getDb,
  resetDatabase,
} from '../../../packages/core/test/helpers.js';
import { contractsView } from '../src/commands/work/contracts.js';
import { craftHome, recipeView } from '../src/commands/work/craft.js';
import { energyView } from '../src/commands/work/energy.js';
import { outcomeView, scenarioView } from '../src/commands/work/explore.js';
import { inventoryView, itemCard } from '../src/commands/work/inventory.js';
import { jobDetails, jobHome } from '../src/commands/work/job.js';
import { boardView, itemView } from '../src/commands/work/market.js';
import { introView } from '../src/commands/work/work.js';
import { fishingWaitView, gameView, resultView } from '../src/work/render.js';
import { fakeContext } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  const text = JSON.stringify(report.json);
  expect(text).not.toMatch(/work:[a-z_]+\.[a-z_.]+/);
  return report;
};

describe.skipIf(!dbAvailable())('work screens', () => {
  let user;
  beforeAll(async () => {
    await resetDatabase();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 40, createdAt: new Date(Date.now() - 40 * 86_400_000) });
    await getDb().transaction(async (tx) => {
      await addItem(tx, user.id, 'wheat', 30);
      await addItem(tx, user.id, 'pizza', 2);
      await addItem(tx, user.id, 'pickaxe_t2', 1);
    });
    await createContracts(null, 3);
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('every mini-game renders in every phase (%s)', (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'work' });
    for (const job of JOBS) {
      const game = createGame(job.minigame, { rank: 3, loot: job.loot, picks: 8 }, 42);
      const session = {
        id: 'abc123',
        state: { job: job.key, game: game.key, seed: 42, state: game.state, energy: job.energy, rank: 3 },
      };
      ok(introView(ctx, session));
      ok(gameView(ctx, session));
      const first = game.key === 'route' ? 'ready' : game.key === 'fishing' ? 'cast' : null;
      if (first) {
        const next = playGame(game.key, game.state, first, Date.now()).state;
        ok(gameView(ctx, { ...session, state: { ...session.state, state: next } }));
        if (game.key === 'fishing')
          ok(fishingWaitView(ctx, { ...session, state: { ...session.state, state: next } }, true));
      }
    }
  });

  it('shift results render for salary and production jobs', () => {
    const ctx = fakeContext(user, { prefix: 'work' });
    ok(
      resultView(
        ctx,
        {
          job: 'courier',
          score: 0.85,
          gross: 250n,
          tax: 12n,
          net: 238n,
          items: {},
          rank: 1,
          rankUp: false,
          jobXp: 27,
          rankXp: 200,
          nextRankXp: 500,
        },
        { energy: '82/100' },
      ),
    );
    ok(
      resultView(ctx, {
        job: 'miner',
        score: 0.6,
        gross: 0n,
        tax: 0n,
        net: 0n,
        items: { stone: 5, iron_ore: 2 },
        rank: 2,
        rankUp: true,
        jobXp: 22,
        rankXp: 520,
        nextRankXp: 1500,
        toolDurability: 59,
      }),
    );
  });

  it.each(['en', 'tr'])('career, market, workshop, contracts, explore, inventory (%s)', async (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'x' });
    ok(await jobHome(ctx));
    for (const job of JOBS) ok(await jobDetails(ctx, job.key));
    for (const category of ['resource', 'material', 'food']) ok(await boardView(ctx, category));
    ok(await itemView(ctx, 'wheat'));
    for (const category of ['material', 'food', 'tool']) ok(await craftHome(ctx, category));
    for (const recipe of RECIPES.slice(0, 5)) ok(await recipeView(ctx, recipe.key));
    ok(await contractsView(ctx));
    ok(await energyView(ctx));
    ok(await inventoryView(ctx));
    ok(await itemCard(ctx, 'pizza'));
    for (const scenario of SCENARIOS) {
      ok(scenarioView(ctx, scenario, { id: 's1' }));
      for (const [choice, outcomes] of Object.entries(scenario.choices)) {
        for (const outcome of outcomes)
          ok(
            outcomeView(ctx, {
              scenario: scenario.key,
              choice,
              outcome: outcome.key,
              coins: 10n,
              loss: 0n,
              item: null,
              energy: 0,
              xp: null,
            }),
          );
      }
    }
  });
});
