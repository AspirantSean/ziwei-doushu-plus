/**
 * 12 个分类的词条内容汇总，顺序与 CATEGORIES 一致。加一个分类时在这里登记一行。
 */
import type { EntryContent } from '../../types';
import { CONTENT as dongwu } from './dongwu';
import { CONTENT as renwu } from './renwu';
import { CONTENT as shenti } from './shenti';
import { CONTENT as dongzuo } from './dongzuo';
import { CONTENT as shenghuo } from './shenghuo';
import { CONTENT as qinggan } from './qinggan';
import { CONTENT as ziran } from './ziran';
import { CONTENT as wupin } from './wupin';
import { CONTENT as changsuo } from './changsuo';
import { CONTENT as zhiwu } from './zhiwu';
import { CONTENT as guishen } from './guishen';
import { CONTENT as qita } from './qita';

export const ALL_CONTENT: EntryContent[] = [
  ...dongwu,
  ...renwu,
  ...shenti,
  ...dongzuo,
  ...shenghuo,
  ...qinggan,
  ...ziran,
  ...wupin,
  ...changsuo,
  ...zhiwu,
  ...guishen,
  ...qita,
];
