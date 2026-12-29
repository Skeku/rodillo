import { t } from '../i18n';

/** .route format: "ROUTE\\n", index length, JSON index with [offset, length, crc32] and the parts one after another. */
const BRAND = 'ROUTE\n';
/** What earlier versions of the generator wrote. */
const OLD_BRAND = /^RUTA\d\n$/;
/** Getters: the text comes out in the language of the moment it is asked for. */
export const ROUTE_NOTICE = {
  get another() {
    return t('route.another');
  },
  get incomplete() {
    return t('route.incomplete');
  },
  get damaged() {
    return t('route.damaged');
  },
  get foreign() {
    return t('route.foreign');
  },
  get space() {
    return t('route.space');
  },
};
export type Index = Record<string, [start: number, extent: number, crc: number]>;

const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Reads only the header: the parts are pulled out one by one, without holding the whole file in memory. */
export async function openIndex(f: Blob): Promise<{ indexFile: Index; base: number }> {
  const headBytes = new Uint8Array(await f.slice(0, 10).arrayBuffer());
  if (headBytes.length < 10) throw new Error(ROUTE_NOTICE.incomplete);
  const mark = String.fromCharCode(...headBytes.subarray(0, 6));
  if (mark !== BRAND) throw new Error(OLD_BRAND.test(mark) ? ROUTE_NOTICE.another : ROUTE_NOTICE.foreign);
  const n = new DataView(headBytes.buffer).getUint32(6, true),
    base = 10 + n;
  if (f.size < base) throw new Error(ROUTE_NOTICE.incomplete);
  let indexFile: Index;
  try {
    indexFile = JSON.parse(await f.slice(10, base).text()) as Index;
  } catch {
    throw new Error(ROUTE_NOTICE.damaged);
  }
  const finale = Math.max(0, ...Object.values(indexFile).map(([d, l]) => d + l));
  if (f.size < base + finale) throw new Error(ROUTE_NOTICE.incomplete);
  return { indexFile, base };
}
export async function takeOut(f: Blob, { indexFile, base }: { indexFile: Index; base: number }, part: string): Promise<Uint8Array> {
  const i = indexFile[part];
  if (!i) throw new Error(ROUTE_NOTICE.damaged);
  const b = new Uint8Array(await f.slice(base + i[0], base + i[0] + i[1]).arrayBuffer());
  if (b.length !== i[1] || crc32(b) !== i[2]) throw new Error(ROUTE_NOTICE.damaged);
  return b;
}

/** Small container already in memory, compressed with gzip: a scenery chunk. */
export async function openChunk(b: ArrayBuffer): Promise<Record<string, Uint8Array>> {
  const flatPlane = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  const c = await openIndex(flatPlane),
    everything = new Uint8Array(await flatPlane.arrayBuffer());
  return Object.fromEntries(Object.entries(c.indexFile).map(([k, [d, l]]) => [k, everything.slice(c.base + d, c.base + d + l)]));
}
