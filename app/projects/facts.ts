import type { nearby } from "@/lib/catalog";
import { listNames } from "@/lib/compare";
import { cardPrice } from "@/lib/filters";
import { day, distance, month, price } from "@/lib/format";
import { promotersOf } from "@/lib/publish";
import { flatsText } from "@/lib/seo";
import type { Card, Project } from "@/lib/types";

/*
 * The project's facts as sentences, for people who skim and for assistants that quote. Built from the catalogue
 * only: no adjectives, and nothing is said about a fact that is missing. A Register project never gets a price.
 */

const plural = (n: number, one: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : `${one}s`}`;
const numbersOf = (p: Project) => p.phases.flatMap((h) => (h.reraNo ? [h.reraNo] : []));
const KIND = { ready: "a ready to move project", "under-construction": "an under-construction project", "new-launch": "a new launch project" };

export function openingFacts(p: Project, c: Card): string {
  const range = cardPrice(c);
  const size = [p.towers > 0 && plural(p.towers, "tower"), p.units > 0 && plural(p.units, "home")].filter((x): x is string => Boolean(x));
  const numbers = numbersOf(p);
  const promoters = promotersOf(p.phases);
  return [
    `${p.name} is ${KIND[p.status]}${p.developer ? ` by ${p.developer}` : ""} in ${p.nodeName}, Navi Mumbai${size.length ? `, with ${listNames(size)}` : ""}.`,
    !p.developer && promoters.length > 0 && `Its promoter, as registered with MahaRERA, is ${listNames(promoters)}.`,
    c.bhks.length > 0 && `The flats are ${flatsText(c.bhks)}${range ? `, at base prices from ${range}` : ""}.`,
    p.status !== "ready" && p.possession && `The possession date given is ${month(p.possession)}.`,
    numbers.length === 1 && `Its MahaRERA registration number is ${numbers[0]}.`,
    numbers.length > 1 && `It has ${numbers.length} MahaRERA registrations: ${listNames(numbers)}.`,
    p.lastChecked && (range ? `We last checked the prices on ${day(p.lastChecked)}.` : p.tier === "register" && `We last read its MahaRERA record on ${day(p.lastChecked)}.`),
  ].filter(Boolean).join(" ");
}

const kinds = (flats: { bhk: number }[]) => [...new Set(flats.map((f) => f.bhk))].sort((a, b) => a - b);

/** "2 BHK: 628 to 702 sq ft", one for each kind of flat. */
function sizes(p: Project): string[] {
  const flats = p.configs.length ? p.configs : p.phases.flatMap((h) => h.unitMix);
  return kinds(flats).map((bhk) => {
    const areas = flats.filter((f) => f.bhk === bhk).map((f) => Math.round(f.carpet));
    const low = Math.min(...areas), high = Math.max(...areas);
    return `${bhk ? `${bhk} BHK` : "Studio"}: ${low === high ? low : `${low} to ${high}`} sq ft`;
  });
}

const cheapest = (p: Project) =>
  kinds(p.configs).map((bhk) => `${bhk ? `${bhk} BHK` : "studio"} from ${price(Math.min(...p.configs.filter((x) => x.bhk === bhk).map((x) => x.price)))}`);

/** What buyers ask, answered. A question the catalogue cannot answer is left out. */
export function buyerQuestions(p: Project, near: Awaited<ReturnType<typeof nearby>>): { question: string; answer: string }[] {
  const numbers = numbersOf(p);
  const station = near.stations.at(0);
  // Dates filed for different phases are not one history, so only a single registration has one to tell.
  const filed = p.phases.length === 1 ? p.phases[0].possessionHistory : [];
  const sold = p.phases.length > 0 && p.phases.every((h) => h.sold !== null && h.units !== null)
    ? { n: p.phases.reduce((n, h) => n + h.sold!, 0), of: p.phases.reduce((n, h) => n + h.units!, 0) } : null;
  const promoters = promotersOf(p.phases);
  const area = sizes(p);
  const list: [question: string, answer: string | false | undefined][] = [
    [`What does a flat in ${p.name} cost?`, p.tier === "full" && p.configs.length > 0 &&
      `Base prices: ${listNames(cheapest(p))}, checked ${day(p.lastChecked)}. Stamp duty, registration and any GST are extra.`],
    [`When is possession at ${p.name}?`, p.status === "ready" ? "It is ready to move into."
      : p.possession !== "" && `The date given is ${month(p.possession)}.${filed.length > 1 ? ` The builder has filed ${filed.length} dates with MahaRERA, the first being ${month(filed[0].date)}.` : ""}`],
    ["What sizes are the flats?", area.length > 0 && `${area.join(". ")}. These are carpet areas.`],
    [`How many homes does ${p.name} have?`, p.units > 0 &&
      `${plural(p.units, "home")}${p.towers > 0 ? ` in ${plural(p.towers, "tower")}` : ""}.${sold ? ` The builder's MahaRERA returns show ${sold.n.toLocaleString("en-IN")} of ${sold.of.toLocaleString("en-IN")} sold.` : ""}`],
    [`Is ${p.name} registered with MahaRERA?`, numbers.length > 0 &&
      (p.sample ? `This is a sample project. ${listNames(numbers)} is a placeholder, not a real registration.`
        : `Yes, under ${numbers.length === 1 ? "number" : "numbers"} ${listNames(numbers)}.${promoters.length ? ` Filed by ${listNames(promoters)}.` : ""}`)],
    [`Which station is nearest to ${p.name}?`, station &&
      `${station.name}${station.mode === "metro" ? " metro" : ""} station, ${distance(station.km)} away in a straight line.`],
    [`How far is ${p.name} from Navi Mumbai airport?`, `${distance(near.airportKm)} in a straight line. The road is longer.`],
  ];
  return list.flatMap(([question, answer]) => (answer ? [{ question, answer }] : []));
}
