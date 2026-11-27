import { ITEMS, MC_VERSION, ENCHANTMENTS } from './data.js';
import { possibleEnchantments, slotCostRange, zhOf, enchantabilityOf, isBook } from './enchant.js';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const roman = (n) => ROMAN[n] ?? String(n);

const pct = (p, digits = 2) => {
  if (!Number.isFinite(p) || p <= 0) return '0%';
  const v = p * 100;
  if (v < 0.01) return '<0.01%';
  if (v >= 99.995) return '100%';
  return `${v.toFixed(digits)}%`;
};

const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const c of children.filter(Boolean)) node.append(c);
  return node;
};

const $ = (id) => document.getElementById(id);

// ---------- 表单初始化 ----------

const itemSelect = $('item');
const groups = new Map();
for (const item of ITEMS) {
  if (!groups.has(item.group)) {
    const g = el('optgroup', { label: item.group });
    groups.set(item.group, g);
    itemSelect.append(g);
  }
  groups.get(item.group).append(
    el('option', { value: item.id, text: `${item.zh}` }),
  );
}
itemSelect.value = 'diamond_pickaxe';

$('version-line').textContent = `Minecraft Java ${MC_VERSION} · 附魔表随数据包更新`;

const store = {
  load() {
    try {
      return JSON.parse(localStorage.getItem('mc-enchant-predict') ?? '{}');
    } catch {
      return {};
    }
  },
  save(data) {
    try {
      localStorage.setItem('mc-enchant-predict', JSON.stringify(data));
    } catch {
      /* 隐私模式下写不进去，忽略 */
    }
  },
};
const saved = store.load();
if (saved.item && ITEMS.some((i) => i.id === saved.item)) itemSelect.value = saved.item;
if (Number.isFinite(saved.xp)) $('xp').value = saved.xp;
if (Number.isFinite(saved.cost)) $('cost').value = saved.cost;
if (Number.isFinite(saved.shelves)) $('shelves').value = saved.shelves;
$('shelves-out').textContent = $('shelves').value;

const itemHint = $('item-hint');
const updateItemHint = () => {
  const id = itemSelect.value;
  const item = ITEMS.find((i) => i.id === id);
  const list = possibleEnchantments(id);
  itemHint.textContent = isBook(id)
    ? `附魔性 ${item?.e ?? 1} · 书对全部附魔开放，抽出多个时只保留一部分`
    : `附魔性 ${item?.e ?? 1} · 该物品一类共 ${list.length} 种附魔可出`;
};

// ---------- 提示附魔 ----------

const clueSelect = $('clue');
const clueLevel = $('clue-level');

const refreshClue = () => {
  const id = itemSelect.value;
  const prev = clueSelect.value;
  clueSelect.innerHTML = '';
  clueSelect.append(el('option', { value: '', text: '不知道 / 不填' }));
  for (const e of possibleEnchantments(id)) {
    clueSelect.append(el('option', { value: e.id, text: `${e.zh}（最高 ${roman(e.max)}）` }));
  }
  if (prev && [...clueSelect.options].some((o) => o.value === prev)) clueSelect.value = prev;
  refreshClueLevels();
};

const refreshClueLevels = () => {
  const id = clueSelect.value;
  clueLevel.innerHTML = '';
  if (!id) {
    clueLevel.append(el('option', { value: '', text: '—' }));
    clueLevel.disabled = true;
    return;
  }
  clueLevel.disabled = false;
  const max = ENCHANTMENTS[id].max;
  for (let lvl = 1; lvl <= max; lvl++) {
    clueLevel.append(el('option', { value: String(lvl), text: `${roman(lvl)} 级` }));
  }
  clueLevel.value = String(max);
};

// ---------- 书架反查 ----------

const shelves = $('shelves');
const slots = $('slot-buttons');

const refreshSlots = () => {
  const b = Number(shelves.value);
  $('shelves-out').textContent = b;
  slots.innerHTML = '';
  const names = ['上界槽', '中界槽', '下界槽'];
  for (let slot = 0; slot < 3; slot++) {
    const [lo, hi] = slotCostRange(b, slot);
    slots.append(
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            $('cost').value = hi;
            $('status').textContent = `已填入${names[slot]}等级 ${hi}`;
          },
        },
        el('span', { text: `${names[slot]}（需 ${slot + 1} 个青金石）` }),
        el('span', { class: 'range', text: lo === hi ? `${lo} 级` : `${lo}–${hi} 级` }),
      ),
    );
  }
};

itemSelect.addEventListener('change', () => {
  updateItemHint();
  refreshClue();
  store.save({ ...store.load(), item: itemSelect.value });
});
shelves.addEventListener('input', refreshSlots);
clueSelect.addEventListener('change', refreshClueLevels);
$('xp').addEventListener('change', () => store.save({ ...store.load(), xp: Number($('xp').value) }));
$('cost').addEventListener('change', () => store.save({ ...store.load(), cost: Number($('cost').value) }));
shelves.addEventListener('change', () => store.save({ ...store.load(), shelves: Number(shelves.value) }));

