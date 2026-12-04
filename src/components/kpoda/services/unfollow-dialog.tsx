"use client";

/** « Ne plus suivre ce service » : confirmation avant de retirer (action irréversible pour la personne). */
import { Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { unfollowServiceAction } from "@/server/actions/services";

export function UnfollowDialog({ followId, name }: { followId: string; name: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="destructive" />}>
        <Trash2 aria-hidden />
        Ne plus suivre ce service
      </DialogTrigger>
      <DialogContent className="gap-5 p-5 text-base">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-bold">Ne plus suivre « {name} » ?</DialogTitle>
          <DialogDescription className="text-base">
            Vous ne recevrez plus de rappels pour ce service, et il disparaîtra de votre accueil. Vous pourrez l&apos;ajouter de nouveau plus tard.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={unfollowServiceAction} hidden={{ followId }}>
          <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
            <SubmitButton variant="destructive" pendingLabel="Retrait…">
              Oui, ne plus suivre
            </SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
