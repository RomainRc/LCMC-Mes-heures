const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const plist = require('plist');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const functions = source.slice(source.indexOf('async function lcmcDocumentsAccess('), source.indexOf('function updateNetwork(')) +
  source.slice(source.indexOf('async function savePreviewPdf('), source.indexOf('async function previewAction('));

function native(platform, {denied = false, corrupt = false} = {}) {
  const calls = [], notices = [], files = new Map();
  const filesystem = {
    async checkPermissions() {calls.push('check'); return {publicStorage: 'prompt'};},
    async requestPermissions() {calls.push('request'); return {publicStorage: denied ? 'denied' : 'granted'};},
    async writeFile(options) {calls.push(options); files.set(options.path, options.data);},
    async readFile(options) {return {data: corrupt ? 'corrupt' : files.get(options.path)};}
  };
  const context = {
    window: {Capacitor: {isNativePlatform: () => true, getPlatform: () => platform, Plugins: {Filesystem: filesystem}}},
    showFileResult(message, failed = false) {notices.push({message, failed});}, toast() {}
  };
  vm.createContext(context);
  vm.runInContext(functions, context);
  return {context, calls, notices, files};
}

test('iPhone : une sauvegarde vérifiée dans Fichiers sans demander une permission Android', async () => {
  const a = native('ios');
  assert.equal(await a.context.download('{"entries":[]}', 'sauvegarde.json', 'application/json'), true);
  assert.equal(a.calls.some(call => typeof call === 'string'), false);
  const file = a.calls[0];
  assert.equal(file.directory, 'DOCUMENTS');
  assert.equal(file.encoding, 'utf8');
  assert.equal(a.files.get(file.path), '{"entries":[]}');
  assert.match(a.notices.at(-1).message, /Fichiers → Sur mon iPhone/);
  assert.equal(a.notices.at(-1).failed, false);
});

test('Android : autorisation refusée, aucun fichier écrit et échec annoncé', async () => {
  const a = native('android', {denied: true});
  assert.equal(await a.context.download('{}', 'save.json', 'application/json'), false);
  assert.deepEqual(a.calls, ['check', 'request']);
  assert.equal(a.files.size, 0);
  assert.equal(a.notices.at(-1).failed, true);
});

test('Android : le dossier existant et la vérification de sauvegarde sont conservés', async () => {
  const a = native('android');
  assert.equal(await a.context.download('{}', 'save.json', 'application/json'), true);
  assert.deepEqual(a.calls.slice(0, 2), ['check', 'request']);
  assert.match(a.notices.at(-1).message, /Stockage interne → Documents → LCMC/);
});

test('Un fichier relu différent ne donne jamais une confirmation de sauvegarde', async () => {
  const a = native('ios', {corrupt: true});
  assert.equal(await a.context.download('{}', 'save.json', 'application/json'), false);
  assert.equal(a.notices.at(-1).failed, true);
});

test('Le PDF iPhone est enregistré en binaire et vérifié avant confirmation', async () => {
  const a = native('ios');
  const message = await a.context.savePreviewPdf({native: true, name: 'releve.pdf', data: 'JVBERi0xLjQ='});
  assert.equal(a.calls.length, 1);
  assert.equal(a.calls[0].encoding, undefined);
  assert.equal(a.files.get('LCMC/releve.pdf'), 'JVBERi0xLjQ=');
  assert.match(message, /Fichiers/);
  const failed = native('ios', {corrupt: true});
  await assert.rejects(() => failed.context.savePreviewPdf({native: true, name: 'bad.pdf', data: 'JVBERg=='}));
});

test('Le projet iOS embarque son service PDF, son logo et son dossier Fichiers', () => {
  const info = plist.parse(fs.readFileSync(path.join(root, 'ios/App/App/Info.plist'), 'utf8'));
  assert.equal(info.UIFileSharingEnabled, true);
  assert.equal(info.LSSupportsOpeningDocumentsInPlace, true);
  const project = fs.readFileSync(path.join(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
  for (const name of ['LcmcPrintPlugin.swift', 'LcmcViewController.swift']) {
    assert.match(project, new RegExp(name.replaceAll('.', '\\.') + ' in Sources'));
  }
  assert.match(project, /PrivacyInfo\.xcprivacy in Resources/);
  assert.match(fs.readFileSync(path.join(root, 'ios/App/App/Base.lproj/Main.storyboard'), 'utf8'), /customClass="LcmcViewController"/);
  assert.deepEqual(fs.readFileSync(path.join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')), fs.readFileSync(path.join(root, 'LCMC-icon.png')));
});
