// Draws the app icon (a coin split in two) as SVG and PNG, without image tools.
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const GREEN = [31, 77, 58];
const CREAM = [251, 246, 234];
const GOLD = [212, 179, 106];
const out = (name, data) => writeFileSync(new URL(`../public/icons/${name}`, import.meta.url), data);

out('icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#1f4d3a"/><g fill="#fbf6ea" transform="rotate(30 50 50)"><path d="M46 24a26 26 0 0 0 0 52z"/><path d="M54 24a26 26 0 0 1 0 52z" fill="#d4b36a"/></g></svg>\n`);

function colour(x, y) { // in a 100×100 square
  const a = -Math.PI / 6;
  const dx = (x - 50) * Math.cos(a) - (y - 50) * Math.sin(a);
  const dy = (x - 50) * Math.sin(a) + (y - 50) * Math.cos(a);
  const inside = Math.abs(dx) >= 4 && Math.hypot(Math.abs(dx) - 4, dy) <= 26;
  return !inside ? GREEN : dx < 0 ? CREAM : GOLD;
}

function png(size) {
  const rows = Buffer.alloc((size * 3 + 1) * size);
  const S = 4; // samples per side, for smooth edges
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0];
    for (let i = 0; i < S * S; i++) colour(((x + ((i % S) + 0.5) / S) / size) * 100, ((y + (Math.floor(i / S) + 0.5) / S) / size) * 100).forEach((c, k) => { sum[k] += c; });
    sum.forEach((c, k) => { rows[y * (size * 3 + 1) + 1 + x * 3 + k] = Math.round(c / (S * S)); });
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
for (const size of [180, 192, 512]) out(`icon-${size}.png`, png(size));
