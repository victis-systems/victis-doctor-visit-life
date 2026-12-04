// Draws Doctor Visit Life's icon (a clipboard with a blue cross on Victis blue) as PNGs, with no image libraries.
//   node scripts/make-icons.mjs
// Writes icon-192.png, icon-512.png, icon-maskable-512.png, the F-Droid icon and the Android launcher PNGs.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const clamp = (v) => Math.max(0, Math.min(1, v));

// Signed distance to a rounded box centred at (cx, cy) with half sizes (hw, hh) and corner radius r.
function box(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const fill = (d, sharp) => clamp(0.5 - d * sharp);

// u, v in 0..1 across the drawing area. `scale` shrinks the art toward the centre (for maskable and round icons).
// A clipboard with a page, a blue cross and two lines of writing, on Victis blue.
function art(u, v, { scale = 1, round = false, bg = true, sharp = 400 } = {}) {
  const x = (u - 0.5) / scale + 0.5;
  const y = (v - 0.5) / scale + 0.5;
  let col = bg ? mix([47, 95, 153], [24, 48, 82], clamp(Math.hypot(u - 0.3, v - 0.2) * 1.1)) : [0, 0, 0];
  let alpha = bg ? 1 : 0;
  const paint = (a, c) => { if (a > 0) { col = mix(col, c, a); alpha = Math.max(alpha, a); } };
  paint(fill(box(x, y, 0.5, 0.53, 0.25, 0.31, 0.05), sharp), [236, 242, 250]); // board edge
  paint(fill(box(x, y, 0.5, 0.55, 0.215, 0.27, 0.03), sharp), [255, 255, 255]); // page
  paint(fill(box(x, y, 0.5, 0.24, 0.10, 0.045, 0.03), sharp), [120, 150, 190]); // clip
  // Cross.
  const cross = Math.min(box(x, y, 0.5, 0.47, 0.035, 0.105, 0.012), box(x, y, 0.5, 0.47, 0.105, 0.035, 0.012));
  paint(fill(cross, sharp), [47, 111, 192]);
  // Lines of writing.
  paint(fill(box(x, y, 0.5, 0.67, 0.13, 0.014, 0.014), sharp), [170, 185, 205]);
  paint(fill(box(x, y, 0.47, 0.73, 0.10, 0.014, 0.014), sharp), [170, 185, 205]);
  if (round) alpha *= clamp(0.5 - (Math.hypot(u - 0.5, v - 0.5) - 0.5) * 300);
  return [...col, Math.round(alpha * 255)];
}

function write(path, size, opts) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, png(size, (x, y) => art((x + 0.5) / size, (y + 0.5) / size, opts)));
}

write(join(root, "icon-192.png"), 192, {});
write(join(root, "icon-512.png"), 512, {});
write(join(root, "icon-maskable-512.png"), 512, { scale: 0.8 });
write(join(root, "fastlane/metadata/android/en-US/images/icon.png"), 512, {});
const res = join(root, "android-app/android/app/src/main/res");
for (const [dpi, size] of [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]]) {
  write(join(res, `mipmap-${dpi}/ic_launcher.png`), size, { scale: 0.86 });
  write(join(res, `mipmap-${dpi}/ic_launcher_round.png`), size, { scale: 0.8, round: true });
}
// Feature graphic (1024x500): the clipboard on the left of a wide blue field.
const fw = 1024, fh = 500;
{
  const raw = Buffer.alloc((fw * 4 + 1) * fh);
  for (let y = 0; y < fh; y++) {
    raw[y * (fw * 4 + 1)] = 0;
    for (let x = 0; x < fw; x++) {
      const u = (x - (fw - fh) * 0.15) / fh, v = y / fh;
      const [r, g, b] = u >= 0 && u <= 1 ? art(u, v, { scale: 0.7 }) : mix([47, 95, 153], [24, 48, 82], clamp(Math.hypot(x / fw - 0.3, v - 0.2)));
      const o = y * (fw * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(fw, 0); ihdr.writeUInt32BE(fh, 4); ihdr[8] = 8; ihdr[9] = 6;
  const p = join(root, "fastlane/metadata/android/en-US/images/featureGraphic.png");
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
}
console.log("icons written");
