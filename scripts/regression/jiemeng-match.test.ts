/**
 * 认词与搜索的回归。
 * 认词只靠打进页面的清单（名称、别名），规则有三条：长的匹配优先、被长匹配盖住的短匹配不算、
 * 误认词里的不算。这里把最容易出错的情形逐个钉住。
 */
import assert from 'node:assert/strict';
import { entryUrl, matchDream, searchEntries } from '../../lib/jiemeng/match';

const names = (text: string): string[] => matchDream(text).map(m => m.name);

// ─── 基本认词 ───────────────────────────────────────────────────
assert.deepEqual(names('我梦见一条大蛇追我，怎么跑都跑不快'), ['蛇', '被追赶'], '「蛇」和「追我」各认出一个');
assert.deepEqual(names('梦见牙齿掉了两颗'), ['掉牙'], '别名也算：牙齿掉了 → 掉牙');
assert.deepEqual(names('梦见掉牙之后又被狗咬'), ['掉牙', '狗'], '多个梦象按在梦里出现的先后排');
assert.deepEqual(names('蛇，又是蛇'), ['蛇'], '同一个词条只出一次');

// ─── 长的匹配优先，被盖住的短匹配不算 ───────────────────────────
assert.deepEqual(names('梦见龙卷风'), ['风'], '「龙卷风」归风，不归龙');
assert.deepEqual(names('梦见生孩子'), ['生孩子'], '「生孩子」归生孩子，不归婴儿');
assert.deepEqual(names('梦见死去的亲人'), ['已故亲人'], '「死去的亲人」归已故亲人，不归死亡');
assert.deepEqual(names('用剪刀剪布'), ['剪刀'], '「剪刀」归剪刀，不归刀');

// ─── 误认词 ─────────────────────────────────────────────────────
assert.deepEqual(names('我上了一列火车'), [], '「火车」里的「火」「车」都不算');
assert.deepEqual(names('我喝了一瓶药水'), [], '「药水」里的「水」不算');
assert.deepEqual(names('我仿佛回到了老家'), [], '「仿佛」里的「佛」不算');
assert.deepEqual(names('梦里累死了，走不动'), [], '「累死了」是形容，不归死亡');
assert.deepEqual(names('梦见去世的外婆'), ['已故亲人'], '「去世的外婆」是故人，不是死亡这件事');
assert.deepEqual(names('他很信任我'), [], '「信任」里的「信」不算');
assert.deepEqual(names('我不敢相信'), [], '「相信」里的「信」不算');
assert.deepEqual(names('梦见发大水'), ['水'], '去掉误认词之后，真正的水还认得出来');
assert.deepEqual(names('家里着火了'), ['火'], '真正的火也还认得出来');

// ─── 上限 ───────────────────────────────────────────────────────
const many = matchDream('蛇狗鱼猫龙马牛羊猪鸡');
assert.equal(many.length, 8, '一次最多认出 8 个梦象');

// ─── 搜索 ───────────────────────────────────────────────────────
const top = (q: string): string | undefined => searchEntries(q)[0]?.name;
assert.equal(top('蛇'), '蛇');
assert.equal(top('牙'), '掉牙', '按别名能搜到');
assert.equal(top('梦见蛇是什么意思'), '蛇', '整句里带着词条名也能搜到');
assert.deepEqual(searchEntries(''), []);
assert.deepEqual(searchEntries('量子力学'), []);

// ─── 地址 ───────────────────────────────────────────────────────
const snake = searchEntries('蛇')[0];
assert.equal(entryUrl(snake), '/jiemeng/dongwu/she');

console.log('Jiemeng symbol matching regressions passed');
