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
    return 'Google sign-in was cancelled. Click the button below when you are ready.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This app domain is not yet allowlisted in Firebase Auth. Please contact the app owner.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google. Check your internet connection and try again.';
  }
  return err?.message || 'Could not complete Google sign-in. Please try again.';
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
        throw new Error('Google sign-in completed, but no session token was returned. Please try again.');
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
        throw new Error(data?.error || 'Could not sync your Google account. Please try again.');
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="relative w-full max-w-md space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-lg sm:p-8">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="space-y-1.5 pr-6">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-white">
            <Ticket className="h-5 w-5" />
          </div>
          <h2 className="pt-2 text-xl font-bold text-zinc-950">Sign in to TicketWave</h2>
          <p className="text-xs leading-relaxed text-zinc-600">
            Use your Google account to buy tickets, keep QR passes, or publish and manage events.
          </p>
        </div>

        {/* Account intent picker for first-time Google sign-in */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-zinc-700">New here? Choose how you plan to use TicketWave</span>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedRole('CUSTOMER')}
              className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition ${
                selectedRole === 'CUSTOMER'
                  ? 'border-teal-700 bg-teal-50 text-teal-950'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Ticket className={`h-4 w-4 ${selectedRole === 'CUSTOMER' ? 'text-teal-700' : 'text-zinc-500'}`} />
              <span className="text-xs font-bold">Attend Events</span>
              <span className="text-[11px] text-zinc-600">Buy passes &amp; view receipts</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRole('ORGANIZER')}
              className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition ${
                selectedRole === 'ORGANIZER'
                  ? 'border-teal-700 bg-teal-50 text-teal-950'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Calendar className={`h-4 w-4 ${selectedRole === 'ORGANIZER' ? 'text-teal-700' : 'text-zinc-500'}`} />
              <span className="text-xs font-bold">Host Events</span>
              <span className="text-[11px] text-zinc-600">Sell tickets &amp; scan QRs</span>
            </button>
          </div>
          <p className="text-[11px] text-zinc-500">Existing accounts keep their saved role. You can switch later anytime.</p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleContinue}
          disabled={loading}
          className="flex w-full items-center justify-center gap-3 rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 shadow-sm transition hover:bg-zinc-50 disabled:opacity-60"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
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

        <p className="text-center text-[11px] text-zinc-500">
          Secured by Google sign-in via Firebase Authentication.
        </p>
      </div>
    </div>
  );
};
