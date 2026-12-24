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
import { parseUploadedFile } from '../engine/fileParser';
import { buildLocalContextProfile, countWords, detectLanguageHeuristic } from '../engine/textProcessor';
import { generateDocumentContextProfile, hasUsableCloudAi } from '../services/aiService';
import { getLookupCache, putLookupCache } from '../storage/db';
import type {
  DocumentContextProfile,
  ImageSelection,
  ReaderDocument,
  WordSelection,
} from '../types/models';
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

function fileNameFromPdfUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const last = decodeURIComponent(parsed.pathname.split('/').pop() || 'documento.pdf');
    return last.toLowerCase().endsWith('.pdf') ? last : `${last}.pdf`;
  } catch {
    return 'documento.pdf';
  }
}

const CONTEXT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function SidePanelInner() {
  const { settings, isLoading: isAppLoading } = useApp();
  const [panelTab, setPanelTab] = useState<PanelTab>('inspector');
  const [activeTab, setActiveTab] = useState<ActiveTabInfo | null>(null);
  const [pageDoc, setPageDoc] = useState<ReaderDocument>(() => makeEmptyPageDoc('Página Web', ''));
  const [loadingPage, setLoadingPage] = useState(false);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [selection, setSelection] = useState<WordSelection | null>(null);
  const [selectedImage, setSelectedImage] = useState<ImageSelection | null>(null);
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | null>(null);

  const pageDocRef = useRef<ReaderDocument>(pageDoc);
  pageDocRef.current = pageDoc;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const boundTabIdRef = useRef<number | null>(readBoundTabIdFromUrl());
  const indexingKeyRef = useRef<string | null>(null);
  const initializedRef = useRef(false);

  const pageIsPdf = isPdfUrl(activeTab?.url);
  const isRestrictedUrl =
    Boolean(activeTab?.url) &&
    /^(chrome|edge|about|chrome-extension):/i.test(activeTab?.url ?? '');

  const ensureAiContextForPage = useCallback(async (doc: ReaderDocument, forceRefresh = false) => {
    if (doc.paragraphs.length === 0 || !doc.fileName) return;
    const cacheKey = `ext-ctx::${doc.fileName}`;
    if (!forceRefresh && indexingKeyRef.current === cacheKey) return;

    // 1) Check 24h cache first (0 tokens on reopen!)
    if (!forceRefresh) {
      try {
        const cached = await getLookupCache(cacheKey);
        if (cached?.contextExplanation && Date.now() - cached.updatedAt < CONTEXT_CACHE_TTL_MS) {
          const parsedProfile = JSON.parse(cached.contextExplanation) as DocumentContextProfile;
          if (parsedProfile?.summary) {
            setPageDoc((prev) =>
              prev.fileName === doc.fileName
                ? {
                    ...prev,
                    contextProfile: parsedProfile,
                    sourceLanguage: parsedProfile.detectedLanguage || prev.sourceLanguage,
                  }
                : prev,
            );
            return;
          }
        }
      } catch {
        // Proceed to live analysis
      }
    }

    const currentSettings = settingsRef.current;
    if (!hasUsableCloudAi(currentSettings.aiConfig)) return;
    if (!forceRefresh && !currentSettings.autoIndexOnUpload) return;

    indexingKeyRef.current = cacheKey;
    setAnalyzingAi(true);
    try {
      const profile = await generateDocumentContextProfile(doc, currentSettings);
      setPageDoc((prev) =>
        prev.fileName === doc.fileName
          ? {
              ...prev,
              contextProfile: profile,
              sourceLanguage: profile.detectedLanguage || prev.sourceLanguage,
            }
          : prev,
      );
      await putLookupCache({
        cacheKey,
        term: doc.title,
        sourceLanguage: profile.detectedLanguage || doc.sourceLanguage,
        targetLanguage: doc.targetLanguageOverride || currentSettings.defaultTargetLanguage,
        translation: null,
        dictionary: null,
        wikipedia: null,
        contextExplanation: JSON.stringify(profile),
        contextOrigin: 'ai',
        updatedAt: Date.now(),
      });
    } catch {
      // Keep local profile silently if rate-limited or offline
    } finally {
      if (indexingKeyRef.current === cacheKey) indexingKeyRef.current = null;
      setAnalyzingAi(false);
    }
  }, []);

  const syncCurrentTab = useCallback(async (forceAiReindex = false) => {
    setStatusError(null);
    let tab: ActiveTabInfo | null = null;
    if (boundTabIdRef.current) {
      tab = await getTabById(boundTabIdRef.current);
    } else {
      tab = await queryActiveTab();
      if (tab?.id) boundTabIdRef.current = tab.id;
    }
    setActiveTab(tab);

    if (!tab?.id || /^(chrome|edge|about|chrome-extension):/i.test(tab.url ?? '')) {
      if (tab?.title) {
        setPageDoc(makeEmptyPageDoc(tab.title, tab.url ?? ''));
      }
      return;
    }

    // Direct PDF reading inside the Side Panel (no empty context in Chat!)
    if (isPdfUrl(tab.url) && tab.url) {
      setLoadingPage(true);
      try {
        const res = await fetch(tab.url);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const blob = await res.blob();
        const file = new File([blob], fileNameFromPdfUrl(tab.url), { type: 'application/pdf' });
        const parsed = await parseUploadedFile(file);
        const sample = parsed.paragraphs.slice(0, 18).map((p) => p.text).join(' ');
        const detectedLang = detectLanguageHeuristic(sample);
        const now = Date.now();
        const pdfDoc: ReaderDocument = {
          id: `ext-pdf-${encodeURIComponent(tab.url).slice(0, 64)}`,
          title: parsed.title || tab.title || 'PDF',
          author: parsed.author,
          format: 'pdf',
          fileName: tab.url,
          sourceLanguage: detectedLang,
          targetLanguageOverride: null,
          paragraphs: parsed.paragraphs,
          chapters: parsed.chapters,
          wordCount: countWords(parsed.paragraphs),
          lastParagraphIndex: 0,
          progressPercent: 0,
          contextProfile: buildLocalContextProfile(parsed.title, parsed.paragraphs, detectedLang),
          createdAt: now,
          updatedAt: now,
        };
        setPageDoc(pdfDoc);
        void ensureAiContextForPage(pdfDoc, forceAiReindex);
      } catch {
        setPageDoc(makeEmptyPageDoc(tab.title || 'PDF', tab.url));
        setStatusError(
          tab.url.startsWith('file://')
            ? 'Para ler PDFs locais automaticamente, ative “Permitir acesso a URLs de arquivo” em chrome://extensions → BalanceReader → Detalhes.'
            : 'Não foi possível extrair o PDF direto desta aba. Use “Abrir este PDF no BalanceReader” abaixo.',
        );
      } finally {
        setLoadingPage(false);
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
        const webDoc: ReaderDocument = {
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
        };
        setPageDoc(webDoc);
        void ensureAiContextForPage(webDoc, forceAiReindex);
      }
    } finally {
      setLoadingPage(false);
    }
  }, [ensureAiContextForPage]);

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
    // Wait until AppContext hydrates settings/API token from IndexedDB before reading & indexing
    if (isAppLoading || initializedRef.current) return;
    initializedRef.current = true;

    void (async () => {
      await syncCurrentTab(false);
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
        void syncCurrentTab(false);
      }
    };

    const handleStorageChanged = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== 'session') return;
      const key = boundTabIdRef.current ? `pendingAction_${boundTabIdRef.current}` : 'pendingAction';
      if (changes[key]?.newValue || changes.pendingAction?.newValue) {
        void applyPendingAction();
      }
    };

    // NOTE: No tabs.onActivated listener — side panel stays strictly bound to its own tab!
    chromeApi?.runtime?.onMessage?.addListener(handleRuntimeMsg);
    chromeApi?.tabs?.onUpdated?.addListener(handleTabUpdated);
    chromeApi?.storage?.onChanged?.addListener(handleStorageChanged);

    return () => {
      chromeApi?.runtime?.onMessage?.removeListener(handleRuntimeMsg);
      chromeApi?.tabs?.onUpdated?.removeListener(handleTabUpdated);
      chromeApi?.storage?.onChanged?.removeListener(handleStorageChanged);
    };
  }, [isAppLoading, syncCurrentTab, applyPendingAction]);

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
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong style={{ fontSize: '0.86rem' }}>PDF aberto nesta aba</strong>
              <div className="field-hint">
                {loadingPage
                  ? 'Lendo texto do PDF...'
                  : analyzingAi
                    ? `${pageDoc.wordCount.toLocaleString('pt-BR')} palavras · IA analisando contexto...`
                    : pageDoc.wordCount > 0
                      ? `${pageDoc.wordCount.toLocaleString('pt-BR')} palavras prontas (${pageDoc.contextProfile?.generatedBy === 'ai' ? 'Contexto IA' : 'Perfil local'})`
                      : 'Abra direto no BalanceReader com Texto Fluido, Recorte e Chat IA.'}
              </div>
            </div>
            {pageDoc.wordCount > 0 && hasUsableCloudAi(settings.aiConfig) && (
              <button
                type="button"
                className="btn-icon"
                title="Analisar contexto do PDF com IA"
                disabled={analyzingAi}
                onClick={() => void ensureAiContextForPage(pageDoc, true)}
              >
                {analyzingAi ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            onClick={() => void openPdfInReaderTab(activeTab.url!)}
          >
            <FileText size={14} /> Abrir no Leitor Completo
          </button>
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
                  : analyzingAi
                    ? `${pageDoc.wordCount.toLocaleString('pt-BR')} palavras · IA analisando contexto...`
                    : `${pageDoc.wordCount.toLocaleString('pt-BR')} palavras (${pageDoc.contextProfile?.generatedBy === 'ai' ? 'Contexto IA pronto' : 'Perfil local'})`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {pageDoc.wordCount > 0 && hasUsableCloudAi(settings.aiConfig) && (
              <button
                type="button"
                className="btn-icon"
                title="Analisar contexto desta página com IA"
                disabled={analyzingAi || isRestrictedUrl}
                onClick={() => void ensureAiContextForPage(pageDoc, true)}
              >
                {analyzingAi ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              </button>
            )}
            <button
              type="button"
              className="btn-icon"
              title="Recarregar texto da aba"
              disabled={loadingPage || isRestrictedUrl}
              onClick={() => void syncCurrentTab(false)}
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
