import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, User, Truck, Eye, Loader2 } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import type { KycCaseItem, KycCaseStatus, KycCaseType } from '../../types/admin';
import { apiErrorMessage } from '../../lib/apiError';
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

/**
 * KYC verification hub (design 5.5, supply-service module `kyc`).
 * Decisions are made on KYC cases, not on single documents. Case states:
 * SUBMITTED -> UNDER_REVIEW -> APPROVED | REJECTED | INFO_REQUESTED. Opening a case
 * moves it to UNDER_REVIEW; files are short-lived signed URLs.
 */

const PERSON_TYPES: KycCaseType[] = ['DRIVER_IDENTITY', 'DRIVER_LICENSE', 'AGENT_IDENTITY'];
const ASSET_TYPES: KycCaseType[] = ['VEHICLE_REGISTRATION', 'VEHICLE_INSURANCE', 'FLEET_ORG'];
const OPEN_STATES: KycCaseStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED'];

type StatusFilter = 'OPEN' | KycCaseStatus | 'all';

const formatType = (t?: string | null) => String(t || 'Document').replace(/_/g, ' ').toLowerCase();

const statusClass = (status: string) =>
  status === 'APPROVED'
    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
    : status === 'REJECTED'
      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
      : status === 'INFO_REQUESTED'
        ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
        : 'bg-amber-500/10 text-amber-600 dark:text-amber-400';

function StatusSelect({ value, onChange }: { value: StatusFilter; onChange: (v: StatusFilter) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as StatusFilter)}
      aria-label="Filter KYC cases by status"
      className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
    >
      <option value="OPEN">Pending Review</option>
      <option value="SUBMITTED">Submitted</option>
      <option value="UNDER_REVIEW">Under Review</option>
      <option value="INFO_REQUESTED">Info Requested</option>
      <option value="APPROVED">Approved</option>
      <option value="REJECTED">Rejected</option>
      <option value="all">All Cases</option>
    </select>
  );
}

