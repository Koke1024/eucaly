import { Terminal } from '@xterm/headless';
import { SerializeAddon } from '@xterm/addon-serialize';
export const MAX_OUTPUT = 10 * 1024 * 1024;
export const TRIM_OUTPUT = 7.5 * 1024 * 1024;
export class OutputBuffer {
  private urlTail = '';
  localUrl?: string;
  resetLocalUrl() { this.localUrl = undefined; this.urlTail = ''; }
  private detectLocalUrl(data: string) {
    if (this.localUrl) return;
    // Keep only the loopback origin. Never expose paths, query tokens or credentials.
    const text = this.urlTail + data;
    this.urlTail = text.slice(-128);
    if (!/https?:\/\//i.test(text)) return;
    const plain = text.replace(/\x1b\[[0-9;]*m/g, '');
    for (const match of plain.matchAll(/\b(https?):\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{1,5})(?=[/\s?#]|\x1b)/gi)) {
      const port = Number(match[3]);
      if (port < 1 || port > 65535) continue;
      const host = match[2] === '0.0.0.0' ? '127.0.0.1' : match[2];
      this.localUrl = `${match[1]}://${host}:${port}`;
      this.urlTail = '';
      break;
    }
  }
  private chunks: Buffer[] = [];
  bytes = 0;
  private lines = 0;
  seq = 0;
  readonly terminal: InstanceType<typeof Terminal>;
  private serializer = new SerializeAddon();
  constructor(cols = 100, rows = 30) {
    this.terminal = new Terminal({ cols, rows, scrollback: Math.max(0, 10000 - rows), allowProposedApi: true });
    this.terminal.loadAddon(this.serializer);
  }
  append(data: string, done: (seq: number) => void = () => {}) {
    this.detectLocalUrl(data);
    const buffer = Buffer.from(data);
    this.chunks.push(buffer); this.bytes += buffer.length; this.lines += countLF(buffer);
    const target = this.bytes > MAX_OUTPUT ? TRIM_OUTPUT : MAX_OUTPUT;
    while (this.chunks.length && (this.bytes > target || this.lines > 10000)) {
      const first = this.chunks[0];
      const excessBytes = Math.max(0, this.bytes - target);
      let cut = Math.min(first.length, excessBytes);
      if (this.lines > 10000) { let needed = this.lines - 10000; let i = 0; for (; i < first.length && needed; i++) if (first[i] === 10) needed--; cut = Math.max(cut, i); }
      if (!cut) break;
      while (cut < first.length && (first[cut] & 0xc0) === 0x80) cut++;
      this.bytes -= cut; this.lines -= countLF(first.subarray(0, cut));
      if (cut === first.length) this.chunks.shift(); else this.chunks[0] = Buffer.from(first.subarray(cut));
    }
    this.terminal.write(data, () => done(++this.seq));
  }
  async snapshot() { await this.flush(); return { seq: this.seq, data: this.serializer.serialize(), cols: this.terminal.cols, rows: this.terminal.rows }; }
  flush(): Promise<void> { return new Promise(resolve => this.terminal.write('', resolve)); }
  async clear() { await this.flush(); this.chunks = []; this.bytes = 0; this.lines = 0; this.resetLocalUrl(); this.terminal.reset(); this.seq++; }
  raw() { return Buffer.concat(this.chunks, this.bytes).toString('utf8'); }
  resize(cols: number, rows: number) { this.terminal.options.scrollback = Math.max(0, 10000 - rows); this.terminal.resize(cols, rows); }
  dispose() { this.terminal.dispose(); }
}
function countLF(data: Buffer) { let n = 0; for (const byte of data) if (byte === 10) n++; return n; }
