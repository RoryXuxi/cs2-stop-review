'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Only the fixed scripts below go to PowerShell. File paths are data, never commands.
function windows(script, env = process.env) {
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(
    exe,
    ['-NoLogo', '-NoProfile', '-STA', '-Command', "$ErrorActionPreference = 'Stop'\n" + script],
    { encoding: 'utf8', env },
  );
  if (result.error || result.status !== 0) throw Error('Windows 无法完成操作。');
  return result.stdout.trim();
}

function pickFiles() {
  try {
    const output = windows(String.raw`
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.Application]::EnableVisualStyles()
      [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
      $dialog = New-Object System.Windows.Forms.OpenFileDialog
      try {
        $dialog.Title = '选择 CS2 录像，可按住 Ctrl 或 Shift 多选'
        $dialog.Filter = 'CS2 录像 (*.dem)|*.dem'
        $dialog.Multiselect = $true
        $dialog.RestoreDirectory = $true
        if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
          [Console]::WriteLine((ConvertTo-Json -InputObject $dialog.FileNames -Compress))
        } else {
          [Console]::WriteLine('[]')
        }
      } finally { $dialog.Dispose() }
    `);
    const files = JSON.parse(output);
    if (Array.isArray(files) && files.every((f) => typeof f === 'string')) return files;
  } catch {}
  throw Error('无法打开录像选择窗口。请确认系统可以使用 Windows PowerShell 和文件选择对话框。');
}

function generate(files) {
  const { makeReport } = require('./render.cjs');
  const dir = path.resolve(__dirname, '..', '复盘记录');
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('-');
  for (let n = 1; ; n++) {
    const name = '急停复盘 ' + day + ' ' + time + (n === 1 ? '' : ' (' + n + ')') + '.html';
    const outPath = path.join(dir, name);
    if (fs.existsSync(outPath)) continue;
    try {
      return { ...makeReport(files, outPath), outPath };
    } catch (e) {
      // render.cjs uses exclusive creation. Retry if another launch won the same name.
      if (e.code !== 'EEXIST' || e.path !== outPath) throw e;
    }
  }
}

function main() {
  const args = process.argv.slice(2);
  const noOpen = args[0] === '--no-open';
  if (noOpen) args.shift();
  if (noOpen && !args.length) throw Error('用法：node launch.cjs --no-open 录像1.dem [录像2.dem ...]');
  const files = args.length ? args.map((f) => path.resolve(f)) : pickFiles();
  if (!files.length) return;
  const { count, errors, outPath } = generate(files);
  if (count) {
    console.log('已分析 ' + count + ' 份录像。报告保存在\n' + outPath);
    if (!noOpen) {
      try {
        windows('Start-Process -FilePath $env:CS2_REPORT_PATH', { ...process.env, CS2_REPORT_PATH: outPath });
      } catch {
        console.error('未能自动打开浏览器。请双击上方路径中的 HTML 报告。');
        process.exitCode = 1;
      }
    }
  } else {
    console.error('没有可用的录像，未生成报告。请选择已下载完整并解压的 CS2 .dem 文件。');
    process.exitCode = 1;
  }
  if (errors.length) {
    console.error('以下录像未能导入：');
    for (const message of errors) console.error('  ' + message);
    process.exitCode = 1;
  }
}

try {
  main();
} catch (e) {
  if (['EACCES', 'EPERM', 'EROFS', 'ENOSPC'].includes(e.code)) {
    console.error('保存失败，请检查磁盘空间，并将整个助手文件夹放在可以写入的位置。');
  } else if (e.code === 'MODULE_NOT_FOUND' || e.code === 'ENOENT') {
    console.error('缺少必要文件，请完整解压助手文件夹并保留“组件”目录。');
  } else {
    console.error('未能完成分析。' + e.message);
  }
  process.exitCode = 1;
}
