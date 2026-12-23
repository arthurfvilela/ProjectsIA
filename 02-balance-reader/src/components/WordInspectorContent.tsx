import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  BookOpenText,
  ExternalLink,
  Globe,
  History,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Sparkles,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildSearchUrl, getLanguageByCode, SEARCH_ENGINES } from '../data/languages';
import { findEarlierMentions } from '../engine/contextIndex';
import { explainWordInContext, findEntityMatch, getAiProviderLabel } from '../services/aiService';
import {
  fetchDictionaryDefinition,
  fetchWikipediaSummary,
  speakText,
  translateText,
} from '../services/lookupService';
import { buildLookupCacheKey, getLookupCache, putLookupCache } from '../storage/db';
import type {
  ChatCitation,
  DictionaryResult,
  DocumentEntity,
  ReaderDocument,
  WikipediaResult,
  WordLookupResult,
  WordSelection,
} from '../types/models';

interface WordInspectorContentProps {
  doc: ReaderDocument;
  selection: WordSelection;
  onExpandLeft: () => void;
  onExpandRight: () => void;
  onShrinkRange: () => void;
  canExpandLeft: boolean;
  canExpandRight: boolean;
  onClose: () => void;
  onLookupComplete?: (result: WordLookupResult) => void;
  onJumpToParagraph?: (paragraphIndex: number) => void;
  onAskInChat?: (prompt: string) => void;
}

