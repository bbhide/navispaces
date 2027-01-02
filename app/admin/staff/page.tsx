import type { Metadata } from "next";
import { listStaff } from "@/lib/admin/staff";
import { gate } from "../_ui/gate";
import { usesAccess } from "@/lib/staff";
import { PasswordLink } from "../_ui/PasswordLink";
import { SaveButton, SaveForm } from "../_ui/SaveForm";

export const metadata: Metadata = { title: "Staff" };

const ROLES = [["data", "Data: the catalogue"], ["sales", "Sales: the desk"], ["admin", "Admin: everything"]];

export default async function StaffPage() {
  const { staff, refused } = await gate("admin");
  if (refused) return refused;
  const people = await listStaff();
  const access = usesAccess();
  return (
    <>
      <h1>Staff</h1>
      <p className="desk-foot">{access
        ? "A person also needs to be allowed in by Cloudflare Access. This list decides what they can do once in."
        : "After adding someone, make a password link and send it to them. They choose their own password with it."}</p>
      <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
        <table className="admin-table">
          <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Access</th>{!access && <th scope="col">Password</th>}</tr></thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b>{p.id === staff.id && " (you)"}<div className="small muted">{p.email}</div></td>
                <td>
                  {p.id === staff.id ? ROLES.find(([r]) => r === p.role)?.[1] : (
                    <SaveForm url={`/api/admin/staff/${p.id}`} method="PATCH" label="Change" version={p.role}>
                      <select name="role" defaultValue={p.role} aria-label={`Role of ${p.name}`}>{ROLES.map(([r, name]) => <option key={r} value={r}>{name}</option>)}</select>
                    </SaveForm>
                  )}
                </td>
                <td>
                  <span className={p.active ? "tag tag-ok" : "tag"}>{p.active ? "On" : "Off"}</span>
                  {p.id !== staff.id && (
                    <SaveButton url={`/api/admin/staff/${p.id}`} method="PATCH" body={{ active: !p.active }} quiet
                      label={p.active ? "Switch off" : "Switch on"} ask={p.active ? `Switch off ${p.name}? They can no longer open the desk or admin.` : undefined} />
                  )}
                </td>
                {!access && (
                  <td>
                    <span className={p.has_password ? "tag tag-ok" : "tag"}>{p.has_password ? "Set" : "Not set"}</span>
                    {p.active && <PasswordLink id={p.id} name={p.name} />}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section>
        <h2>Add a person</h2>
        <SaveForm url="/api/admin/staff" label="Add" done="Added." clear>
          <div className="admin-grid">
            <label className="field">Name<input type="text" name="name" required maxLength={80} /></label>
            <label className="field">Work email<input type="email" name="email" required maxLength={200} /></label>
            <label className="field">Role<select name="role">{ROLES.map(([r, name]) => <option key={r} value={r}>{name}</option>)}</select></label>
          </div>
        </SaveForm>
      </section>
    </>
  );
}
