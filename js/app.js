/*
  DUKAPULSE authentication and dashboard V1.
*/

const SUPABASE_URL = "https://lkprnkuvepywmfnmtxqj.supabase.co";
const EMAIL_CONFIRMATION_RETURN = new URLSearchParams(window.location.search).get("email-confirmation") === "1";
const SUPABASE_ANON_KEY = "sb_publishable_25QiWzrD9BBoooeRDFpj4A_z0Hknzkj";

let supabaseClient = null;

if (SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase) {
  supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
}


async function getAdminAuthDiagnostic() {
  try {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) return "Session check failed.";

    const token = data?.session?.access_token;
    if (!token) return "No active session.";

    const part = token.split(".")[1];
    const payload = JSON.parse(
      atob(part.replace(/-/g, "+").replace(/_/g, "/"))
    );

    const authTime = Number(payload.auth_time || 0);
    const issuedAt = Number(payload.iat || 0);
    const now = Math.floor(Date.now() / 1000);

    return [
      `auth_time: ${authTime}`,
      `iat: ${issuedAt}`,
      `current_time: ${now}`,
      `authentication_age_seconds: ${authTime ? now - authTime : "unavailable"}`
    ].join(" | ");
  } catch {
    return "Could not read session timestamps.";
  }
}

// ======================================
// DUKAPULSE SMART OFFLINE EXPERIENCE
// ======================================

function isNetworkFailure(error) {
  const message = String(error?.message || error || "").toLowerCase();

  return !navigator.onLine ||
    /failed to fetch|networkerror|network error|load failed|fetch failed|connection.*(lost|reset|refused|timed out)|internet.*(unavailable|offline)/i.test(message);
}

function renderSalesLoadError(tableBody, countLabel, colSpan, error, retry) {
  if (!tableBody) return;

  const offline = isNetworkFailure(error);
  tableBody.replaceChildren();

  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = colSpan;
  cell.className = "table-empty dp-offline-cell";

  const panel = document.createElement("div");
  panel.className = "dp-offline-panel";

  const icon = document.createElement("div");
  icon.className = "dp-offline-icon";
  icon.textContent = "⌁";
  icon.setAttribute("aria-hidden", "true");

  const heading = document.createElement("h3");
  heading.textContent = offline
    ? "You're currently offline"
    : "We couldn't load your records";

  const description = document.createElement("p");
  description.textContent = offline
    ? "Your internet connection appears to be unavailable. Reconnect to continue viewing your latest sales records."
    : "Something interrupted the request. Please try again in a moment.";

  const note = document.createElement("p");
  note.className = "dp-offline-note";
  note.textContent = "Your existing saved business records remain in your account.";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "dp-offline-retry";
  button.textContent = "↻  Try again";
  button.addEventListener("click", () => {
    button.disabled = true;
    button.textContent = "Retrying...";
    retry();
  });

  panel.append(icon, heading, description, note, button);
  cell.appendChild(panel);
  row.appendChild(cell);
  tableBody.appendChild(row);

  if (countLabel) {
    countLabel.textContent = offline
      ? "Connection unavailable"
      : "Records could not be loaded";
  }
}

// Update visible sales tables when connectivity changes.
window.addEventListener("offline", () => {
  const history = document.getElementById("sales-history-view");

  if (history && !history.classList.contains("hidden")) {
    renderSalesLoadError(
      document.getElementById("full-sales-history-body"),
      document.getElementById("history-results-count"),
      6,
      new Error("Network unavailable"),
      loadFullSalesHistory
    );
  }

  const sales = document.getElementById("sales-view");

  if (sales && !sales.classList.contains("hidden")) {
    renderSalesLoadError(
      document.getElementById("sales-history-body"),
      document.getElementById("sales-history-count"),
      5,
      new Error("Network unavailable"),
      loadSalesHistory
    );
  }
});

window.addEventListener("online", () => {
  const history = document.getElementById("sales-history-view");
  const sales = document.getElementById("sales-view");

  if (history && !history.classList.contains("hidden")) {
    loadFullSalesHistory();
  }

  if (sales && !sales.classList.contains("hidden")) {
    loadSalesHistory();
  }
});

const views = ["login", "register", "forgot", "reset", "subscription", "verification"];

function showView(viewName) {
  views.forEach(name => {
    document.getElementById(`${name}-view`).classList.toggle(
      "hidden",
      name !== viewName
    );
  });
}

function showAuthScreen(viewName = "login") {
  document.querySelector(".auth-layout").classList.remove("hidden");
  document.getElementById("dashboard-view").classList.add("hidden");
  showView(viewName);
  window.finishDukaPulseLaunch?.();
}

let businessLoadUserId = null;
let businessLoadPromise = null;

async function getBusinessRecord(user) {
  if (businessLoadUserId === user.id && businessLoadPromise) {
    return businessLoadPromise;
  }

  businessLoadUserId = user.id;

  businessLoadPromise = (async () => {
    const { data, error } = await supabaseClient
      .from("businesses")
      .select("id, business_name, currency_code")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (error) throw error;

    if (data) return data;

    const businessName =
      user.user_metadata?.business_name ||
      user.email?.split("@")[0] ||
      "Business";

    const { data: created, error: insertError } =
      await supabaseClient
        .from("businesses")
        .insert({
          owner_id: user.id,
          business_name: businessName,
          currency_code: "KES"
        })
        .select("id, business_name, currency_code")
        .single();

    if (insertError) throw insertError;

    return created;
  })();

  try {
    return await businessLoadPromise;
  } catch (error) {
    businessLoadUserId = null;
    businessLoadPromise = null;
    throw error;
  }
}

function updateDashboardGreeting() {
  const greetingElement = document.getElementById("dashboard-greeting");
  if (!greetingElement) return;

  const hour = new Date().getHours();

  if (hour >= 5 && hour < 12) {
    greetingElement.textContent = "Good morning!";
  } else if (hour >= 12 && hour < 17) {
    greetingElement.textContent = "Good afternoon!";
  } else {
    greetingElement.textContent = "Good evening!";
  }
}

async function showDashboard(user) {
  const authLayout = document.querySelector(".auth-layout");
  const dashboard = document.getElementById("dashboard-view");
  const nameElement = document.getElementById("dashboard-business-name");
  const statusElement = document.getElementById("dashboard-business-status");

  currentUser = user;

  const isAdministratorAccount =
    String(user.email || "").trim().toLowerCase() ===
    DUKAPULSE_ADMIN_EMAIL;

  if (isAdministratorAccount && !adminFreshAuthentication) {
    currentBusinessRecord = null;
    authLayout.classList.remove("hidden");
    dashboard.classList.add("hidden");
    showView("login");

    const emailInput = document.getElementById("login-email");
    const passwordInput = document.getElementById("login-password");

    if (emailInput) {
      emailInput.value = user.email || "";
      emailInput.setAttribute("autocomplete", "off");
    }

    if (passwordInput) {
      passwordInput.value = "";
      passwordInput.setAttribute("autocomplete", "off");
    }

    showMessage(
      "login-message",
      "Administrator sign-in required. Enter your email and password to continue."
    );

    window.finishDukaPulseLaunch?.();
    return;
  }

  authLayout.classList.remove("hidden");
  dashboard.classList.add("hidden");
  showView("login");
  showMessage("login-message", "Checking your business access...");

  try {
    const business = await getBusinessRecord(user);
    currentBusinessRecord = business;

    if (!isAdministratorAccount) {
      const hasAccess = await checkSubscriptionAccess(business);

      if (!hasAccess) {
        await showSubscriptionScreen(user, business);
        return;
      }
    }

    updateDashboardGreeting();
    nameElement.textContent = business.business_name;
    statusElement.textContent =
      "Manage your business with clarity and confidence.";

    authLayout.classList.add("hidden");
    dashboard.classList.remove("hidden");
    window.dispatchEvent(new Event("dukapulse:business-ready"));
    syncAdminDashboardAccess();
    window.finishDukaPulseLaunch?.();

    loadProducts();
    loadDashboardAnalytics();
  } catch (error) {
    console.error("Business or subscription check failed:", error);
    showAuthScreen("login");
    showMessage(
      "login-message",
      "We could not verify your business access. Please check your internet connection and try again."
    );
  }
}

function showMessage(id, message) {
  document.getElementById(id).textContent = message;
}

let currentUser = null;
let currentBusinessRecord = null;

// Administrator must authenticate again after every page reload.
let adminFreshAuthentication = false;

const DUKAPULSE_ADMIN_EMAIL = "mithamocharles420@gmail.com";

// ======================================
// DUKAPULSE_SUBSCRIPTION_GATE_V1
// ======================================

async function checkSubscriptionAccess(business) {
  const { data, error } = await supabaseClient
    .from("subscriptions")
    .select("status, trial_ends_at, current_period_end")
    .eq("business_id", business.id)
    .maybeSingle();

  if (error) throw error;
  if (!data) return false;

  const now = Date.now();

  if (
    data.status === "trialing" &&
    data.trial_ends_at &&
    new Date(data.trial_ends_at).getTime() > now
  ) {
    return true;
  }

  if (
    data.status === "active" &&
    data.current_period_end &&
    new Date(data.current_period_end).getTime() > now
  ) {
    return true;
  }

  return false;
}

async function showSubscriptionScreen(user, business) {
  const authLayout = document.querySelector(".auth-layout");
  const dashboard = document.getElementById("dashboard-view");

  currentUser = user;
  currentBusinessRecord = business;

  dashboard.classList.add("hidden");
  authLayout.classList.remove("hidden");
  showView("subscription");

  const trialOption = document.getElementById("subscription-trial-option");
  const trialButton = document.getElementById("start-trial-button");
  const paymentInput = document.getElementById("subscription-transaction-code");
  const paymentButton = document.getElementById("submit-subscription-payment");
  const returnButton = document.getElementById("subscription-return-button");

  trialButton.disabled = true;
  paymentInput.disabled = false;
  paymentButton.disabled = false;
  returnButton.hidden = true;

  if (trialOption) trialOption.hidden = false;

  showMessage(
    "subscription-status-message",
    "Checking your subscription status..."
  );
  showMessage("subscription-payment-message", "");

  const { data: subscription, error: subscriptionError } = await supabaseClient
    .from("subscriptions")
    .select("status, trial_ends_at, current_period_end")
    .eq("business_id", business.id)
    .maybeSingle();

  if (subscriptionError) {
    console.error("Subscription status check failed:", subscriptionError);
    trialButton.disabled = true;
    paymentInput.disabled = true;
    paymentButton.disabled = true;
    showMessage(
      "subscription-status-message",
      "We could not verify your subscription. Please refresh and try again."
    );
    window.finishDukaPulseLaunch?.();
    return;
  }

  const now = Date.now();
  const trialActive = subscription?.status === "trialing" &&
    subscription.trial_ends_at &&
    new Date(subscription.trial_ends_at).getTime() > now;

  const paidActive = subscription?.status === "active" &&
    subscription.current_period_end &&
    new Date(subscription.current_period_end).getTime() > now;

  const dateText = value => new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date(value));

  if (subscription) {
    if (trialOption) trialOption.hidden = true;
    trialButton.disabled = true;
  } else {
    trialButton.disabled = false;
  }

  if (trialActive) {
    showMessage(
      "subscription-status-message",
      "Your free trial is active until " + dateText(subscription.trial_ends_at) +
      ". You can pay now to arrange your next 30-day subscription."
    );
    returnButton.hidden = false;
  } else if (paidActive) {
    showMessage(
      "subscription-status-message",
      "Your paid subscription is active until " +
      dateText(subscription.current_period_end) +
      ". You can submit an early renewal payment."
    );
    returnButton.hidden = false;
  } else if (subscription) {
    showMessage(
      "subscription-status-message",
      "Your trial or subscription has expired. Submit your KSh 500 M-PESA payment to restore access after receipt verification."
    );
  } else {
    showMessage(
      "subscription-status-message",
      "Your business has no registered subscription. You can start your seven-day free trial or subscribe now."
    );
  }

  const { data: pendingPayment, error: pendingError } = await supabaseClient
    .from("subscription_payments")
    .select("id, submitted_at")
    .eq("business_id", business.id)
    .eq("status", "pending")
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (pendingError) {
    console.error("Pending payment check failed:", pendingError);
    paymentInput.disabled = true;
    paymentButton.disabled = true;
    trialButton.disabled = true;

    if (trialOption) {
      trialOption.hidden = true;
    }

    showMessage(
      "subscription-status-message",
      "We could not verify your payment status. Starting a trial or submitting another payment is temporarily unavailable. Please refresh and try again."
    );
    window.finishDukaPulseLaunch?.();
    return;
  }

  if (pendingPayment) {
    paymentInput.disabled = true;
    paymentButton.disabled = true;
    trialButton.disabled = true;

    if (!subscription && trialOption) {
      trialOption.hidden = true;
    }

    showMessage(
      "subscription-payment-message",
      "Your payment is awaiting administrator review. Please do not submit another payment."
    );
  }

  window.finishDukaPulseLaunch?.();
}

// Return to the dashboard only after the normal access check succeeds.
document.getElementById("subscription-return-button")?.addEventListener("click", async () => {
  if (currentUser) await showDashboard(currentUser);
});

// Start the one-time seven-day trial through the protected database RPC.
document.getElementById("start-trial-button").addEventListener("click", async () => {
  if (!currentUser || !currentBusinessRecord || !supabaseClient) return;

  const button = document.getElementById("start-trial-button");
  button.disabled = true;
  showMessage("subscription-status-message", "Activating your seven-day trial...");

  try {
    const { error } = await supabaseClient.rpc("start_subscription_trial", {
      p_business_id: currentBusinessRecord.id
    });

    if (error) throw error;

    await showDashboard(currentUser);
  } catch (error) {
    console.error("Trial activation failed:", error);
    showMessage(
      "subscription-status-message",
      error.message?.toLowerCase().includes("already")
        ? "A trial or subscription has already been registered for this business. Please submit a subscription payment if access has expired."
        : "We could not activate the trial. Please try again or contact support."
    );
    button.disabled = false;
  }
});

// Submit an M-PESA payment report for administrator verification.
document.getElementById("subscription-payment-form").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser || !currentBusinessRecord || !supabaseClient) return;

  const input = document.getElementById("subscription-transaction-code");
  const button = document.getElementById("submit-subscription-payment");
  const transactionCode = input.value.trim().toUpperCase();

  if (!/^[A-Z0-9]{5,32}$/.test(transactionCode)) {
    showMessage(
      "subscription-payment-message",
      "Enter a valid M-PESA transaction code (5–32 letters or numbers)."
    );
    return;
  }

  button.disabled = true;
  showMessage(
    "subscription-payment-message",
    "Submitting your payment report for administrator review..."
  );

  let paymentSubmitted = false;

  try {
    const { data, error } = await supabaseClient.rpc(
      "verify_and_submit_subscription_payment",
      {
        p_business_id: currentBusinessRecord.id,
        p_transaction_code: transactionCode
      }
    );

    if (error) throw error;

    if (!data || data.success !== true || data.status !== "pending") {
      throw new Error("Your payment report could not be submitted for review.");
    }

    paymentSubmitted = true;
    input.value = "";
    input.disabled = true;

    showMessage(
      "subscription-payment-message",
      "Payment report submitted successfully. Your KSh 500 payment is awaiting administrator verification. Your subscription will activate after approval."
    );
  } catch (error) {
    console.error("M-PESA payment report submission failed:", error);

    let message = error.message || "Payment submission failed. Please try again.";

    if (error.code === "23505") {
      message = "This M-PESA transaction code has already been submitted.";
    }

    showMessage("subscription-payment-message", message);
  } finally {
    button.disabled = paymentSubmitted;
    input.disabled = paymentSubmitted;
  }
});

// Subscription screen sign-out.
document.getElementById("subscription-logout-button").addEventListener("click", async () => {
  if (!supabaseClient) return;

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    showMessage("subscription-status-message", "Could not sign out. Please try again.");
    console.error("Subscription sign-out failed:", error);
  } else {
    currentUser = null;
    currentBusinessRecord = null;
    showAuthScreen("login");
  }
});

// Retrieve every matching Supabase row in stable, manageable pages.
async function fetchAllRows(makeQuery, pageSize = 1000) {
  const rows = [];
  let offset = 0;

  while (true) {
    const { data, error } = await makeQuery()
      .range(offset, offset + pageSize - 1);

    if (error) throw error;

    const page = data || [];
    rows.push(...page);

    if (page.length < pageSize) break;
    offset += pageSize;
  }

  return rows;
}

// Retrieve sale items without oversized ID filters or response pages.
async function fetchSaleItemsInBatches(saleIds, selectFields) {
  const items = [];

  for (let i = 0; i < saleIds.length; i += 100) {
    const batchIds = saleIds.slice(i, i + 100);

    const batch = await fetchAllRows(() => supabaseClient
      .from("sale_items")
      .select(selectFields)
      .in("sale_id", batchIds)
      .order("id", { ascending: true }));

    items.push(...batch);
  }

  return items;
}



// =========================================================
// DUKAPULSE ADMINISTRATOR SUBSCRIPTION DASHBOARD
// Data is supplied by the protected Supabase RPC.
// =========================================================

let adminSubscriptionRows = [];
let adminSubscriptionClock = null;

function adminSubscriptionDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-KE", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function adminSubscriptionExpiry(row) {
  return row.subscription_expires_at ||
    (row.subscription_status === "trialing"
      ? row.trial_ends_at
      : row.current_period_end) ||
    row.trial_ends_at ||
    row.current_period_end ||
    null;
}

function adminSubscriptionState(row, now = Date.now()) {
  if (!row.subscription_id) return "none";

  const expiry = adminSubscriptionExpiry(row);
  const expiryTime = expiry ? new Date(expiry).getTime() : NaN;

  if (Number.isFinite(expiryTime) && expiryTime <= now) {
    return "expired";
  }

  if (row.subscription_status === "trialing") return "trial";
  if (row.subscription_status === "active") return "active";
  if (row.subscription_status === "expired") return "expired";

  return "other";
}

function adminSubscriptionRemaining(value, now = Date.now()) {
  if (!value) return "No expiry recorded";

  const expiry = new Date(value).getTime();
  if (!Number.isFinite(expiry)) return "Invalid expiry date";

  const difference = expiry - now;
  if (difference <= 0) return "Expired";

  const hours = Math.ceil(difference / 3600000);
  if (hours < 24) return `${hours} hours left`;

  const days = Math.ceil(difference / 86400000);
  return `${days} days left`;
}

function adminSubscriptionCell(value) {
  const cell = document.createElement("td");
  cell.textContent = value || "—";
  return cell;
}

function renderAdminSubscriptionDashboard() {
  const body = document.getElementById("admin-subscription-table-body");
  if (!body) return;

  const now = Date.now();
  const rows = adminSubscriptionRows.map(row => ({
    row,
    state: adminSubscriptionState(row, now),
    expiry: adminSubscriptionExpiry(row)
  }));

  const expiring = rows.filter(item => {
    if (item.state !== "active" && item.state !== "trial") return false;
    if (!item.expiry) return false;

    const time = new Date(item.expiry).getTime();
    return time > now && time <= now + 3 * 86400000;
  });

  const counts = {
    active: rows.filter(item => item.state === "active").length,
    trial: rows.filter(item => item.state === "trial").length,
    expired: rows.filter(item => item.state === "expired").length
  };

  document.getElementById("admin-total-businesses").textContent =
    String(rows.length);
  document.getElementById("admin-active-subscriptions").textContent =
    String(counts.active);
  document.getElementById("admin-trial-subscriptions").textContent =
    String(counts.trial);
  document.getElementById("admin-expired-subscriptions").textContent =
    String(counts.expired);
  document.getElementById("admin-expiring-subscriptions").textContent =
    String(expiring.length);

  const search = (
    document.getElementById("admin-subscription-search")?.value || ""
  ).trim().toLowerCase();

  const filter =
    document.getElementById("admin-subscription-filter")?.value || "all";

  const filtered = rows.filter(item => {
    const row = item.row;
    const searchable = [
      row.business_name,
      row.owner_email
    ].join(" ").toLowerCase();

    if (search && !searchable.includes(search)) return false;

    if (filter === "expiring") {
      return expiring.some(entry => entry.row.business_id === row.business_id);
    }

    if (filter !== "all" && item.state !== filter) return false;
    return true;
  });

  filtered.sort((a, b) => {
    const aTime = a.expiry ? new Date(a.expiry).getTime() : Infinity;
    const bTime = b.expiry ? new Date(b.expiry).getTime() : Infinity;
    return aTime - bTime;
  });

  body.replaceChildren();

  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No matching business subscription records.";
    tr.appendChild(td);
    body.appendChild(tr);
    return;
  }

  filtered.forEach(item => {
    const row = item.row;
    const tr = document.createElement("tr");

    const statusLabels = {
      active: "ACTIVE",
      trial: "FREE TRIAL",
      expired: "EXPIRED",
      none: "NO SUBSCRIPTION",
      other: String(row.subscription_status || "UNKNOWN").toUpperCase()
    };

    tr.append(
      adminSubscriptionCell(row.business_name || "Unnamed business"),
      adminSubscriptionCell(row.owner_email || "Email unavailable")
    );

    const statusCell = document.createElement("td");
    const status = document.createElement("span");
    status.className = `admin-subscription-status status-${item.state}`;
    status.textContent = statusLabels[item.state] || "UNKNOWN";
    statusCell.appendChild(status);
    tr.appendChild(statusCell);

    const startDate = row.subscription_status === "trialing"
      ? row.trial_started_at
      : row.current_period_start;

    tr.append(
      adminSubscriptionCell(adminSubscriptionDate(
        startDate || row.business_created_at
      )),
      adminSubscriptionCell(adminSubscriptionDate(item.expiry)),
      adminSubscriptionCell(
        item.state === "none"
          ? "Not subscribed"
          : adminSubscriptionRemaining(item.expiry, now)
      )
    );

    body.appendChild(tr);
  });
}

async function loadAdminSubscriptionOverview() {
  if (!isDukaPulseAdministrator() || !supabaseClient) return;

  const message = document.getElementById("admin-subscription-message");
  if (!message) return;

  message.textContent = "Loading business subscriptions...";

  try {
    const { data, error } = await supabaseClient.rpc(
      "admin_list_subscription_overview"
    );

    if (error) throw error;

    adminSubscriptionRows = data || [];
    renderAdminSubscriptionDashboard();

    try {
      const paymentResult = await supabaseClient.rpc(
        "admin_list_subscription_payments"
      );

      if (paymentResult.error) throw paymentResult.error;

      const pendingCount = (paymentResult.data || []).filter(
        payment => payment.status === "pending"
      ).length;

      document.getElementById("admin-pending-subscriptions").textContent =
        String(pendingCount);
    } catch (paymentError) {
      console.error("Admin pending payment count failed:", paymentError);
      document.getElementById("admin-pending-subscriptions").textContent = "—";
    }

    message.textContent =
      `Subscription register updated. ${adminSubscriptionRows.length} business account(s) found.`;

    if (!adminSubscriptionClock) {
      adminSubscriptionClock = window.setInterval(
        renderAdminSubscriptionDashboard,
        60000
      );
    }
  } catch (error) {
    console.error("Admin subscription dashboard failed:", error);
    const authDiagnostic = await getAdminAuthDiagnostic();
    message.textContent =
      (error.message || "Could not load subscription records.") +
      "\nSession diagnostic: " + authDiagnostic;
  }
}

document.getElementById("admin-subscription-refresh")?.addEventListener(
  "click",
  loadAdminSubscriptionOverview
);

document.getElementById("admin-subscription-search")?.addEventListener(
  "input",
  renderAdminSubscriptionDashboard
);

document.getElementById("admin-subscription-filter")?.addEventListener(
  "change",
  renderAdminSubscriptionDashboard
);

document.getElementById("admin-open-payment-reviews")?.addEventListener(
  "click",
  () => document.getElementById("settings-menu-button")?.click()
);

