import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertCircle, Loader2 } from 'lucide-react';
import { NavShell } from '../components/NavShell';
import { AppProvider, useApp } from '../context/AppContext';
import { LibraryView } from '../views/LibraryView';
import { ReaderView } from '../views/ReaderView';
import { SettingsView } from '../views/SettingsView';
import { VocabularyView } from '../views/VocabularyView';
import '../styles/theme.css';
import '../styles/app.css';

function fileNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const last = decodeURIComponent(parsed.pathname.split('/').pop() || 'documento.pdf');
    return last.toLowerCase().endsWith('.pdf') ? last : `${last}.pdf`;
  } catch {
    return 'documento.pdf';
  }
}

function ExtensionReaderShell() {
  const { isLoading, activeTab, documents, importFile, openDocument } = useApp();
  const [importingPdf, setImportingPdf] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (isLoading || startedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const pdfUrl = params.get('pdf');
    if (!pdfUrl) return;

    startedRef.current = true;

    // Avoid re-importing / re-indexing PDFs already saved in the library (saves tokens!)
    const existing = documents.find((d) => d.fileName === pdfUrl);
    if (existing) {
      openDocument(existing.id);
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    setImportingPdf(true);
    setImportError(null);

    (async () => {
      try {
        const res = await fetch(pdfUrl);
        if (!res.ok) {
          throw new Error(`Não foi possível carregar o PDF (HTTP ${res.status}).`);
        }
        const blob = await res.blob();
        const file = new File([blob], fileNameFromUrl(pdfUrl), {
          type: 'application/pdf',
        });
        const created = await importFile(file, pdfUrl);
        openDocument(created.id);
        // Clean query param so reloads don't re-import repeatedly
        window.history.replaceState({}, '', window.location.pathname);
      } catch (err) {
        const isLocal = pdfUrl.startsWith('file://');
        setImportError(
          isLocal
            ? 'Para abrir PDFs locais (file://), vá em chrome://extensions → BalanceReader → Detalhes e ative "Permitir acesso a URLs de arquivo".'
            : err instanceof Error
              ? err.message
              : 'Erro ao importar o PDF automaticamente.',
        );
      } finally {
        setImportingPdf(false);
      }
    })();
  }, [isLoading, documents, importFile, openDocument]);

  if (isLoading || importingPdf) {
    return (
      <div className="loading-screen">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <Loader2 size={24} className="spin" />
          <span>{importingPdf ? 'Abrindo PDF direto no BalanceReader...' : 'Carregando BalanceReader...'}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <NavShell />
      {importError && (
        <div className="alert-banner alert-error" style={{ margin: '12px 20px 0' }}>
          <AlertCircle size={18} />
          <span>{importError}</span>
        </div>
      )}
      <main className="app-main">
        {activeTab === 'library' && <LibraryView />}
        {activeTab === 'reader' && <ReaderView />}
        {activeTab === 'vocabulary' && <VocabularyView />}
        {activeTab === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <ExtensionReaderShell />
    </AppProvider>
  </StrictMode>,
);
