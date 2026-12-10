/**
 * 客户端共用的 SSE 解析：/api/interpret、/api/heming、/api/qiming/explain 返回的流格式一致。
 *
 * 服务端把业务错误（没配密钥、限流、余额不足）也走流返回，首段带「**【暂不可用】**」。
 * 这个函数把那种情况识别出来、收集原因，通过 onError 交给调用方显示成错误卡片——
 * 而不是当成 AI 回复显示，也不是把原因丢掉只说一句「失败」。
 */
import { skey } from '@/lib/storage';

export interface StreamCallbacks {
  /** 收到一段增量正文 */
  onDelta: (text: string) => void;
  /** 流正常结束；full 是完整正文 */
  onDone: (full: string) => void;
  /** 出错：服务端业务错误、网络错误、HTTP 错误。msg 是给用户看的原因 */
  onError: (msg: string) => void;
}

export class StreamError extends Error {}

/** 从 SSE 文本行里取出 delta 文本；非 data 行、[DONE] 返回 null */
function parseLine(line: string): string | null {
  if (!line.startsWith('data: ')) return null;
  const data = line.slice(6);
  if (data === '[DONE]') return null;
  try {
    return JSON.parse(data).delta?.text ?? '';
  } catch {
    return null; // 半行或不合法的 JSON，跳过
  }
}

/** 用户自带的密钥（存在浏览器里），随请求带上；服务端优先用它 */
export function userApiKey(): string | null {
  try { return localStorage.getItem(skey('ziwei_user_api_key')); } catch { return null; }
}

/** 浏览器 ID：随机 UUID，存 localStorage。用于每日免费额度计数（不按 IP，IP 会变） */
const UID_KEY = 'ziwei_user_id';
export function browserId(): string {
  let id = '';
  try { id = localStorage.getItem(UID_KEY) ?? ''; } catch { /* 不可用 */ }
  if (!id) {
    id = (crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2));
    try { localStorage.setItem(UID_KEY, id); } catch { /* ignore */ }
  }
  return id;
}

/** 带上用户密钥与浏览器 ID 的 JSON 请求头 */
export function jsonHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', 'x-user-id': browserId() };
  const k = userApiKey();
  if (k) h['x-user-api-key'] = k;
  return h;
}

/**
 * POST 一个 JSON，按行缓冲解析 SSE 流。一个网络 chunk 可能只带半行 data: {...，
 * 攒到换行再解析，否则会丢字。
 */
export async function postStream(url: string, body: unknown, cb: StreamCallbacks, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) return;
    cb.onError(e instanceof Error && /fetch|network|ECONN/i.test(e.message) ? '网络连接失败，请检查网络后重试' : `请求失败（${e instanceof Error ? e.message : '未知错误'}）`);
    return;
  }

  if (res.status === 404) { cb.onError('服务端接口不存在'); return; }
  const ct = res.headers.get('content-type') ?? '';
  if (!res.ok || !res.body || !ct.includes('text/event-stream')) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    cb.onError(err?.error || `请求失败（HTTP ${res.status}）`);
    return;
  }
  if (signal?.aborted) return;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = '';
  let pending = '';
  let sawError = false;
  let errorText = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        const delta = parseLine(line);
        if (delta === null) continue;
        // 服务端业务错误：收集原因，不进正文
        if (sawError || delta.includes('【暂不可用】')) { sawError = true; errorText += delta; continue; }
        if (delta) { full += delta; cb.onDelta(delta); }
      }
    }
  } catch (e) {
    if (signal?.aborted) return;
    cb.onError(`读取响应时中断（${e instanceof Error ? e.message : '未知错误'}）`);
    return;
  }

  if (sawError) {
    const reason = errorText.replace(/\*\*【暂不可用】\*\*/, '').trim() || '服务暂不可用';
    cb.onError(reason);
    return;
  }
  cb.onDone(full);
}
