'use client';

// WATERMARK TEMPORÁRIA — ZEPHYRA (remover arquivo quando o sistema for vendido)

let cachedWatermarkDataUrl: string | null = null;

/**
 * Carrega /watermark-zephyra.jpg e gera um PNG circular com transparência suave (14%)
 * em base64 (data URL), garantindo renderização instantânea e 100% compatível com
 * impressão e geração de PDF em Chrome, Edge, Safari e celulares.
 */
export async function getPdfWatermarkDataUrl(alpha = 0.14): Promise<string> {
  if (typeof window === 'undefined') return '/watermark-zephyra.jpg';
  if (cachedWatermarkDataUrl) return cachedWatermarkDataUrl;

  const fallbackUrl = `${window.location.origin}/watermark-zephyra.jpg`;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao carregar marca d\'água'));
      el.src = fallbackUrl;
    });

    const size = 480;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackUrl;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    ctx.globalAlpha = alpha;
    ctx.drawImage(img, 0, 0, size, size);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/png');
    cachedWatermarkDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return fallbackUrl;
  }
}
