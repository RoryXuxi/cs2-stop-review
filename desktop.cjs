'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const dir = __dirname,
  root = path.resolve(dir, 'dist'),
  comp = path.join(root, '组件'),
  ui = path.join(comp, 'ui');
if (
  process.platform !== 'win32' ||
  process.arch !== 'x64' ||
  Number(process.versions.node.split('.')[0]) < 24
)
  throw Error('请使用 Windows x64 版 Node.js 24。');
const license = process.env.NODE_LICENSE || path.join(path.dirname(process.execPath), 'LICENSE');
if (!fs.existsSync(license) || !fs.readFileSync(license, 'utf8').includes('Node.js contributors'))
  throw Error('请使用含 LICENSE 的官方 Node.js 发行包，或通过 NODE_LICENSE 指定相应版本的许可文件。');
execFileSync(process.execPath, [path.join(dir, 'build.cjs')], { stdio: 'inherit' });
async function shell() {
  const sdkVersion = '1.0.4402.50';
  const archive = process.env.WEBVIEW2_NUPKG
    ? path.resolve(process.env.WEBVIEW2_NUPKG)
    : path.join(dir, 'node_modules', 'webview2-' + sdkVersion + '.nupkg');
  const hash = 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b';
  let bytes;
  if (!fs.existsSync(archive) && !process.env.WEBVIEW2_NUPKG) {
    const download = await fetch(
      'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' +
        sdkVersion +
        '/microsoft.web.webview2.' +
        sdkVersion +
        '.nupkg',
      { signal: AbortSignal.timeout(90000) },
    );
    if (!download.ok) throw Error('无法下载 Microsoft.Web.WebView2 SDK');
    bytes = Buffer.from(await download.arrayBuffer());
  } else bytes = fs.readFileSync(archive);
  if (require('node:crypto').createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('WebView2 SDK 校验失败');
  if (!fs.existsSync(archive)) fs.writeFileSync(archive, bytes, { flag: 'wx' });
  const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
  const extract = (name, out) =>
    fs.writeFileSync(out, execFileSync(tar, ['-xOf', archive, name], { maxBuffer: 5000000 }));
  for (const [name, output] of [
    ['runtimes/win-x64/native/WebView2Loader.dll', 'WebView2Loader.dll'],
    ['NOTICE.txt', 'WebView2-NOTICE.txt'],
    ['LICENSE.txt', 'WebView2-LICENSE.txt'],
  ])
    extract(name, path.join(comp, output));
  const flags = [
    '/nologo',
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    '/codepage:65001',
    '/reference:System.Windows.Forms.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Runtime.Serialization.dll',
  ];
  for (const type of ['Core', 'WinForms']) {
    const name = 'Microsoft.Web.WebView2.' + type + '.dll',
      file = path.join(dir, 'node_modules', name);
    extract('lib/net462/' + name, file);
    flags.push('/reference:' + file, '/resource:' + file + ',' + name);
  }
  flags.push(
    '/win32manifest:app.manifest',
    '/win32icon:review.ico',
    '/out:' + path.join(root, 'CS2急停复盘.exe'),
    'Desktop.cs',
  );
  execFileSync(
    path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    flags,
    { stdio: 'inherit', cwd: dir },
  );
  fs.mkdirSync(ui, { recursive: true });
  for (const name of [
    'index.html',
    'core.js',
    'app.css',
    'app.js',
    'world.js',
    'scenery.js',
    'operator.js',
    'minimap.js',
    'tactics.js',
    'replay.js',
    'card.js',
  ])
    fs.copyFileSync(path.join(dir, name), path.join(ui, name));
  for (const name of [
    'engine.cjs',
    'download.cjs',
    'unpack.cjs',
    'terrain.cjs',
    'NOTICE-terrain.txt',
    'flashes.cjs',
    'Demoparser-LICENSE.txt',
  ])
    fs.copyFileSync(path.join(dir, name), path.join(comp, name));
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(root, 'LICENSE'));
  fs.copyFileSync(path.join(dir, 'QUICKSTART.md'), path.join(root, '使用说明.txt'));
  fs.copyFileSync(process.execPath, path.join(comp, 'node.exe'));
  fs.copyFileSync(license, path.join(comp, 'Node-LICENSE.txt'));
  const unzip = path.join(dir, 'node_modules', 'seek-bzip');
  const unpackDir = path.join(comp, 'node_modules', 'seek-bzip');
  fs.mkdirSync(unpackDir, { recursive: true });
  for (const file of ['package.json', 'LICENSE'])
    fs.copyFileSync(path.join(unzip, file), path.join(unpackDir, file));
  fs.cpSync(path.join(unzip, 'lib'), path.join(unpackDir, 'lib'), { recursive: true });
  const threeRoot = path.join(dir, 'node_modules', 'three');
  for (const name of ['three.core.min.js', 'three.module.min.js'])
    fs.copyFileSync(path.join(threeRoot, 'build', name), path.join(ui, name));
  fs.copyFileSync(path.join(threeRoot, 'LICENSE'), path.join(comp, 'Three-LICENSE.txt'));
  const lines = [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'chcp 65001 >nul',
    '"%~dp0组件\\node.exe" "%~dp0组件\\launch.cjs"',
    'if errorlevel 1 pause',
    '',
  ];
  fs.writeFileSync(path.join(root, '分析新录像.cmd'), lines.join('\r\n'));
  console.log('桌面版已生成，请使用 dist/CS2急停复盘.exe');
}
shell().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
