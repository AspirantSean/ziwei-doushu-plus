/**
 * 「名字解读」接口回归 + 额度扣除时机（Q24）：
 *   · 名字不合法、请求体不是 JSON → 400，且不扣「解读」额度（新接口与现有的解读分析接口都是）
 *   · 事实接口不算 AI、不占额度、不需要密钥，也不把只给模型看的父母命盘文字发到浏览器
 * 运行：node_modules\.bin\tsx scripts/regression/qiming-interpret-routes.test.ts
 * 说明：不调用真实的 DeepSeek——只走那些在扣额度之前就该返回的路径。
 */
import assert from 'node:assert/strict';
import { POST as explainPOST } from '../../app/api/qiming/explain/route';
import { POST as factsPOST } from '../../app/api/qiming/interpret/route';
import { POST as streamPOST } from '../../app/api/qiming/interpret/stream/route';
import { closeDb, getUsage } from '../../lib/server/db';

// 用内存库：不碰真实数据
process.env.SQLITE_PATH = ':memory:';

const UID = 'quota-regression-user-1';
const URL_ = 'http://localhost/api/x';

async function main(): Promise<void> {
  const post = (fn: typeof streamPOST, body: unknown) => fn(new Request(URL_, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-user-id': UID }, body: JSON.stringify(body),
  }));
  const used = () => getUsage(UID, 'interpret');

  // ── 现有的「解读分析」接口：先校验、再扣额度 ──
  let res = await post(explainPOST, { request: {}, name: '云帆' });
  assert.equal(res.status, 400, '缺少父母信息：400');
  assert.equal(used(), 0, '被拒绝的请求不扣额度');
  let data = (await res.json()) as { error?: string };
  assert.ok(data.error && /爸爸/.test(data.error), `把真实原因告诉用户：${data.error}`);

  const goodRequest = {
    father: { name: '', year: '1990', month: '1', day: '1', clockHour: '8', clockMinute: '0', unknownTime: false, province: '', city: '', longitude: 120, gender: 'male' },
    mother: { name: '', year: '1992', month: '6', day: '15', clockHour: '10', clockMinute: '0', unknownTime: false, province: '', city: '', longitude: 120, gender: 'female' },
    surname: '张', gender: 'unknown', dueStart: '2026-03-01', dueEnd: '2026-03-31', avoidChars: '刘', avoidHomophone: false, generationChar: '',
    siblingNames: '', styles: [], nameLength: 2, useWuge: false, exclude: [],
  };
  res = await post(explainPOST, { request: goodRequest, name: '刘' });
  assert.equal(res.status, 400, '名字含避讳字、不符合起名条件：400');
  assert.equal(used(), 0, '同样不扣额度');
  res = await post(explainPOST, { request: goodRequest, name: '' });
  assert.equal(res.status, 400, '缺少名字：400');
  assert.equal(used(), 0);
  console.log('explain route validates before charging quota');

  // ── 新的流式解读接口 ──
  res = await post(streamPOST, { name: 'Tom' });
  assert.equal(res.status, 400);
  assert.equal(used(), 0, '名字不合法不扣额度');
  res = await post(streamPOST, { name: '张云帆', birth: { kind: 'due', dueStart: '2027-01-01', dueEnd: '2026-01-01' } });
  assert.equal(res.status, 400);
  data = (await res.json()) as { error?: string };
  assert.match(data.error ?? '', /不能早于/);
  assert.equal(used(), 0, '出生信息不合法不扣额度');
  res = await streamPOST(new Request(URL_, { method: 'POST', headers: { 'x-user-id': UID }, body: '不是 JSON' }));
  assert.equal(res.status, 400, '请求体不是 JSON：400');
  assert.equal(used(), 0);
  console.log('interpret stream route validates before charging quota');

  // ── 事实接口 ──
  res = await post(factsPOST, { name: '张云帆' });
  assert.equal(res.status, 200);
  const facts = (await res.json()) as Record<string, unknown>;
  assert.equal(facts.surname, '张');
  assert.equal(facts.given, '云帆');
  assert.equal('parentsChartText' in facts, false, '只给模型看的父母命盘文字不发到浏览器');
  assert.equal(used(), 0, '事实接口不占额度');

  res = await post(factsPOST, { name: '张子安', birth: { kind: 'due', dueStart: '2027-03-01', dueEnd: '2027-03-31' }, parents: { father: goodRequest.father, mother: goodRequest.mother } });
  assert.equal(res.status, 200);
  const withParents = (await res.json()) as { issues?: string[]; parents?: unknown[]; parentsChartText?: unknown };
  assert.equal(withParents.parents?.length, 2);
  assert.equal(withParents.parentsChartText, undefined);
  assert.ok(withParents.issues?.some(i => /相害/.test(i)), '注意事项照常返回，不拒绝');
  assert.equal(used(), 0);

  res = await post(factsPOST, { name: '赵钱孙李周' });
  assert.equal(res.status, 400);
  console.log('interpret facts route is free and strips model-only text');

  closeDb();
  console.log('Qiming interpret route regressions passed');
}

main().catch(e => { console.error(e); process.exitCode = 1; });
