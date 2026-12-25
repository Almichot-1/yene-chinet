/**
 * `{{name}}` placeholder rendering (design 5.11: no code or SQL in templates).
 * Only plain value substitution: no expressions, no helpers. Unknown placeholders render empty.
 */
export function render(text: string, data: Record<string, unknown> = {}): string {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => {
    // Own properties only: `{{constructor}}` or `{{__proto__}}` must not reach the prototype.
    const value = key
      .split('.')
      .reduce<unknown>((acc, part) => (acc && typeof acc === 'object' && Object.prototype.hasOwnProperty.call(acc, part) ? (acc as any)[part] : undefined), data);
    if (value === undefined || value === null) return '';
    if (typeof value === 'object' || typeof value === 'function') return '';
    return String(value);
  });
}

/** Language choice: user preference, then the requested locale, then `en` (design 5.11). */
export function pickLanguage(available: string[], ...preferred: (string | null | undefined)[]): string {
  for (const p of preferred) {
    if (p && available.includes(p)) return p;
  }
  return available.includes('en') ? 'en' : available[0] ?? 'en';
}
