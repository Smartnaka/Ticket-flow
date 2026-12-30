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

export class PaystackPaymentProvider implements PaymentProvider {
  public name = 'paystack';

  private get secretKey(): string {
    return resolveProviderSecretKey('paystack');
  }

  private get webhookSecret(): string {
    return resolveProviderWebhookSecret('paystack');
  }

  private get appUrl(): string {
    return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  }

  public async initializePayment(params: InitializePaymentParams): Promise<InitializePaymentResponse> {
    if (!this.secretKey) {
      throw new Error(
        'Paystack is not configured on the server. Set PAYSTACK_SECRET_KEY to process payments.'
      );
    }

    const customerEmail = params.email || params.customer_email || '';
    if (!customerEmail) {
      throw new Error('Customer email is required for Paystack checkout.');
    }

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: customerEmail,
        amount: params.amount_kobo,
        currency: params.currency || 'NGN',
        reference: params.reference,
        callback_url:
          params.callback_url || `${this.appUrl}/?ref=${encodeURIComponent(params.reference)}`,
        metadata: {
          order_id: params.order_id,
          reference: params.reference,
          customer_name: params.customer_name,
        },
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.status || !data.data?.authorization_url) {
      throw new Error(`Paystack API Error: ${data.message || 'Payment initialization failed'}`);
    }

    return {
      success: true,
      authorization_url: data.data.authorization_url,
      access_code: data.data.access_code || params.reference,
      reference: params.reference,
      provider: this.name,
    };
  }

  public async verifyPayment(reference: string): Promise<VerifyPaymentResponse> {
    if (!this.secretKey) {
      throw new Error(
        'Paystack is not configured on the server. Set PAYSTACK_SECRET_KEY to verify payments.'
      );
    }

    try {
      const res = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${this.secretKey}` },
        }
      );
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.status && data.data?.status === 'success') {
        return {
          success: true,
          status: 'SUCCESSFUL',
          reference,
          amount_kobo: Number(data.data.amount) || 0,
          currency: data.data.currency || 'NGN',
          channel: data.data.channel || 'paystack',
          paid_at: data.data.paid_at || new Date().toISOString(),
          raw_data: data.data,
        };
      }

      const gatewayStatus = String(data.data?.status || '').toLowerCase();
      return {
        success: false,
        status: gatewayStatus === 'ongoing' || gatewayStatus === 'pending' ? 'PENDING' : 'FAILED',
        reference,
        amount_kobo: 0,
        currency: data.data?.currency || 'NGN',
        channel: 'paystack',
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
        channel: 'paystack',
        paid_at: new Date().toISOString(),
        raw_data: { error: err.message },
      };
    }
  }

  public async refundPayment(params: RefundPaymentParams): Promise<RefundPaymentResponse> {
    if (!this.secretKey) {
      throw new Error('Paystack secret key is not configured for refunds.');
    }

    const response = await fetch('https://api.paystack.co/refund', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transaction: params.payment_reference,
        amount: params.amount_kobo,
        merchant_note: params.reason,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.status) {
      throw new Error(`Paystack refund failed: ${data.message || response.statusText}`);
    }
    return {
      success: true,
      refund_reference: String(data.data?.refund_reference || data.data?.id || ''),
      status: data.data?.status === 'processed' ? 'REFUNDED' : 'PENDING',
      amount_kobo: params.amount_kobo,
      raw_data: data.data,
    };
  }

  public verifyWebhookSignature(payloadRaw: string, signature: string): boolean {
    if (!signature || !this.webhookSecret) return false;
    const hmac = crypto.createHmac('sha512', this.webhookSecret);
    const expectedSignature = hmac.update(payloadRaw).digest('hex');
    const sigBuffer = Buffer.from(signature, 'utf-8');
    const expectedBuffer = Buffer.from(expectedSignature, 'utf-8');
    if (sigBuffer.length !== expectedBuffer.length) return false;
    return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
  }

  public generateWebhookSignature(payloadRaw: string): string {
    const hmac = crypto.createHmac('sha512', this.webhookSecret);
    return hmac.update(payloadRaw).digest('hex');
  }
}
