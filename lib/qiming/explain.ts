/**
 * 单个名字的解读分析：提示词组装与返回解析。
 *
 * 分工同起名：程序先用 scanName 把这个名字的全部事实算好（字义、五行、出处、音律、字形、
 * 五格、生肖判定、喜用神补益、父母命盘气质），AI 只在这些事实之上写文章，不自行编造数据。
 */
import type { ChatMessage } from '@/lib/ai/deepseek';
import { CORPUS } from './data/corpus.generated';
import type { NamingContext, NameCandidate } from './types';

const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/** 从语料里找出处所在篇目的全部已收录句子，给模型讲原文背景用 */
function siblingLines(c: NameCandidate): string[] {
  if (!c.source) return [];
  return CORPUS.filter(l => l.collection === c.source!.collection && l.title === c.source!.title).map(l => l.text);
}

export function buildExplainMessages(ctx: NamingContext, c: NameCandidate): ChatMessage[] {
  const { req } = ctx;
  const facts: string[] = [];
  facts.push(`【姓名】${c.fullName}（${c.pinyin}）　性别取向：${c.tag === 'boy' ? '男孩名' : c.tag === 'girl' ? '女孩名' : '男女通用'}`);
  facts.push(`【起名时的寓意（AI 所写）】${c.meaning}`);
  if (req.generationChar) facts.push(`【字辈】${req.generationChar}（固定在名的第一位）`);
  if (ctx.avoidChars.size) facts.push(`【避讳字】${Array.from(ctx.avoidChars).join('')}`);

  // 逐字事实
  facts.push('【逐字事实】');
  for (const ch of c.chars) {
    const zod = ch.zodiac.map(z => `${z.zodiac}：${z.verdict}${z.reasons.length ? `（${z.reasons.join('；')}）` : ''}`).join('；') || '未提供生肖';
    facts.push(
      `${ch.char}：读音 ${ch.pinyin}${ch.isPolyphonic ? '（多音字）' : ''}；五行 ${ch.wx}；部首 ${ch.rad}；结构 ${ch.st || '未收录'}；` +
      `康熙笔画 ${ch.kx}；简体笔画 ${ch.bs}；字典释义：${ch.def || '（无）'}；生肖字根：${zod}`,
    );
  }

  // 出处
  if (c.source) {
    const s = c.source;
    facts.push(`【出处】${s.collection}·${s.title}${s.author ? `·${s.author}` : ''}：「${s.text}」（${s.match === 'contiguous' ? '名字两字连着出自此句' : '名字各字均见于此句'}）`);
    const sib = siblingLines(c);
    if (sib.length > 1) facts.push(`【该篇其它已收录句】${sib.filter(t => t !== s.text).join('　')}`);
  } else {
    facts.push('【出处】没有可核实的出处，不要编造任何诗文来源。');
  }

  // 音律、字形、五格
  const phNotes = c.notes.filter(n => /声|韵|调|多音/.test(n));
  // 相邻两字同调会扣分却不写备注：扣了分就要说清是为什么
  facts.push(`【音律】得分 ${c.scores.phonetics}（满分 100；扣分原因：${phNotes.length ? phNotes.join('；') : c.scores.phonetics < 100 ? '相邻两字声调相同，读来略平' : '无'}）`);
  facts.push(`【字形】得分 ${c.scores.shape}（${c.notes.filter(n => /画|结构|笔画/.test(n)).join('；') || '结构匀称'}）`);
  if (c.wuge) {
    const g = c.wuge;
    facts.push(`【五格（康熙笔画）】天格 ${g.grids.tian}（${g.levels.tian}）　人格 ${g.grids.ren}（${g.levels.ren}）　地格 ${g.grids.di}（${g.levels.di}）　外格 ${g.grids.wai}（${g.levels.wai}）　总格 ${g.grids.zong}（${g.levels.zong}）　三才 ${g.sancai.combo}（${g.sancai.level}）`);
  }

  // 宝宝与家庭
  if (ctx.zodiacs.length) facts.push(`【宝宝生肖】${ctx.zodiacs.join('、')}（按预产期范围推算）`);
  if (ctx.bazi) {
    const top = ctx.bazi.top.slice(0, 2).map(t => `${t.wx}（约 ${Math.round(t.share * 100)}% 的时辰位）`).join('、');
    const nameWx = c.chars.map(ch => ch.wx).join('');
    const hours = c.bestHours && c.bestHours.hours.length
      ? `这个名字最宜的出生时辰：${c.bestHours.hours.map(h => SHICHEN[h] + '时').join('、')}（在该时辰补益最大）${c.bestHours.second.length ? `；次宜 ${c.bestHours.second.map(h => SHICHEN[h] + '时').join('、')}` : ''}`
      : c.bestHours ? '这个名字在各时辰的补益差别不大，没有特别宜的时辰' : '';
    facts.push(`【八字喜用神（简化估算，仅供参考）】范围内每天 × 十二时辰逐个推算，整体最常见：${top}；这个名字用字的五行为 ${nameWx}。${hours}`);
  }
  for (const p of ctx.parents) {
    if (p.zodiac) facts.push(`【${p.parent}】属${p.zodiac}，与宝宝${p.label}${p.text ? `（${p.text}）` : ''}`);
  }
  if (ctx.parentsChartText) facts.push(`【父母命盘（命宫 / 福德宫 / 子女宫）】\n${ctx.parentsChartText}`);

  const system = `你是一位精通紫微斗数与传统起名的起名师，师承倪海厦《天纪》对姓名的看法：名字的价值在于意义与呼应，不在笔画数。倪师讲「取神」：以诸葛亮为例，名「亮」为太过、字「孔明」为不及，合取其中道——名字的精神在于意义之间是否相称、是否守中。

现在要为一个已经选定的名字写一篇解读分析。下面给出的是程序已经算好的事实，你只能在这些事实之上展开，不得自行编造字义、五行、笔画、出处或诗文；事实里没有的，就说没有，不要猜。

按下面四个小节写，每个小节标题单独成行，写成 **【标题】**：
**【名字的神】** 两字各自的字义与在名中承担的角色，它们之间怎样呼应、取意是否守中。这是全文的重点，写深一些。
**【与家庭的联系】** 结合父母命盘的气质、宝宝的生肖与喜用神，说这个名字对这个家庭意味着什么。用生活语言，不复述星曜名词。
**【出处讲解】** 有出处时讲原句的背景与愿意、为什么从这里取字合适；没有出处时这一节写一句话说明「此名不取自诗文，取意自造」即可。
**【音与形】** 用两三句话说明读起来顺不顺、写出来匀不匀，指出需要注意的地方（多音字、声调平直等）。

要求：全文 500–800 字；语气平和务实，不下绝对断语，不渲染吉凶；不用 # 标题、列表、表格等其它 Markdown 语法，只用 **【标题】** 与 **加粗**；全篇简体中文。`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: facts.join('\n') },
  ];
}
