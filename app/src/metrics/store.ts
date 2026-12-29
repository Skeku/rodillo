import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Store } from './log';

const directory = Directory.Documents;
/** The app's Documents folder: also visible from Files, under “On My iPad”. */
export const store: Store & { saveBytes(name: string, b: Uint8Array): Promise<void>; erase(name: string): Promise<void> } = {
  async save(path, data) {
    await Filesystem.writeFile({ path, data, directory, encoding: Encoding.UTF8 });
  },
  async saveBytes(path, b) {
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    await Filesystem.writeFile({ path, data: btoa(s), directory });
  },
  async erase(path) {
    await Filesystem.deleteFile({ path, directory });
  },
  async read(path) {
    return (await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 })).data as string;
  },
  async names() {
    return (await Filesystem.readdir({ path: '', directory })).files.map((f) => f.name);
  },
  async share(path) {
    const { uri } = await Filesystem.getUri({ path, directory });
    await Share.share({ files: [uri] });
  },
};
