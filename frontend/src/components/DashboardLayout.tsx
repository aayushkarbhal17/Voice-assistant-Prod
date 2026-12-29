import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  PhoneCall,
  History,
  Sliders,
  Package,
  Menu,
  X,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/dashboard/calls', label: 'Call History', icon: History, end: false },
  { to: '/dashboard/orders', label: 'Orders & Policies', icon: Package, end: false },
  { to: '/dashboard/settings', label: 'Voice Settings', icon: Sliders, end: false },
];

export function DashboardLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center gap-2.5 border-b border-zinc-800/80 px-5 py-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-sm shadow-violet-950/50">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-zinc-100">Aria Console</p>
            <p className="text-[11px] text-zinc-500">Aura Skincare • Manager</p>
          </div>
        </div>

        <nav className="space-y-1 px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-violet-500/15 text-violet-200 border border-violet-500/25'
                      : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200 border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-800/80 p-4">
        <Link
          to="/"
          className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#15151d] px-3 py-2.5 text-xs font-medium text-zinc-300 transition-colors hover:border-violet-500/40 hover:text-white"
        >
          <span className="flex items-center gap-2">
            <PhoneCall className="h-3.5 w-3.5 text-violet-400" />
            Customer Call UI
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-zinc-500" />
        </Link>
        <p className="mt-3 px-1 text-[11px] text-zinc-600">
          Phase 1 Foundation • Datastraw Assessment
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0b0b0f] text-zinc-100 lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-zinc-800/80 lg:bg-[#0e0e13]">
        {navContent}
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-[#0e0e13]/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-violet-500 to-indigo-600 text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold text-zinc-100">Aria Console</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:text-zinc-100"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-zinc-800 bg-[#0e0e13]">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main content */}
      <main className="flex-1 lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
