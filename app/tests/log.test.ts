import { expect, test } from 'vitest';
import { Log, listItems, type Store } from '../src/metrics/log';

const memory = () => {
  const m = new Map<string, string>();
  const a: Store & { pendingWrites: number } = {
    pendingWrites: 0,
    save: async (n, t) => {
      a.pendingWrites++;
      m.set(n, t);
    },
    read: async (n) => m.get(n) ?? '',
    names: async () => [...m.keys()],
    share: async () => {},
  };
  return a;
};

test('saves at start and then every 10 s', async () => {
  let t = 0;
  const a = memory();
  const r = new Log(
    a,
    'trainer',
    () => t,
    () => new Date(0),
  );
  for (; t <= 30000; t += 1000) await r.tick({ v: t });
  expect(a.pendingWrites).toBe(4);
});
test('an unclosed benchmark shows as interrupted with its minute', async () => {
  let t = 0;
  const a = memory();
  const r = new Log(
    a,
    'valley',
    () => t,
    () => new Date(0),
  );
  await r.tick({});
  t = 70 * 60000;
  await r.tick({});
  expect(await listItems(a)).toMatchObject([{ kind: 'valley', closedShut: false, minutes: 70 }]);
  await r.closeUp({ finale: 1 });
  expect((await listItems(a))[0]).toMatchObject({ closedShut: true });
});
test('a damaged file does not stop you seeing the others', async () => {
  const a = memory();
  await a.save('trial-brokenOne.json', '{"a":');
  await new Log(
    a,
    'valley',
    () => 0,
    () => new Date(0),
  ).tick({});
  expect((await listItems(a)).filter((f) => !f.damaged)).toHaveLength(1);
});

test('if the app dies while writing, the previous copy remains', async () => {
  let t = 0;
  const a = memory();
  const r = new Log(
    a,
    'valley',
    () => t,
    () => new Date(0),
  );
  await r.tick({ v: 1 });
  t = 60_000;
  await r.tick({ v: 2 });
  const names = await a.names();
  expect(names).toHaveLength(2);
  const latest = (await listItems(a))[0]!;
  expect(latest.minutes).toBe(1);
  await a.save(latest.name, '{"version":1,"ti');
  const f = await listItems(a);
  expect(f).toHaveLength(1);
  expect(f[0]).toMatchObject({ minutes: 0, damaged: false });
});
test('a completely unreadable benchmark is shown as damaged, so it can be exported', async () => {
  const a = memory();
  await a.save('trial-valley-2026-01-01T10-00-00-a.json', '{');
  expect(await listItems(a)).toMatchObject([{ damaged: true, name: 'trial-valley-2026-01-01T10-00-00-a.json' }]);
});
