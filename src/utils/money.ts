/*
 * Money is stored as integer paise in MongoDB (no floating point drift)
 * and exposed as rupees (max 2 decimals) in the API.
 */
export type PaymentStatus = 'Paid' | 'Partially Paid' | 'Pending';

export const toPaise = (rupees: number): number => Math.round(rupees * 100);
export const toRupees = (paise: number): number => Math.round(paise) / 100;

export const statusFor = (totalFeePaise: number, paidPaise: number): PaymentStatus => {
  if (paidPaise <= 0) return 'Pending';
  if (paidPaise >= totalFeePaise) return 'Paid';
  return 'Partially Paid';
};

export const formatInr = (rupees: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(rupees);
