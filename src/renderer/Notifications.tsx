import { useEffect, useState } from 'react';
import type { Notice } from '../shared/types';
import { diagnostic, type Language } from '../shared/i18n';
import { Icon } from './icons';
import { useT } from './language';

export function useNotifications() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [showNotices, setShowNotices] = useState(false);
  const [toast, setToast] = useState<Notice | null>(null);
  const [lastRead, setLastRead] = useState('');
  const unread = notices.length && !showNotices && notices[0].id !== lastRead;
  useEffect(() => {
    if (!showNotices) return;
    setLastRead(notices[0]?.id || '');
    setToast(null);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowNotices(false);
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [showNotices, notices]);
  useEffect(
    () =>
      window.eucaly.onEvent((event) => {
        if (event.type === 'notice') {
          setNotices((v) => [event, ...v].slice(0, 50));
          setToast(event);
        }
      }),
    []
  );
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 6000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  return { toast, setToast, notices, setNotices, showNotices, setShowNotices, unread };
}

interface Props {
  language: Language;
  error: string;
  setError: (value: string) => void;
  model: ReturnType<typeof useNotifications>;
  openSource: (id: string) => void;
}

export function Notifications({ language, error, setError, model, openSource }: Props) {
  const { toast, setToast, notices, setNotices, showNotices, setShowNotices } = model;
  const t = useT();
  return (
    <>
      {error && (
        <div className="error-toast" role="alert">
          <Icon name="shield" size={19} />
          <span>{diagnostic(t, error)}</span>
          <button className="icon-button" aria-label={t('Dismiss error')} onClick={() => setError('')}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      {toast && !error && (
        <div className="toast" role="status">
          <Icon name="bell" />
          <div>
            {toast.processId ? (
              <button className="notice-jump" onClick={() => openSource(toast.processId!)}>
                {toast.title}
              </button>
            ) : (
              <strong>{toast.title}</strong>
            )}
            <p>{toast.body}</p>
          </div>
          <button className="icon-button" aria-label={t('Dismiss notification')} onClick={() => setToast(null)}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {showNotices && (
        <>
          <div className="menu-dismiss" onClick={() => setShowNotices(false)} />
          <section className="notifications-panel" aria-label={t('Notifications')}>
            <header>
              <h3>{t('Notifications')}</h3>
              <div className="spacer" />
              {notices.length > 0 && (
                <button className="text-button" onClick={() => setNotices([])}>
                  {t('Clear notifications')}
                </button>
              )}
              <button className="icon-button" aria-label={t('Close dialog')} onClick={() => setShowNotices(false)}>
                <Icon name="close" size={14} />
              </button>
            </header>
            {!notices.length && <p>{t("You're all caught up.")}</p>}
            {notices.map((n) => (
              <article key={n.id}>
                <button
                  className="icon-button"
                  aria-label={t('Delete notification')}
                  onClick={() => setNotices((items) => items.filter((item) => item.id !== n.id))}
                >
                  <Icon name="trash" size={14} />
                </button>
                {n.processId ? (
                  <button className="notice-jump" onClick={() => openSource(n.processId!)}>
                    {n.title}
                  </button>
                ) : (
                  <strong>{n.title}</strong>
                )}
                <p>{n.body}</p>
                <time>{new Date(n.time).toLocaleTimeString(language)}</time>
              </article>
            ))}
          </section>
        </>
      )}
    </>
  );
}
