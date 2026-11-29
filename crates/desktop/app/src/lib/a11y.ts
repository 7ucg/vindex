// Tastatur-Hilfen für Elemente, die optisch Karten/Zeilen sind, aber als Schaltfläche
// wirken (role="button" tabindex="0"). Macht sie mit Enter/Leertaste bedienbar — ohne
// sie zu echten <button> zu machen (würde Grid-/Flex-Layout und Styling brechen).

/** onKeyDown-Handler: löst *fn* bei Enter oder Leertaste aus (und unterdrückt das
 *  Scrollen der Leertaste). Für `role="button"`-Karten. */
export function onActivate<T extends Element>(
  fn: (e: KeyboardEvent & { currentTarget: T }) => void,
): (e: KeyboardEvent & { currentTarget: T }) => void {
  return (e) => {
    if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      fn(e);
    }
  };
}

/** Hält den Tastaturfokus innerhalb von *root* (einfacher Fokus-Trap für Dialoge):
 *  Tab/Shift+Tab zykeln über die fokussierbaren Elemente. Gibt einen Cleanup zurück. */
export function trapFocus(root: HTMLElement): () => void {
  const sel =
    'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const handler = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(sel)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (active === first || !root.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
  root.addEventListener("keydown", handler);
  return () => root.removeEventListener("keydown", handler);
}
