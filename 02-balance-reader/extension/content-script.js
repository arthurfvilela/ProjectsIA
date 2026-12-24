// BalanceReader Lightweight Content Script
// Reads user selections and main article text on demand without altering page styles.

(function () {
  if (globalThis.__brContentScriptLoaded) return;
  globalThis.__brContentScriptLoaded = true;

  function extractSentenceAroundSelection(sel) {
    try {
      const anchorEl =
        sel.anchorNode?.nodeType === Node.ELEMENT_NODE
          ? sel.anchorNode
          : sel.anchorNode?.parentElement;
      const block = anchorEl?.closest?.('p, li, blockquote, h1, h2, h3, h4, td, dd') || anchorEl;
      const raw = (block?.innerText || sel.toString() || '').replace(/\s+/g, ' ').trim();
      return raw.slice(0, 600);
    } catch {
      return sel.toString().trim();
    }
  }

  function handleSelectionEvent() {
    try {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const term = sel.toString().replace(/\s+/g, ' ').trim();
      if (!term || term.length < 2 || term.length > 120) return;
      const wordCount = term.split(/\s+/).length;
      if (wordCount > 12) return;

      const sentence = extractSentenceAroundSelection(sel);
      chrome.runtime.sendMessage(
        {
          type: 'PAGE_SELECTION',
          payload: {
            term,
            sentence,
            pageTitle: document.title || location.hostname,
            pageUrl: location.href,
          },
        },
        () => {
          // Ignore "receiving end does not exist" when side panel is closed
          void chrome.runtime.lastError;
        },
      );
    } catch {
      // Safe no-op
    }
  }

  document.addEventListener('mouseup', handleSelectionEvent, { passive: true });
  document.addEventListener('dblclick', handleSelectionEvent, { passive: true });

  function extractMainContent() {
    const candidate =
      document.querySelector('article') ||
      document.querySelector('main') ||
      document.querySelector('[role="main"]');
    const candidateLen = (candidate?.innerText || '').trim().length;
    const root = candidate && candidateLen >= 200 ? candidate : document.body;

    const paragraphs = [];
    const seen = new Set();

    const blocks = root.querySelectorAll('h1, h2, h3, h4, p, blockquote, li, pre, td, dd');
    for (const el of blocks) {
      if (el.closest('nav, header, footer, script, style, aside, noscript')) continue;
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length < 20 && !/^h[1-4]$/i.test(el.tagName)) continue;
      if (text.length < 3) continue;
      if (seen.has(text)) continue;
      seen.add(text);
      paragraphs.push({
        text: text.slice(0, 1400),
        isHeading: /^h[1-4]$/i.test(el.tagName),
      });
      if (paragraphs.length >= 180) break;
    }

    // Fallback for SPAs, React/Notion/GitHub apps or non-semantic HTML pages
    const totalChars = paragraphs.reduce((acc, p) => acc + p.text.length, 0);
    if (paragraphs.length < 3 || totalChars < 200) {
      const rawText = (root?.innerText || document.body?.innerText || '').trim();
      const lines = rawText.split(/\n+/);
      for (const line of lines) {
        const clean = line.replace(/\s+/g, ' ').trim();
        if (clean.length < 12) continue;
        if (seen.has(clean)) continue;
        seen.add(clean);
        paragraphs.push({
          text: clean.slice(0, 1400),
          isHeading: clean.length <= 70 && !/[.!?,;:]$/.test(clean),
        });
        if (paragraphs.length >= 180) break;
      }
    }

    const images = [];
    const imgEls = root.querySelectorAll('img');
    for (const img of imgEls) {
      if (img.naturalWidth < 120 || img.naturalHeight < 80) continue;
      if (!img.currentSrc && !img.src) continue;
      images.push({
        url: img.currentSrc || img.src,
        alt: (img.alt || '').trim().slice(0, 160),
      });
      if (images.length >= 12) break;
    }

    return {
      title: (document.title || location.hostname).trim(),
      url: location.href,
      paragraphs,
      images,
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'EXTRACT_PAGE_CONTENT') {
      sendResponse({ ok: true, data: extractMainContent() });
      return false;
    }
    return false;
  });
})();
