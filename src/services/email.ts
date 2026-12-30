import { db } from '../db/database';
import { SentEmail } from '../types';

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isPlaceholderConfig(value: string): boolean {
  return /replace[-_ ]?with|your[-_ ]|placeholder|changeme|example\.com/i.test(value.trim());
}

export interface EmailDeliveryOptions {
  sandbox?: boolean;
}

export class EmailService {
  private static async deliver(
    to: string,
    subject: string,
    html: string,
    options?: EmailDeliveryOptions
  ): Promise<{ delivered: boolean; skipped?: string }> {
    if (options?.sandbox) {
      return { delivered: false, skipped: 'sandbox_mode' };
    }

    const apiKey = (process.env.EMAIL_PROVIDER_KEY || '').trim();
    const from = (process.env.FROM_EMAIL || '').trim();
    const isProduction = process.env.NODE_ENV === 'production';

    if (!apiKey || !from || isPlaceholderConfig(apiKey) || isPlaceholderConfig(from)) {
      if (isProduction) {
        throw new Error('Valid EMAIL_PROVIDER_KEY and FROM_EMAIL are required in production.');
      }
      return { delivered: false, skipped: 'missing_or_placeholder_credentials' };
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      const detail = typeof errorBody?.message === 'string' ? `: ${errorBody.message}` : '';
      if (!isProduction && (response.status === 401 || response.status === 403)) {
        console.warn(
          `[email] Skipped live delivery in development because email provider rejected credentials (HTTP ${response.status}). Check EMAIL_PROVIDER_KEY and FROM_EMAIL.`
        );
        return { delivered: false, skipped: `provider_http_${response.status}` };
      }
      throw new Error(`Email delivery failed with HTTP ${response.status}${detail}`);
    }

    return { delivered: true };
  }

  public static async sendTicketConfirmationEmail(
    to: string,
    data: {
      orderId: string;
      customerName: string;
      eventTitle: string;
      ticketCount: number;
      totalAmountFormatted: string;
    },
    options?: EmailDeliveryOptions
  ) {
    const subject = `Your Tickets for ${data.eventTitle} - Order #${data.orderId}`;
    const template = 'TICKET_CONFIRMATION';

    const sentEmail: SentEmail = {
      id: `eml_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      to,
      subject,
      template,
      data_json: JSON.stringify(data),
      sent_at: new Date().toISOString(),
    };

    db.sentEmails.unshift(sentEmail);
    try {
      await this.deliver(
        to,
        subject,
        `<p>Hi ${escapeHtml(data.customerName)}, your ${escapeHtml(String(data.ticketCount))} ticket(s) for <strong>${escapeHtml(data.eventTitle)}</strong> (${escapeHtml(data.totalAmountFormatted)}) are confirmed.</p>`,
        options
      );
    } finally {
      db.persistState();
    }
    return sentEmail;
  }

  public static async sendPaymentFailedEmail(
    to: string,
    data: { orderId: string; customerName: string; reason: string },
    options?: EmailDeliveryOptions
  ) {
    const subject = `Payment Failed - Order #${data.orderId}`;
    const template = 'PAYMENT_FAILED';

    const sentEmail: SentEmail = {
      id: `eml_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      to,
      subject,
      template,
      data_json: JSON.stringify(data),
      sent_at: new Date().toISOString(),
    };

    db.sentEmails.unshift(sentEmail);
    try {
      await this.deliver(
        to,
        subject,
        `<p>Hi ${escapeHtml(data.customerName)}, we could not complete payment for order ${escapeHtml(data.orderId)}. ${escapeHtml(data.reason)}</p>`,
        options
      );
    } finally {
      db.persistState();
    }
    return sentEmail;
  }

  public static async sendRefundInitiatedEmail(
    to: string,
    data: { orderId: string; refundAmountFormatted: string; reason: string },
    options?: EmailDeliveryOptions
  ) {
    const subject = `Refund Processed for Order #${data.orderId}`;
    const template = 'REFUND_PROCESSED';

    const sentEmail: SentEmail = {
      id: `eml_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      to,
      subject,
      template,
      data_json: JSON.stringify(data),
      sent_at: new Date().toISOString(),
    };

    db.sentEmails.unshift(sentEmail);
    try {
      await this.deliver(
        to,
        subject,
        `<p>Your refund for order ${escapeHtml(data.orderId)} (${escapeHtml(data.refundAmountFormatted)}) is being processed. Reason: ${escapeHtml(data.reason)}</p>`,
        options
      );
    } finally {
      db.persistState();
    }
    return sentEmail;
  }

  public static async sendPasswordResetEmail(
    to: string,
    data: { name: string; resetUrl: string; token: string },
    options?: EmailDeliveryOptions
  ) {
    const subject = `Reset Your TicketWave Password`;
    const template = 'PASSWORD_RESET';

    const sentEmail: SentEmail = {
      id: `eml_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      to,
      subject,
      template,
      data_json: JSON.stringify(data),
      sent_at: new Date().toISOString(),
    };

    db.sentEmails.unshift(sentEmail);
    try {
      await this.deliver(
        to,
        subject,
        `<p>Hi ${escapeHtml(data.name)}, reset your password using this link: <a href="${escapeHtml(data.resetUrl)}">Reset password</a></p>`,
        options
      );
    } finally {
      db.persistState();
    }
    return sentEmail;
  }

  public static async sendWelcomeEmail(
    to: string,
    data: { name: string; role: string },
    options?: EmailDeliveryOptions
  ) {
    const subject = `Welcome to TicketWave, ${data.name}!`;
    const template = 'WELCOME';

    const sentEmail: SentEmail = {
      id: `eml_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      to,
      subject,
      template,
      data_json: JSON.stringify(data),
      sent_at: new Date().toISOString(),
    };

    db.sentEmails.unshift(sentEmail);
    try {
      await this.deliver(
        to,
        subject,
        `<p>Welcome to TicketWave, ${escapeHtml(data.name)}.</p>`,
        options
      );
    } finally {
      db.persistState();
    }
    return sentEmail;
  }
}
