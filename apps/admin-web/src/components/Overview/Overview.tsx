import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Users,
  Truck,
  Package,
  TrendingUp,
  Wallet,
  ArrowUpRight,
  Radio,
  FileCheck2,
  Gavel,
  RefreshCw,
  Activity,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { adminApi } from '../../services/adminApi';
import { useAdminWebSocket } from '../../context/WebSocketContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { LiveDispatchMap } from './LiveDispatchMap';

export function Overview() {
  const [revenueRange, setRevenueRange] = useState<'7d' | '30d' | '90d' | '1y'>('30d');
  const { recentEvents, liveDrivers } = useAdminWebSocket();

  // Fetch overview KPI metrics
  const {
    data: overviewData,
    isLoading: isOverviewLoading,
    refetch: refetchOverview,
    isFetching: isOverviewFetching,
  } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => adminApi.getOverview(),
    refetchInterval: 30000,
  });

  // Fetch revenue time-series
  const {
    data: revenueData,
    isLoading: isRevenueLoading,
  } = useQuery({
    queryKey: ['admin-revenue', revenueRange],
    queryFn: () => adminApi.getRevenue(revenueRange),
  });

  const overview = overviewData?.data;
  const revenue = revenueData?.data;

  // Format currency
  const formatEtb = (amount: number = 0) => {
    return new Intl.NumberFormat('en-ET', {
      style: 'currency',
      currency: 'ETB',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Operations Overview</h1>
          <p className="text-sm text-muted-foreground">
            Platform performance metrics, active fleet dispatch, and live operational signals.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetchOverview()}
            disabled={isOverviewFetching}
            className="gap-2 rounded-xl"
          >
            <RefreshCw className={`h-4 w-4 ${isOverviewFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <div className="flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs">
            <Radio className="h-3 w-3 text-emerald-500 animate-pulse" />
            <span className="font-medium text-foreground">Online</span>
          </div>
        </div>
      </div>

      {/* Action Required Banner if pending items exist */}
      {overview &&
        (overview.pendingActions.pendingUserDocuments > 0 ||
          overview.pendingActions.pendingWithdrawals > 0 ||
          overview.pendingActions.openDisputes > 0) && (
          <div className="grid gap-3 sm:grid-cols-3">
            {overview.pendingActions.pendingUserDocuments > 0 && (
              <Link
                to="/verification"
                className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-amber-800 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
              >
                <div className="flex items-center gap-2.5">
                  <FileCheck2 className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="text-xs font-semibold">
                    {overview.pendingActions.pendingUserDocuments} KYC Cases Pending Review
                  </span>
                </div>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}

            {overview.pendingActions.pendingWithdrawals > 0 && (
              <Link
                to="/finance"
                className="flex items-center justify-between rounded-xl border border-blue-500/30 bg-blue-500/10 p-3.5 text-blue-800 transition-colors hover:bg-blue-500/20 dark:text-blue-300"
              >
                <div className="flex items-center gap-2.5">
                  <Wallet className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span className="text-xs font-semibold">
                    {overview.pendingActions.pendingWithdrawals} Driver Withdrawals Awaiting Payout
                  </span>
                </div>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}

            {overview.pendingActions.openDisputes > 0 && (
              <Link
                to="/disputes"
                className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-rose-800 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
              >
                <div className="flex items-center gap-2.5">
                  <Gavel className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span className="text-xs font-semibold">
                    {overview.pendingActions.openDisputes} Open Customer Disputes
                  </span>
                </div>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        )}

      {/* KPI Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total GMV Revenue */}
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Total GMV Revenue
            </CardTitle>
            <div className="rounded-xl bg-amber-500/10 p-2 text-amber-500">
              <TrendingUp className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {isOverviewLoading ? (
              <Skeleton className="h-8 w-28" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground">
                  {formatEtb(overview?.financials.totalRevenue)}
                </div>
                <p className="text-xs text-muted-foreground">
                  Platform Fee: <span className="font-semibold text-emerald-600 dark:text-emerald-400">{formatEtb(overview?.financials.totalServiceFee)}</span>
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Active Drivers */}
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active Drivers
            </CardTitle>
            <div className="rounded-xl bg-blue-500/10 p-2 text-blue-500">
              <Users className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {isOverviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground">
                  {overview?.fleet.activeDrivers || 0}
                  <span className="text-sm font-normal text-muted-foreground"> / {overview?.fleet.totalDrivers || 0}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Online & ready for matching dispatch
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Fleet Vehicles */}
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Fleet Vehicles
            </CardTitle>
            <div className="rounded-xl bg-emerald-500/10 p-2 text-emerald-500">
              <Truck className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {isOverviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground">
                  {overview?.fleet.activeVehicles || 0}
                  <span className="text-sm font-normal text-muted-foreground"> / {overview?.fleet.totalVehicles || 0}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Active commercial trucks & pickups
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Trips Overview */}
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Freight Operations
            </CardTitle>
            <div className="rounded-xl bg-purple-500/10 p-2 text-purple-500">
              <Package className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {isOverviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground">
                  {overview?.operations.activeTrips || 0}
                  <span className="text-xs font-normal text-amber-500 font-semibold ml-1">in transit</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {overview?.operations.completedTrips || 0} completed of {overview?.operations.totalTrips || 0} total
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Revenue Chart Section */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm lg:col-span-2">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-bold">Revenue & Gross Merchandise Value (GMV)</CardTitle>
              <CardDescription>
                Gross shipment values vs. net platform service fee commissions
              </CardDescription>
            </div>
            <div className="flex items-center gap-1 rounded-xl border bg-muted/60 p-1">
              {(['7d', '30d', '90d', '1y'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRevenueRange(r)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                    revenueRange === r
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="pt-2">
            {isRevenueLoading ? (
              <div className="flex h-72 items-center justify-center">
                <Skeleton className="h-64 w-full" />
              </div>
            ) : revenue?.dataPoints && revenue.dataPoints.length > 0 ? (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenue.dataPoints} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gmvGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="feeGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                    <XAxis
                      dataKey="date"
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      tickFormatter={(val) => {
                        const d = new Date(val);
                        return `${d.getMonth() + 1}/${d.getDate()}`;
                      }}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      tickFormatter={(val) => `${(val / 1000).toFixed(0)}k`}
                    />
                    <Tooltip
                      formatter={(val: any, name: any) => [
                        `${Number(val).toLocaleString()} ETB`,
                        name === 'grossRevenue' ? 'Gross GMV' : 'Platform Fee',
                      ]}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid var(--border)',
                        background: 'var(--card)',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                      }}
                    />
                    <Legend
                      formatter={(val) => (val === 'grossRevenue' ? 'Gross GMV (ETB)' : 'Platform Commission (ETB)')}
                    />
                    <Area
                      type="monotone"
                      dataKey="grossRevenue"
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#gmvGradient)"
                    />
                    <Area
                      type="monotone"
                      dataKey="netPlatformFee"
                      stroke="#10b981"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#feeGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex h-72 flex-col items-center justify-center text-center">
                <TrendingUp className="h-10 w-10 text-muted-foreground/40 mb-2" />
                <p className="text-sm font-medium text-muted-foreground">No revenue data available for selected range</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Real-time WebSocket Live Feed */}
        <Card className="rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Radio className="h-4 w-4 text-emerald-500 animate-pulse" />
                Live Dispatch Stream
              </CardTitle>
              <CardDescription>Real-time events from /admin-ws</CardDescription>
            </div>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              {Object.keys(liveDrivers).length} Active GPS
            </span>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto max-h-[300px] space-y-3">
            {recentEvents.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center text-center text-muted-foreground">
                <Activity className="h-8 w-8 opacity-30 mb-2" />
                <p className="text-xs">Listening for live trip, order and driver updates...</p>
                <p className="text-[11px] text-muted-foreground/70 mt-1">Realtime Gateway · dispatch room</p>
              </div>
            ) : (
              recentEvents.map((evt) => (
                <div key={evt.id} className="rounded-xl border border-border/80 bg-muted/40 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">{evt.title}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-[11px]">{evt.description}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Telematics & Interactive Fleet GPS Map */}
      <div className="w-full">
        <LiveDispatchMap height="460px" />
      </div>
    </div>
  );
}
