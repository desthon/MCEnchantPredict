import test from 'node:test';
import assert from 'node:assert/strict';

// 在 Node 里模拟 worker 的全局环境，验证消息协议
const messages = [];
globalThis.self = {
  postMessage: (m) => messages.push(m),
  onmessage: null,
};

await import('../assets/worker.js');

const run = (payload) =>
  new Promise((resolve) => {
    const tick = setInterval(() => {
      const done = messages.find((m) => m.type === 'done');
      if (done) {
        clearInterval(tick);
        resolve(done);
      }
    }, 20);
    globalThis.self.onmessage({ data: payload });
  });

test('worker 能收到请求并回传完整统计', async () => {
  const res = await run({ itemId: 'diamond_pickaxe', enchantability: 10, cost: 30, samples: 40000, clue: null });
  assert.equal(res.type, 'done');
  assert.equal(res.samples, 40000);
  assert.ok(res.matches > 39000, `匹配样本 ${res.matches}`);
  assert.ok(res.outcomes.length > 3);
  assert.ok(Math.abs(res.outcomes.reduce((a, o) => a + o.p, 0) - 1) < 0.05);
  assert.ok(res.marginals.some((m) => m.id === 'silk_touch'));
  assert.ok(messages.some((m) => m.type === 'progress'));
});

test('worker 支持提示附魔加权', async () => {
  messages.length = 0;
  const res = await run({
    itemId: 'netherite_sword',
    enchantability: 15,
    cost: 30,
    samples: 40000,
    clue: { id: 'looting', lvl: 3 },
  });
  assert.ok(res.matches > 0 && res.matches < 40000);
  for (const o of res.outcomes) {
    assert.ok(o.list.some((e) => e.id === 'looting' && e.lvl === 3), '条件化后每条结果都应含抢夺 III');
  }
  assert.ok(res.clueBaseRate > 0.05 && res.clueBaseRate < 0.5, `无提示基线 ${res.clueBaseRate}`);
});
