// Build-time asset pipeline for the PWA:
//  - compresses menu photos into small WebP files (public/menu-images/<item-id>.webp)
//  - generates PWA icons from the BEEHIVE logo (public/icons/*)
//  - optimizes public/assets/logo.png and prunes unused large photos from public/assets
// Run: node scripts/prepare-assets.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const srcAssets = path.join(frontendRoot, 'src', 'assets');
const publicDir = path.join(frontendRoot, 'public');
const menuOutDir = path.join(publicDir, 'menu-images');
const iconsOutDir = path.join(publicDir, 'icons');

const MENU_IMAGES = {
  'menu-bacon-pepperoni-1766851877797': 'pizza/Bacon Pepperoni.jpg',
  'menu-beef-wagon-1766851877968': 'pizza/beef wagon.jpg',
  'menu-creamy-spinach-1766851877973': 'pizza/Creamy Spinach.jpg',
  'menu-ham--cheese-hawaiian-1766851877979': 'pizza/Ham & Cheese Hawaiian.jpg',
  'menu-beef-burger-1766851877984': 'appetizer/Beef Burger.jpg',
  'menu-chicken-burger-1766851877992': 'appetizer/Chicken Burger.jpg',
  'menu-burger-w-fries-1766851877998': 'appetizer/Burger w Fries.jpg',
  'menu-cheesy-fries-1766851878006': 'appetizer/Cheesy Fries.jpg',
  'menu-chili-fries-1766851878012': 'appetizer/chili fries.jpg',
  'menu-meaty-chili-fries-1766851878023': 'appetizer/Meaty Chili Fries.jpg',
  'menu-meaty-fries-1766851878032': 'appetizer/meaty fries.jpg',
  'menu-nacho-fries-1766851878039': 'appetizer/Nacho Fries.png',
  'menu-nachos-1766851878045': 'appetizer/Nachos.jpg',
  'menu-lumpia-shanghai-1766851878051': 'appetizer/Lumpia Shanghai.jpg',
  'menu-pancit-canton-chili-mansi-1766851878056': 'appetizer/Pancit Canton Chili Mansi.jpg',
  'menu-pancit-canton-extra-hot-1766851878062': 'appetizer/Pancit Canton Extra Hot.jpg',
  'menu-hot-coffee-1766851878068': 'hot drinks/hot coffee.png',
  'menu-hot-coffee-with-milk-1766851878074': 'hot drinks/hot coffee with millk.png',
  'menu-hot-chocolate-1766851878082': 'hot drinks/hot chocolate.png',
  'menu-hot-matcha-1766851878088': 'hot drinks/hot matcha.png',
  'menu-caramel-macchiato-1766851878096': 'cold drinks/caramel machiato.png',
  'menu-caramel-matcha-1766851878102': 'cold drinks/caramel matahca.png',
  'menu-dirty-matcha-latte-1766851878107': 'cold drinks/dirty matcha latte.png',
  'menu-iced-americano-1766851878111': 'cold drinks/iced americano.png',
  'menu-iced-caramel-milk-1766851878116': 'cold drinks/iced caramel milk.png',
  'menu-iced-chocolate-1766851878121': 'cold drinks/iced chocolate.png',
  'menu-iced-coffee-1766851878129': 'cold drinks/iced coffee.png',
  'menu-iced-matcha-1766851878136': 'cold drinks/iceed matcha.png',
  'menu-salted-caramel-1766851878145': 'cold drinks/salted caramel.png',
  'menu-spanish-latte-1766851878150': 'cold drinks/spanish latte.png',
  'menu-blueberry-smoothie-1766851878156': 'smoothie/blueberry.png',
  'menu-strawberry-smoothie-1766851878162': 'smoothie/strawberry.png',
  'menu-beef-tapa-1766851878166': 'platter/beeftapa.jpg',
  'menu-boneless-bangus-1766851878172': 'platter/bonelessbangus.webp',
  'menu-chicharon-bulaklak-1766851878176': 'platter/chicharonbulaklak.jpg',
  'menu-hungarian-1766851878179': 'platter/hungarian.jpg',
  'menu-hungarian-w-fries-1766851878184': 'platter/hungarianwfries.jpg',
  'menu-pork-sisig-1766851878188': 'platter/porksisig.png',
  'menu-beef-tapa-1766851878192': 'savers/beef tapa.jpg',
  'menu-burger-steak-1766851878198': 'savers/burger steak.png',
  'menu-cheesy-hungarian-1766851878201': 'savers/cheesy hungarian.png',
  'menu-chicken-fillet-1766851878206': 'savers/chicken fillet.png',
  'menu-fish-fillet-1766851878208': 'savers/fishfillet.png',
  'menu-fried-liempo-1766851878213': 'savers/fried liempo.png',
  'menu-garlic-pepper-beef-1766851878218': 'savers/garlic pepper beef.png',
  'menu-grilled-liempo-1766851878221': 'savers/grilled liempo.jpg',
  'menu-pork-sisig-1766851878228': 'savers/pork sisig.jpg',
  'menu-boneless-bangus-1766851878234': 'value meal/Boneless Bangus.jpg',
  'menu-chicharon-bulaklak-1766851878241': 'value meal/chicharon bulaklak.png',
  'menu-hungarian-1766851878247': 'value meal/hungarian.png',
  'menu-pork-bbq-grilled-1766851878253': 'value meal/Pork BBQ Grilled.jpg',
  'menu-spare-ribs-1766851878259': 'value meal/spareribs.jpg',
};

