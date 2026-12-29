/** Worker: decompresses a chunk and builds its geometry without holding up rendering. */
import { prepare } from './prepare';

self.onmessage = async (e: MessageEvent<{ n: number; keyName: string; data: ArrayBuffer; centerline: Float32Array }>) => {
  const { n, keyName, data, centerline } = e.data;
  try {
    const r = await prepare(keyName, data, centerline);
    (self as unknown as Worker).postMessage({ n, r }, r.yields);
  } catch (x) {
    (self as unknown as Worker).postMessage({ n, error: x instanceof Error ? x.message : String(x) });
  }
};
