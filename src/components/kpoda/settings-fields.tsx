/**
 * Champs des réglages, partagés par l'inscription (étape 3 « Vos rappels ») et par Réglages.
 * Sans JavaScript : de simples champs de formulaire (listes, cases à cocher).
 */
import {
  ACQUISITION_SOURCES,
  COMMUNE_ABROAD,
  COMMUNES,
  HOUSEHOLD_TYPES,
  NOTIFICATION_TYPES,
  type NotificationType,
  REMINDER_DAY_MAX,
  REMINDER_HOURS,
} from "@/core/profile";

const select =
  "h-12 w-full rounded-control border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const check =
  "flex cursor-pointer items-start gap-3 rounded-control bg-card p-3 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

export function ReminderFields({
  day,
  hour,
  notifications,
}: {
  day: number;
  hour: number;
  notifications: Readonly<Record<NotificationType, boolean>>;
}) {
  const hours = Array.from({ length: REMINDER_HOURS.max - REMINDER_HOURS.min + 1 }, (_, i) => REMINDER_HOURS.min + i);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-2">
          <span className="text-base font-semibold">Jour du résumé</span>
          <select name="reminderDay" defaultValue={day} className={select}>
            {Array.from({ length: REMINDER_DAY_MAX }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                le {d === 1 ? "1er" : d}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-base font-semibold">Heure des messages</span>
          <select name="reminderHour" defaultValue={hour} className={select}>
            {hours.map((h) => (
              <option key={h} value={h}>
                {h} h
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-base font-semibold">À me signaler (cloche, téléphone, email et WhatsApp)</legend>
        {(Object.keys(NOTIFICATION_TYPES) as NotificationType[]).map((type) => (
          <label key={type} className={check}>
            <input type="checkbox" name="notifications" value={type} defaultChecked={notifications[type]} className="mt-0.5 size-6 shrink-0 accent-primary" />
            <span className="flex flex-col">
              <span className="text-base font-medium">{NOTIFICATION_TYPES[type].label}</span>
              <span className="text-sm text-muted-foreground">{NOTIFICATION_TYPES[type].hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </>
  );
}

export function CommuneSelect({ value }: { value: string | null }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-base font-semibold">Votre commune (facultatif)</span>
      <select name="commune" defaultValue={value ?? ""} className={select}>
        <option value="">— Je préfère ne pas dire —</option>
        {COMMUNES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value={COMMUNE_ABROAD}>{COMMUNE_ABROAD}</option>
      </select>
    </label>
  );
}

export function HouseholdSelect({ value }: { value: string | null }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-base font-semibold">Votre situation (facultatif)</span>
      <select name="householdType" defaultValue={value ?? ""} className={select}>
        <option value="">— Je préfère ne pas dire —</option>
        {Object.entries(HOUSEHOLD_TYPES).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AcquisitionSelect() {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-base font-semibold">Comment nous avez-vous connu ? (facultatif)</span>
      <select name="acquisitionSource" defaultValue="" className={select}>
        <option value="">— Je préfère ne pas dire —</option>
        {Object.entries(ACQUISITION_SOURCES).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
