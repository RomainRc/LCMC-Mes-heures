const fs = require('node:fs');
const path = require('node:path');
const plist = require('plist');
const xcode = require('xcode');
const base = path.join(__dirname, 'ios/App');
const app = path.join(base, 'App');
const projectPath = path.join(base, 'App.xcodeproj/project.pbxproj');
const project = xcode.project(projectPath);
project.parseSync();
const target = project.getFirstTarget().uuid;
const group = project.findPBXGroupKey({path: 'App'});
if (!group) throw new Error('Groupe App introuvable dans le projet iOS.');
for (const name of ['LcmcViewController.swift', 'LcmcPrintPlugin.swift']) {
  if (!fs.existsSync(path.join(app, name))) throw new Error(`Source iOS manquante : ${name}`);
  if (!project.hasFile(name)) project.addSourceFile(name, {target}, group);
}
if (!project.hasFile('PrivacyInfo.xcprivacy')) {
  const file = project.addFile('PrivacyInfo.xcprivacy', group);
  file.uuid = project.generateUuid();
  file.target = target;
  project.addToPbxBuildFileSection(file);
  project.addToPbxResourcesBuildPhase(file);
}
// xcode's writer otherwise serializes optional, unset fields as the literal `undefined`.
for (const reference of Object.values(project.pbxFileReferenceSection())) {
  if (!reference || typeof reference !== 'object') continue;
  for (const [key, value] of Object.entries(reference)) if (value === undefined || value === 'undefined') delete reference[key];
  if (String(reference.path).replaceAll('"', '') === 'PrivacyInfo.xcprivacy') reference.lastKnownFileType = 'text.xml';
}
fs.writeFileSync(projectPath, project.writeSync());

const infoPath = path.join(app, 'Info.plist');
const info = plist.parse(fs.readFileSync(infoPath, 'utf8'));
Object.assign(info, {
  CFBundleDevelopmentRegion: 'fr', CFBundleDisplayName: 'LCMC Mes heures',
  UIFileSharingEnabled: true, LSSupportsOpeningDocumentsInPlace: true,
  UIUserInterfaceStyle: 'Light', ITSAppUsesNonExemptEncryption: false
});
fs.writeFileSync(infoPath, plist.build(info) + '\n');
const main = path.join(app, 'Base.lproj/Main.storyboard');
fs.writeFileSync(main, fs.readFileSync(main, 'utf8').replace('customClass="CAPBridgeViewController" customModule="Capacitor"', 'customClass="LcmcViewController" customModule="App" customModuleProvider="target"'));
fs.copyFileSync(path.join(__dirname, 'LCMC-icon.png'), path.join(app, 'Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));
console.log('iOS : logo LCMC, aperçu PDF, partage, impression et dossier Fichiers configurés.');
