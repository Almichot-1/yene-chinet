import { useState } from "react";
import type { NewTruckInput, OrgDriverView } from "../../api/fleetApi";
import "./style.css";

const TYPES = ["PICKUP", "MINI_TRUCK", "MEDIUM_TRUCK", "HEAVY_TRUCK"];

/** Register a truck (POST /fleet/orgs/me/trucks). The truck stays KYC pending until Supply approves it. */
export function TruckForm({ drivers, onSubmit, onCancel }: { drivers: OrgDriverView[]; onSubmit: (t: NewTruckInput) => Promise<void>; onCancel: () => void }) {
  const [form, setForm] = useState({ plateNumber: "", vehicleType: "MEDIUM_TRUCK", capacityKg: "", capacityM3: "", brand: "", model: "", year: "", assignedDriverId: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        plateNumber: form.plateNumber.trim(),
        vehicleType: form.vehicleType,
        vehicleCategoryCode: form.vehicleType,
        capacityKg: Number(form.capacityKg),
        capacityM3: form.capacityM3 ? Number(form.capacityM3) : null,
        brand: form.brand.trim() || null,
        model: form.model.trim() || null,
        year: form.year ? Number(form.year) : null,
        assignedDriverId: form.assignedDriverId || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register the truck");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="truck-form" onSubmit={submit}>
      <h2>Register Truck</h2>
      <div className="truck-form-grid">
        <label>Plate number<input value={form.plateNumber} onChange={set("plateNumber")} required /></label>
        <label>
          Type
          <select value={form.vehicleType} onChange={set("vehicleType")}>
            {TYPES.map((t) => (
              <option key={t} value={t}>{t.replace(/_/g, " ").toLowerCase()}</option>
            ))}
          </select>
        </label>
        <label>Capacity (kg)<input type="number" min="1" value={form.capacityKg} onChange={set("capacityKg")} required /></label>
        <label>Capacity (m³)<input type="number" min="0" step="0.1" value={form.capacityM3} onChange={set("capacityM3")} /></label>
        <label>Brand<input value={form.brand} onChange={set("brand")} /></label>
        <label>Model<input value={form.model} onChange={set("model")} /></label>
        <label>Year<input type="number" min="1970" max="2100" value={form.year} onChange={set("year")} /></label>
        <label>
          Driver
          <select value={form.assignedDriverId} onChange={set("assignedDriverId")}>
            <option value="">Unassigned</option>
            {drivers.map((d) => (
              <option key={d.driverId} value={d.driverId}>{d.driver?.fullName || d.driverId.slice(0, 8)}</option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="truck-form-error">{error}</p>}
      <div className="truck-form-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" disabled={busy}>{busy ? "Saving…" : "Register"}</button>
      </div>
    </form>
  );
}
