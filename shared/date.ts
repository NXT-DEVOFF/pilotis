// Utilitaires de date et de formatage, utilisables dans le processus principal et l'interface.

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayStr(): string {
  return toDateStr(new Date());
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function isValidDateStr(value: string | null | undefined): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function addDays(value: string | Date, days: number): string {
  const d = typeof value === 'string' ? parseDate(value) ?? new Date() : new Date(value.getTime());
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function addMonths(value: string | Date, months: number): string {
  const d = typeof value === 'string' ? parseDate(value) ?? new Date() : new Date(value.getTime());
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return toDateStr(d);
}

export function diffDays(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function startOfWeek(value: string | Date, weekStart: 0 | 1 = 1): string {
  const d = typeof value === 'string' ? parseDate(value) ?? new Date() : new Date(value.getTime());
  const day = d.getDay();
  const diff = (day - weekStart + 7) % 7;
  d.setDate(d.getDate() - diff);
  return toDateStr(d);
}

export function endOfWeek(value: string | Date, weekStart: 0 | 1 = 1): string {
  return addDays(startOfWeek(value, weekStart), 6);
}

export function startOfMonth(value: string | Date): string {
  const d = typeof value === 'string' ? parseDate(value) ?? new Date() : new Date(value.getTime());
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}

export function endOfMonth(value: string | Date): string {
  const d = typeof value === 'string' ? parseDate(value) ?? new Date() : new Date(value.getTime());
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return toDateStr(last);
}

export function formatDate(value: string | null | undefined, format = 'dd/MM/yyyy'): string {
  if (!value) return '—';
  const d = parseDate(value);
  if (!d) return '—';
  const dd = pad2(d.getDate());
  const mm = pad2(d.getMonth() + 1);
  const yyyy = String(d.getFullYear());
  if (format === 'yyyy-MM-dd') return `${yyyy}-${mm}-${dd}`;
  if (format === 'dd-MM-yyyy') return `${dd}-${mm}-${yyyy}`;
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTime(value: string | null | undefined, format = 'dd/MM/yyyy'): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return formatDate(value, format);
  return `${formatDate(toDateStr(d), format)} à ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function relativeDayLabel(dateStr: string | null | undefined, today = todayStr()): string {
  if (!dateStr) return 'Sans échéance';
  const d = dateStr.slice(0, 10);
  const delta = diffDays(today, d);
  if (delta === 0) return 'Aujourd’hui';
  if (delta === 1) return 'Demain';
  if (delta === -1) return 'Hier';
  if (delta < 0) return `En retard de ${Math.abs(delta)} j`;
  if (delta <= 7) return `Dans ${delta} j`;
  return formatDate(d);
}

export function startOfDayIso(dateStr: string): string {
  const d = parseDate(dateStr) ?? new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export function endOfDayIso(dateStr: string): string {
  const d = parseDate(dateStr) ?? new Date();
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

export function isoDatePart(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return toDateStr(d);
}

export function formatMinutes(totalMin: number | null | undefined): string {
  const mins = Math.max(0, Math.round(totalMin || 0));
  if (mins === 0) return '0 min';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${pad2(m)}`;
}

export function formatHoursDecimal(totalMin: number | null | undefined): string {
  return `${(Math.max(0, totalMin || 0) / 60).toFixed(1).replace('.', ',')} h`;
}

export function formatTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(sec)}` : `${pad2(m)}:${pad2(sec)}`;
}

export function formatMoney(amount: number | null | undefined, currency = 'EUR'): string {
  const value = Number(amount) || 0;
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value) || 0);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function monthLabel(monthIndex: number): string {
  return ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'][monthIndex] ?? '';
}

export function dayLabel(dayIndex: number): string {
  return ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][dayIndex] ?? '';
}

export function dayShort(dayIndex: number): string {
  return ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][dayIndex] ?? '';
}

export function monthShort(monthIndex: number): string {
  return ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][monthIndex] ?? '';
}

export function getWeekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function getMonthGrid(year: number, month: number, weekStart: 0 | 1 = 1): string[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() - weekStart + 7) % 7;
  const start = addDays(toDateStr(first), -offset);
  const last = new Date(year, month + 1, 0).getDate();
  const cells = Math.ceil((offset + last) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => addDays(start, i));
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function truncate(text: string, max = 80): string {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
