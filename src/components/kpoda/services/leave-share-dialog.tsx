"use client";

/** « Quitter ce partage » : confirmation avant de ne plus voir les services d'un proche. */
import { LogOut } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { leaveShareAction } from "@/server/actions/sharing";

export function LeaveShareDialog({
  shareId,
  ownerName,
  from = "services",
  size,
}: {
  shareId: string;
  ownerName: string | null;
  /** Page où revenir ensuite. */
  from?: "services" | "proches";
  size?: "sm";
}) {
  const who = ownerName ?? "votre proche";
  return (
    <Dialog>
      <DialogTrigger render={<Button variant={from === "proches" ? "outline" : "destructive"} size={size} />}>
        <LogOut aria-hidden />
        Quitter ce partage
      </DialogTrigger>
      <DialogContent className="gap-5 p-5 text-base">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-bold">Ne plus voir les services partagés par {who} ?</DialogTitle>
          <DialogDescription className="text-base">
            Ils disparaîtront de votre compte et vous n&apos;en recevrez plus les rappels. Pour revenir, il faudra lui demander de vous ajouter de nouveau.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={leaveShareAction} hidden={{ shareId, from }}>
          <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
            <SubmitButton variant="destructive" pendingLabel="Un instant…">
              Oui, quitter
            </SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
