'use strict';
/* A ZIP written straight into a response: no temp copy, no `zip` process, no wait before the
 * first byte. Audio is already compressed, so every entry is stored, and the CRC goes in a
 * data descriptor after the bytes (flag bit 3), which is why the header can be sent at once.
 * A phone downloading a 300 MB set must see progress from the first second, and the server
 * must not duplicate the set in /tmp while it does. */
const fs = require('node:fs');
const zlib = require('node:zlib');

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
function crc32(buf, seed = 0) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf, seed) >>> 0;
  let c = (~seed) >>> 0;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (~c) >>> 0;
}
const dosTime = (d) => ((d.getHours() << 11) | (d.getMinutes() << 5) | (Math.floor(d.getSeconds() / 2))) & 0xffff;
const dosDate = (d) => (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;

function zipStream(res, entries, headers) {
  const when = new Date();
  const time = dosTime(when), date = dosDate(when);
  const central = [];
  let offset = 0;
  let closed = false;
  res.on('close', () => { closed = true; });
  const write = (buf) => new Promise((resolve, reject) => {
    if (closed || res.destroyed) return reject(new Error('client closed'));
    if (res.write(buf)) return resolve();
    const done = () => { cleanup(); resolve(); };
    const cleanup = () => { res.off('drain', done); res.off('close', fail); };
    const fail = () => { cleanup(); reject(new Error('client closed')); };
    res.once('drain', done); res.once('close', fail);
  });
  const run = async () => {
    res.writeHead(200, { ...headers, 'cache-control': 'no-store' });
    for (const e of entries) {
      const name = Buffer.from(e.name, 'utf8');
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);            // version needed
      local.writeUInt16LE(0x0808, 6);        // UTF-8 names + data descriptor
      local.writeUInt16LE(0, 8);             // stored
      local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12);
      local.writeUInt32LE(0, 14);            // crc, patched by the descriptor
      local.writeUInt32LE(0, 18); local.writeUInt32LE(0, 22);
      local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
      const start = offset;
      await write(local); await write(name);
      offset += local.length + name.length;
      let crc = 0, size = 0;
      if (e.buffer) {
        crc = crc32(e.buffer, 0); size = e.buffer.length;
        await write(e.buffer); offset += size;
      } else {
        const stream = fs.createReadStream(e.path);
        for await (const chunk of stream) {
          crc = crc32(chunk, crc); size += chunk.length;
          await write(chunk); offset += chunk.length;
        }
      }
      const desc = Buffer.alloc(16);
      desc.writeUInt32LE(0x08074b50, 0); desc.writeUInt32LE(crc, 4);
      desc.writeUInt32LE(size, 8); desc.writeUInt32LE(size, 12);
      await write(desc); offset += 16;
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0x0808, 8); cd.writeUInt16LE(0, 10);
      cd.writeUInt16LE(time, 12); cd.writeUInt16LE(date, 14);
      cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(size, 20); cd.writeUInt32LE(size, 24);
      cd.writeUInt16LE(name.length, 28); cd.writeUInt16LE(0, 30); cd.writeUInt16LE(0, 32);
      cd.writeUInt16LE(0, 34); cd.writeUInt16LE(0, 36); cd.writeUInt32LE(0, 38);
      cd.writeUInt32LE(start, 42);
      central.push(Buffer.concat([cd, name]));
    }
    const dir = Buffer.concat(central);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(dir.length, 12); eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);
    await write(dir); await write(eocd);
    res.end();
  };
  run().catch((e) => {
    if (!res.writableEnded) { try { res.destroy(); } catch {} }
    if (!/client closed/.test(e.message)) console.error('[zip] stream failed:', e.message);
  });
}

module.exports = { zipStream, crc32 };
