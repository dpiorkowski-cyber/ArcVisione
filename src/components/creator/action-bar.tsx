"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { activityLabelKey, primaryActivities } from "./activity-labels";

interface Props {
  activities: string[];
  /** Pełny kreator obsługuje komendę `back <sekcja>`. */
  withBackCommand: boolean;
  disabled: boolean;
  onSend: (command: string) => void;
  onPrefill: (text: string) => void;
}

export function ActionBar({ activities, withBackCommand, disabled, onSend, onPrefill }: Props) {
  const t = useTranslations("Actions");

  return (
    <div role="group" aria-label={t("label")} className="flex flex-wrap gap-2">
      {activities.map((activity) => {
        const key = activityLabelKey(activity);
        return (
          <Button
            key={activity}
            size="sm"
            variant={primaryActivities.has(activity) ? "default" : "outline"}
            disabled={disabled}
            title={t("sendsCommand", { command: activity })}
            onClick={() => onSend(activity)}
          >
            {key ? t(`items.${key}`) : activity}
          </Button>
        );
      })}
      {withBackCommand && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          title={t("backHint")}
          onClick={() => onPrefill("back ")}
        >
          {t("back")}
        </Button>
      )}
    </div>
  );
}
