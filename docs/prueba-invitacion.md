# Probar una invitación sin riesgo

Objetivo: entrar como **otra persona** y comprobar que

1. se crea su cuenta,
2. tiene su **propia mesa vacía**,
3. **no ve** tus mesas ni tus pestañas.

Hay dos formas. La primera es la buena; la segunda sirve para salir del paso.

---

## Opción A — Windows Sandbox (recomendado)

Un Windows limpio, aparte del tuyo: si algo sale mal, se cierra y no queda nada.

**Requisitos:** Windows 10 u 11 **Pro, Enterprise o Education** (en Home no
existe). Y virtualización activada en la BIOS.

### 1. Activarlo (una sola vez)

1. Tecla Windows → escribe `optionalfeatures` → **Activar o desactivar
   características de Windows**.
2. Marca **Windows Sandbox** → Aceptar.
3. Reinicia.

Si no aparece en la lista, tu edición de Windows no lo tiene: usa la opción B.

### 2. Preparar la extensión en Windows

El ZIP está en Rojelio:

```
/home/christian/proyectos/Tabbitat/.output/tabbitat-1.0.1-chrome.zip
```

Llévalo como quieras (OneDrive, Tailscale, un pendrive) y descomprímelo en tu
equipo, por ejemplo en `C:\Temp\tabbitat-chrome`. Dentro debe quedar
`manifest.json` en la raíz.

### 3. Arrancar el sandbox con la carpeta dentro

Guarda este archivo como `tabbitat-sandbox.wsb` (al lado del `.wsb` que trae
este repo en `docs/sandbox.wsb`) y cambia **solo** la ruta de `HostFolder`:

```xml
<Configuration>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>C:\Temp\tabbitat-chrome</HostFolder>
      <SandboxFolder>C:\Tabbitat</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
  </MappedFolders>
  <Networking>Default</Networking>
  <ClipboardRedirection>true</ClipboardRedirection>
</Configuration>
```

Doble clic en el `.wsb`. Se abre un Windows nuevo con la carpeta en
`C:\Tabbitat`.

### 4. Instalar y probar

Dentro del sandbox:

1. Abre **Edge**.
2. Ve a `edge://extensions` → activa **Modo de desarrollador** → **Cargar
   descomprimida** → elige `C:\Tabbitat`.
3. Copia el enlace de invitación en tu Chrome normal (botón **Copiar enlace**)
   y pégalo en el Edge del sandbox.
4. **Crear cuenta** con un correo distinto y una contraseña.
5. Comprueba:
   - [ ] Entra sin errores.
   - [ ] Tiene una sola mesa: la suya, **vacía**.
   - [ ] No aparece nada tuyo.
6. En tu Chrome, **Ajustes → Servidor**: la invitación usada ya **no** está en
   la lista, y en *Administración* no aparece como miembro de nada.

Al cerrar el sandbox se borra todo.

---

## Opción B — Un perfil nuevo de Chrome (30 segundos)

Menos aislado, pero sirve para lo mismo.

1. Chrome → círculo del avatar (arriba derecha) → **Añadir** → *Continuar sin
   cuenta*.
2. En esa ventana: `chrome://extensions` → modo desarrollador → **Cargar
   descomprimida** → la carpeta de la extensión.
3. Pega el enlace de invitación y crea la cuenta.

Se borra el perfil y ya está. **Ojo:** las extensiones son por perfil, así que
hay que cargarla otra vez en el perfil nuevo (no hace falta compilar: es la
misma carpeta).

---

## Qué mirar, además de lo obvio

| Comprobación | Dónde |
|---|---|
| La cuenta se creó | El correo nuevo puede entrar y salir |
| Su mesa está vacía | No hay colecciones ni pestañas |
| No ve nada tuyo | Cambia de mesa: solo hay una |
| No es administrador del servidor | Ajustes → Servidor no muestra "Administración" |
| La invitación se consumió | Ya no aparece en tu lista de invitaciones |
| Caducidad | Si caduca, la fila dice **Caducada** y no deja copiar |

## Si algo falla

- **"El registro está cerrado"** → la invitación se usó o caducó. Crea otra.
- **No carga la extensión en el sandbox** → la carpeta debe tener
  `manifest.json` en la raíz, no dentro de una subcarpeta.
- **No conecta** → el sandbox sale a internet por tu equipo; comprueba que
  `https://tabbitat.christianhimmer.com/health` abre dentro del sandbox.
