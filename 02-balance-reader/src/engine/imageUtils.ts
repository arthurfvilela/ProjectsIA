export interface EncodedImage {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
}

function fitDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (width <= maxDimension && height <= maxDimension) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const ratio = Math.min(maxDimension / width, maxDimension / height);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export async function compressBlobToDataUrl(
  blob: Blob,
  maxDimension = 1280,
  quality = 0.84,
): Promise<EncodedImage | null> {
  try {
    const outMime = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      try {
        const target = fitDimensions(bitmap.width, bitmap.height, maxDimension);
        const canvas = document.createElement('canvas');
        canvas.width = target.width;
        canvas.height = target.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        if (outMime === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, target.width, target.height);
        }
        ctx.drawImage(bitmap, 0, 0, target.width, target.height);
        const dataUrl = canvas.toDataURL(outMime, outMime === 'image/jpeg' ? quality : undefined);
        return {
          dataUrl,
          mimeType: outMime,
          width: bitmap.width,
          height: bitmap.height,
        };
      } finally {
        bitmap.close();
      }
    }

    // Fallback using HTMLImageElement
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objectUrl;
      });
      const target = fitDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height, maxDimension);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      if (outMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, target.width, target.height);
      }
      ctx.drawImage(img, 0, 0, target.width, target.height);
      const dataUrl = canvas.toDataURL(outMime, outMime === 'image/jpeg' ? quality : undefined);
      return {
        dataUrl,
        mimeType: outMime,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

export function pdfImageObjectToDataUrl(
  imgObj: unknown,
  maxDimension = 1280,
  quality = 0.84,
): EncodedImage | null {
  try {
    if (!imgObj || typeof imgObj !== 'object') return null;
    const obj = imgObj as {
      bitmap?: ImageBitmap;
      width?: number;
      height?: number;
      data?: Uint8ClampedArray | Uint8Array;
      kind?: number;
    };

    if (obj.bitmap && typeof obj.bitmap.width === 'number' && obj.bitmap.width > 0) {
      const target = fitDimensions(obj.bitmap.width, obj.bitmap.height, maxDimension);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.drawImage(obj.bitmap, 0, 0, target.width, target.height);
      return {
        dataUrl: canvas.toDataURL('image/jpeg', quality),
        mimeType: 'image/jpeg',
        width: obj.bitmap.width,
        height: obj.bitmap.height,
      };
    }

    const width = obj.width ?? 0;
    const height = obj.height ?? 0;
    const raw = obj.data;
    if (!width || !height || !raw || raw.length === 0) return null;

    const pixelCount = width * height;
    const rgba = new Uint8ClampedArray(pixelCount * 4);

    if (raw.length === pixelCount * 4) {
      // RGBA
      rgba.set(raw);
    } else if (raw.length === pixelCount * 3) {
      // RGB
      for (let i = 0, j = 0; i < pixelCount; i += 1, j += 3) {
        rgba[i * 4] = raw[j];
        rgba[i * 4 + 1] = raw[j + 1];
        rgba[i * 4 + 2] = raw[j + 2];
        rgba[i * 4 + 3] = 255;
      }
    } else if (raw.length === pixelCount) {
      // Grayscale
      for (let i = 0; i < pixelCount; i += 1) {
        const v = raw[i];
        rgba[i * 4] = v;
        rgba[i * 4 + 1] = v;
        rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
      }
    } else {
      return null;
    }

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = width;
    srcCanvas.height = height;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return null;
    srcCtx.putImageData(new ImageData(rgba, width, height), 0, 0);

    const target = fitDimensions(width, height, maxDimension);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = target.width;
    outCanvas.height = target.height;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, target.width, target.height);
    outCtx.drawImage(srcCanvas, 0, 0, target.width, target.height);

    return {
      dataUrl: outCanvas.toDataURL('image/jpeg', quality),
      mimeType: 'image/jpeg',
      width,
      height,
    };
  } catch {
    return null;
  }
}

export function cropCanvasRegion(
  canvas: HTMLCanvasElement,
  cssRect: { x: number; y: number; width: number; height: number },
  maxDimension = 1400,
): EncodedImage | null {
  try {
    const clientW = canvas.clientWidth || canvas.width;
    const clientH = canvas.clientHeight || canvas.height;
    if (clientW <= 0 || clientH <= 0) return null;

    const scaleX = canvas.width / clientW;
    const scaleY = canvas.height / clientH;

    const sx = Math.max(0, Math.round(cssRect.x * scaleX));
    const sy = Math.max(0, Math.round(cssRect.y * scaleY));
    const sw = Math.min(canvas.width - sx, Math.round(cssRect.width * scaleX));
    const sh = Math.min(canvas.height - sy, Math.round(cssRect.height * scaleY));
    if (sw < 16 || sh < 16) return null;

    const target = fitDimensions(sw, sh, maxDimension);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = target.width;
    outCanvas.height = target.height;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, target.width, target.height);

    return {
      dataUrl: outCanvas.toDataURL('image/jpeg', 0.9),
      mimeType: 'image/jpeg',
      width: sw,
      height: sh,
    };
  } catch {
    return null;
  }
}

export async function fetchImageUrlToDataUrl(
  url: string,
  maxDimension = 1280,
): Promise<{ dataUrl: string; mimeType: string } | null> {
  if (url.startsWith('data:image/')) {
    const mimeMatch = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    return {
      dataUrl: url,
      mimeType: mimeMatch?.[1] ?? 'image/jpeg',
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });

    const target = fitDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height, maxDimension);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(img, 0, 0, target.width, target.height);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      mimeType: 'image/jpeg',
    };
  } catch {
    return null;
  }
}
