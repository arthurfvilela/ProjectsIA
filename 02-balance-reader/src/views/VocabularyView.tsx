import { useMemo, useState } from 'react';
import { Bookmark, Download, Search, Trash2, Volume2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getLanguageByCode } from '../data/languages';
import { speakText } from '../services/lookupService';

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function VocabularyView() {
  const { vocabulary, removeVocabularyEntry, openDocument } = useApp();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return vocabulary;
    return vocabulary.filter(
      (v) =>
        v.term.toLowerCase().includes(q) ||
        v.translation.toLowerCase().includes(q) ||
        v.sentence.toLowerCase().includes(q) ||
        v.documentTitle.toLowerCase().includes(q),
    );
  }, [vocabulary, query]);

  const handleExportAnkiTsv = () => {
    const rows = vocabulary.map((item) => {
      const front = item.term.replace(/\t|\n/g, ' ');
      const back = [
        item.translation,
        item.contextExplanation,
        `Exemplo: ${item.sentence}`,
      ]
        .filter(Boolean)
        .join(' — ')
        .replace(/\t|\n/g, ' ');
      return `${front}\t${back}`;
    });
    downloadTextFile(
      'balancereader-anki.tsv',
      rows.join('\n'),
      'text/tab-separated-values;charset=utf-8',
    );
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>Vocabulário Salvo</h1>
          <p className="page-subtitle">
            Palavras guardadas durante a leitura, sempre vinculadas à frase original.
          </p>
        </div>

        {vocabulary.length > 0 && (
          <button type="button" className="btn" onClick={handleExportAnkiTsv}>
            <Download size={16} /> Exportar Anki (.tsv)
          </button>
        )}
      </div>

      <div className="search-input-wrap">
        <Search size={16} />
        <input
          type="search"
          className="input"
          placeholder="Filtrar palavra, tradução ou frase..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <Bookmark size={32} />
          <h3>Nenhuma palavra salva ainda</h3>
          <p style={{ margin: 0 }}>
            Durante a leitura, clique no ícone de marcador no menu da palavra para montar seu glossário pessoal.
          </p>
        </div>
      ) : (
        <div className="vocab-list">
          {filtered.map((item) => (
            <article key={item.id} className="vocab-card">
              <div className="vocab-card-head">
                <div className="vocab-term-line">
                  <span className="vocab-term">{item.term}</span>
                  <span className="vocab-translation">{item.translation}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="btn-icon"
                    title="Ouvir pronúncia"
                    aria-label={`Ouvir ${item.term}`}
                    onClick={() => speakText(item.term, item.sourceLanguage)}
                  >
                    <Volume2 size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    title="Remover"
                    aria-label={`Remover ${item.term}`}
                    onClick={() => void removeVocabularyEntry(item.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              {item.contextExplanation && (
                <p className="inspector-body-text" style={{ fontSize: '0.88rem' }}>
                  {item.contextExplanation}
                </p>
              )}

              <p className="vocab-sentence">"{item.sentence}"</p>

              <div className="doc-card-meta">
                <span>
                  {getLanguageByCode(item.sourceLanguage).name} →{' '}
                  {getLanguageByCode(item.targetLanguage).name}
                </span>
                <button
                  type="button"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--accent)',
                    fontSize: '0.82rem',
                    fontWeight: 500,
                  }}
                  onClick={() => openDocument(item.documentId)}
                >
                  {item.documentTitle}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
