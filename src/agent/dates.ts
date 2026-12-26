/**
 * IST (Asia/Kolkata, UTC+5:30) date utilities for re-attempt scheduling.
 * Rule: Re-attempts allowed from today to +3 days ahead (IST), never on Sunday.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getIstNow(baseDate = new Date()): Date {
  return new Date(baseDate.getTime() + IST_OFFSET_MS);
}

export function formatIstDate(istDate: Date): string {
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isIstSunday(istDate: Date): boolean {
  return istDate.getUTCDay() === 0;
}

/**
 * Resolves a requested day_offset (0..3) in IST.
 * If the target date falls on Sunday, shifts forward to Monday (if <= +3d)
 * or backward to Saturday (if +3d was Sunday).
 */
export function resolveReattemptDate(
  dayOffset: number,
  baseDate = new Date()
): { date: string; shiftedFromSunday: boolean; effectiveOffset: number } {
  const clamped = Math.max(0, Math.min(3, dayOffset));
  const istNow = getIstNow(baseDate);
  const target = new Date(istNow.getTime() + clamped * 86_400_000);

  if (!isIstSunday(target)) {
    return { date: formatIstDate(target), shiftedFromSunday: false, effectiveOffset: clamped };
  }

  // Sunday: shift +1 day if within 3 days, else -1 day
  if (clamped < 3) {
    const monday = new Date(target.getTime() + 86_400_000);
    return { date: formatIstDate(monday), shiftedFromSunday: true, effectiveOffset: clamped + 1 };
  } else {
    const saturday = new Date(target.getTime() - 86_400_000);
    return { date: formatIstDate(saturday), shiftedFromSunday: true, effectiveOffset: clamped - 1 };
  }
}

export function isValidReattemptDate(dateStr: string, baseDate = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const istNow = getIstNow(baseDate);
  const todayStr = formatIstDate(istNow);
  const maxStr = formatIstDate(new Date(istNow.getTime() + 3 * 86_400_000));
  if (dateStr < todayStr || dateStr > maxStr) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCDay() !== 0;
}
