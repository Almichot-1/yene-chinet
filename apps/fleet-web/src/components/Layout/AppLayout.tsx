import {
  BarChart3,
  Bell,
  CircleHelp,
  Gauge,
  Package,
  Settings,
  Truck,
  User,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import type { SidebarLink } from "../../models/FleetDashboard";
import fleetLogo from "../../assets/yene_chinet_logo.png";
import "./style.css";

interface AppLayoutProps {
  children: ReactNode;
  sidebarLinks: SidebarLink[];
  onNavigate: (href: SidebarLink["href"]) => void;
  searchPlaceholder: string;
  userName?: string;
  orgName?: string;
  onLogout?: () => void;
}

function navIcon(icon: SidebarLink["icon"]) {
  switch (icon) {
    case "dashboard":
      return <Gauge size={16} strokeWidth={2.2} />;
    case "drivers":
      return <Users size={16} strokeWidth={2.2} />;
    case "trucks":
      return <Truck size={16} strokeWidth={2.2} />;
    case "shipments":
      return <Package size={16} strokeWidth={2.2} />;
    case "analytics":
      return <BarChart3 size={16} strokeWidth={2.2} />;
    case "settings":
      return <Settings size={16} strokeWidth={2.2} />;
    default:
      return <Gauge size={16} strokeWidth={2.2} />;
  }
}

export function AppLayout({
  children,
  sidebarLinks,
  onNavigate,
  searchPlaceholder,
  userName,
  orgName,
  onLogout,
}: AppLayoutProps) {
  const primaryLinks = sidebarLinks.filter((link) => link.icon !== "settings");
  const settingsLink = sidebarLinks.find((link) => link.icon === "settings");

  return (
    <main className="fleet-shell">
      <aside className="fleet-sidebar">
        <div className="fleet-brand">
          <img
            className="fleet-brand-logo"
            src={fleetLogo}
            alt="Yene Chinet logo"
          />
          <div>
            <strong>Yene Chinet</strong>
            <p>{orgName || "Fleet Terminal"}</p>
          </div>
        </div>

        <nav className="fleet-nav" aria-label="Fleet sections">
          {primaryLinks.map((link) => (
            <a
              key={link.label}
              className={`fleet-nav-item${link.active ? " active" : ""}`}
              href={link.href}
              onClick={(event) => {
                event.preventDefault();
                onNavigate(link.href);
              }}
            >
              <span>{navIcon(link.icon)}</span>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="fleet-sidebar-footer">
          {settingsLink ? (
            <a
              className="fleet-settings-link"
              href={settingsLink.href}
              id="settings"
              onClick={(event) => {
                event.preventDefault();
                onNavigate(settingsLink.href);
              }}
            >
              {navIcon(settingsLink.icon)}
              {settingsLink.label}
            </a>
          ) : null}

          <button className="fleet-add-button" type="button" onClick={() => onNavigate("#shipments")}>
            <span>+</span>
            Assign Shipment
          </button>
        </div>
      </aside>

      <section className="fleet-main">
        <header className="fleet-topbar">
          <label className="fleet-search" aria-label="Search fleet">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M10.5 3a7.5 7.5 0 0 1 5.96 12.06l3.74 3.74a1 1 0 0 1-1.42 1.42l-3.74-3.74A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z"
                fill="currentColor"
              />
            </svg>
            <input type="search" placeholder={searchPlaceholder} />
          </label>

          <div className="fleet-topbar-actions">
            <button
              className="topbar-icon"
              type="button"
              aria-label="Notifications"
            >
              <Bell size={16} strokeWidth={2.2} />
            </button>
            <button className="topbar-icon" type="button" aria-label="Help">
              <CircleHelp size={16} strokeWidth={2.2} />
            </button>
            <button
              className="fleet-user"
              type="button"
              aria-label="Log out"
              title="Log out"
              onClick={onLogout}
            >
              <span className="fleet-user-avatar">
                <User size={14} strokeWidth={2.2} />
              </span>
              <strong>{userName || "Fleet owner"}</strong>
            </button>
          </div>
        </header>

        {children}
      </section>
    </main>
  );
}
