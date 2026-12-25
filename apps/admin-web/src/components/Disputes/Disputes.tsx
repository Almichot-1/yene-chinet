import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  HelpCircle,
  Loader2,
  User as UserIcon,
  Truck,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import type { DisputeDecision, DisputeItem } from '../../types/admin';
import { apiErrorMessage } from '../../lib/apiError';
import { etbToSantim, santimToEtb } from '../../lib/money';
import {
  COMPLAINANT_FILTERS,
  complainantName,
  complainantPhone,
  complainantRole,
  disputeReasonLabel,
  isPlatformResponsible,
  tripParticipants,
} from '../../lib/disputes';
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

export function Disputes() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [complainantFilter, setComplainantFilter] = useState<string>('all');

  // Modals
  const [selectedDispute, setSelectedDispute] = useState<DisputeItem | null>(null);
  const [resolvingDispute, setResolvingDispute] = useState<DisputeItem | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState<string>('Issue resolved in accordance with platform policies.');
  // Design 5.12 resolution: decision + refund (ETB in the form, santim on the wire).
  const [decision, setDecision] = useState<DisputeDecision>('CLOSE');
  const [refundEtb, setRefundEtb] = useState<string>('');
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Fetch Disputes
  const {
    data: disputesResponse,
    isLoading: isDisputesLoading,
    isFetching: isDisputesFetching,
  } = useQuery({
    queryKey: ['admin-disputes', page, limit, statusFilter, complainantFilter],
    queryFn: () =>
      adminApi.getDisputes({
        page,
        limit,
        status: statusFilter === 'all' ? undefined : statusFilter,
        complainant: complainantFilter === 'all' ? undefined : complainantFilter,
      }),
  });

  const assignMutation = useMutation({
    mutationFn: (id: string) => adminApi.assignDispute(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-disputes'] }),
  });

  const isClosed = (d: DisputeItem) => d.status === 'RESOLVED' || d.status === 'CLOSED';

  // Resolve Dispute Mutation
  const resolveMutation = useMutation({
    mutationFn: ({ id, notes, decision, refundSantim }: { id: string; notes: string; decision: DisputeDecision; refundSantim?: number }) =>
      adminApi.resolveDispute(id, { decision, notes, ...(refundSantim !== undefined ? { refundSantim } : {}) }),
    onError: (err) => setResolveError(apiErrorMessage(err, 'Could not resolve the dispute')),
    onSuccess: () => {
      setResolveError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-disputes'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setResolvingDispute(null);
      setSelectedDispute(null);
    },
  });

  const disputes = disputesResponse?.data || [];
  const meta = disputesResponse?.meta;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Dispute Resolution Center
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage cargo damage claims, shipment delays, payment disputes, and communication logs.
          </p>
        </div>
      </div>

      <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base font-bold">Customer & Driver Dispute Tickets</CardTitle>
            <div className="flex items-center gap-2">
            <select
              value={complainantFilter}
              onChange={(e) => {
                setComplainantFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by complainant"
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
            >
              {COMPLAINANT_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by ticket state"
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Ticket States</option>
              <option value="OPEN">Open / Pending</option>
              <option value="ASSIGNED">Under Investigation</option>
              <option value="ESCALATED">Escalated</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-6 py-3">Dispute ID</th>
                  <th className="px-6 py-3">Opened By</th>
                  <th className="px-6 py-3">Customer</th>
                  <th className="px-6 py-3">Driver</th>
                  <th className="px-6 py-3">Claim Reason</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Created</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y border-border">
                {isDisputesLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td className="px-6 py-4" colSpan={8}>
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ))
                ) : disputes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-muted-foreground">
                      <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500 opacity-80 mb-2" />
                      <p className="text-sm font-medium">No disputes in the queue.</p>
                    </td>
                  </tr>
                ) : (
                  disputes.map((d) => (
                    <tr key={d.id} className="hover:bg-muted/30">
                      <td className="px-6 py-4 font-mono text-xs font-semibold text-foreground">
                        {d.id.slice(0, 8)}...
                      </td>
                      <td className="px-6 py-4">
                        {(() => {
                          const role = complainantRole(d);
                          const openerName = complainantName(d, role);

                          return (
                            <div className="flex flex-col gap-1">
                              <span
                                className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  role === 'driver'
                                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                                    : role === 'customer'
                                    ? 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20'
                                    : 'bg-muted text-muted-foreground border border-border'
                                }`}
                              >
                                {role === 'driver' ? (
                                  <>
                                    <Truck className="h-3 w-3" /> Driver
                                  </>
                                ) : role === 'customer' ? (
                                  <>
                                    <UserIcon className="h-3 w-3" /> Customer
                                  </>
                                ) : (
                                  <>
                                    <HelpCircle className="h-3 w-3" /> Unknown
                                  </>
                                )}
                              </span>
                              <span className="text-xs font-medium text-foreground truncate max-w-[130px]" title={openerName}>
                                {openerName}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-semibold text-foreground text-xs">{d.customer?.fullName || 'Customer'}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">{d.customer?.phone}</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-semibold text-foreground text-xs">{d.driver?.fullName || 'Driver'}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">{d.driver?.phone}</div>
                      </td>
                      <td className="px-6 py-4 text-xs text-foreground max-w-xs truncate">
                        <div className="flex flex-col gap-1">
                          <span className="truncate text-xs font-medium text-foreground">
                            {disputeReasonLabel(d.reason)}
                          </span>
                          {d.description && (
                            <span
                              className="truncate text-[11px] text-muted-foreground"
                              title={d.description}
                            >
                              {d.description}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                            isClosed(d)
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : d.status === 'ASSIGNED' || d.status === 'ESCALATED'
                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs text-muted-foreground">
                        {new Date(d.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedDispute(d)}
                            className="h-8 px-2 text-xs"
                          >
                            <Eye className="mr-1 h-3.5 w-3.5" />
                            Details
                          </Button>
                          {d.status === 'OPEN' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => assignMutation.mutate(d.id)}
                              disabled={assignMutation.isPending}
                              className="h-8 px-2 text-xs"
                            >
                              Investigate
                            </Button>
                          )}
                          {!isClosed(d) && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setResolvingDispute(d);
                                setDecision('CLOSE');
                                setRefundEtb('');
                                setResolveError(null);
                                setResolutionNotes('Issue resolved in accordance with platform policies.');
                              }}
                              className="h-8 px-2 text-xs"
                            >
                              Resolve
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
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border px-6 py-4 text-xs text-muted-foreground">
              <span>
                Showing {disputes.length} of {meta.total} disputes (Page {meta.page} of {meta.totalPages})
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || isDisputesFetching}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="font-semibold text-foreground">{page}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= meta.totalPages || isDisputesFetching}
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

      {/* Dispute Details Modal */}
      {selectedDispute && (
        <Dialog open={!!selectedDispute} onOpenChange={() => setSelectedDispute(null)}>
          <DialogContent className="max-w-lg rounded-2xl">
            <DialogHeader>
              <DialogTitle>Dispute Case #{selectedDispute.id.slice(0, 8)}</DialogTitle>
              <DialogDescription>Status: <span className="capitalize font-semibold text-foreground">{selectedDispute.status}</span></DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-sm">
              {(() => {
                const role = complainantRole(selectedDispute);
                const participants = tripParticipants(selectedDispute);

                // With no reliable opener the complainant cannot be named, so it
                // is labelled plainly rather than guessed at.
                const complainantLabel =
                  role === 'unknown'
                    ? 'Reported By'
                    : role === 'driver'
                    ? 'Reported By (Driver)'
                    : 'Reported By (Customer)';

                return (
                  <>
                    <div className="rounded-xl border border-border bg-muted/40 p-3">
                      <span className="text-muted-foreground font-medium">{complainantLabel}</span>
                      <p className="mt-1 font-semibold text-foreground">
                        {complainantName(selectedDispute, role)}
                      </p>
                      <p className="text-muted-foreground">{complainantPhone(selectedDispute, role) || '—'}</p>
                    </div>

                    {isPlatformResponsible(selectedDispute) && (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                        <span className="font-semibold text-foreground">Responsible Party</span>
                        <p className="mt-1 font-semibold text-foreground">YENE-CHINET Platform</p>
                        <p className="text-muted-foreground mt-1">
                          A driver&apos;s fare is credited from the platform-held balance, so the platform owes
                          this money. The customer is a party on the trip, not the debtor.
                        </p>
                      </div>
                    )}

                    {participants.length > 0 && (
                      <div className="rounded-xl border border-border bg-muted/40 p-3">
                        <span className="text-muted-foreground font-medium">Trip Participants</span>
                        <div className="mt-2 space-y-2">
                          {participants.map((party) => (
                            <div key={party.label} className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-muted-foreground text-xs">{party.label}</p>
                                <p className="font-semibold text-foreground truncate">{party.name}</p>
                              </div>
                              <a
                                href={`tel:${party.phone}`}
                                className="text-primary inline-flex shrink-0 items-center gap-1 text-xs font-medium hover:underline"
                              >
                                {party.phone}
                              </a>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              <div className="rounded-xl border border-border bg-card p-3 text-xs space-y-1">
                <span className="font-semibold text-foreground">Claim Category:</span>
                <p className="text-muted-foreground text-sm">
                  {disputeReasonLabel(selectedDispute.reason)}
                </p>
              </div>

              {selectedDispute.description && (
                <div className="rounded-xl border border-border bg-card p-3 text-xs space-y-1">
                  <span className="font-semibold text-foreground">Detailed Claim:</span>
                  <p className="whitespace-pre-wrap text-muted-foreground text-sm">
                    {selectedDispute.description}
                  </p>
                </div>
              )}

              {selectedDispute.resolutionNotes && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs space-y-1">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">Resolution Notes:</span>
                  <p className="text-muted-foreground">{selectedDispute.resolutionNotes}</p>
                  {selectedDispute.resolvedAt && (
                    <p className="text-[11px] text-muted-foreground/80 pt-1">
                      Resolved on: {new Date(selectedDispute.resolvedAt).toLocaleString()}
                    </p>
                  )}
                </div>
              )}
            </div>

            <DialogFooter className="gap-2">
              {!isClosed(selectedDispute) && (
                <Button
                  onClick={() => {
                    setResolvingDispute(selectedDispute);
                    setSelectedDispute(null);
                  }}
                  className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Resolve Dispute
                </Button>
              )}
              <Button variant="outline" onClick={() => setSelectedDispute(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Resolution Notes Modal */}
      {resolvingDispute && (
        <Dialog open={!!resolvingDispute} onOpenChange={() => setResolvingDispute(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Complete Dispute Resolution</DialogTitle>
              <DialogDescription>
                Record final resolution notes and conclude ticket.
              </DialogDescription>
            </DialogHeader>

            <div className="py-4 space-y-2">
              <label className="text-xs font-semibold uppercase text-muted-foreground">Decision</label>
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value as DisputeDecision)}
                aria-label="Resolution decision"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium"
              >
                <option value="CLOSE">Close (no money movement)</option>
                <option value="PAY_DRIVER">Pay driver (release the held earning)</option>
                <option value="REFUND_CUSTOMER">Refund customer (full)</option>
                <option value="PARTIAL">Partial refund</option>
              </select>
              {(decision === 'REFUND_CUSTOMER' || decision === 'PARTIAL') && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold uppercase text-muted-foreground">
                    Refund amount (ETB){decision === 'REFUND_CUSTOMER' ? ' — leave empty for the full order total' : ''}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={refundEtb}
                    onChange={(e) => setRefundEtb(e.target.value)}
                    placeholder={resolvingDispute.orderTotalSantim ? `Order total ${santimToEtb(resolvingDispute.orderTotalSantim).toFixed(2)}` : '0.00'}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
                  />
                </div>
              )}
              {resolveError && <p className="text-xs text-rose-500">{resolveError}</p>}
              <label className="text-xs font-semibold uppercase text-muted-foreground">
                Resolution Notes & Terms
              </label>
              <textarea
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                className="w-full h-24 rounded-xl border border-border bg-background p-3 text-xs focus:border-amber-500 focus:outline-none"
                placeholder="Detail resolution outcome (e.g. compensation granted, driver warned, mutual agreement)..."
                required
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setResolvingDispute(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  resolveMutation.mutate({
                    id: resolvingDispute.id,
                    notes: resolutionNotes,
                    decision,
                    refundSantim:
                      (decision === 'REFUND_CUSTOMER' || decision === 'PARTIAL') && refundEtb !== ''
                        ? etbToSantim(refundEtb)
                        : undefined,
                  })
                }
                disabled={resolveMutation.isPending}
                className="bg-emerald-600 font-semibold text-white hover:bg-emerald-500"
              >
                {resolveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Resolve Dispute'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
