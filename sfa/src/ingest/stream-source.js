// Re-readable chunk sources. A source is { kind:'bytes'|'text', byteLength, chunks() } where chunks() returns a NEW (async) iterable every call:
// the parser reads the source twice (scan pass, row pass). A one-shot stream cannot be re-read and is refused by the parser, never half-read.
export function chunksFromBytes(bytes, chunkBytes = 1 << 20) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return { kind: 'bytes', byteLength: u.length, chunks: function* () { for (let i = 0; i < u.length; i += chunkBytes) yield u.subarray(i, Math.min(u.length, i + chunkBytes)); } };
}
export function chunksFromString(text, chunkChars = 1 << 20) {
  return { kind: 'text', byteLength: text.length, chunks: function* () { for (let i = 0; i < text.length; i += chunkChars) yield text.slice(i, i + chunkChars); } };
}
/** A File or Blob: each pass slices it again, so only one chunk is in memory. */
export function chunksFromBlob(blob, chunkBytes = 1 << 20) {
  return { kind: 'bytes', byteLength: blob.size, chunks: async function* () { for (let i = 0; i < blob.size; i += chunkBytes) yield new Uint8Array(await blob.slice(i, Math.min(blob.size, i + chunkBytes)).arrayBuffer()); } };
}
