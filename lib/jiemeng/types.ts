/**
 * 周公解梦：数据结构。
 *
 * 词条分两层：
 *   - 古籍原文：逐字取自民间本《周公解梦》（见 data/zhougong.generated.ts），篇名由全文自动解析；
 *   - 本站整理的白话：按通行说法写，标明「本站整理」，不冒充古籍。
 *
 * 词条数据（data/entries.ts）是本站原创内容，保留所有权利；古籍原文部分属公有领域。
 */

// ─── 分类 ────────────────────────────────────────────────────────

/** 12 个分类，数组顺序就是浏览时的顺序。slug 用拼音，与知识库的 URL 约定一致（不用中文 URL） */
export const CATEGORIES = [
  { key: '动物',     slug: 'dongwu' },
  { key: '人物',     slug: 'renwu' },
  { key: '身体',     slug: 'shenti' },
  { key: '动作',     slug: 'dongzuo' },
  { key: '生活',     slug: 'shenghuo' },
  { key: '情感',     slug: 'qinggan' },
  { key: '自然天象', slug: 'ziran' },
  { key: '物品',     slug: 'wupin' },
  { key: '场所建筑', slug: 'changsuo' },
  { key: '植物',     slug: 'zhiwu' },
  { key: '鬼神',     slug: 'guishen' },
  { key: '其他',     slug: 'qita' },
] as const;

export type CategoryKey = (typeof CATEGORIES)[number]['key'];

export const CATEGORY_SLUG: Record<CategoryKey, string> = Object.fromEntries(
  CATEGORIES.map(c => [c.key, c.slug]),
) as Record<CategoryKey, string>;

const CATEGORY_KEYS = new Set<string>(CATEGORIES.map(c => c.key));

export function isCategory(value: unknown): value is CategoryKey {
  return typeof value === 'string' && CATEGORY_KEYS.has(value);
}

// ─── 处境（解梦时可选的身份标签）──────────────────────────────────

/** 解梦时让用户选填的处境；AI 据此把释义落到处境上。数组顺序就是标签的顺序 */
export const SITUATIONS = [
  { key: 'pregnant',    label: '孕期' },
  { key: 'inLove',      label: '恋爱中' },
  { key: 'married',     label: '已婚' },
  { key: 'single',      label: '单身' },
  { key: 'jobSeeking',  label: '求职或备考' },
  { key: 'workStress',  label: '工作压力大' },
  { key: 'business',    label: '经商' },
  { key: 'illness',     label: '养病中' },
  { key: 'bereaved',    label: '近期丧亲' },
  { key: 'moved',       label: '刚搬家或换环境' },
] as const;

export type SituationKey = (typeof SITUATIONS)[number]['key'];

export const SITUATION_LABEL: Record<SituationKey, string> = Object.fromEntries(
  SITUATIONS.map(s => [s.key, s.label]),
) as Record<SituationKey, string>;

// ─── 词条 ────────────────────────────────────────────────────────

/** 页面地址是「分类 slug / 词条 slug」，如 dongwu/she */
export function isCategorySlug(slug: string): CategoryKey | undefined {
  return CATEGORIES.find(c => c.slug === slug)?.key;
}

/** 按处境分述的一条说法。只收有依据的，没有依据的处境不硬写 */
export interface RoleSaying {
  situation: SituationKey;
  /** 说法本身（白话） */
  text: string;
  /** classical：古籍里有对应原文，lines 列出；folk：通行说法，古籍里没有 */
  basis: 'classical' | 'folk';
  /** basis 为 classical 时对应的原文短句（逐字取自民间本） */
  lines?: string[];
}

/** 清单里的一条。已写和待写的都在清单里；写好的内容由名称对应到 entries/<分类>.ts */
export interface CatalogItem {
  /** 梦象本身，如「蛇」「掉牙」「被追赶」；页面标题据此写成「梦见蛇是什么意思」 */
  name: string;
  category: CategoryKey;
  /** 别名与常见说法：同义词、俗称、别的写法。词条名本身也是一个匹配词 */
  aliases: string[];
  /** 常见梦象：首页区块与总览页展示 */
  hot?: boolean;
  /** 拼音 slug。默认由词条名生成；多音字取错时在这里写死 */
  slug?: string;
  /** 含有这些词的地方不算认出了它：「药水」里的「水」、「仿佛」里的「佛」 */
  falseFriends?: string[];
}

/** 写好的内容，按名称与清单对应 */
export interface EntryContent {
  name: string;
  /** 本站整理的白话通行说法，80–150 字 */
  summary: string;
  /** 古籍原文短句，逐字取自民间本；篇名由全文自动解析。书里没有对应句子时为空数组 */
  classical: string[];
  /** 对某条原文的注，如疑似讹字「蛟：疑为『咬』」。键是那条原文本身，原文不改 */
  notes?: Record<string, string>;
  /** 按处境分述的说法，有依据才收 */
  roles?: RoleSaying[];
}

/** 清单与内容合起来的一条词条 */
export type DreamEntry = CatalogItem & EntryContent;

// ─── 古籍全文 ────────────────────────────────────────────────────

export interface DreamTextChapter {
  title: string;
  /** 逐条短句，原文用全角空格分条，这里拆成一条一句 */
  lines: string[];
}

export interface DreamText {
  title: string;
  /** 署名与许可说明 */
  attribution: string;
  source: {
    page: string;
    url: string;
    /** 维基文库的版本号，固定到取文时的那一版 */
    oldid: number;
    retrievedAt: string;
    license: string;
  };
  /** 卷首的「诗曰」 */
  preface: string[];
  chapters: DreamTextChapter[];
}
