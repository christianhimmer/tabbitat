import { defineConfig } from 'wxt';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],

  /**
   * El manifiesto cambia según el navegador.
   *
   * Firefox no tiene la API de grupos de pestañas (`tabGroups`), no entiende
   * `minimum_chrome_version` y, en MV2, los permisos de servidor opcionales van
   * dentro de `optional_permissions` en vez de `optional_host_permissions`.
   */
  manifest: ({ browser }) => {
    const isFirefox = browser === 'firefox';

    return {
      name: 'Tabbitat',
      description:
        'El hábitat de tus pestañas. Guárdalas, organízalas por colecciones y etiquetas y sincronízalas entre navegadores con tu propio servidor. Sin telemetría.',
      version: '0.1.0',

      // `tabGroups` es obligatorio en Chrome: el panel derecho muestra los
      // grupos con su color y el botón "Agrupar todos" los crea. Firefox
      // todavía no tiene esa API, así que allí no se pide.
      permissions: isFirefox
        ? ['storage', 'unlimitedStorage', 'tabs']
        : ['storage', 'unlimitedStorage', 'tabs', 'tabGroups'],

      // Se piden más adelante, solo si el usuario activa esas funciones.
      optional_permissions: isFirefox
        ? ['history', 'http://*/*', 'https://*/*']
        : ['history'],

      // Solo se piden al conectar un servidor de sincronización propio: el
      // usuario elige la URL y el navegador autoriza ese dominio y ninguno más.
      ...(isFirefox
        ? {}
        : { optional_host_permissions: ['http://*/*', 'https://*/*'] }),

      icons: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },

      ...(isFirefox
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'tabbitat@christianhimmer.com',
                strict_min_version: '140.0',
                // Declaración obligatoria en AMO: no se recoge nada.
                data_collection_permissions: { required: ['none'] },
              },
            },
          }
        : { minimum_chrome_version: '116' }),
    };
  },

  // Firefox avisa si el manifiesto no declara la recogida de datos; ya va en
  // `browser_specific_settings.gecko.data_collection_permissions`.
  suppressWarnings: {
    firefoxDataCollection: true,
  },
});
