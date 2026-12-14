"use client";

/**
 * Notifications sur cet appareil, même Kpoda fermé : invitation de l'accueil, rubrique de Réglages,
 * et vérification à l'ouverture. Logique : src/lib/push-device.ts ; envoi : src/core/push.
 */
import { BellRing, CircleCheck, LoaderCircle, Send } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { InstallInvite, InstallSteps, useInstallMode } from "@/components/kpoda/install-app";
import { FormMessage } from "@/components/kpoda/forms";
import { Button } from "@/components/ui/button";
import { isPostponed } from "@/lib/install";
import {
  currentEndpoint,
  PUSH_CHANGE_EVENT,
  PUSH_LATER_KEY,
  PUSH_OWNER_KEY,
  type PushAbility,
  pushAbility,
  PushDeviceError,
  subscribeDevice,
  unsubscribeDevice,
} from "@/lib/push-device";
import type { ActionState } from "@/server/actions/helpers";
import { disablePushAction, enablePushAction, pushDetailsAction, pushUpkeepAction, testPushAction } from "@/server/actions/push";
import type { PushState } from "@/server/push/state";

const isSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const permission = () => (isSupported() ? Notification.permission : null);

function subscribe(listener: () => void): () => void {
  // L'autorisation peut changer dans les réglages du téléphone, pendant que Kpoda est ouvert derrière.
  window.addEventListener(PUSH_CHANGE_EVENT, listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener(PUSH_CHANGE_EVENT, listener);
    document.removeEventListener("visibilitychange", listener);
  };
}
const changed = () => window.dispatchEvent(new Event(PUSH_CHANGE_EVENT));

/** null : rendu du serveur, on ne sait pas encore sur quel appareil on est. */
function usePushAbility(): PushAbility | null {
  const install = useInstallMode();
  const current = useSyncExternalStore(subscribe, () => permission() ?? "absent", () => null);
  if (install === null || current === null) return null;
  return pushAbility({ supported: current !== "absent", permission: current, install });
}

const memory = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      // Stockage indisponible : l'invitation reviendra à la prochaine visite.
    }
  },
};

const postpone = () => {
  memory.set(PUSH_LATER_KEY, String(Date.now()));
  changed();
};

const REFUSED = "Vous avez refusé les notifications. Vous pourrez changer d'avis dans Réglages, « Notifications ».";
const messageOf = (error: unknown) => (error instanceof PushDeviceError ? error.message : "Activation impossible. Vérifiez votre connexion, puis réessayez.");

/** Abonne l'appareil et l'enregistre ; l'accord du navigateur est déjà donné. */
async function register(publicKey: string): Promise<ActionState> {
  const result = await enablePushAction(await subscribeDevice(publicKey));
  if ("error" in result) return { error: result.error };
  memory.set(PUSH_OWNER_KEY, result.owner);
  return { ok: "C'est activé sur cet appareil." };
}

/** À appeler directement depuis le toucher : le navigateur refuse une demande qui ne vient pas d'un geste. */
async function enable(publicKey: string): Promise<ActionState> {
  try {
    const answer = await Notification.requestPermission();
    if (answer !== "granted") {
      postpone();
      return answer === "denied" ? { error: REFUSED } : null;
    }
    return await register(publicKey);
  } catch (error) {
    return { error: messageOf(error) };
  } finally {
    changed();
  }
}

async function disable(): Promise<ActionState> {
  const result = await disablePushAction();
  if (result?.ok) {
    memory.set(PUSH_OWNER_KEY, null);
    // Déjà coupé chez nous : le navigateur peut échouer sans conséquence.
    await unsubscribeDevice().catch(() => undefined);
    changed();
  }
  return result;
}

/** Une action à la fois, avec son message. */
function useStep() {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionState>(null);
  const run = (step: () => Promise<ActionState>, then?: (result: ActionState) => void) =>
    start(async () => {
      setMessage(null);
      let result: ActionState;
      try {
        result = await step();
      } catch {
        result = { error: "Pas de connexion. Réessayez dans un instant." };
      }
      setMessage(result);
      then?.(result);
    });
  return { busy, message, run };
}

function TestButton({ step }: { step: ReturnType<typeof useStep> }) {
  return (
    <Button variant="secondary" disabled={step.busy} onClick={() => step.run(testPushAction)}>
      <Send aria-hidden />
      M&apos;envoyer un essai
    </Button>
  );
}

// ───────────────────────────── Accueil ─────────────────────────────

/**
 * Accueil : une seule invitation à la fois. D'abord « être prévenu » (dès qu'un service est suivi, jamais à la
 * connexion), puis « installer Kpoda ». Sur iPhone, l'installation vient d'abord : elle est nécessaire.
 */
