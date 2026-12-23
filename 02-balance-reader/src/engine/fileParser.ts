import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { DocumentChapter, DocumentFormat, DocumentParagraph, StoredImage } from '../types/models';
import { extractChaptersFromParagraphs } from './contextIndex';
import { compressBlobToDataUrl, pdfImageObjectToDataUrl } from './imageUtils';
import { splitIntoParagraphs } from './textProcessor';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedFileResult {
  title: string;
  author?: string;
  format: DocumentFormat;
  paragraphs: DocumentParagraph[];
  chapters: DocumentChapter[];
  originalBuffer?: ArrayBuffer;
  images?: StoredImage[];
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function resolveRelativePath(basePath: string, relativePath: string): string {
  const cleanRelative = relativePath.split('#')[0];
  if (!basePath.includes('/')) return cleanRelative;
  const baseParts = basePath.split('/').slice(0, -1);
  const relParts = cleanRelative.split('/');

  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }
  return baseParts.join('/');
}

async function parseEpubFile(file: File): Promise<ParsedFileResult> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) {
    throw new Error('EPUB inválido: arquivo META-INF/container.xml não encontrado.');
  }

  const containerXml = await containerFile.async('text');
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, 'application/xml');
  const rootfileEl = containerDoc.querySelector('rootfile');
  const opfPath = rootfileEl?.getAttribute('full-path');

  if (!opfPath) {
    throw new Error('EPUB inválido: não foi possível localizar o manifesto OPF.');
  }

  const opfFile = zip.file(opfPath);
  if (!opfFile) {
    throw new Error(`EPUB inválido: arquivo ${opfPath} ausente.`);
  }

  const opfXml = await opfFile.async('text');
  const opfDoc = parser.parseFromString(opfXml, 'application/xml');

  const title =
    opfDoc.querySelector('title')?.textContent?.trim() ||
    opfDoc.getElementsByTagName('dc:title')[0]?.textContent?.trim() ||
    stripExtension(file.name);

  const author =
    opfDoc.querySelector('creator')?.textContent?.trim() ||
    opfDoc.getElementsByTagName('dc:creator')[0]?.textContent?.trim() ||
    undefined;

  const manifestMap = new Map<string, { href: string; mediaType: string }>();
  opfDoc.querySelectorAll('manifest > item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') ?? '';
    if (id && href) {
      manifestMap.set(id, { href: decodeURIComponent(href), mediaType });
    }
  });

  const spineIds: string[] = [];
  opfDoc.querySelectorAll('spine > itemref').forEach((ref) => {
    const idref = ref.getAttribute('idref');
    if (idref) spineIds.push(idref);
  });

  const paragraphs: DocumentParagraph[] = [];
  const chapters: DocumentChapter[] = [];
  const images: StoredImage[] = [];
  let pIndex = 0;
  let imgCounter = 0;
  const MAX_EPUB_IMAGES = 60;

  const guessImageMime = (path: string): string => {
    const ext = path.toLowerCase().split('.').pop() ?? '';
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'svg') return 'image/svg+xml';
    return 'image/jpeg';
  };

  const extractEpubImage = async (
    imgEl: Element,
    chapterPath: string,
    caption?: string,
    chapterTitle?: string,
  ) => {
    if (images.length >= MAX_EPUB_IMAGES) return;
    const rawSrc = imgEl.getAttribute('src') || imgEl.getAttribute('xlink:href');
    if (!rawSrc || rawSrc.startsWith('http://') || rawSrc.startsWith('https://')) return;

    try {
      const resolvedPath = resolveRelativePath(chapterPath, decodeURIComponent(rawSrc));
      const zipImg =
        zip.file(resolvedPath) ?? zip.file(decodeURIComponent(resolvedPath));
      if (!zipImg) return;

      const bytes = await zipImg.async('uint8array');
      const mime = guessImageMime(resolvedPath);
      if (mime === 'image/svg+xml') return;
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: mime });
      const encoded = await compressBlobToDataUrl(blob, 1280, 0.84);
      if (!encoded) return;
      // Skip tiny decorative icons
      if (encoded.width < 48 && encoded.height < 48) return;

      const imageId = `img-${Date.now()}-${imgCounter}`;
      imgCounter += 1;
      images.push({
        id: imageId,
        documentId: '',
        mimeType: encoded.mimeType,
        dataUrl: encoded.dataUrl,
        width: encoded.width,
        height: encoded.height,
      });

      const altText = (caption || imgEl.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
      paragraphs.push({
        id: `epub-img-${pIndex}`,
        index: pIndex,
        text: altText || '[Imagem do documento]',
        chapterTitle,
        imageId,
        imageCaption: altText || undefined,
        imageWidth: encoded.width,
        imageHeight: encoded.height,
      });
      pIndex += 1;
    } catch {
      // Never abort EPUB import on a single broken image
    }
  };

  for (const idref of spineIds) {
    const item = manifestMap.get(idref);
    if (!item) continue;

    const chapterPath = resolveRelativePath(opfPath, item.href);
    const chapterZip = zip.file(chapterPath) ?? zip.file(decodeURIComponent(chapterPath));
    if (!chapterZip) continue;

    const htmlText = await chapterZip.async('text');
    const chapterDoc = parser.parseFromString(htmlText, 'text/html');
    const chapterTitle = chapterDoc.querySelector('h1, h2, title')?.textContent?.trim();
    const startPIndex = pIndex;

    chapterDoc.querySelectorAll('script, style, nav').forEach((el) => el.remove());

    const blocks = chapterDoc.body?.querySelectorAll('h1, h2, h3, h4, p, blockquote, li, figure, img');
    if (blocks && blocks.length > 0) {
      for (const el of Array.from(blocks)) {
        const tag = el.tagName.toLowerCase();
        // Avoid duplicating elements nested inside a <figure> already handled
        if (tag === 'img' && el.closest('figure')) continue;
        if (tag === 'p' && el.closest('figure')) continue;

        if (tag === 'figure') {
          const figImg = el.querySelector('img');
          const figCaption = el.querySelector('figcaption')?.textContent?.trim();
          if (figImg) {
            await extractEpubImage(figImg, chapterPath, figCaption, chapterTitle);
          }
          continue;
        }

        if (tag === 'img') {
          await extractEpubImage(el, chapterPath, undefined, chapterTitle);
          continue;
        }

        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        paragraphs.push({
          id: `epub-p-${pIndex}`,
          index: pIndex,
          text,
          isHeading: tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4',
          chapterTitle,
        });
        pIndex += 1;
      }
    } else {
      const fallbackText = chapterDoc.body?.textContent ?? '';
      const parsedFallback = splitIntoParagraphs(fallbackText, 'epub-p', chapterTitle, pIndex);
      paragraphs.push(...parsedFallback);
      pIndex += parsedFallback.length;
    }

    if (pIndex > startPIndex && chapterTitle) {
      chapters.push({
        id: `epub-ch-${startPIndex}`,
        title: chapterTitle.length > 76 ? `${chapterTitle.slice(0, 75).trimEnd()}…` : chapterTitle,
        paragraphIndex: startPIndex,
        level: 1,
      });
    }
  }

  if (paragraphs.length === 0) {
    throw new Error('Não foi possível extrair texto legível deste arquivo EPUB.');
  }

  return {
    title,
    author,
    format: 'epub',
    paragraphs,
    chapters: chapters.length > 0 ? chapters : extractChaptersFromParagraphs(paragraphs),
    images,
  };
}

