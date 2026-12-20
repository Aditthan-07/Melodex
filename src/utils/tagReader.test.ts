import { describe, it, expect } from 'vitest';
import { extractMetadataFromBuffers } from './tagReader';

function buildID3v23Tag(frames: Array<{ id: string; text: string; encoding?: number }>): Uint8Array {
  const enc = new TextEncoder();
  const frameChunks: Uint8Array[] = [];

  for (const frame of frames) {
    const payloadText = enc.encode(frame.text);
    const frameBody = new Uint8Array(1 + payloadText.length);
    frameBody[0] = frame.encoding ?? 3; // UTF-8
    frameBody.set(payloadText, 1);

    const chunk = new Uint8Array(10 + frameBody.length);
    for (let i = 0; i < 4; i++) chunk[i] = frame.id.charCodeAt(i);
    const view = new DataView(chunk.buffer);
    view.setUint32(4, frameBody.length, false);
    chunk.set(frameBody, 10);
    frameChunks.push(chunk);
  }

  const totalBodyLen = frameChunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(10 + totalBodyLen);
  out[0] = 0x49; // I
  out[1] = 0x44; // D
  out[2] = 0x33; // 3
  out[3] = 3;    // v2.3
  out[4] = 0;
  // synchsafe size
  out[6] = (totalBodyLen >> 21) & 0x7f;
  out[7] = (totalBodyLen >> 14) & 0x7f;
  out[8] = (totalBodyLen >> 7) & 0x7f;
  out[9] = totalBodyLen & 0x7f;

  let offset = 10;
  for (const chunk of frameChunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

describe('tagReader metadata extraction', () => {
  it('parses ID3v2.3 title, artist, and album tags cleanly', () => {
    const buf = buildID3v23Tag([
      { id: 'TIT2', text: 'Midnight Groove' },
      { id: 'TPE1', text: 'Vinyl Trio' },
      { id: 'TALB', text: 'Analog Sessions' },
    ]);
    const meta = extractMetadataFromBuffers(buf);
    expect(meta.title).toBe('Midnight Groove');
    expect(meta.artist).toBe('Vinyl Trio');
    expect(meta.album).toBe('Analog Sessions');
  });

  it('ignores unsupported ID3v2.2 headers safely without crashing', () => {
    const buf = new Uint8Array(20);
    buf[0] = 0x49;
    buf[1] = 0x44;
    buf[2] = 0x33;
    buf[3] = 2; // ID3v2.2
    const meta = extractMetadataFromBuffers(buf);
    expect(meta).toEqual({});
  });

  it('returns empty metadata safely for empty buffers', () => {
    expect(extractMetadataFromBuffers(new Uint8Array(0))).toEqual({});
  });

  it('falls back to ID3v1 tail tags when ID3v2 header is absent', () => {
    const head = new Uint8Array(16);
    const tail = new Uint8Array(128);
    const ascii = new TextEncoder();
    tail.set(ascii.encode('TAG'), 0);
    tail.set(ascii.encode('Warm Echo'), 3);
    tail.set(ascii.encode('Tape Artist'), 33);
    tail.set(ascii.encode('B-Sides'), 63);

    const meta = extractMetadataFromBuffers(head, tail);
    expect(meta.title).toBe('Warm Echo');
    expect(meta.artist).toBe('Tape Artist');
    expect(meta.album).toBe('B-Sides');
  });

  it('parses FLAC VORBIS_COMMENT and rejects truncated FLAC PICTURE blocks safely', () => {
    const enc = new TextEncoder();
    const vendor = enc.encode('Melodex');
    const c1 = enc.encode('TITLE=Studio Tape');
    const c2 = enc.encode('ARTIST=DJ Turntable');
    const vorbisSize = 4 + vendor.length + 4 + (4 + c1.length) + (4 + c2.length);
    const picBlockSize = 6; // deliberately truncated picture block

    const totalSize = 4 + (4 + picBlockSize) + (4 + vorbisSize);
    const bytes = new Uint8Array(totalSize);
    const view = new DataView(bytes.buffer);
    bytes.set(enc.encode('fLaC'), 0);

    // Block 6 (PICTURE, truncated)
    let off = 4;
    view.setUint32(off, (6 << 24) | picBlockSize, false);
    off += 4 + picBlockSize;

    // Block 4 (VORBIS_COMMENT, last=true)
    view.setUint32(off, 0x80000000 | (4 << 24) | vorbisSize, false);
    off += 4;
    view.setUint32(off, vendor.length, true);
    off += 4;
    bytes.set(vendor, off);
    off += vendor.length;
    view.setUint32(off, 2, true);
    off += 4;
    for (const c of [c1, c2]) {
      view.setUint32(off, c.length, true);
      off += 4;
      bytes.set(c, off);
      off += c.length;
    }

    const meta = extractMetadataFromBuffers(bytes);
    expect(meta.title).toBe('Studio Tape');
    expect(meta.artist).toBe('DJ Turntable');
    expect(meta.coverUrl).toBeUndefined();
  });
});
