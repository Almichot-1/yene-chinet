import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Truck,
  Users,
  Star,
  Radio,
  ToggleLeft,
  ToggleRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  Settings2,
  Wrench,
  Loader2,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import type { DriverItem, VehicleItem } from '../../types/admin';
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

export function Drivers() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'drivers' | 'vehicles'>('drivers');

  // Filters & Pagination
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [approvalFilter, setApprovalFilter] = useState<string>('all');
  const [onlineFilter, setOnlineFilter] = useState<string>('all');
  const [vehicleStatusFilter, setVehicleStatusFilter] = useState<string>('all');

  // Modals
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [editingDriver, setEditingDriver] = useState<DriverItem | null>(null);
  const [penaltyInput, setPenaltyInput] = useState<number>(0);
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleItem | null>(null);
  const [newVehicleStatus, setNewVehicleStatus] = useState<string>('ACTIVE');

  // Fetch Drivers
  const {
    data: driversResponse,
    isLoading: isDriversLoading,
    isFetching: isDriversFetching,
  } = useQuery({
    queryKey: ['admin-drivers', page, limit, approvalFilter, onlineFilter],
    queryFn: () =>
      adminApi.getDrivers({
        page,
        limit,
        approvalStatus: approvalFilter === 'all' ? undefined : approvalFilter,
        onlineStatus: onlineFilter === 'all' ? undefined : onlineFilter === 'true',
      }),
    enabled: activeTab === 'drivers',
  });

  // Fetch Driver Analytics for detail modal
  const {
    data: driverAnalyticsResponse,
    isLoading: isAnalyticsLoading,
  } = useQuery({
    queryKey: ['admin-driver-analytics', selectedDriverId],
    queryFn: () => adminApi.getDriverAnalytics(selectedDriverId!),
    enabled: !!selectedDriverId,
  });

  // Fetch Vehicles
  const {
    data: vehiclesResponse,
    isLoading: isVehiclesLoading,
  } = useQuery({
    queryKey: ['admin-vehicles', page, limit, vehicleStatusFilter],
    queryFn: () =>
      adminApi.getVehicles({
        page,
        limit,
        status: vehicleStatusFilter === 'all' ? undefined : vehicleStatusFilter,
      }),
    enabled: activeTab === 'vehicles',
  });

  // Driver update mutation (matching eligibility & penalty)
  const updateDriverMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { isEligibleForMatching?: boolean; penaltyBalance?: number };
    }) => adminApi.updateDriver(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-drivers'] });
      queryClient.invalidateQueries({ queryKey: ['admin-driver-analytics'] });
      setEditingDriver(null);
    },
  });

  // Vehicle status mutation
  const updateVehicleMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      adminApi.updateVehicleStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-vehicles'] });
      setSelectedVehicle(null);
    },
  });

  const drivers = driversResponse?.data || [];
  const meta = driversResponse?.meta;
  const vehicles = vehiclesResponse?.data || [];
  const vehicleMeta = vehiclesResponse?.meta;
  const analytics = driverAnalyticsResponse?.data;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Driver & Fleet Operations
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage active driver roster, matching eligibility rules, and commercial vehicle fleet.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        <button
          onClick={() => {
            setActiveTab('drivers');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'drivers'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Driver Roster</span>
          {meta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {meta.total}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab('vehicles');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'vehicles'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Truck className="h-4 w-4" />
          <span>Vehicle Fleet</span>
          {vehicleMeta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {vehicleMeta.total}
            </span>
          )}
        </button>
      </div>

      {/* Tab 1: Driver Roster */}
      {activeTab === 'drivers' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <select
                  value={approvalFilter}
                  onChange={(e) => {
                    setApprovalFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">All Approvals</option>
                  <option value="VERIFIED">Verified</option>
                  <option value="PENDING">Pending</option>
                  <option value="REJECTED">Rejected</option>
                </select>

                <select
                  value={onlineFilter}
                  onChange={(e) => {
                    setOnlineFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">Online & Offline</option>
                  <option value="true">Online Now</option>
                  <option value="false">Offline</option>
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Driver</th>
                    <th className="px-6 py-3">KYC Status</th>
                    <th className="px-6 py-3">GPS / Online</th>
                    <th className="px-6 py-3">Matching Eligible</th>
                    <th className="px-6 py-3">Rating</th>
                    <th className="px-6 py-3">Trips</th>
                    <th className="px-6 py-3">Penalty</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isDriversLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        <td className="px-6 py-4" colSpan={8}>
                          <Skeleton className="h-6 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : drivers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-12 text-center text-muted-foreground">
                        <Truck className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm font-medium">No drivers found matching criteria</p>
                      </td>
                    </tr>
                  ) : (
                    drivers.map((d) => (
                      <tr key={d.userId} className="hover:bg-muted/30 transition-colors">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-500/10 font-bold text-blue-600 dark:text-blue-400">
                              {d.user?.fullName?.charAt(0) || 'D'}
                            </div>
                            <div>
                              <div className="font-semibold text-foreground">{d.user?.fullName || 'Driver'}</div>
                              <div className="text-xs text-muted-foreground font-mono">{d.user?.phone}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              d.approvalStatus === 'VERIFIED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : d.approvalStatus === 'REJECTED'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            <span className="capitalize">{d.approvalStatus}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              d.onlineStatus
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            <Radio className={`h-3 w-3 ${d.onlineStatus ? 'animate-pulse' : ''}`} />
                            <span>{d.onlineStatus ? 'Online' : 'Offline'}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            onClick={() =>
                              updateDriverMutation.mutate({
                                id: d.userId,
                                payload: { isEligibleForMatching: !d.isEligibleForMatching },
                              })
                            }
                            className="flex items-center gap-1 text-xs font-medium transition-colors"
                          >
                            {d.isEligibleForMatching ? (
                              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                <ToggleRight className="h-5 w-5 text-emerald-500" /> Eligible
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-muted-foreground">
                                <ToggleLeft className="h-5 w-5 text-muted-foreground" /> Disabled
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="px-6 py-4 text-xs font-semibold">
                          <span className="flex items-center gap-1 text-amber-500">
                            <Star className="h-3.5 w-3.5 fill-amber-500" />
                            {d.ratingAvg?.toFixed(1) || '5.0'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs">
                          <span className="font-semibold text-foreground">{d.completedTrips}</span> done
                          {d.cancelledTrips > 0 && (
                            <span className="ml-1 text-rose-500 font-semibold">({d.cancelledTrips} can.)</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-xs">
                          {d.penaltyBalance > 0 ? (
                            <span className="font-bold text-rose-500">{d.penaltyBalance} ETB</span>
                          ) : (
                            <span className="text-muted-foreground">0 ETB</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelectedDriverId(d.userId)}
                              className="h-8 px-2 text-xs"
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" />
                              Stats
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEditingDriver(d);
                                setPenaltyInput(d.penaltyBalance || 0);
                              }}
                              className="h-8 px-2 text-xs"
                            >
                              <Settings2 className="mr-1 h-3.5 w-3.5" />
                              Controls
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-6 py-4 text-xs text-muted-foreground">
                <span>
                  Showing {drivers.length} of {meta.total} drivers (Page {meta.page} of {meta.totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isDriversFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-foreground">{page}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= meta.totalPages || isDriversFetching}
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

      {/* Tab 2: Vehicle Fleet */}
      {activeTab === 'vehicles' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Fleet Vehicle Register</CardTitle>
              <select
                value={vehicleStatusFilter}
                onChange={(e) => {
                  setVehicleStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
              >
                <option value="all">All Vehicle States</option>
                <option value="ACTIVE">Active</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="INACTIVE">Inactive</option>
                <option value="RETIRED">Retired</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Plate & Type</th>
                    <th className="px-6 py-3">Make / Model</th>
                    <th className="px-6 py-3">Capacity</th>
                    <th className="px-6 py-3">Owner User</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isVehiclesLoading ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : vehicles.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <Truck className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm">No vehicles found in fleet.</p>
                      </td>
                    </tr>
                  ) : (
                    vehicles.map((v) => (
                      <tr key={v.id} className="hover:bg-muted/30">
                        <td className="px-6 py-4">
                          <div className="font-semibold text-foreground font-mono">{v.plateNumber}</div>
                          <div className="text-xs text-muted-foreground">{v.vehicleType}</div>
                        </td>
                        <td className="px-6 py-4 text-xs font-medium">
                          {v.brand} {v.model} ({v.year || '2022'})
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {v.capacityKg ? `${v.capacityKg} kg` : '—'} • {v.capacityM3 ? `${v.capacityM3} m³` : '—'}
                        </td>
                        <td className="px-6 py-4 text-xs">
                          {v.ownerUser ? v.ownerUser.fullName : 'Independent Driver'}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              v.status === 'ACTIVE'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : v.status === 'MAINTENANCE'
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                : 'bg-slate-500/10 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span className="capitalize">{v.status}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedVehicle(v);
                              setNewVehicleStatus(v.status);
                            }}
                            className="h-8 px-2 text-xs"
                          >
                            <Wrench className="mr-1 h-3.5 w-3.5" />
                            Update Status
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

      {/* Driver Analytics Modal */}
      {selectedDriverId && (
        <Dialog open={!!selectedDriverId} onOpenChange={() => setSelectedDriverId(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Driver Performance Analytics</DialogTitle>
              <DialogDescription>Driver ID: {selectedDriverId}</DialogDescription>
            </DialogHeader>

            {isAnalyticsLoading ? (
              <div className="space-y-3 py-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : analytics ? (
              <div className="space-y-4 py-2 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border bg-card p-3 text-center">
                    <span className="text-xs text-muted-foreground">Rating Average</span>
                    <div className="mt-1 flex items-center justify-center gap-1 text-xl font-bold text-amber-500">
                      <Star className="h-5 w-5 fill-amber-500" />
                      {analytics.ratingAvg?.toFixed(1) || '5.0'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-3 text-center">
                    <span className="text-xs text-muted-foreground">Acceptance Rate</span>
                    <div className="mt-1 text-xl font-bold text-emerald-500">
                      {analytics.acceptanceRate || 100}%
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-3 text-center">
                    <span className="text-xs text-muted-foreground">Completed Trips</span>
                    <div className="mt-1 text-xl font-bold text-foreground">
                      {analytics.completedTrips}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-3 text-center">
                    <span className="text-xs text-muted-foreground">Cancelled Trips</span>
                    <div className="mt-1 text-xl font-bold text-rose-500">
                      {analytics.cancelledTrips}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Driver Earnings</span>
                    <span className="font-bold text-foreground">{analytics.totalEarnings?.toLocaleString() || 0} ETB</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Active Penalty Balance</span>
                    <span className="font-bold text-rose-500">{analytics.penaltyBalance || 0} ETB</span>
                  </div>
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedDriverId(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Driver Controls / Penalty Modal */}
      {editingDriver && (
        <Dialog open={!!editingDriver} onOpenChange={() => setEditingDriver(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Driver Dispatch & Penalty Controls</DialogTitle>
              <DialogDescription>
                Driver: <span className="font-semibold text-foreground">{editingDriver.user?.fullName}</span>
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                  Matching Engine Eligibility
                </label>
                <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-3">
                  <input
                    type="checkbox"
                    id="eligibilityToggle"
                    checked={editingDriver.isEligibleForMatching}
                    onChange={(e) =>
                      setEditingDriver({
                        ...editingDriver,
                        isEligibleForMatching: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded accent-amber-500"
                  />
                  <label htmlFor="eligibilityToggle" className="text-xs font-medium cursor-pointer">
                    Allow matching engine to assign freight requests to this driver
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                  Penalty Balance (ETB)
                </label>
                <input
                  type="number"
                  value={penaltyInput}
                  onChange={(e) => setPenaltyInput(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-semibold"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Set to 0 to forgive or clear penalty debt.
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingDriver(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  updateDriverMutation.mutate({
                    id: editingDriver.userId,
                    payload: {
                      isEligibleForMatching: editingDriver.isEligibleForMatching,
                      penaltyBalance: penaltyInput,
                    },
                  })
                }
                disabled={updateDriverMutation.isPending}
                className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400"
              >
                {updateDriverMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save Changes'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Vehicle Status Modal */}
      {selectedVehicle && (
        <Dialog open={!!selectedVehicle} onOpenChange={() => setSelectedVehicle(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Update Vehicle Fleet State</DialogTitle>
              <DialogDescription>
                Plate: <span className="font-semibold text-foreground">{selectedVehicle.plateNumber}</span> ({selectedVehicle.brand} {selectedVehicle.model})
              </DialogDescription>
            </DialogHeader>

            <div className="py-4 space-y-2">
              <label className="text-xs font-semibold uppercase text-muted-foreground">Select State</label>
              <select
                value={newVehicleStatus}
                onChange={(e) => setNewVehicleStatus(e.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-medium text-foreground focus:border-amber-500 focus:outline-none"
              >
                <option value="ACTIVE">Active & Available</option>
                <option value="MAINTENANCE">In Maintenance / Inspection</option>
                <option value="INACTIVE">Inactive</option>
                <option value="RETIRED">Retired from Fleet</option>
              </select>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedVehicle(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  updateVehicleMutation.mutate({
                    id: selectedVehicle.id,
                    status: newVehicleStatus,
                  })
                }
                disabled={updateVehicleMutation.isPending}
                className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400"
              >
                {updateVehicleMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Update Vehicle'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
