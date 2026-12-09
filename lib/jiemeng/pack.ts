/**
 * 给浏览器的词条全文。解梦页打开后在后台取一次（/api/jiemeng/entries），
 * 用来在认出的梦象旁边直接显示传统释义——这一步不走 AI、不计额度。
 *
 * 白话和古籍原文不随页面打包（清单会越来越长），也不做成检索接口：
 * 引流页的流量不该每次输入都压到服务器上。
 */
import { ENTRIES, entryPath } from './entries';
import { sourceLines } from './text';
import { SITUATION_LABEL } from './types';
import { QUOTAS } from '@/lib/ai/quota';

export interface PublicEntry {
  name: string;
  /** 词条页地址 */
  path: string;
  /** 本站整理的白话 */
  summary: string;
  /** 古籍原文，带篇名和注 */
  classical: { text: string; chapter: string; note?: string }[];
  /** 按处境分述 */
  roles: { label: string; text: string; basis: 'classical' | 'folk' }[];
}

export interface PublicPack {
  /** 数据格式的版本：字段有增减时加一 */
  v: 1;
  entries: PublicEntry[];
  /** 每天免费解梦几次（页面提示用；实际的数在服务端 lib/ai/quota.ts） */
  freePerDay: number;
}

export function publicPack(): PublicPack {
  return {
    v: 1,
    freePerDay: QUOTAS.jiemeng,
    entries: ENTRIES.map(entry => ({
      name: entry.name,
      path: entryPath(entry),
      summary: entry.summary,
      classical: sourceLines(entry.classical).map(line => ({ ...line, note: entry.notes?.[line.text] })),
      roles: (entry.roles ?? []).map(role => ({ label: SITUATION_LABEL[role.situation], text: role.text, basis: role.basis })),
    })),
  };
}
