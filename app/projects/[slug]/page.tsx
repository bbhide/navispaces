import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import QRCode from "qrcode";
import { AreaLinks } from "@/app/projects/AreaLinks";
import { Pictures } from "@/app/projects/Pictures";
import { buyerQuestions, openingFacts } from "@/app/projects/facts";
import { Breadcrumbs, hubTrail } from "@/components/Breadcrumbs";
import { BuildingTour } from "@/components/BuildingTour";
import { CompareToggle } from "@/components/Compare";
import { Connectivity } from "@/components/Connectivity";
import { Contact } from "@/components/Contact";
import { CostCalculator } from "@/components/CostCalculator";
import { Elevation } from "@/components/Elevation";
import { Footer } from "@/components/Footer";
import { PriceChart } from "@/components/PriceChart";
import { ProjectMap } from "@/components/ProjectMap";
import { SaveButton } from "@/components/SaveButton";
import { Tracker } from "@/components/Tracker";
import { allCards, getProject, localityTrend, movedTo, nearby, toCard } from "@/lib/catalog";
import { listNames } from "@/lib/compare";
import { hasCosts } from "@/lib/cost";
import { developerPage, slugify } from "@/lib/developers";
import { cardPrice } from "@/lib/filters";
import { bhkList, day, distance, month, price, statusLabel } from "@/lib/format";
import { km } from "@/lib/geo";
import { promotersOf } from "@/lib/publish";
import { jsonLd, projectData, projectMeta } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { stationPages } from "@/lib/stations";
import type { Phase } from "@/lib/types";
import "../project.css";

type Params = { params: Promise<{ slug: string }> };

// Built on the first visit and kept; rebuilt at most once a minute, or at once after an admin save.
// An unknown slug is a real 404: nothing is sent before the check, and there is no loading.tsx to start a stream.
export const revalidate = 60;
export function generateStaticParams() {
  return [];
}

const qrCode = (url: string) => QRCode.toString(url, { type: "svg", margin: 0, color: { dark: "#10261f", light: "#ffffff" } });

/** What MahaRERA holds on one registration, in a line. */
function phaseFacts(h: Phase): string {
  const moved = h.possessionHistory.length - 1;
  return [
    h.promoter && `Filed by ${h.promoter}`,
    h.possession && `possession ${month(h.possession)}${moved > 0 ? `, first given as ${month(h.possessionHistory[0].date)}` : ""}`,
    h.progressPct !== null && `${Math.round(h.progressPct)}% built`,
    h.sold !== null && h.units !== null && `${h.sold} of ${h.units} homes sold`,
  ].filter(Boolean).join(", ");
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = await getProject((await params).slug);
  if (!p) return {};
  return projectMeta(p, await toCard(p));
}

