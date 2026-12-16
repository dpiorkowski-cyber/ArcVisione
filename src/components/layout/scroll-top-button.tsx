"use client";

import { ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/**
 * „Na górę”: przewija do początku najbliższy przewijany kontener oznaczony
 * `data-scroll-root` (np. panel karty w kreatorze), a bez niego całą stronę.
 */
export function ScrollTopButton({
  className,
  onScrollTop,
}: {
  className?: string;
  /** Np. wyłączenie „Podążaj za tekstem”, żeby strumień nie ściągnął strony w dół. */
  onScrollTop?: () => void;
}) {
  const t = useTranslations("Session");
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={className}
      onClick={(e) => {
        onScrollTop?.();
        const root = e.currentTarget.closest<HTMLElement>("[data-scroll-root]");
        if (root && root.scrollHeight > root.clientHeight) {
          root.scrollTo({ top: 0, behavior: "smooth" });
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      <ArrowUp aria-hidden />
      {t("scrollTop")}
    </Button>
  );
}
