import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchImageUrlToDataUrl } from '../engine/imageUtils';
import { analyzeImageInContext, getAiProviderLabel } from '../services/aiService';
import { getLookupCache, putLookupCache } from '../storage/db';
import type { ImageSelection, ReaderDocument } from '../types/models';

interface ImageQaItem {
  role: 'user' | 'assistant';
  content: string;
  providerLabel?: string;
}

interface ImageInspectorContentProps {
  doc: ReaderDocument;
  image: ImageSelection;
  onClose: () => void;
  onAskInChat?: (prompt: string) => void;
}

const QUICK_PROMPTS = [
  'Explique detalhes, rótulos ou dados desta imagem.',
  'Como esta imagem se conecta ao texto ao redor?',
];

export function ImageInspectorContent({
  doc,
  image,
  onClose,
  onAskInChat,
}: ImageInspectorContentProps) {
  const { settings, setActiveTab } = useApp();
  const targetLanguage = doc.targetLanguageOverride || settings.defaultTargetLanguage;

  const cacheKey = useMemo(
    () => `img::${doc.id}::${image.id}::${targetLanguage}`,
    [doc.id, image.id, targetLanguage],
  );

  const [analysis, setAnalysis] = useState<string | null>(null);
  const [origin, setOrigin] = useState<'ai' | 'local' | null>(null);
  const [providerLabel, setProviderLabel] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [qaItems, setQaItems] = useState<ImageQaItem[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);

  const activeKeyRef = useRef(cacheKey);
  activeKeyRef.current = cacheKey;
  const inFlightKeyRef = useRef<string | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const imageRef = useRef(image);
  imageRef.current = image;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const resolveImagePayload = useCallback(async () => {
    const curImage = imageRef.current;
    if (curImage.dataUrl.startsWith('data:image/')) {
      return { dataUrl: curImage.dataUrl, mimeType: curImage.mimeType || 'image/jpeg' };
    }
    const fetched = await fetchImageUrlToDataUrl(curImage.dataUrl);
    if (!fetched) {
      throw new Error(
        'Não foi possível ler os pixels desta imagem externa por bloqueio CORS do site de origem.',
      );
    }
    return fetched;
  }, []);

  const runInitialAnalysis = useCallback(
    async (forceRefresh = false) => {
      const requestedKey = activeKeyRef.current;
      if (!forceRefresh && inFlightKeyRef.current === requestedKey) return;
      inFlightKeyRef.current = requestedKey;
      setLoading(true);
      setError(null);

      try {
        if (!forceRefresh) {
          const cached = await getLookupCache(requestedKey);
          if (activeKeyRef.current !== requestedKey) return;
          if (cached?.contextExplanation) {
            setAnalysis(cached.contextExplanation);
            setOrigin(cached.contextOrigin);
            setProviderLabel(cached.contextProviderLabel);
            setLoading(false);
            return;
          }
        }

        const curDoc = docRef.current;
        const curImage = imageRef.current;
        const curSettings = settingsRef.current;
        const curTargetLang = curDoc.targetLanguageOverride || curSettings.defaultTargetLanguage;

        const payload = await resolveImagePayload();
        const res = await analyzeImageInContext({
          doc: curDoc,
          imageDataUrl: payload.dataUrl,
          mimeType: payload.mimeType,
          caption: curImage.caption,
          surroundingText: curImage.surroundingText,
          settings: curSettings,
        });

        if (activeKeyRef.current !== requestedKey) return;

        setAnalysis(res.answer);
        setOrigin(res.origin);
        setProviderLabel(res.providerLabel);

        await putLookupCache({
          cacheKey: requestedKey,
          term: curImage.caption || curImage.sourceLabel,
          sourceLanguage: curDoc.sourceLanguage,
          targetLanguage: curTargetLang,
          translation: null,
          dictionary: null,
          wikipedia: null,
          contextExplanation: res.answer,
          contextOrigin: res.origin,
          contextProviderLabel: res.providerLabel,
          updatedAt: Date.now(),
        });
      } catch (err) {
        if (activeKeyRef.current !== requestedKey) return;
        setError(err instanceof Error ? err.message : 'Erro ao analisar a imagem.');
      } finally {
        if (inFlightKeyRef.current === requestedKey) {
          inFlightKeyRef.current = null;
        }
        if (activeKeyRef.current === requestedKey) {
          setLoading(false);
        }
      }
    },
    [resolveImagePayload],
  );

  // Trigger initial analysis ONCE per cacheKey (never re-fires on scroll/progress updates)
  useEffect(() => {
    setAnalysis(null);
    setOrigin(null);
    setProviderLabel(undefined);
    setQaItems([]);
    setQuestion('');
    setError(null);
    void runInitialAnalysis(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const handleAsk = async (raw: string) => {
    const clean = raw.trim();
    if (!clean || asking) return;

    setAsking(true);
    setError(null);
    setQuestion('');

    const nextHistory: ImageQaItem[] = [...qaItems, { role: 'user', content: clean }];
    setQaItems(nextHistory);

    try {
      const payload = await resolveImagePayload();
      const historyForAi = [
        ...(analysis ? [{ role: 'assistant' as const, content: analysis }] : []),
        ...nextHistory.map((m) => ({ role: m.role, content: m.content })),
      ];

      const res = await analyzeImageInContext({
        doc,
        imageDataUrl: payload.dataUrl,
        mimeType: payload.mimeType,
        caption: image.caption,
        surroundingText: image.surroundingText,
        question: clean,
        history: historyForAi,
        settings,
      });

      setQaItems([
        ...nextHistory,
        { role: 'assistant', content: res.answer, providerLabel: res.providerLabel },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao responder pergunta sobre a imagem.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="inspector-root">
      <div className="inspector-header">
        <div className="inspector-term-group">
          <div className="inspector-term" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <ImageIcon size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>{image.sourceLabel}</span>
          </div>
          {image.caption && <div className="inspector-small-note">{image.caption}</div>}
        </div>
        <button
          type="button"
          className="btn-icon"
          title="Fechar"
          aria-label="Fechar análise de imagem"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <div className="image-inspector-thumb-wrap">
        <img src={image.dataUrl} alt={image.caption || image.sourceLabel} className="image-inspector-thumb" />
      </div>

      <section className="inspector-section is-translation">
        <div className="inspector-section-head">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={13} /> Análise da Imagem no Contexto
          </span>
          {origin && <span>{origin === 'ai' ? 'IA' : 'Local'}</span>}
        </div>

        {loading ? (
          <div className="inspector-small-note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Loader2 size={14} className="spin" /> Analisando imagem com {getAiProviderLabel(settings.aiConfig)}...
          </div>
        ) : analysis ? (
          <>
            <p className="inspector-body-text">{analysis}</p>
            <div
              className="inspector-link-row"
              style={{ alignItems: 'center', justifyContent: 'space-between' }}
            >
              <span className="inspector-small-note">{providerLabel}</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={loading}
                  onClick={() => void runInitialAnalysis(true)}
                >
                  <RefreshCw size={12} className={loading ? 'spin' : ''} /> Reanalisar
                </button>
                {origin === 'local' && (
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
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void runInitialAnalysis(true)}
          >
            <Sparkles size={14} /> Analisar com IA
          </button>
        )}
      </section>

      {onAskInChat && (
        <button
          type="button"
          className="btn btn-sm"
          style={{ width: '100%' }}
          onClick={() =>
            onAskInChat(
              `Sobre a imagem "${image.caption || image.sourceLabel}" (${analysis ? analysis.slice(0, 220) : image.surroundingText.slice(0, 180)}): como ela se relaciona com o argumento do texto?`,
            )
          }
        >
          <MessageSquarePlus size={14} /> Levar para o Chat da obra
        </button>
      )}

      {/* Focused Q&A on this image */}
      <section className="inspector-section">
        <div className="inspector-section-head">
          <span>Perguntar sobre esta imagem</span>
        </div>

        <div className="inspector-expand-row">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              className="expand-btn"
              disabled={asking}
              onClick={() => void handleAsk(qp)}
            >
              {qp}
            </button>
          ))}
        </div>

        {qaItems.length > 0 && (
          <div className="image-qa-thread">
            {qaItems.map((item, idx) => (
              <div key={idx} className={`chat-bubble is-${item.role}`} style={{ maxWidth: '100%' }}>
                <div className="chat-bubble-text" style={{ fontSize: '0.84rem' }}>
                  {item.content}
                </div>
              </div>
            ))}
          </div>
        )}

        <form
          className="image-qa-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk(question);
          }}
        >
          <input
            type="text"
            className="input"
            placeholder="Ex.: O que significa o eixo Y?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={asking}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={!question.trim() || asking}
            aria-label="Enviar pergunta sobre imagem"
          >
            {asking ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
          </button>
        </form>
      </section>

      {error && (
        <div className="alert-banner alert-error" style={{ padding: '8px 10px', fontSize: '0.8rem' }}>
          {error}
        </div>
      )}
    </div>
  );
}
