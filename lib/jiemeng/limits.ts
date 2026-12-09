/**
 * 解梦的几个上限。前端、接口、提示词共用同一组数字。
 */

/** 用户写下的梦最多多少字 */
export const MAX_DREAM_CHARS = 1000;
/** 一次解读最多带几个梦象 */
export const MAX_ENTRIES = 8;
/** 一次最多选几个处境 */
export const MAX_SITUATIONS = 3;
/** 追问最多带几条历史（服务端按这个数截取最近的部分） */
export const MAX_TURNS = 12;
