'use strict';
// No game data is needed. This generates a tiny artificial VPK with one
// right triangle, plus corrupt variations for the parser's hard limits.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const z = require('node:zlib');
const { terrain } = require('./terrain.cjs');

function integers(...arr) {
  const out = Buffer.alloc(arr.length * 4);
  arr.forEach((n, i) => out.writeUInt32LE(n >>> 0, i * 4));
  return out;
}
function syntheticVpk(mutation) {
  const tag = {
    ignorePlayer: ['m_InteractExcludeStrings', 'player'],
    playerClip: ['m_InteractAsStrings', 'playerclip'],
    walkway: ['m_InteractAsStrings', 'passbullets'],
  }[mutation];
  const materials = mutation === 'many' || mutation === 'overflow';
  const walkway = mutation === 'walkway';
  const strings = [
    'm_collisionAttributes',
    'm_CollisionGroupString',
    walkway ? 'ConditionallySolid' : 'Default',
    'm_parts',
    'm_rnShape',
    'm_hulls',
    'm_meshes',
    'm_nCollisionAttributeIndex',
    'm_Mesh',
    'm_Vertices',
    'm_Triangles',
    ...(tag || []),
    ...(materials ? ['m_Materials'] : []),
  ];
  const words = Buffer.from(strings.join('\0') + '\0');
  const aux = Buffer.concat([words, Buffer.alloc((4 - (words.length % 4)) % 4), integers(strings.length)]);
  const objSizes = integers(2, tag ? 2 : 1, 1, 2, 2, materials ? 3 : 2);
  const names = Buffer.concat([
    integers(0, 1, 1, 2, ...(tag ? [11, 1, 12] : []), 3, 1, 4, 5, 0, 6, 1, 7, 8, 9, 10),
    ...(materials ? [integers(11, mutation === 'many' ? 250000 : 0x7fffffff), Buffer.alloc(1000000)] : []),
  ]);
  const types = Buffer.from([
    9,
    8,
    9,
    6,
    ...(tag ? [8, 6] : []),
    8,
    9,
    9,
    8,
    8,
    9,
    26,
    9,
    7,
    7,
    ...(materials ? [10, 12] : []),
  ]);
  const body = Buffer.concat([objSizes, names, types, integers(36, 12, 0xffeedd00)]);
  const tri = Buffer.alloc(36);
  tri.writeFloatLE(mutation === 'nan' ? NaN : 1, 12);
  tri.writeFloatLE(1, 28);
  if (walkway) for (let i = 8; i < 36; i += 12) tri.writeFloatLE(-128, i);
  const blobs = Buffer.concat([tri, integers(0, 1, mutation === 'index' ? 3 : 2)]);
  const chunks = [aux, body, blobs].map((b) => z.zstdCompressSync(b));
  const head = integers(
    0x4b563305,
    0,
    0,
    0,
    0,
    2,
    0,
    words.length,
    1,
    0,
    types.length,
    0,
    aux.length + body.length,
    chunks.reduce((s, b) => s + b.length, 0),
    2,
    mutation === 'bomb' ? 0xffffffff : blobs.length,
    0,
    0,
    aux.length,
    chunks[0].length,
    body.length,
    chunks[1].length,
    0,
    0,
    names.length / 4,
    0,
    0,
    objSizes.length / 4,
    0,
    0,
  );
  let phys = Buffer.concat([head, ...chunks, integers(0xffeedd00)]);
  if (mutation === 'v4') {
    const fields = integers(strings.length, 2, 0, 1, 1, 1, 2, 3, 1, 1, 4, 2, 5, 0, 6, 1, 2, 7, 8, 2, 9, 10);
    const data = Buffer.concat([
      fields,
      Buffer.alloc((8 - (fields.length % 8)) % 8),
      words,
      types,
      integers(36, 12, 0xffeedd00),
    ]);
    const payload = z.zstdCompressSync(Buffer.concat([data, blobs]));
    const oldHead = integers(
      0x4b563304,
      0,
      0,
      0,
      0,
      2,
      0,
      0,
      fields.length / 4,
      0,
      words.length + types.length,
      0,
      data.length,
      payload.length,
      2,
      blobs.length,
      0,
      0,
    );
    phys = Buffer.concat([oldHead, payload, integers(0xffeedd00)]);
  }
  const resource = Buffer.concat([
    integers(28 + phys.length, 0, 8, 1),
    Buffer.from('PHYS'),
    integers(8, phys.length),
    phys,
  ]);
  const vpkTree = Buffer.concat([
    Buffer.from('vmdl_c\0maps/' + (walkway ? 'de_nuke' : 'probe') + '\0world_physics\0'),
    integers(0, 0x7fff0000, 0, resource.length),
    Buffer.from([255, 255, 0, 0, 0]),
  ]);
  return Buffer.concat([
    integers(0x55aa1234, 2, mutation === 'tree' ? 0xffffffff : vpkTree.length, resource.length, 0, 0, 0),
    vpkTree,
    resource,
  ]);
}

