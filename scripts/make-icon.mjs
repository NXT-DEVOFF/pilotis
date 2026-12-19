// Génère l'icône monochrome Pilotis (SVG -> PNG -> ICO multi-résolutions)
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import fs from 'node:fs';
import path from 'node:path';

const buildDir = path.resolve('build');
fs.mkdirSync(buildDir, { recursive: true });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#d9d9d6"/>
    </linearGradient>
  </defs>
  <rect x="44" y="44" width="936" height="936" rx="236" fill="#0b0b0c"/>
  <rect x="44" y="44" width="936" height="936" rx="236" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="10"/>
  <!-- Trois pilotis de hauteurs croissantes -->
  <rect x="252" y="572" width="132" height="252" rx="66" fill="url(#bar)" opacity="0.52"/>
  <rect x="446" y="442" width="132" height="382" rx="66" fill="url(#bar)" opacity="0.78"/>
  <rect x="640" y="312" width="132" height="512" rx="66" fill="url(#bar)"/>
  <!-- Point d'équilibre -->
  <circle cx="706" cy="228" r="56" fill="#ffffff"/>
  <circle cx="706" cy="228" r="56" fill="none" stroke="#0b0b0c" stroke-opacity="0.14" stroke-width="6"/>
</svg>`;

const svgPath = path.join(buildDir, 'icon.svg');
fs.writeFileSync(svgPath, svg, 'utf8');

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngPaths = [];
for (const size of sizes) {
  const out = path.join(buildDir, `icon-${size}.png`);
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(out);
  pngPaths.push(out);
}
await sharp(Buffer.from(svg)).resize(512, 512).png().toFile(path.join(buildDir, 'icon.png'));
const icoBuffer = await pngToIco(pngPaths);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
console.log('Icônes générées dans build/');
