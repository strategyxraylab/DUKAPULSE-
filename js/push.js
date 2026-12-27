/*
  DUKAPULSE browser push notifications.
  Reuses existing subscriptions and manages this device only.
*/

(() => {
  "use strict";

  const VAPID_PUBLIC_KEY =
    "BI4baGoZcIFsUoFPafNtE3z5omoZuTzQ6WQ6_D9zeQrHrAafl7K2GGPQIh8xrGzJfPIMm7CU52jhta11UmwrJNY";

  const toggle = document.getElementById("settings-push-toggle");
  const message = document.getElementById("settings-push-message");

  if (!toggle || !message) return;

  let busy = false;

  function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("is-error", isError);
  }

  function isSupported() {
    return Boolean(
      window.isSecureContext &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window
    );
  }

  function decodeVapidKey(base64String) {
    const padding = "=".repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const raw = window.atob(base64);
    return Uint8Array.from(raw, char => char.charCodeAt(0));
  }

  function requireAccount() {
    if (!window.supabase || !supabaseClient) {
      throw new Error("The Supabase service is not ready.");
    }

    if (!currentUser?.id || !currentBusinessRecord?.id) {
      throw new Error("Please sign in and wait for your business dashboard to load.");
    }
  }

  async function getCurrentSubscription() {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();

    return { registration, subscription };
  }

  async function enablePush() {
    if (!isSupported()) {
      throw new Error("This browser does not support secure push notifications.");
    }

    requireAccount();

    const permission = await Notification.requestPermission();

    if (permission !== "granted") {
      throw new Error(
        "Notification permission was not granted. Check your browser settings."
      );
    }

    const { registration } = await getCurrentSubscription();

    // Keep a valid subscription instead of unnecessarily replacing it.
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeVapidKey(VAPID_PUBLIC_KEY)
      });
    }

    const subscriptionData = subscription.toJSON();

    if (
      !subscriptionData.endpoint ||
      !subscriptionData.keys?.p256dh ||
      !subscriptionData.keys?.auth
    ) {
      throw new Error("The browser returned an incomplete push subscription.");
    }

    const { error } = await supabaseClient
      .from("push_subscriptions")
      .upsert({
        user_id: currentUser.id,
        business_id: currentBusinessRecord.id,
        endpoint: subscriptionData.endpoint,
        p256dh: subscriptionData.keys.p256dh,
        auth: subscriptionData.keys.auth,
        user_agent: navigator.userAgent,
        updated_at: new Date().toISOString()
      }, {
        onConflict: "endpoint"
      });

    if (error) {
      throw new Error(
        "The browser subscription exists, but DUKAPULSE could not save it. " +
        error.message
      );
    }

    toggle.checked = true;
    showMessage("Browser push notifications are enabled on this device.");
  }

  async function disablePush() {
    if (!isSupported()) {
      toggle.checked = false;
      showMessage("Browser push notifications are not supported on this device.", true);
      return;
    }

    requireAccount();

    const { subscription } = await getCurrentSubscription();

    if (!subscription) {
      toggle.checked = false;
      showMessage("Browser push notifications are already disabled.");
      return;
    }

    const endpoint = subscription.endpoint;

    // Remove only this device's row for the signed-in business.
    const { error } = await supabaseClient
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", currentUser.id)
      .eq("business_id", currentBusinessRecord.id);

    if (error) {
      throw new Error(
        "Could not remove this device from DUKAPULSE. " + error.message
      );
    }

    const removed = await subscription.unsubscribe();

    if (!removed) {
      throw new Error(
        "The database entry was removed, but the browser could not disable its subscription."
      );
    }

    toggle.checked = false;
    showMessage("Browser push notifications have been disabled on this device.");
  }

  async function refreshPushStatus() {
    if (!isSupported() || Notification.permission !== "granted") {
      toggle.checked = false;
      return;
    }

    if (!currentUser?.id || !currentBusinessRecord?.id || !supabaseClient) {
      toggle.checked = false;
      return;
    }

    try {
      const { subscription } = await getCurrentSubscription();

      if (!subscription) {
        toggle.checked = false;
        return;
      }

      const { data, error } = await supabaseClient
        .from("push_subscriptions")
        .select("id")
        .eq("endpoint", subscription.endpoint)
        .eq("user_id", currentUser.id)
        .eq("business_id", currentBusinessRecord.id)
        .maybeSingle();

      if (error) throw error;

      toggle.checked = Boolean(data);
    } catch (error) {
      console.error("Could not check push status:", error);
      showMessage("Could not verify this device's notification settings.", true);
    }
  }

  toggle.addEventListener("change", async () => {
    if (busy) return;

    busy = true;
    toggle.disabled = true;

    const enabling = toggle.checked;
    showMessage(
      enabling
        ? "Enabling browser push notifications…"
        : "Disabling browser push notifications…"
    );

    try {
      if (enabling) {
        await enablePush();
      } else {
        await disablePush();
      }
    } catch (error) {
      console.error("Push notification update failed:", error);

      try {
        const { subscription } = await getCurrentSubscription();
        toggle.checked = Boolean(subscription);
      } catch {
        toggle.checked = false;
      }

      showMessage(
        error.message || "Could not update browser push notifications.",
        true
      );
    } finally {
      busy = false;
      toggle.disabled = false;
    }
  });

  window.addEventListener("load", refreshPushStatus);
  window.addEventListener("focus", refreshPushStatus);

  window.addEventListener("dukapulse:business-ready", refreshPushStatus);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshPushStatus();
  });

  if (window.supabase && supabaseClient) {
    supabaseClient.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        toggle.checked = false;
      } else if (event === "SIGNED_IN") {
        window.setTimeout(refreshPushStatus, 0);
      }
    });
  }
})();
