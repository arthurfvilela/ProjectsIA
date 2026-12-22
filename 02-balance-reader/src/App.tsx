import { Loader2 } from 'lucide-react';
import { NavShell } from './components/NavShell';
import { AppProvider, useApp } from './context/AppContext';
import { LibraryView } from './views/LibraryView';
import { ReaderView } from './views/ReaderView';
import { SettingsView } from './views/SettingsView';
import { VocabularyView } from './views/VocabularyView';

function AppContent() {
  const { isLoading, activeTab } = useApp();

  if (isLoading) {
    return (
      <div className="loading-screen">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Loader2 size={22} className="spin" />
          <span>Carregando BalanceReader...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <NavShell />
      <main className="app-main">
        {activeTab === 'library' && <LibraryView />}
        {activeTab === 'reader' && <ReaderView />}
        {activeTab === 'vocabulary' && <VocabularyView />}
        {activeTab === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}

export default App;
