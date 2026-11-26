"use client";

import { useEffect } from "react";
import { syncAction } from "./actions";

/** Confere o pagamento de tempos em tempos enquanto a página está visível (por até 30 min). */
export function AutoSync({ token }: { token: string }) {
  useEffect(() => {
    let checks = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (++checks > 180) return clearInterval(timer);
      const form = new FormData();
      form.set("token", token);
      void syncAction({}, form);
    }, 10_000);
    return () => clearInterval(timer);
  }, [token]);
  return null;
}
