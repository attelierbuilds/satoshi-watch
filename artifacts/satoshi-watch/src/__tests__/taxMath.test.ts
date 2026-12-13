import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateRemainingLots, computeDisposalPlan } from "@workspace/tax-engine";

const nowMs = Date.parse("2026-12-12T00:00:00Z");
const base = { label: "", marginalRate: 0.24 } as const;

describe("shared licensed tax engine", () => {
  it("produces distinct FIFO, LIFO, HIFO and SpecID allocations", () => {
    const entries = [
      { id: "old", label: "2023", date: "2023-01-10", btc: 1, priceUsd: 20_000 },
      { id: "high", label: "2025", date: "2025-06-01", btc: 1, priceUsd: 110_000 },
      { id: "new", label: "2026", date: "2026-09-01", btc: 1, priceUsd: 95_000 },
    ];
    const input = { ...base, entries, spotPrice: 80_000, disposeBtc: 0.5, nowMs };
    assert.equal(computeDisposalPlan({ ...input, method: "FIFO" }).consumed[0].id, "old");
    assert.equal(computeDisposalPlan({ ...input, method: "LIFO" }).consumed[0].id, "new");
    assert.equal(computeDisposalPlan({ ...input, method: "HIFO" }).consumed[0].id, "high");
    const spec = computeDisposalPlan({ ...input, method: "SpecID", selectedIds: new Set(["new"]) });
    assert.equal(spec.consumed[0].id, "new");
    assert.equal(spec.netGainLossUsd, -7_500);
    assert.equal(spec.deductibleLossUsd, 3_000);
    assert.equal(spec.capitalLossCarryforwardUsd, 4_500);
    assert.equal(spec.estimatedTaxOffsetUsd, 720);
  });

  it("nets offsetting short-term gains against long-term losses before deductions", () => {
    const entries = [
      { id: "st-gain", label: "ST", date: "2026-01-01", btc: 1, priceUsd: 50_000 },
      { id: "lt-loss", label: "LT", date: "2024-01-01", btc: 1, priceUsd: 130_000 },
    ];
    const plan = computeDisposalPlan({ entries, spotPrice: 80_000, method: "FIFO", disposeBtc: 2, marginalRate: 0.24, nowMs });
    assert.equal(plan.shortTermGainLossUsd, 30_000);
    assert.equal(plan.longTermGainLossUsd, -50_000);
    assert.equal(plan.netGainLossUsd, -20_000);
    assert.equal(plan.deductibleLossUsd, 3_000);
    assert.equal(plan.capitalLossCarryforwardUsd, 17_000);
  });

  it("does not deduct anything or apply the cap for a net gain", () => {
    const entries = [
      { id: "st-gain", label: "ST", date: "2026-01-01", btc: 1, priceUsd: 20_000 },
      { id: "lt-loss", label: "LT", date: "2024-01-01", btc: 1, priceUsd: 130_000 },
    ];
    const plan = computeDisposalPlan({ entries, spotPrice: 80_000, method: "FIFO", disposeBtc: 2, marginalRate: 0.24, nowMs });
    assert.equal(plan.netGainLossUsd, 10_000);
    assert.equal(plan.deductibleLossUsd, 0);
    assert.equal(plan.capitalLossCarryforwardUsd, 0);
    assert.equal(plan.estimatedTaxOffsetUsd, 0);
    assert.equal(plan.ordinaryIncomeCapApplied, false);
  });

  it("uses the ordinary marginal rate for a long-term net loss below the cap", () => {
    const plan = computeDisposalPlan({
      entries: [{ id: "lt", label: "LT", date: "2024-01-01", btc: 1, priceUsd: 82_000 }],
      spotPrice: 80_000, method: "FIFO", disposeBtc: 1, marginalRate: 0.32, nowMs,
    });
    assert.equal(plan.longTermGainLossUsd, -2_000);
    assert.equal(plan.deductibleLossUsd, 2_000);
    assert.equal(plan.capitalLossCarryforwardUsd, 0);
    assert.equal(plan.estimatedTaxOffsetUsd, 640);
    assert.equal(plan.ordinaryIncomeCapApplied, false);
  });

  it("preserves exact satoshi remainders over repeated partial disposals", () => {
    const entries = [{ id: "dust", label: "Dust", date: "2025-01-01", btc: 0.00000003, priceUsd: 80_000 }];
    const first = computeDisposalPlan({ entries, spotPrice: 90_000, method: "FIFO", disposeBtc: 0.00000001, marginalRate: 0.24, nowMs });
    assert.equal(first.consumed[0].remainingBtc, 0.00000002);
    const remaining = calculateRemainingLots(entries, [{ lotId: "dust", consumedBtc: first.disposedBtc }]);
    assert.equal(remaining[0].btc, 0.00000002);
    const afterSecond = calculateRemainingLots(entries, [
      { lotId: "dust", consumedBtc: 0.00000001 },
      { lotId: "dust", consumedBtc: 0.00000001 },
    ]);
    assert.equal(afterSecond[0].btc, 0.00000001);
    assert.equal(afterSecond[0].disposedBtc, 0.00000002);
  });

  it("uses Rev. Rul. 66-7 end-of-month clamping across leap years", () => {
    const entries = [{ id: "anniversary", label: "", date: "2024-02-29", btc: 1, priceUsd: 50_000 }];
    const input = { entries, spotPrice: 80_000, method: "FIFO" as const, disposeBtc: 1, marginalRate: 0.24 };
    assert.equal(computeDisposalPlan({ ...input, nowMs: Date.parse("2025-02-28T12:00:00Z") }).consumed[0].longTerm, false);
    assert.equal(computeDisposalPlan({ ...input, nowMs: Date.parse("2025-03-01T12:00:00Z") }).consumed[0].longTerm, true);
  });

  it("respects a 0% ordinary marginal rate without defaulting to 24%", () => {
    const entries = [{ id: "loss", label: "", date: "2025-01-01", btc: 1, priceUsd: 60_000 }];
    const plan = computeDisposalPlan({ entries, spotPrice: 50_000, method: "FIFO", disposeBtc: 1, marginalRate: 0, nowMs });
    assert.equal(plan.deductibleLossUsd, 3_000);
    assert.equal(plan.estimatedTaxOffsetUsd, 0);
  });

  it("caps SpecID at selected balances and reports the unfilled amount", () => {
    const plan = computeDisposalPlan({
      entries: [
        { id: "selected", label: "", date: "2025-01-01", btc: 0.25, priceUsd: 50_000 },
        { id: "other", label: "", date: "2025-01-01", btc: 2, priceUsd: 50_000 },
      ],
      spotPrice: 80_000, method: "SpecID", selectedIds: new Set(["selected"]), disposeBtc: 1, marginalRate: 0.24, nowMs,
    });
    assert.equal(plan.disposedBtc, 0.25);
    assert.equal(plan.unfilledBtc, 0.75);
    assert.deepEqual(plan.consumed.map((lot) => lot.id), ["selected"]);
  });

  it("never allocates more than historical balances allow", () => {
    const entries = [{ id: "a", label: "", date: "2025-01-01", btc: 1, priceUsd: 50_000 }];
    const result = calculateRemainingLots(entries, [{ lotId: "a", consumedBtc: 2 }]);
    assert.equal(result[0].btc, 0);
    assert.equal(result[0].disposedBtc, 1);
  });
});