function syncAdminDashboardAccess() {
  const adminLink = document.getElementById("admin-dashboard-nav-link");
  if (adminLink) {
    adminLink.hidden = !isDukaPulseAdministrator();
  }
}

function showWorkspaceSection(sectionId) {
  if (
    sectionId === "admin-dashboard-view" &&
    !isDukaPulseAdministrator()
  ) {
    sectionId = "dashboard-home";
  }

  document.querySelectorAll(".workspace-section").forEach(section => {
    section.classList.toggle("hidden", section.id !== sectionId);
  });

  document.querySelectorAll(".dashboard-nav .nav-link").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.section === sectionId
    );
  });

  if (sectionId === "inventory-view") loadProducts();
  if (sectionId === "inventory-intelligence-view") loadInventoryIntelligence();
  if (sectionId === "sales-view") loadSalesWorkspace();
  if (sectionId === "sales-history-view") loadFullSalesHistory();
  if (sectionId === "expenses-view") loadExpenses();
  if (sectionId === "reports-view") loadReports();
  if (sectionId === "debtors-view") loadDebtors();
  if (sectionId === "documents-view") loadInvoiceWorkspace();
  if (sectionId === "admin-dashboard-view") loadAdminSubscriptionOverview();
}

document.querySelectorAll("[data-section]").forEach(button => {
  button.addEventListener("click", () => {
    showWorkspaceSection(button.dataset.section);
  });
});


/* DUKAPULSE RIGHT-SIDE SETTINGS DRAWER */
const settingsMenuButton = document.getElementById("settings-menu-button");
const settingsView = document.getElementById("settings-view");
const closeSettingsDrawerButton = document.getElementById("close-settings-drawer");


function buildSettingsAccordion() {
  const cards = settingsView.querySelectorAll(".settings-card");

  cards.forEach((card, index) => {
    const heading = Array.from(card.children).find(child =>
      child.classList.contains("settings-card-heading")
    );

    if (!heading) return;

    const icon = heading.querySelector(".settings-card-icon");
    const title = heading.querySelector("h2");
    const description = heading.querySelector("p");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "settings-accordion-trigger";
    trigger.setAttribute("aria-expanded", "false");

    const panel = document.createElement("div");
    panel.className = "settings-accordion-content";
    panel.id = `${card.id || `settings-${index}`}-content`;
    panel.hidden = true;

    trigger.setAttribute("aria-controls", panel.id);

    if (icon) {
      const iconCopy = icon.cloneNode(true);
      iconCopy.setAttribute("aria-hidden", "true");
      trigger.appendChild(iconCopy);
    }

    const label = document.createElement("span");
    label.className = "settings-accordion-label";

    const titleText = document.createElement("strong");
    titleText.textContent = title?.textContent.trim() || "Settings";

    const descriptionText = document.createElement("small");
    descriptionText.textContent = description?.textContent.trim() || "";

    label.append(titleText, descriptionText);

    const arrow = document.createElement("span");
    arrow.className = "settings-accordion-arrow";
    arrow.textContent = "⌄";
    arrow.setAttribute("aria-hidden", "true");

    trigger.append(label, arrow);

    let node = heading.nextSibling;
    while (node) {
      const next = node.nextSibling;
      panel.appendChild(node);
      node = next;
    }

    heading.remove();
    card.prepend(trigger);
    card.appendChild(panel);
    card.classList.add("settings-accordion-item");

    trigger.addEventListener("click", () => {
      const opening = panel.hidden;

      settingsView.querySelectorAll(".settings-accordion-item").forEach(other => {
        if (other === card) return;

        const otherPanel = other.querySelector(".settings-accordion-content");
        const otherTrigger = other.querySelector(".settings-accordion-trigger");

        if (otherPanel) otherPanel.hidden = true;
        if (otherTrigger) otherTrigger.setAttribute("aria-expanded", "false");
      });

      panel.hidden = !opening;
      trigger.setAttribute("aria-expanded", String(opening));
    });
  });
}

buildSettingsAccordion();



function isDukaPulseAdministrator() {
  return (
    adminFreshAuthentication &&
    (currentUser?.email || "").trim().toLowerCase() ===
      DUKAPULSE_ADMIN_EMAIL
  );
}

function adminPaymentElement(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

function formatAdminPaymentDate(value) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-KE", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function renderAdminPaymentList(container, payments, pending) {
  container.replaceChildren();

  if (!payments.length) {
    container.appendChild(adminPaymentElement(
      "p",
      "settings-help",
      pending
        ? "There are no pending payments."
        : "No reviewed payments yet."
    ));
    return;
  }

  payments.forEach(payment => {
    const card = adminPaymentElement("article", "admin-payment-item");
    const heading = adminPaymentElement("div", "admin-payment-item-heading");

    heading.append(
      adminPaymentElement("strong", "admin-payment-business",
        payment.business_name || "Unnamed business"),
      adminPaymentElement("span", "admin-payment-status",
        (payment.status || "unknown").toUpperCase())
    );

    card.appendChild(heading);

    const details = [
      ["Customer", payment.owner_email || "Email unavailable"],
      ["Amount", "KSh " + Number(payment.amount || 0).toLocaleString("en-KE")],
      ["M-PESA code", payment.transaction_code || "—"],
      ["Submitted", formatAdminPaymentDate(payment.submitted_at)]
    ];

    if (!pending) {
      details.push(["Reviewed", formatAdminPaymentDate(payment.reviewed_at)]);
    }

    details.forEach(([label, value]) => {
      const line = adminPaymentElement("p", "admin-payment-detail");
      line.append(
        adminPaymentElement("span", "", label + ": "),
        adminPaymentElement("strong", "", value)
      );
      card.appendChild(line);
    });

    if (pending) {
      const verification = adminPaymentElement("form", "admin-payment-verification");

      const codeLabel = adminPaymentElement("label", "", "Submitted M-PESA code");
      const codeInput = document.createElement("input");
      codeInput.type = "text";
      codeInput.value = payment.transaction_code || "";
      codeInput.readOnly = true;
      codeInput.autocomplete = "off";
      verification.append(codeLabel, codeInput);

      const phoneLabel = adminPaymentElement("label", "", "Sender phone (optional)");
      const phoneInput = document.createElement("input");
      phoneInput.type = "tel";
      phoneInput.placeholder = "e.g. 07XXXXXXXX";
      phoneInput.autocomplete = "off";
      verification.append(phoneLabel, phoneInput);

      const dateLabel = adminPaymentElement("label", "", "M-PESA transaction date and time (optional)");
      const dateInput = document.createElement("input");
      dateInput.type = "datetime-local";
      verification.append(dateLabel, dateInput);

      const actions = adminPaymentElement("div", "admin-payment-verification-actions");

      const approve = adminPaymentElement(
        "button", "admin-payment-approve", "Approve verified payment"
      );
      approve.type = "submit";

      const reject = adminPaymentElement(
        "button", "admin-payment-reject", "Reject payment"
      );
      reject.type = "button";
      reject.addEventListener("click", () => {
        reviewAdminPayment(payment, "rejected");
      });

      actions.append(approve, reject);
      verification.appendChild(actions);

      verification.addEventListener("submit", async event => {
        event.preventDefault();

        if (!isDukaPulseAdministrator() || !supabaseClient) {
          alert("Administrator access is required.");
          return;
        }

        if (!window.confirm(
          "Confirm that you have checked the actual M-PESA confirmation and verified code " +
          payment.transaction_code + " for KSh 500?"
        )) return;

        let transactionAt = null;

        if (dateInput.value) {
          const parsedDate = new Date(dateInput.value);
          if (Number.isNaN(parsedDate.getTime())) {
            document.getElementById("admin-payment-message").textContent =
              "Enter a valid M-PESA transaction date.";
            return;
          }
          transactionAt = parsedDate.toISOString();
        }

        approve.disabled = true;
        reject.disabled = true;

        const message = document.getElementById("admin-payment-message");
        message.textContent = "Verifying and approving the M-PESA payment...";

        try {
          const { data, error } = await supabaseClient.rpc(
            "admin_approve_subscription_payment",
            {
              p_payment_id: payment.id,
              p_receipt_code: payment.transaction_code,
              p_sender_phone: phoneInput.value.trim() || null,
              p_transaction_at: transactionAt
            }
          );

          if (error) throw error;
          if (!data || data.success !== true || data.status !== "approved") {
            throw new Error("The payment could not be approved.");
          }

          message.textContent =
            "Payment approved successfully. The 30-day subscription has been activated.";
          await loadAdminSubscriptionPayments();
        } catch (error) {
          console.error("Payment approval failed:", error);
          message.textContent =
            error.message || "Payment approval failed. Please try again.";
          approve.disabled = false;
          reject.disabled = false;
        }
      });

      card.appendChild(verification);
    }

    container.appendChild(card);
  });
}

function renderAdminNotificationList(container, notifications) {
  container.replaceChildren();

  const unread = notifications.filter(item => !item.read_at).length;
  const count = document.getElementById("admin-notification-count");

  if (count) {
    count.textContent = unread + " unread";
  }

  if (!notifications.length) {
    container.appendChild(adminPaymentElement(
      "p", "settings-help", "No payment notifications yet."
    ));
    return;
  }

  notifications.forEach(notification => {
    const card = adminPaymentElement(
      "article",
      "admin-notification-item" + (notification.read_at ? "" : " is-unread")
    );

    card.appendChild(adminPaymentElement(
      "strong", "", notification.title || "Subscription payment notification"
    ));

    card.appendChild(adminPaymentElement(
      "p", "", notification.message || "A customer submitted a payment report."
    ));

    card.appendChild(adminPaymentElement(
      "p",
      "admin-notification-meta",
      (notification.business_name || "Unnamed business") +
      " · " + (notification.transaction_code || "Code unavailable") +
      " · " + formatAdminPaymentDate(notification.created_at)
    ));

    if (!notification.read_at) {
      const markRead = adminPaymentElement(
        "button", "admin-notification-read", "Mark as read"
      );
      markRead.type = "button";

      markRead.addEventListener("click", async () => {
        if (!isDukaPulseAdministrator() || !supabaseClient) return;

        markRead.disabled = true;

        try {
          const { data, error } = await supabaseClient.rpc(
            "admin_mark_subscription_notification_read",
            { p_notification_id: notification.id }
          );

          if (error) throw error;
          if (data !== true) {
            throw new Error("Notification could not be marked as read.");
          }

          await loadAdminSubscriptionNotifications();
        } catch (error) {
          console.error("Notification update failed:", error);
          document.getElementById("admin-payment-message").textContent =
            error.message || "Could not update notification.";
          markRead.disabled = false;
        }
      });

      card.appendChild(markRead);
    } else {
      card.appendChild(adminPaymentElement(
        "span", "admin-notification-meta", "Read"
      ));
    }

    container.appendChild(card);
  });
}

async function loadAdminSubscriptionNotifications() {
  if (!isDukaPulseAdministrator() || !supabaseClient) return;

  const container = document.getElementById("admin-notification-list");
  if (!container) return;

  try {
    const { data, error } = await supabaseClient.rpc(
      "admin_list_subscription_notifications"
    );

    if (error) throw error;

    renderAdminNotificationList(container, data || []);
  } catch (error) {
    console.error("Admin notification loading failed:", error);
    container.replaceChildren(adminPaymentElement(
      "p",
      "settings-help",
      error.message || "Could not load payment notifications."
    ));
  }
}

async function loadAdminSubscriptionPayments() {
  if (!isDukaPulseAdministrator() || !supabaseClient) return;

  const message = document.getElementById("admin-payment-message");
  const pendingContainer = document.getElementById("admin-pending-payments");
  const reviewedContainer = document.getElementById("admin-reviewed-payments");
  const count = document.getElementById("admin-pending-count");

  if (!message || !pendingContainer || !reviewedContainer || !count) return;

  message.textContent = "Loading subscription payments...";

  try {
    const { data, error } = await supabaseClient.rpc(
      "admin_list_subscription_payments"
    );

    if (error) throw error;

    const payments = data || [];
    const pending = payments.filter(item => item.status === "pending");
    const reviewed = payments.filter(item =>
      item.status === "approved" || item.status === "rejected"
    );

    count.textContent = String(pending.length);
    renderAdminPaymentList(pendingContainer, pending, true);
    renderAdminPaymentList(reviewedContainer, reviewed, false);

    message.textContent = "Payment records refreshed successfully.";
  } catch (error) {
    console.error("Admin payment loading failed:", error);
    message.textContent =
      error.message || "Could not load subscription payments.";
  }

  await loadAdminSubscriptionNotifications();
}

async function reviewAdminPayment(payment, decision) {
  if (!isDukaPulseAdministrator() || !supabaseClient) {
    alert("Administrator access is required.");
    return;
  }

  if (decision !== "rejected") return;

  if (!window.confirm(
    "Are you sure you want to reject this KSh " +
    Number(payment.amount || 0) +
    " payment for " +
    (payment.business_name || "this business") +
    "?"
  )) return;

  const message = document.getElementById("admin-payment-message");
  message.textContent = "Processing payment rejection...";

  try {
    const { data, error } = await supabaseClient.rpc(
      "admin_reject_subscription_payment",
      { p_payment_id: payment.id }
    );

    if (error) throw error;
    if (!data || data.success !== true || data.status !== "rejected") {
      throw new Error("Payment could not be rejected. It may already have been reviewed.");
    }

    message.textContent = "Payment rejected successfully.";
    await loadAdminSubscriptionPayments();
  } catch (error) {
    console.error("Payment rejection failed:", error);
    message.textContent = error.message || "Payment rejection failed.";
  }
}

document.getElementById("admin-payment-refresh")?.addEventListener(
  "click",
  loadAdminSubscriptionPayments
);

document.getElementById("admin-notification-refresh")?.addEventListener(
  "click",
  loadAdminSubscriptionNotifications
);

function openSettingsDrawer() {
  const adminCard = document.getElementById("settings-admin-payments");
  if (adminCard) {
    adminCard.hidden = !isDukaPulseAdministrator();
  }

  if (isDukaPulseAdministrator()) {
    const adminTrigger = adminCard?.querySelector(".settings-accordion-trigger");
    const adminPanel = adminCard?.querySelector(".settings-accordion-content");

    if (adminTrigger && adminPanel) {
      adminPanel.hidden = false;
      adminTrigger.setAttribute("aria-expanded", "true");
    }

    loadAdminSubscriptionPayments();
  }


  const nameInput = document.getElementById("settings-business-name");
  const message = document.getElementById("settings-business-message");
  const cashierNameInput = document.getElementById("settings-cashier-name");
  const cashierMessage = document.getElementById("settings-cashier-message");

  nameInput.value = currentBusinessRecord?.business_name || "";
  message.textContent = "";

  if (cashierNameInput) {
    cashierNameInput.value = currentUser?.user_metadata?.full_name || "";
  }
  if (cashierMessage) cashierMessage.textContent = "";

  settingsView.classList.remove("hidden");
  settingsView.classList.add("settings-drawer-open");
  document.body.classList.add("settings-drawer-active");
  settingsMenuButton.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
  history.pushState({ dukapulseSettings: true }, "");
}

function closeSettingsDrawer(updateHistory = true) {
  if (!settingsView.classList.contains("settings-drawer-open")) return;

  settingsView.classList.remove("settings-drawer-open");
  document.body.classList.remove("settings-drawer-active");
  settingsMenuButton.setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";

  window.setTimeout(() => {
    if (!settingsView.classList.contains("settings-drawer-open")) {
      settingsView.classList.add("hidden");
    }
  }, 320);

  if (updateHistory && history.state?.dukapulseSettings) {
    history.back();
  }
}

document.getElementById("settings-open-subscription-button")?.addEventListener("click", async () => {
  if (!currentUser || !currentBusinessRecord) return;

  closeSettingsDrawer();
  await showSubscriptionScreen(currentUser, currentBusinessRecord);
});

settingsMenuButton.addEventListener("click", openSettingsDrawer);
closeSettingsDrawerButton.addEventListener("click", () => closeSettingsDrawer());

settingsView.addEventListener("click", event => {
  if (event.target === settingsView) closeSettingsDrawer();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeSettingsDrawer();
});

window.addEventListener("popstate", () => {
  if (settingsView.classList.contains("settings-drawer-open")) {
    closeSettingsDrawer(false);
  }
});

/* BUSINESS NAME SETTINGS */
document.getElementById("settings-business-form").addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    const nameInput = document.getElementById("settings-business-name");
    const saveButton = document.getElementById("save-business-name");
    const message = document.getElementById("settings-business-message");

    const newName = nameInput.value.trim();

    if (!newName) {
      message.textContent = "Please enter your business name.";
      return;
    }

    if (!currentBusinessRecord || !currentUser || !supabaseClient) {
      message.textContent = "Your business profile is not ready. Please try again.";
      return;
    }

    if (newName === currentBusinessRecord.business_name) {
      message.textContent = "Your business name is already up to date.";
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    message.textContent = "Updating your business profile...";

    try {
      const { data, error } = await supabaseClient
        .from("businesses")
        .update({ business_name: newName })
        .eq("id", currentBusinessRecord.id)
        .eq("owner_id", currentUser.id)
        .select("id, business_name, currency_code")
        .single();

      if (error) throw error;

      currentBusinessRecord = data;
      businessLoadPromise = Promise.resolve(data);

      const dashboardName = document.getElementById("dashboard-business-name");
      if (dashboardName) dashboardName.textContent = data.business_name;

      nameInput.value = data.business_name;
      message.textContent = "Business name updated successfully.";
    } catch (error) {
      console.error("Business name update failed:", error);
      message.textContent = error.message || "Could not update your business name.";
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Save business name";
    }
  }
);

/* CASHIER PROFILE SETTINGS */
document.getElementById("settings-cashier-form").addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    const nameInput = document.getElementById("settings-cashier-name");
    const saveButton = document.getElementById("save-cashier-name");
    const message = document.getElementById("settings-cashier-message");
    const fullName = nameInput.value.trim();

    if (!fullName || fullName.length > 100) {
      message.textContent = "Please enter your full name (maximum 100 characters).";
      return;
    }

    if (!currentUser || !supabaseClient) {
      message.textContent = "Your account is not ready. Please refresh and try again.";
      return;
    }

    if (fullName === (currentUser.user_metadata?.full_name || "").trim()) {
      message.textContent = "Your cashier name is already up to date.";
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    message.textContent = "Updating your cashier profile...";

    try {
      const { data, error } = await supabaseClient.auth.updateUser({
        data: { full_name: fullName }
      });

      if (error) throw error;

      if (data.user) currentUser = data.user;

      nameInput.value = currentUser.user_metadata?.full_name || fullName;
      message.textContent = "Cashier name updated successfully. It will appear on future receipts.";
    } catch (error) {
      console.error("Cashier name update failed:", error);
      message.textContent = error.message || "Could not update your cashier name.";
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Save cashier name";
    }
  }
);

document.getElementById("show-product-form").addEventListener("click", () => {
  document.getElementById("product-form").classList.remove("hidden");
  document.getElementById("product-name").focus();
});

document.getElementById("cancel-product-form").addEventListener("click", () => {
  document.getElementById("product-form").reset();
  document.getElementById("product-form").classList.add("hidden");
  showMessage("product-message", "");
});

function formatKES(amount) {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 2
  }).format(Number(amount) || 0);
}

function addTableCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value;
  row.appendChild(cell);
}


function addTapToRevealDelete(row, recordLabel, deleteHandler, restockHandler = null) {
  const actionCell = document.createElement("td");
  actionCell.className = "record-action-cell";

  if (restockHandler) {
    const restockButton = document.createElement("button");
    restockButton.type = "button";
    restockButton.className = "record-restock-button";
    restockButton.textContent = "＋ Restock";
    restockButton.addEventListener("click", event => {
      event.stopPropagation();
      restockHandler();
    });
    actionCell.appendChild(restockButton);
  }

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "record-delete-button";
  deleteButton.innerHTML = '<span aria-hidden="true">🗑</span>';
  deleteButton.setAttribute("aria-label", `Delete ${recordLabel}`);
  deleteButton.title = "Delete";

  actionCell.appendChild(deleteButton);
  row.appendChild(actionCell);

  row.addEventListener("click", event => {
    if (event.target.closest("button, a, input")) return;

    const wasVisible = row.classList.contains("record-delete-visible");

    document.querySelectorAll(".record-delete-visible")
      .forEach(item => item.classList.remove("record-delete-visible"));

    if (!wasVisible) {
      row.classList.add("record-delete-visible");
    }
  });

  deleteButton.addEventListener("click", async event => {
    event.stopPropagation();

    if (!window.confirm(
      `Permanently delete this ${recordLabel}? This action cannot be undone.`
    )) return;

    deleteButton.disabled = true;
    deleteButton.textContent = "…";

    try {
      await deleteHandler();
    } catch (error) {
      window.alert(error.message || "Could not delete this record.");
      deleteButton.disabled = false;
      deleteButton.innerHTML = '<span aria-hidden="true">🗑</span>';
    }
  });
}

async function deleteProductRecord(product) {
  const { error } = await supabaseClient
    .from("products")
    .delete()
    .eq("id", product.id)
    .eq("business_id", currentBusinessRecord.id);

  if (error) throw error;

  await loadProducts();
  await loadDashboardAnalytics();
  showMessage("inventory-message", "Product deleted successfully.");
}

async function deleteSaleRecord(sale) {
  const { data, error } = await supabaseClient.rpc(
    "delete_sale_and_restore_stock",
    { p_sale_id: sale.id }
  );

  if (error) throw error;

  await loadProducts();
  await loadSaleProducts();
  await loadSalesHistory();
  await loadDashboardAnalytics();

  showMessage(
    "sales-message",
    `Sale deleted. Stock restored for ${data.restored_products} product record(s).`
  );
}

async function deleteExpenseRecord(expense) {
  const { error } = await supabaseClient
    .from("expenses")
    .delete()
    .eq("id", expense.id)
    .eq("business_id", currentBusinessRecord.id);

  if (error) throw error;

  await loadExpenses();
  await loadDashboardAnalytics();
  showMessage("expense-message", "Expense deleted successfully.");
}

let inventoryProducts = [];

async function loadProducts() {
  const tableBody = document.getElementById("inventory-table-body");
  const countLabel = document.getElementById("inventory-count");
  const stockCount = document.getElementById("dashboard-stock-count");
  const stockCaption = document.getElementById("dashboard-stock-caption");

  if (!currentBusinessRecord || !supabaseClient) return;

  tableBody.replaceChildren();
  const loadingRow = document.createElement("tr");
  const loadingCell = document.createElement("td");
  loadingCell.colSpan = 7;
  loadingCell.className = "table-empty";
  loadingCell.textContent = "Loading your inventory...";
  loadingRow.appendChild(loadingCell);
  tableBody.appendChild(loadingRow);

  const { data, error } = await supabaseClient
    .from("products")
    .select("id, product_name, category, cost_price, selling_price, quantity, low_stock_threshold")
    .eq("business_id", currentBusinessRecord.id)
    .order("created_at", { ascending: false });

  tableBody.replaceChildren();

  if (error) {
    countLabel.textContent = "Could not load products.";
    stockCount.textContent = "—";
    stockCaption.textContent = "Inventory unavailable";
    showMessage("inventory-message", error.message);
    return;
  }

  const products = data || [];
  inventoryProducts = products;

  const productSelect = document.getElementById("restock-product");
  if (productSelect) {
    const previousSelection = productSelect.value;
    productSelect.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choose a product";
    productSelect.appendChild(placeholder);

    products.forEach(product => {
      const option = document.createElement("option");
      option.value = product.id;
      option.textContent = product.product_name;
      productSelect.appendChild(option);
    });

    if (products.some(product => product.id === previousSelection)) {
      productSelect.value = previousSelection;
    }
  }

  countLabel.textContent = `${products.length} product${products.length === 1 ? "" : "s"}`;
  stockCount.textContent = products.length;
  stockCaption.textContent = "Products in your inventory";

  if (products.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "table-empty";
    cell.textContent = "No products yet. Select Add Product to get started.";
    row.appendChild(cell);
    tableBody.appendChild(row);
    return;
  }

  products.forEach(product => {
    const row = document.createElement("tr");
    addTableCell(row, product.product_name);
    addTableCell(row, product.category || "Uncategorised");
    addTableCell(row, formatKES(product.cost_price));
    addTableCell(row, formatKES(product.selling_price));
    addTableCell(row, product.quantity);

    const statusCell = document.createElement("td");
    const status = document.createElement("span");
    status.className = "stock-status";

    if (Number(product.quantity) <= Number(product.low_stock_threshold)) {
      status.classList.add("low");
      status.textContent = "Low stock";
    } else {
      status.classList.add("available");
      status.textContent = "In stock";
    }

    statusCell.appendChild(status);
    row.appendChild(statusCell);

    addTapToRevealDelete(
      row,
      `product "${product.product_name}"`,
      () => deleteProductRecord(product),
      () => openRestockForm(product.id)
    );

    tableBody.appendChild(row);
  });

  showMessage("inventory-message", "");
}


