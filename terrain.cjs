'use strict';
// Read the local CS2 world collision block only. No map, texture, model or cache files are written.
// Format references: ValveResourceFormat (MIT, see NOTICE-terrain.txt), BinaryKV3 and RubikonPhysics.
const fs = require('node:fs');
const path = require('node:path');
const { zstdDecompressSync, constants } = require('node:zlib');
const MiB = 1024 * 1024;
function check(ok) {
  if (!ok) throw new Error('地图的碰撞数据不完整、超出限制或格式不兼容。');
}

function physicsBlock(filename) {
  check(typeof filename === 'string' && path.isAbsolute(filename) && !/^[/\\]{2}/.test(filename));
  const map = path.basename(filename).toLowerCase();
  check(/^[a-z0-9_-]{1,80}\.vpk$/.test(map));
  check(!fs.lstatSync(filename).isSymbolicLink());
  const real = fs.realpathSync.native(filename);
  check(!/^[/\\]{2}/.test(real) && path.basename(real).toLowerCase() === map);
  const fd = fs.openSync(real, 'r');
  try {
    const stat = fs.fstatSync(fd);
    check(stat.isFile() && stat.size >= 28 && stat.size < 8 * 1024 * MiB);
    function read(at, size, max) {
      check(at >= 0 && size > 0 && size <= max && at + size <= stat.size);
      const buf = Buffer.alloc(size);
      check(fs.readSync(fd, buf, 0, size, at) === size);
      return buf;
    }
    const header = read(0, 28, 28);
    check(header.readUInt32LE(0) === 0x55aa1234 && header.readUInt32LE(4) === 2);
    const tree = read(28, header.readUInt32LE(8), 16 * MiB);
    let pos = 0;
    function text() {
      const end = tree.indexOf(0, pos);
      check(end >= pos && end - pos <= 512);
      const s = tree.toString('utf8', pos, end);
      pos = end + 1;
      return s;
    }
    const target = 'maps/' + map.slice(0, -4);
    for (let ext; (ext = text()); ) {
      for (let dir; (dir = text()); ) {
        for (let name; (name = text()); ) {
          const entry = pos;
          const preload = tree.readUInt16LE(entry + 4);
          pos += 18 + preload;
          check(pos <= tree.length && tree.readUInt16LE(entry + 16) === 65535);
          if (name !== 'world_physics' || dir !== target || (ext !== 'vmdl_c' && ext !== 'vphys_c'))
            continue;
          check(preload === 0 && tree.readUInt16LE(entry + 6) === 32767);
          const rel = tree.readUInt32LE(entry + 8),
            size = tree.readUInt32LE(entry + 12);
          check(size >= 16 && rel + size <= header.readUInt32LE(12));
          const base = 28 + tree.length + rel,
            info = read(base, 16, 16);
          const table = 8 + info.readUInt32LE(8),
            count = info.readUInt32LE(12);
          check(table >= 16 && table + count * 12 <= size);
          const blocks = read(base + table, count * 12, 12 * 128);
          const type = ext === 'vmdl_c' ? 'PHYS' : 'DATA';
          for (let i = 0; i < blocks.length; i += 12) {
            if (blocks.toString('ascii', i, i + 4) !== type) continue;
            const offset = table + i + 4 + blocks.readUInt32LE(i + 4);
            const len = blocks.readUInt32LE(i + 8);
            check(offset >= table + blocks.length && offset + len <= size);
            return read(base + offset, len, 72 * MiB);
          }
          check(false);
        }
      }
    }
    throw new Error('没有在本地地图中找到世界碰撞数据。');
  } finally {
    fs.closeSync(fd);
  }
}

