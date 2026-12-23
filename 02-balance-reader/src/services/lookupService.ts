import { getLanguageByCode } from '../data/languages';
import type { DictionaryDefinition, DictionaryResult, WikipediaResult } from '../types/models';

interface ChromeTranslatorInstance {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
}

interface ChromeTranslatorAPI {
  create: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<ChromeTranslatorInstance>;
}

function getChromeTranslator(): ChromeTranslatorAPI | null {
  const maybeGlobal = globalThis as unknown as { Translator?: ChromeTranslatorAPI };
  return maybeGlobal.Translator && typeof maybeGlobal.Translator.create === 'function'
    ? maybeGlobal.Translator
    : null;
}

async function fetchWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function translateText(
  text: string,
  sourceLanguage: string,
  targetLanguage: string,
): Promise<{ translation: string | null; source: string; sameLanguage?: boolean }> {
  const clean = text.trim();
  if (!clean) {
    return { translation: null, source: 'empty' };
  }

  if (sourceLanguage === targetLanguage) {
    return {
      translation: null,
      source: 'same-language',
      sameLanguage: true,
    };
  }

  // 1) Try built-in Chrome Translator API (on-device, free, instant)
  const chromeTranslator = getChromeTranslator();
  if (chromeTranslator) {
    try {
      const translator = await chromeTranslator.create({ sourceLanguage, targetLanguage });
      const result = await translator.translate(clean);
      translator.destroy?.();
      if (result && result.trim()) {
        return { translation: result.trim(), source: 'Tradutor Local do Navegador' };
      }
    } catch {
      // Fall through to MyMemory
    }
  }

  // 2) Free MyMemory API fallback
  try {
    const query = encodeURIComponent(clean.slice(0, 480));
    const pair = encodeURIComponent(`${sourceLanguage}|${targetLanguage}`);
    const response = await fetchWithTimeout(
      `https://api.mymemory.translated.net/get?q=${query}&langpair=${pair}`,
      8000,
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = (await response.json()) as {
      responseData?: { translatedText?: string };
      matches?: Array<{ translation?: string; quality?: number }>;
    };

    const primary = data.responseData?.translatedText?.trim();
    if (primary && !primary.toUpperCase().includes('MYMEMORY WARNING')) {
      return { translation: primary, source: 'MyMemory (Gratuito)' };
    }

    const bestMatch = data.matches?.[0]?.translation?.trim();
    if (bestMatch) {
      return { translation: bestMatch, source: 'MyMemory (Gratuito)' };
    }
  } catch {
    // Graceful failure when offline or rate-limited
  }

  return { translation: null, source: 'unavailable' };
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function fetchWiktionaryByTitle(
  wikiLang: string,
  title: string,
  sourceLanguage: string,
): Promise<DictionaryResult | null> {
  try {
    const response = await fetchWithTimeout(
      `https://${wikiLang}.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(title)}`,
      6500,
    );
    if (response.ok) {
      const data = (await response.json()) as Record<
        string,
        Array<{
          partOfSpeech?: string;
          definitions?: Array<{ definition?: string; examples?: string[] }>;
        }>
      >;
      const sections = data[sourceLanguage] ?? Object.values(data)[0] ?? [];
      const definitions: DictionaryDefinition[] = [];

      for (const section of sections) {
        for (const item of section.definitions ?? []) {
          const cleanDef = item.definition ? stripHtml(item.definition) : '';
          if (cleanDef) {
            definitions.push({
              partOfSpeech: section.partOfSpeech ?? 'termo',
              definition: cleanDef,
              example: item.examples?.[0] ? stripHtml(item.examples[0]) : undefined,
            });
          }
          if (definitions.length >= 3) break;
        }
        if (definitions.length >= 3) break;
      }

      if (definitions.length > 0) {
        return {
          word: title,
          definitions,
          source: `Wiktionary (${wikiLang.toUpperCase()})`,
        };
      }
    }
  } catch {
    // Fall through to summary
  }

  try {
    const response = await fetchWithTimeout(
      `https://${wikiLang}.wiktionary.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
      5500,
    );
    if (response.ok) {
      const data = (await response.json()) as { title?: string; extract?: string };
      if (data.extract) {
        return {
          word: data.title ?? title,
          definitions: [{ partOfSpeech: 'verbete', definition: data.extract }],
          source: `Wiktionary (${wikiLang.toUpperCase()})`,
        };
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export async function fetchDictionaryDefinition(
  term: string,
  sourceLanguage: string,
): Promise<DictionaryResult | null> {
  const normalized = term.trim().toLowerCase().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (!normalized) return null;

  // 1) English Free Dictionary API (rich phonetics + definitions)
  if (sourceLanguage === 'en' && !normalized.includes(' ')) {
    try {
      const response = await fetchWithTimeout(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(normalized)}`,
        6500,
      );
      if (response.ok) {
        const entries = (await response.json()) as Array<{
          word?: string;
          phonetic?: string;
          phonetics?: Array<{ text?: string }>;
          meanings?: Array<{
            partOfSpeech?: string;
            definitions?: Array<{ definition?: string; example?: string }>;
          }>;
        }>;
        const first = entries[0];
        if (first?.meanings?.length) {
          const definitions: DictionaryDefinition[] = [];
          for (const meaning of first.meanings) {
            for (const def of meaning.definitions ?? []) {
              if (def.definition) {
                definitions.push({
                  partOfSpeech: meaning.partOfSpeech ?? 'termo',
                  definition: def.definition,
                  example: def.example,
                });
              }
              if (definitions.length >= 3) break;
            }
            if (definitions.length >= 3) break;
          }
          if (definitions.length > 0) {
            return {
              word: first.word ?? normalized,
              phonetic: first.phonetic || first.phonetics?.find((p) => p.text)?.text,
              definitions,
              source: 'Free Dictionary API',
            };
          }
        }
      }
    } catch {
      // Fallback to Wiktionary
    }
  }

  // 2) Wiktionary REST API exact lookup
  const wikiLang = getLanguageByCode(sourceLanguage).wikiSubdomain;
  const exact = await fetchWiktionaryByTitle(wikiLang, normalized, sourceLanguage);
  if (exact) return exact;

  // 3) Wiktionary MediaWiki search fallback (handles inflections, plurals & technical terms)
  try {
    const searchRes = await fetchWithTimeout(
      `https://${wikiLang}.wiktionary.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        normalized,
      )}&srlimit=3&format=json&origin=*`,
      6000,
    );
    if (searchRes.ok) {
      const searchData = (await searchRes.json()) as {
        query?: { search?: Array<{ title?: string }> };
      };
      for (const hit of searchData.query?.search ?? []) {
        if (!hit.title) continue;
        const resolved = await fetchWiktionaryByTitle(wikiLang, hit.title, sourceLanguage);
        if (resolved) return resolved;
      }
    }
  } catch {
    // Graceful null
  }

  return null;
}

export async function fetchWikipediaSummary(
  term: string,
  translatedTerm: string | null,
  sourceLanguage: string,
  targetLanguage: string,
): Promise<WikipediaResult> {
  const candidates: Array<{ query: string; lang: string }> = [];

  if (translatedTerm && translatedTerm.trim().length > 0 && translatedTerm.length <= 60) {
    candidates.push({ query: translatedTerm.trim(), lang: targetLanguage });
  }
  candidates.push({ query: term.trim(), lang: sourceLanguage });

  for (const candidate of candidates) {
    const wikiLang = getLanguageByCode(candidate.lang).wikiSubdomain;
    try {
      const response = await fetchWithTimeout(
        `https://${wikiLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate.query)}`,
        6500,
      );
      if (response.ok) {
        const data = (await response.json()) as {
          title?: string;
          extract?: string;
          type?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        if (data.extract && data.type !== 'no-extract') {
          return {
            title: data.title ?? candidate.query,
            extract: data.extract.length > 320 ? `${data.extract.slice(0, 317).trimEnd()}...` : data.extract,
            articleUrl:
              data.content_urls?.desktop?.page ??
              `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(candidate.query)}`,
            language: wikiLang,
            hasSummary: true,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  const fallbackLang = getLanguageByCode(targetLanguage).wikiSubdomain;
  const fallbackQuery = (translatedTerm && translatedTerm.trim()) || term.trim();
  return {
    title: fallbackQuery,
    extract: 'Nenhum resumo automático encontrado. Abra a busca direta na Wikipédia para consultar artigos relacionados.',
    articleUrl: `https://${fallbackLang}.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(fallbackQuery)}`,
    language: fallbackLang,
    hasSummary: false,
  };
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function speakText(text: string, langCode: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  const targetSpeechLang = getLanguageByCode(langCode).speechLang;
  utterance.lang = targetSpeechLang;

  const voices = synth.getVoices();
  const exactVoice = voices.find((v) => v.lang.toLowerCase() === targetSpeechLang.toLowerCase());
  const prefixVoice = voices.find((v) =>
    v.lang.toLowerCase().startsWith(targetSpeechLang.split('-')[0].toLowerCase()),
  );
  if (exactVoice || prefixVoice) {
    utterance.voice = exactVoice ?? prefixVoice ?? null;
  }

  synth.speak(utterance);
  return true;
}
