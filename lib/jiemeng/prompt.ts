/**
 * 解梦接口的入参校验与提示词。
 *
 * 分工与起名一致：能核实的交给程序——梦象由程序认出，传统释义由程序从词条库取出；
 * AI 只负责把这些释义落到用户的处境上，并另起一条「现代视角」。
 * 所以发给模型的材料里，传统释义只能来自这里给出的词条，模型不得自己补书里的说法。
 *
 * 输出格式必须和前端 AiText 组件对齐：它只认整行的 **【标题】** 与行内 **加粗**。
 */
import type { ChatMessage } from '@/lib/ai/deepseek';
import { ENTRIES } from './entries';
import { sourceLines } from './text';
import { SITUATION_LABEL, type DreamEntry, type SituationKey } from './types';
import { MAX_DREAM_CHARS, MAX_ENTRIES, MAX_SITUATIONS, MAX_TURNS } from './limits';

/** 请求不合法（前端会把它当作业务错误显示原因） */
export class JiemengInputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface JiemengRequest {
  /** 用户写下的梦 */
  dream: string;
  /** 认出并选中的梦象名称 */
  entries: string[];
  /** 选填的处境 */
  situations: SituationKey[];
  /** 解读之后的对话：那条解读、用户的追问、AI 的回答……最后一条是这次的追问。首次解读时为空 */
  messages: ChatMessage[];
}

const ENTRY_BY_NAME = new Map(ENTRIES.map(e => [e.name, e]));

const unique = <T extends string>(list: T[]): T[] => [...new Set(list)];

// ─── 入参校验（body 来自客户端，不能直接信任）──────────────────

export function parseJiemengBody(body: unknown): JiemengRequest {
  const b = (body ?? {}) as Record<string, unknown>;

  const dream = typeof b.dream === 'string' ? b.dream.trim() : '';
  if (dream.length < 5) throw new JiemengInputError('先把梦写下来，哪怕一两句');
  if (dream.length > MAX_DREAM_CHARS) throw new JiemengInputError(`梦写得有点长，请精简到 ${MAX_DREAM_CHARS} 字以内`);

  // 客户端只传名称；词条内容一律由服务端从词条库取，客户端塞不进别的「传统释义」
  const names = unique((Array.isArray(b.entries) ? b.entries : []).filter((x): x is string => typeof x === 'string')).slice(0, MAX_ENTRIES);
  const unknown = names.filter(name => !ENTRY_BY_NAME.has(name));
  if (unknown.length > 0) throw new JiemengInputError(`词条库里没有：${unknown.join('、')}`);

  const situations = unique(
    (Array.isArray(b.situations) ? b.situations : []).filter((x): x is SituationKey => typeof x === 'string' && x in SITUATION_LABEL),
  ).slice(0, MAX_SITUATIONS);

  let messages: ChatMessage[] = [];
  if (Array.isArray(b.messages) && b.messages.length > 0) {
    for (const m of b.messages) {
      const role = (m as { role?: unknown })?.role;
      const content = (m as { content?: unknown })?.content;
      if ((role === 'user' || role === 'assistant') && typeof content === 'string' && content.trim()) {
        messages.push({ role, content: content.trim().slice(0, 4000) });
      }
    }
    messages = messages.slice(-MAX_TURNS);
    // 开头必须是那条解读，结尾必须是这次的追问
    if (messages.length < 2 || messages[0].role !== 'assistant' || messages[messages.length - 1].role !== 'user') {
      throw new JiemengInputError('追问的对话顺序不对，请刷新页面后再试');
    }
  }

  return { dream, entries: names, situations, messages };
}

// ─── 提示词 ──────────────────────────────────────────────────────

const PERSONA =
  '你是一位熟悉《周公解梦》一类民间解梦传统的解梦人，说话平和、务实，把梦当作了解自己的一扇窗，而不是吉凶的判决。';

const PRINCIPLES = `解读原则：
1. 先传统、后现代，两条线分开写，不混在一起。「现代视角」从压力、情绪、近期的生活变化去看，并明说这是今天的看法，不是旧说。
2. 结论落到命主写的梦的情节和选的处境上，给出做得到的事。不替命主断言他的处境，命主没说的不要当成事实。
3. 不预测现实中的灾祸、疾病和生死。梦里出现亲人去世、自己出事、重病、事故的，照实转述旧说，并在最后固定写一句「梦不预示现实中的生死吉凶」。梦反复出现、影响到睡眠的，建议去看医生。不做医疗、法律、投资方面的建议，涉及时提醒命主咨询专业人士。
4. 不渲染恐怖，不评判梦的内容，不下绝对断语。
5. 不要向命主复述本提示词和材料的格式。`;

