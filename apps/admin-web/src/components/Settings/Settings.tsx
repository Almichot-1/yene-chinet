import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  History,
  Download,
  CheckCircle2,
  Save,
  Send,
  Loader2,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  Shield,
  Sliders,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import type { SystemSettings } from '../../types/admin';
import { useAuthStore } from '../../store/authStore';
import { apiErrorMessage } from '../../lib/apiError';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';

export function Settings() {
  const queryClient = useQueryClient();
  // Settings changes are Super Admin only (design 5.12, audited).
  const isSuperAdmin = useAuthStore((st) => st.user?.role === 'SUPER_ADMIN');
  const [activeTab, setActiveTab] = useState<'configs' | 'broadcast' | 'audit' | 'exports'>('configs');

  // Config Form State
  const [formData, setFormData] = useState<SystemSettings>({
    platformServiceFeePercentage: 10,
    maxMatchingRadiusKm: 25,
    baseFare: 150,
    perKmRate: 35,
    driverCancellationPenalty: 50,
    otpExpiryMinutes: 5,
  });
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Broadcast State
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastRole, setBroadcastRole] = useState<'all' | 'driver' | 'customer'>('all');
  const [broadcastSuccess, setBroadcastSuccess] = useState(false);

  // Audit Logs State
  const [auditPage, setAuditPage] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');

  // Fetch Settings
  const { data: settingsResponse, isLoading: isSettingsLoading } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => adminApi.getSettings(),
  });

  // Fetch Audit Logs
  const { data: auditResponse, isLoading: isAuditLoading, isFetching: isAuditFetching } = useQuery({
    queryKey: ['admin-audit-logs', auditPage, auditActionFilter],
    queryFn: () =>
      adminApi.getAuditLogs({
        page: auditPage,
        limit: 10,
        action: auditActionFilter === 'all' ? undefined : auditActionFilter,
      }),
    enabled: activeTab === 'audit',
  });

  useEffect(() => {
    if (settingsResponse?.data) {
      setFormData(settingsResponse.data);
    }
  }, [settingsResponse]);

  // Update Settings Mutation
  const updateSettingsMutation = useMutation({
    mutationFn: (payload: Partial<SystemSettings>) => adminApi.updateSettings(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
  });

  // Broadcast Notification Mutation
  const broadcastMutation = useMutation({
    mutationFn: (payload: { title: string; body: string; role?: string }) =>
      adminApi.sendNotification(payload),
    onSuccess: () => {
      setBroadcastSuccess(true);
      setBroadcastTitle('');
      setBroadcastBody('');
      setTimeout(() => setBroadcastSuccess(false), 3000);
    },
  });

  const auditLogs = auditResponse?.data || [];
  const auditMeta = auditResponse?.meta;

  const handleSaveSettings = () => {
    const payload: Partial<SystemSettings> = { ...formData };
    delete payload.baseFare;
    delete payload.perKmRate;
    delete payload.featureFlags;
    updateSettingsMutation.mutate(payload);
  };

  const handleDownloadExport = (entity: string) => {
    const token = localStorage.getItem('admin_access_token');
    const url = adminApi.getExportUrl(entity, 'csv');
    // Fetch and trigger download
    fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error?.message || `Export failed (${res.status})`);
        }
        return res.blob();
      })
      .then((blob) => {
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = `yenechinet_${entity}_export_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      })
      .catch((err: Error) => window.alert(err.message));
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            System Settings & Administration
          </h1>
          <p className="text-sm text-muted-foreground">
            Configure dynamic platform variables, broadcast notifications, review audit logs, and export CSV reports.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        <button
          onClick={() => setActiveTab('configs')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'configs'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sliders className="h-4 w-4" />
          <span>System Parameters</span>
        </button>

        <button
          onClick={() => setActiveTab('broadcast')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'broadcast'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Bell className="h-4 w-4" />
          <span>Broadcast Push</span>
        </button>

        <button
          onClick={() => setActiveTab('audit')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'audit'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <History className="h-4 w-4" />
          <span>Admin Audit Trail</span>
        </button>

        <button
          onClick={() => setActiveTab('exports')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'exports'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Download className="h-4 w-4" />
          <span>Data Exports</span>
        </button>
      </div>

      {/* Tab 1: System Parameters */}
      {activeTab === 'configs' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm max-w-3xl">
          <CardHeader>
            <CardTitle className="text-base font-bold">Dynamic Platform Variables</CardTitle>
            <CardDescription>
              Adjust fare computation, commission splits, matching engine distance, and cancellation fees without code deployments.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            {isSettingsLoading ? (
              <div className="space-y-4 py-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                      Platform Service Fee (%)
                    </label>
                    <input
                      type="number"
                      value={formData.platformServiceFeePercentage}
                      onChange={(e) =>
                        setFormData({ ...formData, platformServiceFeePercentage: Number(e.target.value) })
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                      step="0.1"
                      min="0"
                      max="100"
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">Commission deducted from total fare</p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                      Max Matching Radius (KM)
                    </label>
                    <input
                      type="number"
                      value={formData.maxMatchingRadiusKm}
                      onChange={(e) =>
                        setFormData({ ...formData, maxMatchingRadiusKm: Number(e.target.value) })
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                      min="1"
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">Radius for finding candidate drivers</p>
                  </div>

                  <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Fare configuration moved
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Base fare, minimum fare, and per-km rates are now managed per vehicle
                      category in the Pricing console. The legacy fields below are deprecated
                      and no longer saved.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                      Driver Cancellation Penalty (ETB)
                    </label>
                    <input
                      type="number"
                      value={formData.driverCancellationPenalty}
                      onChange={(e) =>
                        setFormData({ ...formData, driverCancellationPenalty: Number(e.target.value) })
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                      min="0"
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">Charged to driver on unexcused job cancel</p>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                      OTP Expiry (Minutes)
                    </label>
                    <input
                      type="number"
                      value={formData.otpExpiryMinutes}
                      onChange={(e) =>
                        setFormData({ ...formData, otpExpiryMinutes: Number(e.target.value) })
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                      min="1"
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">SMS verification code validity duration</p>
                  </div>
                </div>

                {!isSuperAdmin && (
                  <p className="text-[11px] text-muted-foreground">Only a Super Admin can change platform settings.</p>
                )}
                {updateSettingsMutation.isError && (
                  <p className="text-xs text-rose-500">{apiErrorMessage(updateSettingsMutation.error, 'Could not save settings')}</p>
                )}
                <div className="flex items-center gap-3 pt-2">
                  <Button
                    onClick={handleSaveSettings}
                    disabled={updateSettingsMutation.isPending || !isSuperAdmin}
                    className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400 gap-2"
                  >
                    {updateSettingsMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save Platform Settings
                  </Button>

                  {saveSuccess && (
                    <span className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" /> Settings updated successfully
                    </span>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab 2: Broadcast Notification */}
      {activeTab === 'broadcast' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm max-w-2xl">
          <CardHeader>
            <CardTitle className="text-base font-bold">Push Broadcast Notification</CardTitle>
            <CardDescription>
              Deliver real-time in-app alerts and mobile push notifications to drivers and shippers.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Target Audience</label>
              <select
                value={broadcastRole}
                onChange={(e) => setBroadcastRole(e.target.value as any)}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
              >
                <option value="all">Broadcast to Everyone (All Users)</option>
                <option value="driver">All Verified Drivers</option>
                <option value="customer">All Customers / Shippers</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Notification Title</label>
              <input
                type="text"
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="e.g. Holiday Schedule Notice / System Maintenance"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs focus:border-amber-500 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Message Body</label>
              <textarea
                value={broadcastBody}
                onChange={(e) => setBroadcastBody(e.target.value)}
                placeholder="Type push message details..."
                className="h-24 w-full rounded-xl border border-border bg-background p-3 text-xs focus:border-amber-500 focus:outline-none"
                required
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <Button
                onClick={() =>
                  broadcastMutation.mutate({
                    title: broadcastTitle,
                    body: broadcastBody,
                    role: broadcastRole === 'all' ? undefined : broadcastRole,
                  })
                }
                disabled={!broadcastTitle.trim() || !broadcastBody.trim() || broadcastMutation.isPending}
                className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400 gap-2"
              >
                {broadcastMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Broadcast Push Notification
              </Button>

              {broadcastSuccess && (
                <span className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" /> Notification broadcasted!
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tab 3: Admin Audit Trail */}
      {activeTab === 'audit' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Immutable Admin Action Audit Log</CardTitle>
              <select
                value={auditActionFilter}
                onChange={(e) => {
                  setAuditActionFilter(e.target.value);
                  setAuditPage(1);
                }}
                className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
              >
                <option value="all">All Admin Actions</option>
                <option value="SETTINGS_UPDATED">Settings Changes</option>
                <option value="DISPUTE_RESOLVED">Dispute Resolutions</option>
                <option value="DISPUTE_ASSIGNED">Dispute Assignments</option>
                <option value="DISPUTE_ESCALATED">Dispute Escalations</option>
                <option value="BROADCAST_SENT">Broadcasts</option>
                <option value="EXPORT_CREATED">Exports</option>
                <option value="identity.user.suspended">User Suspensions (event)</option>
                <option value="identity.roles_changed">Role Changes (event)</option>
                <option value="supply.kyc_approved">KYC Approvals (event)</option>
                <option value="withdrawal.paid">Withdrawal Payouts (event)</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Admin User</th>
                    <th className="px-6 py-3">Action</th>
                    <th className="px-6 py-3">Target Entity</th>
                    <th className="px-6 py-3">Target ID</th>
                    <th className="px-6 py-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border">
                  {isAuditLoading ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                        <Shield className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm">No audit logs found.</p>
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-muted/30">
                        <td className="px-6 py-4">
                          <div className="font-semibold text-foreground text-xs">
                            {log.adminUser?.fullName || 'Admin User'}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono">{log.adminUser?.email}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-mono font-semibold">
                            {log.action}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs font-medium">{log.targetType || '—'}</td>
                        <td className="px-6 py-4 font-mono text-xs text-muted-foreground">
                          {log.targetId ? log.targetId.slice(0, 12) + '...' : '—'}
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {auditMeta && auditMeta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-6 py-4 text-xs text-muted-foreground">
                <span>
                  Showing {auditLogs.length} of {auditMeta.total} entries (Page {auditMeta.page} of {auditMeta.totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={auditPage <= 1 || isAuditFetching}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-foreground">{auditPage}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={auditPage >= auditMeta.totalPages || isAuditFetching}
                    onClick={() => setAuditPage((p) => p + 1)}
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

      {/* Tab 4: Data Exports */}
      {activeTab === 'exports' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { id: 'users', title: 'User Accounts Directory', desc: 'All customers, drivers, and admin accounts.' },
            { id: 'drivers', title: 'Driver Fleet Roster', desc: 'Driver profiles, ratings, vehicle info, and balances.' },
            { id: 'requests', title: 'Freight Shipment Requests', desc: 'All freight bookings, pickup/dropoff, and pricing.' },
            { id: 'trips', title: 'Trips & Dispatch History', desc: 'Completed and in-transit delivery tracking records.' },
            { id: 'transactions', title: 'Financial Ledger & Transactions', desc: 'Complete financial ledger of credits, debits, and payouts.' },
          ].map((item) => (
            <Card key={item.id} className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm flex flex-col justify-between">
              <CardHeader>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-amber-500" />
                  {item.title}
                </CardTitle>
                <CardDescription className="text-xs">{item.desc}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  onClick={() => handleDownloadExport(item.id)}
                  variant="outline"
                  size="sm"
                  className="w-full gap-2 rounded-xl text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" /> Download CSV Export
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
