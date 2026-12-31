export type ThinkingMode = 'low' | 'high' | 'max';
export type PermissionMode = 'readonly' | 'workspace' | 'full';

export interface AgentSettings {
  apiKey: string;
  model: 'deepseek-flash';
  thinkingMode: ThinkingMode;
  permissionMode: PermissionMode;
  panelDocked: boolean;
  panelWidth: number;
}

export interface AttachmentMeta {
  id: string;
  mime: string;
  width: number;
  height: number;
  size: number;
  name?: string;
  createdAt: number;
}

export interface AttachmentRecord extends AttachmentMeta {
  blob: Blob;
}

export interface ToolCallItem {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface TokenUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}

export interface StoredMessage {
  id: string;
  sessionId: string;
  seq: number;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  /** The model reached its output limit before finishing this assistant message. */
  truncated?: boolean;
  /** DeepSeek thinking mode chain-of-thought; MUST be sent back verbatim when tools are present */
  reasoning_content?: string;
  tool_calls?: ToolCallItem[];
  tool_call_id?: string;
  tool_name?: string;
  /** Optional compact snapshot context injected into user message at send time (stored for reproducibility) */
  injectedContext?: string;
  attachmentIds?: string[];
  usage?: TokenUsage;
  /** Cache key for the projected prefix priced by usage.prompt_tokens. */
  promptKey?: number;
  /** Start of the successful API request (epoch ms). Absent on older messages. */
  requestedAt?: number;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  gameVersion?: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export interface GtosApprovalCommand {
  raw: string;
  verb: string;
  category: 'read' | 'write' | 'ui' | 'sandbox' | 'unknown';
  riskNote?: string;
}

export interface GtosApprovalRequest {
  reason: string;
  commands: GtosApprovalCommand[];
}

export interface GtosApprovalDecision {
  approvedCommands: string[];
  rejectedCommands: string[];
  userNote?: string;
}

export interface SaveSnapshot {
  id: string;
  createdAt: number;
  reason: string;
  commands: string[];
  rawSave: string;
}

export interface ExportedSessionBundle {
  format: 'gtidle-agent-export-v1';
  exportedAt: string;
  session: ChatSession;
  messages: StoredMessage[];
  attachments: Array<AttachmentMeta & { dataUrl: string }>;
}
