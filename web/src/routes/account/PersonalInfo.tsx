import { zodResolver } from "@hookform/resolvers/zod";
import { FormField, Input } from "@tezzeract/ui";
import { Pencil, UserRound } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useApi } from "../../api/context";
import { useAccount, useReloadAccount } from "../../components/AccountLayout";
import { Alert } from "../../components/Alert";
import { Badge, Card, DriveButton, Modal, PageHeader } from "../../components/account/ui";
import { useSubmitError } from "../../components/useSubmitError";

const NameSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100, "Use at most 100 characters."),
});
type NameValues = z.infer<typeof NameSchema>;

export function InfoRow({
  label,
  children,
  action,
}: {
  label: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-1 border-b border-[var(--tz-gray-line)] py-3.5 last:border-0 sm:flex-row sm:items-center sm:gap-6">
      <dt className="w-40 shrink-0 text-[12.5px] font-bold text-[var(--tz-gray)]">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center justify-between gap-4 text-[13.5px] text-[var(--tz-text)]">
        <span className="flex min-w-0 flex-wrap items-center gap-2">{children}</span>
        {action}
      </dd>
    </div>
  );
}

function NameModal({
  name,
  onClose,
}: {
  name: string;
  onClose: (saved: boolean) => void;
}): JSX.Element {
  const api = useApi();
  const reload = useReloadAccount();
  const submitError = useSubmitError();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<NameValues>({ resolver: zodResolver(NameSchema), defaultValues: { name } });

  const onSubmit = async ({ name: next }: NameValues): Promise<void> => {
    submitError.clear();
    try {
      await api.updateProfile({ name: next });
      await reload();
      onClose(true);
    } catch (error) {
      submitError.setFromUnknown(error);
    }
  };

  return (
    <Modal
      title="Change name"
      description="Shown to people you work with across Tezzeract products."
      onClose={() => {
        onClose(false);
      }}
      footer={
        <>
          <DriveButton
            onClick={() => {
              onClose(false);
            }}
          >
            Cancel
          </DriveButton>
          <DriveButton tone="dark" type="submit" form="name-form" disabled={isSubmitting}>
            {isSubmitting ? "Saving…" : "Save"}
          </DriveButton>
        </>
      }
    >
      <form
        id="name-form"
        noValidate
        onSubmit={(event) => {
          void handleSubmit(onSubmit)(event);
        }}
        className="space-y-4"
      >
        {submitError.error && <Alert variant="error">{submitError.error}</Alert>}
        <FormField label="Name" required error={errors.name?.message}>
          <Input autoComplete="name" autoFocus {...register("name")} />
        </FormField>
      </form>
    </Modal>
  );
}

export function PersonalInfo(): JSX.Element {
  const { user } = useAccount();
  const [editingName, setEditingName] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <div className="space-y-5">
      <PageHeader title="Personal info" subtitle="Your details across every Tezzeract product." />
      {saved && <Alert variant="success">Your name has been updated.</Alert>}
      <Card
        icon={UserRound}
        title="Basic info"
        description="Shown to people you work with across Tezzeract products."
      >
        <dl>
          <InfoRow
            label="Name"
            action={
              <DriveButton
                onClick={() => {
                  setSaved(false);
                  setEditingName(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </DriveButton>
            }
          >
            {user.name}
          </InfoRow>
          <InfoRow label="Email">
            <span className="truncate">{user.email}</span>
            <Badge tone={user.email_verified ? "success" : "warning"}>
              {user.email_verified ? "Verified" : "Not verified"}
            </Badge>
          </InfoRow>
        </dl>
      </Card>

      {editingName && (
        <NameModal
          name={user.name}
          onClose={(didSave) => {
            setEditingName(false);
            setSaved(didSave);
          }}
        />
      )}
    </div>
  );
}
