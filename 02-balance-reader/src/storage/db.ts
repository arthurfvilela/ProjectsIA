import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { DEFAULT_SETTINGS } from '../data/defaultSettings';
import { SAMPLE_DOCUMENTS } from '../data/sampleDocuments';
import type {
  AiProviderMode,
  AppSettings,
  BackupPayload,
  DocumentChatHistory,
  ModelTokenStats,
  ReaderDocument,
  ReadingTheme,
  StoredImage,
  VocabularyEntry,
  WordLookupCacheEntry,
} from '../types/models';

const DB_NAME = 'balance-reader-db';
const DB_VERSION = 4;

const LS_COLOR_SCHEME = 'br-color-scheme';
const LS_READING_THEME = 'br-reading-theme';

export interface StoredFileBlob {
  documentId: string;
  mimeType: string;
  buffer: ArrayBuffer;
}

interface BalanceReaderDB extends DBSchema {
  documents: {
    key: string;
    value: ReaderDocument;
  };
  vocabulary: {
    key: string;
    value: VocabularyEntry;
  };
  lookupCache: {
    key: string;
    value: WordLookupCacheEntry;
  };
  fileBlobs: {
    key: string;
    value: StoredFileBlob;
  };
  documentChats: {
    key: string;
    value: DocumentChatHistory;
  };
  documentImages: {
    key: string;
    value: StoredImage;
    indexes: { byDocument: string };
  };
  tokenUsage: {
    key: string;
    value: ModelTokenStats;
  };
  meta: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<BalanceReaderDB>> | null = null;

function getDb(): Promise<IDBPDatabase<BalanceReaderDB>> {
  if (!dbPromise) {
    dbPromise = openDB<BalanceReaderDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('documents')) {
          db.createObjectStore('documents', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('vocabulary')) {
          db.createObjectStore('vocabulary', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('lookupCache')) {
          db.createObjectStore('lookupCache', { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains('fileBlobs')) {
          db.createObjectStore('fileBlobs', { keyPath: 'documentId' });
        }
        if (!db.objectStoreNames.contains('documentChats')) {
          db.createObjectStore('documentChats', { keyPath: 'documentId' });
        }
        if (!db.objectStoreNames.contains('documentImages')) {
          const imgStore = db.createObjectStore('documentImages', { keyPath: 'id' });
          imgStore.createIndex('byDocument', 'documentId');
        }
        if (!db.objectStoreNames.contains('tokenUsage')) {
          db.createObjectStore('tokenUsage', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export function applyThemeToDocument(theme: ReadingTheme, accentColor: string): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const root = document.documentElement;

  let colorSchemeValue: 'light dark' | 'light' | 'dark' = 'light dark';
  if (theme === 'light' || theme === 'sepia') {
    colorSchemeValue = 'light';
  } else if (theme === 'dark' || theme === 'amoled') {
    colorSchemeValue = 'dark';
  }

  if (meta) {
    meta.content = colorSchemeValue;
  }

  if (theme === 'system') {
    delete root.dataset.readingTheme;
  } else {
    root.dataset.readingTheme = theme;
  }

  root.style.setProperty('--accent', accentColor);

  try {
    if (colorSchemeValue === 'light dark') {
      localStorage.removeItem(LS_COLOR_SCHEME);
    } else {
      localStorage.setItem(LS_COLOR_SCHEME, colorSchemeValue);
    }
    if (theme === 'system') {
      localStorage.removeItem(LS_READING_THEME);
    } else {
      localStorage.setItem(LS_READING_THEME, theme);
    }
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function mergeSettings(raw: Partial<AppSettings> | undefined): AppSettings {
  if (!raw) return DEFAULT_SETTINGS;

  const existingKeys = new Set((raw.inspectorSections ?? []).map((s) => s.key));
  const mergedSections = [
    ...(raw.inspectorSections ?? []),
    ...DEFAULT_SETTINGS.inspectorSections.filter((s) => !existingKeys.has(s.key)),
  ];

  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    inspectorSections: mergedSections,
    aiConfig: {
      ...DEFAULT_SETTINGS.aiConfig,
      ...(raw.aiConfig ?? {}),
    },
  };
}

export async function loadInitialData(): Promise<{
  documents: ReaderDocument[];
  vocabulary: VocabularyEntry[];
  settings: AppSettings;
}> {
  const db = await getDb();
  const seeded = await db.get('meta', 'seeded');

  if (!seeded) {
    const tx = db.transaction(['documents', 'meta'], 'readwrite');
    for (const doc of SAMPLE_DOCUMENTS) {
      await tx.objectStore('documents').put(doc);
    }
    await tx.objectStore('meta').put(true, 'seeded');
    await tx.done;
  }

  const [documents, vocabulary, rawSettings, migratedDesktopSplit] = await Promise.all([
    db.getAll('documents'),
    db.getAll('vocabulary'),
    db.get('meta', 'settings'),
    db.get('meta', 'migrated_v21_desktop_split'),
  ]);

  let settings = mergeSettings(rawSettings as Partial<AppSettings> | undefined);
  if (!migratedDesktopSplit) {
    settings = { ...settings, desktopInspectorMode: 'split' };
    await db.put('meta', settings, 'settings');
    await db.put('meta', true, 'migrated_v21_desktop_split');
  }

  documents.sort((a, b) => b.updatedAt - a.updatedAt);
  vocabulary.sort((a, b) => b.createdAt - a.createdAt);

  return {
    documents,
    vocabulary,
    settings,
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDb();
  await db.put('meta', settings, 'settings');
  applyThemeToDocument(settings.theme, settings.accentColor);
}

export async function saveDocument(doc: ReaderDocument): Promise<void> {
  const db = await getDb();
  await db.put('documents', doc);
}

export async function deleteDocumentById(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['documents', 'fileBlobs', 'documentChats', 'documentImages'], 'readwrite');
  await tx.objectStore('documents').delete(id);
  await tx.objectStore('fileBlobs').delete(id);
  await tx.objectStore('documentChats').delete(id);
  const imgKeys = await tx.objectStore('documentImages').index('byDocument').getAllKeys(id);
  for (const key of imgKeys) {
    await tx.objectStore('documentImages').delete(key);
  }
  await tx.done;
}

export async function saveDocumentImages(images: StoredImage[]): Promise<void> {
  if (images.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('documentImages', 'readwrite');
  for (const img of images) {
    await tx.store.put(img);
  }
  await tx.done;
}

export async function getDocumentImagesByDoc(documentId: string): Promise<StoredImage[]> {
  const db = await getDb();
  return db.getAllFromIndex('documentImages', 'byDocument', documentId);
}

export async function deleteDocumentImagesByDoc(documentId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('documentImages', 'readwrite');
  const keys = await tx.store.index('byDocument').getAllKeys(documentId);
  for (const key of keys) {
    await tx.store.delete(key);
  }
  await tx.done;
}

export async function saveFileBlob(blob: StoredFileBlob): Promise<void> {
  const db = await getDb();
  await db.put('fileBlobs', blob);
}

export async function getFileBlob(documentId: string): Promise<StoredFileBlob | undefined> {
  const db = await getDb();
  return db.get('fileBlobs', documentId);
}

export async function deleteFileBlob(documentId: string): Promise<void> {
  const db = await getDb();
  await db.delete('fileBlobs', documentId);
}

export async function getDocumentChat(documentId: string): Promise<DocumentChatHistory | undefined> {
  const db = await getDb();
  return db.get('documentChats', documentId);
}

export async function saveDocumentChat(history: DocumentChatHistory): Promise<void> {
  const db = await getDb();
  await db.put('documentChats', history);
}

export async function clearDocumentChat(documentId: string): Promise<void> {
  const db = await getDb();
  await db.delete('documentChats', documentId);
}

export async function saveVocabularyEntry(entry: VocabularyEntry): Promise<void> {
  const db = await getDb();
  await db.put('vocabulary', entry);
}

export async function deleteVocabularyEntry(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('vocabulary', id);
}

export function buildLookupCacheKey(params: {
  documentId: string;
  paragraphIndex: number;
  term: string;
  sourceLanguage: string;
  targetLanguage: string;
}): string {
  return [
    params.documentId,
    params.paragraphIndex,
    params.sourceLanguage,
    params.targetLanguage,
    params.term.trim().toLowerCase(),
  ].join('::');
}

export async function getLookupCache(cacheKey: string): Promise<WordLookupCacheEntry | undefined> {
  const db = await getDb();
  return db.get('lookupCache', cacheKey);
}

export async function putLookupCache(entry: WordLookupCacheEntry): Promise<void> {
  const db = await getDb();
  await db.put('lookupCache', entry);
}

export async function clearLookupCache(): Promise<void> {
  const db = await getDb();
  await db.clear('lookupCache');
}

function getLocalTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function recordTokenUsage(params: {
  provider: AiProviderMode;
  model: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens?: number;
  totalTokens?: number;
}): Promise<ModelTokenStats> {
  const db = await getDb();
  const cleanModel = (params.model || 'default').trim();
  const key = `${params.provider}::${cleanModel}`;
  const today = getLocalTodayKey();

  const existing = await db.get('tokenUsage', key);
  const input = Math.max(0, Math.round(params.inputTokens || 0));
  const output = Math.max(0, Math.round(params.outputTokens || 0));
  const thinking = Math.max(0, Math.round(params.thinkingTokens || 0));
  const total = Math.max(0, Math.round(params.totalTokens || input + output + thinking));

  const isSameDay = existing?.todayDate === today;
  const updated: ModelTokenStats = {
    key,
    provider: params.provider,
    model: cleanModel,
    requests: (existing?.requests ?? 0) + 1,
    inputTokens: (existing?.inputTokens ?? 0) + input,
    outputTokens: (existing?.outputTokens ?? 0) + output,
    thinkingTokens: (existing?.thinkingTokens ?? 0) + thinking,
    totalTokens: (existing?.totalTokens ?? 0) + total,
    todayDate: today,
    todayRequests: (isSameDay ? existing?.todayRequests ?? 0 : 0) + 1,
    todayTokens: (isSameDay ? existing?.todayTokens ?? 0 : 0) + total,
    lastUsedAt: Date.now(),
  };

  await db.put('tokenUsage', updated);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('br-token-usage-updated'));
  }
  return updated;
}

export async function getAllTokenUsage(): Promise<ModelTokenStats[]> {
  const db = await getDb();
  const all = await db.getAll('tokenUsage');
  return all.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

export async function clearTokenUsage(): Promise<void> {
  const db = await getDb();
  await db.clear('tokenUsage');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('br-token-usage-updated'));
  }
}

export async function exportBackupJson(): Promise<BackupPayload> {
  const { documents, vocabulary, settings } = await loadInitialData();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    documents,
    vocabulary,
  };
}

export async function importBackupJson(payload: BackupPayload): Promise<{
  documents: ReaderDocument[];
  vocabulary: VocabularyEntry[];
  settings: AppSettings;
}> {
  if (!payload || payload.version !== 1 || !Array.isArray(payload.documents)) {
    throw new Error('Arquivo de backup inválido ou incompatível.');
  }

  const db = await getDb();
  const tx = db.transaction(['documents', 'vocabulary', 'meta'], 'readwrite');

  for (const doc of payload.documents) {
    if (doc && doc.id && Array.isArray(doc.paragraphs)) {
      await tx.objectStore('documents').put(doc);
    }
  }

  if (Array.isArray(payload.vocabulary)) {
    for (const item of payload.vocabulary) {
      if (item && item.id && item.term) {
        await tx.objectStore('vocabulary').put(item);
      }
    }
  }

  const mergedSettings = mergeSettings(payload.settings);
  await tx.objectStore('meta').put(mergedSettings, 'settings');
  await tx.objectStore('meta').put(true, 'seeded');
  await tx.done;

  applyThemeToDocument(mergedSettings.theme, mergedSettings.accentColor);
  return loadInitialData();
}
