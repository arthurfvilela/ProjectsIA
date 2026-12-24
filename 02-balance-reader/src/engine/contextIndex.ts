import type {
  ChatCitation,
  DocumentChapter,
  DocumentParagraph,
  ReaderDocument,
} from '../types/models';

const SEARCH_STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'que', 'um', 'uma', 'uns', 'umas', 'para', 'pra', 'por', 'com', 'sem', 'sob',
  'sobre', 'entre', 'mas', 'ou', 'se', 'ao', 'aos', 'como', 'mais', 'menos',
  'muito', 'muita', 'tambem', 'ja', 'nao', 'sim', 'ser', 'estar', 'ter', 'foi',
  'era', 'sao', 'esta', 'este', 'esse', 'essa', 'isso', 'isto', 'aquele', 'aquela',
  'qual', 'quais', 'quem', 'onde', 'quando', 'porque', 'sobre', 'pelo', 'pela',
  'pelos', 'pelas', 'seu', 'sua', 'seus', 'suas', 'meu', 'minha', 'nosso', 'nossa',
  'the', 'be', 'to', 'of', 'and', 'in', 'that', 'have', 'it', 'for', 'not', 'on',
  'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they',
  'we', 'is', 'are', 'was', 'were', 'an', 'or', 'which', 'their', 'can', 'has',
  'when', 'what', 'who', 'why', 'how', 'where', 'about', 'into', 'than', 'then',
  'el', 'la', 'los', 'las', 'del', 'un', 'una', 'en', 'con', 'por', 'para', 'que',
  'como', 'pero', 'mas', 'sin', 'sobre', 'entre', 'este', 'esta', 'eso', 'sus',
]);

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeExcerpt(text: string, focusQuery?: string, maxLen = 190): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;

  if (focusQuery) {
    const normText = normalizeText(clean);
    const normQuery = normalizeText(focusQuery);
    const idx = normText.indexOf(normQuery);
    if (idx >= 0) {
      const start = Math.max(0, idx - Math.floor(maxLen * 0.35));
      const end = Math.min(clean.length, start + maxLen);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < clean.length ? '…' : '';
      return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
    }
  }

  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

const CHAPTER_PATTERN =
  /^(cap[ií]tulo|chapter|parte|part|se[çc][ãa]o|section|livro|book|pr[oó]logo|ep[ií]logo|introdu[çc][ãa]o|conclus[ãa]o|pref[aá]cio|ap[êe]ndice|appendix)\b/i;

const NUMBERED_HEADING_PATTERN = /^(\d{1,2}(\.\d{1,2}){0,2}|[IVXLCDM]{1,6})[\.\)\-–—:]\s+\S/;

export function extractChaptersFromParagraphs(
  paragraphs: DocumentParagraph[],
): DocumentChapter[] {
  const chapters: DocumentChapter[] = [];
  const seenTitles = new Set<string>();

  for (const p of paragraphs) {
    const clean = p.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    const looksLikeChapter =
      Boolean(p.isHeading && clean.length <= 120) ||
      (clean.length <= 95 && CHAPTER_PATTERN.test(clean)) ||
      (clean.length <= 80 && NUMBERED_HEADING_PATTERN.test(clean) && !/[.!?;,]$/.test(clean));

    if (looksLikeChapter) {
      const dedupeKey = `${p.index}:${normalizeText(clean)}`;
      if (seenTitles.has(dedupeKey)) continue;
      seenTitles.add(dedupeKey);

      const level = CHAPTER_PATTERN.test(clean) ? 1 : p.isHeading ? 2 : 3;
      chapters.push({
        id: `ch-${p.index}`,
        title: clean.length > 76 ? `${clean.slice(0, 75).trimEnd()}…` : clean,
        paragraphIndex: p.index,
        level,
      });
    }
  }

  // Avoid noisy duplicates when consecutive paragraphs are both headings
  if (chapters.length === 0 && paragraphs.length > 30) {
    for (let i = 0; i < paragraphs.length; i += 25) {
      const sectionNum = Math.floor(i / 25) + 1;
      const snippet = paragraphs[i].text.slice(0, 36).trim();
      chapters.push({
        id: `sec-${i}`,
        title: `Seção ${sectionNum} — ${snippet}…`,
        paragraphIndex: i,
        level: 2,
      });
    }
  }

  return chapters;
}