export function Verification() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'userDocs' | 'vehicleDocs'>('userDocs');
  const [personStatus, setPersonStatus] = useState<StatusFilter>('OPEN');
  const [assetStatus, setAssetStatus] = useState<StatusFilter>('OPEN');

  const [reviewCaseId, setReviewCaseId] = useState<string | null>(null);
  const [reasonCode, setReasonCode] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);

  const listStatus = (f: StatusFilter) => (f === 'all' || f === 'OPEN' ? undefined : f);

  const { data: casesResponse, isLoading } = useQuery({
    queryKey: ['admin-kyc-cases', activeTab === 'userDocs' ? personStatus : assetStatus],
    queryFn: () =>
      adminApi.getKycCases({ status: listStatus(activeTab === 'userDocs' ? personStatus : assetStatus), limit: 100 }),
  });

  const { data: reasonsResponse } = useQuery({
    queryKey: ['admin-kyc-reasons'],
    queryFn: () => adminApi.getKycRejectionReasons(),
    staleTime: 5 * 60_000,
  });

  const { data: caseDetailResponse, isLoading: isDetailLoading } = useQuery({
    queryKey: ['admin-kyc-case', reviewCaseId],
    queryFn: () => adminApi.getKycCase(reviewCaseId!),
    enabled: !!reviewCaseId,
  });

  const allCases: KycCaseItem[] = casesResponse?.data || [];
  const byTab = (types: KycCaseType[], filter: StatusFilter) =>
    allCases.filter((c) => types.includes(c.type) && (filter !== 'OPEN' || OPEN_STATES.includes(c.status)));
  const personCases = useMemo(() => byTab(PERSON_TYPES, personStatus), [allCases, personStatus]);
  const assetCases = useMemo(() => byTab(ASSET_TYPES, assetStatus), [allCases, assetStatus]);

  const detail = caseDetailResponse?.data;
  const reasons = reasonsResponse?.data || [];

  const closeReview = () => {
    setReviewCaseId(null);
    setReasonCode('');
    setNotes('');
    setExpiryDate('');
    setActionError(null);
  };

  const onDone = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-kyc-cases'] });
    queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    closeReview();
  };

  const decideMutation = useMutation({
    mutationFn: async (action: 'approve' | 'reject' | 'request_info') => {
      if (!reviewCaseId) throw new Error('No case selected');
      if (action === 'approve') {
        return adminApi.approveKycCase(reviewCaseId, {
          notes: notes || undefined,
          expiresAt: expiryDate ? new Date(expiryDate).toISOString() : undefined,
        });
      }
      if (action === 'reject') {
        if (!reasonCode) throw new Error('Choose a rejection reason');
        return adminApi.rejectKycCase(reviewCaseId, { reasonCode, notes: notes || undefined });
      }
      if (!reasonCode && !notes) throw new Error('Add a reason or a note describing the missing document');
      return adminApi.requestKycInfo(reviewCaseId, { reasonCode: reasonCode || undefined, notes: notes || undefined });
    },
    onSuccess: onDone,
    onError: (err) => setActionError(apiErrorMessage(err, 'Action failed')),
  });

  const openCount = (types: KycCaseType[]) => allCases.filter((c) => types.includes(c.type) && OPEN_STATES.includes(c.status)).length;
  const isDecided = detail ? detail.status === 'APPROVED' || detail.status === 'REJECTED' : true;

  const renderTable = (cases: KycCaseItem[], kind: 'person' | 'asset') => (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <tr>
            <th className="px-6 py-3">{kind === 'person' ? 'Applicant / Driver' : 'Owner / Vehicle'}</th>
            <th className="px-6 py-3">Case Type</th>
            <th className="px-6 py-3">Status</th>
            <th className="px-6 py-3">Last Decision</th>
            <th className="px-6 py-3">Submitted</th>
            <th className="px-6 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y border-border">
          {isLoading ? (
            <tr>
              <td colSpan={6} className="px-6 py-8">
                <Skeleton className="h-6 w-full" />
              </td>
            </tr>
          ) : cases.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500 opacity-80" />
                <p className="text-sm font-medium">No KYC cases in this queue.</p>
              </td>
            </tr>
          ) : (
            cases.map((c) => (
              <tr key={c.id} className="hover:bg-muted/30">
                <td className="px-6 py-4">
                  <div className="font-semibold text-foreground">{c.ownerName || c.ownerType}</div>
                  <div className="font-mono text-xs text-muted-foreground">{c.vehicleId ? `Vehicle ${c.vehicleId.slice(0, 8)}` : c.ownerId.slice(0, 8)}</div>
                </td>
                <td className="px-6 py-4 font-medium capitalize">
                  <span>{formatType(c.type)}</span>
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {c.documents?.length ?? 0} files
                  </span>
                </td>
                <td className="px-6 py-4">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${statusClass(c.status)}`}>
                    {formatType(c.status)}
                  </span>
                </td>
                <td className="max-w-[220px] px-6 py-4 text-xs text-muted-foreground">
                  {c.lastDecision ? `${formatType(c.lastDecision.decision)}${c.lastDecision.reasonCode ? ` — ${c.lastDecision.reasonCode}` : ''}` : '—'}
                </td>
                <td className="px-6 py-4 text-xs text-muted-foreground">
                  {new Date(c.submittedAt || c.createdAt).toLocaleDateString()}
                  {typeof c.ageHours === 'number' && <span className="ml-1 opacity-70">({c.ageHours} h)</span>}
                </td>
                <td className="px-6 py-4 text-right">
                  <Button variant="outline" size="sm" onClick={() => setReviewCaseId(c.id)} className="h-8 px-2.5 text-xs">
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    Review
                  </Button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">KYC & Document Verification Hub</h1>
          <p className="text-sm text-muted-foreground">
            Review KYC cases for driver identity, driving licenses, agents, vehicle registration and insurance.
          </p>
        </div>
      </div>

      <div className="flex border-b border-border">
        <button
          onClick={() => setActiveTab('userDocs')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'userDocs' ? 'border-amber-500 text-amber-600 dark:text-amber-400' : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <User className="h-4 w-4" />
          <span>Driver & Agent Identity</span>
          {openCount(PERSON_TYPES) > 0 && (
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400">{openCount(PERSON_TYPES)} pending</span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('vehicleDocs')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'vehicleDocs' ? 'border-amber-500 text-amber-600 dark:text-amber-400' : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Truck className="h-4 w-4" />
          <span>Vehicle Registration & Insurance</span>
          {openCount(ASSET_TYPES) > 0 && (
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400">{openCount(ASSET_TYPES)} pending</span>
          )}
        </button>
      </div>

      {activeTab === 'userDocs' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Identity KYC Queue</CardTitle>
              <StatusSelect value={personStatus} onChange={setPersonStatus} />
            </div>
          </CardHeader>
          <CardContent className="p-0">{renderTable(personCases, 'person')}</CardContent>
        </Card>
      )}

      {activeTab === 'vehicleDocs' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Vehicle & Organization KYC Queue</CardTitle>
              <StatusSelect value={assetStatus} onChange={setAssetStatus} />
            </div>
          </CardHeader>
          <CardContent className="p-0">{renderTable(assetCases, 'asset')}</CardContent>
        </Card>
      )}

      {reviewCaseId && (
        <Dialog open={!!reviewCaseId} onOpenChange={closeReview}>
          <DialogContent className="max-w-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle>Review KYC Case</DialogTitle>
              <DialogDescription>
                {detail ? (
                  <>
                    Type: <span className="font-semibold capitalize text-foreground">{formatType(detail.type)}</span> · Status:{' '}
                    <span className="font-semibold capitalize text-foreground">{formatType(detail.status)}</span>
                  </>
                ) : (
                  'Loading case…'
                )}
              </DialogDescription>
            </DialogHeader>

            {isDetailLoading || !detail ? (
              <div className="py-6">
                <Skeleton className="h-24 w-full" />
              </div>
            ) : (
              <div className="space-y-4 py-2 text-sm">
                <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-3 text-xs">
                  <p>
                    <span className="text-muted-foreground">Owner:</span>{' '}
                    <strong className="text-foreground">{detail.owner?.fullName || detail.ownerName || detail.ownerType}</strong>
                  </p>
                  {detail.owner?.nationalIdNumber && <p><span className="text-muted-foreground">National ID:</span> {detail.owner.nationalIdNumber}</p>}
                  {detail.owner?.licenseNumber && <p><span className="text-muted-foreground">License:</span> {detail.owner.licenseNumber}</p>}
                  {detail.vehicle && (
                    <p>
                      <span className="text-muted-foreground">Vehicle:</span> <span className="font-mono">{detail.vehicle.plateNumber}</span> {detail.vehicle.brand} {detail.vehicle.model}
                    </p>
                  )}
                </div>

                <div className="space-y-3 rounded-xl border border-border bg-slate-950 p-4 text-center">
                  {detail.files?.length ? (
                    detail.files.map((f) => (
                      <div key={f.id} className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          {formatType(f.type)} {f.side ? `· ${f.side}` : ''}
                        </p>
                        <img
                          src={f.url}
                          alt={`${formatType(f.type)} preview`}
                          className="mx-auto max-h-48 rounded-lg object-contain"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                        <a href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-amber-500 hover:underline">
                          <ExternalLink className="h-3.5 w-3.5" /> Open file (link expires soon)
                        </a>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No files attached to this case.</p>
                  )}
                </div>

                {!isDecided && (
                  <>
                    {detail.type === 'VEHICLE_INSURANCE' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Insurance expiry date</label>
                        <input
                          type="date"
                          value={expiryDate}
                          onChange={(e) => setExpiryDate(e.target.value)}
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium"
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Reason (reject / request info)</label>
                        <select
                          value={reasonCode}
                          onChange={(e) => setReasonCode(e.target.value)}
                          aria-label="Rejection reason"
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
                        >
                          <option value="">Select a reason…</option>
                          {reasons.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Notes</label>
                        <input
                          type="text"
                          placeholder="e.g. Blurry photo, expired license"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}
                {actionError && <p className="text-xs text-rose-500">{actionError}</p>}
              </div>
            )}

            <DialogFooter className="gap-2">
              {!isDecided && detail && (
                <>
                  <Button variant="destructive" onClick={() => decideMutation.mutate('reject')} disabled={decideMutation.isPending}>
                    Reject
                  </Button>
                  <Button variant="outline" onClick={() => decideMutation.mutate('request_info')} disabled={decideMutation.isPending}>
                    Request Info
                  </Button>
                  <Button
                    onClick={() => decideMutation.mutate('approve')}
                    disabled={decideMutation.isPending}
                    className="bg-emerald-600 font-semibold text-white hover:bg-emerald-500"
                  >
                    {decideMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Approve & Verify'}
                  </Button>
                </>
              )}
              {isDecided && (
                <Button variant="outline" onClick={closeReview}>
                  Close
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
