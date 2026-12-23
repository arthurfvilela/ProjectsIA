import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getFileBlob } from '../storage/db';
import type { ReaderDocument } from '../types/models';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfTextOverlayItem {
  id: string;
  word: string;
  sentence: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PdfOriginalViewerProps {
  doc: ReaderDocument;
  onSelectWord: (word: string, sentence: string, pageNum: number, el: HTMLElement) => void;
}

export function PdfOriginalViewer({ doc, onSelectWord }: PdfOriginalViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.15);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [wordOverlays, setWordOverlays] = useState<PdfTextOverlayItem[]>([]);

  useEffect(() => {
    let active = true;
    let loadedPdf: pdfjsLib.PDFDocumentProxy | null = null;

    setLoading(true);
    setError(null);
    setPdfDoc(null);

    getFileBlob(doc.id)
      .then(async (blob) => {
        if (!active) return;
        if (!blob) {
          setError('O arquivo PDF original não está salvo neste aparelho. Reimporte o PDF para visualizar fielmente.');
          setLoading(false);
          return;
        }
        const task = pdfjsLib.getDocument({ data: blob.buffer.slice(0) });
        const pdf = await task.promise;
        if (!active) {
          await pdf.destroy();
          return;
        }
        loadedPdf = pdf;
        setPdfDoc(pdf);
        setNumPages(pdf.numPages);
        const estimatedPage = Math.max(
          1,
          Math.min(pdf.numPages, Math.round((doc.progressPercent / 100) * pdf.numPages) || 1),
        );
        setPageNumber(estimatedPage);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError('Não foi possível abrir a renderização original deste PDF.');
        setLoading(false);
      });

    return () => {
      active = false;
      if (loadedPdf) {
        void loadedPdf.destroy();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    const renderPage = async () => {
      const page = await pdfDoc.getPage(pageNumber);
      if (cancelled || !canvasRef.current) return;

      const containerWidth = containerRef.current?.clientWidth
        ? Math.max(300, containerRef.current.clientWidth - 28)
        : 760;
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.min(containerWidth / baseViewport.width, 1.8);
      const effectiveScale = Math.max(0.6, fitScale * scale);
      const viewport = page.getViewport({ scale: effectiveScale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      setPageSize({ width: viewport.width, height: viewport.height });

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTask = page.render({ canvasContext: ctx, viewport });
      await renderTask.promise;
      if (cancelled) return;

      // Build clickable word hit-boxes aligned over rendered PDF text
      const content = await page.getTextContent();
      if (cancelled) return;

      const fullPageText = (content.items as Array<{ str?: string }>)
        .map((it) => it.str ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      const overlays: PdfTextOverlayItem[] = [];
      let itemIdx = 0;

      for (const rawItem of content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>) {
        const text = rawItem.str ?? '';
        if (!text.trim() || !rawItem.transform) continue;

        const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
        const fontHeight = Math.max(10, Math.hypot(tx[2], tx[3]) || (rawItem.height ?? 12) * effectiveScale);
        const totalWidth = Math.max(8, (rawItem.width ?? text.length * 6) * effectiveScale);
        const itemLeft = tx[4];
        const itemTop = tx[5] - fontHeight * 0.85;

        const regex = /\p{L}[\p{L}\p{M}'’-]*/gu;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(text)) !== null) {
          const word = match[0];
          const startRatio = match.index / Math.max(text.length, 1);
          const lenRatio = word.length / Math.max(text.length, 1);

          // Grab local sentence snippet from page text
          const wordPos = fullPageText.toLowerCase().indexOf(word.toLowerCase());
          const sentence =
            wordPos >= 0
              ? fullPageText.slice(Math.max(0, wordPos - 100), Math.min(fullPageText.length, wordPos + 140)).trim()
              : fullPageText.slice(0, 220);

          overlays.push({
            id: `p${pageNumber}-i${itemIdx}-${match.index}`,
            word,
            sentence,
            left: itemLeft + totalWidth * startRatio,
            top: itemTop,
            width: Math.max(10, totalWidth * lenRatio),
            height: fontHeight * 1.15,
          });
        }
        itemIdx += 1;
      }

      setWordOverlays(overlays);
    };

    void renderPage().catch(() => {
      // Ignore canceled render tasks
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, scale]);

  if (loading) {
    return (
      <div className="empty-state" style={{ margin: '32px auto', maxWidth: 460 }}>
        <Loader2 size={24} className="spin" />
        <p style={{ margin: 0 }}>Carregando páginas originais do PDF...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert-banner alert-info" style={{ maxWidth: 640, margin: '24px auto' }}>
        {error}
      </div>
    );
  }

  return (
    <div className="pdf-viewer-shell" ref={containerRef}>
      <div className="pdf-controls-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={15} /> Anterior
          </button>
          <span className="pdf-page-indicator">
            Página{' '}
            <input
              type="number"
              className="pdf-page-input"
              min={1}
              max={numPages}
              value={pageNumber}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val)) setPageNumber(Math.max(1, Math.min(numPages, val)));
              }}
            />{' '}
            de {numPages}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={pageNumber >= numPages}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
          >
            Próxima <ChevronRight size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="btn-icon"
            title="Diminuir zoom"
            onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
          >
            <ZoomOut size={16} />
          </button>
          <span className="reader-progress-chip">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            className="btn-icon"
            title="Aumentar zoom"
            onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
          >
            <ZoomIn size={16} />
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setScale(1.0)}>
            Ajustar
          </button>
        </div>
      </div>

      <p className="field-hint" style={{ textAlign: 'center', margin: 0 }}>
        Layout original preservado — toque em qualquer palavra da página para consultar contexto e IA.
      </p>

      <div className="pdf-page-scroll">
        <div
          className="pdf-page-stage"
          style={{ width: `${pageSize.width}px`, height: `${pageSize.height}px` }}
        >
          <canvas ref={canvasRef} className="pdf-canvas" />
          <div className="pdf-text-layer" aria-label="Palavras clicáveis da página PDF">
            {wordOverlays.map((ov) => (
              <button
                key={ov.id}
                type="button"
                className="pdf-word-hit"
                title={ov.word}
                aria-label={`Consultar ${ov.word}`}
                style={{
                  left: `${ov.left}px`,
                  top: `${ov.top}px`,
                  width: `${ov.width}px`,
                  height: `${ov.height}px`,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectWord(ov.word, ov.sentence, pageNumber, e.currentTarget);
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
