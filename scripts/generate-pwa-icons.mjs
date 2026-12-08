import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

const COLORS = {
  bg: hexToRgb('#faf8f5'),
  white: hexToRgb('#ffffff'),
  bodyStroke: hexToRgb('#d6d3d1'),
  keyLine: hexToRgb('#e7e5e4'),
  blackKey: hexToRgb('#334155'),
  accentDot: hexToRgb('#3b82f6'),
};

/**
 * Signed distance to an axis-aligned rounded rectangle.
 * Returns <= 0 inside, > 0 outside.
 */
function sdRoundedRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const dx = Math.abs(px - cx) - hw;
  const dy = Math.abs(py - cy) - hh;
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(dx, dy), 0) - r;
}

/**
 * Sample the SVG icon at viewBox coordinates (x, y) in [0, 128].
 */
function sampleIcon(x, y) {
  let [r, g, b] = COLORS.bg;

  // 1. Piano body rounded rect (x=16, y=24, w=96, h=80, rx=14, fill=#ffffff, stroke=#d6d3d1, width=4)
  const bodyDist = sdRoundedRect(x, y, 16, 24, 96, 80, 14);
  if (bodyDist <= 0) {
    [r, g, b] = COLORS.white;
  }

  // 2. Vertical key divider lines at x=48 and x=80, y=26..102, stroke=#e7e5e4, width=3
  if (y >= 26 && y <= 102) {
    if (Math.abs(x - 48) <= 1.5 || Math.abs(x - 80) <= 1.5) {
      [r, g, b] = COLORS.keyLine;
    }
  }

  // Body stroke centered on perimeter (width=4 -> half-width=2)
  if (Math.abs(bodyDist) <= 2) {
    [r, g, b] = COLORS.bodyStroke;
  }

  // 3. Dark slate black keys (x=38, y=24, w=18, h=48, rx=4) and (x=70, y=24, w=18, h=48, rx=4)
  if (
    sdRoundedRect(x, y, 38, 24, 18, 48, 4) <= 0 ||
    sdRoundedRect(x, y, 70, 24, 18, 48, 4) <= 0
  ) {
    [r, g, b] = COLORS.blackKey;
  }

  // 4. Blue melody accent dot (cx=96, cy=84, r=10)
  if (Math.hypot(x - 96, y - 84) <= 10) {
    [r, g, b] = COLORS.accentDot;
  }

  return [r, g, b];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width, height, rgbBuffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB (opaque)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0
    rgbBuffer.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIconPng(size) {
  const ss = 4; // 4x4 supersampling for clean anti-aliasing
  const sampleCount = ss * ss;
  const rgb = Buffer.alloc(size * size * 3);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;

      for (let sy = 0; sy < ss; sy += 1) {
        const vy = ((py + (sy + 0.5) / ss) / size) * 128;
        for (let sx = 0; sx < ss; sx += 1) {
          const vx = ((px + (sx + 0.5) / ss) / size) * 128;
          const [r, g, b] = sampleIcon(vx, vy);
          rSum += r;
          gSum += g;
          bSum += b;
        }
      }

      const idx = (py * size + px) * 3;
      rgb[idx] = Math.round(rSum / sampleCount);
      rgb[idx + 1] = Math.round(gSum / sampleCount);
      rgb[idx + 2] = Math.round(bSum / sampleCount);
    }
  }

  return encodeRgbPng(size, size, rgb);
}

const TARGETS = [
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
];

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
for (const target of TARGETS) {
  const outPath = path.join(PUBLIC_DIR, target.file);
  const png = renderIconPng(target.size);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${target.file} (${target.size}x${target.size}, ${png.length} bytes)`);
}
