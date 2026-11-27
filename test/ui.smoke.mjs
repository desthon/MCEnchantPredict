/**
 * 界面冒烟测试：用 jsdom 把真实页面跑一遍。
 *
 *   npm i -D jsdom && node --test test/ui.smoke.mjs
 *
 * 只验证 DOM 结构与交互（自动开局、书架反查、换物品刷新下拉、带提示附魔重算），
 * 数值正确性由 core.test.mjs / worker.test.mjs 负责。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let JSDOM = null;
try {
  ({ JSDOM } = await import(process.env.JSDOM_PATH ?? 'jsdom'));
} catch {
  JSDOM = null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('界面：渲染与交互', { skip: JSDOM ? false : '未安装 jsdom（npm i -D jsdom）' }, async () => {
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true });
  const { window } = dom;

  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Text = window.Text;
  // 强制走内联回退路径（Node 里没有 Worker）
  globalThis.Worker = class {
    constructor() {
      throw new Error('no worker in test');
    }
  };

  await import(pathToFileURL(join(ROOT, 'assets/app.js')).href);
  await sleep(4000);

  const doc = window.document;
  const results = doc.getElementById('results');
  assert.ok(results, '#results 存在');
  assert.equal(doc.getElementById('placeholder'), null, '占位卡片应被结果替换');

  const cards = [...results.querySelectorAll('section.card h2')].map((h) => h.textContent);
  assert.ok(cards.includes('结论'));
  assert.ok(cards.includes('最可能的完整结果'));
  assert.ok(cards.includes('单个附魔的出现概率'));

  const outcomes = [...results.querySelectorAll('ol.outcomes > li')];
  assert.ok(outcomes.length >= 8, `结果条目只有 ${outcomes.length} 条`);
  assert.match(outcomes[0].textContent, /效率/, '默认钻石镐的第一条结果应是效率系');
  assert.doesNotMatch(results.textContent, /NaN|undefined|Infinity/, '结果里出现了 NaN/undefined');

  const rows = [...results.querySelectorAll('table.grid tbody tr')];
  assert.ok(rows.length >= 4, `单附魔表只有 ${rows.length} 行`);

  // 换物品 → 提示附魔下拉按物品刷新
  const itemSel = doc.getElementById('item');
  itemSel.value = 'netherite_sword';
  itemSel.dispatchEvent(new window.Event('change'));
  const clueValues = [...doc.getElementById('clue').options].map((o) => o.value);
  assert.ok(clueValues.includes('looting') && clueValues.includes('sharpness'));
  assert.ok(!clueValues.includes('efficiency'), '剑的下拉里不该有效率');
  assert.equal(doc.getElementById('clue-level').disabled, true, '未选附魔时等级应禁用');

  // 书架反查：15 个书架 → 下界槽恒为 30 级
  const slots = [...doc.querySelectorAll('.slot-buttons button')];
  assert.equal(slots.length, 3);
  assert.match(slots[2].textContent, /30 级/);
  slots[0].click();
  assert.equal(doc.getElementById('cost').value, '10', '点上界槽应把档次填成 10');

  // 带提示附魔重算
  doc.getElementById('cost').value = '30';
  doc.getElementById('clue').value = 'looting';
  doc.getElementById('clue').dispatchEvent(new window.Event('change'));
  doc.getElementById('clue-level').value = '3';
  doc.getElementById('form').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  await sleep(4000);

  const note = doc.querySelector('#results .note')?.textContent ?? '';
  assert.match(note, /提示附魔|条件概率/, `带提示时应有条件概率说明：${note.slice(0, 60)}`);
  const withClue = [...doc.querySelectorAll('ol.outcomes > li')].map((li) => li.textContent);
  assert.ok(withClue.length > 0);
  assert.ok(withClue.every((t) => /抢夺/.test(t)), '带「抢夺 III」提示后每条结果都应含抢夺');
});
