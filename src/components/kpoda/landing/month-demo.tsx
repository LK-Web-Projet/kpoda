"use client";

/**
 * « Un mois avec Kpoda » (repris du modèle B) : on choisit ses factures, on fait avancer le mois
 * (ou « Lancer le mois »), et les rappels arrivent sur le téléphone. Exemple, montants fictifs.
 */
import { Backpack, Droplet, Globe, Handshake, House, Lightbulb, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Bill = { id: string; name: string; due: number; amount: number; icon: LucideIcon; /** Jour où la facture paraît. */ out?: number };

const BILLS: readonly Bill[] = [
  { id: "loyer", name: "Loyer", due: 5, amount: 60_000, icon: House },
  { id: "net", name: "CanalBox", due: 9, amount: 30_000, icon: Globe },
  { id: "sbee", name: "SBEE", due: 15, amount: 18_450, icon: Lightbulb, out: 4 },
  { id: "ecole", name: "Scolarité", due: 18, amount: 45_000, icon: Backpack },
  { id: "soneb", name: "SONEB", due: 23, amount: 6_354, icon: Droplet, out: 10 },
  { id: "tontine", name: "Tontine", due: 28, amount: 10_000, icon: Handshake },
];

/** Décembre 2026 commence un mardi. */
const FIRST_WEEKDAY = 1;
const DAYS = 31;
const money = (n: number) => `${n.toLocaleString("fr-FR").replace(/\s/g, " ")} FCFA`;

type Tag = { label: string; className: string };
function tagOf(bill: Bill, day: number, paid: boolean): Tag {
  const n = bill.due - day;
  // Couleurs fixes : le téléphone reste clair, même en mode sombre.
  if (paid) return { label: "Réglée", className: "bg-green-100 text-green-800" };
  if (n < 0) return { label: "En retard", className: "bg-red-100 text-red-800" };
  if (n === 0) return { label: "Aujourd'hui", className: "bg-orange-100 text-orange-800" };
  if (n <= 3) return { label: n === 1 ? "Demain" : `Dans ${n} jours`, className: "bg-orange-100 text-orange-800" };
  return { label: "Nouvelle", className: "bg-indigo-50 text-indigo-800" };
}

/** Jour du dernier message reçu pour cette facture (parution, 3 jours avant, le jour, le lendemain), ou null. */
function lastMessage(bill: Bill, day: number, paid: boolean): number | null {
  if (paid) return day >= bill.due - 3 ? bill.due - 3 : null;
  if (day > bill.due) return bill.due + 1;
  if (day === bill.due) return bill.due;
  if (day >= bill.due - 3) return bill.due - 3;
  if (bill.out && day >= bill.out) return bill.out;
  return null;
}

export function MonthDemo() {
  const [day, setDay] = useState(12);
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(["sbee", "soneb", "loyer", "ecole"]));
  const [paid, setPaid] = useState<ReadonlySet<string>>(() => new Set(["loyer"]));
  const [playing, setPlaying] = useState(false);
  // « Lancer le mois » : un jour toutes les 650 ms, arrêt tout seul le 31.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => (day >= DAYS ? setPlaying(false) : setDay(day + 1)), 650);
    return () => clearTimeout(timer);
  }, [playing, day]);

  const play = () => {
    if (playing) return setPlaying(false);
    setDay(1);
    setPaid(new Set());
    setPlaying(true);
  };
  const goTo = (d: number) => {
    setPlaying(false);
    setDay(d);
  };

  const mine = BILLS.filter((b) => on.has(b.id));
  const open = mine.filter((b) => !paid.has(b.id));
  const messages = mine
    .map((b) => ({ bill: b, at: lastMessage(b, day, paid.has(b.id)) }))
    .filter((m): m is { bill: Bill; at: number } => m.at !== null)
    .sort((a, b) => Number(paid.has(a.bill.id)) - Number(paid.has(b.bill.id)) || b.at - a.at)
    .slice(0, 4);

  return (
    <section aria-labelledby="un-mois" className="bg-card">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-14 sm:px-8 sm:py-24">
        <div className="flex max-w-3xl flex-col gap-3">
          <h2 id="un-mois" className="font-heading text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-[2.75rem]">
            Un mois entier, sans rien retenir
          </h2>
          <p className="text-lg text-muted-foreground">
            Choisissez vos factures et faites avancer le mois : les rappels arrivent tout seuls. Dans l&apos;application, un calendrier montre toutes vos dates.
          </p>
        </div>

        <div className="flex flex-wrap items-stretch gap-6 rounded-[28px] bg-hero p-3.5 sm:gap-9 sm:p-8">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
            <fieldset className="flex flex-col gap-2.5">
              <legend className="mb-2.5 text-[17px] font-semibold text-white">Qu&apos;est-ce que vous payez ?</legend>
              <div className="flex flex-wrap gap-2">
                {BILLS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={on.has(b.id)}
                    onClick={() =>
                      setOn((s) => {
                        const n = new Set(s);
                        if (n.has(b.id)) n.delete(b.id);
                        else n.add(b.id);
                        return n;
                      })
                    }
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] px-4 text-base font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-amber-400",
                      on.has(b.id) ? "border-white bg-white text-indigo-900" : "border-indigo-300 text-white hover:bg-white/10",
                    )}
                  >
                    <b.icon aria-hidden className="size-5" />
                    {b.name}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-col overflow-hidden rounded-[18px] bg-white text-stone-900">
              <div className="flex flex-wrap items-center justify-between gap-2.5 bg-indigo-900 px-4 py-3.5 text-white">
                <span className="font-heading text-[22px] font-extrabold">Décembre 2026</span>
                <button
                  type="button"
                  onClick={play}
                  className="min-h-11 rounded-full bg-white px-4.5 text-base font-bold text-indigo-900 outline-none focus-visible:ring-3 focus-visible:ring-amber-400"
                >
                  {playing ? "Arrêter" : "Lancer le mois"}
                </button>
              </div>
              <div className="grid grid-cols-7 gap-0.5 p-2 sm:gap-1.5 sm:p-4">
                {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
                  <span key={i} aria-hidden className="py-1 text-center text-sm font-semibold text-stone-600">
                    {d}
                  </span>
                ))}
                {Array.from({ length: FIRST_WEEKDAY }, (_, i) => (
                  <span key={`vide-${i}`} aria-hidden />
                ))}
                {Array.from({ length: DAYS }, (_, i) => {
                  const n = i + 1;
                  const bill = mine.find((b) => b.due === n);
                  const done = bill ? paid.has(bill.id) : false;
                  const late = bill && !done && n < day;
                  const now = n === day;
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={now}
                      aria-label={`${n} décembre${bill ? `, ${bill.name}${done ? ", réglée" : late ? ", en retard" : ", à payer"}` : ""}`}
                      onClick={() => goTo(n)}
                      className={cn(
                        "flex h-12 min-w-0 flex-col items-center justify-center gap-px rounded-[10px] text-[15px] font-semibold tabular-nums outline-none transition-colors hover:ring-2 hover:ring-indigo-600 focus-visible:ring-3 focus-visible:ring-amber-400 sm:h-15",
                        now
                          ? "bg-indigo-700 text-white"
                          : done
                            ? "bg-green-100 text-green-800"
                            : late
                              ? "bg-red-100 text-red-800"
                              : bill
                                ? "bg-orange-100 text-orange-800"
                                : n < day
                                  ? "bg-stone-100"
                                  : "",
                      )}
                    >
                      {n}
                      {bill ? <bill.icon aria-hidden className="size-4 sm:size-5" /> : null}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-3.5 px-4 pb-4 text-base font-semibold">
                <span className="shrink-0">Le {day === 1 ? "1er" : day}</span>
                <input
                  type="range"
                  min={1}
                  max={DAYS}
                  value={day}
                  onChange={(e) => goTo(Number(e.target.value))}
                  aria-label="Avancer dans le mois"
                  className="h-8 min-w-0 flex-1 accent-indigo-700"
                />
              </label>
            </div>
          </div>

          {/* Le téléphone */}
          <div className="mx-auto flex w-full min-w-0 max-w-[380px] flex-[1_1_300px] rounded-[40px] bg-stone-900 p-3">
            <div className="flex min-h-[520px] min-w-0 flex-1 flex-col gap-3.5 rounded-[30px] bg-[#fbf8f3] px-4 pt-5.5 pb-4.5 text-stone-900">
              <div className="flex flex-col gap-0.5 rounded-2xl bg-indigo-700 px-4.5 py-4 text-white">
                <span className="text-[15px] text-indigo-100">Total à payer</span>
                <span className="font-heading text-[32px] font-extrabold tabular-nums">{money(open.reduce((n, b) => n + b.amount, 0))}</span>
                <span className="text-[15px] text-indigo-100">
                  {open.length === 0 ? "Tout est réglé ce mois-ci" : open.length === 1 ? "1 échéance ce mois-ci" : `${open.length} échéances ce mois-ci`}
                </span>
              </div>
              <div aria-live="polite" className="flex flex-col gap-2.5">
                {messages.map(({ bill }) => {
                  const done = paid.has(bill.id);
                  const tag = tagOf(bill, day, done);
                  return (
                    <div key={bill.id} className="flex flex-col gap-1.5 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 motion-safe:animate-arrive">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 font-heading text-[17px] font-bold">
                          <bill.icon aria-hidden className="size-5" />
                          {bill.name}
                        </span>
                        <span className={cn("rounded-xl px-2.5 py-1 text-sm font-bold whitespace-nowrap", tag.className)}>{tag.label}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[15px] text-stone-600">{done ? money(bill.amount) : `${money(bill.amount)}, le ${bill.due}/12`}</span>
                        {done ? null : (
                          <button
                            type="button"
                            onClick={() => setPaid((s) => new Set(s).add(bill.id))}
                            className="min-h-11 shrink-0 rounded-control bg-indigo-50 px-3.5 text-[15px] font-bold text-indigo-900 outline-none focus-visible:ring-3 focus-visible:ring-amber-400"
                          >
                            J&apos;ai payé
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {messages.length === 0 ? (
                  <p className="px-3 py-7 text-center text-[17px] text-stone-600">Rien à signaler aujourd&apos;hui. Avancez dans le mois : les messages arrivent tout seuls.</p>
                ) : null}
              </div>
            </div>
          </div>
        </div>
        <p className="text-[15px] text-muted-foreground">Exemple avec des montants fictifs.</p>
      </div>
    </section>
  );
}
