import { short, STOCK, fromRecipe, recipeName, otherTime, RECIPE, type Workout, type Recipe } from '../workout/workout';
import { Workouts } from '../workout/workouts';
import type { Settings } from '../workout/target';
import { store } from '../metrics/store';
import { t as tx } from '../i18n';
import { confirmNow } from '../widgets/alert';
import { icon } from '../widgets/icons';
import { withFocus, row, stepper, group } from '../widgets/list';
import { drawIntervals, workoutSummary } from '../widgets/intervals';

export const workouts = new Workouts(store);
const button = (text: string, category: string, f: () => void) => {
  const b = document.createElement('button');
  b.className = category;
  b.textContent = text;
  b.addEventListener('click', f);
  return b;
};
const message = (e: unknown, yes: string) => (e instanceof Error && e.message ? e.message : yes);

/** Sheet to pick, create, import or delete workouts. Returns the chosen one, or null if closed without choosing. */
export function chooseWorkout(current: string, a: Settings, bounds: Workouts = workouts): Promise<Workout | null> {
  return new Promise((ok) => {
    const before = document.activeElement as HTMLElement | null,
      app = document.getElementById('app'),
      veil = document.createElement('div'),
      d = document.createElement('div');
    veil.className = 'veil';
    d.className = 'workouts-sheet';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    veil.append(d);
    let isOpen = true,
      notice = '',
      ownItems: Workout[] = [],
      draft: { id: string; name: string; recipe: Recipe; isNew: boolean } | null = null;
    const finale = (e: Workout | null) => {
      if (!isOpen) return;
      isOpen = false;
      for (const k of ['pointerup', 'pointercancel']) removeEventListener(k, releaseIt);
      veil.remove();
      if (app) app.inert = false;
      before?.focus?.();
      ok(e);
    };
    const attempt = (f: () => Promise<unknown>, yes: string) => {
      notice = '';
      void f()
        .catch((e: unknown) => {
          notice = message(e, yes);
        })
        .then(load);
    };
    const load = async () => {
      try {
        ownItems = await bounds.listItems();
      } catch (e) {
        notice ||= message(e, tx('screens.couldNotRead'));
      }
      if (isOpen) paint();
    };
    const inputEntry = document.createElement('input');
    inputEntry.type = 'file';
    inputEntry.hidden = true;
    inputEntry.setAttribute('aria-label', tx('screens.zwoFile'));
    inputEntry.addEventListener('change', () => {
      const f = inputEntry.files?.[0];
      inputEntry.value = '';
      if (f)
        attempt(async () => {
          if (f.size > 2e6) throw new Error(tx('screens.zwoTooLong'));
          await bounds.importFile(await f.text(), f.name);
        }, tx('screens.couldNotImport'));
    });
    // Nothing is rebuilt while a finger is down: the button being touched must not vanish.
    let finger = false,
      lateCount = false;
    const then_ = () => {
        if (finger) lateCount = true;
        else paint();
      },
      releaseIt = () => {
        setTimeout(() => {
          finger = false;
          if (lateCount) {
            lateCount = false;
            paint();
          }
        }, 60);
      };
    d.addEventListener('pointerdown', () => {
      finger = true;
    });
    for (const k of ['pointerup', 'pointercancel']) addEventListener(k, releaseIt);
    const summit = (title: string, left: HTMLElement, right: HTMLElement[]) => {
      const h = document.createElement('header'),
        t = document.createElement('h2'),
        g = document.createElement('div');
      t.textContent = title;
      d.setAttribute('aria-label', title);
      g.append(...right);
      h.append(left, t, g);
      return h;
    };
    const card = (e: Workout, al: HTMLElement | null) => {
      const f = document.createElement('div'),
        b = document.createElement('button'),
        t = document.createElement('span'),
        n = document.createElement('b'),
        s = document.createElement('small'),
        g = document.createElement('i');
      f.className = 'workout';
      b.setAttribute('aria-pressed', String(e.id === current));
      n.textContent = e.name;
      s.textContent = workoutSummary(e, 100, a);
      g.innerHTML = drawIntervals(e, 100, a);
      t.append(n, s);
      b.append(t, g);
      b.addEventListener('click', () => finale(e));
      f.append(b);
      if (al) f.append(al);
      return f;
    };
    const remove = (e: Workout) =>
      void confirmNow(
        tx('screens.deleteWorkoutTitle', { name: e.name }),
        tx('screens.deleteWorkoutText'),
        tx('screens.deleteWorkout'),
      ).then((yes) => {
        if (yes)
          attempt(async () => {
            await bounds.erase(e.id);
            draft = null;
          }, tx('screens.couldNotDelete'));
      });
    const items = () => {
      const from = (title: string, v: readonly Workout[], al: (e: Workout) => HTMLElement | null) =>
        v.length
          ? [
              group(
                title,
                v.map((e) => card(e, al(e))),
              ),
            ]
          : [];
      const edit = (e: Workout) => {
          const b = button(tx('screens.edit'), 'text', () => {
            notice = '';
            draft = { id: e.id, name: e.name === recipeName(e.recipe!) ? '' : e.name, recipe: { ...e.recipe! }, isNew: false };
            paint();
          });
          b.setAttribute('aria-label', tx('screens.editNamed', { name: e.name }));
          return b;
        },
        erase = (e: Workout) => {
          const b = button('', 'round', () => remove(e));
          b.innerHTML = icon('erase');
          b.setAttribute('aria-label', tx('screens.deleteNamed', { name: e.name }));
          return b;
        };
      return [
        summit(
          tx('screens.workouts'),
          button(tx('screens.cancel'), 'text', () => finale(null)),
          [
            button(tx('screens.importZwo'), '', () => inputEntry.click()),
            button(tx('screens.create'), 'primary', () => {
              notice = '';
              draft = { id: `p${Date.now().toString(36)}`, name: '', recipe: { ...RECIPE }, isNew: true };
              paint();
              d.scrollTop = 0;
            }),
          ],
        ),
        ...from(
          tx('screens.own'),
          ownItems.filter((e) => e.recipe),
          edit,
        ),
        ...from(
          tx('screens.imported'),
          ownItems.filter((e) => !e.recipe),
          erase,
        ),
        ...from(tx('screens.stock'), STOCK, () => null),
      ];
    };
    const editor = () => {
      const q = draft!,
        r = q.recipe,
        rider = (): Workout => ({ id: q.id, name: q.name.trim() || recipeName(r), steps: fromRecipe(r), recipe: { ...r } }),
        w = (p: number) => tx('screens.wattsAtFtp', { w: Math.max(a.minimum, Math.round((a.ftp * p) / 100)) });
      const timeValue = (n: string, k: 'warm' | 'work' | 'rest' | 'calm', min = 0, detail = '') =>
          row(
            n,
            detail,
            stepper(n, r[k] ? short(r[k]) : tx('screens.without'), (s) => {
              r[k] = otherTime(r[k], s, min);
              paint();
            }),
          ),
        digit = (n: string, k: 'timesCount' | 'force' | 'easy', [lo, hi, step]: [number, number, number], u: '' | '%', detail = '') => {
          const put = (v: number) => {
            r[k] = Math.min(hi, Math.max(lo, Math.round(v)));
            return r[k];
          };
          return row(
            n,
            detail,
            stepper(
              n,
              u ? tx('screens.pct', { v: r[k] }) : String(r[k]),
              (s) => {
                put(r[k] + s * step);
                paint();
              },
              {
                value: r[k],
                put: (v) => {
                  const x = put(v);
                  setTimeout(then_, 60);
                  return x;
                },
              },
            ),
          );
        };
      const e = rider(),
        drawing = document.createElement('div'),
        note = document.createElement('p'),
        name = document.createElement('input');
      drawing.className = 'drawing';
      drawing.innerHTML = drawIntervals(e, 100, a);
      note.className = 'duration';
      note.textContent = workoutSummary(e, 100, a);
      name.type = 'text';
      name.maxLength = 60;
      name.value = q.name;
      name.placeholder = recipeName(r);
      name.className = 'name';
      name.setAttribute('aria-label', tx('screens.workoutName'));
      name.addEventListener('input', () => {
        q.name = name.value;
      });
      name.addEventListener('keydown', (k) => {
        if (k.key === 'Enter') name.blur();
      });
      const save = () => {
        const x = rider();
        notice = '';
        void bounds.save(x).then(
          () => finale(x),
          (f: unknown) => {
            notice = message(f, tx('screens.couldNotSave'));
            paint();
          },
        );
      };
      return [
        summit(
          q.isNew ? tx('screens.newWorkout') : tx('screens.editWorkout'),
          button(tx('screens.back'), 'text', () => {
            notice = '';
            draft = null;
            paint();
          }),
          [button(tx('screens.save'), 'primary', save)],
        ),
        drawing,
        note,
        group(tx('screens.name'), [name]),
        group(tx('screens.intervals'), [
          digit(tx('screens.repeats'), 'timesCount', [1, 30, 1], ''),
          timeValue(tx('screens.work'), 'work', 10),
          digit(tx('screens.workIntensity'), 'force', [40, 300, 5], '%', w(r.force)),
          ...(r.timesCount > 1
            ? [
                timeValue(tx('screens.rest'), 'rest'),
                ...(r.rest ? [digit(tx('screens.restIntensity'), 'easy', [30, 100, 5], '%', w(r.easy))] : []),
              ]
            : []),
        ]),
        group(tx('screens.beforeAfter'), [timeValue(tx('screens.warmUp'), 'warm'), timeValue(tx('screens.coolDown'), 'calm')]),
        ...(q.isNew
          ? []
          : [
              button(tx('screens.deleteWorkout'), 'text destructive', () => {
                const m = ownItems.find((x) => x.id === q.id);
                if (m) remove(m);
              }),
            ]),
      ];
    };
    const paint = () => {
      if (!isOpen) return;
      const y = d.scrollTop,
        had = d.contains(document.activeElement);
      withFocus(d, () => {
        const o = document.createElement('p');
        o.className = 'notice';
        o.setAttribute('role', 'status');
        o.textContent = notice;
        const [above, ...leftoverPart] = draft ? editor() : items();
        d.replaceChildren(above!, o, ...leftoverPart, inputEntry);
      });
      if (had && !d.contains(document.activeElement)) d.focus({ preventScroll: true });
      d.scrollTop = y;
    };
    veil.addEventListener('click', (e) => {
      if (e.target === veil && !draft) finale(null);
    });
    veil.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (draft) {
          draft = null;
          paint();
        } else finale(null);
      }
    });
    document.body.append(veil);
    if (app) app.inert = true;
    paint();
    d.tabIndex = -1;
    d.focus({ preventScroll: true });
    void bounds
      .pickUp()
      .then(
        (badly) => {
          notice = badly.join('. ');
        },
        () => {},
      )
      .then(load);
  });
}
