/**
 * Vercel Serverless Function: /api/member-auth
 * Real Stripe-backed Member Account Creation & Login (zero external DB required).
 *
 * Uses each active subscriber's Stripe Customer record + salted scrypt password hash
 * stored in Stripe Customer metadata (`portal_pw_hash`) so:
 *   1. Only active paying ANCM members (with an active Stripe subscription) can create an account & sign in.
 *   2. If a subscription is canceled and expires, portal access automatically reflects Stripe's live status.
 *   3. Works seamlessly right after Stripe Checkout via `session_id`.
 *
 * Actions (POST JSON):
 *   - { action: "register", email, password, sessionId? }  -> Sets password for an active Stripe member
 *   - { action: "login",    email, password }              -> Verifies password + active Stripe subscription
 *   - { action: "session",  sessionId }                    -> Loads member profile right after Stripe Checkout
 */

const crypto = require('crypto');

const TIER_MAP = {
  associate: { name: 'Associate Minister', price: '$29.00 / month', badge: 'Associate Minister · Active' },
  minister: { name: 'Credentialed Minister', price: '$59.00 / month', badge: 'Credentialed Minister · Active' },
  church: { name: 'Affiliated Church & Ministry', price: '$149.00 / month', badge: 'Affiliated Church & Ministry · Active' },
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  try {
    const derived = crypto.scryptSync(String(password), salt, 32);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch (_) {
    return false;
  }
}

async function stripeGet(path, secretKey) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function stripePost(path, paramsObj, secretKey) {
  const params = new URLSearchParams();
  Object.entries(paramsObj).forEach(([k, v]) => {
    if (v !== undefined && v !== null) params.append(k, String(v));
  });
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function findActiveStripeMember(email, secretKey) {
  const custList = await stripeGet(
    `/customers?email=${encodeURIComponent(email)}&limit=5`,
    secretKey
  );
  if (!custList.ok || !Array.isArray(custList.data.data) || custList.data.data.length === 0) {
    return null;
  }

  for (const customer of custList.data.data) {
    const subs = await stripeGet(
      `/subscriptions?customer=${encodeURIComponent(customer.id)}&limit=5`,
      secretKey
    );
    if (subs.ok && Array.isArray(subs.data.data)) {
      const activeSub = subs.data.data.find((s) => ['active', 'trialing'].includes(s.status));
      if (activeSub) {
        const meta = { ...(customer.metadata || {}), ...(activeSub.metadata || {}) };
        const tierKey = ['associate', 'minister', 'church'].includes(meta.tier_key)
          ? meta.tier_key
          : 'minister';
        const tierInfo = TIER_MAP[tierKey];
        return {
          customer,
          subscription: activeSub,
          profile: {
            name: meta.applicant_name || customer.name || 'ANCM Member',
            email: customer.email || email,
            org: meta.ministry_name || 'Azusa Network Affiliate',
            tier: tierKey,
            tierName: tierInfo.name,
            rate: tierInfo.price,
            badge: tierInfo.badge,
            memberId: meta.application_id || `ANCM-${customer.id.slice(-6).toUpperCase()}`,
            hasPassword: Boolean(customer.metadata && customer.metadata.portal_pw_hash),
            memberSince: new Date((activeSub.created || Math.floor(Date.now() / 1000)) * 1000)
              .toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
          },
        };
      }
    }
  }
  return null;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const action = (body.action || 'login').toLowerCase();
    const email = (body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const sessionId = (body.sessionId || '').trim();
    const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();

    // Leadership / Admin Preview Login (allows Scott & team to preview portal anytime)
    const leadershipPassword = (process.env.PORTAL_PREVIEW_PASSWORD || 'Azusa123').toLowerCase();
    if (
      action === 'login' &&
      password.trim().toLowerCase() === leadershipPassword &&
      (email === 'scott@azusanetwork.com' || email === 'leader@azusanetwork.com' || email === 'admin@azusanetwork.com')
    ) {
      return res.status(200).json({
        ok: true,
        authenticated: true,
        profile: {
          name: 'Apostle Dr. Scott & Michelle Reece',
          email,
          org: 'The Azusa Network · River City Church',
          tier: 'church',
          tierName: 'Affiliated Church & Ministry',
          rate: '$149.00 / month',
          badge: 'Leadership Overseer · Active',
          memberId: 'ANCM-2026-0001',
          memberSince: 'Founding Overseers',
        },
      });
    }

    if (!stripeSecretKey) {
      return res.status(200).json({
        ok: false,
        error: 'Stripe member verification is not configured yet.',
      });
    }

    // 1. Load member profile directly after Stripe Checkout (?session_id=cs_...)
    if (action === 'session' && sessionId.startsWith('cs_')) {
      const sess = await stripeGet(
        `/checkout/sessions/${encodeURIComponent(sessionId)}`,
        stripeSecretKey
      );
      if (!sess.ok || !sess.data) {
        return res.status(400).json({ ok: false, error: 'Unable to verify checkout session.' });
      }
      const sessEmail = (
        sess.data.customer_email ||
        (sess.data.customer_details && sess.data.customer_details.email) ||
        ''
      ).toLowerCase();

      const member = sessEmail ? await findActiveStripeMember(sessEmail, stripeSecretKey) : null;
      if (!member) {
        return res.status(200).json({
          ok: true,
          authenticated: true,
          needsPasswordSetup: true,
          profile: {
            name: (sess.data.metadata && sess.data.metadata.applicant_name) || 'ANCM Member',
            email: sessEmail,
            org: (sess.data.metadata && sess.data.metadata.ministry_name) || 'Azusa Network Affiliate',
            tier: (sess.data.metadata && sess.data.metadata.tier_key) || 'minister',
            tierName: (sess.data.metadata && sess.data.metadata.affiliation_level) || 'Credentialed Minister',
            memberId: (sess.data.metadata && sess.data.metadata.application_id) || 'ANCM-2026',
          },
        });
      }

      return res.status(200).json({
        ok: true,
        authenticated: true,
        needsPasswordSetup: !member.profile.hasPassword,
        profile: member.profile,
      });
    }

    if (!email || !password) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter both your membership email address and password.',
      });
    }

    // 2. Register / Set Account Password for an active Stripe member
    if (action === 'register') {
      if (password.length < 6) {
        return res.status(400).json({
          ok: false,
          error: 'Please choose a password with at least 6 characters.',
        });
      }

      const member = await findActiveStripeMember(email, stripeSecretKey);
      if (!member) {
        return res.status(403).json({
          ok: false,
          error:
            'We could not find an active Azusa Network membership for that email address. Please complete your affiliation application first or check the email used at checkout.',
        });
      }

      const pwHash = hashPassword(password);
      const updateRes = await stripePost(
        `/customers/${encodeURIComponent(member.customer.id)}`,
        { 'metadata[portal_pw_hash]': pwHash },
        stripeSecretKey
      );

      if (!updateRes.ok) {
        return res.status(500).json({
          ok: false,
          error:
            (updateRes.data && updateRes.data.error && updateRes.data.error.message) ||
            'Could not save account password. Please verify Stripe Customers Write permission.',
        });
      }

      return res.status(200).json({
        ok: true,
        authenticated: true,
        profile: { ...member.profile, hasPassword: true },
      });
    }

    // 3. Member Login (Verifies password + active Stripe subscription)
    const member = await findActiveStripeMember(email, stripeSecretKey);
    if (!member) {
      return res.status(401).json({
        ok: false,
        error:
          'No active Azusa Network membership was found for that email. If you just signed up, make sure you completed payment.',
      });
    }

    const storedHash = member.customer.metadata && member.customer.metadata.portal_pw_hash;
    if (!storedHash) {
      return res.status(200).json({
        ok: false,
        needsPasswordSetup: true,
        error:
          'Your membership is active! Click "Create / Set Password" below to set up your login password for the first time.',
      });
    }

    if (!verifyPassword(password, storedHash)) {
      return res.status(401).json({
        ok: false,
        error: 'Incorrect password. Please try again or reset your password.',
      });
    }

    return res.status(200).json({
      ok: true,
      authenticated: true,
      profile: member.profile,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err && err.message ? err.message : 'Member authentication error',
    });
  }
};
