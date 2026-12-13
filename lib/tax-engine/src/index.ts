export type TaxMethod = "HIFO" | "FIFO" | "LIFO" | "SpecID";

export interface TaxLotInput {
  id: string;
  label: string;
  /** ISO calendar date, YYYY-MM-DD. */
  date: string;
  /** Currently available BTC in this lot, not its original acquisition amount. */
  btc: number;
  /** USD cost basis per whole BTC. */
  priceUsd: number;
}

export interface ConsumedLot {
  id: string;
  label: string;
  date: string;
  consumedBtc: number;
  remainingBtc: number;
  costBasisUsd: number;
  proceedsUsd: number;
  gainLossUsd: number;
  heldDays: number;
  longTerm: boolean;
}

export interface DisposalPlan {
  consumed: ConsumedLot[];
  requestedBtc: number;
  disposedBtc: number;
  unfilledBtc: number;
  shortTermGainLossUsd: number;
  longTermGainLossUsd: number;
  netGainLossUsd: number;
  deductibleLossUsd: number;
  capitalLossCarryforwardUsd: number;
  estimatedTaxOffsetUsd: number;
  ordinaryIncomeCapApplied: boolean;
}

export interface RemainingLot extends TaxLotInput {
  originalBtc: number;
  disposedBtc: number;
}

export interface DisposalAllocation {
  lotId: string;
  consumedBtc: number;
}

const DAY_MS = 86_400_000;
const SATS_PER_BTC = 100_000_000;
const ORDINARY_INCOME_LOSS_CAP_USD = 3_000;
const ZERO = 0;

function btcToSats(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * SATS_PER_BTC);
}

function validLot(lot: TaxLotInput): boolean {
  return (
    typeof lot.id === "string" &&
    lot.id.length > 0 &&
    Number.isFinite(lot.btc) &&
    lot.btc > 0 &&
    Number.isFinite(lot.priceUsd) &&
    lot.priceUsd > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(lot.date) &&
    Number.isFinite(Date.parse(`${lot.date}T00:00:00Z`))
  );
}

