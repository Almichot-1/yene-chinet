import ExcelJS from 'exceljs';

/** Flattens one level of nested objects: { user: { name } } -> { 'user.name': ... }. */
export function flattenRow(row: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !prefix) {
      Object.assign(out, flattenRow(v as Record<string, unknown>, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Spreadsheet formula injection guard (=, +, -, @, tab, CR). Numbers are left alone. */
export function guardFormula(v: unknown, text: string): string {
  if (typeof v === 'number') return text;
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function columnsOf(rows: Record<string, unknown>[]): string[] {
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k);
        cols.push(k);
      }
    }
  }
  return cols;
}

/** RFC 4180 CSV with every value quoted (old export format) and formula guard. */
export function toCsv(input: Record<string, unknown>[]): string {
  if (!input.length) return '';
  const rows = input.map((r) => flattenRow(r));
  const cols = columnsOf(rows);
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [cols.map(quote).join(',')];
  for (const r of rows) {
    lines.push(cols.map((c) => quote(guardFormula(r[c], cellText(r[c])))).join(','));
  }
  return lines.join('\n');
}

export async function toXlsx(input: Record<string, unknown>[], sheetName = 'Export'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  const rows = input.map((r) => flattenRow(r));
  const cols = columnsOf(rows);
  ws.columns = cols.map((c) => ({ header: c, key: c, width: Math.min(40, Math.max(12, c.length + 2)) }));
  for (const r of rows) {
    const out: Record<string, unknown> = {};
    for (const c of cols) out[c] = typeof r[c] === 'number' ? r[c] : guardFormula(r[c], cellText(r[c]));
    ws.addRow(out);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
