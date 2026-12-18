/** Business dates are yyyy-mm-dd strings in IST (the event's local time). */
const IST_OFFSET_MIN = 330;

export const todayIST = (): string => {
  const d = new Date(Date.now() + IST_OFFSET_MIN * 60_000);
  return d.toISOString().slice(0, 10);
};

export const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const isValidISODate = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
