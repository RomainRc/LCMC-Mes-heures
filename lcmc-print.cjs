const fs = require('node:fs');
const path = require('node:path');
const java = path.join(__dirname, 'android/app/src/main/java/fr/lcmc/mesheures');
fs.copyFileSync(path.join(__dirname, 'LcmcPrintPlugin.java'), path.join(java, 'LcmcPrintPlugin.java'));
const file = path.join(java, 'MainActivity.java');
const activity = fs.readFileSync(file, 'utf8');
const registration = 'registerPlugin(LcmcPrintPlugin.class);';
if (!activity.includes(registration)) {
  if (!activity.includes('super.onCreate(')) throw Error('MainActivity non reconnue pour le service d’impression');
  fs.writeFileSync(file, activity.replace('super.onCreate(', registration + '\n        super.onCreate('));
}
