/**
 * 民间本全文的查询辅助：短句 → 所在篇名。
 * 词条里只存短句本身，篇名从这里解析，全文是唯一的出处来源。
 */
import { ZHOUGONG_TEXT } from './data/zhougong.generated';

/** 全书短句，按篇的顺序 */
export const ALL_LINES: string[] = ZHOUGONG_TEXT.chapters.flatMap(c => c.lines);

const CHAPTER_OF = new Map<string, string>(
  ZHOUGONG_TEXT.chapters.flatMap(c => c.lines.map(line => [line, c.title] as const)),
);

/** 一条短句所在的篇名；不是全书里的句子就返回 undefined */
export function chapterOf(line: string): string | undefined {
  return CHAPTER_OF.get(line);
}

export interface SourcedLine {
  text: string;
  chapter: string;
}

/** 给词条用的原文：短句 + 自动解析的篇名。遇到不在全书里的句子直接抛错，不让它悄悄上页 */
export function sourceLines(lines: readonly string[]): SourcedLine[] {
  return lines.map(text => {
    const chapter = chapterOf(text);
    if (chapter === undefined) throw new Error(`这句不在民间本《周公解梦》里：「${text}」`);
    return { text, chapter };
  });
}
