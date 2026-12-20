/** かんたん登録で送る画像の上限（サーバーと同じ）と、縮める大きさ */
export const IMAGE_LIMITS = { bytes: 2 * 1024 * 1024, longEdge: 1600, sourceBytes: 25 * 1024 * 1024 } as const;

/** 元の画像が大きすぎる（スマホで縮める前に読み込むとメモリが足りなくなるおそれ） */
export class SourceTooLarge extends Error {}

/** 長辺を max 以下にした大きさ（小さい画像は広げない） */
export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

async function load(file: Blob): Promise<{ draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; w: number; h: number; close: () => void }> {
  // 写真の向き（EXIF）を反映して読む
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h), w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      // 古いブラウザは下の方法で読む
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/**
 * スクリーンショットを長辺 1,600px 以下の JPEG に縮め、2MB 以下の data URL にする。
 * 2MB を超えるときは画質、それでも足りなければ大きさを下げてやり直す。読めない画像は例外
 */
export async function shrinkImage(file: Blob): Promise<string> {
  if (file.size > IMAGE_LIMITS.sourceBytes) throw new SourceTooLarge();
  const src = await load(file);
  try {
    for (const edge of [IMAGE_LIMITS.longEdge, 1200, 900]) {
      const { w, h } = fitSize(src.w, src.h, edge);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.fillStyle = '#fff'; // 透明な PNG の背景を白にする（JPEG は透明を持てない）
      ctx.fillRect(0, 0, w, h);
      src.draw(ctx, w, h);
      try {
        for (const q of [0.85, 0.7, 0.55]) {
          const blob = await toBlob(canvas, q);
          if (blob && blob.size <= IMAGE_LIMITS.bytes) return await toDataUrl(blob);
        }
      } finally {
        // 縮めた画像の領域をすぐに手放す（スマホのメモリのため）
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    throw new Error('too_large');
  } finally {
    src.close();
  }
}
