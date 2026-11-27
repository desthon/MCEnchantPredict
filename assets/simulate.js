/**
 * 蒙特卡洛统计：遍历附魔种子，得到「可能出现的附魔结果」分布。
 *
 * 为什么是枚举种子而不是直接算概率：附魔成本抖动 → 加权抽选 → 互斥剔除 → 是否继续叠加
 * → 书随机删一个，整条链路串在同一个 Random 流上，闭式解不存在。
 * 附魔种子对玩家不可见，这里把它当成 0..2^32-1 上的均匀随机量，用低差异序列取样。
 *
 * 带「提示附魔」时按重数加权：工具提示里露出的那一条是从最终列表里等概率挑出来的，
 * 所以已知它出现时，某个结果集的权重 = 该集合里它出现的次数 / 集合大小。
 */
import { JavaRandom } from './rng.js';
import { rollEnchantments } from './enchant.js';

const CHUNK = 200000;

export const seedAt = (i) => Math.imul(i + 1, 0x9e3779b1) >>> 0;

const keyOf = (list) =>
  list
    .map((e) => `${e.id}/${e.lvl}`)
    .sort()
    .join(' ');

/**
 * @param {object} opts
 * @param {string} opts.itemId
 * @param {number} opts.enchantability
 * @param {number} opts.cost 界面上显示的经验成本
 * @param {number} opts.samples 取样次数
 * @param {{id:string,lvl:number}|null} [opts.clue] 已知的那一条附魔
 * @param {(done:number,total:number)=>void} [opts.onProgress]
 * @param {()=>Promise<void>} [opts.yieldToHost] 分块让出主线程（worker 里用）
 */
export async function simulate({ itemId, enchantability, cost, samples, clue = null, onProgress, yieldToHost }) {
  const outcomes = new Map();
  const marginals = new Map();
  let totalWeight = 0;
  let matches = 0;
  let countSum = 0;
  let emptyWeight = 0;
  let clueBaseHits = 0;
  let clueBaseTotal = 0;

  for (let start = 0; start < samples; start += CHUNK) {
    const end = Math.min(samples, start + CHUNK);
    for (let i = start; i < end; i++) {
      const list = rollEnchantments(new JavaRandom(seedAt(i)), cost, enchantability, itemId);

      if (clue) {
        clueBaseTotal++;
        if (list.some((e) => e.id === clue.id && e.lvl === clue.lvl)) clueBaseHits++;
      }

      let mult = 1;
      if (clue) {
        if (!list.length) continue;
        mult = 0;
        for (const e of list) if (e.id === clue.id && e.lvl === clue.lvl) mult++;
        if (!mult) continue;
        mult /= list.length;
      }

      matches++;
      totalWeight += mult;
      countSum += mult * list.length;

      if (!list.length) {
        emptyWeight += mult;
        continue;
      }

      const key = keyOf(list);
      const cur = outcomes.get(key);
      if (cur) cur.weight += mult;
      else outcomes.set(key, { list, weight: mult });

      for (const { id, lvl } of list) {
        let m = marginals.get(id);
        if (!m) {
          m = { weight: 0, levels: new Map() };
          marginals.set(id, m);
        }
        m.weight += mult;
        m.levels.set(lvl, (m.levels.get(lvl) ?? 0) + mult);
      }
    }
    onProgress?.(end, samples);
    if (yieldToHost) await yieldToHost();
  }

  const norm = totalWeight || 1;
  return {
    samples,
    matches,
    totalWeight,
    expectedCount: totalWeight ? countSum / totalWeight : 0,
    emptyOutcome: emptyWeight / norm,
    // 不带提示时，这条附魔本身出现的概率（用来说明「提示把结果空间缩小了多少」）
    clueBaseRate: clueBaseTotal ? clueBaseHits / clueBaseTotal : null,
    outcomes: [...outcomes.values()]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 24)
      .map((o) => ({ list: o.list, p: o.weight / norm })),
    marginals: [...marginals.entries()]
      .map(([id, m]) => ({
        id,
        p: m.weight / norm,
        levels: [...m.levels.entries()].sort((a, b) => a[0] - b[0]).map(([lvl, w]) => ({ lvl, p: w / norm })),
      }))
      .sort((a, b) => b.p - a.p),
  };
}
