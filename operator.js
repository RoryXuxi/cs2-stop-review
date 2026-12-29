import * as T from './three.module.min.js';

// Original, articulated training figures. Source world axes are X forward, Y left and Z up.
// All coordinates are in game units. One batch per bone, shared across all players.
const { sin, cos, PI, pow, abs, max, min, sqrt } = Math;
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const colors = {
  jacket: [0x3b5e80, 0xaf7341],
  fold: [0x243e58, 0x764628],
  stitch: [0x697f8b, 0xb19a76],
  trouser: [0x273b55, 0x6d5641],
  rig: [0x394648, 0x554e3c],
  web: [0x576568, 0x736c54],
  rim: [0x6e7d80, 0x968a6a],
  shell: [0x4e636c, 0x776b52],
  tag: [0x64c2ff, 0xffac52],
  tagDark: [0x266286, 0x894628],
  wrap: [0xd6b27c],
  weave: [0x8f5c37],
  cap: [0x372c25],
  rubber: [0x191e20],
  glove: [0x343638],
  boot: [0x363432],
  velcro: [0x252a2a],
  belt: [0x303536],
  seam: [0x1f2425],
  steel: [0x465056],
  gun: [0x282f33],
  rail: [0x161e22],
  buckle: [0x737772],
  lens: [0x162930],
  reflection: [0x648592],
  mask: [0x313739],
  ink: [0x0f1417],
  ivory: [0xd8d1b6],
};
for (const key in colors) colors[key] = colors[key].map((x) => new T.Color(x));
const spow = (n, e) => (abs(n) < 1e-8 ? 0 : Math.sign(n) * pow(abs(n), e));
const axes = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];

