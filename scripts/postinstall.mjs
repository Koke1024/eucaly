import fs from 'node:fs/promises';
import path from 'node:path';
// node-pty のプリビルドに含まれる spawn-helper は実行権限なしで展開され、そのままでは
// PTY 起動が `posix_spawnp failed` になる。以前は Electron 向けの再ビルド（electron-rebuild）が
// 実行可能なバイナリを作っていたが、Electron 版の廃止でそれが無くなったため、ここで権限だけを付ける。
// 同梱エンジン側のコピーには scripts/tauri-prepare.mjs が同じ処理をしている。Windows には spawn-helper が無い。
if (process.platform !== 'win32') {
  const prebuilds = path.resolve('node_modules/node-pty/prebuilds');
  for (const entry of await fs.readdir(prebuilds).catch(() => [])) {
    await fs.chmod(path.join(prebuilds, entry, 'spawn-helper'), 0o755).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
