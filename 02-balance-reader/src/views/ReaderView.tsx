import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Columns2,
  FileText,
  List,
  Loader2,
  MessageSquareText,
  Search,
  Sparkles,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { DocumentChatDrawer } from '../components/DocumentChatDrawer';
import { ImageInspectorContent } from '../components/ImageInspectorContent';
import { PdfOriginalViewer } from '../components/PdfOriginalViewer';
import { WordInspectorContent } from '../components/WordInspectorContent';
import { useApp } from '../context/AppContext';
import { getLanguageByCode, SUPPORTED_LANGUAGES } from '../data/languages';
import { normalizeText, searchInDocument } from '../engine/contextIndex';
import {
  buildPhraseFromRange,
  extractSentenceForWord,
  getWordsFromParagraph,
  tokenizeParagraph,
} from '../engine/textProcessor';
import { getDocumentImagesByDoc } from '../storage/db';
import type {
  FontFamily,
  ImageSelection,
  ReadingTheme,
  StoredImage,
  WordLookupResult,
  WordSelection,
} from '../types/models';

const SUPPORTS_ANCHOR_POSITIONING =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area: block-end');

function useIsMobile(breakpoint = 820): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= breakpoint : false,
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [breakpoint]);
  return isMobile;
}

export function ReaderView() {
  const {
    activeDocument,
    settings,
    vocabulary,
    indexingDocIds,
    isReaderChromeHidden,
    setIsReaderChromeHidden,
    setActiveTab,
    updateDocumentTargetLanguage,
    updateDocumentSourceLanguage,
    updateDocumentProgress,
    updateSettings,
    analyzeDocumentContext,
  } = useApp();

  const isMobile = useIsMobile(820);
  const [selection, setSelection] = useState<WordSelection | null>(null);
  const [selectedImage, setSelectedImage] = useState<ImageSelection | null>(null);
  const [docImagesMap, setDocImagesMap] = useState<Map<string, StoredImage>>(() => new Map());
  const [sheetExpanded, setSheetExpanded] = useState(false);

  const [showContextModal, setShowContextModal] = useState(false);
  const [showChaptersDrawer, setShowChaptersDrawer] = useState(false);
  const [showQuickPrefs, setShowQuickPrefs] = useState(false);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [desktopSidebarTab, setDesktopSidebarTab] = useState<'inspector' | 'chat'>('inspector');
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | null>(null);

  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [viewMode, setViewMode] = useState<'text' | 'pdf'>('text');
  const [returnParagraphIndex, setReturnParagraphIndex] = useState<number | null>(null);

  const [isAnalyzingContext, setIsAnalyzingContext] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [sessionHistory, setSessionHistory] = useState<
    Array<{ selection: WordSelection; translation: string | null }>
  >([]);

  const paragraphRefs = useRef<Array<HTMLElement | null>>([]);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const [fallbackPos, setFallbackPos] = useState<{ top: number; left: number }>({ top: 120, left: 24 });

  const lastScrollYRef = useRef(0);
  const currentParagraphRef = useRef(0);
  const inspectorMode = isMobile ? settings.mobileInspectorMode : settings.desktopInspectorMode;
  const isSplitMode = !isMobile && inspectorMode === 'split';
  // On desktop Web, dock a clean side panel (no blur/backdrop) whenever a word, image or AI chat is open
  const isDesktopSidebarOpen =
    !isMobile && (showChatDrawer || (isSplitMode && (selection !== null || selectedImage !== null)));
  const isIndexingThisDoc = Boolean(activeDocument && indexingDocIds.includes(activeDocument.id));

  const savedTermsSet = useMemo(() => {
    if (!activeDocument) return new Set<string>();
    return new Set(
      vocabulary
        .filter((v) => v.documentId === activeDocument.id)
        .map((v) => v.term.toLowerCase()),
    );
  }, [vocabulary, activeDocument]);

  const searchResults = useMemo(() => {
    if (!activeDocument || !searchQuery.trim()) return [];
    return searchInDocument(activeDocument, searchQuery);
  }, [activeDocument, searchQuery]);

  const searchMatchParagraphSet = useMemo(
    () => new Set(searchResults.map((r) => r.paragraphIndex)),
    [searchResults],
  );

  const normSearchQuery = useMemo(() => normalizeText(searchQuery), [searchQuery]);

  // Reset transient UI and load embedded images when switching document
  useEffect(() => {
    setSelection(null);
    setSelectedImage(null);
    setSessionHistory([]);
    setSheetExpanded(false);
    setShowSearchBar(false);
    setSearchQuery('');
    setShowChatDrawer(false);
    setDesktopSidebarTab('inspector');
    setReturnParagraphIndex(null);
    setViewMode('text');
    setIsReaderChromeHidden(false);
    lastScrollYRef.current = 0;
    currentParagraphRef.current = activeDocument?.lastParagraphIndex ?? 0;

    let alive = true;
    if (activeDocument?.id) {
      getDocumentImagesByDoc(activeDocument.id)
        .then((list) => {
          if (!alive) return;
          setDocImagesMap(new Map(list.map((img) => [img.id, img])));
        })
        .catch(() => {
          if (alive) setDocImagesMap(new Map());
        });
    } else {
      setDocImagesMap(new Map());
    }
    return () => {
      alive = false;
    };
  }, [activeDocument?.id, setIsReaderChromeHidden]);

  // Scroll to saved reading position on initial load of a document
  useEffect(() => {
    if (!activeDocument || activeDocument.lastParagraphIndex <= 0 || viewMode !== 'text') return;
    const el = paragraphRefs.current[activeDocument.lastParagraphIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocument?.id, viewMode]);

  // Track reading progress via IntersectionObserver
  useEffect(() => {
    if (!activeDocument || activeDocument.paragraphs.length === 0 || viewMode !== 'text') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .map((e) => Number((e.target as HTMLElement).dataset.pIndex))
          .filter((n) => !Number.isNaN(n));
        if (visible.length > 0) {
          const topIdx = Math.min(...visible);
          currentParagraphRef.current = topIdx;
          void updateDocumentProgress(activeDocument.id, topIdx);
        }
      },
      { rootMargin: '-10% 0px -65% 0px', threshold: 0.05 },
    );

    paragraphRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [activeDocument, updateDocumentProgress, viewMode]);

  // Auto-hide header and bottom nav on scroll for immersive reading (especially on mobile)
  useEffect(() => {
    let ticking = false;
    const overlaysOpen =
      showSearchBar || showChatDrawer || showContextModal || showChaptersDrawer || showQuickPrefs;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const currentY = window.scrollY;
        const delta = currentY - lastScrollYRef.current;

        if (overlaysOpen || currentY < 48) {
          setIsReaderChromeHidden(false);
        } else if (delta > 28 && currentY > 90) {
          setIsReaderChromeHidden(true);
        } else if (delta < -32) {
          setIsReaderChromeHidden(false);
        }

        if (Math.abs(delta) > 20) {
          lastScrollYRef.current = currentY;
        }
        ticking = false;
      });
    };

    if (overlaysOpen) {
      setIsReaderChromeHidden(false);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [
    showSearchBar,
    showChatDrawer,
    showContextModal,
    showChaptersDrawer,
    showQuickPrefs,
    setIsReaderChromeHidden,
  ]);

  // Ctrl+F / Cmd+F opens in-book search bar
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setShowSearchBar(true);
        setIsReaderChromeHidden(false);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (event.key === 'Escape') {
        setSelection(null);
        setShowContextModal(false);
        setShowChaptersDrawer(false);
        setShowQuickPrefs(false);
        setShowChatDrawer(false);
        setShowSearchBar(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setIsReaderChromeHidden]);

  // Compute safe fallback position when CSS Anchor Positioning isn't supported
  useEffect(() => {
    if (!selection || inspectorMode !== 'floating' || SUPPORTS_ANCHOR_POSITIONING) return;
    const updatePosition = () => {
      const rect = selection.anchorEl?.getBoundingClientRect() ?? selection.anchorRect;
      if (!rect) return;
      const popoverWidth = Math.min(390, window.innerWidth - 24);
      const estimatedHeight = 360;

      let left = rect.left;
      if (left + popoverWidth > window.innerWidth - 12) {
        left = window.innerWidth - popoverWidth - 12;
      }
      if (left < 12) left = 12;

      let top = rect.bottom + 8;
      if (top + estimatedHeight > window.innerHeight - 16 && rect.top > estimatedHeight * 0.65) {
        top = Math.max(68, rect.top - Math.min(estimatedHeight, rect.top - 72) - 8);
      }
      setFallbackPos({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, { passive: true });
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition);
    };
  }, [selection, inspectorMode]);

  const jumpToParagraph = useCallback(
    (targetIndex: number, saveReturn = true) => {
      if (!activeDocument) return;
      const clamped = Math.max(0, Math.min(targetIndex, activeDocument.paragraphs.length - 1));
      if (saveReturn && Math.abs(clamped - currentParagraphRef.current) > 2) {
        setReturnParagraphIndex(currentParagraphRef.current);
      }
      setViewMode('text');
      setIsReaderChromeHidden(false);
      window.setTimeout(() => {
        const el = paragraphRefs.current[clamped];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 40);
    },
    [activeDocument, setIsReaderChromeHidden],
  );

  const navigateSearchMatch = (delta: number) => {
    if (searchResults.length === 0) return;
    const nextIdx = (activeMatchIdx + delta + searchResults.length) % searchResults.length;
    setActiveMatchIdx(nextIdx);
    jumpToParagraph(searchResults[nextIdx].paragraphIndex, true);
  };

  useEffect(() => {
    setActiveMatchIdx(0);
    if (searchResults.length > 0) {
      const target = searchResults[0].paragraphIndex;
      const el = paragraphRefs.current[target];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const handleWordClick = useCallback(
    (paragraphIndex: number, wordIndex: number, el: HTMLElement) => {
      if (!activeDocument) return;
      // Clicking a word brings back header & footer for quick navigation
      setIsReaderChromeHidden(false);

      const paragraph = activeDocument.paragraphs[paragraphIndex];
      if (!paragraph) return;
      const term = buildPhraseFromRange(paragraph.text, wordIndex, wordIndex);
      const sentence = extractSentenceForWord(paragraph.text, wordIndex);

      const newSelection: WordSelection = {
        documentId: activeDocument.id,
        paragraphIndex,
        startWordIndex: wordIndex,
        endWordIndex: wordIndex,
        term,
        sentence,
        anchorEl: el,
        anchorRect: el.getBoundingClientRect(),
        anchorId: `--active-word`,
      };
      setSelection(newSelection);
      setSelectedImage(null);
      setDesktopSidebarTab('inspector');
      setSheetExpanded(false);
    },
    [activeDocument, setIsReaderChromeHidden],
  );

  const handleSelectImage = useCallback(
    (imgSelection: ImageSelection) => {
      setIsReaderChromeHidden(false);
      setSelection(null);
      setSelectedImage(imgSelection);
      setDesktopSidebarTab('inspector');
      setSheetExpanded(true);
    },
    [setIsReaderChromeHidden],
  );

  const handlePdfWordClick = useCallback(
    (word: string, sentence: string, pageNum: number, el: HTMLElement) => {
      if (!activeDocument) return;
      setIsReaderChromeHidden(false);
      const approxParagraph = Math.min(
        Math.max(0, activeDocument.paragraphs.length - 1),
        Math.floor((pageNum / Math.max(1, activeDocument.paragraphs.length)) * activeDocument.paragraphs.length),
      );
      setSelectedImage(null);
      setSelection({
        documentId: activeDocument.id,
        paragraphIndex: approxParagraph,
        startWordIndex: 0,
        endWordIndex: 0,
        term: word,
        sentence,
        anchorEl: el,
        anchorRect: el.getBoundingClientRect(),
        anchorId: '--active-word',
        fromPdfOriginal: true,
      });
      setDesktopSidebarTab('inspector');
      setSheetExpanded(false);
    },
    [activeDocument, setIsReaderChromeHidden],
  );

  const handleLookupComplete = useCallback(
    (result: WordLookupResult) => {
      if (!selection) return;
      setSessionHistory((prev) => {
        const key = `${selection.paragraphIndex}:${result.term.toLowerCase()}`;
        const filtered = prev.filter(
          (item) => `${item.selection.paragraphIndex}:${item.selection.term.toLowerCase()}` !== key,
        );
        return [{ selection, translation: result.translation }, ...filtered].slice(0, 8);
      });
    },
    [selection],
  );

  const expandRange = (deltaStart: number, deltaEnd: number) => {
    if (!activeDocument || !selection) return;
    const paragraph = activeDocument.paragraphs[selection.paragraphIndex];
    if (!paragraph) return;
    const totalWords = getWordsFromParagraph(paragraph.text).length;
    const nextStart = Math.max(0, selection.startWordIndex + deltaStart);
    const nextEnd = Math.min(totalWords - 1, selection.endWordIndex + deltaEnd);
    const nextTerm = buildPhraseFromRange(paragraph.text, nextStart, nextEnd);
    setSelection({
      ...selection,
      startWordIndex: nextStart,
      endWordIndex: nextEnd,
      term: nextTerm,
    });
  };

  const shrinkRange = () => {
    if (!activeDocument || !selection) return;
    const paragraph = activeDocument.paragraphs[selection.paragraphIndex];
    if (!paragraph) return;
    const nextTerm = buildPhraseFromRange(
      paragraph.text,
      selection.startWordIndex,
      selection.startWordIndex,
    );
    setSelection({
      ...selection,
      endWordIndex: selection.startWordIndex,
      term: nextTerm,
    });
  };

  const handleAnalyzeContext = async () => {
    if (!activeDocument) return;
    setAnalyzeError(null);
    setIsAnalyzingContext(true);
    try {
      await analyzeDocumentContext(activeDocument.id);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Erro ao analisar o documento.');
    } finally {
      setIsAnalyzingContext(false);
    }
  };

  const handleAskInChat = useCallback(
    (prompt: string) => {
      if (isMobile) {
        setSelection(null);
        setSelectedImage(null);
      }
      setChatInitialPrompt(prompt);
      setShowChatDrawer(true);
      setDesktopSidebarTab('chat');
    },
    [isMobile],
  );

  if (!activeDocument) {
    return (
      <div className="page-container">
        <div className="empty-state">
          <h2>Nenhum livro aberto</h2>
          <p style={{ margin: 0 }}>Escolha ou importe um arquivo na Biblioteca para começar a ler.</p>
          <button type="button" className="btn btn-primary" onClick={() => setActiveTab('library')}>
            Ir para a Biblioteca
          </button>
        </div>
      </div>
    );
  }

  const activeParagraph = selection ? activeDocument.paragraphs[selection.paragraphIndex] : null;
  const activeParagraphWordCount = activeParagraph
    ? getWordsFromParagraph(activeParagraph.text).length
    : 0;
  const canExpandLeft = Boolean(selection && selection.startWordIndex > 0);
  const canExpandRight = Boolean(selection && selection.endWordIndex < activeParagraphWordCount - 1);
  const defaultLangName = getLanguageByCode(settings.defaultTargetLanguage).name;

  const fontClass =
    settings.fontFamily === 'sans'
      ? 'reader-font-sans'
      : settings.fontFamily === 'mono'
        ? 'reader-font-mono'
        : settings.fontFamily === 'dyslexic'
          ? 'reader-font-dyslexic'
          : 'reader-font-serif';

  const inspectorNode = selectedImage ? (
    <ImageInspectorContent
      doc={activeDocument}
      image={selectedImage}
      onClose={() => setSelectedImage(null)}
      onAskInChat={handleAskInChat}
    />
  ) : selection ? (
    <WordInspectorContent
      doc={activeDocument}
      selection={selection}
      onExpandLeft={() => expandRange(-1, 0)}
      onExpandRight={() => expandRange(0, 1)}
      onShrinkRange={shrinkRange}
      canExpandLeft={canExpandLeft}
      canExpandRight={canExpandRight}
      onClose={() => setSelection(null)}
      onLookupComplete={handleLookupComplete}
      onJumpToParagraph={(pIdx) => jumpToParagraph(pIdx, true)}
      onAskInChat={handleAskInChat}
    />
  ) : null;

  const activeChapter = [...(activeDocument.chapters ?? [])]
    .reverse()
    .find((ch) => ch.paragraphIndex <= activeDocument.lastParagraphIndex);

  return (
    <div className="reader-wrapper">
      {/* Slim fixed progress line visible while chrome is auto-hidden */}
      <div
        className={`immersive-progress-bar ${isReaderChromeHidden ? 'is-visible' : ''}`}
        aria-hidden="true"
      >
        <div
          className="immersive-progress-fill"
          style={{ width: `${activeDocument.progressPercent}%` }}
        />
      </div>

      <div className={`reader-toolbar ${isReaderChromeHidden ? 'is-chrome-hidden' : ''}`}>
        <div className="reader-toolbar-left">
          <button
            type="button"
            className="btn-icon"
            title="Voltar à biblioteca"
            aria-label="Voltar à biblioteca"
            onClick={() => setActiveTab('library')}
          >
            <ArrowLeft size={18} />
          </button>
          <div style={{ minWidth: 0 }}>
            <div className="reader-doc-title">{activeDocument.title}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="reader-progress-chip">{activeDocument.progressPercent}% lido</span>
              {isIndexingThisDoc && (
                <span className="indexing-chip">
                  <Loader2 size={10} className="spin" /> IA lendo obra...
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="reader-toolbar-right">
          <button
            type="button"
            className="btn-icon"
            title="Capítulos e sumário"
            aria-label="Abrir capítulos e sumário"
            onClick={() => setShowChaptersDrawer(true)}
          >
            <List size={18} />
          </button>

          <button
            type="button"
            className={`btn-icon ${showSearchBar ? 'is-active' : ''}`}
            title="Buscar no texto (Ctrl+F)"
            aria-label="Buscar no texto"
            onClick={() => {
              setShowSearchBar((prev) => !prev);
              window.setTimeout(() => searchInputRef.current?.focus(), 40);
            }}
          >
            <Search size={17} />
          </button>

          <button
            type="button"
            className={`btn btn-sm btn-chat-trigger ${isDesktopSidebarOpen && desktopSidebarTab === 'chat' ? 'is-active' : ''}`}
            title="Perguntar à IA sobre este livro"
            onClick={() => {
              setShowChatDrawer(true);
              setDesktopSidebarTab('chat');
            }}
          >
            <Sparkles size={14} />
            <span className="desktop-only">Perguntar à IA</span>
          </button>

          {activeDocument.hasOriginalPdf && (
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'pdf' ? 'btn-primary' : ''}`}
              title={viewMode === 'pdf' ? 'Voltar ao modo texto fluido' : 'Ver PDF original'}
              onClick={() => setViewMode((m) => (m === 'pdf' ? 'text' : 'pdf'))}
            >
              <FileText size={14} />
              <span className="desktop-only">{viewMode === 'pdf' ? 'Texto' : 'PDF'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn-icon"
            title="Ajustes rápidos de leitura"
            aria-label="Ajustes rápidos de leitura"
            onClick={() => setShowQuickPrefs(true)}
          >
            <Type size={17} />
          </button>

          <button
            type="button"
            className={`btn-icon desktop-only ${isSplitMode ? 'is-active' : ''}`}
            title={isSplitMode ? 'Usar janela flutuante' : 'Usar tela dividida'}
            aria-label={isSplitMode ? 'Alternar para janela flutuante' : 'Alternar para tela dividida'}
            onClick={() =>
              void updateSettings({
                desktopInspectorMode: isSplitMode ? 'floating' : 'split',
              })
            }
          >
            {isSplitMode ? <MessageSquareText size={17} /> : <Columns2 size={17} />}
          </button>
        </div>
      </div>

      {/* Ctrl+F Search Bar */}
      {showSearchBar && (
        <div className="reader-search-bar" role="search" aria-label="Buscar neste documento">
          <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={searchInputRef}
            type="search"
            className="reader-search-input"
            placeholder="Buscar no texto (ignora acentos)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                navigateSearchMatch(e.shiftKey ? -1 : 1);
              }
            }}
          />
          <span className="reader-progress-chip">
            {searchQuery.trim().length < 2
              ? ''
              : searchResults.length > 0
                ? `${activeMatchIdx + 1}/${searchResults.length}`
                : '0 encontrados'}
          </span>
          <button
            type="button"
            className="btn-icon"
            disabled={searchResults.length === 0}
            aria-label="Ocorrência anterior"
            onClick={() => navigateSearchMatch(-1)}
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            className="btn-icon"
            disabled={searchResults.length === 0}
            aria-label="Próxima ocorrência"
            onClick={() => navigateSearchMatch(1)}
          >
            <ChevronDown size={16} />
          </button>
          <button
            type="button"
            className="btn-icon"
            aria-label="Fechar busca"
            onClick={() => {
              setShowSearchBar(false);
              setSearchQuery('');
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className={`reader-layout ${isDesktopSidebarOpen ? 'is-split' : ''}`}>
        {viewMode === 'pdf' && activeDocument.hasOriginalPdf ? (
          <PdfOriginalViewer
            doc={activeDocument}
            onSelectWord={handlePdfWordClick}
            onSelectImageRegion={handleSelectImage}
          />
        ) : (
          <div
            className="reader-scroll-pane"
            onClick={(e) => {
              if (e.target === e.currentTarget && inspectorMode === 'floating') {
                setSelection(null);
              }
            }}
          >
            <div
              className={`reader-column ${fontClass}`}
              style={{
                maxWidth: `${settings.maxReadingWidth}px`,
                fontSize: `${settings.fontSize}px`,
                lineHeight: settings.lineHeight,
              }}
            >
              <div className="reader-tip-banner">
                <Sparkles size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                <span>
                  Toque em qualquer palavra para ver contexto, personagens, jargões ou tradução. Role para baixo para leitura em tela cheia.
                </span>
              </div>

              {activeDocument.paragraphs.map((paragraph, pIdx) => {
                // Render embedded images preserved from EPUB, PDF or Markdown
                if (paragraph.imageId || paragraph.imageUrl) {
                  const storedImg = paragraph.imageId ? docImagesMap.get(paragraph.imageId) : undefined;
                  const src = storedImg?.dataUrl ?? paragraph.imageUrl;
                  if (src) {
                    const surrounding = [
                      activeDocument.paragraphs[pIdx - 1]?.text,
                      activeDocument.paragraphs[pIdx + 1]?.text,
                    ]
                      .filter(Boolean)
                      .join(' ')
                      .slice(0, 600);
                    return (
                      <figure
                        key={paragraph.id}
                        data-p-index={pIdx}
                        ref={(el) => {
                          paragraphRefs.current[pIdx] = el;
                        }}
                        className="reader-figure"
                      >
                        <button
                          type="button"
                          className={`reader-figure-btn ${selectedImage?.id === (paragraph.imageId ?? paragraph.id) ? 'is-selected' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectImage({
                              id: paragraph.imageId ?? paragraph.id,
                              documentId: activeDocument.id,
                              paragraphIndex: pIdx,
                              dataUrl: src,
                              mimeType: storedImg?.mimeType ?? 'image/jpeg',
                              caption: paragraph.imageCaption,
                              surroundingText: surrounding,
                              sourceLabel: paragraph.imageCaption || `Figura · §${pIdx + 1}`,
                            });
                          }}
                        >
                          <img
                            src={src}
                            alt={paragraph.imageCaption || 'Imagem do documento'}
                            className="reader-figure-img"
                            loading="lazy"
                          />
                          <span className="reader-figure-badge">
                            <Sparkles size={12} /> Analisar com IA
                          </span>
                        </button>
                        {paragraph.imageCaption && (
                          <figcaption className="reader-figure-caption">{paragraph.imageCaption}</figcaption>
                        )}
                      </figure>
                    );
                  }
                }

                const tokens = tokenizeParagraph(paragraph.text);
                const isDeferred = pIdx >= 12 && !searchMatchParagraphSet.has(pIdx);
                const Tag = paragraph.isHeading ? 'h2' : 'p';
                const isCurrentSearchPara =
                  searchResults.length > 0 && searchResults[activeMatchIdx]?.paragraphIndex === pIdx;
                const className = [
                  paragraph.isHeading ? 'reader-heading' : 'reader-paragraph',
                  isDeferred ? 'reader-paragraph-deferred' : '',
                  isCurrentSearchPara ? 'is-search-current-para' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <Tag
                    key={paragraph.id}
                    data-p-index={pIdx}
                    ref={(el) => {
                      paragraphRefs.current[pIdx] = el;
                    }}
                    className={className}
                  >
                    {tokens.map((token, tIdx) => {
                      if (token.type === 'separator' || token.wordIndex === undefined) {
                        return <span key={tIdx}>{token.text}</span>;
                      }

                      const isSelected =
                        selection?.paragraphIndex === pIdx &&
                        token.wordIndex >= selection.startWordIndex &&
                        token.wordIndex <= selection.endWordIndex;
                      const isPrimaryAnchor =
                        selection?.paragraphIndex === pIdx &&
                        token.wordIndex === selection.startWordIndex;
                      const isSaved = savedTermsSet.has(token.text.toLowerCase());
                      const isSearchMatch =
                        normSearchQuery.length >= 2 &&
                        normalizeText(token.text).includes(normSearchQuery);

                      return (
                        <button
                          key={tIdx}
                          type="button"
                          className={[
                            'word-token',
                            isSelected ? 'is-selected' : '',
                            isSaved ? 'is-saved' : '',
                            isSearchMatch ? 'is-search-match' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={
                            isPrimaryAnchor && SUPPORTS_ANCHOR_POSITIONING && inspectorMode === 'floating'
                              ? ({ anchorName: '--active-word' } as React.CSSProperties)
                              : undefined
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            handleWordClick(pIdx, token.wordIndex!, e.currentTarget);
                          }}
                        >
                          {token.text}
                        </button>
                      );
                    })}
                  </Tag>
                );
              })}
            </div>
          </div>
        )}

        {isDesktopSidebarOpen && (
          <aside className="split-panel" aria-label="Painel lateral de contexto e chat com IA">
            <div className="sidebar-tabs-bar">
              <div className="sidebar-tabs-group" role="tablist" aria-label="Abas do painel lateral">
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSidebarTab === 'inspector'}
                  className={`sidebar-tab-btn ${desktopSidebarTab === 'inspector' ? 'is-active' : ''}`}
                  onClick={() => setDesktopSidebarTab('inspector')}
                >
                  {selectedImage ? 'Imagem' : 'Palavra'}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSidebarTab === 'chat'}
                  className={`sidebar-tab-btn ${desktopSidebarTab === 'chat' ? 'is-active' : ''}`}
                  onClick={() => {
                    setShowChatDrawer(true);
                    setDesktopSidebarTab('chat');
                  }}
                >
                  <Sparkles size={13} /> Chat IA
                </button>
              </div>
              <button
                type="button"
                className="btn-icon"
                title="Fechar barra lateral"
                aria-label="Fechar barra lateral"
                onClick={() => {
                  setSelection(null);
                  setSelectedImage(null);
                  setShowChatDrawer(false);
                }}
              >
                <X size={17} />
              </button>
            </div>

            {desktopSidebarTab === 'chat' ? (
              <DocumentChatDrawer
                doc={activeDocument}
                isOpen={true}
                variant="embedded"
                currentParagraphIndex={currentParagraphRef.current}
                initialPrompt={chatInitialPrompt}
                onConsumeInitialPrompt={() => setChatInitialPrompt(null)}
                onJumpToParagraph={(pIdx) => jumpToParagraph(pIdx, true)}
                onClose={() => setShowChatDrawer(false)}
              />
            ) : (
              <div className="sidebar-inspector-scroll">
                {inspectorNode ?? (
                  <div className="empty-state" style={{ padding: '28px 16px' }}>
                    <Sparkles size={24} style={{ color: 'var(--accent)' }} />
                    <h3 style={{ fontSize: '1rem' }}>Nenhuma palavra selecionada</h3>
                    <p style={{ margin: 0, fontSize: '0.86rem' }}>
                      Clique em qualquer palavra ao lado para ver a definição e o contexto aqui sem cobrir o texto.
                    </p>
                  </div>
                )}

                {sessionHistory.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <div className="field-hint" style={{ marginBottom: 6 }}>
                      Consultadas nesta sessão
                    </div>
                    <div className="split-history-chips">
                      {sessionHistory.map((item, idx) => (
                        <button
                          key={`${item.selection.term}-${idx}`}
                          type="button"
                          className="history-chip"
                          onClick={() => {
                            setSelection(item.selection);
                            setDesktopSidebarTab('inspector');
                          }}
                        >
                          {item.selection.term}
                          {item.translation ? ` → ${item.translation}` : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Floating return button after jumping via chapter/search/citation */}
      {returnParagraphIndex !== null && (
        <button
          type="button"
          className="return-jump-btn"
          onClick={() => {
            const target = returnParagraphIndex;
            setReturnParagraphIndex(null);
            jumpToParagraph(target, false);
          }}
        >
          <Undo2 size={14} /> Voltar para §{returnParagraphIndex + 1}
        </button>
      )}

      {/* Floating Popover Mode (also supports images when desktop is set to floating) */}
      {(selection || selectedImage) && inspectorMode === 'floating' && (
        <div
          ref={floatingRef}
          className={`floating-inspector ${selection && SUPPORTS_ANCHOR_POSITIONING ? 'use-anchor' : ''}`}
          style={
            selection && SUPPORTS_ANCHOR_POSITIONING
              ? ({ positionAnchor: '--active-word' } as React.CSSProperties)
              : { top: `${fallbackPos.top}px`, left: `${fallbackPos.left}px` }
          }
          role="dialog"
          aria-label={selectedImage ? 'Análise de imagem' : `Consulta de "${selection?.term}"`}
        >
          {inspectorNode}
        </div>
      )}

      {/* Mobile 2-Stage Bottom Sheet (Word or Image) */}
      {(selection || selectedImage) && isMobile && inspectorMode === 'bottom-sheet' && (
        <>
          <div
            className="sheet-backdrop"
            onClick={() => {
              setSelection(null);
              setSelectedImage(null);
            }}
          />
          <div
            className={`mobile-sheet ${sheetExpanded ? '' : 'is-compact'}`}
            role="dialog"
            aria-label={selectedImage ? 'Análise de imagem' : `Consulta de "${selection?.term}"`}
          >
            <button
              type="button"
              className="sheet-handle-btn"
              onClick={() => setSheetExpanded((prev) => !prev)}
            >
              <span className="sheet-handle-bar" />
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {sheetExpanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                {sheetExpanded ? 'Reduzir' : 'Expandir detalhes'}
              </span>
            </button>
            {inspectorNode}
          </div>
        </>
      )}

      {/* Chapters & Progress Drawer */}
      {showChaptersDrawer && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowChaptersDrawer(false);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="chapters-title">
            <div className="modal-header">
              <h2 id="chapters-title">Capítulos e Navegação</h2>
              <button
                type="button"
                className="btn-icon"
                aria-label="Fechar"
                onClick={() => setShowChaptersDrawer(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="jump-slider">
                Ir para ponto do texto: {activeDocument.progressPercent}% (parágrafo{' '}
                {activeDocument.lastParagraphIndex + 1} de {activeDocument.paragraphs.length})
              </label>
              <input
                id="jump-slider"
                type="range"
                min={0}
                max={Math.max(0, activeDocument.paragraphs.length - 1)}
                value={activeDocument.lastParagraphIndex}
                onChange={(e) => jumpToParagraph(Number(e.target.value), true)}
              />
            </div>

            <div className="chapters-list">
              {(activeDocument.chapters ?? []).length === 0 ? (
                <p className="field-hint" style={{ margin: 0 }}>
                  Nenhum capítulo separado detectado neste texto — use a barra acima ou a busca (Ctrl+F).
                </p>
              ) : (
                (activeDocument.chapters ?? []).map((ch) => {
                  const isCurrent = activeChapter?.id === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      className={`chapter-item ${isCurrent ? 'is-active' : ''}`}
                      style={{ paddingLeft: `${12 + (ch.level - 1) * 14}px` }}
                      onClick={() => {
                        setShowChaptersDrawer(false);
                        jumpToParagraph(ch.paragraphIndex, true);
                      }}
                    >
                      <span>{ch.title}</span>
                      <span className="reader-progress-chip">§{ch.paragraphIndex + 1}</span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setShowChaptersDrawer(false);
                  setShowContextModal(true);
                }}
              >
                <Sparkles size={14} /> Ver contexto e personagens
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setShowChaptersDrawer(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Reading Prefs Modal (Aa) */}
      {showQuickPrefs && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowQuickPrefs(false);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="quick-prefs-title">
            <div className="modal-header">
              <h2 id="quick-prefs-title">Ajustes Rápidos de Leitura</h2>
              <button
                type="button"
                className="btn-icon"
                aria-label="Fechar"
                onClick={() => setShowQuickPrefs(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="quick-target-lang">
                Traduzir este arquivo para
              </label>
              <select
                id="quick-target-lang"
                className="select"
                value={activeDocument.targetLanguageOverride ?? ''}
                onChange={(e) =>
                  void updateDocumentTargetLanguage(activeDocument.id, e.target.value || null)
                }
              >
                <option value="">Padrão global ({defaultLangName})</option>
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.nativeName})
                  </option>
                ))}
              </select>
            </div>

            <div className="settings-row">
              <div className="field-group">
                <label className="field-label" htmlFor="quick-theme">
                  Tema
                </label>
                <select
                  id="quick-theme"
                  className="select"
                  value={settings.theme}
                  onChange={(e) => void updateSettings({ theme: e.target.value as ReadingTheme })}
                >
                  <option value="system">Sistema</option>
                  <option value="light">Claro</option>
                  <option value="sepia">Sépia</option>
                  <option value="dark">Escuro</option>
                  <option value="amoled">AMOLED</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="quick-font">
                  Fonte
                </label>
                <select
                  id="quick-font"
                  className="select"
                  value={settings.fontFamily}
                  onChange={(e) => void updateSettings({ fontFamily: e.target.value as FontFamily })}
                >
                  <option value="serif">Serifada</option>
                  <option value="sans">Sans-serif</option>
                  <option value="mono">Monoespaçada</option>
                  <option value="dyslexic">Espaçada (Legibilidade)</option>
                </select>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="quick-font-size">
                Tamanho da fonte: {settings.fontSize}px
              </label>
              <input
                id="quick-font-size"
                type="range"
                min={14}
                max={30}
                value={settings.fontSize}
                onChange={(e) => void updateSettings({ fontSize: Number(e.target.value) })}
              />
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setShowQuickPrefs(false);
                  setShowContextModal(true);
                }}
              >
                Contexto / Idioma original
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setShowQuickPrefs(false)}>
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Document Context Modal */}
      {showContextModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowContextModal(false);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="ctx-modal-title">
            <div className="modal-header">
              <h2 id="ctx-modal-title">Contexto e Memória da Obra</h2>
              <button
                type="button"
                className="btn-icon"
                aria-label="Fechar"
                onClick={() => setShowContextModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="doc-src-lang">
                Idioma original do texto
              </label>
              <select
                id="doc-src-lang"
                className="select"
                value={activeDocument.sourceLanguage}
                onChange={(e) =>
                  void updateDocumentSourceLanguage(activeDocument.id, e.target.value)
                }
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.nativeName})
                  </option>
                ))}
              </select>
            </div>

            {activeDocument.contextProfile && (
              <>
                <div className="inspector-section">
                  <div className="inspector-section-head">
                    <span>{activeDocument.contextProfile.genre || 'Tema / Domínio'}</span>
                    <span>{activeDocument.contextProfile.generatedBy === 'ai' ? 'IA' : 'Local'}</span>
                  </div>
                  <p className="inspector-body-text">{activeDocument.contextProfile.domain}</p>
                </div>

                <div className="inspector-section">
                  <div className="inspector-section-head">
                    <span>Resumo usado nas explicações</span>
                  </div>
                  <p className="inspector-body-text">{activeDocument.contextProfile.summary}</p>
                </div>

                {activeDocument.contextProfile.charactersOrEntities &&
                  activeDocument.contextProfile.charactersOrEntities.length > 0 && (
                    <div className="field-group">
                      <span className="field-label">Personagens e Entidades</span>
                      <div className="key-terms-list">
                        {activeDocument.contextProfile.charactersOrEntities.map((ent, idx) => (
                          <div key={idx} className="key-term-item">
                            <strong>{ent.name}</strong> ({ent.role}): {ent.details}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {activeDocument.contextProfile.keyTerms.length > 0 && (
                  <div className="field-group">
                    <span className="field-label">Termos-chave / Jargões mapeados</span>
                    <div className="key-terms-list">
                      {activeDocument.contextProfile.keyTerms.map((item, idx) => (
                        <div key={idx} className="key-term-item">
                          <strong>{item.term}:</strong> {item.meaning}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {analyzeError && <div className="alert-banner alert-error">{analyzeError}</div>}

            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setShowContextModal(false)}>
                Fechar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isAnalyzingContext}
                onClick={() => void handleAnalyzeContext()}
              >
                {isAnalyzingContext ? (
                  <>
                    <Loader2 size={15} className="spin" /> Analisando obra...
                  </>
                ) : (
                  <>
                    <Sparkles size={15} /> Analisar com IA
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Integrated Document Chat Drawer (Mobile overlay only; Desktop uses docked sidebar above) */}
      {isMobile && (
        <DocumentChatDrawer
          doc={activeDocument}
          isOpen={showChatDrawer}
          variant="overlay"
          currentParagraphIndex={currentParagraphRef.current}
          initialPrompt={chatInitialPrompt}
          onConsumeInitialPrompt={() => setChatInitialPrompt(null)}
          onJumpToParagraph={(pIdx) => jumpToParagraph(pIdx, true)}
          onClose={() => setShowChatDrawer(false)}
        />
      )}
    </div>
  );
}
