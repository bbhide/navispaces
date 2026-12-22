import type { Metadata } from "next";
import Link from "next/link";
import { statusLabel } from "@/lib/format";
import { STATUSES } from "@/lib/admin/projects";
import { adminNodes } from "@/lib/nodes";
import { gate } from "../../_ui/gate";
import { SaveForm } from "../../_ui/SaveForm";

export const metadata: Metadata = { title: "Add a project" };

export default async function NewProjectPage() {
  const { refused } = await gate("data");
  if (refused) return refused;
  const nodes = await adminNodes();
  return (
    <>
      <h1>Add a project</h1>
      <p className="desk-foot">It starts held and out of public view. The next page takes the rest of its details.</p>
      <SaveForm url="/api/admin/projects" label="Add project" go="/admin/projects/">
        <div className="admin-grid">
          <label className="field">Name<input type="text" name="name" required maxLength={120} /></label>
          <label className="field">Developer, as buyers know it<input type="text" name="developer" required maxLength={120} /></label>
          <label className="field">Area
            <select name="node" defaultValue=""><option value="">Not known yet</option>{nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}</option>)}</select>
          </label>
          <label className="field">Status
            <select name="status" defaultValue=""><option value="">Not known yet</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
          </label>
          <label className="field">MahaRERA number<input type="text" name="rera_no" maxLength={40} /></label>
          <label className="field">Address the QR code opens<input type="url" name="qr_url" maxLength={500} placeholder="https://maharera.maharashtra.gov.in/…" /></label>
          <label className="field">Address on our site. Made from the name if empty.<input type="text" name="slug" maxLength={100} /></label>
        </div>
      </SaveForm>
      <p className="desk-foot"><Link href="/admin/projects">Back to projects</Link></p>
    </>
  );
}
