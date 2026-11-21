// Image « J'y vais » au format story (1080 × 1920), dessinée dans le téléphone : rien n'est envoyé au serveur.
import type { NextMatch } from '../api';

export interface StoryTexts {
  title: string; // « Ik ga naar Madrid! »
  date: string; // « Dinsdag 24 november · 21:00 »
  footer: string; // « Ga mee met de supporters van PSV Eindhoven »
}

const W = 1080;
const H = 1920;

async function loadLogo(url: string | null): Promise<ImageBitmap | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null; // logo indisponible : l'image se fait sans
  }
}

// Coupe le texte en lignes qui tiennent dans la largeur.
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const attempt = line ? `${line} ${word}` : word;
    if (ctx.measureText(attempt).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = attempt;
  }
  if (line) lines.push(line);
  return lines;
}

function drawLogo(ctx: CanvasRenderingContext2D, logo: ImageBitmap | null, name: string, cx: number, cy: number) {
  const size = 220;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.72, 0, Math.PI * 2);
  ctx.fill();
  if (logo) {
    const scale = Math.min(size / logo.width, size / logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 110px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 1).toUpperCase(), cx, cy);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  wrap(ctx, name, 380).forEach((l, i) => ctx.fillText(l, cx, cy + size * 0.8 + i * 48));
}

export async function storyImage(match: NextMatch, texts: StoryTexts): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  // Arabe : le texte se lit de droite à gauche.
  ctx.direction = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1220');
  bg.addColorStop(1, '#16305c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#7fb2ff';
  ctx.font = '700 44px system-ui, sans-serif';
  ctx.fillText('FanTravel', W / 2, 190);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 112px system-ui, sans-serif';
  const titleLines = wrap(ctx, texts.title, W - 140);
  titleLines.forEach((l, i) => ctx.fillText(l, W / 2, 420 + i * 128));
  const afterTitle = 420 + (titleLines.length - 1) * 128;

  ctx.fillStyle = '#c8d3e6';
  ctx.font = '500 50px system-ui, sans-serif';
  ctx.fillText(texts.date, W / 2, afterTitle + 110);

  const [home, away] = await Promise.all([loadLogo(match.home.logoUrl), loadLogo(match.away.logoUrl)]);
  const logosY = afterTitle + 470;
  drawLogo(ctx, home, match.home.name, W * 0.27, logosY);
  drawLogo(ctx, away, match.away.name, W * 0.73, logosY);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('vs', W / 2, logosY);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#9fb0cc';
  ctx.font = '500 40px system-ui, sans-serif';
  ctx.fillText(match.competition.name, W / 2, logosY + 330);

  ctx.fillStyle = '#ffffff';
  ctx.font = '600 46px system-ui, sans-serif';
  wrap(ctx, texts.footer, W - 160).forEach((l, i) => ctx.fillText(l, W / 2, H - 470 + i * 58));
  ctx.fillStyle = '#2f6bff';
  const pillW = 520;
  ctx.beginPath();
  ctx.roundRect((W - pillW) / 2, H - 360, pillW, 110, 55);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 52px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('fantravel.app', W / 2, H - 305);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}
