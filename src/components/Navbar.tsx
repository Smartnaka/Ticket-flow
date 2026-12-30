import { Menu, Moon, Sun, X } from 'lucide-react';
import React, { useState } from 'react';
import { UserRole } from '../types';

interface NavbarProps {
  currentRole: UserRole;
  currentView: string;
  onNavigate: (view: string) => void;
  onOpenAuthModal: () => void;
  onRoleSwitch: (role: 'CUSTOMER' | 'ORGANIZER') => void;
  user: any;
  onLogout: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const TicketMark: React.FC = () => (
  <svg
    className="h-6 w-6 shrink-0"
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
  >
    <rect x="2" y="7" width="28" height="18" rx="3" fill="var(--accent)" />
    <circle cx="2" cy="16" r="3" fill="var(--surface)" />
    <circle cx="30" cy="16" r="3" fill="var(--surface)" />
    <line
      x1="21"
      y1="9.5"
      x2="21"
      y2="22.5"
      stroke="var(--accent-soft)"
      strokeWidth="1.5"
      strokeDasharray="2 2"
    />
  </svg>
);

export const Navbar: React.FC<NavbarProps> = ({
  currentRole,
  currentView,
  onNavigate,
  onOpenAuthModal,
  onRoleSwitch,
  user,
  onLogout,
  theme,
  onToggleTheme,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const select = (id: string) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const items = [
    { id: 'events', label: 'Events', visible: true },
    { id: 'my-tickets', label: 'My tickets', visible: Boolean(user) && currentRole === 'CUSTOMER' },
    { id: 'organizer-dashboard', label: 'Host Studio', visible: currentRole === 'ORGANIZER' },
    { id: 'admin-dashboard', label: 'Admin', visible: currentRole === 'ADMIN' },
  ].filter((item) => item.visible);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--surface)]">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Wordmark */}
        <button
          type="button"
          onClick={() => select('events')}
          className="flex min-h-[44px] shrink-0 items-center gap-2.5 whitespace-nowrap rounded-[var(--radius-sm)] pr-2 text-left transition-opacity hover:opacity-85"
          aria-label="TicketWave home"
        >
          <TicketMark />
          <span className="font-display text-lg font-bold tracking-tight text-[var(--text)]">
            TicketWave
          </span>
        </button>

        {/* Zone 2: Primary navigation */}
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
          {items.map(({ id, label }) => {
            const active =
              currentView === id || (id === 'events' && currentView === 'event-detail');
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => select(id)}
                className={`min-h-[40px] whitespace-nowrap rounded-[var(--radius-sm)] px-3.5 py-2 text-sm font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-[var(--surface-alt)] font-semibold text-[var(--text)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Mode switch & account */}
        <div className="hidden shrink-0 items-center gap-3 md:flex">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)]"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            <span className="hidden text-xs font-medium lg:inline">{theme === 'dark' ? 'Light' : 'Dark'} mode</span>
          </button>
          {user ? (
            <>
              {currentRole !== 'ADMIN' && <button
                type="button"
                onClick={() => onRoleSwitch(currentRole === 'CUSTOMER' ? 'ORGANIZER' : 'CUSTOMER')}
                className="min-h-[40px] whitespace-nowrap rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-medium text-[var(--text)] transition-colors duration-150 hover:border-[var(--line-strong)] hover:bg-[var(--bg)]"
              >
                {currentRole === 'CUSTOMER' ? 'Host events' : 'Attend events'}
              </button>}
              <span className="max-w-36 truncate whitespace-nowrap text-sm font-medium text-[var(--text-muted)]">
                {user.name}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[40px] whitespace-nowrap rounded-[var(--radius-sm)] px-3 py-1.5 text-sm font-medium text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg)] hover:text-[var(--text)]"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="min-h-[40px] whitespace-nowrap rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)]"
            >
              Sign in
            </button>
          )}
        </div>

        {/* Theme toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text)] transition-colors hover:bg-[var(--bg)] md:hidden"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
        </button>

        {/* Mobile menu trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text)] transition-colors hover:bg-[var(--bg)] md:hidden"
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="border-t border-[var(--line)] bg-[var(--surface)] px-4 py-4 md:hidden">
          <nav className="grid gap-1" aria-label="Mobile navigation">
            {items.map(({ id, label }) => {
              const active =
                currentView === id || (id === 'events' && currentView === 'event-detail');
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => select(id)}
                  className={`flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-3 py-2.5 text-left text-base font-medium transition-colors ${
                    active
                      ? 'bg-[var(--surface-alt)] font-semibold text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            {user && currentRole !== 'ADMIN' && (
              <button
                type="button"
                onClick={() => {
                  onRoleSwitch(currentRole === 'CUSTOMER' ? 'ORGANIZER' : 'CUSTOMER');
                  setMobileOpen(false);
                }}
                className="flex min-h-[44px] items-center rounded-[var(--radius-sm)] px-3 py-2.5 text-left text-base font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
              >
                {currentRole === 'CUSTOMER' ? 'Switch to Host events' : 'Switch to Attend events'}
              </button>
            )}
          </nav>

          <div className="mt-4 pt-3">
            {user ? (
              <div className="space-y-2">
                <p className="px-3 text-sm text-[var(--text-muted)]">Signed in as {user.name}</p>
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    setMobileOpen(false);
                  }}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onOpenAuthModal();
                  setMobileOpen(false);
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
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
