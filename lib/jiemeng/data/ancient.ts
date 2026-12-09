/**
 * 「古人怎么解梦」小块用的两段古籍。
 *
 * 都逐字取自维基文库整理本（原文公版），记下取文时的版本号。
 * 这两段很短，不走的 import-text.ts 那套流程；回归测试（jiemeng-page.test.tsx）核对关键字段在。
 */

export interface AncientQuote {
  book: string;
  chapter: string;
  /** 维基文库地址 */
  source: string;
  /** 维基文库的版本号 */
  oldid: number;
  /** 原文；中间省略的地方用「……」 */
  text: string;
}

/** 《周礼》把梦分成六类，由占梦官「以日月星辰占六梦之吉凶」 */
export const ZHOULI_SIX_DREAMS: AncientQuote = {
  book: '《周礼》',
  chapter: '春官宗伯 · 占梦',
  source: 'https://zh.wikisource.org/zh-hans/%E5%91%A8%E7%A6%AE/%E6%98%A5%E5%AE%97%E5%AE%97%E4%BC%AF',
  oldid: 2619945,
  text: '占梦：掌其岁时，观天地之会，辨阴阳之气。以日月星辰占六梦之吉凶，一曰正梦，二曰噩梦，三曰思梦，四曰寤梦，五曰喜梦，六曰惧梦。',
};

/** 六梦的名字，供页面单独列出 */
export const SIX_DREAM_NAMES = ['正梦', '噩梦', '思梦', '寤梦', '喜梦', '惧梦'] as const;

/** 《灵枢·淫邪发梦》：把梦和身体的盛衰联系起来，是中医古籍里谈梦最多的一篇 */
export const LINGSHU_DREAMS: AncientQuote = {
  book: '《黄帝内经 · 灵枢》',
  chapter: '淫邪发梦',
  source: 'https://zh.wikisource.org/zh-hans/%E9%BB%83%E5%B8%9D%E5%85%A7%E7%B6%93/%E9%9D%88%E6%A8%9E%E7%AC%AC%E4%B8%83%E5%8D%B7',
  oldid: 1529475,
  text: '阴气盛，则梦涉大水而恐惧。阴阳俱盛，则梦相杀。上盛则梦飞，下盛则梦堕，甚饥则梦取，甚饱则梦予。肝气盛，则梦怒。肺气盛，则梦恐惧，哭泣，飞扬。心气盛，则梦善笑，恐畏。脾气盛，则梦歌乐，身体重不举。肾气盛，则梦腰脊两解不属。……厥气客于肝，则梦山林树木。客于胃，则梦饮食。客于膀胱，则梦游行。',
};
