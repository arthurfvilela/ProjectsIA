import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Columns2,
  Loader2,
  MessageSquareText,
  Sparkles,
  X,
} from 'lucide-react';
import { WordInspectorContent } from '../components/WordInspectorContent';
import { useApp } from '../context/AppContext';
import { getLanguageByCode, SUPPORTED_LANGUAGES } from '../data/languages';
import {
  buildPhraseFromRange,
  extractSentenceForWord,
  getWordsFromParagraph,
  tokenizeParagraph,
} from '../engine/textProcessor';
import type { WordLookupResult, WordSelection } from '../types/models';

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
    setActiveTab,
    updateDocumentTargetLanguage,
    updateDocumentSourceLanguage,
    updateDocumentProgress,
    updateSettings,
    analyzeDocumentContext,
  } = useApp();

  const isMobile = useIsMobile(820);
  const [selection, setSelection] = useState<WordSelection | null>(null);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [showContextModal, setShowContextModal] = useState(false);
  const [isAnalyzingContext, setIsAnalyzingContext] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [sessionHistory, setSessionHistory] = useState<Array<{ selection: WordSelection; translation: string | null }>>([]);

  const paragraphRefs = useRef<Array<HTMLElement | null>>([]);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const [fallbackPos, setFallbackPos] = useState<{ top: number; left: number }>({ top: 120, left: 24 });

  const inspectorMode = isMobile ? settings.mobileInspectorMode : settings.desktopInspectorMode;
  const isSplitMode = !isMobile && inspectorMode === 'split';

  const savedTermsSet = useMemo(() => {
    if (!activeDocument) return new Set<string>();
    return new Set(
      vocabulary
        .filter((v) => v.documentId === activeDocument.id)
        .map((v) => v.term.toLowerCase()),
    );
  }, [vocabulary, activeDocument]);

  // Clear selection when switching document
  useEffect(() => {
    setSelection(null);
    setSessionHistory([]);
    setSheetExpanded(false);
  }, [activeDocument?.id]);

  // Scroll to saved reading position on initial load of a document
  useEffect(() => {
    if (!activeDocument || activeDocument.lastParagraphIndex <= 0) return;
    const el = paragraphRefs.current[activeDocument.lastParagraphIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocument?.id]);

  // Track reading progress via IntersectionObserver
  useEffect(() => {
    if (!activeDocument || activeDocument.paragraphs.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .map((e) => Number((e.target as HTMLElement).dataset.pIndex))
          .filter((n) => !Number.isNaN(n));
        if (visible.length > 0) {
          const topIdx = Math.min(...visible);
          void updateDocumentProgress(activeDocument.id, topIdx);
        }
      },
      { rootMargin: '-10% 0px -65% 0px', threshold: 0.05 },
    );

    paragraphRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [activeDocument, updateDocumentProgress]);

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

  // Close floating inspector on Escape
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelection(null);
        setShowContextModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleWordClick = useCallback(
    (paragraphIndex: number, wordIndex: number, el: HTMLElement) => {
      if (!activeDocument) return;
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
      setSheetExpanded(false);
    },
    [activeDocument],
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

  const inspectorNode = selection ? (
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
    />
  ) : null;

  return (
    <div className="reader-wrapper">
      <div className="reader-toolbar">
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
            <span className="reader-progress-chip">{activeDocument.progressPercent}% lido</span>
          </div>
        </div>

        <div className="reader-toolbar-right">
          <select
            className="select select-compact"
            aria-label="Traduzir este arquivo para"
            title="Idioma de tradução deste arquivo"
            value={activeDocument.targetLanguageOverride ?? ''}
            onChange={(e) =>
              void updateDocumentTargetLanguage(activeDocument.id, e.target.value || null)
            }
          >
            <option value="">Para: Padrão ({defaultLangName})</option>
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                Para: {lang.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowContextModal(true)}
            title="Ver resumo e contexto do documento"
          >
            <Sparkles size={14} />
            <span className="desktop-only">Contexto</span>
          </button>

          <button
            type="button"
            className="btn-icon desktop-only"
            title="Diminuir fonte"
            aria-label="Diminuir fonte"
            onClick={() =>
              void updateSettings((prev) => ({ ...prev, fontSize: Math.max(14, prev.fontSize - 1) }))
            }
          >
            A-
          </button>
          <button
            type="button"
            className="btn-icon desktop-only"
            title="Aumentar fonte"
            aria-label="Aumentar fonte"
            onClick={() =>
              void updateSettings((prev) => ({ ...prev, fontSize: Math.min(30, prev.fontSize + 1) }))
            }
          >
            A+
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

      <div className={`reader-layout ${isSplitMode ? 'is-split' : ''}`}>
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
                Clique em qualquer palavra para ver tradução, definição, Wikipédia e o significado no contexto.
              </span>
            </div>

            {activeDocument.paragraphs.map((paragraph, pIdx) => {
              const tokens = tokenizeParagraph(paragraph.text);
              const isDeferred = pIdx >= 12;
              const Tag = paragraph.isHeading ? 'h2' : 'p';
              const className = [
                paragraph.isHeading ? 'reader-heading' : 'reader-paragraph',
                isDeferred ? 'reader-paragraph-deferred' : '',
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

                    return (
                      <button
                        key={tIdx}
                        type="button"
                        className={`word-token ${isSelected ? 'is-selected' : ''} ${isSaved ? 'is-saved' : ''}`}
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

        {isSplitMode && (
          <aside className="split-panel" aria-label="Painel de tradução e contexto">
            {inspectorNode ?? (
              <div className="empty-state" style={{ padding: '28px 16px' }}>
                <Sparkles size={24} style={{ color: 'var(--accent)' }} />
                <h3 style={{ fontSize: '1rem' }}>Tela dividida ativa</h3>
                <p style={{ margin: 0, fontSize: '0.86rem' }}>
                  Clique em qualquer palavra ou título ao lado para ver a tradução, definição e contexto aqui sem cobrir o texto.
                </p>
              </div>
            )}

            {sessionHistory.length > 0 && (
              <div>
                <div className="field-hint" style={{ marginBottom: 6 }}>
                  Consultadas nesta sessão
                </div>
                <div className="split-history-chips">
                  {sessionHistory.map((item, idx) => (
                    <button
                      key={`${item.selection.term}-${idx}`}
                      type="button"
                      className="history-chip"
                      onClick={() => setSelection(item.selection)}
                    >
                      {item.selection.term}
                      {item.translation ? ` → ${item.translation}` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Floating Popover Mode */}
      {selection && inspectorMode === 'floating' && (
        <div
          ref={floatingRef}
          className={`floating-inspector ${SUPPORTS_ANCHOR_POSITIONING ? 'use-anchor' : ''}`}
          style={
            SUPPORTS_ANCHOR_POSITIONING
              ? ({ positionAnchor: '--active-word' } as React.CSSProperties)
              : { top: `${fallbackPos.top}px`, left: `${fallbackPos.left}px` }
          }
          role="dialog"
          aria-label={`Consulta de "${selection.term}"`}
        >
          {inspectorNode}
        </div>
      )}

      {/* Mobile 2-Stage Bottom Sheet */}
      {selection && isMobile && inspectorMode === 'bottom-sheet' && (
        <>
          <div className="sheet-backdrop" onClick={() => setSelection(null)} />
          <div
            className={`mobile-sheet ${sheetExpanded ? '' : 'is-compact'}`}
            role="dialog"
            aria-label={`Consulta de "${selection.term}"`}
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
              <h2 id="ctx-modal-title">Contexto do Documento</h2>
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
                    <span>Tema / Domínio</span>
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

                {activeDocument.contextProfile.keyTerms.length > 0 && (
                  <div className="field-group">
                    <span className="field-label">Termos-chave mapeados</span>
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

            {analyzeError && (
              <div className="alert-banner alert-error">{analyzeError}</div>
            )}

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
                    <Loader2 size={15} className="spin" /> Analisando...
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
    </div>
  );
}
