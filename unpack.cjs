'use strict';

// Decode one local Valve replay in a disposable Node process. No archive
// filenames, external executables, shell arguments or network I/O are used.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const bunzip = require('seek-bzip');

const LIMIT = 2 * 1024 * 1024 * 1024;
const MAGIC = Buffer.from('PBDEMS2\0', 'latin1');
const messages = {
  PATH: '请选择本机已下载的 .dem.bz2 文件。',
  EXISTS: '同名 .dem 已存在，未覆盖原文件。',
  LIMIT: '录像超过 2 GiB 解压限制。',
  CANCELLED: '已取消解压。',
  BAD_BZIP: '录像压缩包不完整或校验失败，请重新下载。',
  BAD_DEMO: '解压内容缺少 CS2 录像文件头。',
  IO: '无法读写录像，请检查文件权限和磁盘空间。',
};
function fail(code) {
  const error = new Error(messages[code]);
  error.code = code;
  throw error;
}

function destination(input) {
  if (
    typeof input !== 'string' ||
    !path.isAbsolute(input) ||
    /^[/\\]{2}/.test(input) ||
    !/^.+\.dem\.bz2$/i.test(path.basename(input)) ||
    /[\0-\x1f]/.test(input)
  )
    fail('PATH');
  const root = path.parse(input).root;
  if (process.platform === 'win32' && !/^[a-z]:[\\/]$/i.test(root)) fail('PATH');
  const parts = input.slice(root.length).split(/[\\/]/);
  let current = root;
  for (const part of parts) {
    if (
      !part ||
      /[.: ]$/.test(part) ||
      part.includes(':') ||
      /^(con|aux|nul|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
    )
      fail('PATH');
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) fail('PATH');
  }
  const target = input.slice(0, -4);
  try {
    fs.lstatSync(target);
    fail('EXISTS');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return target;
}

// A BZip2 footer has a 48-bit end marker, a 32-bit combined CRC and up
// to seven zero padding bits. The decoder validates the CRC itself.
function checkFooter(fd, size) {
  const tail = Buffer.alloc(11);
  if (size < 14 || fs.readSync(fd, tail, 0, tail.length, size - tail.length) !== tail.length)
    fail('BAD_BZIP');
  const bits = BigInt('0x' + tail.toString('hex'));
  for (let shift = 0n; shift < 8n; shift++) {
    if (
      (bits & ((1n << shift) - 1n)) === 0n &&
      ((bits >> (32n + shift)) & 0xffffffffffffn) === 0x177245385090n
    )
      return;
  }
  fail('BAD_BZIP');
}

function decode(fd, size, output, maxBytes, checkpoint) {
  const src = Buffer.allocUnsafe(128 * 1024);
  const dst = Buffer.allocUnsafe(128 * 1024);
  let read = 0,
    used = 0,
    n = 0,
    written = 0,
    pending = 0;
  // No eof() method here: seek-bzip's optional EOF shortcut can return
  // after a complete block without checking the final combined stream CRC.
  const input = {
    readByte() {
      if (used === n) {
        checkpoint(read, written);
        if (read >= size) fail('BAD_BZIP');
        n = fs.readSync(fd, src, 0, Math.min(size - read, src.length), read);
        if (!n) fail('BAD_BZIP');
        used = 0;
        read += n;
      }
      return src[used++];
    },
    read(buf, offset, len) {
      for (let i = 0; i < len; i++) buf[offset + i] = this.readByte();
      return len;
    },
  };
  function flush() {
    checkpoint(read - n + used, written);
    for (let i = 0; i < pending; ) {
      const bytes = fs.writeSync(output, dst, i, pending - i);
      if (!bytes) fail('IO');
      i += bytes;
    }
    written += pending;
    pending = 0;
  }
  const sink = {
    writeByte(value) {
      if (written + pending >= maxBytes) fail('LIMIT');
      if (!written && pending < MAGIC.length && value !== MAGIC[pending]) fail('BAD_DEMO');
      dst[pending++] = value;
      if (pending === dst.length) flush();
    },
  };
  try {
    bunzip.decode(input, sink, false);
  } catch (error) {
    if (typeof error.code === 'string') throw error;
    fail('BAD_BZIP');
  }
  if (read - n + used !== size) fail('BAD_BZIP'); // Reject trailing data and extra members.
  if (written + pending < MAGIC.length) fail('BAD_DEMO');
  flush();
  return written;
}

// Maximum output can only be lowered. Cancellation is cooperative via a
// callback (for example, a shared flag) or via termination of the host worker.
function unpack(input, { maxBytes = LIMIT, cancelled, signal, onProgress } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > LIMIT) fail('LIMIT');
  let fd, output, temp, size;
  function checkpoint(read, bytes) {
    if (signal?.aborted || cancelled?.()) fail('CANCELLED');
    onProgress?.({ read, size, bytes });
    if (signal?.aborted || cancelled?.()) fail('CANCELLED');
  }
  try {
    const target = destination(input);
    fd = fs.openSync(input, 'r');
    const st = fs.fstatSync(fd);
    if (!st.isFile()) fail('PATH');
    size = st.size;
    if (size > LIMIT) fail('LIMIT');
    checkpoint(0, 0);
    checkFooter(fd, size);
    const fresh = path.join(path.dirname(input), '.cs2-' + randomUUID() + '.partial');
    output = fs.openSync(fresh, 'wx', 0o600);
    temp = fresh;
    const bytes = decode(fd, size, output, maxBytes, checkpoint);
    const end = fs.fstatSync(fd);
    if (end.size !== size || end.mtimeMs !== st.mtimeMs) fail('BAD_BZIP');
    fs.fsyncSync(output);
    fs.closeSync(output);
    output = undefined;
    checkpoint(size, bytes);
    // Unlike rename(), hard-link creation cannot replace a destination
    // that appeared during decoding. Only a complete file becomes visible.
    try {
      fs.linkSync(temp, target);
    } catch (error) {
      if (!['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS', 'EINVAL', 'EXDEV'].includes(error.code)) throw error;
      // A removable volume or a restricted user token can prohibit hard
      // links. Only copy the already verified file, with CREATE_NEW semantics.
      fs.copyFileSync(temp, target, fs.constants.COPYFILE_EXCL);
    }
    return { path: target, bytes };
  } catch (error) {
    if (Object.hasOwn(messages, error.code)) throw error;
    if (error.code === 'EEXIST') fail('EXISTS');
    fail('IO');
  } finally {
    if (output !== undefined)
      try {
        fs.closeSync(output);
      } catch {}
    if (fd !== undefined)
      try {
        fs.closeSync(fd);
      } catch {}
    if (temp)
      try {
        fs.unlinkSync(temp);
      } catch {}
  }
}

module.exports = { unpack };
if (require.main === module) {
  try {
    if (process.argv.length !== 3) fail('PATH');
    const { bytes } = unpack(process.argv[2]);
    process.stdout.write(JSON.stringify({ ok: true, bytes }));
  } catch (error) {
    const code = Object.hasOwn(messages, error.code) ? error.code : 'IO';
    process.stdout.write(JSON.stringify({ ok: false, code, message: messages[code] }));
    process.exitCode = 1;
  }
}
