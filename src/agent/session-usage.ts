import type { AttachmentRecord, ChatSession, StoredMessage } from './types';

const encoder = new TextEncoder();
const recordBytes = (record: object) => encoder.encode(JSON.stringify(record)).byteLength;

export type AttachmentOwners = Map<string, Set<string>>;

export function trackAttachments(owners: AttachmentOwners, message: StoredMessage): void {
  for (const id of message.attachmentIds ?? []) {
    let sessions = owners.get(id);
    if (!sessions) {
      sessions = new Set();
      owners.set(id, sessions);
    }
    sessions.add(message.sessionId);
  }
}

export function exclusivelySelected(owners: Set<string>, selected: Set<string>): boolean {
  for (const id of owners) if (!selected.has(id)) return false;
  return true;
}

/** Retain byte counts and references only, never the message history or blobs. */
export class SessionUsage {
  readonly rows = new Map<string, { session: ChatSession; bytes: number; recordBytes: number }>();
  private readonly owners: AttachmentOwners = new Map();
  private readonly attachments = new Map<string, number>();
  totalBytes = 0;

  constructor(sessions: ChatSession[]) {
    for (const session of sessions) {
      const bytes = recordBytes(session);
      this.rows.set(session.id, { session, bytes, recordBytes: bytes });
      this.totalBytes += bytes;
    }
  }

  addMessage(message: StoredMessage): void {
    trackAttachments(this.owners, message);
    const row = this.rows.get(message.sessionId);
    if (!row) return;
    const bytes = recordBytes(message);
    row.recordBytes += bytes;
    row.bytes += bytes;
    this.totalBytes += bytes;
  }

  // Call after all messages. A shared image appears on each row but only once in the total.
  addAttachment({ blob, ...meta }: AttachmentRecord): void {
    const owners = this.owners.get(meta.id);
    if (!owners || this.attachments.has(meta.id) || ![...owners].some(id => this.rows.has(id))) return;
    const bytes = recordBytes(meta) + blob.size;
    this.attachments.set(meta.id, bytes);
    this.totalBytes += bytes;
    for (const id of owners) {
      const row = this.rows.get(id);
      if (row) row.bytes += bytes;
    }
  }

  reclaimableBytes(selected: Set<string>): number {
    let bytes = 0;
    for (const id of selected) bytes += this.rows.get(id)?.recordBytes ?? 0;
    for (const [id, size] of this.attachments) {
      if (exclusivelySelected(this.owners.get(id)!, selected)) bytes += size;
    }
    return bytes;
  }
}