refreshSlots();
updateItemHint();
refreshClue();

// ---------- 计算 ----------

let worker = null;
let workerBroken = false;
const results = $('results');

const getWorker = () => {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onerror = () => {
      workerBroken = true;
      worker = null;
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
};

const runInline = async (payload, onProgress) => {
  const { simulate } = await import('./simulate.js');
  return simulate({
    ...payload,
    onProgress,
    yieldToHost: () => new Promise((r) => setTimeout(r, 0)),
  });
};

const runSimulation = (payload, onProgress) =>
  new Promise((resolve, reject) => {
    const w = getWorker();
    if (!w) {
      runInline(payload, onProgress)
        .then((r) => resolve({ ...r, type: 'done' }))
        .catch(reject);
      return;
    }
    const onMessage = (e) => {
      if (e.data.type === 'progress') onProgress(e.data.done, e.data.samples);
      else if (e.data.type === 'done') {
        w.removeEventListener('message', onMessage);
        resolve(e.data);
      }
    };
    w.addEventListener('message', onMessage);
    const onErr = (err) => {
      w.removeEventListener('error', onErr);
      w.removeEventListener('message', onMessage);
      workerBroken = true;
      worker = null;
      runInline(payload, onProgress).then((r) => resolve({ ...r, type: 'done' })).catch(reject);
      void err;
    };
    w.addEventListener('error', onErr);
    w.postMessage(payload);
  });

// ---------- 渲染 ----------

const renderVerdict = (data, cfg) => {
  const need = cfg.cost;
  const xp = cfg.xp;
  const enough = xp >= need;
  const stats = [
    { k: '附魔档次', v: `${need} 级` },
    {
      k: '当前经验',
      v: enough ? `${xp} 级 ✓` : `${xp} 级（差 ${need - xp} 级）`,
      tone: enough ? 'ok' : 'bad',
    },
    { k: '期望附魔条数', v: data.expectedCount.toFixed(2) },
    { k: '有效取样', v: data.matches.toLocaleString('zh-CN') },
  ];

  const cards = el('div', { class: 'verdict-grid' });
  for (const s of stats) {
    cards.append(
      el(
        'div',
        { class: `stat ${s.tone ?? ''}` },
        el('div', { class: 'k', text: s.k }),
        el('div', { class: 'v', text: s.v }),
      ),
    );
  }

  const wrap = el('section', { class: 'card' }, el('h2', { text: '结论' }), cards);

  if (!enough) {
    wrap.append(
      el('p', {
        class: 'note',
        html: `你还差 <b>${need - xp}</b> 级才能用这一档。下面的概率是「假设你能点下去」时的结果，可以先攒级再回来。`,
      }),
    );
  }
  if (cfg.clue) {
    const base = data.clueBaseRate ?? 0;
    wrap.append(
      el('p', {
        class: 'note',
        html: `你给了提示附魔 <b>${zhOf(cfg.clue.id)} ${roman(cfg.clue.lvl)}</b>：它在无提示时出现率是 <b>${pct(base)}</b>，
               现在的结果只统计包含它的那部分（占全部可能的 ${pct(base)}），所以下面的概率都是条件概率。`,
      }),
    );
  } else if (data.emptyOutcome > 0.001) {
    wrap.append(
      el('p', {
        class: 'note',
        html: `有 <b>${pct(data.emptyOutcome)}</b> 的情况一个附魔都抽不到（成本落在所有附魔区间之外）。`,
      }),
    );
  }
  return wrap;
};

const renderOutcomes = (data) => {
  const card = el('section', { class: 'card' }, el('h2', { text: '最可能的完整结果' }));
  if (!data.outcomes.length) {
    card.append(el('p', { class: 'hint', text: '没有匹配的结果，可能这一档给了个空结果。' }));
    return card;
  }
  const max = data.outcomes[0].p;
  const list = el('ol', { class: 'outcomes' });
  for (const o of data.outcomes.slice(0, 12)) {
    const chips = el('div', { class: 'chips' });
    const sorted = [...o.list].sort((a, b) => b.lvl - a.lvl || zhOf(a.id).localeCompare(zhOf(b.id), 'zh'));
    for (const e of sorted) {
      chips.append(
        el('span', { class: 'chip' }, el('b', { text: zhOf(e.id) }), document.createTextNode(` ${roman(e.lvl)}`)),
      );
    }
    list.append(
      el(
        'li',
        {},
        chips,
        el('span', { class: 'pct', text: pct(o.p) }),
        el('div', { class: 'bar' }, el('i', { style: `width:${Math.max(2, (o.p / max) * 100).toFixed(1)}%` })),
      ),
    );
  }
  card.append(list);
  if (data.outcomes.length > 12) {
    card.append(el('p', { class: 'hint', text: `仅显示最可能的 12 组，共统计到 ${data.outcomes.length} 组不同的结果。` }));
  }
  return card;
};

const renderMarginals = (data) => {
  const card = el('section', { class: 'card' }, el('h2', { text: '单个附魔的出现概率' }));
  if (!data.marginals.length) return card;

  const table = el('table', { class: 'grid' });
  table.append(
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { text: '附魔' }),
        el('th', { text: '出现概率' }),
        el('th', { text: '平均次数' }),
        el('th', { text: '等级分布' }),
      ),
    ),
  );
  const body = el('tbody');
  const top = data.marginals[0].p;
  for (const m of data.marginals) {
    const levelHtml = m.levels
      .map((l) => `${roman(l.lvl)} ${pct(l.p, 1)}`)
      .join(' · ');
    body.append(
      el(
        'tr',
        {},
        el('td', {}, el('span', { class: 'mini' }, el('i', { style: `width:${Math.max(2, (m.p / top) * 100).toFixed(0)}%` })), document.createTextNode(zhOf(m.id))),
        el('td', { class: 'num', text: pct(m.p) }),
        el('td', { class: 'num', text: m.p > 0 ? `${(1 / m.p).toFixed(1)} 次` : '—' }),
        el('td', { class: 'levels', text: levelHtml }),
      ),
    );
  }
  table.append(body);
  card.append(table);

  const best = data.marginals[0];
  card.append(
    el('p', {
      class: 'note',
      html: `最值得期待的是 <b>${zhOf(best.id)}</b>：单次 ${pct(best.p)}，平均 <b>${(1 / best.p).toFixed(1)}</b> 次能遇到一次；
             想 95% 拿到它大约要刷 <b>${Math.ceil(Math.log(0.05) / Math.log(1 - best.p))}</b> 次。`,
    }),
  );
  return card;
};

