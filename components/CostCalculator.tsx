"use client";

import { useRef, useState } from "react";
import { allInCost, emi, grossYield, type Charges } from "@/lib/cost";
import { bhkList, day, price, rupees } from "@/lib/format";
import { RATES_CONFIRMED_ON } from "@/lib/site";
import { track } from "@/lib/track";
import type { Project } from "@/lib/types";
import { useAuth } from "./Auth";

type P = Pick<Project, "slug" | "name" | "status" | "floors" | "floorRiseFrom" | "configs"> & Charges;

export function CostCalculator({ project: p }: { project: P }) {
  const [ci, setCi] = useState(0);
  const [floor, setFloor] = useState(p.floors > 0 ? Math.min(p.floors, 8) : null);
  const [parking, setParking] = useState(true);
  const [woman, setWoman] = useState(false);
  const [invest, setInvest] = useState(false);
  const { requireLogin } = useAuth();
  const sentInvest = useRef(false);

  const cfg = p.configs[ci];
  const cost = allInCost(p, cfg, { floor, parking, woman });
  const loan = cost.agreement * 0.8;
  const monthly = emi(loan, 8.5, 20);
  const upkeep = cfg.carpet * p.maintenancePerSqft;
  const sheetUrl = `/api/cost-sheet/${p.slug}?c=${ci}${floor === null ? "" : `&floor=${floor}`}&parking=${parking ? 1 : 0}&woman=${woman ? 1 : 0}`;

  function showInvest(on: boolean) {
    setInvest(on);
    if (on && !sentInvest.current) {
      sentInvest.current = true;
      track("investor_view", p.slug);
    }
  }

  return (
    <div className="calc">
      <div className="calc-controls" data-tool="calculator">
        <fieldset className="configs" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small muted" style={{ padding: 0, marginBottom: "0.4rem" }}>Choose a flat</legend>
          {p.configs.map((c, i) => (
            <label key={i} className="config">
              <input type="radio" name="config" checked={ci === i} onChange={() => setCi(i)} />
              <span><b>{bhkList([c.bhk])}</b>, {c.carpet} sq ft carpet</span>
              <b>{price(c.price)}</b>
            </label>
          ))}
        </fieldset>
        {floor !== null && (
          <label className="range">
            <span>Floor {floor} of {p.floors}</span>
            <input type="range" min={1} max={p.floors} value={floor} onChange={(e) => setFloor(Number(e.target.value))} />
          </label>
        )}
        <div>
          <label className="check"><input type="checkbox" checked={parking} onChange={(e) => setParking(e.target.checked)} /><span>Add one covered parking space ({price(p.parking)})</span></label>
          <label className="check"><input type="checkbox" checked={woman} onChange={(e) => setWoman(e.target.checked)} /><span>Registered in a woman&rsquo;s name (1% lower stamp duty)</span></label>
          {cfg.rent > 0 && <label className="check"><input type="checkbox" checked={invest} onChange={(e) => showInvest(e.target.checked)} /><span>I am buying to rent it out</span></label>}
        </div>
        {invest && cfg.rent > 0 && (
          <div>
            <div className="invest">
              <div><b>{rupees(cfg.rent)}</b><span>expected rent a month</span></div>
              <div><b>{grossYield(cfg.rent, cost.total).toFixed(1)}%</b><span>gross yield on all-in cost</span></div>
              <div><b>{rupees(upkeep)}</b><span>maintenance a month</span></div>
            </div>
            <p className="small muted" style={{ marginTop: "0.6rem" }}>Rent is an estimate for a flat of this size nearby. Yield ignores vacancy, tax and loan interest.</p>
          </div>
        )}
      </div>

      <div className="sheet">
        <table>
          <tbody>
            {cost.lines.map((l) => (
              <tr key={l.label}>
                <td>{l.label}<small>{l.note}</small></td>
                <td>{rupees(l.amount)}</td>
              </tr>
            ))}
            <tr className="total"><td>All-in cost</td><td>{rupees(cost.total)}</td></tr>
          </tbody>
        </table>
        <div className="sheet-foot">
          <p>{price(cost.extra)} on top of the base price. With a 20-year loan for 80% at 8.5%, the EMI is about <b>{rupees(monthly)}</b> a month.</p>
          {RATES_CONFIRMED_ON && <p className="small muted">Stamp duty, registration and GST rates confirmed by an accountant on {day(RATES_CONFIRMED_ON)}.</p>}
          {/* The sheet is a document served by the API, not an app page, so this is a full navigation. */}
          {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
          <button className="btn" onClick={() => requireLogin("The full cost sheet", () => window.location.assign(sheetUrl))}>
            Get this cost sheet
          </button>
          <p className="small muted">Opens a printable sheet for this flat{floor !== null && " and floor"}. Needs a verified mobile number.</p>
        </div>
      </div>
    </div>
  );
}