// Loft a smooth, fitted section through an arbitrary number of elliptical rings.
// Rows contain height, radii, horizontal offsets, darkening and optional hem slope.
function sculpt() {
  const position = [],
    surface = [],
    tint = [[], []],
    indices = [];
  function point(p, paint, light) {
    position.push(p.x, p.y, p.z);
    const swatch = colors[paint];
    const fabric =
      paint === 'jacket' || paint === 'trouser' || paint === 'fold'
        ? 1
        : paint === 'shell'
          ? 0.55
          : paint === 'rig' || paint === 'web' || paint === 'belt'
            ? 0.21
            : 0;
    surface.push(fabric);
    for (let i = 0; i < tint.length; i++) {
      const c = swatch[i] || swatch[0];
      tint[i].push(c.r * light, c.g * light, c.b * light);
    }
  }
  function form(rows, paint, n = 12, exponent = 1, cloth = 0, origin = V(), basis = axes) {
    const start = position.length / 3;
    for (let j = 0; j < rows.length; j++) {
      const [z, rx, ry, x = 0, y = 0, occlusion = 1, slope = 0] = rows[j];
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * PI) / n,
          c = cos(a),
          s = sin(a);
        const wrinkle = cloth * (sin(a * 4 + j * 0.73) + 0.52 * cos(a * 7 - j * 1.71));
        const p = origin
          .clone()
          .addScaledVector(basis[0], x + rx * spow(c, exponent) * (1 + wrinkle))
          .addScaledVector(basis[1], y + ry * spow(s, exponent) * (1 + wrinkle))
          .addScaledVector(basis[2], z + slope * c + cloth * 0.85 * cos(2 * a + j));
        point(p, paint, occlusion * (1 + wrinkle * 0.97));
        if (j) {
          const k = start + (j - 1) * n,
            u = k + i,
            v = k + ((i + 1) % n);
          indices.push(u, v, v + n, u, v + n, u + n);
        }
      }
    }
    const top = start + (rows.length - 1) * n;
    for (let i = 1; i < n - 1; i++) indices.push(start, start + i + 1, start + i, top, top + i, top + i + 1);
  }
  function pad(p, d, paint, bevel = 0.13, rotation = null, n = 12) {
    const [w, l, h] = d.map((x) => x * 0.5),
      r = min(h * 0.8, w * 0.8, l * 0.8, bevel);
    let basis = axes;
    if (rotation) {
      const q = new T.Quaternion().setFromEuler(new T.Euler(...rotation));
      basis = axes.map((v) => v.clone().applyQuaternion(q));
    }
    form(
      [
        [-h, w - r, l - r, 0, 0, 0.73],
        [-h + r, w, l, 0, 0, 0.93],
        [h - r, w, l],
        [h, w - r, l - r, 0, 0, 1.12],
      ],
      paint,
      n,
      0.3,
      0,
      V(...p),
      basis,
    );
  }
  function link(a, b, r, paint, n = 8, end = r) {
    const A = V(...a),
      axis = V(...b).sub(A),
      len = axis.length();
    axis.normalize();
    const x = V()
        .crossVectors(abs(axis.y) > 0.97 ? axes[2] : axes[1], axis)
        .normalize(),
      y = V().crossVectors(axis, x);
    form(
      [
        [0, r, r],
        [len, end, end],
      ],
      paint,
      n,
      1,
      0,
      A,
      [x, y, axis],
    );
  }
  function arm(a, b, rows, paint, cloth = 0.038) {
    const A = V(...a),
      axis = V(...b).sub(A),
      len = axis.length();
    axis.normalize();
    const x = V()
        .crossVectors(abs(axis.y) > 0.97 ? axes[2] : axes[1], axis)
        .normalize(),
      y = V().crossVectors(axis, x);
    form(
      rows.map(([t, r, shade, slant = 0]) => [len * t, r, r * 0.95, 0, 0, shade, slant]),
      paint,
      12,
      1,
      cloth,
      A,
      [x, y, axis],
    );
  }
  function finish() {
    const geo = new T.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    geo.setAttribute('fabric', new T.Float32BufferAttribute(surface, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return tint.map((col) => {
      const copy = new T.BufferGeometry();
      copy.setIndex(geo.index);
      copy.setAttribute('position', geo.attributes.position);
      copy.setAttribute('normal', geo.attributes.normal);
      copy.setAttribute('fabric', geo.attributes.fabric);
      copy.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      copy.boundingSphere = geo.boundingSphere;
      return copy;
    });
  }
  return { form, pad, link, arm, finish };
}

function upperBody() {
  const { form, pad, link, arm, finish } = sculpt();
  // Body in standing bind pose. The waist is at z=35.
  form(
    [
      [30.2, 3.2, 6.2, -1, 0, 0.7],
      [32, 4.95, 7.45, -0.8],
      [35, 5.05, 7.48, -0.43],
      [38, 4.3, 6.7],
      [41, 4.67, 6.75, 0.1],
      [46, 5.4, 7.65, 0.45],
      [50.7, 5.6, 8.4, 0.78],
      [54.7, 4.8, 8.95, 1.1],
      [56.3, 3.9, 8.8, 1.23],
      [57.7, 3.1, 5.7, 1.53],
      [58.4, 2.8, 3.85, 1.9],
    ],
    'jacket',
    16,
    0.83,
    0.046,
  );
  // Belt, side buckles, pouch belt and collar.
  form(
    [
      [34.1, 5.12, 7.61, -0.43],
      [34.5, 5.46, 7.95, -0.4],
      [36.5, 5.4, 7.92, -0.4],
      [36.75, 5.12, 7.6, -0.4],
    ],
    'belt',
    16,
    0.68,
  );
  pad([5.08, 0, 35.4], [0.66, 3.35, 1.68], 'buckle');
  pad([5.42, 0, 35.4], [0.21, 2.4, 1.1], 'rubber');
  form(
    [
      [55.6, 3.7, 5.3, 1.7],
      [57.4, 4.08, 4.75, 1.86],
      [59, 3.88, 4.1, 2, 0, 0.87, -0.65],
      [59.3, 3.5, 3.86, 2, 0, 0.73, -0.7],
    ],
    'fold',
    14,
    0.84,
    0.024,
  );
  form(
    [
      [55, 3.1, 3.4, 2],
      [59, 3.25, 3.2, 2.42],
      [62.8, 3, 3.1, 2.9],
    ],
    'mask',
  );
  // Contoured carrier, including the cumberbund and a hydration bladder.
  form(
    [
      [37.5, 5.5, 6.95, 0, 0, 0.55],
      [38.2, 5.95, 7.68, 0.1],
      [45, 6.4, 8.0, 0.45],
      [49.5, 6.48, 8.15, 0.76],
      [53, 6.2, 7, 1],
      [55.9, 5.4, 5.65, 1.25],
      [56.4, 4.8, 5.36, 1.25],
    ],
    'rig',
    16,
    0.61,
    0.012,
  );
  pad([-6.4, 0, 47.9], [5.8, 12.25, 17.35], 'rig', 1.35, [0, 0.077, 0], 16);
  pad([-8.38, 0, 47.7], [3.32, 10.98, 14.55], 'web', 1.1, [0, 0.077, 0], 16);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      link([-5.1, s * 6.04, 40.3 + i * 2.13], [5.06, s * 7.23, 40.55 + i * 2.13], 0.42, 'web');
      pad([-10, s * 2.55, 42.32 + 2.12 * i], [0.4, 4.83, 0.88], 'rig');
      pad([0.95, s * 7.79, 40.38 + i * 2.13], [8.26, 0.83, 1.02], 'web', 0.22);
    }
    for (const x of [-1.35, 1.56, 4.27]) pad([x, s * 8.05, 42.35], [0.56, 0.44, 6.14], 'rig', 0.15);
    pad([-9.96, s * 3.35, 48.36], [0.46, 0.64, 12.16], 'rig', 0.11, [0, 0.077, 0]);
    pad([-10.05, s * 3.35, 46.52], [0.63, 1.17, 1.25], 'buckle');
    pad([-0.68, s * 7.75, 35.75], [1.15, 0.65, 2.9], 'web');
    pad([2.28, s * 7.46, 35.14], [2.58, 1.72, 4.3], 'rig', 0.28, [0.08 * s, 0, 0.18 * s]);
    pad([2.24, s * 8.32, 36.25], [2.65, 0.43, 1.98], 'web');
    pad([1.29, s * 5.58, 56.86], [9.1, 2.9, 2.4], 'web', 0.68, [0, -0.055, 0]);
    pad([5.44, s * 5.68, 53.42], [2.86, 2.58, 7.14], 'web', 0.55, [-0.105 * s, 0.12, 0.09 * s]);
    pad([6.94, s * 5.67, 52.82], [0.8, 2.81, 1.83], 'belt', 0.23);
    pad([7.28, s * 5.67, 52.82], [0.32, 1.66, 0.84], 'buckle');
  }
  pad([-9.84, 0, 51.58], [0.71, 8, 3.2], 'velcro', 0.2);
  pad([-10.23, 0, 51.6], [0.31, 6.32, 1.44], 'tag');
  // Magazine cells, elastic retention loops and a narrow medical pouch.
  for (let i = -1; i <= 1; i++) {
    const y = i * 3.93,
      x = 7.1 - abs(i) * 0.35;
    pad([x, y, 43.95], [2.44, 3.55, 9.4], 'rubber', 0.23, [0, 0.07, i * 0.08]);
    pad([x + 0.46, y, 42.34], [2.77, 3.75, 7.62], 'web', 0.32, [0, 0.05, i * 0.08]);
    for (const z of [40.7, 43.25, 45.52]) pad([x + 1.86, y, z], [0.4, 3.46, 0.68], 'rig', 0.085);
    link([x + 1.98, y, 44.62], [x + 1.36, y, 48.74], 0.17, 'belt');
    link([x + 1.36, y, 48.74], [x - 0.9, y, 48.74], 0.16, 'belt');
  }
  pad([7, 0, 51.55], [1.19, 7.34, 3.47], 'web', 0.33);
  pad([7.72, 0, 51.55], [0.33, 5.74, 2.46], 'velcro');
  pad([7.94, 0, 51.55], [0.2, 4.69, 1.26], 'tag');
  pad([-4.89, 6.07, 44], [3.57, 3.91, 7.7], 'web', 0.58);
  pad([-4.89, 7.93, 45.66], [3.7, 0.74, 3.15], 'rig', 0.2);
  pad([-4.89, 8.31, 44.4], [1.15, 0.41, 1.75], 'belt');
  pad([-4.71, -6.25, 49.19], [3.89, 3.05, 7.82], 'gun', 0.34);
  link([-4.87, -6.22, 52.36], [-5.44, -6.55, 60.1], 0.18, 'rubber', 7, 0.13);

  return finish();
}

