/** Just enough of Node for the check on real routes, without adding dependencies. */
declare module 'node:fs' {
  export function existsSync(p: URL): boolean;
  export function readdirSync(p: URL): string[];
  export function readFileSync(p: URL): Uint8Array<ArrayBuffer>;
}
