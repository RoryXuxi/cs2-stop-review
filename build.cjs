'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const root = __dirname;
const src = root;
const dist = path.join(root, 'dist');
const components = path.join(dist, '组件');

function compileWindow() {
  const framework = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const csc = path.join(framework, 'csc.exe');
  if (!fs.existsSync(csc)) {
    throw new Error('未找到 Windows .NET Framework 4.x 的 C# 编译器。');
  }
  const refs = [
    'System.Xaml.dll',
    'WPF/WindowsBase.dll',
    'WPF/PresentationCore.dll',
    'WPF/PresentationFramework.dll',
  ];
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/platform:x64',
      '/optimize+',
      '/codepage:65001',
      '/out:' + path.join(dist, '置顶跑打统计.exe'),
      ...refs.map((file) => '/reference:' + path.join(framework, file)),
      path.join(src, 'Pinned.cs'),
    ],
    { stdio: 'inherit', cwd: root },
  );
}

function copySample() {
  const target = path.join(components, '首发统计.txt');
  try {
    fs.copyFileSync(path.join(root, 'sample.txt'), target, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    // Preserve the user's statistics on subsequent builds.
    if (error.code !== 'EEXIST' || !fs.statSync(target).isFile()) throw error;
  }
}

function writeLauncher() {
  // Switch to UTF-8 before cmd.exe reads the lines containing Chinese paths.
  const lines = [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'chcp 65001 >nul',
    'for %%I in (node.exe) do set "NodePath=%%~$PATH:I"',
    'if not defined NodePath (',
    '  echo 请先安装 Windows x64 版 Node.js 22 或更高版本，并将其加入 PATH。',
    '  pause',
    '  exit /b 1',
    ')',
    '"%NodePath%" "%~dp0组件\\launch.cjs"',
    'if errorlevel 1 pause',
    '',
  ];
  fs.writeFileSync(path.join(dist, '分析新录像.cmd'), lines.join('\r\n'), 'utf8');
}

function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('请在 Windows 上使用 x64 版 Node.js。');
  }
  const parser = require.resolve('@laihoe/demoparser2-win32-x64-msvc');
  const digest = createHash('sha256').update(fs.readFileSync(parser)).digest('hex');
  if (digest !== 'a047191097baff5d935f2dac42a21d102227c28c4807564b6b80c3d6d8a4d66a') {
    throw new Error('解析组件校验失败，请用 npm ci --ignore-scripts 重新安装依赖。');
  }
  fs.mkdirSync(components, { recursive: true });
  compileWindow();
  fs.copyFileSync(parser, path.join(components, 'parser.node'));
  for (const file of [
    'analyze.cjs',
    'flashes.cjs',
    'core.js',
    'launch.cjs',
    'render.cjs',
    'style.css',
    'template.html',
    'ui.js',
  ]) {
    fs.copyFileSync(path.join(src, file), path.join(components, file));
  }
  copySample();
  writeLauncher();
  console.log('构建完成。请打开 dist 文件夹。');
}

main();
