(() => {
  "use strict";
  // Set this to the deployed Worker URL after completing worker/README.md.
  const API_BASE = "https://tempora-push.virogifts.workers.dev";
  const STATE_KEY = "tempora.v1";
  const DEVICE_KEY = "tempora.pushDevice";
  const $ = id => document.getElementById(id);
  const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const decodeKey = value => {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
  };
  const credentials = () => {
    let value;
    try { value = JSON.parse(localStorage.getItem(DEVICE_KEY)); } catch {}
    if (!value || !value.id || !value.token) {
      const random = new Uint8Array(24); crypto.getRandomValues(random);
      const token = new Uint8Array(32); crypto.getRandomValues(token);
      value = { id: b64url(random), token: b64url(token) };
      localStorage.setItem(DEVICE_KEY, JSON.stringify(value));
    }
    return value;
  };
  const api = async (path, body, auth = true) => {
    const headers = { "Content-Type": "application/json" };
    if (auth) {
      const device = credentials();
      headers.Authorization = "Bearer " + device.token;
      headers["X-Device-Id"] = device.id;
    }
    const response = await fetch(API_BASE + path, { method: "POST", headers, body: JSON.stringify(body) });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Server request failed (" + response.status + ")");
    return response.json();
  };
  const subscriptionData = subscription => {
    const key = name => {
      const value = subscription.getKey(name);
      if (!value) throw new Error("Your browser did not provide a push encryption key.");
      return b64url(value);
    };
    return { endpoint: subscription.endpoint, keys: { p256dh: key("p256dh"), auth: key("auth") } };
  };
  const schedule = () => {
    let state;
    try { state = JSON.parse(localStorage.getItem(STATE_KEY)); } catch {}
    const now = Date.now();
    const events = (state?.items || [])
      .filter(item => item.flexible && !item.done && !item.didNotFit && item.alert !== false && Number.isFinite(item.end) && item.end > now - 15 * 60 * 1000)
      .map(item => ({ id: String(item.id), title: String(item.title || "Event").slice(0, 100), dueAt: item.end }));
    return events;
  };
  const sync = async () => {
    if (!localStorage.getItem(DEVICE_KEY)) return;
    await api("/api/sync", { events: schedule() });
  };
  const button = document.createElement("button");
  button.type = "button";
  button.id = "pushToggle";
  button.textContent = "Enable iPhone notifications";
  button.style.marginTop = "10px";
  const note = document.createElement("small");
  note.id = "pushNote";
  note.setAttribute("role", "status");
  note.style.display = "block";
  note.style.marginTop = "6px";
  const host = $("soundBox");
  if (host) { host.append(button, note); }
  let busy = false;
  const status = text => { note.textContent = text; };
  const refresh = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      button.disabled = true; button.textContent = "Notifications not supported here";
      status("Install Tempora from Safari using Share → Add to Home Screen, then open the Home Screen app.");
      return;
    }
    const permission = Notification.permission;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    button.textContent = sub && permission === "granted" ? "Notifications enabled · Refresh schedule" : "Enable iPhone notifications";
    if (permission === "denied") status("Notifications are blocked in iPhone settings for this Home Screen app.");
    else if (sub) status("Push is enabled on this device.");
    else status("Tap once to allow notifications while Tempora is closed.");
  };
  button.addEventListener("click", async () => {
    if (busy) return;
    busy = true; button.disabled = true;
    try {
      const configResponse = await fetch(API_BASE + "/api/config");
      if (!configResponse.ok) throw new Error("Could not reach the notification server. Check the Cloudflare setup.");
      const config = await configResponse.json();
      if (!config.vapidPublicKey) throw new Error("The server's VAPID public key is not configured yet.");
      if (Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Notification permission was not granted.");
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(config.vapidPublicKey)
      });
      await api("/api/register", { deviceId: credentials().id, token: credentials().token, subscription: subscriptionData(subscription) }, false);
      const result = await api("/api/sync", { events: schedule() });
      button.textContent = "Notifications enabled · Refresh schedule";
      status("Enabled. " + result.scheduled + " upcoming event(s) synced.");
      // A visible test notification confirms permission and service-worker display.
      await registration.showNotification("Tempora notifications enabled", {
        body: "Your upcoming flexible events will alert you when Tempora is closed.",
        icon: "icon-192.png",
        badge: "icon-192.png",
        tag: "tempora-enabled"
      });
    } catch (error) { status(error.message || "Could not enable notifications."); }
    finally { busy = false; button.disabled = false; }
  });
  // app.js writes its local state after every save; observe those writes so
  // edits, completions and deletions reach the server immediately.
  const originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    originalSetItem.call(this, key, value);
    if (key === STATE_KEY) window.dispatchEvent(new Event("tempora-state-saved"));
  };
  let syncing = false;
  const safeSync = async () => {
    if (syncing || !localStorage.getItem(DEVICE_KEY)) return;
    syncing = true;
    try { await sync(); } catch (error) { status("Schedule sync issue: " + error.message); }
    finally { syncing = false; }
  };
  window.addEventListener("tempora-state-saved", safeSync);
  window.addEventListener("focus", safeSync);
  setInterval(safeSync, 60000);
  const openEvent = new URL(location.href).searchParams.get("event");
  if (openEvent) {
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent("tempora-open-event", { detail: openEvent }));
      const clean = new URL(location.href); clean.searchParams.delete("event");
      history.replaceState({}, "", clean);
    }, 700);
  }
  refresh().catch(() => {});
})();
