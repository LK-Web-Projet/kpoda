"use client";

/**
 * Captcha invisible Cloudflare Turnstile (rendu explicite : fonctionne aussi après une navigation).
 * Le widget ajoute au formulaire le champ caché « cf-turnstile-response », vérifié côté serveur.
 * Sans clé (développement), rien n'est affiché.
 */
import Script from "next/script";
import { useEffect, useRef } from "react";

type TurnstileApi = {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function Turnstile({ siteKey }: { siteKey: string | null }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!siteKey) return;
    let widgetId: string | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const mount = () => {
      if (!window.turnstile || !ref.current || widgetId) return false;
      widgetId = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        language: "fr",
        appearance: "interaction-only",
        theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      });
      return true;
    };
    if (!mount()) {
      timer = setInterval(() => {
        if (mount() && timer) clearInterval(timer);
      }, 200);
    }
    return () => {
      if (timer) clearInterval(timer);
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" />
      <div ref={ref} className="min-h-0 empty:hidden" />
    </>
  );
}
