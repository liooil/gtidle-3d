import { projectHistory } from './context';
import { estimateText, PRESSURE_LIMIT, type Envelope } from './context-meter';
import { factoryPatternContext } from './factory-patterns';
import { DEEPSEEK_API_BASE, DEEPSEEK_DEFAULT_MODEL } from './config';
import type { StoredMessage, ThinkingMode, TokenUsage, ToolCallItem } from './types';

export interface OpenAIToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type DeepSeekContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface DeepSeekWireMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | DeepSeekContentPart[] | null;
  reasoning_content?: string;
  tool_calls?: ToolCallItem[];
  tool_call_id?: string;
}

export interface DeepSeekStreamCallbacks {
  onUsage?: (usage: TokenUsage, requestedAt: number) => void;
  onReasoningDelta?: (chunk: string) => void;
  onContentDelta?: (chunk: string) => void;
  onToolCallDelta?: (toolCalls: ToolCallItem[]) => void;
}

export interface DeepSeekTurnResult {
  requestedAt: number;
  content: string;
  reasoning_content: string;
  tool_calls: ToolCallItem[];
  finish_reason: string | null;
  usage?: TokenUsage;
}

interface GmXhrHandle {
  abort?: () => void;
}

interface GmXhrResponse {
  status: number;
  statusText: string;
  responseText: string;
}

declare const GM_xmlhttpRequest: ((details: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  timeout?: number;
  onload?: (res: GmXhrResponse) => void;
  onprogress?: (res: GmXhrResponse) => void;
  onerror?: (err: unknown) => void;
  ontimeout?: () => void;
  onabort?: () => void;
}) => GmXhrHandle) | undefined;

/**
 * Build DeepSeek Chat Completions wire messages from StoredMessage[].
 * IMPORTANT: Per DeepSeek thinking mode + tool calling spec, EVERY assistant message
 * must carry `reasoning_content` (even empty string) when `tools` are supplied.
 */
export async function buildDeepSeekMessages(
  systemPrompt: string,
  history: StoredMessage[],
  resolveAttachmentDataUrl: (id: string) => Promise<string | null>,
  thinkingEnabled: boolean,
): Promise<DeepSeekWireMessage[]> {
  const envelope = { systemPrompt, tools: [], thinkingMode: thinkingEnabled ? 'high' : 'off' } as const;
  return wireMessages(projectHistory(history, envelope), envelope, resolveAttachmentDataUrl);
}

async function wireMessages(
  projection: ReturnType<typeof projectHistory>,
  { systemPrompt, thinkingMode }: Envelope,
  resolveAttachmentDataUrl: (id: string) => Promise<string | null>,
): Promise<DeepSeekWireMessage[]> {
  const { messages: projected, pressure } = projection;
  const out: DeepSeekWireMessage[] = [{ role: 'system', content: systemPrompt }];

  // Select from raw player text only. Add whole cards to the wire copy after
  // compaction, so neither storage nor overflow recovery can carry them forward.
  const latest = projected.filter(m => m.role === 'user').at(-1);
  const cards = latest ? factoryPatternContext(latest.content) : '';
  // An anchor may already include prior cards. Reserving their small cost
  // again is conservative and keeps these optional hints out of stored history.
  const target = cards && pressure + estimateText(JSON.stringify(cards)) + 4 < PRESSURE_LIMIT
    ? latest : undefined;

  for (const m of projected) {
    if (m.role === 'user') {
      const context = [m.injectedContext, m === target ? cards : ''].filter(Boolean).join('\n');
      const fullText = context ? `${context}\n\n${m.content}` : m.content;
      if (m.attachmentIds && m.attachmentIds.length > 0) {
        const parts: DeepSeekContentPart[] = [];
        if (fullText.trim()) {
          parts.push({ type: 'text', text: fullText });
        }
        for (const aid of m.attachmentIds) {
          const dataUrl = await resolveAttachmentDataUrl(aid);
          if (dataUrl) {
            parts.push({ type: 'image_url', image_url: { url: dataUrl } });
          }
        }
        out.push({ role: 'user', content: parts.length ? parts : fullText });
      } else {
        out.push({ role: 'user', content: fullText });
      }
    } else if (m.role === 'assistant') {
      const wire: DeepSeekWireMessage = {
        role: 'assistant',
        content: m.content ?? '',
      };
      if (thinkingMode !== 'off') {
        wire.reasoning_content = m.reasoning_content ?? '';
      }
      if (m.tool_calls && m.tool_calls.length > 0) {
        wire.tool_calls = m.tool_calls;
      }
      out.push(wire);
    } else if (m.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: m.tool_call_id ?? '',
        content: m.content ?? '',
      });
    }
  }
  return out;
}

