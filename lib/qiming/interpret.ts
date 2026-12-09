/**
 * 名字解读的引擎：任何人发来一个名字，算出它的全部事实，再交给 AI 写解读。
 *
 * 和起名（scanName）的分工：
 *   · 起名是「筛选」——不合硬性条件的名字直接淘汰；
 *   · 解读是「看清」——名字已经在用了，淘汰没有意义。相冲字根、谐音这些不拒绝，列进「需要注意的地方」。
 *   · 起名必须知道父母的出生信息；解读不需要，父母信息只在从起名页带过来时才有。
 *   · 起名的八字按「预产期范围 × 十二时辰」推；解读里已出生的人按确切的出生时辰算（真太阳时）。
 */
import type { BirthFormState } from '@/components/BirthForm';
import type { ChatMessage } from '@/lib/ai/deepseek';
import { formToBirthInfo } from '@/lib/ziwei/share';
import {
  affinityByShichen, analyzeHour, baziReliable, summarizeRange, MAX_RANGE_DAYS, SHICHEN_NAMES,
  type BaziSummary, type DayAnalysis, type Element,
} from './bazi';
import { charInfo, isElement, isKnownSurnameChar, toSimplified } from './chars-runtime';
import { NamingInputError, parentsChartText, parseYmd } from './context';
import { findNegativeHomophone, scorePhonetics } from './phonetics';
import { findSource, scoreShape, zodiacScore } from './scan';
import type { CharData, NameCandidate, NameCharDetail, ParentNote } from './types';
import { evaluateWuge } from './wuge';
import { judgeChar, relationsBetween, summarizeRelations, zhiOfZodiac, zodiacOfDate, type Zodiac } from './zodiac';
import type {
  DimensionLabel, InterpretBirth, InterpretChar, InterpretInput, InterpretParents, InterpretResult,
} from './interpret-types';

// ─── 姓与名 ────────────────────────────────────────────────

/**
 * 常见复姓。原字库表里只有 26 个，这里扩到约一百个：以《百家姓》里的复姓为主，
 * 加上端木、独孤、纳兰这些今天仍在用的。「欧阳修」「司马光」要能拆得开，靠的就是这张表。
 * 有意不收「吴铭」「王孙」「贺兰」这类：拆成复姓会把「吴铭轩」「贺兰亭」拆错，而它们今天几乎不当姓用。
 */
export const COMPOUND_SURNAMES: readonly string[] = [
  '欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '诸葛', '尉迟', '公羊',
  '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶', '太叔', '申屠', '公孙', '慕容', '仲孙', '钟离', '长孙', '宇文',
  '司徒', '鲜于', '司空', '闾丘', '子车', '亓官', '司寇', '巫马', '公西', '颛孙', '壤驷', '公良', '漆雕', '乐正',
  '宰父', '谷梁', '拓跋', '夹谷', '轩辕', '令狐', '段干', '百里', '呼延', '东郭', '南门', '羊舌', '微生', '公户',
  '公玉', '公仪', '公仲', '公上', '公门', '公山', '公坚', '公伯', '西门', '公祖', '公乘', '贯丘', '公皙', '南荣',
  '东里', '东宫', '仲长', '子书', '子桑', '即墨', '达奚', '褚师', '淳于', '单于', '晋楚', '闫法', '汝鄢',
  '涂钦', '归海', '梁丘', '左丘', '东门', '第五', '纳兰', '相里', '东野', '北宫', '南郭', '叔孙', '季孙', '孟孙',
  '哥舒', '尔朱', '斛律',
];
const COMPOUND = new Set(COMPOUND_SURNAMES);

const HAN = /^[\u3400-\u9fff\uf900-\ufaff]$/;
const isHan = (c: string) => HAN.test(c);

export type SplitOutcome = { ok: true; surname: string; given: string } | { ok: false; error: string };

