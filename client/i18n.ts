import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import { en, zhCN } from "./i18n-resources.ts";
import { NO_PROJECT, OTHER } from "./model/model.ts";

export const messages = defineTranslations({
  resources: {
    en,
    "zh-CN": zhCN,
  },
});

export function useT() {
  return useTranslation(messages);
}

/**
 * Translates internal sentinel group keys ("(无项目)" / "其他") for display without altering
 * the persisted keys stored in host organization & registry settings.
 */
export function displayGroup(name: string, t: ReturnType<typeof useT>["t"]): string {
  if (name === NO_PROJECT) return t("sidebar.noProject");
  if (name === OTHER) return t("sidebar.other");
  return name;
}
