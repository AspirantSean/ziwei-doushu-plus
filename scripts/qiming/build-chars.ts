/**
 * 生成字库与五格表：
 *   lib/qiming/data/chars.generated.ts        字库（约 1200 个起名用字 + 常见姓氏用字）
 *   lib/qiming/data/wuge-tables.generated.ts  81 数理、三才 125 组的吉凶
 *
 * 数据来源（都是 MIT）：
 *   shunshi-kangxi-core@0.1.1   康熙笔画、简体笔画、五行、部首、字形结构、释义
 *   shunshi-naming-core@0.1.0   每个字经部件拆解后命中的字根；81 数理与三才吉凶
 *   pinyin-pro                  读音（多音字全收）、声调、声母、韵母
 *
 * 口径（已与产品方确认）：
 *   · 字的五行直接采用康熙字典引擎的归类，五行为空的字不收；
 *   · 名字用字取自 naming-chars.txt（人工精选），姓氏用字取自 surname-chars.txt。
 *
 * 用法：npx tsx scripts/qiming/build-chars.ts（或 npm run qiming:build）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import { charDetail } from 'shunshi-kangxi-core';
import { rootsOf, sancai, shuliLevel } from 'shunshi-naming-core';
import type { CharData, CharReading } from '../../lib/qiming/types';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '..', '..', 'lib', 'qiming', 'data');

/** 读一个选字表：去掉注释行，返回去重后的单个汉字 */
function charsFromFile(name: string): string[] {
  const set = new Set<string>();
  const lines = readFileSync(join(HERE, name), 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
  for (const line of lines) for (const ch of line.replace(/\s+/g, '')) set.add(ch);
  return Array.from(set);
}

/** 去掉声调符号：ǐ → i 、ā → a 、ü 保持 */
function stripTone(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u032f]/g, '').replace(/ü/g, 'v');
}

/**
 * 一个字的全部读音（多音字全收，第一个为姓名中的常用读法）。
 * 用 pinyin-pro 的 all 模式一次拿齐 initial / final / num —— 它是给汉字注音的，
 * 不能拿它对拉丁字母再调一次来拆声母韵母（那样只会得到空串）。
 * 韵母去掉声调符号后才是真正的韵母，叠韵判断用得上。
 */
function readings(ch: string): CharReading[] {
  const all = pinyin(ch, { type: 'all', multiple: true }) as {
    pinyin: string; initial: string; final: string; num: number; isZh: boolean;
  }[];
  const seen = new Set<string>();
  const out: CharReading[] = [];
  for (const r of all) {
    if (!r.isZh || !r.pinyin || seen.has(r.pinyin)) continue;
    seen.add(r.pinyin);
    out.push({
      py: r.pinyin.toLowerCase(),
      plain: stripTone(r.pinyin).toLowerCase(),
      tone: typeof r.num === 'number' ? r.num : 0,
      initial: (r.initial ?? '').toLowerCase(),
      final: stripTone(r.final ?? '').toLowerCase(),
    });
  }
  return out;
}

/** 释义只留前两条、每条不超过 20 字，够 AI 和详情页用 */
function briefDefinition(text: string | null): string {
  if (!text) return '';
  const senses = text.split(/[；。\n]/).map(s => s.trim()).filter(Boolean).slice(0, 2);
  return senses.map(s => (s.length > 20 ? s.slice(0, 20) + '…' : s)).join('；');
}

/**
 * 上游字表记录残缺的字，在这里补。只补确定无疑的。
 * 上游把读 fēn / fèn 的 16 个常用字的记录都做残了（缺简体笔画、部首、释义），
 * 落在起名字库里的只有「芬」：艹 3 画 + 分 4 画 = 7 画，部首艹。
 */
const CHARS_FIX: Record<string, Partial<Pick<CharData, 'bs' | 'rad' | 'def'>>> = {
  芬: { bs: 7, rad: '艹', def: '花草的香气' },
};