/**
 * 把用户输入的一个名字拆成姓和名。
 *   一个字：当成名（只输名不填姓）
 *   两个字：首字是登记过的姓氏用字 → 姓 + 单名；否则当成两个字的名
 *   三个字：前两字是复姓 → 复姓 + 单名；否则 姓 + 双名
 *   四个字：必须是「复姓 + 双名」
 * 繁体先转成简体再查。
 */
export function splitFullName(raw: unknown): SplitOutcome {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: '请输入名字' };
  const text = raw.trim();
  if (Array.from(text).some(c => !isHan(c))) return { ok: false, error: '请输入中文姓名，不要带空格、字母或符号' };
  const chars = Array.from(toSimplified(text));
  const n = chars.length;
  if (n > 4) return { ok: false, error: '名字太长了：带姓最多四个字' };
  if (n === 1) return { ok: true, surname: '', given: chars[0] };
  const head2 = chars.slice(0, 2).join('');
  if (n === 2) {
    if (COMPOUND.has(head2)) return { ok: false, error: `「${head2}」是复姓，请把名也写上` };
    return isKnownSurnameChar(chars[0])
      ? { ok: true, surname: chars[0], given: chars[1] }
      : { ok: true, surname: '', given: chars.join('') };
  }
  if (COMPOUND.has(head2)) return { ok: true, surname: head2, given: chars.slice(2).join('') };
  if (n === 4) return { ok: false, error: '四个字的名字需要是「复姓 + 两个字的名」，而且复姓要在常见复姓表里' };
  return { ok: true, surname: chars[0], given: chars.slice(1).join('') };
}

// ─── 工具 ──────────────────────────────────────────────────

const EMPTY_FORM: BirthFormState = {
  name: '', year: '', month: '', day: '', clockHour: '8', clockMinute: '0', unknownTime: false,
  province: '', city: '', longitude: 120, gender: 'male',
};

type Ymd = { year: number; month: number; day: number };
const fmt = (d: Ymd) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

function daysBetween(start: Ymd, end: Ymd): Ymd[] {
  const s = Date.UTC(start.year, start.month - 1, start.day);
  const e = Date.UTC(end.year, end.month - 1, end.day);
  const n = Math.round((e - s) / 86_400_000) + 1;
  return Array.from({ length: Math.max(0, n) }, (_, i) => {
    const t = new Date(s + i * 86_400_000);
    return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
  });
}

const label = (n: number | null): DimensionLabel => (n === null ? '未计' : n >= 85 ? '优' : n >= 65 ? '良' : n >= 45 ? '中' : '弱');

/** 已出生且时辰已知：正合首选喜用神记 100，次选 50，其余 0（与按时辰汇总的矩阵同一口径） */
function exactAffinity(els: Element[], a: DayAnalysis): number {
  if (!els.length) return 0;
  const one = (e: Element) => (e === a.yong[0] ? 100 : e === a.yong[1] ? 50 : 0);
  return Math.round(els.reduce((s, e) => s + one(e), 0) / els.length);
}

function describe(c: string, zodiacs: Zodiac[]): InterpretChar {
  const info = charInfo(c);
  const d: CharData | null = info.data;
  const zodiac = d
    ? zodiacs.map(z => {
        const r = judgeChar(z, d.c, d.roots);
        return {
          zodiac: z,
          verdict: r.verdict,
          hardTaboo: r.hardTaboo,
          reasons: [...r.xi, ...r.ji, ...r.mixed].map(h => `${h.root}（${h.cat}）：${h.why}`),
        };
      })
    : [];
  return {
    char: c,
    found: !!d,
    runtime: info.runtime,
    disputed: info.disputed,
    readings: d ? d.py.map(r => r.py) : [],
    pinyin: d ? d.py.map(r => r.py).join(' / ') : '',
    isPolyphonic: !!d && d.py.length > 1,
    wx: d && isElement(d.wx) ? d.wx : null,
    kx: d && d.kx > 0 ? d.kx : null,
    bs: d && d.bs > 0 ? d.bs : null,
    rad: d?.rad ?? '',
    st: d?.st ?? '',
    def: d?.def ?? '',
    zodiac,
  };
}

// ─── 主入口 ────────────────────────────────────────────────

