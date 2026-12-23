import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ExternalLink,
  FileText,
  Loader2,
  PowerOff,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { DocumentChatDrawer } from '../components/DocumentChatDrawer';
import { ImageInspectorContent } from '../components/ImageInspectorContent';
import { WordInspectorContent } from '../components/WordInspectorContent';
import { AppProvider, useApp } from '../context/AppContext';
import { extractChaptersFromParagraphs } from '../engine/contextIndex';
import { buildLocalContextProfile, countWords, detectLanguageHeuristic } from '../engine/textProcessor';
import type { ImageSelection, ReaderDocument, WordSelection } from '../types/models';
import { SettingsView } from '../views/SettingsView';
import {
  captureVisibleTab,
  consumePendingAction,
  disablePanelForTab,
  extractActivePageContent,
  getChromeApi,
  getTabById,
  isPdfUrl,
  openFullAppTab,
  openPdfInReaderTab,
  queryActiveTab,
  type ActiveTabInfo,
} from './chromeApi';

function readBoundTabIdFromUrl(): number | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('tabId');
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

type PanelTab = 'inspector' | 'chat' | 'settings';

function makeEmptyPageDoc(title: string, url: string): ReaderDocument {
  const now = Date.now();
  return {
    id: `ext-page-${now}`,
    title: title || 'Página Web',
    format: 'paste',
    fileName: url,
    sourceLanguage: 'en',
    targetLanguageOverride: null,
    paragraphs: [],
    chapters: [],
    wordCount: 0,
    lastParagraphIndex: 0,
    progressPercent: 0,
    contextProfile: null,
    createdAt: now,
    updatedAt: now,
  };
}