export function findEarlierMentions(
  doc: ReaderDocument,
  term: string,
  currentParagraphIndex: number,
  limit = 4,
): ChatCitation[] {
  const normTerm = normalizeText(term).replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (normTerm.length < 3 || currentParagraphIndex <= 0) return [];

  // Basic root tolerance for plurals/simple inflections
  const stem =
    normTerm.length >= 6 && /[s]$/.test(normTerm) ? normTerm.slice(0, -1) : normTerm;

  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:es|s|a|o)?(?:$|[^\\p{L}\\p{N}])`, 'u');

  const matches: ChatCitation[] = [];
  for (let i = 0; i < currentParagraphIndex && i < doc.paragraphs.length; i += 1) {
    const p = doc.paragraphs[i];
    const normP = normalizeText(p.text);
    if (normP.includes(normTerm) || wordRegex.test(normP)) {
      matches.push({
        paragraphIndex: p.index,
        excerpt: makeExcerpt(p.text, term, 200),
      });
    }
  }

  if (matches.length <= limit) return matches;

  // Always preserve first mention (often introduces character/concept) + most recent ones
  const first = matches[0];
  const recent = matches.slice(-(limit - 1));
  return [first, ...recent];
}

function tokenizeForSearch(text: string): string[] {
  const norm = normalizeText(text);
  const raw = norm.match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return raw.filter((token) => !SEARCH_STOPWORDS.has(token));
}

export function retrieveRelevantPassages(
  doc: ReaderDocument,
  question: string,
  currentParagraphIndex: number,
  limit = 6,
): Array<{ paragraphIndex: number; excerpt: string; score: number }> {
  const qTokens = Array.from(new Set(tokenizeForSearch(question)));
  if (qTokens.length === 0) {
    // Default to current neighborhood when question is very generic
    const start = Math.max(0, currentParagraphIndex - 1);
    return doc.paragraphs.slice(start, start + limit).map((p, idx) => ({
      paragraphIndex: p.index,
      excerpt: makeExcerpt(p.text, undefined, 260),
      score: limit - idx,
    }));
  }

  const N = Math.max(doc.paragraphs.length, 1);
  const docFreq = new Map<string, number>();

  const paragraphTokens = doc.paragraphs.map((p) => {
    const tokens = tokenizeForSearch(p.text);
    const unique = new Set(tokens);
    unique.forEach((t) => docFreq.set(t, (docFreq.get(t) ?? 0) + 1));
    return tokens;
  });

  const avgLen =
    paragraphTokens.reduce((sum, toks) => sum + toks.length, 0) / N || 1;
  const k1 = 1.4;
  const b = 0.72;

  const scored: Array<{ paragraphIndex: number; excerpt: string; score: number }> = [];

  for (let i = 0; i < doc.paragraphs.length; i += 1) {
    const tokens = paragraphTokens[i];
    if (tokens.length === 0) continue;

    const tfMap = new Map<string, number>();
    for (const t of tokens) tfMap.set(t, (tfMap.get(t) ?? 0) + 1);

    let score = 0;
    let firstMatchToken: string | undefined;

    for (const qt of qTokens) {
      let tf = tfMap.get(qt) ?? 0;
      if (tf === 0 && qt.length >= 5) {
        const prefix = qt.slice(0, qt.length - 1);
        for (const [tk, count] of tfMap.entries()) {
          if (tk.startsWith(prefix)) {
            tf += count * 0.6;
          }
        }
      }
      if (tf <= 0) continue;
      if (!firstMatchToken) firstMatchToken = qt;

      const df = docFreq.get(qt) ?? 1;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = tf + k1 * (1 - b + (b * tokens.length) / avgLen);
      score += idf * ((tf * (k1 + 1)) / denom);
    }

    if (score > 0) {
      // Slight proximity boost for paragraphs near the user's current position
      const distance = Math.abs(i - currentParagraphIndex);
      if (distance <= 3) score *= 1.18;
      else if (distance <= 10) score *= 1.06;

      scored.push({
        paragraphIndex: doc.paragraphs[i].index,
        excerpt: makeExcerpt(doc.paragraphs[i].text, firstMatchToken, 280),
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Fallback for cross-language questions (e.g. PT question on EN doc) or broad summary prompts
  if (scored.length === 0 && doc.paragraphs.length > 0) {
    const pickedIndexes = new Set<number>([0]);
    if (currentParagraphIndex > 0 && currentParagraphIndex < doc.paragraphs.length) {
      pickedIndexes.add(currentParagraphIndex);
    }
    const mid = Math.floor(doc.paragraphs.length / 2);
    const last = doc.paragraphs.length - 1;
    pickedIndexes.add(mid);
    pickedIndexes.add(last);
    for (let i = 1; i < doc.paragraphs.length && pickedIndexes.size < limit; i += 1) {
      pickedIndexes.add(i);
    }
    return Array.from(pickedIndexes)
      .sort((a, b) => a - b)
      .slice(0, limit)
      .map((idx, rank) => ({
        paragraphIndex: doc.paragraphs[idx].index,
        excerpt: makeExcerpt(doc.paragraphs[idx].text, undefined, 280),
        score: limit - rank,
      }));
  }

  // If very few exact hits matched, pad with opening paragraphs so the AI always has context
  if (scored.length < 2 && doc.paragraphs.length > scored.length) {
    const seen = new Set(scored.map((s) => s.paragraphIndex));
    for (let i = 0; i < doc.paragraphs.length && scored.length < Math.min(limit, 3); i += 1) {
      const p = doc.paragraphs[i];
      if (!seen.has(p.index)) {
        seen.add(p.index);
        scored.push({
          paragraphIndex: p.index,
          excerpt: makeExcerpt(p.text, undefined, 260),
          score: 0.1,
        });
      }
    }
  }

  return scored.slice(0, limit);
}

export function searchInDocument(
  doc: ReaderDocument,
  query: string,
): Array<{ paragraphIndex: number; excerpt: string }> {
  const normQuery = normalizeText(query);
  if (normQuery.length < 2) return [];

  const results: Array<{ paragraphIndex: number; excerpt: string }> = [];
  for (const p of doc.paragraphs) {
    if (normalizeText(p.text).includes(normQuery)) {
      results.push({
        paragraphIndex: p.index,
        excerpt: makeExcerpt(p.text, query, 140),
      });
    }
  }
  return results;
}
