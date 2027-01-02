"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/** Shows a short message at the foot of the screen for a few seconds. Outside the staff frame it does nothing. */
const ToastContext = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

const SECONDS = 6;

/** For what has finished. Anything staff must act on stays on the page instead, because a toast goes away. */
export function Toasts({ children }: { children: ReactNode }) {
  const [list, setList] = useState<{ id: number; text: string }[]>([]);
  const next = useRef(0);
  const drop = (id: number) => setList((all) => all.filter((t) => t.id !== id));
  const say = useCallback((text: string) => {
    const id = next.current++;
    setList((all) => [...all.slice(-2), { id, text }]);
    setTimeout(() => drop(id), SECONDS * 1000);
  }, []);
  return (
    <ToastContext value={say}>
      {children}
      <div className="toasts" role="status">
        {list.map((t) => (
          <p key={t.id}><Icon name="tick" />{t.text}<button type="button" aria-label="Dismiss" onClick={() => drop(t.id)}><Icon name="close" size={16} /></button></p>
        ))}
      </div>
    </ToastContext>
  );
}
