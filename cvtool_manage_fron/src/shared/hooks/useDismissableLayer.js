import { useEffect } from "react";

export default function useDismissableLayer(open, rootRef, onDismiss, { capture = false } = {}) {
  useEffect(() => {
    if (!open) return undefined;

    function closeOnOutside(event) {
      const target = event.target;
      const isNode = typeof Node !== "undefined" && target instanceof Node;
      if (isNode && rootRef.current?.contains(target)) return;
      onDismiss();
    }

    function closeOnEscape(event) {
      if (event.key === "Escape") onDismiss();
    }

    document.addEventListener("pointerdown", closeOnOutside, capture);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside, capture);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [capture, onDismiss, open, rootRef]);
}
