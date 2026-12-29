import { t } from '../i18n';

/** Confirms something that can't be undone. Cancel is always there, and it's what happens on a tap outside. */
export function confirmNow(title: string, text: string, action: string, destroys = true): Promise<boolean> {
  return new Promise((ok) => {
    const f = document.createElement('div'),
      d = document.createElement('div'),
      h = document.createElement('h2'),
      p = document.createElement('p'),
      no = document.createElement('button'),
      yes = document.createElement('button'),
      foot = document.createElement('div');
    const before = document.activeElement as HTMLElement | null;
    f.className = 'veil';
    d.className = 'alert-box';
    d.setAttribute('role', 'alertdialog');
    d.setAttribute('aria-modal', 'true');
    d.setAttribute('aria-label', title);
    p.id = 'alert-text';
    d.setAttribute('aria-describedby', p.id);
    h.textContent = title;
    p.textContent = text;
    no.textContent = t('widgets.cancel');
    yes.textContent = action;
    yes.className = destroys ? 'destructive' : 'primary';
    foot.append(no, yes);
    d.append(h, p, foot);
    f.append(d);
    const finale = (v: boolean) => {
      f.remove();
      before?.focus?.();
      ok(v);
    };
    no.addEventListener('click', () => finale(false));
    yes.addEventListener('click', () => finale(true));
    f.addEventListener('click', (e) => {
      if (e.target === f) finale(false);
    });
    f.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') finale(false);
      else if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === no ? yes : no).focus();
      }
    });
    document.body.append(f);
    no.focus();
  });
}
