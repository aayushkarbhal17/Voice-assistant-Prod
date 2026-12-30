import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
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
  const { authenticated, manager, signOut } = useManagerAuth();

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#24221F] text-[#F1EDE5]">
      <div>
        <div className="border-b border-[#F1EDE5]/15 px-6 py-6">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#9A9A8A]">
            Aura Skincare
          </p>
          <p className="mt-1 font-serif text-2xl font-semibold tracking-tight text-[#F1EDE5]">
            Aria Operations
          </p>
        </div>

        <nav className="space-y-1 px-3 py-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 text-sm transition-colors border-l-2 ${
                    isActive
                      ? 'border-[#A34B3D] bg-[#F1EDE5]/10 text-[#FFFFFF] font-medium'
                      : 'border-transparent text-[#D7C7B5] hover:bg-[#F1EDE5]/5 hover:text-[#FFFFFF]'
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

      <div className="border-t border-[#F1EDE5]/15 p-4">
        <Link
          to="/"
          className="flex items-center justify-between border border-[#D7C7B5]/30 bg-[#F1EDE5]/5 px-3.5 py-2.5 text-xs font-medium text-[#F1EDE5] transition-colors hover:border-[#A34B3D] hover:bg-[#A34B3D]/20"
        >
          <span className="flex items-center gap-2">
            <PhoneCall className="h-3.5 w-3.5 text-[#A34B3D]" />
            Customer Call Desk
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[#9A9A8A]" />
        </Link>
        <p className="mt-3 px-1 font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
          Gemini Live • Ready
        </p>
        {authenticated && manager && (
          <div className="mt-3 flex items-center justify-between border-t border-[#F1EDE5]/10 pt-3">
            <div className="min-w-0 pr-2">
              <p className="truncate font-mono text-[10px] text-[#F1EDE5]">{manager.email}</p>
              <p className="font-mono text-[9px] uppercase text-[#9A9A8A]">{manager.role}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              title="Sign out"
              className="border border-[#D7C7B5]/25 p-1.5 text-[#D7C7B5] hover:border-[#A34B3D] hover:text-[#FFFFFF]"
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

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#D7C7B5] bg-[#24221F] px-4 py-3 text-[#F1EDE5] lg:hidden">
        <div>
          <p className="font-serif text-xl font-semibold">Aria Operations</p>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="border border-[#D7C7B5]/30 p-2 text-[#F1EDE5]"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </header>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#24221F]/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64">{navContent}</aside>
        </div>
      )}

      <main className="flex-1 lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
