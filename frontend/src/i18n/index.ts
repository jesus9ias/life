/**
 * i18next initialisation (frontend/spec.md §11).
 *
 * The selected language lives in component state for the session only. It is
 * deliberately not persisted and not read from the browser locale, consistent
 * with the project's ephemeral-state philosophy (main spec §12) — the app
 * always starts in `DEFAULT_LANGUAGE`.
 *
 * Stage 1 scaffolds the resource structure and mounts the provider. Full string
 * coverage for every UI surface lands in Stage 10.
 */
import i18next, { type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from '@/config/constants';

import en from './en/translation.json';
import es from './es/translation.json';

/**
 * Initialises the shared i18next instance, or returns it if already initialised.
 *
 * Astro renders islands independently, so this can be reached more than once in
 * a single page load; re-initialising would reset the language mid-session.
 */
export function initI18n(): I18n {
  if (!i18next.isInitialized) {
    void i18next.use(initReactI18next).init({
      resources: {
        es: { translation: es },
        en: { translation: en },
      },
      lng: DEFAULT_LANGUAGE,
      fallbackLng: DEFAULT_LANGUAGE,
      supportedLngs: [...SUPPORTED_LANGUAGES],
      interpolation: {
        // React escapes interpolated values already.
        escapeValue: false,
      },
    });
  }

  return i18next;
}

export default i18next;
