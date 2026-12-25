import { useEffect, useState } from "react";
import { fleetApi, type MembersResponse, type OrgView } from "../../api/fleetApi";
import { errorText } from "../../api/client";
import "./style.css";

/** Organization profile and team (design 5.6: GET/PATCH /fleet/orgs/me, members, invite). */
export function OrgSettings({ org, onSaved }: { org: OrgView | null; onSaved: (input: Partial<OrgView>) => Promise<void> }) {
  const [form, setForm] = useState({ name: "", tinNumber: "", phone: "", email: "", addressLine: "", city: "" });
  const [members, setMembers] = useState<MembersResponse | null>(null);
  const [invitePhone, setInvitePhone] = useState("");
  const [inviteRole, setInviteRole] = useState<"MANAGER" | "DISPATCHER" | "VIEWER">("DISPATCHER");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (org) {
      setForm({
        name: org.name ?? "",
        tinNumber: org.tinNumber ?? "",
        phone: org.phone ?? "",
        email: org.email ?? "",
        addressLine: org.addressLine ?? "",
        city: org.city ?? "",
      });
    }
  }, [org]);

  const loadMembers = () => fleetApi.members().then(setMembers).catch(() => setMembers({ members: [], pendingInvites: [] }));
  useEffect(() => {
    void loadMembers();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const clean = (v: string) => (v.trim() ? v.trim() : null);
      await onSaved({ name: form.name.trim(), tinNumber: clean(form.tinNumber), phone: clean(form.phone), email: clean(form.email), addressLine: clean(form.addressLine), city: clean(form.city) });
      setMsg("Organization saved.");
    } catch (err) {
      setMsg(errorText(err, "Save failed"));
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await fleetApi.invite({ phone: invitePhone.trim(), memberRole: inviteRole });
      setInvitePhone("");
      setMsg("Invite sent.");
      await loadMembers();
    } catch (err) {
      setMsg(errorText(err, "Invite failed"));
    }
  };

  const field = (key: keyof typeof form, label: string) => (
    <label>
      {label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <section className="org-settings" id="settings">
      <header>
        <h1>Organization</h1>
        <p>
          Status: <strong>{org?.status ?? "-"}</strong> {org?.status === "PENDING" && "(an admin must verify your organization)"}
        </p>
      </header>
      {msg && <p className="org-msg">{msg}</p>}
      <div className="org-grid">
        <form className="org-card" onSubmit={save}>
          <h2>Profile</h2>
          {field("name", "Company name")}
          {field("tinNumber", "TIN number")}
          {field("phone", "Phone")}
          {field("email", "Email")}
          {field("addressLine", "Address")}
          {field("city", "City")}
          <button type="submit">Save</button>
        </form>
        <div className="org-card">
          <h2>Team</h2>
          <ul>
            {(members?.members ?? []).map((m) => (
              <li key={m.id}>
                <strong>{m.fullName || m.phone || m.userId.slice(0, 8)}</strong> <span>{m.memberRole}</span>
              </li>
            ))}
            {(members?.pendingInvites ?? []).map((i) => (
              <li key={i.id}>
                <strong>{i.phone || i.email}</strong> <span>invited · {i.memberRole}</span>
              </li>
            ))}
            {members && members.members.length === 0 && members.pendingInvites.length === 0 && <li className="empty-note">No members yet.</li>}
          </ul>
          <form onSubmit={invite} className="org-invite">
            <input placeholder="Phone (09XXXXXXXX)" value={invitePhone} onChange={(e) => setInvitePhone(e.target.value)} required />
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)} aria-label="Member role">
              <option value="MANAGER">Manager</option>
              <option value="DISPATCHER">Dispatcher</option>
              <option value="VIEWER">Viewer</option>
            </select>
            <button type="submit">Invite</button>
          </form>
        </div>
      </div>
    </section>
  );
}