function aimingPose(ct) {
  const { form, pad, link, arm, finish } = sculpt();
  // Balaclava, sealed goggles, helmet shell, communications and chin guard.
  form(
    [
      [58.4, 2.7, 2.65, 3.45, 0, 0.63],
      [59.2, 3.7, 2.85, 3.86],
      [60.77, 4.32, 3.58, 3.8],
      [62.3, 4.73, 3.61, 3.63],
      [64.4, 4.65, 3.72, 3.54],
      [67.7, 4.45, 3.84, 3.3],
      [69.5, 2.75, 2.48, 3.1],
    ],
    'mask',
    16,
    0.79,
    0.024,
  );
  if (ct) {
    form(
      [
        [59.08, 1.55, 2.47, 6.35, 0, 0.68],
        [60.2, 1.98, 3.06, 6.55],
        [61.64, 2.36, 3.39, 6.67],
        [62.9, 2.11, 3.27, 6.69, 0, 0.81, 0.55],
        [63.92, 1.14, 1.96, 6.93],
      ],
      'rubber',
      12,
      0.66,
      0.018,
    );
    for (let i = -1; i <= 1; i++)
      link([8.94, 0, 61.7 + 0.49 * i], [8.34, 2.22, 61.35 + 0.49 * i], 0.085, 'steel');
    form(
      [
        [62.93, 4.8, 4.28, 3.97, 0, 0.7, 0.24],
        [63.33, 5.27, 4.4, 3.89, 0, 1, 0.22],
        [65.67, 5.19, 4.51, 3.86],
        [66.1, 4.86, 4.39, 3.86],
      ],
      'ink',
      16,
      0.59,
    );
    for (const s of [-1, 1]) {
      pad([8.9, s * 1.87, 64.45], [1.08, 3.72, 2.26], 'lens', 0.43, [0, -0.06, s * 0.32]);
      pad([9.36, s * 1.95, 65.02], [0.18, 2.93, 0.32], 'reflection', 0.08, [0, -0.06, s * 0.32]);
      link([5, s * 3.26, 60.05], [1, s * 4.18, 64.86], 0.47, 'web');
      pad([3.95, s * 4.47, 63.67], [3.69, 1.92, 5.47], 'rubber', 0.82, [0, -0.22, 0]);
      pad([3.92, s * 5.24, 63.65], [3.28, 1.04, 4.58], 'shell', 0.49, [0, -0.22, 0]);
      pad([4.04, s * 5.72, 63.82], [2.21, 0.48, 2.93], 'rig', 0.19, [0, -0.22, 0]);
      link([3.79, s * 5.57, 66.87], [3.78, s * 5.97, 64.54], 0.23, 'belt');
    }
    link([4.68, -5.36, 62.56], [7.64, -4.18, 60.36], 0.15, 'ink');
    link([7.64, -4.18, 60.36], [9.05, -2.07, 60.74], 0.15, 'ink');
    pad([9.1, -1.57, 60.79], [0.96, 1.84, 1.04], 'belt', 0.32, [0, 0, -0.29]);
    form(
      [
        [64.4, 5.49, 4.75, 3.15, 0, 0.56, 1.24],
        [64.93, 5.89, 5.03, 3.23, 0, 0.96, 1.13],
        [65.38, 5.82, 5.03, 3.23, 0, 1.07, 1.08],
      ],
      'belt',
      18,
      0.9,
    );
    form(
      [
        [65.08, 5.82, 4.96, 3.24, 0, 0.9, 1.13],
        [65.68, 5.93, 5.07, 3.17, 0, 1, 1.02],
        [67.61, 5.72, 4.99, 3.1],
        [69.34, 5.0, 4.49, 2.95],
        [70.74, 3.66, 3.57, 2.86],
        [71.47, 1.96, 2.16, 2.85],
        [71.68, 0.68, 0.8, 2.85],
      ],
      'shell',
      18,
      0.96,
      0.011,
    );
    for (const s of [-1, 1]) {
      pad([2.97, s * 4.95, 66.84], [6.94, 0.75, 1.22], 'gun', 0.25, [0, -0.16, 0]);
      pad([2.66, s * 4.83, 68.23], [3.69, 0.58, 1.68], 'tagDark', 0.16, [s * 0.34, 0, 0]);
      pad([2.66, s * 5.02, 68.22], [3.31, 0.32, 1.25], 'tag', 0.12, [s * 0.34, 0, 0]);
      link([0.73, s * 4.38, 66.55], [1.44, s * 2.55, 70.83], 0.19, 'web');
    }
    pad([8.42, 0, 67.2], [1.22, 2.74, 2.18], 'gun', 0.26, [0, -0.28, 0]);
    pad([9.01, 0, 67.15], [0.44, 1.52, 1.05], 'buckle', 0.13, [0, -0.28, 0]);
    pad([-2.53, 0, 66.49], [1.47, 4.53, 2.8], 'rig', 0.44);
    pad([-3.12, 0, 66.42], [0.46, 3.58, 1.28], 'tag', 0.12);
  } else {
    // Soft watch cap with a folded ribbed brim, scarf, and separate sunglasses.
    form(
      [
        [64.95, 4.98, 4.14, 3.45],
        [66.5, 5.1, 4.48, 3.4],
        [68.2, 4.8, 4.21, 3.15],
        [69.6, 3.9, 3.6, 2.63],
        [70.69, 2.6, 2.4, 2],
        [71.04, 0.6, 0.55, 1.8],
      ],
      'cap',
      18,
      1,
      0.032,
    );
    form(
      [
        [65.22, 5.13, 4.36, 3.64, 0, 0.59, 0.26],
        [65.52, 5.2, 4.6, 3.55],
        [67.26, 5.3, 4.7, 3.21],
        [67.5, 5.05, 4.56, 3.21],
      ],
      'glove',
      22,
      0.95,
      0.018,
    );
    for (const s of [-1, 1]) {
      pad([8.1, s * 1.87, 64.42], [1.48, 3.66, 2.1], 'ink', 0.38, [0, -0.08, s * 0.31]);
      pad([8.78, s * 1.93, 64.96], [0.11, 2.66, 0.29], 'reflection', 0.05, [0, -0.08, s * 0.31]);
      link([7.48, s * 3.24, 64.83], [2.04, s * 3.91, 64.35], 0.22, 'ink');
    }
    form(
      [
        [54.2, 4.7, 4.12, 2.67, 0, 0.71, -2],
        [56.6, 6.19, 5.56, 2.68, 0, 0.97, -1.64],
        [58.79, 5.72, 5.23, 3.02, 0, 0.81, -0.76],
        [60.86, 5.48, 4.35, 3.59],
        [62.91, 5.32, 4.12, 3.69, 0, 1, 0.82],
      ],
      'wrap',
      18,
      0.81,
      0.047,
    );
    for (const [z, rx, ry, x] of [
      [56.21, 6.34, 5.66, 2.68],
      [57.12, 6.34, 5.66, 2.68],
      [60.28, 5.72, 4.57, 3.56],
      [61.12, 5.65, 4.48, 3.56],
    ])
      form(
        [
          [z, rx, ry, x, 0, 0.92, -0.49],
          [z + 0.36, rx, ry, x, 0, 1, -0.49],
        ],
        'weave',
        18,
        0.82,
        0.038,
      );
  }
  // Relaxed shooting stance. Right elbow tucked and left forearm reaching the handguard.
  for (const s of [-1, 1]) {
    const shoulder = [1.66, s * 8.13, 54.01],
      elbow = s < 0 ? [4.6, -11.3, 42.93] : [11.75, 8.39, 46.23];
    const wrist = s < 0 ? [13.87, -4.73, 54.25] : [21.94, -1.62, 55.22];
    arm(
      shoulder,
      elbow,
      [
        [-0.27, 1.83, 0.8],
        [-0.18, 3.36, 1],
        [0.015, 3.87, 1],
        [0.21, 3.64, 0.95],
        [0.33, 3.44, 0.82, 0.36],
        [0.5, 3.56, 1, -0.3],
        [0.68, 3.42, 1, 0.38],
        [0.8, 2.99, 0.67, 0.5],
        [0.93, 3.19, 0.95, -0.3],
        [1.08, 2.63, 0.77],
        [1.16, 1.56, 0.68],
      ],
      'jacket',
    );
    arm(
      shoulder,
      elbow,
      [
        [0.21, 3.68, 0.77],
        [0.25, 3.71, 0.9],
        [0.56, 3.67, 1],
        [0.62, 3.54, 0.76],
      ],
      'fold',
      0.009,
    );
    const patch = s < 0 ? [3.25, -12.55, 49.71] : [5.57, 11.31, 51.07],
      y = s < 0 ? -0.19 : -0.85;
    pad(patch, [4.68, 0.88, 4.79], 'fold', 0.27, [s * 0.11, y, 0]);
    pad([patch[0], patch[1] + 0.45 * s, patch[2]], [3.69, 0.48, 3.5], 'velcro', 0.21, [s * 0.11, y, 0]);
    pad([patch[0], patch[1] + 0.77 * s, patch[2] + 0.29], [3.22, 0.22, 1.5], 'tag', 0.095, [s * 0.11, y, 0]);
    pad([patch[0] + 0.64, patch[1] + 0.95 * s, patch[2] + 0.64], [0.37, 0.14, 1.29], 'ivory', 0.04, [
      s * 0.11,
      y,
      0,
    ]);
    arm(
      elbow,
      wrist,
      [
        [-0.16, 1.88, 0.76],
        [0, 2.94, 0.94],
        [0.17, 3.06, 1.09, 0.38],
        [0.28, 2.69, 0.71, -0.31],
        [0.42, 2.94, 1.02, 0.39],
        [0.57, 2.64, 0.91],
        [0.66, 2.38, 0.64, 0.38],
        [0.77, 2.58, 1.05, -0.14],
        [0.91, 2.06, 0.91],
        [0.98, 1.89, 0.72],
      ],
      'jacket',
    );
    arm(
      elbow,
      wrist,
      [
        [0.86, 2.29, 0.88],
        [0.91, 2.26, 1],
        [1.01, 2.08, 0.8],
      ],
      'fold',
      0.012,
    );
    arm(
      elbow,
      wrist,
      [
        [0.97, 1.94, 0.79],
        [1.09, 1.92, 0.86],
      ],
      'rubber',
      0,
    );
  }
  pad([15.28, -4.5, 55.67], [5.22, 3.38, 4.06], 'glove', 0.72, [0, -0.56, 0.14]);
  pad([22.83, -2.36, 56.12], [5.87, 4.57, 3.04], 'glove', 0.88, [0, -0.07, -0.12]);
  for (let i = 0; i < 4; i++) {
    pad([21.39 + i * 1.04, -4.06, 57.21], [1.12, 1.74, 2.67], 'glove', 0.52, [0, 0.12, 0]);
    pad([16.88, -3.59, 54.1 + i * 0.97], [2.88, 2.81, 0.92], 'glove', 0.36, [0, -0.07, 0.37]);
  }
  pad([16.76, -5.8, 57.28], [3.8, 1.34, 1.21], 'rubber', 0.34, [0, -0.14, -0.08]);
  // Original generic short carbine. A rigid silhouette with stock, magazine,
  // receiver, handguard, fore-end, muzzle, optic and sling attachment.
  const y = -3.28,
    z = 59.03;
  pad([6.4, y, z - 1.25], [2.23, 3.05, 6.27], 'rubber', 0.38, [0, -0.15, 0]);
  pad([9.82, y, z - 0.48], [7.77, 2.27, 3.71], 'gun', 0.38, [0, -0.04, 0]);
  pad([8.56, y, z - 2.04], [5.8, 2.23, 2.09], 'gun', 0.33, [0, -0.35, 0]);
  pad([16.76, y, z - 0.35], [9.8, 2.69, 4.1], 'gun', 0.36);
  pad([15.4, y, z - 4.32], [2.51, 2.2, 6.2], 'rubber', 0.27, [0, 0.28, 0]);
  pad([19.3, y, z - 5.28], [3.76, 2.24, 8.49], 'gun', 0.34, [0, -0.18, 0]);
  pad([20.27, y, z - 9.62], [3.97, 2.49, 1.75], 'rail', 0.23, [0, -0.34, 0]);
  for (const s of [-1, 1]) {
    pad([17.61, y + s * 1.36, z + 0.22], [5.39, 0.3, 1.59], 'rail');
    pad([18.1, y + s * 1.48, z + 0.4], [3, 0.27, 0.47], 'steel');
    pad([20.22, y + s * 1.09, z - 6.3], [0.42, 0.19, 4.94], 'rail', 0.06, [0, -0.18, 0]);
    link([13.6, y + s * 1.42, z - 0.2], [13.6, y + s * 1.71, z - 0.2], 0.27, 'steel', 7);
  }
  pad([25.94, y, z], [9.73, 2.7, 2.86], 'gun', 0.5);
  pad([21.66, y, z + 1.74], [18.87, 2.07, 0.68], 'rail');
  for (let i = 0; i < 7; i++) {
    pad([21.44 + i * 1.44, y, z + 2.05], [0.81, 2.02, 0.36], 'steel', 0.08);
    for (const s of [-1, 1]) pad([22.01 + i * 1.22, y + s * 1.35, z + 0.27], [0.81, 0.27, 0.7], 'ink', 0.09);
  }
  link([30.56, y, z], [36.55, y, z], 0.7, 'steel', 10);
  link([35.25, y, z], [39.18, y, z], 1.03, 'rail', 12);
  link([39.19, y, z], [39.26, y, z], 0.67, 'ink', 10);
  pad([30.27, y, z + 2.43], [1.08, 0.87, 2.81], 'gun');
  pad([16.33, y, z + 2.43], [4.42, 2.16, 0.77], 'gun');
  link([14.35, y, z + 3.73], [18.86, y, z + 3.73], 1.49, 'rail', 12);
  link([18.87, y, z + 3.73], [18.95, y, z + 3.73], 1.08, 'reflection', 12);
  link([16.33, y, z + 4.7], [16.33, y, z + 5.58], 0.76, 'steel', 8);
  return finish();
}

