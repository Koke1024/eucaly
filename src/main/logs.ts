import { severity, type LogLine, type LogUpdate } from '../shared/monitor';

interface Stream {
  mode: 'text' | 'escape' | 'csi' | 'string' | 'terminator';
  overwrite?: boolean;
  line?: LogLine;
  resizedAt?: number;
  repaint?: string;
}

// One arrival-ordered stream per project. The cursor tracks edits independently
// of row IDs, since an older row can be completed after another command writes.
export class ProjectLogs {
  private lines: LogLine[] = [];
  private streams = new Map<string, Stream>();
  private cursor = 0;
  private cleared = 0;
  private sequence = 0;
  private length = 0;
  private acknowledged = new Map<string, number>();
  private errors = new Map<string, { unreadErrors: number; errorCursor: number }>();
  private scanned = -1;

  unread(source: string) {
    if (this.scanned !== this.cursor) {
      this.scanned = this.cursor;
      this.errors.clear();
      for (const line of this.lines) {
        if (line.revision <= (this.acknowledged.get(line.source) ?? 0) || severity(line.text) !== 'error') continue;
        const info = this.errors.get(line.source) ?? { unreadErrors: 0, errorCursor: 0 };
        info.unreadErrors++;
        info.errorCursor = Math.max(info.errorCursor, line.revision);
        this.errors.set(line.source, info);
      }
    }
    return this.errors.get(source);
  }
  acknowledge(source: string, cursor: number) {
    if (cursor <= (this.acknowledged.get(source) ?? 0) || cursor > this.cursor) return false;
    this.acknowledged.set(source, cursor);
    this.scanned = -1;
    return true;
  }

  // ConPTY replays the visible screen when resized, including old diagnostics.
  // Only skip a repaint framed by its cursor controls, never repeated log text.
  expectRepaint(source: string) {
    const stream = this.streams.get(source);
    if (stream) stream.resizedAt = Date.now();
  }

  append(source: string, data: string) {
    const stream: Stream = this.streams.get(source) || { mode: 'text' };
    this.streams.set(source, stream);
    if (stream.resizedAt) {
      data = (stream.repaint || '') + data;
      stream.repaint = undefined;
      if (Date.now() - stream.resizedAt < 1500 && data.length < 1024 * 1024) {
        while (/^\x1b\[\??25l(?:\x1b\[[\d;]*m)*\x1b\[H/.test(data)) {
          const end = data.indexOf('\x1b[?25h');
          if (end < 0) { stream.repaint = data; return; }
          data = data.slice(end + 6);
          if (!data) return;
        }
      }
      stream.resizedAt = undefined;
    }
    const revision = ++this.cursor;
    const time = Date.now();
    const write = (text: string) => {
      let line = stream.line;
      if (!line) {
        line = { id: ++this.sequence, source, time, text: '', revision };
        this.lines.push(line);
        stream.line = line;
      }
      line.revision = revision;
      this.length -= line.text.length;
      if (stream.overwrite) { line.text = ''; stream.overwrite = false; }
      if (line.text.length < 4096) {
        line.text += text.slice(0, 4096 - line.text.length);
        if (line.text.length === 4096) line.text += '…';
      }
      this.length += line.text.length;
      while (this.lines.length > 1500 || this.length > 512 * 1024) {
        const removed = this.lines.shift()!;
        this.length -= removed.text.length;
        const old = this.streams.get(removed.source);
        if (old?.line === removed) old.line = undefined;
      }
    };
    // Consume control sequences across PTY chunks. OSC titles and link targets
    // are terminal metadata, not log messages. CR-only progress replaces a row.
    for (let i = 0; i < data.length; i++) {
      const c = data[i];
      switch (stream.mode) {
        case 'string':
          if (c === '\x07' || c === '\x9c') stream.mode = 'text';
          else if (c === '\x1b') stream.mode = 'terminator';
          continue;
        case 'terminator': stream.mode = c === '\\' ? 'text' : 'string'; continue;
        case 'escape':
          stream.mode = c === '[' ? 'csi' : ']PX^_'.includes(c) ? 'string' : 'text';
          continue;
        case 'csi':
          if (c >= '@' && c <= '~') stream.mode = 'text';
          continue;
      }
      if (c === '\x1b') stream.mode = 'escape';
      else if (c === '\x9b') stream.mode = 'csi';
      else if (c === '\x9d') stream.mode = 'string';
      else if (c === '\n') { stream.line = undefined; stream.overwrite = false; }
      else if (c === '\r') stream.overwrite = true;
      else if (c === '\b' && stream.line?.text) {
        stream.line.text = stream.line.text.slice(0, -1);
        stream.line.revision = revision;
        this.length--;
      } else if (c === '\t' || c >= ' ' && (c < '\x7f' || c > '\x9f')) {
        const start = i;
        while (i + 1 < data.length && data[i + 1] >= ' ' && (data[i + 1] < '\x7f' || data[i + 1] > '\x9f')) i++;
        write(data.slice(start, i + 1));
      }
    }
  }

  finish(source: string) { this.streams.delete(source); }
  clear(source: string) {
    this.finish(source);
    this.acknowledged.delete(source);
    this.lines = this.lines.filter(line => line.source !== source);
    this.length = this.lines.reduce((total, line) => total + line.text.length, 0);
    this.cleared = ++this.cursor;
  }
  read(after = 0): LogUpdate {
    const reset = !after || after < this.cleared || after > this.cursor;
    const lines = after === this.cursor ? [] : this.lines.filter(line => reset || line.revision > after);
    return { cursor: this.cursor, first: this.lines[0]?.id ?? this.sequence + 1, reset, lines: lines.map(line => ({ ...line })) };
  }
}