async function optimizeMenuImages() {
  fs.mkdirSync(menuOutDir, { recursive: true });
  let total = 0;
  let missing = 0;
  for (const [itemId, relSource] of Object.entries(MENU_IMAGES)) {
    const sourcePath = path.join(srcAssets, relSource);
    if (!fs.existsSync(sourcePath)) {
      console.warn(`[menu-images] missing source: ${relSource}`);
      missing++;
      continue;
    }
    const outPath = path.join(menuOutDir, `${itemId}.webp`);
    await sharp(sourcePath)
      .rotate()
      .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78, effort: 5 })
      .toFile(outPath);
    total += fs.statSync(outPath).size;
  }
  console.log(
    `[menu-images] optimized ${Object.keys(MENU_IMAGES).length - missing} images (${(total / 1024 / 1024).toFixed(2)} MB total)`
  );
}

async function generateIcons() {
  fs.mkdirSync(iconsOutDir, { recursive: true });
  const logoPath = path.join(publicDir, 'assets', 'logo.png');
  if (!fs.existsSync(logoPath)) {
    console.warn('[icons] logo.png not found, skipping icon generation');
    return;
  }
  const logoBuffer = fs.readFileSync(logoPath);

  async function iconWithBackground(size, logoRatio, background, outName) {
    const logoSize = Math.round(size * logoRatio);
    const resizedLogo = await sharp(logoBuffer)
      .resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background,
      },
    })
      .composite([{ input: resizedLogo, gravity: 'centre' }])
      .png()
      .toFile(path.join(iconsOutDir, outName));
  }

  const cream = { r: 255, g: 249, b: 230, alpha: 1 }; // #FFF9E6
  await iconWithBackground(192, 0.78, cream, 'icon-192.png');
  await iconWithBackground(512, 0.78, cream, 'icon-512.png');
  await iconWithBackground(512, 0.62, cream, 'icon-maskable-512.png');
  await iconWithBackground(180, 0.8, cream, 'apple-touch-icon.png');

  // Optimize the inline logo used in headers/login (displayed at max ~64px)
  const optimizedLogo = await sharp(logoBuffer)
    .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer();
  fs.writeFileSync(logoPath, optimizedLogo);
  console.log(`[icons] generated icons; logo.png now ${(optimizedLogo.length / 1024).toFixed(1)} KB`);
}

function pruneUnusedPublicAssets() {
  const assetsDir = path.join(publicDir, 'assets');
  if (!fs.existsSync(assetsDir)) return;
  let removed = 0;
  const keep = new Set(['logo.png', 'react.svg']);
  const entries = fs.readdirSync(assetsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      fs.rmSync(path.join(assetsDir, entry.name), { recursive: true, force: true });
      removed++;
    } else if (!keep.has(entry.name)) {
      fs.rmSync(path.join(assetsDir, entry.name), { force: true });
      removed++;
    }
  }
  console.log(`[assets] pruned ${removed} unused public asset entries`);
}

await optimizeMenuImages();
await generateIcons();
pruneUnusedPublicAssets();
console.log('[assets] done');
