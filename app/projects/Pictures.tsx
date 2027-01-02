import type { Media } from "@/lib/types";

/** The words a buyer needs beside a picture that is not a photograph of the real thing. */
const PREFIX: Partial<Record<Media["kind"], string>> = { render: "Artist's impression. ", plan: "Plan. " };

/** The project's pictures. The catalogue leaves out any that may not be shown, so none of those reach here. */
export function Pictures({ media }: { media: Media[] }) {
  const pictures = media.filter((m) => m.kind === "photo" || m.kind === "render" || m.kind === "plan");
  if (!pictures.length) return null;
  return (
    <section className="section" id="pictures">
      <h2>Pictures</h2>
      <ul className="pictures" data-tool="pictures">
        {pictures.map((m) => (
          <li key={m.id}>
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- a resized copy would be kept after a permission is withdrawn */}
              <img src={m.url} alt={m.alt} width={m.width ?? undefined} height={m.height ?? undefined} loading="lazy" />
              <figcaption className="small muted">{PREFIX[m.kind]}{m.alt}{m.credit && <><br />Image: {m.credit}</>}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