/** analyzeName 的完整结果：比对外返回的多一段只给模型看的父母命盘文字 */
export type InterpretAnalysis = InterpretResult & { parentsChartText: string };

/** 算出一个名字的全部事实。入参不合法时抛 NamingInputError，message 直接给用户看 */
export function analyzeName(rawInput: unknown): InterpretAnalysis {
  if (!rawInput || typeof rawInput !== 'object') throw new NamingInputError('请求内容为空');
  const input = rawInput as InterpretInput;

  // ── 姓与名 ──
  let surname: string;
  let given: string;
  const typed = typeof input.name === 'string' ? input.name.trim() : '';
  if (typeof input.given === 'string' && input.given.trim()) {
    // 用户手动调整过拆分
    given = toSimplified(input.given.trim());
    surname = toSimplified(typeof input.surname === 'string' ? input.surname.trim() : '');
    const g = Array.from(given);
    if (!g.length || g.length > 2 || g.some(c => !isHan(c))) throw new NamingInputError('名应为一到两个汉字');
    const s = Array.from(surname);
    if (s.length > 2 || s.some(c => !isHan(c))) throw new NamingInputError('姓氏应为一到两个汉字');
  } else {
    const split = splitFullName(input.name);
    if (!split.ok) throw new NamingInputError(split.error);
    ({ surname, given } = split);
  }
  const fullName = surname + given;

  // ── 出生信息 ──
  let zodiacs: Zodiac[] = [];
  let bazi: BaziSummary | null = null;
  let baziExact: DayAnalysis | null = null;
  let birth: InterpretResult['birth'] = { kind: 'none', text: '未提供出生信息' };
  const b: InterpretBirth | null | undefined = input.birth;
  if (b && b.kind === 'due') {
    if (!b.dueStart || !b.dueEnd) throw new NamingInputError('请把预产期的开始和结束日期都填上');
    const start = parseYmd(b.dueStart, '预产期开始日期');
    const end = parseYmd(b.dueEnd, '预产期结束日期');
    const days = daysBetween(start, end);
    if (!days.length) throw new NamingInputError('预产期结束日期不能早于开始日期');
    if (days.length > MAX_RANGE_DAYS) throw new NamingInputError(`预产期范围请不要超过 ${MAX_RANGE_DAYS} 天`);
    zodiacs = Array.from(new Set(days.map(zodiacOfDate).filter((z): z is Zodiac => !!z)));
    bazi = summarizeRange(start, end);
    birth = { kind: 'due', text: `还没出生，预产期 ${fmt(start)} 至 ${fmt(end)}` };
  } else if (b && b.kind === 'born') {
    const form = (b.form ?? {}) as Partial<BirthFormState>;
    const date = parseYmd(form.year && form.month && form.day ? `${form.year}-${form.month}-${form.day}` : '', '出生日期');
    const z = zodiacOfDate(date);
    zodiacs = z ? [z] : [];
    const timeUnknown = form.unknownTime || form.clockHour === undefined || form.clockHour === '' || !form.clockMinute;
    if (timeUnknown) {
      // 时辰不详：这一天十二个时辰都算，喜用神按时辰分开看
      bazi = summarizeRange(date, date);
      birth = { kind: 'born-unknown', text: `已出生，${fmt(date)}，出生时辰不详` };
    } else {
      // 确切的出生时间：套用排盘页那套真太阳时校正与晚子时换日
      const info = formToBirthInfo({ ...EMPTY_FORM, ...form } as BirthFormState);
      const at = { year: info.year, month: info.month, day: info.day };
      baziExact = analyzeHour(at, info.hour);
      birth = {
        kind: 'born',
        text: `已出生，${fmt(date)} ${SHICHEN_NAMES[info.hour]}时${form.province ? '（已按出生地作真太阳时校正）' : ''}`,
      };
    }
  }

  // ── 父母（只在从起名页带过来时有）──
  const notes: string[] = [];
  const parents: ParentNote[] = [];
  const parentForms: Array<readonly [string, BirthFormState]> = [];
  for (const [label2, key, fallbackGender] of [['爸爸', 'father', 'male'], ['妈妈', 'mother', 'female']] as const) {
    const form = (input.parents as InterpretParents | null | undefined)?.[key];
    if (!form) continue;
    if (!form.year || !form.month || !form.day) {
      // 填了一部分但日期不完整：说清楚没用上，而不是悄悄跳过
      if (form.year || form.month || form.day) notes.push(`带入的${label2}出生日期不完整，没有使用`);
      continue;
    }
    let birthDate: Ymd;
    try {
      birthDate = parseYmd(`${form.year}-${form.month}-${form.day}`, `${label2}出生日期`);
    } catch {
      notes.push(`带入的${label2}出生日期不完整，没有使用`);
      continue;
    }
    const zodiac = zodiacOfDate(birthDate);
    const relations = zodiac && zodiacs.length
      ? zodiacs.map(zi => relationsBetween(zhiOfZodiac(zodiac), zhiOfZodiac(zi))).flat()
      : [];
    const rel = Array.from(new Set(relations));
    const summary = summarizeRelations(rel);
    parents.push({ parent: label2, zodiac, relations: rel, label: summary.label, text: summary.text });
    parentForms.push([label2, { ...EMPTY_FORM, ...form, gender: form.gender === 'female' ? 'female' : fallbackGender }]);
  }

  // ── 逐字事实 ──
  const givenChars = Array.from(given).map(c => describe(c, zodiacs));
  const surnameChars = Array.from(surname).map(c => describe(c, []));
  const givenData = givenChars.filter(c => c.found).map(c => charInfo(c.char).data as CharData);
  const surnameData = surnameChars.filter(c => c.found).map(c => charInfo(c.char).data as CharData);
  const allData = [...surnameData, ...givenData];

  // ── 需要注意的地方 ──
  const issues: string[] = [];
  if (!surname) notes.push('没有填姓氏：连读谐音、五格这两项没有算');
  for (const ch of [...surnameChars, ...givenChars]) {
    if (!ch.found) issues.push(`「${ch.char}」不在康熙字表里，字义、笔画、五行都无法核实`);
    else if (ch.runtime) notes.push(`「${ch.char}」不在起名常用字库里，字义与笔画取自康熙字表，未经人工核对`);
    if (ch.disputed) notes.push(`「${ch.char}」的五行各来源不一致，没有计入五行相关的判断`);
  }
  for (const ch of givenChars) {
    for (const z of ch.zodiac) {
      if (z.hardTaboo) {
        // 地支层的忌分三种，说准是哪一种
        const why = z.reasons.join('；');
        const kind = /相害/.test(why) ? '相害' : /相刑/.test(why) ? '相刑' : '相冲';
        issues.push(`「${ch.char}」含与${z.zodiac}生肖${kind}的字根（${why}）`);
      }
    }
  }
  const homophone = allData.length >= 2 ? findNegativeHomophone(allData.map(d => d.py[0]?.plain ?? '')) : null;
  if (homophone) issues.push(`连读起来接近「${homophone}」`);
  if (typed && toSimplified(typed) !== typed) notes.push('繁体字已按简体查找');

  // ── 各维度 ──
  const phonetics = scorePhonetics(surnameData, givenData);
  const shape = scoreShape(givenData);
  // 相邻两字同调会扣分却不写备注，光看备注会得出「扣了分却没有扣分项」的矛盾——补一句说明
  const phoneticsSummary = phonetics.notes.length
    ? phonetics.notes.join('；')
    : phonetics.score < 100 ? '有相邻两字声调相同，读来略平' : '声调、声韵搭配上没有扣分项';
  const shapeSummary = shape.notes.length ? shape.notes.join('；') : '笔画与结构匀称';
  const source = findSource(given);
  const zodiac = zodiacScore(givenData, zodiacs);
  const nameEls = givenData.map(d => d.wx as Element).filter(isElement);
  let affinity: number | null = null;
  let bestHours: InterpretResult['bestHours'] = null;
  if (nameEls.length) {
    if (baziExact) {
      affinity = exactAffinity(nameEls, baziExact);
    } else if (bazi) {
      // 最宜的时辰：补益并列最高的那些；补益不到 40 分的时辰差别不大，不标注（与起名同一口径）
      const fits = affinityByShichen(nameEls, bazi);
      bestHours = fits[0] && fits[0].score >= 40
        ? {
            hours: fits.filter(f => f.score === fits[0].score).map(f => f.shichen),
            score: fits[0].score,
            second: fits.filter(f => f.score < fits[0].score && f.score >= 40).slice(0, 2).map(f => f.shichen),
          }
        : { hours: [], score: fits[0]?.score ?? 0, second: [] };
      if (baziReliable(bazi)) affinity = fits[0]?.score ?? 0;
    }
  }
  const strokesKnown = allData.length === surnameChars.length + givenChars.length && allData.every(d => d.kx > 0);
  const wuge = surnameData.length && givenData.length && strokesKnown
    ? evaluateWuge(surnameData.map(d => d.kx), givenData.map(d => d.kx))
    : null;

  const srcScore = source ? (source.match === 'contiguous' ? 100 : 80) : 0;
  const details: NameCharDetail[] = givenChars.map(ch => ({
    char: ch.char,
    kx: ch.kx ?? 0,
    bs: ch.bs ?? 0,
    wx: (ch.wx ?? '') as Element,
    rad: ch.rad,
    st: ch.st,
    def: ch.def,
    pinyin: ch.pinyin,
    isPolyphonic: ch.isPolyphonic,
    zodiac: ch.zodiac,
  }));

  return {
    surname,
    given,
    fullName,
    pinyin: allData.map(d => d.py[0]?.py ?? d.c).join(' '),
    chars: givenChars,
    surnameChars,
    issues,
    notes,
    labels: {
      source: label(srcScore),
      phonetics: label(phonetics.score),
      shape: label(shape.score),
      zodiac: zodiacs.length ? label(zodiac.score) : '未计',
      bazi: label(affinity),
    },
    source,
    phonetics: { score: phonetics.score, notes: phonetics.notes, summary: phoneticsSummary },
    shape: { score: shape.score, notes: shape.notes, summary: shapeSummary },
    homophone,
    wuge,
    zodiacs,
    birth,
    bazi,
    baziExact,
    affinity,
    bestHours: birth.kind === 'due' ? bestHours : null,
    parents,
    parentsChartText: parentsChartText(parentForms),
    candidate: {
      name: given,
      fullName,
      pinyin: allData.map(d => d.py[0]?.py ?? d.c).join(' '),
      tag: 'neutral',
      meaning: '',
      source,
      stars: 0,
      scores: {
        source: srcScore,
        phonetics: phonetics.score,
        zodiac: zodiacs.length ? zodiac.score : 0,
        bazi: affinity,
        shape: shape.score,
        total: 0,
      },
      bestHours: birth.kind === 'due' ? bestHours : null,
      notes: [...phonetics.notes, ...shape.notes],
      chars: details,
      wuge,
    },
  };
}

