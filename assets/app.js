/**
 * The Azusa Network — Coming Soon Password Gate, Webhook Integration, Subscriptions & Member Portal Logic
 */

(function () {
  'use strict';

  const PREVIEW_PASSWORD_LOWER = 'azusa123';
  const STORAGE_UNLOCK_KEY = 'azusa_preview_unlocked';
  const STORAGE_WEBHOOK_KEY = 'azusa_webhook_url';

  const TIER_CATALOG = {
    associate: {
      name: 'Associate Minister',
      shortBadge: 'Associate Minister · Active',
      monthly: 29,
      annualPerMonth: 29,
      annualTotal: 348,
    },
    minister: {
      name: 'Credentialed Minister',
      shortBadge: 'Credentialed Minister · Active',
      monthly: 59,
      annualPerMonth: 59,
      annualTotal: 708,
    },
    church: {
      name: 'Affiliated Church & Ministry',
      shortBadge: 'Affiliated Church & Ministry · Active',
      monthly: 149,
      annualPerMonth: 149,
      annualTotal: 1788,
    },
  };

  let state = {
    billingCadence: 'monthly', // 'monthly' | 'annual'
    activeView: 'public', // 'public' | 'portal'
    selectedTier: 'minister',
    customAmount: null,
    subscriber: {
      name: 'Pastor / Ministry Partner',
      email: 'leader@azusanetwork.com',
      org: 'River City Fellowship',
      tier: 'minister',
      memberId: 'AZN-2026-8419',
    },
  };

  // =========================================================================
  // WEBHOOK DISPATCHER (Direct Webhook + /api/webhook Serverless Route)
  // =========================================================================
  // Default webhook URL (can also be overridden via Vercel env var WEBHOOK_URL or in Member Portal)
  const DEFAULT_WEBHOOK_URL = 'https://move.vizylabs.com/webhook/506ffde9-4381-4fae-8377-375f71b9d0d6';
  const DEFAULT_WEBHOOK_SOURCE = 'azusanetwork.com';

  async function sendToWebhook(raw) {
    let savedWebhookUrl = DEFAULT_WEBHOOK_URL;
    try {
      savedWebhookUrl = localStorage.getItem(STORAGE_WEBHOOK_KEY) || DEFAULT_WEBHOOK_URL;
    } catch (_) {}

    const targetWebhook = raw.webhookUrl || savedWebhookUrl || DEFAULT_WEBHOOK_URL;

    // Exact n8n webhook body structure expected by move.vizylabs.com
    const fullPayload = {
      name: raw.name || 'Launch Notification Subscriber',
      company: raw.company || raw.ministry || 'Azusa Network',
      email: raw.email || '',
      projectType: raw.projectType || raw.topic || raw.event || 'website-inquiry',
      message:
        raw.message ||
        (raw.event === 'launch_notify'
          ? 'Requested launch notification on azusanetwork.com Coming Soon page.'
          : 'Submitted via azusanetwork.com'),
      submittedAt: new Date().toISOString(),
      source: DEFAULT_WEBHOOK_SOURCE,
    };

    // 1. Call /api/webhook serverless route on Vercel (sends via Node fetch with "user-agent": "node")
    try {
      const apiRes = await fetch('/api/webhook', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          raw.webhookUrl ? { ...fullPayload, webhookUrl: targetWebhook } : fullPayload
        ),
      });
      if (apiRes.ok) {
        return await apiRes.json();
      }
    } catch (_) {}

    // 2. Direct client-side fallback (for static previews without /api/webhook)
    if (targetWebhook && /^https?:\/\//i.test(targetWebhook)) {
      try {
        const directRes = await fetch(targetWebhook, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(fullPayload),
        });
        return {
          ok: true,
          forwarded: directRes.ok,
          webhookStatus: directRes.status,
        };
      } catch (err2) {
        return { ok: false, error: err2 && err2.message ? err2.message : 'Webhook error' };
      }
    }

    return { ok: true, forwarded: false, webhookConfigured: false };
  }

  // =========================================================================
  // COMING SOON LANDING GATE & LOGO PASSWORD MODAL
  // =========================================================================
  const comingSoonLogoTop = document.getElementById('comingSoonLogoTop');
  const comingSoonLogoCenter = document.getElementById('comingSoonLogoCenter');
  const passwordModal = document.getElementById('passwordModal');
  const closePwModalBtn = document.getElementById('closePwModalBtn');
  const passwordUnlockForm = document.getElementById('passwordUnlockForm');
  const previewPasswordInput = document.getElementById('previewPasswordInput');
  const pwErrorMsg = document.getElementById('pwErrorMsg');
  const lockSiteBtns = document.querySelectorAll('[data-lock-site]');
  const comingSoonNotifyForm = document.getElementById('comingSoonNotifyForm');
  const notifyFeedback = document.getElementById('notifyFeedback');
  const notifySubmitBtn = document.getElementById('notifySubmitBtn');

  function unlockSite() {
    document.body.classList.remove('locked-mode');
    try {
      sessionStorage.setItem(STORAGE_UNLOCK_KEY, 'true');
    } catch (_) {}
    closePasswordModal();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function lockSite() {
    document.body.classList.add('locked-mode');
    try {
      sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
    } catch (_) {}
    if (primaryNav) primaryNav.classList.remove('mobile-open');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Restore session unlock state if previously unlocked in this tab
  try {
    if (sessionStorage.getItem(STORAGE_UNLOCK_KEY) === 'true') {
      document.body.classList.remove('locked-mode');
    }
  } catch (_) {}

  function openPasswordModal() {
    if (!passwordModal) return;
    if (pwErrorMsg) pwErrorMsg.textContent = '';
    if (previewPasswordInput) previewPasswordInput.value = '';
    passwordModal.classList.add('open');
    passwordModal.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      if (previewPasswordInput) previewPasswordInput.focus();
    }, 60);
  }

  function closePasswordModal() {
    if (!passwordModal) return;
    passwordModal.classList.remove('open');
    passwordModal.setAttribute('aria-hidden', 'true');
  }

  if (comingSoonLogoTop) {
    comingSoonLogoTop.addEventListener('click', openPasswordModal);
  }
  if (comingSoonLogoCenter) {
    comingSoonLogoCenter.addEventListener('click', openPasswordModal);
  }
  if (closePwModalBtn) {
    closePwModalBtn.addEventListener('click', closePasswordModal);
  }
  if (passwordModal) {
    passwordModal.addEventListener('click', (e) => {
      if (e.target === passwordModal) closePasswordModal();
    });
  }

  if (passwordUnlockForm) {
    passwordUnlockForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const entered = (previewPasswordInput ? previewPasswordInput.value : '').trim();
      if (entered.toLowerCase() === PREVIEW_PASSWORD_LOWER) {
        unlockSite();
        showToast('Preview unlocked. Welcome to The Azusa Network!');
      } else {
        if (pwErrorMsg) {
          pwErrorMsg.textContent = 'Incorrect password. Please enter Azusa123 to unlock.';
        }
      }
    });
  }

  lockSiteBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      lockSite();
      showToast('Returned to Coming Soon landing page. Click the logo to unlock again.');
    });
  });

  // Notify Me at Launch -> Sends to /api/webhook
  if (comingSoonNotifyForm) {
    comingSoonNotifyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('notifyEmail');
      const emailVal = emailInput ? emailInput.value.trim() : '';
      if (!emailVal) {
        if (notifyFeedback) notifyFeedback.textContent = 'Please enter your email address.';
        return;
      }

      if (notifySubmitBtn) {
        notifySubmitBtn.disabled = true;
        notifySubmitBtn.textContent = 'Sending...';
      }

      await sendToWebhook({
        name: 'Launch Notification Subscriber',
        company: 'Azusa Network Launch List',
        email: emailVal,
        projectType: 'launch-notify',
        message: 'Requested launch notification on azusanetwork.com Coming Soon page.',
      });

      if (notifySubmitBtn) {
        notifySubmitBtn.disabled = false;
        notifySubmitBtn.textContent = 'Notify Me at Launch';
      }

      if (notifyFeedback) {
        notifyFeedback.textContent = `Thank you! ${emailVal} has been registered for launch updates.`;
      }
      comingSoonNotifyForm.reset();
    });
  }

  // =========================================================================
  // MAIN WEBSITE & MEMBER PORTAL LOGIC
  // =========================================================================
  const publicView = document.getElementById('publicView');
  const portalView = document.getElementById('portalView');
  const openPortalBtn = document.getElementById('openPortalBtn');
  const mobilePortalBtn = document.getElementById('mobilePortalBtn');
  const portalSwitchLabel = document.getElementById('portalSwitchLabel');
  const heroPreviewPortalBtn = document.getElementById('heroPreviewPortalBtn');
  const switchPublicBtns = document.querySelectorAll('[data-switch-public]');
  const publicNavLinks = document.querySelectorAll('[data-nav-public]');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const primaryNav = document.getElementById('primaryNav');

  // Segmented Billing Toggle
  const billingSegmentBtns = document.querySelectorAll('[data-billing-mode]');
  const priceAmounts = document.querySelectorAll('.plan-price .amount');
  const priceCaptions = document.querySelectorAll('.plan-billing-caption');

  // Custom Stewardship Slider
  const churchBudgetRange = document.getElementById('churchBudgetRange');
  const budgetOutput = document.getElementById('budgetOutput');
  const suggestedSeedOutput = document.getElementById('suggestedSeedOutput');
  const applyCustomSeedBtn = document.getElementById('applyCustomSeedBtn');

  // Multi-Step Inline Application Wizard & Payment References
  const applicationFlowSection = document.getElementById('applicationFlowSection');
  const subscriptionCheckoutForm = document.getElementById('subscriptionCheckoutForm');
  const modalTierInputs = document.querySelectorAll('input[name="selectedTier"]');
  const modalTotalAmount = document.getElementById('modalTotalAmount');
  const wizardHeaderPlanBadge = document.getElementById('wizardHeaderPlanBadge');
  const wizardStepTabs = document.querySelectorAll('[data-wizard-step]');
  const wizardPanes = document.querySelectorAll('[data-step-pane]');
  const wizardProgressFill = document.getElementById('wizardProgressFill');
  const wizardMobileStepText = document.getElementById('wizardMobileStepText');
  const wizardPrevBtn = document.getElementById('wizardPrevBtn');
  const wizardNextBtn = document.getElementById('wizardNextBtn');
  const appSubmitBtn = document.getElementById('appSubmitBtn');
  const payTabs = document.querySelectorAll('[data-pay-method]');
  const cardPaymentFields = document.getElementById('cardPaymentFields');
  const achPaymentFields = document.getElementById('achPaymentFields');

  // Toast
  const toastEl = document.getElementById('toastNotification');
  let toastTimer = null;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('visible');
    }, 4200);
  }

  // View Switching (Public Site <-> Member Portal)
  function setView(targetView) {
    state.activeView = targetView;
    if (targetView === 'portal') {
      publicView.classList.remove('active');
      portalView.classList.add('active');
      if (portalSwitchLabel) portalSwitchLabel.textContent = 'Back to Website';
      if (openPortalBtn) openPortalBtn.classList.add('active-portal');
      if (mobilePortalBtn) mobilePortalBtn.textContent = 'Back to Public Website';
    } else {
      portalView.classList.remove('active');
      publicView.classList.add('active');
      if (portalSwitchLabel) portalSwitchLabel.textContent = 'Member Portal';
      if (openPortalBtn) openPortalBtn.classList.remove('active-portal');
      if (mobilePortalBtn) mobilePortalBtn.textContent = 'Member Portal';
    }
    if (primaryNav) primaryNav.classList.remove('mobile-open');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (openPortalBtn) {
    openPortalBtn.addEventListener('click', () => {
      setView(state.activeView === 'portal' ? 'public' : 'portal');
    });
  }

  if (mobilePortalBtn) {
    mobilePortalBtn.addEventListener('click', () => {
      setView(state.activeView === 'portal' ? 'public' : 'portal');
    });
  }

  if (heroPreviewPortalBtn) {
    heroPreviewPortalBtn.addEventListener('click', () => {
      setView('portal');
    });
  }

  switchPublicBtns.forEach((btn) => {
    btn.addEventListener('click', () => setView('public'));
  });

  publicNavLinks.forEach((link) => {
    link.addEventListener('click', () => {
      if (state.activeView !== 'public') {
        setView('public');
      }
      if (primaryNav) primaryNav.classList.remove('mobile-open');
    });
  });

  if (mobileMenuBtn && primaryNav) {
    mobileMenuBtn.addEventListener('click', () => {
      const isOpen = primaryNav.classList.toggle('mobile-open');
      mobileMenuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
  }

  // Billing Cadence Toggle (Monthly <-> Annual)
  function updateBillingPrices() {
    const isAnnual = state.billingCadence === 'annual';

    billingSegmentBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-billing-mode') === state.billingCadence);
    });

    priceAmounts.forEach((el) => {
      el.textContent = isAnnual ? el.getAttribute('data-annual') : el.getAttribute('data-monthly');
    });

    priceCaptions.forEach((el) => {
      el.textContent = isAnnual
        ? el.getAttribute('data-annual-note')
        : el.getAttribute('data-monthly-note');
    });

    Object.keys(TIER_CATALOG).forEach((key) => {
      const tier = TIER_CATALOG[key];
      const priceSpan = document.querySelector(`[data-modal-price="${key}"]`);
      if (priceSpan) {
        priceSpan.textContent = isAnnual ? `$${tier.annualTotal}/yr` : `$${tier.monthly}/mo`;
      }
    });

    updateModalTotalDisplay();
  }

  billingSegmentBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.billingCadence = btn.getAttribute('data-billing-mode');
      state.customAmount = null;
      updateBillingPrices();
    });
  });

  // Custom Church Stewardship Slider
  if (churchBudgetRange && budgetOutput && suggestedSeedOutput) {
    churchBudgetRange.addEventListener('input', () => {
      const budget = Number(churchBudgetRange.value);
      const suggested = Math.round(budget * 0.02);
      budgetOutput.textContent = `$${budget.toLocaleString()} / mo`;
      suggestedSeedOutput.textContent = `$${suggested.toLocaleString()} / month`;
    });
  }

  if (applyCustomSeedBtn && churchBudgetRange) {
    applyCustomSeedBtn.addEventListener('click', () => {
      const budget = Number(churchBudgetRange.value);
      const suggested = Math.round(budget * 0.02);
      state.customAmount = suggested;
      openSubscriptionModal('church', true);
    });
  }

  // Multi-Step Inline Application Wizard Logic
  const sigSelectedLevelInput = document.getElementById('sigSelectedLevel');
  const sigDateInput = document.getElementById('sigDate');
  const sectionChurchMinistry = document.getElementById('sectionChurchMinistry');
  const sectionMinisterialCredentials = document.getElementById('sectionMinisterialCredentials');
  const sec8SelectedPlanName = document.getElementById('sec8SelectedPlanName');
  const sec8SelectedPlanPrice = document.getElementById('sec8SelectedPlanPrice');
  const ccNumberInput = document.getElementById('ccNumber');
  const ccExpiryInput = document.getElementById('ccExpiry');
  const ccBrandBadge = document.getElementById('ccBrandBadge');

  const STEP_NAMES = {
    1: 'Select Affiliation Level',
    2: 'Applicant Profile',
    3: 'Ministry & Calling',
    4: 'Doctrine & Covenant',
    5: 'Payment & Submit',
  };

  let currentWizardStep = 1;
  let activePayMethod = 'card';

  if (sigDateInput && !sigDateInput.value) {
    sigDateInput.value = new Date().toISOString().split('T')[0];
  }

  function updateModalTotalDisplay() {
    const tierObj = TIER_CATALOG[state.selectedTier] || TIER_CATALOG.minister;
    const feeText = `$${tierObj.monthly}.00 / month`;
    if (modalTotalAmount) {
      modalTotalAmount.textContent = feeText;
    }
    if (wizardHeaderPlanBadge) {
      wizardHeaderPlanBadge.textContent = `${tierObj.name} · $${tierObj.monthly}.00/mo`;
    }
    if (sigSelectedLevelInput) {
      sigSelectedLevelInput.value = `${tierObj.name} — $${tierObj.monthly}.00/mo`;
    }
    if (sec8SelectedPlanName) {
      sec8SelectedPlanName.textContent = `${tierObj.name} Affiliation`;
    }
    if (sec8SelectedPlanPrice) {
      sec8SelectedPlanPrice.textContent = `$${tierObj.monthly}.00`;
    }
    if (sectionChurchMinistry) {
      sectionChurchMinistry.classList.toggle('section-highlighted', state.selectedTier === 'church');
    }
    if (sectionMinisterialCredentials) {
      sectionMinisterialCredentials.classList.toggle('section-highlighted', state.selectedTier === 'minister');
    }
  }

  function validateWizardStep(stepNum) {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? el.value.trim() : '';
    };
    const checked = (id) => {
      const el = document.getElementById(id);
      return el ? Boolean(el.checked) : false;
    };

    if (stepNum === 2) {
      if (!val('subFullName') || !val('subEmail') || !val('subPhone')) {
        showToast('Please enter your Full Legal Name, Email Address, and Telephone Number to continue.');
        const firstEmpty = ['subFullName', 'subEmail', 'subPhone']
          .map((id) => document.getElementById(id))
          .find((el) => el && !el.value.trim());
        if (firstEmpty) firstEmpty.focus();
        return false;
      }
      // Auto-populate signature & cardholder fields if blank
      const fullName = val('subFullName');
      const position = val('subPosition');
      const sigRepEl = document.getElementById('sigRepName');
      const sigTitleEl = document.getElementById('sigTitle');
      const ccNameEl = document.getElementById('ccName');
      const ccZipEl = document.getElementById('ccZip');
      if (sigRepEl && !sigRepEl.value.trim()) sigRepEl.value = fullName;
      if (sigTitleEl && !sigTitleEl.value.trim() && position) sigTitleEl.value = position;
      if (ccNameEl && !ccNameEl.value.trim()) ccNameEl.value = fullName;
      if (ccZipEl && !ccZipEl.value.trim() && val('subZip')) ccZipEl.value = val('subZip');
    }

    if (stepNum === 3) {
      if (!val('bgRelationshipChrist') || !val('bgWhyAncm')) {
        showToast('Please share your brief testimony and what led you to seek affiliation with ANCM.');
        const firstEmpty = ['bgRelationshipChrist', 'bgWhyAncm']
          .map((id) => document.getElementById(id))
          .find((el) => el && !el.value.trim());
        if (firstEmpty) firstEmpty.focus();
        return false;
      }
    }

    if (stepNum === 4) {
      const allDoctrinesAffirmed =
        checked('docAffirm1') &&
        checked('docAffirm2') &&
        checked('docAffirm3') &&
        checked('docAffirm4') &&
        checked('docAffirm5');
      if (!allDoctrinesAffirmed) {
        showToast('Please affirm all 5 foundational doctrinal statements in Step 4 to continue.');
        return false;
      }
    }

    return true;
  }

  function setWizardStep(targetStep, shouldScroll = true) {
    const step = Math.max(1, Math.min(5, Number(targetStep) || 1));

    // Validate intermediate steps when advancing forward
    if (step > currentWizardStep) {
      for (let s = currentWizardStep; s < step; s++) {
        if (!validateWizardStep(s)) return;
      }
    }

    currentWizardStep = step;

    wizardPanes.forEach((pane) => {
      const paneStep = Number(pane.getAttribute('data-step-pane'));
      pane.classList.toggle('active', paneStep === currentWizardStep);
    });

    wizardStepTabs.forEach((tab) => {
      const tabStep = Number(tab.getAttribute('data-wizard-step'));
      tab.classList.toggle('active', tabStep === currentWizardStep);
      tab.classList.toggle('completed', tabStep < currentWizardStep);
      tab.setAttribute('aria-selected', tabStep === currentWizardStep ? 'true' : 'false');
    });

    if (wizardProgressFill) {
      wizardProgressFill.style.width = `${currentWizardStep * 20}%`;
    }

    if (wizardMobileStepText) {
      wizardMobileStepText.textContent = `Step ${currentWizardStep} of 5 — ${STEP_NAMES[currentWizardStep]}`;
    }

    if (wizardPrevBtn) {
      wizardPrevBtn.style.display = currentWizardStep > 1 ? 'inline-flex' : 'none';
    }

    if (wizardNextBtn) {
      if (currentWizardStep < 5) {
        wizardNextBtn.style.display = 'inline-flex';
        wizardNextBtn.innerHTML = `Continue to Step ${currentWizardStep + 1}: ${STEP_NAMES[currentWizardStep + 1]} &rarr;`;
      } else {
        wizardNextBtn.style.display = 'none';
      }
    }

    if (appSubmitBtn) {
      appSubmitBtn.style.display = currentWizardStep === 5 ? 'inline-flex' : 'none';
    }

    if (shouldScroll && applicationFlowSection) {
      const rect = applicationFlowSection.getBoundingClientRect();
      const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
      const offsetTop = rect.top + scrollTop - 92;
      window.scrollTo({ top: Math.max(0, offsetTop), behavior: 'smooth' });
    }
  }

  function openSubscriptionModal(tierKey, keepCustom = false, jumpToStep = 2) {
    if (!keepCustom) state.customAmount = null;
    state.selectedTier = tierKey || 'minister';

    // If not currently on the dedicated application page, navigate to /apply.html
    if (!subscriptionCheckoutForm) {
      window.location.href = `./apply.html?tier=${encodeURIComponent(state.selectedTier)}`;
      return;
    }

    modalTierInputs.forEach((input) => {
      input.checked = input.value === state.selectedTier;
    });

    updateModalTotalDisplay();
    setWizardStep(jumpToStep, true);
  }

  function closeSubscriptionModal() {
    setWizardStep(1, false);
  }

  // Auto-Save & Restore Draft Progress on Dedicated /apply.html Page
  const DRAFT_STORAGE_KEY = 'azusa_application_draft_v1';
  const draftSavedIndicator = document.getElementById('draftSavedIndicator');
  const DRAFT_FIELD_IDS = [
    'subFullName',
    'subPreferredName',
    'subEmail',
    'subPhone',
    'subAddress',
    'subCity',
    'subState',
    'subZip',
    'subOrg',
    'subPosition',
    'subWebsite',
    'orgLegalName',
    'orgPublicName',
    'orgYearEst',
    'orgPrimaryLeader',
    'orgAddress',
    'orgWebsite',
    'orgType',
    'orgSizeOrOther',
    'orgMissionDesc',
    'orgBoardApproval',
    'orgAuthRep',
    'orgAuthTitle',
    'credStanding',
    'credIssuingOrg',
    'credYearIssued',
    'credCurrentStatus',
    'credYearsMinistry',
    'bgRelationshipChrist',
    'bgWhyAncm',
    'bgHopingToReceive',
    'bgGiftsAndService',
    'bgOtherAffiliation',
    'bgOtherOrgName',
    'docQuestions',
    'sigRepName',
    'sigTitle',
    'sigElectronic',
  ];

  function saveApplicationDraft() {
    if (!subscriptionCheckoutForm) return;
    try {
      const fields = {};
      DRAFT_FIELD_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el) fields[id] = el.value;
      });
      const draft = {
        selectedTier: state.selectedTier,
        step: currentWizardStep,
        fields,
        updatedAt: Date.now(),
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      if (draftSavedIndicator) {
        draftSavedIndicator.classList.add('pulsing');
        setTimeout(() => draftSavedIndicator.classList.remove('pulsing'), 800);
      }
    } catch (_) {}
  }

  function restoreApplicationDraft() {
    if (!subscriptionCheckoutForm) return;
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const draft = JSON.parse(raw);
        if (draft && draft.fields) {
          Object.entries(draft.fields).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el && val) el.value = val;
          });
        }
        if (draft && draft.selectedTier && TIER_CATALOG[draft.selectedTier]) {
          state.selectedTier = draft.selectedTier;
        }
        if (draft && draft.step) {
          currentWizardStep = Math.max(1, Math.min(5, Number(draft.step) || 1));
        }
      }
    } catch (_) {}

    // URL query param ?tier=... overrides tier selection and jumps to Step 2 if coming from a plan card
    try {
      const params = new URLSearchParams(window.location.search);
      const urlTier = params.get('tier');
      if (urlTier && TIER_CATALOG[urlTier]) {
        state.selectedTier = urlTier;
        if (currentWizardStep === 1) {
          currentWizardStep = 2;
        }
      }
    } catch (_) {}

    modalTierInputs.forEach((input) => {
      input.checked = input.value === state.selectedTier;
    });

    updateModalTotalDisplay();
    setWizardStep(currentWizardStep, false);
  }

  if (subscriptionCheckoutForm) {
    restoreApplicationDraft();
    subscriptionCheckoutForm.addEventListener('input', saveApplicationDraft);
    subscriptionCheckoutForm.addEventListener('change', saveApplicationDraft);
  }

  wizardStepTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = Number(tab.getAttribute('data-wizard-step'));
      setWizardStep(target, true);
      saveApplicationDraft();
    });
  });

  if (wizardPrevBtn) {
    wizardPrevBtn.addEventListener('click', () => {
      if (currentWizardStep > 1) {
        setWizardStep(currentWizardStep - 1, true);
        saveApplicationDraft();
      }
    });
  }

  if (wizardNextBtn) {
    wizardNextBtn.addEventListener('click', () => {
      if (currentWizardStep < 5) {
        setWizardStep(currentWizardStep + 1, true);
        saveApplicationDraft();
      }
    });
  }

  document.querySelectorAll('[data-select-plan]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const tier = btn.getAttribute('data-select-plan') || 'minister';
      if (subscriptionCheckoutForm) {
        e.preventDefault();
        openSubscriptionModal(tier, false, 2);
      }
    });
  });

  document.querySelectorAll('[data-open-modal="application"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const tier = btn.getAttribute('data-tier') || 'minister';
      if (subscriptionCheckoutForm) {
        e.preventDefault();
        openSubscriptionModal(tier, false, 1);
      }
    });
  });

  const changePlanPortalBtn = document.getElementById('changePlanPortalBtn');
  if (changePlanPortalBtn) {
    changePlanPortalBtn.addEventListener('click', (e) => {
      if (subscriptionCheckoutForm) {
        e.preventDefault();
        openSubscriptionModal(state.subscriber.tier, false, 1);
      }
    });
  }

  modalTierInputs.forEach((input) => {
    input.addEventListener('change', () => {
      state.selectedTier = input.value;
      state.customAmount = null;
      updateModalTotalDisplay();
    });
  });

  // Payment Method Switcher inside Step 5
  payTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const method = tab.getAttribute('data-pay-method');
      activePayMethod = method || 'card';
      payTabs.forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      });
      if (method === 'ach') {
        cardPaymentFields.classList.add('hidden');
        achPaymentFields.classList.remove('hidden');
      } else {
        achPaymentFields.classList.add('hidden');
        cardPaymentFields.classList.remove('hidden');
      }
    });
  });

  // Live Credit Card Number & Expiry Formatting for Mobile & Desktop
  if (ccNumberInput) {
    ccNumberInput.addEventListener('input', (e) => {
      const digits = e.target.value.replace(/\D/g, '').slice(0, 16);
      const groups = digits.match(/.{1,4}/g);
      e.target.value = groups ? groups.join(' ') : digits;

      if (ccBrandBadge) {
        if (/^4/.test(digits)) ccBrandBadge.textContent = 'VISA';
        else if (/^(5[1-5]|2[2-7])/.test(digits)) ccBrandBadge.textContent = 'MASTERCARD';
        else if (/^3[47]/.test(digits)) ccBrandBadge.textContent = 'AMEX';
        else if (/^6(?:011|5)/.test(digits)) ccBrandBadge.textContent = 'DISCOVER';
        else ccBrandBadge.textContent = 'CARD';
      }
    });
  }

  if (ccExpiryInput) {
    ccExpiryInput.addEventListener('input', (e) => {
      const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
      if (digits.length >= 3) {
        e.target.value = `${digits.slice(0, 2)}/${digits.slice(2)}`;
      } else {
        e.target.value = digits;
      }
    });
  }

  // Official Network Affiliation Application & Covenant Submission -> Sends to /api/webhook & Opens Portal
  if (subscriptionCheckoutForm) {
    subscriptionCheckoutForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (currentWizardStep < 5) {
        setWizardStep(currentWizardStep + 1, true);
        return;
      }

      const val = (id) => {
        const el = document.getElementById(id);
        return el ? el.value.trim() : '';
      };
      const checked = (id) => {
        const el = document.getElementById(id);
        return el ? Boolean(el.checked) : false;
      };

      const fullName = val('subFullName');
      const preferredName = val('subPreferredName');
      const email = val('subEmail');
      const phone = val('subPhone');
      const address = val('subAddress');
      const city = val('subCity');
      const st = val('subState');
      const zip = val('subZip');
      const org = val('subOrg');
      const position = val('subPosition');
      const website = val('subWebsite');

      // Section 3: Church or Ministry Info
      const orgLegalName = val('orgLegalName');
      const orgPublicName = val('orgPublicName');
      const orgYearEst = val('orgYearEst');
      const orgPrimaryLeader = val('orgPrimaryLeader');
      const orgAddress = val('orgAddress');
      const orgWebsite = val('orgWebsite');
      const orgType = val('orgType');
      const orgSizeOrOther = val('orgSizeOrOther');
      const orgMissionDesc = val('orgMissionDesc');
      const orgBoardApproval = val('orgBoardApproval');
      const orgAuthRep = val('orgAuthRep');
      const orgAuthTitle = val('orgAuthTitle');

      // Section 4: Spiritual Background
      const bgRelationshipChrist = val('bgRelationshipChrist');
      const bgWhyAncm = val('bgWhyAncm');
      const bgHopingToReceive = val('bgHopingToReceive');
      const bgGiftsAndService = val('bgGiftsAndService');
      const bgOtherAffiliation = val('bgOtherAffiliation');
      const bgOtherOrgName = val('bgOtherOrgName');

      // Section 5: Doctrinal Alignment
      const docQuestions = val('docQuestions');
      const allDoctrinesAffirmed =
        checked('docAffirm1') &&
        checked('docAffirm2') &&
        checked('docAffirm3') &&
        checked('docAffirm4') &&
        checked('docAffirm5');

      // Section 6: Ministerial Credentials
      const credStanding = val('credStanding');
      const credIssuingOrg = val('credIssuingOrg');
      const credYearIssued = val('credYearIssued');
      const credCurrentStatus = val('credCurrentStatus');
      const credYearsMinistry = val('credYearsMinistry');

      // Step 5: Payment & Signature
      const billingAuthAgree = checked('billingAuthAgree');
      const covenantAgree = checked('covenantAgree');
      const sigRepName = val('sigRepName') || fullName;
      const sigTitle = val('sigTitle') || position;
      const sigElectronic = val('sigElectronic') || fullName;
      const sigDate = val('sigDate') || new Date().toISOString().split('T')[0];

      if (!fullName || !email || !phone) {
        setWizardStep(2, true);
        showToast('Please enter your Full Legal Name, Email Address, and Telephone Number in Step 2.');
        return;
      }

      if (!allDoctrinesAffirmed || !billingAuthAgree || !covenantAgree) {
        showToast('Please affirm Doctrinal Alignment, Recurring Billing Authorization, and Applicant Affirmation.');
        return;
      }

      const tierInfo = TIER_CATALOG[state.selectedTier] || TIER_CATALOG.minister;
      const rateString = `$${tierInfo.monthly}.00 / month`;
      const memberId = `ANCM-2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const companyName = org || orgPublicName || orgLegalName || 'Azusa Partner Ministry';
      const maskedPaymentSummary = 'Stripe Hosted Checkout (Card / ACH)';

      state.subscriber = {
        name: fullName,
        email: email,
        org: companyName,
        tier: state.selectedTier,
        memberId,
      };

      if (appSubmitBtn) {
        appSubmitBtn.disabled = true;
        appSubmitBtn.textContent = 'Loading Secure Payment Form...';
      }

      const detailedMessage = [
        `=== ANCM NETWORK AFFILIATION APPLICATION (${memberId}) ===`,
        `[STEP 1 — AFFILIATION LEVEL]: ${tierInfo.name} (${rateString})`,
        `[STEP 2 — APPLICANT INFO]: Name: ${fullName} (Preferred: ${preferredName || 'N/A'}) | Email: ${email} | Phone: ${phone} | Address: ${address}, ${city}, ${st} ${zip} | Church/Ministry: ${companyName} | Position: ${position || 'N/A'} | Web/Social: ${website || 'N/A'}`,
        `[STEP 3 — CHURCH/MINISTRY & CREDENTIALS]: Legal Name: ${orgLegalName || 'N/A'} | Public Name: ${orgPublicName || 'N/A'} | Est: ${orgYearEst || 'N/A'} | Leader: ${orgPrimaryLeader || 'N/A'} | Type: ${orgType || 'N/A'} (${orgSizeOrOther || 'N/A'}) | Mission: ${orgMissionDesc || 'N/A'} | Leadership Approved: ${orgBoardApproval || 'N/A'} (${orgAuthRep || 'N/A'}, ${orgAuthTitle || 'N/A'}) | Standing: ${credStanding || 'N/A'} | Issuing Org: ${credIssuingOrg || 'N/A'} (${credYearIssued || 'N/A'}) | Active Years: ${credYearsMinistry || 'N/A'}`,
        `[STEP 3 — SPIRITUAL BACKGROUND]: (1) Testimony/Ministry: ${bgRelationshipChrist || 'N/A'} | (2) Why ANCM: ${bgWhyAncm || 'N/A'} | (3) Hoping to Receive: ${bgHopingToReceive || 'N/A'} | (4) Gifts/Service: ${bgGiftsAndService || 'N/A'} | (5) Other Affiliation: ${bgOtherAffiliation} (${bgOtherOrgName || 'None'})`,
        `[STEP 4 — DOCTRINAL ALIGNMENT]: All 5 ANCM Doctrinal Statements Affirmed: Yes | Doctrinal Questions: ${docQuestions || 'None'}`,
        `[STEP 5 — PAYMENT, COVENANT & SIGNATURE]: Payment Method: ${maskedPaymentSummary} | Representative: ${sigRepName} (${sigTitle || 'N/A'}) | Signature: ${sigElectronic} | Date: ${sigDate}`,
      ].join('\n');

      await sendToWebhook({
        name: fullName,
        company: companyName,
        email,
        projectType: `${tierInfo.name} ($${tierInfo.monthly}.00/mo)`,
        message: detailedMessage,
      });

      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
        localStorage.setItem(
          'azusa_subscriber_profile',
          JSON.stringify({
            ...state.subscriber,
            maskedPaymentSummary,
          })
        );
      } catch (_) {}

      // Create Stripe Recurring Checkout Session (Embedded on-page when STRIPE_PUBLISHABLE_KEY is set,
      // or Hosted Stripe Checkout fallback when only STRIPE_SECRET_KEY is set)
      const stripeEmbeddedSection = document.getElementById('stripeEmbeddedSection');
      const stripeEmbeddedMount = document.getElementById('stripeEmbeddedMount');
      const stripeHandoffIntro = document.getElementById('stripeHandoffIntro');
      const editBeforePayBtn = document.getElementById('editBeforePayBtn');
      const wizardFooterBar = document.querySelector('.wizard-footer-bar');

      try {
        const stripeRes = await fetch('/api/create-checkout-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tier: state.selectedTier,
            name: fullName,
            company: companyName,
            email,
            applicationId: memberId,
            embedded: Boolean(stripeEmbeddedMount && typeof window.Stripe === 'function'),
          }),
        });
        const stripeData = await stripeRes.json().catch(() => ({}));

        // 1. Mount Stripe Embedded Checkout directly on apply.html
        if (
          stripeRes.ok &&
          stripeData &&
          stripeData.stripeConfigured &&
          stripeData.embedded &&
          stripeData.clientSecret &&
          stripeData.publishableKey &&
          stripeEmbeddedSection &&
          stripeEmbeddedMount &&
          typeof window.Stripe === 'function'
        ) {
          if (window.__azusaEmbeddedCheckout) {
            try {
              window.__azusaEmbeddedCheckout.destroy();
            } catch (_) {}
            window.__azusaEmbeddedCheckout = null;
          }

          stripeEmbeddedMount.innerHTML = '';
          const stripeInstance = window.Stripe(stripeData.publishableKey);
          const embeddedCheckout = await stripeInstance.initEmbeddedCheckout({
            clientSecret: stripeData.clientSecret,
          });
          window.__azusaEmbeddedCheckout = embeddedCheckout;

          stripeEmbeddedSection.classList.remove('hidden');
          if (stripeHandoffIntro) stripeHandoffIntro.classList.add('hidden');
          if (wizardFooterBar) wizardFooterBar.classList.add('hidden');
          embeddedCheckout.mount('#stripeEmbeddedMount');

          if (editBeforePayBtn && !editBeforePayBtn.dataset.bound) {
            editBeforePayBtn.dataset.bound = 'true';
            editBeforePayBtn.addEventListener('click', () => {
              if (window.__azusaEmbeddedCheckout) {
                try {
                  window.__azusaEmbeddedCheckout.destroy();
                } catch (_) {}
                window.__azusaEmbeddedCheckout = null;
              }
              stripeEmbeddedSection.classList.add('hidden');
              if (stripeHandoffIntro) stripeHandoffIntro.classList.remove('hidden');
              if (wizardFooterBar) wizardFooterBar.classList.remove('hidden');
              if (appSubmitBtn) {
                appSubmitBtn.disabled = false;
                appSubmitBtn.textContent = 'Confirm Signature & Open Payment Form Below →';
              }
            });
          }

          stripeEmbeddedSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          showToast('Application recorded! Complete your payment below.');
          return;
        }

        // 2. Fallback to Hosted Stripe Checkout redirect
        if (stripeRes.ok && stripeData && stripeData.stripeConfigured && stripeData.checkoutUrl) {
          window.location.href = stripeData.checkoutUrl;
          return;
        }

        if (stripeData && stripeData.stripeConfigured && stripeData.error) {
          showToast(`Stripe Checkout notice: ${stripeData.error}`);
          if (appSubmitBtn) {
            appSubmitBtn.disabled = false;
            appSubmitBtn.textContent = 'Confirm Signature & Open Payment Form Below →';
          }
          return;
        }
      } catch (stripeErr) {
        showToast(
          `Stripe Checkout notice: ${
            stripeErr && stripeErr.message ? stripeErr.message : 'Unable to load Stripe payment form.'
          }`
        );
        if (appSubmitBtn) {
          appSubmitBtn.disabled = false;
          appSubmitBtn.textContent = 'Confirm Signature & Open Payment Form Below →';
        }
        return;
      }

      if (appSubmitBtn) {
        appSubmitBtn.disabled = false;
        appSubmitBtn.textContent = 'Confirm Signature & Open Payment Form Below →';
      }

      // If submitted from the dedicated /apply.html page, redirect to index.html Member Portal
      if (!portalView) {
        window.location.href = `./index.html?checkout=success&tier=${encodeURIComponent(state.selectedTier)}&app_id=${encodeURIComponent(memberId)}`;
        return;
      }

      const portalTierBadge = document.getElementById('portalTierBadge');
      if (portalTierBadge) portalTierBadge.textContent = tierInfo.shortBadge;

      const portalWelcomeTitle = document.getElementById('portalWelcomeTitle');
      if (portalWelcomeTitle) portalWelcomeTitle.textContent = `Welcome, ${fullName}`;

      const memberCardName = document.getElementById('memberCardName');
      if (memberCardName) memberCardName.textContent = `${fullName} · ${state.subscriber.org}`;

      const memberCardPlan = document.getElementById('memberCardPlan');
      if (memberCardPlan) memberCardPlan.textContent = `${tierInfo.name} (${rateString})`;

      const memberIdCode = document.getElementById('memberIdCode');
      if (memberIdCode) memberIdCode.textContent = state.subscriber.memberId;

      const billingPlanTitle = document.getElementById('billingPlanTitle');
      if (billingPlanTitle) billingPlanTitle.textContent = tierInfo.name;

      const billingPlanRate = document.getElementById('billingPlanRate');
      if (billingPlanRate) {
        billingPlanRate.textContent = `${rateString} · ${maskedPaymentSummary} (${state.subscriber.org})`;
      }

      closeSubscriptionModal();
      setView('portal');
      showToast(`Affiliation Application (${memberId}) & payment submitted for ${fullName}!`);
    });
  }

  // Portal Sub-navigation Tabs
  const portalNavBtns = document.querySelectorAll('[data-portal-tab]');
  const portalPanels = document.querySelectorAll('.portal-tab-panel');

  portalNavBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-portal-tab');
      portalNavBtns.forEach((b) => b.classList.toggle('active', b === btn));
      portalPanels.forEach((panel) => {
        panel.classList.toggle('active', panel.id === `portal-tab-${target}`);
      });
    });
  });

  // Resource Vault Category Filter
  const filterPills = document.querySelectorAll('[data-filter-res]');
  const resourceItems = document.querySelectorAll('[data-res-cat]');

  filterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const cat = pill.getAttribute('data-filter-res');
      filterPills.forEach((p) => p.classList.toggle('active', p === pill));
      resourceItems.forEach((item) => {
        const matches = cat === 'all' || item.getAttribute('data-res-cat') === cat;
        item.classList.toggle('hidden', !matches);
      });
    });
  });

  // Event RSVP Buttons
  document.querySelectorAll('[data-rsvp-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eventName = btn.getAttribute('data-rsvp-event');
      btn.textContent = 'Spot Reserved';
      btn.classList.remove('btn-outline-navy');
      btn.classList.add('btn-navy');
      showToast(`Registered for "${eventName}". Details sent to your email.`);
    });
  });

  // Generic Toast Action Buttons in Portal
  document.querySelectorAll('[data-toast]').forEach((btn) => {
    btn.addEventListener('click', () => {
      showToast(btn.getAttribute('data-toast'));
    });
  });

  // Direct Contact Form -> Sends to /api/webhook
  const contactForm = document.getElementById('contactForm');
  const contactFeedback = document.getElementById('contactFeedback');
  const contactSubmitBtn = document.getElementById('contactSubmitBtn');
  if (contactForm) {
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('contactName').value.trim();
      const email = document.getElementById('contactEmail').value.trim();
      const ministry = document.getElementById('contactMinistry').value.trim();
      const topic = document.getElementById('contactTopic').value;
      const message = document.getElementById('contactMessage').value.trim();
      const newsletter = document.getElementById('contactNewsletter').checked;

      if (!name || !email) {
        if (contactFeedback) {
          contactFeedback.textContent = 'Please provide both your name and email address.';
        }
        return;
      }

      if (contactSubmitBtn) {
        contactSubmitBtn.disabled = true;
        contactSubmitBtn.textContent = 'Sending...';
      }

      await sendToWebhook({
        name,
        company: ministry || 'Independent Ministry',
        email,
        projectType: topic,
        message: newsletter ? `${message} (Opted into newsletter)` : message,
      });

      if (contactSubmitBtn) {
        contactSubmitBtn.disabled = false;
        contactSubmitBtn.textContent = 'Send Message';
      }

      if (contactFeedback) {
        contactFeedback.textContent = `Thank you, ${name}. Your message has been received by our leadership team.`;
      }
      showToast(`Message received from ${name}. Our leadership team will be in touch soon.`);
      contactForm.reset();
    });
  }

  // Cookie & Privacy Consent Banner Logic
  const COOKIE_CONSENT_KEY = 'azusa_cookie_consent_v1';
  const cookieConsentBanner = document.getElementById('cookieConsentBanner');
  const cookieAcceptBtn = document.getElementById('cookieAcceptBtn');
  const cookieEssentialBtn = document.getElementById('cookieEssentialBtn');

  try {
    const savedConsent = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!savedConsent && cookieConsentBanner) {
      cookieConsentBanner.classList.remove('hidden');
    }
  } catch (_) {}

  function setCookieConsent(choice) {
    try {
      localStorage.setItem(
        COOKIE_CONSENT_KEY,
        JSON.stringify({ choice, timestamp: new Date().toISOString() })
      );
    } catch (_) {}
    if (cookieConsentBanner) {
      cookieConsentBanner.classList.add('hidden');
    }
  }

  if (cookieAcceptBtn) {
    cookieAcceptBtn.addEventListener('click', () => setCookieConsent('all'));
  }
  if (cookieEssentialBtn) {
    cookieEssentialBtn.addEventListener('click', () => setCookieConsent('essential'));
  }

  // =========================================================================
  // MEMBER PORTAL AUTHENTICATION (ACCOUNT LOGIN & PASSWORD SETUP)
  // =========================================================================
  const MEMBER_SESSION_KEY = 'azusa_member_session_v1';
  const portalAuthGate = document.getElementById('portalAuthGate');
  const portalAuthedShell = document.getElementById('portalAuthedShell');
  const portalAuthForm = document.getElementById('portalAuthForm');
  const portalAuthEmail = document.getElementById('portalAuthEmail');
  const portalAuthPassword = document.getElementById('portalAuthPassword');
  const portalAuthConfirmWrap = document.getElementById('portalAuthConfirmWrap');
  const portalAuthConfirm = document.getElementById('portalAuthConfirm');
  const portalAuthPasswordLabel = document.getElementById('portalAuthPasswordLabel');
  const portalAuthSubmitBtn = document.getElementById('portalAuthSubmitBtn');
  const portalAuthFeedback = document.getElementById('portalAuthFeedback');
  const authModeTabs = document.querySelectorAll('[data-auth-mode]');
  const authModeTabsWrap = document.getElementById('authModeTabsWrap');
  const openForgotPwBtn = document.getElementById('openForgotPwBtn');
  const portalResetPanel = document.getElementById('portalResetPanel');
  const backToSignInBtn = document.getElementById('backToSignInBtn');
  const resetRequestForm = document.getElementById('resetRequestForm');
  const resetEmailInput = document.getElementById('resetEmailInput');
  const resetRequestBtn = document.getElementById('resetRequestBtn');
  const resetCompleteForm = document.getElementById('resetCompleteForm');
  const resetCodeInput = document.getElementById('resetCodeInput');
  const resetNewPwInput = document.getElementById('resetNewPwInput');
  const resetConfirmPwInput = document.getElementById('resetConfirmPwInput');
  const resetCompleteBtn = document.getElementById('resetCompleteBtn');
  const portalResetFeedback = document.getElementById('portalResetFeedback');
  const changePasswordForm = document.getElementById('changePasswordForm');
  const changeCurrentPw = document.getElementById('changeCurrentPw');
  const changeNewPw = document.getElementById('changeNewPw');
  const changeConfirmPw = document.getElementById('changeConfirmPw');
  const changePwSubmitBtn = document.getElementById('changePwSubmitBtn');
  const changePwFeedback = document.getElementById('changePwFeedback');
  const postCheckoutPasswordBanner = document.getElementById('postCheckoutPasswordBanner');
  const quickSetPasswordForm = document.getElementById('quickSetPasswordForm');
  const quickNewPassword = document.getElementById('quickNewPassword');
  const quickSetPwBtn = document.getElementById('quickSetPwBtn');

  let authMode = 'login'; // 'login' | 'register'

  function applyAuthenticatedMember(profile, needsPasswordSetup = false, sessionToken = '') {
    if (!profile) return;
    const tierInfo = TIER_CATALOG[profile.tier] || TIER_CATALOG.minister;
    const rateString = profile.rate || `$${tierInfo.monthly}.00 / month`;

    state.subscriber = {
      name: profile.name || 'ANCM Member',
      email: profile.email || '',
      org: profile.org || 'Azusa Network Affiliate',
      tier: profile.tier || 'minister',
      tierName: profile.tierName || tierInfo.name,
      rate: rateString,
      memberId: profile.memberId || 'ANCM-2026',
    };

    document.body.classList.add('member-signed-in');

    try {
      sessionStorage.setItem(
        MEMBER_SESSION_KEY,
        JSON.stringify({
          authenticated: true,
          token: sessionToken || '',
          profile: state.subscriber,
          needsPasswordSetup,
        })
      );
      localStorage.setItem('azusa_subscriber_profile', JSON.stringify(state.subscriber));
    } catch (_) {}

    const portalTierBadge = document.getElementById('portalTierBadge');
    if (portalTierBadge) portalTierBadge.textContent = profile.badge || tierInfo.shortBadge;
    const portalWelcomeTitle = document.getElementById('portalWelcomeTitle');
    if (portalWelcomeTitle) portalWelcomeTitle.textContent = `Welcome, ${state.subscriber.name}`;
    const memberCardName = document.getElementById('memberCardName');
    if (memberCardName) memberCardName.textContent = `${state.subscriber.name} · ${state.subscriber.org}`;
    const memberCardPlan = document.getElementById('memberCardPlan');
    if (memberCardPlan) memberCardPlan.textContent = `${state.subscriber.tierName} (${rateString})`;
    const memberIdCode = document.getElementById('memberIdCode');
    if (memberIdCode) memberIdCode.textContent = state.subscriber.memberId;
    const billingPlanTitle = document.getElementById('billingPlanTitle');
    if (billingPlanTitle) billingPlanTitle.textContent = state.subscriber.tierName;
    const billingPlanRate = document.getElementById('billingPlanRate');
    if (billingPlanRate) {
      billingPlanRate.textContent = `${rateString} · Active Standing (${state.subscriber.org})`;
    }
    const billingEmailEl = document.getElementById('stripePortalEmail');
    if (billingEmailEl && state.subscriber.email) {
      billingEmailEl.value = state.subscriber.email;
    }

    if (portalAuthGate) portalAuthGate.classList.add('hidden');
    if (portalAuthedShell) portalAuthedShell.classList.remove('hidden');
    if (postCheckoutPasswordBanner) {
      postCheckoutPasswordBanner.classList.toggle('hidden', !needsPasswordSetup);
    }
  }

  function signOutMember() {
    document.body.classList.remove('member-signed-in');
    try {
      sessionStorage.removeItem(MEMBER_SESSION_KEY);
      localStorage.removeItem('azusa_subscriber_profile');
      localStorage.removeItem('azusa_stripe_session_id');
    } catch (_) {}
    if (portalAuthedShell) portalAuthedShell.classList.add('hidden');
    if (portalAuthGate) portalAuthGate.classList.remove('hidden');
    if (portalAuthPassword) portalAuthPassword.value = '';
    if (portalAuthConfirm) portalAuthConfirm.value = '';
    if (portalAuthFeedback) {
      portalAuthFeedback.textContent = '';
      portalAuthFeedback.classList.remove('success');
    }
    if (primaryNav) primaryNav.classList.remove('mobile-open');
    closeResetPanel();
  }

  function openResetPanel() {
    if (portalAuthForm) portalAuthForm.classList.add('hidden');
    if (authModeTabsWrap) authModeTabsWrap.classList.add('hidden');
    if (portalResetPanel) portalResetPanel.classList.remove('hidden');
    if (resetCompleteForm) resetCompleteForm.classList.add('hidden');
    if (portalResetFeedback) {
      portalResetFeedback.textContent = '';
      portalResetFeedback.classList.remove('success');
    }
    if (resetEmailInput && portalAuthEmail && portalAuthEmail.value.trim()) {
      resetEmailInput.value = portalAuthEmail.value.trim();
    }
    if (resetEmailInput) resetEmailInput.focus();
  }

  function closeResetPanel() {
    if (portalResetPanel) portalResetPanel.classList.add('hidden');
    if (authModeTabsWrap) authModeTabsWrap.classList.remove('hidden');
    if (portalAuthForm) portalAuthForm.classList.remove('hidden');
    if (portalResetFeedback) {
      portalResetFeedback.textContent = '';
      portalResetFeedback.classList.remove('success');
    }
  }

  function setAuthMode(mode) {
    closeResetPanel();
    authMode = mode === 'register' ? 'register' : 'login';
    authModeTabs.forEach((tab) => {
      const active = tab.getAttribute('data-auth-mode') === authMode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (portalAuthConfirmWrap) {
      portalAuthConfirmWrap.classList.toggle('hidden', authMode !== 'register');
    }
    if (openForgotPwBtn) {
      openForgotPwBtn.classList.toggle('hidden', authMode !== 'login');
    }
    if (portalAuthPasswordLabel) {
      portalAuthPasswordLabel.textContent =
        authMode === 'register' ? 'Create Account Password (8+ characters) *' : 'Account Password *';
    }
    if (portalAuthSubmitBtn) {
      portalAuthSubmitBtn.textContent =
        authMode === 'register' ? 'Create Password & Enter Portal' : 'Sign In to Member Portal';
    }
    if (portalAuthFeedback) {
      portalAuthFeedback.textContent = '';
      portalAuthFeedback.classList.remove('success');
    }
  }

  authModeTabs.forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.getAttribute('data-auth-mode')));
  });

  if (openForgotPwBtn) openForgotPwBtn.addEventListener('click', openResetPanel);
  if (backToSignInBtn) backToSignInBtn.addEventListener('click', closeResetPanel);

  document.querySelectorAll('[data-member-signout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      signOutMember();
      showToast('You have been securely signed out.');
    });
  });

  document.querySelectorAll('[data-open-portal-direct]').forEach((btn) => {
    btn.addEventListener('click', () => setView('portal'));
  });

  // Step A: Request 6-digit password reset code
  if (resetRequestForm) {
    resetRequestForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = resetEmailInput ? resetEmailInput.value.trim() : '';
      if (!email || !email.includes('@')) {
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = 'Please enter a valid membership email address.';
        }
        return;
      }

      if (resetRequestBtn) {
        resetRequestBtn.disabled = true;
        resetRequestBtn.textContent = 'Sending Reset Code...';
      }

      try {
        const res = await fetch('/api/member-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'request-reset', email }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.ok) {
          if (portalResetFeedback) {
            portalResetFeedback.classList.add('success');
            portalResetFeedback.textContent =
              data.message || 'If an active membership matches that email, a 6-digit reset code has been sent.';
          }
          if (resetCompleteForm) resetCompleteForm.classList.remove('hidden');
          if (resetCodeInput) resetCodeInput.focus();
        } else if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = (data && data.error) || 'Unable to send reset code right now.';
        }
      } catch (_) {
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = 'Unable to connect right now. Please try again.';
        }
      } finally {
        if (resetRequestBtn) {
          resetRequestBtn.disabled = false;
          resetRequestBtn.textContent = 'Resend 6-Digit Reset Code';
        }
      }
    });
  }

  // Step B: Verify 6-digit code & set new password
  if (resetCompleteForm) {
    resetCompleteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = resetEmailInput ? resetEmailInput.value.trim() : '';
      const resetCode = resetCodeInput ? resetCodeInput.value.replace(/\D/g, '') : '';
      const newPassword = resetNewPwInput ? resetNewPwInput.value : '';
      const confirmPw = resetConfirmPwInput ? resetConfirmPwInput.value : '';

      if (resetCode.length !== 6) {
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = 'Please enter the full 6-digit reset code.';
        }
        return;
      }
      if (newPassword.length < 8) {
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = 'Your new password must be at least 8 characters long.';
        }
        return;
      }
      if (newPassword !== confirmPw) {
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = 'New passwords do not match. Please re-enter.';
        }
        return;
      }

      if (resetCompleteBtn) {
        resetCompleteBtn.disabled = true;
        resetCompleteBtn.textContent = 'Updating Password...';
      }

      try {
        const res = await fetch('/api/member-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'complete-reset', email, resetCode, newPassword }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.authenticated && data.profile) {
          resetCompleteForm.reset();
          closeResetPanel();
          applyAuthenticatedMember(data.profile, false, data.token || '');
          showToast('Password updated securely! Welcome back to The Azusa Network.');
          return;
        }
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = (data && data.error) || 'Invalid or expired reset code.';
        }
      } catch (_) {
        if (portalResetFeedback) {
          portalResetFeedback.classList.remove('success');
          portalResetFeedback.textContent = 'Unable to update password right now.';
        }
      } finally {
        if (resetCompleteBtn) {
          resetCompleteBtn.disabled = false;
          resetCompleteBtn.textContent = 'Reset Password & Sign In';
        }
      }
    });
  }

  // In-Portal Change Password (Authenticated Members)
  if (changePasswordForm) {
    changePasswordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = changeCurrentPw ? changeCurrentPw.value : '';
      const newPassword = changeNewPw ? changeNewPw.value : '';
      const confirmPw = changeConfirmPw ? changeConfirmPw.value : '';

      if (!currentPassword || !newPassword) {
        if (changePwFeedback) {
          changePwFeedback.classList.remove('success');
          changePwFeedback.textContent = 'Please enter both your current password and new password.';
        }
        return;
      }
      if (newPassword.length < 8) {
        if (changePwFeedback) {
          changePwFeedback.classList.remove('success');
          changePwFeedback.textContent = 'Your new password must be at least 8 characters long.';
        }
        return;
      }
      if (newPassword !== confirmPw) {
        if (changePwFeedback) {
          changePwFeedback.classList.remove('success');
          changePwFeedback.textContent = 'New passwords do not match.';
        }
        return;
      }

      if (changePwSubmitBtn) {
        changePwSubmitBtn.disabled = true;
        changePwSubmitBtn.textContent = 'Updating...';
      }

      try {
        const res = await fetch('/api/member-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'change-password',
            email: state.subscriber.email,
            currentPassword,
            newPassword,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.ok) {
          changePasswordForm.reset();
          if (changePwFeedback) {
            changePwFeedback.classList.add('success');
            changePwFeedback.textContent = data.message || 'Password updated securely.';
          }
          showToast('Account password updated securely.');
        } else if (changePwFeedback) {
          changePwFeedback.classList.remove('success');
          changePwFeedback.textContent = (data && data.error) || 'Could not update password.';
        }
      } catch (_) {
        if (changePwFeedback) {
          changePwFeedback.classList.remove('success');
          changePwFeedback.textContent = 'Unable to connect right now.';
        }
      } finally {
        if (changePwSubmitBtn) {
          changePwSubmitBtn.disabled = false;
          changePwSubmitBtn.textContent = 'Update Password';
        }
      }
    });
  }

  if (portalAuthForm) {
    portalAuthForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = portalAuthEmail ? portalAuthEmail.value.trim() : '';
      const password = portalAuthPassword ? portalAuthPassword.value : '';
      const confirmPw = portalAuthConfirm ? portalAuthConfirm.value : '';

      if (!email || !password) {
        if (portalAuthFeedback) {
          portalAuthFeedback.classList.remove('success');
          portalAuthFeedback.textContent = 'Please enter both your email address and password.';
        }
        return;
      }

      if (authMode === 'register') {
        if (password.length < 8) {
          if (portalAuthFeedback) {
            portalAuthFeedback.classList.remove('success');
            portalAuthFeedback.textContent = 'Please choose a strong password with at least 8 characters.';
          }
          return;
        }
        if (password !== confirmPw) {
          if (portalAuthFeedback) {
            portalAuthFeedback.classList.remove('success');
            portalAuthFeedback.textContent = 'Passwords do not match. Please re-enter.';
          }
          return;
        }
      }

      if (portalAuthSubmitBtn) {
        portalAuthSubmitBtn.disabled = true;
        portalAuthSubmitBtn.textContent =
          authMode === 'register' ? 'Verifying Membership...' : 'Signing In...';
      }

      try {
        const res = await fetch('/api/member-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: authMode, email, password }),
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data && data.authenticated && data.profile) {
          applyAuthenticatedMember(data.profile, false, data.token || '');
          showToast(`Welcome back, ${data.profile.name}!`);
          return;
        }

        if (data && data.needsPasswordSetup) {
          setAuthMode('register');
        }

        if (portalAuthFeedback) {
          portalAuthFeedback.classList.remove('success');
          portalAuthFeedback.textContent =
            (data && data.error) || 'Unable to verify your membership right now.';
        }
      } catch (_) {
        if (portalAuthFeedback) {
          portalAuthFeedback.classList.remove('success');
          portalAuthFeedback.textContent = 'Unable to connect right now. Please try again.';
        }
      } finally {
        if (portalAuthSubmitBtn) {
          portalAuthSubmitBtn.disabled = false;
          portalAuthSubmitBtn.textContent =
            authMode === 'register' ? 'Create Password & Enter Portal' : 'Sign In to Member Portal';
        }
      }
    });
  }

  if (quickSetPasswordForm) {
    quickSetPasswordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const newPw = quickNewPassword ? quickNewPassword.value : '';
      if (newPw.length < 8) {
        showToast('Please enter a strong password with at least 8 characters.');
        return;
      }
      if (quickSetPwBtn) {
        quickSetPwBtn.disabled = true;
        quickSetPwBtn.textContent = 'Saving...';
      }
      try {
        const res = await fetch('/api/member-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'register',
            email: state.subscriber.email,
            password: newPw,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.authenticated) {
          applyAuthenticatedMember(data.profile || state.subscriber, false, data.token || '');
          showToast('Account password saved! You can now sign in anytime.');
        } else {
          showToast((data && data.error) || 'Could not save password right now.');
        }
      } catch (_) {
        showToast('Unable to save password right now.');
      } finally {
        if (quickSetPwBtn) {
          quickSetPwBtn.disabled = false;
          quickSetPwBtn.textContent = 'Save Password';
        }
      }
    });
  }

  // Restore authenticated member session for this browser tab
  try {
    const rawSession = sessionStorage.getItem(MEMBER_SESSION_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed && parsed.authenticated && parsed.profile) {
        applyAuthenticatedMember(parsed.profile, Boolean(parsed.needsPasswordSetup));
      }
    }
  } catch (_) {}

  // =========================================================================
  // MEMBER PORTAL VIDEOS, REPLAY PLAYER & DOWNLOADABLE LIBRARY
  // =========================================================================
  const portalContent = window.AZUSA_PORTAL_CONTENT || null;
  const videoPlayerModal = document.getElementById('videoPlayerModal');
  const closeVideoModalBtn = document.getElementById('closeVideoModalBtn');
  const videoModalMeta = document.getElementById('videoModalMeta');
  const videoModalTitle = document.getElementById('videoModalTitle');
  const videoEmbedStage = document.getElementById('videoEmbedStage');
  const videoModalDesc = document.getElementById('videoModalDesc');
  const videoModalActions = document.getElementById('videoModalActions');

  function toEmbedHtml(videoUrl, title) {
    const url = (videoUrl || '').trim();
    if (!url) {
      return `
        <div class="video-placeholder-stage">
          <h4>Video Replay Ready for Upload</h4>
          <p>This session replay slot is live and ready. As soon as Apostle Scott’s YouTube, Vimeo, or MP4 video link is added to the portal catalog, members will watch it directly here in HD.</p>
        </div>
      `;
    }

    // YouTube
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (ytMatch) {
      return `<iframe src="https://www.youtube.com/embed/${ytMatch[1]}?rel=0&autoplay=1" title="${title}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
    }

    // Vimeo
    const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeoMatch) {
      return `<iframe src="https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1" title="${title}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    }

    // Loom
    const loomMatch = url.match(/loom\.com\/(?:share|embed)\/([a-zA-Z0-9]+)/);
    if (loomMatch) {
      return `<iframe src="https://www.loom.com/embed/${loomMatch[1]}" title="${title}" allowfullscreen></iframe>`;
    }

    // Direct MP4/WebM
    if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
      return `<video controls autoplay playsinline src="${url}"></video>`;
    }

    // Generic iframe fallback
    return `<iframe src="${url}" title="${title}" allowfullscreen></iframe>`;
  }

  function openVideoPlayer(item) {
    if (!videoPlayerModal) return;
    if (videoModalMeta) {
      videoModalMeta.textContent = `${item.speaker || 'The Azusa Network'}${item.duration ? ` · ${item.duration}` : ''}`;
    }
    if (videoModalTitle) videoModalTitle.textContent = item.title || 'Session Replay';
    if (videoModalDesc) videoModalDesc.textContent = item.description || '';
    if (videoEmbedStage) videoEmbedStage.innerHTML = toEmbedHtml(item.videoUrl, item.title || 'Video Replay');
    if (videoModalActions) {
      videoModalActions.innerHTML = '';
      if (item.downloadUrl) {
        const dl = document.createElement('a');
        dl.href = item.downloadUrl;
        dl.target = '_blank';
        dl.rel = 'noopener noreferrer';
        dl.className = 'btn btn-gold btn-sm';
        dl.textContent = 'Download Study Notes / Guide';
        videoModalActions.appendChild(dl);
      }
    }
    videoPlayerModal.classList.add('open');
    videoPlayerModal.setAttribute('aria-hidden', 'false');
  }

  function closeVideoPlayer() {
    if (!videoPlayerModal) return;
    videoPlayerModal.classList.remove('open');
    videoPlayerModal.setAttribute('aria-hidden', 'true');
    if (videoEmbedStage) videoEmbedStage.innerHTML = '';
  }

  if (closeVideoModalBtn) closeVideoModalBtn.addEventListener('click', closeVideoPlayer);
  if (videoPlayerModal) {
    videoPlayerModal.addEventListener('click', (e) => {
      if (e.target === videoPlayerModal) closeVideoPlayer();
    });
  }

  // Render Portal Content from assets/portal-content.js
  if (portalContent) {
    const rt = portalContent.nextRoundtable;
    if (rt) {
      const schedEl = document.getElementById('nextRoundtableSchedule');
      const titleEl = document.getElementById('nextRoundtableTitle');
      const descEl = document.getElementById('nextRoundtableDesc');
      if (schedEl) schedEl.textContent = rt.scheduleLabel;
      if (titleEl) titleEl.textContent = rt.title;
      if (descEl) descEl.textContent = rt.description;

      const zoomBtn = document.getElementById('openZoomRoundtableBtn');
      if (zoomBtn) {
        zoomBtn.addEventListener('click', () => {
          if (rt.zoomUrl) {
            window.open(rt.zoomUrl, '_blank', 'noopener,noreferrer');
          } else {
            showToast('Live Zoom link will be posted here prior to the next monthly roundtable.');
          }
        });
      }

      const guideBtn = document.getElementById('downloadRoundtableGuideBtn');
      if (guideBtn) {
        guideBtn.addEventListener('click', () => {
          if (rt.discussionGuideUrl) {
            window.open(rt.discussionGuideUrl, '_blank', 'noopener,noreferrer');
          } else {
            showToast('The upcoming roundtable discussion guide PDF is being finalized.');
          }
        });
      }
    }

    const replayStack = document.getElementById('replayStackContainer');
    if (replayStack && Array.isArray(portalContent.replays)) {
      replayStack.innerHTML = '';
      portalContent.replays.forEach((rep) => {
        const row = document.createElement('div');
        row.className = 'replay-row';
        row.innerHTML = `
          <div>
            <strong>${rep.title}</strong>
            <span>${rep.speaker} · ${rep.duration}${rep.notesLabel ? ` · ${rep.notesLabel}` : ''}</span>
          </div>
        `;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline-navy btn-sm';
        btn.textContent = 'Watch Replay';
        btn.addEventListener('click', () => openVideoPlayer(rep));
        row.appendChild(btn);
        replayStack.appendChild(row);
      });
    }

    const resGrid = document.getElementById('resourceGridContainer');
    if (resGrid && Array.isArray(portalContent.resources)) {
      resGrid.innerHTML = '';
      portalContent.resources.forEach((resItem) => {
        const card = document.createElement('article');
        card.className = 'resource-box';
        card.setAttribute('data-res-cat', resItem.category || 'governance');
        card.innerHTML = `
          <span class="res-category">${resItem.badge}</span>
          <h3>${resItem.title}</h3>
          <p>${resItem.description}</p>
        `;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline-navy btn-sm';
        btn.textContent = resItem.buttonLabel || 'Open Resource';
        btn.addEventListener('click', () => {
          if (resItem.videoUrl) {
            openVideoPlayer({
              title: resItem.title,
              speaker: 'The Azusa Network Equipping Library',
              description: resItem.description,
              videoUrl: resItem.videoUrl,
              downloadUrl: resItem.fileUrl,
            });
          } else if (resItem.fileUrl) {
            window.open(resItem.fileUrl, '_blank', 'noopener,noreferrer');
          } else {
            showToast(`"${resItem.title}" file is ready to be linked once uploaded by leadership.`);
          }
        });
        card.appendChild(btn);
        resGrid.appendChild(card);
      });

      // Re-bind category filter pills to dynamically rendered resource cards
      const dynamicResourceCards = resGrid.querySelectorAll('[data-res-cat]');
      document.querySelectorAll('[data-filter-res]').forEach((pill) => {
        pill.addEventListener('click', () => {
          const cat = pill.getAttribute('data-filter-res');
          dynamicResourceCards.forEach((item) => {
            const matches = cat === 'all' || item.getAttribute('data-res-cat') === cat;
            item.classList.toggle('hidden', !matches);
          });
        });
      });
    }
  }

  // Schedule 1-on-1 Elder Counsel -> Sends request to leadership quietly
  const requestElderCallBtn = document.getElementById('requestElderCallBtn');
  if (requestElderCallBtn) {
    requestElderCallBtn.addEventListener('click', async () => {
      requestElderCallBtn.disabled = true;
      requestElderCallBtn.textContent = 'Sending Request...';
      await sendToWebhook({
        name: state.subscriber.name || 'ANCM Member',
        company: state.subscriber.org || 'Azusa Network Member',
        email: state.subscriber.email || '',
        projectType: 'elder-counsel-request',
        message: `Member ${state.subscriber.name} (${state.subscriber.memberId}) requested a 1-on-1 Elder Counsel call from the Member Portal.`,
      });
      requestElderCallBtn.disabled = false;
      requestElderCallBtn.textContent = 'Request Sent ✓';
      showToast('Elder Counsel request sent! Our leadership office will reach out with available times.');
    });
  }

  // =========================================================================
  // OFFICIAL PRINTABLE GOOD STANDING CERTIFICATE MODAL
  // =========================================================================
  const certificateModal = document.getElementById('certificateModal');
  const closeCertModalBtn = document.getElementById('closeCertModalBtn');
  const closeCertBottomBtn = document.getElementById('closeCertBottomBtn');
  const printCertificateBtn = document.getElementById('printCertificateBtn');

  function openCertificateModal() {
    if (!certificateModal) return;
    const certCfg = (portalContent && portalContent.certificate) || {};
    const tierInfo = TIER_CATALOG[state.subscriber.tier] || TIER_CATALOG.minister;

    const nameEl = document.getElementById('certRecipientName');
    const ministryEl = document.getElementById('certMinistryName');
    const levelEl = document.getElementById('certLevelName');
    const idEl = document.getElementById('certMemberId');
    const termEl = document.getElementById('certValidTerm');
    const dateEl = document.getElementById('certIssuedDate');
    const sigGraphicEl = document.getElementById('certSignatureGraphic');
    const overseerNameEl = document.getElementById('certOverseerName');
    const overseerTitleEl = document.getElementById('certOverseerTitle');

    if (nameEl) nameEl.textContent = state.subscriber.name || 'ANCM Affiliate Member';
    if (ministryEl) ministryEl.textContent = state.subscriber.org || 'Azusa Network Affiliate';
    if (levelEl) levelEl.textContent = state.subscriber.tierName || tierInfo.name;
    if (idEl) idEl.textContent = state.subscriber.memberId || 'ANCM-2026';
    if (termEl) termEl.textContent = certCfg.validTerm || '2026–2027 Good Standing Term';
    if (dateEl) {
      dateEl.textContent = new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
    }
    if (sigGraphicEl) {
      if (certCfg.overseerSignatureImageUrl) {
        sigGraphicEl.innerHTML = `<img src="${certCfg.overseerSignatureImageUrl}" alt="Overseer Signature" />`;
      } else {
        sigGraphicEl.textContent = 'Dr. Scott & Michelle Reece';
      }
    }
    if (overseerNameEl && certCfg.overseerNameLine) overseerNameEl.textContent = certCfg.overseerNameLine;
    if (overseerTitleEl && certCfg.overseerTitleLine) overseerTitleEl.textContent = certCfg.overseerTitleLine;

    certificateModal.classList.add('open');
    certificateModal.setAttribute('aria-hidden', 'false');
  }

  function closeCertificateModal() {
    if (!certificateModal) return;
    certificateModal.classList.remove('open');
    certificateModal.setAttribute('aria-hidden', 'true');
  }

  document.querySelectorAll('[data-open-certificate]').forEach((btn) => {
    btn.addEventListener('click', openCertificateModal);
  });
  if (closeCertModalBtn) closeCertModalBtn.addEventListener('click', closeCertificateModal);
  if (closeCertBottomBtn) closeCertBottomBtn.addEventListener('click', closeCertificateModal);
  if (certificateModal) {
    certificateModal.addEventListener('click', (e) => {
      if (e.target === certificateModal) closeCertificateModal();
    });
  }
  if (printCertificateBtn) {
    printCertificateBtn.addEventListener('click', () => window.print());
  }

  // Self-Service Stripe Customer Billing Portal (Manage Card, Receipts, or Cancel)
  const stripePortalForm = document.getElementById('stripePortalForm');
  const stripePortalEmail = document.getElementById('stripePortalEmail');
  const stripePortalSubmitBtn = document.getElementById('stripePortalSubmitBtn');
  const stripePortalFeedback = document.getElementById('stripePortalFeedback');
  const openStripePortalBtn = document.getElementById('openStripePortalBtn');

  if (stripePortalEmail && state.subscriber && state.subscriber.email && state.subscriber.email !== 'leader@azusanetwork.com') {
    stripePortalEmail.value = state.subscriber.email;
  }

  async function launchStripeBillingPortal(emailInputVal) {
    let savedSessionId = '';
    try {
      savedSessionId = localStorage.getItem('azusa_stripe_session_id') || '';
    } catch (_) {}

    const emailToUse = (emailInputVal || (stripePortalEmail ? stripePortalEmail.value : '') || '').trim();
    if (!savedSessionId && !emailToUse) {
      if (stripePortalFeedback) {
        stripePortalFeedback.textContent = 'Please enter the email address associated with your membership.';
      }
      if (stripePortalEmail) stripePortalEmail.focus();
      return;
    }

    if (stripePortalSubmitBtn) {
      stripePortalSubmitBtn.disabled = true;
      stripePortalSubmitBtn.textContent = 'Opening Billing Portal...';
    }
    if (stripePortalFeedback) {
      stripePortalFeedback.textContent = 'Connecting to Billing Portal...';
    }

    try {
      const res = await fetch('/api/create-portal-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: savedSessionId || undefined,
          email: emailToUse || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data && data.portalUrl) {
        window.location.href = data.portalUrl;
        return;
      }
      if (stripePortalFeedback) {
        stripePortalFeedback.textContent =
          (data && data.error) || 'Unable to open Billing Portal right now.';
      }
    } catch (_) {
      if (stripePortalFeedback) {
        stripePortalFeedback.textContent = 'Unable to connect to Billing Portal right now.';
      }
    } finally {
      if (stripePortalSubmitBtn) {
        stripePortalSubmitBtn.disabled = false;
        stripePortalSubmitBtn.textContent = 'Open Billing Portal';
      }
    }
  }

  if (stripePortalForm) {
    stripePortalForm.addEventListener('submit', (e) => {
      e.preventDefault();
      launchStripeBillingPortal(stripePortalEmail ? stripePortalEmail.value : '');
    });
  }

  if (openStripePortalBtn) {
    openStripePortalBtn.addEventListener('click', () => {
      const fallbackEmail =
        (stripePortalEmail && stripePortalEmail.value.trim()) ||
        (state.subscriber && state.subscriber.email !== 'leader@azusanetwork.com'
          ? state.subscriber.email
          : '');
      launchStripeBillingPortal(fallbackEmail);
    });
  }

  // Optional Stripe Readiness Status Note on apply.html (never exposes keys)
  const stripeStatusNote = document.getElementById('stripeStatusNote');
  if (stripeStatusNote) {
    fetch('/api/stripe-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((status) => {
        if (!status) return;
        const span = stripeStatusNote.querySelector('span');
        if (!span) return;
        if (status.mode === 'live') {
          span.textContent = status.embeddedReady
            ? 'Live Stripe Embedded Checkout active — enter your card or bank account right on this page without leaving azusanetwork.com.'
            : 'Live Stripe Checkout active — your email from Step 2 will be pre-filled on Stripe’s encrypted payment page.';
        } else if (status.mode === 'test') {
          span.textContent = status.embeddedReady
            ? 'Stripe Test Mode (On-Page Embedded Checkout) active — test the full card form right here safely without charging a real card.'
            : 'Stripe Test Mode active — you can test the full credit card checkout flow safely without charging a real card.';
        }
      })
      .catch(() => {});
  }

  // Handle return from Application Page or Stripe Checkout (?checkout=success or ?checkout=canceled)
  try {
    const params = new URLSearchParams(window.location.search);
    const checkoutStatus = params.get('checkout');
    const returnedTier = params.get('tier');
    const returnedAppId = params.get('app_id');
    const returnedSessionId = params.get('session_id');
    if (returnedSessionId && returnedSessionId.startsWith('cs_')) {
      try {
        localStorage.setItem('azusa_stripe_session_id', returnedSessionId);
      } catch (_) {}
    }
    if (checkoutStatus === 'success') {
      unlockSite();
      setView('portal');
      if (returnedSessionId && returnedSessionId.startsWith('cs_')) {
        fetch('/api/member-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'session', sessionId: returnedSessionId }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && data.authenticated && data.profile) {
              applyAuthenticatedMember(data.profile, Boolean(data.needsPasswordSetup));
            }
          })
          .catch(() => {});
      } else {
        try {
          const savedProfileRaw = localStorage.getItem('azusa_subscriber_profile');
          if (savedProfileRaw) {
            applyAuthenticatedMember(JSON.parse(savedProfileRaw), true);
          }
        } catch (_) {}
      }
      showToast(
        `Application & payment confirmed${returnedAppId ? ` (${returnedAppId})` : ''}! Welcome to The Azusa Network.`
      );
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (checkoutStatus === 'canceled') {
      unlockSite();
      showToast('Checkout canceled. Your application was received and you can complete payment anytime.');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  } catch (_) {}
})();
