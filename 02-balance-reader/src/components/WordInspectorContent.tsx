import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  BookOpenText,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildSearchUrl, getLanguageByCode, SEARCH_ENGINES } from '../data/languages';
import { explainWordInContext, getAiProviderLabel } from '../services/aiService';
import {
  fetchDictionaryDefinition,
  fetchWikipediaSummary,
  speakText,
  translateText,
} from '../services/lookupService';
import { buildLookupCacheKey, getLookupCache, putLookupCache } from '../storage/db';
import type {
  DictionaryResult,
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
}: WordInspectorContentProps) {
  const { settings, vocabulary, addVocabularyEntry, removeVocabularyEntry, setActiveTab } = useApp();

  const targetLanguage = doc.targetLanguageOverride || settings.defaultTargetLanguage;
  const sourceLanguage = doc.sourceLanguage;
  const sourceLangMeta = getLanguageByCode(sourceLanguage);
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

  const [translation, setTranslation] = useState<string | null>(null);
  const [translationSource, setTranslationSource] = useState<string | undefined>(undefined);
  const [sameLanguage, setSameLanguage] = useState(false);
  const [dictionary, setDictionary] = useState<DictionaryResult | null>(null);
  const [wikipedia, setWikipedia] = useState<WikipediaResult | null>(null);
  const [contextExplanation, setContextExplanation] = useState<string | null>(null);
  const [contextOrigin, setContextOrigin] = useState<'ai' | 'local' | null>(null);
  const [contextProviderLabel, setContextProviderLabel] = useState<string | undefined>(undefined);
  const [sentenceTranslation, setSentenceTranslation] = useState<string | null>(null);

  const activeCacheKeyRef = useRef(cacheKey);
  activeCacheKeyRef.current = cacheKey;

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
      currentSameLang: boolean,
      currentTransSource?: string,
    ) => {
      const requestedKey = activeCacheKeyRef.current;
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

        const cacheEntry = {
          cacheKey: requestedKey,
          term: selection.term,
          sourceLanguage,
          targetLanguage,
          translation: currentTranslation,
          translationSource: currentTransSource,
          sameLanguage: currentSameLang,
          dictionary: currentDict,
          wikipedia: currentWiki,
          contextExplanation: res.explanation,
          contextOrigin: res.origin,
          contextProviderLabel: res.providerLabel,
          sentenceTranslation: res.sentenceTranslation,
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
        if (activeCacheKeyRef.current === requestedKey) {
          setIsLoadingContext(false);
        }
      }
    },
    [doc, selection.paragraphIndex, selection.term, selection.sentence, sourceLanguage, targetLanguage, settings, onLookupComplete],
  );

  useEffect(() => {
    let cancelled = false;
    setIsLoadingBase(true);
    setContextError(null);
    setTranslation(null);
    setTranslationSource(undefined);
    setSameLanguage(sourceLanguage === targetLanguage);
    setDictionary(null);
    setWikipedia(null);
    setContextExplanation(null);
    setContextOrigin(null);
    setContextProviderLabel(undefined);
    setSentenceTranslation(null);

    async function load() {
      const cached = await getLookupCache(cacheKey);
      if (cancelled) return;

      if (cached) {
        setTranslation(cached.translation);
        setTranslationSource(cached.translationSource);
        setSameLanguage(Boolean(cached.sameLanguage));
        setDictionary(cached.dictionary);
        setWikipedia(cached.wikipedia);
        setContextExplanation(cached.contextExplanation);
        setContextOrigin(cached.contextOrigin);
        setContextProviderLabel(cached.contextProviderLabel);
        setSentenceTranslation(cached.sentenceTranslation ?? null);
        setIsLoadingBase(false);
        onLookupComplete?.(cached);

        if (!cached.contextExplanation && settings.autoLoadContextAi && isSectionEnabled('contextAi')) {
          void runContextExplanation(
            cached.translation,
            cached.dictionary,
            cached.wikipedia,
            Boolean(cached.sameLanguage),
            cached.translationSource,
          );
        }
        return;
      }

      const transPromise = translateText(selection.term, sourceLanguage, targetLanguage);
      const dictPromise = isSectionEnabled('definition')
        ? fetchDictionaryDefinition(selection.term, sourceLanguage)
        : Promise.resolve(null);

      const [transRes, dictRes] = await Promise.all([transPromise, dictPromise]);
      if (cancelled) return;

      setTranslation(transRes.translation);
      setTranslationSource(transRes.source);
      setSameLanguage(Boolean(transRes.sameLanguage));
      setDictionary(dictRes);

      const wikiRes = isSectionEnabled('wikipedia')
        ? await fetchWikipediaSummary(selection.term, transRes.translation, sourceLanguage, targetLanguage)
        : null;
      if (cancelled) return;

      setWikipedia(wikiRes);
      setIsLoadingBase(false);

      const baseEntry = {
        cacheKey,
        term: selection.term,
        sourceLanguage,
        targetLanguage,
        translation: transRes.translation,
        translationSource: transRes.source,
        sameLanguage: Boolean(transRes.sameLanguage),
        dictionary: dictRes,
        wikipedia: wikiRes,
        contextExplanation: null,
        contextOrigin: null,
        updatedAt: Date.now(),
      };
      await putLookupCache(baseEntry);
      onLookupComplete?.(baseEntry);

      if (settings.autoLoadContextAi && isSectionEnabled('contextAi')) {
        void runContextExplanation(
          transRes.translation,
          dictRes,
          wikiRes,
          Boolean(transRes.sameLanguage),
          transRes.source,
        );
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [cacheKey, selection.term, sourceLanguage, targetLanguage, settings.autoLoadContextAi, isSectionEnabled, onLookupComplete, runContextExplanation]);

  const handleToggleSave = async () => {
    if (savedEntry) {
      await removeVocabularyEntry(savedEntry.id);
      return;
    }
    await addVocabularyEntry({
      documentId: doc.id,
      documentTitle: doc.title,
      term: selection.term,
      translation: translation ?? (sameLanguage ? '(mesmo idioma)' : '—'),
      contextExplanation: contextExplanation ?? dictionary?.definitions[0]?.definition ?? '',
      sentence: selection.sentence,
      sourceLanguage,
      targetLanguage,
    });
  };

  const hasMultiWord = selection.endWordIndex > selection.startWordIndex;
  const showPronunciation = isSectionEnabled('pronunciation');
  const showSaveVocab = isSectionEnabled('saveVocab');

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
            ) : sameLanguage ? (
              <div>
                <div className="inspector-translation-value" style={{ fontSize: '1rem' }}>
                  Mesmo idioma ({sourceLangMeta.name})
                </div>
                <p className="inspector-small-note" style={{ margin: '4px 0 0' }}>
                  Modo ideal para textos técnicos ou complexos — use definição e contexto abaixo.
                </p>
              </div>
            ) : translation ? (
              <div className="inspector-translation-value">{translation}</div>
            ) : (
              <div className="inspector-small-note">
                Tradução rápida indisponível (offline ou limite temporário). Use a busca ou Wikipédia abaixo.
              </div>
            )}
          </section>
        );

      case 'contextAi':
        return (
          <section key="contextAi" className="inspector-section">
            <div className="inspector-section-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={13} /> Definição por Contexto
              </span>
              {contextOrigin && (
                <span>{contextOrigin === 'ai' ? 'IA' : 'Grátis'}</span>
              )}
            </div>

            {contextExplanation ? (
              <>
                <p className="inspector-body-text">{contextExplanation}</p>
                {sentenceTranslation && contextOrigin === 'ai' && (
                  <p className="inspector-small-note" style={{ margin: 0 }}>
                    Frase: "{sentenceTranslation}"
                  </p>
                )}
                <div className="inspector-link-row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="inspector-small-note">{contextProviderLabel}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={isLoadingContext}
                      onClick={() =>
                        void runContextExplanation(translation, dictionary, wikipedia, sameLanguage, translationSource)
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
                        Ativar IA grátis
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : isLoadingContext ? (
              <div className="inspector-small-note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={14} className="spin" /> Analisando o significado nesta frase...
              </div>
            ) : (
              <>
                <p className="inspector-small-note" style={{ margin: 0 }}>
                  Entenda o que <strong>"{selection.term}"</strong> significa exatamente neste trecho do documento (
                  {getAiProviderLabel(settings.aiConfig)}).
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isLoadingBase}
                  onClick={() =>
                    void runContextExplanation(translation, dictionary, wikipedia, sameLanguage, translationSource)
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
                {dictionary.phonetic && (
                  <div className="inspector-small-note">{dictionary.phonetic}</div>
                )}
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
                Nenhuma definição exata de dicionário encontrada para "{selection.term}".
                {!hasMultiWord && ' Experimente usar o botão de contexto ou Wikipédia.'}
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

      {settings.inspectorSections
        .filter((s) => s.enabled)
        .map((s) => renderSection(s.key))}
    </div>
  );
}
