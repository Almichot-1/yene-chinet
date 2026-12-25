export interface TruckStat {
  label: string;
  value: string;
  icon: "available" | "transit" | "maintenance";
  tone: "default" | "alert";
}

export interface TruckRecord {
  id: string;
  plate: string;
  type: string;
  capacity: string;
  currentDriver: string;
  driverInitials: string;
  status: "available" | "inTransit" | "maintenance";
}
