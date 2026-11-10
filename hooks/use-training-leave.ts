"use client";
import { useEffect } from "react";
/** Protect explicit links and reload/close. Saved text drafts cover history traversal. */
export function useTrainingLeave(atRisk: boolean) {
  useEffect(() => {
    if (!atRisk) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
      if (anchor.href === location.href) return;
      if (!window.confirm("当前回答尚未确认或操作仍在进行。离开会中断操作；录音不会暂存。确定离开？")) { event.preventDefault(); event.stopPropagation(); }
    };
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const traverse = (event: Event) => {
      const navigationEvent = event as Event & { navigationType?: string };
      if (navigationEvent.navigationType === "traverse" && event.cancelable && !window.confirm("离开会中断当前操作，录音不会暂存。确定返回或前进？")) event.preventDefault();
    };
    navigation?.addEventListener("navigate", traverse);
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => { navigation?.removeEventListener("navigate", traverse); window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); };
  }, [atRisk]);
  return () => !atRisk || window.confirm("当前回答尚未确认或操作仍在进行。离开会中断操作；录音不会暂存。确定离开？");
}
