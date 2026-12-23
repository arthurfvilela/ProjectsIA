export type DocumentFormat = 'txt' | 'md' | 'epub' | 'pdf' | 'paste';

export interface DocumentParagraph {
  id: string;
  index: number;
  text: string;
  isHeading?: boolean;
  chapterTitle?: string;
  imageId?: string;
  imageUrl?: string;
  imageCaption?: string;
  imageWidth?: number;
  imageHeight?: number;
}

export interface StoredImage {
  id: string;
  documentId: string;
  mimeType: string;
  dataUrl: string;
  width?: number;
  height?: number;
}

export interface ImageSelection {
  id: string;
  documentId: string;
  paragraphIndex: number;
  dataUrl: string;
  mimeType: string;
  caption?: string;
  surroundingText: string;
  sourceLabel: string;
}

export interface DocumentChapter {
  id: string;
  title: string;
  paragraphIndex: number;
  level: number;
}

export interface DocumentEntity {
  name: string;
  role: string;
  details: string;
}

export interface DocumentContextProfile {
  summary: string;
  genre?: string;
  domain: string;
  detectedLanguage: string;
  charactersOrEntities?: DocumentEntity[];
  keyTerms: Array<{ term: string; meaning: string }>;
  generatedBy: 'ai' | 'local';
  updatedAt: number;
}

export interface ReaderDocument {
  id: string;
  title: string;
  author?: string;
  format: DocumentFormat;
  fileName?: string;
  sourceLanguage: string;
  /** When empty/null, inherits AppSettings.defaultTargetLanguage */
  targetLanguageOverride: string | null;
  paragraphs: DocumentParagraph[];
  chapters?: DocumentChapter[];
  hasOriginalPdf?: boolean;
  wordCount: number;
  lastParagraphIndex: number;
  progressPercent: number;
  contextProfile: DocumentContextProfile | null;
  createdAt: number;
  updatedAt: number;
}

export interface ChatCitation {
  paragraphIndex: number;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: ChatCitation[];
  createdAt: number;
}

export interface DocumentChatHistory {
  documentId: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export type InspectorItemKey =
  | 'translation'
  | 'contextAi'
  | 'definition'
  | 'wikipedia'
  | 'webSearch'
  | 'pronunciation'
  | 'saveVocab';

export interface InspectorSectionConfig {
  key: InspectorItemKey;
  enabled: boolean;
}

export type ReadingTheme = 'system' | 'light' | 'sepia' | 'dark' | 'amoled';

export type FontFamily = 'serif' | 'sans' | 'mono' | 'dyslexic';

export type DesktopInspectorMode = 'floating' | 'split';

export type MobileInspectorMode = 'bottom-sheet' | 'floating';

export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'perplexity' | 'wikipedia';

export type AiProviderMode =
  | 'free-smart'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'chrome-ai'
  | 'openai-compatible';

export interface AiConfig {
  provider: AiProviderMode;
  apiKey: string;
  model: string;
  customEndpoint: string;
}

export interface ModelTokenStats {
  key: string;
  provider: AiProviderMode;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  todayDate: string;
  todayRequests: number;
  todayTokens: number;
  lastUsedAt: number;
}

export interface AppSettings {
  defaultTargetLanguage: string;
  theme: ReadingTheme;
  accentColor: string;
  fontFamily: FontFamily;
  fontSize: number;
  lineHeight: number;
  maxReadingWidth: number;
  searchEngine: SearchEngineId;
  desktopInspectorMode: DesktopInspectorMode;
  mobileInspectorMode: MobileInspectorMode;
  inspectorSections: InspectorSectionConfig[];
  autoLoadContextAi: boolean;
  economyMode: boolean;
  autoIndexOnUpload: boolean;
  aiConfig: AiConfig;
}

export interface VocabularyEntry {
  id: string;
  documentId: string;
  documentTitle: string;
  term: string;
  translation: string;
  contextExplanation: string;
  sentence: string;
  sourceLanguage: string;
  targetLanguage: string;
  createdAt: number;
}

export interface DictionaryDefinition {
  partOfSpeech: string;
  definition: string;
  example?: string;
}

export interface DictionaryResult {
  word: string;
  phonetic?: string;
  definitions: DictionaryDefinition[];
  source: string;
}

export interface WikipediaResult {
  title: string;
  extract: string;
  articleUrl: string;
  language: string;
  hasSummary: boolean;
}

export interface WordLookupResult {
  term: string;
  sourceLanguage: string;
  targetLanguage: string;
  translation: string | null;
  translationSource?: string;
  sameLanguage?: boolean;
  dictionary: DictionaryResult | null;
  wikipedia: WikipediaResult | null;
  contextExplanation: string | null;
  contextOrigin: 'ai' | 'local' | null;
  contextProviderLabel?: string;
  sentenceTranslation?: string | null;
  earlierMentions?: ChatCitation[];
  entityMatch?: DocumentEntity | null;
  updatedAt: number;
}

export interface WordLookupCacheEntry extends WordLookupResult {
  cacheKey: string;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  documents: ReaderDocument[];
  vocabulary: VocabularyEntry[];
}

export type ActiveTab = 'library' | 'reader' | 'vocabulary' | 'settings';

export interface WordSelection {
  documentId: string;
  paragraphIndex: number;
  startWordIndex: number;
  endWordIndex: number;
  term: string;
  sentence: string;
  anchorEl: HTMLElement | null;
  anchorRect: DOMRect | null;
  anchorId: string;
  fromPdfOriginal?: boolean;
}
