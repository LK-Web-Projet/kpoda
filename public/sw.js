/**
 * Service worker de Kpoda. Volontairement minimal.
 *
 * Il garde UNE page : « Pas de connexion ». Jamais une facture, un montant ni une page du compte :
 * le téléphone peut être prêté ou perdu, et un montant ancien tromperait.
 * Il ne touche qu'à l'ouverture des pages ; le reste (données, formulaires, images) passe sans lui.
 *
 * Il affiche aussi les notifications, même Kpoda fermé : le texte arrive déjà prêt du serveur
 * (src/core/push), discret par défaut, et n'est pas gardé ici. Les pages de Kpoda déjà ouvertes sont averties
 * d'une nouvelle, sans son contenu : leur cloche se met à jour seule.
 *
 * Après une modification de hors-ligne.html : changer le numéro de version ci-dessous.
 */
const CACHE = "kpoda-hors-ligne-1";
const OFFLINE_PAGE = "/hors-ligne.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_PAGE, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("kpoda-") && name !== CACHE) await caches.delete(name);
      }
      // La page est demandée au serveur sans attendre le démarrage de ce fichier.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) || (await fetch(event.request));
      } catch {
        return (await caches.match(OFFLINE_PAGE)) || Response.error();
      }
    })(),
  );
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Message illisible : le texte discret ci-dessous.
  }
  // Toujours afficher quelque chose : un navigateur coupe les notifications d'un site qui reste muet.
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(message.title || "Kpoda", {
        body: message.body || "Du nouveau dans vos factures.",
        icon: "/icones/icone-192.png",
        badge: "/icones/badge-96.png",
        lang: "fr",
        tag: message.tag || "kpoda",
        // Sans cela, un message de même marque remplace l'ancien EN SILENCE : ni fenêtre, ni son, ni vibration.
        renotify: true,
        vibrate: [200, 100, 200],
        data: { path: message.path },
      });
      for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) client.postMessage({ type: "kpoda-nouvelle" });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Seulement une page de Kpoda, jamais une autre adresse.
  const url = new URL(event.notification.data?.path || "/notifications", self.location.origin);
  const target = url.origin === self.location.origin ? url.href : `${self.location.origin}/notifications`;
  event.waitUntil(
    (async () => {
      const open = (await self.clients.matchAll({ type: "window" })).find((client) => !new URL(client.url).pathname.startsWith("/admin"));
      try {
        if (open) return await (await open.focus()).navigate(target);
      } catch {
        // Fenêtre fermée entre-temps : on en ouvre une autre.
      }
      return self.clients.openWindow(target);
    })(),
  );
});
