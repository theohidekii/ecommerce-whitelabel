/** O medidor único desta aba. Só no navegador. */
import type { AnalyticsConfig, EcommerceEvent } from "@skale/core";
import { createTracker, type Tracker, type TrackingWindow } from "./tracking";

let tracker: Tracker | undefined;
/** Eventos da página que chegam antes de o medidor existir. */
let early: EcommerceEvent[] = [];

export function startTracker(ids: AnalyticsConfig) {
  if (!tracker) {
    const target = window as unknown as TrackingWindow;
    target.loadScript = (src) => {
      const script = document.createElement("script");
      script.async = true;
      script.src = src;
      document.head.append(script);
    };
    tracker = createTracker(target, ids);
  }
  return tracker;
}

export function track(event: EcommerceEvent) {
  if (tracker) tracker.event(event);
  else early = [...early.slice(-9), event];
}

export function sendEarlyEvents() {
  early.forEach((event) => tracker?.event(event));
  early = [];
}
