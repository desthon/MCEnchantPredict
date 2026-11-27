#!/usr/bin/env node
/**
 * 从 misode/mcmeta 的 Minecraft 数据包导出附魔台可用的附魔表 + 常用物品表。
 *
 *   node tools/build-data.mjs                 # 默认 MC 26.3
 *   node tools/build-data.mjs 26.4-pre-1      # 指定版本
 *
 * 数据来源：https://github.com/misode/mcmeta （由 Mojang 数据包自动生成）
 *   <ver>-data-json/data/minecraft/enchantment/*.json
 *   <ver>-data-json/data/minecraft/tags/{enchantment,item}/*.json
 *   assets-json/assets/minecraft/lang/zh_cn.json
 *
 * 输出：assets/data.js
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const VERSION = process.argv[2] || '26.3';
const REF_DATA = `${VERSION}-data-json`;
const RAW = 'https://raw.githubusercontent.com/misode/mcmeta';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'assets', 'data.js');

/** 物品附魔性（26.x，见 wiki「Enchantment cost」表）。数据包里没有这项，只能写死。 */
const MATERIAL_ENCHANTABILITY = {
  wooden: 15, stone: 5, copper: 13, iron: 14, golden: 22, diamond: 10, netherite: 15,
};
const ARMOR_ENCHANTABILITY = {
  leather: 15, chainmail: 12, copper: 8, iron: 9, golden: 25, diamond: 10, netherite: 15,
};
const FIXED_ENCHANTABILITY = {
  book: 1, bow: 1, crossbow: 1, fishing_rod: 1, trident: 1, mace: 15,
  elytra: 1, shears: 1, turtle_helmet: 9,
};

/** 前台要展示的物品，按组排列；不在这份清单里的物品一律不显示。 */
const GROUPS = [
  { group: '剑', items: ['wooden', 'stone', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_sword`) },
  { group: '斧', items: ['wooden', 'stone', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_axe`) },
  { group: '镐', items: ['wooden', 'stone', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_pickaxe`) },
  { group: '锹', items: ['wooden', 'stone', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_shovel`) },
  { group: '锄', items: ['wooden', 'stone', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_hoe`) },
  { group: '头盔', items: ['leather', 'chainmail', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_helmet`).concat(['turtle_helmet']) },
  { group: '胸甲', items: ['leather', 'chainmail', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_chestplate`) },
  { group: '护腿', items: ['leather', 'chainmail', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_leggings`) },
  { group: '靴子', items: ['leather', 'chainmail', 'copper', 'iron', 'golden', 'diamond', 'netherite'].map((m) => `${m}_boots`) },
  { group: '其它', items: ['bow', 'crossbow', 'trident', 'mace', 'fishing_rod', 'shears', 'elytra', 'book'] },
];

const cache = new Map();
async function fetchJson(path) {
  if (cache.has(path)) return cache.get(path);
  const res = await fetch(`${RAW}/${path}`);
  const json = res.ok ? await res.json() : null;
  cache.set(path, json);
  return json;
}

/** 把 #tag 递归展开成具体 id 集合。 */
async function resolveTag(registry, tagPath, depth = 0) {
  if (depth > 8) return new Set();
  const json = await fetchJson(`${REF_DATA}/data/minecraft/tags/${registry}/${tagPath}.json`);
  const out = new Set();
  for (const raw of json?.values ?? []) {
    const id = typeof raw === 'string' ? raw : raw.id;
    if (id.startsWith('#')) {
      for (const v of await resolveTag(registry, id.slice(1).replace(/^minecraft:/, ''), depth + 1)) {
        out.add(v);
      }
    } else {
      out.add(id.replace(/^minecraft:/, ''));
    }
  }
  return out;
}

function enchantabilityOf(itemId) {
  if (itemId in FIXED_ENCHANTABILITY) return FIXED_ENCHANTABILITY[itemId];
  for (const [mat, value] of Object.entries(ARMOR_ENCHANTABILITY)) {
    if (itemId.startsWith(`${mat}_`) && /_(helmet|chestplate|leggings|boots)$/.test(itemId)) return value;
  }
  for (const [mat, value] of Object.entries(MATERIAL_ENCHANTABILITY)) {
    if (itemId.startsWith(`${mat}_`)) return value;
  }
  return 1;
}

