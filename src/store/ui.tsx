import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { dictionaries, type Language, type StringKey } from "../i18n/strings.ts";

export type Theme = "light" | "dark";

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

interface UIContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: StringKey, params?: Record<string, string | number>) => string;
  toasts: Toast[];
  pushToast: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
}

const UIContext = createContext<UIContextValue | undefined>(undefined);

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

let toastCounter = 0;

export const UIProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() =>
    readStorage("preferred_theme") === "dark" ? "dark" : "light",
  );
  const [lang, setLangState] = useState<Language>(() =>
    readStorage("preferred_lang") === "en" ? "en" : "ru",
  );
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
    writeStorage("preferred_theme", theme);
  }, [theme]);

  useEffect(() => {
    writeStorage("preferred_lang", lang);
    document.documentElement.lang = lang;
  }, [lang]);

  const pushToast = useCallback((message: string, tone: Toast["tone"] = "info") => {
    toastCounter += 1;
    const id = toastCounter;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const value = useMemo<UIContextValue>(
    () => ({
      theme,
      setTheme: setThemeState,
      lang,
      setLang: setLangState,
      t: (key: StringKey, params?: Record<string, string | number>) => {
        const template = dictionaries[lang][key] ?? key;
        if (!params) return template;
        return template.replace(/\{(\w+)\}/g, (match, name: string) =>
          name in params ? String(params[name]) : match,
        );
      },
      toasts,
      pushToast,
      dismissToast,
    }),
    [theme, lang, toasts, pushToast, dismissToast],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
};

export function useUI(): UIContextValue {
  const context = useContext(UIContext);
  if (!context) throw new Error("useUI must be used inside UIProvider");
  return context;
}
