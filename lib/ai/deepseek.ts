/**
 * DeepSeek（OpenAI 兼容协议）流式调用。只用 Node 内置 fetch，不引入额外 SDK。
 *
 * 上游返回的是 SSE：每行 `data: {json}`，以 `data: [DONE]` 结束；
 * 增量文本在 choices[0].delta.content（reasoner 模型另有 delta.reasoning_content，不取）。
 */
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/** 配置缺失（没配 Key 等），提示运维怎么修 */
export class AiConfigError extends Error {}
/** 上游出错（鉴权、余额、限流、服务端错误、超时） */
export class AiUpstreamError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface AiConfig {
  apiKey: string;
  /** 是否用的是用户自带的密钥（自带密钥不计免费额度） */
  usingUserKey: boolean;
  baseUrl: string;
  model: string;
  maxTokens: number;
  /** 每个来源 IP 每分钟最多请求数 */
  rateLimitPerMinute: number;
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const n = Number(process.env[name]);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/**
 * 取 AI 配置。优先级：用户自带的密钥（请求头 x-user-api-key）> 服务端的 DEEPSEEK_API_KEY。
 * 用户密钥只存在其浏览器里、随请求带上，服务端不保存。
 */
export function getAiConfig(userKey?: string | null): AiConfig {
  const user = userKey?.trim();
  const apiKey = user || process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) throw new AiConfigError('服务端未配置 DEEPSEEK_API_KEY');
  return {
    apiKey,
    usingUserKey: !!user,
    baseUrl: (process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    model: process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat',
    maxTokens: intEnv('AI_MAX_TOKENS', 3000, 256, 8192),
    rateLimitPerMinute: intEnv('AI_RATE_LIMIT_PER_MINUTE', 20, 1, 600),
  };
}

/** 从请求头取用户自带的密钥 */
export function userKeyFrom(req: Request): string | null {
  const k = req.headers.get('x-user-api-key');
  return k && /^sk-[A-Za-z0-9]{10,}$/.test(k) ? k : null;
}

/**
 * 把上游 HTTP 状态与错误正文翻成命主/运维看得懂的中文。
 * 认证与余额类错误不带上游原文：原文里可能带着密钥的末几位
 * （「Your api key: ****abcd is invalid」），而这段话会原样显示给访客。
 * 用的是谁的密钥，就照谁的口吻说该去找谁。
 */
export function describeUpstreamError(status: number, detail: string, usingUserKey = false): string {
  if (status === 401 || status === 403) {
    return usingUserKey
      ? '你填写的 DeepSeek 密钥无效或已失效，请在「设置」里检查'
      : '站点的 DeepSeek 密钥无效或已失效，请联系站点管理员';
  }
  if (status === 402) {
    return usingUserKey
      ? '你的 DeepSeek 账户余额不足，请前往 DeepSeek 平台充值'
      : '站点提供的 AI 额度已用完，请联系站点管理员；也可以在「设置」里填入自己的 DeepSeek 密钥继续使用';
  }
  const byStatus: Record<number, string> = {
    400: '请求参数有误',
    422: '请求参数不合法',
    429: 'DeepSeek 请求过于频繁，请稍后再试',
    500: 'DeepSeek 服务暂时不可用，请稍后再试',
    503: 'DeepSeek 服务繁忙，请稍后再试',
  };
  const head = byStatus[status] ?? `DeepSeek 返回错误（HTTP ${status}）`;
  const brief = detail.replace(/\s+/g, ' ').slice(0, 160);
  return brief ? `${head}：${brief}` : head;
}

const IDLE_TIMEOUT_MS = 60_000;

/**
 * 非流式调用，要求模型直接返回一个 JSON 对象（DeepSeek 的 JSON 输出模式；
 * reasoner 系列不支持该参数，靠提示词约束）。用于需要结构化结果的场景，如起名。
 */
export async function chatJson<T = unknown>(
  messages: ChatMessage[],
  cfg: AiConfig,
  opts: { timeoutMs?: number; maxTokens?: number; temperature?: number } = {},
): Promise<T> {
  const isReasoner = cfg.model.includes('reasoner');
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        stream: false,
        max_tokens: opts.maxTokens ?? cfg.maxTokens,
        temperature: opts.temperature ?? 0.9,
        ...(isReasoner ? {} : { response_format: { type: 'json_object' } }),
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
    });
  } catch (e) {
    throw new AiUpstreamError(`无法连接 DeepSeek：${(e as Error)?.message ?? e}`);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = typeof body?.error?.message === 'string' ? body.error.message : '';
    } catch { /* 上游没给 JSON 就不带细节 */ }
    throw new AiUpstreamError(describeUpstreamError(res.status, detail, cfg.usingUserKey), res.status);
  }
  const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new AiUpstreamError('DeepSeek 返回了空内容');
  try {
    return JSON.parse(content) as T;
  } catch {
    throw new AiUpstreamError('DeepSeek 返回的内容不是合法 JSON');
  }
}

/**
 * 调用 DeepSeek 并逐段回调增量文本。
 * @param signal 外部中止信号（客户端断开等）；触发后静默返回，不算错误
 */
export async function streamChat(
  messages: ChatMessage[],
  cfg: AiConfig,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const isReasoner = cfg.model.includes('reasoner');
  const idle = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const touch = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => idle.abort(), IDLE_TIMEOUT_MS);
  };
  touch();

  const combined = typeof AbortSignal.any === 'function' && signal
    ? AbortSignal.any([signal, idle.signal])
    : (signal ?? idle.signal);

  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: cfg.maxTokens,
        // reasoner 系列不支持采样参数，传了会被拒
        ...(isReasoner ? {} : { temperature: 0.8 }),
      }),
      signal: combined,
    });
  } catch (e) {
    clearTimeout(idleTimer);
    if (signal?.aborted) return;
    if (idle.signal.aborted) throw new AiUpstreamError('DeepSeek 响应超时，请稍后再试');
    throw new AiUpstreamError(`无法连接 DeepSeek：${(e as Error)?.message ?? e}`);
  }

  if (!res.ok) {
    clearTimeout(idleTimer);
    let detail = '';
    try {
      const body = await res.json();
      detail = typeof body?.error?.message === 'string' ? body.error.message : '';
    } catch { /* 上游没给 JSON 就不带细节 */ }
    throw new AiUpstreamError(describeUpstreamError(res.status, detail, cfg.usingUserKey), res.status);
  }
  if (!res.body) {
    clearTimeout(idleTimer);
    throw new AiUpstreamError('DeepSeek 未返回响应体');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      touch();
      buffer += decoder.decode(value, { stream: true });

      // 只处理完整的行；半行留在 buffer 等下一个 chunk
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;

        let parsed: unknown;
        try { parsed = JSON.parse(data); } catch { continue; }
        const delta = (parsed as { choices?: { delta?: { content?: unknown } }[] })?.choices?.[0]?.delta;
        if (typeof delta?.content === 'string' && delta.content) onDelta(delta.content);
      }
    }
  } catch (e) {
    if (signal?.aborted) return;
    if (idle.signal.aborted) throw new AiUpstreamError('DeepSeek 响应超时，请稍后再试');
    throw new AiUpstreamError(`读取 DeepSeek 响应时中断：${(e as Error)?.message ?? e}`);
  } finally {
    clearTimeout(idleTimer);
    reader.cancel().catch(() => { /* 流已结束或对端已关闭 */ });
  }
}
