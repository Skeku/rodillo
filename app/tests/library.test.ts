import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../src/i18n';
import { createLibrary, demoRoute, type Disk } from '../src/route/library';
import { openChunk } from '../src/route/container';
import { pack, fileName } from './madeUp';

class Fake implements Disk {
  f = new Map<string, Uint8Array>();
  fits = Infinity;
  async write(r: string, b: Uint8Array) {
    if (this.f.size >= this.fits) throw new Error('ENOSPC');
    this.f.set(r, b);
  }
  async read(r: string) {
    const b = this.f.get(r);
    if (!b) throw new Error('missing');
    return b.slice().buffer as ArrayBuffer;
  }
  async folders(r: string) {
    return [...new Set([...this.f.keys()].filter((k) => k.startsWith(`${r}/`)).map((k) => k.split('/')[1]!))];
  }
  async move(from: string, a: string) {
    for (const [k, b] of [...this.f])
      if (k.startsWith(`${from}/`)) {
        this.f.delete(k);
        this.f.set(a + k.slice(from.length), b);
      }
  }
  async erase(r: string) {
    for (const k of [...this.f.keys()]) if (k === r || k.startsWith(`${r}/`)) this.f.delete(k);
  }
}
let d: Fake;
beforeEach(() => {
  d = new Fake();
});
afterEach(() => setLang('en'));
const blob = (b: Uint8Array<ArrayBuffer>) => new Blob([b]);

test('imports, lists and opens a whole route', async () => {
  const b = createLibrary(d),
    portions: number[] = [];
  const r = await b.importFile(blob(pack(await fileName())), (p) => portions.push(p));
  expect(r.extent).toBe(1000);
  expect(portions.at(-1)).toBe(1);
  expect(await b.listItems()).toEqual([{ id: 'abc123', name: 'Test', extent: 1000, climbGain: 10, date: '2026-01-15' }]);
  const { route, read } = await b.open('abc123');
  expect(route.segments).toHaveLength(2);
  expect(route.real).toHaveLength(202);
  expect((await openChunk(await read('t/1_1')))['heights.u16']).toHaveLength(111 * 111 * 2);
});
test('a version other than its own is rejected', async () => {
  const b = createLibrary(d);
  await expect(b.importFile(blob(pack(await fileName({ version: 99 }))))).rejects.toThrow(
    'This route is from a different version. Generate it again on the Mac',
  );
  await expect(b.importFile(blob(pack(await fileName(), 'RUTA3\n')))).rejects.toThrow('different version');
  await expect(b.importFile(blob(new Uint8Array(500)))).rejects.toThrow('This file is not a route');
  setLang('es');
  await expect(b.importFile(blob(new Uint8Array(500)))).rejects.toThrow('Este archivo no es una ruta');
});
test('a truncated file or one with a changed byte is not imported, and the existing one stays', async () => {
  const b = createLibrary(d),
    goodValue = pack(await fileName());
  await b.importFile(blob(goodValue));
  const before = d.f.size;
  await expect(b.importFile(blob(goodValue.slice(0, -40)))).rejects.toThrow('The route is incomplete. Copy it to the iPad again');
  const badValue = goodValue.slice();
  badValue[badValue.length - 5]! ^= 1;
  await expect(b.importFile(blob(badValue))).rejects.toThrow('The route is damaged');
  expect(d.f.size).toBe(before);
  expect((await b.open('abc123')).route.name).toBe('Test');
});
test('with no space it says so, leaves no leftovers and does not touch the others', async () => {
  const b = createLibrary(d);
  await b.importFile(blob(pack(await fileName({ id: 'other1' }))));
  const before = d.f.size;
  d.fits = before + 3;
  await expect(b.importFile(blob(pack(await fileName())))).rejects.toThrow('There is no space left on the iPad');
  expect(d.f.size).toBe(before);
  expect(await b.listItems()).toHaveLength(1);
});
test('an id with slashes cannot write outside its folder', async () => {
  await expect(createLibrary(d).importFile(blob(pack(await fileName({ id: '../another' }))))).rejects.toThrow('damaged');
  expect(d.f.size).toBe(0);
});
test('importing the same route replaces it', async () => {
  const b = createLibrary(d);
  await b.importFile(blob(pack(await fileName())));
  await b.importFile(blob(pack(await fileName({ name: 'New' }))));
  expect((await b.listItems()).map((x) => x.name)).toEqual(['New']);
});

test('the demo route goes in like any other, and if it is missing it says so', async () => {
  const b = createLibrary(d),
    file = blob(pack(await fileName()));
  vi.stubGlobal('fetch', async (url: string) => ({ ok: url === './demo/demo.route', blob: async () => file }));
  await demoRoute(b);
  expect(await b.listItems()).toHaveLength(1);
  vi.stubGlobal('fetch', async () => ({ ok: false }));
  await expect(demoRoute(b)).rejects.toThrow('incomplete');
  vi.unstubAllGlobals();
});
