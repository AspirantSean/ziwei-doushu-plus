/**
 * 把 ZiweiChart 序列化成给大模型读的中文文本。
 *
 * 直接把 chart JSON 丢给模型也能用，但 token 多、结构噪声大；这里压成按宫位分行、
 * 带上引擎已判定好的格局，模型只需「读盘」而不用「排盘」。
 *
 * 输入可能来自客户端，字段缺失时按「—」处理，不抛错。
 */
import { STEMS, BRANCHES, SHICHEN, PALACE_NAMES_ORDER } from '@/lib/ziwei/constants';
import { detectPatterns, getMingGongSummary, type Pattern } from '@/lib/ziwei/patterns';
import type { Palace, Star, ZiweiChart } from '@/lib/ziwei/types';

const TYPE_LABEL: Record<Star['type'], string> = {
  major: '主星',
  minor: '辅星',
  lucky: '吉星',
  sha: '煞星',
};
const STAR_TYPE_ORDER: Star['type'][] = ['major', 'minor', 'lucky', 'sha'];

const LEVEL_LABEL: Record<Pattern['level'], string> = {
  excellent: '上格',
  good: '吉格',
  neutral: '平格',
  caution: '需留意',
};

function starText(s: Star): string {
  let t = s.name;
  if (s.brightnessRaw) t += `(${s.brightnessRaw})`;
  if (s.siHua) t += `[化${s.siHua}]`;
  return t;
}

function palaceText(p: Palace): string {
  const marks: string[] = [];
  if (p.isMingGong) marks.push('命宫');
  if (p.isShenGong) marks.push('身宫');
  const head = `${p.name}（${STEMS[p.stem] ?? '?'}${BRANCHES[p.branch] ?? '?'}）`;
  const markText = marks.length ? `${marks.join('·')}　` : '';

  const parts: string[] = [];
  if (p.isEmpty) {
    const borrowed = p.borrowedStars?.length ? p.borrowedStars.join(' ') : '无';
    parts.push(`空宫，借对宫${p.borrowedFromName ?? ''}主星：${borrowed}`);
  }
  const stars = Array.isArray(p.stars) ? p.stars : [];
  for (const type of STAR_TYPE_ORDER) {
    const group = stars.filter(s => s?.type === type);
    if (group.length) parts.push(`${TYPE_LABEL[type]}：${group.map(starText).join(' ')}`);
  }
  if (!parts.length) parts.push('无星曜');

  if (p.selfSihua?.length) {
    parts.push(`宫干自化：${p.selfSihua.map(m => `${m.starName}自化${m.siHua}`).join('、')}`);
  }
  if (Array.isArray(p.daXianAge)) {
    parts.push(`大限 ${p.daXianAge[0]}–${p.daXianAge[1]}岁${p.isCurrentDaXian ? '（当前）' : ''}`);
  }
  return `${head}${markText}：${parts.join('；')}`;
}

/** 按命宫→兄弟→夫妻…的宫位顺序排列；名字对不上的排到最后，保持原顺序 */
function sortPalaces(palaces: Palace[]): Palace[] {
  const rank = (name: string) => {
    const i = PALACE_NAMES_ORDER.indexOf(name);
    return i < 0 ? PALACE_NAMES_ORDER.length : i;
  };
  return palaces
    .map((p, i) => ({ p, key: rank(p.name) * 100 + i }))
    .sort((a, b) => a.key - b.key)
    .map(x => x.p);
}

function patternsText(chart: ZiweiChart): string[] {
  try {
    const patterns = detectPatterns(chart);
    if (!patterns.length) return [];
    return [
      '【已判定格局】',
      ...patterns.map(p => `${p.name}（${LEVEL_LABEL[p.level] ?? p.level}）：${p.description}`),
    ];
  } catch {
    return [];
  }
}

/**
 * @param label 「命主」「甲方」「乙方」等，用于多人合盘时区分
 */
export function chartToText(chart: ZiweiChart, label = '命主'): string {
  const b = chart.birthInfo ?? ({} as ZiweiChart['birthInfo']);
  const l = chart.lunarInfo ?? ({} as ZiweiChart['lunarInfo']);
  const palaces = sortPalaces(Array.isArray(chart.palaces) ? chart.palaces : []);

  const lines: string[] = [];
  lines.push(`【${label}基本盘】`);

  const gender = b.gender === 'female' ? '女命' : b.gender === 'male' ? '男命' : '性别未知';
  const yinYang = chart.yinYangGender ? `（${chart.yinYangGender}）` : '';
  const shichen = SHICHEN[b.hour]?.name ?? '';
  if (b.year && b.month && b.day) {
    lines.push(`${gender}${yinYang}；公历 ${b.year}年${b.month}月${b.day}日 ${shichen}`);
  } else {
    lines.push(`${gender}${yinYang}`);
  }
  if (Number.isInteger(l.yearStem) && Number.isInteger(l.yearBranch)) {
    const leap = l.isLeapMonth ? '闰' : '';
    const lunarMonth = Math.abs(l.lunarMonth ?? 0);
    lines.push(`农历 ${STEMS[l.yearStem]}${BRANCHES[l.yearBranch]}年${leap}${lunarMonth || '?'}月${l.lunarDay ?? '?'}日`);
  }
  if (Array.isArray(l.fourPillars) && l.fourPillars.length === 4) {
    lines.push(`节气四柱：${l.fourPillars.join('　')}`);
  }
  lines.push(
    `五行局：${chart.wuxingJuName ?? '—'}；命宫在${BRANCHES[chart.mingGongBranch] ?? '—'}；` +
    `身宫在${BRANCHES[chart.shenGongBranch] ?? '—'}；命主：${chart.mingZhu ?? '—'}；身主：${chart.shenZhu ?? '—'}`,
  );

  try {
    const summary = getMingGongSummary(chart);
    lines.push(
      `命宫主星：${summary.stars.length ? summary.stars.join('、') : '空宫'}；` +
      `关键词：${summary.keywords.length ? summary.keywords.join('、') : '—'}`,
    );
  } catch { /* 客户端传来的盘不完整时跳过 */ }

  lines.push(...patternsText(chart));

  lines.push('', `【${label}十二宫】（格式：宫名（宫干支）命宫/身宫标记：星曜(亮度)[四化]；自化；大限）`);
  if (palaces.length) {
    lines.push(...palaces.map(palaceText));
  } else {
    lines.push('（未提供宫位数据）');
  }

  const daXians = Array.isArray(chart.daXians) ? chart.daXians : [];
  if (daXians.length) {
    const current = daXians[chart.currentDaXianIndex];
    lines.push('', `【${label}大限】现年 ${chart.currentAge ?? '—'} 岁`);
    for (const d of daXians) {
      const si = d.siHua
        ? `；四化 禄${d.siHua.lu} 权${d.siHua.quan} 科${d.siHua.ke} 忌${d.siHua.ji}`
        : '';
      lines.push(`${d.startAge}–${d.endAge}岁 ${d.palaceName}${d === current ? '（当前）' : ''}${si}`);
    }
  }

  return lines.join('\n');
}

/** 夫妻宫主星名（合盘提示词挑断语用） */
export function fuqiMajorStars(chart: ZiweiChart): string[] {
  const fuqi = (chart.palaces ?? []).find(p => p.name === '夫妻宫');
  return (fuqi?.stars ?? []).filter(s => s?.type === 'major').map(s => s.name);
}