function thigh(s) {
  const { form, pad, finish } = sculpt();
  form(
    [
      [-17, 2.1, 2],
      [-15.78, 3.08, 3.04],
      [-14.6, 3.4, 3.23, 0, 0, 0.81, 0.31],
      [-13.53, 3.18, 3.07, 0, 0, 0.71, -0.49],
      [-12.38, 3.81, 3.49, 0.15, 0, 1, 0.35],
      [-9.62, 3.88, 3.68, 0.11, 0, 0.88],
      [-6.22, 4.41, 3.77, 0.25],
      [-3.19, 4.74, 3.87],
      [0.03, 4.33, 3.64, -0.18, 0, 0.72],
      [2.72, 3.52, 2.98, -0.35, 0, 0.68],
    ],
    'trouser',
    14,
    0.94,
    0.043,
  );
  form(
    [
      [-12.65, 3.96, 3.68, 0, 0, 0.71],
      [-11.59, 3.93, 3.68],
    ],
    'belt',
    12,
  );
  pad([-0.3, 3.67 * s, -7.39], [6.8, 2.04, 7.21], 'fold', 0.69, [s * -0.08, -0.09, 0]);
  pad([-0.26, 4.51 * s, -7.47], [5.96, 1.25, 6.66], 'trouser', 0.51, [s * -0.08, -0.09, 0]);
  pad([-0.22, 5.06 * s, -5.58], [6.14, 0.79, 2.58], 'fold', 0.31, [0, -0.09, 0]);
  pad([-0.17, 5.41 * s, -6.03], [1.1, 0.38, 1.62], 'belt', 0.1);
  if (s < 0) {
    pad([0.49, -5.47, -6.78], [4.21, 1.59, 6.79], 'rig', 0.41, [0, 0.11, 0]);
    pad([0.11, -5.91, -3.62], [3.36, 1.33, 3.23], 'gun', 0.25, [0, -0.14, 0]);
  }
  return finish();
}
function shin() {
  const { form, pad, finish } = sculpt();
  form(
    [
      [-16.49, 1.91, 1.87, 0, 0, 0.62],
      [-13.9, 2.37, 2.28, -0.19],
      [-11.5, 2.65, 2.5, -0.3, 0, 0.78, 0.15],
      [-10.98, 3.02, 2.87, -0.33],
      [-9.81, 2.72, 2.62, -0.44, 0, 0.86, -0.41],
      [-8.71, 3.21, 2.86, -0.53],
      [-6.4, 3.44, 3.06, -0.37],
      [-4, 3.17, 2.86, -0.11, 0, 0.84, 0.46],
      [-2.24, 3.36, 3.09, 0.08],
      [0, 3.24, 3.08],
      [1.78, 2.4, 2.17],
    ],
    'trouser',
    13,
    1,
    0.043,
  );
  form(
    [
      [-4.93, 3.39, 3.13, -0.26, 0, 0.81],
      [-3.76, 3.36, 3.14, -0.15],
    ],
    'belt',
  );
  pad([2.72, 0, -1.88], [2.67, 5.8, 6.29], 'belt', 0.94, [0, -0.09, 0]);
  pad([3.7, 0, -1.91], [1.81, 5.26, 5.39], 'rig', 0.86, [0, -0.09, 0]);
  for (let i = 0; i < 3; i++) pad([4.49, 0, -3.22 + i * 1.27], [0.53, 3.3 + i * 0.09, 0.52], 'web', 0.19);
  form(
    [
      [-16.82, 2.45, 2.2],
      [-14, 2.83, 2.55, -0.11],
      [-12.9, 3.01, 2.83, -0.19],
      [-11.78, 3.05, 2.98, -0.32],
      [-11.55, 2.87, 2.81, -0.32],
    ],
    'boot',
    12,
    0.84,
  );
  return finish();
}
function boot() {
  const { form, pad, link, finish } = sculpt();
  form(
    [
      [-3.85, 4.51, 2.09, 1.82],
      [-3.46, 4.78, 2.32, 1.81],
      [-2.51, 4.83, 2.32, 1.89],
      [-2.28, 4.58, 2.21, 1.86],
    ],
    'rubber',
    14,
    0.61,
  );
  form(
    [
      [-2.58, 4.65, 2.24, 1.81],
      [-1.48, 4.62, 2.22, 1.77],
      [-0.56, 4.03, 2.2, 1.32],
      [0.38, 3.22, 2.16, 0.58],
      [1.52, 2.76, 2.32, -0.04],
      [2.77, 2.61, 2.37, -0.11],
    ],
    'boot',
    14,
    0.68,
  );
  pad([5.13, 0, -1.42], [3.06, 4.16, 1.91], 'glove', 0.69);
  for (let i = 0; i < 4; i++)
    link([3.84 - i * 0.44, -1.31, -0.24 + i * 0.63], [3.84 - i * 0.44, 1.31, -0.19 + i * 0.63], 0.17, 'web');
  return finish();
}

