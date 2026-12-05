import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { activeContracts, createContracts, deliver } from '../src/contracts/index.js';
import { craft } from '../src/crafting/index.js';
import { chooseExplore, startExplore } from '../src/explore/index.js';
import { addItem, countItem } from '../src/items/index.js';
import { useItem } from '../src/items/use.js';
import { applyJob, playShift, startShift } from '../src/jobs/index.js';
import { auditLedger, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { buyFromMarket, marketQuote, sellToMarket } from '../src/market/index.js';
import { GAMES } from '../src/minigames/index.js';
import { getUser, updateUser } from '../src/users/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

const fund = (userId, amount) =>
  getDb().transaction((tx) =>
    post(tx, [{ from: sys('treasury'), to: wallet(userId), amount, type: 'test' }]),
  );

let op = 0;
const nextOp = () => `op-${++op}`;

describe.skipIf(!dbAvailable())('careers & production chain', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('courier shift: mini-game score drives the salary, energy is spent', async () => {
    const user = await createTestUser();
    await applyJob({ userId: user.id, jobKey: 'courier' });
    const { session, energy } = await startShift({ userId: user.id, operationId: nextOp() });
    expect(energy).toBe(8);
    let state = session.state.state;
    let result;
    let now = Date.now();
    for (const action of ['ready', ...state.seq.map((d) => `dir:${d}`)]) {
      now += 300;
      const step = await playShift({ userId: user.id, sessionId: session.id, action, now });
      if (step.done) result = step.result;
      else state = step.session.state.state;
    }
    expect(result.gross).toBeGreaterThan(0n);
    expect(result.score).toBeGreaterThan(0.9);
    expect((await getUserBalances(null, user.id)).wallet).toBe(result.net);
    expect((await getUser(user.id)).energy).toBe(92);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('quick shift pays less but needs no mini-game', async () => {
    const user = await createTestUser();
    await applyJob({ userId: user.id, jobKey: 'barista' });
    const { quick, result } = await startShift({ userId: user.id, quick: true, operationId: nextOp() });
    expect(quick).toBe(true);
    expect(result.gross).toBeGreaterThan(0n);
  });

  it('miner gets a starter pickaxe and produces resources that wear the tool', async () => {
    const user = await createTestUser();
    const { starterTool } = await applyJob({ userId: user.id, jobKey: 'miner' });
    expect(starterTool).toBe('pickaxe_t1');
    const { session } = await startShift({ userId: user.id, operationId: nextOp() });
    const tiles = session.state.state.tiles;
    const ores = tiles.map((tile, index) => (tile.type === 'ore' ? index : -1)).filter((i) => i >= 0);
    let result;
    for (const index of ores) {
      const step = await playShift({ userId: user.id, sessionId: session.id, action: `dig:${index}` });
      if (step.done) {
        result = step.result;
        break;
      }
    }
    if (!result)
      result = (await playShift({ userId: user.id, sessionId: session.id, action: 'cashout' })).result;
    expect(Object.keys(result.items).length).toBeGreaterThan(0);
    expect(result.toolDurability).toBe(59);
    expect(GAMES.minegrid).toBeDefined();
  });

  it('selling floods the market and lowers the price; buying needs city stock', async () => {
    const user = await createTestUser();
    await getDb().transaction((tx) => addItem(tx, user.id, 'wheat', 4000));
    const before = await marketQuote('wheat', 1, 'sell');
    const sale = await sellToMarket({ userId: user.id, itemKey: 'wheat', qty: 2000, operationId: nextOp() });
    expect(sale.gross).toBeGreaterThan(0n);
    const after = await marketQuote('wheat', 1, 'sell');
    expect(after.unit).toBeLessThan(before.unit);
    expect(after.stock).toBe(2000);
    await fund(user.id, 100_000n);
    const bought = await buyFromMarket({ userId: user.id, itemKey: 'wheat', qty: 10, operationId: nextOp() });
    expect(bought.total).toBeGreaterThan(0n);
    await expect(
      buyFromMarket({ userId: user.id, itemKey: 'gold_ore', qty: 1, operationId: nextOp() }),
    ).rejects.toThrow();
    expect((await auditLedger()).ok).toBe(true);
  });

  it('crafting turns resources into goods', async () => {
    const user = await createTestUser();
    await updateUser(null, user.id, { level: 5 });
    await fund(user.id, 1_000n);
    await getDb().transaction((tx) => addItem(tx, user.id, 'wheat', 9));
    const result = await craft({ userId: user.id, recipeKey: 'flour', times: 3, operationId: nextOp() });
    expect(result.quantity).toBe(6);
    expect(await countItem(null, user.id, 'flour')).toBe(6);
    expect(await countItem(null, user.id, 'wheat')).toBe(0);
  });

  it('contracts collect deliveries and pay out when fulfilled', async () => {
    const user = await createTestUser();
    await createContracts(null, 1);
    const [contract] = await activeContracts();
    await getDb().transaction((tx) => addItem(tx, user.id, contract.itemKey, contract.targetQty));
    const result = await deliver({
      userId: user.id,
      contractId: contract.id,
      qty: contract.targetQty,
      operationId: nextOp(),
    });
    expect(result.settlement).not.toBeNull();
    expect((await getUserBalances(null, user.id)).wallet).toBeGreaterThan(0n);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('explore resolves a choice and food restores energy', async () => {
    const user = await createTestUser();
    const { scenario, session } = await startExplore({ userId: user.id });
    const choice = Object.keys(scenario.choices)[0];
    const result = await chooseExplore({ userId: user.id, sessionId: session.id, choice });
    expect(result.outcome).toBeTruthy();
    await getDb().transaction((tx) => addItem(tx, user.id, 'pizza', 1));
    await updateUser(null, user.id, { energy: 10, energyUpdatedAt: new Date() });
    const used = await useItem({ userId: user.id, itemKey: 'pizza', operationId: nextOp() });
    expect(used.effect.gained).toBe(40);
    expect((await auditLedger()).ok).toBe(true);
  });
});
