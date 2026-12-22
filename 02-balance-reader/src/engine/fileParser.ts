import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { DocumentFormat, DocumentParagraph } from '../types/models';
import { splitIntoParagraphs } from './textProcessor';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedFileResult {
  title: string;
  author?: string;
  format: DocumentFormat;
  paragraphs: DocumentParagraph[];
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
  let pIndex = 0;

  for (const idref of spineIds) {
    const item = manifestMap.get(idref);
    if (!item) continue;

    const chapterPath = resolveRelativePath(opfPath, item.href);
    const chapterZip = zip.file(chapterPath) ?? zip.file(decodeURIComponent(chapterPath));
    if (!chapterZip) continue;

    const htmlText = await chapterZip.async('text');
    const chapterDoc = parser.parseFromString(htmlText, 'text/html');
    const chapterTitle = chapterDoc.querySelector('h1, h2, title')?.textContent?.trim();

    // Remove non-readable elements
    chapterDoc.querySelectorAll('script, style, nav, svg').forEach((el) => el.remove());

    const blocks = chapterDoc.body?.querySelectorAll('h1, h2, h3, h4, p, blockquote, li');
    if (blocks && blocks.length > 0) {
      blocks.forEach((el) => {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text) return;
        const tag = el.tagName.toLowerCase();
        paragraphs.push({
          id: `epub-p-${pIndex}`,
          index: pIndex,
          text,
          isHeading: tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4',
          chapterTitle,
        });
        pIndex += 1;
      });
    } else {
      const fallbackText = chapterDoc.body?.textContent ?? '';
      const parsedFallback = splitIntoParagraphs(fallbackText, 'epub-p', chapterTitle, pIndex);
      paragraphs.push(...parsedFallback);
      pIndex += parsedFallback.length;
    }
  }

  if (paragraphs.length === 0) {
    throw new Error('Não foi possível extrair texto legível deste arquivo EPUB.');
  }

  return { title, author, format: 'epub', paragraphs };
}

interface PdfTextItem {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

async function parsePdfFile(file: File): Promise<ParsedFileResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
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

  const pageBlocks: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items = content.items as PdfTextItem[];

    const lines: Array<{ y: number; text: string }> = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const item of items) {
      const text = item.str ?? '';
      if (!text && !item.hasEOL) continue;

      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      const changedLine = lastY !== null && y !== null && Math.abs(y - lastY) > 4;

      if (changedLine && currentLine.trim()) {
        lines.push({ y: lastY ?? 0, text: currentLine.trim() });
        currentLine = '';
      }

      if (currentLine && text && !currentLine.endsWith(' ') && !text.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += text;

      if (item.hasEOL && currentLine.trim()) {
        lines.push({ y: y ?? lastY ?? 0, text: currentLine.trim() });
        currentLine = '';
        lastY = null;
      } else {
        lastY = y;
      }
    }

    if (currentLine.trim()) {
      lines.push({ y: lastY ?? 0, text: currentLine.trim() });
    }

    // Group lines into paragraphs using vertical spacing
    const paragraphsOnPage: string[] = [];
    let activeParagraph = '';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prevLine = i > 0 ? lines[i - 1] : null;
      const gap = prevLine ? Math.abs(prevLine.y - line.y) : 0;
      const prevEndsSentence = prevLine ? /[.!?:”"»]$/.test(prevLine.text) : false;

      const shouldBreak =
        Boolean(activeParagraph) && (gap > 20 || (gap > 14 && prevEndsSentence));

      if (shouldBreak) {
        paragraphsOnPage.push(activeParagraph.trim());
        activeParagraph = line.text;
      } else if (activeParagraph.endsWith('-')) {
        activeParagraph = `${activeParagraph.slice(0, -1)}${line.text}`;
      } else {
        activeParagraph = activeParagraph ? `${activeParagraph} ${line.text}` : line.text;
      }
    }

    if (activeParagraph.trim()) {
      paragraphsOnPage.push(activeParagraph.trim());
    }

    if (paragraphsOnPage.length > 0) {
      pageBlocks.push(paragraphsOnPage.join('\n\n'));
    }
  }

  const combined = pageBlocks.join('\n\n').trim();
  if (!combined) {
    throw new Error(
      'Este PDF parece ser escaneado (apenas imagens, sem texto selecionável). Experimente converter com OCR ou usar TXT/EPUB.',
    );
  }

  const paragraphs = splitIntoParagraphs(combined, 'pdf-p');
  return { title, author, format: 'pdf', paragraphs };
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
    const paragraphs = splitIntoParagraphs(raw, 'md-p');
    if (paragraphs.length === 0) {
      throw new Error('O arquivo Markdown está vazio.');
    }
    const firstHeading = paragraphs.find((p) => p.isHeading)?.text;
    return {
      title: firstHeading || stripExtension(file.name),
      format: 'md',
      paragraphs,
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
    };
  }

  throw new Error('Formato não suportado. Use arquivos .pdf, .epub, .txt ou .md.');
}
