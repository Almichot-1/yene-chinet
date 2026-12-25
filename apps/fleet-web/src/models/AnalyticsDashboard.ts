export interface AnalyticsMetric {
  label: string;
  value: string;
  delta: string;
  trend: "up" | "down";
  icon: "revenue" | "trucks" | "miles" | "ontime";
}

export interface RevenueExpensePoint {
  week: string;
  revenue: number;
  expenses: number;
}

export interface UtilizationItem {
  label: string;
  percent: number;
  count: number;
  tone: "inTransit" | "maintenance" | "idle";
}

export interface TopRoute {
  id: string;
  from: string;
  to: string;
  trips: number;
  averageTime: string;
  revenue: string;
}
