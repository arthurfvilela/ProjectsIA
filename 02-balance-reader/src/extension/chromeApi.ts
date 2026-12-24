export interface ActiveTabInfo {
  id?: number;
  url?: string;
  title?: string;
}

export interface ExtractedPageContent {
  title: string;
  url: string;
  paragraphs: Array<{ text: string; isHeading?: boolean }>;
  images: Array<{ url: string; alt: string }>;
}

export interface PendingExtensionAction {
  kind: 'selection' | 'image';
  term?: string;
  sentence?: string;
  imageUrl?: string;
  pageTitle?: string;
  pageUrl?: string;
  timestamp: number;
}

interface ChromeLike {
  tabs?: {
    query: (q: { active: boolean; currentWindow: boolean }) => Promise<ActiveTabInfo[]>;
    get: (tabId: number) => Promise<ActiveTabInfo>;
    sendMessage: (tabId: number, msg: unknown) => Promise<{ ok?: boolean; data?: ExtractedPageContent }>;
    onActivated?: {
      addListener: (cb: () => void) => void;
      removeListener: (cb: () => void) => void;
    };
    onUpdated?: {
      addListener: (cb: (tabId: number, info: { status?: string }) => void) => void;
      removeListener: (cb: (tabId: number, info: { status?: string }) => void) => void;
    };
  };
  scripting?: {
    executeScript: (opts: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
  };
  runtime?: {
    sendMessage: (msg: unknown) => Promise<{ ok?: boolean; dataUrl?: string; error?: string }>;
    onMessage?: {
      addListener: (
        cb: (msg: { type?: string; tabId?: number; payload?: unknown }, sender?: { tab?: { id?: number } }) => void,
      ) => void;
      removeListener: (
        cb: (msg: { type?: string; tabId?: number; payload?: unknown }, sender?: { tab?: { id?: number } }) => void,
      ) => void;
    };
  };
  storage?: {
    session?: {
      get: (key: string) => Promise<Record<string, unknown>>;
      remove: (key: string) => Promise<void>;
    };
    onChanged?: {
      addListener: (
        cb: (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, areaName: string) => void,
      ) => void;
      removeListener: (
        cb: (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, areaName: string) => void,
      ) => void;
    };
  };
}

export function getChromeApi(): ChromeLike | null {
  const g = globalThis as unknown as { chrome?: ChromeLike };
  return g.chrome && g.chrome.runtime ? g.chrome : null;
}

export function isPdfUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const clean = url.split('#')[0].split('?')[0].toLowerCase();
    return clean.endsWith('.pdf') || url.toLowerCase().includes('.pdf?');
  } catch {
    return false;
  }
}

export async function queryActiveTab(): Promise<ActiveTabInfo | null> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.tabs?.query) return null;
  try {
    const [tab] = await chromeApi.tabs.query({ active: true, currentWindow: true });
    return tab ?? null;
  } catch {
    return null;
  }
}

export async function getTabById(tabId: number): Promise<ActiveTabInfo | null> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.tabs?.get) return null;
  try {
    return (await chromeApi.tabs.get(tabId)) ?? null;
  } catch {
    return null;
  }
}

export async function disablePanelForTab(tabId: number): Promise<void> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.runtime?.sendMessage) return;
  try {
    await chromeApi.runtime.sendMessage({ type: 'DISABLE_SIDE_PANEL_FOR_TAB', tabId });
  } catch {
    // Ignore
  }
}

export async function extractActivePageContent(tabId: number): Promise<ExtractedPageContent | null> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.tabs?.sendMessage) return null;

  try {
    const res = await chromeApi.tabs.sendMessage(tabId, { type: 'EXTRACT_PAGE_CONTENT' });
    if (res?.ok && res.data) return res.data;
  } catch {
    // Tab might have been opened before extension install; inject content script once and retry
    try {
      if (chromeApi.scripting?.executeScript) {
        await chromeApi.scripting.executeScript({
          target: { tabId },
          files: ['content-script.js'],
        });
        const retry = await chromeApi.tabs.sendMessage(tabId, { type: 'EXTRACT_PAGE_CONTENT' });
        if (retry?.ok && retry.data) return retry.data;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function captureVisibleTab(): Promise<string> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.runtime?.sendMessage) {
    throw new Error('API de captura disponível apenas dentro da extensão.');
  }
  const res = await chromeApi.runtime.sendMessage({ type: 'CAPTURE_VISIBLE_TAB' });
  if (!res?.ok || !res.dataUrl) {
    throw new Error(res?.error || 'Não foi possível capturar a aba visível.');
  }
  return res.dataUrl;
}

export async function openPdfInReaderTab(pdfUrl: string): Promise<void> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.runtime?.sendMessage) return;
  await chromeApi.runtime.sendMessage({ type: 'OPEN_PDF_READER', pdfUrl });
}

export async function openFullAppTab(): Promise<void> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.runtime?.sendMessage) return;
  await chromeApi.runtime.sendMessage({ type: 'OPEN_FULL_APP' });
}

export async function consumePendingAction(tabId?: number | null): Promise<PendingExtensionAction | null> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.storage?.session?.get) return null;
  const keys = tabId ? [`pendingAction_${tabId}`, 'pendingAction'] : ['pendingAction'];
  try {
    for (const key of keys) {
      const stored = await chromeApi.storage.session.get(key);
      const action = stored?.[key] as PendingExtensionAction | undefined;
      if (action) {
        await chromeApi.storage.session.remove(key);
        return action;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}
