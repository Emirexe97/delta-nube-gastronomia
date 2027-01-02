import { useEffect, useRef } from "react";

// Don't switch the target of a side-panel action just because the pointer
// crossed another table or row on its way to the button. Keyboard focus is instant.
export function usePreviewIntent() {
  const timer = useRef<number | undefined>(undefined);
  function cancel() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancel, []);
  return {
    hover(show: () => void) {
      cancel();
      timer.current = window.setTimeout(show, 110);
    },
    cancel,
  };
}
