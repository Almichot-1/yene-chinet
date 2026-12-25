import type React from "react";
import {
  CircleCheck,
  CircleDot,
  Ellipsis,
  PlusCircle,
  Search,
  SlidersHorizontal,
  Truck,
  Wrench,
} from "lucide-react";
import type { TruckRecord, TruckStat } from "../../models/TruckDashboard";
import "./style.css";

interface TrucksDashboardProps {
  stats: TruckStat[];
  trucks: TruckRecord[];
  /** Opens the register-truck form (POST /fleet/orgs/me/trucks; verified through Supply KYC). */
  onRegister?: () => void;
  registerForm?: React.ReactNode;
}

const statusLabel: Record<TruckRecord["status"], string> = {
  available: "Available",
  inTransit: "In Transit",
  maintenance: "Maintenance",
};

function statIcon(icon: TruckStat["icon"]) {
  switch (icon) {
    case "available":
      return <CircleCheck size={16} strokeWidth={2.2} />;
    case "transit":
      return <CircleDot size={16} strokeWidth={2.2} />;
    case "maintenance":
      return <Wrench size={16} strokeWidth={2.2} />;
    default:
      return <CircleCheck size={16} strokeWidth={2.2} />;
  }
}

export function TrucksDashboard({ stats, trucks, onRegister, registerForm }: TrucksDashboardProps) {
  return (
    <section className="trucks-page" id="trucks">
      <header className="trucks-head">
        <div>
          <h1>Fleet Trucks</h1>
          <p>Track trucks and availability.</p>
        </div>

        <div className="trucks-head-actions">
          <button className="trucks-filter-button" type="button">
            <SlidersHorizontal size={16} strokeWidth={2.2} />
            Filter
          </button>
          <button className="trucks-register-button" type="button" onClick={onRegister}>
            <PlusCircle size={16} strokeWidth={2.2} />
            Register Truck
          </button>
        </div>
      </header>

      {registerForm}

      <section className="truck-stats-grid">
        {stats.map((stat) => (
          <article key={stat.label} className={`truck-stat tone-${stat.tone}`}>
            <p>
              {statIcon(stat.icon)}
              {stat.label}
            </p>
            <strong>{stat.value}</strong>
          </article>
        ))}
      </section>

      <section className="trucks-table-panel">
        <header className="trucks-table-toolbar">
          <label className="truck-search" aria-label="Search trucks">
            <Search size={15} strokeWidth={2.2} />
            <input
              type="search"
              placeholder="Search by ID, plate, or driver..."
            />
          </label>
          <button
            className="truck-table-more"
            type="button"
            aria-label="More actions"
          >
            <Ellipsis size={18} strokeWidth={2.2} />
          </button>
        </header>

        <div className="trucks-table-wrap">
          <table className="trucks-table">
            <thead>
              <tr>
                <th>Truck Details</th>
                <th>Type &amp; Capacity</th>
                <th>Current Driver</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {trucks.map((truck) => (
                <tr key={truck.id}>
                  <td>
                    <div className="truck-detail-cell">
                      <span className="truck-icon-badge">
                        <Truck size={15} strokeWidth={2.2} />
                      </span>
                      <div>
                        <strong>{truck.id}</strong>
                        <p>Plate: {truck.plate}</p>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="truck-type-cell">
                      <strong>{truck.type}</strong>
                      <p>{truck.capacity}</p>
                    </div>
                  </td>
                  <td>
                    {truck.currentDriver === "Unassigned" ? (
                      <span className="truck-unassigned">Unassigned</span>
                    ) : (
                      <div className="truck-driver-cell">
                        <span>{truck.driverInitials}</span>
                        <strong>{truck.currentDriver}</strong>
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`truck-status status-${truck.status}`}>
                      {statusLabel[truck.status]}
                    </span>
                  </td>
                  <td>
                    <span className="truck-action-placeholder">-</span>
                  </td>
                </tr>
              ))}
              {trucks.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-note">No trucks registered yet. Use “Register Truck”.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <footer className="trucks-table-footer">
          <p>Showing 1 to 4 of 45 entries</p>
          <div className="trucks-pagination" aria-label="Pagination">
            <button type="button" aria-label="Previous">
              &lt;
            </button>
            <button type="button" className="active">
              1
            </button>
            <button type="button">2</button>
            <button type="button">3</button>
            <span>...</span>
            <button type="button" aria-label="Next">
              &gt;
            </button>
          </div>
        </footer>
      </section>
    </section>
  );
}
