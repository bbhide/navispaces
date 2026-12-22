"use client";

import { useState } from "react";
import { rupees } from "@/lib/format";
import { dutyWorking } from "./working";

export function Calculator({ value: startValue, carpet: startCarpet }: { value: number; carpet: number }) {
  const [value, setValue] = useState(String(startValue));
  const [carpet, setCarpet] = useState(String(startCarpet));
  const [woman, setWoman] = useState(false);
  const [ready, setReady] = useState(false);
  const amount = Number(value);
  const result = amount > 0 && Number.isFinite(amount) ? dutyWorking({ value: amount, carpet: Number(carpet), woman, ready }) : null;

  return (
    <div className="duty">
      <div className="duty-controls">
        <label className="field">
          Agreement value (₹)
          <input type="number" inputMode="numeric" min={1} step={10000} value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <label className="field">
          Carpet area (sq ft)
          <input type="number" inputMode="numeric" min={0} value={carpet} onChange={(e) => setCarpet(e.target.value)} />
        </label>
        <label className="field">
          Stage
          <select value={ready ? "ready" : "building"} onChange={(e) => setReady(e.target.value === "ready")}>
            <option value="building">Under construction</option>
            <option value="ready">Ready to move</option>
          </select>
        </label>
        <label className="duty-check">
          <input type="checkbox" checked={woman} onChange={(e) => setWoman(e.target.checked)} />
          Registered in a woman&rsquo;s name
        </label>
      </div>
      <div aria-live="polite">
        {result ? (
          <table>
            <caption>Working for {rupees(amount)}</caption>
            <thead><tr><th scope="col">Charge</th><th scope="col">Working</th><th scope="col">Amount</th></tr></thead>
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.label}><th scope="row">{l.label}</th><td>{l.working}</td><td>{rupees(l.amount)}</td></tr>
              ))}
              <tr className="total"><th scope="row">Total</th><td>The three charges above</td><td>{rupees(result.total)}</td></tr>
            </tbody>
          </table>
        ) : (
          <p>Type the agreement value to see the working.</p>
        )}
      </div>
    </div>
  );
}