function parsePhysics(buf) {
  // KV3 v4/v5 separate primitive values into aligned streams. Never allocate from a
  // count without a hard limit and a matching bound in the compressed block.
  const n = (offset) => buf.readUInt32LE(offset);
  const v4 = n(0) === 0x4b563304;
  let ptr = v4 ? 72 : 120;
  check(buf.length >= ptr + 4 && (v4 || n(0) === 0x4b563305) && n(20) === 2 && n(24) === 0);
  check(n(52) + ptr + 4 === buf.length && n(buf.length - 4) === 0xffeedd00);
  check((v4 || n(72) + n(80) === n(48)) && n(48) < 24 * MiB && n(60) <= 128 * MiB);
  check(n(56) <= 300000 && n(68) === 0 && typeof zstdDecompressSync === 'function');
  function unpack(source, decoded) {
    check(source > 0 && ptr + source <= buf.length - 4 && decoded > 0);
    const out = zstdDecompressSync(buf.subarray(ptr, ptr + source), {
      maxOutputLength: decoded,
      params: { [constants.ZSTD_d_windowLogMax]: 27 },
    });
    check(out.length === decoded);
    ptr += source;
    return out;
  }
  // Older maps (e.g. Italy) put the data and all blobs in a single frame.
  const shared = v4 ? unpack(n(52), n(48) + n(60)) : null;
  const aux = v4 ? shared.subarray(0, n(48)) : unpack(n(76), n(72));
  const values = v4 ? aux : unpack(n(84), n(80));
  const blobs = v4 ? shared.subarray(n(48)) : unpack(n(52) - n(76) - n(84), n(60));
  function layout(buffer, p, counts) {
    const streams = {};
    for (const w of [1, 2, 4, 8]) {
      const len = counts[w] * w;
      if (len) p = Math.ceil(p / w) * w;
      check(p + len <= buffer.length);
      streams[w] = buffer.subarray(p, p + len);
      p += len;
    }
    streams.end = p;
    streams.offsets = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    return streams;
  }
  const auxData = layout(aux, 0, { 1: n(28), 2: n(64), 4: n(32), 8: n(36) });
  const main = v4 ? auxData : layout(values, n(108) * 4, { 1: n(88), 2: n(92), 4: n(96), 8: n(100) });
  const typeStart = v4 ? Math.ceil(main.end / 8) * 8 : main.end;
  const end = typeStart + n(40);
  check(
    (v4 || auxData.end === aux.length) &&
      end + n(56) * 4 + 4 === values.length &&
      values.readUInt32LE(values.length - 4) === 0xffeedd00,
  );
  const objectSizes = values.subarray(0, v4 ? 0 : n(108) * 4);
  let objectPos = 0,
    typePos = 0,
    blobPos = 0,
    lengthPos = end;
  function int4(lane) {
    lane.offsets[4] += 4;
    return lane[4].readInt32LE(lane.offsets[4] - 4);
  }
  const strings = [],
    stringCount = int4(auxData);
  check(stringCount >= 0 && stringCount <= 16384);
  const text = v4 ? values.subarray(typeStart, end) : auxData[1];
  let offset = 0;
  for (let i = 0; i < stringCount; i++) {
    const stop = text.indexOf(0, offset);
    check(stop >= offset && stop - offset <= 4096);
    strings.push(text.toString('utf8', offset, stop));
    offset = stop + 1;
  }
  if (!v4) auxData.offsets[1] = offset;
  const types = values.subarray(typeStart + (v4 ? offset : 0), end);
  function str() {
    const index = int4(main);
    check(index >= -1 && index < strings.length);
    return index < 0 ? '' : strings[index];
  }
  function tag() {
    const t = types.readUInt8(typePos++);
    typePos += (t >> 7) + ((t >> 6) & 1);
    check(typePos <= types.length);
    return t & 63;
  }
  const keep = new Set([
    'm_parts',
    'm_rnShape',
    'm_hulls',
    'm_Hull',
    'm_nCollisionAttributeIndex',
    'm_Vertices',
    'm_VertexPositions',
    'm_Edges',
    'm_Faces',
    'm_meshes',
    'm_Mesh',
    'm_Triangles',
    'm_collisionAttributes',
    'm_CollisionGroupString',
    'm_InteractAsStrings',
    'm_InteractWithStrings',
    'm_InteractExcludeStrings',
    'm_DetailLayerStrings',
    'm_nSurfacePropertyIndex',
    'm_nToolMaterialHash',
    'm_compounds',
  ]);
  let nodes = 0,
    containers = 0;
  function next(type, lane, save, depth) {
    check(++nodes <= 2500000 && depth <= 32);
    switch (type) {
      case 1:
        return null;
      case 2:
        return !!lane[1].readUInt8(lane.offsets[1]++);
      case 3:
      case 4:
      case 5:
        lane.offsets[8] += 8;
        check(lane.offsets[8] <= lane[8].length);
        if (!save) return;
        if (type === 5) return lane[8].readDoubleLE(lane.offsets[8] - 8);
        return Number(lane[8].readBigInt64LE(lane.offsets[8] - 8));
      case 6:
        return str();
      case 7: {
        check(lengthPos < values.length - 4);
        const size = values.readUInt32LE(lengthPos);
        lengthPos += 4;
        blobPos += size;
        check(blobPos <= blobs.length);
        return save ? blobs.subarray(blobPos - size, blobPos) : undefined;
      }
      case 8:
      case 10:
      case 24:
      case 25: {
        const count = type >= 24 ? main[1].readUInt8(main.offsets[1]++) : int4(main);
        check(count >= 0 && ++containers <= 450000);
        const sub = type === 8 ? null : tag(),
          child = type === 25 ? auxData : main;
        // Some maps have over a million uint32 material references. They are
        // irrelevant to geometry. Skip their exact span without allocating an
        // array or relaxing the count limit on any materialized object.
        if (!save && sub === 12) {
          const limit = child.offsets[4] + count * 4;
          check(limit <= child[4].length);
          child.offsets[4] = limit;
          return;
        }
        check(count <= 200000);
        const list = save ? [] : undefined;
        for (let i = 0; i < count; i++) {
          const value = next(sub ?? tag(), child, save, depth + 1);
          if (save) list.push(value);
        }
        return list;
      }
      case 9: {
        const count = v4 ? int4(main) : objectSizes.readUInt32LE(objectPos);
        if (!v4) objectPos += 4;
        check(count >= 0 && count <= 512 && ++containers <= 450000);
        const obj = save ? Object.create(null) : undefined;
        for (let i = 0; i < count; i++) {
          const sub = tag(),
            key = str(),
            wanted = save && keep.has(key);
          const v = next(sub, main, wanted, depth + 1);
          if (wanted) obj[key] = v;
        }
        return obj;
      }
      case 11:
        return int4(lane);
      case 12:
        return int4(lane) >>> 0;
      case 13:
        return true;
      case 14:
        return false;
      case 15:
      case 17:
      case 26:
        return 0;
      case 16:
      case 18:
      case 27:
        return 1;
      case 19:
        lane.offsets[4] += 4;
        return lane[4].readFloatLE(lane.offsets[4] - 4);
      case 20:
      case 21:
        lane.offsets[2] += 2;
        return lane[2].readUInt16LE(lane.offsets[2] - 2);
      case 22:
        return lane[1].readInt8(lane.offsets[1]++);
      case 23:
        return lane[1].readUInt8(lane.offsets[1]++);
      default:
        check(false);
    }
  }
  const root = next(tag(), main, true, 0);
  check(
    objectPos === objectSizes.length &&
      typePos === types.length &&
      lengthPos === values.length - 4 &&
      blobPos === blobs.length,
  );
  for (const lane of [main, auxData])
    for (const w of [1, 2, 4, 8]) check(lane.offsets[w] === lane[w].length);
  return root;
}

