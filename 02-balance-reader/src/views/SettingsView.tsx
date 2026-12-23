import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  getDefaultModelForProvider,
  PROVIDER_MODELS,
  resolveEffectiveModel,
  type AiModelPreset,
} from '../data/aiModels';
import {
  ACCENT_PRESETS,
  INSPECTOR_ITEM_LABELS,
  SEARCH_ENGINES,
  SUPPORTED_LANGUAGES,
} from '../data/languages';
import { fetchAvailableModels, testAiConnection } from '../services/aiService';
import { clearTokenUsage, getAllTokenUsage } from '../storage/db';
import type {
  AiProviderMode,
  BackupPayload,
  FontFamily,
  ModelTokenStats,
  ReadingTheme,
} from '../types/models';

const THEME_OPTIONS: Array<{ id: ReadingTheme; label: string; sampleBg: string }> = [
  { id: 'system', label: 'Sistema', sampleBg: 'linear-gradient(135deg, #f8f7f4 50%, #0f141b 50%)' },
  { id: 'light', label: 'Claro', sampleBg: '#fcfbf8' },
  { id: 'sepia', label: 'Sépia', sampleBg: '#f5ebd8' },
  { id: 'dark', label: 'Escuro', sampleBg: '#121820' },
  { id: 'amoled', label: 'AMOLED', sampleBg: '#000000' },
];

const AI_PROVIDER_CARDS: Array<{
  id: AiProviderMode;
  title: string;
  badge: string;
  desc: string;
  tokenUrl?: string;
  tokenCta?: string;
  steps?: string[];
  defaultModel?: string;
}> = [
  {
    id: 'free-smart',
    title: 'Gratuito sem token',
    badge: 'Padrão',
    desc: 'Funciona na hora com tradução da frase, dicionário, busca no texto e menções anteriores.',
  },
  {
    id: 'gemini',
    title: 'Google Gemini',
    badge: 'Recomendado · Grátis',
    desc: 'Melhor entendimento de livros, personagens, poesia e jargões técnicos em português.',
    tokenUrl: 'https://aistudio.google.com/apikey',
    tokenCta: 'Pegar token grátis no Google AI Studio',
    steps: [
      'Clique no botão abaixo e entre com sua conta Google.',
      'Toque em "Create API key" (Criar chave de API).',
      'Copie o código gerado e cole no campo abaixo.',
    ],
    defaultModel: 'gemini-2.5-flash',
  },
  {
    id: 'groq',
    title: 'Groq (Llama 3.3)',
    badge: 'Ultrarrápido · Grátis',
    desc: 'Ótima opção gratuita e muito rápida para consultas rápidas durante a leitura.',
    tokenUrl: 'https://console.groq.com/keys',
    tokenCta: 'Pegar token grátis na Groq',
    steps: [
      'Clique no botão abaixo e faça login (Google ou GitHub).',
      'Clique em "Create API Key" e dê um nome (ex.: BalanceReader).',
      'Copie a chave e cole no campo abaixo.',
    ],
    defaultModel: 'llama-3.3-70b-versatile',
  },
  {
    id: 'openrouter',
    title: 'OpenRouter',
    badge: 'Modelos grátis',
    desc: 'Permite usar vários modelos gratuitos diferentes com uma única conta.',
    tokenUrl: 'https://openrouter.ai/keys',
    tokenCta: 'Pegar token grátis no OpenRouter',
    steps: [
      'Abra o link abaixo e crie sua conta gratuita.',
      'Gere uma chave em "Create Key".',
      'Cole o código gerado abaixo.',
    ],
    defaultModel: 'openrouter/free',
  },
  {
    id: 'chrome-ai',
    title: 'Chrome AI Local',
    badge: 'No aparelho',
    desc: 'Usa o modelo Gemini Nano embutido no navegador Chrome quando disponível.',
  },
  {
    id: 'openai-compatible',
    title: 'Endpoint Customizado',
    badge: 'Avançado',
    desc: 'Para conectar Ollama local ou seu próprio proxy Cloudflare/Vercel.',
  },
];

