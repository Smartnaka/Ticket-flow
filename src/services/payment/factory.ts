import { BachsPaymentProvider } from './bachs';
import { PaystackPaymentProvider } from './paystack';
import { PaymentProvider } from './types';

export type SupportedProviderId = 'paystack' | 'bachs';

let currentProviderOverride: SupportedProviderId | null = null;

const paystackProvider = new PaystackPaymentProvider();
const bachsProvider = new BachsPaymentProvider();

const PROVIDER_ENV_KEYS: Record<SupportedProviderId, { secret: string; webhook: string }> = {
  paystack: { secret: 'PAYSTACK_SECRET_KEY', webhook: 'PAYSTACK_WEBHOOK_SECRET' },
  bachs: { secret: 'BACHS_SECRET_KEY', webhook: 'BACHS_WEBHOOK_SECRET' },
};

const PROVIDER_META: Record<
  SupportedProviderId,
  { label: string; description: string; logo_url: string }
> = {
  paystack: {
    label: 'Paystack',
    description: 'Cards, bank transfer and USSD',
    logo_url: '/images/paystack-logo.png',
  },
  bachs: {
    label: 'Bachs.io',
    description: 'Hosted checkout and transfers',
    logo_url: '/images/bachs-logo.svg',
  },
};

export function normalizeProviderId(providerName?: string): SupportedProviderId {
  const raw = (providerName || '').toLowerCase().trim();
  if (raw === 'bachs' || raw === 'bachs.io') return 'bachs';
  return 'paystack';
}

export function resolveProviderSecretKey(providerId: SupportedProviderId): string {
  const specific = process.env[PROVIDER_ENV_KEYS[providerId].secret]?.trim();
  if (specific) return specific;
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

export function isProviderConfigured(providerId: SupportedProviderId): boolean {
  return Boolean(resolveProviderSecretKey(providerId));
}

export function getProviderLabel(providerId: SupportedProviderId): string {
  return PROVIDER_META[providerId].label;
}

export function getPaymentProvider(providerName?: string): PaymentProvider {
  const selected = normalizeProviderId(providerName || getCurrentProviderName());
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
  const ids: SupportedProviderId[] = ['paystack', 'bachs'];

  const providers = ids.map((id) => {
    const configured = isProviderConfigured(id);
    return {
      id,
      label: PROVIDER_META[id].label,
      description: PROVIDER_META[id].description,
      logo_url: PROVIDER_META[id].logo_url,
      configured,
      available: configured,
    };
  });

  const configuredDefault = getCurrentProviderName();
  const preferred =
    providers.find((p) => p.id === configuredDefault && p.configured) ||
    providers.find((p) => p.configured) ||
    providers.find((p) => p.id === configuredDefault) ||
    providers[0];

  return {
    default_provider: preferred.id,
    providers,
  };
}
