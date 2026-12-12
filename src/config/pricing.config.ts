export const CURRENCY = 'NPR';

export const TIERS = {
  platinum: { id: 'platinum', label: 'PLATINUM', price: 560 },
} as const;

export type SeatTier = (typeof TIERS)[keyof typeof TIERS];

// Keep row-based lookup as a function so tiers can vary by row later without refactoring.
export const tierForRow = (_row: string): SeatTier => TIERS.platinum;

export const MAX_SEATS_PER_BOOKING = 8;

const priceFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPrice(amount: number): string {
  return `${CURRENCY} ${priceFormatter.format(amount)}`;
}