const main = async () => {
  const lang = await fetchJson('assets-json/assets/minecraft/lang/zh_cn.json');

  // 附魔台候选池 = #minecraft:in_enchanting_table（26.x 起从 #non_treasure 改名引用）
  const tablePool = await resolveTag('enchantment', 'in_enchanting_table');
  // raw.githubusercontent 不支持目录列表，这里走 GitHub API 拿文件清单
  const dirRes = await fetch(
    `https://api.github.com/repos/misode/mcmeta/contents/data/minecraft/enchantment?ref=${REF_DATA}`,
    { headers: { 'User-Agent': 'MCEnchantPredict-build' } },
  );
  const list = dirRes.ok ? await dirRes.json() : null;
  if (!Array.isArray(list)) throw new Error(`拿不到附魔目录（${dirRes.status}），检查版本号`);

  const enchantments = {};
  for (const entry of list) {
    const id = entry.name.replace(/\.json$/, '');
    const def = await fetchJson(`${REF_DATA}/data/minecraft/enchantment/${entry.name}`);
    if (!def) continue;

    let items = [];
    const primary = def.primary_items ?? def.supported_items;
    const refs = typeof primary === 'string' ? [primary] : (primary ?? []);
    for (const ref of refs) {
      if (typeof ref === 'string' && ref.startsWith('#')) {
        for (const v of await resolveTag('item', ref.slice(1).replace(/^minecraft:/, ''))) items.push(v);
      } else {
        items.push(String(ref).replace(/^minecraft:/, ''));
      }
    }

    let exclusive = [];
    const excl = def.exclusive_set;
    if (typeof excl === 'string') {
      if (excl.startsWith('#')) {
        exclusive = [...(await resolveTag('enchantment', excl.slice(1).replace(/^minecraft:/, '')))];
      } else {
        exclusive = [excl.replace(/^minecraft:/, '')];
      }
    }

    enchantments[id] = {
      zh: lang[`enchantment.minecraft.${id}`] ?? id,
      w: def.weight ?? 1,
      max: def.max_level ?? 1,
      minBase: def.min_cost?.base ?? 1,
      minPer: def.min_cost?.per_level_above_first ?? 0,
      maxBase: def.max_cost?.base ?? 1,
      maxPer: def.max_cost?.per_level_above_first ?? 0,
      exclusive,
      table: tablePool.has(id),
      items: [...new Set(items)].sort(),
    };
  }

  const items = [];
  for (const { group, items: ids } of GROUPS) {
    for (const id of ids) {
      // 书对所有附魔都是 primary item（游戏里写死），数据包里查不到，单独放行
      const usable = id === 'book'
        || Object.values(enchantments).some((e) => e.table && e.items.includes(id));
      if (!usable) continue;
      items.push({
        id,
        zh: lang[`item.minecraft.${id}`] ?? id,
        e: enchantabilityOf(id),
        group,
      });
    }
  }

  const banner = `// 由 tools/build-data.mjs 生成，勿手改。数据源：misode/mcmeta ${VERSION}\n`;
  const body = [
    banner,
    `export const MC_VERSION = ${JSON.stringify(VERSION)};`,
    '',
    'export const ENCHANTMENTS = ' + JSON.stringify(enchantments, null, 0) + ';',
    '',
    'export const ITEMS = ' + JSON.stringify(items, null, 0) + ';',
    '',
  ].join('\n');

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, body, 'utf8');

  const tableCount = Object.values(enchantments).filter((e) => e.table).length;
  console.log(`MC ${VERSION}: ${Object.keys(enchantments).length} 个附魔（可用附魔台 ${tableCount}），${items.length} 个物品 -> ${OUT}`);
  console.log(`  bytes=${body.length}`);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
