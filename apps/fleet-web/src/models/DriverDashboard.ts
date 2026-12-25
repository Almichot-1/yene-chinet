export interface DriverStat {
  label: string;
  value: string;
  tone: "default" | "alert";
  icon: "total" | "online" | "trip" | "delayed";
}

export interface DriverRecord {
  id: string;
  name: string;
  status: "onTrip" | "online" | "offline";
  vehicle: string;
  plate: string;
  rating: number;
  trips: number;
  avatar?: string;
}
