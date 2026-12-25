export interface FleetMetric {
  label: string;
  value: string;
  subtitle: string;
  delta: string;
  icon: "trucks" | "drivers" | "shipments";
  tone: "default" | "accent";
  secondary?: string;
  progress?: number;
}

export interface RecentActivity {
  title: string;
  detail: string;
  timestamp: string;
  marker: "blue" | "orange" | "gray";
  badge?: {
    text: string;
    tone: "success" | "warning";
  };
  assignee?: string;
}

export interface MapMarker {
  x: number;
  y: number;
  kind: "truck" | "alert";
}

export interface FleetAlert {
  title: string;
  detail: string;
}

export interface SidebarLink {
  label: string;
  href: string;
  icon:
    | "dashboard"
    | "drivers"
    | "trucks"
    | "shipments"
    | "analytics"
    | "settings";
  active?: boolean;
}
