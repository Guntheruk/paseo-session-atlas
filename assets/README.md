# Listing Assets Guide (Session Atlas)

Place marketplace icon and screenshots in this `assets/` directory before submitting to the Paseo Plugin Registry (`getpaseo/plugins`). `package.json` already includes `"assets/"` in its `files` array.

## Recommended Files

| File | Required | Notes |
| --- | --- | --- |
| `assets/icon.png` | Optional (recommended) | Square PNG icon (e.g. `256x256` or `512x512`). Must be PNG (SVG is not accepted for manifest `icon`). |
| `assets/screenshot-sidebar-en.png` | **Required (at least 1 EN image)** | Default English screenshot (`Settings -> Language -> English`). Used as the marketplace card thumbnail. |
| `assets/screenshot-search-en.png` | Optional | Fast search modal in English. |
| `assets/screenshot-import-en.png` | Optional | Codex import / repair / undo modal in English. |
| `assets/screenshot-settings-en.png` | Optional | Appearance settings with live preview in English. |
| `assets/screenshot-sidebar-zh-CN.png` | Optional (recommended) | Simplified Chinese sidebar screenshot (`Settings -> Language -> 简体中文`). |
| `assets/screenshot-search-zh-CN.png` | Optional | Simplified Chinese search modal screenshot. |

## Capture Checklist

1. **Hide private data**: Use sample project names, generic directories, and neutral session titles (avoid personal usernames, private repos, tokens, or internal URLs).
2. **Capture English defaults first**: Switch Paseo to **Settings → Language → English** for top-level `media` images.
3. **Supported formats**: PNG, JPG, JPEG, WebP, GIF for images; MP4 or WebM for supplementary videos (the first image in `media` is the card thumbnail).
4. **Update `paseo-plugin.json`** once the files exist:

```json
{
  "id": "session-atlas",
  "name": "Session Atlas",
  "description": "Organize multi-agent sessions by project with cross-device sync, fast search, Codex import/undo, Archive Guard, and workspace policies.",
  "icon": "assets/icon.png",
  "media": [
    "assets/screenshot-sidebar-en.png",
    "assets/screenshot-search-en.png",
    "assets/screenshot-import-en.png",
    "assets/screenshot-settings-en.png"
  ],
  "requirements": {
    "paseo": ">=0.21.2",
    "app": ">=0.21.2"
  },
  "translations": {
    "zh-CN": {
      "name": "Session Atlas（会话图谱）",
      "description": "按项目组织多 Agent 会话，支持跨设备同步、全局快搜、Codex 历史导入与撤销、归档守护及防重复 Workspace 策略。",
      "media": [
        "assets/screenshot-sidebar-zh-CN.png",
        "assets/screenshot-search-zh-CN.png"
      ]
    }
  }
}
```
