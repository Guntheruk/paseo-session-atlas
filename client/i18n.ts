import { defineTranslations, useTranslation } from "@getpaseo/plugin/client";
import type { PluginText } from "@getpaseo/plugin";
import { en, zhCN } from "./i18n-resources.ts";
import { NO_PROJECT, OTHER } from "./model/model.ts";

type EnResource = typeof en;
type NativeMessages = ReturnType<typeof defineTranslations<EnResource>>;
type NativeT = ReturnType<typeof useTranslation<EnResource>>["t"];
export type Translator = NativeT;

function lookup(resource: Record<string, unknown>, key: string): string {
  let cur: unknown = resource;
  for (const part of key.split(".")) {
    if (!cur || typeof cur !== "object") return key;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === "string" ? cur : key;
}

function interpolate(template: string, opts?: Record<string, unknown>): string {
  if (!opts) return template;
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, raw: string) => {
    const val = opts[raw.trim()];
    return val === undefined || val === null ? "" : String(val);
  });
}

function detectFallbackLocale(): string {
  try {
    const loc = Intl?.DateTimeFormat?.().resolvedOptions?.().locale;
    if (typeof loc === "string" && loc) return loc;
  } catch {
    // ignore
  }
  return "en";
}

function fallbackTranslate(key: string, opts?: Record<string, unknown>, locale = detectFallbackLocale()): string {
  const dict = locale.toLowerCase().startsWith("zh") ? zhCN : en;
  return interpolate(lookup(dict as unknown as Record<string, unknown>, key), opts);
}

function createNativeMessages() {
  try {
    if (typeof defineTranslations !== "function") return null;
    // React Native Hermes on mobile may omit Intl.getCanonicalLocales, which Paseo's
    // defineTranslations calls during resource validation.
    if (typeof Intl === "undefined" || typeof Intl.getCanonicalLocales !== "function") return null;
    return defineTranslations({
      resources: {
        en,
        "zh-CN": zhCN,
      },
    });
  } catch {
    return null;
  }
}

const nativeMessages: NativeMessages | null = createNativeMessages();

/** Returns a reactive PluginMessage when Paseo i18n is available, else a plain localized string. */
export function label(key: "nav.sidebar" | "nav.appearance" | "nav.workspace" | "nav.guard" | "nav.reservoir" | "nav.coldViewer"): PluginText {
  if (nativeMessages) return nativeMessages.message(key);
  return fallbackTranslate(key);
}

function useFallbackT(): { locale: string; t: Translator } {
  const locale = detectFallbackLocale();
  const t = ((key: string, opts?: Record<string, unknown>) => fallbackTranslate(key, opts, locale)) as unknown as Translator;
  return { locale, t };
}

export function useT(): { locale: string; t: Translator } {
  if (nativeMessages && typeof useTranslation === "function") {
    return useTranslation(nativeMessages);
  }
  return useFallbackT();
}

/**
 * Translates internal sentinel group keys ("(无项目)" / "其他") for display without altering
 * the persisted keys stored in host organization & registry settings.
 */
export function displayGroup(name: string, t: Translator): string {
  if (name === NO_PROJECT) return t("sidebar.noProject");
  if (name === OTHER) return t("sidebar.other");
  return name;
}
