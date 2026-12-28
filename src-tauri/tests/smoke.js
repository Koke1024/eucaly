// Only compiled with Cargo's smoke-test feature. Runs inside the real OS WebView.
(async () => {
  const checks = []; const errors = []; const terminalLayouts = []; const diagnostics = [];
  window.addEventListener('error', event => errors.push(event.message));
  window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
  const wait = async (fn, label) => { const end = Date.now() + 20000; while (Date.now() < end) { if (await fn()) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error(`Timeout: ${label}`); };
  const assert = (condition, label) => { if (!condition) throw new Error(label); checks.push(label); };
  const button = text => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === text || el.getAttribute('aria-label') === text);
  const fill = (element, value) => { if (!element) throw new Error('Missing input'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true })); };
  const report = result => window.__TAURI_INTERNALS__.invoke('eucaly_smoke_report', { result });
  try {
    await wait(() => window.eucaly && document.querySelectorAll('.process-select').length === 2, 'frontend bridge and seeded project');
    await window.eucaly.call('settings.update', { language: 'ja' });
    await wait(() => document.documentElement.lang === 'ja' && button('設定'), 'Japanese workspace');
    button('設定').click();
    await wait(() => document.querySelector('[data-testid="language"]'), 'Japanese settings');
    const language = document.querySelector('[data-testid="language"]');
    assert(language.value === 'ja' && button('設定を保存'), 'Japanese settings and accessible labels');
    language.value = 'en';
    language.dispatchEvent(new Event('change', { bubbles: true }));
    button('設定を保存').click();
    await wait(() => document.documentElement.lang === 'en' && !document.querySelector('[role="dialog"]') && button('Settings'), 'English workspace');
    assert((await window.eucaly.call('state')).settings.language === 'en', 'Switching language persists via native IPC');
    const previousWidth = innerWidth;
    button('Compact mode').click();
    await wait(() => document.querySelector('.compact-view') && innerWidth < 600, 'native compact size');
    button('Always on top').click();
    await wait(() => button('Always on top')?.getAttribute('aria-pressed') === 'true', 'pin compact window');
    assert(true, 'Native compact window can be pinned');
    button('Exit compact mode').click();
    await wait(() => !document.querySelector('.compact-view') && Math.abs(innerWidth - previousWidth) < 4, 'restore window');
    assert(true, 'Compact mode resizes and restores native window');
    button('Dashboard').click();
    await wait(() => document.querySelectorAll('.metric svg').length === 2 && document.querySelector('.dash-row'), 'dashboard graphs');
    const launchProject = (await window.eucaly.call('state')).projects[0];
    const config = await window.eucaly.call('launch.get', { id: launchProject.id });
    await window.eucaly.call('launch.save', { projectId: launchProject.id, ...config });
    assert(Array.isArray(await window.eucaly.call('commands.detect', { id: launchProject.id })), 'Native launch settings and script detection');
    const desktop = await window.eucaly.call('desktop.get');
    assert(typeof desktop.login === 'boolean' && desktop.shortcuts.length === 2, 'Native desktop options and login status');
    const temporary = await window.eucaly.call('processes.save', { projectId:launchProject.id, name:'Credential probe', command:'node -p process.env.EUCALY_PROBE', auto_start:false });
    try {
      const key = 'EUCALY_PROBE', value = 'probe-' + Date.now();
      await window.eucaly.call('protected.save', { id:temporary.id, key, value });
      assert(!JSON.stringify(await window.eucaly.call('state')).includes(value),'Credential value omitted from public state');
      await window.eucaly.call('tray.run',{id:temporary.id,action:'start'});
      await wait(async () => (await window.eucaly.call('processes.output',{id:temporary.id})).output.includes(value), 'read temporary OS credential on spawn');
      await window.eucaly.call('protected.save', { id:temporary.id, key });
      assert(!(await window.eucaly.call('state')).runtimes.find(r => r.id===temporary.id).secretNames.length, 'Tray launch, credential injection and deletion');
    } finally {
      await window.eucaly.call('processes.remove',{id:temporary.id});
    }
    await window.eucaly.call('desktop.recheck');
    const originalCall = window.eucaly.call;
    window.eucaly.call = async (method, args) => {
      const value = await originalCall(method, args);
      if (method === 'processes.snapshot') diagnostics.push({ method, args, value });
      return value;
    };
    window.eucaly.onEvent(event => { if (event.type === 'output' || event.type === 'reset') diagnostics.push(event); });
    assert(document.documentElement.dataset.desktop === 'tauri', 'Tauri adapter bootstrapped in native WebView');
    [...document.querySelectorAll('.process-select')].find(el => el.textContent.includes('Application A')).click();
    await wait(() => document.querySelector('.xterm-rows')?.textContent.includes('Tauri native terminal ready'), 'PTY text rendered by xterm');
    assert(document.querySelector('.status-pill').textContent === 'running', 'Channel updates render running state and native PTY output');
    const original = await window.eucaly.call('state'); const command = original.processes.find(p => p.name === 'Application A'); const pid = original.runtimes.find(r => r.id === command.id).pid;
    // Measure the real xterm rows, including its last row, against the visible
    // content box. A screenshot with only a few output lines misses this defect.
    const shell = document.querySelector('.terminal-shell');
    const measureTerminal = label => {
      const container = document.querySelector('.terminal-container');
      const screen = container.querySelector('.xterm-screen');
      const rows = [...container.querySelectorAll('.xterm-rows > div')];
      const box = container.getBoundingClientRect(); const css = getComputedStyle(container);
      const content = { top: box.top + parseFloat(css.paddingTop), bottom: box.bottom - parseFloat(css.paddingBottom), right: box.right - parseFloat(css.paddingRight) };
      const lastRow = rows.at(-1)?.getBoundingClientRect(); const grid = screen.getBoundingClientRect();
      const statusTop = document.querySelector('.terminal-status').getBoundingClientRect().top;
      const visibleBottom = Math.min(content.bottom, statusTop, window.innerHeight);
      const bottomHit = lastRow && document.elementFromPoint(grid.left + 3, lastRow.bottom - 1);
      const unobscured = Boolean(bottomHit && container.contains(bottomHit));
      const measured = { label, rows: rows.length, content, statusTop, unobscured, lastRowBottom: lastRow?.bottom, gridBottom: grid.bottom, gridRight: grid.right };
      terminalLayouts.push(measured);
      assert(Boolean(lastRow) && unobscured && lastRow.bottom <= visibleBottom + 0.5 && grid.bottom <= visibleBottom + 0.5 && grid.right <= content.right + 0.5, `Terminal grid and final row fit: ${label}`);
    };
    await new Promise(resolve => setTimeout(resolve, 250));
    measureTerminal('initial layout');
    const normalHeight = document.querySelector('.terminal-container').clientHeight;
    button('Maximize terminal').click();
    await wait(() => document.querySelector('.terminal-container').clientHeight > normalHeight, 'maximized grid');
    await new Promise(resolve => setTimeout(resolve, 250)); measureTerminal('maximized');
    button('Restore layout').click();
    await wait(() => document.querySelector('.terminal-container').clientHeight === normalHeight, 'restored grid');
    assert(document.querySelector('.terminal-shell') === shell, 'Maximize and restore preserve the mounted terminal');
    button('Hide sidebar').click();
    await wait(() => !document.querySelector('.sidebar').clientWidth, 'hidden sidebar');
    button('Show sidebar').click();
    await wait(() => document.querySelector('.sidebar').clientWidth, 'shown sidebar');
    for (const fontSize of [13, 19, 24]) {
      await window.eucaly.call('settings.update', { fontSize });
      for (const height of [301, 367, 480]) {
        shell.style.flex = 'none'; shell.style.height = `${height}px`;
        await new Promise(resolve => setTimeout(resolve, 250));
        measureTerminal(`font ${fontSize}, shell ${height}`);
      }
    }
    button('Search output').click(); await wait(() => document.querySelector('.terminal-search'), 'terminal search');
    await new Promise(resolve => setTimeout(resolve, 250)); measureTerminal('search bar open');
    button('Close search').click(); shell.style.removeProperty('flex'); shell.style.removeProperty('height');
    await window.eucaly.call('settings.update', { fontSize: original.settings.fontSize });
    await new Promise(resolve => setTimeout(resolve, 250)); measureTerminal('restored layout');
    button('Edit tags').click(); await wait(() => document.querySelector('#command-tag-input'), 'tag editor');
    fill(document.querySelector('#command-tag-input'), 'Tauri検証');
    await wait(() => !button('Add tag').disabled, 'tag input'); button('Add tag').click();
    await wait(() => document.querySelector('.tag-editor').textContent.includes('Tauri検証'), 'tag chip');
    assert(!document.querySelector('.code-input'), 'Quick tags do not expose execution settings');
    button('Save tags').click(); await wait(() => !document.querySelector('[role="dialog"]'), 'saved tags');
    const updated = await window.eucaly.call('state');
    assert(updated.processes.find(p => p.id === command.id).tags.includes('Tauri検証'), 'Tag editing persists through Rust IPC');
    assert(updated.runtimes.find(r => r.id === command.id).pid === pid && updated.trusted[command.id], 'Tag changes preserve PID and trust');
    document.querySelector('.tag-filter summary').click();
    document.querySelector('[aria-label="Filter tag 本番環境"]').click();
    await wait(() => document.querySelectorAll('.process-select').length === 1, 'tag filter');
    assert(document.querySelector('.process-select').textContent.includes('Application A'), 'Native WebView tag filter shows matching command');
    document.querySelector('.project-actions').click();
    await wait(() => document.querySelector('.scope-switch'), 'batch actions');
    const scope = document.querySelectorAll('.scope-switch button');
    assert(scope[0].getAttribute('aria-pressed') === 'true' && scope[0].querySelector('b').textContent === '1' &&
      scope[1].querySelector('b').textContent === '2', 'Matching commands are the default batch scope');
    scope[1].click();
    await wait(() => document.querySelector('.batch-scope strong')?.textContent.includes('1 hidden'), 'hidden count');
    button('Close dialog').click();
    await wait(() => !document.querySelector('[role="dialog"]'), 'batch dismissed');
    fill(document.querySelector('[aria-label="Filter projects and processes"]'), 'missing-command');
    await wait(() => document.querySelectorAll('.process-select').length === 0, 'empty filter');
    document.querySelector('.filter-summary button').click();
    await wait(() => document.querySelectorAll('.process-select').length === 2, 'clear filters');
    assert(true, 'Text and tag filters combine and clear correctly');
    button('Split right').click();
    await wait(() => document.querySelector('.split-choices button'), 'split picker');
    document.querySelector('.split-choices button').click();
    await wait(() => document.querySelectorAll('.pane-grid.right .xterm-rows').length === 2, 'two live panes');
    assert(document.querySelectorAll('.process-tab').length === 2, 'Both panes have tabs');
    button('Split down').click();
    await wait(() => document.querySelector('.pane-grid.down'), 'stacked panes');
    document.querySelector('.process-tab:not(.current) .icon-button:not(.pin-tab)').click();
    await wait(() => document.querySelectorAll('.terminal-shell').length === 1, 'close second tab');
    assert(document.querySelector('.terminal-shell') === shell, 'Switching split direction preserves the first terminal');
    button('Combined logs').click();
    await wait(() => document.querySelector('.log-stream')?.textContent.includes('Tauri native terminal ready'), 'combined logs');
    fill(document.querySelector('[aria-label="Highlight keywords"]'), 'ready');
    await wait(() => document.querySelector('.log-stream mark'), 'highlighted log');
    assert(document.querySelector('.log-stream mark').textContent === 'ready', 'Custom log highlighting');
    button('History').click();
    await wait(() => document.querySelector('.history-table tbody')?.textContent.includes('PID ' + pid), 'history via IPC');
    assert(document.querySelector('.history-table .running'), 'History identifies current command and PID');
    button('Back to workspace').click();
    await wait(() => document.querySelector('.terminal-shell'), 'return from monitor');
    button('Settings').click(); await wait(() => document.querySelector('[role="dialog"]'), 'settings dialog');
    assert(document.querySelector('[data-testid="app-version"]')?.textContent === `Eucaly ${original.versionString}`, 'Settings identifies the running app version');
    const fontLabel = [...document.querySelectorAll('label')].find(el => el.textContent.includes('Font size'));
    fill(fontLabel.querySelector('input'), '19');
    button('Save settings').click(); await wait(() => !document.querySelector('[role="dialog"]'), 'settings save');
    assert((await window.eucaly.call('state')).settings.fontSize === 19, 'Settings save through native IPC');
    button('New terminal').click(); await wait(() => document.querySelector('h1')?.textContent === 'Terminal', 'interactive terminal');
    const terminal = (await window.eucaly.call('state')).processes.find(p => p.kind === 'terminal');
    const win = original.platform === 'win32';
    await window.eucaly.call('processes.input', { id: terminal.id, data: 'echo TAURI_NATIVE_INPUT_OK' + (win ? '\r' : '\n') });
    await wait(() => document.querySelector('.xterm-rows')?.textContent.includes('TAURI_NATIVE_INPUT_OK'), 'interactive output rendered');
    assert(true, 'Interactive native PTY output renders in WebView');
    const scrollOutput = (prefix, prompt) => window.eucaly.call('processes.input', { id: terminal.id, data: win
      ? `prompt ${prompt}$G$S\rfor /L %i in (1,1,120) do @echo ${prefix} %i\r`
      : `i=1; while [ "$i" -le 120 ]; do printf "${prefix} %s\\n" "$i"; i=$((i+1)); done; printf "${prompt}> "\n` });
    await scrollOutput('layout line', 'LAST_ROW_VISIBLE');
    await wait(() => document.querySelector('.xterm-rows')?.textContent.includes('layout line 120'), 'scrolling output');
    await new Promise(resolve => setTimeout(resolve, 250));
    measureTerminal('full terminal with prompt at bottom');
    const lastRow = document.querySelector('.xterm-rows')?.lastElementChild;
    assert(lastRow?.textContent.includes('LAST_ROW_VISIBLE>'), 'Bottom prompt remains visible after scrolling output');
    await window.eucaly.call('settings.update', { fontSize: 13 });
    const terminalShell = document.querySelector('.terminal-shell');
    terminalShell.style.flex = 'none'; terminalShell.style.width = '930px'; terminalShell.style.height = '538px';
    await new Promise(resolve => setTimeout(resolve, 250));
    await scrollOutput('screenshot layout', 'SCREENSHOT_PROMPT_VISIBLE');
    await wait(() => document.querySelector('.xterm-rows')?.lastElementChild?.textContent.includes('SCREENSHOT_PROMPT_VISIBLE>'), 'screenshot-size bottom prompt');
    await new Promise(resolve => setTimeout(resolve, 250));
    measureTerminal('screenshot-size terminal with font 13 and scrolling output');
    terminalShell.style.removeProperty('flex'); terminalShell.style.removeProperty('width'); terminalShell.style.removeProperty('height');
    for (const [method, args] of [['link.open', { url: 'javascript:alert(1)' }], ['file.open', { projectId: command.projectId, path: '../../' }], ['engine.shutdown', {}]]) {
      let rejected = false; try { await window.eucaly.call(method, args); } catch { rejected = true; }
      assert(rejected, `Native boundary rejects ${method}`);
    }
    assert(errors.length === 0, `No WebView JavaScript errors: ${errors.join('; ')}`);
    await window.eucaly.call('window.open', { workspaceId: original.workspaces[0].id });
    assert(true, 'Additional workspace native window created');
    const nativeWindow = async action => {
      const value = await window.__TAURI_INTERNALS__.invoke('eucaly_smoke_window', { action });
      if (action !== 'status' || diagnostics.filter(item => item.nativeAction === 'status').length < 12) {
        diagnostics.push({ nativeAction: action, value });
      }
      return value;
    };
    const native = await nativeWindow('status');
    assert(native.tray, 'System tray icon exists');
    assert(native.windows.length === 2 && native.windows.every(w => w.title === 'Eucaly'), 'All native window titles are Eucaly');
    await nativeWindow('close-all');
    await wait(async () => (await nativeWindow('status')).windows.every(w => !w.visible), 'close hides all windows');
    const background = await window.eucaly.call('state');
    assert(background.runtimes.find(r => r.id === command.id).pid === pid, 'Closing all windows preserves the running Command PID');
    assert(background.runtimes.find(r => r.id === terminal.id).status === 'running', 'Interactive Terminal remains running in the tray');
    await nativeWindow('show');
    await wait(async () => (await nativeWindow('status')).windows.every(w => w.visible && !w.minimized), 'tray restores all workspaces');
    assert((await nativeWindow('status')).windows.length === 2, 'Tray Show reuses both existing workspace windows');
    assert(document.querySelector('h1')?.textContent === 'Terminal', 'Tray restore retains selected terminal');
    await nativeWindow('minimize');
    await wait(async () => (await nativeWindow('status')).windows.some(w => w.minimized), 'minimize native window');
    await nativeWindow('show');
    await wait(async () => (await nativeWindow('status')).windows.every(w => w.visible && !w.minimized), 'restore minimized native window');
    assert(true, 'Tray Show restores minimized windows');
    await nativeWindow('hide');
    await wait(async () => (await nativeWindow('status')).windows.every(w => !w.visible), 'tray Hide');
    assert((await window.eucaly.call('doctor')).connected, 'API remains available while hidden by tray menu');
    await nativeWindow('show');
    await wait(async () => (await nativeWindow('status')).windows.every(w => w.visible), 'tray Show after Hide');
    await report({ ok: true, checks, terminalLayouts, userAgent: navigator.userAgent, commandPid: pid });
  } catch (error) {
    const state = await window.eucaly?.call('state').catch(() => null);
    const terminal = state?.processes.find(p => p.kind === 'terminal');
    const output = terminal ? await window.eucaly.call('processes.output', { id: terminal.id }).catch(String) : null;
    await report({ ok: false, checks, terminalLayouts, error: String(error), errors, text: document.body?.innerText, output, state, diagnostics });
  }
})();
