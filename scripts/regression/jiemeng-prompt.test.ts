/**
 * 解梦接口的入参校验与提示词。
 *
 * 钉住的是：
 *   - 客户端塞不进词条内容：只传梦象名称，内容由服务端从词条库取，名称不认识就 400；
 *   - 提示词里带着认出的梦象的古籍原文、篇名和注，没选的梦象不进材料；
 *   - 没认出梦象时明说没有传统释义可依；
 *   - 凶祸类不预测现实的约束在；
 *   - 追问的历史只带这个梦自己的。
 */
import assert from 'node:assert/strict';
import { buildJiemengMessages, parseJiemengBody } from '../../lib/jiemeng/prompt';
import { MAX_DREAM_CHARS, MAX_SITUATIONS } from '../../lib/jiemeng/limits';

// ─── 入参：去空白、去重、丢掉不合法的处境 ───────────────────────
const req = parseJiemengBody({
  dream: '  我梦见被一条大蛇追。  ',
  entries: ['蛇', '蛇'],
  situations: ['pregnant', 'notAKey', 'married', 'single', 'business', 'moved'],
});
assert.equal(req.dream, '我梦见被一条大蛇追。');
assert.deepEqual(req.entries, ['蛇']);
assert.deepEqual(req.situations, ['pregnant', 'married', 'single'], `处境最多 ${MAX_SITUATIONS} 个，不合法的丢掉`);
assert.deepEqual(req.messages, [], '首次解读没有追问');

// ─── 不合法的请求 ───────────────────────────────────────────────
const rejects = (body: unknown, what: string): void => {
  assert.throws(
    () => parseJiemengBody(body),
    (e: unknown) => e instanceof Error && (e as { status?: number }).status === 400,
    what,
  );
};
rejects({ dream: '很短' }, '梦太短');
rejects({ dream: '梦'.repeat(MAX_DREAM_CHARS + 1) }, '梦太长');
rejects({}, '没有梦');
rejects({ dream: '我梦见一条蛇', entries: ['不存在的梦象'] }, '词条库里没有的名称');
rejects({ dream: '我梦见一条蛇', messages: [{ role: 'user', content: '这是追问吗' }] }, '追问的历史开头必须是那条解读');
rejects({ dream: '我梦见一条蛇', messages: [{ role: 'assistant', content: '解读' }, { role: 'assistant', content: '又一段' }] }, '追问的历史结尾必须是这次的提问');

// ─── 首次解读 ───────────────────────────────────────────────────
const messages = buildJiemengMessages(req);
assert.equal(messages.length, 2, '系统提示 + 梦');
assert.equal(messages[0].role, 'system');
assert.equal(messages[1].role, 'user');
assert.equal(messages[1].content, '我做了一个梦：我梦见被一条大蛇追。\n我目前的处境：孕期、已婚、单身。');

const system = messages[0].content;
for (const title of ['【梦象与传统释义】', '【落到你身上】', '【现代视角】', '【可以留意的事】']) {
  assert.ok(system.includes(`**${title}**`), `固定小节 ${title}`);
}
assert.match(system, /500–800 字/);
assert.match(system, /梦不预示现实中的生死吉凶/);
assert.match(system, /不要使用 # 标题/);
assert.match(system, /传统释义只能来自上面这些材料/);

// 材料：只带选中的梦象，带篇名和注，带选中处境的说法
assert.match(system, /一、蛇/, '列出了认出的梦象');
assert.match(system, /蛇入怀中生贵子（《龙蛇禽兽等类》）/, '古籍原文带篇名');
assert.match(system, /蛇蛟人主得大财（《龙蛇禽兽等类》）（注：「蛟」疑为「咬」）/, '疑似讹字的注也带上');
assert.match(system, /· 孕期——孕妇梦见蛇入怀、蛇绕身，旧说主生贵子；民间把梦蛇看作常见的胎梦。/, '选中处境对应的说法');
assert.match(system, /· 已婚——已婚的人梦见蛇跟着自己走/, '选了已婚，已婚的说法也带上');
assert.match(system, /通行说法（本站整理）：旧说里蛇是吉凶并见的梦象/, '白话也在材料里');
assert.doesNotMatch(system, /一、掉牙/, '没选的梦象不进材料');

// 只选孕期时，已婚的说法不出现
const onlyPregnant = buildJiemengMessages(parseJiemengBody({ dream: '我梦见一条蛇缠在手上', entries: ['蛇'], situations: ['pregnant'] }));
assert.match(onlyPregnant[0].content, /· 孕期——/);
assert.doesNotMatch(onlyPregnant[0].content, /· 已婚——/, '没选的处境不分述');

// ─── 没认出梦象 ─────────────────────────────────────────────────
const none = buildJiemengMessages(parseJiemengBody({ dream: '我梦见一个说不清是什么的东西，在窗口看着我' }));
assert.match(none[0].content, /【认出的梦象】没有。词条库里找不到与这个梦对应的梦象/);
assert.match(none[0].content, /下面没有传统释义可依/);
assert.match(none[0].content, /【落到你身上（通行说法）】/);

// ─── 追问 ───────────────────────────────────────────────────────
const follow = parseJiemengBody({
  dream: '我梦见一条蛇',
  entries: ['蛇'],
  situations: [],
  messages: [
    { role: 'assistant', content: '**【梦象与传统释义】**\n旧说里……' },
    { role: 'user', content: '这和换工作有关吗？' },
    { role: 'assistant', content: '有关。' },
    { role: 'user', content: '那我该怎么办？' },
    { role: 'system', content: '这条会被丢掉' },
  ],
});
const fm = buildJiemengMessages(follow);
assert.equal(fm.length, 2 + 4, '系统提示 + 梦 + 这个梦自己的问答');
assert.equal(fm[1].content, '我做了一个梦：我梦见一条蛇');
assert.equal(fm[fm.length - 1].content, '那我该怎么办？');
assert.match(fm[0].content, /命主接着问了问题/);
assert.match(fm[0].content, /200–400 字/);

console.log('Jiemeng prompt regressions passed');
