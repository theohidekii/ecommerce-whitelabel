"use client";

import { ecommerceEvent, type EcommerceEventName, type TrackedLine } from "@skale/core";
import { useEffect, useRef } from "react";
import { track } from "@/lib/tracking-client";

/** Registra um evento de compra ao mostrar a página (se o visitante aceitou). */
export function Track({ name, lines }: { name: EcommerceEventName; lines: TrackedLine[] }) {
  const key = JSON.stringify([name, lines]);
  const sent = useRef("");
  useEffect(() => {
    if (sent.current === key) return;
    sent.current = key;
    track(ecommerceEvent(name, lines));
  }, [key, name, lines]);
  return null;
}
