'use strict';

/**
 * What a photo is, and what it is allowed to carry.
 *
 * Two jobs, both done on the bytes before they reach the database:
 *
 * 1. Decide the real type from the file's own header. A browser-supplied
 *    Content-Type is a claim, not a fact, and a file that claims to be a JPEG
 *    should not be stored as one unless it starts like one.
 *
 * 2. Drop the metadata. Phone photos carry where they were taken, when, and on
 *    what device. These are other people's photos going into a shared album, so
 *    the location should not travel with them. We cut the metadata segments out
 *    of the container instead of re-encoding the image, which keeps the picture
 *    bit-for-bit and needs no image library. (Re-encoding through sharp is the
 *    better long-term answer: it would also normalise odd files and strip
 *    anything we failed to parse. It was not worth adding a native dependency
 *    tonight.)
 */

const TYPES = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** The type the bytes actually are, or null. */
function sniff(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return TYPES.jpeg;
  if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return TYPES.png;
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return TYPES.webp;
  if (buffer.slice(0, 6).toString('ascii') === 'GIF87a' || buffer.slice(0, 6).toString('ascii') === 'GIF89a') return TYPES.gif;
  return null;
}

/* --------------------------------------------------------------------- jpeg */

// Segments that carry metadata rather than picture: Exif and XMP (APP1),
// Photoshop/IPTC (APP13), and free-text comments.
const JPEG_DROP = new Set([0xe1, 0xed, 0xfe]);

function stripJpeg(buffer) {
  const out = [buffer.slice(0, 2)]; // SOI
  let i = 2;
  while (i + 4 <= buffer.length) {
    if (buffer[i] !== 0xff) {
      // Not a marker: keep the rest as-is (should not happen in a valid file).
      out.push(buffer.slice(i));
      break;
    }
    const marker = buffer[i + 1];
    // Standalone markers, no length field.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(buffer.slice(i, i + 2));
      i += 2;
      continue;
    }
    // Start of scan: the rest is entropy-coded picture data.
    if (marker === 0xda) {
      out.push(buffer.slice(i));
      break;
    }
    if (marker === 0xd9) {
      out.push(buffer.slice(i, i + 2));
      break;
    }
    const length = buffer.readUInt16BE(i + 2);
    const end = i + 2 + length;
    if (end > buffer.length) {
      out.push(buffer.slice(i));
      break;
    }
    if (!JPEG_DROP.has(marker)) out.push(buffer.slice(i, end));
    i = end;
  }
  return Buffer.concat(out);
}

/* ---------------------------------------------------------------------- png */

// Chunks that carry metadata: eXIf, tEXt, iTXt, zTXt, and the old tIME.
const PNG_DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

function stripPng(buffer) {
  const out = [buffer.slice(0, 8)]; // signature
  let i = 8;
  while (i + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(i);
    const type = buffer.slice(i + 4, i + 8).toString('ascii');
    const end = i + 12 + length;
    if (end > buffer.length) {
      out.push(buffer.slice(i));
      break;
    }
    if (!PNG_DROP.has(type)) out.push(buffer.slice(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(out);
}

/* --------------------------------------------------------------------- webp */

const WEBP_DROP = new Set(['EXIF', 'XMP ']);

function stripWebp(buffer) {
  const kept = [];
  let i = 12;
  while (i + 8 <= buffer.length) {
    const type = buffer.slice(i, i + 4).toString('ascii');
    const size = buffer.readUInt32LE(i + 4);
    const end = i + 8 + size + (size % 2);
    if (end > buffer.length + 1) {
      kept.push(buffer.slice(i));
      break;
    }
    if (!WEBP_DROP.has(type)) kept.push(buffer.slice(i, Math.min(end, buffer.length)));
    i = end;
  }
  const body = Buffer.concat(kept);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

/* ---------------------------------------------------------------------- gif */

function stripGif(buffer) {
  const parts = [];
  let i = 0;
  // header + logical screen descriptor
  if (buffer.length < 13) return buffer;
  const packed = buffer[10];
  parts.push(buffer.slice(0, 13));
  i = 13;
  if (packed & 0x80) {
    const tableSize = 3 * 2 ** ((packed & 0x07) + 1);
    parts.push(buffer.slice(i, i + tableSize));
    i += tableSize;
  }
  while (i < buffer.length) {
    const block = buffer[i];
    if (block === 0x21) {
      const label = buffer[i + 1];
      let j = i + 2;
      // comment extension: 0x21 0xFE <sub-blocks> 0x00
      while (j < buffer.length && buffer[j] !== 0) j += buffer[j] + 1;
      j += 1;
      if (label !== 0xfe) parts.push(buffer.slice(i, Math.min(j, buffer.length)));
      i = j;
      continue;
    }
    if (block === 0x2c) {
      // image descriptor + local colour table + data
      const localPacked = buffer[i + 9];
      let j = i + 10;
      if (localPacked & 0x80) j += 3 * 2 ** ((localPacked & 0x07) + 1);
      j += 1; // LZW minimum code size
      while (j < buffer.length && buffer[j] !== 0) j += buffer[j] + 1;
      j += 1;
      parts.push(buffer.slice(i, Math.min(j, buffer.length)));
      i = j;
      continue;
    }
    parts.push(buffer.slice(i));
    break;
  }
  return Buffer.concat(parts);
}

/**
 * Returns { mime, data } for a real image, or null when the bytes are not one.
 * The returned bytes never carry Exif, XMP, PNG text, WebP EXIF or GIF comments.
 */
function clean(buffer) {
  const mime = sniff(buffer);
  if (!mime) return null;
  let data;
  try {
    if (mime === TYPES.jpeg) data = stripJpeg(buffer);
    else if (mime === TYPES.png) data = stripPng(buffer);
    else if (mime === TYPES.webp) data = stripWebp(buffer);
    else data = stripGif(buffer);
  } catch {
    return null;
  }
  // A file we mangled is worse than a file with metadata.
  if (!data || data.length < 16 || sniff(data) !== mime) return null;
  return { mime, data };
}

module.exports = { sniff, clean, stripJpeg, stripPng, stripWebp, stripGif, TYPES };
