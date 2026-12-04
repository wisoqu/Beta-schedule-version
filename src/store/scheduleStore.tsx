import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import {
  scheduleReducer,
  type History,
  type ScheduleAction,
} from "../lib/actions.ts";
import { loadState, saveState } from "../lib/storage.ts";
import { migrateScheduleState } from "../../shared/migrate.mjs";
import { createDemoState } from "../data/seed.ts";
import type { ScheduleState } from "../types.ts";

interface ScheduleStoreValue {
  state: ScheduleState;
  dispatch: (action: ScheduleAction) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Заменить расписание целиком (импорт JSON). */
  replaceState: (next: ScheduleState) => void;
  /** Вернуть демонстрационные данные. */
  resetToDemo: () => void;
}

const ScheduleStoreContext = createContext<ScheduleStoreValue | undefined>(undefined);

function initialHistory(): History {
  const stored = loadState();
  const present = stored ?? createDemoState();
  return { past: [], present, future: [] };
}

export const ScheduleStoreProvider: React.FC<{ children: React.ReactNode; initialState?: ScheduleState; onChange?: (state: ScheduleState) => void }> = ({ children, initialState, onChange }) => {
  const [history, rawDispatch] = useReducer(scheduleReducer, initialState, (initial) => initial ? {past: [], present: migrateScheduleState(initial) as ScheduleState, future: []} : initialHistory());
  const firstRun = useRef(true);
  const previousRemote = useRef(initialState);
  const skipRemoteSave = useRef(false);

  useEffect(() => {
    if (initialState && initialState !== previousRemote.current) {
      previousRemote.current = initialState;
      skipRemoteSave.current = true;
      rawDispatch({ type: "history/reset", state: initialState });
    }
  }, [initialState]);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (skipRemoteSave.current) { skipRemoteSave.current = false; return; }
    if (onChange) onChange(history.present);
    else saveState(history.present);
  }, [history.present, onChange]);

  const dispatch = useCallback((action: ScheduleAction) => rawDispatch(action), []);
  const undo = useCallback(() => rawDispatch({ type: "undo" }), []);
  const redo = useCallback(() => rawDispatch({ type: "redo" }), []);

  const value = useMemo<ScheduleStoreValue>(
    () => ({
      state: history.present,
      dispatch,
      undo,
      redo,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      replaceState: (next) => rawDispatch({ type: "state/replace", state: next }),
      resetToDemo: () => rawDispatch({ type: "state/replace", state: createDemoState() }),
    }),
    [history, dispatch, undo, redo],
  );

  return (
    <ScheduleStoreContext.Provider value={value}>{children}</ScheduleStoreContext.Provider>
  );
};

export function useScheduleStore(): ScheduleStoreValue {
  const context = useContext(ScheduleStoreContext);
  if (!context) {
    throw new Error("useScheduleStore must be used inside ScheduleStoreProvider");
  }
  return context;
}
