import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { requestBrowserNotificationPermission, showNativeBrowserNotification } from "@/lib/notifications/browserPush";

const id = "00000000-0000-4000-8000-000000000001";

test("native banners have fixed generic content, and never open an unsafe path", async () => {
  const names = ["window", "Notification", "navigator"] as const;
  const originals = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const issued: Array<{ title: string; options: NotificationOptions }> = [];
  class FakeNotification {
    static permission = "granted";
    constructor(title: string, options: NotificationOptions) { issued.push({ title, options }); }
    close() {}
  }

  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: { Notification: FakeNotification } });
    Object.defineProperty(globalThis, "Notification", { configurable: true, value: FakeNotification });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
      serviceWorker: { register: async () => ({
        showNotification: async (title: string, options: NotificationOptions) => { issued.push({ title, options }); },
      }) },
    } });

    assert.equal(await showNativeBrowserNotification({ url: "//outside.example/path", tag: "test-1" }), true);
    assert.equal(await showNativeBrowserNotification({ url: `/notifications?id=${id}`, tag: "test-2" }), true);
    assert.equal(issued.length, 2);
    assert.deepEqual(issued.map(({ options }) => options.data.url), ["/notifications", `/notifications?id=${id}`]);

    // Failed SW registration must not wait forever for navigator.serviceWorker.ready.
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
      serviceWorker: { register: async () => { throw new Error("Unavailable"); } },
    } });
    assert.equal(await showNativeBrowserNotification({ url: "/notifications", tag: "test-fallback" }), true);
    assert.equal(issued.length, 3);
    assert.ok(issued.every(({ title, options }) =>
      title === "eFootballMarket notification" &&
      options.body === "Open your private Notifications Center to see the details."
    ));
  } finally {
    names.forEach((name, index) => {
      if (originals[index]) Object.defineProperty(globalThis, name, originals[index]);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test("browser permission is requested during the tap, before worker registration", async () => {
  const names = ["window", "Notification", "navigator", "CustomEvent"] as const;
  const originals = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const calls: string[] = [];
  let choice: NotificationPermission = "granted";
  class FakeNotification {
    static permission = "default";
    static requestPermission() { calls.push("permission"); return Promise.resolve(choice); }
  }
  class FakeEvent { constructor(readonly type: string) {} }
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      Notification: FakeNotification,
      dispatchEvent: (event: FakeEvent) => { calls.push(event.type); },
    } });
    Object.defineProperty(globalThis, "Notification", { configurable: true, value: FakeNotification });
    Object.defineProperty(globalThis, "CustomEvent", { configurable: true, value: FakeEvent });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
      serviceWorker: { register: async () => { calls.push("register"); return {}; } },
    } });

    assert.equal(await requestBrowserNotificationPermission(), "granted");
    assert.deepEqual(calls, ["permission", "register", "efm-notif-permission-changed"]);
    calls.length = 0;
    choice = "denied";
    assert.equal(await requestBrowserNotificationPermission(), "denied");
    assert.deepEqual(calls, ["permission"], "Denied permission must not register a worker");
  } finally {
    names.forEach((name, index) => {
      if (originals[index]) Object.defineProperty(globalThis, name, originals[index]);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test("notification worker rejects untrusted click URLs without background push", async () => {
  type ClickEvent = {
    notification: { data?: { url?: string }; close: () => void };
    waitUntil: (work: Promise<unknown>) => void;
  };
  const handlers: Record<string, (event: ClickEvent) => void> = {};
  const opened: string[] = [];
  const worker = {
    location: { origin: "https://www.efootballmarket.co.ke" },
    addEventListener: (name: string, handler: (event: ClickEvent) => void) => { handlers[name] = handler; },
    skipWaiting: () => {},
    clients: {
      matchAll: async () => [],
      openWindow: async (url: string) => { opened.push(url); },
    },
  };
  const source = readFileSync("public/sw.js", "utf8");
  runInNewContext(source, { self: worker, URL });
  assert.equal(handlers.push, undefined, "This site does not implement background push delivery");
  assert.ok(handlers.notificationclick);

  for (const url of ["//outside.example/path", "/%2foutside.example", `/notifications?id=${id}`]) {
    const pending: Promise<unknown>[] = [];
    let closed = false;
    handlers.notificationclick({
      notification: { data: { url }, close: () => { closed = true; } },
      waitUntil: (work) => { pending.push(work); },
    });
    await Promise.all(pending);
    assert.equal(closed, true);
    assert.equal(pending.length, 1);
  }
  assert.deepEqual(opened, ["/notifications", "/notifications", `/notifications?id=${id}`]);
});
