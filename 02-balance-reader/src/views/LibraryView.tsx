import { useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  ClipboardPaste,
  FileUp,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getLanguageByCode, SUPPORTED_LANGUAGES } from '../data/languages';

export function LibraryView() {
  const {
    documents,
    settings,
    indexingDocIds,
    openDocument,
    importFile,
    createPastedDocument,
    deleteDocument,
    updateDocumentTargetLanguage,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pasteSourceLang, setPasteSourceLang] = useState('');
  const [pasteTargetLang, setPasteTargetLang] = useState('');

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (doc) =>
        doc.title.toLowerCase().includes(q) ||
        (doc.author?.toLowerCase().includes(q) ?? false) ||
        doc.format.toLowerCase().includes(q),
    );
  }, [documents, searchQuery]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setIsImporting(true);
    try {
      let lastImportedId: string | null = null;
      for (const file of Array.from(fileList)) {
        const created = await importFile(file);
        lastImportedId = created.id;
      }
      if (fileList.length === 1 && lastImportedId) {
        openDocument(lastImportedId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar o arquivo.');
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void handleFiles(event.dataTransfer.files);
  };

  const handlePasteSubmit = async () => {
    setError(null);
    try {
      const created = await createPastedDocument({
        title: pasteTitle,
        text: pasteText,
        sourceLanguage: pasteSourceLang || undefined,
        targetLanguageOverride: pasteTargetLang || null,
      });
      setShowPasteModal(false);
      setPasteTitle('');
      setPasteText('');
      setPasteSourceLang('');
      setPasteTargetLang('');
      openDocument(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o texto colado.');
    }
  };

  const defaultLangName = getLanguageByCode(settings.defaultTargetLanguage).name;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>Sua Biblioteca</h1>
          <p className="page-subtitle">
            Arquivos salvos localmente no seu aparelho — custo zero e leitura offline.
          </p>
        </div>
      </div>

      <div
        className={`upload-zone ${isDragging ? 'is-dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <div className="upload-zone-info">
          <div className="upload-icon-box" aria-hidden="true">
            {isImporting ? <Loader2 size={24} className="spin" /> : <FileUp size={24} />}
          </div>
          <div>
            <h2>{isImporting ? 'Processando arquivo...' : 'Importar novo texto'}</h2>
            <p>Arraste e solte arquivos PDF, EPUB, TXT ou Markdown — ou cole qualquer trecho.</p>
          </div>
        </div>

        <div className="upload-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.epub,.txt,.md,.markdown,text/plain,text/markdown,application/pdf,application/epub+zip"
            multiple
            hidden
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
          >
            <FileUp size={16} /> Escolher arquivo
          </button>
          <button
            type="button"
            className="btn"
            disabled={isImporting}
            onClick={() => setShowPasteModal(true)}
          >
            <ClipboardPaste size={16} /> Colar texto
          </button>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="search-row">
        <div className="search-input-wrap">
          <Search size={16} />
          <input
            type="search"
            className="input"
            placeholder="Buscar título, autor ou formato..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {filteredDocs.length === 0 ? (
        <div className="empty-state">
          <BookOpen size={32} />
          <h3>Nenhum documento encontrado</h3>
          <p style={{ margin: 0 }}>
            Envie um PDF, EPUB, TXT/MD ou cole um texto para começar a ler com auxílio da IA.
          </p>
        </div>
      ) : (
        <div className="docs-grid">
          {filteredDocs.map((doc) => {
            const sourceMeta = getLanguageByCode(doc.sourceLanguage);
            return (
              <article key={doc.id} className="doc-card">
                <div className="doc-card-top">
                  <span className="format-badge">{doc.format}</span>
                  <span className="ai-badge">
                    {indexingDocIds.includes(doc.id) ? (
                      <>
                        <Loader2 size={11} className="spin" /> IA lendo...
                      </>
                    ) : (
                      <>
                        <Sparkles size={11} />
                        {doc.contextProfile?.generatedBy === 'ai' ? 'Contexto IA' : 'Perfil local'}
                      </>
                    )}
                  </span>
                </div>

                <div>
                  <h2 className="doc-card-title" onClick={() => openDocument(doc.id)}>
                    {doc.title}
                  </h2>
                  <div className="doc-card-meta" style={{ marginTop: 6 }}>
                    {doc.author && <span>{doc.author}</span>}
                    <span>{doc.wordCount.toLocaleString('pt-BR')} palavras</span>
                    <span>Origem: {sourceMeta.name}</span>
                  </div>
                </div>

                <div className="doc-lang-row">
                  <label htmlFor={`lang-${doc.id}`}>Traduzir este arquivo para:</label>
                  <select
                    id={`lang-${doc.id}`}
                    className="select"
                    value={doc.targetLanguageOverride ?? ''}
                    onChange={(e) =>
                      void updateDocumentTargetLanguage(doc.id, e.target.value || null)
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

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.76rem',
                      color: 'var(--text-muted)',
                      marginBottom: 4,
                    }}
                  >
                    <span>Progresso</span>
                    <span>{doc.progressPercent}%</span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${doc.progressPercent}%` }} />
                  </div>
                </div>

                <div className="doc-card-footer">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openDocument(doc.id)}
                  >
                    <BookOpen size={14} /> {doc.progressPercent > 0 ? 'Continuar' : 'Ler agora'}
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    title="Excluir documento"
                    aria-label={`Excluir ${doc.title}`}
                    onClick={() => {
                      if (window.confirm(`Excluir "${doc.title}" da sua biblioteca?`)) {
                        void deleteDocument(doc.id);
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showPasteModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPasteModal(false);
          }}
        >
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="paste-modal-title">
            <div className="modal-header">
              <h2 id="paste-modal-title">Colar texto para leitura</h2>
              <button
                type="button"
                className="btn-icon"
                aria-label="Fechar"
                onClick={() => setShowPasteModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="paste-title">
                Título (opcional)
              </label>
              <input
                id="paste-title"
                type="text"
                className="input"
                placeholder="Ex.: Artigo sobre IA"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
              />
            </div>

            <div className="settings-row">
              <div className="field-group">
                <label className="field-label" htmlFor="paste-src">
                  Idioma original
                </label>
                <select
                  id="paste-src"
                  className="select"
                  value={pasteSourceLang}
                  onChange={(e) => setPasteSourceLang(e.target.value)}
                >
                  <option value="">Detectar automaticamente</option>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="paste-tgt">
                  Traduzir para
                </label>
                <select
                  id="paste-tgt"
                  className="select"
                  value={pasteTargetLang}
                  onChange={(e) => setPasteTargetLang(e.target.value)}
                >
                  <option value="">Padrão global ({defaultLangName})</option>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="paste-content">
                Texto
              </label>
              <textarea
                id="paste-content"
                className="textarea"
                placeholder="Cole aqui o artigo, capítulo ou trecho que deseja ler..."
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
              />
            </div>

            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setShowPasteModal(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!pasteText.trim()}
                onClick={() => void handlePasteSubmit()}
              >
                Salvar e abrir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
