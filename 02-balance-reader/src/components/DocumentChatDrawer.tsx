import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { askDocumentChat, getAiProviderLabel, hasUsableCloudAi } from '../services/aiService';
import { clearDocumentChat, getDocumentChat, saveDocumentChat } from '../storage/db';
import type { ChatMessage, ReaderDocument } from '../types/models';

interface DocumentChatDrawerProps {
  doc: ReaderDocument;
  isOpen: boolean;
  variant?: 'overlay' | 'embedded';
  currentParagraphIndex: number;
  initialPrompt?: string | null;
  onConsumeInitialPrompt: () => void;
  onJumpToParagraph: (paragraphIndex: number) => void;
  onClose: () => void;
}

const SUGGESTIONS = [
  'Resuma o que li até aqui sem dar spoilers.',
  'Quem são os personagens ou conceitos principais deste texto?',
  'Explique o trecho atual em palavras mais simples.',
];

export function DocumentChatDrawer({
  doc,
  isOpen,
  variant = 'overlay',
  currentParagraphIndex,
  initialPrompt,
  onConsumeInitialPrompt,
  onJumpToParagraph,
  onClose,
}: DocumentChatDrawerProps) {
  const { settings, setActiveTab } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const cloudReady = hasUsableCloudAi(settings.aiConfig);

  useEffect(() => {
    let mounted = true;
    getDocumentChat(doc.id).then((saved) => {
      if (!mounted) return;
      setMessages(saved?.messages ?? []);
    });
    return () => {
      mounted = false;
    };
  }, [doc.id]);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    setError(null);
    setInput('');
    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      content: question,
      createdAt: Date.now(),
    };

    const nextWithUser = [...messages, userMsg];
    setMessages(nextWithUser);
    setSending(true);

    try {
      const response = await askDocumentChat({
        doc,
        question,
        history: nextWithUser,
        currentParagraphIndex,
        settings,
      });

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now()}`,
        role: 'assistant',
        content: response.answer,
        citations: response.citations,
        createdAt: Date.now(),
      };

      const finalMessages = [...nextWithUser, assistantMsg];
      setMessages(finalMessages);
      await saveDocumentChat({
        documentId: doc.id,
        messages: finalMessages,
        updatedAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar a IA.');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (isOpen && initialPrompt && initialPrompt.trim()) {
      const prompt = initialPrompt;
      onConsumeInitialPrompt();
      void sendQuestion(prompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPrompt]);

  const handleClear = async () => {
    setMessages([]);
    await clearDocumentChat(doc.id);
  };

  if (!isOpen) return null;

  const isEmbedded = variant === 'embedded';

  const chatBody = (
    <div
      className={isEmbedded ? 'chat-embedded' : 'chat-drawer'}
      role={isEmbedded ? 'region' : 'dialog'}
      aria-modal={isEmbedded ? undefined : true}
      aria-label="Chat com IA sobre este documento"
    >
      <div className="chat-drawer-header">
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={16} style={{ color: 'var(--accent)' }} />
            Chat sobre a obra
          </h2>
          <div
            className="field-hint"
            style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
          >
            {getAiProviderLabel(settings.aiConfig)}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {messages.length > 0 && (
            <button
              type="button"
              className="btn-icon"
              title="Limpar conversa"
              aria-label="Limpar conversa"
              onClick={() => void handleClear()}
            >
              <Trash2 size={16} />
            </button>
          )}
          {!isEmbedded && (
            <button type="button" className="btn-icon" aria-label="Fechar chat" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      {!cloudReady && (
        <div className="chat-notice">
          <span>
            Sem token de IA: você ainda pode buscar trechos do livro aqui. Para respostas completas e conversacionais, conecte um token grátis.
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setActiveTab('settings')}>
            Configurar token
          </button>
        </div>
      )}

      <div className="chat-messages">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              Tire dúvidas sobre personagens, capítulos, termos técnicos ou ideias deste arquivo sem sair da leitura.
            </p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="chat-suggestion-chip"
                  onClick={() => void sendQuestion(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`chat-bubble is-${msg.role}`}>
              <div className="chat-bubble-text">{msg.content}</div>
              {msg.citations && msg.citations.length > 0 && (
                <div className="chat-citations">
                  <span className="field-hint">Trechos citados:</span>
                  {msg.citations.map((cit, idx) => (
                    <button
                      key={`${cit.paragraphIndex}-${idx}`}
                      type="button"
                      className="citation-chip"
                      onClick={() => {
                        onJumpToParagraph(cit.paragraphIndex);
                        if (!isEmbedded) onClose();
                      }}
                    >
                      <strong>§{cit.paragraphIndex + 1}</strong> {cit.excerpt.slice(0, 82)}
                      {cit.excerpt.length > 82 ? '…' : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className="chat-bubble is-assistant">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
              <Loader2 size={14} className="spin" /> Lendo o contexto do livro...
            </span>
          </div>
        )}

        {error && <div className="alert-banner alert-error">{error}</div>}
        <div ref={scrollEndRef} />
      </div>

      <form
        className="chat-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
      >
        <input
          type="text"
          className="input"
          placeholder="Pergunte algo sobre o texto..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!input.trim() || sending}
          aria-label="Enviar pergunta"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );

  if (isEmbedded) {
    return chatBody;
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      {chatBody}
    </>
  );
}
