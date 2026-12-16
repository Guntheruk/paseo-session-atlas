import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import { en, zhCN } from "./i18n-resources.ts";

export const messages = defineTranslations({
  resources: {
    en,
    "zh-CN": zhCN,
  },
});

export function useT() {
  return useTranslation(messages);
}