test('Rejects relative paths, network locations and unexpected file types', () => {
  for (const file of ['probe.vpk', '//server/share/probe.vpk', path.resolve('file.zip')])
    assert.throws(() => terrain(file));
});

test('One synthetic triangle and invalid map variations', () => {
  const scratch = fs.mkdtempSync(path.join(__dirname, 'temp-terrain-'));
  const file = path.join(scratch, 'probe.vpk');
  try {
    fs.writeFileSync(file, syntheticVpk());
    assert.deepEqual(terrain(file), new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]));
    for (const bad of ['bomb', 'tree', 'index', 'nan', 'overflow', 'playerClip']) {
      fs.writeFileSync(file, syntheticVpk(bad));
      assert.throws(() => terrain(file));
    }
    fs.writeFileSync(file, Buffer.alloc(30));
    assert.throws(() => terrain(file));
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(scratch);
  }
});

test('Legacy KV3, packed material tables, nonblocking details and grated floors', () => {
  const scratch = fs.mkdtempSync(path.join(__dirname, 'temp-terrain-'));
  const file = path.join(scratch, 'probe.vpk'),
    catwalk = path.join(scratch, 'de_nuke.vpk');
  try {
    for (const variant of ['v4', 'many', 'ignorePlayer']) {
      fs.writeFileSync(file, syntheticVpk(variant));
      assert.deepEqual(terrain(file), new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]));
    }
    fs.writeFileSync(catwalk, syntheticVpk('walkway'));
    assert.deepEqual(terrain(catwalk), new Float32Array([0, 0, -128, 1, 0, -128, 0, 1, -128]));
  } finally {
    for (const target of [file, catwalk]) if (fs.existsSync(target)) fs.unlinkSync(target);
    fs.rmdirSync(scratch);
  }
});

test('A low tunnel remains open even with several overlapping roof surfaces', () => {
  const window = {};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname, 'minimap.js'), 'utf8'), {
    window,
  });
  const face = (z) => [-800, -600, z, 800, -600, z, 0, 800, z];
  const first = face(-112),
    ceiling = [-800, -600, 110, 0, 800, 110, 800, -600, 110];
  let color;
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image) => {
      color = image.data[(266 * 1024 + 512) * 4];
    },
  };
  const viewport = { cx: 0, cy: 0, scale: 0.35, z: -111 };
  for (const blocked of [true, false]) {
    const terrain = window.makeMinimap(
      new Float32Array([
        ...first,
        ...(blocked ? [] : ceiling),
        ...face(170).map((v, i) => (i % 3 === 2 ? v : v * 0.25)),
        ...face(432).map((v, i) => (i % 3 === 2 ? v : v * 0.25)),
      ]),
      'de_dust2',
    );
    assert.equal(terrain.paint(ctx, viewport), true);
    assert.equal(color < 24, blocked);
    terrain.close();
    assert.equal(terrain.paint(ctx, viewport), false);
  }
});
