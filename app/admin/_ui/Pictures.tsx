import { mayShow } from "@/lib/publish";
import type { Media } from "@/lib/types";
import { SaveButton, SaveForm } from "./SaveForm";

const KIND = { photo: "Photo", render: "Artist's impression", plan: "Plan", brochure: "Brochure", video: "Video" };

function Permission() {
  return (
    <>
      <label className="field">Permission given by<input type="text" name="permission_who" maxLength={120} placeholder="Name and company" /></label>
      <label className="field">Date of the permission<input type="date" name="permission_date" /></label>
      <label className="field">Reference<input type="text" name="permission_ref" maxLength={200} placeholder="Email subject or agreement number" /></label>
    </>
  );
}

export function Pictures({ url, media }: { url: string; media: Media[] }) {
  return (
    <>
      {media.length > 0 && (
        <ul className="admin-media">
          {media.map((m) => (
            <li key={m.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a staff preview behind sign-in, which the image optimiser cannot fetch */}
              {(m.kind !== "video" && m.kind !== "brochure") && <img src={m.url.startsWith("/media/") ? `/api/admin/media/${m.id}/file` : m.url} alt={m.alt} loading="lazy" />}
              <p className="small">
                <span className={mayShow(m) ? "tag tag-ok" : "tag tag-stop"}>
                  {mayShow(m) ? "Can be shown" : m.withdrawn ? "Hidden: withdrawn" : "Hidden: no permission on file"}
                </span>{" "}
                {KIND[m.kind]}{m.width && m.height ? `, ${m.width} × ${m.height}` : ""}<br />{m.permission}
                {m.credit && <><br />Credit: {m.credit}</>}
                {m.source_url && <><br /><a href={m.source_url} rel="noopener noreferrer" target="_blank">Where it came from</a></>}
              </p>
              <details>
                <summary>Edit</summary>
                <SaveForm url={`/api/admin/media/${m.id}`} method="PATCH" label="Save picture" version={`${m.alt} ${m.permission} ${m.withdrawn}`}>
                  <div className="admin-grid">
                    <label className="field">What it shows<input type="text" name="alt" defaultValue={m.alt} required maxLength={200} /></label>
                    <Permission />
                  </div>
                  <p className="small muted">Leave the three permission boxes empty to keep what is on file.</p>
                  {mayShow(m) && <label className="admin-tick"><input type="checkbox" name="withdraw" /><span>Permission has been withdrawn. Hide this picture.</span></label>}
                </SaveForm>
                <div className="desk-foot"><SaveButton url={`/api/admin/media/${m.id}`} method="DELETE" label="Delete picture" quiet ask="Delete this picture? This cannot be undone." /></div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <h3 className="desk-h">Add a picture</h3>
      <p>JPEG, PNG or WebP, up to 8 MB. Without a permission it is stored but not shown to the public.</p>
      <SaveForm url={url} label="Upload" done="Uploaded." upload clear>
        <div className="admin-grid">
          <label className="field">File<input type="file" name="file" accept="image/jpeg,image/png,image/webp" required /></label>
          <label className="field">Kind<select name="kind"><option value="photo">Photo</option><option value="render">Artist&apos;s impression</option><option value="plan">Plan</option></select></label>
          <label className="field">What it shows<input type="text" name="alt" required maxLength={200} /></label>
          <Permission />
        </div>
      </SaveForm>
    </>
  );
}
