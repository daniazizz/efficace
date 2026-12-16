// Génère les icônes de l'app (à relancer seulement si le logo change).
import sharp from 'sharp';
import fs from 'node:fs';
const svg = (size, pad) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 28 28"><rect width="28" height="28" fill="#4F46E5"/><g transform="translate(14 14) scale(${pad}) translate(-14 -14)"><path d="M8 10h12M8 14h8M8 18h10" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" fill="none"/></g></svg>`);
fs.mkdirSync('public/icons', { recursive: true });
for (const [name, size, pad] of [['apple-touch-icon', 180, 1], ['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-maskable-512', 512, 0.8], ['favicon', 64, 1]])
  fs.writeFileSync(`public/icons/${name}.png`, await sharp(svg(size, pad)).png().toBuffer());
