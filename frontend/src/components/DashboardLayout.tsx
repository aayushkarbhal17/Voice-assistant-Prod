import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Radio,
  Sliders,
  History,
  Package,
  Award,
  Settings,
  PhoneCall,
  Menu,
  X,
  ArrowUpRight,
  LogOut,
} from 'lucide-react';
import { useManagerAuth } from '../context/ManagerAuthContext';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/dashboard/live', label: 'Live Agent', icon: Radio, end: false },
  { to: '/dashboard/voice-studio', label: 'Voice Studio', icon: Sliders, end: false },
  { to: '/dashboard/calls', label: 'Call History', icon: History, end: false },
  { to: '/dashboard/orders', label: 'Orders', icon: Package, end: false },
  { to: '/dashboard/quality', label: 'Quality Review', icon: Award, end: false },
  { to: '/dashboard/settings', label: 'Settings', icon: Settings, end: false },
];

export function DashboardLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const { authenticated, manager, signOut } = useManagerAuth();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const activeLabel =
    NAV_ITEMS.find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)))
      ?.label ?? 'Operations';

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#24221F] text-[#F1EDE5]">
      <div>
        <div className="flex items-center justify-between border-b border-[#F1EDE5]/12 px-5 py-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#9A9A8A]">
              Aura Skincare
            </p>
            <p className="mt-1 font-serif text-xl font-semibold tracking-tight text-[#F1EDE5]">
              Your Ai Assistant
            </p>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9A9A8A]">
              Operations
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-[4px] border border-[#D7C7B5]/25 p-1.5 text-[#D7C7B5] hover:text-[#FFFFFF] lg:hidden"
            aria-label="Close navigation drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1 px-3 py-4" aria-label="Operations Console">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex min-h-[40px] items-center gap-3 rounded-[4px] border-l-2 px-3 py-2 text-[13px] transition-colors duration-150 ${
                    isActive
                      ? 'border-[#A34B3D] bg-[#F1EDE5]/10 font-medium text-[#FFFFFF]'
                      : 'border-transparent text-[#D7C7B5] hover:bg-[#F1EDE5]/6 hover:text-[#FFFFFF]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0 opacity-85" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[#F1EDE5]/12 p-4 space-y-3">
        <Link
          to="/"
          className="flex min-h-[40px] items-center justify-between rounded-[4px] border border-[#D7C7B5]/25 bg-[#F1EDE5]/5 px-3 py-2 text-xs font-medium text-[#F1EDE5] transition-colors hover:border-[#A34B3D] hover:bg-[#A34B3D]/20"
        >
          <span className="flex items-center gap-2">
            <PhoneCall className="h-3.5 w-3.5 text-[#A34B3D]" />
            Customer Call Desk
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[#9A9A8A]" />
        </Link>

        <div className="flex items-center gap-2 px-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9A9A8A]">
            Gemini Live • Ready
          </p>
        </div>

        {authenticated && manager && (
          <div className="flex items-center justify-between gap-2 border-t border-[#F1EDE5]/10 pt-3">
            <div className="min-w-0">
              <p className="truncate font-mono text-[11px] text-[#F1EDE5]">{manager.email}</p>
              <p className="font-mono text-[9px] uppercase tracking-wider text-[#9A9A8A]">
                {manager.role}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              title="Sign out"
              aria-label="Sign out"
              className="shrink-0 rounded-[4px] border border-[#D7C7B5]/25 p-2 text-[#D7C7B5] transition-colors hover:border-[#A34B3D] hover:text-[#FFFFFF]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F1EDE5] text-[#24221F] lg:flex">
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[#24221F]">
        {navContent}
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#24221F]/20 bg-[#24221F] px-4 text-[#F1EDE5] lg:hidden">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="shrink-0 font-serif text-base font-semibold tracking-tight sm:text-lg">
            Your Ai Assistant
          </span>
          <span className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-[#9A9A8A]">
            {activeLabel}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex h-10 w-10 items-center justify-center rounded-[4px] border border-[#D7C7B5]/25 text-[#F1EDE5] transition-colors hover:border-[#D7C7B5]/60"
          aria-label="Open navigation menu"
          aria-expanded={mobileMenuOpen}
        >
          <Menu className="h-4 w-4" />
        </button>
      </header>

      {/* Smooth Mobile Navigation Drawer */}
      <div
        className={`fixed inset-0 z-40 lg:hidden transition-opacity duration-200 ${
          mobileMenuOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!mobileMenuOpen}
      >
        <div
          className="fixed inset-0 bg-[#24221F]/55"
          onClick={() => setMobileMenuOpen(false)}
        />
        <aside
          className={`relative z-10 h-full w-72 max-w-[85vw] transition-transform duration-200 ease-out ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {navContent}
        </aside>
      </div>

      <main className="min-w-0 flex-1 lg:pl-64">
        <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