function holdingDetails(date: string, nowMs: number): { heldDays: number; longTerm: boolean } {
  const acquiredMs = Date.parse(`${date}T00:00:00Z`);
  const now = new Date(nowMs);
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const heldDays = Math.max(0, Math.floor((todayUtcMs - acquiredMs) / DAY_MS));
  const acquired = new Date(acquiredMs);
  // IRS Rev. Rul. 66-7: one-year anniversary uses end-of-month clamping (e.g. Feb 29 -> Feb 28).
  // Long-term requires holding MORE than one year, so the first long-term day is strictly after the anniversary.
  const annivYear = acquired.getUTCFullYear() + 1;
  const annivMonth = acquired.getUTCMonth();
  const lastDayOfAnnivMonth = new Date(Date.UTC(annivYear, annivMonth + 1, 0)).getUTCDate();
  const annivDay = Math.min(acquired.getUTCDate(), lastDayOfAnnivMonth);
  const anniversaryUtcMs = Date.UTC(annivYear, annivMonth, annivDay);
  return { heldDays, longTerm: todayUtcMs > anniversaryUtcMs };
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Stateless educational disposal model. BTC allocation uses integer satoshis so
 * partial lots never lose or invent sats through floating-point subtraction.
 *
 * The annual offset is deliberately conservative: it assumes no other capital
 * gains/losses or prior carryforwards and values only the current-year net capital
 * loss deduction at the ordinary marginal rate. It is not a complete tax return.
 */
export function computeDisposalPlan(params: {
  entries: TaxLotInput[];
  spotPrice: number;
  method: TaxMethod;
  disposeBtc: number;
  selectedIds?: ReadonlySet<string>;
  alreadyDisposedIds?: ReadonlySet<string>;
  marginalRate: number;
  nowMs?: number;
}): DisposalPlan {
  const nowMs = params.nowMs ?? Date.now();
  const spotPrice = Number.isFinite(params.spotPrice) && params.spotPrice > 0 ? params.spotPrice : 0;
  const marginalRate = Math.min(1, Math.max(0, Number.isFinite(params.marginalRate) ? params.marginalRate : 0));
  const requestedSats = btcToSats(params.disposeBtc);

  const available = params.entries
    .filter((lot) => validLot(lot) && !params.alreadyDisposedIds?.has(lot.id))
    .map((lot) => ({ ...lot, availableSats: btcToSats(lot.btc) }))
    .filter((lot) => lot.availableSats > 0);

  const ordered = [...available];
  if (params.method === "HIFO") {
    ordered.sort((a, b) => b.priceUsd - a.priceUsd || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  } else if (params.method === "FIFO") {
    ordered.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  } else if (params.method === "LIFO") {
    ordered.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }

  const candidates = params.method === "SpecID"
    ? ordered.filter((lot) => params.selectedIds?.has(lot.id))
    : ordered;

  let remainingSats = requestedSats;
  const consumed: ConsumedLot[] = [];

  for (const lot of candidates) {
    if (remainingSats <= 0) break;
    const takeSats = Math.min(lot.availableSats, remainingSats);
    if (takeSats <= 0) continue;
    remainingSats -= takeSats;
    const takeBtc = takeSats / SATS_PER_BTC;
    const lotRemainingBtc = (lot.availableSats - takeSats) / SATS_PER_BTC;
    const costBasisUsd = takeBtc * lot.priceUsd;
    const proceedsUsd = takeBtc * spotPrice;
    const { heldDays, longTerm } = holdingDetails(lot.date, nowMs);
    consumed.push({
      id: lot.id,
      label: lot.label,
      date: lot.date,
      consumedBtc: takeBtc,
      remainingBtc: lotRemainingBtc,
      costBasisUsd,
      proceedsUsd,
      gainLossUsd: proceedsUsd - costBasisUsd,
      heldDays,
      longTerm,
    });
  }

  const shortTermGainLossUsd = sum(consumed.filter((lot) => !lot.longTerm).map((lot) => lot.gainLossUsd));
  const longTermGainLossUsd = sum(consumed.filter((lot) => lot.longTerm).map((lot) => lot.gainLossUsd));
  const netGainLossUsd = shortTermGainLossUsd + longTermGainLossUsd;
  const netLossUsd = Math.max(0, -netGainLossUsd);
  const deductibleLossUsd = Math.min(ORDINARY_INCOME_LOSS_CAP_USD, netLossUsd);
  const capitalLossCarryforwardUsd = Math.max(0, netLossUsd - deductibleLossUsd);

  return {
    consumed,
    requestedBtc: requestedSats / SATS_PER_BTC,
    disposedBtc: (requestedSats - remainingSats) / SATS_PER_BTC,
    unfilledBtc: remainingSats / SATS_PER_BTC,
    shortTermGainLossUsd,
    longTermGainLossUsd,
    netGainLossUsd,
    deductibleLossUsd,
    capitalLossCarryforwardUsd,
    estimatedTaxOffsetUsd: deductibleLossUsd * marginalRate,
    ordinaryIncomeCapApplied: netLossUsd > ORDINARY_INCOME_LOSS_CAP_USD,
  };
}

/** Applies all historical allocations to original lots without discarding partial remainders. */
export function calculateRemainingLots(
  entries: TaxLotInput[],
  allocations: DisposalAllocation[],
): RemainingLot[] {
  const disposedSats = new Map<string, number>();
  for (const allocation of allocations) {
    if (!allocation || typeof allocation.lotId !== "string") continue;
    const sats = btcToSats(allocation.consumedBtc);
    disposedSats.set(allocation.lotId, (disposedSats.get(allocation.lotId) ?? ZERO) + sats);
  }

  return entries.map((entry) => {
    const originalSats = btcToSats(entry.btc);
    const consumedSats = Math.min(originalSats, disposedSats.get(entry.id) ?? ZERO);
    return {
      ...entry,
      originalBtc: originalSats / SATS_PER_BTC,
      disposedBtc: consumedSats / SATS_PER_BTC,
      btc: (originalSats - consumedSats) / SATS_PER_BTC,
    };
  });
}

export const EMPTY_DISPOSAL_PLAN: DisposalPlan = {
  consumed: [],
  requestedBtc: 0,
  disposedBtc: 0,
  unfilledBtc: 0,
  shortTermGainLossUsd: 0,
  longTermGainLossUsd: 0,
  netGainLossUsd: 0,
  deductibleLossUsd: 0,
  capitalLossCarryforwardUsd: 0,
  estimatedTaxOffsetUsd: 0,
  ordinaryIncomeCapApplied: false,
};