export function buildDeepSeekRequestBody(
  messages: DeepSeekWireMessage[],
  tools: OpenAIToolDef[],
  thinkingMode: ThinkingMode,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: DEEPSEEK_DEFAULT_MODEL,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (tools.length > 0) {
    body.tools = tools;
  }
  if (thinkingMode === 'off') {
    body.thinking = { type: 'disabled' };
  } else {
    body.thinking = { type: 'enabled' };
    body.reasoning_effort = thinkingMode;
  }
  return body;
}

export class SseStreamAccumulator {
  // Each transport attempt gets its own clock, including context-overflow retries.
  private readonly requestedAt = Date.now();
  private buffer = '';
  private failure?: Error;
  content = '';
  reasoning_content = '';
  finish_reason: string | null = null;
  usage: TokenUsage | undefined;
  private toolMap = new Map<number, ToolCallItem>();

  feedChunk(chunk: string, callbacks?: DeepSeekStreamCallbacks): void {
    if (!chunk) return;
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      this.processLine(rawLine, callbacks);
    }
  }

  flush(callbacks?: DeepSeekStreamCallbacks): void {
    if (this.buffer.trim()) {
      this.processLine(this.buffer, callbacks);
    }
    this.buffer = '';
  }

  getToolCalls(): ToolCallItem[] {
    return [...this.toolMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, item]) => item);
  }

  toResult(): DeepSeekTurnResult {
    if (this.failure) throw this.failure;
    const truncated = this.finish_reason === 'length' || this.finish_reason === 'max_tokens' || this.finish_reason === 'max-tokens';
    if (!truncated && this.finish_reason !== 'stop' && this.finish_reason !== 'tool_calls') {
      throw new Error(`DeepSeek 响应未正常结束（${this.finish_reason ?? '流已中断'}），未执行本次工具调用。`);
    }
    return {
      requestedAt: this.requestedAt,
      content: this.content,
      reasoning_content: this.reasoning_content,
      // Even valid-looking arguments can be a prefix of an interrupted batch.
      tool_calls: truncated ? [] : this.getToolCalls(),
      finish_reason: truncated ? 'length' : this.finish_reason,
      usage: this.usage,
    };
  }

  private processLine(rawLine: string, callbacks?: DeepSeekStreamCallbacks): void {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      this.failure = new Error('DeepSeek 响应数据不完整，未执行本次工具调用。');
      return;
    }
    if (json.error) {
      this.failure = parseApiError(200, payload);
      return;
    }

    if (json.usage && typeof json.usage === 'object') {
      this.usage = json.usage as TokenUsage;
      callbacks?.onUsage?.(this.usage, this.requestedAt);
    }

    const choices = json.choices;
    if (!Array.isArray(choices) || !choices.length) return;
    const c0 = choices[0] as Record<string, unknown>;
    if (typeof c0.finish_reason === 'string') {
      this.finish_reason = c0.finish_reason;
    }
    const delta = c0.delta as Record<string, unknown> | undefined;
    if (!delta) return;

    if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
      this.reasoning_content += delta.reasoning_content;
      callbacks?.onReasoningDelta?.(delta.reasoning_content);
    }
    if (typeof delta.content === 'string' && delta.content) {
      this.content += delta.content;
      callbacks?.onContentDelta?.(delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      let updated = false;
      for (const tc of delta.tool_calls as Array<Record<string, unknown>>) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        let entry = this.toolMap.get(idx);
        if (!entry) {
          entry = {
            id: typeof tc.id === 'string' ? tc.id : `call_${idx}`,
            type: 'function',
            function: { name: '', arguments: '' },
          };
          this.toolMap.set(idx, entry);
        }
        if (typeof tc.id === 'string' && tc.id) entry.id = tc.id;
        const fn = tc.function as Record<string, unknown> | undefined;
        if (fn) {
          if (typeof fn.name === 'string' && fn.name) entry.function.name += fn.name;
          if (typeof fn.arguments === 'string' && fn.arguments) entry.function.arguments += fn.arguments;
        }
        updated = true;
      }
      if (updated) callbacks?.onToolCallDelta?.(this.getToolCalls());
    }
  }
}

