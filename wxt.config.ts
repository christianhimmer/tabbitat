import { defineConfig } from 'wxt';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],

  manifest: {
    name: 'Tabbitat',
    description:
      'El hábitat de tus pestañas. Guarda, organiza y restaura tus pestañas sin cuenta, sin límite y sin telemetría.',
    version: '0.1.0',

    // `tabGroups` es obligatorio: el panel derecho muestra los grupos con su
    // color y el botón "Agrupar todos" los crea. Sin este permiso no hay forma
    // de leer ni fijar el nombre de un grupo.
    permissions: ['storage', 'unlimitedStorage', 'tabs', 'tabGroups'],

    // Se piden más adelante, solo si el usuario activa esas funciones.
    optional_permissions: ['history'],

    // Solo se piden al conectar un servidor de sincronización propio: el
    // usuario elige la URL y Chrome autoriza ese dominio y ninguno más.
    optional_host_permissions: ['http://*/*', 'https://*/*'],

    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },

    // Sin `host_permissions`: la extensión no habla con ningún servidor externo.
    // Cuando llegue el sync (fase 3), el usuario autoriza su propio servidor.

    minimum_chrome_version: '116',
  },
});
