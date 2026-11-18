// Prépare une photo avant envoi : 1600 px max sur le grand côté, WebP (ou JPEG si le
// navigateur ne sait pas encoder en WebP, comme Safari), sous 2 Mo.
// Effet utile : redessiner l'image retire ses métadonnées EXIF (dont la position GPS).
const MAX_SIDE = 1600;
const MAX_BYTES = 2 * 1024 * 1024;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible'));
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let blob = await toBlob(canvas, 'image/webp', 0.8);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', 0.82);
    if (blob && blob.size > MAX_BYTES) blob = await toBlob(canvas, 'image/jpeg', 0.6);
    if (!blob || blob.size > MAX_BYTES) throw new Error('Image trop lourde');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