class ContextOverflowError extends Error {}

function parseApiError(status: number, bodyText: string): Error {
  try {
    const j = JSON.parse(bodyText) as { error?: { message?: string; type?: string; code?: string } };
    if (j?.error) {
      const { message, code, type } = j.error;
      const detail = `DeepSeek API 错误 (${status}): ${message || code || type}`;
      if (/context_(length|window)_exceeded|maximum context length|context window exceeded/i.test(`${code} ${type} ${message}`)) {
        return new ContextOverflowError(detail);
      }
      return new Error(detail);
    }
  } catch {
    /* ignore */
  }
  return new Error(`DeepSeek API 请求失败 (HTTP ${status}): ${bodyText.slice(0, 240)}`);
}

interface ChatParams {
  apiKey: string;
  messages: DeepSeekWireMessage[];
  tools: OpenAIToolDef[];
  thinkingMode: ThinkingMode;
  callbacks?: DeepSeekStreamCallbacks;
  signal?: AbortSignal;
}

/** Retry a rejected model request once, only after a smaller projection. Never replay tools. */
export async function requestDeepSeekStep(params: Omit<ChatParams, 'messages'> & {
  history: StoredMessage[];
  systemPrompt: string;
  resolveAttachmentDataUrl: (id: string) => Promise<string | null>;
}): Promise<DeepSeekTurnResult & { recoveredHistory?: StoredMessage[]; promptKey: number }> {
  const { history, systemPrompt, resolveAttachmentDataUrl, ...chat } = params;
  const envelope = { systemPrompt, tools: chat.tools, thinkingMode: chat.thinkingMode };
  chat.signal?.throwIfAborted();
  const first = projectHistory(history, envelope);
  const messages = await wireMessages(first, envelope, resolveAttachmentDataUrl);
  chat.signal?.throwIfAborted();
  try {
    const result = await streamDeepSeekChat({ ...chat, messages });
    return { ...result, promptKey: first.promptKey, recoveredHistory: first.messages };
  } catch (err) {
    if (!(err instanceof ContextOverflowError) || chat.signal?.aborted) throw err;
    const retry = projectHistory(history, envelope, true);
    const smaller = await wireMessages(retry, envelope, resolveAttachmentDataUrl);
    chat.signal?.throwIfAborted();
    if (JSON.stringify(smaller).length >= JSON.stringify(messages).length) throw err;
    const result = await streamDeepSeekChat({ ...chat, messages: smaller });
    return { ...result, promptKey: retry.promptKey, recoveredHistory: retry.messages };
  }
}