let assets, material;
const halfStep = 16.33;
const up = V(),
  forward = V(),
  side = V(),
  stance = V(),
  knee = V(),
  rotation = new T.Matrix4();
function connect(obj, a, b) {
  up.subVectors(a, b);
  const len = up.length();
  up.normalize();
  forward.crossVectors(axes[1], up).normalize();
  side.crossVectors(up, forward);
  obj.position.copy(a);
  obj.quaternion.setFromRotationMatrix(rotation.makeBasis(forward, side, up));
  obj.scale.z = len / halfStep;
}

export function mannequin() {
  if (!assets) {
    assets = [upperBody(), thigh(-1), thigh(1), shin(), boot(), [aimingPose(true)[0], aimingPose(false)[1]]];
    material = new T.MeshPhongMaterial({
      vertexColors: true,
      emissive: 0x08090a,
      specular: 0x191c1c,
      shininess: 15,
    });
    // Generate a muted cloth pattern in bind space so it moves with each limb.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute float fabric; varying vec4 gear;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n gear=vec4(position,fabric);',
        );
      shader.fragmentShader = [
        'varying vec4 gear;',
        'float fiberHash(vec3 p){',
        '  p=fract(p*vec3(.1031,.103,.0973)); p+=dot(p,p.yxz+33.33);',
        '  return fract((p.x+p.y)*p.z);',
        '}',
        'float fiberNoise(vec3 p){',
        ' vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);',
        ' float a=mix(fiberHash(i),fiberHash(i+vec3(1,0,0)),f.x);',
        ' float b=mix(fiberHash(i+vec3(0,1,0)),fiberHash(i+vec3(1,1,0)),f.x);',
        ' float c=mix(fiberHash(i+vec3(0,0,1)),fiberHash(i+vec3(1,0,1)),f.x);',
        ' float d=mix(fiberHash(i+vec3(0,1,1)),fiberHash(i+vec3(1,1,1)),f.x);',
        ' return mix(mix(a,b,f.y),mix(c,d,f.y),f.z);',
        '}',
        shader.fragmentShader,
      ]
        .join('\n')
        .replace(
          '#include <color_fragment>',
          [
            '#include <color_fragment>',
            'vec3 uvw=gear.xyz*vec3(.47,.49,.68);',
            'float k=length(fwidth(uvw));',
            'float grit=fiberHash(floor(gear.xyz*12.));',
            'float tone=fiberNoise(uvw)+.52*fiberNoise(uvw*2.23)+.32*fiberNoise(uvw*5.22);',
            'float fuzz=min(.21,.014+k*.12);',
            'float albedo=.47+.36*smoothstep(.73-fuzz,.73+fuzz,tone)+.29*smoothstep(.91-fuzz,.91+fuzz,tone)+.37*smoothstep(1.15-fuzz,1.15+fuzz,tone);',
            'float amount=gear.w*(1.-smoothstep(.52,1.75,k));',
            'diffuseColor.rgb*=mix(1.,albedo,amount)*(1.+(grit-.5)*.22*(1.-smoothstep(.14,.42,k)));',
          ].join('\n'),
        );
    };
  }
  const figure = new T.Group(),
    body = new T.Group(),
    bones = [];
  function mesh(parent, index) {
    const object = new T.Mesh(assets[index][0], material);
    parent.add(object);
    bones.push([object, index]);
    return object;
  }
  figure.add(body);
  mesh(body, 0).position.z = -35;
  const shoulders = new T.Group();
  body.add(shoulders);
  shoulders.position.set(1.6, 0, 20.2);
  mesh(shoulders, 5).position.set(-1.6, 0, -55.2);
  const legs = [-1, 1].map((s, i) => ({
    s,
    high: mesh(figure, 1 + i),
    low: mesh(figure, 3),
    foot: mesh(figure, 4),
    hip: V(),
    ankle: V(),
  }));
  let role = -1;
  return {
    figure,
    update(p, tick, highlight) {
      if (p.team !== 2 && p.team !== 3) {
        figure.visible = false;
        return;
      }
      figure.visible = true;
      figure.position.set(p.x, p.y, p.z);
      figure.rotation.z = p.yaw * (PI / 180);
      // Side, not the observer or thrower, determines the model. Layer 1 is for ally outlines only.
      const next = p.team === 3 ? 0 : 1;
      for (const [obj] of bones) obj.layers.mask = highlight ? 6 : 4;
      if (role !== next) {
        for (const [obj, index] of bones) obj.geometry = assets[index][next];
        role = next;
      }
      const duck = min(1, max(0, p.duck || 0)),
        moving = min(1, max(0, (p.speed || 0) / 185));
      const phase = tick * 0.188 + (Number(p.id) || 0) * 1.72;
      const sway = sin(phase),
        drive = cos(phase);
      const x = -5.5 * duck,
        h = 35.23 - 16.31 * duck - moving * (1.89 + 0.74 * abs(sway)) * (1 - 0.85 * duck);
      body.position.set(x, 0.58 * drive * moving, h);
      body.rotation.set(0.012 * moving * sway, 0.041 + 0.167 * duck + 0.029 * moving, 0.044 * moving * sway);
      shoulders.rotation.y =
        -body.rotation.y + 0.015 + 0.019 * moving * sway + max(-0.35, min(0.35, ((p.pitch || 0) * PI) / 180));
      for (const { s, high, low, foot, hip, ankle } of legs) {
        const lift = max(0, s * drive) * moving * (1 - 0.55 * duck);
        hip.set(x, s * 3.65 + 0.58 * drive * moving, h);
        ankle.set(
          s * (3.78 * (1 - moving) + sway * moving * (10.56 - 3.43 * duck)),
          s * (5.95 + 0.91 * duck - 0.94 * moving),
          3.85 + lift * 4.78,
        );
        up.subVectors(hip, ankle);
        const d = up.length();
        up.normalize();
        stance.set(1, s * (0.155 + 0.19 * duck), 0);
        stance.addScaledVector(up, -stance.dot(up)).normalize();
        knee
          .addVectors(hip, ankle)
          .multiplyScalar(0.5)
          .addScaledVector(stance, sqrt(max(0, halfStep * halfStep - d * d * 0.25)));
        connect(high, hip, knee);
        connect(low, knee, ankle);
        foot.position.copy(ankle);
        foot.rotation.set(0, lift * 0.18, s * (0.15 + 0.16 * duck));
      }
    },
  };
}
