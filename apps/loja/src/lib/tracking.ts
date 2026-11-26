/**
 * Google Analytics e Meta Pixel no navegador. Só carregam com consentimento e
 * fora das páginas privadas, e são desligados ANTES de o endereço virar um
 * privado numa navegação sem recarregar. As visualizações de página são enviadas
 * por aqui, sempre com o endereço informado por nós.
 */
import { isPrivatePath, type AnalyticsConfig, type Consent, type EcommerceEvent } from "@skale/core";

type Fbq = ((...args: unknown[]) => void) & {
  queue: unknown[][];
  callMethod?: (...args: unknown[]) => void;
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
};

export type TrackingWindow = {
  location: { href: string; pathname: string; origin: string };
  history: Pick<History, "pushState" | "replaceState">;
  document: { referrer: string };
  addEventListener(type: "popstate", listener: () => void, capture?: boolean): void;
  loadScript(src: string): void;
  dataLayer?: unknown[];
  fbq?: Fbq;
  _fbq?: Fbq;
  [flag: `ga-disable-${string}`]: boolean | undefined;
};

export function createTracker(target: TrackingWindow, ids: AnalyticsConfig) {
  let consent: Consent = {};
  let google = false;
  let meta = false;
  let waiting: EcommerceEvent[] = [];
  let currentPage = "";
  let previousPage = "";

  const isPrivate = () => isPrivatePath(target.location.pathname);

  // O gtag.js espera o objeto `arguments`, não um array.
  const gtag: (...args: unknown[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params
    (target.dataLayer ??= []).push(arguments);
  };

  /** Prepara os serviços para o endereço `url`: desligados se ele for privado. */
  function moveTo(url: URL) {
    const hidden = isPrivatePath(url.pathname);
    if (google) target[`ga-disable-${ids.ga4Id}`] = hidden || !consent.analytics;
    if (hidden) {
      currentPage = "";
      waiting = [];
    } else if (google) gtag("set", { page_location: url.href, page_referrer: currentPage || previousPage });
  }

  function watchNavigation() {
    for (const method of ["pushState", "replaceState"] as const) {
      const original = target.history[method].bind(target.history);
      target.history[method] = (data: unknown, unused: string, url?: string | URL | null) => {
        if (url != null) moveTo(new URL(url, target.location.href));
        original(data, unused, url);
      };
    }
    // Voltar e avançar: o endereço já mudou quando o aviso chega.
    target.addEventListener("popstate", () => moveTo(new URL(target.location.href)), true);
  }
  let watching = false;

  function load() {
    if (isPrivate()) return;
    const wantsGoogle = !!ids.ga4Id && !!consent.analytics && !google;
    const wantsMeta = !!ids.metaPixelId && !!consent.marketing && !meta;
    if (!wantsGoogle && !wantsMeta) return;
    if (!watching) {
      watching = true;
      watchNavigation();
    }
    if (wantsGoogle) {
      google = true;
      const ads = consent.marketing ? "granted" : "denied";
      gtag("consent", "default", {
        analytics_storage: "granted",
        ad_storage: ads,
        ad_user_data: ads,
        ad_personalization: ads,
      });
      gtag("js", new Date());
      gtag("set", { page_location: target.location.href, page_referrer: target.document.referrer });
      gtag("config", ids.ga4Id, { send_page_view: false });
      target.loadScript(`https://www.googletagmanager.com/gtag/js?id=${ids.ga4Id}`);
    }
    if (wantsMeta) {
      meta = true;
      const fbq = ((...args: unknown[]) => {
        if (fbq.callMethod) fbq.callMethod(...args);
        else fbq.queue.push(args);
      }) as Fbq;
      Object.assign(fbq, { queue: [], push: fbq, loaded: true, version: "2.0", disablePushState: true });
      target.fbq = target._fbq = fbq;
      // Sem eventos automáticos (cliques, formulários): só o que enviamos.
      fbq("set", "autoConfig", false, ids.metaPixelId);
      fbq("init", ids.metaPixelId);
      target.loadScript("https://connect.facebook.net/en_US/fbevents.js");
    }
  }

  function send({ ga, meta: pixel }: EcommerceEvent) {
    if (google && consent.analytics) gtag("event", ga.name, ga.params);
    if (meta && consent.marketing) target.fbq!("track", pixel.name, pixel.params);
  }

  function flush() {
    if (!google && !meta) return;
    waiting.forEach(send);
    waiting = [];
  }

  return {
    update(next: Consent) {
      const before = google || meta;
      consent = next;
      load();
      // Aceite dado depois de a página abrir: registra a visualização dela.
      if (!before && (google || meta) && currentPage) this.page(true);
      flush();
    },

    /** Chamar a cada troca de endereço. */
    page(again = false) {
      if (isPrivate()) return moveTo(new URL(target.location.href));
      const href = target.location.href;
      if (href === currentPage && !again) return;
      if (href !== currentPage) {
        previousPage = currentPage;
        currentPage = href;
      }
      load();
      if (google && consent.analytics) {
        target[`ga-disable-${ids.ga4Id}`] = false;
        gtag("set", { page_location: href, page_referrer: previousPage || target.document.referrer });
        gtag("event", "page_view");
      }
      if (meta && consent.marketing) target.fbq!("track", "PageView");
      flush();
    },

    event(event: EcommerceEvent) {
      if (isPrivate()) return;
      if (google || meta) send(event);
      // Guarda o que aconteceu nesta visita até o visitante responder.
      else waiting = [...waiting.slice(-9), event];
    },
  };
}

export type Tracker = ReturnType<typeof createTracker>;
