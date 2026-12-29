import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { locale, t } from '../i18n';
import { openIndex, ROUTE_NOTICE, takeOut } from './container';
import { openRoute, VERSION, type Read, type Meta, type Route } from './route';

export type Card = { id: string; name: string; extent: number; climbGain: number; date: string };
/** The bare minimum of the disk, to be able to test the library without an iPad. */
export interface Disk {
  write(route: string, b: Uint8Array): Promise<void>;
  read(route: string): Promise<ArrayBuffer>;
  folders(route: string): Promise<string[]>;
  move(from: string, a: string): Promise<void>;
  erase(route: string): Promise<void>;
}
export interface Library {
  importFile(f: Blob, advance?: (portion: number) => void): Promise<Route>;
  listItems(): Promise<Card[]>;
  open(id: string): Promise<{ route: Route; read: Read }>;
  erase(id: string): Promise<void>;
}
/** View of the route, if it has one. Whoever asks for it releases it. */
export const coverImage = (read: Read): Promise<string | null> =>
  read('cover.webp').then(
    (b) => URL.createObjectURL(new Blob([b], { type: 'image/webp' })),
    () => null,
  );
const ROOT = 'routes',
  flatPlane = (part: string) => part.replaceAll('/', '~');
const card = (m: Meta): Card => ({ id: m.id, name: m.name, extent: m.extent, climbGain: m.climbGain, date: m.ride.date });

export function createLibrary(d: Disk): Library {
  const readFrom =
    (folder: string): Read =>
    (p) =>
      d.read(`${ROOT}/${folder}/${flatPlane(p)}`);
  return {
    /** Written separately and only takes its place at the end: a half-written one never replaces a good route. */
    async importFile(f, advance = () => {}) {
      const c = await openIndex(f);
      const meta = JSON.parse(new TextDecoder().decode(await takeOut(f, c, 'route.json'))) as Meta;
      if (meta.version !== VERSION) throw new Error(ROUTE_NOTICE.another);
      if (!/^[0-9a-z]{3,40}$/.test(meta.id)) throw new Error(ROUTE_NOTICE.damaged);
      const tmp = `${meta.id}.tmp`,
        parts = Object.keys(c.indexFile);
      await d.erase(`${ROOT}/${tmp}`).catch(() => {});
      try {
        for (let i = 0; i < parts.length; i++) {
          const b = await takeOut(f, c, parts[i]!);
          try {
            await d.write(`${ROOT}/${tmp}/${flatPlane(parts[i]!)}`, b);
          } catch {
            throw new Error(ROUTE_NOTICE.space);
          }
          advance((i + 1) / parts.length);
        }
        const r = await openRoute(readFrom(tmp));
        await d.erase(`${ROOT}/${meta.id}`).catch(() => {});
        await d.move(`${ROOT}/${tmp}`, `${ROOT}/${meta.id}`);
        return r;
      } catch (e) {
        await d.erase(`${ROOT}/${tmp}`).catch(() => {});
        throw e;
      }
    },
    async listItems() {
      const out: Card[] = [];
      for (const id of await d.folders(ROOT).catch(() => [])) {
        if (id.endsWith('.tmp')) {
          void d.erase(`${ROOT}/${id}`).catch(() => {});
          continue;
        }
        try {
          const m = JSON.parse(new TextDecoder().decode(await readFrom(id)('route.json'))) as Meta;
          if (m.version === VERSION) out.push(card(m));
        } catch {
          /* foreign or broken folder: not offered */
        }
      }
      return out.sort((a, b) => a.name.localeCompare(b.name, locale()));
    },
    async open(id) {
      const read = readFrom(id);
      return { route: await openRoute(read), read };
    },
    async erase(id) {
      await d.erase(`${ROOT}/${id}`);
    },
  };
}

function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
const directory = Directory.Library;
/** The iPad's disk. Read through Capacitor's local address: it doesn't go over the network. */
export const ipadDisk: Disk = {
  async write(path, b) {
    await Filesystem.writeFile({ path, data: base64(b), directory, recursive: true });
  },
  async read(path) {
    const { uri } = await Filesystem.getUri({ path, directory }),
      r = await fetch(Capacitor.convertFileSrc(uri));
    if (!r.ok) throw new Error(ROUTE_NOTICE.damaged);
    return r.arrayBuffer();
  },
  async folders(path) {
    return (await Filesystem.readdir({ path, directory })).files.filter((f) => f.type === 'directory').map((f) => f.name);
  },
  async move(from, to) {
    await Filesystem.rename({ from, to, directory, toDirectory: directory });
  },
  async erase(path) {
    await Filesystem.rmdir({ path, directory, recursive: true });
  },
};

/** On the Mac, routes are read whole from public/routes/ (ignored by git). */
export function macLibrary(ids: () => Promise<string[]>): Library {
  const openRoutes = new Map<string, Promise<{ f: Blob; c: Awaited<ReturnType<typeof openIndex>> }>>();
  const from = (id: string) =>
    openRoutes.get(id) ??
    openRoutes
      .set(
        id,
        fetch(`./routes/${id}.route`)
          .then((r) => {
            if (!r.ok) throw new Error(ROUTE_NOTICE.incomplete);
            return r.blob();
          })
          .then(async (f) => ({ f, c: await openIndex(f) })),
      )
      .get(id)!;
  const readFrom =
    (id: string): Read =>
    async (p) => {
      const { f, c } = await from(id);
      return (await takeOut(f, c, p)).buffer as ArrayBuffer;
    };
  return {
    async importFile(f) {
      const c = await openIndex(f),
        read: Read = async (p) => (await takeOut(f, c, p)).buffer as ArrayBuffer,
        r = await openRoute(read);
      openRoutes.set(r.id, Promise.resolve({ f, c }));
      return r;
    },
    async listItems() {
      const s: Card[] = [];
      for (const id of new Set([...(await ids()), ...openRoutes.keys()])) {
        try {
          s.push(card(await openRoute(readFrom(id))));
        } catch {
          /* not there */
        }
      }
      return s;
    },
    async open(id) {
      const read = readFrom(id);
      return { route: await openRoute(read), read };
    },
    async erase(id) {
      openRoutes.delete(id);
    },
  };
}
/** Routes left in the app's folder (Files, "On My iPad", Rodillo): imported automatically and the copy removed. */
export async function pickUpLeftover(b: Library, advance: (text: string) => void = () => {}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const directory = Directory.Documents,
    fs = (await Filesystem.readdir({ path: '', directory })).files.filter((f) => f.name.endsWith('.route'));
  for (const f of fs) {
    const { uri } = await Filesystem.getUri({ path: f.name, directory }),
      r = await fetch(Capacitor.convertFileSrc(uri));
    await b.importFile(await r.blob(), (p) => advance(t('route.importingFile', { name: f.name, pct: Math.round(p * 100) })));
    await Filesystem.deleteFile({ path: f.name, directory });
  }
}
/** The route that comes with the app, so there is something to ride before creating your own. */
export async function demoRoute(b: Library, advance: (portion: number) => void = () => {}): Promise<Route> {
  const r = await fetch('./demo/demo.route');
  if (!r.ok) throw new Error(ROUTE_NOTICE.incomplete);
  return b.importFile(await r.blob(), advance);
}
export const library: Library = Capacitor.isNativePlatform()
  ? createLibrary(ipadDisk)
  : macLibrary(async () => {
      const r = await fetch('./routes/index.json').catch(() => null);
      return r?.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as string[]) : [];
    });
