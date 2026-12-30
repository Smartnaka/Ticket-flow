import { Calendar, LogOut, Menu, ShieldCheck, Ticket, User, X } from 'lucide-react';
import React, { useState } from 'react';
import { UserRole } from '../types';

interface NavbarProps {
  currentRole: UserRole;
  currentView: string;
  onNavigate: (view: string) => void;
  onOpenAuthModal: () => void;
  onRoleSwitch: (role: UserRole) => void;
  user: any;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentRole,
  currentView,
  onNavigate,
  onOpenAuthModal,
  onRoleSwitch,
  user,
  onLogout,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const select = (id: string) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  // Dedicated Admin Console header — completely separated from Attendee/Booking UI
  if (user && currentRole === 'ADMIN') {
    const adminItems = [
      { id: 'admin-dashboard', label: 'Overview & Audit', icon: ShieldCheck },
      { id: 'admin-events', label: 'Events Oversight', icon: Calendar },
    ];

    return (
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <button
            onClick={() => select('admin-dashboard')}
            className="flex items-center gap-2.5 text-left"
            aria-label="TicketWave Admin Console home"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <span className="block text-sm font-semibold tracking-tight text-white">TicketWave</span>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-400">
                Admin Console
              </span>
            </div>
          </button>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Admin navigation">
            {adminItems.map(({ id, label, icon: Icon }) => {
              const active = currentView === id;
              return (
                <button
                  key={id}
                  onClick={() => select(id)}
                  className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${
                    active ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <div className="flex items-center gap-2 border-r border-slate-700 pr-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500 text-xs font-bold text-slate-950">
                {user.name?.charAt(0).toUpperCase() || 'A'}
              </span>
              <div className="max-w-32 leading-tight">
                <span className="block truncate text-xs font-semibold text-white">{user.name}</span>
                <span className="block text-[10px] font-semibold uppercase text-amber-400">Admin</span>
              </div>
            </div>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>

          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="rounded-md p-2 text-slate-200 hover:bg-slate-800 md:hidden"
            aria-expanded={mobileOpen}
            aria-label="Toggle admin menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t border-slate-800 bg-slate-900 px-4 py-3 md:hidden">
            <nav className="grid gap-1" aria-label="Mobile admin navigation">
              {adminItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => select(id)}
                  className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                    currentView === id ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </nav>
            <div className="mt-3 border-t border-slate-800 pt-3">
              <button
                onClick={() => {
                  onLogout();
                  setMobileOpen(false);
                }}
                className="w-full rounded-md border border-slate-700 px-3 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
              >
                Sign out
              </button>
            </div>
          </div>
        )}
      </header>
    );
  }

  // Attendee & Organizer Marketplace header
  const items = [
    { id: 'events', label: 'Events', visible: true, icon: Calendar },
    { id: 'my-tickets', label: 'My tickets', visible: Boolean(user), icon: Ticket },
    { id: 'organizer-dashboard', label: 'Organizer', visible: currentRole === 'ORGANIZER', icon: Calendar },
  ].filter((item) => item.visible);

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <button onClick={() => select('events')} className="flex items-center gap-2.5 text-left" aria-label="TicketWave home">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
            <Ticket className="h-4 w-4" />
          </span>
          <span className="text-base font-semibold tracking-tight text-zinc-950">TicketWave</span>
        </button>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
          {items.map(({ id, label, icon: Icon }) => {
            const active = currentView === id || (id === 'events' && currentView === 'event-detail');
            return (
              <button
                key={id}
                onClick={() => select(id)}
                className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${
                  active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {user ? (
            <>
              {currentRole === 'CUSTOMER' && (
                <button
                  onClick={() => onRoleSwitch('ORGANIZER')}
                  className="rounded-md border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100"
                >
                  Host events
                </button>
              )}
              <div className="flex items-center gap-2 border-r border-zinc-200 pr-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-xs font-semibold text-white">
                  {user.name?.charAt(0).toUpperCase() || 'U'}
                </span>
                <span className="max-w-28 truncate text-sm font-medium text-zinc-800">{user.name}</span>
              </div>
              <button
                onClick={onLogout}
                className="rounded-md px-3 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              onClick={onOpenAuthModal}
              className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <User className="h-4 w-4" />
              Sign in
            </button>
          )}
        </div>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="rounded-md p-2 text-zinc-700 hover:bg-zinc-100 md:hidden"
          aria-expanded={mobileOpen}
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {mobileOpen && (
        <div className="border-t border-zinc-200 bg-white px-4 py-3 md:hidden">
          <nav className="grid gap-1" aria-label="Mobile navigation">
            {items.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => select(id)}
                className="flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium text-zinc-700 hover:bg-zinc-100"
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
            {user && currentRole === 'CUSTOMER' && (
              <button
                onClick={() => {
                  onRoleSwitch('ORGANIZER');
                  setMobileOpen(false);
                }}
                className="flex items-center gap-3 rounded-md bg-teal-50 px-3 py-2.5 text-left text-sm font-semibold text-teal-800 hover:bg-teal-100"
              >
                <Calendar className="h-4 w-4" />
                Host events
              </button>
            )}
          </nav>
          <div className="mt-3 border-t border-zinc-200 pt-3">
            {user ? (
              <button
                onClick={() => {
                  onLogout();
                  setMobileOpen(false);
                }}
                className="w-full rounded-md border border-zinc-300 px-3 py-2.5 text-sm font-medium text-zinc-700"
              >
                Sign out
              </button>
            ) : (
              <button
                onClick={() => {
                  onOpenAuthModal();
                  setMobileOpen(false);
                }}
                className="w-full rounded-md bg-teal-700 px-3 py-2.5 text-sm font-semibold text-white"
              >
                Sign in with Google
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
