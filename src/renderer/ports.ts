// netstat and lsof return numeric listeners. Never use the path or host from command output.
export function portUrl(address: string, localUrl?: string) {
  const match = /^(\*|localhost|[\d.]+|\[[\da-f:]+\]):(\d{1,5})$/i.exec(address);
  if (!match || +match[2] < 1 || +match[2] > 65535) return;
  let host = match[1];
  if (host === '*' || host === '0.0.0.0') host = '127.0.0.1';
  if (host === '[::]') host = '[::1]';
  const port = +match[2];
  let secure = port === 443;
  if (localUrl) {
    try {
      const hint = new URL(localUrl);
      if (Number(hint.port || (hint.protocol === 'https:' ? 443 : 80)) === port) {
        secure = hint.protocol === 'https:';
        if (hint.hostname === 'localhost' && ['127.0.0.1', '[::1]'].includes(host)) host = 'localhost';
      }
    } catch { /* Use the listener alone. */ }
  }
  try { return new URL((secure ? 'https://' : 'http://') + host + ':' + port).origin; }
  catch { return; }
}
