import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Coins,
  Gauge,
  Truck,
} from "lucide-react";
import type {
  AnalyticsMetric,
  RevenueExpensePoint,
  TopRoute,
  UtilizationItem,
} from "../../models/AnalyticsDashboard";
import "./style.css";

interface AnalyticsDashboardProps {
  metrics: AnalyticsMetric[];
  revenueVsExpenses: RevenueExpensePoint[];
  utilization: UtilizationItem[];
  topRoutes: TopRoute[];
}

function metricIcon(icon: AnalyticsMetric["icon"]) {
  switch (icon) {
    case "revenue":
      return <Coins size={14} strokeWidth={2.2} />;
    case "trucks":
      return <Truck size={14} strokeWidth={2.2} />;
    case "miles":
      return <ArrowRight size={14} strokeWidth={2.2} />;
    case "ontime":
      return <Clock3 size={14} strokeWidth={2.2} />;
    default:
      return <Gauge size={14} strokeWidth={2.2} />;
  }
}

export function AnalyticsDashboard({
  metrics,
  revenueVsExpenses,
  utilization,
  topRoutes,
}: AnalyticsDashboardProps) {
  const inTransit =
    utilization.find((item) => item.tone === "inTransit")?.percent ?? 0;
  const maintenance =
    utilization.find((item) => item.tone === "maintenance")?.percent ?? 0;
  const idle = utilization.find((item) => item.tone === "idle")?.percent ?? 0;
  const ringStyle = {
    background: `conic-gradient(var(--dark-blue) 0 ${inTransit}%, rgba(var(--orange-rgb), 0.65) ${inTransit}% ${inTransit + maintenance}%, rgba(var(--dark-blue-rgb), 0.2) ${inTransit + maintenance}% ${inTransit + maintenance + idle}%)`,
  };

  return (
    <section className="analytics-page" id="analytics">
      <header className="analytics-head">
        <div>
          <h1>Fleet Analytics</h1>
          <p>Performance overview across all regions.</p>
        </div>
        <select
          className="analytics-period"
          defaultValue="30d"
          aria-label="Period"
        >
          <option value="7d">Last 7 Days</option>
          <option value="30d">Last 30 Days</option>
          <option value="90d">Last 90 Days</option>
        </select>
      </header>

      <section className="analytics-metrics-grid">
        {metrics.map((item) => (
          <article className="analytics-metric-card" key={item.label}>
            <header>
              <span className="analytics-metric-icon">
                {metricIcon(item.icon)}
              </span>
              <span className={`analytics-metric-delta ${item.trend}`}>
                {item.trend === "up" ? (
                  <ArrowUpRight size={12} strokeWidth={2.2} />
                ) : (
                  <ArrowDownRight size={12} strokeWidth={2.2} />
                )}
                {item.delta}
              </span>
            </header>
            <p>{item.label}</p>
            <strong>{item.value}</strong>
          </article>
        ))}
      </section>

      <section className="analytics-panels-grid">
        <article className="analytics-panel revenue-panel">
          <header className="analytics-panel-head">
            <h2>Revenue vs. Delivered Trips</h2>
            <button type="button">Export</button>
          </header>

          <div
            className="bar-chart"
            aria-label="Revenue versus delivered trips by week"
          >
            {revenueVsExpenses.map((item) => (
              <div className="bar-group" key={item.week}>
                <div className="bar-stack">
                  <span
                    className="bar revenue"
                    style={{ height: `${item.revenue}%` }}
                  />
                  <span
                    className="bar expenses"
                    style={{ height: `${item.expenses}%` }}
                  />
                </div>
                <p>{item.week}</p>
              </div>
            ))}
          </div>

          <footer className="chart-legend">
            <span>
              <i className="dot revenue" /> Revenue
            </span>
            <span>
              <i className="dot expenses" /> Delivered trips
            </span>
          </footer>
        </article>

        <aside className="analytics-panel utilization-panel">
          <h2>Driver Utilization</h2>
          <div className="utilization-ring" style={ringStyle}>
            <div>
              <strong>{inTransit}%</strong>
              <p>Active Now</p>
            </div>
          </div>

          <ul className="utilization-list">
            {utilization.map((item) => (
              <li key={item.label}>
                <span>
                  <i className={`dot ${item.tone}`} />
                  {item.label} ({item.percent}%)
                </span>
                <strong>{item.count}</strong>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <section className="analytics-panel routes-panel">
        <header className="analytics-panel-head">
          <h2>Top Drivers by Assignments</h2>
          <button type="button">View All</button>
        </header>

        <div className="routes-table-wrap">
          <table className="routes-table">
            <thead>
              <tr>
                <th>Driver / Truck</th>
                <th>Assignments</th>
                <th>Share</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {topRoutes.map((route) => (
                <tr key={route.id}>
                  <td>
                    <div className="route-cell">
                      <span className="route-icon">
                        <ArrowRight size={12} strokeWidth={2.2} />
                      </span>
                      <strong>
                        {route.from} <ArrowRight size={11} strokeWidth={2.2} />{" "}
                        {route.to}
                      </strong>
                    </div>
                  </td>
                  <td>{route.trips}</td>
                  <td>{route.averageTime}</td>
                  <td className="revenue-cell">{route.revenue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
