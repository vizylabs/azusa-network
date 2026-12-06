/**
 * Vercel Serverless Function: /api/stripe-status
 * Safe read-only diagnostic endpoint so the UI can detect whether Stripe is active (live/test)
 * and whether Embedded Checkout (STRIPE_PUBLISHABLE_KEY) is enabled. Never exposes secret keys.
 */

module.exports = function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  const pubKey = (process.env.STRIPE_PUBLISHABLE_KEY || '').trim();
  const hasLinks = Boolean(
    process.env.STRIPE_LINK_ASSOCIATE ||
      process.env.STRIPE_LINK_MINISTER ||
      process.env.STRIPE_LINK_CHURCH
  );

  let mode = 'unconfigured';
  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) {
    mode = 'live';
  } else if (key.startsWith('sk_test_') || key.startsWith('rk_test_')) {
    mode = 'test';
  } else if (hasLinks) {
    mode = 'payment_links';
  }

  const embeddedReady = Boolean(
    pubKey &&
      ((mode === 'live' && pubKey.startsWith('pk_live_')) ||
        (mode === 'test' && pubKey.startsWith('pk_test_')))
  );

  return res.status(200).json({
    ok: true,
    configured: mode !== 'unconfigured',
    mode,
    embeddedReady,
    webhookSecretConfigured: Boolean((process.env.STRIPE_WEBHOOK_SECRET || '').trim()),
  });
};
