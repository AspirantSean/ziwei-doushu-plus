import { publicPack } from '@/lib/jiemeng/pack';

export const runtime = 'nodejs';
export const dynamic = 'force-static';

/**
 * 词条全文，构建时生成一份静态 JSON。
 * 解梦页在后台取一次，用来在认出的梦象旁边显示传统释义（这一步不走 AI）。
 * 在 /api/ 下，robots.txt 已经不让搜索引擎抓它。
 */
export async function GET(): Promise<Response> {
  return new Response(JSON.stringify(publicPack()), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}