export function SettingsView() {
  const { settings, updateSettings, exportBackup, importBackup, resetCache } = useApp();
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const [testingAi, setTestingAi] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [dataStatus, setDataStatus] = useState<string | null>(null);
  const [showTokenHelp, setShowTokenHelp] = useState(false);
  const [showTokenValue, setShowTokenValue] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<Partial<Record<AiProviderMode, AiModelPreset[]>>>({});
  const [loadingModels, setLoadingModels] = useState(false);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [tokenUsage, setTokenUsage] = useState<ModelTokenStats[]>([]);

  const refreshTokenUsage = useCallback(async () => {
    try {
      const list = await getAllTokenUsage();
      setTokenUsage(list);
    } catch {
      // Ignore read failure
    }
  }, []);

  useEffect(() => {
    void refreshTokenUsage();
    const handler = () => {
      void refreshTokenUsage();
    };
    window.addEventListener('br-token-usage-updated', handler);
    return () => window.removeEventListener('br-token-usage-updated', handler);
  }, [refreshTokenUsage]);

  const moveInspectorItem = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= settings.inspectorSections.length) return;
    void updateSettings((prev) => {
      const next = [...prev.inspectorSections];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, inspectorSections: next };
    });
  };

  const toggleInspectorItem = (index: number) => {
    void updateSettings((prev) => {
      const next = prev.inspectorSections.map((item, idx) =>
        idx === index ? { ...item, enabled: !item.enabled } : item,
      );
      return { ...prev, inspectorSections: next };
    });
  };

  const handleProviderChange = (provider: AiProviderMode) => {
    const nextDefault = getDefaultModelForProvider(provider);
    void updateSettings((prev) => ({
      ...prev,
      aiConfig: {
        ...prev.aiConfig,
        provider,
        model: nextDefault,
      },
    }));
    setCustomModelMode(false);
    setAiStatus(null);
  };

  const handleRefreshModels = async () => {
    setLoadingModels(true);
    setAiStatus(null);
    try {
      const list = await fetchAvailableModels(settings.aiConfig);
      setFetchedModels((prev) => ({ ...prev, [settings.aiConfig.provider]: list }));
      setAiStatus({
        kind: 'ok',
        text: `${list.length} modelo(s) carregado(s) diretamente da sua conta.`,
      });
    } catch (err) {
      setAiStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível buscar modelos.',
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handlePasteToken = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        void updateSettings((prev) => ({
          ...prev,
          aiConfig: { ...prev.aiConfig, apiKey: text.trim() },
        }));
      }
    } catch {
      setAiStatus({
        kind: 'err',
        text: 'Não foi possível ler a área de transferência automaticamente — cole manualmente no campo.',
      });
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiStatus(null);
    try {
      const msg = await testAiConnection(settings);
      setAiStatus({ kind: 'ok', text: msg });
    } catch (err) {
      setAiStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao testar conexão de IA.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleExportBackup = async () => {
    const payload = await exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `balancereader-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDataStatus('Backup exportado com sucesso.');
  };

  const handleImportBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text) as BackupPayload;
      await importBackup(payload);
      setDataStatus('Backup restaurado com sucesso.');
    } catch (err) {
      setDataStatus(err instanceof Error ? err.message : 'Arquivo de backup inválido.');
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  const selectedProviderCard = AI_PROVIDER_CARDS.find((c) => c.id === settings.aiConfig.provider);
  const needsToken =
    settings.aiConfig.provider === 'gemini' ||
    settings.aiConfig.provider === 'groq' ||
    settings.aiConfig.provider === 'openrouter' ||
    settings.aiConfig.provider === 'openai-compatible';

  const fontPreviewClass =
    settings.fontFamily === 'sans'
      ? 'reader-font-sans'
      : settings.fontFamily === 'mono'
        ? 'reader-font-mono'
        : settings.fontFamily === 'dyslexic'
          ? 'reader-font-dyslexic'
          : 'reader-font-serif';

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>Configurações</h1>
          <p className="page-subtitle">
            Personalize aparência, menu ao clicar nas palavras, motor de busca e IA gratuita.
          </p>
        </div>
      </div>

      <div className="settings-grid">
        {/* 1. Inteligência Artificial (Onboarding amigável para leigos) */}
        <section className="settings-card">
          <div className="settings-card-header">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={18} style={{ color: 'var(--accent)' }} />
                Inteligência Artificial (Opções Gratuitas)
              </h2>
              <button
                type="button"
                className={`info-help-btn ${showTokenHelp ? 'is-active' : ''}`}
                aria-expanded={showTokenHelp}
                onClick={() => setShowTokenHelp((prev) => !prev)}
                title="O que é um token de IA?"
              >
                <HelpCircle size={16} /> O que é token?
              </button>
            </div>
            <p>
              Com um token gratuito conectado, o app lê o arquivo assim que você sobe, lembra de personagens e responde no Chat sobre o livro.
            </p>
          </div>

          {showTokenHelp && (
            <div className="token-help-box">
              <h3>O que é um Token (Chave de API) e para que serve?</h3>
              <p>
                Pense no <strong>token</strong> como um “crachá pessoal” gratuito que permite ao BalanceReader conversar diretamente com a IA do Google (Gemini), Groq ou OpenRouter sem você pagar nada e sem depender de servidor nosso.
              </p>
              <ul>
                <li><strong>É gratuito?</strong> Sim! Os três provedores recomendados oferecem cota gratuita diária mais que suficiente para leitura pessoal.</li>
                <li><strong>É seguro?</strong> Seu token fica salvo <em>apenas</em> na memória do seu próprio celular/navegador e não é compartilhado com ninguém.</li>
                <li><strong>Posso trocar ou remover quando quiser?</strong> Sim, a qualquer momento aqui nesta tela.</li>
              </ul>
            </div>
          )}

          <div className="provider-cards-grid">
            {AI_PROVIDER_CARDS.map((card) => {
              const active = settings.aiConfig.provider === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`provider-card ${active ? 'is-active' : ''}`}
                  onClick={() => handleProviderChange(card.id)}
                >
                  <div className="provider-card-top">
                    <strong>{card.title}</strong>
                    <span className="provider-badge">{card.badge}</span>
                  </div>
                  <p>{card.desc}</p>
                </button>
              );
            })}
          </div>

          {selectedProviderCard?.tokenUrl && (
            <div className="token-guide-card">
              <div className="token-guide-steps">
                <strong>Como pegar seu token grátis em 30 segundos:</strong>
                <ol>
                  {(selectedProviderCard.steps ?? []).map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
              <a
                href={selectedProviderCard.tokenUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                {selectedProviderCard.tokenCta} <ExternalLink size={15} />
              </a>
            </div>
          )}

          {settings.aiConfig.provider === 'openai-compatible' && (
            <div className="field-group">
              <label className="field-label" htmlFor="ai-endpoint">
                URL base compatível com OpenAI
              </label>
              <input
                id="ai-endpoint"
                type="url"
                className="input"
                placeholder="https://seu-worker.workers.dev/v1 ou http://localhost:11434/v1"
                value={settings.aiConfig.customEndpoint}
                onChange={(e) =>
                  void updateSettings((prev) => ({
                    ...prev,
                    aiConfig: { ...prev.aiConfig, customEndpoint: e.target.value },
                  }))
                }
              />
            </div>
          )}

          {needsToken && (
            <div className="settings-row">
              <div className="field-group">
                <label className="field-label" htmlFor="ai-key">
                  Seu Token / Chave de API (salvo só neste aparelho)
                </label>
                <div className="token-input-row">
                  <input
                    id="ai-key"
                    type={showTokenValue ? 'text' : 'password'}
                    className="input"
                    placeholder="Cole seu token aqui..."
                    value={settings.aiConfig.apiKey}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        aiConfig: { ...prev.aiConfig, apiKey: e.target.value },
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Colar da área de transferência"
                    onClick={() => void handlePasteToken()}
                  >
                    <ClipboardPaste size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title={showTokenValue ? 'Ocultar token' : 'Mostrar token'}
                    onClick={() => setShowTokenValue((v) => !v)}
                  >
                    {showTokenValue ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="ai-model-select">
                  Modelo de IA
                </label>
                {(() => {
                  const providerModels =
                    fetchedModels[settings.aiConfig.provider] ??
                    PROVIDER_MODELS[settings.aiConfig.provider] ??
                    [];
                  const effectiveModel = resolveEffectiveModel(
                    settings.aiConfig.provider,
                    settings.aiConfig.model,
                  );
                  const knownMatch = providerModels.find((m) => m.id === effectiveModel);
                  const showCustomInput = customModelMode || !knownMatch;

                  return (
                    <>
                      <div className="model-select-row">
                        <select
                          id="ai-model-select"
                          className="select"
                          value={showCustomInput ? '__custom__' : effectiveModel}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setCustomModelMode(true);
                            } else {
                              setCustomModelMode(false);
                              void updateSettings((prev) => ({
                                ...prev,
                                aiConfig: { ...prev.aiConfig, model: e.target.value },
                              }));
                            }
                          }}
                        >
                          {providerModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                              {m.badge ? ` — ${m.badge}` : ''}
                            </option>
                          ))}
                          <option value="__custom__">Outro modelo (digitar manualmente)...</option>
                        </select>

                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={loadingModels}
                          title="Buscar modelos liberados na sua conta"
                          onClick={() => void handleRefreshModels()}
                        >
                          <RefreshCw size={14} className={loadingModels ? 'spin' : ''} />
                          <span>Atualizar</span>
                        </button>
                      </div>

                      {knownMatch && !showCustomInput && (
                        <span className="model-desc-hint">{knownMatch.description}</span>
                      )}

                      {showCustomInput && (
                        <input
                          id="ai-model"
                          type="text"
                          className="input"
                          placeholder="Ex.: gemini-2.5-flash"
                          value={settings.aiConfig.model}
                          onChange={(e) =>
                            void updateSettings((prev) => ({
                              ...prev,
                              aiConfig: { ...prev.aiConfig, model: e.target.value },
                            }))
                          }
                        />
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Token Usage History Panel */}
          {(() => {
            const d = new Date();
            const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const currentModelId = resolveEffectiveModel(
              settings.aiConfig.provider,
              settings.aiConfig.model,
            );
            const currentKey = `${settings.aiConfig.provider}::${currentModelId}`;

            const totalTokensAll = tokenUsage.reduce((acc, s) => acc + s.totalTokens, 0);
            const totalReqAll = tokenUsage.reduce((acc, s) => acc + s.requests, 0);
            const todayTokensAll = tokenUsage.reduce(
              (acc, s) => acc + (s.todayDate === todayKey ? s.todayTokens : 0),
              0,
            );
            const todayReqAll = tokenUsage.reduce(
              (acc, s) => acc + (s.todayDate === todayKey ? s.todayRequests : 0),
              0,
            );
            const currentModelStats = tokenUsage.find((s) => s.key === currentKey);

            return (
              <div className="token-usage-panel">
                <div className="token-usage-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.84rem' }}>
                    <Activity size={14} style={{ color: 'var(--accent)' }} />
                    Histórico de Consumo de Tokens
                  </span>
                  {tokenUsage.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={async () => {
                        if (window.confirm('Zerar todo o histórico local de tokens consumidos?')) {
                          await clearTokenUsage();
                        }
                      }}
                    >
                      Zerar contador
                    </button>
                  )}
                </div>

                <div className="token-summary-grid">
                  <div className="token-stat-pill">
                    <span className="token-stat-label">Hoje</span>
                    <strong className="token-stat-value">
                      {todayTokensAll.toLocaleString('pt-BR')} tokens
                    </strong>
                    <span className="field-hint">{todayReqAll} chamada(s)</span>
                  </div>
                  <div className="token-stat-pill">
                    <span className="token-stat-label">Total acumulado</span>
                    <strong className="token-stat-value">
                      {totalTokensAll.toLocaleString('pt-BR')} tokens
                    </strong>
                    <span className="field-hint">{totalReqAll} chamada(s)</span>
                  </div>
                  <div className="token-stat-pill">
                    <span className="token-stat-label">Modelo selecionado</span>
                    <strong className="token-stat-value">
                      {(currentModelStats?.totalTokens ?? 0).toLocaleString('pt-BR')} tokens
                    </strong>
                    <span className="field-hint">
                      {currentModelId || 'Sem token'}
                    </span>
                  </div>
                </div>

                {tokenUsage.length === 0 ? (
                  <span className="field-hint">
                    Nenhum token registrado ainda neste aparelho. Assim que você usar a IA, o consumo por modelo aparecerá aqui.
                  </span>
                ) : (
                  <div className="token-model-list">
                    {tokenUsage.map((stat) => {
                      const isSelected = stat.key === currentKey;
                      const todayTok = stat.todayDate === todayKey ? stat.todayTokens : 0;
                      const todayReq = stat.todayDate === todayKey ? stat.todayRequests : 0;
                      return (
                        <div
                          key={stat.key}
                          className={`token-model-row ${isSelected ? 'is-selected' : ''}`}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="token-model-name">
                              <span>{stat.model}</span>
                              <span className="format-badge" style={{ fontSize: '0.64rem' }}>
                                {stat.provider}
                              </span>
                              {isSelected && (
                                <span className="provider-badge">Atual</span>
                              )}
                            </div>
                            <div className="field-hint" style={{ fontSize: '0.73rem' }}>
                              Entrada: {stat.inputTokens.toLocaleString('pt-BR')} · Saída:{' '}
                              {stat.outputTokens.toLocaleString('pt-BR')}
                              {stat.thinkingTokens > 0
                                ? ` · Raciocínio: ${stat.thinkingTokens.toLocaleString('pt-BR')}`
                                : ''}
                            </div>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {stat.totalTokens.toLocaleString('pt-BR')}
                            </strong>
                            <div className="field-hint" style={{ fontSize: '0.72rem' }}>
                              hoje: {todayTok.toLocaleString('pt-BR')} ({todayReq})
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          <label className="toggle-line" style={{ cursor: 'pointer' }}>
            <div>
              <div className="field-label">Modo econômico (recomendado)</div>
              <div className="field-hint">
                Em idiomas estrangeiros, mostra primeiro a tradução gratuita e só gasta tokens de IA quando você clicar em “Explicar no contexto”. Em textos técnicos no mesmo idioma, explica automaticamente.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.economyMode}
              onChange={(e) => void updateSettings({ economyMode: e.target.checked })}
            />
          </label>

          <label className="toggle-line" style={{ cursor: 'pointer' }}>
            <div>
              <div className="field-label">Ler e mapear arquivo automaticamente ao enviar</div>
              <div className="field-hint">
                Desative para economizar cota ao subir muitos livros e analisar com IA apenas quando abrir “Contexto”.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoIndexOnUpload}
              onChange={(e) => void updateSettings({ autoIndexOnUpload: e.target.checked })}
            />
          </label>

          <label className="toggle-line" style={{ cursor: 'pointer' }}>
            <div>
              <div className="field-label">Explicar automaticamente ao clicar na palavra</div>
              <div className="field-hint">
                Recomendado para ler textos técnicos, poesia e livros com muitos personagens.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoLoadContextAi}
              onChange={(e) => void updateSettings({ autoLoadContextAi: e.target.checked })}
            />
          </label>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <button
              type="button"
              className="btn"
              disabled={testingAi}
              onClick={() => void handleTestAi()}
            >
              {testingAi ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
              Testar conexão de IA
            </button>
            {aiStatus && (
              <span
                className="field-hint"
                style={{ color: aiStatus.kind === 'ok' ? 'var(--accent)' : 'var(--danger)' }}
              >
                {aiStatus.text}
              </span>
            )}
          </div>
        </section>

        {/* 2. Idioma Padrão */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2>Idioma Materno Padrão</h2>
            <p>Usado em todos os arquivos que não tenham um idioma específico definido.</p>
          </div>

          <div className="field-group" style={{ maxWidth: 340 }}>
            <label className="field-label" htmlFor="default-target-lang">
              Traduzir por padrão para:
            </label>
            <select
              id="default-target-lang"
              className="select"
              value={settings.defaultTargetLanguage}
              onChange={(e) => void updateSettings({ defaultTargetLanguage: e.target.value })}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* 3. Aparência & Tipografia */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2>Aparência e Leitura</h2>
            <p>Ajuste tema, cor de destaque, fonte, tamanho e espaçamento.</p>
          </div>

          <div className="field-group">
            <span className="field-label">Tema</span>
            <div className="theme-options-grid">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`theme-chip ${settings.theme === opt.id ? 'is-active' : ''}`}
                  onClick={() => void updateSettings({ theme: opt.id })}
                >
                  <span
                    style={{
                      width: 34,
                      height: 22,
                      borderRadius: 6,
                      background: opt.sampleBg,
                      border: '1px solid var(--border-strong)',
                    }}
                    aria-hidden="true"
                  />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Cor de destaque</span>
            <div className="accent-swatches">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`accent-swatch ${settings.accentColor === preset.value ? 'is-active' : ''}`}
                  style={{ background: preset.value }}
                  title={preset.name}
                  aria-label={`Cor ${preset.name}`}
                  onClick={() => void updateSettings({ accentColor: preset.value })}
                />
              ))}
            </div>
          </div>

          <div className="settings-row">
            <div className="field-group">
              <label className="field-label" htmlFor="font-family">
                Família da fonte
              </label>
              <select
                id="font-family"
                className="select"
                value={settings.fontFamily}
                onChange={(e) => void updateSettings({ fontFamily: e.target.value as FontFamily })}
              >
                <option value="serif">Serifada (Editorial / Livros)</option>
                <option value="sans">Sans-serif (Moderna e limpa)</option>
                <option value="mono">Monoespaçada (Técnica)</option>
                <option value="dyslexic">Alta legibilidade (Espaçada)</option>
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="font-size">
                Tamanho da fonte: {settings.fontSize}px
              </label>
              <input
                id="font-size"
                type="range"
                min={14}
                max={30}
                value={settings.fontSize}
                onChange={(e) => void updateSettings({ fontSize: Number(e.target.value) })}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="line-height">
                Espaçamento entre linhas: {settings.lineHeight.toFixed(2)}
              </label>
              <input
                id="line-height"
                type="range"
                min={1.3}
                max={2.3}
                step={0.05}
                value={settings.lineHeight}
                onChange={(e) => void updateSettings({ lineHeight: Number(e.target.value) })}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="reading-width">
                Largura da coluna: {settings.maxReadingWidth}px
              </label>
              <input
                id="reading-width"
                type="range"
                min={520}
                max={1020}
                step={20}
                value={settings.maxReadingWidth}
                onChange={(e) => void updateSettings({ maxReadingWidth: Number(e.target.value) })}
              />
            </div>
          </div>

          <div
            className={`preview-box ${fontPreviewClass}`}
            style={{
              fontSize: `${settings.fontSize}px`,
              lineHeight: settings.lineHeight,
            }}
          >
            Prévia de leitura: o contexto transforma uma simples palavra em compreensão real.
          </div>
        </section>

        {/* 4. Menu ao Clicar na Palavra */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2>Menu ao Clicar na Palavra</h2>
            <p>Escolha o formato da janela, o motor de busca e a ordem exata das opções.</p>
          </div>

          <div className="settings-row">
            <div className="field-group">
              <span className="field-label">Formato no computador / tablet</span>
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${settings.desktopInspectorMode === 'floating' ? 'is-active' : ''}`}
                  onClick={() => void updateSettings({ desktopInspectorMode: 'floating' })}
                >
                  Janela flutuante
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${settings.desktopInspectorMode === 'split' ? 'is-active' : ''}`}
                  onClick={() => void updateSettings({ desktopInspectorMode: 'split' })}
                >
                  Tela dividida
                </button>
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">Formato no celular</span>
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${settings.mobileInspectorMode === 'bottom-sheet' ? 'is-active' : ''}`}
                  onClick={() => void updateSettings({ mobileInspectorMode: 'bottom-sheet' })}
                >
                  Gaveta inferior
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${settings.mobileInspectorMode === 'floating' ? 'is-active' : ''}`}
                  onClick={() => void updateSettings({ mobileInspectorMode: 'floating' })}
                >
                  Flutuante
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="search-engine">
                Motor de busca padrão
              </label>
              <select
                id="search-engine"
                className="select"
                value={settings.searchEngine}
                onChange={(e) =>
                  void updateSettings({
                    searchEngine: e.target.value as typeof settings.searchEngine,
                  })
                }
              >
                {SEARCH_ENGINES.map((engine) => (
                  <option key={engine.id} value={engine.id}>
                    {engine.name} — {engine.description}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Opções visíveis e ordem</span>
            <div className="inspector-order-list">
              {settings.inspectorSections.map((section, idx) => {
                const info = INSPECTOR_ITEM_LABELS[section.key];
                return (
                  <div key={section.key} className="inspector-order-item">
                    <label className="inspector-order-left" style={{ cursor: 'pointer', flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={section.enabled}
                        onChange={() => toggleInspectorItem(idx)}
                      />
                      <div>
                        <div className="order-title">{info.label}</div>
                        <div className="order-desc">{info.description}</div>
                      </div>
                    </label>
                    <div style={{ display: 'flex', gap: 2 }}>
                      <button
                        type="button"
                        className="btn-icon"
                        disabled={idx === 0}
                        aria-label={`Mover ${info.label} para cima`}
                        onClick={() => moveInspectorItem(idx, -1)}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        disabled={idx === settings.inspectorSections.length - 1}
                        aria-label={`Mover ${info.label} para baixo`}
                        onClick={() => moveInspectorItem(idx, 1)}
                      >
                        <ArrowDown size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 5. Backup & Dados */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2>Backup e Dados Locais</h2>
            <p>Exporte sua biblioteca, vocabulário e preferências para levar para outro dispositivo.</p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" className="btn" onClick={() => void handleExportBackup()}>
              <Download size={16} /> Exportar backup JSON
            </button>

            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => void handleImportBackup(e.target.files?.[0])}
            />
            <button type="button" className="btn" onClick={() => backupInputRef.current?.click()}>
              <Upload size={16} /> Importar backup JSON
            </button>

            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                await resetCache();
                setDataStatus('Cache de traduções e definições limpo.');
              }}
            >
              <Trash2 size={16} /> Limpar cache
            </button>
          </div>

          {dataStatus && <div className="alert-banner alert-success">{dataStatus}</div>}
        </section>
      </div>
    </div>
  );
}
