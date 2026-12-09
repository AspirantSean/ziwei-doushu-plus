/**
 * 导出收藏的名字为 Excel。两个字段表：
 *   「收藏的名字」：一行一个名字，姓名、拼音、星级、寓意、出处、最宜时辰、各维度得分、五格、解读正文
 *   「逐字详情」：一字一行，笔画、五行、部首、结构、释义、各生肖判定
 *   「起名背景」：本次起名的条件与背景，方便日后对照
 */
import type { NameCandidate, NamingHistoryEntry } from './types';
import type { FavoriteName } from './history';
import { SHICHEN_NAMES } from './bazi';
import type { Sheet } from './xlsx';

const TAG_LABEL = { boy: '男孩名', girl: '女孩名', neutral: '男女通用' } as const;
const VERDICT_NOTE: Record<string, string> = { 宜: '宜', 忌: '忌', 参半: '参半', 平: '平', 本命: '本命' };

/** 与卡片上同一口径的时辰文字 */
export function shichenText(hours: number[]): string {
  if (!hours.length) return '';
  const sorted = hours.slice().sort((a, b) => a - b);
  if (sorted.length > 6) {
    const rest = SHICHEN_NAMES.map((_, h) => h).filter(h => !sorted.includes(h));
    return `除${shichenText(rest)}外均可`;
  }
  const runs: [number, number][] = [];
  for (const h of sorted) {
    const last = runs[runs.length - 1];
    if (last && h === last[1] + 1) last[1] = h;
    else runs.push([h, h]);
  }
  return runs.map(([a, b]) => (a === b ? `${SHICHEN_NAMES[a]}时` : `${SHICHEN_NAMES[a]}时–${SHICHEN_NAMES[b]}时`)).join('、');
}

const pct = (n: number | null) => (n === null ? '—' : n >= 85 ? '优' : n >= 65 ? '良' : n >= 45 ? '中' : '弱');
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

function hoursCell(c: NameCandidate): string {
  if (!c.bestHours) return '未填预产期';
  if (!c.bestHours.hours.length) return '各时辰差别不大';
  const main = shichenText(c.bestHours.hours);
  const second = c.bestHours.second.length ? `；次宜 ${shichenText(c.bestHours.second)}` : '';
  return main + second;
}

function wugeCell(c: NameCandidate): string {
  const g = c.wuge;
  if (!g) return '未开启';
  const f = (k: keyof typeof g.grids) => `${g.grids[k]}（${g.levels[k]}）`;
  return `天格 ${f('tian')}　人格 ${f('ren')}　地格 ${f('di')}　外格 ${f('wai')}　总格 ${f('zong')}　三才 ${g.sancai.combo}（${g.sancai.level}）`;
}

function dateText(d: string | undefined): string {
  return d || '未填';
}

/**
 * 导出参数：收藏是全局的，每条自带候选数据、起名请求（来自「名字解读」页的没有）与（可能有的）解读。
 * 解读正文从历史记录里按名字查——起名的存在起名历史上，解读页的在 interpretTexts 里（名字 → 正文）。
 */
export interface ExportInput {
  favorites: FavoriteName[];
  /** 起名的历史记录，用来查解读正文与那次的背景 */
  entries: NamingHistoryEntry[];
  /** 「名字解读」页已生成的解读正文：名字 → 正文 */
  interpretTexts?: Record<string, string>;
}

