import { Calendar, Ticket, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { User } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: User, token: string) => void;
  initialMode?: 'login' | 'register' | 'forgot' | 'reset';
  resetToken?: string | null;
}

function friendlyGoogleAuthError(err: any): string {
  const code = err?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled. Select the button below when you are ready.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This app domain is not allowlisted in Firebase Auth yet.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Could not reach Google. Check your connection and try again.';
  }
  return err?.message || 'Could not complete Google sign-in. Try again.';
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { signInWithGoogle, getIdToken } = useAuth();
  const [selectedRole, setSelectedRole] = useState<'CUSTOMER' | 'ORGANIZER'>('CUSTOMER');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setError('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const handleGoogleContinue = async () => {
    if (loading) return;
    setError('');
    setLoading(true);

    try {
      sessionStorage.setItem('tw_preferred_role', selectedRole);
      await signInWithGoogle();
      const idToken = await getIdToken();
      if (!idToken) {
        throw new Error('Google sign-in finished, but no session token came back. Try again.');
      }

      const res = await fetch('/api/auth/firebase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ preferred_role: selectedRole }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.user) {
        throw new Error(data?.error || 'Could not sync your Google account. Try again.');
      }

      sessionStorage.removeItem('tw_preferred_role');
      onSuccess(data.user as User, idToken);
      onClose();
    } catch (err: any) {
      sessionStorage.removeItem('tw_preferred_role');
      setError(friendlyGoogleAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C1421]/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md space-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="Close sign in dialog"
          className="absolute right-3 top-3 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="space-y-2 pr-10">
          <h2
            id="auth-modal-title"
            className="font-display text-2xl font-bold tracking-tight text-[var(--text)]"
          >
            Sign in to TicketWave
          </h2>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Use your Google account to buy tickets, store QR passes, or publish events.
          </p>
        </div>

        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold text-[var(--text)]">
            How will you use TicketWave?
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={selectedRole === 'CUSTOMER'}
              onClick={() => setSelectedRole('CUSTOMER')}
              className={`flex min-h-[72px] flex-col items-start gap-1 rounded-[var(--radius-md)] border p-3.5 text-left transition-colors duration-150 ${
                selectedRole === 'CUSTOMER'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--line-strong)] hover:text-[var(--text)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Ticket
                  className={`h-4 w-4 ${selectedRole === 'CUSTOMER' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[var(--text)]">Attend events</span>
              </div>
              <span className="text-xs text-[var(--text-muted)]">Buy passes and view receipts</span>
            </button>

            <button
              type="button"
              aria-pressed={selectedRole === 'ORGANIZER'}
              onClick={() => setSelectedRole('ORGANIZER')}
              className={`flex min-h-[72px] flex-col items-start gap-1 rounded-[var(--radius-md)] border p-3.5 text-left transition-colors duration-150 ${
                selectedRole === 'ORGANIZER'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--line-strong)] hover:text-[var(--text)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Calendar
                  className={`h-4 w-4 ${selectedRole === 'ORGANIZER' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[var(--text)]">Host events</span>
              </div>
              <span className="text-xs text-[var(--text-muted)]">Sell tickets and scan passes</span>
            </button>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            You can switch modes anytime from the header after signing in.
          </p>
        </fieldset>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-3.5 text-sm font-medium text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleContinue}
          disabled={loading}
          className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-4 py-3 text-sm font-semibold text-[var(--text)] transition-colors duration-150 hover:bg-[var(--bg)] disabled:opacity-60"
        >
          <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
            />
          </svg>
          <span>{loading ? 'Signing in with Google...' : 'Continue with Google'}</span>
        </button>

        <p className="text-center text-xs text-[var(--text-muted)]">
          Sign-in runs through Firebase Authentication.
        </p>
      </div>
    </div>
  );
};
