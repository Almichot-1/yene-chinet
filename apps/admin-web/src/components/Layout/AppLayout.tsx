import React, { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Truck,
  Gavel,
  Wallet,
  Settings,
  Sun,
  Moon,
  LogOut,
  Menu,
  Activity,
  Radio,
  FileCheck2,
} from 'lucide-react';
import logo from '../../assets/yene_chinet_logo.png';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { adminApi } from '@/services/adminApi';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';

export interface NavigationItem {
  path: string;
  label: string;
  description: string;
  icon: React.ElementType;
  badge?: string | number;
}

export const NAVIGATION_ITEMS: NavigationItem[] = [
  { path: '/', label: 'Overview', description: 'Platform KPIs & Activity', icon: LayoutDashboard },
  { path: '/users', label: 'Users & Orgs', description: 'Customers, Fleets, Accounts', icon: Users },
  { path: '/drivers', label: 'Drivers & Fleet', description: 'Driver Roster & Vehicles', icon: Truck },
  { path: '/verification', label: 'KYC Hub', description: 'License & Vehicle Docs', icon: FileCheck2 },
  { path: '/shipments', label: 'Operations & Trips', description: 'Freight Requests & Tracking', icon: Activity },
  { path: '/finance', label: 'Financial Control', description: 'Wallets, Ledgers, Payouts', icon: Wallet },
  { path: '/disputes', label: 'Dispute Center', description: 'Tickets & Resolutions', icon: Gavel },
  { path: '/settings', label: 'Settings & Audit', description: 'Configs, Broadcasts & Logs', icon: Settings },
  { path: '/pricing', label: 'Pricing', description: 'Catalog, Rates & Rules', icon: Settings },
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout, refreshToken } = useAuthStore();
  const { theme, toggleTheme } = useUIStore();
  const location = useLocation();
  const navigate = useNavigate();

  // Sync theme class to document body / html
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  const handleLogout = async () => {
    if (refreshToken) {
      try {
        await adminApi.logout(refreshToken);
      } catch {
        // Local session is cleared regardless of server result.
      }
    }
    logout();
    navigate('/login');
  };

  const SidebarContent = () => (
    <div className="flex h-full flex-col justify-between">
      <div className="flex flex-col gap-2">
        {/* Brand Header */}
        <div className="flex h-16 items-center gap-3 border-b px-6">
          <img
            src={logo}
            alt="Yene Chinet"
            className="h-8 w-8 object-contain"
            onError={(e) => {
              (e.target as HTMLElement).style.display = 'none';
            }}
          />
          <div className="flex flex-col">
            <span className="font-bold text-sm tracking-tight text-foreground">Yene Chinet</span>
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Admin Console</span>
          </div>
        </div>

        {/* Navigation items */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <nav className="space-y-1">
            {NAVIGATION_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.path === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.path);

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={cn(
                    'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all',
                    isActive
                      ? 'bg-amber-500/10 text-amber-600 font-semibold dark:bg-amber-500/20 dark:text-amber-400'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-amber-500' : 'text-muted-foreground')} />
                  <div className="flex flex-1 flex-col truncate text-left">
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badge !== undefined && (
                    <span className="ml-auto rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Footer / Status */}
      <div className="border-t p-4">
        <div className="flex items-center justify-between rounded-xl bg-muted/60 p-2.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-medium text-foreground">Online</span>
          </div>
          <span className="text-[10px] text-muted-foreground">/admin-ws</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="grid min-h-screen w-full md:grid-cols-[240px_1fr] lg:grid-cols-[270px_1fr]">
      {/* Desktop Sidebar */}
      <aside className="hidden border-r bg-card/60 backdrop-blur-md md:block">
        <div className="sticky top-0 flex h-screen max-h-screen flex-col">
          <SidebarContent />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b bg-background/80 px-4 backdrop-blur-md lg:px-6">
          {/* Mobile Sheet Trigger */}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="shrink-0 md:hidden">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Toggle navigation menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0">
              <SidebarContent />
            </SheetContent>
          </Sheet>

          {/* Live Status Indicator on Top Bar */}
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 sm:flex">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              <span>Online</span>
            </div>
          </div>

          <div className="flex-1" />

          {/* Right Header Actions */}
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 rounded-xl"
              onClick={toggleTheme}
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              <span className="sr-only">Toggle theme</span>
            </Button>

            {/* Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="flex items-center gap-2 rounded-xl px-2">
                  <Avatar className="h-8 w-8 border border-border">
                    <AvatarFallback className="bg-amber-500/10 font-semibold text-amber-600 dark:text-amber-400">
                      {user?.fullName?.charAt(0) || user?.email?.charAt(0) || 'A'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="hidden flex-col items-start text-left sm:flex">
                    <span className="text-xs font-semibold leading-none">{user?.fullName || 'Administrator'}</span>
                    <span className="text-[11px] text-muted-foreground">{user?.email || ''}</span>
                  </div>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 rounded-xl">
                <DropdownMenuLabel>
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-semibold leading-none">{user?.fullName || 'System Admin'}</p>
                    <p className="text-xs text-muted-foreground leading-none">{user?.email || ''}</p>
                    <span className="mt-1 inline-flex w-fit items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      {user?.role || 'admin'}
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/settings')}>
                  <Settings className="mr-2 h-4 w-4" />
                  <span>System Settings</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
