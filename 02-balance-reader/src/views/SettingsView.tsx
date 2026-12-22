import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ACCENT_PRESETS,
  INSPECTOR_ITEM_LABELS,
  SEARCH_ENGINES,
  SUPPORTED_LANGUAGES,
} from '../data/languages';
import { testAiConnection } from '../services/aiService';
import type { AiProviderMode, BackupPayload, FontFamily, ReadingTheme } from '../types/models';

const THEME_OPTIONS: Array<{ id: ReadingTheme; label: string; sampleBg: string; sampleFg: string }> = [
  { id: 'system', label: 'Sistema', sampleBg: 'linear-gradient(135deg, #f8f7f4 50%, #0f141b 50%)', sampleFg: '#10b981' },
  { id: 'light', label: 'Claro', sampleBg: '#fcfbf8', sampleFg: '#1a1d21' },
  { id: 'sepia', label: 'Sépia', sampleBg: '#f5ebd8', sampleFg: '#33271a' },
  { id: 'dark', label: 'Escuro', sampleBg: '#121820', sampleFg: '#eef2f6' },
  { id: 'amoled', label: 'AMOLED', sampleBg: '#000000', sampleFg: '#f2f4f7' },
];

export function SettingsView() {
  const { settings, updateSettings, exportBackup, importBackup, resetCache } = useApp();
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const [testingAi, setTestingAi] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [dataStatus, setDataStatus] = useState<string | null>(null);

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
    const defaultModel =
      provider === 'gemini'
        ? 'gemini-2.5-flash'
        : provider === 'groq'
          ? 'llama-3.3-70b-versatile'
          : settings.aiConfig.model;
    void updateSettings((prev) => ({
      ...prev,
      aiConfig: {
        ...prev.aiConfig,
        provider,
        model: defaultModel,
      },
    }));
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
        {/* 1. Idioma Padrão */}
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

        {/* 2. Aparência & Tipografia */}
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

        {/* 3. Menu ao Clicar na Palavra */}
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

        {/* 4. Inteligência Artificial */}
        <section className="settings-card">
          <div className="settings-card-header">
            <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} style={{ color: 'var(--accent)' }} />
              Inteligência Artificial (Opções Gratuitas)
            </h2>
            <p>
              Por padrão o app funciona 100% grátis sem chave. Para explicações contextuais profundas, conecte uma chave gratuita do Gemini ou Groq.
            </p>
          </div>

          <div className="settings-row">
            <div className="field-group">
              <label className="field-label" htmlFor="ai-provider">
                Provedor
              </label>
              <select
                id="ai-provider"
                className="select"
                value={settings.aiConfig.provider}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderMode)}
              >
                <option value="free-smart">Gratuito sem chave (tradução de frase + dicionário)</option>
                <option value="gemini">Google Gemini (Chave gratuita — Recomendado)</option>
                <option value="groq">Groq / Llama 3.3 (Chave gratuita e rápida)</option>
                <option value="chrome-ai">Chrome AI Local (Gemini Nano no navegador)</option>
                <option value="openai-compatible">Endpoint customizado (Proxy / Ollama)</option>
              </select>
            </div>

            {(settings.aiConfig.provider === 'gemini' ||
              settings.aiConfig.provider === 'groq' ||
              settings.aiConfig.provider === 'openai-compatible') && (
              <div className="field-group">
                <label className="field-label" htmlFor="ai-model">
                  Modelo
                </label>
                <input
                  id="ai-model"
                  type="text"
                  className="input"
                  value={settings.aiConfig.model}
                  onChange={(e) =>
                    void updateSettings((prev) => ({
                      ...prev,
                      aiConfig: { ...prev.aiConfig, model: e.target.value },
                    }))
                  }
                />
              </div>
            )}
          </div>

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

          {(settings.aiConfig.provider === 'gemini' ||
            settings.aiConfig.provider === 'groq' ||
            settings.aiConfig.provider === 'openai-compatible') && (
            <div className="field-group">
              <label className="field-label" htmlFor="ai-key">
                Chave de API (salva apenas neste aparelho)
              </label>
              <input
                id="ai-key"
                type="password"
                className="input"
                placeholder="Cole sua chave aqui..."
                value={settings.aiConfig.apiKey}
                onChange={(e) =>
                  void updateSettings((prev) => ({
                    ...prev,
                    aiConfig: { ...prev.aiConfig, apiKey: e.target.value },
                  }))
                }
              />
              {settings.aiConfig.provider === 'gemini' && (
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="field-hint"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  Gerar chave gratuita no Google AI Studio <ExternalLink size={12} />
                </a>
              )}
              {settings.aiConfig.provider === 'groq' && (
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="field-hint"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  Gerar chave gratuita no Console Groq <ExternalLink size={12} />
                </a>
              )}
            </div>
          )}

          <label className="toggle-line" style={{ cursor: 'pointer' }}>
            <div>
              <div className="field-label">Carregar explicação por contexto automaticamente</div>
              <div className="field-hint">
                Quando desativado, carrega instantâneo sob demanda ao clicar em "Explicar no contexto" (economiza cota).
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
            <button
              type="button"
              className="btn"
              onClick={() => backupInputRef.current?.click()}
            >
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

          {dataStatus && (
            <div className="alert-banner alert-success">{dataStatus}</div>
          )}
        </section>
      </div>
    </div>
  );
}
