// Native lifecycle checks, independent of whether the locked/occluded WebView paints.
// This script and its IPC are only present in smoke-test builds.
(async () => {
  const checks = [];
  const assert = (value, label) => { if (!value) throw new Error(label); checks.push(label); };
  const wait = async (check, label) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
    throw new Error(`Timeout: ${label}`);
  };
  const native = action => window.__TAURI_INTERNALS__.invoke('eucaly_smoke_window', { action });
  const report = result => window.__TAURI_INTERNALS__.invoke('eucaly_smoke_report', { result });
  try {
    await wait(async () => {
      if (!window.eucaly) return false;
      const state = await window.eucaly.call('state');
      return state.processes.some(p => p.name === 'Application A' && state.runtimes.some(r => r.id === p.id && r.pid));
    }, 'seeded running command');
    const before = await window.eucaly.call('state');
    const command = before.processes.find(p => p.name === 'Application A');
    const pid = before.runtimes.find(r => r.id === command.id).pid;
    const terminal = await window.eucaly.call('terminals.add', { projectId: command.projectId });
    const terminalPid = (await window.eucaly.call('state')).runtimes.find(r => r.id === terminal.id).pid;
    await window.eucaly.call('window.open', { workspaceId: before.workspaces[0].id });
    const status = await native('status');
    assert(status.tray, 'Native tray icon registered');
    assert(status.windows.length === 2 && status.windows.every(w => w.title === 'Eucaly'), 'Both native window titles are Eucaly');
    await native('close-all');
    await wait(async () => (await native('status')).windows.every(w => !w.visible), 'close all windows');
    const hidden = await window.eucaly.call('state');
    assert(hidden.runtimes.find(r => r.id === command.id).pid === pid, 'Window close keeps Command PID');
    assert(hidden.runtimes.find(r => r.id === terminal.id).pid === terminalPid, 'Window close keeps Terminal PID');
    assert((await window.eucaly.call('doctor')).connected, 'Engine remains connected with all windows hidden');
    await window.eucaly.call('processes.input', { id: terminal.id, data: 'printf "TRAY_BACKGROUND_OK\\n"\n' });
    await wait(async () => (await window.eucaly.call('processes.output', { id: terminal.id })).output.includes('TRAY_BACKGROUND_OK\r\n'), 'PTY output in background');
    assert(true, 'Interactive PTY accepts input and produces output while hidden');
    await native('show');
    await wait(async () => (await native('status')).windows.every(w => w.visible && !w.minimized), 'show windows');
    assert((await native('status')).windows.length === 2, 'Tray Show restores existing workspace windows');
    // Minimize/animation and pixel rendering are covered by smoke.js in an
    // unlocked desktop session, rather than this background lifecycle suite.
    await native('hide');
    await wait(async () => (await native('status')).windows.every(w => !w.visible), 'hide from menu');
    assert((await window.eucaly.call('state')).runtimes.find(r => r.id === command.id).pid === pid, 'Tray Hide keeps Command PID');
    await native('show');
    await wait(async () => (await native('status')).windows.every(w => w.visible), 'show from menu');
    // The reporter uses the same Quit handler as the real tray and native menus.
    await report({ ok: true, checks, userAgent: navigator.userAgent, commandPid: pid, terminalPid });
  } catch (error) { await report({ ok: false, checks, error: String(error), native: await native('status').catch(String) }); }
})();
