import { Router, type IRouter } from "express";
import { z } from "zod";
import { computeDisposalPlan } from "@workspace/tax-engine";
import { requireLicense } from "../lib/requireLicense";

const router: IRouter = Router();

const lotSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().max(120).default(""),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date"),
  btc: z.number().positive().max(21_000_000),
  priceUsd: z.number().positive().max(100_000_000),
});

const disposalRequestSchema = z.object({
  entries: z.array(lotSchema).max(500),
  spotPrice: z.number().positive().max(100_000_000),
  method: z.enum(["HIFO", "FIFO", "LIFO", "SpecID"]),
  disposeBtc: z.number().positive().max(21_000_000),
  selectedIds: z.array(z.string().min(1).max(80)).max(500).optional(),
  alreadyDisposedIds: z.array(z.string().min(1).max(80)).max(500).optional(),
  marginalRate: z.number().min(0).max(1),
});

/** License-gated, stateless tax model. Portfolio inputs are never persisted or logged. */
router.post("/pro/tax-disposal", requireLicense, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = disposalRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid tax disposal input." });
    return;
  }

  const { entries, spotPrice, method, disposeBtc, selectedIds, alreadyDisposedIds, marginalRate } = parsed.data;
  const uniqueIds = new Set(entries.map((entry) => entry.id));
  if (uniqueIds.size !== entries.length) {
    res.status(400).json({ error: "Lot IDs must be unique." });
    return;
  }

  const plan = computeDisposalPlan({
    entries,
    spotPrice,
    method,
    disposeBtc,
    selectedIds: new Set(selectedIds ?? []),
    alreadyDisposedIds: new Set(alreadyDisposedIds ?? []),
    marginalRate,
  });

  res.json(plan);
});

export default router;