function updateRestockProductPreview() {
  const productId = document.getElementById("restock-product").value;
  const product = inventoryProducts.find(item => item.id === productId);
  document.getElementById("restock-current-stock").value =
    product ? `${product.quantity} units currently available` : "Select a product";
}

function updateRestockTotal() {
  const quantity = Number(document.getElementById("restock-quantity").value);
  const unitCost = Number(document.getElementById("restock-unit-cost").value);
  const total = quantity > 0 && unitCost >= 0 ? quantity * unitCost : 0;
  document.getElementById("restock-total").textContent = formatKES(total);
}

function openRestockForm(productId = "") {
  const form = document.getElementById("restock-form");
  form.classList.remove("hidden");

  document.getElementById("product-form").classList.add("hidden");
  document.getElementById("restock-product").value = productId;

  const dateInput = document.getElementById("restock-date");
  if (!dateInput.value) {
    const now = new Date();
    const localDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");
    dateInput.value = localDate;
  }

  updateRestockProductPreview();
  updateRestockTotal();
  showMessage("restock-message", "");
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

document.getElementById("restock-product").addEventListener("change", updateRestockProductPreview);
document.getElementById("restock-quantity").addEventListener("input", updateRestockTotal);
document.getElementById("restock-unit-cost").addEventListener("input", updateRestockTotal);

document.getElementById("cancel-restock").addEventListener("click", () => {
  document.getElementById("restock-form").reset();
  document.getElementById("restock-form").classList.add("hidden");
  document.getElementById("restock-current-stock").value = "Select a product";
  updateRestockTotal();
  showMessage("restock-message", "");
});

document.getElementById("restock-form").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentBusinessRecord || !currentUser || !supabaseClient) {
    showMessage("restock-message", "Your business connection is not ready. Please refresh.");
    return;
  }

  const productId = document.getElementById("restock-product").value;
  const product = inventoryProducts.find(item => item.id === productId);
  const quantity = Number(document.getElementById("restock-quantity").value);
  const unitCost = Number(document.getElementById("restock-unit-cost").value);
  const supplier = document.getElementById("restock-supplier").value.trim();
  const purchaseDate = document.getElementById("restock-date").value;
  const saveButton = document.getElementById("restock-submit");

  if (!product) {
    showMessage("restock-message", "Please select an existing product.");
    return;
  }

  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    showMessage("restock-message", "Enter a whole number of units greater than zero.");
    return;
  }

  if (!Number.isFinite(unitCost) || unitCost < 0) {
    showMessage("restock-message", "Enter a valid purchase cost per unit.");
    return;
  }

  if (!purchaseDate) {
    showMessage("restock-message", "Please select the purchase date.");
    return;
  }

  saveButton.disabled = true;
  showMessage("restock-message", "Recording stock purchase...");

  try {
    const purchasedAt = new Date(`${purchaseDate}T12:00:00`).toISOString();

    const { data, error } = await supabaseClient.rpc("record_stock_purchase", {
      p_business_id: currentBusinessRecord.id,
      p_product_id: product.id,
      p_quantity: quantity,
      p_unit_cost_price: unitCost,
      p_supplier: supplier || null,
      p_purchased_at: purchasedAt
    });

    if (error) throw error;

    if (!data || data.success !== true) {
      throw new Error(data?.message || "The stock purchase could not be confirmed.");
    }

    const newQuantity = data.new_quantity !== undefined
      ? data.new_quantity
      : "updated";

    document.getElementById("restock-form").reset();
    document.getElementById("restock-form").classList.add("hidden");
    document.getElementById("restock-current-stock").value = "Select a product";
    updateRestockTotal();

    const refreshResults = await Promise.allSettled([
      loadProducts(),
      loadExpenses(),
      loadDashboardAnalytics()
    ]);

    const refreshFailed = refreshResults.some(result => result.status === "rejected");

    let successMessage =
      `${product.product_name}: ${quantity} units added successfully. ` +
      `New stock: ${newQuantity}. Purchase recorded: ${formatKES(quantity * unitCost)}.`;

    if (refreshFailed) {
      successMessage += " Some screen data could not refresh. Please reload the page.";
      console.warn("Stock was saved, but one or more screens failed to refresh:", refreshResults);
    }

    showMessage("inventory-message", successMessage);

  } catch (error) {
    showMessage("restock-message", error.message || "Could not record the stock purchase.");
    console.error("Stock restock failed:", error);
  } finally {
    saveButton.disabled = false;
  }
});

document.getElementById("product-form").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentBusinessRecord || !currentUser || !supabaseClient) {
    showMessage("product-message", "Your business connection is not ready. Please refresh.");
    return;
  }

  const saveButton = event.submitter;
  if (saveButton) saveButton.disabled = true;

  showMessage("product-message", "Saving product...");

  const product = {
    business_id: currentBusinessRecord.id,
    product_name: document.getElementById("product-name").value.trim(),
    category: document.getElementById("product-category").value.trim() || null,
    sku: document.getElementById("product-sku").value.trim() || null,
    size: document.getElementById("product-size").value.trim() || null,
    color: document.getElementById("product-color").value.trim() || null,
    cost_price: Number(document.getElementById("product-cost").value),
    selling_price: Number(document.getElementById("product-selling").value),
    quantity: Number(document.getElementById("product-quantity").value),
    low_stock_threshold: Number(document.getElementById("product-threshold").value)
  };

  try {
    const { error } = await supabaseClient
      .from("products")
      .insert(product);

    if (error) throw error;

    document.getElementById("product-form").reset();
    document.getElementById("product-form").classList.add("hidden");
    showMessage("product-message", "Product saved successfully.");

    await loadProducts();
  } catch (error) {
    showMessage("product-message", error.message || "Could not save product.");
    console.error("Product save failed:", error);
  } finally {
    if (saveButton) saveButton.disabled = false;
  }
});

document.querySelectorAll("[data-view]").forEach(button => {
  button.addEventListener("click", () => {
    showAuthScreen(button.dataset.view);
  });
});

document.querySelectorAll("[data-toggle]").forEach(button => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.toggle);
    const visible = input.type === "text";

    input.type = visible ? "password" : "text";
    button.textContent = visible ? "Show" : "Hide";
  });
});

// LOGIN
document.getElementById("login-form").addEventListener("submit", async event => {
  event.preventDefault();

  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;

  if (!supabaseClient) {
    showMessage("login-message", "Supabase is not connected.");
    return;
  }

  showMessage("login-message", "Signing in...");

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    // Never retain the entered password in the form.
    document.getElementById("login-password").value = "";

    // A new successful password login unlocks only the administrator account.
    adminFreshAuthentication = Boolean(
      !error &&
      data?.user &&
      String(data.user.email || "").trim().toLowerCase() ===
        DUKAPULSE_ADMIN_EMAIL
    );

    if (error) {
      showMessage("login-message", error.message);
      return;
    }

    if (data.session && data.user) {
      showDashboard(data.user);
    } else {
      showMessage(
        "login-message",
        "Login completed, but no session was returned. Please try again."
      );
    }
  } catch (error) {
    showMessage("login-message", "Login failed. Please try again.");
    console.error(error);
  }
});

