import {
  AlertTriangle,
  Car,
  CircleCheck,
  Ellipsis,
  Filter,
  Star,
  UserPlus,
  Users,
} from "lucide-react";
import type { DriverRecord, DriverStat } from "../../models/DriverDashboard";
import "./style.css";

interface DriversDashboardProps {
  stats: DriverStat[];
  drivers: DriverRecord[];
  /** Attach an existing driver account to the org by phone (POST /fleet/orgs/me/drivers). */
  onAddDriver?: () => void;
  onAssign?: () => void;
}

const statusLabel: Record<DriverRecord["status"], string> = {
  onTrip: "On Trip",
  online: "Online",
  offline: "Offline",
};

function statIcon(icon: DriverStat["icon"]) {
  switch (icon) {
    case "total":
      return <Users size={16} strokeWidth={2.2} />;
    case "online":
      return <CircleCheck size={16} strokeWidth={2.2} />;
    case "trip":
      return <Car size={16} strokeWidth={2.2} />;
    case "delayed":
      return <AlertTriangle size={16} strokeWidth={2.2} />;
    default:
      return <Users size={16} strokeWidth={2.2} />;
  }
}

export function DriversDashboard({ stats, drivers, onAddDriver, onAssign }: DriversDashboardProps) {
  return (
    <section className="drivers-page" id="drivers">
      <header className="drivers-head">
        <div>
          <h1>Driver Management</h1>
          <p>Track drivers and assign work.</p>
        </div>

        <button className="drivers-add-button" type="button" onClick={onAddDriver}>
          <UserPlus size={16} strokeWidth={2.2} />
          Add Driver
        </button>
      </header>

      <section className="drivers-stats-grid">
        {stats.map((stat) => (
          <article key={stat.label} className={`driver-stat tone-${stat.tone}`}>
            <p>
              {statIcon(stat.icon)}
              {stat.label}
            </p>
            <strong>{stat.value}</strong>
          </article>
        ))}
      </section>

      <section className="drivers-table-panel">
        <header className="drivers-table-toolbar">
          <div className="drivers-toolbar-filters">
            <button className="driver-chip" type="button">
              <Filter size={14} strokeWidth={2.2} />
              Filter
            </button>
            <button className="driver-chip" type="button">
              Status: All
            </button>
          </div>
          <button
            className="table-more"
            type="button"
            aria-label="More actions"
          >
            <Ellipsis size={18} strokeWidth={2.2} />
          </button>
        </header>

        <div className="drivers-table-wrap">
          <table className="drivers-table">
            <thead>
              <tr>
                <th>Driver Profile</th>
                <th>Status</th>
                <th>Current Vehicle</th>
                <th>Performance</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((driver) => (
                <tr key={driver.id}>
                  <td>
                    <div className="driver-profile-cell">
                      <span className="driver-avatar">{driver.avatar}</span>
                      <div>
                        <strong>{driver.name}</strong>
                        <p>ID: {driver.id}</p>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className={`driver-status status-${driver.status}`}>
                      {statusLabel[driver.status]}
                    </span>
                  </td>
                  <td>
                    <div className="vehicle-cell">
                      <strong>{driver.vehicle}</strong>
                      <p>{driver.plate}</p>
                    </div>
                  </td>
                  <td>
                    <div className="performance-cell">
                      <Star size={13} strokeWidth={2.2} />
                      <span>
                        {driver.rating} ({driver.trips} trips)
                      </span>
                    </div>
                  </td>
                  <td>
                    {driver.status === "online" ? (
                      <button className="assign-button" type="button" onClick={onAssign}>
                        Assign Job
                      </button>
                    ) : (
                      <span className="driver-action-placeholder">-</span>
                    )}
                  </td>
                </tr>
              ))}
              {drivers.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-note">No drivers attached to this fleet yet. Use “Add Driver”.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