const renderAbout = () => {
  const d = el('details', { class: 'about' });
  d.append(el('summary', { text: '算法与数据说明' }));
  d.append(
    el('div', {
      html: `
      <ul>
        <li>候选池：<code>#minecraft:in_enchanting_table</code>（26.x 下等同 <code>#non_treasure</code>，36 个附魔）。</li>
        <li>附魔成本：<code>eCost = round((档次 + 1 + randInt(附魔性/4) + randInt(附魔性/4)) × (1 + randTri(0.15)))</code>。</li>
        <li>候选：成本落在该附魔某一级的 <code>min_cost … max_cost</code> 区间内，取其中最高的一级。</li>
        <li>抽选：按 weight 加权随机，抽中后把自身与互斥附魔移出候选；再以 <code>(eCost+1)/50</code> 的概率继续叠加，之后 <code>eCost</code> 折半。</li>
        <li>附魔书：抽到多个附魔时随机删掉一个。</li>
        <li>种子不可见，所以把 <code>XpSeed</code> 当作 0…2³²−1 上的均匀随机量取样；概率是蒙特卡洛估计，误差约 ±0.2%（20 万次）。</li>
        <li>等级区间与权重来自官方数据包，不是手抄；可执行 <code>node tools/build-data.mjs</code> 重新生成。</li>
      </ul>`,
    }),
  );
  return d;
};

const render = (data, cfg) => {
  results.innerHTML = '';
  results.append(renderVerdict(data, cfg));
  results.append(renderOutcomes(data));
  results.append(renderMarginals(data));
  results.append(renderAbout());
};

// ---------- 提交 ----------

const status = $('status');
const runButton = $('run');

$('form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const itemId = itemSelect.value;
  const cost = Math.max(1, Math.min(80, Number($('cost').value) || 30));
  const xp = Math.max(0, Number($('xp').value) || 0);
  const samples = Number($('samples').value);
  const clueId = clueSelect.value;
  const clue = clueId ? { id: clueId, lvl: Number(clueLevel.value) || 1 } : null;

  $('cost').value = cost;
  $('xp').value = xp;
  store.save({ item: itemId, xp, cost, shelves: Number(shelves.value) });

  runButton.disabled = true;
  status.textContent = '开算…';

  try {
    const data = await runSimulation(
      { itemId, enchantability: enchantabilityOf(itemId), cost, samples, clue },
      (done, total) => {
        status.textContent = `已取样 ${Math.round((done / total) * 100)}%`;
      },
    );
    if (!data.matches) {
      status.textContent = '没有样本符合这一组合';
      results.innerHTML = '';
      const card = el('section', { class: 'card' }, el('h2', { text: '没有可能的结果' }));
      card.append(
        el('p', {
          class: 'note',
          html: `这个档次下抽不到 <b>${clueId ? zhOf(clueId) : '任何附魔'}</b>。检查一下物品、档次，或者这条附魔的等级是不是填高了。`,
        }),
      );
      results.append(card, renderAbout());
      return;
    }
    status.textContent = `完成 · ${data.samples.toLocaleString('zh-CN')} 次取样`;
    render(data, { cost, xp, clue, itemId });
  } catch (err) {
    status.textContent = `出错了：${err?.message ?? err}`;
  } finally {
    runButton.disabled = false;
  }
});

// 首次进入直接给一版结果，省得用户还要点一下
if (!saved.seenIntro) {
  store.save({ ...store.load(), seenIntro: true });
  $('form').requestSubmit();
}
