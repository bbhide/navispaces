import type { Metadata } from "next";
import Link from "next/link";
import { listStaff } from "@/lib/admin/staff";
import { usesAccess } from "@/lib/staff";
import { DataTable, type TableColumn } from "../_ui/DataTable";
import { Filters } from "../_ui/Filters";
import { gate, one, type Search } from "../_ui/gate";
import { PasswordLink } from "../_ui/PasswordLink";
import { SaveButton, SaveForm } from "../_ui/SaveForm";

export const metadata: Metadata = { title: "Staff" };

const ROLES: [string, string][] = [["data", "Data: the catalogue"], ["sales", "Sales: the desk"], ["admin", "Admin: everything"]];

const COLUMNS: TableColumn[] = [{ key: "person", label: "Person" }, { key: "role", label: "Role" }, { key: "access", label: "Access" }, { key: "password", label: "Password" }];

export default async function StaffPage({ searchParams }: { searchParams: Search }) {
  const { staff, refused } = await gate("admin");
  if (refused) return refused;
  const params = await searchParams;
  const values = { search: one(params.search).slice(0, 100), role: one(params.role), access: one(params.access) };
  const people = (await listStaff()).filter((p) =>
    `${p.name} ${p.email}`.toLowerCase().includes(values.search.toLowerCase()) && (!values.role || p.role === values.role) && (!values.access || p.active === (values.access === "on")));
  const access = usesAccess();
  return (
    <>
      <p>{access
        ? "A person also needs to be allowed in by Cloudflare Access. This list decides what they can do once in."
        : "After adding someone, make a password link and send it to them. They choose their own password with it."}</p>
      <Filters path="/admin/staff" values={values} fields={[
        { name: "search", label: "Search", type: "search", placeholder: "Name or email" },
        { name: "role", label: "Role", any: "All", options: ROLES },
        { name: "access", label: "Access", any: "All", options: [["on", "On"], ["off", "Off"]] },
      ]} />
      <DataTable label="Staff" columns={access ? COLUMNS.slice(0, 3) : COLUMNS}
        empty={<><p><b>Nobody matches.</b></p><p><Link href="/admin/staff" prefetch={false}>See everyone</Link></p></>}
        rows={people.map((p) => {
          const cells = [
            <><b>{p.name}</b>{p.id === staff.id && " (you)"}<div className="small muted">{p.email}</div></>,
            p.id === staff.id ? ROLES.find(([r]) => r === p.role)?.[1] : (
              <SaveForm url={`/api/admin/staff/${p.id}`} method="PATCH" label="Change" version={p.role}>
                <select name="role" defaultValue={p.role} aria-label={`Role of ${p.name}`}>{ROLES.map(([r, name]) => <option key={r} value={r}>{name}</option>)}</select>
              </SaveForm>
            ),
            <>
              <span className={p.active ? "tag tag-ok" : "tag"}>{p.active ? "On" : "Off"}</span>
              {p.id !== staff.id && (
                <SaveButton url={`/api/admin/staff/${p.id}`} method="PATCH" body={{ active: !p.active }} quiet
                  label={p.active ? "Switch off" : "Switch on"} ask={p.active ? `Switch off ${p.name}? They can no longer open the desk or admin.` : undefined} />
              )}
            </>,
            <>
              <span className={p.has_password ? "tag tag-ok" : "tag"}>{p.has_password ? "Set" : "Not set"}</span>
              {p.active && <PasswordLink id={p.id} name={p.name} />}
            </>,
          ];
          return { id: String(p.id), cells: access ? cells.slice(0, 3) : cells };
        })} />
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
