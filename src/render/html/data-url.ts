import type { PreparedAsset } from '../../media.ts';

export async function* streamDataUrl(asset: PreparedAsset) {
  let remainder = Buffer.alloc(0);
  yield `data:${asset.mime};base64,`;
  for await (const chunk of Bun.file(asset.path).stream()) {
    const bytes = remainder.length
      ? Buffer.concat([remainder, chunk])
      : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const length = bytes.length - (bytes.length % 3);
    yield bytes.subarray(0, length).toString('base64');
    remainder = Buffer.from(bytes.subarray(length));
  }
  if (remainder.length) yield remainder.toString('base64');
}
