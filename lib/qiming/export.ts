/**
 * 导出收藏的名字为 Excel。两个字段表：
 *   「收藏的名字」：一行一个名字，姓名、拼音、星级、寓意、出处、最宜时辰、各维度得分、五格、解读正文
 *   「逐字详情」：一字一行，笔画、五行、部首、结构、释义、各生肖判定
 *   「起名背景」：本次起名的条件与背景，方便日后对照
 */
import type { NameCandidate, NamingHistoryEntry } from './types';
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

export function exportSheets(entry: NamingHistoryEntry): Sheet[] {
  const { request: req, result } = entry;
  const favs = new Set(entry.favorites);
  const favCandidates = result.candidates.filter(c => favs.has(c.fullName));
  const explains = entry.explains ?? {};

  const main: Sheet['rows'] = [[
    '姓名', '名字', '拼音', '类型', '星级', '寓意', '出处', '出处原文', '最宜时辰', '八字补益',
    '出处分', '音律分', '生肖分', '八字分', '字形分', '总分', '用字五行', '康熙笔画', '简体笔画',
    '生肖字根判定', '五格', '备注', '解读分析',
  ]];
  const detail: Sheet['rows'] = [['姓名', '字', '读音', '五行', '部首', '结构', '康熙笔画', '简体笔画', '释义', '生肖', '判定', '依据']];
  for (const c of favCandidates) {
    const zodiacJudgement = c.chars
      .map(ch => `${ch.char}：${ch.zodiac.map(z => `${z.zodiac}${VERDICT_NOTE[z.verdict] ?? z.verdict}`).join('、')}`)
      .join('；') || '未填预产期';
    main.push([
      c.fullName, c.name, c.pinyin, TAG_LABEL[c.tag], stars(c.stars), { v: c.meaning, wrap: true },
      c.source ? `${c.source.collection}·${c.source.title}${c.source.author ? `·${c.source.author}` : ''}` : '无',
      c.source ? { v: c.source.text, wrap: true } : '',
      hoursCell(c), c.scores.bazi === null ? '未计' : c.scores.bazi,
      c.scores.source, c.scores.phonetics, c.scores.zodiac, c.scores.bazi ?? '未计', c.scores.shape, c.scores.total,
      c.chars.map(ch => ch.wx).join(''), c.chars.map(ch => ch.kx).join('、'), c.chars.map(ch => ch.bs).join('、'),
      { v: zodiacJudgement, wrap: true }, { v: wugeCell(c), wrap: true },
      { v: c.notes.join('；') || '无', wrap: true },
      { v: explains[c.fullName]?.replace(/\*\*/g, '') ?? '（未生成）', wrap: true },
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

  const bg: Sheet['rows'] = [[
    '姓氏', '宝宝性别', '预产期开始', '预产期结束', '生肖', '喜用神（按时辰）', '爸爸生肖', '妈妈生肖', '与爸爸', '与妈妈',
    '风格', '字数', '避讳字', '字辈', '已有子女', '五格', '起名时间', '父母命盘取意',
  ]];
  const gender = req.gender === 'boy' ? '男孩' : req.gender === 'girl' ? '女孩' : '未知';
  const parents = result.context.parents;
  const byShichen = result.context.bazi?.byShichen.map((row, h) => row[0] ? `${SHICHEN_NAMES[h]}时${row[0].wx}` : '').filter(Boolean).join('、') ?? '未填';
  bg.push([
    result.context.surname, gender, dateText(req.dueStart), dateText(req.dueEnd), result.context.zodiacs.join('、') || '未填',
    { v: byShichen, wrap: true },
    parents[0]?.zodiac ?? '—', parents[1]?.zodiac ?? '—',
    parents[0]?.label ?? '—', parents[1]?.label ?? '—',
    req.styles.join('、') || '不限', req.nameLength === 1 ? '单名' : '双名',
    req.avoidChars || '无', req.generationChar || '无', req.siblingNames || '无', req.useWuge ? '开启' : '关闭',
    new Date(entry.savedAt).toLocaleString('zh-CN'), { v: result.parentsNote || '—', wrap: true },
  ]);

  return [
    { name: '收藏的名字', widths: [8, 8, 16, 10, 6, 40, 26, 30, 20, 8, 7, 7, 7, 7, 7, 7, 8, 9, 9, 30, 40, 30, 70], rows: main },
    { name: '逐字详情', widths: [8, 5, 14, 6, 6, 8, 9, 9, 30, 6, 6, 50], rows: detail },
    { name: '起名背景', widths: [6, 8, 12, 12, 8, 50, 9, 9, 8, 8, 16, 6, 10, 6, 12, 6, 18, 60], rows: bg, freezeRows: 0 },
  ];
}

export function exportFilename(entry: NamingHistoryEntry, count: number): string {
  const d = new Date(entry.savedAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${entry.result.context.surname}姓-收藏名字${count}个-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.xlsx`;
}