export function exportSheets(input: ExportInput): Sheet[] {
  const { favorites: favs, entries } = input;
  // 名字 → 解读正文（跨所有历史记录找）
  const explains: Record<string, string> = { ...(input.interpretTexts ?? {}) };
  for (const e of entries) for (const [name, text] of Object.entries(e.explains ?? {})) explains[name] ??= text;

  // 收藏可能来自不同次起名，所以每个名字自带它那次的条件，放在同一行后面
  const main: Sheet['rows'] = [[
    '姓名', '名字', '拼音', '类型', '星级', '寓意', '出处', '出处原文', '最宜时辰', '八字补益',
    '出处分', '音律分', '生肖分', '八字分', '字形分', '总分', '用字五行', '康熙笔画', '简体笔画',
    '生肖字根判定', '五格', '备注', '解读分析',
    '收藏时间', '起名时的预产期', '宝宝生肖', '爸爸生肖', '妈妈生肖', '风格', '字数', '避讳字', '字辈', '五格筛选', '父母命盘取意',
  ]];
  const detail: Sheet['rows'] = [['姓名', '字', '读音', '五行', '部首', '结构', '康熙笔画', '简体笔画', '释义', '生肖', '判定', '依据']];
  const dateText = (d: string | undefined) => d || '未填';

  for (const f of favs) {
    const c = f.candidate;
    const req = f.request;
    // 来自「名字解读」页的收藏：不打分，也没有起名时的条件
    const interpreted = !req;
    const zodiacJudgement = c.chars
      .map(ch => `${ch.char}：${ch.zodiac.map(z => `${z.zodiac}${VERDICT_NOTE[z.verdict] ?? z.verdict}`).join('、')}`)
      .join('；') || '未提供出生信息';
    // 那次起名对应的上下文（生肖、父母关系、取意）从历史记录里找
    const entry = entries.find(e => e.id && e.result.candidates.some(x => x.fullName === c.fullName))
      ?? entries.find(e => e.explains?.[c.fullName] !== undefined);
    const ctx = entry?.result.context;
    main.push([
      c.fullName, c.name, c.pinyin, interpreted ? '名字解读' : TAG_LABEL[c.tag], interpreted ? '不打分' : stars(c.stars), { v: c.meaning, wrap: true },
      c.source ? `${c.source.collection}·${c.source.title}${c.source.author ? `·${c.source.author}` : ''}` : '无',
      c.source ? { v: c.source.text, wrap: true } : '',
      hoursCell(c), c.scores.bazi === null ? '未计' : c.scores.bazi,
      c.scores.source, c.scores.phonetics, c.scores.zodiac, c.scores.bazi ?? '未计', c.scores.shape, interpreted ? '—' : c.scores.total,
      c.chars.map(ch => ch.wx).join(''), c.chars.map(ch => ch.kx).join('、'), c.chars.map(ch => ch.bs).join('、'),
      { v: zodiacJudgement, wrap: true }, { v: wugeCell(c), wrap: true },
      { v: c.notes.join('；') || '无', wrap: true },
      { v: explains[c.fullName]?.replace(/\*\*/g, '') ?? '（未生成）', wrap: true },
      new Date(f.savedAt).toLocaleString('zh-CN'),
      req && (req.dueStart || req.dueEnd) ? `${dateText(req.dueStart)} ~ ${dateText(req.dueEnd)}` : req ? '未填' : '—',
      ctx?.zodiacs.join('、') || (c.chars[0]?.zodiac.map(z => z.zodiac).join('、')) || '—', ctx?.parents[0]?.zodiac || '—', ctx?.parents[1]?.zodiac || '—',
      req ? (req.styles.join('、') || '不限') : '—', req ? (req.nameLength === 1 ? '单名' : '双名') : c.name.length === 1 ? '单名' : '双名',
      req?.avoidChars || '无', req?.generationChar || '无', req?.useWuge ? '开启' : '关闭',
      { v: entry?.result.parentsNote || '—', wrap: true },
    ]);
    for (const ch of c.chars) {
      for (const z of ch.zodiac.length ? ch.zodiac : [{ zodiac: '—', verdict: '平' as const, reasons: ['未填预产期'] }]) {
        detail.push([
          c.fullName, ch.char, ch.pinyin, ch.wx, ch.rad, ch.st || '—', ch.kx, ch.bs, { v: ch.def || '—', wrap: true },
          z.zodiac, VERDICT_NOTE[z.verdict] ?? z.verdict, { v: z.reasons.join('；') || '—', wrap: true },
        ]);
      }
    }
  }

  return [
    { name: '收藏的名字', widths: [8, 8, 16, 10, 6, 40, 26, 30, 20, 8, 7, 7, 7, 7, 7, 7, 8, 9, 9, 30, 40, 30, 70, 18, 24, 8, 8, 8, 14, 6, 10, 6, 8, 60], rows: main },
    { name: '逐字详情', widths: [8, 5, 14, 6, 6, 8, 9, 9, 30, 6, 6, 50], rows: detail },
  ];
}

export function exportFilename(favs: FavoriteName[]): string {
  const d = new Date(favs[0]?.savedAt ?? Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  const surname = favs[0]?.request?.surname ?? Array.from(favs[0]?.fullName ?? '')[0] ?? '';
  return `${surname}姓-收藏名字${favs.length}个-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.xlsx`;
}
