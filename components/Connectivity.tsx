import { connectivity, UPCOMING_AS_OF } from "@/lib/connectivity";
import { distance } from "@/lib/format";
import type { Project } from "@/lib/types";

/** Roads, rail, metro and air links near a project, and how to get from it into Mumbai. */
export async function Connectivity({ project: p, nodeName }: { project: Project; nodeName: string }) {
  const c = await connectivity(p);
  if (!c) return <p className="muted">The links around this project have not been worked out yet.</p>;
  const quickest = c.drives.length ? c.drives.reduce((m, d) => (d.min < m.min ? d : m)) : null;
  return (
    <div className="conn">
      <div>
        <h3>Links near {p.name}</h3>
        <ul className="conn-links">
          {c.links.map((l) => (
            <li key={l.name}>
              <span className={`mode mode-${l.mode.toLowerCase()}`}>{l.mode}</span>
              <span className="conn-name">
                {l.name}
                <small>{l.detail}</small>
              </span>
              <span className="conn-km">{distance(l.km)}</span>
            </li>
          ))}
        </ul>
        <p className="small muted" style={{ marginTop: "0.6rem" }}>
          Straight-line distances from OpenStreetMap. For roads, to the nearest point on the road.
        </p>

        <h3 style={{ marginTop: "1.5rem" }}>Planned and under construction</h3>
        <ul className="conn-links">
          {c.upcoming.map((u) => (
            <li key={u.name}>
              <span className="mode mode-soon">Soon</span>
              <span className="conn-name">
                {u.name}
                <small>{u.status}</small>
              </span>
            </li>
          ))}
        </ul>
        <p className="small muted" style={{ marginTop: "0.6rem" }}>Status as of {UPCOMING_AS_OF}. Dates for public works slip often.</p>
      </div>

      <div>
        <h3>{nodeName} to Mumbai by road</h3>
        {c.drives.length > 0 ? (
          <>
            <table className="conn-table">
              <thead>
                <tr><th scope="col">To</th><th scope="col">Distance</th><th scope="col">Off-peak</th><th scope="col">Crossing</th></tr>
              </thead>
              <tbody>
                {c.drives.map((d) => (
                  <tr key={d.to}>
                    <th scope="row">{d.name}</th>
                    <td>{d.km.toFixed(0)} km</td>
                    <td><b>{d.min} min</b></td>
                    <td>{d.via}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small muted" style={{ marginTop: "0.6rem" }}>
              {quickest && `Quickest is ${quickest.name}, about ${quickest.min} minutes when roads are clear. `}
              Times come from OpenStreetMap routing with no traffic. Peak hours take longer, and Atal Setu is tolled.
            </p>
          </>
        ) : (
          <p className="muted">Drive times have not been worked out for this project yet.</p>
        )}

        <h3 style={{ marginTop: "1.5rem" }}>By train from {c.rail.station}</h3>
        <p className="small muted" style={{ margin: "0.2rem 0 0.8rem" }}>
          The station is {distance(c.rail.km)} away.
          {c.rail.minutes ? ` A slow local reaches CSMT in about ${c.rail.minutes} minutes.` : " There is no direct train to CSMT yet."}
        </p>
        <ol className="timeline conn-rail">
          {c.rail.steps.map((s) => (
            <li key={s.name} className={s.change ? "is-key" : undefined}>
              <b>{s.name}</b>
              {s.note && <small>{s.note}</small>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
