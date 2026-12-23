import type { SourceIndexBundle } from './source-index';
import { exclusivelySelected, SessionUsage, trackAttachments, type AttachmentOwners } from './session-usage';
import type {
  AttachmentMeta,
  AttachmentRecord,
  ChatSession,
  ExportedSessionBundle,
  StoredMessage,
} from './types';

const DB_NAME = 'gtidle-agent-db-v1';
const DB_VERSION = 2;
export interface Notes { enabled: boolean; text: string }

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

// Limit peak memory for long histories. Continue by primary key within the same transaction.
async function scanRecords<T extends { id: string }>(store: IDBObjectStore, visit: (record: T) => void): Promise<void> {
  let range: IDBKeyRange | undefined;
  const limit = 128;
  for (;;) {
    const page = await idbReq<T[]>(store.getAll(range, limit));
    for (const record of page) visit(record);
    if (page.length < limit) return;
    range = IDBKeyRange.lowerBound(page[page.length - 1].id, true);
  }
}

function newSession(title: string, gameVersion?: string): ChatSession {
  const now = Date.now();
  return {
    id: `sess_${now}_${Math.random().toString(36).slice(2, 8)}`,
    title, gameVersion, createdAt: now, updatedAt: now, messageCount: 0,
  };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
  const bin = atob(b64 ?? '');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export async function compressImageToAttachment(
  fileOrBlob: Blob,
  name?: string,
  maxEdge = 1280,
  quality = 0.84,
): Promise<AttachmentRecord> {
  const bitmap = await createImageBitmap(fileOrBlob);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 2D Canvas 压缩图片');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        b => {
          if (b) resolve(b);
          else {
            canvas.toBlob(
              jb => (jb ? resolve(jb) : reject(new Error('图片编码失败'))),
              'image/jpeg',
              quality,
            );
          }
        },
        'image/webp',
        quality,
      );
    });
    return {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      mime: outBlob.type || 'image/webp',
      width,
      height,
      size: outBlob.size,
      name,
      createdAt: Date.now(),
      blob: outBlob,
    };
  } finally {
    bitmap.close();
  }
}

export class AgentStorage {
  constructor(private readonly scope?: string) {}

  async readNotes(): Promise<Notes> {
    const db = await this.openDb();
    const store = db.transaction('preferences').objectStore('preferences');
    return (await idbReq<Notes | undefined>(store.get('notes'))) ?? { enabled: false, text: '' };
  }

