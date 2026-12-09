/**
 * 生成 lib/qiming/data/trad-simp.generated.ts：繁 → 简 对照表。
 *
 * 取自 shunshi-kangxi-core 的字表：每个简体主条目都记着它的繁体形（t 字段）。
 * 规则与 build-corpus.ts 里的 loadTradToSimp 一致：繁体形自身也是常用字的（乾、徵这类）不转。
 *
 * 为什么不用字库包自带的反查（resolveChar）：它只折叠康熙笔画一致的字对，于/於、歐/欧 这类
 * 笔画不同的不转——对五格是对的（姓名学按繁体笔画算），但「名字解读」要把繁体输入先变成简体
 * 才能拆姓、找出处，所以需要一张完整的表。
 *
 * 数据文件是压缩包、按包的 exports 又不能深层导入，所以离线生成、存进仓库，运行时直接读这张表。
 *
 * 用法：npx tsx scripts/qiming/build-trad-simp.ts（或 npm run qiming:build）
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'lib', 'qiming', 'data', 'trad-simp.generated.ts');

const require = createRequire(import.meta.url);
const main = require.resolve('shunshi-kangxi-core');
const chars: Record<string, { t?: string; src?: string }> = JSON.parse(
  gunzipSync(require('node:fs').readFileSync(join(dirname(main), '..', 'data', 'chars.json.gz'))).toString('utf8'),
).chars;

const pairs = new Map<string, string>();
for (const [simple, entry] of Object.entries(chars)) {
  if (!entry.t) continue;
  for (const trad of Array.from(entry.t)) {
    if (trad === simple) continue;
    const self = chars[trad];
    if (self && self.src === 'b' && !self.t) continue; // 乾、徵 这类自身是常用字的保留
    if (!pairs.has(trad)) pairs.set(trad, simple);
  }
}
const sorted = [...pairs.entries()].sort(([a], [b]) => a.codePointAt(0)! - b.codePointAt(0)!);
const packed = sorted.map(([trad, simple]) => trad + simple).join('');

const body = `/**
 * 繁 → 简 对照表。由 scripts/qiming/build-trad-simp.ts 生成，不要手改（npm run qiming:build 会重建）。
 * 每两个字一组：「繁简繁简…」。乾、徵这类繁体形自身也是常用字的没有收。
 */
export const TRAD_TO_SIMP = ${JSON.stringify(packed)};
`;
writeFileSync(OUT, body);
console.log(`已生成 ${OUT}：${sorted.length} 组繁简对`);