export function HomeInvites({ push }: { push: PushState | null }) {
  const ability = usePushAbility();
  const later = useSyncExternalStore(subscribe, () => isPostponed(memory.get(PUSH_LATER_KEY), Date.now()), () => true);
  const [answered, setAnswered] = useState(false);
  const step = useStep();

  if (answered) {
    return (
      <section aria-label="Notifications" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
        <div aria-live="polite">
          <FormMessage state={step.message} />
        </div>
        {step.message?.error ? null : (
          <div>
            <TestButton step={step} />
          </div>
        )}
      </section>
    );
  }
  if (!push || push.registered || ability !== "ready" || (later && !step.busy)) return <InstallInvite />;
  return (
    <section aria-labelledby="etre-prevenu" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <div className="flex items-start gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-accent text-accent-foreground">
          <BellRing aria-hidden className="size-6" />
        </span>
        <div className="flex flex-col gap-0.5">
          <h2 id="etre-prevenu" className="font-heading text-lg font-bold">
            Voulez-vous être prévenu avant la date limite ?
          </h2>
          <p className="text-base text-muted-foreground">Une notification sur cet appareil, même quand Kpoda est fermé. Aucun rappel la nuit.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={step.busy} onClick={() => step.run(() => enable(push.publicKey), (result) => setAnswered(result !== null))}>
          {step.busy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
          {step.busy ? "Activation…" : "Oui"}
        </Button>
        <Button variant="outline" disabled={step.busy} onClick={postpone}>
          Plus tard
        </Button>
      </div>
    </section>
  );
}

// ───────────────────────────── Réglages ─────────────────────────────

export function PushSettings({ push, details, devices }: { push: PushState; details: boolean; /** Appareils abonnés de la personne. */ devices: number }) {
  const ability = usePushAbility();
  const step = useStep();
  const on = push.registered && ability === "ready";
  return (
    <section aria-labelledby="notifications-appareil" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <h2 id="notifications-appareil" className="font-heading text-lg font-bold">
        Notifications sur cet appareil
      </h2>
      {on ? (
        <>
          <p className="flex items-center gap-2 text-base">
            <CircleCheck aria-hidden className="size-5 shrink-0 text-ok" />
            Activées : vous êtes prévenu même quand Kpoda est fermé.
          </p>
          <div className="flex flex-wrap gap-2">
            <TestButton step={step} />
            <Button variant="outline" disabled={step.busy} onClick={() => step.run(disable)}>
              Couper
            </Button>
          </div>
        </>
      ) : ability === "install" ? (
        <>
          <p className="text-base">Sur iPhone et iPad, installez d&apos;abord Kpoda sur votre écran d&apos;accueil :</p>
          <InstallSteps mode="ios" />
          <p className="text-base">Ouvrez ensuite Kpoda depuis son icône, et revenez ici.</p>
        </>
      ) : ability === "blocked" ? (
        <>
          <p className="text-base">Les notifications de Kpoda sont bloquées sur cet appareil. Pour les autoriser :</p>
          <ol className="flex list-decimal flex-col gap-1.5 pl-6 text-base">
            <li>Sur téléphone : ouvrez ses réglages, puis « Notifications ». Choisissez Kpoda, ou votre navigateur, et autorisez.</li>
            <li>Sur ordinateur : touchez le symbole à gauche de l&apos;adresse du site, et autorisez les notifications.</li>
            <li>Revenez ici et touchez « Activer ».</li>
          </ol>
        </>
      ) : ability === "unsupported" ? (
        <p className="text-base">Ce navigateur ne permet pas les notifications. Essayez avec Chrome.</p>
      ) : (
        <>
          <p className="text-base text-muted-foreground">
            Soyez prévenu avant la date limite, ou quand un proche ou le service client vous répond, même quand Kpoda est fermé. Vos rappels par email ou
            WhatsApp continuent.
          </p>
          <div>
            <Button disabled={step.busy || ability === null} onClick={() => step.run(() => enable(push.publicKey))}>
              {step.busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <BellRing aria-hidden />}
              {step.busy ? "Activation…" : "Activer"}
            </Button>
          </div>
        </>
      )}
      <div aria-live="polite" className={step.message ? undefined : "hidden"}>
        <FormMessage state={step.message} />
      </div>
      {devices > 0 ? <DetailsChoice details={details} /> : null}
    </section>
  );
}

function DetailsChoice({ details }: { details: boolean }) {
  const [checked, setChecked] = useState(details);
  const step = useStep();
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <label className="flex min-h-12 items-start gap-3 rounded-control px-1 py-2">
        <input
          type="checkbox"
          checked={checked}
          disabled={step.busy}
          onChange={(event) => {
            const next = event.target.checked;
            setChecked(next);
            step.run(() => pushDetailsAction(next), (result) => {
              if (!result?.ok) setChecked(!next);
            });
          }}
          className="mt-0.5 size-6 shrink-0 accent-primary"
        />
        <span className="flex flex-col">
          <span className="text-base font-medium">Afficher les détails : service, montant, date, prénom</span>
          <span className="text-sm text-muted-foreground">
            Lisible par quelqu&apos;un d&apos;autre, même téléphone verrouillé. Sinon, la notification dit seulement « 1 facture à regarder ».
          </span>
        </span>
      </label>
      <div aria-live="polite" className={step.message ? undefined : "hidden"}>
        <FormMessage state={step.message} />
      </div>
    </div>
  );
}

// ───────────────────────────── À l'ouverture ─────────────────────────────

let checked = false;

/**
 * Sur un appareil où les notifications ont été activées : réabonne après une reconnexion ou un changement
 * d'adresse, et coupe tout si une autre personne s'est connectée. Ne demande jamais rien.
 */
async function upkeep(): Promise<void> {
  const owner = memory.get(PUSH_OWNER_KEY);
  if (!owner || !isSupported()) return;
  if (permission() !== "granted") {
    // Accord retiré dans les réglages du téléphone.
    memory.set(PUSH_OWNER_KEY, null);
    await disablePushAction();
    return;
  }
  const state = await pushUpkeepAction(owner, await currentEndpoint());
  if (state?.status === "other") {
    memory.set(PUSH_OWNER_KEY, null);
    await unsubscribeDevice();
  } else if (state?.status === "same" && !state.registered) {
    await register(state.publicKey);
  }
}

export function PushUpkeep() {
  useEffect(() => {
    if (checked) return;
    checked = true;
    upkeep().catch(() => undefined);
  }, []);
  return null;
}