// REGISTRATION
document.getElementById("register-form").addEventListener("submit", async event => {
  event.preventDefault();

  const fullName = document.getElementById("register-full-name").value.trim();
  const businessName = document.getElementById("business-name").value.trim();
  const email = document.getElementById("register-email").value.trim();
  const password = document.getElementById("register-password").value;

  if (!fullName || fullName.length > 100) {
    showMessage("register-message", "Please enter your full name (maximum 100 characters).");
    return;
  }

  if (!supabaseClient) {
    showMessage("register-message", "Supabase is not connected.");
    return;
  }

  const registerMessage = document.getElementById("register-message");
  registerMessage.classList.remove("confirmation-success");
  showMessage("register-message", "Creating your account...");

  try {
    const { error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}${window.location.pathname}?email-confirmation=1`,
        data: {
          full_name: fullName,
          business_name: businessName
        }
      }
    });

    if (error) {
      showMessage("register-message", error.message);
    } else {
      registerMessage.replaceChildren();

      const heading = document.createElement("strong");
      heading.className = "confirmation-heading";
      heading.textContent = "CHECK YOUR EMAIL!";

      const instruction = document.createElement("span");
      instruction.className = "confirmation-instruction";
      instruction.textContent = "Click the confirmation link to activate your account.";

      registerMessage.append(heading, instruction);
      registerMessage.classList.add("confirmation-success");
    }
  } catch (error) {
    showMessage("register-message", "Registration failed. Please try again.");
    console.error(error);
  }
});

// PASSWORD RECOVERY
document.getElementById("forgot-form").addEventListener("submit", async event => {
  event.preventDefault();

  const email = document.getElementById("forgot-email").value.trim();

  if (!supabaseClient) {
    showMessage("forgot-message", "Supabase is not connected.");
    return;
  }

  try {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      });

    showMessage(
      "forgot-message",
      error
        ? error.message
        : "If this email is registered, a reset link will be sent."
    );
  } catch (error) {
    showMessage("forgot-message", "Password reset request failed.");
    console.error(error);
  }
});

// PASSWORD RECOVERY
document.getElementById("reset-form").addEventListener("submit", async event => {
  event.preventDefault();

  const password = document.getElementById("new-password").value;
  const confirmation = document.getElementById("confirm-password").value;

  if (password.length < 8) {
    showMessage("reset-message", "Password must contain at least 8 characters.");
    return;
  }

  if (password !== confirmation) {
    showMessage("reset-message", "The passwords do not match.");
    return;
  }

  showMessage("reset-message", "Updating your password...");

  try {
    const { data, error } = await supabaseClient.auth.updateUser({
      password
    });

    if (error) {
      showMessage("reset-message", error.message);
      return;
    }

    document.getElementById("reset-form").reset();

    showMessage("reset-message", "Password updated successfully.");

    if (data.user) {
      showDashboard(data.user);
      document.getElementById("dashboard-business-status").textContent =
        "Your password was updated successfully.";
    }
  } catch (error) {
    showMessage("reset-message", "Password update failed. Please try again.");
    console.error("Password update failed:", error);
  }
});

// LOGOUT
document.getElementById("logout-button").addEventListener("click", async () => {
  if (!supabaseClient) return;

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    alert("Could not log out. Please try again.");
    console.error(error);
  } else {
    showAuthScreen("login");
    showMessage("login-message", "You have been signed out.");
  }
});

// RESTORE SESSION AND LISTEN FOR AUTH CHANGES
let passwordRecoveryMode = false;
let verifiedEmailSession = false;

const verificationContinueButton = document.getElementById("verification-continue-button");
const verificationMark = document.getElementById("verification-mark");
const verificationResendPanel = document.getElementById("verification-resend-panel");
const verificationResendButton = document.getElementById("verification-resend-button");
const verificationResendEmail = document.getElementById("verification-resend-email");

function setVerificationState(state) {
  const icons = {
    pending: `<svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 5 39 11v11c0 10-6.5 17-15 21C15.5 39 9 32 9 22V11L24 5Z"/>
      <path class="verification-symbol" d="M24 15v11"/>
      <circle class="verification-symbol" cx="24" cy="32" r="1"/>
    </svg>`,
    success: `<svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 5 39 11v11c0 10-6.5 17-15 21C15.5 39 9 32 9 22V11L24 5Z"/>
      <path class="verification-symbol" d="m15 24 6 6 12-13"/>
    </svg>`,
    error: `<svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 5 39 11v11c0 10-6.5 17-15 21C15.5 39 9 32 9 22V11L24 5Z"/>
      <path class="verification-symbol" d="M24 15v12"/>
      <circle class="verification-symbol" cx="24" cy="32" r="1"/>
    </svg>`
  };

  verificationMark.className = `verification-mark verification-${state}`;
  verificationMark.innerHTML = `<span class="verification-mark-inner">${icons[state]}</span>`;
  verificationMark.setAttribute("aria-label",
    state === "success" ? "Email verified successfully" :
    state === "error" ? "Email verification failed" :
    "Checking verification status"
  );

  verificationResendPanel.classList.toggle("hidden", state !== "error");
  verificationContinueButton.textContent =
    state === "success" ? "Continue to Sign In →" : "Back to Sign In →";
}



verificationResendButton.addEventListener("click", async () => {
  const email = verificationResendEmail.value.trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showMessage("verification-resend-message", "Please enter a valid registration email address.");
    return;
  }

  if (!supabaseClient || !navigator.onLine) {
    showMessage("verification-resend-message",
      "Please check your internet connection and try again.");
    return;
  }

  verificationResendButton.disabled = true;
  verificationResendButton.textContent = "Sending confirmation email...";

  try {
    const { error } = await supabaseClient.auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo: `${window.location.origin}${window.location.pathname}?email-confirmation=1`
      }
    });

    if (error) {
      showMessage("verification-resend-message",
        error.message || "Could not resend the confirmation email.");
    } else {
      showMessage("verification-resend-message",
        "Confirmation request submitted. Check your inbox and spam folder.");
    }
  } catch (error) {
    console.error("Confirmation resend failed:", error);
    showMessage("verification-resend-message",
      "Unable to send the email. Please try again.");
  } finally {
    verificationResendButton.disabled = false;
    verificationResendButton.innerHTML =
      'Resend Confirmation Email <span>→</span>';
  }
});

verificationContinueButton.addEventListener("click", async () => {
  const wasVerified = verifiedEmailSession;

  if (wasVerified && supabaseClient) {
    verificationContinueButton.disabled = true;

    try {
      const { error } = await supabaseClient.auth.signOut();

      if (error) {
        showMessage("verification-message", "Your email is verified, but sign-out failed. Please try again.");
        verificationContinueButton.disabled = false;
        return;
      }
    } catch (error) {
      console.error("Verification sign-out failed:", error);
      showMessage("verification-message", "Could not continue safely. Please try again.");
      verificationContinueButton.disabled = false;
      return;
    }
  }

  verifiedEmailSession = false;
  showAuthScreen("login");

  showMessage(
    "login-message",
    wasVerified
      ? "Your email verification is complete. Please sign in."
      : "Your email has not been verified. Request a new confirmation email before signing in."
  );
});

if (supabaseClient) {
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      passwordRecoveryMode = true;
      showAuthScreen("reset");
      showMessage("reset-message", "Enter and confirm your new password.");
      return;
    }

    if (event === "SIGNED_OUT") {
      passwordRecoveryMode = false;
      adminFreshAuthentication = false;
      currentUser = null;
      currentBusinessRecord = null;
      showAuthScreen("login");
    }
  });

  supabaseClient.auth.getSession().then(({ data, error }) => {
    if (EMAIL_CONFIRMATION_RETURN) {
      // Supabase has now had the opportunity to process the confirmation callback.
      window.history.replaceState({}, document.title, window.location.pathname);

      const user = data?.session?.user;
      const title = document.getElementById("verification-title");
      const description = document.getElementById("verification-description");

      if (!error && user?.email_confirmed_at) {
        verifiedEmailSession = true;
        setVerificationState("success");
        title.textContent = "Email Verified Successfully";
        description.textContent = "Your DUKAPULSE account email has been confirmed.";
        showMessage("verification-message", `Verified email: ${user.email || "your account"}`);
      } else {
        verifiedEmailSession = false;
        setVerificationState("error");
        title.textContent = "Verification Could Not Be Completed";
        description.textContent = "This confirmation link may have expired or is invalid. Please request a new confirmation email.";
        showMessage("verification-message", "Your email has not been verified through this link.");
        if (error) console.error("Email confirmation session error:", error.message);
      }

      showAuthScreen("verification");
      return;
    }

    if (error) {
      console.error("Session check failed:", error.message);
      showAuthScreen("login");
      return;
    }

    if (passwordRecoveryMode) {
      showAuthScreen("reset");
    } else if (data.session?.user) {
      showDashboard(data.session.user);
    } else {
      showAuthScreen("login");
    }
  });
} else {
  showAuthScreen("login");
}

// ======================================
// DUKAPULSE SALES MANAGEMENT V1
// ======================================

let availableSaleProducts = [];
let saleCart = [];

async function loadSalesWorkspace() {
  await loadSaleProducts();
  await loadSalesHistory();
}

async function loadSaleProducts() {
  const select = document.getElementById("sale-product");
  const addButton = document.getElementById("add-sale-item");

  if (!currentBusinessRecord || !supabaseClient) return;

  select.replaceChildren();

  const loadingOption = document.createElement("option");
  loadingOption.value = "";
  loadingOption.textContent = "Loading products...";
  select.appendChild(loadingOption);
  addButton.disabled = true;

  const { data, error } = await supabaseClient
    .from("products")
    .select("id, product_name, selling_price, quantity")
    .eq("business_id", currentBusinessRecord.id)
    .order("product_name", { ascending: true });

  if (error) {
    select.replaceChildren();
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Could not load products";
    select.appendChild(option);
    showMessage("sales-message", error.message);
    return;
  }

  availableSaleProducts = data || [];

  select.replaceChildren();

  const firstOption = document.createElement("option");
  firstOption.value = "";
  firstOption.textContent = "Choose a product";
  select.appendChild(firstOption);

  availableSaleProducts.forEach(product => {
    const option = document.createElement("option");
    option.value = product.id;

    option.textContent =
      `${product.product_name} — ${formatKES(product.selling_price)} ` +
      `(Stock: ${product.quantity})`;

    option.disabled = Number(product.quantity) <= 0;
    select.appendChild(option);
  });

  addButton.disabled = availableSaleProducts.every(
    product => Number(product.quantity) <= 0
  );

  if (availableSaleProducts.length === 0) {
    showMessage("sales-message", "Add products to your inventory before recording sales.");
  } else {
    showMessage("sales-message", "");
  }
}

function renderSalesCart() {
  const body = document.getElementById("sales-cart-body");
  const totalElement = document.getElementById("sale-total");

  body.replaceChildren();

  if (saleCart.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "table-empty";
    cell.textContent = "No products added yet.";
    row.appendChild(cell);
    body.appendChild(row);
  }

  let total = 0;

  saleCart.forEach(item => {
    const product = availableSaleProducts.find(
      product => product.id === item.product_id
    );

    if (!product) return;

    const subtotal = Number(product.selling_price) * item.quantity;
    total += subtotal;

    const row = document.createElement("tr");

    addTableCell(row, product.product_name);
    addTableCell(row, formatKES(product.selling_price));
    addTableCell(row, item.quantity);
    addTableCell(row, formatKES(subtotal));

    const actionCell = document.createElement("td");
    const removeButton = document.createElement("button");

    removeButton.type = "button";
    removeButton.className = "sales-remove-button";
    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", () => {
      saleCart = saleCart.filter(
        cartItem => cartItem.product_id !== item.product_id
      );
      renderSalesCart();
    });

    actionCell.appendChild(removeButton);
    row.appendChild(actionCell);
    body.appendChild(row);
  });

  totalElement.textContent = formatKES(total);

  if (typeof updateCashPaymentPreview === "function") {
    updateCashPaymentPreview();
  }
}

document.getElementById("add-sale-item").addEventListener("click", () => {
  const productId = document.getElementById("sale-product").value;
  const quantity = Number(document.getElementById("sale-quantity").value);

  const product = availableSaleProducts.find(
    item => item.id === productId
  );

  if (!product) {
    showMessage("sales-message", "Please select a product.");
    return;
  }

  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    showMessage("sales-message", "Enter a valid quantity.");
    return;
  }

  const existing = saleCart.find(
    item => item.product_id === productId
  );

  const alreadyAdded = existing ? existing.quantity : 0;

  if (alreadyAdded + quantity > Number(product.quantity)) {
    showMessage(
      "sales-message",
      `Only ${product.quantity - alreadyAdded} more unit(s) available for ${product.product_name}.`
    );
    return;
  }

  if (existing) {
    existing.quantity += quantity;
  } else {
    saleCart.push({
      product_id: productId,
      quantity
    });
  }

  document.getElementById("sale-quantity").value = 1;
  document.getElementById("sale-product").value = "";

  showMessage("sales-message", "");
  renderSalesCart();
});


/* DUKAPULSE SMART RECEIPTS V1 */

function closeSaleReceipt() {
  document.querySelector(".receipt-modal")?.remove();
}

async function openSaleReceipt(saleId) {
  if (!currentBusinessRecord || !supabaseClient) return;

  closeSaleReceipt();

  const modal = document.createElement("div");
  modal.className = "receipt-modal";
  modal.innerHTML = `
    <div class="receipt-dialog" role="dialog" aria-modal="true"
         aria-label="Sales receipt">
      <div class="receipt-actions">
        <button type="button" class="receipt-close" data-receipt-close>Close</button>
        <button type="button" class="receipt-whatsapp" data-receipt-whatsapp disabled>
          Share on WhatsApp
        </button>
        <button type="button" class="receipt-print" data-receipt-print disabled>
          Print / Save PDF
        </button>
        <label class="receipt-width-control">
          Paper size
          <select data-receipt-width aria-label="Receipt paper size">
            <option value="58">58mm thermal</option>
            <option value="80" selected>80mm thermal</option>
            <option value="a4">A4 / PDF</option>
          </select>
        </label>
      </div>

      <p class="receipt-loading" data-receipt-loading>Loading saved receipt...</p>
      <p class="receipt-error" data-receipt-error hidden></p>

      <article class="receipt-paper" data-receipt-paper hidden>
        <div class="receipt-brand">
          <strong>DUKAPULSE</strong>
          <span>SMART BUSINESS MANAGEMENT</span>
          <span>--------------------------------</span>
        </div>

        <h2 data-receipt-business></h2>
        <p class="receipt-thanks">SALES RECEIPT</p>

        <div class="receipt-meta">
          <div>
            <span>Receipt reference</span>
            <strong data-receipt-number></strong>
          </div>
          <div>
            <span>Date and time</span>
            <strong data-receipt-date></strong>
          </div>
        </div>

        <div class="receipt-customer" data-receipt-customer hidden>
          <div>
            <span>Customer</span>
            <strong data-receipt-customer-name></strong>
          </div>
          <div data-receipt-customer-phone-row hidden>
            <span>Phone</span>
            <strong data-receipt-customer-phone></strong>
          </div>
        </div>

        <table class="receipt-items">
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Price</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody data-receipt-items></tbody>
        </table>

        <div class="receipt-item-count">
          TOTAL ITEMS: <strong data-receipt-item-count>0</strong>
        </div>

        <div class="receipt-total">
          <span>TOTAL</span>
          <strong data-receipt-total></strong>
        </div>

        <div class="receipt-settlement">
          <div data-receipt-cash-row hidden>
            <span>Cash received</span>
            <strong data-receipt-cash></strong>
          </div>
          <div data-receipt-change-row hidden>
            <span>Change given</span>
            <strong data-receipt-change></strong>
          </div>
          <div data-receipt-balance-row hidden>
            <span>Balance due</span>
            <strong data-receipt-balance></strong>
          </div>
          <div data-receipt-cashier-row hidden>
            <span>Cashier</span>
            <strong data-receipt-cashier></strong>
          </div>
        </div>

        <div class="receipt-payment">
          <span>Payment method</span>
          <strong data-receipt-payment></strong>
        </div>

        <p class="receipt-footer">
          Thank you for shopping with us.
        </p>
        <p class="receipt-powered">Powered by DUKAPULSE</p>
      </article>
    </div>
  `;

  document.body.appendChild(modal);

  const closeButton = modal.querySelector("[data-receipt-close]");
  const printButton = modal.querySelector("[data-receipt-print]");
  const shareButton = modal.querySelector("[data-receipt-whatsapp]");
  const widthSelect = modal.querySelector("[data-receipt-width]");
  const receiptPaper = modal.querySelector("[data-receipt-paper]");

  widthSelect.addEventListener("change", () => {
    receiptPaper.dataset.paperWidth = widthSelect.value;
  });

  receiptPaper.dataset.paperWidth = widthSelect.value;

  closeButton.addEventListener("click", closeSaleReceipt);

  modal.addEventListener("click", event => {
    if (event.target === modal) closeSaleReceipt();
  });

  printButton.addEventListener("click", () => {
    const selectedWidth = widthSelect.value;
    receiptPaper.dataset.paperWidth = selectedWidth;
    receiptPaper.style.setProperty(
      "--receipt-print-width",
      selectedWidth === "a4" ? "190mm" : `${selectedWidth}mm`
    );

    const pageRule = selectedWidth === "a4"
      ? "@page { size: A4; margin: 10mm; }"
      : "@page { size: auto; margin: 0; }";

    const printStyle = document.createElement("style");
    printStyle.dataset.receiptPrintStyle = "true";
    printStyle.textContent = `@media print { ${pageRule} }`;
    document.head.appendChild(printStyle);

    const cleanupPrintStyle = () => {
      printStyle.remove();
      window.removeEventListener("afterprint", cleanupPrintStyle);
    };

    window.addEventListener("afterprint", cleanupPrintStyle, { once: true });
    window.print();
  });

  try {
    const { data: sale, error: saleError } = await supabaseClient
      .from("sales")
      .select("id, total_amount, payment_method, sold_at, customer_name, customer_phone, cash_received, change_given, balance_due, cashier_name")
      .eq("id", saleId)
      .eq("business_id", currentBusinessRecord.id)
      .single();

    if (saleError) throw saleError;

    const { data: items, error: itemsError } = await supabaseClient
      .from("sale_items")
      .select("id, sale_id, product_name, quantity, unit_selling_price, line_total")
      .eq("sale_id", sale.id)
      .order("id", { ascending: true });

    if (itemsError) throw itemsError;

    const receiptNumber = String(sale.id).slice(0, 8).toUpperCase();
    const businessName = currentBusinessRecord.business_name || "Business";
    const saleDate = new Date(sale.sold_at).toLocaleString("en-KE", {
      dateStyle: "medium",
      timeStyle: "short"
    });

    modal.querySelector("[data-receipt-business]").textContent = businessName;
    modal.querySelector("[data-receipt-number]").textContent = receiptNumber;
    modal.querySelector("[data-receipt-date]").textContent = saleDate;
    modal.querySelector("[data-receipt-total]").textContent =
      formatKES(sale.total_amount);
    modal.querySelector("[data-receipt-payment]").textContent =
      sale.payment_method || "Not specified";

    const cashReceived = sale.cash_received === null ||
      sale.cash_received === undefined
      ? null
      : Number(sale.cash_received);
    const changeGiven = Number(sale.change_given || 0);
    const balanceDue = Number(sale.balance_due || 0);
    const cashierName = (sale.cashier_name || "").trim();

    if (cashReceived !== null && Number.isFinite(cashReceived)) {
      modal.querySelector("[data-receipt-cash-row]").hidden = false;
      modal.querySelector("[data-receipt-cash]").textContent =
        formatKES(cashReceived);
    }

    if (changeGiven > 0) {
      modal.querySelector("[data-receipt-change-row]").hidden = false;
      modal.querySelector("[data-receipt-change]").textContent =
        formatKES(changeGiven);
    }

    if (balanceDue > 0) {
      modal.querySelector("[data-receipt-balance-row]").hidden = false;
      modal.querySelector("[data-receipt-balance]").textContent =
        formatKES(balanceDue);
    }

    if (cashierName) {
      modal.querySelector("[data-receipt-cashier-row]").hidden = false;
      modal.querySelector("[data-receipt-cashier]").textContent =
        cashierName;
    }

    const customerName = (sale.customer_name || "").trim();
    const customerPhone = (sale.customer_phone || "").trim();
    const customerSection = modal.querySelector("[data-receipt-customer]");

    if (customerName || customerPhone) {
      customerSection.hidden = false;
      modal.querySelector("[data-receipt-customer-name]").textContent =
        customerName || "Not provided";

      const phoneRow =
        modal.querySelector("[data-receipt-customer-phone-row]");
      phoneRow.hidden = !customerPhone;

      if (customerPhone) {
        modal.querySelector("[data-receipt-customer-phone]").textContent =
          customerPhone;
      }
    }

    const itemsBody = modal.querySelector("[data-receipt-items]");
    itemsBody.replaceChildren();

    (items || []).forEach(item => {
      const row = document.createElement("tr");

      const name = document.createElement("td");
      name.textContent = item.product_name || "Product";

      const quantity = document.createElement("td");
      quantity.textContent = String(item.quantity);

      const price = document.createElement("td");
      price.textContent = formatKES(item.unit_selling_price);

      const amount = document.createElement("td");
      amount.textContent = formatKES(item.line_total);

      row.append(name, quantity, price, amount);
      itemsBody.appendChild(row);
    });

    const totalItems = (items || []).reduce(
      (sum, item) => sum + Number(item.quantity || 0),
      0
    );

    modal.querySelector("[data-receipt-item-count]").textContent =
      String(totalItems);

    const receiptText = [
      businessName,
      "SALES RECEIPT",
      `Receipt: ${receiptNumber}`,
      `Date: ${saleDate}`,
      ...(customerName ? [`Customer: ${customerName}`] : []),
      ...(customerPhone ? [`Phone: ${customerPhone}`] : []),
      "",
      ...(items || []).map(item =>
        `${item.product_name || "Product"} x ${item.quantity} - ${formatKES(item.line_total)}`
      ),
      "",
      `TOTAL ITEMS: ${totalItems}`,
      `TOTAL: ${formatKES(sale.total_amount)}`,
      ...(cashReceived !== null && Number.isFinite(cashReceived)
        ? [`Cash received: ${formatKES(cashReceived)}`]
        : []),
      ...(changeGiven > 0
        ? [`Change given: ${formatKES(changeGiven)}`]
        : []),
      ...(balanceDue > 0
        ? [`Balance due: ${formatKES(balanceDue)}`]
        : []),
      `Payment: ${sale.payment_method || "Not specified"}`,
      ...(cashierName ? [`Cashier: ${cashierName}`] : []),
      "",
      "Thank you for shopping with us."
    ].join("\n");

    shareButton.disabled = false;
    shareButton.addEventListener("click", () => {
      const url = "https://wa.me/?text=" + encodeURIComponent(receiptText);
      window.open(url, "_blank", "noopener,noreferrer");
    });

    printButton.disabled = false;
    modal.querySelector("[data-receipt-loading]").hidden = true;
    modal.querySelector("[data-receipt-paper]").hidden = false;

  } catch (error) {
    modal.querySelector("[data-receipt-loading]").hidden = true;
    const errorElement = modal.querySelector("[data-receipt-error]");
    errorElement.textContent =
      error.message || "Could not load this receipt.";
    errorElement.hidden = false;
    console.error("Receipt loading failed:", error);
  }
}

async function loadSalesHistory() {
  const body = document.getElementById("sales-history-body");
  const count = document.getElementById("sales-history-count");

  if (!currentBusinessRecord || !supabaseClient) return;

  if (!navigator.onLine) {
    renderSalesLoadError(
      body, count, 5, new Error("Network unavailable"),
      loadSalesHistory
    );
    return;
  }

  body.replaceChildren();

  const loadingRow = document.createElement("tr");
  const loadingCell = document.createElement("td");
  loadingCell.colSpan = 5;
  loadingCell.className = "table-empty";
  loadingCell.textContent = "Loading sales...";
  loadingRow.appendChild(loadingCell);
  body.appendChild(loadingRow);

  let result;

  try {
    result = await supabaseClient
      .from("sales")
      .select("id, total_amount, payment_method, sold_at")
      .eq("business_id", currentBusinessRecord.id)
      .order("sold_at", { ascending: false })
      .limit(20);
  } catch (error) {
    renderSalesLoadError(body, count, 5, error, loadSalesHistory);
    return;
  }

  const { data, error } = result;

  body.replaceChildren();

  if (error) {
    renderSalesLoadError(body, count, 5, error, loadSalesHistory);
    return;
  }

  const sales = data || [];
  count.textContent = `${sales.length} recent transaction${sales.length === 1 ? "" : "s"}`;

  if (sales.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "table-empty";
    cell.textContent = "No sales recorded yet.";
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  sales.forEach(sale => {
    const row = document.createElement("tr");

    const date = new Date(sale.sold_at).toLocaleString("en-KE", {
      dateStyle: "medium",
      timeStyle: "short"
    });

    addTableCell(row, date);
    addTableCell(row, formatKES(sale.total_amount));
    addTableCell(row, sale.payment_method);

    const receiptCell = document.createElement("td");
    const receiptButton = document.createElement("button");
    receiptButton.type = "button";
    receiptButton.className = "sales-receipt-button";
    receiptButton.textContent = "Generate Receipt";
    receiptButton.addEventListener("click", () => openSaleReceipt(sale.id));
    receiptCell.appendChild(receiptButton);
    row.appendChild(receiptCell);

    addTapToRevealDelete(
      row,
      "sale",
      () => deleteSaleRecord(sale)
    );

    body.appendChild(row);
  });
}

const salePaymentType = document.getElementById("sale-payment-type");
const saleCreditFields = document.getElementById("sale-credit-fields");
const salePaidMethodField = document.getElementById("sale-paid-method-field");
const saleDepositInput = document.getElementById("sale-credit-deposit");
const saleDepositMethodField =
  document.getElementById("sale-credit-deposit-method-field");
const saleCashFields = document.getElementById("sale-cash-fields");
const saleCashInput = document.getElementById("sale-cash-received");
const saleCashDueDate = document.getElementById("sale-cash-due-date");
const salePaymentMethod = document.getElementById("sale-payment-method");

function getCurrentSaleCartTotal() {
  return saleCart.reduce((sum, item) => {
    const product = availableSaleProducts.find(
      product => product.id === item.product_id
    );

    return sum + (
      product
        ? Number(product.selling_price) * Number(item.quantity)
        : 0
    );
  }, 0);
}

function updateCashPaymentPreview() {
  if (!saleCashInput) return;

  const total = getCurrentSaleCartTotal();
  const rawCash = saleCashInput.value.trim();
  const received = rawCash === "" ? 0 : Number(rawCash);
  const validCash = Number.isFinite(received) && received >= 0;
  const cash = validCash ? received : 0;
  const difference = cash - total;

  document.getElementById("sale-cash-preview").textContent =
    formatKES(cash);

  if (difference >= 0) {
    document.getElementById("sale-cash-result-label").textContent =
      "Change to give";
    document.getElementById("sale-cash-result").textContent =
      formatKES(difference);
  } else {
    document.getElementById("sale-cash-result-label").textContent =
      "Balance due";
    document.getElementById("sale-cash-result").textContent =
      formatKES(Math.abs(difference));
  }
}

function updateSalePaymentFields() {
  const isCredit = salePaymentType.value === "credit";
  const isCash = !isCredit && salePaymentMethod.value === "Cash";
  const hasDeposit = Number(saleDepositInput.value) > 0;

  saleCreditFields.classList.toggle("hidden", !isCredit);
  salePaidMethodField.classList.toggle("hidden", isCredit);
  saleCashFields.classList.toggle("hidden", !isCash);

  saleDepositMethodField.classList.toggle(
    "hidden",
    !isCredit || !hasDeposit
  );

  updateCashPaymentPreview();
}

salePaymentType.addEventListener("change", updateSalePaymentFields);
salePaymentMethod.addEventListener("change", updateSalePaymentFields);
saleDepositInput.addEventListener("input", updateSalePaymentFields);
saleCashInput.addEventListener("input", updateCashPaymentPreview);

document.getElementById("complete-sale").addEventListener("click", async () => {
  const button = document.getElementById("complete-sale");

  if (!currentBusinessRecord || !currentUser || !supabaseClient) {
    showMessage("sales-message", "Business connection is not ready. Refresh and try again.");
    return;
  }

  if (saleCart.length === 0) {
    showMessage("sales-message", "Add at least one product before completing a sale.");
    return;
  }

  button.disabled = true;
  button.textContent = "Processing sale...";
  showMessage("sales-message", "Saving your sale securely...");

  try {
    const paymentType = salePaymentType.value;
    const customerName =
      document.getElementById("sale-customer-name").value.trim();
    const customerPhone =
      document.getElementById("sale-customer-phone").value.trim();
    const items = saleCart.map(item => ({
      product_id: item.product_id,
      quantity: item.quantity
    }));

    let data;
    let error;

    if (paymentType === "credit") {
      if (!customerName) {
        throw new Error("Enter the customer's name for a credit sale.");
      }

      const depositAmount = Number(saleDepositInput.value || 0);

      if (!Number.isFinite(depositAmount) || depositAmount < 0) {
        throw new Error("Enter a valid deposit amount.");
      }

      const cartTotal = saleCart.reduce((sum, item) => {
        const product = availableSaleProducts.find(
          product => product.id === item.product_id
        );
        return sum + (
          product
            ? Number(product.selling_price) * Number(item.quantity)
            : 0
        );
      }, 0);

      if (depositAmount > cartTotal) {
        throw new Error("Deposit cannot exceed the sale total.");
      }

      ({ data, error } = await supabaseClient.rpc("record_credit_sale", {
        p_business_id: currentBusinessRecord.id,
        p_items: items,
        p_customer_name: customerName,
        p_customer_phone: customerPhone || null,
        p_deposit_amount: depositAmount,
        p_deposit_method:
          document.getElementById("sale-credit-deposit-method").value,
        p_due_date:
          document.getElementById("sale-credit-due-date").value || null
      }));
    } else if (salePaymentMethod.value === "Cash") {
      const cashRaw = saleCashInput.value.trim();

      if (cashRaw === "") {
        throw new Error("Enter the amount of cash received.");
      }

      const cashReceived = Number(cashRaw);

      if (!Number.isFinite(cashReceived) || cashReceived < 0) {
        throw new Error("Enter a valid cash amount.");
      }

      const cartTotal = getCurrentSaleCartTotal();

      if (cashReceived < cartTotal && !customerName) {
        throw new Error(
          "Enter the customer's name to record the unpaid balance."
        );
      }

      ({ data, error } = await supabaseClient.rpc("record_cash_sale", {
        p_business_id: currentBusinessRecord.id,
        p_items: items,
        p_customer_name: customerName || null,
        p_customer_phone: customerPhone || null,
        p_cash_received: cashReceived,
        p_due_date: saleCashDueDate.value || null
      }));
    } else {
      ({ data, error } = await supabaseClient.rpc("record_sale", {
        p_business_id: currentBusinessRecord.id,
        p_payment_method: salePaymentMethod.value,
        p_items: items,
        p_customer_name: customerName || null,
        p_customer_phone: customerPhone || null
      }));
    }

    if (error) throw error;

    saleCart = [];
    document.getElementById("sale-customer-name").value = "";
    document.getElementById("sale-customer-phone").value = "";
    salePaymentType.value = "paid";
    saleDepositInput.value = "0";
    saleCashInput.value = "";
    saleCashDueDate.value = "";
    document.getElementById("sale-credit-deposit-method").value = "Cash";
    document.getElementById("sale-credit-due-date").value = "";
    updateSalePaymentFields();
    renderSalesCart();

    if (paymentType === "credit") {
      showMessage(
        "sales-message",
        `Credit sale recorded! Outstanding balance: ${formatKES(data.outstanding_balance)}`
      );
    } else if (data.balance_due > 0) {
      showMessage(
        "sales-message",
        `Part-payment recorded! Balance due: ${formatKES(data.balance_due)}`
      );
    } else if (salePaymentMethod.value === "Cash") {
      showMessage(
        "sales-message",
        `Cash sale saved! Change to give: ${formatKES(data.change_given)}`
      );
    } else {
      showMessage(
        "sales-message",
        `Sale saved successfully! Total: ${formatKES(data.total_amount)}`
      );
    }

    await loadProducts();
    await loadSaleProducts();
    await loadSalesHistory();
    await loadDashboardAnalytics();

  } catch (error) {
    showMessage(
      "sales-message",
      error.message || "Could not complete the sale."
    );
    console.error("Sale failed:", error);
  } finally {
    button.disabled = false;
    button.textContent = "Complete Sale";
  }
});

updateSalePaymentFields();

// ======================================
// DUKAPULSE EXPENSE MANAGEMENT V1
// ======================================

function setDefaultExpenseDate() {
  const input = document.getElementById("expense-date");
  if (!input || input.value) return;

  const now = new Date();
  const localDate = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");

  input.value = localDate;
}

async function loadExpenses() {
  const body = document.getElementById("expense-history-body");
  const count = document.getElementById("expense-history-count");

  if (!currentBusinessRecord || !supabaseClient) return;

  body.replaceChildren();

  const loadingRow = document.createElement("tr");
  const loadingCell = document.createElement("td");
  loadingCell.colSpan = 4;
  loadingCell.className = "table-empty";
  loadingCell.textContent = "Loading expenses...";
  loadingRow.appendChild(loadingCell);
  body.appendChild(loadingRow);

  const { data, error } = await supabaseClient
    .from("expenses")
    .select("id, description, category, amount, spent_at")
    .eq("business_id", currentBusinessRecord.id)
    .order("spent_at", { ascending: false })
    .limit(50);

  body.replaceChildren();

  if (error) {
    count.textContent = "Could not load expenses.";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.className = "table-empty";
    cell.textContent = error.message;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  const expenses = data || [];
  count.textContent =
    `${expenses.length} recorded expense${expenses.length === 1 ? "" : "s"}`;

  if (expenses.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.className = "table-empty";
    cell.textContent = "No expenses recorded yet.";
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  expenses.forEach(expense => {
    const row = document.createElement("tr");

    const date = new Date(expense.spent_at).toLocaleDateString("en-KE", {
      day: "numeric",
      month: "short",
      year: "numeric"
    });

    addTableCell(row, date);
    addTableCell(row, expense.description);
    addTableCell(row, expense.category);
    addTableCell(row, formatKES(expense.amount));

    addTapToRevealDelete(
      row,
      `expense "${expense.description}"`,
      () => deleteExpenseRecord(expense)
    );

    body.appendChild(row);
  });
}

setDefaultExpenseDate();

document.getElementById("expense-form").addEventListener("submit", async event => {
  event.preventDefault();

  const button = document.getElementById("save-expense");
  const description = document
    .getElementById("expense-description").value.trim();
  const category = document.getElementById("expense-category").value;
  const amount = Number(
    document.getElementById("expense-amount").value
  );
  const expenseDate = document.getElementById("expense-date").value;

  if (!currentUser || !currentBusinessRecord || !supabaseClient) {
    showMessage("expense-message", "Business connection is not ready. Refresh and try again.");
    return;
  }

  if (!description || !category || !expenseDate ||
      !Number.isFinite(amount) || amount <= 0) {
    showMessage("expense-message", "Please enter a description, category, valid amount and date.");
    return;
  }

  button.disabled = true;
  button.textContent = "Saving expense...";
  showMessage("expense-message", "Saving your expense...");

  try {
    const spentAt = new Date(
      `${expenseDate}T12:00:00`
    ).toISOString();

    const { error } = await supabaseClient
      .from("expenses")
      .insert({
        business_id: currentBusinessRecord.id,
        recorded_by: currentUser.id,
        description,
        category,
        amount,
        spent_at: spentAt
      });

    if (error) throw error;

    document.getElementById("expense-form").reset();
    setDefaultExpenseDate();

    showMessage("expense-message", "Expense saved successfully!");

    await loadExpenses();
    await loadDashboardAnalytics();

  } catch (error) {
    showMessage(
      "expense-message",
      error.message || "Could not save this expense."
    );
    console.error("Expense save failed:", error);
  } finally {
    button.disabled = false;
    button.textContent = "Save Expense";
  }
});


// ==========================================
// DUKAPULSE BUSINESS REPORTS
// ==========================================

function setDefaultReportDates() {
  const now = new Date();
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");

  const firstDay = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    "01"
  ].join("-");

  document.getElementById("report-start-date").value = firstDay;
  document.getElementById("report-end-date").value = today;
}

function reportDateToISO(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day).toISOString();
}

function reportNextDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  const next = new Date(year, month - 1, day + 1);

  return [
    next.getFullYear(),
    String(next.getMonth() + 1).padStart(2, "0"),
    String(next.getDate()).padStart(2, "0")
  ].join("-");
}

async function loadReports() {
  const message = document.getElementById("report-message");
  const button = document.getElementById("load-reports");

  if (!currentBusinessRecord || !currentUser || !supabaseClient) {
    message.textContent = "Please sign in to view your business reports.";
    return;
  }

  const startDate = document.getElementById("report-start-date").value;
  const endDate = document.getElementById("report-end-date").value;

  if (!startDate || !endDate || startDate > endDate) {
    message.textContent = "Please select a valid report date range.";
    return;
  }

  button.disabled = true;
  button.textContent = "Generating...";
  message.textContent = "Calculating your business performance...";

  try {
    const startISO = reportDateToISO(startDate);
    const endISO = reportDateToISO(reportNextDate(endDate));

    const [sales, expenses] = await Promise.all([
      fetchAllRows(() => supabaseClient
        .from("sales")
        .select("id, total_amount, sold_at")
        .eq("business_id", currentBusinessRecord.id)
        .gte("sold_at", startISO)
        .lt("sold_at", endISO)
        .order("sold_at", { ascending: true })
        .order("id", { ascending: true })),

      fetchAllRows(() => supabaseClient
        .from("expenses")
        .select("id, category, amount, spent_at")
        .eq("business_id", currentBusinessRecord.id)
        .gte("spent_at", startISO)
        .lt("spent_at", endISO)
        .order("spent_at", { ascending: true })
        .order("id", { ascending: true }))
    ]);

    const saleIds = sales.map(sale => sale.id);

    const saleItems = await fetchSaleItemsInBatches(
      saleIds,
      "id, sale_id, quantity, unit_cost_price"
    );

    const revenue = sales.reduce(
      (sum, sale) => sum + Number(sale.total_amount || 0), 0
    );

    const cogs = saleItems.reduce(
      (sum, item) =>
        sum + Number(item.quantity || 0) *
        Number(item.unit_cost_price || 0), 0
    );

    const operatingExpenses = expenses
      .filter(expense => expense.category !== "Stock Purchase")
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);

    const stockPurchases = expenses
      .filter(expense => expense.category === "Stock Purchase")
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);

    const grossProfit = revenue - cogs;
    const netProfit = grossProfit - operatingExpenses;

    document.getElementById("report-revenue").textContent =
      formatKES(revenue);

    document.getElementById("report-cogs").textContent =
      formatKES(cogs);

    document.getElementById("report-expenses").textContent =
      formatKES(operatingExpenses);

    document.getElementById("report-profit").textContent =
      formatKES(netProfit);

    document.getElementById("report-stock-purchases").textContent =
      formatKES(stockPurchases);

    document.getElementById("report-gross-profit").textContent =
      formatKES(grossProfit);

    document.getElementById("report-sales-count").textContent =
      `${sales.length} recorded sale${sales.length === 1 ? "" : "s"}`;

    const expenseBody = document.getElementById("report-expense-body");
    expenseBody.replaceChildren();

    const categories = {};

    expenses.forEach(expense => {
      const category = expense.category || "Other";

      if (!categories[category]) {
        categories[category] = { count: 0, total: 0 };
      }

      categories[category].count += 1;
      categories[category].total += Number(expense.amount || 0);
    });

    const categoryNames = Object.keys(categories).sort();

    if (categoryNames.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 3;
      cell.className = "table-empty";
      cell.textContent = "No expenses recorded in this period.";
      row.appendChild(cell);
      expenseBody.appendChild(row);
    } else {
      categoryNames.forEach(category => {
        const row = document.createElement("tr");
        addTableCell(row, category);
        addTableCell(row, categories[category].count);
        addTableCell(row, formatKES(categories[category].total));
        expenseBody.appendChild(row);
      });
    }

    message.textContent =
      `Report generated successfully for ${startDate} to ${endDate}.`;

  } catch (error) {
    console.error("Reports error:", error);
    message.textContent =
      error.message || "Could not generate your business report.";
  } finally {
    button.disabled = false;
    button.textContent = "Generate Report";
  }
}

setDefaultReportDates();

document.getElementById("load-reports").addEventListener("click", loadReports);


/* ==========================================
   DUKAPULSE DASHBOARD ANALYTICS
========================================== */

async function loadDashboardAnalytics() {
  if (!currentBusinessRecord || !currentUser || !supabaseClient) return;

  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };

  const localDateString = date => [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");

  const now = new Date();
  const today = localDateString(now);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  const startISO = monthStart.toISOString();
  const endISO = tomorrow.toISOString();

  const salesElement = document.getElementById("dashboard-recent-activity");
  const stockElement = document.getElementById("dashboard-low-stock-list");

  try {
    const [sales, expenses, products] = await Promise.all([
      fetchAllRows(() => supabaseClient
        .from("sales")
        .select("id, total_amount, sold_at")
        .eq("business_id", currentBusinessRecord.id)
        .gte("sold_at", startISO)
        .lt("sold_at", endISO)
        .order("sold_at", { ascending: true })
        .order("id", { ascending: true })),

      fetchAllRows(() => supabaseClient
        .from("expenses")
        .select("id, description, category, amount, spent_at")
        .eq("business_id", currentBusinessRecord.id)
        .gte("spent_at", startISO)
        .lt("spent_at", endISO)
        .order("spent_at", { ascending: true })
        .order("id", { ascending: true })),

      fetchAllRows(() => supabaseClient
        .from("products")
        .select("id, product_name, quantity, low_stock_threshold")
        .eq("business_id", currentBusinessRecord.id)
        .order("product_name", { ascending: true })
        .order("id", { ascending: true }))
    ]);

    const todaysSales = sales.filter(
      sale => localDateString(new Date(sale.sold_at)) === today
    );

    const todaysExpenses = expenses.filter(
      expense => localDateString(new Date(expense.spent_at)) === today
    );

    const operatingExpenses = todaysExpenses.filter(
      expense => expense.category !== "Stock Purchase"
    );

    const todayRevenue = todaysSales.reduce(
      (sum, sale) => sum + Number(sale.total_amount || 0), 0
    );

    const todayExpenseTotal = operatingExpenses.reduce(
      (sum, expense) => sum + Number(expense.amount || 0), 0
    );

    const monthRevenue = sales.reduce(
      (sum, sale) => sum + Number(sale.total_amount || 0), 0
    );

    let todayCOGS = 0;
    const saleIds = todaysSales.map(sale => sale.id);

    if (saleIds.length > 0) {
      const todayItems = await fetchSaleItemsInBatches(
        saleIds,
        "id, quantity, unit_cost_price"
      );

      todayCOGS = todayItems.reduce(
        (sum, item) =>
          sum + Number(item.quantity || 0) *
          Number(item.unit_cost_price || 0), 0
      );
    }

    const todayProfit = todayRevenue - todayCOGS - todayExpenseTotal;

    setText("dashboard-today-sales", formatKES(todayRevenue));
    setText(
      "dashboard-today-sales-caption",
      `${todaysSales.length} sale${todaysSales.length === 1 ? "" : "s"} recorded today`
    );

    setText("dashboard-today-expenses", formatKES(todayExpenseTotal));
    setText(
      "dashboard-today-expenses-caption",
      `${operatingExpenses.length} operating expense${operatingExpenses.length === 1 ? "" : "s"} today`
    );

    setText("dashboard-today-profit", formatKES(todayProfit));
    setText(
      "dashboard-today-profit-caption",
      "After product costs and operating expenses"
    );

    setText("dashboard-month-sales", formatKES(monthRevenue));
    setText(
      "dashboard-month-sales-caption",
      `${sales.length} sale${sales.length === 1 ? "" : "s"} this month`
    );

    // Low-stock products
    const lowStock = products.filter(
      product => Number(product.quantity) <= Number(product.low_stock_threshold)
    );

    setText(
      "dashboard-low-stock-count",
      `${lowStock.length} product${lowStock.length === 1 ? "" : "s"} need attention`
    );

    stockElement.replaceChildren();

    if (lowStock.length === 0) {
      const empty = document.createElement("p");
      empty.className = "overview-empty";
      empty.textContent = products.length
        ? "All products are above their low-stock limits."
        : "Add products to start monitoring stock.";
      stockElement.appendChild(empty);
    } else {
      lowStock.slice(0, 6).forEach(product => {
        const entry = document.createElement("div");
        entry.className = "overview-entry";

        const details = document.createElement("div");
        const name = document.createElement("strong");
        const quantity = document.createElement("small");

        name.textContent = product.product_name;
        quantity.textContent =
          `Available: ${product.quantity} · Alert at: ${product.low_stock_threshold}`;

        details.append(name, quantity);

        const badge = document.createElement("span");
        badge.className = "overview-alert";
        badge.textContent = "Low stock";

        entry.append(details, badge);
        stockElement.appendChild(entry);
      });
    }

    // Recent sales and expenses
    const activity = [
      ...sales.map(sale => ({
        title: "Sale recorded",
        amount: Number(sale.total_amount || 0),
        date: sale.sold_at,
        type: "sale"
      })),
      ...expenses.map(expense => ({
        title: expense.description || expense.category || "Expense",
        amount: Number(expense.amount || 0),
        date: expense.spent_at,
        type: "expense"
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    salesElement.replaceChildren();

    if (activity.length === 0) {
      const empty = document.createElement("p");
      empty.className = "overview-empty";
      empty.textContent = "No sales or expenses recorded this month yet.";
      salesElement.appendChild(empty);
    } else {
      activity.slice(0, 6).forEach(item => {
        const entry = document.createElement("div");
        entry.className = "overview-entry";

        const details = document.createElement("div");
        const title = document.createElement("strong");
        const date = document.createElement("small");

        title.textContent = item.title;
        date.textContent = new Date(item.date).toLocaleString("en-KE", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit"
        });

        details.append(title, date);

        const amount = document.createElement("strong");
        amount.className = item.type === "sale"
          ? "activity-income"
          : "activity-expense";

        amount.textContent =
          `${item.type === "sale" ? "+" : "−"}${formatKES(item.amount)}`;

        entry.append(details, amount);
        salesElement.appendChild(entry);
      });
    }

  } catch (error) {
    console.error("Dashboard analytics failed:", error);

    setText("dashboard-today-sales", "Unavailable");
    setText("dashboard-today-expenses", "Unavailable");
    setText("dashboard-today-profit", "Unavailable");
    setText("dashboard-month-sales", "Unavailable");
    setText("dashboard-low-stock-count", "Could not load stock alerts");

    if (stockElement) {
      stockElement.textContent = "Could not load inventory alerts.";
    }

    if (salesElement) {
      salesElement.textContent = "Could not load recent activity.";
    }
  }
}

/* ==========================================
   DUKAPULSE BUSINESS INTELLIGENCE
   Performance charts + rule-based advisor
========================================== */

async function loadBusinessIntelligence() {
  if (!currentBusinessRecord || !currentUser || !supabaseClient) return;

  const chart = document.getElementById("dashboard-performance-chart");
  const advisor = document.getElementById("business-advisor-list");
  const caption = document.getElementById("analytics-chart-caption");
  const periodControl = document.getElementById("analytics-period");

  if (!chart || !advisor) return;

  chart.textContent = "Analysing business records...";
  advisor.textContent = "Reviewing your business activity...";

  const businessId = currentBusinessRecord.id;
  const now = new Date();
  const selectedDays = Number(periodControl?.value || 30);
  const historyStart = new Date(now);
  historyStart.setDate(historyStart.getDate() - 730);
  historyStart.setHours(0, 0, 0, 0);

  const localKey = date => [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");

  const money = value => formatKES(value);
  const sum = (items, field) =>
    items.reduce((total, item) => total + Number(item[field] || 0), 0);



  try {
    const startISO = historyStart.toISOString();

    const [sales, expenses, products] = await Promise.all([
      fetchAllRows(() => supabaseClient
        .from("sales")
        .select("id, total_amount, sold_at")
        .eq("business_id", businessId)
        .gte("sold_at", startISO)
        .order("sold_at", { ascending: true })
        .order("id", { ascending: true })),

      fetchAllRows(() => supabaseClient
        .from("expenses")
        .select("id, category, amount, spent_at")
        .eq("business_id", businessId)
        .gte("spent_at", startISO)
        .order("spent_at", { ascending: true })
        .order("id", { ascending: true })),

      fetchAllRows(() => supabaseClient
        .from("products")
        .select("id, product_name, category, quantity, low_stock_threshold")
        .eq("business_id", businessId)
        .order("product_name", { ascending: true })
        .order("id", { ascending: true }))
    ]);

    // Retrieve all sale items through the shared batched pagination helper.
    const saleIds = sales.map(sale => sale.id);

    const saleItems = await fetchSaleItemsInBatches(
      saleIds,
      "id, sale_id, product_id, product_name, quantity, unit_selling_price, unit_cost_price, line_total"
    );

    const operatingExpenses = expenses.filter(
      item => item.category !== "Stock Purchase"
    );

    const saleById = new Map(sales.map(sale => [sale.id, sale]));

    const itemCost = item =>
      Number(item.quantity || 0) * Number(item.unit_cost_price || 0);

    const itemRevenue = item =>
      Number(item.line_total ?? (
        Number(item.quantity || 0) *
        Number(item.unit_selling_price || 0)
      ));

    // Current and previous periods use equal calendar-day windows.
    const periodStart = new Date(now);
    periodStart.setDate(periodStart.getDate() - selectedDays + 1);
    periodStart.setHours(0, 0, 0, 0);

    const previousStart = new Date(periodStart);
    previousStart.setDate(previousStart.getDate() - selectedDays);

    const currentSales = sales.filter(
      sale => new Date(sale.sold_at) >= periodStart
    );

    const previousSales = sales.filter(sale => {
      const date = new Date(sale.sold_at);
      return date >= previousStart && date < periodStart;
    });

    const currentExpenses = operatingExpenses.filter(
      expense => new Date(expense.spent_at) >= periodStart
    );

    const previousExpenses = operatingExpenses.filter(expense => {
      const date = new Date(expense.spent_at);
      return date >= previousStart && date < periodStart;
    });

    const currentIds = new Set(currentSales.map(sale => sale.id));
    const previousIds = new Set(previousSales.map(sale => sale.id));

    const currentItems = saleItems.filter(item => currentIds.has(item.sale_id));
    const previousItems = saleItems.filter(item => previousIds.has(item.sale_id));

    const revenue = sum(currentSales, "total_amount");
    const previousRevenue = sum(previousSales, "total_amount");
    const expenseTotal = sum(currentExpenses, "amount");
    const previousExpenseTotal = sum(previousExpenses, "amount");

    const cogs = currentItems.reduce((total, item) => total + itemCost(item), 0);
    const previousCogs = previousItems.reduce(
      (total, item) => total + itemCost(item), 0
    );

    // Profit is reliable only when every sale has item records
    // and every recorded item has a valid unit cost.
    const representedCurrentSaleIds = new Set(
      currentItems.map(item => item.sale_id)
    );

    const salesMissingItems = currentSales.filter(
      sale => !representedCurrentSaleIds.has(sale.id)
    );

    const missingCostItems = currentItems.filter(item =>
      item.unit_cost_price === null ||
      item.unit_cost_price === undefined ||
      String(item.unit_cost_price).trim() === "" ||
      !Number.isFinite(Number(item.unit_cost_price)) ||
      Number(item.unit_cost_price) < 0
    );

    const hasCompleteCostData =
      currentSales.length > 0 &&
      salesMissingItems.length === 0 &&
      currentItems.length > 0 &&
      missingCostItems.length === 0;

    const grossProfit = hasCompleteCostData ? revenue - cogs : null;
    const operatingProfit = hasCompleteCostData
      ? grossProfit - expenseTotal
      : null;
    const profitMargin = hasCompleteCostData && revenue > 0
      ? operatingProfit / revenue * 100
      : null;

    const previousProfit =
      previousRevenue - previousCogs - previousExpenseTotal;

    // Build grouped sales and operating-expense bar chart.
    const chartStart = new Date(periodStart);
    const monthly = selectedDays === 365;
    const buckets = new Map();

    function bucketKey(date) {
      if (monthly) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      }
      return localKey(date);
    }

    function bucketLabel(key) {
      const parts = key.split("-").map(Number);
      const date = monthly
        ? new Date(parts[0], parts[1] - 1, 1)
        : new Date(parts[0], parts[1] - 1, parts[2]);

      return date.toLocaleDateString("en-KE", monthly
        ? { month: "short", year: "2-digit" }
        : { day: "numeric", month: "short" }
      );
    }

    const bucketCount = monthly ? 12 : selectedDays;

    for (let i = 0; i < bucketCount; i++) {
      const date = monthly
        ? new Date(now.getFullYear(), now.getMonth() - 11 + i, 1)
        : new Date(chartStart);

      if (!monthly) date.setDate(date.getDate() + i);

      const key = bucketKey(date);
      buckets.set(key, {
        key,
        sales: 0,
        cogs: 0,
        expenses: 0,
        saleIds: new Set(),
        itemSaleIds: new Set(),
        costIncomplete: false
      });
    }

    sales.forEach(sale => {
      const date = new Date(sale.sold_at);
      const key = bucketKey(date);
      if (date >= periodStart && date <= now && buckets.has(key)) {
        const bucket = buckets.get(key);
        bucket.sales += Number(sale.total_amount || 0);
        bucket.saleIds.add(sale.id);
      }
    });

    operatingExpenses.forEach(expense => {
      const date = new Date(expense.spent_at);
      const key = bucketKey(date);
      if (date >= periodStart && date <= now && buckets.has(key)) {
        buckets.get(key).expenses += Number(expense.amount || 0);
      }
    });

    // Assign sale-item costs to their actual sale dates and validate coverage.
    saleItems.forEach(item => {
      const sale = saleById.get(item.sale_id);
      if (!sale) return;

      const date = new Date(sale.sold_at);
      const key = bucketKey(date);

      if (date >= periodStart && date <= now && buckets.has(key)) {
        const bucket = buckets.get(key);
        bucket.itemSaleIds.add(item.sale_id);
        bucket.cogs += itemCost(item);

        if (
          item.unit_cost_price === null ||
          item.unit_cost_price === undefined ||
          String(item.unit_cost_price).trim() === ""
        ) {
          bucket.costIncomplete = true;
        }
      }
    });

    // A sale without any sale-item rows also has incomplete cost data.
    sales.forEach(sale => {
      const date = new Date(sale.sold_at);
      const key = bucketKey(date);

      if (date >= periodStart && date <= now && buckets.has(key)) {
        const bucket = buckets.get(key);

        if (
          bucket.saleIds.has(sale.id) &&
          !bucket.itemSaleIds.has(sale.id)
        ) {
          bucket.costIncomplete = true;
        }
      }
    });

    const chartData = [...buckets.values()].map(point => ({
      ...point,
      cogs: point.costIncomplete ? null : point.cogs,
      profit: point.costIncomplete
        ? null
        : point.sales - point.cogs - point.expenses
    }));

    const svgNS = "http://www.w3.org/2000/svg";

    const fields = [
      { field: "sales", label: "Sales revenue", color: "#20B486" },
      { field: "cogs", label: "Product costs (COGS)", color: "#60A5FA" },
      { field: "expenses", label: "Operating expenses", color: "#F0A36B" },
      { field: "profit", label: "Operating profit", color: "#42F5B5" }
    ];

    const allValues = chartData
      .flatMap(point => fields.map(item => point[item.field]))
      .filter(Number.isFinite);

    const minValue = Math.min(0, ...allValues);
    const maxValue = Math.max(1, ...allValues);
    const valueRange = Math.max(1, maxValue - minValue);

    const left = 70;
    const right = 704;
    const top = 22;
    const bottom = 207;
    const width = right - left;
    const height = bottom - top;
    const step = width / Math.max(chartData.length - 1, 1);

    const makeSvgElement = (tag, attributes = {}) => {
      const element = document.createElementNS(svgNS, tag);
      Object.entries(attributes).forEach(([key, value]) => {
        element.setAttribute(key, String(value));
      });
      return element;
    };

    const formatAxisValue = value => {
      const absolute = Math.abs(value);
      const compact = absolute >= 1000000
        ? `${(value / 1000000).toFixed(1)}M`
        : absolute >= 1000
          ? `${(value / 1000).toFixed(0)}k`
          : `${Math.round(value)}`;

      return compact;
    };

    const getCoordinates = field => chartData.map((point, index) => {
      const value = point[field];

      if (!Number.isFinite(value)) return null;

      return {
        x: chartData.length === 1
          ? (left + right) / 2
          : left + step * index,
        y: bottom - ((value - minValue) / valueRange) * height,
        value,
        key: point.key
      };
    });

    const smoothPath = points => {
      if (!points.length) return "";

      if (points.length === 1) {
        return `M ${points[0].x} ${points[0].y}`;
      }

      let path = `M ${points[0].x} ${points[0].y}`;

      for (let i = 0; i < points.length - 1; i++) {
        const current = points[i];
        const next = points[i + 1];
        const middle = (current.x + next.x) / 2;

        path += ` C ${middle} ${current.y}, ${middle} ${next.y}, ${next.x} ${next.y}`;
      }

      return path;
    };

    const svg = makeSvgElement("svg", {
      viewBox: "0 0 720 270",
      role: "img",
      "aria-label": "Interactive sales, product costs, operating expenses and profit trend",
      preserveAspectRatio: "xMidYMid meet"
    });

    // Soft mint-green gradient beneath the sales revenue line.
    const chartDefs = makeSvgElement("defs");
    const salesGradient = makeSvgElement("linearGradient", {
      id: "dukapulse-sales-mint-gradient",
      x1: "0",
      y1: "0",
      x2: "0",
      y2: "1"
    });

    salesGradient.appendChild(makeSvgElement("stop", {
      offset: "0%",
      "stop-color": "#8DFFC9",
      "stop-opacity": "0.34"
    }));

    salesGradient.appendChild(makeSvgElement("stop", {
      offset: "100%",
      "stop-color": "#8DFFC9",
      "stop-opacity": "0"
    }));

    chartDefs.appendChild(salesGradient);
    svg.appendChild(chartDefs);

    // Financial scale and horizontal guides.
    for (let i = 0; i <= 4; i++) {
      const value = maxValue - valueRange * i / 4;
      const y = top + height * i / 4;

      svg.appendChild(makeSvgElement("line", {
        x1: left,
        x2: right,
        y1: y,
        y2: y,
        stroke: "#405349",
        "stroke-opacity": "0.42",
        "stroke-dasharray": "2 7"
      }));

      const axisLabel = makeSvgElement("text", {
        x: left - 10,
        y: y + 4,
        "text-anchor": "end",
        fill: "#9AADA2",
        "font-size": "10.5"
      });

      axisLabel.textContent = formatAxisValue(value);
      svg.appendChild(axisLabel);
    }

    // Make zero clear when profit is negative.
    if (minValue < 0) {
      const zeroY = bottom - ((0 - minValue) / valueRange) * height;

      svg.appendChild(makeSvgElement("line", {
        x1: left,
        x2: right,
        y1: zeroY,
        y2: zeroY,
        stroke: "#CBD5E1",
        "stroke-opacity": "0.55",
        "stroke-width": "1.2"
      }));
    }

    // Four financial series; missing-cost periods create visible gaps.
    fields.forEach(item => {
      const points = getCoordinates(item.field);
      const validSegments = [];
      let currentSegment = [];

      points.forEach(point => {
        if (point) {
          currentSegment.push(point);
        } else if (currentSegment.length) {
          validSegments.push(currentSegment);
          currentSegment = [];
        }
      });

      if (currentSegment.length) validSegments.push(currentSegment);

      validSegments.forEach(segment => {
        // Add a fading mint-green area only beneath sales revenue.
        if (item.field === "sales" && segment.length > 1) {
          const first = segment[0];
          const last = segment[segment.length - 1];

          const areaPath =
            smoothPath(segment) +
            ` L ${last.x} ${bottom} L ${first.x} ${bottom} Z`;

          svg.appendChild(makeSvgElement("path", {
            d: areaPath,
            fill: "url(#dukapulse-sales-mint-gradient)",
            stroke: "none",
            "pointer-events": "none"
          }));
        }

        // Subtle mint glow behind the original sales line.
        if (item.field === "sales") {
          svg.appendChild(makeSvgElement("path", {
            d: smoothPath(segment),
            fill: "none",
            stroke: "#8DFFC9",
            "stroke-width": "7",
            "stroke-opacity": "0.20",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "pointer-events": "none"
          }));
        }

        svg.appendChild(makeSvgElement("path", {
          d: smoothPath(segment),
          fill: "none",
          stroke: item.color,
          "stroke-width": item.field === "profit" ? "3.0" : "2.4",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "vector-effect": "non-scaling-stroke"
        }));
      });

      points.filter(Boolean).forEach(point => {
        const marker = makeSvgElement("circle", {
          cx: point.x,
          cy: point.y,
          r: "3.5",
          fill: "#101A15",
          stroke: item.color,
          "stroke-width": "1.8",
          tabindex: "0",
          role: "button",
          "aria-label": `${bucketLabel(point.key)}, ${item.label}: ${money(point.value)}`
        });

        const title = makeSvgElement("title");
        title.textContent =
          `${bucketLabel(point.key)} — ${item.label}: ${money(point.value)}`;

        marker.appendChild(title);

        const showPoint = () => {
          detail.textContent =
            `${bucketLabel(point.key)} · ${item.label}: ${money(point.value)}`;
        };

        marker.addEventListener("click", showPoint);
        marker.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            showPoint();
          }
        });

        svg.appendChild(marker);
      });
    });

    // Keep date labels readable on mobile.
    [0, Math.floor((chartData.length - 1) / 2), chartData.length - 1]
      .filter((value, index, array) => array.indexOf(value) === index)
      .forEach(index => {
        const label = makeSvgElement("text", {
          x: chartData.length === 1
            ? (left + right) / 2
            : left + step * index,
          y: "239",
          "text-anchor": "middle",
          fill: "#9AADA2",
          "font-size": "10.5"
        });

        label.textContent = bucketLabel(chartData[index].key);
        svg.appendChild(label);
      });

    const detail = document.createElement("div");
    detail.className = "analytics-chart-detail";
    detail.setAttribute("aria-live", "polite");
    const incompletePeriods = chartData.filter(point => point.costIncomplete).length;

    detail.textContent = incompletePeriods
      ? "Tap any available point for its exact KES value. COGS and profit are omitted where product costs are incomplete."
      : "Tap any point on the chart to view its exact KES value.";

    chart.replaceChildren(svg, detail);

    if (caption) {
      caption.textContent = `${monthly
        ? "Monthly financial performance"
        : `Daily financial performance over ${selectedDays} days`} · ${sales.length} sales and ${expenses.length} expenses analysed` +
        (incompletePeriods
          ? ` · ${incompletePeriods} period${incompletePeriods === 1 ? "" : "s"} with incomplete product costs`
          : " · Product cost records complete");
    }

    // Financial cost breakdown: positive cost categories only.
    const breakdown = document.getElementById("financial-breakdown-chart");
    if (breakdown) {
      breakdown.replaceChildren();

      const totalCosts = cogs + expenseTotal;
      const donut = document.createElement("div");
      donut.className = "financial-donut";

      if (totalCosts > 0) {
        const cogsShare = cogs / totalCosts * 100;
        donut.style.background =
          `conic-gradient(#20B486 0 ${cogsShare}%, #F0A36B ${cogsShare}% 100%)`;
      } else {
        donut.classList.add("donut-empty");
      }

      const center = document.createElement("div");
      center.className = "financial-donut-center";

      const centerLabel = document.createElement("span");
      centerLabel.className = "financial-donut-center-label";
      centerLabel.textContent = "TOTAL COSTS";

      const centerTotal = document.createElement("strong");
      centerTotal.className = "financial-donut-center-total";
      centerTotal.textContent = money(totalCosts);

      center.append(centerLabel, centerTotal);
      donut.appendChild(center);
      breakdown.appendChild(donut);

      [
        { label: "Product costs (COGS)", value: cogs, color: "#20B486" },
        { label: "Operating expenses", value: expenseTotal, color: "#F0A36B" }
      ].forEach(item => {
        const row = document.createElement("div");
        row.className = "breakdown-row";

        const name = document.createElement("span");
        name.textContent = item.label;

        const amount = document.createElement("strong");
        amount.textContent = totalCosts > 0
          ? `${(item.value / totalCosts * 100).toFixed(1)}% · ${money(item.value)}`
          : money(item.value);

        row.style.setProperty("--breakdown-color", item.color);
        row.append(name, amount);
        breakdown.appendChild(row);
      });

      if (totalCosts === 0) {
        const note = document.createElement("p");
        note.className = "chart-note";
        note.textContent = "No recorded costs in this period.";
        breakdown.appendChild(note);
      }
    }

    // Percentage performance: never invent growth when the baseline is zero.
    const growth = document.getElementById("sales-growth-chart");
    if (growth) {
      growth.replaceChildren();

      const metrics = [
        {
          label: "Sales change",
          current: revenue,
          previous: previousRevenue
        },
        {
          label: "Expense change",
          current: expenseTotal,
          previous: previousExpenseTotal
        }
      ];

      metrics.forEach(metric => {
        const card = document.createElement("div");
        card.className = "growth-metric";

        const label = document.createElement("span");
        label.textContent = metric.label;

        const value = document.createElement("strong");

        if (metric.previous > 0) {
          const change = (metric.current - metric.previous) /
            metric.previous * 100;
          const direction = change > 0 ? "↑ " :
            change < 0 ? "↓ " : "→ ";
          value.textContent =
            `${direction}${change > 0 ? "+" : ""}${change.toFixed(1)}%`;
          value.className = change > 0 ? "growth-up" :
            change < 0 ? "growth-down" : "growth-neutral";
        } else if (metric.current > 0) {
          value.textContent = metric.label === "Sales change"
            ? "↗ New sales"
            : "↗ New expenses";
          value.className = "growth-up";
        } else {
          value.textContent = "No activity";
          value.className = "growth-neutral";
        }

        const detail = document.createElement("small");
        detail.textContent = `${money(metric.current)} vs ${money(metric.previous)}`;

        card.append(label, value, detail);
        growth.appendChild(card);
      });

      const margin = document.createElement("div");
      margin.className = "growth-metric";

      const marginLabel = document.createElement("span");
      marginLabel.textContent = "Operating profit margin";

      const marginValue = document.createElement("strong");
      marginValue.textContent = profitMargin === null
        ? "N/A"
        : `${profitMargin.toFixed(1)}%`;
      marginValue.className = profitMargin === null
        ? "growth-neutral"
        : profitMargin >= 0 ? "growth-up" : "growth-down";

      const marginDetail = document.createElement("small");
      marginDetail.textContent = hasCompleteCostData
        ? `Operating result: ${money(operatingProfit)}`
        : "Operating result unavailable: verify all sale items and product costs.";

      margin.append(marginLabel, marginValue, marginDetail);
      growth.appendChild(margin);
    }

    // Inventory distribution: top five products by available units.
    const inventory = document.getElementById("inventory-distribution-chart");
    if (inventory) {
      inventory.replaceChildren();

      const stockProducts = products
        .map(product => ({
          name: product.product_name || "Unnamed product",
          quantity: Math.max(0, Number(product.quantity) || 0)
        }))
        .sort((a, b) => b.quantity - a.quantity);

      const totalStock = stockProducts.reduce(
        (total, product) => total + product.quantity, 0
      );

      stockProducts.slice(0, 5).forEach(product => {
        const row = document.createElement("div");
        row.className = "stock-bar-row";

        const heading = document.createElement("div");
        heading.className = "stock-bar-heading";

        const name = document.createElement("span");
        name.textContent = product.name;

        const quantity = document.createElement("strong");
        const stockShare = totalStock > 0
          ? product.quantity / totalStock * 100
          : 0;
        quantity.textContent =
          `${product.quantity} units · ${stockShare.toFixed(1)}%`;

        heading.append(name, quantity);

        const track = document.createElement("div");
        track.className = "stock-bar-track";

        const fill = document.createElement("div");
        fill.className = "stock-bar-fill";
        fill.style.width = `${totalStock > 0
          ? product.quantity / totalStock * 100
          : 0}%`;

        track.appendChild(fill);
        row.append(heading, track);
        inventory.appendChild(row);
      });

      if (stockProducts.length === 0) {
        const note = document.createElement("p");
        note.className = "chart-note";
        note.textContent = "No inventory products have been recorded yet.";
        inventory.appendChild(note);
      }
    }

    // Business Advisor: recommendations are based on actual records.
    const insights = [];

    const lowStock = products.filter(product =>
      Number(product.quantity) <= Number(product.low_stock_threshold)
    );

    lowStock.slice(0, 3).forEach(product => {
      insights.push({
        type: "warning",
        title: "Stock needs attention",
        message: `${product.product_name} has ${product.quantity} units remaining. Your alert threshold is ${product.low_stock_threshold}. Consider reviewing its replenishment.`
      });
    });

    // Never present incomplete historical costs as a reliable profit figure.
    if (revenue > 0 && !hasCompleteCostData) {
      const problems = [];

      if (salesMissingItems.length > 0) {
        problems.push(
          `${salesMissingItems.length} of ${currentSales.length} sales have no matching sale-item records`
        );
      }

      if (missingCostItems.length > 0) {
        problems.push(
          `${missingCostItems.length} of ${currentItems.length} sale items have missing or invalid unit costs`
        );
      }

      if (currentItems.length === 0 && salesMissingItems.length === 0) {
        problems.push("no sale-item cost records were found");
      }

      insights.push({
        type: "warning",
        title: "Profit calculation needs complete records",
        message: `Revenue is ${money(revenue)}, but profit cannot be verified because ${problems.join(" and ")}. Verify the affected historical sale records and product costs before relying on profit figures.`
      });
    } else if (revenue > 0) {
      if (operatingProfit < 0 && grossProfit < 0) {
        insights.push({
          type: "warning",
          title: "Product costs are exceeding sales",
          message: `Recorded product costs are ${money(cogs)} against revenue of ${money(revenue)}. This creates a gross loss of ${money(Math.abs(grossProfit))} before operating expenses. Review purchase costs, selling prices and discounts for the products sold.`
        });
      } else if (operatingProfit < 0) {
        insights.push({
          type: "warning",
          title: "Operating expenses are reducing your profit",
          message: `Sales cover product costs and leave ${money(grossProfit)} gross profit, but operating expenses are ${money(expenseTotal)}. The resulting operating loss is ${money(Math.abs(operatingProfit))}. Review recurring expenses and spending categories.`
        });
      } else if (profitMargin !== null && profitMargin < 10) {
        insights.push({
          type: "warning",
          title: "Your operating profit margin is tight",
          message: `Operating profit is ${money(operatingProfit)}, equal to a ${profitMargin.toFixed(1)}% margin on ${money(revenue)} revenue. Review product pricing, costs and operating expenses to understand where the remaining margin goes.`
        });
      } else {
        insights.push({
          type: "positive",
          title: "Your business is operating profitably",
          message: `Revenue is ${money(revenue)}, product costs are ${money(cogs)}, and operating expenses are ${money(expenseTotal)}. Operating profit is ${money(operatingProfit)} (${profitMargin.toFixed(1)}% margin). Continue monitoring costs and margins.`
        });
      }
    } else {
      insights.push({
        type: "neutral",
        title: "No sales recorded in this period",
        message: "There are no recorded sales in the selected period. Once sales are recorded, DUKAPULSE can analyse revenue, product costs and operating profit."
      });
    }

    if (previousRevenue > 0) {
      const change = ((revenue - previousRevenue) / previousRevenue) * 100;

      insights.push({
        type: change >= 0 ? "positive" : "warning",
        title: change >= 0 ? "Sales are up" : "Sales have declined",
        message: `Sales changed by ${Math.abs(change).toFixed(1)}% compared with the previous ${selectedDays}-day period. Current revenue: ${money(revenue)}; previous revenue: ${money(previousRevenue)}.`
      });
    } else if (revenue > 0) {
      insights.push({
        type: "neutral",
        title: "Sales comparison is not available yet",
        message: "There are no sales in the previous comparison period, so a percentage growth figure would be misleading."
      });
    }

    if (previousExpenseTotal > 0) {
      const expenseChange =
        ((expenseTotal - previousExpenseTotal) / previousExpenseTotal) * 100;

      if (expenseChange > 10) {
        insights.push({
          type: "warning",
          title: "Operating expenses have increased",
          message: `Operating expenses are ${expenseChange.toFixed(1)}% higher than the previous period (${money(expenseTotal)} compared with ${money(previousExpenseTotal)}). Review the categories driving the increase.`
        });
      } else if (expenseChange < -10) {
        insights.push({
          type: "positive",
          title: "Operating expenses have decreased",
          message: `Operating expenses are down ${Math.abs(expenseChange).toFixed(1)}% compared with the previous period.`
        });
      }
    }

    // Compare spending by category across equal periods.
    const currentByCategory = new Map();
    const previousByCategory = new Map();

    currentExpenses.forEach(expense => {
      const category = expense.category || "Other";
      currentByCategory.set(
        category,
        (currentByCategory.get(category) || 0) + Number(expense.amount || 0)
      );
    });

    previousExpenses.forEach(expense => {
      const category = expense.category || "Other";
      previousByCategory.set(
        category,
        (previousByCategory.get(category) || 0) + Number(expense.amount || 0)
      );
    });

    const categoryIncreases = [...currentByCategory.entries()]
      .map(([category, amount]) => {
        const previous = previousByCategory.get(category) || 0;
        return {
          category,
          amount,
          previous,
          increase: amount - previous,
          isNew: previous === 0
        };
      })
      .filter(item =>
        item.amount >= 500 &&
        (
          item.isNew ||
          (item.increase >= 500 && item.amount > item.previous * 1.2)
        )
      )
      .sort((a, b) => b.increase - a.increase);

    categoryIncreases.slice(0, 2).forEach(item => {
      const change = item.previous > 0
        ? `${(item.increase / item.previous * 100).toFixed(1)}%`
        : "new category";

      insights.push({
        type: "warning",
        title: item.isNew
          ? `${item.category}: new spending category`
          : `${item.category}: spending has increased`,
        message: item.isNew
          ? `${money(item.amount)} was recorded in this category during the current period, with no spending recorded in the previous comparison period. Review the transactions to confirm they are expected.`
          : `This category recorded ${money(item.amount)} compared with ${money(item.previous)} in the previous ${selectedDays}-day period. That is an increase of ${change} (${money(item.increase)}). Check the recent transactions to confirm whether the increase was expected.`
      });
    });

    // Best sellers are ranked by actual units sold.
    const productSales = new Map();

    currentItems.forEach(item => {
      const key = item.product_id || item.product_name || "unknown";
      const existing = productSales.get(key) || {
        name: item.product_name || "Unnamed product",
        quantity: 0
      };

      existing.quantity += Number(item.quantity || 0);
      productSales.set(key, existing);
    });

    const bestSeller = [...productSales.values()]
      .sort((a, b) => b.quantity - a.quantity)[0];

    if (bestSeller) {
      insights.push({
        type: "positive",
        title: "Your best-selling product",
        message: `${bestSeller.name} recorded ${bestSeller.quantity} units sold during the selected period. Consider monitoring its stock availability.`
      });
    }

    if (insights.length === 0) {
      insights.push({
        type: "neutral",
        title: "More business activity is needed",
        message: "Record sales, expenses and products to unlock useful business recommendations."
      });
    }

    advisor.replaceChildren();

    insights.slice(0, 8).forEach(insight => {
      const card = document.createElement("article");
      card.className = `advisor-card advisor-${insight.type}`;

      const heading = document.createElement("strong");
      heading.textContent = insight.title;

      const message = document.createElement("p");
      message.textContent = insight.message;

      card.append(heading, message);
      advisor.appendChild(card);
    });

  } catch (error) {
    console.error("Business Intelligence failed:", error);

    chart.textContent = "Business performance could not be loaded. Please try again.";
    advisor.textContent = "Business insights could not be generated. Please try again.";

    if (caption) caption.textContent = "Analytics are temporarily unavailable.";
  }
}

