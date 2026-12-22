import { allInCost, RATES } from "@/lib/cost";
import { rupees } from "@/lib/format";

export const CALCULATOR_PATH = "/tools/stamp-duty-calculator-maharashtra";

/** Set to the date (YYYY-MM-DD) an accountant confirmed the rates in lib/cost.ts. Null until one has. */
export const RATES_CONFIRMED_ON: string | null = null;

/** The day the page's words or rules last changed, for the sitemap. */
export const CALCULATOR_UPDATED: string = RATES_CONFIRMED_ON ?? "2026-12-23";

export const percent = (r: number) => `${Number((r * 100).toFixed(2))}%`;

export interface DutyInput {
  value: number; // agreement value, ₹
  carpet: number; // sq ft; 0 when not given
  woman: boolean;
  ready: boolean;
}

export interface WorkingLine {
  label: "Stamp duty" | "Registration" | "GST";
  working: string;
  amount: number;
}

/** The three government charges on an agreement value, worked out by the site's one set of rules (lib/cost.ts). */
export function dutyWorking({ value, carpet, woman, ready }: DutyInput): { lines: WorkingLine[]; total: number } {
  // A flat with no floor rise, parking or other charges: its agreement value is the value typed in.
  // With no area given, it must not pass as affordable, so it counts as larger than the limit.
  const cost = allInCost(
    { status: ready ? "ready" : "under-construction", floorRise: 0, floorRiseFrom: 1, parking: 0, otherCharges: 0 },
    { carpet: carpet > 0 ? carpet : RATES.affordableCarpet + 1, price: value },
    { floor: 0, parking: false, woman },
  );
  const amount = (label: WorkingLine["label"]) => cost.lines.find((l) => l.label === label)!.amount;
  const dutyRate = woman ? RATES.stampDutyWoman : RATES.stampDuty;
  const registration = amount("Registration");
  const uncapped = value * RATES.registration;
  const gst = amount("GST");
  const lines: WorkingLine[] = [
    { label: "Stamp duty", working: `${percent(dutyRate)} of ${rupees(value)}`, amount: amount("Stamp duty") },
    {
      label: "Registration",
      working:
        `${percent(RATES.registration)} of ${rupees(value)} is ${rupees(uncapped)}` +
        (registration < uncapped ? `, capped at ${rupees(RATES.registrationCap)}` : `, within the cap of ${rupees(RATES.registrationCap)}`),
      amount: registration,
    },
    { label: "GST", working: ready ? "None on a ready flat" : `${percent(gst / value)} of ${rupees(value)}`, amount: gst },
  ];
  return { lines, total: lines.reduce((s, l) => s + l.amount, 0) };
}
