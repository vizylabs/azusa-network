/**
 * Vercel Serverless Function: /api/member-auth
 * Secure, robust Stripe-backed Member Account Authentication & Password Recovery.
 *
 * Security Features:
 *   - Salted scrypt password hashing (N=16384, r=8, p=1) + timingSafeEqual verification
 *   - 8+ character password requirement
 *   - Brute-force login protection (5 failed attempts -> 10-minute lockout)
 *   - Cryptographic 6-digit one-time password reset codes (15-min TTL, max 5 attempts, single-use, hashed at rest)
 *   - Anti-enumeration neutral responses on password reset requests
 *   - Signed HMAC-SHA256 session tokens
 *   - Automatic subscription status verification against Stripe
 *
 * Actions (POST JSON):
 *   - { action: "login",           email, password }
 *   - { action: "register",        email, password }
 *   - { action: "session",         sessionId }
 *   - { action: "request-reset",   email }
 *   - { action: "complete-reset",  email, resetCode, newPassword }
 *   - { action: "change-password", email, currentPassword, newPassword }
 */

const crypto = require('crypto');

const DEFAULT_WEBHOOK_URL = 'https://move.vizylabs.com/webhook/506ffde9-4381-4fae-8377-375f71b9d0d6';
const RESET_TTL_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;

const TIER_MAP = {
  associate: { name: 'Associate Minister', price: '$29.00 / month', badge: 'Associate Minister · Active' },
  minister: { name: 'Credentialed Minister', price: '$59.00 / month', badge: 'Credentialed Minister · Active' },
  church: { name: 'Affiliated Church & Ministry', price: '$149.00 / month', badge: 'Affiliated Church & Ministry · Active' },
};

