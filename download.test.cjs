'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { parseInput, locate, getReplay, urls, transfer } = require('./download.cjs');
// Synthetic match identifiers and BZip2 payload. No user matches or game files.
const alphabet = 'ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789';
const sample = Buffer.alloc(18);
sample.writeBigUInt64LE(1234n);
sample.writeBigUInt64LE(9845n, 8);
sample.writeUInt16LE(4567, 16);
let n = BigInt('0x' + sample.toString('hex')),
  s = '';
for (let i = 0; i < 25; i++) {
  s += alphabet[Number(n % 57n)];
  n /= 57n;
}
const code = 'CSGO-' + s.match(/.{5}/g).join('-');
const link = 'steam://rungame/730/' + '1'.repeat(17) + '/+csgo_download_match%20' + code;
const base = '000000000000000009845_0000004567';
const demo = 'match730_' + base + '_123.dem';
const url = 'http://replay123.valve.net/730/' + base + '.dem.bz2';
const archive = Buffer.from(
  'QlpoOTFBWSZTWQFpl7sAABDOAMRAEAAWAkgAAAggADEA000CSmjBqMIIF7iSbvN12HxdyRThQkAFpl7s',
  'base64',
);
function setup(t) {
  const root = fs.mkdtempSync(path.join(__dirname, 'test-replay-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const temp = path.join(root, 'stage');
  fs.mkdirSync(temp);
  return {
    cache: root,
    temp,
    dirs: [],
    input: link,
    sleep: () => assert.fail('unexpected wait'),
    progress: () => {},
    request: () => assert.fail('unexpected network'),
  };
}
test('分享链接和分享码按同一场比赛处理，不接受其他协议参数或任意网址', () => {
  const r = parseInput(code);
  assert.deepEqual(parseInput(' ' + link + ' '), r);
  assert.equal(r.match, 1234n);
  assert.equal(r.token, 4567);
  assert.equal(BigInt(r.reservation), 9845n);
  assert.deepEqual(urls(parseInput(url)), [url]);
  for (const text of [
    link + ' -flag',
    link.replace('/730/', '/440/'),
    link + '%0A',
    code + '?foo',
    code.replace('CSGO-', 'CSGO-O'),
    url + '?x',
    url.replace('.net/', '.net.bad/'),
    url.replace('replay123.valve.net', 'localhost'),
    null,
    '',
    '.dem',
    'file:///c:/example.dem',
  ])
    assert.throws(() => parseInput(text));
});
test('无下载信息时提示从 Steam 复制回放直链，不发起请求或等待', async (t) => {
  const opts = setup(t);
  for (const wait of [true, false]) {
    const result = await getReplay({ ...opts, wait });
    assert.equal(result.retry, false);
    assert.match(result.message, /Steam 比赛记录.*下载回放/);
  }
  fs.writeFileSync(path.join(opts.cache, demo + '.info'), Buffer.from([8, 23]));
  assert.equal(locate(parseInput(code), [opts.cache]), null);
  fs.writeFileSync(path.join(opts.cache, demo + '.info'), Buffer.from([8, 0xd2, 9]));
  assert.equal(urls(locate(parseInput(code), [opts.cache]))[0], url);
});
test('使用匹配元数据下载、解压、校验和复用缓存，只访问官方指定录像', async (t) => {
  const opts = setup(t);
  const requests = [];
  fs.writeFileSync(path.join(opts.cache, demo + '.info'), Buffer.from([8, 0xd2, 9]));
  opts.request = async (u, options) => {
    requests.push(u);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    return new Response(archive, { headers: { 'content-length': String(archive.length) } });
  };
  const first = await getReplay(opts);
  assert.equal(first.file, path.join(opts.cache, demo));
  assert.equal(fs.statSync(first.file).size, 1046);
  assert.deepEqual(await getReplay(opts), first);
  assert.deepEqual(requests, [url]);
});
test('拒绝错误页面、危险跳转、超限或不完整的文件', async (t) => {
  const opts = setup(t);
  for (const [i, res] of [
    new Response('error', { status: 403 }),
    new Response('redirect', { status: 302 }),
    new Response('<html>non-demo</html>'),
    new Response(archive, { headers: { 'content-length': '9999' } }),
    new Response(archive, { headers: { 'content-length': '1200000000' } }),
  ].entries()) {
    await assert.rejects(transfer(url, path.join(opts.temp, 'part' + i), opts.progress, async () => res));
  }
  assert.equal(fs.existsSync(path.join(opts.cache, demo)), false);
});
test('损坏的压缩包和已存在的文件不得损坏本机录像', async (t) => {
  const opts = setup(t),
    bad = Buffer.from(archive);
  bad[10] ^= 1;
  opts.input = url;
  opts.request = async () => new Response(bad);
  await assert.rejects(getReplay(opts));
  assert.equal(fs.existsSync(path.join(opts.cache, demo)), false);
});
test('分享码和直链遇到临时错误均可选择后台重试，默认只尝试一轮', async (t) => {
  const opts = setup(t);
  fs.writeFileSync(path.join(opts.cache, demo + '.info'), Buffer.from([8, 0xd2, 9]));
  for (const input of [link, url]) {
    for (const status of [403, 404, 503, null]) {
      let calls = 0;
      const request = async () => {
        calls++;
        if (!status) throw new Error('Network failure');
        return new Response(null, { status });
      };
      const result = await getReplay({ ...opts, input, request });
      assert.equal(result.retry, true);
      assert.match(result.message, status ? new RegExp(String(status)) : /中断/);
      assert.equal(calls, input === url ? 1 : 2);
    }
  }
});
test('后台首轮立即请求，最多再等 30 分钟，下载可用后自动解压', async (t) => {
  const opts = setup(t),
    delays = [],
    states = [];
  let calls = 0;
  const result = await getReplay({
    ...opts,
    input: url,
    wait: true,
    progress: (message) => states.push(message),
    sleep: (ms) => delays.push(ms),
    request: async () => (++calls === 6 ? new Response(archive) : new Response(null, { status: 404 })),
  });
  assert.equal(result.file, path.join(opts.cache, demo));
  assert.deepEqual(
    delays,
    [1, 2, 4, 8, 15].map((n) => n * 60000),
  );
  assert.equal(states.filter((text) => text.includes('分钟后重试')).length, 5);
});
test('国服 401 节点优先连接国服，拒绝访问的域名不再重试，超时后停止', async (t) => {
  const opts = setup(t),
    requests = [];
  fs.writeFileSync(path.join(opts.cache, demo.replace('_123', '_401') + '.info'), Buffer.from([8, 0xd2, 9]));
  const result = await getReplay({
    ...opts,
    wait: true,
    sleep: () => {},
    request: async (u) => {
      const host = new URL(u).hostname;
      requests.push(host);
      return new Response(null, { status: host.endsWith('.cn') ? 404 : 403 });
    },
  });
  const cn = 'replay401.csgo.com.cn';
  assert.deepEqual(requests, [cn, 'replay401.valve.net', cn, cn, cn, cn, cn]);
  assert.equal(result.retry, true);
  assert.match(result.message, /404.*已结束/);
  assert.equal(
    (
      await getReplay({
        ...opts,
        input: url,
        wait: true,
        request: async () => new Response(null, { status: 403 }),
      })
    ).retry,
    true,
  );
});
test('等待后重新查找本机，新出现的完整录像可以离线导入', async (t) => {
  const opts = setup(t);
  let calls = 0;
  const result = await getReplay({
    ...opts,
    input: url,
    wait: true,
    request: async () => {
      calls++;
      throw new Error('Network failure');
    },
    sleep: () => {
      const data = Buffer.alloc(64);
      data.write('PBDEMS2\0', 'latin1');
      data.writeUInt32LE(32, 8);
      fs.writeFileSync(path.join(opts.cache, demo), data);
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.file, path.join(opts.cache, demo));
});
test('异常响应或损坏压缩包直接失败，不换域名、不重试', async (t) => {
  const opts = setup(t);
  fs.writeFileSync(path.join(opts.cache, demo + '.info'), Buffer.from([8, 0xd2, 9]));
  for (const response of [
    new Response(null, { status: 302 }),
    new Response('<html>non-demo</html>'),
    new Response(archive.subarray(0, 30)),
  ]) {
    let calls = 0;
    const request = async () => {
      calls++;
      return response;
    };
    await assert.rejects(getReplay({ ...opts, wait: true, request }));
    assert.equal(calls, 1);
  }
});
test('保留同名的未完成下载和损坏的缓存文件', async (t) => {
  const opts = setup(t);
  const target = path.join(opts.temp, 'replay-0-0.dem.bz2');
  const cached = path.join(opts.cache, demo);
  const request = async () => new Response(archive);
  fs.writeFileSync(target, 'partial');
  await assert.rejects(getReplay({ ...opts, input: url, wait: true, request }), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(target, 'utf8'), 'partial');
  fs.writeFileSync(cached, 'previous');
  const temp = fs.mkdtempSync(path.join(opts.cache, 'different-'));
  await assert.rejects(getReplay({ ...opts, temp, input: url, wait: true, request }), /无法保存/);
  assert.equal(fs.readFileSync(cached, 'utf8'), 'previous');
});
