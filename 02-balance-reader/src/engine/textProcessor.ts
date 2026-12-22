import type { DocumentContextProfile, DocumentParagraph } from '../types/models';

export interface TextToken {
  type: 'word' | 'separator';
  text: string;
  wordIndex?: number;
}

const WORD_REGEX = /\p{L}[\p{L}\p{M}'’-]*/gu;

const STOPWORDS: Record<string, Set<string>> = {
  pt: new Set([
    'a', 'o', 'e', 'é', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
    'que', 'um', 'uma', 'para', 'com', 'não', 'por', 'mais', 'como', 'mas', 'se', 'ao',
    'ou', 'seu', 'sua', 'são', 'está', 'ser', 'ter', 'foi', 'isso', 'este', 'esta', 'pela', 'pelo',
  ]),
  en: new Set([
    'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on',
    'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'is',
    'are', 'was', 'were', 'an', 'or', 'which', 'their', 'can', 'has', 'when',
  ]),
  es: new Set([
    'el', 'la', 'de', 'que', 'y', 'a', 'en', 'un', 'ser', 'se', 'no', 'haber', 'por', 'con',
    'su', 'para', 'como', 'estar', 'tener', 'le', 'lo', 'todo', 'pero', 'más', 'hacer', 'o',
    'los', 'las', 'del', 'una', 'es', 'al', 'fue', 'sin', 'sobre', 'entre',
  ]),
  fr: new Set([
    'le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'est', 'en', 'que', 'qui', 'dans',
    'pour', 'pas', 'sur', 'avec', 'plus', 'ne', 'ce', 'il', 'elle', 'au', 'aux', 'par', 'mais',
    'ou', 'son', 'sa', 'ses', 'nous', 'vous', 'être', 'avoir',
  ]),
  de: new Set([
    'der', 'die', 'das', 'und', 'in', 'den', 'von', 'zu', 'mit', 'sich', 'des', 'auf', 'für',
    'ist', 'im', 'dem', 'nicht', 'ein', 'eine', 'als', 'auch', 'es', 'an', 'werden', 'aus', 'er',
    'hat', 'dass', 'sie', 'nach', 'wird', 'bei',
  ]),
  it: new Set([
    'il', 'lo', 'la', 'i', 'gli', 'le', 'di', 'del', 'della', 'che', 'e', 'è', 'in', 'un', 'una',
    'per', 'con', 'non', 'su', 'come', 'ma', 'da', 'si', 'al', 'alla', 'nel', 'nella', 'più',
    'sono', 'essere', 'avere', 'anche', 'questo', 'questa',
  ]),
};

export function splitIntoParagraphs(
  rawText: string,
  idPrefix = 'p',
  chapterTitle?: string,
  startIndex = 0,
): DocumentParagraph[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, ' ');
  const rawBlocks = normalized.split(/\n{2,}/);
  const paragraphs: DocumentParagraph[] = [];
  let idx = startIndex;

  for (const block of rawBlocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    // Preserve markdown headings cleanly
    const mdHeadingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/s);
    if (mdHeadingMatch) {
      const headingText = mdHeadingMatch[2].replace(/\s+/g, ' ').trim();
      if (headingText) {
        paragraphs.push({
          id: `${idPrefix}-${idx}`,
          index: idx,
          text: headingText,
          isHeading: true,
          chapterTitle,
        });
        idx += 1;
      }
      continue;
    }

    // Collapse internal single line breaks into smooth prose
    const cleanText = trimmed
      .replace(/-\n(\p{L})/gu, '$1')
      .replace(/\n+/g, ' ')
      .replace(/[ ]{2,}/g, ' ')
      .trim();

    if (!cleanText) continue;

    const looksLikeHeading =
      cleanText.length <= 72 &&
      !/[.!?;:,]$/.test(cleanText) &&
      cleanText.split(/\s+/).length <= 10 &&
      !/^\d+$/.test(cleanText);

    paragraphs.push({
      id: `${idPrefix}-${idx}`,
      index: idx,
      text: cleanText,
      isHeading: looksLikeHeading && idx === 0 ? true : looksLikeHeading && trimmed.indexOf('\n') === -1,
      chapterTitle,
    });
    idx += 1;
  }

  return paragraphs;
}

export function countWords(paragraphs: DocumentParagraph[]): number {
  let total = 0;
  for (const p of paragraphs) {
    const matches = p.text.match(WORD_REGEX);
    if (matches) total += matches.length;
  }
  return total;
}

export function tokenizeParagraph(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  let lastIndex = 0;
  let wordIndex = 0;

  WORD_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WORD_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: 'separator',
        text: text.slice(lastIndex, match.index),
      });
    }

    tokens.push({
      type: 'word',
      text: match[0],
      wordIndex,
    });
    wordIndex += 1;
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({
      type: 'separator',
      text: text.slice(lastIndex),
    });
  }

  return tokens;
}