// Extend the existing dashboard refresh without replacing its calculations.
const loadDashboardAnalyticsOriginal = loadDashboardAnalytics;

loadDashboardAnalytics = async function () {
  await loadDashboardAnalyticsOriginal();
  await loadBusinessIntelligence();
};

// Recalculate the chart and recommendations when the period changes.
document.getElementById("analytics-period")?.addEventListener(
  "change",
  loadBusinessIntelligence
);


// DUKAPULSE FULL SALES HISTORY
let salesHistoryPage = 0;
const SALES_HISTORY_PAGE_SIZE = 25;

async function loadFullSalesHistory() {
  const tableBody = document.getElementById("full-sales-history-body");
  const countLabel = document.getElementById("history-results-count");
  const pageLabel = document.getElementById("history-page-label");
  const previousButton = document.getElementById("history-previous-button");
  const nextButton = document.getElementById("history-next-button");

  if (!tableBody || !currentBusinessRecord || !supabaseClient) return;

  if (!navigator.onLine) {
    renderSalesLoadError(
      tableBody, countLabel, 6, new Error("Network unavailable"),
      loadFullSalesHistory
    );
    return;
  }

  const customerSearch = document.getElementById("history-customer-search").value.trim();
  const paymentMethod = document.getElementById("history-payment-filter").value;
  const fromDate = document.getElementById("history-date-from").value;
  const toDate = document.getElementById("history-date-to").value;

  if (fromDate && toDate && fromDate > toDate) {
    tableBody.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = "table-empty";
    cell.textContent = "The start date cannot be after the end date.";
    row.appendChild(cell);
    tableBody.appendChild(row);
    countLabel.textContent = "Please correct the date range.";
    return;
  }

  tableBody.textContent = "";
  const loadingRow = document.createElement("tr");
  const loadingCell = document.createElement("td");
  loadingCell.colSpan = 6;
  loadingCell.className = "table-empty";
  loadingCell.textContent = "Loading sales history...";
  loadingRow.appendChild(loadingCell);
  tableBody.appendChild(loadingRow);

  countLabel.textContent = "Loading transactions...";

  const firstRecord = salesHistoryPage * SALES_HISTORY_PAGE_SIZE;
  const lastRecord = firstRecord + SALES_HISTORY_PAGE_SIZE - 1;

  let query = supabaseClient
    .from("sales")
    .select(
      "id, total_amount, payment_method, sold_at, customer_name, customer_phone",
      { count: "exact" }
    )
    .eq("business_id", currentBusinessRecord.id)
    .order("sold_at", { ascending: false });

  if (customerSearch) {
    query = query.ilike("customer_name", `%${customerSearch}%`);
  }

  if (paymentMethod) {
    query = query.eq("payment_method", paymentMethod);
  }

  if (fromDate) {
    query = query.gte(
      "sold_at",
      new Date(`${fromDate}T00:00:00`).toISOString()
    );
  }

  if (toDate) {
    const dayAfter = new Date(`${toDate}T00:00:00`);
    dayAfter.setDate(dayAfter.getDate() + 1);
    query = query.lt("sold_at", dayAfter.toISOString());
  }

  let result;

  try {
    result = await query.range(firstRecord, lastRecord);
  } catch (error) {
    renderSalesLoadError(
      tableBody, countLabel, 6, error, loadFullSalesHistory
    );
    return;
  }

  const { data, error, count } = result;

  tableBody.textContent = "";

  if (error) {
    renderSalesLoadError(
      tableBody, countLabel, 6, error, loadFullSalesHistory
    );
    return;
  }

  const totalRecords = count || 0;
  const totalPages = Math.max(1, Math.ceil(totalRecords / SALES_HISTORY_PAGE_SIZE));

  countLabel.textContent =
    `${totalRecords} transaction${totalRecords === 1 ? "" : "s"} found`;

  pageLabel.textContent = `Page ${salesHistoryPage + 1} of ${totalPages}`;
  previousButton.disabled = salesHistoryPage <= 0;
  nextButton.disabled = salesHistoryPage + 1 >= totalPages;

  if (!data || data.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = "table-empty";
    cell.textContent = "No transactions match these filters.";
    row.appendChild(cell);
    tableBody.appendChild(row);
    return;
  }

  data.forEach(sale => {
    const row = document.createElement("tr");

    const values = [
      new Date(sale.sold_at).toLocaleString(),
      sale.customer_name || "Walk-in customer",
      sale.customer_phone || "—",
      formatKES(sale.total_amount),
      sale.payment_method || "—"
    ];

    values.forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });

    const receiptCell = document.createElement("td");
    const receiptButton = document.createElement("button");
    receiptButton.type = "button";
    receiptButton.className = "history-receipt-button";
    receiptButton.textContent = "Generate Receipt";
    receiptButton.addEventListener("click", () => openSaleReceipt(sale.id));
    receiptCell.appendChild(receiptButton);
    row.appendChild(receiptCell);

    tableBody.appendChild(row);
  });
}


