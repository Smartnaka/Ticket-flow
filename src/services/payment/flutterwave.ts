import crypto from 'crypto';
import {
  buildSandboxCheckoutUrl,
  isSandboxCheckoutAllowed,
  resolveProviderSecretKey,
  resolveProviderWebhookSecret,
} from './factory';
import {
  InitializePaymentParams,
  InitializePaymentResponse,
  PaymentProvider,
  RefundPaymentParams,
  RefundPaymentResponse,
  VerifyPaymentResponse,
} from './types';

export class FlutterwaveSandboxProvider implements PaymentProvider {
  public name = 'flutterwave';

  private get secretKey(): string {
    return resolveProviderSecretKey('flutterwave');
  }

  private get webhookSecret(): string {
    return resolveProviderWebhookSecret('flutterwave');
  }

  private get appUrl(): string {
    return process.env.APP_URL || 'http://localhost:3000';
  }

  public async initializePayment(params: InitializePaymentParams): Promise<InitializePaymentResponse> {
    if (!this.secretKey) {
      if (isSandboxCheckoutAllowed()) {
        return {
          success: true,
          authorization_url: buildSandboxCheckoutUrl(params.callback_url, params.reference, 'flutterwave'),
          access_code: `sandbox_${params.reference}`,
          reference: params.reference,
          provider: this.name,
        };
      }
      throw new Error(
        'Flutterwave is not configured on the server. Set FLUTTERWAVE_SECRET_KEY or PAYMENT_SECRET_KEY to accept live payments.',
      );
    }

    const customerEmail = params.email || params.customer_email || 'customer@example.com';
    const customerName = params.customer_name || 'Valued Customer';

    const response = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: params.reference,
        amount: params.amount_kobo / 100,
        currency: params.currency || 'NGN',
        redirect_url: params.callback_url || `${this.appUrl}/?ref=${encodeURIComponent(params.reference)}`,
        customer: {
          email: customerEmail,
          name: customerName,
        },
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== 'success' || !data.data?.link) {
      throw new Error(`Flutterwave API Error: ${data.message || 'Payment initialization failed'}`);
    }

    return {
      success: true,
      authorization_url: data.data.link,
      access_code: params.reference,
      reference: params.reference,
      provider: this.name,
    };
  }

  public async verifyPayment(reference: string): Promise<VerifyPaymentResponse> {
    if (!this.secretKey) {
      return {
        success: false,
        status: isSandboxCheckoutAllowed() ? 'PENDING' : 'FAILED',
        reference,
        amount_kobo: 0,
        currency: 'NGN',
        channel: 'flutterwave_sandbox',
        paid_at: new Date().toISOString(),
        raw_data: {
          mode: isSandboxCheckoutAllowed() ? 'sandbox' : 'unconfigured',
          error: isSandboxCheckoutAllowed() ? undefined : 'FLUTTERWAVE_SECRET_KEY missing',
        },
      };
    }

    try {
      const res = await fetch(
        `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${this.secretKey}` },
        },
      );
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.status === 'success' && data.data?.status === 'successful') {
        return {
          success: true,
          status: 'SUCCESSFUL',
          reference,
          amount_kobo: Math.round((data.data.amount || 0) * 100),
          currency: data.data.currency || 'NGN',
          channel: data.data.payment_type || 'flutterwave',
          paid_at: data.data.created_at || new Date().toISOString(),
          raw_data: data.data,
        };
      }
      return {
        success: false,
        status: 'FAILED',
        reference,
        amount_kobo: 0,
        currency: 'NGN',
        channel: 'flutterwave',
        paid_at: new Date().toISOString(),
        raw_data: data,
      };
    } catch (err: any) {
      return {
        success: false,
        status: 'FAILED',
        reference,
        amount_kobo: 0,
        currency: 'NGN',
        channel: 'flutterwave',
        paid_at: new Date().toISOString(),
        raw_data: { error: err.message },
      };
    }
  }

  public async refundPayment(params: RefundPaymentParams): Promise<RefundPaymentResponse> {
    if (!this.secretKey && isSandboxCheckoutAllowed()) {
      return {
        success: true,
        refund_reference: `sandbox_flw_ref_${Date.now()}`,
        status: 'REFUNDED',
        amount_kobo: params.amount_kobo,
        raw_data: { mode: 'sandbox' },
      };
    }
    throw new Error('Flutterwave refunds require a provider transaction ID, which is not yet persisted for this provider.');
  }

  public verifyWebhookSignature(_payloadRaw: string, signature: string): boolean {
    if (!signature || !this.webhookSecret) return false;
    const sigBuffer = Buffer.from(signature, 'utf-8');
    const expectedBuffer = Buffer.from(this.webhookSecret, 'utf-8');
    if (sigBuffer.length !== expectedBuffer.length) return false;
    return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
  }
}
