import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Package,
  Truck,
  Search,
  Ban,
  Eye,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/dialog';
import { ShipmentLiveTrackingModal } from './ShipmentLiveTrackingModal';

// Statuses that represent a trip still being executed. Kept aligned with the
// backend ACTIVE_TRIP_STATUSES so cancelled/delivered trips stay out of this tab.
const ACTIVE_TRIP_STATUS_PARAM = [
  'ASSIGNED',
  'DRIVER_EN_ROUTE',
  'ARRIVED_PICKUP',
  'PICKED_UP',
  'IN_TRANSIT',
  'ARRIVED_DROPOFF',
].join(',');

/** Admin cancel is allowed before pickup; after pickup the case goes to a dispute (design 5.7). */
const CANCELLABLE: string[] = ['DRAFT', 'QUOTED', 'AWAITING_PAYMENT', 'SEARCHING', 'NO_DRIVER', 'ASSIGNED'];

export function Shipments() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'requests' | 'trips'>('requests');

  // Filters & Pagination
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [cargoFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  // Modals
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [cancelRequestId, setCancelRequestId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('Operational intervention / customer request');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  // Fetch Freight Requests
  const {
    data: requestsResponse,
    isLoading: isRequestsLoading,
    isFetching: isRequestsFetching,
  } = useQuery({
    queryKey: ['admin-requests', page, limit, statusFilter, cargoFilter, search],
    queryFn: () =>
      adminApi.getRequests({
        page,
        limit,
        status: statusFilter === 'all' ? undefined : statusFilter,
        cargoType: cargoFilter === 'all' ? undefined : cargoFilter,
        search: search.trim() || undefined,
      }),
    enabled: activeTab === 'requests',
  });

  // Fetch Active Trips
  const {
    data: tripsResponse,
    isLoading: isTripsLoading,
  } = useQuery({
    queryKey: ['admin-trips', page, limit],
    queryFn: () => adminApi.getTrips({ page, limit, status: ACTIVE_TRIP_STATUS_PARAM }),
    enabled: activeTab === 'trips',
  });

  // Fetch Request Details for Modal
  const {
    data: requestDetailResponse,
    isLoading: isRequestDetailLoading,
  } = useQuery({
    queryKey: ['admin-request-detail', selectedRequestId],
    queryFn: () => adminApi.getRequestById(selectedRequestId!),
    enabled: !!selectedRequestId,
  });

  // Cancel Request Mutation
  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      adminApi.cancelRequest(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-requests'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setCancelRequestId(null);
      setSelectedRequestId(null);
    },
  });

  const requests = requestsResponse?.data || [];
  const requestMeta = requestsResponse?.meta;
  const trips = tripsResponse?.data || [];
  const tripMeta = tripsResponse?.meta;
  const requestDetail = requestDetailResponse?.data;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Operations & Dispatch Monitoring
          </h1>
          <p className="text-sm text-muted-foreground">
            Track customer freight shipments, active routes, matching engine logs, and live in-transit trips.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        <button
          onClick={() => {
            setActiveTab('requests');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'requests'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Package className="h-4 w-4" />
          <span>Freight Requests</span>
          {requestMeta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {requestMeta.total}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab('trips');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'trips'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Activity className="h-4 w-4" />
          <span>Live In-Transit Trips</span>
          {tripMeta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {tripMeta.total}
            </span>
          )}
        </button>
      </div>

      {/* Tab 1: Freight Requests */}
      {activeTab === 'requests' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* Search */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search by Request No (e.g. REQ-)..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-4 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>

              {/* Status & Cargo filters */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">All Request Statuses</option>
                  <option value="QUOTED">Quoted</option>
                  <option value="AWAITING_PAYMENT">Awaiting Payment</option>
                  <option value="SEARCHING">Searching</option>
                  <option value="NO_DRIVER">No Driver</option>
                  <option value="ASSIGNED">Assigned</option>
                  <option value="PICKED_UP">Picked Up</option>
                  <option value="IN_TRANSIT">In Transit</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="DISPUTED">Disputed</option>
                  <option value="REFUND_PENDING">Refund Pending</option>
                  <option value="REFUNDED">Refunded</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Request #</th>
                    <th className="px-6 py-3">Customer</th>
                    <th className="px-6 py-3">Cargo</th>
                    <th className="px-6 py-3">Route (Origin → Destination)</th>
                    <th className="px-6 py-3">Price</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border">
                  {isRequestsLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        <td className="px-6 py-4" colSpan={7}>
                          <Skeleton className="h-6 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : requests.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-muted-foreground">
                        <Package className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm font-medium">No freight requests found.</p>
                      </td>
                    </tr>
                  ) : (
                    requests.map((r) => (
                      <tr key={r.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-6 py-4 font-mono font-semibold text-foreground text-xs">
                          {r.requestNo}
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-semibold text-foreground text-xs">{r.customer?.fullName || 'Customer'}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{r.customer?.phone}</div>
                        </td>
                        <td className="px-6 py-4 text-xs">
                          <span className="font-medium text-foreground">{r.cargoType}</span>
                          {r.weightKg && <span className="text-muted-foreground ml-1">({r.weightKg} kg)</span>}
                        </td>
                        <td className="px-6 py-4 text-xs">
                          <div className="flex items-center gap-1.5 text-muted-foreground">
                            <span className="font-medium text-foreground">{r.pickupLocation?.city || r.pickupLocation?.addressLine1 || 'Addis Ababa'}</span>
                            <ArrowRight className="h-3 w-3 shrink-0" />
                            <span className="font-medium text-foreground">{r.dropoffLocation?.city || r.dropoffLocation?.addressLine1 || 'Destination'}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-semibold text-xs text-foreground">
                          {r.totalPrice ? `${r.totalPrice.toLocaleString()} ETB` : (r.estimatedPrice ? `~${r.estimatedPrice.toLocaleString()} ETB` : '—')}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                              r.status === 'DELIVERED' || r.status === 'COMPLETED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : r.status === 'IN_TRANSIT' || r.status === 'PICKED_UP'
                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                : r.status === 'SEARCHING'
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                : r.status === 'CANCELLED' || r.status === 'REFUNDED'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {r.status ? r.status.replace(/_/g, ' ').toLowerCase() : 'pending'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelectedRequestId(r.id)}
                              className="h-8 px-2 text-xs"
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" />
                              Details
                            </Button>
                            {CANCELLABLE.includes(r.status) && (
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => setCancelRequestId(r.id)}
                                className="h-8 px-2 text-xs"
                              >
                                <Ban className="mr-1 h-3.5 w-3.5" />
                                Cancel
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {requestMeta && requestMeta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-6 py-4 text-xs text-muted-foreground">
                <span>
                  Showing {requests.length} of {requestMeta.total} shipments (Page {requestMeta.page} of {requestMeta.totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isRequestsFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-foreground">{page}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= requestMeta.totalPages || isRequestsFetching}
                    onClick={() => setPage((p) => p + 1)}
                    className="h-8 px-2"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab 2: Live In-Transit Trips */}
      {activeTab === 'trips' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="text-base font-bold">Active Ongoing Deliveries</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Trip ID</th>
                    <th className="px-6 py-3">Assigned Driver</th>
                    <th className="px-6 py-3">Assigned Vehicle</th>
                    <th className="px-6 py-3">Request No</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border">
                  {isTripsLoading ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : trips.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <Truck className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm">No active trips currently in transit.</p>
                      </td>
                    </tr>
                  ) : (
                    trips.map((t) => (
                      <tr key={t.id} className="hover:bg-muted/30">
                        <td className="px-6 py-4 font-mono font-semibold text-xs text-foreground">
                          {t.id.slice(0, 8)}...
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-semibold text-foreground text-xs">
                            {t.assignedDriver ? t.assignedDriver.fullName : 'Awaiting Driver'}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono">
                            {t.assignedDriver?.phone}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-xs font-mono">
                          {t.assignedVehicle ? t.assignedVehicle.plateNumber : '—'}
                        </td>
                        <td className="px-6 py-4 text-xs font-semibold text-foreground">
                          {t.freightRequest?.requestNo || t.freightRequestId.slice(0, 8)}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                              t.status === 'DELIVERED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : t.status === 'IN_TRANSIT'
                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {t.status ? t.status.replace(/_/g, ' ').toLowerCase() : 'pending'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSelectedTripId(t.id)}
                            className="h-8 px-2 text-xs"
                          >
                            <Eye className="mr-1 h-3.5 w-3.5" />
                            Track
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Freight Request Details Modal */}
      {selectedRequestId && (
        <Dialog open={!!selectedRequestId} onOpenChange={() => setSelectedRequestId(null)}>
          <DialogContent className="max-w-2xl rounded-2xl">
            <DialogHeader>
              <DialogTitle>Freight Shipment Details</DialogTitle>
              <DialogDescription>
                Request: <span className="font-semibold text-foreground">{requestDetail?.requestNo}</span>
              </DialogDescription>
            </DialogHeader>

            {isRequestDetailLoading ? (
              <div className="space-y-3 py-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : requestDetail ? (
              <div className="space-y-4 py-2 text-sm">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-border bg-muted/40 p-3">
                    <span className="text-muted-foreground">Customer</span>
                    <p className="mt-1 font-semibold text-foreground">{requestDetail.customer?.fullName}</p>
                    <p className="text-muted-foreground">{requestDetail.customer?.phone}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/40 p-3">
                    <span className="text-muted-foreground">Financials</span>
                    <p className="mt-1 font-semibold text-foreground">Total: {requestDetail.totalPrice?.toLocaleString()} ETB</p>
                    <p className="text-muted-foreground">Service Fee: {requestDetail.serviceFee || 0} ETB</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/40 p-3">
                    <span className="text-muted-foreground">Pickup Location</span>
                    <p className="mt-1 font-semibold text-foreground">{requestDetail.pickupLocation?.addressLine1}</p>
                    <p className="text-muted-foreground">{requestDetail.pickupLocation?.city}, {requestDetail.pickupLocation?.country}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/40 p-3">
                    <span className="text-muted-foreground">Dropoff Location</span>
                    <p className="mt-1 font-semibold text-foreground">{requestDetail.dropoffLocation?.addressLine1}</p>
                    <p className="text-muted-foreground">{requestDetail.dropoffLocation?.city}, {requestDetail.dropoffLocation?.country}</p>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-card p-3 text-xs space-y-1">
                  <span className="font-semibold text-foreground">Cargo Description & Specifications:</span>
                  <p className="text-muted-foreground">{requestDetail.cargoDescription || 'Standard Dry Goods Cargo'}</p>
                  <div className="flex gap-4 pt-1 font-medium">
                    <span>Weight: {requestDetail.weightKg || '—'} kg</span>
                    <span>Volume: {requestDetail.volumeM3 || '—'} m³</span>
                    <span>Fragile: {requestDetail.fragile ? 'Yes' : 'No'}</span>
                  </div>
                </div>
              </div>
            ) : null}

            <DialogFooter className="gap-2">
              {requestDetail && CANCELLABLE.includes(requestDetail.status) && (
                <Button
                  variant="destructive"
                  onClick={() => {
                    setCancelRequestId(requestDetail.id);
                  }}
                >
                  <Ban className="mr-1.5 h-4 w-4" /> Cancel Shipment
                </Button>
              )}
              <Button variant="outline" onClick={() => setSelectedRequestId(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Live Shipment Tracking Map Modal */}
      {selectedTripId && (
        <ShipmentLiveTrackingModal
          tripId={selectedTripId}
          onClose={() => setSelectedTripId(null)}
        />
      )}

      {/* Force Cancel Dialog */}
      {cancelRequestId && (
        <Dialog open={!!cancelRequestId} onOpenChange={() => setCancelRequestId(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Admin Force Cancellation</DialogTitle>
              <DialogDescription>
                This will immediately abort the freight request, cancel matching dispatch runs, and stop ongoing trips.
              </DialogDescription>
            </DialogHeader>

            <div className="py-4 space-y-2">
              <label className="text-xs font-semibold uppercase text-muted-foreground">
                Cancellation Reason (Required for audit log)
              </label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full h-20 rounded-xl border border-border bg-background p-3 text-xs focus:border-amber-500 focus:outline-none"
                placeholder="Enter cancellation reason..."
                required
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelRequestId(null)}>
                Dismiss
              </Button>
              <Button
                variant="destructive"
                onClick={() =>
                  cancelMutation.mutate({
                    id: cancelRequestId,
                    reason: cancelReason,
                  })
                }
                disabled={cancelMutation.isPending}
              >
                {cancelMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm Cancellation'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
