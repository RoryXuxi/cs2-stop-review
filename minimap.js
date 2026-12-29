(() => {
  'use strict';
  window.makeMinimap = (xyz, map) => {
    let mesh = xyz;
    const w = 1024,
      h = 576;
    function paint(ctx, { cx, cy, scale, z }) {
      if (!mesh || !mesh.length || mesh.length % 9 || !Number.isFinite(cx + cy + scale + z) || scale <= 0)
        return false;
      // A single global slice hides upper walkways and lower tunnels. Anchor
      // every slice to the selected event; never change floors mid-clip.
      const nuke = /nuke/i.test(map);
      const base = nuke
        ? z < -710
          ? -742
          : z < -580
            ? -649
            : z > -300
              ? Math.min(-40, z)
              : -398
        : /dust2/i.test(map)
          ? z < -65
            ? -103
            : z > 90
              ? 80
              : 31
          : z;
      const ceiling = base + (nuke ? 107 : 124);
      const cut = base + 57,
        f = mesh,
        N = w * h;
      const floor = new Float32Array(N).fill(-1e5);
      // Many collision meshes are intentionally open on top. Counting all
      // crossings up to the sky falsely seals tunnels, hallways and doorways.
      // Instead find the nearest face above the cut. A downward face marks
      // overhead cover, not a wall, no matter what lies above it.
      const overhead = new Float32Array(N).fill(Infinity),
        facing = new Int8Array(N);
      // Thin walls, rails and the sides of silos have no projected top-down
      // area. Intersect them with the selected plane instead of dropping them.
      const side = new Uint8Array(N);
      let budget = 135000000;
      function trace(ax, ay, az, bx, by, bz, cx, cy, cz) {
        const u = (cut - az) / (bz - az),
          v = (cut - az) / (cz - az);
        const sx = ax + u * (bx - ax),
          sy = ay + u * (by - ay);
        const dx = ax + v * (cx - ax) - sx,
          dy = ay + v * (cy - ay) - sy;
        const length = Math.max(Math.abs(dx), Math.abs(dy));
        if (length < 0.8) return;
        const steps = Math.min(2048, Math.ceil(length));
        budget -= steps;
        for (let j = 0; j <= steps; j++) {
          const x = Math.round(sx + (dx * j) / steps),
            y = Math.round(sy + (dy * j) / steps);
          if (x >= 0 && x < w && y >= 0 && y < h) side[x + y * w] = 1;
        }
      }
      for (let i = 0; i < f.length; i += 9) {
        if (budget < 0) return false;
        const x0 = 512 + (f[i] - cx) * scale,
          y0 = 266 - (f[i + 1] - cy) * scale,
          x1 = 512 + (f[i + 3] - cx) * scale,
          y1 = 266 - (f[i + 4] - cy) * scale,
          x2 = 512 + (f[i + 6] - cx) * scale,
          y2 = 266 - (f[i + 7] - cy) * scale;
        const l = Math.max(0, Math.ceil(Math.min(x0, x1, x2))),
          r = Math.min(w - 1, Math.floor(Math.max(x0, x1, x2)));
        if (l > r + 1) continue;
        const t = Math.max(0, Math.ceil(Math.min(y0, y1, y2))),
          b = Math.min(h - 1, Math.floor(Math.max(y0, y1, y2)));
        if (t > b + 1) continue;
        const ax = x1 - x0,
          ay = y1 - y0,
          bx = x2 - x0,
          by = y2 - y0,
          det = ax * by - bx * ay;
        const z0 = f[i + 2],
          az = f[i + 5] - z0,
          bz = f[i + 8] - z0;
        const z1 = f[i + 5],
          z2 = f[i + 8];
        const a0 = z0 > cut,
          a1 = z1 > cut,
          a2 = z2 > cut;
        if (
          (a0 !== a1 || a0 !== a2) &&
          Math.max(Math.abs(az), Math.abs(bz)) > 12 &&
          Math.abs(det) < 0.38 * scale * Math.max(Math.abs(ay * bz - by * az), Math.abs(ax * bz - bx * az))
        ) {
          if (a0 === a1) trace(x2, y2, z2, x0, y0, z0, x1, y1, z1);
          else if (a0 === a2) trace(x1, y1, z1, x0, y0, z0, x2, y2, z2);
          else trace(x0, y0, z0, x1, y1, z1, x2, y2, z2);
        }
        if (l > r || t > b || Math.abs(det) < 0.05) continue;
        budget -= (r - l + 1) * (b - t + 1);
        const nz = det < 0 ? 1 : -1;
        const ux = by / det,
          uy = -bx / det,
          vx = -ay / det,
          vy = ax / det;
        for (let y = t; y <= b; y++) {
          let u = (l - x0) * ux + (y - y0) * uy,
            v = (l - x0) * vx + (y - y0) * vy;
          for (let x = l; x <= r; x++, u += ux, v += vx) {
            if (u < 0 || v < 0 || u + v > 1) continue;
            const k = y * w + x,
              alt = z0 + u * az + v * bz;
            if (alt > cut) {
              if (alt < overhead[k]) {
                overhead[k] = alt;
                facing[k] = nz;
              }
            } else if (nz > 0 && alt > floor[k] && alt > base - 330) floor[k] = alt;
          }
        }
      }
      const img = ctx.createImageData(w, h),
        pix = img.data;
      const wall = new Uint8Array(N);
      let open = 0;
      for (let k = 0; k < N; k++) {
        const top = facing[k] > 0;
        if (top && overhead[k] <= ceiling) floor[k] = overhead[k];
        wall[k] = (top && overhead[k] > ceiling) || floor[k] < -9e4;
        if (!wall[k]) open++;
      }
      if (open < 64) return false;
      // Suppress isolated single-pixel gaps at triangle seams.
      for (let k = w + 1; k < N - w - 1; k++)
        if (
          wall[k - 1] === wall[k + 1] &&
          wall[k - w] === wall[k + w] &&
          wall[k - 1] === wall[k - w] &&
          wall[k] !== wall[k - 1]
        ) {
          wall[k] = wall[k - 1];
          floor[k] = floor[k - 1];
        }
      const near = [1, -1, w, -w],
        corners = [1 + w, 1 - w, -1 + w, -1 - w];
      const grid = scale < 0.24 ? scale * 256 : scale * 128,
        dx = 512 - cx * scale,
        dy = 266 + cy * scale;
      const gx = new Float32Array(w);
      function line(x) {
        return Math.max(0, 1 - Math.abs(x - grid * Math.round(x / grid)));
      }
      for (let x = 0; x < w; x++) gx[x] = line(x - dx);
      for (let y = 0, k = 0; y < h; y++) {
        const gy = line(y - dy);
        for (let x = 0; x < w; x++, k++) {
          const solid = wall[k],
            level = floor[k],
            j = k * 4;
          let edge = 0,
            border = 0,
            drop = 0,
            rise = 0;
          if (x > 1 && x < w - 2 && y > 1 && y < h - 2) {
            for (let i = 0; i < 4; i++) {
              const d = near[i],
                u = k + d;
              if (wall[u] !== solid) edge = 1;
              else if (!solid) {
                const dz = level - floor[u];
                if (dz > drop) drop = dz;
                if (-dz > rise) rise = -dz;
              }
              if (wall[k + corners[i]] !== solid) edge = Math.max(0.66, edge);
              if (wall[k + 2 * d] !== solid) border = 1;
            }
          }
          const gridShade = Math.max(gx[x], gy),
            grain = ((x * 947 + y * 331 + ((x * y) % 79)) % 13) / 13 - 0.5;
          let r, g, b;
          if (solid) {
            const hatch = (x + y) % 9 === 0 ? 3 : 0;
            const a = hatch + grain * 1.8 + gridShade * 3.2 + border * 6;
            r = 11 + a;
            g = 23 + a;
            b = 36 + a;
            if (edge) {
              r += edge * 120;
              g += edge * 144;
              b += edge * 147;
            }
          } else {
            const elevated = facing[k] > 0 && overhead[k] <= ceiling;
            const cover =
              k > 7 * w + 6 && x >= 5 ? wall[k - 6 * w - 5] + wall[k - 4 * w - 3] + wall[k - 2 * w - 2] : 0;
            const a =
              Math.max(-19, Math.min(14, (level - base) * 0.14)) +
              grain * 3.4 +
              gridShade * 6.7 +
              (elevated ? 12 : 0) -
              cover * 5 -
              border * 6;
            r = 46 + a;
            g = 69 + a;
            b = 88 + a;
            if (edge) {
              r += edge * 45;
              g += edge * 55;
              b += edge * 58;
            } else if (side[k]) {
              r += 58;
              g += 73;
              b += 71;
            } else if (drop > 7 || rise > 7) {
              const v = drop > rise ? Math.min(48, drop * 0.87) : -Math.min(27, rise * 0.5);
              r += v;
              g += v;
              b += v;
            }
          }
          const shade = 1 - 0.096 * (((x - 512) * (x - 512)) / 262144 + ((y - 266) * (y - 266)) / 82944);
          pix[j] = r * shade;
          pix[j + 1] = g * shade;
          pix[j + 2] = b * shade;
          pix[j + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      return true;
    }
    return {
      paint,
      close() {
        mesh = null;
      },
    };
  };
})();
