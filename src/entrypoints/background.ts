import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { ensureDefaultSpace } from '@/db/repo';

/**
 * Service worker mínimo en fase 1: garantiza que el espacio personal exista
 * desde la instalación, para que el newtab siempre encuentre dónde escribir.
 */
export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    void ensureDefaultSpace();
  });
});
