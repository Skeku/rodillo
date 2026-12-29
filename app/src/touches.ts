import { t } from './i18n';
import { confirmNow } from './widgets/alert';

/** With a test running it asks and waits: with sweat on the screen a stray touch can't kill it, and a prompt that expires after a few seconds
 *  gives someone who is pedaling no time. With nothing running a single tap is enough. */
export function withPrompt(b: HTMLButtonElement, underway: () => boolean, sign: () => string, f: () => void): void {
  let isOpen = false;
  b.addEventListener('click', () => {
    if (isOpen) return;
    if (!underway()) {
      f();
      b.textContent = sign();
      return;
    }
    isOpen = true;
    // If the test ends on its own with the question open, there's nothing left to stop.
    void confirmNow(t('screens.stopTestTitle'), t('screens.stopTestText'), t('screens.stop'), false).then((yes) => {
      isOpen = false;
      if (yes && underway()) f();
      b.textContent = sign();
    });
  });
}
