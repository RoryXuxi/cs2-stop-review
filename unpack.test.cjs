'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { unpack } = require('./unpack.cjs');

// Synthetic BZip2 fixtures, compressed once with libbz2. No game data.
const one = Buffer.from(
  'QlpoOTFBWSZTWeNzoBsAAB1OQMCAEAAWAkgAAEAACCAAMQDTTQNqmjBqQ0iOgJbtXjdiPi7kinChIcbnQDY=',
  'base64',
);
const multi = Buffer.from(
  'QlpoOTFBWSZTWXEzR3gG3cXOAH+AEAAWAkgAIABwUwAAJqpExpDaZxmqEImFQhE3VCET4qEInCoQic1QhE6qhCJmqEImtfv/nWvTFBWSZTWfCMzjkESpvAAH+AIABwQwIE1UAelCETEoQiZVCETSoQibVCETPFQhE7KEInpQhE+YoKyTKazFUdh0gDDWIAA/wBAAOCGBAUqAPFJQWCkoLGSkoLUpKC3KSguSkoLspKC9KSgvi7kinChIV7uYvYA=',
  'base64',
);
const other = Buffer.from('QlpoOTFBWSZTWS//XB0AAAxAAMAAAAigACCqbUGYjkXi7kinChIF/+uDoA==', 'base64');

function fixture(t, data = one) {
  const dir = fs.mkdtempSync(path.join(__dirname, 'unpack-test-'));
  const output = path.join(dir, '测试 1 & 2.dem');
  const input = output + '.bz2';
  fs.writeFileSync(input, data);
  t.after(() => {
    for (const file of [input, output]) if (fs.existsSync(file)) fs.unlinkSync(file);
    // Any unexpected partial file will fail this assertion.
    assert.deepEqual(fs.readdirSync(dir), []);
    fs.rmdirSync(dir);
  });
  return { input, output };
}

test('单块文件保留原压缩包，结果仅写入相邻同名录像', (t) => {
  const { input, output } = fixture(t);
  const result = unpack(input);
  assert.deepEqual(result, { path: output, bytes: 3208 });
  assert.deepEqual(fs.readFileSync(input), one);
  assert.deepEqual(fs.readFileSync(output), Buffer.concat([Buffer.from('PBDEMS2\0'), Buffer.alloc(3200, 7)]));
});

test('多块解压逐字节一致，精确到边界仍可写入', (t) => {
  const { input, output } = fixture(t, multi);
  const expected = Buffer.alloc(2000000);
  for (let i = 0; i < expected.length; i++) expected[i] = i % 8;
  expected.write('PBDEMS2\0');
  let last;
  unpack(input, { maxBytes: expected.length, onProgress: (value) => (last = value) });
  assert.deepEqual(fs.readFileSync(output), expected);
  assert.deepEqual(last, { read: multi.length, size: multi.length, bytes: expected.length });
});

test('拒绝任意相对路径、网络路径、父路径、备用数据流和错误后缀', (t) => {
  const { input, output } = fixture(t);
  for (const bad of [
    'clip.dem.bz2',
    '//server/share/1.dem.bz2',
    '\\\\server\\share\\1.dem.bz2',
    input + ':stream.dem.bz2',
    input + '.txt',
    path.dirname(input) + '/..' + '/1.dem.bz2',
    path.dirname(input) + '/CON.dem.bz2',
  ])
    assert.throws(() => unpack(bad), { code: 'PATH' });
  assert.ok(!fs.existsSync(output));
});

test('已存在或解压过程中出现同名录像都不覆盖', (t) => {
  const { input, output } = fixture(t);
  const save = () => fs.writeFileSync(output, 'keep', { flag: 'wx' });
  assert.throws(
    () =>
      unpack(input, {
        onProgress: ({ bytes }) => {
          if (bytes === 3208) save();
        },
      }),
    {
      code: 'EXISTS',
    },
  );
  assert.throws(() => unpack(input), { code: 'EXISTS' });
  assert.equal(fs.readFileSync(output, 'utf8'), 'keep');
});

test('超限即停止，调用者不能突破 2 GiB 硬上限', (t) => {
  const { input, output } = fixture(t, multi);
  assert.throws(() => unpack(input, { maxBytes: 1999999 }), { code: 'LIMIT' });
  assert.throws(() => unpack(input, { maxBytes: 2 ** 31 + 1 }), { code: 'LIMIT' });
  assert.ok(!fs.existsSync(output));
});

test('支持解压前和写入中的取消，清理中间文件', (t) => {
  const { input, output } = fixture(t, multi);
  assert.throws(() => unpack(input, { signal: AbortSignal.abort() }), { code: 'CANCELLED' });
  let cancel = false;
  assert.throws(
    () =>
      unpack(input, {
        cancelled: () => cancel,
        onProgress: ({ bytes }) => {
          if (bytes > 0) cancel = true;
        },
      }),
    { code: 'CANCELLED' },
  );
  assert.ok(!fs.existsSync(output));
});

test('区块 CRC、整流 CRC、末尾填充、截断和尾随数据任一异常都拒绝保存', (t) => {
  const { input, output } = fixture(t);
  const corrupt = (idx) => {
    const buf = Buffer.from(multi);
    buf[idx] ^= 1;
    return buf;
  };
  for (const invalid of [
    corrupt(10),
    corrupt(multi.length - 2),
    corrupt(multi.length - 1),
    multi.subarray(0, -1),
    multi.subarray(0, -11),
    Buffer.alloc(0),
    Buffer.concat([multi, one]),
    Buffer.concat([multi, multi.subarray(-11)]),
  ]) {
    fs.writeFileSync(input, invalid);
    assert.throws(() => unpack(input), { code: 'BAD_BZIP' });
    assert.ok(!fs.existsSync(output));
  }
});

test('解压结果必须带 CS2 文件头', (t) => {
  const { input, output } = fixture(t, other);
  assert.throws(() => unpack(input), { code: 'BAD_DEMO' });
  assert.ok(!fs.existsSync(output));
});