interface PdfTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

interface PdfRun {
  text: string;
  x: number;
  right: number;
  y: number;
  fontSize: number;
}

interface PdfLine {
  y: number;
  x: number;
  fontSize: number;
  text: string;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function groupRunsIntoLines(runs: PdfRun[]): PdfLine[] {
  if (runs.length === 0) return [];
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);
  const rawLines: PdfRun[][] = [];

  for (const run of sorted) {
    const lastLine = rawLines[rawLines.length - 1];
    if (!lastLine) {
      rawLines.push([run]);
      continue;
    }
    const lineY = lastLine[0].y;
    const tol = Math.max(3, Math.max(lastLine[0].fontSize, run.fontSize) * 0.45);
    if (Math.abs(run.y - lineY) <= tol) {
      lastLine.push(run);
    } else {
      rawLines.push([run]);
    }
  }

  return rawLines
    .map((group) => {
      group.sort((a, b) => a.x - b.x);
      let text = '';
      let prevRight: number | null = null;
      const fontSizes: number[] = [];

      for (const r of group) {
        const piece = r.text;
        if (!piece) continue;
        fontSizes.push(r.fontSize);

        if (prevRight !== null) {
          const gap = r.x - prevRight;
          const needsSpace = gap > r.fontSize * 0.18 && !text.endsWith(' ') && !piece.startsWith(' ');
          if (needsSpace) text += ' ';
        }
        text += piece;
        prevRight = Math.max(r.right, r.x + Math.max(0, r.fontSize * piece.length * 0.35));
      }

      return {
        y: group[0].y,
        x: group[0].x,
        fontSize: median(fontSizes) || group[0].fontSize || 11,
        text: text.replace(/\s+/g, ' ').trim(),
      };
    })
    .filter((line) => line.text.length > 0);
}

