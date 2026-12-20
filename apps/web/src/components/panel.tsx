import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { usePanel } from '@/lib/panel';

export function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const show = usePanel((state) => state.show);
  return (
    <Dialog.Root
      defaultOpen
      onOpenChange={(open) => {
        if (!open) show(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content
          className="modal"
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <Dialog.Close aria-label="Close" className="icon-btn close-modal">
            <X size={21} />
          </Dialog.Close>
          <Dialog.Title>{title}</Dialog.Title>
          {description && <Dialog.Description>{description}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
