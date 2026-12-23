import { Bookmark, BookOpen, Library, Settings } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ActiveTab } from '../types/models';

const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: typeof Library }> = [
  { id: 'library', label: 'Biblioteca', icon: Library },
  { id: 'reader', label: 'Leitor', icon: BookOpen },
  { id: 'vocabulary', label: 'Vocabulário', icon: Bookmark },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

export function NavShell() {
  const { activeTab, setActiveTab, documents, vocabulary, isReaderChromeHidden } = useApp();
  const chromeHidden = activeTab === 'reader' && isReaderChromeHidden;

  const getCount = (id: ActiveTab): number | null => {
    if (id === 'library') return documents.length;
    if (id === 'vocabulary') return vocabulary.length;
    return null;
  };

  return (
    <>
      <header className={`top-nav ${chromeHidden ? 'is-chrome-hidden' : ''}`}>
        <button type="button" className="brand-mark" onClick={() => setActiveTab('library')}>
          <img src="/icon-192.png" alt="" className="brand-icon-img" aria-hidden="true" />
          <span>BalanceReader</span>
        </button>

        <nav className="desktop-nav-links" aria-label="Navegação principal">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const count = getCount(id);
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                className={`nav-pill ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={16} />
                <span>{label}</span>
                {count !== null && count > 0 && <span className="nav-count">{count}</span>}
              </button>
            );
          })}
        </nav>
      </header>

      <nav
        className={`bottom-nav ${chromeHidden ? 'is-chrome-hidden' : ''}`}
        aria-label="Navegação mobile"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              className={`bottom-nav-btn ${active ? 'is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={20} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
