import type { Config, Project } from "./types";

type Charge = "floorRise" | "parking" | "otherCharges" | "maintenancePerSqft";
/** What every flat costs on top of its price, with nothing unknown. */
export type Charges = { [K in Charge]: number };

/**
 * Whether an all-in cost can be worked out: only a Full project has asking prices, and every charge must have been
 * entered. A charge of 0 is an answer. One not known would make the total too low, so there is then no total.
 */
export function hasCosts<P extends Pick<Project, "tier" | "configs" | Charge>>(p: P): p is P & Charges {
  return p.tier === "full" && p.configs.length > 0 && [p.floorRise, p.parking, p.otherCharges, p.maintenancePerSqft].every((v) => v !== null);
}

/**
 * Default rates for Navi Mumbai, to be confirmed before launch.
 * Stamp duty 7% (5% + 1% local body tax + 1% metro cess), 6% for a woman buyer.
 * Registration 1%, capped at ₹30,000. GST 5% on under-construction flats, 1% on affordable ones, none once ready.
 */
export const RATES = {
  stampDuty: 0.07,
  stampDutyWoman: 0.06,
  registration: 0.01,
  registrationCap: 30000,
  gst: 0.05,
  gstAffordable: 0.01,
  affordablePrice: 4500000,
  affordableCarpet: 646, // 60 sq m
};

export interface CostOptions {
  /** Null when the building's floors are not known: then there is no floor rise line. */
  floor: number | null;
  parking: boolean;
  woman: boolean;
}

export interface CostLine {
  label: string;
  note?: string;
  amount: number;
}

type CostProject = Pick<Project, "status" | "floorRiseFrom"> & Pick<Charges, "floorRise" | "parking" | "otherCharges">;

export function allInCost(p: CostProject, cfg: Pick<Config, "carpet" | "price">, o: CostOptions) {
  const floorsAbove = o.floor === null ? 0 : Math.max(0, o.floor - p.floorRiseFrom + 1);
  const floorRise = floorsAbove * p.floorRise * cfg.carpet;
  const parking = o.parking ? p.parking : 0;
  const agreement = cfg.price + floorRise + parking;
  const dutyRate = o.woman ? RATES.stampDutyWoman : RATES.stampDuty;
  const stampDuty = agreement * dutyRate;
  const registration = Math.min(agreement * RATES.registration, RATES.registrationCap);
  const affordable = agreement <= RATES.affordablePrice && cfg.carpet <= RATES.affordableCarpet;
  const gstRate = p.status === "ready" ? 0 : affordable ? RATES.gstAffordable : RATES.gst;
  const gst = agreement * gstRate;
  const lines: CostLine[] = [
    { label: "Base price", note: `${cfg.carpet} sq ft carpet`, amount: cfg.price },
    ...(o.floor === null ? [] : [{
      label: "Floor rise",
      note: floorsAbove ? `₹${p.floorRise} per sq ft for ${floorsAbove} floors` : `none below floor ${p.floorRiseFrom}`,
      amount: floorRise,
    }]),
    { label: "Parking", note: o.parking ? "one covered space" : "not taken", amount: parking },
    { label: "Stamp duty", note: `${(dutyRate * 100).toFixed(0)}% of agreement value`, amount: stampDuty },
    { label: "Registration", note: "1%, capped at ₹30,000", amount: registration },
    {
      label: "GST",
      note: gstRate ? `${(gstRate * 100).toFixed(0)}% while under construction` : "none on a ready flat",
      amount: gst,
    },
    { label: "Other charges", note: "society, legal, development", amount: p.otherCharges },
  ];
  const total = lines.reduce((s, l) => s + l.amount, 0);
  return { lines, agreement, total, extra: total - cfg.price };
}

export function emi(principal: number, annualRatePct: number, years: number): number {
  const r = annualRatePct / 1200;
  const n = years * 12;
  if (r === 0) return principal / n;
  const f = (1 + r) ** n;
  return (principal * r * f) / (f - 1);
}

export function grossYield(monthlyRent: number, cost: number): number {
  return ((monthlyRent * 12) / cost) * 100;
}