// CUSTOMER PROFILE LOOKUP BY RECEIPT
const customerLookupButton = document.getElementById("customer-receipt-lookup");
const customerReceiptInput = document.getElementById("customer-receipt-search");
const customerLookupStatus = document.getElementById("customer-lookup-status");
const customerLookupResults = document.getElementById("customer-lookup-results");

function customerLookupText(parent, tag, value, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = value == null || value === "" ? "—" : String(value);
  parent.appendChild(el);
  return el;
}

function customerLookupMoney(value) {
  return formatKES(Number(value) || 0);
}

function customerLookupDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

async function customerLookupAllPages(makeQuery) {
  const rows = [];
  const pageSize = 500;
  for (let start = 0; ; start += pageSize) {
    const result = await makeQuery().range(start, start + pageSize - 1);
    if (result.error) throw result.error;
    const page = result.data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function customerLookupSection(parent, heading) {
  const section = document.createElement("section");
  section.className = "customer-profile-section";
  customerLookupText(section, "h4", heading);
  parent.appendChild(section);
  return section;
}

async function lookupCustomerByReceipt() {
  if (!currentBusinessRecord || !currentBusinessRecord.id) {
    customerLookupStatus.textContent = "Your business account is not ready. Please reload and try again.";
    return;
  }

  const receiptRef = customerReceiptInput.value.trim().toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(receiptRef)) {
    customerLookupStatus.textContent = "Enter a valid 8-character receipt reference.";
    customerLookupResults.classList.add("hidden");
    return;
  }

  customerLookupButton.disabled = true;
  customerLookupResults.replaceChildren();
  customerLookupResults.classList.add("hidden");
  customerLookupStatus.textContent = "Searching this business's receipts…";

  try {
    const businessId = currentBusinessRecord.id;

    const allSales = await customerLookupAllPages(() =>
      supabaseClient.from("sales")
        .select("id,business_id,total_amount,payment_method,sold_at,customer_name,customer_phone")
        .eq("business_id", businessId)
        .order("id", { ascending: true })
    );

    const matches = allSales.filter(sale =>
      String(sale.id).slice(0, 8).toUpperCase() === receiptRef
    );

    if (!matches.length) {
      customerLookupStatus.textContent = "No matching receipt was found in this business.";
      return;
    }
    if (matches.length > 1) {
      customerLookupStatus.textContent =
        "This receipt reference matches multiple sales. No profile was opened for safety.";
      return;
    }

    const matchedSale = matches[0];
    const phone = (matchedSale.customer_phone || "").trim();
    const name = (matchedSale.customer_name || "").trim();
    const nameLooksLikePhone = !phone && /^(?:\+?254|0)[71]\d{8}$/.test(name);
    const displayPhone = phone || (nameLooksLikePhone ? name : "");
    const displayName = nameLooksLikePhone ? "" : name;
    let customerSales = [matchedSale];
    let identityNote = "";

    if (phone) {
      customerSales = await customerLookupAllPages(() =>
        supabaseClient.from("sales")
          .select("id,business_id,total_amount,payment_method,sold_at,customer_name,customer_phone")
          .eq("business_id", businessId)
          .eq("customer_phone", phone)
          .order("sold_at", { ascending: false })
      );
    } else if (name) {
      customerSales = await customerLookupAllPages(() =>
        supabaseClient.from("sales")
          .select("id,business_id,total_amount,payment_method,sold_at,customer_name,customer_phone")
          .eq("business_id", businessId)
          .eq("customer_name", name)
          .order("sold_at", { ascending: false })
      );
      identityNote = nameLooksLikePhone
        ? "This phone number was saved in the customer name field. Records were matched using that stored value."
        : "Matched by name because no phone number was saved. Other people with the same name may be included.";
    } else {
      identityNote = "No customer name or phone was saved. Only this receipt's transaction can be shown.";
    }

    const saleIds = customerSales.map(sale => sale.id);
    const saleItems = [];
    for (let i = 0; i < saleIds.length; i += 100) {
      const saleIdBatch = saleIds.slice(i, i + 100);
      const batchItems = await customerLookupAllPages(() =>
        supabaseClient.from("sale_items")
          .select("id,sale_id,product_name,quantity,unit_selling_price,line_total")
          .in("sale_id", saleIdBatch)
          .order("id", { ascending: true })
      );
      saleItems.push(...batchItems);
    }

    let debts = [];
    let payments = [];
    let debtLoadError = false;

    if (phone || name) {
      try {
        const debtQuery = () => {
          let query = supabaseClient.from("debts")
            .select("id,business_id,sale_id,customer_name,customer_phone,original_amount,due_date,created_at")
            .eq("business_id", businessId);
          query = phone ? query.eq("customer_phone", phone) : query.eq("customer_name", name);
          return query.order("created_at", { ascending: false });
        };

        debts = await customerLookupAllPages(debtQuery);

        const debtIds = debts.map(debt => debt.id);
        for (let i = 0; i < debtIds.length; i += 100) {
          const debtIdBatch = debtIds.slice(i, i + 100);
          const batchPayments = await customerLookupAllPages(() =>
            supabaseClient.from("debt_payments")
              .select("id,business_id,debt_id,amount,payment_method,recorded_by,paid_at")
              .eq("business_id", businessId)
              .in("debt_id", debtIdBatch)
              .order("paid_at", { ascending: true })
          );
          payments.push(...batchPayments);
        }
      } catch (debtError) {
        console.error("Customer debt history loading failed:", debtError);
        debtLoadError = true;
        debts = [];
        payments = [];
      }
    }

    const totalSpent = customerSales.reduce(
      (sum, sale) => sum + (Number(sale.total_amount) || 0), 0
    );
    const paidByDebt = new Map();
    payments.forEach(payment => {
      paidByDebt.set(payment.debt_id,
        (paidByDebt.get(payment.debt_id) || 0) + (Number(payment.amount) || 0));
    });
    const outstanding = debts.reduce((sum, debt) =>
      sum + Math.max(0, (Number(debt.original_amount) || 0) -
        (paidByDebt.get(debt.id) || 0)), 0);

    const results = customerLookupResults;
    results.replaceChildren();

    const profile = customerLookupSection(results, "Customer profile");
    customerLookupText(profile, "h3",
      displayName || (nameLooksLikePhone ? "Customer name not recorded" : "Walk-in customer"),
      "customer-profile-name");
    customerLookupText(profile, "p", "Phone: " + (displayPhone || "Not recorded"));
    customerLookupText(profile, "p", "Purchases: " + customerSales.length);
    customerLookupText(profile, "p", "Total purchase value: " + customerLookupMoney(totalSpent));
    customerLookupText(profile, "p", "Outstanding debt: " + (debtLoadError ? "Unavailable — could not load debt records" : customerLookupMoney(outstanding)));
    customerLookupText(profile, "p", "Most recent purchase: " +
      customerLookupDate(customerSales[0] && customerSales[0].sold_at));
    if (identityNote) customerLookupText(profile, "p", identityNote, "customer-lookup-note");

    const history = customerLookupSection(results, "Complete purchase history");
    customerSales.forEach(sale => {
      const card = document.createElement("article");
      card.className = "customer-transaction-card";
      customerLookupText(card, "strong", "Receipt: " + String(sale.id).slice(0, 8).toUpperCase());
      customerLookupText(card, "p", customerLookupDate(sale.sold_at));
      customerLookupText(card, "p", "Total: " + customerLookupMoney(sale.total_amount));
      customerLookupText(card, "p", "Payment: " + (sale.payment_method || "Not recorded"));

      const items = saleItems.filter(item => item.sale_id === sale.id);
      if (items.length) {
        const list = document.createElement("ul");
        items.forEach(item => customerLookupText(list, "li",
          `${item.product_name || "Item"} × ${Number(item.quantity) || 0} — ${customerLookupMoney(item.line_total)}`));
        card.appendChild(list);
      } else {
        customerLookupText(card, "p", "No item details recorded.");
      }

      const receiptButton = document.createElement("button");
      receiptButton.type = "button";
      receiptButton.className = "history-receipt-button";
      receiptButton.textContent = "Open receipt";
      receiptButton.addEventListener("click", () => openSaleReceipt(sale.id));
      card.appendChild(receiptButton);
      history.appendChild(card);
    });

    const debtSection = customerLookupSection(results, "Credit account and repayments");
    if (debtLoadError) {
      customerLookupText(debtSection, "p",
        "Debt records or repayment history could not be loaded. Please try again.");
    } else if (!debts.length) {
      customerLookupText(debtSection, "p", "No credit accounts were found for this customer.");
    } else {
      debts.forEach(debt => {
        const paid = paidByDebt.get(debt.id) || 0;
        const remaining = Math.max(0, (Number(debt.original_amount) || 0) - paid);
        const card = document.createElement("article");
        card.className = "customer-transaction-card";
        customerLookupText(card, "strong", "Credit account");
        customerLookupText(card, "p", "Original amount: " + customerLookupMoney(debt.original_amount));
        customerLookupText(card, "p", "Amount repaid: " + customerLookupMoney(paid));
        customerLookupText(card, "p", "Balance remaining: " + customerLookupMoney(remaining));
        customerLookupText(card, "p", "Due date: " + (debt.due_date || "Not set"));

        const debtPayments = payments.filter(payment => payment.debt_id === debt.id);
        if (debtPayments.length) {
          customerLookupText(card, "strong", "Repayment history");
          const list = document.createElement("ul");
          debtPayments.forEach(payment => customerLookupText(list, "li",
            `${customerLookupDate(payment.paid_at)} — ${customerLookupMoney(payment.amount)} (${payment.payment_method || "Method not recorded"})`));
          card.appendChild(list);
        } else {
          customerLookupText(card, "p", "No repayments recorded.");
        }
        debtSection.appendChild(card);
      });
    }

    results.classList.remove("hidden");
    customerLookupStatus.textContent =
      "Customer records loaded. " + customerSales.length + " transaction(s) found.";
  } catch (error) {
    console.error("Customer receipt lookup failed:", error);
    customerLookupStatus.textContent =
      "We couldn't load this customer's records. Check your connection and try again.";
  } finally {
    customerLookupButton.disabled = false;
  }
}

customerLookupButton.addEventListener("click", lookupCustomerByReceipt);
customerReceiptInput.addEventListener("keydown", event => {
  if (event.key === "Enter") lookupCustomerByReceipt();
});


document.getElementById("history-search-button").addEventListener("click", () => {
  salesHistoryPage = 0;
  loadFullSalesHistory();
});

document.getElementById("history-reset-button").addEventListener("click", () => {
  document.getElementById("history-customer-search").value = "";
  document.getElementById("history-payment-filter").value = "";
  document.getElementById("history-date-from").value = "";
  document.getElementById("history-date-to").value = "";
  salesHistoryPage = 0;
  loadFullSalesHistory();
});

document.getElementById("history-previous-button").addEventListener("click", () => {
  if (salesHistoryPage > 0) {
    salesHistoryPage--;
    loadFullSalesHistory();
  }
});

document.getElementById("history-next-button").addEventListener("click", () => {
  salesHistoryPage++;
  loadFullSalesHistory();
});


// ======================================
// DUKAPULSE DEBTORS & COLLECTIONS V1
// ======================================

let debtRecordsCache = [];
let debtPaymentsCache = [];

function getDebtCustomerKey(debt) {
  const phone = (debt.customer_phone || "").replace(/\s+/g, "");
  return phone
    ? `phone:${phone}`
    : `name:${(debt.customer_name || "").trim().toLowerCase()}`;
}

function getLocalDateString() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");
}

