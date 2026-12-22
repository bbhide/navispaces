import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { BuildingTour } from "@/components/BuildingTour";
import { CompareToggle } from "@/components/Compare";
import { Connectivity } from "@/components/Connectivity";
import { Contact } from "@/components/Contact";
import { CostCalculator } from "@/components/CostCalculator";
import { Elevation } from "@/components/Elevation";
import { Footer } from "@/components/Footer";
import { PriceChart } from "@/components/PriceChart";
import { ProjectMap } from "@/components/ProjectMap";
import { Tracker } from "@/components/Tracker";
import { allProjects, getProject, localityTrend, nearby, toCard } from "@/lib/catalog";
import { bhkList, day, distance, month, price, statusLabel } from "@/lib/format";
import { breadcrumbs, jsonLd } from "@/lib/seo";
import { SITE } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

// Only addresses returned by generateStaticParams exist. Anything else is a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return allProjects().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = getProject((await params).slug);
  if (!p) return {};
  const c = toCard(p);
  return {
    title: `${p.name}, ${c.nodeName}: price, all-in cost and possession`,
    description: `${p.name} by ${p.developer} in ${c.nodeName}: ${bhkList(c.bhks)} from ${price(c.priceMin)} to ${price(c.priceMax)}, ${
      p.status === "ready" ? "ready to move" : `possession ${month(p.possession)}`
    }. All-in cost with stamp duty and GST, nearby stations and price history.`,
    alternates: { canonical: `/projects/${p.slug}` },
  };
}

export default async function ProjectPage({ params }: Params) {
  const p = getProject((await params).slug);
  if (!p) notFound();
  const c = toCard(p);
  const near = nearby(p);
  const trend = localityTrend(p.node);
  const qr = await QRCode.toString("https://maharera.maharashtra.gov.in/", { type: "svg", margin: 0, color: { dark: "#10261f", light: "#ffffff" } });
  const mapPlaces = [...near.stations.slice(0, 2), ...near.schools.slice(0, 2), ...near.hospitals.slice(0, 1)];
  const others = allProjects().filter((x) => x.node === p.node && x.slug !== p.slug).map(toCard);
  const trail = [
    { name: "Navi Mumbai", path: "/" },
    { name: c.nodeName, path: `/navi-mumbai/${p.node}` },
    { name: p.name, path: `/projects/${p.slug}` },
  ];
  const listing = {
    "@context": "https://schema.org",
    "@type": "ApartmentComplex",
    name: p.name,
    url: `${SITE.url}/projects/${p.slug}`,
    address: { "@type": "PostalAddress", addressLocality: c.nodeName, addressRegion: "Maharashtra", addressCountry: "IN" },
    geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lon },
    numberOfAccommodationUnits: p.units,
    makesOffer: { "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: c.priceMin, highPrice: c.priceMax, offerCount: p.configs.length },
  };

  return (
    <>
      <main className="page">
        <Tracker slug={p.slug} />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(breadcrumbs(trail))} />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(listing)} />
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Navi Mumbai</Link> / <Link href={`/navi-mumbai/${p.node}`}>{c.nodeName}</Link> / {p.name}
        </nav>

        <div className="hero">
          <div>
            {p.sample && <span className="tag">Sample project</span>}{p.tour3d && <> <span className="tag tag-ok">3D tour</span></>}
            <h1>{p.name}</h1>
            <p className="muted" style={{ margin: 0 }}>By {p.developer}, {c.nodeName}, Navi Mumbai</p>
            <div className="board">{price(c.priceMin)} to {price(c.priceMax)}</div>
            <p className="small muted" style={{ margin: 0 }}>
              Base prices, checked {day(p.lastChecked)}. Source: {p.priceSource.toLowerCase()}.
            </p>
            <div className="hero-actions">
              <a className="btn" href="#cost">Work out the all-in cost</a>
              <CompareToggle slug={p.slug} name={p.name} as="button" />
            </div>
          </div>
          <div className="hero-art">
            <span className="hero-art-note">{p.towers} towers, {p.floors} floors. Drawn to scale by floor count.</span>
            <Elevation towers={p.towers} floors={p.floors} size="lg" />
          </div>
        </div>

        <dl className="facts">
          <div><dt>Status</dt><dd>{statusLabel(p.status)}</dd></div>
          <div><dt>Possession</dt><dd>{p.status === "ready" ? "Now" : month(p.possession)}</dd></div>
          <div><dt>Flats</dt><dd>{bhkList(c.bhks)}</dd></div>
          <div><dt>Rate</dt><dd>₹{p.ratePerSqft.toLocaleString("en-IN")} per sq ft</dd></div>
          <div><dt>Towers</dt><dd>{p.towers} of {p.floors} floors</dd></div>
          <div><dt>Homes</dt><dd>{p.units}</dd></div>
          {c.station && <div><dt>Nearest station</dt><dd>{c.station.name}, {distance(c.station.km)}</dd></div>}
        </dl>

        <section className="section" id="cost">
          <h2>What you will actually pay</h2>
          <p className="muted">Pick a flat and a floor. Stamp duty, registration, GST and the charges that usually appear late are all in the total.</p>
          <CostCalculator project={p} />
        </section>

        {p.tour3d && (
          <section className="section" id="building">
            <h2>Explore the building</h2>
            <p className="muted">
              This layout is indicative. It is generated from the project&rsquo;s tower, floor and flat counts, not the developer&rsquo;s drawings.
            </p>
            <BuildingTour project={p} />
          </section>
        )}

        <section className="section">
          <h2>Price per sq ft over time</h2>
          <PriceChart project={p.priceHistory} locality={trend.points} localityName={c.nodeName} />
          <p className="small muted" style={{ marginTop: "0.6rem" }}>
            Sample figures. In the build, the project line comes from dated price checks and the locality line from government ready-reckoner rates.
          </p>
        </section>

        <section className="section">
          <h2>What is nearby</h2>
          <div className="where">
            <ProjectMap project={{ slug: p.slug, name: p.name, lat: p.lat, lon: p.lon, towers: p.towers, floors: p.floors }} places={mapPlaces} />
            <div className="near">
              <h3>Stations</h3>
              <ul>{near.stations.map((s) => <li key={s.name + s.km}><span>{s.name}{s.mode === "metro" ? " (metro)" : ""}</span><span>{distance(s.km)}</span></li>)}</ul>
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

        <section className="section">
          <h2>Amenities</h2>
          <ul className="pills">{p.amenities.map((a) => <li key={a}>{a}</li>)}</ul>
        </section>

        <section className="section">
          <h2>MahaRERA registration</h2>
          <div className="rera">
            <div dangerouslySetInnerHTML={{ __html: qr }} />
            <div>
              <div className="rera-no">{p.reraNo}</div>
              <p className="small muted" style={{ margin: "0.3rem 0 0" }}>
                Placeholder number for a sample project. In the build this is the project&rsquo;s registration number and the QR code MahaRERA
                issues for it, linking to the project&rsquo;s page on maharera.maharashtra.gov.in.
              </p>
            </div>
          </div>
        </section>

        <section className="section">
          <Contact slug={p.slug} name={p.name} whatsapp={SITE.whatsapp} />
        </section>

        {others.length > 0 && (
          <section className="section">
            <h2>Other projects in {c.nodeName}</h2>
            <ul className="links">
              {others.map((o) => <li key={o.slug}><Link href={`/projects/${o.slug}`}>{o.name}, from {price(o.priceMin)}</Link></li>)}
            </ul>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
