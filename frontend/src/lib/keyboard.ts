import { useEffect } from "react";

/**
 * Publishes the on-screen keyboard's height as `--keyboard` on the root element (0px when
 * closed). iOS does not shrink the layout viewport for the keyboard, so anything fixed to the
 * bottom of the screen ends up behind it; bottom sheets offset themselves by this variable.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      // Small differences are browser chrome, not a keyboard.
      root.style.setProperty("--keyboard", `${covered > 80 ? covered : 0}px`);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      root.style.removeProperty("--keyboard");
    };
  }, []);
}
