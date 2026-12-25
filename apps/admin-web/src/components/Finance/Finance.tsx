import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Wallet,
  Search,
  CheckCircle2,
  CircleDollarSign,
  PlusCircle,
  MinusCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Building,
  History,
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import { apiErrorMessage } from '../../lib/apiError';
import { adminApi } from '../../services/adminApi';
import type { WalletItem, WithdrawalItem, TransactionItem } from '../../types/admin';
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
import {
  isMobileMoneyPayout,
  payoutMethodLabel,
  payoutReference,
  payoutReferenceLabel,
  payoutReferencePlaceholder,
  payoutAccountSummary,
} from '../../lib/payoutDisplay';

export function Finance() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'wallets' | 'transactions' | 'withdrawals'>('wallets');

  // Pagination & Filters
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [walletSearch, setWalletSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<string>('all');
  const [txCategoryFilter, setTxCategoryFilter] = useState<string>('all');
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<string>('PENDING');

  // User Transaction History Modal
  const [selectedWalletForHistory, setSelectedWalletForHistory] = useState<WalletItem | null>(null);
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | 'credit' | 'debit'>('all');

  // Adjustment Modal
  const [adjustingWallet, setAdjustingWallet] = useState<WalletItem | null>(null);
  const [adjType, setAdjType] = useState<'credit' | 'debit'>('credit');
  const [adjAmount, setAdjAmount] = useState<number>(100);
  const [adjCategory, setAdjCategory] = useState<string>('bonus');
  const [adjDescription, setAdjDescription] = useState<string>('Admin manual adjustment');

  // Withdrawal Process Modal
  const [processingWithdrawal, setProcessingWithdrawal] = useState<WithdrawalItem | null>(null);
  const [bankRef, setBankRef] = useState<string>('');
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [withdrawalError, setWithdrawalError] = useState<string>('');

  // Fetch Wallets
  const {
    data: walletsResponse,
    isLoading: isWalletsLoading,
    isFetching: isWalletsFetching,
  } = useQuery({
    queryKey: ['admin-wallets', page, limit, walletSearch],
    queryFn: () => adminApi.getWallets({ page, limit, search: walletSearch.trim() || undefined }),
    enabled: activeTab === 'wallets',
  });

  // Fetch Specific User Transactions for History Modal
  const {
    data: userTxResponse,
    isLoading: isUserTxLoading,
  } = useQuery({
    queryKey: ['admin-user-transactions', selectedWalletForHistory?.id],
    queryFn: () => adminApi.getTransactions({ walletId: selectedWalletForHistory!.id, limit: 100 }),
    enabled: !!selectedWalletForHistory,
  });

  const userTransactionsList: TransactionItem[] = userTxResponse?.data || [];
  const filteredUserTransactions: TransactionItem[] = userTransactionsList.filter((tx: TransactionItem) => {
    if (historyTypeFilter === 'all') return true;
    return tx.type === historyTypeFilter;
  });

  const totalUserInflow = userTransactionsList
    .filter((t: TransactionItem) => t.type === 'credit')
    .reduce((sum: number, t: TransactionItem) => sum + (Number(t.amount) || 0), 0);

  const totalUserOutflow = userTransactionsList
    .filter((t: TransactionItem) => t.type === 'debit')
    .reduce((sum: number, t: TransactionItem) => sum + (Number(t.amount) || 0), 0);

  // Fetch Transactions
  const {
    data: txResponse,
    isLoading: isTxLoading,
    isFetching: isTxFetching,
  } = useQuery({
    queryKey: ['admin-transactions', page, limit, txTypeFilter, txCategoryFilter],
    queryFn: () =>
      adminApi.getTransactions({
        page,
        limit,
        type: txTypeFilter === 'all' ? undefined : txTypeFilter,
        category: txCategoryFilter === 'all' ? undefined : txCategoryFilter,
      }),
    enabled: activeTab === 'transactions',
  });

  // Fetch Withdrawals
  const {
    data: withdrawalsResponse,
    isLoading: isWithdrawalsLoading,
  } = useQuery({
    queryKey: ['admin-withdrawals', page, limit, withdrawalStatusFilter],
    queryFn: () =>
      adminApi.getWithdrawals({
        page,
        limit,
        status: withdrawalStatusFilter === 'all' ? undefined : withdrawalStatusFilter,
      }),
    enabled: activeTab === 'withdrawals',
  });

  // Manual adjustment mutation
  const adjustMutation = useMutation({
    mutationFn: ({
      userId,
      payload,
    }: {
      userId: string;
      payload: { amount: number; type: 'credit' | 'debit'; category: string; description?: string };
    }) => adminApi.adjustWallet(userId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-wallets'] });
      queryClient.invalidateQueries({ queryKey: ['admin-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setAdjustingWallet(null);
    },
  });

  // Process withdrawal mutation
  const withdrawalMutation = useMutation({
    mutationFn: ({
      id,
      payload,
      currentStatus,
    }: {
      id: string;
      payload: { status: 'APPROVED' | 'REJECTED' | 'PAID'; bankReference?: string; transactionId?: string; rejectionReason?: string };
      currentStatus?: string;
    }) => adminApi.processWithdrawal(id, payload, currentStatus),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['admin-wallets'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setProcessingWithdrawal(null);
      setRejectionReason('');
      setWithdrawalError('');
    },
    onError: (err: any) => {
      setWithdrawalError(
        err?.response?.data?.message || err?.response?.data?.error?.message || err?.message || 'Failed to process withdrawal'
      );
    },
  });

  const wallets = walletsResponse?.data || [];
  const walletMeta = walletsResponse?.meta;
  const transactions = txResponse?.data || [];
  const txMeta = txResponse?.meta;
  const withdrawals = withdrawalsResponse?.data || [];
  const withdrawalMeta = withdrawalsResponse?.meta;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Financial Control Center
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage user digital wallets, adjust atomic balances, inspect transaction audit logs, and approve cash withdrawals.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        <button
          onClick={() => {
            setActiveTab('wallets');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'wallets'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Wallet className="h-4 w-4" />
          <span>User Digital Wallets</span>
          {walletMeta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {walletMeta.total}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab('transactions');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'transactions'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Transaction Ledger</span>
          {txMeta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {txMeta.total}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab('withdrawals');
            setPage(1);
          }}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-all ${
            activeTab === 'withdrawals'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Building className="h-4 w-4" />
          <span>Driver Payouts & Cash-outs</span>
          {withdrawalMeta?.total !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {withdrawalMeta.total}
            </span>
          )}
        </button>
      </div>

      {/* Tab 1: Wallets */}
      {activeTab === 'wallets' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search wallet by phone or name..."
                  value={walletSearch}
                  onChange={(e) => {
                    setWalletSearch(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-4 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Account Owner</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Phone</th>
                    <th className="px-6 py-3">Balance (ETB)</th>
                    <th className="px-6 py-3">Last Updated</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border">
                  {isWalletsLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        <td className="px-6 py-4" colSpan={6}>
                          <Skeleton className="h-6 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : wallets.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <Wallet className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm font-medium">No wallets found.</p>
                      </td>
                    </tr>
                  ) : (
                    wallets.map((w) => (
                      <tr key={w.id} className="hover:bg-muted/30">
                        <td
                          className="px-6 py-4 cursor-pointer group"
                          onClick={() => setSelectedWalletForHistory(w)}
                          title="Click to view full financial ledger"
                        >
                          <div className="font-semibold text-foreground group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors flex items-center gap-1.5">
                            <span>{w.user ? w.user.fullName : 'Account User'}</span>
                          </div>
                          <div className="text-xs text-muted-foreground font-normal">{w.user?.email || '—'}</div>
                        </td>
                        <td className="px-6 py-4 capitalize text-xs">
                          <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
                            {w.user?.role || 'customer'}
                          </span>
                        </td>
                        <td className="px-6 py-4 font-mono text-xs text-muted-foreground">
                          {w.user?.phone || '—'}
                        </td>
                        <td className="px-6 py-4 font-bold text-sm text-foreground">
                          {w.balance.toLocaleString()} {w.currency}
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {new Date(w.updatedAt).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedWalletForHistory(w)}
                              className="h-8 px-2.5 text-xs gap-1.5 border-border hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400"
                            >
                              <History className="h-3.5 w-3.5 text-amber-500" />
                              <span>History</span>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setAdjustingWallet(w);
                                setAdjAmount(100);
                                setAdjType('credit');
                              }}
                              className="h-8 px-2.5 text-xs gap-1"
                            >
                              <CircleDollarSign className="h-3.5 w-3.5" />
                              <span>Adjust</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {walletMeta && walletMeta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-6 py-4 text-xs text-muted-foreground">
                <span>
                  Showing {wallets.length} of {walletMeta.total} wallets (Page {walletMeta.page} of {walletMeta.totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isWalletsFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-foreground">{page}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= walletMeta.totalPages || isWalletsFetching}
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

      {/* Tab 2: Transaction Ledger */}
      {activeTab === 'transactions' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Global Transaction Ledger</CardTitle>
              <div className="flex items-center gap-2">
                <select
                  value={txTypeFilter}
                  onChange={(e) => {
                    setTxTypeFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">Credit & Debit</option>
                  <option value="credit">Credit Only</option>
                  <option value="debit">Debit Only</option>
                </select>

                <select
                  value={txCategoryFilter}
                  onChange={(e) => {
                    setTxCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  <option value="trip_earning">Trip Earnings</option>
                  <option value="withdrawal">Withdrawals</option>
                  <option value="bonus">Bonuses</option>
                  <option value="refund">Refunds</option>
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Reference</th>
                    <th className="px-6 py-3">User</th>
                    <th className="px-6 py-3">Category</th>
                    <th className="px-6 py-3">Amount</th>
                    <th className="px-6 py-3">Description</th>
                    <th className="px-6 py-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border">
                  {isTxLoading ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : transactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <FileText className="mx-auto h-8 w-8 opacity-30 mb-2" />
                        <p className="text-sm">No transactions found in audit ledger.</p>
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-muted/30">
                        <td className="px-6 py-4 font-mono text-xs font-semibold text-foreground">
                          {tx.reference || tx.id.slice(0, 10)}
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-semibold text-foreground text-xs">
                            {tx.wallet?.user?.fullName || 'User'}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono">
                            {tx.wallet?.user?.phone}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium capitalize">
                            {tx.category ? tx.category.replace(/_/g, ' ') : tx.type || 'General'}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center font-bold text-xs ${
                              tx.type === 'credit'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {tx.type === 'credit' ? '+' : '-'}
                            {tx.amount.toLocaleString()} ETB
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground max-w-xs truncate">
                          {tx.description || '—'}
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">
                          {new Date(tx.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {txMeta && txMeta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-6 py-4 text-xs text-muted-foreground">
                <span>
                  Showing {transactions.length} of {txMeta.total} transactions (Page {txMeta.page} of {txMeta.totalPages})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isTxFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-foreground">{page}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= txMeta.totalPages || isTxFetching}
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

      {/* Tab 3: Driver Withdrawals */}
      {activeTab === 'withdrawals' && (
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Driver Payout Requests Queue</CardTitle>
              <select
                value={withdrawalStatusFilter}
                onChange={(e) => {
                  setWithdrawalStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
              >
                <option value="PENDING">Pending Approvals</option>
                <option value="APPROVED">Approved & Processed</option>
                <option value="PAID">Paid / Settled</option>
                <option value="REJECTED">Rejected</option>
                <option value="all">All Withdrawals</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Driver</th>
                    <th className="px-6 py-3">Amount</th>
                    <th className="px-6 py-3">Account Details</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Reference</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border">
                  {isWithdrawalsLoading ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-8">
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : withdrawals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
                        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500 opacity-80 mb-2" />
                        <p className="text-sm font-medium">No pending withdrawal requests.</p>
                      </td>
                    </tr>
                  ) : (
                    withdrawals.map((w) => {
                      const account = payoutAccountSummary(w);
                      return (
                      <tr key={w.id} className="hover:bg-muted/30">
                        <td className="px-6 py-4">
                          <div className="font-semibold text-foreground text-xs">{w.driver?.fullName || 'Driver'}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{w.driver?.phone}</div>
                        </td>
                        <td className="px-6 py-4 font-bold text-foreground text-sm">
                          {w.amount.toLocaleString()} ETB
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                isMobileMoneyPayout(w.method)
                                  ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                                  : 'bg-slate-500/10 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {payoutMethodLabel(w.method)}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-xs text-foreground">
                            {account.primary}
                          </div>
                          {account.secondary && (
                            <div className="text-[11px] text-muted-foreground">
                              {account.secondary}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                              w.status === 'PAID'
                                ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                                : w.status === 'APPROVED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : w.status === 'REJECTED'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {w.status}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs font-mono text-muted-foreground">
                          {payoutReference(w) || '—'}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {w.status === 'PENDING' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setProcessingWithdrawal(w);
                                setBankRef('');
                                setWithdrawalError('');
                              }}
                              className="h-8 px-2.5 text-xs"
                            >
                              Process
                            </Button>
                          ) : w.status === 'APPROVED' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setProcessingWithdrawal(w);
                                setBankRef(payoutReference(w));
                                setWithdrawalError('');
                              }}
                              className="h-8 px-2.5 text-xs border-sky-500/40 text-sky-600 hover:border-sky-500 hover:text-sky-600 dark:text-sky-400"
                            >
                              Mark Paid
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Completed</span>
                          )}
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Manual Wallet Adjustment Modal */}
      {adjustingWallet && (
        <Dialog open={!!adjustingWallet} onOpenChange={() => setAdjustingWallet(null)}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle>Manual Wallet Adjustment</DialogTitle>
              <DialogDescription>
                Adjust balance for <span className="font-semibold text-foreground">{adjustingWallet.user?.fullName}</span> (Current Balance: {adjustingWallet.balance.toLocaleString()} ETB)
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3 text-sm">
              {/* Type Switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => setAdjType('credit')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                    adjType === 'credit'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <PlusCircle className="h-4 w-4" />
                  <span>Credit (+)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAdjType('debit')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                    adjType === 'debit'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <MinusCircle className="h-4 w-4" />
                  <span>Debit (-)</span>
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Amount (ETB)</label>
                <input
                  type="number"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(Math.max(1, Number(e.target.value)))}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                  min="1"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Category</label>
                <select
                  value={adjCategory}
                  onChange={(e) => setAdjCategory(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-amber-500 focus:outline-none"
                >
                  <option value="bonus">Bonus / Incentive</option>
                  <option value="adjustment">Correction / Adjustment</option>
                  <option value="trip_earning">Trip Earnings</option>
                  <option value="refund">Customer Refund</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">Reason / Description</label>
                <input
                  type="text"
                  value={adjDescription}
                  onChange={(e) => setAdjDescription(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
                  placeholder="Explain reason for ledger audit trail..."
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Ledger adjustments are Super Admin only and are written as balanced, audited ledger entries.
              </p>
              {adjustMutation.isError && (
                <p className="text-xs text-rose-500">{apiErrorMessage(adjustMutation.error, 'Adjustment failed')}</p>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setAdjustingWallet(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  adjustMutation.mutate({
                    userId: adjustingWallet.userId,
                    payload: {
                      amount: adjAmount,
                      type: adjType,
                      category: adjCategory,
                      description: adjDescription,
                    },
                  })
                }
                disabled={adjustMutation.isPending}
                className="bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400"
              >
                {adjustMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm Adjustment'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Process Withdrawal Modal */}
      {processingWithdrawal &&
        (() => {
          const account = payoutAccountSummary(processingWithdrawal);
          const isMobile = isMobileMoneyPayout(processingWithdrawal.method);
          const referenceField = isMobile ? 'transactionId' : 'bankReference';
          const buildPayload = (status: 'APPROVED' | 'PAID' | 'REJECTED') => ({
            status,
            [referenceField]: bankRef.trim() || undefined,
            rejectionReason: rejectionReason || undefined,
          });

          return (
          <Dialog open onOpenChange={() => setProcessingWithdrawal(null)}>
            <DialogContent className="max-w-md rounded-2xl">
              <DialogHeader>
                <DialogTitle>
                  {processingWithdrawal.status === 'APPROVED' ? 'Mark Withdrawal as Paid' : 'Process Driver Cash-out Request'}
                </DialogTitle>
                <DialogDescription>
                  Amount: <span className="font-bold text-foreground">{processingWithdrawal.amount.toLocaleString()} ETB</span> for {processingWithdrawal.driver?.fullName}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-3 text-sm">
                <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1">
                  <p>
                    <span className="text-muted-foreground">Payout Method:</span>{' '}
                    <strong className="text-foreground">{payoutMethodLabel(processingWithdrawal.method)}</strong>
                  </p>
                  <p>
                    <span className="text-muted-foreground">
                      {isMobile ? 'Mobile Money Number:' : 'Bank Account:'}
                    </span>{' '}
                    <strong className="text-foreground">{account.primary}</strong>
                  </p>
                  {account.secondary && (
                    <p>
                      <span className="text-muted-foreground">Account Holder:</span>{' '}
                      {account.secondary}
                    </p>
                  )}
                  <p><span className="text-muted-foreground">Driver Phone:</span> {processingWithdrawal.driver?.phone}</p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                    {payoutReferenceLabel(processingWithdrawal.method)} (Required)
                  </label>
                  <input
                    type="text"
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-mono"
                    placeholder={payoutReferencePlaceholder(processingWithdrawal.method)}
                  />
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {isMobile
                      ? 'Enter the transaction ID from the mobile money confirmation message.'
                      : 'Enter the reference number from the bank transfer confirmation.'}
                  </p>
                </div>

                {processingWithdrawal.status === 'PENDING' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-muted-foreground">
                      Rejection Reason (Required only if rejecting)
                    </label>
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
                      placeholder="e.g. Invalid account number"
                    />
                  </div>
                )}

                {withdrawalError && (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                    {withdrawalError}
                  </p>
                )}
              </div>

              <DialogFooter className="gap-2">
                {processingWithdrawal.status === 'APPROVED' ? (
                  <Button
                    onClick={() => {
                      if (!bankRef.trim()) {
                        setWithdrawalError(
                          `${payoutReferenceLabel(processingWithdrawal.method)} is required to mark a withdrawal as paid.`,
                        );
                        return;
                      }
                      withdrawalMutation.mutate({
                        id: processingWithdrawal.id,
                        payload: buildPayload('PAID'),
                        currentStatus: processingWithdrawal.status,
                      });
                    }}
                    disabled={withdrawalMutation.isPending}
                    className="bg-sky-600 font-semibold text-white hover:bg-sky-500"
                  >
                    {withdrawalMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Mark as Paid'}
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="destructive"
                      onClick={() =>
                        withdrawalMutation.mutate({
                          id: processingWithdrawal.id,
                          payload: {
                            ...buildPayload('REJECTED'),
                            rejectionReason:
                              rejectionReason ||
                              (isMobile
                                ? 'Mobile money payout verification failed'
                                : 'Bank transfer verification failed'),
                          },
                        })
                      }
                      disabled={withdrawalMutation.isPending}
                    >
                      Reject Request
                    </Button>
                    <Button
                      onClick={() => {
                        if (!bankRef.trim()) {
                          setWithdrawalError(
                            `${payoutReferenceLabel(processingWithdrawal.method)} is required before approving a withdrawal.`,
                          );
                          return;
                        }
                        withdrawalMutation.mutate({
                          id: processingWithdrawal.id,
                          payload: buildPayload('APPROVED'),
                          currentStatus: processingWithdrawal.status,
                        });
                      }}
                      disabled={withdrawalMutation.isPending}
                      className="bg-emerald-600 font-semibold text-white hover:bg-emerald-500"
                    >
                      {withdrawalMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Approve & Confirm'}
                    </Button>
                  </>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>
          );
        })()}

      {/* User Finance & Transaction History Modal */}
      {selectedWalletForHistory && (
        <Dialog open={!!selectedWalletForHistory} onOpenChange={() => setSelectedWalletForHistory(null)}>
          <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto rounded-2xl p-6">
            <DialogHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pr-6">
                <div>
                  <DialogTitle className="flex items-center gap-2 text-xl font-bold">
                    <Receipt className="h-5 w-5 text-amber-500" />
                    <span>User Finance & Transaction Ledger</span>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Complete digital wallet audit trail and lifetime transaction history for this account.
                  </DialogDescription>
                </div>
                <div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setAdjustingWallet(selectedWalletForHistory);
                      setAdjAmount(100);
                      setAdjType('credit');
                    }}
                    className="h-8 px-3 text-xs gap-1.5 bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400"
                  >
                    <CircleDollarSign className="h-3.5 w-3.5" />
                    Adjust Balance
                  </Button>
                </div>
              </div>
            </DialogHeader>

            {/* Account Info Header Bar */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs mt-2">
              <div className="space-y-0.5">
                <span className="text-muted-foreground block text-[11px] uppercase font-semibold">Account Holder</span>
                <div className="font-bold text-foreground text-sm flex items-center gap-2">
                  <span>{selectedWalletForHistory.user?.fullName || 'User'}</span>
                  <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold capitalize text-amber-600 dark:text-amber-400">
                    {selectedWalletForHistory.user?.role || 'User'}
                  </span>
                </div>
                <div className="text-muted-foreground font-mono">{selectedWalletForHistory.user?.phone || '—'}</div>
              </div>

              <div className="space-y-0.5">
                <span className="text-muted-foreground block text-[11px] uppercase font-semibold">Email & Identifier</span>
                <div className="text-foreground font-medium truncate">{selectedWalletForHistory.user?.email || '—'}</div>
                <div className="text-muted-foreground font-mono text-[11px] truncate">UID: {selectedWalletForHistory.userId}</div>
              </div>

              <div className="space-y-0.5">
                <span className="text-muted-foreground block text-[11px] uppercase font-semibold">Wallet Account ID</span>
                <div className="font-mono text-foreground text-xs truncate">{selectedWalletForHistory.id}</div>
                <div className="text-muted-foreground text-[11px]">
                  Created: {new Date(selectedWalletForHistory.createdAt).toLocaleDateString()}
                </div>
              </div>
            </div>

            {/* Financial Summary Metric Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 mt-2">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Current Balance</span>
                  <Wallet className="h-4 w-4 text-emerald-500" />
                </div>
                <div className="mt-2 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                  {selectedWalletForHistory.balance.toLocaleString()} <span className="text-xs font-semibold">{selectedWalletForHistory.currency}</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total Inflow</span>
                  <ArrowDownLeft className="h-4 w-4 text-emerald-500" />
                </div>
                <div className="mt-2 text-lg font-bold text-foreground">
                  +{totalUserInflow.toLocaleString()} <span className="text-xs text-muted-foreground font-normal">ETB</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total Outflow</span>
                  <ArrowUpRight className="h-4 w-4 text-rose-500" />
                </div>
                <div className="mt-2 text-lg font-bold text-foreground">
                  -{totalUserOutflow.toLocaleString()} <span className="text-xs text-muted-foreground font-normal">ETB</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-3.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Total Activity</span>
                  <History className="h-4 w-4 text-amber-500" />
                </div>
                <div className="mt-2 text-lg font-bold text-foreground">
                  {userTransactionsList.length} <span className="text-xs text-muted-foreground font-normal">Txns</span>
                </div>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setHistoryTypeFilter('all')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                    historyTypeFilter === 'all'
                      ? 'bg-foreground text-background'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  All ({userTransactionsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryTypeFilter('credit')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                    historyTypeFilter === 'credit'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Credits ({userTransactionsList.filter((t: TransactionItem) => t.type === 'credit').length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryTypeFilter('debit')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                    historyTypeFilter === 'debit'
                      ? 'bg-rose-600 text-white'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Debits ({userTransactionsList.filter((t: TransactionItem) => t.type === 'debit').length})
                </button>
              </div>

              <span className="text-xs text-muted-foreground">
                Showing {filteredUserTransactions.length} of {userTransactionsList.length} records
              </span>
            </div>

            {/* Transactions Table */}
            <div className="overflow-hidden rounded-xl border border-border mt-1">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Date & Time</th>
                    <th className="px-4 py-2.5">Category & Description</th>
                    <th className="px-4 py-2.5">Reference ID</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y border-border text-xs">
                  {isUserTxLoading ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i}>
                        <td className="px-4 py-3" colSpan={4}>
                          <Skeleton className="h-5 w-full" />
                        </td>
                      </tr>
                    ))
                  ) : filteredUserTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                        <History className="mx-auto h-6 w-6 opacity-30 mb-1.5" />
                        <p className="text-xs font-medium">No transaction records found for this wallet filter.</p>
                      </td>
                    </tr>
                  ) : (
                    filteredUserTransactions.map((tx: TransactionItem) => (
                      <tr key={tx.id} className="hover:bg-muted/30">
                        <td className="px-4 py-2.5 text-muted-foreground font-mono text-[11px]">
                          {new Date(tx.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-foreground capitalize">
                            {tx.category ? tx.category.replace(/_/g, ' ') : tx.type}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{tx.description || '—'}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                          {tx.reference || tx.id.slice(0, 13)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs ${
                              tx.type === 'credit'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {tx.type === 'credit' ? '+' : '-'} {Number(tx.amount).toLocaleString()} {tx.currency || 'ETB'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <DialogFooter className="mt-3">
              <Button variant="outline" onClick={() => setSelectedWalletForHistory(null)} className="text-xs">
                Close History
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
