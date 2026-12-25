import { DEEPSEEK_DEFAULT_MODEL } from './config';
import type { StoredMessage, ThinkingMode } from './types';

// No max_tokens on the wire. Reserve the full output cap (binary K against a
// decimal 1M window), plus 5% for tokenizer, image and next-tool uncertainty.
export const FLASH = { window: 1_000_000, output: 384 * 1024, headroom: 50_000, ratio: 0.8 };

export function thresholdTokens({ window, output, headroom, ratio }: typeof FLASH): number {
  const limit = Math.floor(Math.min(window * ratio, window - output - headroom));
  if (!Number.isFinite(limit) || limit <= 0) throw new RangeError('上下文预留超过可用容量');
  return limit;
}

export const PRESSURE_LIMIT = thresholdTokens(FLASH);
export const RETAIN_TOKENS = Math.floor((FLASH.window - FLASH.output) * 0.16);

export interface Envelope {
  systemPrompt: string;
  tools: readonly unknown[];
  thinkingMode: ThinkingMode;
}

// Heuristic, not a tokenizer or a hard upper bound. Budget 1 per 2 UTF-8
// bytes including JSON punctuation/escaping, plus framing and image allowances.
const encoder = new TextEncoder();
export function estimateText(text: string): number {
  return Math.ceil(encoder.encode(text).length / 2);
}

function fields(m: StoredMessage, thinking: boolean): string {
  return JSON.stringify([m.role, m.content, m.injectedContext, m.attachmentIds,
    thinking ? m.reasoning_content : undefined, m.tool_calls, m.tool_call_id]);
}

function messageTokens(m: StoredMessage, serialized: string): number {
  return 32 + estimateText(serialized) + 4096 * (m.attachmentIds?.length ?? 0);
}

export function estimateMessage(m: StoredMessage, thinking = true): number {
  return messageTokens(m, fields(m, thinking));
}

// Rolling cache key only. Never store prompts, keys, schemas or image data in usage.
function fingerprint(hash: number, text: string): number {
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function measureContext(messages: StoredMessage[], envelope: Envelope, allowLegacy = true) {
  const header = JSON.stringify([DEEPSEEK_DEFAULT_MODEL, envelope.systemPrompt, envelope.tools, envelope.thinkingMode]);
  let hash = fingerprint(2166136261, header);
  let estimate = 64 + estimateText(header);
  let pressure = estimate;
  let anchored = false;
  for (const m of messages) {
    const serialized = fields(m, envelope.thinkingMode !== 'off');
    const size = messageTokens(m, serialized);
    const prompt = m.usage?.prompt_tokens;
    const completion = m.usage?.completion_tokens;
    estimate += size;
    pressure += size;
    if (m.role === 'assistant' && prompt && Number.isSafeInteger(prompt) && prompt > 0) {
      // prompt excludes this reply. Completion already includes thinking and
      // arguments. Don't add total_tokens, cache hits or the same prefix again.
      const next = prompt + (completion && Number.isSafeInteger(completion) && completion > 0 ? completion + 32 : size);
      if (m.promptKey === hash) {
        pressure = next;
        anchored = true;
      } else if (allowLegacy && m.promptKey === undefined && !anchored) {
        // Old versions may have sent only a small slice of the stored log.
        pressure = Math.max(estimate, next);
      }
    }
    hash = fingerprint(hash, serialized);
  }
  return { pressure, promptKey: hash };
}
