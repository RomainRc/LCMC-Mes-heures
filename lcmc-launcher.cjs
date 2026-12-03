const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { parseStringPromise, Builder } = require('xml2js');

const res = path.join(__dirname, 'android/app/src/main/res');
const source = path.join(__dirname, 'LCMC-icon.png');
const densities = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

async function writeResource(directory, name, data) {
  const target = path.join(res, directory);
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(path.join(target, name), data);
}

// Les feuilles, le soleil et les lettres deviennent opaques sur l’icône teintée par Android.
// Le bleu du fond reste transparent afin que le trèfle garde sa silhouette.
async function monochrome(art) {
  const { data, info } = await sharp(art).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(info.width * info.height * 4, 255);
  const clamp = value => Math.max(0, Math.min(1, value));
  for (let i = 0; i < info.width * info.height; i++) {
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    const low = Math.min(r, g, b), chroma = Math.max(r, g, b) - low;
    const leafOrSun = clamp((g - b - 12) / 46);
    const lettering = clamp((low - 150) / 65) * clamp((85 - chroma) / 45);
    rgba[i * 4 + 3] = Math.round(255 * Math.max(leafOrSun, lettering));
  }
  return sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

async function configureLauncher() {
  const file = path.join(res, '..', 'AndroidManifest.xml');
  const xml = await parseStringPromise(await fs.readFile(file, 'utf8'));
  const app = xml.manifest.application[0];
  const main = app.activity.find(activity => /(?:^|\.)MainActivity$/.test(activity.$['android:name']));
  if (!main) throw new Error('MainActivity introuvable dans le manifeste.');

  const icon = '@mipmap/lcmc_trefle';
  app.$['android:icon'] = icon;
  app.$['android:roundIcon'] = '@mipmap/lcmc_trefle_round';
  main.$['android:icon'] = icon;

  const name = '.MesHeuresAccueil';
  const aliases = app['activity-alias'] || [];
  const existing = aliases.find(alias => alias.$['android:name'] === name);
  const filters = main['intent-filter'] || [];
  const isLauncher = filter =>
    filter.action?.some(action => action.$['android:name'] === 'android.intent.action.MAIN') &&
    filter.category?.some(category => category.$['android:name'] === 'android.intent.category.LAUNCHER');
  const launch = filters.filter(isLauncher);
  if (!launch.length && !existing) throw new Error('Point de lancement Android introuvable.');
  // Le widget et les anciens raccourcis peuvent toujours ouvrir MainActivity.
  // Seul le point d’entrée affiché par le lanceur reçoit sa propre identité.
  main['intent-filter'] = filters.filter(filter => !isLauncher(filter));
  const entry = existing || { $: {} };
  Object.assign(entry.$, {
    'android:name': name,
    'android:targetActivity': main.$['android:name'],
    'android:exported': 'true',
    'android:label': main.$['android:label'] || app.$['android:label'],
    'android:icon': icon
  });
  if (launch.length) entry['intent-filter'] = launch;
  if (!existing) aliases.push(entry);
  app['activity-alias'] = aliases;
  await fs.writeFile(file, new Builder().buildObject(xml) + '\n');
}

async function build() {
  // Toile Android de 108 dp à 4x. Le visuel de 62 dp est décalé de 1 dp
  // vers le haut et la gauche pour protéger le trèfle dans le cercle sûr de 66 dp.
  const graphic = await sharp(source).resize(248, 248).removeAlpha().png().toBuffer();
  const art = await sharp(graphic).extend({ left: 88, right: 96, top: 88, bottom: 96, extendWith: 'copy' }).png().toBuffer();
  const visible = await sharp(art).extract({ left: 72, top: 72, width: 288, height: 288 }).png().toBuffer();
  await writeResource('drawable-nodpi', 'lcmc_launcher_monochrome.png', await monochrome(art));
  await writeResource('values', 'lcmc_launcher_colors.xml', '<resources><color name="lcmc_launcher_blue">#073D82</color></resources>\n');

  for (const [density, scale] of Object.entries(densities)) {
    const folder = `mipmap-${density}`;
    await writeResource(folder, 'lcmc_trefle_art.png', await sharp(art).resize(108 * scale).png().toBuffer());
    const size = 48 * scale;
    for (const [name, radius] of [['lcmc_trefle', size * 0.18], ['lcmc_trefle_round', size / 2]]) {
      const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="100%" height="100%" rx="${radius}" fill="white"/></svg>`);
      const icon = await sharp(visible).resize(size).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
      await writeResource(folder, `${name}.png`, icon);
    }
  }

  for (const api of [26, 33]) {
    const mono = api === 33 ? '  <monochrome android:drawable="@drawable/lcmc_launcher_monochrome"/>\n' : '';
    const xml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/lcmc_launcher_blue"/>\n  <foreground android:drawable="@mipmap/lcmc_trefle_art"/>\n${mono}</adaptive-icon>\n`;
    for (const name of ['lcmc_trefle.xml', 'lcmc_trefle_round.xml']) {
      await writeResource(`mipmap-anydpi-v${api}`, name, xml);
    }
  }
  await configureLauncher();
}

build().catch(error => { console.error(error); process.exitCode = 1; });
