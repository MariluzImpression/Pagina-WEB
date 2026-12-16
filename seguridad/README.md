# Acceso a la caja y reglas de Firestore

## Cómo funciona

1. El administrador crea cada cajero en el panel, en **Cajeros**, con nombre, usuario y contraseña.
2. El cajero entra en `/pos` desde cualquier computador con su usuario y contraseña. También puede entrar el administrador con su correo.
3. `firestore.rules` protege los datos. Tener cuenta no basta: un cajero es una cuenta con ficha en `pos_users`, y solo el administrador crea fichas.

Por dentro, cada usuario es una cuenta de Firebase Authentication con un correo interno que no recibe mensajes. `usuarios_caja/{usuario}` guarda ese correo para poder iniciar sesión.

| | Visitante | Cajero | Administrador |
|---|---|---|---|
| Productos, catálogo, servicios, promociones, galería, TV | Ver | Ver | Todo |
| Existencias | No | Solo descontar | Todo |
| Fichas de cajeros (`pos_users`) | No | Ver la suya | Todo |
| Correo interno de un usuario (`usuarios_caja`) | Consultar de a uno | Consultar de a uno | Todo |
| Artículos de caja (`pos_articulos`) | No | Ver y descontar existencias | Todo |
| Turno (`caja_estado`, `caja_turnos`) | No | Abrir, ver y cerrar el actual | Ver todos, abrir y cerrar |
| Entradas y salidas (`caja_movimientos`) | No | Registrar y ver las del turno abierto | Registrar y ver todas |
| Ventas | No | Registrar y ver las del turno abierto | Registrar, ver todas y anular |
| Contenido diario (`contenido_propuestas`, `contenido_equipos`) | No | No | Todo |
| `config` (claves) | No | No | Todo |

## Cajeros

- **Cambiar la contraseña:** se escribe una nueva en el panel. Se crea otra cuenta y la anterior pierde el acceso en todos los equipos.
- **Quitar a alguien:** al eliminarlo del panel pierde el acceso de inmediato. Sus ventas se conservan.
- Las cuentas sin ficha quedan en Firebase Authentication sin ningún permiso.
- La cuenta `caja@impressioncolombia.com` (UID `caja-mostrador`) sigue funcionando. Para retirarla, quita ese UID de `esCaja()` y publica las reglas.
- Otro administrador se autoriza agregando su UID a `esAdmin()`.

## Computador de contenido

Tiene su propia cuenta con ficha en `contenido_equipos`. Solo crea propuestas pendientes y las lee: no aprueba, no publica y no ve ventas ni claves. Al descargar otra conexión desde el panel, la anterior pierde el acceso. Uso e instalación en `contenido/README.md`.

## Turnos y ventas

- `caja_estado/actual` guarda el id del turno abierto. Hay un solo turno a la vez para todas las cajas.
- Sin turno abierto las reglas rechazan ventas y movimientos. Al cerrarlo, el cajero deja de ver sus ventas.
- Cada venta queda a nombre de la cuenta que la hizo. No se edita ni se borra; el administrador la anula desde el panel y las existencias se devuelven.
- Sin internet, las ventas quedan en el navegador y se envían al volver la conexión con esa misma sesión. Entrar, abrir y cerrar la caja sí requiere internet.

## Publicar y volver atrás

Primero `firestore.rules` y enseguida la web, con la caja cerrada: las versiones viejas de una y otra no funcionan juntas.

Para volver a la versión anterior, publica las reglas de ese commit (`git show <sha>:seguridad/firestore.rules`) y revierte los commits de la web.

## Límites conocidos

- Firebase frena los intentos repetidos de contraseña, pero la página es pública: usa contraseñas que no se adivinen.
- El total y los precios de la venta los calcula el navegador de la caja; las reglas comprueban el formato, no el importe.
- El cobro por QR en la TV (rama `codex/piloto-cobros-gratis`) usa otro permiso, `tvCaja`. Al integrarlo hay que sumar su bloque `tv-caja.rules` a este archivo.
