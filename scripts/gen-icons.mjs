// Generates public/icon-192.png and public/icon-512.png (same design as icon.svg)
// without any image library: rasterize simple shapes and encode PNG with zlib.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const GREEN = [5, 150, 105]
const WHITE = [255, 255, 255]

function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

function pixel(x, y) {
  // coordinates in the 64x64 design space; full-bleed background (works as maskable)
  const inRect = (rx, ry, w, h) => x >= rx && x < rx + w && y >= ry && y < ry + h
  // receipt body 20..44 x 14..47, zigzag bottom 47..50
  if (x >= 20 && x < 44 && y >= 14 && y < 50) {
    if (y >= 47) {
      const t = ((x - 20) % 4) / 4 // zigzag teeth
      const tooth = 47 + 3 * (1 - Math.abs(t * 2 - 1))
      if (y > tooth) return GREEN
    }
    if (inRect(25, 22, 14, 3) || inRect(25, 29, 14, 3) || inRect(25, 36, 9, 3)) return GREEN
    return WHITE
  }
  return GREEN
}

function png(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel((x + 0.5) * 64 / size, (y + 0.5) * 64 / size)
      const o = y * (size * 3 + 1) + 1 + x * 3
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 2 // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

for (const s of [192, 512]) writeFileSync(new URL(`../public/icon-${s}.png`, import.meta.url), png(s))
console.log('icons written')
