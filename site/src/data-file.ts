export async function unpackDataFile(file: ArrayBuffer, label: string): Promise<ArrayBuffer> {
  const [first, second] = new Uint8Array(file, 0, Math.min(2, file.byteLength))
  // Some servers have the browser unpack the file and some don't, so look for gzip's first bytes.
  if (first !== 0x1f || second !== 0x8b) return file

  const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))
  try {
    return await new Response(stream).arrayBuffer()
  } catch (cause) {
    throw new Error(`The ${label} is damaged or cut short: it would not unpack.`, { cause })
  }
}
