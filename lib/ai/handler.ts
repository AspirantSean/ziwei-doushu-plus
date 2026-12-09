/**
 * /api/interpret、/api/heming、/api/jiemeng 共用的处理流程：
 *   读配置 → 限流 → 读 body → 校验并组装 messages → 以 SSE 流式转发 DeepSeek 的增量。
 *
 * 前端约定的响应格式（各处调用点一致）：
 *   每个增量一行  data: {"delta":{"text":"..."}}
 *   结束标记      data: [DONE]
 *
 * 业务错误（没配 Key、余额不足、限流…）也走这个流返回：前端对非 2xx 只会显示一句
 * 笼统的「解读失败」，走流才能把真实原因显示在对话里。请求本身不合法才返回 4xx。
 */
import {
  AiConfigError,
  AiUpstreamError,
  getAiConfig,
  streamChat,
  userKeyFrom,
  type AiConfig,
  type ChatMessage,
} from './deepseek';
import { clientKey, takeRateLimitSlot } from './rate-limit';
import { consumeQuota, quotaMessage, type QuotaKind } from './quota';
import type { ZiweiChart } from '@/lib/ziwei/types';

/** 请求不合法（前端会显示通用的失败提示） */
export class RequestError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
  }
}

const MAX_BODY_BYTES = 300_000;
const MAX_HISTORY_TURNS = 12;
const MAX_MESSAGE_CHARS = 4000;

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  // 放在 Nginx 后面时禁用缓冲，否则增量会被攒成一整块才到浏览器
  'X-Accel-Buffering': 'no',
};

const sseEvent = (text: string) => `data: ${JSON.stringify({ delta: { text } })}\n\n`;
const SSE_DONE = 'data: [DONE]\n\n';
const sseError = (reason: string) => sseEvent(`**【暂不可用】**\n${reason}`);

function errorStream(reason: string): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(sseError(reason) + SSE_DONE));
      controller.close();
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}

async function readJsonBody(req: Request): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) throw new RequestError('请求体过大', 413);
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new RequestError('请求体过大', 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError('请求体不是合法的 JSON');
  }
}

// ─── 入参校验（body 来自客户端，不能直接信任）──────────────────

export function asChart(value: unknown, field: string): ZiweiChart {
  if (!value || typeof value !== 'object') throw new RequestError(`${field} 缺失`);
  const chart = value as ZiweiChart;
  if (!Array.isArray(chart.palaces) || chart.palaces.length !== 12) {
    throw new RequestError(`${field}.palaces 应为十二宫`);
  }
  return chart;
}

export function asHistory(value: unknown): ChatMessage[] {
  if (!Array.isArray(value) || value.length === 0) throw new RequestError('messages 应为非空数组');
  const out: ChatMessage[] = [];
  for (const m of value) {
    const role = (m as { role?: unknown })?.role;
    const content = (m as { content?: unknown })?.content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const trimmed = content.trim();
    if (trimmed) out.push({ role, content: trimmed.slice(0, MAX_MESSAGE_CHARS) });
  }
  if (!out.length) throw new RequestError('messages 中没有有效消息');

  // 只带最近几轮；截断后若开头是 assistant，去掉它，让对话从 user 开始
  let recent = out.slice(-MAX_HISTORY_TURNS);
  while (recent.length && recent[0].role === 'assistant') recent = recent.slice(1);
  return recent;
}

export function asOptionalText(value: unknown, max = 2000): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

// ─── 主流程 ──────────────────────────────────────────────────

export async function aiStreamHandler(
  req: Request,
  buildMessages: (body: unknown) => ChatMessage[],
  opts: { quota?: QuotaKind } = {},
): Promise<Response> {
  // 默认计入「解读」额度；解梦等另立额度的接口通过 opts.quota 指定
  const quota: QuotaKind = opts.quota ?? 'interpret';
  let cfg: AiConfig;
  try {
    cfg = getAiConfig(userKeyFrom(req));
  } catch (e) {
    return errorStream((e as Error).message);
  }

  if (!takeRateLimitSlot(clientKey(req), cfg.rateLimitPerMinute)) {
    return errorStream(`请求过于频繁（每分钟最多 ${cfg.rateLimitPerMinute} 次），请稍后再试。`);
  }

  // 每日免费额度（自带密钥的不计）
  if (!consumeQuota(req, quota, cfg.usingUserKey)) {
    return errorStream(quotaMessage(quota));
  }

  let body: unknown;
  let messages: ChatMessage[];
  try {
    body = await readJsonBody(req);
    messages = buildMessages(body);
  } catch (e) {
    const err = e instanceof RequestError ? e : new RequestError('请求处理失败');
    return Response.json({ error: err.message }, { status: err.status });
  }

  return streamResponse(messages, cfg, req.signal);
}

function streamResponse(messages: ChatMessage[], cfg: AiConfig, requestSignal: AbortSignal | null): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  const signal = typeof AbortSignal.any === 'function' && requestSignal
    ? AbortSignal.any([requestSignal, abort.signal])
    : (requestSignal ?? abort.signal);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true; // 消费端已断开
        }
      };

      try {
        await streamChat(messages, cfg, text => write(sseEvent(text)), signal);
      } catch (e) {
        if (signal.aborted) return; // 客户端已离开，不必再写
        const friendly = e instanceof AiConfigError || e instanceof AiUpstreamError
          ? e.message
          : 'AI 服务出现内部错误，请稍后再试';
        console.error('[ai]', (e as Error)?.message ?? e);
        write(sseError(friendly));
      } finally {
        write(SSE_DONE);
        if (!closed) {
          try {
            controller.close();
          } catch { /* 已关闭 */ }
          closed = true;
        }
      }
    },
    cancel() {
      abort.abort(); // 客户端断开：中止对 DeepSeek 的请求，别白花 token
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}
