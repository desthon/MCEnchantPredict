/**
 * 附魔台附魔抽取算法（Java 版，对齐 Minecraft 26.3 行为）。
 *
 * 依据：
 *  - 附魔定义 JSON（weight / max_level / min_cost / max_cost / exclusive_set / primary_items）
 *  - Minecraft Wiki "Enchanting mechanics" → Enchantment cost / Candidates / Selection
 *  - 官方行为样本：全新存档（XpSeed=0）下界（30 级）附魔下界合金剑 → 抢夺 III + 耐久 III
 */
import { ENCHANTMENTS, ITEMS } from './data.js';

const ENCH_IDS = Object.keys(ENCHANTMENTS);

/** 附魔台候选池（#minecraft:in_enchanting_table，36 个非宝藏附魔），按 id 排序 = 注册表顺序。 */
export const TABLE_ENCH = ENCH_IDS
  .filter((id) => ENCHANTMENTS[id].table)
  .sort()
  .map((id) => ({ id, ...ENCHANTMENTS[id], items: new Set(ENCHANTMENTS[id].items) }));

const ENCH_BY_ID = new Map(TABLE_ENCH.map((e) => [e.id, e]));

/** 等级 lvl 对应的最小 / 最大附魔成本（数据包里的 min_cost / max_cost 公式）。 */
export const minCost = (e, lvl) => e.minBase + (lvl - 1) * e.minPer;
export const maxCost = (e, lvl) => e.maxBase + (lvl - 1) * e.maxPer;

export const isBook = (itemId) => itemId === 'book';
export const enchantabilityOf = (itemId) => ITEMS.find((i) => i.id === itemId)?.e ?? 1;
export const zhOf = (id) => ENCHANTMENTS[id]?.zh ?? id;

/** 某个附魔成本下，能落在自身成本区间里的最高等级。 */
export function levelAtCost(e, cost) {
  for (let lvl = e.max; lvl >= 1; lvl--) {
    if (cost >= minCost(e, lvl) && cost <= maxCost(e, lvl)) return lvl;
  }
  return 0;
}

const candidateCache = new Map();

/**
 * 候选集合：物品种类 / 书 + 附魔成本 → [{ id, lvl, w, excl }]
 * 书对所有附魔都是 primary item（游戏内写死），因此不做物品过滤。
 */
export function candidatesAt(cost, itemId) {
  const book = isBook(itemId);
  const key = `${book ? '*' : itemId}|${cost}`;
  const hit = candidateCache.get(key);
  if (hit) return hit;

  const list = [];
  let total = 0;
  for (const e of TABLE_ENCH) {
    if (!book && !e.items.has(itemId)) continue;
    const lvl = levelAtCost(e, cost);
    if (!lvl) continue;
    list.push({ id: e.id, lvl, w: e.w, excl: e.exclusive });
    total += e.w;
  }
  const out = { list, total };
  candidateCache.set(key, out);
  return out;
}

/**
 * 一次附魔台的附魔抽取。
 * @param {import('./rng.js').JavaRandom} rand 已按 (XpSeed + 槽位) 播种的随机源
 * @param {number} cost 该槽位的经验成本（界面上显示的等级）
 * @param {number} enchantability 物品附魔性
 * @param {string} itemId 物品 id
 * @returns {{id:string,lvl:number}[]} 依次抽出的附魔
 */
export function rollEnchantments(rand, cost, enchantability, itemId) {
  const q = Math.floor(enchantability / 4);
  let eCost = cost + 1 + rand.nextInt(q + 1) + rand.nextInt(q + 1);
  const f = (rand.nextFloat() + rand.nextFloat() - 1) * 0.15;
  eCost = Math.round(eCost + eCost * f);
  if (eCost < 1) eCost = 1;

  let { list, total } = candidatesAt(eCost, itemId);
  const picked = [];
  let cand = list;
  let weight = total;

  while (cand.length) {
    const r = rand.nextInt(weight);
    let acc = 0;
    let choice = cand[cand.length - 1];
    for (const c of cand) {
      acc += c.w;
      if (r < acc) {
        choice = c;
        break;
      }
    }
    picked.push({ id: choice.id, lvl: choice.lvl });

    // 被选中者连同互斥附魔一起移出候选
    const banned = new Set([choice.id, ...choice.excl]);
    cand = cand.filter((c) => !banned.has(c.id));
    weight = 0;
    for (const c of cand) weight += c.w;

    // 继续叠加的概率 (eCost+1)/50，之后 eCost 折半
    if (rand.nextFloat() >= (eCost + 1) / 50) break;
    eCost = Math.floor(eCost / 2);
    if (eCost <= 0) break;
  }

  // 附魔书在附魔台上只会保留一个随机附魔
  if (isBook(itemId) && picked.length > 1) picked.splice(rand.nextInt(picked.length), 1);
  return picked;
}

/** 界面上的三个槽位在给定书架数下的等级范围（wiki 表可逐格核对）。 */
export function slotCostRange(bookshelves, slot) {
  const b = Math.min(15, Math.max(0, bookshelves));
  let lo = Infinity;
  let hi = -Infinity;
  for (let a = 0; a <= 7; a++) {
    for (let c = 0; c <= b; c++) {
      const base = 1 + a + Math.floor(b / 2) + c;
      const cost =
        slot === 0
          ? Math.floor(Math.max(1, base / 3))
          : slot === 1
            ? Math.floor((2 * base) / 3) + 1
            : Math.max(base, 2 * b);
      if (cost < lo) lo = cost;
      if (cost > hi) hi = cost;
    }
  }
  return [lo, hi];
}

/** 某个物品在当前附魔成本下可能出现的附魔（给下拉框用）。 */
export function possibleEnchantments(itemId) {
  const book = isBook(itemId);
  const seen = new Map();
  // 扫一遍实际会遇到的成本区间，收集候选附魔
  for (let cost = 1; cost <= 70; cost++) {
    for (const c of candidatesAt(cost, itemId).list) {
      if (!seen.has(c.id)) seen.set(c.id, ENCH_BY_ID.get(c.id));
    }
  }
  return [...seen.values()]
    .sort((a, b) => a.zh.localeCompare(b.zh, 'zh-Hans-CN'))
    .map((e) => ({ id: e.id, zh: e.zh, max: e.max, book }));
}