function splitTwoColumns(runs: PdfRun[], pageWidth: number): { left: PdfRun[]; right: PdfRun[]; isTwoCol: boolean } {
  if (runs.length < 20 || pageWidth <= 0) {
    return { left: runs, right: [], isTwoCol: false };
  }

  const center = pageWidth * 0.5;
  const bandMin = pageWidth * 0.42;
  const bandMax = pageWidth * 0.58;

  const leftRuns: PdfRun[] = [];
  const rightRuns: PdfRun[] = [];
  let crossingCenter = 0;

  for (const r of runs) {
    const mid = (r.x + r.right) / 2;
    if (r.x < bandMin && r.right > bandMax) {
      crossingCenter += 1;
    } else if (mid < center) {
      leftRuns.push(r);
    } else {
      rightRuns.push(r);
    }
  }

  // Must have balanced populations and very few wide lines crossing center
  if (leftRuns.length < 8 || rightRuns.length < 8 || crossingCenter > runs.length * 0.08) {
    return { left: runs, right: [], isTwoCol: false };
  }

  // Verify at least 4 distinct vertical rows contain text on both sides
  const leftRows = new Set(leftRuns.map((r) => Math.round(r.y / 12)));
  const rightRows = new Set(rightRuns.map((r) => Math.round(r.y / 12)));
  let sharedRows = 0;
  leftRows.forEach((row) => {
    if (rightRows.has(row) || rightRows.has(row - 1) || rightRows.has(row + 1)) {
      sharedRows += 1;
    }
  });

  if (sharedRows < 4) {
    return { left: runs, right: [], isTwoCol: false };
  }

  return { left: leftRuns, right: rightRuns, isTwoCol: true };
}

function isPageNumberLine(text: string): boolean {
  const clean = text.trim();
  return /^(\d{1,5}|-\s*\d{1,5}\s*-|p[aá]g(?:ina)?\.?\s*\d{1,5})$/i.test(clean);
}

