import { useState } from "react";
import { Truck, UserRound, Weight } from "lucide-react";
import type {
  AssignmentDriver,
  AssignmentEquipment,
  PendingShipment,
} from "../../models/ShipmentDashboard";
import "./style.css";

interface ShipmentDashboardProps {
  pendingShipments: PendingShipment[];
  availableDrivers: AssignmentDriver[];
  availableEquipment: AssignmentEquipment[];
  selectedSummary: string;
  estimatedMargin: string;
  selectedOrderId?: string | null;
  onSelectShipment?: (orderId: string) => void;
  onSelectDriver?: (driverId: string) => void;
  onSelectEquipment?: (truckId: string) => void;
  /** POST /fleet/orgs/me/assignments; `orderId` may be typed when the order is not listed. */
  onConfirm?: (orderId: string) => Promise<void>;
}

export function ShipmentDashboard({
  pendingShipments,
  availableDrivers,
  availableEquipment,
  selectedSummary,
  estimatedMargin,
  selectedOrderId,
  onSelectShipment,
  onSelectDriver,
  onSelectEquipment,
  onConfirm,
}: ShipmentDashboardProps) {
  const selectedShipment = pendingShipments.find((item) => item.selected);
  const [manualOrderId, setManualOrderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const targetOrderId = manualOrderId.trim() || selectedOrderId || "";

  const confirm = async () => {
    if (!onConfirm) return;
    setBusy(true);
    setMessage(null);
    try {
      await onConfirm(targetOrderId);
      setMessage({ tone: "ok", text: "Assignment sent. The driver gets the offer first." });
      setManualOrderId("");
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Assignment failed" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="shipment-page" id="shipments">
      <header className="shipment-head">
        <h1>Shipments</h1>
        <p>Assign pending loads quickly.</p>
      </header>

      <section className="shipment-grid">
        <article className="shipment-panel pending-panel">
          <header className="pending-head">
            <h2>Pending Shipments ({pendingShipments.length})</h2>
            <input
              className="order-id-input"
              type="text"
              placeholder="Order ID (to assign an unlisted order)"
              value={manualOrderId}
              onChange={(e) => setManualOrderId(e.target.value)}
              aria-label="Order ID"
            />
          </header>

          <div className="pending-list">
            {pendingShipments.length === 0 && (
              <p className="empty-note">No open orders for this fleet. Enter an order ID above to assign one.</p>
            )}
            {pendingShipments.map((shipment) => (
              <article
                key={shipment.id}
                className={`pending-card${shipment.selected ? " selected" : ""}`}
                onClick={() => shipment.orderId && onSelectShipment?.(shipment.orderId)}
                role="button"
                tabIndex={0}
              >
                <div className="pending-top-row">
                  <span>{shipment.id}</span>
                  <strong>{shipment.amount}</strong>
                </div>
                <h3>{shipment.title}</h3>
                <div className="pending-route">
                  <div className="route-stop route-origin">
                    <span className="route-dot" aria-hidden="true" />
                    <div>
                      <p>{shipment.origin}</p>
                      <span>{shipment.originTime}</span>
                    </div>
                  </div>
                  <div className="route-stop route-destination">
                    <span className="route-dot" aria-hidden="true" />
                    <div>
                      <p>{shipment.destination}</p>
                      <span>{shipment.destinationTime}</span>
                    </div>
                  </div>
                </div>
                <footer>
                  <span>
                    <Weight size={13} strokeWidth={2.2} />
                    {shipment.weight}
                  </span>
                  <span>
                    <Truck size={13} strokeWidth={2.2} />
                    {shipment.requirement}
                  </span>
                </footer>
              </article>
            ))}
          </div>
        </article>

        <article className="shipment-panel assign-panel">
          <header className="assign-head">
            <div>
              <h2>Assign Resources to {manualOrderId.trim() ? manualOrderId.trim().slice(0, 8) : selectedShipment?.id ?? "an order"}</h2>
              <p>
                {selectedShipment
                  ? `${selectedShipment.origin} to ${selectedShipment.destination} (${selectedShipment.requirement})`
                  : "Select a shipment or enter an order ID."}
              </p>
            </div>
          </header>

          <section className="assign-section">
            <h3>Available Drivers</h3>
            <div className="driver-options">
              {availableDrivers.length === 0 && <p className="empty-note">No free drivers in this fleet.</p>}
              {availableDrivers.map((driver) => (
                <article
                  className={`driver-option${driver.selected ? " selected" : ""}`}
                  key={driver.id ?? driver.name}
                  onClick={() => driver.id && onSelectDriver?.(driver.id)}
                  role="button"
                  tabIndex={0}
                >
                  <span className="option-radio" aria-hidden="true" />
                  <div className="driver-main">
                    <span className="driver-avatar">
                      <UserRound size={14} strokeWidth={2.2} />
                    </span>
                    <div>
                      <strong>{driver.name}</strong>
                      <p>
                        {driver.location} ({driver.distance})
                      </p>
                    </div>
                  </div>
                  <div className="driver-tags">
                    <span>{driver.classLevel}</span>
                    <span>{driver.cert}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="assign-section">
            <h3>Available Trucks</h3>
            {availableEquipment.length === 0 && <p className="empty-note">No active trucks. Register one first.</p>}
            {availableEquipment.map((equip) => (
              <article
                className={`equipment-option${equip.selected ? " selected" : ""}`}
                key={equip.id ?? equip.unit}
                onClick={() => equip.id && onSelectEquipment?.(equip.id)}
                role="button"
                tabIndex={0}
              >
                <span className="option-radio" aria-hidden="true" />
                <span className="equipment-icon">
                  <Truck size={14} strokeWidth={2.2} />
                </span>
                <div>
                  <strong>{equip.unit}</strong>
                  <p>{equip.matchInfo}</p>
                </div>
                <span className="match-tag">{equip.matchTag}</span>
              </article>
            ))}
          </section>

          <footer className="assign-footer">
            <div className="assign-footer-meta">
              <p>{selectedSummary}</p>
              <strong>Order total: {estimatedMargin}</strong>
              {message && <p className={`assign-message ${message.tone}`}>{message.text}</p>}
            </div>
            <button
              className="confirm-assignment"
              type="button"
              onClick={confirm}
              disabled={busy || !targetOrderId || !availableDrivers.some((d) => d.selected) || !availableEquipment.some((e) => e.selected)}
            >
              {busy ? "Sending…" : "Confirm Assignment & Dispatch"}
            </button>
          </footer>
        </article>
      </section>
    </section>
  );
}
