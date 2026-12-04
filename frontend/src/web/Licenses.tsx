import { useEffect } from "react";

/** The notices of what the page is made from, over the game until closed. */
export function Licenses({
  text,
  onClose,
}: {
  text: string;
  onClose: () => void;
}) {
  useEffect(
    () => () => {
      // Give the keyboard back to the game.
      document.querySelector<HTMLElement>(".xterm-helper-textarea")?.focus();
    },
    [],
  );

  return (
    <section className="licenses" aria-label="Licenses">
      <button onClick={onClose}>Close</button>
      <pre>{text}</pre>
    </section>
  );
}
