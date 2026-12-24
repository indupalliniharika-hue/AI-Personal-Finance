import React, { createContext, useContext, useEffect, useState } from "react";
import { fetchLanguages } from "../api/client";

const FALLBACK_LANGUAGES = [
  { code: "en", name: "English", native_name: "English", tts_locale: "en-IN", fallback_locale: "en-US" },
  { code: "te", name: "Telugu", native_name: "తెలుగు", tts_locale: "te-IN", fallback_locale: "te-IN" },
  { code: "hi", name: "Hindi", native_name: "हिन्दी", tts_locale: "hi-IN", fallback_locale: "hi-IN" },
  { code: "ta", name: "Tamil", native_name: "தமிழ்", tts_locale: "ta-IN", fallback_locale: "ta-IN" },
  { code: "kn", name: "Kannada", native_name: "ಕನ್ನಡ", tts_locale: "kn-IN", fallback_locale: "kn-IN" },
  { code: "ml", name: "Malayalam", native_name: "മലയാളം", tts_locale: "ml-IN", fallback_locale: "ml-IN" },
];

const LanguageContext = createContext({
  languages: FALLBACK_LANGUAGES,
  preferredLanguage: "en",
  setPreferredLanguage: () => {},
  selectedLanguageObj: FALLBACK_LANGUAGES[0],
});

export function LanguageProvider({ children }) {
  const [languages, setLanguages] = useState(FALLBACK_LANGUAGES);
  const [preferredLanguage, setPreferredLanguageState] = useState(() => {
    try {
      return localStorage.getItem("preferredLanguage") || "en";
    } catch {
      return "en";
    }
  });

  useEffect(() => {
    let active = true;
    fetchLanguages()
      .then((data) => {
        if (active && Array.isArray(data?.languages) && data.languages.length > 0) {
          setLanguages(data.languages);
        }
      })
      .catch(() => {
        // Keep fallback language registry if backend is momentarily offline
      });
    return () => {
      active = false;
    };
  }, []);

  const setPreferredLanguage = (code) => {
    setPreferredLanguageState(code);
    try {
      localStorage.setItem("preferredLanguage", code);
    } catch {
      // Ignore storage errors
    }
  };

  const selectedLanguageObj =
    languages.find((l) => l.code === preferredLanguage) || languages[0] || FALLBACK_LANGUAGES[0];

  return (
    <LanguageContext.Provider
      value={{ languages, preferredLanguage, setPreferredLanguage, selectedLanguageObj }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
