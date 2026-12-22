import type { SearchEngineId } from '../types/models';

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  speechLang: string;
  wikiSubdomain: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'pt', name: 'Português', nativeName: 'Português', speechLang: 'pt-BR', wikiSubdomain: 'pt' },
  { code: 'en', name: 'Inglês', nativeName: 'English', speechLang: 'en-US', wikiSubdomain: 'en' },
  { code: 'es', name: 'Espanhol', nativeName: 'Español', speechLang: 'es-ES', wikiSubdomain: 'es' },
  { code: 'fr', name: 'Francês', nativeName: 'Français', speechLang: 'fr-FR', wikiSubdomain: 'fr' },
  { code: 'de', name: 'Alemão', nativeName: 'Deutsch', speechLang: 'de-DE', wikiSubdomain: 'de' },
  { code: 'it', name: 'Italiano', nativeName: 'Italiano', speechLang: 'it-IT', wikiSubdomain: 'it' },
  { code: 'ja', name: 'Japonês', nativeName: '日本語', speechLang: 'ja-JP', wikiSubdomain: 'ja' },
  { code: 'zh', name: 'Chinês', nativeName: '中文', speechLang: 'zh-CN', wikiSubdomain: 'zh' },
  { code: 'ko', name: 'Coreano', nativeName: '한국어', speechLang: 'ko-KR', wikiSubdomain: 'ko' },
  { code: 'ru', name: 'Russo', nativeName: 'Русский', speechLang: 'ru-RU', wikiSubdomain: 'ru' },
  { code: 'ar', name: 'Árabe', nativeName: 'العربية', speechLang: 'ar-SA', wikiSubdomain: 'ar' },
  { code: 'la', name: 'Latim', nativeName: 'Latina', speechLang: 'it-IT', wikiSubdomain: 'la' },
];

export function getLanguageByCode(code: string): LanguageOption {
  return (
    SUPPORTED_LANGUAGES.find((lang) => lang.code === code) ?? {
      code,
      name: code.toUpperCase(),
      nativeName: code.toUpperCase(),
      speechLang: code,
      wikiSubdomain: SUPPORTED_LANGUAGES.some((l) => l.code === code) ? code : 'en',
    }
  );
}

export interface SearchEngineOption {
  id: SearchEngineId;
  name: string;
  description: string;
}

export const SEARCH_ENGINES: SearchEngineOption[] = [
  { id: 'google', name: 'Google', description: 'Busca completa na web' },
  { id: 'duckduckgo', name: 'DuckDuckGo', description: 'Busca com foco em privacidade' },
  { id: 'bing', name: 'Bing', description: 'Resultados e definições Microsoft' },
  { id: 'perplexity', name: 'Perplexity', description: 'Respostas explicadas por IA' },
  { id: 'wikipedia', name: 'Wikipédia', description: 'Enciclopédia livre' },
];

export function buildSearchUrl(engineId: SearchEngineId, query: string, langCode = 'pt'): string {
  const encoded = encodeURIComponent(query.trim());
  switch (engineId) {
    case 'duckduckgo':
      return `https://duckduckgo.com/?q=${encoded}`;
    case 'bing':
      return `https://www.bing.com/search?q=${encoded}`;
    case 'perplexity':
      return `https://www.perplexity.ai/search?q=${encoded}`;
    case 'wikipedia': {
      const wiki = getLanguageByCode(langCode).wikiSubdomain;
      return `https://${wiki}.wikipedia.org/wiki/Special:Search?search=${encoded}`;
    }
    case 'google':
    default:
      return `https://www.google.com/search?q=${encoded}`;
  }
}

export interface AccentPreset {
  name: string;
  value: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { name: 'Esmeralda', value: '#10b981' },
  { name: 'Índigo', value: '#6366f1' },
  { name: 'Âmbar', value: '#d97706' },
  { name: 'Rosa', value: '#e11d48' },
  { name: 'Celeste', value: '#0ea5e9' },
];

export const INSPECTOR_ITEM_LABELS: Record<
  import('../types/models').InspectorItemKey,
  { label: string; description: string }
> = {
  translation: {
    label: 'Tradução direta',
    description: 'Mostra a tradução no topo do menu',
  },
  contextAi: {
    label: 'Definição por contexto (IA)',
    description: 'Explica o sentido real dentro da frase e da obra',
  },
  definition: {
    label: 'Definição de dicionário',
    description: 'Classe gramatical, fonética e significados comuns',
  },
  wikipedia: {
    label: 'Wikipédia',
    description: 'Resumo curto e link direto para o artigo',
  },
  webSearch: {
    label: 'Buscar na web',
    description: 'Atalhos para pesquisar a palavra ou o trecho',
  },
  pronunciation: {
    label: 'Pronúncia (áudio)',
    description: 'Lê a palavra e a frase com a voz do aparelho',
  },
  saveVocab: {
    label: 'Salvar no vocabulário',
    description: 'Guarda a palavra junto com a frase original',
  },
};
