import {
  AlertTriangle,
  Box,
  CircleUserRound,
  Ellipsis,
  Truck,
  Users,
} from "lucide-react";
import type {
  FleetAlert,
  FleetMetric,
  MapMarker,
  RecentActivity,
} from "../../models/FleetDashboard";
import "./style.css";

interface FleetOverviewProps {
  metrics: FleetMetric[];
  recentActivity: RecentActivity[];
  mapMarkers: MapMarker[];
  mapAlert: FleetAlert | null;
}

const iconByMetric: Record<FleetMetric["icon"], typeof Truck> = {
  trucks: Truck,
  drivers: CircleUserRound,
  shipments: Box,
};

export function FleetOverview({
  metrics,
  recentActivity,
  mapMarkers,
  mapAlert,
}: FleetOverviewProps) {
  return (
    <section className="fleet-content" id="overview">
      <header className="overview-head">
        <h1>Fleet Overview</h1>
        <p>Live status across trucks, drivers, and loads.</p>
      </header>

      <section className="fleet-metrics-grid">
        {metrics.map((metric) => {
          const MetricIcon = iconByMetric[metric.icon];

          return (
            <article
              className={`fleet-metric-card tone-${metric.tone}`}
              key={metric.label}
            >
              <header>
                <div className="fleet-metric-icon">
                  <MetricIcon size={18} strokeWidth={2.2} />
                </div>
                <h3>{metric.label}</h3>
              </header>
              <div className="metric-main">
                <strong>{metric.value}</strong>
                <span>{metric.subtitle}</span>
              </div>
              <footer>
                <div className="metric-delta">{metric.delta}</div>
                {metric.secondary ? <p>{metric.secondary}</p> : null}
              </footer>
              {metric.progress ? (
                <div className="metric-progress" role="presentation">
                  <div style={{ width: `${metric.progress}%` }} />
                </div>
              ) : null}
              {metric.icon === "drivers" ? (
                <div className="metric-avatars" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              ) : null}
              <div className="metric-bg-icon" aria-hidden="true">
                <MetricIcon size={18} strokeWidth={2.2} />
              </div>
            </article>
          );
        })}
      </section>

      <section className="fleet-panels-grid">
        <article className="fleet-panel live-map-panel">
          <div className="panel-heading">
            <div>
              <h2>Live Fleet Map</h2>
            </div>
            <button className="view-map" type="button">
              View Full Map
            </button>
          </div>

          <div className="map-surface">
            {mapMarkers.map((marker, idx) => (
              <span
                key={`${marker.kind}-${idx}`}
                className={`map-marker ${marker.kind}`}
                style={{ left: `${marker.x}%`, top: `${marker.y}%` }}
              >
                {marker.kind === "truck" ? (
                  <Truck size={12} strokeWidth={2.4} />
                ) : (
                  <AlertTriangle size={12} strokeWidth={2.4} />
                )}
              </span>
            ))}

            {mapMarkers.length === 0 && <p className="empty-note">No drivers online right now.</p>}
            {mapAlert && (
              <div className="map-alert-card">
                <div className="alert-icon">
                  <AlertTriangle size={14} strokeWidth={2.2} />
                </div>
                <div>
                  <p>{mapAlert.title}</p>
                  <strong>{mapAlert.detail}</strong>
                </div>
              </div>
            )}
          </div>
        </article>

        <aside className="fleet-panel recent-activity-panel" id="shipments">
          <div className="panel-heading">
            <div>
              <h2>Recent Activity</h2>
            </div>
            <button
              className="activity-more"
              type="button"
              aria-label="More activity"
            >
              <Ellipsis size={18} strokeWidth={2.2} />
            </button>
          </div>

          <div className="activity-list">
            {recentActivity.length === 0 && <p className="empty-note">No activity yet. Assign an order to a driver to get started.</p>}
            {recentActivity.map((item) => (
              <article
                className="activity-item"
                key={`${item.title}-${item.timestamp}`}
              >
                <span className={`activity-marker ${item.marker}`} />
                <div>
                  <div className="activity-title-row">
                    <strong>{item.title}</strong>
                    <p>{item.timestamp}</p>
                  </div>
                  <p className="activity-detail">{item.detail}</p>
                  {item.badge ? (
                    <span className={`activity-badge ${item.badge.tone}`}>
                      {item.badge.text}
                    </span>
                  ) : null}
                  {item.assignee ? (
                    <span className="activity-assignee">
                      <Users size={13} strokeWidth={2.2} />
                      {item.assignee}
                    </span>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </aside>
      </section>
    </section>
  );
}
