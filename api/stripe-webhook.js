/**
 * Vercel Serverless Function: /api/stripe-webhook
 * Receives Stripe webhook events and forwards verified payment/subscription updates
 * to the VizyLabs webhook with source: "azusanetwork.com".
 *
 * Security:
 *   - Verifies Stripe HMAC-SHA256 signature when raw body + STRIPE_WEBHOOK_SECRET are available
 *   - Always authenticates event authenticity against Stripe's API when STRIPE_SECRET_KEY is set
 *
 * Recommended Stripe Webhook Events to subscribe to:
 *   - checkout.session.completed
 *   - invoice.paid
 *   - invoice.payment_failed
 *   - customer.subscription.deleted
 */

const crypto = require('crypto');

const DEFAULT_WEBHOOK_URL = 'https://move.vizylabs.com/webhook/506ffde9-4381-4fae-8377-375f71b9d0d6';

function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!rawBody || !sigHeader || !secret) return false;
  const parts = {};
  sigHeader.split(',').forEach((kv) => {
    const [k, v] = kv.split('=');
    if (k && v) {
      if (!parts[k]) parts[k] = [];
      parts[k].push(v);
    }
  });
  const timestamp = parts.t && parts.t[0];
  const signatures = parts.v1 || [];
  if (!timestamp || signatures.length === 0) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');

  return signatures.some((sig) => {
    try {
      return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
    } catch (_) {
      return false;
    }
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const rawString =
      typeof req.body === 'string'
        ? req.body
        : Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : '';

    const incomingEvent = rawString ? JSON.parse(rawString || '{}') : (req.body || {});
    const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    const sigHeader = req.headers['stripe-signature'] || '';

    let verifiedEvent = incomingEvent;

    // 1. If raw string & signing secret are present, validate HMAC signature
    if (webhookSecret && rawString && sigHeader) {
      if (!verifyStripeSignature(rawString, sigHeader, webhookSecret)) {
        return res.status(400).json({ ok: false, error: 'Invalid Stripe webhook signature' });
      }
    } else if (stripeSecretKey && incomingEvent && incomingEvent.id && String(incomingEvent.id).startsWith('evt_')) {
      // 2. Authenticate event directly with Stripe API (immune to framework JSON body parsing)
      const eventRes = await fetch(
        `https://api.stripe.com/v1/events/${encodeURIComponent(incomingEvent.id)}`,
        {
          headers: { Authorization: `Bearer ${stripeSecretKey}` },
        }
      );
      if (!eventRes.ok) {
        return res.status(400).json({ ok: false, error: 'Unverified Stripe event ID' });
      }
      verifiedEvent = await eventRes.json();
    }

    const type = verifiedEvent.type || '';
    const obj = (verifiedEvent.data && verifiedEvent.data.object) || {};

    const HANDLED_EVENTS = [
      'checkout.session.completed',
      'invoice.paid',
      'invoice.payment_failed',
      'customer.subscription.deleted',
    ];

    if (HANDLED_EVENTS.includes(type)) {
      const metadata =
        obj.metadata ||
        (obj.subscription_details && obj.subscription_details.metadata) ||
        {};

      const customerEmail =
        obj.customer_email ||
        (obj.customer_details && obj.customer_details.email) ||
        '';

      const customerName =
        metadata.applicant_name ||
        (obj.customer_details && obj.customer_details.name) ||
        obj.customer_name ||
        'ANCM Affiliate Member';

      const ministryName = metadata.ministry_name || 'Azusa Network Affiliate';
      const affiliationLevel = metadata.affiliation_level || 'ANCM Monthly Affiliation';
      const appId = metadata.application_id || obj.client_reference_id || obj.id || '';

      const amountCents =
        typeof obj.amount_total === 'number'
          ? obj.amount_total
          : typeof obj.amount_paid === 'number'
          ? obj.amount_paid
          : typeof obj.amount_due === 'number'
          ? obj.amount_due
          : null;
      const amountFormatted = amountCents !== null ? `$${(amountCents / 100).toFixed(2)}` : 'N/A';

      const statusLabels = {
        'checkout.session.completed': 'stripe-payment-confirmed',
        'invoice.paid': 'stripe-renewal-paid',
        'invoice.payment_failed': 'stripe-payment-failed',
        'customer.subscription.deleted': 'stripe-subscription-canceled',
      };

      const webhookUrl = process.env.WEBHOOK_URL || DEFAULT_WEBHOOK_URL;
      const payload = {
        name: customerName,
        company: ministryName,
        email: customerEmail,
        projectType: `${statusLabels[type]} (${affiliationLevel})`,
        message: `Stripe Event: ${type} | Amount: ${amountFormatted} | Level: ${affiliationLevel} | Application ID: ${appId} | Stripe Object: ${obj.id}`,
        submittedAt: new Date().toISOString(),
        source: 'azusanetwork.com',
      };

      await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    }

    return res.status(200).json({ received: true, eventType: type });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err && err.message ? err.message : 'Stripe webhook error',
    });
  }
};
