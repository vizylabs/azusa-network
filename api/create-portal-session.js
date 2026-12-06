/**
 * Vercel Serverless Function: /api/create-portal-session
 * Creates a Stripe Customer Billing Portal session so ANCM members can securely
 * update their credit card / bank account, download receipts, or cancel online.
 *
 * Looks up the Stripe Customer ID using either:
 *   1. A recent Stripe Checkout sessionId (cs_...)
 *   2. The member's email address
 */

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeSecretKey) {
      return res.status(200).json({
        ok: false,
        stripeConfigured: false,
        error: 'Stripe billing portal will activate once STRIPE_SECRET_KEY is added in Vercel.',
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const sessionId = (body.sessionId || '').trim();
    const email = (body.email || '').trim().toLowerCase();

    let customerId = '';

    // 1. Resolve customer from Checkout Session ID if available
    if (sessionId && sessionId.startsWith('cs_')) {
      const sessRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: { Authorization: `Bearer ${stripeSecretKey}` },
        }
      );
      if (sessRes.ok) {
        const sessData = await sessRes.json();
        if (sessData && sessData.customer) {
          customerId =
            typeof sessData.customer === 'string' ? sessData.customer : sessData.customer.id;
        }
      }
    }

    // 2. Otherwise look up customer by email address
    if (!customerId && email) {
      const custRes = await fetch(
        `https://api.stripe.com/v1/customers?email=${encodeURIComponent(email)}&limit=1`,
        {
          headers: { Authorization: `Bearer ${stripeSecretKey}` },
        }
      );
      if (custRes.ok) {
        const custList = await custRes.json();
        if (custList && Array.isArray(custList.data) && custList.data.length > 0) {
          customerId = custList.data[0].id;
        }
      }
    }

    if (!customerId) {
      return res.status(404).json({
        ok: false,
        stripeConfigured: true,
        error:
          'No active Stripe billing profile was found for that email address. Please enter the email used during checkout.',
      });
    }

    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'azusanetwork.com';
    const returnUrl = `${proto}://${host}/`;

    const params = new URLSearchParams();
    params.append('customer', customerId);
    params.append('return_url', returnUrl);

    const portalRes = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    const portalData = await portalRes.json();
    if (!portalRes.ok || !portalData.url) {
      return res.status(portalRes.status || 500).json({
        ok: false,
        stripeConfigured: true,
        error:
          portalData && portalData.error && portalData.error.message
            ? portalData.error.message
            : 'Unable to open Stripe Billing Portal. Make sure Customer Portal is enabled in Stripe Settings.',
      });
    }

    return res.status(200).json({
      ok: true,
      stripeConfigured: true,
      portalUrl: portalData.url,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err && err.message ? err.message : 'Billing portal error',
    });
  }
};
