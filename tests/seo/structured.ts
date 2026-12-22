/** A small check of the structured data in a page: enough to catch a broken block, with no network. */

type Node = Record<string, unknown>;

// What each type needs here to be of use: schema.org's own rules are looser, Google's are where it has any.
const REQUIRED: Record<string, string[]> = {
  AggregateOffer: ["priceCurrency", "lowPrice", "highPrice", "offerCount"],
  ApartmentComplex: ["name", "url", "address", "geo", "identifier"],
  Article: ["headline", "datePublished", "dateModified", "author", "publisher"],
  BreadcrumbList: ["itemListElement"],
  DataDownload: ["contentUrl", "encodingFormat"],
  Dataset: ["name", "description", "license"],
  GeoCoordinates: ["latitude", "longitude"],
  ItemList: ["name", "itemListElement"],
  ListItem: ["position", "name"],
  Organization: ["name", "url"],
  Person: ["name"],
  PostalAddress: ["addressLocality", "addressCountry"],
  PropertyValue: ["value"],
  RealEstateListing: ["name", "url", "dateModified", "offers", "mainEntity"],
  WebPage: ["name", "url", "dateModified"],
  WebSite: ["name", "url", "publisher"],
};
const DATES = ["dateModified", "datePublished"];

export function blocks(html: string): string[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

/** Every problem found, as "path: what is wrong". Types not in the list above are only checked for empty values. */
export function problems(json: string): string[] {
  let data: Node;
  try {
    data = JSON.parse(json);
  } catch {
    return ["does not parse"];
  }
  const out: string[] = [];
  if (data["@context"] !== "https://schema.org") out.push("no @context");
  if (!data["@type"]) out.push("no @type");
  walk(data, String(data["@type"]), out);
  return out;
}

function walk(value: unknown, path: string, out: string[]): void {
  if (value === null || value === "") out.push(`${path}: empty`);
  if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${i}]`, out));
  if (typeof value !== "object" || value === null) return;
  const node = value as Node;
  const type = node["@type"];
  // A node with only an @id points at one described elsewhere.
  if (!type && !(Object.keys(node).length === 1 && node["@id"])) out.push(`${path}: no @type`);
  for (const key of REQUIRED[String(type)] ?? []) if (node[key] === undefined) out.push(`${path}: no ${key}`);
  for (const key of DATES) if (node[key] !== undefined && Number.isNaN(Date.parse(String(node[key])))) out.push(`${path}: ${key} is not a date`);
  for (const key of ["url", "item"]) if (typeof node[key] === "string" && !URL.canParse(node[key])) out.push(`${path}: ${key} is not a full address`);
  if (type === "BreadcrumbList" || type === "ItemList") {
    const items = node.itemListElement as Node[];
    items?.forEach((it, i) => { if (i && it.position !== (items[i - 1].position as number) + 1) out.push(`${path}: positions do not run on`); });
  }
  for (const [key, v] of Object.entries(node)) walk(v, `${path}.${key}`, out);
}