function formatDebtDate(value) {
  if (!value) return "No due date";

  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function getDebtPaymentTotal(debtId) {
  return debtPaymentsCache
    .filter(payment => payment.debt_id === debtId)
    .reduce((total, payment) => total + Number(payment.amount || 0), 0);
}

function getDebtBalance(debt) {
  return Math.max(
    0,
    Number(debt.original_amount || 0) - getDebtPaymentTotal(debt.id)
  );
}

function setDebtMessage(message) {
  const element = document.getElementById("debtors-message");
  if (element) element.textContent = message;
}

function createDebtActionButton(label, className, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

async function loadDebtors() {
  if (!currentBusinessRecord || !supabaseClient) {
    setDebtMessage("Your business connection is still loading. Please try again.");
    return;
  }

  const body = document.getElementById("debtors-table-body");
  body.innerHTML = `
    <tr><td colspan="7" class="table-empty">Loading customer accounts...</td></tr>
  `;

  setDebtMessage("");

  try {
    const [debtResult, paymentResult] = await Promise.all([
      supabaseClient
        .from("debts")
        .select("id,business_id,sale_id,customer_name,customer_phone,original_amount,due_date,created_at")
        .eq("business_id", currentBusinessRecord.id)
        .order("created_at", { ascending: false }),

      supabaseClient
        .from("debt_payments")
        .select("id,business_id,debt_id,amount,payment_method,recorded_by,paid_at")
        .eq("business_id", currentBusinessRecord.id)
        .order("paid_at", { ascending: false })
    ]);

    if (debtResult.error) throw debtResult.error;
    if (paymentResult.error) throw paymentResult.error;

    debtRecordsCache = debtResult.data || [];
    debtPaymentsCache = paymentResult.data || [];

    renderDebtSummary();
    renderDebtRanking();
    renderDebtorsTable();

  } catch (error) {
    console.error("Debtors loading failed:", error);

    body.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "table-empty";
    cell.textContent = `Could not load debtor accounts: ${error.message}`;
    row.appendChild(cell);
    body.appendChild(row);

    setDebtMessage("Check your connection and Supabase permissions.");
  }
}

function renderDebtSummary() {
  const today = getLocalDateString();

  const outstanding = debtRecordsCache.reduce(
    (sum, debt) => sum + getDebtBalance(debt),
    0
  );

  const collected = debtPaymentsCache.reduce(
    (sum, payment) => sum + Number(payment.amount || 0),
    0
  );

  const activeCustomers = new Set();
  let overdueTotal = 0;
  let overdueCount = 0;

  debtRecordsCache.forEach(debt => {
    const balance = getDebtBalance(debt);

    if (balance > 0) {
      activeCustomers.add(getDebtCustomerKey(debt));
    }

    if (balance > 0 && debt.due_date && debt.due_date < today) {
      overdueTotal += balance;
      overdueCount++;
    }
  });

  document.getElementById("debt-total-outstanding").textContent =
    formatKES(outstanding);

  document.getElementById("debt-total-collected").textContent =
    formatKES(collected);

  document.getElementById("debt-active-count").textContent =
    activeCustomers.size.toLocaleString("en-KE");

  document.getElementById("debt-overdue-total").textContent =
    formatKES(overdueTotal);

  document.getElementById("debt-overdue-count").textContent =
    `${overdueCount} overdue account${overdueCount === 1 ? "" : "s"}`;
}

function renderDebtRanking() {
  const container = document.getElementById("debt-ranking-chart");
  const customers = new Map();

  debtRecordsCache.forEach(debt => {
    const balance = getDebtBalance(debt);
    if (balance <= 0) return;

    const key = getDebtCustomerKey(debt);

    if (!customers.has(key)) {
      customers.set(key, {
        name: debt.customer_name || "Unnamed customer",
        balance: 0
      });
    }

    customers.get(key).balance += balance;
  });

  const ranked = [...customers.values()]
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 8);

  container.textContent = "";

  if (!ranked.length) {
    const empty = document.createElement("p");
    empty.className = "debt-empty";
    empty.textContent = "No outstanding customer balances to rank yet.";
    container.appendChild(empty);
    return;
  }

  const maximum = ranked[0].balance;

  ranked.forEach((customer, index) => {
    const item = document.createElement("div");
    item.className = "debt-rank-item";

    const heading = document.createElement("div");
    heading.className = "debt-rank-heading";

    const name = document.createElement("span");
    name.className = "debt-rank-name";
    name.textContent = `${String(index + 1).padStart(2, "0")}  ${customer.name}`;

    const amount = document.createElement("strong");
    amount.className = "debt-rank-amount";
    amount.textContent = formatKES(customer.balance);

    heading.append(name, amount);

    const track = document.createElement("div");
    track.className = "debt-rank-track";

    const bar = document.createElement("div");
    bar.className = "debt-rank-bar";
    bar.style.width = `${Math.max(3, customer.balance / maximum * 100)}%`;

    track.appendChild(bar);
    item.append(heading, track);
    container.appendChild(item);
  });
}

function renderDebtorsTable() {
  const body = document.getElementById("debtors-table-body");
  const search = document.getElementById("debt-search").value
    .trim()
    .toLowerCase();

  const filter = document.getElementById("debt-status-filter").value;
  const today = getLocalDateString();

  const filtered = debtRecordsCache.filter(debt => {
    const balance = getDebtBalance(debt);
    const overdue = balance > 0 && debt.due_date && debt.due_date < today;

    const matchesSearch =
      (debt.customer_name || "").toLowerCase().includes(search) ||
      (debt.customer_phone || "").toLowerCase().includes(search);

    const matchesStatus =
      filter === "all" ||
      (filter === "paid" && balance <= 0) ||
      (filter === "overdue" && overdue) ||
      (filter === "outstanding" && balance > 0 && !overdue);

    return matchesSearch && matchesStatus;
  });

  body.textContent = "";

  document.getElementById("debt-record-count").textContent =
    `${filtered.length} record${filtered.length === 1 ? "" : "s"}`;

  if (!filtered.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "table-empty";
    cell.textContent = debtRecordsCache.length
      ? "No accounts match your search or filter."
      : "No credit accounts recorded yet.";
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  filtered.forEach(debt => {
    const balance = getDebtBalance(debt);
    const paid = getDebtPaymentTotal(debt.id);
    const overdue = balance > 0 && debt.due_date && debt.due_date < today;

    const row = document.createElement("tr");

    const customerCell = document.createElement("td");
    const customerName = document.createElement("strong");
    customerName.textContent = debt.customer_name || "Unnamed customer";
    customerCell.appendChild(customerName);

    if (debt.customer_phone) {
      const phone = document.createElement("small");
      phone.className = "debt-customer-phone";
      phone.textContent = debt.customer_phone;
      customerCell.appendChild(phone);
    }

    row.appendChild(customerCell);
    addTableCell(row, formatKES(debt.original_amount));
    addTableCell(row, formatKES(paid));
    addTableCell(row, formatKES(balance));
    addTableCell(row, formatDebtDate(debt.due_date));

    const statusCell = document.createElement("td");
    const status = document.createElement("span");
    status.className = balance <= 0
      ? "debt-status debt-status-paid"
      : overdue
        ? "debt-status debt-status-overdue"
        : "debt-status debt-status-open";

    status.textContent = balance <= 0
      ? "Paid"
      : overdue
        ? "Overdue"
        : "Outstanding";

    statusCell.appendChild(status);
    row.appendChild(statusCell);

    const actions = document.createElement("td");
    actions.className = "debt-row-actions";

    if (balance > 0) {
      actions.appendChild(
        createDebtActionButton("Record payment", "debt-action-button", () => {
          openDebtPayment(debt);
        })
      );
    }

    actions.appendChild(
      createDebtActionButton("History", "debt-history-button", () => {
        openDebtHistory(debt);
      })
    );

    row.appendChild(actions);
    body.appendChild(row);
  });
}

function openDebtPayment(debt) {
  const panel = document.getElementById("debt-payment-panel");
  const amount = document.getElementById("debt-payment-amount");
  const balance = getDebtBalance(debt);

  document.getElementById("debt-payment-id").value = debt.id;
  document.getElementById("debt-payment-customer").textContent =
    `${debt.customer_name} · Outstanding: ${formatKES(balance)}`;

  amount.value = "";
  amount.max = balance.toFixed(2);
  document.getElementById("debt-payment-method").value = "Cash";
  document.getElementById("debt-payment-message").textContent = "";

  panel.classList.remove("hidden");
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
  amount.focus();
}

function closeDebtPayment() {
  document.getElementById("debt-payment-form").reset();
  document.getElementById("debt-payment-panel").classList.add("hidden");
  document.getElementById("debt-payment-message").textContent = "";
}

async function openDebtHistory(debt) {
  const panel = document.getElementById("debt-history-panel");
  const body = document.getElementById("debt-history-body");

  document.getElementById("debt-history-customer").textContent =
    `${debt.customer_name} · ${debt.customer_phone || "No phone number"}`;

  body.textContent = "";

  const payments = debtPaymentsCache.filter(
    payment => payment.debt_id === debt.id
  );

  if (!payments.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.className = "table-empty";
    cell.textContent = "No payments have been recorded for this account.";
    row.appendChild(cell);
    body.appendChild(row);
  } else {
    payments.forEach(payment => {
      const row = document.createElement("tr");

      const date = new Date(payment.paid_at);
      addTableCell(
        row,
        Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-KE")
      );
      addTableCell(row, formatKES(payment.amount));
      addTableCell(row, payment.payment_method || "—");

      body.appendChild(row);
    });
  }

  panel.classList.remove("hidden");
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
}

document.getElementById("debt-search").addEventListener("input", renderDebtorsTable);
document.getElementById("debt-status-filter").addEventListener("change", renderDebtorsTable);

document.getElementById("cancel-debt-payment").addEventListener("click", closeDebtPayment);
document.getElementById("close-debt-history").addEventListener("click", () => {
  document.getElementById("debt-history-panel").classList.add("hidden");
});

document.getElementById("debt-payment-form").addEventListener("submit", async event => {
  event.preventDefault();

  const button = document.getElementById("save-debt-payment");
  const debtId = document.getElementById("debt-payment-id").value;
  const amount = Number(document.getElementById("debt-payment-amount").value);
  const method = document.getElementById("debt-payment-method").value;
  const debt = debtRecordsCache.find(item => item.id === debtId);

  if (!debt) {
    document.getElementById("debt-payment-message").textContent =
      "Customer account could not be found. Refresh the page.";
    return;
  }

  const balance = getDebtBalance(debt);

  if (!Number.isFinite(amount) || amount <= 0) {
    document.getElementById("debt-payment-message").textContent =
      "Enter a valid payment amount greater than zero.";
    return;
  }

  if (amount > balance + 0.000001) {
    document.getElementById("debt-payment-message").textContent =
      `Payment cannot exceed the outstanding balance of ${formatKES(balance)}.`;
    return;
  }

  button.disabled = true;
  button.textContent = "Saving payment...";
  document.getElementById("debt-payment-message").textContent =
    "Recording payment securely...";

  try {
    const { error } = await supabaseClient.rpc("record_debt_payment", {
      p_debt_id: debtId,
      p_amount: amount,
      p_payment_method: method
    });

    if (error) throw error;

    document.getElementById("debt-payment-message").textContent =
      "Payment recorded successfully.";

    await loadDebtors();
    closeDebtPayment();

  } catch (error) {
    console.error("Debt payment failed:", error);
    document.getElementById("debt-payment-message").textContent =
      error.message || "Could not record this payment.";
  } finally {
    button.disabled = false;
    button.textContent = "Save payment";
  }
});


// DUKAPULSE SETTINGS UPGRADE V1
(() => {
  const byId = id => document.getElementById(id);
  const lowStockKey = "dukapulse:settings:low-stock-reminders";
  const themeKey = "dukapulse:theme";

  function setSettingsMessage(id, message, isError = false) {
    const element = byId(id);
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-error", isError);
  }

  function applyLowStockPreference() {
    const enabled = localStorage.getItem(lowStockKey) !== "false";
    const list = byId("dashboard-low-stock-list");
    const count = byId("dashboard-low-stock-count");

    if (list) {
      list.hidden = !enabled;
      list.setAttribute("aria-hidden", String(!enabled));
    }
    if (count) {
      count.hidden = !enabled;
      count.setAttribute("aria-hidden", String(!enabled));
    }
    return enabled;
  }

  function applyTheme(theme) {
    const selected = theme === "dark" ? "dark" : "light";
    document.body.classList.toggle("dark-theme", selected === "dark");
    localStorage.setItem(themeKey, selected);

    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      const active = button.dataset.themeChoice === selected;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  async function loadAccountEmail() {
    if (!supabaseClient) return;
    const { data, error } = await supabaseClient.auth.getUser();
    const target = byId("settings-account-email");
    if (!target) return;
    target.textContent = error ? "Unable to load account email" : (data.user?.email || "Email unavailable");
  }

  const businessNameInput = byId("settings-business-name");
  if (businessNameInput) {
    const observer = new MutationObserver(() => {
      if (typeof currentBusinessRecord !== "undefined" && currentBusinessRecord) {
        businessNameInput.value = currentBusinessRecord.business_name || currentBusinessRecord.name || "";
      }
    });
    observer.observe(businessNameInput, { attributes: true, attributeFilter: ["value"] });
    if (typeof currentBusinessRecord !== "undefined" && currentBusinessRecord) {
      businessNameInput.value = currentBusinessRecord.business_name || currentBusinessRecord.name || "";
    }
  }

  const passwordForm = byId("settings-password-form");
  if (passwordForm) {
    passwordForm.addEventListener("submit", async event => {
      event.preventDefault();
      const password = byId("settings-new-password").value;
      const confirmation = byId("settings-confirm-password").value;

      if (password.length < 8) {
        setSettingsMessage("settings-password-message", "Use at least 8 characters.", true);
        return;
      }
      if (password !== confirmation) {
        setSettingsMessage("settings-password-message", "The passwords do not match.", true);
        return;
      }
      if (!supabaseClient) {
        setSettingsMessage("settings-password-message", "Account service is unavailable.", true);
        return;
      }

      setSettingsMessage("settings-password-message", "Updating your password…");
      const { error } = await supabaseClient.auth.updateUser({ password });
      if (error) {
        setSettingsMessage("settings-password-message", error.message, true);
        return;
      }
      passwordForm.reset();
      setSettingsMessage("settings-password-message", "Password updated successfully.");
    });
  }

  const logoutButton = byId("settings-logout-button");
  if (logoutButton) {
    logoutButton.addEventListener("click", () => {
      const existingLogout = byId("logout-button");
      if (existingLogout) existingLogout.click();
    });
  }

  const lowStockToggle = byId("settings-low-stock-toggle");
  if (lowStockToggle) {
    lowStockToggle.checked = applyLowStockPreference();
    lowStockToggle.addEventListener("change", () => {
      localStorage.setItem(lowStockKey, String(lowStockToggle.checked));
      applyLowStockPreference();
      setSettingsMessage(
        "settings-notification-message",
        lowStockToggle.checked ? "Low-stock reminders are enabled." : "Low-stock reminders are paused."
      );
    });
  }

  document.querySelectorAll("[data-theme-choice]").forEach(button => {
    button.addEventListener("click", () => {
      applyTheme(button.dataset.themeChoice);
      setSettingsMessage("settings-theme-message", "Appearance preference saved on this device.");
    });
  });
  applyTheme(localStorage.getItem(themeKey) || "dark");

  const helpSearch = byId("settings-help-search");
  if (helpSearch) {
    helpSearch.addEventListener("input", () => {
      const query = helpSearch.value.trim().toLowerCase();
      const articles = [...document.querySelectorAll(".settings-help-article")];
      let visible = 0;
      articles.forEach(article => {
        const matches = !query ||
          (article.textContent + " " + (article.dataset.helpTerms || "")).toLowerCase().includes(query);
        article.hidden = !matches;
        if (matches) visible++;
      });
      byId("settings-help-empty").hidden = visible !== 0;
    });
  }

  const exportButton = byId("settings-export-button");
  if (exportButton) {
    exportButton.addEventListener("click", async () => {
      if (!supabaseClient || typeof currentBusinessRecord === "undefined" ||
          !currentBusinessRecord?.id) {
        setSettingsMessage("settings-export-message", "Your business is not ready. Please try again after loading your dashboard.", true);
        return;
      }
      if (typeof fetchAllRows !== "function") {
        setSettingsMessage("settings-export-message", "The data export service is unavailable.", true);
        return;
      }

      exportButton.disabled = true;
      setSettingsMessage("settings-export-message", "Preparing your business backup…");

      try {
        const businessId = currentBusinessRecord.id;
        const tables = ["products", "sales", "expenses", "debts", "debt_payments"];
        const exported = {};

        for (const table of tables) {
          exported[table] = await fetchAllRows(() =>
            supabaseClient.from(table).select("*")
              .eq("business_id", businessId)
              .order("id", { ascending: true })
          );
        }

        const saleIds = exported.sales.map(sale => sale.id).filter(Boolean);
        exported.sale_items = [];

        for (let index = 0; index < saleIds.length; index += 100) {
          const batchIds = saleIds.slice(index, index + 100);
          const batch = await fetchAllRows(() =>
            supabaseClient.from("sale_items").select("*")
              .in("sale_id", batchIds)
              .order("id", { ascending: true })
          );
          exported.sale_items.push(...batch);
        }

        const backup = {
          application: "DUKAPULSE",
          exported_at: new Date().toISOString(),
          business: currentBusinessRecord,
          data: exported
        };

        const blob = new Blob([JSON.stringify(backup, null, 2)], {
          type: "application/json"
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const date = new Date().toISOString().slice(0, 10);
        link.href = url;
        link.download = `dukapulse-backup-${date}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);

        setSettingsMessage("Your business backup has been prepared and downloaded.");
      } catch (error) {
        console.error("Business data export failed:", error);
        setSettingsMessage("Export failed: " + (error.message || "Please try again."), true);
      } finally {
        exportButton.disabled = false;
      }
    });
  }

  loadAccountEmail();
  applyLowStockPreference();

  // Keep the dashboard reminder preference applied after its content refreshes.
  const lowStockList = byId("dashboard-low-stock-list");
  if (lowStockList && window.MutationObserver) {
    new MutationObserver(() => {
      if (localStorage.getItem(lowStockKey) === "false") {
        lowStockList.hidden = true;
        lowStockList.setAttribute("aria-hidden", "true");
      }
    }).observe(lowStockList, { childList: true, subtree: true });
  }
})();


// ============================================================
// DUKAPULSE — INVENTORY INTELLIGENCE
// Separate read-only analytics view; no existing metrics changed.
// ============================================================

let iiProducts = [];
let iiEventsBound = false;
let iiLoading = false;

function iiNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function iiText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function iiStatus(product) {
  const quantity = iiNumber(product.quantity);
  const threshold = iiNumber(product.low_stock_threshold);
  if (quantity <= 0) return "out";
  if (quantity <= threshold) return "low";
  return "healthy";
}

function iiElement(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined && value !== null) element.textContent = String(value);
  return element;
}

function iiRenderList(id, products, detail) {
  const container = document.getElementById(id);
  if (!container) return;
  container.replaceChildren();

  if (!products.length) {
    container.appendChild(iiElement("p", "ii-empty", "No matching records."));
    return;
  }

  products.forEach(product => {
    const row = iiElement("div", "ii-list-row");
    const name = iiElement("strong", "", product.product_name || "Unnamed product");
    const sub = iiElement("span", "", detail(product));
    row.append(name, sub);
    container.appendChild(row);
  });
}

function iiRenderProducts() {
  const body = document.getElementById("ii-products-body");
  if (!body) return;

  const search = (document.getElementById("ii-search")?.value || "").trim().toLowerCase();
  const category = document.getElementById("ii-category")?.value || "";
  const status = document.getElementById("ii-status-filter")?.value || "";

  const filtered = iiProducts.filter(product => {
    const name = String(product.product_name || "").toLowerCase();
    const sku = String(product.sku || "").toLowerCase();
    const productCategory = String(product.category || "Uncategorised");
    return (!search || name.includes(search) || sku.includes(search)) &&
      (!category || productCategory === category) &&
      (!status || iiStatus(product) === status);
  });

  iiText("ii-product-count", `${filtered.length} of ${iiProducts.length} products`);
  body.replaceChildren();

  if (!filtered.length) {
    const row = document.createElement("tr");
    const cell = iiElement("td", "table-empty", "No products match these filters.");
    cell.colSpan = 9;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  filtered.forEach(product => {
    const row = document.createElement("tr");
    const statusValue = iiStatus(product);
    const nameCell = document.createElement("td");
    nameCell.dataset.label = "Product / SKU";
    nameCell.appendChild(iiElement("strong", "", product.product_name || "Unnamed product"));
    nameCell.appendChild(iiElement("small", "ii-sku", product.sku || "No SKU"));
    row.appendChild(nameCell);

    const labels = [
      "Category",
      "In stock",
      "Units sold",
      "Buying price",
      "Selling price",
      "Stock value"
    ];

    const values = [
      product.category || "Uncategorised",
      iiNumber(product.quantity).toLocaleString("en-KE"),
      iiNumber(product.ii_units_sold).toLocaleString("en-KE"),
      formatKES(product.cost_price),
      formatKES(product.selling_price),
      formatKES(iiNumber(product.quantity) * iiNumber(product.cost_price))
    ];

    values.forEach((value, index) => {
      const cell = document.createElement("td");
      cell.dataset.label = labels[index];
      cell.textContent = value;
      row.appendChild(cell);
    });

    const profitCell = document.createElement("td");
    profitCell.dataset.label = "Historical profit";
    if (!product.ii_units_sold) {
      profitCell.textContent = "No sales";
    } else if (!product.ii_cost_complete) {
      profitCell.textContent = "Incomplete cost data";
    } else {
      profitCell.textContent = formatKES(product.ii_profit);
      profitCell.className = product.ii_profit >= 0 ? "ii-profit-positive" : "ii-profit-negative";
    }
    row.appendChild(profitCell);

    const statusCell = document.createElement("td");
    statusCell.dataset.label = "Stock status";
    const statusBadge = iiElement(
      "span",
      `ii-status-badge ${statusValue}`,
      statusValue === "out" ? "Out of stock" :
        statusValue === "low" ? "Low stock" : "Healthy"
    );
    statusCell.appendChild(statusBadge);
    row.appendChild(statusCell);
    body.appendChild(row);
  });
}

function iiBindEvents() {
  if (iiEventsBound) return;
  iiEventsBound = true;

  ["ii-search", "ii-category", "ii-status-filter"].forEach(id => {
    const element = document.getElementById(id);
    if (element) {
      element.addEventListener(id === "ii-search" ? "input" : "change", iiRenderProducts);
    }
  });

  document.getElementById("ii-clear-filters")?.addEventListener("click", () => {
    document.getElementById("ii-search").value = "";
    document.getElementById("ii-category").value = "";
    document.getElementById("ii-status-filter").value = "";
    iiRenderProducts();
  });

  document.getElementById("inventory-intelligence-refresh")?.addEventListener("click", () => {
    loadInventoryIntelligence(true);
  });
}

async function loadInventoryIntelligence(forceRefresh = false) {
  if (iiLoading) return;
  if (!currentBusinessRecord?.id || !supabaseClient) {
    iiText("inventory-intelligence-status", "Your business account is not ready. Please try again.");
    return;
  }

  iiBindEvents();
  if (!navigator.onLine) {
    iiText("inventory-intelligence-status", "You're currently offline. Connect to the internet to load the latest records.");
    return;
  }

  iiLoading = true;
  iiText("inventory-intelligence-status", "Loading your business inventory and sales records…");

  const body = document.getElementById("ii-products-body");
  if (body) {
    body.replaceChildren();
    const row = document.createElement("tr");
    const cell = iiElement("td", "table-empty", "Loading your records…");
    cell.colSpan = 9;
    row.appendChild(cell);
    body.appendChild(row);
  }

  try {
    const businessId = currentBusinessRecord.id;

    const [products, sales] = await Promise.all([
      fetchAllRows(() => supabaseClient
        .from("products")
        .select("id, product_name, category, sku, cost_price, selling_price, quantity, low_stock_threshold")
        .eq("business_id", businessId)
        .order("product_name", { ascending: true })),
      fetchAllRows(() => supabaseClient
        .from("sales")
        .select("id, sold_at")
        .eq("business_id", businessId))
    ]);

    const saleIds = sales.map(sale => sale.id).filter(Boolean);
    const recentCutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
    const saleDates = new Map(sales.map(sale => [
      String(sale.id), new Date(sale.sold_at).getTime()
    ]));
    const saleItems = await fetchSaleItemsInBatches(
      saleIds,
      "id, sale_id, product_id, product_name, quantity, unit_selling_price, unit_cost_price, line_total"
    );

    const byId = new Map();
    const byName = new Map();

    products.forEach(product => {
      const record = {
        ...product,
        ii_units_sold: 0,
        ii_recent_units_sold: 0,
        ii_revenue: 0,
        ii_cost: 0,
        ii_profit: 0,
        ii_cost_complete: true
      };
      byId.set(String(product.id), record);
      const key = String(product.product_name || "").trim().toLowerCase();
      if (key) {
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push(record);
      }
    });

    saleItems.forEach(item => {
      let product = item.product_id ? byId.get(String(item.product_id)) : null;

      // Name fallback is used only when the name uniquely identifies a product.
      if (!product && item.product_name) {
        const matches = byName.get(String(item.product_name).trim().toLowerCase()) || [];
        if (matches.length === 1) product = matches[0];
      }
      if (!product) return;

      const quantity = iiNumber(item.quantity);
      const revenue = item.line_total !== null && item.line_total !== undefined
        ? iiNumber(item.line_total)
        : quantity * iiNumber(item.unit_selling_price);

      product.ii_units_sold += quantity;
      const soldAt = saleDates.get(String(item.sale_id));
      if (Number.isFinite(soldAt) && soldAt >= recentCutoff) {
        product.ii_recent_units_sold += quantity;
      }
      product.ii_revenue += revenue;

      if (item.unit_cost_price === null || item.unit_cost_price === undefined ||
          item.unit_cost_price === "") {
        product.ii_cost_complete = false;
      } else {
        product.ii_cost += quantity * iiNumber(item.unit_cost_price);
      }
    });

    products.forEach(product => {
      const record = byId.get(String(product.id));
      record.ii_profit = record.ii_revenue - record.ii_cost;
    });

    iiProducts = Array.from(byId.values());

    const totalProducts = iiProducts.length;
    const totalUnits = iiProducts.reduce((sum, p) => sum + iiNumber(p.quantity), 0);
    const stockCost = iiProducts.reduce((sum, p) =>
      sum + iiNumber(p.quantity) * iiNumber(p.cost_price), 0);
    const potential = iiProducts.reduce((sum, p) =>
      sum + iiNumber(p.quantity) * iiNumber(p.selling_price), 0);

    const healthy = iiProducts.filter(p => iiStatus(p) === "healthy").length;
    const low = iiProducts.filter(p => iiStatus(p) === "low").length;
    const out = iiProducts.filter(p => iiStatus(p) === "out").length;

    iiText("ii-total-products", totalProducts.toLocaleString("en-KE"));
    iiText("ii-total-units", totalUnits.toLocaleString("en-KE"));
    iiText("ii-stock-cost", formatKES(stockCost));
    iiText("ii-stock-potential", formatKES(potential));
    iiText("ii-low-stock", low.toLocaleString("en-KE"));
    iiText("ii-out-stock", out.toLocaleString("en-KE"));

    iiText("ii-health-total", `${totalProducts} products`);
    iiText("ii-healthy-count", healthy.toLocaleString("en-KE"));
    iiText("ii-low-count", low.toLocaleString("en-KE"));
    iiText("ii-out-count", out.toLocaleString("en-KE"));

    const denominator = totalProducts || 1;
    document.getElementById("ii-health-healthy").style.width = `${healthy / denominator * 100}%`;
    document.getElementById("ii-health-low").style.width = `${low / denominator * 100}%`;
    document.getElementById("ii-health-out").style.width = `${out / denominator * 100}%`;

    const categorySelect = document.getElementById("ii-category");
    const previousCategory = categorySelect.value;
    const categories = [...new Set(iiProducts.map(p =>
      String(p.category || "Uncategorised")
    ))].sort((a, b) => a.localeCompare(b));

    categorySelect.replaceChildren();
    categorySelect.appendChild(new Option("All categories", ""));
    categories.forEach(category => categorySelect.appendChild(new Option(category, category)));
    if (categories.includes(previousCategory)) categorySelect.value = previousCategory;

    const best = iiProducts.filter(p => p.ii_units_sold > 0)
      .sort((a, b) => b.ii_units_sold - a.ii_units_sold).slice(0, 5);
    const slow = iiProducts.filter(p => p.ii_units_sold > 0)
      .sort((a, b) => a.ii_recent_units_sold - b.ii_recent_units_sold)
      .slice(0, 5);
    const attention = iiProducts.filter(p => iiStatus(p) !== "healthy")
      .sort((a, b) => (iiStatus(a) === "out" ? -1 : 1) -
        (iiStatus(b) === "out" ? -1 : 1)).slice(0, 8);
    const noSales = iiProducts.filter(p => p.ii_units_sold === 0).slice(0, 8);

    iiRenderList("ii-best-sellers", best, p => `${p.ii_units_sold.toLocaleString("en-KE")} units sold`);
    iiRenderList("ii-slow-movers", slow, p => `${p.ii_recent_units_sold.toLocaleString("en-KE")} units in the last 30 days`);
    iiRenderList("ii-stock-attention", attention, p =>
      iiStatus(p) === "out" ? "Out of stock" : `${iiNumber(p.quantity)} remaining · Low stock`);
    iiRenderList("ii-no-sales", noSales, p => `${iiNumber(p.quantity)} units currently in stock`);

    iiRenderProducts();
    iiText(
      "inventory-intelligence-status",
      `Updated from ${totalProducts.toLocaleString("en-KE")} products and ${saleItems.length.toLocaleString("en-KE")} recorded sale items.`
    );
  } catch (error) {
    console.error("Inventory Intelligence load failed:", error);
    iiText(
      "inventory-intelligence-status",
      "We couldn't load your inventory insights. Check your connection and try refreshing."
    );
    if (body) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = iiElement("td", "table-empty", "Your records could not be loaded. Please refresh and try again.");
      cell.colSpan = 9;
      row.appendChild(cell);
      body.appendChild(row);
    }
  } finally {
    iiLoading = false;
  }
}


// ============================================================
// DUKAPULSE BUSINESS DOCUMENTS — INVOICE GENERATOR
// This module creates printable invoices only. It does not
// create sales, update inventory, or modify customer debts.
// ============================================================

function dpInvoiceLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function dpInvoiceNewNumber() {
  const now = new Date();
  const date = now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0");
  const time = String(now.getHours()).padStart(2, "0") +
    String(now.getMinutes()).padStart(2, "0") +
    String(now.getSeconds()).padStart(2, "0");
  return "INV-" + date + "-" + time;
}

function dpInvoiceMoney(amount) {
  return typeof formatKES === "function"
    ? formatKES(amount)
    : "KSh " + Number(amount || 0).toFixed(2);
}

function dpInvoiceAddItem() {
  const container = document.getElementById("dp-invoice-items");
  if (!container) return;

  const row = document.createElement("div");
  row.className = "dp-invoice-item-row";

  const productLabel = document.createElement("label");
  productLabel.textContent = "Inventory product";
  const productSelect = document.createElement("select");
  productSelect.className = "dp-invoice-product";
  const emptyOption = document.createElement("option");
  emptyOption.value = "";
  emptyOption.textContent = "Custom item";
  productSelect.appendChild(emptyOption);

  (Array.isArray(inventoryProducts) ? inventoryProducts : []).forEach(product => {
    const option = document.createElement("option");
    option.value = product.id;
    option.textContent = product.product_name || "Unnamed product";
    productSelect.appendChild(option);
  });
  productLabel.appendChild(productSelect);

  const nameLabel = document.createElement("label");
  nameLabel.textContent = "Item description";
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "dp-invoice-item-name";
  nameInput.maxLength = 140;
  nameInput.placeholder = "Product or service";
  nameLabel.appendChild(nameInput);

  const quantityLabel = document.createElement("label");
  quantityLabel.textContent = "Quantity";
  const quantityInput = document.createElement("input");
  quantityInput.type = "number";
  quantityInput.className = "dp-invoice-item-quantity";
  quantityInput.min = "0.01";
  quantityInput.step = "0.01";
  quantityInput.value = "1";
  quantityLabel.appendChild(quantityInput);

  const priceLabel = document.createElement("label");
  priceLabel.textContent = "Unit price (KSh)";
  const priceInput = document.createElement("input");
  priceInput.type = "number";
  priceInput.className = "dp-invoice-item-price";
  priceInput.min = "0";
  priceInput.step = "0.01";
  priceInput.placeholder = "0.00";
  priceLabel.appendChild(priceInput);

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "invoice-remove-item";
  removeButton.textContent = "Remove";
  removeButton.addEventListener("click", () => {
    row.remove();
    dpInvoiceUpdateTotal();
  });

  productSelect.addEventListener("change", () => {
    const product = (Array.isArray(inventoryProducts) ? inventoryProducts : [])
      .find(item => String(item.id) === productSelect.value);
    if (product) {
      nameInput.value = product.product_name || "";
      priceInput.value = Number(product.selling_price || 0).toFixed(2);
    }
    dpInvoiceUpdateTotal();
  });

  [nameInput, quantityInput, priceInput].forEach(input => {
    input.addEventListener("input", dpInvoiceUpdateTotal);
  });

  row.append(productLabel, nameLabel, quantityLabel, priceLabel, removeButton);
  container.appendChild(row);
  dpInvoiceUpdateTotal();
}

function dpInvoiceReadItems() {
  const rows = Array.from(document.querySelectorAll("#dp-invoice-items .dp-invoice-item-row"));
  return rows.map(row => {
    const name = row.querySelector(".dp-invoice-item-name").value.trim();
    const quantity = Number(row.querySelector(".dp-invoice-item-quantity").value);
    const price = Number(row.querySelector(".dp-invoice-item-price").value);
    return {
      name,
      quantity,
      price,
      total: quantity * price
    };
  }).filter(item => item.name && Number.isFinite(item.quantity) &&
    item.quantity > 0 && Number.isFinite(item.price) && item.price >= 0);
}

function dpInvoiceUpdateTotal() {
  const total = dpInvoiceReadItems().reduce((sum, item) => sum + item.total, 0);
  const target = document.getElementById("dp-invoice-total");
  if (target) target.textContent = dpInvoiceMoney(total);
}

async function loadInvoiceWorkspace() {
  if (typeof loadProducts === "function" && currentBusinessRecord && supabaseClient) {
    try {
      await loadProducts();
    } catch (error) {
      console.error("Invoice product loading failed:", error);
    }
  }

  const container = document.getElementById("dp-invoice-items");
  if (!container) return;

  // Refresh the inventory choices when the Documents section is opened.
  const existingRows = Array.from(container.querySelectorAll(".dp-invoice-item-row"));
  existingRows.forEach(row => {
    const select = row.querySelector(".dp-invoice-product");
    if (!select) return;
    const selected = select.value;
    select.replaceChildren();
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "Custom item";
    select.appendChild(empty);
    (Array.isArray(inventoryProducts) ? inventoryProducts : []).forEach(product => {
      const option = document.createElement("option");
      option.value = product.id;
      option.textContent = product.product_name || "Unnamed product";
      select.appendChild(option);
    });
    select.value = selected;
  });

  if (!container.children.length) dpInvoiceAddItem();
  dpInvoiceUpdateTotal();
}

function dpInvoiceBuildPreview() {
  const customer = document.getElementById("dp-invoice-customer").value.trim();
  const items = dpInvoiceReadItems();

  if (!customer) {
    alert("Please enter the customer's name.");
    return;
  }
  if (!items.length) {
    alert("Please add at least one valid invoice item with a description, quantity and price.");
    return;
  }

  const invoiceNumber = document.getElementById("dp-invoice-number").value.trim();
  const invoiceDate = document.getElementById("dp-invoice-date").value;
  if (!invoiceNumber || !invoiceDate) {
    alert("Please enter the invoice number and issue date.");
    return;
  }

  const businessName = currentBusinessRecord?.business_name || "Business";
  const phone = document.getElementById("dp-invoice-phone").value.trim();
  const address = document.getElementById("dp-invoice-address").value.trim();
  const paper = document.getElementById("dp-invoice-paper");
  const total = items.reduce((sum, item) => sum + item.total, 0);

  paper.replaceChildren();

  const header = document.createElement("div");
  header.className = "invoice-paper-header";
  const brand = document.createElement("div");
  const business = document.createElement("h1");
  business.textContent = businessName;
  const businessCaption = document.createElement("p");
  businessCaption.textContent = "BUSINESS INVOICE";
  brand.append(business, businessCaption);

  const invoiceMeta = document.createElement("div");
  invoiceMeta.className = "invoice-paper-meta";
  const invoiceTitle = document.createElement("h2");
  invoiceTitle.textContent = "INVOICE";
  const numberText = document.createElement("p");
  numberText.textContent = "No: " + invoiceNumber;
  const dateText = document.createElement("p");
  dateText.textContent = "Date: " + invoiceDate;
  invoiceMeta.append(invoiceTitle, numberText, dateText);
  header.append(brand, invoiceMeta);

  const customerBlock = document.createElement("div");
  customerBlock.className = "invoice-paper-customer";
  const billTo = document.createElement("strong");
  billTo.textContent = "BILL TO";
  const customerName = document.createElement("p");
  customerName.textContent = customer;
  customerBlock.append(billTo, customerName);
  if (phone) {
    const phoneText = document.createElement("p");
    phoneText.textContent = phone;
    customerBlock.appendChild(phoneText);
  }
  if (address) {
    const addressText = document.createElement("p");
    addressText.textContent = address;
    customerBlock.appendChild(addressText);
  }

  const table = document.createElement("table");
  table.className = "invoice-paper-table";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  ["Description", "Qty", "Unit price", "Amount"].forEach(label => {
    const th = document.createElement("th");
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  const tbody = document.createElement("tbody");

  items.forEach(item => {
    const tr = document.createElement("tr");
    [item.name, String(item.quantity), dpInvoiceMoney(item.price), dpInvoiceMoney(item.total)]
      .forEach(value => {
        const td = document.createElement("td");
        td.textContent = value;
        tr.appendChild(td);
      });
    tbody.appendChild(tr);
  });

  table.append(thead, tbody);
  const totalBlock = document.createElement("div");
  totalBlock.className = "invoice-paper-total";
  const totalLabel = document.createElement("span");
  totalLabel.textContent = "TOTAL DUE";
  const totalValue = document.createElement("strong");
  totalValue.textContent = dpInvoiceMoney(total);
  totalBlock.append(totalLabel, totalValue);

  const footer = document.createElement("p");
  footer.className = "invoice-paper-footer";
  footer.textContent = "Thank you for your business.";

  paper.append(header, customerBlock, table, totalBlock, footer);

  const modal = document.getElementById("dp-invoice-modal");
  modal.hidden = false;
  document.body.classList.add("invoice-preview-open");
}

function dpInvoiceClosePreview() {
  const modal = document.getElementById("dp-invoice-modal");
  if (modal) modal.hidden = true;
  document.body.classList.remove("invoice-preview-open");
}

function dpInvoiceShareWhatsApp() {
  const customer = document.getElementById("dp-invoice-customer").value.trim();
  const number = document.getElementById("dp-invoice-number").value.trim();
  const items = dpInvoiceReadItems();
  const total = items.reduce((sum, item) => sum + item.total, 0);
  const business = currentBusinessRecord?.business_name || "Business";
  const lines = [
    "Invoice from " + business,
    "Invoice: " + number,
    "Customer: " + customer,
    "",
    ...items.map(item => item.name + " x " + item.quantity + " — " + dpInvoiceMoney(item.total)),
    "",
    "Total: " + dpInvoiceMoney(total),
    "",
    "Please refer to the invoice document for the full details."
  ];
  window.open("https://wa.me/?text=" + encodeURIComponent(lines.join("\n")), "_blank", "noopener,noreferrer");
}

(function dpInvoiceInit() {
  const addButton = document.getElementById("dp-invoice-add-item");
  if (!addButton) return;

  document.getElementById("dp-invoice-number").value = dpInvoiceNewNumber();
  document.getElementById("dp-invoice-date").value = dpInvoiceLocalDate();

  addButton.addEventListener("click", dpInvoiceAddItem);
  document.getElementById("dp-invoice-preview").addEventListener("click", dpInvoiceBuildPreview);
  document.getElementById("dp-invoice-close").addEventListener("click", dpInvoiceClosePreview);
  document.getElementById("dp-invoice-print").addEventListener("click", () => window.print());
  document.getElementById("dp-invoice-whatsapp").addEventListener("click", dpInvoiceShareWhatsApp);

  document.getElementById("dp-invoice-reset").addEventListener("click", () => {
    document.getElementById("dp-invoice-number").value = dpInvoiceNewNumber();
    document.getElementById("dp-invoice-date").value = dpInvoiceLocalDate();
    document.getElementById("dp-invoice-customer").value = "";
    document.getElementById("dp-invoice-phone").value = "";
    document.getElementById("dp-invoice-address").value = "";
    document.getElementById("dp-invoice-items").replaceChildren();
    dpInvoiceAddItem();
    dpInvoiceClosePreview();
  });

  dpInvoiceAddItem();
})();
