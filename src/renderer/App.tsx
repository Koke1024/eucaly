import { Notifications } from './Notifications';
import { Palette } from './Palette';
import { TranslationContext } from './language';
import { Icon } from './icons';
import { useWorkspaceModel } from './useWorkspaceModel';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import { MainPane } from './MainPane';
import { WorkspaceDialogs } from './WorkspaceDialogs';
export default function App() {
  const model = useWorkspaceModel();
  if (!model.ready) return model.screen;
  const {
    state,
    language,
    t,
    workspaceId,
    layout,
    palette,
    setPalette,
    error,
    setError,
    notifications,
    showNotices,
    setShowNotices,
    unread,
    focused,
    compact,
    openSource,
    paletteActions
  } = model;
  return (
    <TranslationContext.Provider value={t}>
      <div className={focused ? 'app-shell maximized' : 'app-shell'}>
        <header className="titlebar">
          <button
            className="icon-button"
            title={layout.hidden ? t('Show sidebar') : t('Hide sidebar')}
            aria-label={layout.hidden ? t('Show sidebar') : t('Hide sidebar')}
            aria-expanded={!layout.hidden}
            onClick={() => layout.setHidden(!layout.hidden)}
          >
            <Icon name="sidebar" />
          </button>
          <div className="brand">
            <span className="brand-mark">
              <Icon name="leaf" size={23} />
            </span>
            <strong>eucaly</strong>
            <span className="version">{t('LOCAL WORKSPACE')}</span>
          </div>
          <button
            className="global-search"
            onClick={() => {
              setPalette(true);
            }}
          >
            <Icon name="search" size={15} />
            <span>{t('Search anything or run a command')}</span>
            <kbd>{state.platform === 'darwin' ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <div className="titlebar-right">
            <span className="connection-dot" />
            {t('Local connection')}
            <button
              className="icon-button"
              title={t('Compact mode')}
              aria-label={t('Compact mode')}
              onClick={() => compact(true)}
            >
              <Icon name="singlePane" size={17} />
            </button>
            <button
              className="icon-button"
              aria-label={t('Notifications')}
              aria-expanded={showNotices}
              onClick={() => setShowNotices((v) => !v)}
            >
              <Icon name="bell" size={17} />
              {!!unread && <i className="unread" />}
            </button>
          </div>
        </header>
        <div className="app-body">
          <WorkspaceSidebar {...model.sidebarProps} />
          <MainPane {...model.mainPane} />
        </div>
        <Notifications
          language={language}
          error={error}
          setError={setError}
          model={notifications}
          openSource={openSource}
        />
        {palette && <Palette actions={paletteActions} workspace={workspaceId} close={() => setPalette(false)} />}
        <WorkspaceDialogs {...model.dialogs} />
      </div>
    </TranslationContext.Provider>
  );
}
