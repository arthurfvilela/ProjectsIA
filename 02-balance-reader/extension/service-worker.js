// BalanceReader MV3 Service Worker

const MENU_EXPLAIN = 'br-explain-selection';
const MENU_IMAGE = 'br-analyze-image';
const MENU_OPEN_PDF = 'br-open-pdf';
const CLEAR_BADGE_ALARM = 'clear-badge';

function isPdfLikeUrl(url) {
  if (!url) return false;
  try {
    const clean = url.split('#')[0].split('?')[0].toLowerCase();
    return clean.endsWith('.pdf') || url.toLowerCase().includes('.pdf?');
  } catch {
    return false;
  }
}

async function flashBadge(text = '✓') {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
    await chrome.action.setBadgeText({ text });
    await chrome.alarms.create(CLEAR_BADGE_ALARM, { delayInMinutes: 0.1 });
  } catch {
    // Ignore badge errors
  }
}

async function setupBehaviorAndMenus() {
  try {
    // Per-tab mode: only open and stay enabled on tabs where the user explicitly activates BalanceReader
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    await chrome.sidePanel.setOptions({ enabled: false });
  } catch {
    // Ignore on older browsers
  }

  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: MENU_EXPLAIN,
      title: 'BalanceReader: Explicar no contexto',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: MENU_IMAGE,
      title: 'BalanceReader: Analisar imagem com IA',
      contexts: ['image'],
    });
    chrome.contextMenus.create({
      id: MENU_OPEN_PDF,
      title: 'BalanceReader: Abrir PDF no leitor',
      contexts: ['page', 'link'],
    });
  } catch {
    // Ignore menu setup issues
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void setupBehaviorAndMenus();
});

// Keep per-tab behavior active after service worker restarts
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
void chrome.sidePanel.setOptions({ enabled: false }).catch(() => {});

// Open side panel bound specifically to the clicked tab (no await before open to preserve user gesture)
chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  const tabId = tab.id;
  void chrome.sidePanel.setOptions({
    tabId,
    path: `sidepanel.html?tabId=${tabId}`,
    enabled: true,
  });
  void chrome.sidePanel.open({ tabId });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === CLEAR_BADGE_ALARM) {
    await chrome.action.setBadgeText({ text: '' });
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  const tabId = tab.id;

  if (info.menuItemId === MENU_OPEN_PDF) {
    const candidate = info.linkUrl || info.pageUrl || tab.url || '';
    const targetUrl = isPdfLikeUrl(candidate)
      ? chrome.runtime.getURL(`reader.html?pdf=${encodeURIComponent(candidate)}`)
      : chrome.runtime.getURL('reader.html');
    void (async () => {
      await chrome.tabs.create({ url: targetUrl });
      await flashBadge('PDF');
    })();
    return;
  }

  if (info.menuItemId === MENU_EXPLAIN && info.selectionText) {
    // Open side panel synchronously in user-gesture turn (before any await)
    void chrome.sidePanel.setOptions({
      tabId,
      path: `sidepanel.html?tabId=${tabId}`,
      enabled: true,
    });
    void chrome.sidePanel.open({ tabId });

    void (async () => {
      await chrome.storage.session.set({
        [`pendingAction_${tabId}`]: {
          kind: 'selection',
          term: info.selectionText.trim().slice(0, 120),
          sentence: info.selectionText.trim(),
          pageTitle: tab.title || 'Página Web',
          pageUrl: info.pageUrl || tab.url || '',
          timestamp: Date.now(),
        },
      });
      try {
        await chrome.runtime.sendMessage({ type: 'PENDING_ACTION_UPDATED', tabId });
      } catch {
        // Side panel may still be mounting and will read chrome.storage.session directly
      }
      await flashBadge('✓');
    })();
    return;
  }

  if (info.menuItemId === MENU_IMAGE && info.srcUrl) {
    void chrome.sidePanel.setOptions({
      tabId,
      path: `sidepanel.html?tabId=${tabId}`,
      enabled: true,
    });
    void chrome.sidePanel.open({ tabId });

    void (async () => {
      await chrome.storage.session.set({
        [`pendingAction_${tabId}`]: {
          kind: 'image',
          imageUrl: info.srcUrl,
          pageTitle: tab.title || 'Página Web',
          pageUrl: info.pageUrl || tab.url || '',
          timestamp: Date.now(),
        },
      });
      try {
        await chrome.runtime.sendMessage({ type: 'PENDING_ACTION_UPDATED', tabId });
      } catch {
        // Side panel may still be mounting
      }
      await flashBadge('IA');
    })();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'CAPTURE_VISIBLE_TAB') {
    (async () => {
      try {
        const dataUrl = await chrome.tabs.captureVisibleTab(undefined, {
          format: 'jpeg',
          quality: 88,
        });
        sendResponse({ ok: true, dataUrl });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Falha ao capturar tela da aba.',
        });
      }
    })();
    return true;
  }

  if (message.type === 'OPEN_PDF_READER') {
    (async () => {
      try {
        const pdfUrl = String(message.pdfUrl || '');
        const target = pdfUrl
          ? chrome.runtime.getURL(`reader.html?pdf=${encodeURIComponent(pdfUrl)}`)
          : chrome.runtime.getURL('reader.html');
        await chrome.tabs.create({ url: target });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Erro ao abrir aba.' });
      }
    })();
    return true;
  }

  if (message.type === 'OPEN_FULL_APP') {
    (async () => {
      try {
        await chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Erro ao abrir app.' });
      }
    })();
    return true;
  }

  if (message.type === 'DISABLE_SIDE_PANEL_FOR_TAB') {
    (async () => {
      try {
        const tabId = Number(message.tabId);
        if (Number.isInteger(tabId) && tabId > 0) {
          await chrome.sidePanel.setOptions({ tabId, enabled: false });
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Erro ao desativar aba.' });
      }
    })();
    return true;
  }

  return false;
});