async function parsePdfFile(file: File): Promise<ParsedFileResult> {
  const rawBuffer = await file.arrayBuffer();
  // Preserve an independent copy before PDF.js worker transfers/detaches its buffer
  const preservedBuffer = rawBuffer.slice(0);

  const loadingTask = pdfjsLib.getDocument({ data: rawBuffer });
  const pdf = await loadingTask.promise;

  let title = stripExtension(file.name);
  let author: string | undefined;

  try {
    const metadata = await pdf.getMetadata();
    const info = metadata?.info as Record<string, unknown> | undefined;
    if (info && typeof info.Title === 'string' && info.Title.trim().length > 1) {
      title = info.Title.trim();
    }
    if (info && typeof info.Author === 'string' && info.Author.trim().length > 1) {
      author = info.Author.trim();
    }
  } catch {
    // Ignore metadata read issues
  }

  const allPageLines: Array<{
    pageNum: number;
    pageHeight: number;
    lines: PdfLine[];
    images: Array<{ imageId: string; width: number; height: number }>;
  }> = [];
  const extractedImages: StoredImage[] = [];
  const MAX_PDF_IMAGES = 40;
  let pdfImgCounter = 0;
  const globalFontSizes: number[] = [];
  const edgeLineCounts = new Map<string, number>();

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items as PdfTextItem[];

    const runs: PdfRun[] = [];
    for (const item of items) {
      const text = (item.str ?? '').replace(/\u00a0/g, ' ');
      if (!text.trim()) continue;
      const tr = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
      const fontSize = Math.max(6, Math.hypot(tr[0] || 0, tr[1] || 0) || Math.abs(tr[3] || 0) || item.height || 11);
      const x = tr[4] || 0;
      const y = tr[5] || 0;
      const width = item.width && item.width > 0 ? item.width : text.length * fontSize * 0.45;
      runs.push({ text, x, right: x + width, y, fontSize });
      globalFontSizes.push(fontSize);
    }

    const colSplit = splitTwoColumns(runs, viewport.width);
    const pageLines = colSplit.isTwoCol
      ? [...groupRunsIntoLines(colSplit.left), ...groupRunsIntoLines(colSplit.right)]
      : groupRunsIntoLines(runs);

    // Extract embedded raster images from this page (isolated so failures never break text)
    const pageImages: Array<{ imageId: string; width: number; height: number }> = [];
    if (extractedImages.length < MAX_PDF_IMAGES) {
      try {
        const opList = await page.getOperatorList();
        const seenObjNames = new Set<string>();
        for (let i = 0; i < opList.fnArray.length && extractedImages.length < MAX_PDF_IMAGES; i += 1) {
          const fn = opList.fnArray[i];
          if (fn === pdfjsLib.OPS.paintImageXObject || fn === pdfjsLib.OPS.paintInlineImageXObject) {
            const arg = opList.argsArray[i]?.[0];
            let imgObj: unknown = null;
            if (typeof arg === 'string') {
              if (seenObjNames.has(arg)) continue;
              seenObjNames.add(arg);
              if (page.objs.has(arg)) {
                imgObj = page.objs.get(arg);
              }
            } else if (fn === pdfjsLib.OPS.paintInlineImageXObject) {
              imgObj = arg;
            }
            if (!imgObj) continue;
            const encoded = pdfImageObjectToDataUrl(imgObj, 1280, 0.84);
            if (!encoded) continue;
            // Filter out tiny decorative lines/logos
            if (encoded.width < 70 || encoded.height < 70) continue;

            const imageId = `pdf-img-${Date.now()}-${pdfImgCounter}`;
            pdfImgCounter += 1;
            extractedImages.push({
              id: imageId,
              documentId: '',
              mimeType: encoded.mimeType,
              dataUrl: encoded.dataUrl,
              width: encoded.width,
              height: encoded.height,
            });
            pageImages.push({ imageId, width: encoded.width, height: encoded.height });
          }
        }
      } catch {
        // Ignore image extraction errors on exotic PDFs
      }
    }

    // Track repeated header/footer candidates
    if (pdf.numPages >= 3) {
      const seenOnPage = new Set<string>();
      for (const line of pageLines) {
        const isTopOrBottom = line.y > viewport.height * 0.91 || line.y < viewport.height * 0.09;
        if (!isTopOrBottom) continue;
        const key = line.text.toLowerCase();
        if (!seenOnPage.has(key)) {
          seenOnPage.add(key);
          edgeLineCounts.set(key, (edgeLineCounts.get(key) ?? 0) + 1);
        }
      }
    }

    allPageLines.push({ pageNum, pageHeight: viewport.height, lines: pageLines, images: pageImages });
  }

  const bodyFontSize = median(globalFontSizes) || 11;
  const repeatThreshold = Math.max(2, Math.ceil(pdf.numPages * 0.3));

  const paragraphs: DocumentParagraph[] = [];
  let pIndex = 0;

  for (const { pageNum, pageHeight, lines, images: pageImages } of allPageLines) {
    const cleanLines = lines.filter((line) => {
      if (pdf.numPages >= 3) {
        const isEdge = line.y > pageHeight * 0.91 || line.y < pageHeight * 0.09;
        if (isEdge) {
          if (isPageNumberLine(line.text)) return false;
          if ((edgeLineCounts.get(line.text.toLowerCase()) ?? 0) >= repeatThreshold) return false;
        }
      } else if (isPageNumberLine(line.text) && line.y < pageHeight * 0.09) {
        return false;
      }
      return true;
    });

    if (cleanLines.length === 0) continue;

    // Estimate median line step within this page
    const gaps: number[] = [];
    for (let i = 1; i < cleanLines.length; i += 1) {
      const diff = cleanLines[i - 1].y - cleanLines[i].y;
      if (diff > 2 && diff < bodyFontSize * 3.5) {
        gaps.push(diff);
      }
    }
    const medianLineStep = median(gaps) || bodyFontSize * 1.25;

    let activeText = '';
    let activeIsHeading = false;

    const flush = () => {
      const trimmed = activeText.replace(/\s+/g, ' ').trim();
      if (!trimmed) {
        activeText = '';
        activeIsHeading = false;
        return;
      }

      // Stitch cross-page broken sentences smoothly
      const prev = paragraphs[paragraphs.length - 1];
      if (
        prev &&
        !prev.isHeading &&
        !activeIsHeading &&
        !/[.!?:”"»)]$/.test(prev.text) &&
        /^[a-záéíóúâêôãõçñ]/.test(trimmed)
      ) {
        if (prev.text.endsWith('-')) {
          prev.text = `${prev.text.slice(0, -1)}${trimmed}`;
        } else {
          prev.text = `${prev.text} ${trimmed}`;
        }
      } else {
        paragraphs.push({
          id: `pdf-p-${pIndex}`,
          index: pIndex,
          text: trimmed,
          isHeading: activeIsHeading,
        });
        pIndex += 1;
      }

      activeText = '';
      activeIsHeading = false;
    };

    for (let i = 0; i < cleanLines.length; i += 1) {
      const line = cleanLines[i];
      const prevLine = i > 0 ? cleanLines[i - 1] : null;
      const lineIsHeading = line.fontSize >= bodyFontSize * 1.18 && line.text.length <= 110;
      const gap = prevLine ? Math.abs(prevLine.y - line.y) : 0;
      const jumpedColumn = prevLine ? line.y > prevLine.y + medianLineStep * 1.5 : false;
      const prevEndedSentence = prevLine ? /[.!?:”"»]$/.test(prevLine.text) : false;

      const shouldBreak =
        Boolean(activeText) &&
        (jumpedColumn ||
          lineIsHeading !== activeIsHeading ||
          gap > medianLineStep * 1.38 ||
          (gap > medianLineStep * 1.15 && prevEndedSentence));

      if (shouldBreak) {
        flush();
      }

      if (!activeText) {
        activeText = line.text;
        activeIsHeading = lineIsHeading;
      } else if (activeText.endsWith('-') && /^\p{Ll}/u.test(line.text)) {
        activeText = `${activeText.slice(0, -1)}${line.text}`;
      } else {
        activeText = `${activeText} ${line.text}`;
      }
    }

    flush();

    // Append embedded images extracted from this PDF page
    for (const img of pageImages) {
      paragraphs.push({
        id: `pdf-img-p-${pIndex}`,
        index: pIndex,
        text: `Figura da página ${pageNum}`,
        imageId: img.imageId,
        imageCaption: `Figura da página ${pageNum}`,
        imageWidth: img.width,
        imageHeight: img.height,
      });
      pIndex += 1;
    }
  }

  if (paragraphs.length === 0) {
    throw new Error(
      'Este PDF parece ser escaneado (apenas imagens, sem texto selecionável). Experimente converter com OCR ou usar TXT/EPUB.',
    );
  }

  return {
    title,
    author,
    format: 'pdf',
    paragraphs,
    chapters: extractChaptersFromParagraphs(paragraphs),
    originalBuffer: preservedBuffer,
    images: extractedImages,
  };
}

function parseMarkdownWithImages(raw: string): DocumentParagraph[] {
  const baseParagraphs = splitIntoParagraphs(raw, 'md-p');
  const result: DocumentParagraph[] = [];
  let idx = 0;

  for (const p of baseParagraphs) {
    const imgMatch = p.text.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)$/);
    if (imgMatch) {
      const alt = imgMatch[1].trim();
      result.push({
        id: `md-img-${idx}`,
        index: idx,
        text: alt || '[Imagem]',
        imageUrl: imgMatch[2],
        imageCaption: alt || undefined,
      });
    } else {
      result.push({ ...p, index: idx });
    }
    idx += 1;
  }

  return result;
}

export async function parseUploadedFile(file: File): Promise<ParsedFileResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.epub')) {
    return parseEpubFile(file);
  }

  if (lower.endsWith('.pdf')) {
    return parsePdfFile(file);
  }

  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    const raw = await file.text();
    const paragraphs = parseMarkdownWithImages(raw);
    if (paragraphs.length === 0) {
      throw new Error('O arquivo Markdown está vazio.');
    }
    const firstHeading = paragraphs.find((p) => p.isHeading)?.text;
    return {
      title: firstHeading || stripExtension(file.name),
      format: 'md',
      paragraphs,
      chapters: extractChaptersFromParagraphs(paragraphs),
    };
  }

  if (lower.endsWith('.txt') || file.type.startsWith('text/')) {
    const raw = await file.text();
    const paragraphs = splitIntoParagraphs(raw, 'txt-p');
    if (paragraphs.length === 0) {
      throw new Error('O arquivo de texto está vazio.');
    }
    return {
      title: stripExtension(file.name),
      format: 'txt',
      paragraphs,
      chapters: extractChaptersFromParagraphs(paragraphs),
    };
  }

  throw new Error('Formato não suportado. Use arquivos .pdf, .epub, .txt ou .md.');
}
