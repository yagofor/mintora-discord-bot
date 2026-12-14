/**
 * Crafting recipes. Processing raw resources into goods adds value — the
 * margin rewards players who invest time and energy.
 * `fee` is real (CPI 100) and goes to the treasury.
 */
/**
 * Food recipes give back more energy than they cost, so cooking is an energy
 * loop; their default XP is kept low (3) so the loop cannot farm levels.
 */
const r = (key, output, qty, inputs, { energy = 2, fee = 5, level = 3, xp, category } = {}) => ({
  key,
  output,
  qty,
  inputs: inputs.map(([item, amount]) => ({ item, qty: amount })),
  energy,
  fee,
  level,
  xp: xp ?? (category === 'food' ? 3 : 6),
  category,
});

export const RECIPES = [
  /* materials */
  r('plank', 'plank', 4, [['log', 2]], { category: 'material' }),
  r('plank_pine', 'plank', 4, [['pine_log', 2]], { category: 'material' }),
  r('plank_oak', 'plank', 5, [['oak_log', 2]], { category: 'material' }),
  r('plank_birch', 'plank', 6, [['birch_log', 2]], { category: 'material' }),
  r(
    'glass',
    'glass',
    2,
    [
      ['stone', 4],
      ['coal', 1],
    ],
    { category: 'material' },
  ),
  r(
    'iron_ingot',
    'iron_ingot',
    1,
    [
      ['iron_ore', 3],
      ['coal', 1],
    ],
    { category: 'material', fee: 10 },
  ),
  r(
    'steel',
    'steel',
    1,
    [
      ['iron_ingot', 1],
      ['coal', 2],
    ],
    { category: 'material', fee: 15, level: 8 },
  ),
  r('copper_wire', 'copper_wire', 2, [['copper_ore', 3]], { category: 'material' }),
  r(
    'silver_ingot',
    'silver_ingot',
    1,
    [
      ['silver_ore', 3],
      ['coal', 1],
    ],
    { category: 'material', fee: 20, level: 6 },
  ),
  r(
    'gold_bar',
    'gold_bar',
    1,
    [
      ['gold_ore', 3],
      ['coal', 1],
    ],
    { category: 'material', fee: 40, level: 8 },
  ),
  r('cut_gem', 'cut_gem', 1, [['raw_gem', 2]], { category: 'material', fee: 80, level: 12, energy: 3 }),
  r('flour', 'flour', 2, [['wheat', 3]], { category: 'material' }),
  r('roasted_coffee', 'roasted_coffee', 1, [['coffee_bean', 3]], { category: 'material', level: 5 }),
  r(
    'circuit',
    'circuit',
    1,
    [
      ['copper_wire', 2],
      ['glass', 1],
      ['silver_ingot', 1],
    ],
    {
      category: 'material',
      fee: 40,
      level: 12,
      energy: 3,
      xp: 12,
    },
  ),
  r(
    'furniture',
    'furniture',
    1,
    [
      ['plank', 6],
      ['resin', 1],
    ],
    { category: 'material', fee: 15, level: 6, energy: 3, xp: 10 },
  ),
  r(
    'jewelry',
    'jewelry',
    1,
    [
      ['cut_gem', 1],
      ['silver_ingot', 2],
      ['gold_bar', 1],
    ],
    {
      category: 'material',
      fee: 150,
      level: 20,
      energy: 4,
      xp: 25,
    },
  ),

  /* food */
  r('bread', 'bread', 2, [['flour', 1]], { category: 'food' }),
  r('fries', 'fries', 1, [['potato', 3]], { category: 'food' }),
  r(
    'salad',
    'salad',
    1,
    [
      ['tomato', 2],
      ['carrot', 2],
    ],
    { category: 'food' },
  ),
  r('coffee_cup', 'coffee_cup', 2, [['roasted_coffee', 1]], { category: 'food', level: 5 }),
  r(
    'fish_sandwich',
    'fish_sandwich',
    1,
    [
      ['bread', 1],
      ['trout', 1],
    ],
    { category: 'food' },
  ),
  r(
    'fish_sandwich_sardine',
    'fish_sandwich',
    1,
    [
      ['bread', 1],
      ['sardine', 2],
    ],
    { category: 'food' },
  ),
  r(
    'pizza',
    'pizza',
    1,
    [
      ['flour', 2],
      ['tomato', 2],
    ],
    { category: 'food', level: 5 },
  ),
  r(
    'sushi',
    'sushi',
    1,
    [
      ['salmon', 2],
      ['flour', 1],
    ],
    { category: 'food', level: 10 },
  ),
  r(
    'strawberry_cake',
    'strawberry_cake',
    1,
    [
      ['flour', 2],
      ['strawberry', 3],
    ],
    { category: 'food', level: 8 },
  ),
  r(
    'golden_feast',
    'golden_feast',
    1,
    [
      ['golden_apple', 1],
      ['golden_fish', 1],
      ['pizza', 1],
    ],
    {
      category: 'food',
      level: 20,
      xp: 60,
    },
  ),

  /* tools */
  r(
    'pickaxe_t2',
    'pickaxe_t2',
    1,
    [
      ['plank', 4],
      ['stone', 20],
    ],
    { category: 'tool', level: 5, fee: 50, xp: 20 },
  ),
  r(
    'axe_t2',
    'axe_t2',
    1,
    [
      ['plank', 4],
      ['stone', 20],
    ],
    { category: 'tool', level: 5, fee: 50, xp: 20 },
  ),
  r(
    'hoe_t2',
    'hoe_t2',
    1,
    [
      ['plank', 4],
      ['stone', 20],
    ],
    { category: 'tool', level: 5, fee: 50, xp: 20 },
  ),
  r(
    'rod_t2',
    'rod_t2',
    1,
    [
      ['plank', 4],
      ['copper_wire', 4],
    ],
    { category: 'tool', level: 5, fee: 50, xp: 20 },
  ),
  r(
    'pickaxe_t3',
    'pickaxe_t3',
    1,
    [
      ['plank', 6],
      ['iron_ingot', 8],
    ],
    { category: 'tool', level: 15, fee: 200, xp: 40 },
  ),
  r(
    'axe_t3',
    'axe_t3',
    1,
    [
      ['plank', 6],
      ['iron_ingot', 8],
    ],
    { category: 'tool', level: 15, fee: 200, xp: 40 },
  ),
  r(
    'hoe_t3',
    'hoe_t3',
    1,
    [
      ['plank', 6],
      ['iron_ingot', 8],
    ],
    { category: 'tool', level: 15, fee: 200, xp: 40 },
  ),
  r(
    'rod_t3',
    'rod_t3',
    1,
    [
      ['plank', 6],
      ['iron_ingot', 4],
      ['copper_wire', 6],
    ],
    {
      category: 'tool',
      level: 15,
      fee: 200,
      xp: 40,
    },
  ),
  r(
    'pickaxe_t4',
    'pickaxe_t4',
    1,
    [
      ['steel', 10],
      ['cut_gem', 4],
    ],
    { category: 'tool', level: 30, fee: 1200, xp: 80 },
  ),
  r(
    'axe_t4',
    'axe_t4',
    1,
    [
      ['steel', 10],
      ['cut_gem', 4],
    ],
    { category: 'tool', level: 30, fee: 1200, xp: 80 },
  ),
  r(
    'hoe_t4',
    'hoe_t4',
    1,
    [
      ['steel', 10],
      ['cut_gem', 4],
    ],
    { category: 'tool', level: 30, fee: 1200, xp: 80 },
  ),
  r(
    'rod_t4',
    'rod_t4',
    1,
    [
      ['steel', 8],
      ['cut_gem', 4],
      ['pearl', 2],
    ],
    { category: 'tool', level: 30, fee: 1200, xp: 80 },
  ),
  r(
    'pickaxe_t5',
    'pickaxe_t5',
    1,
    [
      ['steel', 25],
      ['cut_gem', 10],
      ['ancient_relic', 1],
    ],
    {
      category: 'tool',
      level: 55,
      fee: 6000,
      xp: 200,
    },
  ),
  r(
    'axe_t5',
    'axe_t5',
    1,
    [
      ['steel', 25],
      ['cut_gem', 10],
      ['ancient_wood', 3],
    ],
    {
      category: 'tool',
      level: 55,
      fee: 6000,
      xp: 200,
    },
  ),
  r(
    'hoe_t5',
    'hoe_t5',
    1,
    [
      ['steel', 25],
      ['cut_gem', 10],
      ['golden_apple', 2],
    ],
    {
      category: 'tool',
      level: 55,
      fee: 6000,
      xp: 200,
    },
  ),
  r(
    'rod_t5',
    'rod_t5',
    1,
    [
      ['steel', 25],
      ['cut_gem', 10],
      ['golden_fish', 1],
    ],
    {
      category: 'tool',
      level: 55,
      fee: 6000,
      xp: 200,
    },
  ),
];

export const RECIPE_MAP = new Map(RECIPES.map((recipe) => [recipe.key, recipe]));
export const RECIPE_CATEGORIES = Object.freeze(['material', 'food', 'tool']);