function triangles(world, map) {
  // "Exclude" is a physics interaction mask, not a visibility mask. Railings
  // and ordinary solid details can be ignored by players or thrown grenades.
  // Never turn a playerclip, sky, sound or grenade-only brush into a wall.
  const attrs = world.m_collisionAttributes;
  check(Array.isArray(attrs) && Array.isArray(world.m_parts) && attrs.length <= 4096);
  const layers = attrs.map((a) => {
    if (typeof a?.m_CollisionGroupString !== 'string') return '';
    const group = a.m_CollisionGroupString.toLowerCase();
    const as = a.m_InteractAsStrings || [],
      except = a.m_InteractExcludeStrings || [];
    if (!Array.isArray(as) || !Array.isArray(except)) return '';
    if (
      group === 'default' &&
      !as.length &&
      except.every((t) => t === 'player' || t === 'csgo_thrown_grenade')
    )
      return 'solid';
    // Nuke's grated catwalk and B floor are stored separately from regular
    // solids. Only their horizontal decks belong in this opaque preview.
    if (
      map === 'de_nuke' &&
      group === 'conditionallysolid' &&
      !except.length &&
      as.length === 1 &&
      (as[0] === 'passbullets' || as[0] === 'window')
    )
      return as[0];
    return '';
  });
  function layer(desc) {
    const index = desc?.m_nCollisionAttributeIndex;
    return Number.isSafeInteger(index) ? layers[index] : '';
  }
  const meshes = [],
    hulls = [];
  let count = 0;
  for (const part of world.m_parts) {
    const shape = part.m_rnShape;
    check(Array.isArray(shape.m_meshes) && Array.isArray(shape.m_hulls));
    for (const desc of shape.m_meshes) {
      const kind = layer(desc);
      if (!kind) continue;
      const { m_Vertices: points, m_Triangles: indices } = desc.m_Mesh;
      check(
        Buffer.isBuffer(points) &&
          Buffer.isBuffer(indices) &&
          points.length % 12 === 0 &&
          indices.length % 12 === 0,
      );
      count += indices.length / 12;
      meshes.push({ points, indices, kind });
    }
    for (const desc of shape.m_hulls) {
      if (layer(desc) !== 'solid') continue;
      // Legacy hulls store positions in m_Vertices. New hulls keep a byte
      // index there and use a separate vector array for positions.
      const {
        m_VertexPositions: points = desc.m_Hull.m_Vertices,
        m_Edges: edges,
        m_Faces: faces,
      } = desc.m_Hull;
      check(Buffer.isBuffer(points) && points.length % 12 === 0 && points.length <= 256 * 12);
      check(Buffer.isBuffer(edges) && edges.length % 4 === 0 && edges.length <= 256 * 4);
      check(Buffer.isBuffer(faces) && edges.length >= 12 * faces.length && faces.length > 0);
      count += edges.length / 4 - faces.length * 2;
      hulls.push({ points, edges, faces });
    }
  }
  check(count > 0 && count * 36 <= 96 * MiB);
  const data = new Float32Array(count * 9);
  let out = 0;
  function vertex(points, index) {
    const pos = index * 12;
    check(pos + 12 <= points.length && out + 3 <= data.length);
    for (let i = 0; i < 12; i += 4) {
      const value = points.readFloatLE(pos + i);
      check(Math.abs(value) <= 1000000);
      data[out++] = value;
    }
  }
  for (const { points, indices, kind } of meshes) {
    for (let i = 0; i < indices.length; i += 12) {
      const start = out;
      for (let n = 0; n < 12; n += 4) vertex(points, indices.readUInt32LE(i + n));
      if (kind !== 'solid') {
        const h = data[start + 2];
        if (
          h < -800 ||
          h > (kind === 'window' ? -700 : -85) ||
          Math.abs(h - data[start + 5]) > 0.2 ||
          Math.abs(h - data[start + 8]) > 0.2
        )
          out = start;
      }
    }
  }
  for (const { points, edges, faces } of hulls) {
    // A hull stores one circular half-edge list for each convex face.
    // Fan-triangulate in CCW order, bounding the total number of edge steps.
    let steps = 0;
    for (let i = 0; i < faces.length; i++) {
      let edge = faces[i],
        first,
        prev,
        k = 0;
      do {
        const offset = edge * 4;
        check(++steps <= edges.length / 4 && offset + 4 <= edges.length && edges[offset + 3] === i);
        const v = edges[offset + 2];
        if (k === 0) first = v;
        if (k >= 2) {
          vertex(points, first);
          vertex(points, prev);
          vertex(points, v);
        }
        prev = v;
        k++;
        edge = edges[offset];
      } while (edge !== faces[i]);
      check(k >= 3);
    }
    check(steps === edges.length / 4);
  }
  check(out > 0 && out % 9 === 0);
  return data.subarray(0, out);
}

// A compact, non-indexed triangle list in CS world coordinates (XYZ, Z up).
// Call only with a known, installed local map chosen for the loaded replay.
function terrain(absoluteMapPath) {
  return triangles(
    parsePhysics(physicsBlock(absoluteMapPath)),
    path.basename(absoluteMapPath).toLowerCase().slice(0, -4),
  );
}

module.exports = { terrain };
if (require.main === module) {
  try {
    const result = terrain(process.argv[2]);
    process.stdout.write(Buffer.from(result.buffer, result.byteOffset, result.byteLength));
  } catch {
    process.stderr.write('无法读取地图碰撞数据，请使用无地图模式。\n');
    process.exitCode = 1;
  }
}
