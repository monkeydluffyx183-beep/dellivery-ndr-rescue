import fs from 'node:fs';
import path from 'node:path';
import { ConversationRecord } from '../types.js';

export class ConversationStore {
  private byId = new Map<string, ConversationRecord>();
  private byAwb = new Map<string, string>();
  private readonly persistPath?: string;

  constructor(persistPath?: string) {
    this.persistPath = persistPath;
    if (persistPath && fs.existsSync(persistPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(persistPath, 'utf8')) as ConversationRecord[];
        for (const c of raw) {
          this.byId.set(c.id, c);
          this.byAwb.set(c.awb, c.id);
        }
      } catch {
        // Ignore corrupt cache on startup
      }
    }
  }

  save(conv: ConversationRecord): void {
    this.byId.set(conv.id, conv);
    this.byAwb.set(conv.awb, conv.id);
    this.flush();
  }

  get(id: string): ConversationRecord | undefined {
    return this.byId.get(id);
  }

  getByAwb(awb: string): ConversationRecord | undefined {
    const id = this.byAwb.get(awb);
    return id ? this.byId.get(id) : undefined;
  }

  list(): ConversationRecord[] {
    return Array.from(this.byId.values()).sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
  }

  private flush(): void {
    if (!this.persistPath) return;
    const dir = path.dirname(this.persistPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.persistPath, JSON.stringify(this.list(), null, 2));
  }
}