export function streamDeepSeekChat(params: ChatParams): Promise<DeepSeekTurnResult> {
  const { apiKey, messages, tools, thinkingMode, callbacks, signal } = params;
  if (!apiKey.trim()) {
    return Promise.reject(new Error('请先在设置中填写 DeepSeek API Key'));
  }

  const url = `${DEEPSEEK_API_BASE}/chat/completions`;
  const payload = JSON.stringify(buildDeepSeekRequestBody(messages, tools, thinkingMode));
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey.trim()}`,
  };

  if (typeof GM_xmlhttpRequest === 'function') {
    return new Promise((resolve, reject) => {
      const acc = new SseStreamAccumulator();
      let seenLen = 0;
      let settled = false;
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        fn();
      };
      let handle: GmXhrHandle | undefined;
      const onAbort = () => {
        try { handle?.abort?.(); } catch { /* ignore */ }
        done(() => reject(new DOMException('已取消生成', 'AbortError')));
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });

      handle = GM_xmlhttpRequest({
        method: 'POST',
        url,
        headers,
        data: payload,
        timeout: 180_000,
        onprogress(res) {
          if (res.status && res.status >= 400) return;
          const txt = res.responseText ?? '';
          if (txt.length > seenLen) {
            const delta = txt.slice(seenLen);
            seenLen = txt.length;
            acc.feedChunk(delta, callbacks);
          }
        },
        onload(res) {
          if (res.status < 200 || res.status >= 300) {
            done(() => reject(parseApiError(res.status, res.responseText ?? '')));
            return;
          }
          const txt = res.responseText ?? '';
          if (txt.length > seenLen) {
            acc.feedChunk(txt.slice(seenLen), callbacks);
            seenLen = txt.length;
          }
          acc.flush(callbacks);
          done(() => {
            try { resolve(acc.toResult()); } catch (err) { reject(err); }
          });
        },
        onerror(err) {
          done(() => reject(new Error(`网络请求失败：${err instanceof Error ? err.message : String(err ?? 'network error')}`)));
        },
        ontimeout() {
          done(() => reject(new Error('DeepSeek API 响应超时（180s）')));
        },
        onabort() {
          done(() => reject(new DOMException('已取消生成', 'AbortError')));
        },
      });
    });
  }

  // Fallback to native fetch (for local dev/tests outside Tampermonkey)
  return (async () => {
    const acc = new SseStreamAccumulator();
    const resp = await fetch(url, { method: 'POST', headers, body: payload, signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!resp.ok) {
      throw parseApiError(resp.status, await resp.text());
    }
    const reader = resp.body?.getReader();
    if (!reader) {
      acc.feedChunk(await resp.text(), callbacks);
      acc.flush(callbacks);
      return acc.toResult();
    }
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      acc.feedChunk(decoder.decode(value, { stream: true }), callbacks);
    }
    acc.feedChunk(decoder.decode(), callbacks);
    acc.flush(callbacks);
    return acc.toResult();
  })();
}

export async function testDeepSeekBalance(apiKey: string): Promise<{ ok: boolean; msg: string }> {
  const key = apiKey.trim();
  if (!key) return { ok: false, msg: '请先填写 API Key' };
  const url = `${DEEPSEEK_API_BASE}/user/balance`;
  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };

  const parseBalance = (status: number, text: string): { ok: boolean; msg: string } => {
    if (status < 200 || status >= 300) {
      return { ok: false, msg: parseApiError(status, text).message };
    }
    try {
      const data = JSON.parse(text) as {
        is_available?: boolean;
        balance_infos?: Array<{ currency: string; total_balance: string }>;
      };
      const parts = (data.balance_infos ?? [])
        .filter(b => /^-?\d{1,12}(?:\.\d{1,12})?$/.test(b.total_balance) && /^[A-Z]{3}$/.test(b.currency))
        .map(b => `${b.total_balance} ${b.currency}`);
      return {
        ok: true,
        msg: `连接成功${data.is_available === false ? '（余额不足）' : ''}：${parts.join(' / ') || '账号可用'}`,
      };
    } catch {
      return { ok: true, msg: '连接成功' };
    }
  };

  if (typeof GM_xmlhttpRequest === 'function') {
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers,
        timeout: 15_000,
        onload(res) { resolve(parseBalance(res.status, res.responseText ?? '')); },
        onerror() { resolve({ ok: false, msg: '网络错误，无法连接到 api.deepseek.com' }); },
        ontimeout() { resolve({ ok: false, msg: '连接超时（15s）' }); },
      });
    });
  }
  try {
    const resp = await fetch(url, { headers, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' });
    return parseBalance(resp.status, await resp.text());
  } catch (e) {
    return { ok: false, msg: `连接失败：${e instanceof Error ? e.message : String(e)}` };
  }
}