export function WordInspectorContent({
  doc,
  selection,
  onExpandLeft,
  onExpandRight,
  onShrinkRange,
  canExpandLeft,
  canExpandRight,
  onClose,
  onLookupComplete,
  onJumpToParagraph,
  onAskInChat,
}: WordInspectorContentProps) {
  const { settings, vocabulary, addVocabularyEntry, removeVocabularyEntry, setActiveTab } = useApp();

  const targetLanguage = doc.targetLanguageOverride || settings.defaultTargetLanguage;
  const sourceLanguage = doc.sourceLanguage;
  const isSameLanguage = sourceLanguage === targetLanguage;
  const targetLangMeta = getLanguageByCode(targetLanguage);
  const searchEngineMeta =
    SEARCH_ENGINES.find((e) => e.id === settings.searchEngine) ?? SEARCH_ENGINES[0];

  const cacheKey = useMemo(
    () =>
      buildLookupCacheKey({
        documentId: doc.id,
        paragraphIndex: selection.paragraphIndex,
        term: selection.term,
        sourceLanguage,
        targetLanguage,
      }),
    [doc.id, selection.paragraphIndex, selection.term, sourceLanguage, targetLanguage],
  );

  const [isLoadingBase, setIsLoadingBase] = useState(true);
  const [isLoadingContext, setIsLoadingContext] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [showMentions, setShowMentions] = useState(false);

  const [translation, setTranslation] = useState<string | null>(null);
  const [translationSource, setTranslationSource] = useState<string | undefined>(undefined);
  const [dictionary, setDictionary] = useState<DictionaryResult | null>(null);
  const [wikipedia, setWikipedia] = useState<WikipediaResult | null>(null);
  const [contextExplanation, setContextExplanation] = useState<string | null>(null);
  const [contextOrigin, setContextOrigin] = useState<'ai' | 'local' | null>(null);
  const [contextProviderLabel, setContextProviderLabel] = useState<string | undefined>(undefined);
  const [sentenceTranslation, setSentenceTranslation] = useState<string | null>(null);
  const [earlierMentions, setEarlierMentions] = useState<ChatCitation[]>([]);
  const [entityMatch, setEntityMatch] = useState<DocumentEntity | null>(null);

  const activeCacheKeyRef = useRef(cacheKey);
  activeCacheKeyRef.current = cacheKey;
  const inFlightContextKeyRef = useRef<string | null>(null);

  const shouldAutoLoadContext =
    settings.autoLoadContextAi && (isSameLanguage || !settings.economyMode);

  const isSectionEnabled = useCallback(
    (key: string) => settings.inspectorSections.some((s) => s.key === key && s.enabled),
    [settings.inspectorSections],
  );

  const savedEntry = useMemo(
    () =>
      vocabulary.find(
        (v) =>
          v.documentId === doc.id &&
          v.term.toLowerCase() === selection.term.trim().toLowerCase(),
      ) ?? null,
    [vocabulary, doc.id, selection.term],
  );

  const runContextExplanation = useCallback(
    async (
      currentTranslation: string | null,
      currentDict: DictionaryResult | null,
      currentWiki: WikipediaResult | null,
      currentTransSource?: string,
    ) => {
      const requestedKey = activeCacheKeyRef.current;
      if (inFlightContextKeyRef.current === requestedKey) return;
      inFlightContextKeyRef.current = requestedKey;
      setIsLoadingContext(true);
      setContextError(null);
      try {
        const res = await explainWordInContext({
          doc,
          paragraphIndex: selection.paragraphIndex,
          term: selection.term,
          sentence: selection.sentence,
          sourceLanguage,
          targetLanguage,
          literalTranslation: currentTranslation,
          dictionary: currentDict,
          settings,
        });

        if (activeCacheKeyRef.current !== requestedKey) return;

        setContextExplanation(res.explanation);
        setContextOrigin(res.origin);
        setContextProviderLabel(res.providerLabel);
        setSentenceTranslation(res.sentenceTranslation);
        setEarlierMentions(res.earlierMentions);
        setEntityMatch(res.entityMatch);

        const cacheEntry = {
          cacheKey: requestedKey,
          term: selection.term,
          sourceLanguage,
          targetLanguage,
          translation: currentTranslation,
          translationSource: currentTransSource,
          sameLanguage: isSameLanguage,
          dictionary: currentDict,
          wikipedia: currentWiki,
          contextExplanation: res.explanation,
          contextOrigin: res.origin,
          contextProviderLabel: res.providerLabel,
          sentenceTranslation: res.sentenceTranslation,
          earlierMentions: res.earlierMentions,
          entityMatch: res.entityMatch,
          updatedAt: Date.now(),
        };
        await putLookupCache(cacheEntry);
        onLookupComplete?.(cacheEntry);
      } catch (err) {
        if (activeCacheKeyRef.current !== requestedKey) return;
        setContextError(
          err instanceof Error ? err.message : 'Não foi possível gerar a explicação contextual.',
        );
      } finally {
        if (inFlightContextKeyRef.current === requestedKey) {
          inFlightContextKeyRef.current = null;
        }
        if (activeCacheKeyRef.current === requestedKey) {
          setIsLoadingContext(false);
        }
      }
    },
    [
      doc,
      selection.paragraphIndex,
      selection.term,
      selection.sentence,
      sourceLanguage,
      targetLanguage,
      isSameLanguage,
      settings,
      onLookupComplete,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    setIsLoadingBase(true);
    setContextError(null);
    setShowMentions(false);
    setTranslation(null);
    setTranslationSource(undefined);
    setDictionary(null);
    setWikipedia(null);
    setContextExplanation(null);
    setContextOrigin(null);
    setContextProviderLabel(undefined);
    setSentenceTranslation(null);
    setEarlierMentions(findEarlierMentions(doc, selection.term, selection.paragraphIndex, 4));
    setEntityMatch(findEntityMatch(doc, selection.term));

    async function load() {
      const cached = await getLookupCache(cacheKey);
      if (cancelled) return;

      if (cached) {
        setTranslation(cached.translation);
        setTranslationSource(cached.translationSource);
        setDictionary(cached.dictionary);
        setWikipedia(cached.wikipedia);
        setContextExplanation(cached.contextExplanation);
        setContextOrigin(cached.contextOrigin);
        setContextProviderLabel(cached.contextProviderLabel);
        setSentenceTranslation(cached.sentenceTranslation ?? null);
        if (cached.earlierMentions) setEarlierMentions(cached.earlierMentions);
        if (cached.entityMatch !== undefined) setEntityMatch(cached.entityMatch);
        setIsLoadingBase(false);
        onLookupComplete?.(cached);

        if (
          !cached.contextExplanation &&
          shouldAutoLoadContext &&
          isSectionEnabled('contextAi')
        ) {
          void runContextExplanation(
            cached.translation,
            cached.dictionary,
            cached.wikipedia,
            cached.translationSource,
          );
        }
        return;
      }

      const transPromise = isSameLanguage
        ? Promise.resolve({ translation: null, source: 'same-language', sameLanguage: true })
        : translateText(selection.term, sourceLanguage, targetLanguage);
      const dictPromise = isSectionEnabled('definition')
        ? fetchDictionaryDefinition(selection.term, sourceLanguage)
        : Promise.resolve(null);

      const [transRes, dictRes] = await Promise.all([transPromise, dictPromise]);
      if (cancelled) return;

      setTranslation(transRes.translation);
      setTranslationSource(transRes.source);
      setDictionary(dictRes);

      const wikiRes = isSectionEnabled('wikipedia')
        ? await fetchWikipediaSummary(selection.term, transRes.translation, sourceLanguage, targetLanguage)
        : null;
      if (cancelled) return;

      setWikipedia(wikiRes);
      setIsLoadingBase(false);

      const localMentions = findEarlierMentions(doc, selection.term, selection.paragraphIndex, 4);
      const localEntity = findEntityMatch(doc, selection.term);

      const baseEntry = {
        cacheKey,
        term: selection.term,
        sourceLanguage,
        targetLanguage,
        translation: transRes.translation,
        translationSource: transRes.source,
        sameLanguage: isSameLanguage,
        dictionary: dictRes,
        wikipedia: wikiRes,
        contextExplanation: null,
        contextOrigin: null,
        earlierMentions: localMentions,
        entityMatch: localEntity,
        updatedAt: Date.now(),
      };
      await putLookupCache(baseEntry);
      onLookupComplete?.(baseEntry);

      // Respect Economy Mode: auto-load AI on same-language technical/jargon terms, on-demand for foreign words
      if (shouldAutoLoadContext && isSectionEnabled('contextAi')) {
        void runContextExplanation(transRes.translation, dictRes, wikiRes, transRes.source);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const handleToggleSave = async () => {
    if (savedEntry) {
      await removeVocabularyEntry(savedEntry.id);
      return;
    }
    await addVocabularyEntry({
      documentId: doc.id,
      documentTitle: doc.title,
      term: selection.term,
      translation: translation ?? entityMatch?.role ?? '—',
      contextExplanation: contextExplanation ?? dictionary?.definitions[0]?.definition ?? '',
      sentence: selection.sentence,
      sourceLanguage,
      targetLanguage,
    });
  };

  const hasMultiWord = selection.endWordIndex > selection.startWordIndex;
  const showPronunciation = isSectionEnabled('pronunciation');
  const showSaveVocab = isSectionEnabled('saveVocab');

  // For same-language texts (jargons, poetry, characters), promote contextAi to the top instead of showing "same language"
  const orderedKeys = useMemo(() => {
    const enabled = settings.inspectorSections.filter((s) => s.enabled).map((s) => s.key);
    if (!isSameLanguage) return enabled;
    const withoutTrans = enabled.filter((k) => k !== 'translation');
    if (withoutTrans.includes('contextAi')) {
      return ['contextAi', ...withoutTrans.filter((k) => k !== 'contextAi')];
    }
    return withoutTrans;
  }, [settings.inspectorSections, isSameLanguage]);

  const renderSection = (key: string) => {
    switch (key) {
      case 'translation':
        return (
          <section key="translation" className="inspector-section is-translation">
            <div className="inspector-section-head">
              <span>Tradução ({targetLangMeta.name})</span>
              {translationSource && translation && <span>{translationSource}</span>}
            </div>
            {isLoadingBase ? (
              <div className="inspector-small-note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={15} className="spin" /> Consultando tradução...
              </div>
            ) : translation ? (
              <div className="inspector-translation-value">{translation}</div>
            ) : (
              <div className="inspector-small-note">
                Tradução rápida indisponível (offline ou limite temporário). Veja a explicação contextual abaixo.
              </div>
            )}
          </section>
        );

      case 'contextAi':
        return (
          <section
            key="contextAi"
            className={`inspector-section ${isSameLanguage ? 'is-translation' : ''}`}
          >
            <div className="inspector-section-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={13} /> Explicação no Contexto
              </span>
              {contextOrigin && <span>{contextOrigin === 'ai' ? 'IA' : 'Local'}</span>}
            </div>

            {contextExplanation ? (
              <>
                <p className="inspector-body-text">{contextExplanation}</p>
                {sentenceTranslation && contextOrigin === 'ai' && (
                  <p className="inspector-small-note" style={{ margin: 0 }}>
                    Frase: "{sentenceTranslation}"
                  </p>
                )}
                <div
                  className="inspector-link-row"
                  style={{ alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <span className="inspector-small-note">{contextProviderLabel}</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={isLoadingContext}
                      onClick={() =>
                        void runContextExplanation(translation, dictionary, wikipedia, translationSource)
                      }
                    >
                      <RefreshCw size={12} className={isLoadingContext ? 'spin' : ''} />
                      Atualizar
                    </button>
                    {contextOrigin === 'local' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setActiveTab('settings')}
                      >
                        Conectar token grátis
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : isLoadingContext ? (
              <div className="inspector-small-note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={14} className="spin" /> Analisando o significado de "{selection.term}" neste trecho...
              </div>
            ) : (
              <>
                <p className="inspector-small-note" style={{ margin: 0 }}>
                  Entenda personagens, jargões técnicos, metáforas ou expressões de <strong>"{selection.term}"</strong> neste trecho ({getAiProviderLabel(settings.aiConfig)}).
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isLoadingBase}
                  onClick={() =>
                    void runContextExplanation(translation, dictionary, wikipedia, translationSource)
                  }
                >
                  <Sparkles size={14} /> Explicar no contexto
                </button>
              </>
            )}

            {contextError && (
              <div className="alert-banner alert-error" style={{ padding: '8px 10px', fontSize: '0.8rem' }}>
                {contextError}
              </div>
            )}

            {onAskInChat && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ width: '100%', marginTop: 4 }}
                onClick={() =>
                  onAskInChat(
                    `Explique melhor "${selection.term}" no contexto desta frase e da obra: "${selection.sentence.slice(0, 140)}"`,
                  )
                }
              >
                <MessageSquarePlus size={14} /> Aprofundar no Chat com IA
              </button>
            )}
          </section>
        );

      case 'definition':
        return (
          <section key="definition" className="inspector-section">
            <div className="inspector-section-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <BookOpenText size={13} /> Definição
              </span>
              {dictionary && <span>{dictionary.source}</span>}
            </div>
            {isLoadingBase ? (
              <div className="inspector-small-note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={14} className="spin" /> Buscando dicionário...
              </div>
            ) : dictionary && dictionary.definitions.length > 0 ? (
              <div className="definition-list">
                {dictionary.phonetic && <div className="inspector-small-note">{dictionary.phonetic}</div>}
                {dictionary.definitions.map((def, idx) => (
                  <div key={idx} className="definition-item">
                    <span className="definition-pos">{def.partOfSpeech}</span>
                    <span>{def.definition}</span>
                    {def.example && <p className="definition-example">"{def.example}"</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="inspector-small-note" style={{ margin: 0 }}>
                Sem verbete exato no dicionário para "{selection.term}". Use a explicação contextual ou o Chat com IA.
              </p>
            )}
          </section>
        );

      case 'wikipedia': {
        const fallbackWikiUrl = `https://${targetLangMeta.wikiSubdomain}.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(
          translation || selection.term,
        )}`;
        const wikiUrl = wikipedia?.articleUrl ?? fallbackWikiUrl;
        return (
          <section key="wikipedia" className="inspector-section">
            <div className="inspector-section-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Globe size={13} /> Wikipédia
              </span>
              {wikipedia && <span>{wikipedia.language.toUpperCase()}</span>}
            </div>
            {isLoadingBase ? (
              <div className="inspector-small-note">Verificando Wikipédia...</div>
            ) : (
              <>
                {wikipedia?.hasSummary && (
                  <p className="inspector-body-text" style={{ fontSize: '0.84rem' }}>
                    {wikipedia.extract}
                  </p>
                )}
                <div className="inspector-link-row">
                  <a
                    href={wikiUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inspector-action-link"
                  >
                    <ExternalLink size={13} />
                    {wikipedia?.hasSummary
                      ? `Abrir "${wikipedia.title}" na Wikipédia`
                      : `Pesquisar "${translation || selection.term}" na Wikipédia`}
                  </a>
                </div>
              </>
            )}
          </section>
        );
      }

      case 'webSearch': {
        const termUrl = buildSearchUrl(settings.searchEngine, `${selection.term} significado`, targetLanguage);
        const contextUrl = buildSearchUrl(
          settings.searchEngine,
          `"${selection.term}" "${selection.sentence.slice(0, 65)}"`,
          targetLanguage,
        );
        return (
          <section key="webSearch" className="inspector-section">
            <div className="inspector-section-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Search size={13} /> Buscar ({searchEngineMeta.name})
              </span>
            </div>
            <div className="inspector-link-row">
              <a
                href={termUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inspector-action-link"
              >
                <ExternalLink size={13} /> Buscar palavra
              </a>
              <a
                href={contextUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inspector-action-link"
              >
                <ExternalLink size={13} /> Buscar no contexto
              </a>
            </div>
          </section>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="inspector-root">
      <div className="inspector-header">
        <div className="inspector-term-group">
          <div className="inspector-term">{selection.term}</div>
          {!selection.fromPdfOriginal && (
            <div className="inspector-expand-row">
              <button
                type="button"
                className="expand-btn"
                disabled={!canExpandLeft}
                onClick={onExpandLeft}
                title="Incluir palavra anterior para formar expressão"
              >
                ← expandir
              </button>
              <button
                type="button"
                className="expand-btn"
                disabled={!canExpandRight}
                onClick={onExpandRight}
                title="Incluir próxima palavra para formar expressão"
              >
                expandir →
              </button>
              {hasMultiWord && (
                <button type="button" className="expand-btn" onClick={onShrinkRange}>
                  limpar
                </button>
              )}
            </div>
          )}
        </div>

        <div className="inspector-header-actions">
          {showPronunciation && (
            <button
              type="button"
              className="btn-icon"
              title="Ouvir pronúncia"
              aria-label="Ouvir pronúncia"
              onClick={() => speakText(selection.term, sourceLanguage)}
            >
              <Volume2 size={17} />
            </button>
          )}
          {showSaveVocab && (
            <button
              type="button"
              className={`btn-icon ${savedEntry ? 'is-active' : ''}`}
              title={savedEntry ? 'Remover do vocabulário' : 'Salvar no vocabulário'}
              aria-label={savedEntry ? 'Remover do vocabulário' : 'Salvar no vocabulário'}
              onClick={() => void handleToggleSave()}
            >
              {savedEntry ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
            </button>
          )}
          <button
            type="button"
            className="btn-icon"
            title="Fechar"
            aria-label="Fechar painel"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Character / Entity memory card */}
      {entityMatch && (
        <div className="entity-card">
          <div className="entity-card-head">
            <UserRound size={14} />
            <strong>{entityMatch.name}</strong>
            <span className="entity-role">{entityMatch.role}</span>
          </div>
          <p className="inspector-small-note" style={{ margin: 0, color: 'var(--text-primary)' }}>
            {entityMatch.details}
          </p>
        </div>
      )}

      {orderedKeys.map((key) => renderSection(key))}

      {/* Earlier mentions in the book (spoiler-free) */}
      {earlierMentions.length > 0 && !selection.fromPdfOriginal && (
        <section className="inspector-section">
          <button
            type="button"
            className="mentions-toggle-btn"
            onClick={() => setShowMentions((prev) => !prev)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <History size={13} /> Apareceu antes neste texto ({earlierMentions.length})
            </span>
            <span>{showMentions ? 'ocultar' : 'ver trechos'}</span>
          </button>

          {showMentions && (
            <div className="mentions-list">
              {earlierMentions.map((m, idx) => (
                <button
                  key={`${m.paragraphIndex}-${idx}`}
                  type="button"
                  className="citation-chip"
                  onClick={() => {
                    onJumpToParagraph?.(m.paragraphIndex);
                    onClose();
                  }}
                >
                  <strong>§{m.paragraphIndex + 1}</strong> "{m.excerpt}"
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
