import { useT } from './language';
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import type { OutputEvent, ProcessDefinition, RuntimeView, Settings, Snapshot } from '../shared/types';
import { call } from './api';
import { logLocation } from '../shared/launch';
import { Icon } from './icons';
import '@xterm/xterm/css/xterm.css';
const searchDecorations = { matchBackground: '#5f5130', activeMatchBackground: '#947d42', matchOverviewRuler: '#5f5130', activeMatchColorOverviewRuler: '#947d42' };

export function TerminalPane({ process: proc, runtime, settings, error, expanded, toggleExpanded, active, split, tools }: {
  process: ProcessDefinition; runtime?: RuntimeView; settings: Settings; error: (e: unknown) => void;
  active: boolean; split: boolean; tools?: React.ReactNode; expanded: boolean; toggleExpanded: () => void;
}) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null); const terminal = useRef<Terminal | null>(null); const searchAddon = useRef<SearchAddon | null>(null);
  const [query, setQuery] = useState(''); const [find, setFind] = useState(false); const [selection, setSelection] = useState(false); const [following, setFollowing] = useState(true);
  const [matches, setMatches] = useState(''); const [title, setTitle] = useState(''); const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const selectionRef = useRef(false); const errorRef = useRef(error); errorRef.current = error;
  const activeRef = useRef(active); activeRef.current = active;
  const settingsRef = useRef(settings); settingsRef.current = settings;
  useEffect(() => {
    const term = new Terminal({ macOptionClickForcesSelection: true, cursorBlink: true, cursorStyle: 'bar', fontSize: settings.fontSize, fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace', lineHeight: 1.35, scrollback: 9970, allowProposedApi: true, theme: { background: '#0c1118', foreground: '#c8d3df', cursor: '#78d4b0', selectionBackground: '#395b64', black: '#263342', red: '#ef8991', green: '#82d9ae', yellow: '#e6c784', blue: '#86b8ed', magenta: '#c3a2e8', cyan: '#80cfdd', white: '#e6edf3', brightBlack: '#697e93', brightRed: '#ff9da4', brightGreen: '#a5edc4', brightYellow: '#f2d99c', brightBlue: '#a8cefa', brightMagenta: '#dfbcff', brightCyan: '#a3e8f2', brightWhite: '#ffffff' }, linkHandler: { activate: (_e, url) => { void call('link.open', { url }).catch(errorRef.current); } } });
    terminal.current = term; const fit = new FitAddon(); const search = new SearchAddon(); searchAddon.current = search;
    term.loadAddon(fit); term.loadAddon(search); term.loadAddon(new WebLinksAddon((_event, url) => { void call('link.open', { url }).catch(errorRef.current); }));
    // FitAddon measures this element's full CSS size. Keep visual spacing in
    // margins, not padding, so its last row and right edge remain visible.
    term.open(container.current!);
    const element = container.current!;
    let disposed = false, ready = false, lastSeq = 0, backlog: OutputEvent[] = [], generation = 0;
    const write = (event: OutputEvent) => {
      if (event.seq <= lastSeq) return;
      if (lastSeq && event.seq !== lastSeq + 1) { void attach(); return; }
      lastSeq = event.seq;
      const follow = term.buffer.active.type === 'alternate' || term.buffer.active.viewportY >= term.buffer.active.baseY;
      const current = generation;
      term.write(event.data, () => { if (follow && !disposed && current === generation) term.scrollToBottom(); });
    };
    const attach = async () => {
      const current = ++generation; ready = false; backlog = [];
      try {
        const snapshot = await call<Snapshot>('processes.snapshot', { id: proc.id }); if (disposed || generation !== current) return;
        term.reset(); term.resize(snapshot.cols, snapshot.rows); lastSeq = snapshot.seq;
        term.write(snapshot.data, () => { if (disposed || generation !== current) return; ready = true; const pending = backlog; backlog = []; for (const e of pending) write(e); fitNow(); term.scrollToBottom(); });
      } catch (e) { if (!disposed) errorRef.current(e); }
    };
    const unsubscribe = window.eucaly.onEvent(event => { if (event.type === 'resume') void attach(); if ('id' in event && event.id === proc.id) { if (event.type === 'output') { if (ready) write(event); else backlog.push(event); } if (event.type === 'reset') void attach(); } });
    const fitNow = () => { if (!disposed && element.clientWidth && element.clientHeight) { fit.fit(); term.options.scrollback = Math.max(0, 10000 - term.rows); void call('processes.resize', { id: proc.id, cols: Math.min(500, term.cols), rows: Math.min(200, term.rows) }).catch(errorRef.current); } };
    let timer: ReturnType<typeof setTimeout>; const observer = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(fitNow, 100); }); observer.observe(element);
    term.onData(data => { void call('processes.input', { id: proc.id, data }).catch(() => {}); });
    term.onBinary(data => { void call('processes.input', { id: proc.id, data }).catch(() => {}); });
    term.onScroll(() => setFollowing(term.buffer.active.type === 'alternate' || term.buffer.active.viewportY >= term.buffer.active.baseY));
    term.onTitleChange(setTitle);
    term.onBell(() => { if (settingsRef.current.bell) { const audio = new AudioContext(); const osc = audio.createOscillator(), gain = audio.createGain(); gain.gain.value = 0.06; osc.frequency.value = 600; osc.connect(gain).connect(audio.destination); osc.start(); osc.stop(audio.currentTime + 0.09); osc.onended = () => { void audio.close(); }; } });
    search.onDidChangeResults(result => setMatches(result.resultCount ? `${result.resultIndex + 1} / ${result.resultCount}` : 'No matches'));
    term.attachCustomKeyEventHandler(event => {
      if (event.type !== 'keydown') return true;
      const copy = window.eucaly.platform === 'darwin' ? event.metaKey && event.key.toLowerCase() === 'c' : event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'c';
      if (copy && term.hasSelection()) { void call('clipboard.write', { text: term.getSelection() }); return false; }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') { setFind(true); return false; }
      return true;
    });
    // xterm uses Shift to override application mouse tracking on every OS.
    const forceSelection = (event: MouseEvent) => {
      if (!selectionRef.current || event.shiftKey || !event.isTrusted) return;
      if (['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick'].includes(event.type)) {
        event.preventDefault(); event.stopImmediatePropagation();
        event.target?.dispatchEvent(new MouseEvent(event.type, { bubbles: true, cancelable: true, view: window, detail: event.detail, screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY, button: event.button, buttons: event.buttons, shiftKey: window.eucaly.platform !== 'darwin', altKey: window.eucaly.platform === 'darwin', ctrlKey: event.ctrlKey, metaKey: event.metaKey }));
      }
    };
    for (const type of ['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick']) element.addEventListener(type, forceSelection as EventListener, true);
    const context = (e: MouseEvent) => { if (selectionRef.current || term.modes.mouseTrackingMode === 'none') { e.preventDefault(); setMenu({ x: Math.min(e.clientX, window.innerWidth - 180), y: Math.min(e.clientY, window.innerHeight - 150) }); } };
    element.addEventListener('contextmenu', context);
    term.registerLinkProvider({ provideLinks: (line, callback) => {
      const text = term.buffer.active.getLine(line - 1)?.translateToString() || ''; const links = [];
      const location = logLocation(text);
      if (location) {
        const start = text.indexOf(location.label);
        links.push({ text: location.label, range: { start: { x: start + 1, y: line }, end: { x: start + location.label.length, y: line } },
          activate: () => void call('file.open', { projectId: proc.projectId, path: location.path, line: location.line }).catch(errorRef.current) });
      }
      const regex = /(?:\.?\.?\/)?[\w@.\-]+(?:\/[\w@.\-]+)+(?::\d+)?/g;
      for (const match of text.matchAll(regex)) { if (location?.label.includes(match[0]) || text.slice(Math.max(0, match.index! - 3), match.index).includes('://')) continue; const value = match[0]; links.push({ text: value, range: { start: { x: match.index! + 1, y: line }, end: { x: match.index! + value.length, y: line } }, activate: () => { const parts = value.match(/^(.*?)(?::(\d+))?$/)!; void call('file.open', { projectId: proc.projectId, path: parts[1], line: Number(parts[2] || 1) }).catch(errorRef.current); } }); }
      callback(links);
    } });
    const focus = () => { if (activeRef.current) term.focus(); }; const showFind = () => { if (activeRef.current) setFind(true); }; const reconnect = () => void attach();
    window.addEventListener('eucaly:terminal-focus', focus); window.addEventListener('eucaly:find', showFind); window.addEventListener('online', reconnect); window.addEventListener('resize', fitNow);
    void attach();
    return () => { disposed = true; unsubscribe(); observer.disconnect(); clearTimeout(timer); element.removeEventListener('contextmenu', context); for (const type of ['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick']) element.removeEventListener(type, forceSelection as EventListener, true); window.removeEventListener('eucaly:terminal-focus', focus); window.removeEventListener('eucaly:find', showFind); window.removeEventListener('online', reconnect); window.removeEventListener('resize', fitNow); terminal.current = null; searchAddon.current = null;
      // Drain xterm's pending viewport callbacks before disposing its renderer.
      // The detached pane no longer receives output, input or resize events.
      if (document.hidden) term.dispose();
      else requestAnimationFrame(() => term.dispose());
    };
  }, [proc.id]);
  useEffect(() => {
    container.current?.querySelector('textarea')?.setAttribute('aria-label', t('Terminal input'));
  }, [proc.id, t]);
  useEffect(() => { selectionRef.current = selection; }, [selection]);
  useEffect(() => { if (terminal.current) { terminal.current.options.fontSize = settings.fontSize; window.dispatchEvent(new Event('resize')); } }, [settings.fontSize]);
  const search = (backwards = false) => { const addon = searchAddon.current; if (addon && query) addon[backwards ? 'findPrevious' : 'findNext'](query, { decorations: searchDecorations }); };
  return <div className="terminal-shell">
    <div className="terminal-tools"><span className="terminal-caption"><Icon name="terminal" size={14}/><span className="truncate">{expanded || split ? proc.name : title || (proc.kind === 'terminal' ? t("Interactive shell") : t("Live output"))}</span></span><div className="spacer"/>{!expanded && tools}
      <button className={`text-button ${selection ? 'accent' : ''}`} onClick={() => setSelection(v => !v)} aria-pressed={selection} aria-label={t("Text selection")} title={t("Toggle TUI mouse tracking and text selection")}><Icon name="mouse" size={14}/><span>{selection ? t("Text selection on") : t("TUI controls mouse")}</span></button>
      <button className="icon-button" aria-label={t("Search output")} onClick={() => setFind(v => !v)}><Icon name="search" size={15}/></button>
      <button className="icon-button" aria-label={t("Clear output")} onClick={() => { void call('processes.clear', { id: proc.id }).catch(error); }}><Icon name="clear" size={15}/></button>
      <button className="icon-button" aria-label={expanded ? t("Restore layout") : t("Maximize terminal")} title={expanded ? t("Restore layout") : t("Maximize terminal")} onClick={toggleExpanded}><Icon name={expanded ? 'restore' : 'expand'} size={15}/></button>
    </div>
    {find && <div className="terminal-search"><Icon name="search" size={15}/><input autoFocus aria-label={t("Search terminal")} placeholder={t("Find in output…")} value={query} onChange={e => { setQuery(e.target.value); searchAddon.current?.findNext(e.target.value, { incremental: true, decorations: searchDecorations }); }} onKeyDown={e => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') search(e.shiftKey); if (e.key === 'Escape') { setFind(false); terminal.current?.focus(); } }}/><span>{matches === 'No matches' ? t('No matches') : matches}</span><button onClick={() => search(true)} aria-label={t("Previous match")}>↑</button><button onClick={() => search()} aria-label={t("Next match")}>↓</button><button onClick={() => setFind(false)} aria-label={t("Close search")}><Icon name="close" size={14}/></button></div>}
    <div ref={container} className="terminal-container" data-testid="terminal"/>
    {!following && <button className="follow-button" onClick={() => terminal.current?.scrollToBottom()}><Icon name="down" size={14}/>{t("Follow output")}</button>}
    <div className="terminal-status"><span className={`status-dot ${runtime?.status}`}/><span>{t(runtime?.status || 'stopped')}</span><span className="divider"/>{runtime?.pid ? <span>PID {runtime.pid}</span> : <span>{runtime?.exitCode === undefined ? t("Ready when you are") : t('Exit {code}', { code: runtime.exitCode })}</span>}<div className="spacer"/><span>{following ? t("Following output") : t("Scroll paused")}</span><span className="divider"/><span>UTF-8</span><span className="divider"/><span>{runtime?.cols || 100} × {runtime?.rows || 30}</span></div>
    {menu && <><div className="menu-dismiss" onClick={() => setMenu(null)}/><div className="context-menu" style={{ left: menu.x, top: menu.y }}><button onClick={() => { void call('clipboard.write', { text: terminal.current?.getSelection() || '' }); setMenu(null); }}><Icon name="copy"/>{t("Copy selection")}</button><button onClick={() => { void call<string>('clipboard.read').then(text => terminal.current?.paste(text)).catch(error); setMenu(null); }}>{t("Paste")}</button><button onClick={() => { void call('processes.clear', { id: proc.id }).catch(error); setMenu(null); }}><Icon name="clear"/>{t("Clear output")}</button></div></>}
  </div>;
}
