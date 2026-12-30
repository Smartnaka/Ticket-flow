import crypto from 'crypto';
import { resolveProviderSecretKey, resolveProviderWebhookSecret } from './factory';
import {
  InitializePaymentParams,
  InitializePaymentResponse,
  PaymentProvider,
  RefundPaymentParams,
  RefundPaymentResponse,
  VerifyPaymentResponse,
} from './types';

function toKobo(amount: unknown): number {
  if (typeof amount === 'string' && amount.includes('.')) {
    const parsed = Number.parseFloat(amount);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
  }
  const num = Number(amount);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

export class BachsPaymentProvider implements PaymentProvider {
  public name = 'bachs';

  private get secretKey(): string {
    return resolveProviderSecretKey('bachs');
  }

  private get webhookSecret(): string {
    return resolveProviderWebhookSecret('bachs');
  }

  private get appUrl(): string {
    return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  }

  private get baseUrl(): string {
    const isTestKey =
      this.secretKey.startsWith('sk_sandbox_') ||
      this.secretKey.startsWith('bachs_sk_test') ||
      this.secretKey.includes('sandbox');
    return isTestKey ? 'https://sandbox-api.bachs.io' : 'https://api.bachs.io';
  }

  public async initializePayment(params: InitializePaymentParams): Promise<InitializePaymentResponse> {
    if (!this.secretKey) {
      throw new Error(
        'Bachs.io is not configured on the server. Set BACHS_SECRET_KEY to process payments.'
      );
    }

    const customerEmail = params.email || params.customer_email || '';
    const customerName = params.customer_name || params.metadata?.customer_name || 'Guest';
    const callbackUrl =
      params.callback_url || `${this.appUrl}/?ref=${encodeURIComponent(params.reference)}`;

    // Official Bachs Checkout Sessions API: POST /v1/checkout-sessions
    const response = await fetch(`${this.baseUrl}/v1/checkout-sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customer: {
          email: customerEmail,
          name: customerName,
        },
        pricing: {
          amount: (params.amount_kobo / 100).toFixed(2),
          currency: (params.currency || 'NGN').toUpperCase(),
        },
        success_url: callbackUrl,
        return_url: callbackUrl,
        metadata: {
          order_id: params.order_id,
          reference: params.reference,
          customer_name: customerName,
        },
      }),
    });

    const data = await response.json().catch(() => ({}));
    const authorizationUrl =
      data.checkout_url ||
      data.data?.checkout_url ||
      data.authorization_url ||
      data.data?.authorization_url ||
      data.link ||
      data.data?.link;

    if (!response.ok || !authorizationUrl) {
      const errMsg =
        data.message ||
        data.error?.message ||
        data.error ||
        data.detail ||
        `Bachs API returned HTTP ${response.status}: ${response.statusText}`;
      throw new Error(`Bachs API Error: ${errMsg}`);
    }

    return {
      success: true,
      authorization_url: authorizationUrl,
      access_code: data.id || data.data?.id || params.reference,
      reference: params.reference,
      provider: this.name,
    };
  }

  public async verifyPayment(referenceOrSessionId: string): Promise<VerifyPaymentResponse> {
    if (!this.secretKey) {
      throw new Error(
        'Bachs.io is not configured on the server. Set BACHS_SECRET_KEY to verify payments.'
      );
    }

    try {
      const sessionRes = await fetch(
        `${this.baseUrl}/v1/checkout-sessions/${encodeURIComponent(referenceOrSessionId)}`,
        {
          headers: { Authorization: `Bearer ${this.secretKey}` },
        }
      );

      let data = await sessionRes.json().catch(() => ({}));
      let ok = sessionRes.ok;

      // Fallback to collections endpoint if queried with a collection/payment reference
      if (!ok) {
        const colRes = await fetch(
          `${this.baseUrl}/v1/collections/${encodeURIComponent(referenceOrSessionId)}`,
          {
            headers: { Authorization: `Bearer ${this.secretKey}` },
          }
        );
        data = await colRes.json().catch(() => ({}));
        ok = colRes.ok;
      }

      if (ok && data) {
        const record = data.data || data;
        const statusStr = String(record.payment_status || record.status || '').toLowerCase();
        const isPaid =
          statusStr === 'paid' ||
          statusStr === 'succeeded' ||
          statusStr === 'successful' ||
          statusStr === 'accepted' ||
          statusStr === 'completed';
        const isPending = statusStr === 'open' || statusStr === 'pending' || statusStr === 'incomplete';

        const amountRaw =
          record.amount ??
          record.amount_total ??
          record.pricing?.amount ??
          record.total_amount ??
          0;

        return {
          success: isPaid,
          status: isPaid ? 'SUCCESSFUL' : isPending ? 'PENDING' : 'FAILED',
          reference: record.metadata?.reference || referenceOrSessionId,
          amount_kobo: toKobo(amountRaw),
          currency: String(record.currency || record.pricing?.currency || 'NGN').toUpperCase(),
          channel: record.payment_method || record.channel || 'bachs',
          paid_at: record.paid_at || new Date().toISOString(),
          raw_data: data,
        };
      }

      return {
        success: false,
        status: 'FAILED',
        reference: referenceOrSessionId,
        amount_kobo: 0,
        currency: 'NGN',
        channel: 'bachs',
        paid_at: new Date().toISOString(),
        raw_data: data,
      };
    } catch (err: any) {
      return {
        success: false,
        status: 'FAILED',
        reference: referenceOrSessionId,
        amount_kobo: 0,
        currency: 'NGN',
        channel: 'bachs',
        paid_at: new Date().toISOString(),
        raw_data: { error: err.message },
      };
    }
  }

  public async refundPayment(_params: RefundPaymentParams): Promise<RefundPaymentResponse> {
    throw new Error('Bachs refunds must be issued from your Bachs merchant dashboard.');
  }

  public verifyWebhookSignature(payloadRaw: string, signature: string): boolean {
    if (!signature || !this.webhookSecret) return false;
    // Support raw hex HMAC-SHA512 (classic) and HMAC-SHA256 (v2) signatures
    const candidates = [
      crypto.createHmac('sha512', this.webhookSecret).update(payloadRaw).digest('hex'),
      crypto.createHmac('sha256', this.webhookSecret).update(payloadRaw).digest('hex'),
    ];
    const sigBuffer = Buffer.from(signature.trim(), 'utf-8');
    return candidates.some((expected) => {
      const expectedBuffer = Buffer.from(expected, 'utf-8');
      if (sigBuffer.length !== expectedBuffer.length) return false;
      return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
    });
  }

  public generateWebhookSignature(payloadRaw: string): string {
    return crypto.createHmac('sha256', this.webhookSecret).update(payloadRaw).digest('hex');
  }
}
