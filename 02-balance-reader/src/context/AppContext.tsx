import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_SETTINGS } from '../data/defaultSettings';
import { extractChaptersFromParagraphs } from '../engine/contextIndex';
import { parseUploadedFile } from '../engine/fileParser';
import {
  buildLocalContextProfile,
  countWords,
  detectLanguageHeuristic,
  splitIntoParagraphs,
} from '../engine/textProcessor';
import { generateDocumentContextProfile, hasUsableCloudAi } from '../services/aiService';
import {
  applyThemeToDocument,
  clearLookupCache,
  deleteDocumentById,
  deleteVocabularyEntry,
  exportBackupJson,
  importBackupJson,
  loadInitialData,
  saveDocument,
  saveDocumentImages,
  saveFileBlob,
  saveSettings,
  saveVocabularyEntry,
} from '../storage/db';
import type {
  ActiveTab,
  AppSettings,
  BackupPayload,
  ReaderDocument,
  VocabularyEntry,
} from '../types/models';

interface AppContextValue {
  isLoading: boolean;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  isReaderChromeHidden: boolean;
  setIsReaderChromeHidden: (hidden: boolean) => void;
  indexingDocIds: string[];
  documents: ReaderDocument[];
  activeDocumentId: string | null;
  activeDocument: ReaderDocument | null;
  openDocument: (id: string) => void;
  importFile: (file: File, sourceUrl?: string) => Promise<ReaderDocument>;
  createPastedDocument: (params: {
    title: string;
    text: string;
    sourceLanguage?: string;
    targetLanguageOverride?: string | null;
  }) => Promise<ReaderDocument>;
  deleteDocument: (id: string) => Promise<void>;
  updateDocumentTargetLanguage: (id: string, targetLanguageOverride: string | null) => Promise<void>;
  updateDocumentSourceLanguage: (id: string, sourceLanguage: string) => Promise<void>;
  updateDocumentProgress: (id: string, paragraphIndex: number) => Promise<void>;
  analyzeDocumentContext: (id: string) => Promise<ReaderDocument>;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings> | ((prev: AppSettings) => AppSettings)) => Promise<void>;
  vocabulary: VocabularyEntry[];
  addVocabularyEntry: (entry: Omit<VocabularyEntry, 'id' | 'createdAt'>) => Promise<VocabularyEntry>;
  removeVocabularyEntry: (id: string) => Promise<void>;
  exportBackup: () => Promise<BackupPayload>;
  importBackup: (payload: BackupPayload) => Promise<void>;
  resetCache: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTabState] = useState<ActiveTab>('library');
  const [isReaderChromeHidden, setIsReaderChromeHidden] = useState(false);
  const [indexingDocIds, setIndexingDocIds] = useState<string[]>([]);
  const [documents, setDocuments] = useState<ReaderDocument[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [vocabulary, setVocabulary] = useState<VocabularyEntry[]>([]);

  const setActiveTab = useCallback((tab: ActiveTab) => {
    setActiveTabState(tab);
    if (tab !== 'reader') {
      setIsReaderChromeHidden(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    loadInitialData()
      .then((data) => {
        if (!mounted) return;
        setDocuments(data.documents);
        setVocabulary(data.vocabulary);
        setSettings(data.settings);
        setActiveDocumentId(data.documents[0]?.id ?? null);
        applyThemeToDocument(data.settings.theme, data.settings.accentColor);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Keep color-scheme synced across tabs
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'br-color-scheme') {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
        if (meta) {
          meta.content =
            event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : 'light dark';
        }
      }
      if (event.key === 'br-reading-theme') {
        if (event.newValue) {
          document.documentElement.dataset.readingTheme = event.newValue;
        } else {
          delete document.documentElement.dataset.readingTheme;
        }
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const activeDocument = useMemo(
    () => documents.find((doc) => doc.id === activeDocumentId) ?? null,
    [documents, activeDocumentId],
  );

  const openDocument = useCallback((id: string) => {
    setActiveDocumentId(id);
    setActiveTabState('reader');
    setIsReaderChromeHidden(false);
  }, []);

  const upsertLocalDoc = useCallback((updated: ReaderDocument) => {
    setDocuments((prev) => {
      const exists = prev.some((d) => d.id === updated.id);
      const next = exists
        ? prev.map((d) => (d.id === updated.id ? updated : d))
        : [updated, ...prev];
      return [...next].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, []);

  const runBackgroundIndexing = useCallback(
    async (doc: ReaderDocument, currentSettings: AppSettings) => {
      if (!hasUsableCloudAi(currentSettings.aiConfig)) return;
      setIndexingDocIds((prev) => (prev.includes(doc.id) ? prev : [...prev, doc.id]));
      try {
        const profile = await generateDocumentContextProfile(doc, currentSettings);
        const updated: ReaderDocument = {
          ...doc,
          contextProfile: profile,
          sourceLanguage: profile.detectedLanguage || doc.sourceLanguage,
          updatedAt: Date.now(),
        };
        await saveDocument(updated);
        upsertLocalDoc(updated);
      } catch {
        // Keep local profile if background AI indexing fails
      } finally {
        setIndexingDocIds((prev) => prev.filter((id) => id !== doc.id));
      }
    },
    [upsertLocalDoc],
  );

  const importFile = useCallback(
    async (file: File, sourceUrl?: string): Promise<ReaderDocument> => {
      const parsed = await parseUploadedFile(file);
      const sampleText = parsed.paragraphs
        .slice(0, 18)
        .map((p) => p.text)
        .join(' ');
      const sourceLanguage = detectLanguageHeuristic(sampleText);
      const now = Date.now();
      const docId = generateId('doc');

      const hasOriginalPdf = parsed.format === 'pdf' && Boolean(parsed.originalBuffer);
      if (hasOriginalPdf && parsed.originalBuffer) {
        await saveFileBlob({
          documentId: docId,
          mimeType: file.type || 'application/pdf',
          buffer: parsed.originalBuffer,
        });
      }

      if (parsed.images && parsed.images.length > 0) {
        await saveDocumentImages(
          parsed.images.map((img) => ({
            ...img,
            documentId: docId,
          })),
        );
      }

      const newDoc: ReaderDocument = {
        id: docId,
        title: parsed.title,
        author: parsed.author,
        format: parsed.format,
        fileName: sourceUrl || file.name,
        sourceLanguage,
        targetLanguageOverride: null,
        paragraphs: parsed.paragraphs,
        chapters: parsed.chapters,
        hasOriginalPdf,
        wordCount: countWords(parsed.paragraphs),
        lastParagraphIndex: 0,
        progressPercent: 0,
        contextProfile: buildLocalContextProfile(parsed.title, parsed.paragraphs, sourceLanguage),
        createdAt: now,
        updatedAt: now,
      };

      await saveDocument(newDoc);
      upsertLocalDoc(newDoc);
      setActiveDocumentId(newDoc.id);

      // Automatically read and build full AI context on upload when enabled and token is configured
      if (settings.autoIndexOnUpload && hasUsableCloudAi(settings.aiConfig)) {
        void runBackgroundIndexing(newDoc, settings);
      }

      return newDoc;
    },
    [upsertLocalDoc, settings, runBackgroundIndexing],
  );

  const createPastedDocument = useCallback(
    async (params: {
      title: string;
      text: string;
      sourceLanguage?: string;
      targetLanguageOverride?: string | null;
    }): Promise<ReaderDocument> => {
      const paragraphs = splitIntoParagraphs(params.text, 'paste-p');
      if (paragraphs.length === 0) {
        throw new Error('Cole algum texto antes de salvar.');
      }
      const detectedLang = params.sourceLanguage || detectLanguageHeuristic(params.text);
      const now = Date.now();
      const title =
        params.title.trim() || paragraphs[0].text.slice(0, 48).trim() || 'Texto Colado';

      const newDoc: ReaderDocument = {
        id: generateId('doc'),
        title,
        format: 'paste',
        sourceLanguage: detectedLang,
        targetLanguageOverride: params.targetLanguageOverride ?? null,
        paragraphs,
        chapters: extractChaptersFromParagraphs(paragraphs),
        hasOriginalPdf: false,
        wordCount: countWords(paragraphs),
        lastParagraphIndex: 0,
        progressPercent: 0,
        contextProfile: buildLocalContextProfile(title, paragraphs, detectedLang),
        createdAt: now,
        updatedAt: now,
      };

      await saveDocument(newDoc);
      upsertLocalDoc(newDoc);
      setActiveDocumentId(newDoc.id);

      if (settings.autoIndexOnUpload && hasUsableCloudAi(settings.aiConfig)) {
        void runBackgroundIndexing(newDoc, settings);
      }

      return newDoc;
    },
    [upsertLocalDoc, settings, runBackgroundIndexing],
  );

  const deleteDocument = useCallback(
    async (id: string) => {
      await deleteDocumentById(id);
      setDocuments((prev) => {
        const next = prev.filter((doc) => doc.id !== id);
        if (activeDocumentId === id) {
          setActiveDocumentId(next[0]?.id ?? null);
        }
        return next;
      });
    },
    [activeDocumentId],
  );

  const updateDocumentTargetLanguage = useCallback(
    async (id: string, targetLanguageOverride: string | null) => {
      const target = documents.find((d) => d.id === id);
      if (!target) return;
      const updated: ReaderDocument = {
        ...target,
        targetLanguageOverride,
        updatedAt: Date.now(),
      };
      await saveDocument(updated);
      upsertLocalDoc(updated);
    },
    [documents, upsertLocalDoc],
  );

  const updateDocumentSourceLanguage = useCallback(
    async (id: string, sourceLanguage: string) => {
      const target = documents.find((d) => d.id === id);
      if (!target) return;
      const updated: ReaderDocument = {
        ...target,
        sourceLanguage,
        updatedAt: Date.now(),
      };
      await saveDocument(updated);
      upsertLocalDoc(updated);
    },
    [documents, upsertLocalDoc],
  );

  const updateDocumentProgress = useCallback(
    async (id: string, paragraphIndex: number) => {
      const target = documents.find((d) => d.id === id);
      if (!target) return;
      const total = Math.max(target.paragraphs.length - 1, 1);
      const clamped = Math.max(0, Math.min(paragraphIndex, target.paragraphs.length - 1));
      const progressPercent =
        target.paragraphs.length <= 1 ? 100 : Math.round((clamped / total) * 100);

      if (target.lastParagraphIndex === clamped && target.progressPercent === progressPercent) {
        return;
      }

      const updated: ReaderDocument = {
        ...target,
        lastParagraphIndex: clamped,
        progressPercent,
      };
      await saveDocument(updated);
      setDocuments((prev) => prev.map((d) => (d.id === id ? updated : d)));
    },
    [documents],
  );

  const analyzeDocumentContext = useCallback(
    async (id: string): Promise<ReaderDocument> => {
      const target = documents.find((d) => d.id === id);
      if (!target) throw new Error('Documento não encontrado.');
      setIndexingDocIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      try {
        const profile = await generateDocumentContextProfile(target, settings);
        const updated: ReaderDocument = {
          ...target,
          contextProfile: profile,
          sourceLanguage: profile.detectedLanguage || target.sourceLanguage,
          updatedAt: Date.now(),
        };
        await saveDocument(updated);
        upsertLocalDoc(updated);
        return updated;
      } finally {
        setIndexingDocIds((prev) => prev.filter((docId) => docId !== id));
      }
    },
    [documents, settings, upsertLocalDoc],
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings> | ((prev: AppSettings) => AppSettings)) => {
      setSettings((prev) => {
        const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
        void saveSettings(next);
        return next;
      });
    },
    [],
  );

  const addVocabularyEntry = useCallback(
    async (entry: Omit<VocabularyEntry, 'id' | 'createdAt'>): Promise<VocabularyEntry> => {
      const created: VocabularyEntry = {
        ...entry,
        id: generateId('vocab'),
        createdAt: Date.now(),
      };
      await saveVocabularyEntry(created);
      setVocabulary((prev) => [created, ...prev]);
      return created;
    },
    [],
  );

  const removeVocabularyEntry = useCallback(async (id: string) => {
    await deleteVocabularyEntry(id);
    setVocabulary((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const exportBackup = useCallback(() => exportBackupJson(), []);

  const importBackup = useCallback(async (payload: BackupPayload) => {
    const data = await importBackupJson(payload);
    setDocuments(data.documents);
    setVocabulary(data.vocabulary);
    setSettings(data.settings);
    setActiveDocumentId((prev) => prev ?? data.documents[0]?.id ?? null);
  }, []);

  const resetCache = useCallback(async () => {
    await clearLookupCache();
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      isLoading,
      activeTab,
      setActiveTab,
      isReaderChromeHidden,
      setIsReaderChromeHidden,
      indexingDocIds,
      documents,
      activeDocumentId,
      activeDocument,
      openDocument,
      importFile,
      createPastedDocument,
      deleteDocument,
      updateDocumentTargetLanguage,
      updateDocumentSourceLanguage,
      updateDocumentProgress,
      analyzeDocumentContext,
      settings,
      updateSettings,
      vocabulary,
      addVocabularyEntry,
      removeVocabularyEntry,
      exportBackup,
      importBackup,
      resetCache,
    }),
    [
      isLoading,
      activeTab,
      setActiveTab,
      isReaderChromeHidden,
      indexingDocIds,
      documents,
      activeDocumentId,
      activeDocument,
      openDocument,
      importFile,
      createPastedDocument,
      deleteDocument,
      updateDocumentTargetLanguage,
      updateDocumentSourceLanguage,
      updateDocumentProgress,
      analyzeDocumentContext,
      settings,
      updateSettings,
      vocabulary,
      addVocabularyEntry,
      removeVocabularyEntry,
      exportBackup,
      importBackup,
      resetCache,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp deve ser usado dentro de AppProvider');
  return ctx;
}