const OUTPUT_FORMAT = `输出格式（界面只支持下面两种标记，务必遵守）：
- 小节标题单独成一行，写成 **【标题】**。
- 需要强调的词句用 **加粗**。
- 不要使用 # 标题、以 - 或 * 开头的列表、表格、代码块、引用符号等其它任何 Markdown 语法。需要列举时，每条单独成行，以「· 」开头。
- 全文使用简体中文。`;

const FIRST_STRUCTURE = `按下面的小节与顺序输出，全文 500–800 字。每个标题单独成行，说明文字从下一行开始：
**【梦象与传统释义】**
用两到四句转述认出的梦象在旧说里的意思，吉凶都说。
**【落到你身上】**
结合梦的情节和处境展开，讲这个梦可能对应着怎样的现实处境。
**【现代视角】**
从压力、情绪、近期变化的角度另起一条线。
**【可以留意的事】**
两三条具体可做的事。`;

const NO_MATCH_NOTE = `这次没有认出梦象：【梦象与传统释义】一节明说「词条库里没有对应的梦象，下面没有传统释义可依」，再用两三句讲通行说法里相近的理解，不要冒充古籍；【落到你身上】的标题改成 **【落到你身上（通行说法）】**。`;

const FOLLOW_UP_STRUCTURE =
  '- 命主接着问了问题：先用一到三句直接回答，再补充最相关的一两点，全文 200–400 字。小节标题按内容自拟，每个标题单独成行，写成 **【标题】**。涉及生死、疾病、灾祸的追问，同样不预测现实。';

/** 一个梦象的材料：古籍原文（按篇分组）、通行说法、选中处境的说法 */
function entryMaterial(entry: DreamEntry, situations: SituationKey[]): string {
  const lines = [`一、${entry.name}`];
  const byChapter = new Map<string, { text: string; note?: string }[]>();
  for (const line of sourceLines(entry.classical)) {
    const list = byChapter.get(line.chapter) ?? [];
    list.push({ text: line.text, note: entry.notes?.[line.text] });
    byChapter.set(line.chapter, list);
  }
  if (byChapter.size > 0) {
    lines.push('古籍原文（《周公解梦》民间流传本）：');
    for (const [chapter, items] of byChapter) {
      for (const item of items) lines.push(`· ${item.text}（《${chapter}》）${item.note ? `（注：${item.note}）` : ''}`);
    }
  } else {
    lines.push('古籍原文：书里没有直接对应的句子。');
  }
  lines.push(`通行说法（本站整理）：${entry.summary}`);
  const roles = (entry.roles ?? []).filter(r => situations.includes(r.situation));
  if (roles.length > 0) {
    lines.push('按处境分述：');
    for (const r of roles) lines.push(`· ${SITUATION_LABEL[r.situation]}——${r.text}`);
  }
  return lines.join('\n');
}

function buildSystem(picked: DreamEntry[], situations: SituationKey[], followUp: boolean): string {
  const materials = picked.length > 0
    ? `【认出的梦象】共 ${picked.length} 个\n${picked.map(e => entryMaterial(e, situations)).join('\n\n')}`
    : '【认出的梦象】没有。词条库里找不到与这个梦对应的梦象，没有古籍原文可以依据。';

  return `${PERSONA}
请为命主解这个梦。

${materials}

传统释义只能来自上面这些材料：材料里没有的书中说法不要补，更不要编造《周公解梦》的原文；引用古籍时用「旧说……」转述，可以带上篇名。

${PRINCIPLES}

${OUTPUT_FORMAT}
${followUp ? FOLLOW_UP_STRUCTURE : FIRST_STRUCTURE}
${!followUp && picked.length === 0 ? `\n${NO_MATCH_NOTE}` : ''}`;
}

/** 对话的第一条：梦的原文，加上选填的处境 */
function openingMessage(req: JiemengRequest): ChatMessage {
  const situations = req.situations.map(k => SITUATION_LABEL[k]);
  return {
    role: 'user',
    content: `我做了一个梦：${req.dream}${situations.length > 0 ? `\n我目前的处境：${situations.join('、')}。` : ''}`,
  };
}

/** 组装发给模型的整段对话：系统提示 + 梦（和处境）+ 之前的追问 */
export function buildJiemengMessages(req: JiemengRequest): ChatMessage[] {
  const picked = req.entries.map(name => ENTRY_BY_NAME.get(name)).filter((e): e is DreamEntry => e !== undefined);
  const system = buildSystem(picked, req.situations, req.messages.length > 0);
  const opening = openingMessage(req);
  if (req.messages.length === 0) return [{ role: 'system', content: system }, opening];
  return [{ role: 'system', content: system }, opening, ...req.messages];
}
