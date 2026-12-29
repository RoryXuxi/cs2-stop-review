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
  const strings = [
    'm_collisionAttributes',
    'm_CollisionGroupString',
    'Default',
    'm_parts',
    'm_rnShape',
    'm_hulls',
    'm_meshes',
    'm_nCollisionAttributeIndex',
    'm_Mesh',
    'm_Vertices',
    'm_Triangles',
  ];
  const words = Buffer.from(strings.join('\0') + '\0');
  const aux = Buffer.concat([words, Buffer.alloc((4 - (words.length % 4)) % 4), integers(strings.length)]);
  const objSizes = integers(2, 1, 1, 2, 2, 2);
  const names = integers(0, 1, 1, 2, 3, 1, 4, 5, 0, 6, 1, 7, 8, 9, 10);
  const types = Buffer.from([9, 8, 9, 6, 8, 9, 9, 8, 8, 9, 26, 9, 7, 7]);
  const body = Buffer.concat([objSizes, names, types, integers(36, 12, 0xffeedd00)]);
  const tri = Buffer.alloc(36);
  tri.writeFloatLE(mutation === 'nan' ? NaN : 1, 12);
  tri.writeFloatLE(1, 28);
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
  const phys = Buffer.concat([head, ...chunks, integers(0xffeedd00)]);
  const resource = Buffer.concat([
    integers(28 + phys.length, 0, 8, 1),
    Buffer.from('PHYS'),
    integers(8, phys.length),
    phys,
  ]);
  const vpkTree = Buffer.concat([
    Buffer.from('vmdl_c\0maps/probe\0world_physics\0'),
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
    for (const bad of ['bomb', 'tree', 'index', 'nan']) {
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