function main(): void {
  const nameChars = new Set([...charsFromFile('naming-chars.txt'), ...charsFromFile('naming-chars-2.txt')]);
  const surnameChars = new Set(charsFromFile('surname-chars.txt'));
  const all = Array.from(new Set([...nameChars, ...surnameChars]));
  const entries: CharData[] = [];
  const dropped: string[] = [];
  let noRoots = 0;

  for (const ch of all) {
    const d = charDetail(ch);
    if (!d) { dropped.push(`${ch}（不在康熙字表）`); continue; }
    if (!d.五行) { dropped.push(`${ch}（五行为空）`); continue; }
    const fix = CHARS_FIX[ch] ?? {};
    const bs = d.简体笔画 ?? fix.bs;
    const rad = d.部首 || fix.rad || '';
    const def = d.释义 ? briefDefinition(d.释义) : (fix.def ?? '');
    // 必填字段缺一项就不收：宁可少一个字，不把残缺记录写进字库
    const missing: string[] = [];
    if (!Number.isInteger(bs)) missing.push('简体笔画');
    if (!Number.isInteger(d.康熙笔画)) missing.push('康熙笔画');
    if (!rad) missing.push('部首');
    if (!def) missing.push('释义');
    if (missing.length) { dropped.push(`${ch}（记录残缺：缺${missing.join('、')}）`); continue; }
    const roots = rootsOf(ch).join('');
    if (!roots) noRoots++;
    const py = readings(ch);
    if (!py.length || !py[0].plain) { dropped.push(`${ch}（读音缺失）`); continue; }
    entries.push({
      c: ch,
      kx: d.康熙笔画,
      bs: bs as number,
      wx: d.五行,
      rad,
      st: d.结构 ?? '',
      roots,
      def,
      py,
      usage: nameChars.has(ch) && surnameChars.has(ch) ? 'both' : nameChars.has(ch) ? 'name' : 'surname',
    });
  }
  entries.sort((a, b) => a.c.codePointAt(0)! - b.c.codePointAt(0)!);

  const count = (u: CharData['usage']) => entries.filter(e => e.usage === u || (u !== 'surname' && e.usage === 'both')).length;
  const charsFile = `/* eslint-disable */
// 由 scripts/qiming/build-chars.ts 生成，请勿手改；来源与许可见同目录 README.md。
// 生成时间：${new Date().toISOString().slice(0, 10)}
// 共 ${entries.length} 字：可用于名字 ${count('name')}，仅作姓氏 ${entries.filter(e => e.usage === 'surname').length}。
import type { CharData } from '../types';

export const CHARS: Record<string, CharData> = {
${entries.map(e => `  ${JSON.stringify(e.c)}: ${JSON.stringify(e)},`).join('\n')}
};
`;
  writeFileSync(join(DATA, 'chars.generated.ts'), charsFile);

  // 五格表
  const SHULI: Record<number, string> = {};
  for (let n = 1; n <= 81; n++) SHULI[n] = shuliLevel(n);
  const SANCAI: Record<string, string> = {};
  for (const a of [1, 3, 5, 7, 9]) for (const b of [1, 3, 5, 7, 9]) for (const c of [1, 3, 5, 7, 9]) {
    const r = sancai(a, b, c);
    SANCAI[r.combo] = r.level;
  }
  const wugeFile = `/* eslint-disable */
// 由 scripts/qiming/build-chars.ts 生成，请勿手改；来源与许可见同目录 README.md。
// 取自 shunshi-naming-core@0.1.0（MIT）。数理 81 条、三才 ${Object.keys(SANCAI).length} 组。
// 吉凶档位：大吉 / 吉 / 半吉 / 凶 / 大凶

/** 81 数理吉凶，键为 1–81 */
export const SHULI_LEVEL: Record<number, string> = ${JSON.stringify(SHULI)};

/** 三才配置吉凶，键为三个五行字，如「木火土」 */
export const SANCAI_LEVEL: Record<string, string> = ${JSON.stringify(SANCAI)};
`;
  writeFileSync(join(DATA, 'wuge-tables.generated.ts'), wugeFile);

  console.log(`[chars] 写入 ${entries.length} 字：可用于名字 ${count('name')}，仅作姓氏 ${entries.filter(e => e.usage === 'surname').length}；无字根命中 ${noRoots} 字`);
  console.log(`[wuge] 数理 ${Object.keys(SHULI).length} 条，三才 ${Object.keys(SANCAI).length} 组`);
  if (dropped.length) {
    console.log(`\n[dropped] 以下 ${dropped.length} 个字未收录：`);
    console.log(dropped.join('、'));
  }
}

main();
