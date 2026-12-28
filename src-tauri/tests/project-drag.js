// Synthetic HTML drag events inside the actual OS WebView verify the Rust IPC
// and renderer together. Physical mouse dragging is covered by the UI suite.
(async () => {
  const checks = []; const errors = [];
  const assert = (ok, message) => { if (!ok) throw new Error(message); checks.push(message); };
  const wait = async (test, message) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) { if (await test()) return; await new Promise(resolve => setTimeout(resolve, 70)); }
    throw new Error(`Timeout: ${message}`);
  };
  window.addEventListener('error', event => errors.push(event.message));
  window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
  const report = result => window.__TAURI_INTERNALS__.invoke('eucaly_smoke_report', { result });
  try {
    await wait(async () => {
      if (!window.eucaly) return false;
      const s = await window.eucaly.call('state'); return s.runtimes.some(r => r.status === 'running') && document.querySelector('.project-select');
    }, 'seeded command and project');
    const before = await window.eucaly.call('state'); const alpha = before.projects[0];
    const command = before.processes.find(p => p.name === 'Application A'); const pid = before.runtimes.find(r => r.id === command.id).pid;
    const beta = await window.eucaly.call('projects.add', { root: `${alpha.root}/Reorder Beta`, workspaceId: alpha.workspaceId, name: 'Reorder Beta' });
    const gamma = await window.eucaly.call('projects.add', { root: `${alpha.root}/Reorder Gamma`, workspaceId: alpha.workspaceId, name: 'Reorder Gamma' });
    const order = () => [...document.querySelectorAll('.project-group')].map(element => element.dataset.projectId).join(',');
    const expectOrder = ids => wait(() => order() === ids.join(','), 'project order');
    await expectOrder([alpha.id, beta.id, gamma.id]);
    assert(document.documentElement.dataset.desktop === 'tauri', 'Tauri adapter is active');
    const drag = (sourceId, targetId, position) => {
      const source = document.querySelector(`[data-project-id="${sourceId}"] .project-select`);
      const target = document.querySelector(`[data-project-id="${targetId}"] .project-heading`);
      const box = target.getBoundingClientRect(); const dataTransfer = new DataTransfer();
      source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      const event = type => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: box.left + 40, clientY: position === 'before' ? box.top + 2 : box.bottom - 2 });
      target.dispatchEvent(event('dragover')); target.dispatchEvent(event('drop'));
      source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
    };
    drag(gamma.id, alpha.id, 'before'); await expectOrder([gamma.id, alpha.id, beta.id]);
    assert(true, 'WebKit project drag moves upward through Rust IPC');
    drag(gamma.id, beta.id, 'after'); await expectOrder([alpha.id, beta.id, gamma.id]);
    assert(true, 'WebKit project drag moves below the final project');
    const alphaButton = document.querySelector(`[data-project-id="${alpha.id}"] .project-select`);
    alphaButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    await expectOrder([beta.id, alpha.id, gamma.id]); assert(true, 'Keyboard project move works in native WebView');
    const after = await window.eucaly.call('state');
    assert(after.runtimes.find(r => r.id === command.id).pid === pid && after.trusted[command.id], 'Moving projects preserves command PID and trust');
    assert(JSON.stringify(before.processes) === JSON.stringify(after.processes), 'Moving projects preserves command definitions');
    assert(document.querySelectorAll('.project-dragging, .project-drop-before, .project-drop-after').length === 0, 'Drag state is cleared after dropping');
    assert(errors.length === 0, 'No native WebView JavaScript errors');
    await window.eucaly.call('window.open', { workspaceId: alpha.workspaceId });
    await report({ ok: true, checks, userAgent: navigator.userAgent, projectOrder: [beta.id, alpha.id, gamma.id] });
  } catch (error) { await report({ ok: false, error: String(error), checks, errors }); }
})();
