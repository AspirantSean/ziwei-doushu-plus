import { aiStreamHandler, RequestError } from '@/lib/ai/handler';
import { buildJiemengMessages, JiemengInputError, parseJiemengBody } from '@/lib/jiemeng/prompt';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 周公解梦（流式）。
 * body: { dream: string, entries: string[], situations: string[], messages: { role, content }[] }
 *   entries 只传梦象名称，词条内容由服务端从词条库取，客户端塞不进别的「传统释义」；
 *   messages 是解读之后的追问对话，首次解读时为空。
 * 额度另立一类（每天 5 次），解读和每次追问各算一次；自带密钥的不计。
 */
export async function POST(req: Request) {
  return aiStreamHandler(req, body => {
    try {
      return buildJiemengMessages(parseJiemengBody(body));
    } catch (e) {
      // 请求不合法：把具体原因以 4xx 返回，前端会显示出来
      if (e instanceof JiemengInputError) throw new RequestError(e.message, e.status);
      throw e;
    }
  }, { quota: 'jiemeng' });
}
