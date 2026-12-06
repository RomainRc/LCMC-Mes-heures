const fs = require('node:fs');
const path = require('node:path');
const destination = path.join(__dirname, 'www');
fs.mkdirSync(path.join(destination, 'assets'), {recursive: true});
for (const name of ['app.js', 'index.html', 'manifest.webmanifest', 'styles.css', 'sw.js', 'theme-v2.css']) {
  fs.copyFileSync(path.join(__dirname, name), path.join(destination, name));
}
for (const name of ['farm-banner-tablet.jpg', 'farm-header-mobile.jpg']) {
  fs.copyFileSync(path.join(__dirname, name), path.join(destination, 'assets', name));
}
require('./lcmc-ui-assets.cjs');
