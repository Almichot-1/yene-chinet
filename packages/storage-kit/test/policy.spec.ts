import { checkFile, sniffContentType, FilePolicyError } from '../src';

describe('file policy', () => {
  it('accepts a small jpeg', () => expect(() => checkFile('image', 'image/jpeg', 1000)).not.toThrow());
  it('rejects pdf as image', () => expect(() => checkFile('image', 'application/pdf', 1000)).toThrow(FilePolicyError));
  it('rejects files over the limit', () => expect(() => checkFile('image', 'image/png', 6 * 1024 * 1024)).toThrow(/larger/));
  it('sniffs magic bytes', () => {
    expect(sniffContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffContentType(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe('application/pdf');
    expect(sniffContentType(new Uint8Array([0x00, 0x01]))).toBeNull();
  });
});
