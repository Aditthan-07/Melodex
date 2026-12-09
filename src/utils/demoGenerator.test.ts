import { describe, it, expect } from 'vitest';
import { encodeWav } from './demoGenerator';

describe('demoGenerator encodeWav', () => {
  it('writes valid 44-byte RIFF/WAVE header and clamps stereo PCM samples', async () => {
    const left = new Float32Array([2.0, -2.0, 0.0]);
    const right = new Float32Array([0.5, -0.5, 0.0]);
    const blob = encodeWav(left, right, 44100);

    expect(blob.type).toBe('audio/wav');
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);
    const ascii = new TextDecoder();

    // Header tags & byte sizes (3 samples * 2 channels * 2 bytes = 12 data bytes)
    expect(ascii.decode(bytes.subarray(0, 4))).toBe('RIFF');
    expect(ascii.decode(bytes.subarray(8, 12))).toBe('WAVE');
    expect(ascii.decode(bytes.subarray(12, 16))).toBe('fmt ');
    expect(ascii.decode(bytes.subarray(36, 40))).toBe('data');
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(40, true)).toBe(12);
    expect(buf.byteLength).toBe(56);

    // Clamping verification at sample 0 & 1
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
  });
});
