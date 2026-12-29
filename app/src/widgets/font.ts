/** iOS body text is 17 px at the factory setting; with "Larger Text", more. */
export const fontScale = (body: number): number => (Number.isFinite(body) && body > 0 ? Math.min(2, Math.max(0.9, body / 17)) : 1);
/** Text screens follow the iPad's text size. The riding screen doesn't: its figures are already as large as they fit. */
export function followFont(): void {
  const measure = () => {
    const p = document.createElement('p');
    p.style.cssText = 'font:-apple-system-body;position:absolute;visibility:hidden';
    p.textContent = 'x';
    document.body.append(p);
    const k = fontScale(parseFloat(getComputedStyle(p).fontSize));
    p.remove();
    document.documentElement.style.setProperty('--typeface', String(k));
  };
  measure();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) measure();
  });
}
