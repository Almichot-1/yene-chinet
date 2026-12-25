import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Users,
  Search,
  Building2,
  Briefcase,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Package,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import type { UserItem } from '../../types/admin';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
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

export function UserManagement() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'users' | 'orgs' | 'companies'>('users');

  // Filter & pagination states
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Modals
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [statusChangeUser, setStatusChangeUser] = useState<UserItem | null>(null);
  const [newStatus, setNewStatus] = useState<string>('ACTIVE');
  const [viewCustomerRequestsId, setViewCustomerRequestsId] = useState<string | null>(null);

  // Fetch Users
  const {
    data: usersResponse,
    isLoading: isUsersLoading,
    isFetching: isUsersFetching,
  } = useQuery({
    queryKey: ['admin-users', page, limit, roleFilter, statusFilter, search],
    queryFn: () =>
      adminApi.getUsers({
        page,
        limit,
        role: roleFilter === 'all' ? undefined : roleFilter,
        status: statusFilter === 'all' ? undefined : statusFilter,
        search: search.trim() || undefined,
      }),
    enabled: activeTab === 'users',
  });

  // Fetch Organizations
  const {
    data: orgsResponse,
    isLoading: isOrgsLoading,
  } = useQuery({
    queryKey: ['admin-orgs', page, limit],
    queryFn: () => adminApi.getOrganizations({ page, limit }),
    enabled: activeTab === 'orgs',
  });

  // Fetch Companies
  const {
    data: companiesResponse,
    isLoading: isCompaniesLoading,
  } = useQuery({
    queryKey: ['admin-companies', page, limit],
    queryFn: () => adminApi.getCompanies({ page, limit }),
    enabled: activeTab === 'companies',
  });

  // Fetch User Details for modal
  const {
    data: userDetailResponse,
    isLoading: isDetailLoading,
  } = useQuery({
    queryKey: ['admin-user-detail', selectedUserId],
    queryFn: () => adminApi.getUserById(selectedUserId!),
    enabled: !!selectedUserId,
  });

  // Fetch Customer Order History
  const {
    data: customerRequestsResponse,
    isLoading: isCustomerRequestsLoading,
  } = useQuery({
    queryKey: ['admin-customer-requests', viewCustomerRequestsId],
    queryFn: () => adminApi.getCustomerRequests(viewCustomerRequestsId!),
    enabled: !!viewCustomerRequestsId,
  });

  // Status mutation
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      adminApi.updateUserStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-detail'] });
      setStatusChangeUser(null);
    },
  });

  const handleUpdateStatus = () => {
    if (statusChangeUser) {
      statusMutation.mutate({ id: statusChangeUser.id, status: newStatus });
    }
  };

  const users = usersResponse?.data || [];
  const meta = usersResponse?.meta;
  const orgs = orgsResponse?.data || [];
  const companies = companiesResponse?.data || [];
  const userDetail = userDetailResponse?.data;
  const customerRequests = customerRequestsResponse?.data || [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            User & Organization Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage user accounts, corporate carriers, fleet owners, and enterprise clients.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        <button
          onClick={() => {
            setActiveTab('users');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'users'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>User Directory</span>
          {meta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {meta.total}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab('orgs');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'orgs'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Fleet Organizations</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('companies');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'companies'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Briefcase className="h-4 w-4" />
          <span>Enterprise Companies</span>
        </button>
      </div>

      {/* Main Tab 1: Users Directory */}
      {activeTab === 'users' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* Search Bar */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search by name, phone, or email..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-4 text-sm text-foreground placeholder-muted-foreground focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">All Roles</option>
                  <option value="CUSTOMER">Customers</option>
                  <option value="DRIVER">Drivers</option>
                  <option value="AGENT">Field Agents</option>
                  <option value="FLEET_OWNER">Fleet Owners</option>
                  <option value="ADMIN">Admins</option>
                  <option value="SUPER_ADMIN">Super Admins</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="PENDING">Pending</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">User</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Phone</th>
                    <th className="px-6 py-3">Wallet</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Joined</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isUsersLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        <td className="px-6 py-4" colSpan={7}>
                          <Skeleton className="h-6 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-muted-foreground">
                        <Users className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm font-medium">No users found matching query</p>
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/10 font-bold text-amber-600 dark:text-amber-400">
                              {u.fullName?.charAt(0) || u.email?.charAt(0) || 'U'}
                            </div>
                            <div>
                              <div className="font-semibold text-foreground">{u.fullName || 'No Name'}</div>
                              <div className="text-xs text-muted-foreground">{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                              u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'
                                ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400'
                                : u.role === 'DRIVER'
                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                : 'bg-slate-500/10 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-muted-foreground font-mono text-xs">{u.phone || '—'}</td>
                        <td className="px-6 py-4">
                          <span className="font-medium text-foreground">
                            {u.walletAccount ? `${u.walletAccount.balance.toLocaleString()} ${u.walletAccount.currency}` : '0 ETB'}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              u.status === 'ACTIVE'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : u.status === 'SUSPENDED'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : u.status === 'REJECTED'
                                ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {u.status === 'ACTIVE' && <CheckCircle2 className="h-3 w-3" />}
                            {u.status === 'SUSPENDED' && <XCircle className="h-3 w-3" />}
                            {u.status === 'PENDING' && <Clock className="h-3 w-3" />}
                            <span className="capitalize">{u.status}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelectedUserId(u.id)}
                              className="h-8 px-2 text-xs"
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" />
                              View
                            </Button>
                            {u.role === 'CUSTOMER' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setViewCustomerRequestsId(u.id)}
                                className="h-8 px-2 text-xs"
                              >
                                <Package className="mr-1 h-3.5 w-3.5" />
                                Orders
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setStatusChangeUser(u);
                                setNewStatus(u.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED');
                              }}
                              className="h-8 px-2 text-xs"
                            >
                              {u.status === 'SUSPENDED' ? 'Activate' : 'Suspend'}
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
                  Showing {users.length} of {meta.total} accounts (Page {meta.page} of {meta.totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isUsersFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-foreground">{page}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= meta.totalPages || isUsersFetching}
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

      {/* Main Tab 2: Organizations */}
      {activeTab === 'orgs' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="text-base font-bold">Fleet Organizations & Carrier Companies</CardTitle>
            <CardDescription>Commercial registration and managed truck fleet pools</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Organization</th>
                    <th className="px-6 py-3">Registration #</th>
                    <th className="px-6 py-3">Contact</th>
                    <th className="px-6 py-3">Fleet Size</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isOrgsLoading ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : orgs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <Building2 className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm">No fleet organizations registered yet.</p>
                      </td>
                    </tr>
                  ) : (
                    orgs.map((org) => (
                      <tr key={org.id} className="hover:bg-muted/30">
                        <td className="px-6 py-4 font-semibold text-foreground">{org.name}</td>
                        <td className="px-6 py-4 font-mono text-xs text-muted-foreground">
                          {org.commercialRegistrationNumber || '—'}
                        </td>
                        <td className="px-6 py-4 text-xs">
                          <div>{org.contactPhone || '—'}</div>
                          <div className="text-muted-foreground">{org.contactEmail || ''}</div>
                        </td>
                        <td className="px-6 py-4 text-xs">
                          <span className="font-semibold text-foreground">
                            {org.vehicles?.length || org._count?.vehicles || 0}
                          </span>{' '}
                          trucks •{' '}
                          <span className="font-semibold text-foreground">
                            {org.drivers?.length || org._count?.drivers || 0}
                          </span>{' '}
                          drivers
                        </td>
                        <td className="px-6 py-4">
                          <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            {org.isVerified ? 'Verified Org' : 'Active'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {new Date(org.createdAt).toLocaleDateString()}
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

      {/* Main Tab 3: Companies */}
      {activeTab === 'companies' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="text-base font-bold">Enterprise Client Profiles</CardTitle>
            <CardDescription>B2B commercial shippers and regular freight customers</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Company Name</th>
                    <th className="px-6 py-3">Sector</th>
                    <th className="px-6 py-3">Tax / TIN #</th>
                    <th className="px-6 py-3">Contact Person</th>
                    <th className="px-6 py-3">Contact Phone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isCompaniesLoading ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : companies.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                        <Briefcase className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm">No enterprise company profiles registered.</p>
                      </td>
                    </tr>
                  ) : (
                    companies.map((c) => (
                      <tr key={c.userId} className="hover:bg-muted/30">
                        <td className="px-6 py-4 font-semibold text-foreground">{c.companyName}</td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{c.businessSector || 'General'}</td>
                        <td className="px-6 py-4 font-mono text-xs text-muted-foreground">{c.taxId || '—'}</td>
                        <td className="px-6 py-4 text-xs font-medium text-foreground">{c.contactPersonName || '—'}</td>
                        <td className="px-6 py-4 font-mono text-xs text-muted-foreground">{c.contactPersonPhone || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* User Detail Modal */}
      {selectedUserId && (
        <Dialog open={!!selectedUserId} onOpenChange={() => setSelectedUserId(null)}>
          <DialogContent className="max-w-lg rounded-2xl">
            <DialogHeader>
              <DialogTitle>User Profile Details</DialogTitle>
              <DialogDescription>ID: {selectedUserId}</DialogDescription>
            </DialogHeader>

            {isDetailLoading ? (
              <div className="space-y-3 py-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : userDetail ? (
              <div className="space-y-4 py-2 text-sm">
                <div className="flex items-center gap-3 border-b border-border pb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 font-bold text-amber-600 dark:text-amber-400">
                    {userDetail.fullName?.charAt(0) || 'U'}
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-foreground">{userDetail.fullName}</h3>
                    <p className="text-xs text-muted-foreground">{userDetail.email}</p>
                    <span className="mt-1 inline-flex rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase">
                      {userDetail.role}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-border bg-muted/30 p-3">
                    <span className="text-muted-foreground">Phone</span>
                    <p className="mt-1 font-semibold text-foreground">{userDetail.phone || '—'}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-3">
                    <span className="text-muted-foreground">Account Status</span>
                    <p className="mt-1 font-semibold capitalize text-foreground">{userDetail.status}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-3">
                    <span className="text-muted-foreground">Wallet Balance</span>
                    <p className="mt-1 font-semibold text-foreground">
                      {userDetail.walletAccount
                        ? `${userDetail.walletAccount.balance.toLocaleString()} ${userDetail.walletAccount.currency}`
                        : '0 ETB'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-3">
                    <span className="text-muted-foreground">Registered</span>
                    <p className="mt-1 font-semibold text-foreground">
                      {new Date(userDetail.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                {userDetail.driverProfile && (
                  <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs space-y-1">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">Driver Profile</span>
                    <p>License: {userDetail.driverProfile.licenseNumber || '—'}</p>
                    <p>Approval: {userDetail.driverProfile.approvalStatus}</p>
                    <p>Rating: {userDetail.driverProfile.ratingAvg?.toFixed(1) || '5.0'} ★</p>
                  </div>
                )}
              </div>
            ) : null}

            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedUserId(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Customer Requests Modal */}
      {viewCustomerRequestsId && (
        <Dialog open={!!viewCustomerRequestsId} onOpenChange={() => setViewCustomerRequestsId(null)}>
          <DialogContent className="max-w-2xl rounded-2xl">
            <DialogHeader>
              <DialogTitle>Customer Freight Order History</DialogTitle>
              <DialogDescription>Past and active shipments created by this customer</DialogDescription>
            </DialogHeader>

            {isCustomerRequestsLoading ? (
              <div className="space-y-2 py-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : customerRequests.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground">
                <Package className="mx-auto h-8 w-8 opacity-30 mb-2" />
                <p className="text-sm">No freight requests created by this customer.</p>
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-border">
                {customerRequests.map((req) => (
                  <div key={req.id} className="py-3 text-xs flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-foreground">{req.requestNo}</span>
                      <p className="text-muted-foreground">Cargo: {req.cargoType} • Status: {req.status}</p>
                    </div>
                    <div className="text-right font-medium">
                      {req.totalPrice ? `${req.totalPrice.toLocaleString()} ETB` : '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setViewCustomerRequestsId(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Status Switcher Modal */}
      {statusChangeUser && (
        <Dialog open={!!statusChangeUser} onOpenChange={() => setStatusChangeUser(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Update Account Status</DialogTitle>
              <DialogDescription>
                Change status for <span className="font-semibold text-foreground">{statusChangeUser.fullName}</span> ({statusChangeUser.email})
              </DialogDescription>
            </DialogHeader>

            <div className="py-4 space-y-3">
              <label className="text-xs font-semibold uppercase text-muted-foreground">Select New Status</label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-medium text-foreground focus:border-amber-500 focus:outline-none"
              >
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="PENDING">Pending Review</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setStatusChangeUser(null)}>
                Cancel
              </Button>
              <Button
                onClick={handleUpdateStatus}
                disabled={statusMutation.isPending}
                className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400"
              >
                {statusMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm Status Update'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
