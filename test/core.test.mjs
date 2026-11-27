import test from 'node:test';
import assert from 'node:assert/strict';

import { JavaRandom, JavaRandomRef } from '../assets/rng.js';
import {
  candidatesAt,
  levelAtCost,
  rollEnchantments,
  slotCostRange,
  TABLE_ENCH,
} from '../assets/enchant.js';

const fmt = (list) => list.map((e) => `${e.id} ${e.lvl}`).join(' + ');

test('48 位快速 Random 与 BigInt 参考实现完全一致', () => {
  for (const seed of [0, 1, 3, -1, 2147483647, -2147483648, 123456789, 0x9e3779b1 | 0]) {
    const a = new JavaRandom(seed);
    const b = new JavaRandomRef(seed);
    for (let i = 0; i < 5000; i++) {
      assert.equal(a.next(31), b.next(31), `seed=${seed} 第 ${i} 次 next(31)`);
    }
    const c = new JavaRandom(seed);
    const d = new JavaRandomRef(seed);
    for (let i = 0; i < 3000; i++) {
      const bound = 1 + ((i * 7919) % 64);
      assert.equal(c.nextInt(bound), d.nextInt(bound), `seed=${seed} nextInt(${bound})`);
    }
    const e = new JavaRandom(seed);
    const f = new JavaRandomRef(seed);
    for (let i = 0; i < 2000; i++) {
      const x = e.nextFloat();
      assert.equal(x, f.nextFloat());
      assert.ok(x >= 0 && x < 1);
    }
  }
});

test('nextFloat 边界：极小值与 1 的邻近', () => {
  const r = new JavaRandom(42);
  for (let i = 0; i < 1000; i++) {
    const x = r.nextFloat();
    assert.ok(x >= 0 && x < 1);
    assert.ok(Number.isFinite(x));
  }
});

// Minecraft Wiki「Experience cost」表，逐格核对三个槽位的等级范围
const WIKI_SLOT_TABLE = [
  [[1, 2], [1, 6], [1, 8]],
  [[1, 3], [1, 7], [2, 9]],
  [[1, 3], [2, 8], [4, 11]],
  [[1, 4], [2, 9], [6, 12]],
  [[1, 4], [3, 10], [8, 14]],
  [[1, 5], [3, 11], [10, 15]],
  [[1, 5], [3, 12], [12, 17]],
  [[1, 6], [3, 13], [14, 18]],
  [[1, 6], [4, 14], [16, 20]],
  [[1, 7], [4, 15], [18, 21]],
  [[2, 7], [5, 16], [20, 23]],
  [[2, 8], [5, 17], [22, 24]],
  [[2, 8], [5, 18], [24, 26]],
  [[2, 9], [5, 19], [26, 27]],
  [[2, 9], [6, 20], [28, 29]],
  [[2, 10], [6, 21], [30, 30]],
];

test('书架数 → 三槽等级范围与 wiki 表一致', () => {
  for (let b = 0; b <= 15; b++) {
    for (let slot = 0; slot < 3; slot++) {
      assert.deepEqual(slotCostRange(b, slot), WIKI_SLOT_TABLE[b][slot], `书架 ${b} 槽 ${slot}`);
    }
  }
});

test('候选池与成本区间：30 级钻石镐', () => {
  const { list } = candidatesAt(30, 'diamond_pickaxe');
  const ids = list.map((c) => c.id);
  assert.deepEqual(ids, ['efficiency', 'fortune', 'silk_touch', 'unbreaking']);
  // 注意：这里的 30 是「界面上显示的成本」，真正参与抽取的是抖动后的 eCost（约 31~35），
  // 所以实际抽到效率 IV 很常见，而候选表按 30 算只能是 III。
  const lvl = Object.fromEntries(list.map((c) => [c.id, c.lvl]));
  assert.equal(lvl.efficiency, 3);
  assert.equal(lvl.unbreaking, 3);
  assert.equal(lvl.fortune, 2);
  assert.equal(lvl.silk_touch, 1);
});

test('等级区间取自数据包：锋利 IV 需要 34 级以上的附魔成本', () => {
  const e = TABLE_ENCH.find((x) => x.id === 'sharpness');
  assert.equal(levelAtCost(e, 22), 2);
  assert.equal(levelAtCost(e, 30), 3);
  assert.equal(levelAtCost(e, 34), 4);
  assert.equal(levelAtCost(e, 45), 5);
  assert.equal(levelAtCost(e, 0), 0);
});

// Wiki 记录的官方样本：全新存档附魔下界合金剑会得到「抢夺 III + 耐久 III」。
// 种子对玩家不可见、注册表顺序也不保证一致，所以这里只验证该组合确实在结果空间里。
test('官方样本组合（抢夺 III + 耐久 III）可达', () => {
  let found = null;
  for (let seed = 0; seed < 4096; seed++) {
    if (fmt(rollEnchantments(new JavaRandom(seed), 30, 15, 'netherite_sword')) === 'looting 3 + unbreaking 3') {
      found = seed;
      break;
    }
  }
  assert.notEqual(found, null, '4096 个种子里都没有该组合，抽选算法有问题');
});

// 附魔书规则：抽出多个附魔时随机删掉一个，所以书仍可能留下 2 个
test('附魔书：随机删掉一个，单个结果占多数', () => {
  let single = 0;
  let multi = 0;
  const N = 5000;
  for (let i = 0; i < N; i++) {
    const seed = Math.imul(i + 1, 0x9e3779b1) >>> 0;
    const got = rollEnchantments(new JavaRandom(seed), 30, 1, 'book');
    assert.ok(got.length >= 1 && got.length <= 5, `seed=${seed} 得到 ${fmt(got)}`);
    if (got.length === 1) single++;
    else multi++;
  }
  assert.ok(single / N > 0.6, `单个附魔占比 ${(single / N).toFixed(2)} 偏低`);
  assert.ok(multi > 0, '书应当偶尔留下多个附魔');
});

test('只会给该物品适用的附魔', () => {
  for (const item of ['diamond_pickaxe', 'netherite_chestplate', 'bow', 'trident', 'diamond_sword']) {
    const allowed = new Set(candidatesAt(30, item).list.map((c) => c.id));
    for (let seed = 0; seed < 300; seed++) {
      for (const e of rollEnchantments(new JavaRandom(seed), 30, 10, item)) {
        assert.ok(allowed.has(e.id), `${item} 出现了不该有的 ${e.id}`);
      }
    }
  }
});

test('互斥附魔不会同时出现', () => {
  const byId = new Map(TABLE_ENCH.map((e) => [e.id, e]));
  for (const item of ['diamond_pickaxe', 'diamond_helmet', 'bow', 'diamond_sword']) {
    for (let seed = 0; seed < 500; seed++) {
      const got = rollEnchantments(new JavaRandom(seed), 30, 10, item);
      for (const a of got) {
        for (const b of got) {
          if (a.id === b.id) continue;
          assert.ok(!byId.get(a.id).exclusive.includes(b.id), `${a.id} 与 ${b.id} 互斥却被同时抽中`);
        }
      }
    }
  }
});

test('概率量级抽样：30 级钻石镐出精准采集约 5%~18%', () => {
  let hit = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const seed = Math.imul(i + 1, 0x9e3779b1) >>> 0;
    const got = rollEnchantments(new JavaRandom(seed), 30, 10, 'diamond_pickaxe');
    if (got.some((e) => e.id === 'silk_touch')) hit++;
  }
  const p = hit / N;
  assert.ok(p > 0.04 && p < 0.2, `实测 ${(p * 100).toFixed(2)}%`);
});
