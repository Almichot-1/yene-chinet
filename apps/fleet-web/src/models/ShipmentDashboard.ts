export interface PendingShipment {
  id: string;
  /** order-service order id (the card shows the request number). */
  orderId?: string;
  amount: string;
  title: string;
  origin: string;
  originTime: string;
  destination: string;
  destinationTime: string;
  weight: string;
  requirement: string;
  selected?: boolean;
}

export interface AssignmentDriver {
  id?: string;
  name: string;
  location: string;
  distance: string;
  classLevel: string;
  cert: string;
  selected?: boolean;
}

export interface AssignmentEquipment {
  id?: string;
  unit: string;
  matchInfo: string;
  matchTag: string;
  selected?: boolean;
}