export function getWordsFromParagraph(text: string): string[] {
  return text.match(WORD_REGEX) ?? [];
}

export function buildPhraseFromRange(text: string, startWordIndex: number, endWordIndex: number): string {
  const tokens = tokenizeParagraph(text);
  let collecting = false;
  const parts: string[] = [];

  for (const token of tokens) {
    if (token.type === 'word' && token.wordIndex !== undefined) {
      if (token.wordIndex === startWordIndex) {
        collecting = true;
      }
      if (collecting) {
        parts.push(token.text);
      }
      if (token.wordIndex === endWordIndex) {
        break;
      }
    } else if (collecting) {
      parts.push(token.text);
    }
  }

  return parts.join('').trim();
}

export function extractSentenceForWord(paragraphText: string, wordIndex: number): string {
  const tokens = tokenizeParagraph(paragraphText);
  let charPos = 0;
  let targetStart = 0;
  let targetEnd = paragraphText.length;

  for (const token of tokens) {
    if (token.type === 'word' && token.wordIndex === wordIndex) {
      targetStart = charPos;
      targetEnd = charPos + token.text.length;
      break;
    }
    charPos += token.text.length;
  }

  let start = targetStart;
  while (start > 0) {
    const ch = paragraphText[start - 1];
    if (ch === '.' || ch === '!' || ch === '?') {
      break;
    }
    start -= 1;
  }

  let end = targetEnd;
  while (end < paragraphText.length) {
    const ch = paragraphText[end];
    end += 1;
    if (ch === '.' || ch === '!' || ch === '?') {
      break;
    }
  }

  return paragraphText.slice(start, end).trim() || paragraphText.trim();
}

export function detectLanguageHeuristic(text: string): string {
  const sample = text.slice(0, 6000).toLowerCase();
  const words = sample.match(/\p{L}+/gu) ?? [];
  if (words.length === 0) return 'en';

  // Script-based quick checks
  if (/[\u3040-\u30ff]/.test(sample)) return 'ja';
  if (/[\uac00-\ud7af]/.test(sample)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(sample)) return 'zh';
  if (/[\u0400-\u04ff]/.test(sample)) return 'ru';
  if (/[\u0600-\u06ff]/.test(sample)) return 'ar';

  const scores: Record<string, number> = {
    pt: 0,
    en: 0,
    es: 0,
    fr: 0,
    de: 0,
    it: 0,
  };

  for (const word of words) {
    for (const [lang, stopSet] of Object.entries(STOPWORDS)) {
      if (stopSet.has(word)) {
        scores[lang] += 1;
      }
    }
  }

  // Distinct character signals
  if (/[ãõç]/.test(sample)) scores.pt += 18;
  if (/[ñ¿¡]/.test(sample)) scores.es += 18;
  if (/[ßäöü]/.test(sample)) scores.de += 15;
  if (/[àâæçéèêëîïôœùûüÿ]/.test(sample) && !/[ãõ]/.test(sample)) scores.fr += 6;

  let bestLang = 'en';
  let bestScore = -1;
  for (const [lang, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      bestLang = lang;
    }
  }

  return bestLang;
}

export function buildLocalContextProfile(
  title: string,
  paragraphs: DocumentParagraph[],
  sourceLanguage?: string,
): DocumentContextProfile {
  const fullSample = paragraphs.map((p) => p.text).join(' ');
  const detectedLanguage = sourceLanguage || detectLanguageHeuristic(fullSample);
  const stopSet = STOPWORDS[detectedLanguage] ?? STOPWORDS.en;

  const freq = new Map<string, number>();
  const words = fullSample.slice(0, 20000).match(WORD_REGEX) ?? [];

  for (const raw of words) {
    const lower = raw.toLowerCase();
    if (lower.length < 4 || stopSet.has(lower)) continue;
    freq.set(lower, (freq.get(lower) ?? 0) + 1);
  }

  const keyTerms = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([term, count]) => ({
      term,
      meaning: `Termo recorrente (${count}x no texto). Clique nele durante a leitura ou analise com IA para explicação detalhada.`,
    }));

  const firstBodyParagraph = paragraphs.find((p) => !p.isHeading && p.text.length > 40) ?? paragraphs[0];
  const rawSummary = firstBodyParagraph?.text ?? title;
  const summary =
    rawSummary.length > 260 ? `${rawSummary.slice(0, 257).trimEnd()}...` : rawSummary;

  return {
    summary: `Resumo local automático: ${summary}`,
    domain: 'Análise local (ative Gemini/Groq grátis nas Configurações para análise semântica profunda)',
    detectedLanguage,
    keyTerms,
    generatedBy: 'local',
    updatedAt: Date.now(),
  };
}
