/**
 * Service worker de Kpoda. Volontairement minimal.
 *
 * Il garde UNE page : « Pas de connexion ». Jamais une facture, un montant ni une page du compte :
 * le téléphone peut être prêté ou perdu, et un montant ancien tromperait.
 * Il ne touche qu'à l'ouverture des pages ; le reste (données, formulaires, images) passe sans lui.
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