  async saveNotes(notes: Notes): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction('preferences', 'readwrite');
    tx.objectStore('preferences').put(notes, 'notes');
    await txDone(tx);
  }

  close(): void { void this.dbPromise?.then(db => db.close(), () => {}); }

  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(this.scope ? `${DB_NAME}:mp:${this.scope}` : DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('preferences')) db.createObjectStore('preferences');
        if (!db.objectStoreNames.contains('sessions')) {
          const store = db.createObjectStore('sessions', { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('messages')) {
          const store = db.createObjectStore('messages', { keyPath: 'id' });
          store.createIndex('by_session', 'sessionId', { unique: false });
        }
        if (!db.objectStoreNames.contains('attachments')) {
          db.createObjectStore('attachments', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sourceCache')) {
          db.createObjectStore('sourceCache', { keyPath: 'version' });
        }
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error ?? new Error('无法打开 IndexedDB'));
    });
    return this.dbPromise;
  }

  async listSessions(): Promise<ChatSession[]> {
    const db = await this.openDb();
    const tx = db.transaction('sessions', 'readonly');
    const all = await idbReq<ChatSession[]>(tx.objectStore('sessions').getAll());
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async createSession(title = '新对话', gameVersion?: string): Promise<ChatSession> {
    const session = newSession(title, gameVersion);
    const db = await this.openDb();
    const tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put(session);
    await txDone(tx);
    return session;
  }

  async updateSession(session: ChatSession): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put(session);
    await txDone(tx);
  }

  async sessionUsage(): Promise<SessionUsage> {
    const db = await this.openDb();
    const tx = db.transaction(['sessions', 'messages', 'attachments']);
    const usage = new SessionUsage(await idbReq(tx.objectStore('sessions').getAll()));
    await scanRecords<StoredMessage>(tx.objectStore('messages'), m => usage.addMessage(m));
    await scanRecords<AttachmentRecord>(tx.objectStore('attachments'), a => usage.addAttachment(a));
    return usage;
  }

  async deleteSessions(selected: ChatSession[], gameVersion?: string): Promise<ChatSession[]> {
    const db = await this.openDb();
    const tx = db.transaction(['sessions', 'messages', 'attachments'], 'readwrite');
    const sessions = tx.objectStore('sessions');
    const remaining = new Map((await idbReq<ChatSession[]>(sessions.getAll())).map(s => [s.id, s]));
    const ids = new Set(selected.map(s => s.id));
    for (const s of selected) {
      const latest = remaining.get(s.id);
      if (!latest || latest.updatedAt !== s.updatedAt || latest.messageCount !== s.messageCount) {
        throw new Error('会话已发生变化，请重新选择。');
      }
      remaining.delete(s.id);
    }
    const messages = tx.objectStore('messages');
    const owners: AttachmentOwners = new Map();
    const remove: string[] = [];
    await scanRecords<StoredMessage>(messages, m => {
      trackAttachments(owners, m);
      if (ids.has(m.sessionId)) remove.push(m.id);
    });
    const attachments = tx.objectStore('attachments');
    try {
      for (const id of ids) sessions.delete(id);
      for (const id of remove) messages.delete(id);
      for (const [id, refs] of owners) if (exclusivelySelected(refs, ids)) attachments.delete(id);
      if (!remaining.size) {
        const next = newSession('新对话', gameVersion);
        sessions.add(next);
        remaining.set(next.id, next);
      }
    } catch (error) {
      tx.abort();
      throw error;
    }
    await txDone(tx);
    return [...remaining.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getMessages(sessionId: string): Promise<StoredMessage[]> {
    const db = await this.openDb();
    const tx = db.transaction('messages', 'readonly');
    const idx = tx.objectStore('messages').index('by_session');
    const list = await idbReq<StoredMessage[]>(idx.getAll(sessionId));
    return list.sort((a, b) => a.seq - b.seq || a.createdAt - b.createdAt);
  }

  async appendMessage(msg: StoredMessage): Promise<ChatSession> {
    const db = await this.openDb();
    const tx = db.transaction(['messages', 'sessions'], 'readwrite');
    const sStore = tx.objectStore('sessions');
    const existing = await idbReq<ChatSession | undefined>(sStore.get(msg.sessionId));
    // Another tab may have removed this session while a reply was streaming.
    if (!existing) throw new Error('会话已被删除，请切换会话或新建对话。');
    existing.updatedAt = Math.max(existing.updatedAt, msg.createdAt);
    existing.messageCount = (existing.messageCount || 0) + 1;
    if (msg.role === 'user' && (existing.title === '新对话' || !existing.title.trim())) {
      const firstLine = msg.content.trim().split(/\r?\n/)[0] ?? '';
      if (firstLine) existing.title = firstLine.slice(0, 28);
    }
    tx.objectStore('messages').put(msg);
    sStore.put(existing);
    await txDone(tx);
    return existing;
  }

  async putAttachment(record: AttachmentRecord): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction('attachments', 'readwrite');
    tx.objectStore('attachments').put(record);
    await txDone(tx);
  }

  async getAttachment(id: string): Promise<AttachmentRecord | null> {
    const db = await this.openDb();
    const tx = db.transaction('attachments', 'readonly');
    const rec = await idbReq<AttachmentRecord | undefined>(tx.objectStore('attachments').get(id));
    return rec ?? null;
  }

  async getSourceCache(version: string): Promise<SourceIndexBundle | null> {
    const db = await this.openDb();
    const tx = db.transaction('sourceCache', 'readonly');
    const rec = await idbReq<SourceIndexBundle | undefined>(tx.objectStore('sourceCache').get(version));
    return rec ?? null;
  }

  async putSourceCache(bundle: SourceIndexBundle): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction('sourceCache', 'readwrite');
    tx.objectStore('sourceCache').put(bundle);
    await txDone(tx);
  }

  async exportSessionJson(sessionId: string): Promise<ExportedSessionBundle> {
    const sessions = await this.listSessions();
    const session = sessions.find(s => s.id === sessionId);
    if (!session) throw new Error('会话不存在');
    const messages = await this.getMessages(sessionId);
    const attIds = new Set<string>();
    for (const m of messages) {
      for (const id of m.attachmentIds ?? []) attIds.add(id);
    }
    const attachments: Array<AttachmentMeta & { dataUrl: string }> = [];
    for (const id of attIds) {
      const rec = await this.getAttachment(id);
      if (!rec) continue;
      const dataUrl = await blobToDataUrl(rec.blob);
      attachments.push({
        id: rec.id,
        mime: rec.mime,
        width: rec.width,
        height: rec.height,
        size: rec.size,
        name: rec.name,
        createdAt: rec.createdAt,
        dataUrl,
      });
    }
    return {
      format: 'gtidle-agent-export-v1',
      exportedAt: new Date().toISOString(),
      session,
      messages,
      attachments,
    };
  }

  async importSessionJson(rawJson: string): Promise<ChatSession> {
    const parsed = JSON.parse(rawJson) as Partial<ExportedSessionBundle>;
    if (parsed.format !== 'gtidle-agent-export-v1' || !parsed.session || !Array.isArray(parsed.messages)) {
      throw new Error('无效的 GTIdle AI 助手会话导出文件');
    }
    const now = Date.now();
    const newSessionId = `sess_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const idMap = new Map<string, string>();
    const db = await this.openDb();
    const tx = db.transaction(['sessions', 'messages', 'attachments'], 'readwrite');
    const attStore = tx.objectStore('attachments');

    for (const att of parsed.attachments ?? []) {
      if (!att?.id || !att.dataUrl) continue;
      const nextAttId = `att_${now}_${Math.random().toString(36).slice(2, 8)}`;
      idMap.set(att.id, nextAttId);
      const blob = dataUrlToBlob(att.dataUrl);
      attStore.put({
        id: nextAttId,
        mime: att.mime || blob.type,
        width: att.width || 0,
        height: att.height || 0,
        size: blob.size,
        name: att.name,
        createdAt: att.createdAt || now,
        blob,
      } satisfies AttachmentRecord);
    }

    const msgStore = tx.objectStore('messages');
    let seq = 1;
    for (const m of parsed.messages) {
      const nextMsg: StoredMessage = {
        ...m,
        id: `msg_${now}_${seq}_${Math.random().toString(36).slice(2, 6)}`,
        sessionId: newSessionId,
        seq: seq++,
        attachmentIds: m.attachmentIds?.map(oldId => idMap.get(oldId) ?? oldId),
      };
      msgStore.put(nextMsg);
    }

    const importedSession: ChatSession = {
      id: newSessionId,
      title: `${parsed.session.title || '导入会话'} (导入)`,
      gameVersion: parsed.session.gameVersion,
      createdAt: parsed.session.createdAt || now,
      updatedAt: now,
      messageCount: parsed.messages.length,
    };
    tx.objectStore('sessions').put(importedSession);
    await txDone(tx);
    return importedSession;
  }
}

export function formatSessionAsMarkdown(
  session: ChatSession,
  messages: StoredMessage[],
  opts?: { includeThinking?: boolean; includeToolResults?: boolean },
): string {
  const includeThinking = opts?.includeThinking ?? true;
  const includeToolResults = opts?.includeToolResults ?? true;
  const lines: string[] = [
    `# ${session.title || 'GTIdle AI 助手会话'}`,
    '',
    `- 导出时间：${new Date().toLocaleString()}`,
    `- 游戏版本：${session.gameVersion || '未知'}`,
    `- 消息数量：${messages.length}`,
    '',
    '---',
    '',
  ];

  for (const m of messages) {
    const ts = new Date(m.createdAt).toLocaleTimeString();
    if (m.role === 'user') {
      lines.push(`## 玩家 (${ts})`, '');
      if (m.attachmentIds?.length) {
        lines.push(`> 附带 ${m.attachmentIds.length} 张图片`, '');
      }
      lines.push(m.content || '(空)', '');
    } else if (m.role === 'assistant') {
      lines.push(`## AI 助手 (${ts})`, '');
      if (includeThinking && m.reasoning_content?.trim()) {
        lines.push('<details><summary>思考过程</summary>', '', m.reasoning_content.trim(), '', '</details>', '');
      }
      if (m.tool_calls?.length) {
        lines.push('**调用工具：**');
        for (const tc of m.tool_calls) {
          lines.push(`- \`${tc.function.name}\` \`${tc.function.arguments.slice(0, 180)}\``);
        }
        lines.push('');
      }
      if (m.content?.trim()) {
        lines.push(m.content.trim(), '');
      }
    } else if (m.role === 'tool' && includeToolResults) {
      const snippet = m.content.length > 1200 ? `${m.content.slice(0, 1200)}\n...(已截断)` : m.content;
      lines.push(`<details><summary>工具返回：${m.tool_name || m.tool_call_id || 'tool'}</summary>`, '', '```json', snippet, '```', '', '</details>', '');
    }
  }
  return lines.join('\n');
}
