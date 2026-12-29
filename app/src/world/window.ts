import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  UnsignedByteType,
  Vector2,
  type WebGLRenderer,
} from 'three';
import { GAPS } from './loader';
import { corner, SIDE } from './build';
import type { ChunkReady } from './prepare';

export const WINDOW = GAPS * SIDE; // 4,000 m
/** Ground textures of the loaded chunks. They repeat every 4,000 m: each chunk always writes to its own slot. */
export class Window {
  readonly aerial: DataTexture;
  readonly mapView: DataTexture;
  readonly shadow: DataTexture;
  constructor(private renderer: WebGLRenderer) {
    const create = (n: number, channels: 1 | 4, padding: number) => {
      const t = new DataTexture(
        new Uint8Array(n * n * channels).fill(padding),
        n,
        n,
        channels === 1 ? RedFormat : RGBAFormat,
        UnsignedByteType,
      );
      t.wrapS = t.wrapT = RepeatWrapping;
      t.magFilter = t.minFilter = LinearFilter;
      t.unpackAlignment = 1;
      return t;
    };
    this.aerial = create(GAPS * 250, 4, 90);
    this.aerial.colorSpace = SRGBColorSpace;
    this.aerial.generateMipmaps = true;
    this.aerial.minFilter = LinearMipmapLinearFilter;
    this.aerial.anisotropy = 4;
    this.mapView = create(GAPS * 100, 4, 0);
    this.shadow = create(GAPS * 100, 1, 255);
    for (const t of [this.aerial, this.mapView, this.shadow]) {
      t.needsUpdate = true;
      renderer.initTexture(t);
    }
  }
  private gap(keyName: string, n: number): Vector2 {
    const [x, z] = corner(keyName);
    return new Vector2(((x / SIDE) % GAPS) * n, ((z / SIDE) % GAPS) * n);
  }
  private copyTo(from: Texture, a: DataTexture, keyName: string, n: number): void {
    from.wrapS = from.wrapT = ClampToEdgeWrapping;
    from.magFilter = from.minFilter = LinearFilter;
    from.generateMipmaps = false;
    from.needsUpdate = true;
    this.renderer.copyTextureToTexture(from, a, null, this.gap(keyName, n));
    from.dispose();
  }
  putGround(keyName: string, t: ChunkReady): void {
    const m = new DataTexture(t.mapView, 100, 100, RGBAFormat);
    m.colorSpace = NoColorSpace;
    m.unpackAlignment = 1;
    this.copyTo(m, this.mapView, keyName, 100);
    const s = new DataTexture(t.shadow, 100, 100, RedFormat);
    s.unpackAlignment = 1;
    this.copyTo(s, this.shadow, keyName, 100);
  }
  putPhoto(keyName: string, t: ChunkReady): void {
    if (!t.color) return;
    const f = new Texture(t.color);
    f.flipY = false;
    f.colorSpace = SRGBColorSpace;
    this.copyTo(f, this.aerial, keyName, 250);
    t.color.close();
    t.color = null;
  }
  closeUp(): void {
    this.aerial.dispose();
    this.mapView.dispose();
    this.shadow.dispose();
  }
}
