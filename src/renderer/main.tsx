import { createRoot } from 'react-dom/client';
import { diagnostic, translator, systemLanguage } from '../shared/i18n';
import App from './App';
import './styles.css';
import './workspace.css';
import './tools.css';
import './monitor.css';
import './japanese.css';
import './layout.css';
import './dashboard.css';
import './enhancements.css';
async function main() {
  if (!window.eucaly) {
    const { initializeTauri } = await import('./tauri-bridge');
    await initializeTauri();
    document.documentElement.dataset.desktop = 'tauri';
  }
  createRoot(document.getElementById('root')!).render(<App/>);
}
void main().catch(error => {
  const t = translator(systemLanguage());
  document.getElementById('root')!.textContent = t('Eucaly could not start: {reason}', {
    reason: diagnostic(t, error instanceof Error ? error.message : String(error))
  });
});
