import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import type { ReactNode } from "react";

/** A small confirmation dialog shared by the settings draft guards. */
export function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel = "取消", onCancel, onConfirm,
  onClose, destructive = false, confirmDisabled = false }: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** Backdrop click / Escape; defaults to `onCancel`. */
  onClose?: () => void;
  destructive?: boolean;
  confirmDisabled?: boolean;
}) {
  return (
    <Dialog open={open} onClose={onClose ?? onCancel} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontFamily: "var(--font-display)", fontSize: 22, pb: 1 }}>{title}</DialogTitle>
      <DialogContent>{children}</DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onCancel}>{cancelLabel}</Button>
        <Button variant="contained" color={destructive ? "error" : "primary"} onClick={onConfirm} disabled={confirmDisabled}>{confirmLabel}</Button>
      </DialogActions>
    </Dialog>
  );
}
