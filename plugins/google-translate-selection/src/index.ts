// A floating Google Translate button for text selected in Desktop Phoenix.
// The runtime finds the selection, copies it for a moment, puts the old
// clipboard back, and calls `onPress` with the text.

import { ICON } from "./icon";

const settings = phoenix.settings.define({
  target: {
    type: "select",
    title: "Target language",
    description: "Auto follows Discord's interface language",
    options: [
      { value: "auto", label: "Auto (Discord language)" },
      { value: "ru", label: "Russian" },
      { value: "en", label: "English" },
      { value: "uk", label: "Ukrainian" },
      { value: "de", label: "German" },
      { value: "fr", label: "French" },
      { value: "es", label: "Spanish" },
      { value: "it", label: "Italian" },
      { value: "pt", label: "Portuguese" },
      { value: "pl", label: "Polish" },
      { value: "tr", label: "Turkish" },
      { value: "ja", label: "Japanese" },
      { value: "ko", label: "Korean" },
      { value: "zh-CN", label: "Chinese (Simplified)" },
      { value: "ar", label: "Arabic" },
      { value: "hi", label: "Hindi" },
    ],
    default: "auto",
  },
});

interface Translated {
  translation: string;
  sourceLanguage?: string;
}

const base = (code: string) => code.split("-")[0]!.toLowerCase();

interface UserSettings {
  locale?: string;
}

// Discord's interface language lives in user settings, not in the user object
// (`me().locale` can be en-US while the client draws Russian).
let interfaceLocale: Promise<string> | undefined;

async function interfaceLanguage(): Promise<string> {
  interfaceLocale ??= (async () => {
    try {
      const response = await phoenix.discord.get("/users/@me/settings");
      const locale = response.json<UserSettings>().locale;
      if (locale) return base(locale);
    } catch {
      // The API rejects before the first sync.
    }
    try {
      const me = await phoenix.discord.me();
      if (me?.locale) return base(me.locale);
    } catch {
      // Same, for `me`.
    }
    return "en";
  })();
  return interfaceLocale;
}

async function targetLanguage(): Promise<string> {
  const chosen = settings.target;
  if (chosen !== "auto") return chosen;
  return interfaceLanguage();
}

// Chrome's dictionary endpoint needs no API key, so the plugin ships none.
// It is unofficial; the plugin is unlisted and shows the error as a toast.
function translateUrl(text: string, target: string): string {
  const query: [string, string][] = [
    ["client", "dict-chrome-ex"],
    ["sl", "auto"],
    ["tl", target],
    ["q", text],
  ];
  const encoded = query.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&");
  return `https://clients5.google.com/translate_a/t?${encoded}`;
}

function parseTranslation(body: unknown): Translated {
  // The endpoint answers [[translation, sourceLanguage]].
  if (!Array.isArray(body)) throw new Error("Google returned an unexpected response");
  const row: unknown = body[0];
  if (!Array.isArray(row) || typeof row[0] !== "string" || !row[0]) {
    throw new Error("Google returned no translation");
  }
  return {
    translation: row[0],
    sourceLanguage: typeof row[1] === "string" ? row[1] : undefined,
  };
}

async function translate(text: string, target: string): Promise<Translated> {
  const response = await phoenix.fetch(translateUrl(text, target));
  if (!response.ok) throw new Error(`Google answered ${response.status}`);
  return parseTranslation(response.json<unknown>());
}

function webUrl(text: string, target: string): string {
  return `https://translate.google.com/?sl=auto&tl=${encodeURIComponent(target)}&text=${encodeURIComponent(text)}&op=translate`;
}

async function show(text: string) {
  let target = await targetLanguage();
  let result: Translated;
  try {
    result = await translate(text, target);
  } catch (err) {
    phoenix.ui.toast(`Google Translate: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  // On a Russian client a Russian selection would translate to itself. Keep
  // the interface language for other languages, but pick English (or Russian)
  // when Google says the source already is the target.
  if (result.sourceLanguage && base(result.sourceLanguage) === base(target)) {
    const alternate = base(target) === "en" ? "ru" : "en";
    try {
      result = await translate(text, alternate);
      target = alternate;
    } catch {
      // The first translation is still better than an error.
    }
  }
  const from = result.sourceLanguage ? base(result.sourceLanguage) : "auto";
  const body = `${from} → ${target}\n\n${text}\n\n${result.translation}`;
  const picked = await phoenix.ui.showSheet({
    title: "Google Translate",
    text: body,
    monospace: false,
    options: ["Copy translation", "Open in Google Translate"],
  });
  if (picked === 0) {
    phoenix.ui.copy(result.translation);
    phoenix.ui.toast("Translation copied");
  } else if (picked === 1) {
    phoenix.ui.openUrl!(webUrl(text, target));
  }
}

if (phoenix.platform !== "windows" || !phoenix.ui.addSelectionButton) {
  phoenix.log.warn("Google Translate selection needs Desktop Phoenix on Windows");
} else {
  const remove = phoenix.ui.addSelectionButton({
    icon: ICON,
    onPress(selection) {
      void show(selection.text);
    },
  });
  phoenix.onUnload(remove);
}