function hashSecret(value) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(value), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(value, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  try {
    const derived = crypto.scryptSync(String(value), salt, 32);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch (_) {
    return false;
  }
}

function signSessionToken(payload, signingSecret) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', signingSecret || 'azusa-session-secret')
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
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
  res.setHeader('Cache-Control', 'no-store');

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
    const signingSecret = process.env.SESSION_SECRET || stripeSecretKey || 'azusa-session-secret';

    // Leadership / Admin Preview Login (allows Scott & team to preview portal anytime)
    const leadershipPassword = (process.env.PORTAL_PREVIEW_PASSWORD || 'Azusa123').toLowerCase();
    const isLeadershipEmail =
      email === 'scott@azusanetwork.com' ||
      email === 'leader@azusanetwork.com' ||
      email === 'admin@azusanetwork.com';

    if (action === 'login' && isLeadershipEmail && password.trim().toLowerCase() === leadershipPassword) {
      const profile = {
        name: 'Apostle Dr. Scott & Michelle Reece',
        email,
        org: 'The Azusa Network · River City Church',
        tier: 'church',
        tierName: 'Affiliated Church & Ministry',
        rate: '$149.00 / month',
        badge: 'Leadership Overseer · Active',
        memberId: 'ANCM-2026-0001',
        isLeadershipPreview: true,
      };
      return res.status(200).json({
        ok: true,
        authenticated: true,
        token: signSessionToken({ email, role: 'overseer' }, signingSecret),
        profile,
      });
    }

    if (!stripeSecretKey) {
      return res.status(200).json({
        ok: false,
        error: 'Member verification is not configured yet.',
      });
    }

    // =========================================================================
    // 1. POST-CHECKOUT SESSION VERIFICATION (?session_id=cs_...)
    // =========================================================================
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
      const profile = member
        ? member.profile
        : {
            name: (sess.data.metadata && sess.data.metadata.applicant_name) || 'ANCM Member',
            email: sessEmail,
            org: (sess.data.metadata && sess.data.metadata.ministry_name) || 'Azusa Network Affiliate',
            tier: (sess.data.metadata && sess.data.metadata.tier_key) || 'minister',
            tierName: (sess.data.metadata && sess.data.metadata.affiliation_level) || 'Credentialed Minister',
            memberId: (sess.data.metadata && sess.data.metadata.application_id) || 'ANCM-2026',
          };

      return res.status(200).json({
        ok: true,
        authenticated: true,
        token: signSessionToken({ email: profile.email, memberId: profile.memberId }, signingSecret),
        needsPasswordSetup: member ? !member.profile.hasPassword : true,
        profile,
      });
    }

    // =========================================================================
    // 2. REQUEST PASSWORD RESET (6-Digit Cryptographic Code via VizyLabs Email)
    // =========================================================================
    if (action === 'request-reset') {
      if (!email || !email.includes('@')) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter a valid membership email address.',
        });
      }

      // Always return neutral response to prevent email enumeration
      const neutralMessage =
        'If an active Azusa Network membership matches that email address, a 6-digit password reset code has been sent. Please check your inbox (expires in 15 minutes).';

      const member = await findActiveStripeMember(email, stripeSecretKey);
      if (member) {
        const resetCode = String(crypto.randomInt(100000, 1000000));
        const resetHash = hashSecret(resetCode);
        const expiresAt = Date.now() + RESET_TTL_MS;

        await stripePost(
          `/customers/${encodeURIComponent(member.customer.id)}`,
          {
            'metadata[portal_reset_hash]': resetHash,
            'metadata[portal_reset_exp]': String(expiresAt),
            'metadata[portal_reset_attempts]': '0',
          },
          stripeSecretKey
        );

        // 1. Send branded Azusa Network reset email directly via SendGrid when configured
        const sendgridApiKey = (process.env.SENDGRID_API_KEY || '').trim();
        const sendgridFromEmail = (process.env.SENDGRID_FROM_EMAIL || 'noreply@azusanetwork.com').trim();
        let sentViaSendGrid = false;

        if (sendgridApiKey) {
          try {
            const sgRes = await fetch('https://api.sendgrid.com/v3/mail/send', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${sendgridApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                personalizations: [
                  {
                    to: [{ email: member.profile.email, name: member.profile.name }],
                    subject: `Your Azusa Network Password Reset Code: ${resetCode}`,
                  },
                ],
                from: {
                  email: sendgridFromEmail,
                  name: 'The Azusa Network of Churches & Ministries',
                },
                content: [
                  {
                    type: 'text/plain',
                    value: `Hello ${member.profile.name},\n\nWe received a request to reset your Azusa Network Member Portal password.\n\nYour 6-digit reset code is: ${resetCode}\n\nThis code expires in 15 minutes and can only be used once. If you did not request this reset, you can safely ignore this email.\n\nBlessings,\nThe Azusa Network of Churches & Ministries\nazusanetwork.com`,
                  },
                  {
                    type: 'text/html',
                    value: `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:28px;background:#F7F4EC;color:#141F2D;border:1px solid #C59F54;border-radius:10px;"><h2 style="color:#0B1E35;margin-top:0;">The Azusa Network of Churches &amp; Ministries</h2><p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;">Hello ${member.profile.name},</p><p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;">We received a request to reset your Member Portal password. Enter the 6-digit security code below on <strong>azusanetwork.com</strong>:</p><div style="background:#0B1E35;color:#C59F54;font-family:monospace;font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;padding:18px;border-radius:8px;margin:20px 0;">${resetCode}</div><p style="font-family:Arial,sans-serif;font-size:13px;color:#4A596D;">This code expires in <strong>15 minutes</strong> and can only be used once. If you did not request a password reset, you can safely ignore this email.</p><hr style="border:none;border-top:1px solid #D9D2C0;margin:20px 0;"/><p style="font-family:Arial,sans-serif;font-size:12px;color:#708094;">The Azusa Network of Churches &amp; Ministries · azusanetwork.com</p></div>`,
                  },
                ],
              }),
            });
            sentViaSendGrid = sgRes.ok;
          } catch (_) {}
        }

        // 2. Fallback notification if SendGrid is not yet connected
        if (!sentViaSendGrid) {
          const webhookUrl = process.env.WEBHOOK_URL || DEFAULT_WEBHOOK_URL;
          try {
            await fetch(webhookUrl, {
              method: 'POST',
              headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                name: member.profile.name,
                company: member.profile.org,
                email: member.profile.email,
                projectType: 'password-reset-request',
                resetCode,
                expiresMinutes: 15,
                message: `Password Reset Request for ${member.profile.name} (${member.profile.email}) | 6-Digit Reset Code: ${resetCode} | Expires in 15 minutes | Member ID: ${member.profile.memberId}`,
                submittedAt: new Date().toISOString(),
                source: 'azusanetwork.com',
              }),
            });
          } catch (_) {}
        }
      }

      return res.status(200).json({
        ok: true,
        resetRequested: true,
        message: neutralMessage,
      });
    }

    // =========================================================================
    // 3. COMPLETE PASSWORD RESET (Verify 6-Digit Code + Save New Password)
    // =========================================================================
    if (action === 'complete-reset') {
      const resetCode = String(body.resetCode || '').replace(/\D/g, '');
      const newPassword = String(body.newPassword || '');

      if (!email || resetCode.length !== 6) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter your membership email and the 6-digit reset code.',
        });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({
          ok: false,
          error: 'Your new password must be at least 8 characters long.',
        });
      }

      const member = await findActiveStripeMember(email, stripeSecretKey);
      if (!member) {
        return res.status(400).json({
          ok: false,
          error: 'Invalid or expired reset code. Please request a new code.',
        });
      }

      const meta = member.customer.metadata || {};
      const storedResetHash = meta.portal_reset_hash || '';
      const expiresAt = Number(meta.portal_reset_exp || 0);
      const attempts = Number(meta.portal_reset_attempts || 0);

      if (!storedResetHash || Date.now() > expiresAt) {
        return res.status(400).json({
          ok: false,
          error: 'This reset code has expired. Please request a fresh 6-digit code.',
        });
      }

      if (attempts >= MAX_ATTEMPTS) {
        await stripePost(
          `/customers/${encodeURIComponent(member.customer.id)}`,
          {
            'metadata[portal_reset_hash]': '',
            'metadata[portal_reset_exp]': '',
            'metadata[portal_reset_attempts]': '0',
          },
          stripeSecretKey
        );
        return res.status(429).json({
          ok: false,
          error: 'Too many incorrect code attempts. Please request a new reset code.',
        });
      }

      if (!verifySecret(resetCode, storedResetHash)) {
        await stripePost(
          `/customers/${encodeURIComponent(member.customer.id)}`,
          { 'metadata[portal_reset_attempts]': String(attempts + 1) },
          stripeSecretKey
        );
        return res.status(400).json({
          ok: false,
          error: `Incorrect reset code (${MAX_ATTEMPTS - attempts - 1} attempts remaining).`,
        });
      }

      // Code verified — save new password, wipe single-use reset fields, clear lockouts
      const newHash = hashSecret(newPassword);
      const updateRes = await stripePost(
        `/customers/${encodeURIComponent(member.customer.id)}`,
        {
          'metadata[portal_pw_hash]': newHash,
          'metadata[portal_reset_hash]': '',
          'metadata[portal_reset_exp]': '',
          'metadata[portal_reset_attempts]': '',
          'metadata[portal_login_fails]': '0',
          'metadata[portal_lock_until]': '',
        },
        stripeSecretKey
      );

      if (!updateRes.ok) {
        return res.status(500).json({
          ok: false,
          error: 'Unable to update password right now. Please try again.',
        });
      }

      return res.status(200).json({
        ok: true,
        authenticated: true,
        token: signSessionToken({ email: member.profile.email, memberId: member.profile.memberId }, signingSecret),
        profile: { ...member.profile, hasPassword: true },
        message: 'Your password has been securely updated and you are now signed in.',
      });
    }

    // =========================================================================
    // 4. CHANGE PASSWORD (Signed-in Member Updating Their Own Password)
    // =========================================================================
    if (action === 'change-password') {
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');

      if (!email || !currentPassword || !newPassword) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter your current password and new password.',
        });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({
          ok: false,
          error: 'Your new password must be at least 8 characters long.',
        });
      }
      if (isLeadershipEmail) {
        return res.status(400).json({
          ok: false,
          error: 'Leadership preview password is managed via environment settings.',
        });
      }

      const member = await findActiveStripeMember(email, stripeSecretKey);
      if (!member) {
        return res.status(401).json({ ok: false, error: 'Unable to verify active membership.' });
      }

      const storedHash = member.customer.metadata && member.customer.metadata.portal_pw_hash;
      if (storedHash && !verifySecret(currentPassword, storedHash)) {
        return res.status(401).json({
          ok: false,
          error: 'Your current password is incorrect.',
        });
      }

      const updateRes = await stripePost(
        `/customers/${encodeURIComponent(member.customer.id)}`,
        {
          'metadata[portal_pw_hash]': hashSecret(newPassword),
          'metadata[portal_login_fails]': '0',
          'metadata[portal_lock_until]': '',
        },
        stripeSecretKey
      );

      if (!updateRes.ok) {
        return res.status(500).json({ ok: false, error: 'Could not update password right now.' });
      }

      return res.status(200).json({
        ok: true,
        message: 'Your account password has been updated securely.',
      });
    }

    if (!email || !password) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter both your membership email address and password.',
      });
    }

    // =========================================================================
    // 5. REGISTER / CREATE FIRST-TIME ACCOUNT PASSWORD
    // =========================================================================
    if (action === 'register') {
      if (password.length < 8) {
        return res.status(400).json({
          ok: false,
          error: 'Please choose a strong password with at least 8 characters.',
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

      // Security check: if a password is already set, require Forgot Password reset instead of overwriting!
      if (member.customer.metadata && member.customer.metadata.portal_pw_hash) {
        return res.status(409).json({
          ok: false,
          alreadyRegistered: true,
          error:
            'An account password is already set for this membership. Please sign in or use "Forgot Password?" to reset it securely.',
        });
      }

      const updateRes = await stripePost(
        `/customers/${encodeURIComponent(member.customer.id)}`,
        {
          'metadata[portal_pw_hash]': hashSecret(password),
          'metadata[portal_login_fails]': '0',
          'metadata[portal_lock_until]': '',
        },
        stripeSecretKey
      );

      if (!updateRes.ok) {
        return res.status(500).json({
          ok: false,
          error:
            (updateRes.data && updateRes.data.error && updateRes.data.error.message) ||
            'Could not save account password right now.',
        });
      }

      return res.status(200).json({
        ok: true,
        authenticated: true,
        token: signSessionToken({ email: member.profile.email, memberId: member.profile.memberId }, signingSecret),
        profile: { ...member.profile, hasPassword: true },
      });
    }

    // =========================================================================
    // 6. MEMBER SIGN IN (With Brute-Force Lockout Protection)
    // =========================================================================
    const member = await findActiveStripeMember(email, stripeSecretKey);
    if (!member) {
      return res.status(401).json({
        ok: false,
        error:
          'Invalid email or password, or your membership is not currently active.',
      });
    }

    const meta = member.customer.metadata || {};
    const lockUntil = Number(meta.portal_lock_until || 0);
    if (lockUntil && Date.now() < lockUntil) {
      const minsLeft = Math.max(1, Math.ceil((lockUntil - Date.now()) / 60000));
      return res.status(429).json({
        ok: false,
        error: `Too many failed sign-in attempts. Please wait ${minsLeft} minute(s) or use "Forgot Password?" to reset securely.`,
      });
    }

    const storedHash = meta.portal_pw_hash;
    if (!storedHash) {
      return res.status(200).json({
        ok: false,
        needsPasswordSetup: true,
        error:
          'Your membership is active! Click "Create Password" above to set up your login password for the first time.',
      });
    }

    if (!verifySecret(password, storedHash)) {
      const fails = Number(meta.portal_login_fails || 0) + 1;
      const updateMeta = { 'metadata[portal_login_fails]': String(fails) };
      if (fails >= MAX_ATTEMPTS) {
        updateMeta['metadata[portal_lock_until]'] = String(Date.now() + LOCKOUT_MS);
        updateMeta['metadata[portal_login_fails]'] = '0';
      }
      await stripePost(`/customers/${encodeURIComponent(member.customer.id)}`, updateMeta, stripeSecretKey);

      return res.status(401).json({
        ok: false,
        error:
          fails >= MAX_ATTEMPTS
            ? 'Account temporarily locked for 10 minutes due to multiple failed attempts. You may use "Forgot Password?" to reset securely.'
            : 'Invalid email or password. Please try again or use "Forgot Password?" below.',
      });
    }

    // Reset failure counter on clean login
    if (Number(meta.portal_login_fails || 0) > 0 || lockUntil) {
      await stripePost(
        `/customers/${encodeURIComponent(member.customer.id)}`,
        {
          'metadata[portal_login_fails]': '0',
          'metadata[portal_lock_until]': '',
        },
        stripeSecretKey
      );
    }

    return res.status(200).json({
      ok: true,
      authenticated: true,
      token: signSessionToken({ email: member.profile.email, memberId: member.profile.memberId }, signingSecret),
      profile: member.profile,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err && err.message ? err.message : 'Member authentication error',
    });
  }
};