/** 给接口返回时用：父母命盘的文字只给模型看，不用发到浏览器 */
export function publicResult(r: InterpretResult): InterpretResult {
  return r;
}

// ─── 提示词 ────────────────────────────────────────────────

const zodiacText = (ch: InterpretChar) =>
  ch.zodiac.map(z => `属${z.zodiac}：${z.verdict}${z.reasons.length ? `（${z.reasons.join('；')}）` : ''}`).join('；') || '未提供生肖';

const charText = (ch: InterpretChar) => {
  if (!ch.found) return `${ch.char}：不在康熙字表里，字义、笔画、五行均未核实`;
  return (
    `${ch.char}：读音 ${ch.pinyin}${ch.isPolyphonic ? '（多音字）' : ''}；五行 ${ch.wx ?? (ch.disputed ? '各来源不一致' : '未收录')}；` +
    `部首 ${ch.rad || '未收录'}；结构 ${ch.st || '未收录'}；康熙笔画 ${ch.kx ?? '未收录'}；简体笔画 ${ch.bs ?? '未收录'}；` +
    `字典释义：${ch.def || '（无）'}`
  );
};

export function buildInterpretMessages(r: InterpretAnalysis): ChatMessage[] {
  const f: string[] = [];
  f.push(`【姓名】${r.fullName}（${r.pinyin}）　姓：${r.surname || '（未填，只有名）'}　名：${r.given}`);
  f.push(`【这个人】${r.birth.text}${r.zodiacs.length ? `；生肖：${r.zodiacs.join('、')}${r.birth.kind === 'due' ? '（按预产期范围推算，跨春节时是其中之一）' : ''}` : ''}`);

  f.push('【名的逐字事实】');
  for (const ch of r.chars) f.push(`${charText(ch)}；生肖字根：${zodiacText(ch)}`);
  if (r.surnameChars.length) {
    f.push('【姓的逐字事实】');
    for (const ch of r.surnameChars) f.push(charText(ch));
  }

  if (r.source) {
    const s = r.source;
    f.push(`【出处】${s.collection}·${s.title}${s.author ? `·${s.author}` : ''}：「${s.text}」（${s.match === 'contiguous' ? '名字连着出自此句' : '名字各字均见于此句'}）`);
  } else {
    f.push('【出处】在已收录的诗文里没有找到可核实的出处。不要编造任何诗文来源。');
  }

  f.push(`【音律】得分 ${r.phonetics.score}（满分 100；${r.phonetics.summary}）`);
  f.push(`【字形】得分 ${r.shape.score}（${r.shape.summary}）`);
  f.push(`【谐音检查】${r.homophone ? `全名连读接近「${r.homophone}」` : r.surname ? '全名连读没有撞上负面词' : '没有填姓氏，只查了名的连读，没有撞上负面词'}`);
  if (r.wuge) {
    const g = r.wuge;
    f.push(`【五格（康熙笔画，仅供参考）】天格 ${g.grids.tian}（${g.levels.tian}）　人格 ${g.grids.ren}（${g.levels.ren}）　地格 ${g.grids.di}（${g.levels.di}）　外格 ${g.grids.wai}（${g.levels.wai}）　总格 ${g.grids.zong}（${g.levels.zong}）　三才 ${g.sancai.combo}（${g.sancai.level}）`);
  }
  f.push(`【分项判断】出处 ${r.labels.source}；音律 ${r.labels.phonetics}；字形 ${r.labels.shape}；生肖 ${r.labels.zodiac}；八字 ${r.labels.bazi}（不给总分）`);
  f.push(`【需要注意的地方】${r.issues.length ? r.issues.join('；') : '程序没有发现问题'}`);
  f.push(`【未经人工核对的项】${r.notes.length ? r.notes.join('；') : '无'}`);

  const nameWx = r.chars.map(ch => ch.wx ?? '未知').join('');
  if (r.baziExact) {
    const a = r.baziExact;
    const strength = a.strength === '中' ? '中和' : `偏${a.strength}`;
    f.push(`【八字喜用神】按确切的出生时辰推算：日主属${a.dayMaster}，${strength}；喜用神为 ${a.yong.join('、')}。名字用字的五行为 ${nameWx}${r.affinity !== null ? `，对喜用神的补益为 ${r.affinity}（100 为正合首选喜用神，50 为次选，0 为不相干）` : ''}。`);
  } else if (r.bazi) {
    const top = r.bazi.top.slice(0, 2).map(t => `${t.wx}（约 ${Math.round(t.share * 100)}% 的时辰位）`).join('、');
    const hours = r.birth.kind === 'due'
      ? (r.bestHours?.hours.length
        ? `这个名字最宜的出生时辰：${r.bestHours.hours.map(h => SHICHEN_NAMES[h] + '时').join('、')}${r.bestHours.second.length ? `；次宜 ${r.bestHours.second.map(h => SHICHEN_NAMES[h] + '时').join('、')}` : ''}`
        : (r.bestHours ? '这个名字在各时辰的补益差别不大，没有特别宜的时辰' : ''))
      : '出生时辰不详，没有「最宜时辰」可说';
    const spread = r.affinity === null ? '各时辰的喜用神不够集中，八字这一项只作参考，不下结论' : '';
    f.push(`【八字喜用神（逐「日 × 时辰」推算后的汇总，仅供参考）】整体最常见：${top}；名字用字的五行为 ${nameWx}。${hours}。${spread}`);
  }

  for (const p of r.parents) {
    if (p.zodiac) f.push(`【${p.parent}】属${p.zodiac}${r.zodiacs.length ? `，与这个名字的主人的生肖${p.label}${p.text ? `（${p.text}）` : ''}` : ''}`);
  }
  if (r.parentsChartText) f.push(`【父母命盘（命宫 / 福德宫 / 子女宫）】\n${r.parentsChartText}`);

  // 该写哪几节由程序定，不让模型自己根据事实猜——猜的时候它会把不该写的小节写成「未提供，不展开」的占位段落
  const sections = ['一句话总评', '逐字取意', '出处讲解', '音与形'];
  if (r.zodiacs.length) sections.push('生肖与字根');
  if (r.baziExact || r.bazi) sections.push('八字喜用神');
  if (r.parents.length) sections.push('与家庭的联系');
  const skipped = ['生肖与字根', '八字喜用神', '与家庭的联系'].filter(s => !sections.includes(s));
  f.push(`【本次要写的小节】${sections.join('、')}`);
  if (skipped.length) f.push(`【本次不写的小节】${skipped.join('、')}（没有这些事实）`);

  const system = `你是一位精通传统起名的解读人，认同倪海厦《天纪》对姓名的看法：名字的价值在于意义与呼应，不在笔画数；讲「取神」——名字的精神在于意义之间是否相称、是否守中。

现在有人发来一个名字，请你写一篇解读。下面给出的是程序已经核实的事实，你只能在事实之上展开，不得自行编造字义、五行、笔画、出处或诗文；标明「未收录」「未经人工核对」的，照实告诉读者这部分没有核实，不要猜。不给总分，不下吉凶断语，语气平和务实。

「需要注意的地方」里列出的问题，要在对应的小节里讲到：说明影响、怎么看待，但不要渲染。

事实里有一行「本次要写的小节」：那就是这篇文章全部的小节，按它的顺序写，一个不多、一个不少。「本次不写的小节」里列了的，连标题都不要出现，也不要写「未提供」「不展开」之类的占位段落。各小节的要求（只有列在「本次要写的小节」里的才写）：
**【一句话总评】** 用一两句话说这个名字的整体印象。
**【逐字取意】** 每个字的意思、在名中承担的角色，字与字之间怎样呼应、取意是否守中。这是全文的重点，写深一些。
**【出处讲解】** 有出处时讲原句的背景与寓意、从这里取字合适在哪里；没有出处时用一句话说明此名不取自已收录的诗文。
**【音与形】** 读起来顺不顺、写出来匀不匀，多音字、声调、笔画繁简这些要注意的地方。
**【生肖与字根】** 名字的字根对这个生肖是宜是忌；忌的说清楚是哪一层、怎么看待。
**【八字喜用神】** 名字用字的五行与喜用神的关系。
**【与家庭的联系】** 结合父母的生肖与命盘气质，说这个名字对这个家庭意味着什么。用生活语言，不复述星曜名词。
小节的标题单独成行，写成 **【标题】**。

要求：只有四个小节时全文 600–900 字，小节更多时相应加长，全文不超过 1300 字；每个小节的标题单独成一行，加粗和方括号都要有，形如 **【一句话总评】**，不要写成 **一句话总评**；不用 # 标题、列表、表格等其它 Markdown 语法，只用 **【标题】** 与 **加粗**；通篇说「这个名字」，不区分是给宝宝起的名字还是已经在用的名字；全篇简体中文。`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: f.join('\n') },
  ];
}
