'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { analyze } = require('./analyze.cjs');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
function page(matches) {
  const data = JSON.stringify(matches)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
  const parts = { style: read('style.css'), data, core: read('core.js'), ui: read('ui.js') };
  return read('template.html').replace(/@@(style|data|core|ui)@@/g, (_, id) => parts[id]);
}
function makeReport(files, outPath) {
  const matches = [],
    errors = [];
  for (const f of [...new Set(files)]) {
    const label = path.basename(f).replace(/[\u0000-\u001f]/g, '');
    console.log('正在分析  ' + label);
    try {
      matches.push(analyze(f));
    } catch (e) {
      const msg = String(e.message || '')
        .replace(/[\u0000-\u001f]/g, ' ')
        .slice(0, 128);
      errors.push(
        label +
          '  ' +
          (/[\u4e00-\u9fff]/.test(msg) ? msg : '解析失败，请检查录像是否已下载完整，或尝试其他 CS2 录像。'),
      );
    }
  }
  if (matches.length) {
    matches.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    fs.writeFileSync(outPath, page(matches), { encoding: 'utf8', flag: 'wx' });
  }
  return { count: matches.length, errors };
}
module.exports = { makeReport, page };
