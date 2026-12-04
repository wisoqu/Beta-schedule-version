import React from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useUI } from "../store/ui.tsx";

export const ToastList: React.FC = () => {
  const { toasts, dismissToast } = useUI();

  if (toasts.length === 0) return null;

  return (
    <div className="screen-only pointer-events-none fixed bottom-4 left-1/2 z-[80] flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2">
      {toasts.map((toast) => {
        const Icon =
          toast.tone === "error" ? AlertTriangle : toast.tone === "success" ? CheckCircle2 : Info;
        return (
          <div
            key={toast.id}
            className={`toast-item pointer-events-auto flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-sm shadow-lg backdrop-blur ${
              toast.tone === "error"
                ? "border-red-300 bg-red-50/95 text-red-900 dark:border-red-900/60 dark:bg-red-950/90 dark:text-red-100"
                : toast.tone === "success"
                  ? "border-emerald-300 bg-emerald-50/95 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/90 dark:text-emerald-100"
                  : "border-zinc-200 bg-white/95 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800/95 dark:text-zinc-100"
            }`}
          >
            <Icon size={16} className="mt-0.5 shrink-0" />
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded p-0.5 opacity-60 transition hover:opacity-100"
              aria-label="×"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
