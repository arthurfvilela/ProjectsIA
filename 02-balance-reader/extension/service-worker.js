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
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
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

// Ensure click behavior stays active after service worker restarts
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === CLEAR_BADGE_ALARM) {
    await chrome.action.setBadgeText({ text: '' });
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.windowId) return;

  if (info.menuItemId === MENU_OPEN_PDF) {
    const candidate = info.linkUrl || info.pageUrl || tab.url || '';
    const targetUrl = isPdfLikeUrl(candidate)
      ? chrome.runtime.getURL(`reader.html?pdf=${encodeURIComponent(candidate)}`)
      : chrome.runtime.getURL('reader.html');
    await chrome.tabs.create({ url: targetUrl });
    await flashBadge('PDF');
    return;
  }

  if (info.menuItemId === MENU_EXPLAIN && info.selectionText) {
    await chrome.storage.session.set({
      pendingAction: {
        kind: 'selection',
        term: info.selectionText.trim().slice(0, 120),
        sentence: info.selectionText.trim(),
        pageTitle: tab.title || 'Página Web',
        pageUrl: info.pageUrl || tab.url || '',
        timestamp: Date.now(),
      },
    });
    await chrome.sidePanel.open({ windowId: tab.windowId });
    try {
      await chrome.runtime.sendMessage({ type: 'PENDING_ACTION_UPDATED' });
    } catch {
      // Side panel may still be mounting and will read chrome.storage.session directly
    }
    await flashBadge('✓');
    return;
  }

  if (info.menuItemId === MENU_IMAGE && info.srcUrl) {
    await chrome.storage.session.set({
      pendingAction: {
        kind: 'image',
        imageUrl: info.srcUrl,
        pageTitle: tab.title || 'Página Web',
        pageUrl: info.pageUrl || tab.url || '',
        timestamp: Date.now(),
      },
    });
    await chrome.sidePanel.open({ windowId: tab.windowId });
    try {
      await chrome.runtime.sendMessage({ type: 'PENDING_ACTION_UPDATED' });
    } catch {
      // Side panel may still be mounting
    }
    await flashBadge('IA');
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

  return false;
});