function SidePanelInner() {
  const { settings } = useApp();
  const [panelTab, setPanelTab] = useState<PanelTab>('inspector');
  const [activeTab, setActiveTab] = useState<ActiveTabInfo | null>(null);
  const [pageDoc, setPageDoc] = useState<ReaderDocument>(() => makeEmptyPageDoc('Página Web', ''));
  const [loadingPage, setLoadingPage] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [selection, setSelection] = useState<WordSelection | null>(null);
  const [selectedImage, setSelectedImage] = useState<ImageSelection | null>(null);
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | null>(null);

  const pageDocRef = useRef<ReaderDocument>(pageDoc);
  pageDocRef.current = pageDoc;
  const boundTabIdRef = useRef<number | null>(readBoundTabIdFromUrl());

  const pageIsPdf = isPdfUrl(activeTab?.url);
  const isRestrictedUrl =
    Boolean(activeTab?.url) &&
    /^(chrome|edge|about|chrome-extension):/i.test(activeTab?.url ?? '');

  const syncCurrentTab = useCallback(async () => {
    setStatusError(null);
    let tab: ActiveTabInfo | null = null;
    if (boundTabIdRef.current) {
      tab = await getTabById(boundTabIdRef.current);
    } else {
      tab = await queryActiveTab();
      if (tab?.id) boundTabIdRef.current = tab.id;
    }
    setActiveTab(tab);

    if (!tab?.id || isPdfUrl(tab.url) || /^(chrome|edge|about|chrome-extension):/i.test(tab.url ?? '')) {
      if (tab?.title) {
        setPageDoc(makeEmptyPageDoc(tab.title, tab.url ?? ''));
      }
      return;
    }

    setLoadingPage(true);
    try {
      const extracted = await extractActivePageContent(tab.id);
      if (extracted && extracted.paragraphs.length > 0) {
        const paragraphs = extracted.paragraphs.map((p, idx) => ({
          id: `ext-p-${idx}`,
          index: idx,
          text: p.text,
          isHeading: p.isHeading,
        }));
        const sample = paragraphs.slice(0, 15).map((p) => p.text).join(' ');
        const detectedLang = detectLanguageHeuristic(sample);
        const now = Date.now();
        setPageDoc({
          id: `ext-${encodeURIComponent(extracted.url).slice(0, 64)}`,
          title: extracted.title,
          format: 'paste',
          fileName: extracted.url,
          sourceLanguage: detectedLang,
          targetLanguageOverride: null,
          paragraphs,
          chapters: extractChaptersFromParagraphs(paragraphs),
          wordCount: countWords(paragraphs),
          lastParagraphIndex: 0,
          progressPercent: 0,
          contextProfile: buildLocalContextProfile(extracted.title, paragraphs, detectedLang),
          createdAt: now,
          updatedAt: now,
        });
      }
    } finally {
      setLoadingPage(false);
    }
  }, []);

  const applyPendingAction = useCallback(async () => {
    const pending = await consumePendingAction(boundTabIdRef.current);
    if (!pending) return;

    const currentDoc = pageDocRef.current;
    if (pending.kind === 'selection' && pending.term) {
      setSelectedImage(null);
      setSelection({
        documentId: currentDoc.id,
        paragraphIndex: 0,
        startWordIndex: 0,
        endWordIndex: 0,
        term: pending.term,
        sentence: pending.sentence || pending.term,
        anchorEl: null,
        anchorRect: null,
        anchorId: '--ext',
        fromPdfOriginal: true,
      });
      setPanelTab('inspector');
    } else if (pending.kind === 'image' && pending.imageUrl) {
      setSelection(null);
      setSelectedImage({
        id: `ext-img-${pending.timestamp}`,
        documentId: currentDoc.id,
        paragraphIndex: 0,
        dataUrl: pending.imageUrl,
        mimeType: 'image/jpeg',
        caption: pending.pageTitle,
        surroundingText: currentDoc.paragraphs.slice(0, 3).map((p) => p.text).join(' ').slice(0, 600),
        sourceLabel: 'Imagem da página',
      });
      setPanelTab('inspector');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await syncCurrentTab();
      await applyPendingAction();
    })();

    const chromeApi = getChromeApi();

    const handleRuntimeMsg = (
      msg: { type?: string; tabId?: number; payload?: unknown },
      sender?: { tab?: { id?: number } },
    ) => {
      if (msg?.type === 'PENDING_ACTION_UPDATED') {
        if (!msg.tabId || !boundTabIdRef.current || msg.tabId === boundTabIdRef.current) {
          void applyPendingAction();
        }
        return;
      }
      if (msg?.type === 'PAGE_SELECTION' && msg.payload) {
        // Strictly ignore selections coming from any tab other than the bound tab
        if (boundTabIdRef.current && sender?.tab?.id && sender.tab.id !== boundTabIdRef.current) {
          return;
        }
        const p = msg.payload as { term?: string; sentence?: string; pageTitle?: string; pageUrl?: string };
        if (p.term) {
          setSelectedImage(null);
          setSelection({
            documentId: pageDocRef.current.id,
            paragraphIndex: 0,
            startWordIndex: 0,
            endWordIndex: 0,
            term: p.term,
            sentence: p.sentence || p.term,
            anchorEl: null,
            anchorRect: null,
            anchorId: '--ext',
            fromPdfOriginal: true,
          });
          setPanelTab('inspector');
        }
      }
    };

    const handleTabUpdated = (tabId: number, info: { status?: string }) => {
      if (info.status === 'complete' && boundTabIdRef.current && tabId === boundTabIdRef.current) {
        void syncCurrentTab();
      }
    };

    // NOTE: No tabs.onActivated listener — side panel stays strictly bound to its own tab!
    chromeApi?.runtime?.onMessage?.addListener(handleRuntimeMsg);
    chromeApi?.tabs?.onUpdated?.addListener(handleTabUpdated);

    return () => {
      chromeApi?.runtime?.onMessage?.removeListener(handleRuntimeMsg);
      chromeApi?.tabs?.onUpdated?.removeListener(handleTabUpdated);
    };
  }, [syncCurrentTab, applyPendingAction]);

  const handleCaptureScreenForAi = async () => {
    setCapturing(true);
    setStatusError(null);
    try {
      const dataUrl = await captureVisibleTab();
      setSelection(null);
      setSelectedImage({
        id: `ext-cap-${Date.now()}`,
        documentId: pageDoc.id,
        paragraphIndex: 0,
        dataUrl,
        mimeType: 'image/jpeg',
        caption: activeTab?.title || 'Captura da aba',
        surroundingText: pageDoc.paragraphs.slice(0, 4).map((p) => p.text).join(' ').slice(0, 600),
        sourceLabel: 'Captura da aba',
      });
      setPanelTab('inspector');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Falha ao capturar imagem da aba.');
    } finally {
      setCapturing(false);
    }
  };

  const handleAskInChat = (prompt: string) => {
    setChatInitialPrompt(prompt);
    setPanelTab('chat');
  };

  return (
    <div className="ext-shell">
      <header className="ext-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img src="./icons/icon-32.png" alt="" className="ext-logo" aria-hidden="true" />
          <strong style={{ fontSize: '0.96rem' }}>BalanceReader</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="btn btn-sm"
            title="Abrir Biblioteca e Leitor completos"
            onClick={() => void openFullAppTab()}
          >
            App <ExternalLink size={12} />
          </button>
          {boundTabIdRef.current && (
            <button
              type="button"
              className="btn-icon"
              title="Desativar BalanceReader nesta aba"
              aria-label="Desativar BalanceReader nesta aba"
              onClick={() => void disablePanelForTab(boundTabIdRef.current!)}
            >
              <PowerOff size={15} />
            </button>
          )}
        </div>
      </header>

      {/* Active tab status banner */}
      {pageIsPdf && activeTab?.url ? (
        <div className="ext-pdf-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <strong style={{ fontSize: '0.86rem' }}>PDF aberto nesta aba</strong>
              <div className="field-hint">
                Abra direto no BalanceReader com Texto Fluido, PDF Original, Recorte de figura e Chat IA — sem baixar.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            onClick={() => void openPdfInReaderTab(activeTab.url!)}
          >
            <FileText size={14} /> Abrir este PDF no BalanceReader
          </button>
          {activeTab.url.startsWith('file://') && (
            <div className="field-hint" style={{ fontSize: '0.72rem' }}>
              Para PDFs locais (file://), ative “Permitir acesso a URLs de arquivo” em chrome://extensions.
            </div>
          )}
        </div>
      ) : (
        <div className="ext-page-card">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="ext-page-title">{activeTab?.title || 'Página atual'}</div>
            <div className="field-hint" style={{ fontSize: '0.73rem' }}>
              {isRestrictedUrl
                ? 'Página interna do navegador — abra um artigo ou PDF.'
                : loadingPage
                  ? 'Lendo texto da página...'
                  : `${pageDoc.wordCount.toLocaleString('pt-BR')} palavras prontas no contexto`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="btn-icon"
              title="Recarregar texto da aba"
              disabled={loadingPage || isRestrictedUrl}
              onClick={() => void syncCurrentTab()}
            >
              <RefreshCw size={15} className={loadingPage ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="btn-icon"
              title="Capturar aba / gráfico para analisar com IA"
              disabled={capturing || isRestrictedUrl}
              onClick={() => void handleCaptureScreenForAi()}
            >
              {capturing ? <Loader2 size={15} className="spin" /> : <Camera size={15} />}
            </button>
          </div>
        </div>
      )}

      {statusError && (
        <div className="alert-banner alert-error" style={{ margin: '0 10px', fontSize: '0.8rem' }}>
          {statusError}
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className="ext-tabs-bar" aria-label="Abas da extensão">
        <button
          type="button"
          className={`ext-tab-btn ${panelTab === 'inspector' ? 'is-active' : ''}`}
          onClick={() => setPanelTab('inspector')}
        >
          {selectedImage ? 'Imagem' : 'Palavra'}
        </button>
        <button
          type="button"
          className={`ext-tab-btn ${panelTab === 'chat' ? 'is-active' : ''}`}
          onClick={() => setPanelTab('chat')}
        >
          <Sparkles size={13} /> Chat IA
        </button>
        <button
          type="button"
          className={`ext-tab-btn ${panelTab === 'settings' ? 'is-active' : ''}`}
          onClick={() => setPanelTab('settings')}
        >
          <Settings size={13} /> Ajustes
        </button>
      </nav>

      {/* Main Content */}
      <div className="ext-body">
        {panelTab === 'inspector' && (
          <div className="ext-scroll-pad">
            {selectedImage ? (
              <ImageInspectorContent
                doc={pageDoc}
                image={selectedImage}
                onClose={() => setSelectedImage(null)}
                onAskInChat={handleAskInChat}
              />
            ) : selection ? (
              <WordInspectorContent
                doc={pageDoc}
                selection={selection}
                onExpandLeft={() => {}}
                onExpandRight={() => {}}
                onShrinkRange={() => {}}
                canExpandLeft={false}
                canExpandRight={false}
                onClose={() => setSelection(null)}
                onAskInChat={handleAskInChat}
              />
            ) : (
              <div className="empty-state" style={{ padding: '28px 16px' }}>
                <Sparkles size={26} style={{ color: 'var(--accent)' }} />
                <h3 style={{ fontSize: '0.98rem' }}>Pronto para ler junto com você</h3>
                <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5 }}>
                  <strong>1.</strong> Selecione qualquer palavra ou frase na página ao lado para ver a tradução e explicação no contexto.
                  <br />
                  <strong>2.</strong> Clique com o botão direito numa imagem (ou use o ícone de câmera acima) para analisá-la com IA.
                  <br />
                  <strong>3.</strong> Em PDFs abertos, use o botão <em>Abrir este PDF</em> para ler sem baixar.
                </p>
                {!settings.aiConfig.apiKey && settings.aiConfig.provider === 'free-smart' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setPanelTab('settings')}
                  >
                    Conectar token grátis de IA
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {panelTab === 'chat' && (
          <div className="ext-chat-wrap">
            <DocumentChatDrawer
              doc={pageDoc}
              isOpen={true}
              variant="embedded"
              currentParagraphIndex={0}
              initialPrompt={chatInitialPrompt}
              onConsumeInitialPrompt={() => setChatInitialPrompt(null)}
              onJumpToParagraph={() => {}}
              onClose={() => setPanelTab('inspector')}
            />
          </div>
        )}

        {panelTab === 'settings' && (
          <div className="ext-scroll-pad ext-settings-compact">
            <SettingsView />
          </div>
        )}
      </div>
    </div>
  );
}

export function SidePanelApp() {
  return (
    <AppProvider>
      <SidePanelInner />
    </AppProvider>
  );
}
