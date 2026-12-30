import { BachsSandboxProvider } from './bachs';
import { FlutterwaveSandboxProvider } from './flutterwave';
import { PaystackSandboxProvider } from './paystack';
import { PaymentProvider } from './types';

export type SupportedProviderId = 'paystack' | 'flutterwave' | 'bachs';

let currentProviderOverride: SupportedProviderId | null = null;

const paystackProvider = new PaystackSandboxProvider();
const flutterwaveProvider = new FlutterwaveSandboxProvider();
const bachsProvider = new BachsSandboxProvider();

const PROVIDER_ENV_KEYS: Record<SupportedProviderId, { secret: string; webhook: string }> = {
  paystack: { secret: 'PAYSTACK_SECRET_KEY', webhook: 'PAYSTACK_WEBHOOK_SECRET' },
  flutterwave: { secret: 'FLUTTERWAVE_SECRET_KEY', webhook: 'FLUTTERWAVE_WEBHOOK_SECRET' },
  bachs: { secret: 'BACHS_SECRET_KEY', webhook: 'BACHS_WEBHOOK_SECRET' },
};

const PROVIDER_LABELS: Record<SupportedProviderId, { label: string; description: string }> = {
  paystack: { label: 'Paystack', description: 'Cards, Bank Transfer & USSD' },
  flutterwave: { label: 'Flutterwave', description: 'Cards, Mobile Money & Bank' },
  bachs: { label: 'Bachs.io', description: 'Instant Collections & Transfers' },
};

export function normalizeProviderId(providerName?: string): SupportedProviderId {
  const raw = (providerName || '').toLowerCase().trim();
  if (raw === 'flutterwave') return 'flutterwave';
  if (raw === 'bachs' || raw === 'bachs.io') return 'bachs';
  return 'paystack';
}

export function resolveProviderSecretKey(providerId: SupportedProviderId): string {
  const specific = process.env[PROVIDER_ENV_KEYS[providerId].secret]?.trim();
  if (specific) return specific;
  // Shared PAYMENT_SECRET_KEY applies only to the explicitly configured PAYMENT_PROVIDER
  const envDefault = normalizeProviderId(process.env.PAYMENT_PROVIDER || 'paystack');
  if (envDefault === providerId && process.env.PAYMENT_SECRET_KEY?.trim()) {
    return process.env.PAYMENT_SECRET_KEY.trim();
  }
  return '';
}

export function resolveProviderWebhookSecret(providerId: SupportedProviderId): string {
  const specific = process.env[PROVIDER_ENV_KEYS[providerId].webhook]?.trim();
  if (specific) return specific;
  const envDefault = normalizeProviderId(process.env.PAYMENT_PROVIDER || 'paystack');
  if (envDefault === providerId && process.env.PAYMENT_WEBHOOK_SECRET?.trim()) {
    return process.env.PAYMENT_WEBHOOK_SECRET.trim();
  }
  return '';
}

export function isSandboxCheckoutAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

export function isProviderConfigured(providerId: SupportedProviderId): boolean {
  return Boolean(resolveProviderSecretKey(providerId));
}

export function buildSandboxCheckoutUrl(callbackUrl: string | undefined, reference: string, providerId: SupportedProviderId): string {
  let origin = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  if (callbackUrl) {
    try {
      const parsed = new URL(callbackUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origin = parsed.origin;
      }
    } catch {
      // Keep fallback origin
    }
  }
  return `${origin}/?sandbox_pay=${encodeURIComponent(reference)}&provider=${encodeURIComponent(providerId)}`;
}

export function getPaymentProvider(providerName?: string): PaymentProvider {
  const selected = normalizeProviderId(providerName || getCurrentProviderName());
  if (selected === 'flutterwave') return flutterwaveProvider;
  if (selected === 'bachs') return bachsProvider;
  return paystackProvider;
}

export function setPaymentProviderDefault(providerName: SupportedProviderId) {
  currentProviderOverride = providerName;
}

export function getCurrentProviderName(): SupportedProviderId {
  if (currentProviderOverride) return currentProviderOverride;
  return normalizeProviderId(process.env.PAYMENT_PROVIDER || 'paystack');
}

export function getAvailableProviders() {
  const sandboxAllowed = isSandboxCheckoutAllowed();
  const ids: SupportedProviderId[] = ['paystack', 'flutterwave', 'bachs'];

  const providers = ids.map((id) => {
    const configured = isProviderConfigured(id);
    const mode: 'live' | 'sandbox' | 'unavailable' = configured
      ? 'live'
      : sandboxAllowed
      ? 'sandbox'
      : 'unavailable';
    return {
      id,
      label: PROVIDER_LABELS[id].label,
      description: PROVIDER_LABELS[id].description,
      configured,
      available: mode !== 'unavailable',
      mode,
    };
  });

  const configuredDefault = getCurrentProviderName();
  const preferred =
    providers.find((p) => p.id === configuredDefault && p.mode === 'live') ||
    providers.find((p) => p.mode === 'live') ||
    providers.find((p) => p.id === configuredDefault && p.available) ||
    providers.find((p) => p.available) ||
    providers[0];

  return {
    default_provider: preferred.id,
    sandbox_mode: preferred.mode === 'sandbox',
    providers,
  };
}