export default async function ProjectPage({ params }: Params) {
  const { slug } = await params;
  const p = await getProject(slug);
  if (!p) {
    const now = await movedTo(slug);
    if (now) permanentRedirect(`/projects/${now}`);
    notFound();
  }
  const [c, near, trend, cards, home, developer, stations] = await Promise.all([
    toCard(p), nearby(p), localityTrend(p.node), allCards(), hubTrail(), developerPage(slugify(p.developer)), stationPages(),
  ]);
  const range = cardPrice(c);
  const costs = hasCosts(p);
  const promoters = promotersOf(p.phases);
  // Never a price without its source. On a Register page the source is the registered sales record.
  const paid = (p.tier === "register" && !p.priceSource ? [] : p.registeredPrices).map((r) => ({ date: r.quarter.slice(0, 7), rate: r.rate }));
  const history = p.priceHistory.length ? p.priceHistory : paid;
  const sales = p.registeredPrices.reduce((n, r) => n + r.sales, 0);
  const registrations = await Promise.all(p.phases.map(async (h) => ({ ...h, qr: h.qrUrl && (await qrCode(h.qrUrl)), facts: phaseFacts(h) })));
  const mix = p.configs.length ? [] : p.phases.flatMap((h) => h.unitMix.map((m) => ({ ...m, key: `${h.id} ${m.bhk} ${m.carpet}` })));
  const mapPlaces = [...near.stations.slice(0, 2), ...near.schools.slice(0, 2), ...near.hospitals.slice(0, 1)];
  const others = cards.filter((x) => x.node === p.node && x.slug !== p.slug).sort((a, b) => km(p, a) - km(p, b)).slice(0, 12);
  const trail = [
    ...home,
    { name: c.nodeName, path: `/navi-mumbai/${p.node}` },
    { name: p.name, path: `/projects/${p.slug}` },
  ];
  const questions = buyerQuestions(p, near);
  const [filed] = registrations;
  // Few stations and developers have a page of their own. The rest stay plain text.
  const stationName = (name: string) => {
    const page = stations.find((x) => x.slug === `${slugify(name)}-station`);
    return page ? <Link href={`/navi-mumbai/near/${page.slug}`}>{name}</Link> : name;
  };

  return (
    <>
      <main className="page">
        <Tracker slug={p.slug} />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(projectData(p, c))} />
        <Breadcrumbs trail={trail} />

        <div className="hero">
          <div>
            {p.sample && <span className="tag">Sample project</span>}{p.tour3d && <> <span className="tag tag-ok">3D tour</span></>}
            <h1>{p.name}</h1>
            <p className="muted" style={{ margin: 0 }}>
              {p.developer && <>By {developer ? <Link href={`/developers/${developer.slug}`}>{p.developer}</Link> : p.developer}, </>}{c.nodeName}, Navi Mumbai
            </p>
            {/* The company that filed is not the brand buyers know, so it is never called the developer. */}
            {!p.developer && promoters.length > 0 && <p className="muted" style={{ margin: 0 }}>Promoter (as registered with MahaRERA): {listNames(promoters)}</p>}
            {range && <div className="board">{range}</div>}
            <p className="small muted" style={{ margin: 0 }}>
              {range
                ? `Base prices, checked ${day(p.lastChecked)}. Source: ${p.priceSource}.`
                : `We hold no asking price for this project. The facts here are from its MahaRERA record, read ${day(p.lastChecked)}.`}
            </p>
            <p className="hero-rera">
              MahaRERA {registrations.length > 1 ? "registrations" : "registration"}{" "}
              <a href="#rera">{filed?.reraNo}{registrations.length > 1 && ` and ${registrations.length - 1} more`}</a>
            </p>
            {p.website?.startsWith("https://") && (
              <p className="small" style={{ margin: "0.3rem 0 0" }}><a href={p.website} rel="nofollow noopener">Developer&rsquo;s website</a></p>
            )}
            {p.tier === "register" && !p.sample && (
              <p className="small" style={{ margin: "0.3rem 0 0" }}>
                {filed?.qrUrl?.startsWith("https://") && <><a href={filed.qrUrl} rel="noopener">MahaRERA record</a>{" "}</>}
                {p.recordUrl?.startsWith("https://") && <a href={p.recordUrl} rel="noopener">Record and risks on RERA Inspector</a>}
              </p>
            )}
            <div className="hero-actions">
              {costs && <a className="btn" href="#cost">Work out the all-in cost</a>}
              {costs && <CompareToggle slug={p.slug} name={p.name} as="button" />}
              <SaveButton slug={p.slug} name={p.name} as="button" />
            </div>
          </div>
          {p.towers > 0 && p.floors > 0 && (
            <div className="hero-art">
              <span className="hero-art-note">{p.towers} {p.towers === 1 ? "tower" : "towers"}, {p.floors} floors. Drawn to scale by floor count.</span>
              <Elevation towers={p.towers} floors={p.floors} size="lg" />
            </div>
          )}
        </div>

        <p>{openingFacts(p, c)}</p>

        <dl className="facts">
          <div><dt>Status</dt><dd>{statusLabel(p.status)}</dd></div>
          <div><dt>Possession</dt><dd>{p.status === "ready" ? "Now" : p.possession ? month(p.possession) : "Not known"}</dd></div>
          {c.bhks.length > 0 && <div><dt>Flats</dt><dd>{bhkList(c.bhks)}</dd></div>}
          {p.ratePerSqft !== null && <div><dt>Rate</dt><dd>₹{p.ratePerSqft.toLocaleString("en-IN")} per sq ft</dd></div>}
          {p.towers > 0 && <div><dt>Towers</dt><dd>{p.towers}{p.floors > 0 && ` of ${p.floors} floors`}</dd></div>}
          {p.units > 0 && <div><dt>Homes</dt><dd>{p.units}</dd></div>}
          {c.station && <div><dt>Nearest station</dt><dd>{stationName(c.station.name)}, {distance(c.station.km)}</dd></div>}
        </dl>

        {p.description && <section className="section"><p>{p.description}</p></section>}
        <Pictures media={p.media} />

        {costs && (
          <section className="section" id="cost">
            <h2>What you will actually pay</h2>
            <p className="muted">Pick a flat and a floor. Stamp duty, registration, GST and the charges that usually appear late are all in the total.</p>
            <CostCalculator project={p} />
          </section>
        )}

        {mix.length > 0 && (
          <section className="section">
            <h2>Flats in the project</h2>
            <table className="conn-table">
              <thead><tr><th scope="col">Flat</th><th scope="col">Carpet area</th><th scope="col">Homes</th><th scope="col">Sold</th></tr></thead>
              <tbody>
                {mix.map((m) => (
                  <tr key={m.key}><th scope="row">{m.bhk ? `${m.bhk} BHK` : "Studio"}</th><td>{Math.round(m.carpet)} sq ft</td><td>{m.units ?? "Not given"}</td><td>{m.sold ?? "Not given"}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="small muted" style={{ marginTop: "0.6rem" }}>As the builder filed it with MahaRERA.</p>
          </section>
        )}

        {p.tour3d && costs && (
          <section className="section" id="building">
            <h2>Explore the building</h2>
            <p className="muted">
              This layout is indicative. It is generated from the project&rsquo;s tower, floor and flat counts, not the developer&rsquo;s drawings.
            </p>
            <BuildingTour project={p} />
          </section>
        )}

        {history.length > 0 && (
          <section className="section">
            <h2>Price per sq ft over time</h2>
            <PriceChart project={history} locality={trend.points} localityName={c.nodeName} label={p.priceHistory.length ? undefined : "What buyers paid"} />
            <p className="small muted" style={{ marginTop: "0.6rem" }}>
              {p.sample
                ? "Sample figures, not real prices."
                : `${p.priceHistory.length ? "The project line is asking prices on the dates we checked them." : `The project line is the middle rate in ${sales} registered agreements.${p.tier === "register" ? ` Source: ${p.priceSource.replace(/\.$/, "")}, read ${day(p.lastChecked)}.` : ""}`}${trend.label && ` Locality line: ${trend.label.replace(/\.$/, "")}.`}`}
            </p>
          </section>
        )}

        <section className="section">
          <h2>What is nearby</h2>
          <div className="where">
            <ProjectMap project={{ slug: p.slug, name: p.name, lat: p.lat, lon: p.lon, towers: p.towers, floors: p.floors }} places={mapPlaces} />
            <div className="near" data-tool="nearby">
              <h3>Stations</h3>
              {near.stations.length === 0 && <p className="small muted">No station within range.</p>}
              <ul>{near.stations.map((s) => <li key={s.name + s.km}><span>{stationName(s.name)}{s.mode === "metro" ? " (metro)" : ""}</span><span>{distance(s.km)}</span></li>)}</ul>
              <h3>Schools</h3>
              <ul>{near.schools.map((s) => <li key={s.name + s.km}><span>{s.name}</span><span>{distance(s.km)}</span></li>)}</ul>
              <h3>Hospitals</h3>
              <ul>{near.hospitals.map((s) => <li key={s.name + s.km}><span>{s.name}</span><span>{distance(s.km)}</span></li>)}</ul>
              <p className="small muted" style={{ marginTop: "0.6rem" }}>Straight-line distances. Places from OpenStreetMap.</p>
            </div>
          </div>
        </section>

        <section className="section" id="connectivity">
          <h2>Major connectivity</h2>
          <p className="muted">The roads, rail and air links around {p.name}, and what the trip into Mumbai looks like.</p>
          <Connectivity project={p} nodeName={c.nodeName} />
        </section>

        {p.amenities.length > 0 && (
          <section className="section">
            <h2>Amenities</h2>
            <ul className="pills">{p.amenities.map((a) => <li key={a}>{a}</li>)}</ul>
          </section>
        )}

        <section className="section" id="rera">
          <h2>MahaRERA registration</h2>
          <div className="rera-list" data-tool="rera">
            {registrations.map((h) => (
              <div className="rera" key={h.id}>
                {h.qr && <div dangerouslySetInnerHTML={{ __html: h.qr }} />}
                <div>
                  {h.name && registrations.length > 1 && <b>{h.name}</b>}
                  <div className="rera-no">{h.reraNo}</div>
                  {/* The register's web address, in the number's own size: neither may be smaller than the contact details. */}
                  {!p.sample && h.qrUrl?.startsWith("https://") && <div className="rera-no"><a href={h.qrUrl} rel="noopener">{new URL(h.qrUrl).hostname}</a></div>}
                  {p.sample ? (
                    <p className="small muted" style={{ margin: "0.3rem 0 0" }}>Placeholder number for a sample project. The code opens MahaRERA&rsquo;s home page.</p>
                  ) : (
                    <>
                      {h.facts && <p className="small" style={{ margin: "0.3rem 0 0" }}>{h.facts}.</p>}
                      <p className="small muted" style={{ margin: "0.3rem 0 0" }}>
                        {h.qrUrl?.startsWith("https://") && <a href={h.qrUrl} rel="noopener">See this registration on MahaRERA</a>}
                        {h.readOn && ` Read ${day(h.readOn)}. Progress and sales are the builder's own returns.`}
                      </p>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          {p.recordUrl?.startsWith("https://") && <p className="small"><a href={p.recordUrl} rel="noopener">Full record on RERA Inspector</a></p>}
        </section>

        <section className="section questions">
          <h2>Questions buyers ask</h2>
          {questions.map((x) => <div key={x.question}><h3>{x.question}</h3><p>{x.answer}</p></div>)}
        </section>

        {/* No contact button on a project the sales team holds no mandate for, until the lawyer has answered whether one may be shown. */}
        {p.tier === "full" && (
          <section className="section">
            <Contact slug={p.slug} name={p.name} whatsapp={SITE.whatsapp} />
          </section>
        )}

        {others.length > 0 && (
          <section className="section">
            <h2>Other projects in {c.nodeName}</h2>
            <ul className="links">
              {others.map((o) => <li key={o.slug}><Link href={`/projects/${o.slug}`}>{o.name}{o.priceMin !== null && `, from ${price(o.priceMin)}`}</Link></li>)}
            </ul>
          </section>
        )}
        <AreaLinks node={{ slug: p.node, name: p.nodeName }} />
      </main>
      <Footer />
    </>
  );
}
