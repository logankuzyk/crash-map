// Reads `crashes.bin.gz`, laid out as docs/site-data.md describes.

/** The crash file's arrays. A group holds the Crashes at a Location that the filters can't tell apart. */
export interface Crashes {
  /** Each group's packed attributes. */
  codes: Uint16Array
  /** Each group's number of Crashes. */
  counts: Uint16Array
  /** Where each Location's groups start, with the number of groups after the last. */
  firstGroup: Uint32Array
  /** In millionths of a degree, one for each Location. */
  latitudes: Int32Array
  longitudes: Int32Array
}

const HEADER_BYTES = 16
const VERSION = 1

export async function loadCrashes(url: string): Promise<Crashes> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Couldn't fetch the crash file: ${response.status}.`)
  return readCrashes(await response.arrayBuffer())
}

/**
 * The arrays are views of the file's own bytes, not copies. They read its little-endian numbers
 * with the platform's byte order, which is little-endian wherever browsers run.
 */
export async function readCrashes(file: ArrayBuffer): Promise<Crashes> {
  const [first, second] = new Uint8Array(file, 0, Math.min(2, file.byteLength))
  // Some servers have the browser unpack the file and some don't, so look for gzip's first bytes.
  const bytes = first === 0x1f && second === 0x8b ? await unpack(file) : file

  const header = new DataView(bytes)
  if (bytes.byteLength < HEADER_BYTES || header.getUint32(0) !== 0x43525348) {
    throw new Error('This is not a crash file.')
  }
  const version = header.getUint32(4, true)
  if (version !== VERSION) {
    throw new Error(`The crash file is version ${version}, and this site reads ${VERSION}.`)
  }
  const locations = header.getUint32(8, true)
  const groups = header.getUint32(12, true)
  const length = HEADER_BYTES + 10 * locations + 4 * groups
  if (bytes.byteLength !== length) {
    throw new Error(
      `The crash file is cut short or damaged: ${bytes.byteLength} bytes, not ${length}.`,
    )
  }

  const lengths = new Uint16Array(bytes, HEADER_BYTES + 8 * locations, locations)
  const firstGroup = new Uint32Array(locations + 1)
  for (let i = 0; i < locations; i++) firstGroup[i + 1] = firstGroup[i]! + lengths[i]!
  const codes = new Uint16Array(bytes, HEADER_BYTES + 10 * locations, groups)
  // Bit 15 is reserved and Crash type 7 unused, so either means these aren't the codes we know.
  const unknown = codes.some((code) => code >= 0x8000 || (code & 0xe0) === 0xe0)
  if (firstGroup[locations] !== groups || unknown) {
    throw new Error('The crash file is damaged: its groups do not add up.')
  }

  return {
    codes,
    counts: new Uint16Array(bytes, HEADER_BYTES + 10 * locations + 2 * groups, groups),
    firstGroup,
    latitudes: new Int32Array(bytes, HEADER_BYTES + 4 * locations, locations),
    longitudes: new Int32Array(bytes, HEADER_BYTES, locations),
  }
}

async function unpack(file: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))
  try {
    return await new Response(stream).arrayBuffer()
  } catch (cause) {
    throw new Error('The crash file is damaged or cut short: it would not unpack.', { cause })
  }
}
