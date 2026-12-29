'use strict';
// A share code describes a match, not a CDN URL. Never submit it to a
// lookup site or treat clipboard text as a command, URL or filesystem path.
const fs = require('node:fs'),
  path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');
const alphabet = 'ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789';
const codeFormat =
  /^(?:steam:\/\/rungame\/730\/[0-9]{17}\/\+csgo_download_match(?:%20| ))?(CSGO-(?:[A-Za-z2-9]{5}-){4}[A-Za-z2-9]{5})$/;
const directFormat =
  /^(https?):\/\/replay([1-9]\d{0,3})\.(valve\.net|csgo\.com\.cn)\/730\/([0-9]{21})_([0-9]{10})\.dem\.bz2$/;
const fileFormat = /^match730_([0-9]{21})_([0-9]{10})_([0-9]{1,4})\.dem(?:\.info)?$/i;
const limit = 1024 * 1024 * 1024;
const retryMinutes = [0, 1, 2, 4, 8, 15];
class Problem extends Error {}
class Unavailable extends Problem {
  constructor(status) {
    super(status ? 'HTTP ' + status : '连接中断或超时');
    this.status = status;
  }
}
const invalid = () => {
  throw new Problem('请粘贴完整的 Steam 官匹链接、CSGO- 分享码或官方录像直链。');
};
function parseInput(input) {
  if (typeof input !== 'string' || input.length > 512) invalid();
  const value = input.trim();
  const link = directFormat.exec(value);
  if (link) {
    const [, scheme, server, domain, reservation, port] = link;
    if (
      BigInt(reservation) === 0n ||
      BigInt(reservation) > 0xffffffffffffffffn ||
      Number(port) > 0xffffffff ||
      !Number(port)
    )
      invalid();
    return { reservation, port, server, scheme, domain };
  }
  const code = codeFormat.exec(value)?.[1];
  if (!code) invalid();
  let total = 0n;
  for (const letter of code.slice(5).replaceAll('-', '').split('').reverse()) {
    const digit = alphabet.indexOf(letter);
    if (digit < 0) invalid();
    total = total * 57n + BigInt(digit);
  }
  if (total >= 1n << 144n) invalid();
  const bytes = Buffer.from(total.toString(16).padStart(36, '0'), 'hex');
  const match = bytes.readBigUInt64LE(0);
  const id = bytes.readBigUInt64LE(8);
  if (!match || !id) invalid();
  return { code, match, reservation: String(id).padStart(21, '0'), token: bytes.readUInt16LE(16) };
}
// Read only the leading match ID of CDataGCCStrike15_v2_MatchInfo.
// The remaining serialized game data stays on disk.
function matchesInfo(file, match) {
  let fd;
  try {
    if (!fs.lstatSync(file).isFile()) return false;
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(11),
      n = fs.readSync(fd, b);
    if (b[0] !== 8) return false;
    let id = 0n;
    for (let i = 1; i < n; i++) {
      id |= BigInt(b[i] & 127) << BigInt(7 * (i - 1));
      if (!(b[i] & 128)) return id === match;
    }
  } catch {
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return false;
}
function complete(file) {
  let fd;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size <= 16 || st.size > limit * 2) return null;
    const b = Buffer.alloc(16);
    fd = fs.openSync(file, 'r');
    if (fs.readSync(fd, b) !== 16 || b.toString('latin1', 0, 8) !== 'PBDEMS2\0') return null;
    const offset = b.readUInt32LE(8);
    if (offset < 16 || offset >= st.size) return null;
    return { size: st.size, mtime: st.mtimeMs };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
function locate(request, dirs) {
  let source;
  for (const dir of dirs) {
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const parts = fileFormat.exec(name);
      if (!parts || parts[1] !== request.reservation) continue;
      const [, reservation, port, rawServer] = parts,
        server = String(Number(rawServer));
      if (!Number(server) || !Number(port) || Number(port) > 0xffffffff) continue;
      if (
        request.code
          ? (Number(port) & 65535) !== request.token
          : port !== request.port || server !== request.server
      )
        continue;
      const file = path.join(dir, name.replace(/\.info$/i, ''));
      const info = file + '.info';
      if (request.code && fs.existsSync(info) && !matchesInfo(info, request.match)) continue;
      const stat = complete(file);
      if (stat) return { file, ...stat };
      if (request.code && matchesInfo(info, request.match)) source = { reservation, port, server };
    }
  }
  return source || (!request.code ? request : null);
}
function urls(source) {
  const domains = ['valve.net', 'csgo.com.cn'];
  if (source.server === '401') domains.reverse();
  return (source.domain ? [source.domain] : domains).map(
    (domain) =>
      (source.scheme || 'http') +
      '://replay' +
      source.server +
      '.' +
      domain +
      '/730/' +
      source.reservation +
      '_' +
      source.port +
      '.dem.bz2',
  );
}
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
async function transfer(url, target, progress, request = fetch) {
  if (!directFormat.test(url)) invalid();
  const abort = new AbortController();
  let timer,
    owned = false;
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), 30000);
  };
  reset();
  try {
    let response;
    try {
      response = await request(url, {
        signal: abort.signal,
        redirect: 'error',
        credentials: 'omit',
        headers: { 'accept-encoding': 'identity' },
      });
    } catch (err) {
      if (/redirect/i.test(err.cause?.message || err.message))
        throw new Problem('录像地址发生跳转，已停止下载。');
      throw new Unavailable();
    }
    const status = response.status;
    if ([403, 404, 408, 425, 429, 500, 502, 503, 504].includes(status)) throw new Unavailable(status);
    if (status !== 200) throw new Problem('HTTP ' + status + '，已停止下载。');
    const declared = response.headers.get('content-length'),
      size = declared === null ? 0 : Number(declared);
    if (!response.body || !Number.isSafeInteger(size) || size < 0 || size > limit)
      throw new Problem('文件大小异常');
    let bytes = 0,
      last = 0,
      head = Buffer.alloc(0);
    const meter = new Transform({
      transform(chunk, enc, done) {
        reset();
        bytes += chunk.length;
        if (bytes > limit || (size && bytes > size)) return done(new Problem('录像超过大小限制'));
        if (head.length < 4) {
          head = Buffer.concat([head, chunk.subarray(0, 4 - head.length)]);
          if (head.length === 4 && !/^BZh[1-9]$/.test(head.toString('latin1')))
            return done(new Problem('未返回录像文件'));
        }
        const now = Date.now();
        if (now - last > 350) {
          progress(
            '正在下载 · ' +
              mb(bytes) +
              (size ? ' / ' + mb(size) + '　' + Math.floor((bytes / size) * 100) + '%' : ''),
          );
          last = now;
        }
        done(null, chunk);
      },
    });
    const sink = fs.createWriteStream(target, { flags: 'wx' });
    sink.once('open', () => {
      owned = true;
    });
    await pipeline(Readable.fromWeb(response.body), meter, sink);
    if (bytes < 14 || (size && bytes !== size)) throw new Problem('文件不完整');
  } catch (err) {
    // Never remove an existing file if the exclusive create failed.
    if (owned) fs.unlinkSync(target);
    if (abort.signal.aborted || err.name === 'AbortError' || err.cause?.code === 'UND_ERR_SOCKET')
      throw new Unavailable();
    throw err;
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}
async function getReplay({
  input,
  wait = false,
  cache,
  temp,
  dirs,
  progress,
  request,
  unpack,
  sleep = delay,
}) {
  const code = parseInput(input);
  const places = [cache, ...dirs];
  const schedule = wait ? retryMinutes : [0];
  const denied = new Set();
  let message, archive, source;
  for (const [round, minutes] of schedule.entries()) {
    if (minutes) {
      progress(
        message + ' ' + minutes + ' 分钟后重试（第 ' + (round + 1) + ' / ' + schedule.length + ' 轮）。',
      );
      await sleep(minutes * 60000);
    }
    progress('正在查找本机已有的官匹录像…');
    source = locate(code, places);
    if (source?.file) return { file: source.file };
    if (!source)
      return {
        retry: false,
        message: '本机没有这场比赛的下载信息，请从 Steam 比赛记录复制「下载回放」的链接并粘贴到这里。',
      };
    const errors = new Set();
    const candidates = urls(source).filter((url) => !denied.has(new URL(url).hostname));
    for (const [i, url] of candidates.entries()) {
      const target = path.join(temp, 'replay-' + round + '-' + i + '.dem.bz2');
      const host = new URL(url).hostname;
      progress('正在连接 ' + host + ' …');
      try {
        await transfer(url, target, progress, request);
        archive = target;
        break;
      } catch (err) {
        if (!(err instanceof Unavailable)) throw err;
        if (err.status === 403) denied.add(host);
        errors.add(err.message);
      }
    }
    if (archive) break;
    message = '官方录像暂不可用（' + [...errors].join('、') + '）。';
    if (candidates.every((url) => denied.has(new URL(url).hostname))) break;
  }
  if (!archive)
    return { retry: true, message: message + (wait ? '本次后台重试已结束。' : '可稍后再试或选择后台重试。') };
  progress('下载完成，正在解压并校验录像…');
  let last = 0;
  const demo = (unpack || require('./unpack.cjs').unpack)(archive, {
    onProgress: ({ read, size }) => {
      if (Date.now() - last > 400) {
        progress('正在解压和校验 · ' + Math.floor((read * 100) / size) + '%');
        last = Date.now();
      }
    },
  }).path;
  if (!complete(demo)) throw new Problem('录像不完整，已停止导入。');
  const output = path.join(
    cache,
    'match730_' + source.reservation + '_' + source.port + '_' + source.server + '.dem',
  );
  // Prefer an atomic hard link. Some Windows volumes only support exclusive copy.
  try {
    try {
      fs.linkSync(demo, output);
    } catch (e) {
      if (!['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EINVAL', 'EXDEV'].includes(e.code)) throw e;
      fs.copyFileSync(demo, output, fs.constants.COPYFILE_EXCL);
    }
  } catch (e) {
    if (e.code === 'EEXIST' && complete(output)) return { file: output };
    throw new Problem('无法保存录像。请检查磁盘空间、写入权限以及是否已有同名损坏文件。');
  }
  return { file: output };
}
if (require.main === module) {
  const report = (row) => process.stdout.write(JSON.stringify(row) + '\n');
  (async () => {
    const [cache, temp, mode] = process.argv.slice(2);
    const input = Buffer.from(fs.readFileSync(0, 'ascii').trim(), 'base64').toString('utf8');
    const dirs = require('./engine.cjs')
      .gameFolders()
      .map((p) => path.join(p, 'replays'));
    const r = await getReplay({
      input,
      cache,
      temp,
      dirs,
      wait: mode === 'wait',
      progress: (message) => report({ message }),
    });
    report(r);
  })().catch((e) => {
    report({
      error: e instanceof Problem ? e.message : '无法获取或解压录像。请检查网络、磁盘空间和录像完整性。',
    });
    process.exitCode = 1;
  });
}
module.exports = { parseInput, locate, complete, urls, getReplay, transfer };
