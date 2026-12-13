/**
 * Fabrique les icônes de l'application à partir de design/icone/icone-app.svg.
 * Usage : pnpm icones   (à relancer seulement si le dessin change, par exemple avec le futur logo)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

// sharp est livré avec Next.js : aucune dépendance de plus.
type Image = { resize(width: number, height: number): Image; png(options: { compressionLevel: number }): Image; toBuffer(): Promise<Buffer> };
const sharp = createRequire(createRequire(import.meta.url).resolve("next/package.json"))("sharp") as (input: Buffer, options: { density: number }) => Image;

const square = readFileSync("design/icone/icone-app.svg", "utf8");
/** Coins arrondis : les navigateurs affichent cette version telle quelle (ordinateur, onglet). */
const rounded = square.replace('<rect width="512" height="512"', '<rect width="512" height="512" rx="112"');
if (rounded === square) throw new Error("Fond introuvable dans design/icone/icone-app.svg");

const png = (svg: string, size: number) => sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

/** Fichier .ico : un en-tête, puis les images PNG telles quelles. */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

/** Barre d'état d'Android : le système ne garde que la forme, en blanc sur fond transparent. */
const badge = square
  .replace('viewBox="0 0 512 512"', 'viewBox="92 92 328 328"')
  .replace(/<rect[^>]*\/>/, "")
  .replaceAll(/fill="#[0-9A-F]{6}"/gi, 'fill="#FFFFFF"');

async function main() {
  writeFileSync("public/icones/icone-192.png", await png(rounded, 192));
  writeFileSync("public/icones/icone-512.png", await png(rounded, 512));
  writeFileSync("public/icones/badge-96.png", await png(badge, 96));
  // Plein cadre : Android et iPhone arrondissent eux-mêmes.
  writeFileSync("public/icones/icone-masque-192.png", await png(square, 192));
  writeFileSync("public/icones/icone-masque-512.png", await png(square, 512));
  writeFileSync("src/app/apple-icon.png", await png(square, 180));
  writeFileSync("src/app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(rounded, size) })))));
  console.log("Icônes écrites : public/icones/, src/app/apple-icon.png, src/app/favicon.ico");
}

void main();
