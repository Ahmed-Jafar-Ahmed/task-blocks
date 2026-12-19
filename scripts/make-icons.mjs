// Generates the app icons (PNG + SVG) with no dependencies: two task cards locked together.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = '#1d4a3b';
// x, y, width, height, corner radius, color — on a 100×100 canvas
const SHAPES = [
  [18, 24, 64, 23, 4, '#fbfaf5'], [18, 24, 16, 23, 4, '#6a9ff0'],
  [18, 51, 64, 23, 4, '#fbfaf5'], [18, 51, 16, 23, 4, '#f2c63c'],
  [44, 44, 13, 13, 6.5, '#fbfaf5'],
  [42, 32, 30, 5, 2.5, '#1b3a30'], [42, 62, 22, 5, 2.5, '#1b3a30'],
];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const shapes = SHAPES.map(([x, y, w, h, r, c]) => [x, y, w, h, r, rgb(c)]);
  const bg = rgb(BG);
  const colorAt = (x, y) => {
    let col = bg;
    for (const [sx, sy, w, h, r, c] of shapes) {
      const lx = x - sx, ly = y - sy;
      if (lx < 0 || ly < 0 || lx >= w || ly >= h) continue;
      const dx = Math.max(r - lx, 0, lx - (w - r)), dy = Math.max(r - ly, 0, ly - (h - r));
      if (dx * dx + dy * dy <= r * r) col = c;
    }
    return col;
  };
  const N = 3; // samples per pixel side, for smooth corners
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const c = colorAt(((x + (i + 0.5) / N) * 100) / size, ((y + (j + 0.5) / N) * 100) / size);
        for (let k = 0; k < 3; k++) sum[k] += c[k];
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(sum[k] / (N * N));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const rects = SHAPES.map(([x, y, w, h, r, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${BG}"/>${rects}</svg>`;

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192));
writeFileSync('public/icons/icon-512.png', png(512));
writeFileSync('public/icons/apple-touch-icon.png', png(180));
writeFileSync('public/icons/icon.svg', svg);
console.log('icons written');
