// Régénère les PNG de marque (logo et bannière) à partir des SVG de assets/.
// Usage : node scripts/render-brand.mjs (depuis la racine du projet, après npm install).
import sharp from 'sharp';
import fs from 'node:fs';

fs.mkdirSync('assets', { recursive: true });

await sharp('assets/logo.svg', { density: 96 })
  .resize(512, 512)
  .png({ compressionLevel: 9 })
  .toFile('assets/logo.png');

await sharp('assets/banner.svg', { density: 72 })
  .resize(1280, 640)
  .png({ compressionLevel: 9 })
  .toFile('assets/banner.png');

// Logo 128 px pour usages légers (docs, listes).
await sharp('assets/logo.svg', { density: 96 })
  .resize(128, 128)
  .png({ compressionLevel: 9 })
  .toFile('assets/logo-128.png');

for (const f of ['assets/logo.svg', 'assets/logo.png', 'assets/logo-128.png', 'assets/banner.svg', 'assets/banner.png']) {
  const st = fs.statSync(f);
  console.log(f, st.size, 'octets');
}
const meta = await sharp('assets/banner.png').metadata();
console.log('banner', meta.width, 'x', meta.height, meta.format);
const meta2 = await sharp('assets/logo.png').metadata();
console.log('logo', meta2.width, 'x', meta2.height, meta2.format);
