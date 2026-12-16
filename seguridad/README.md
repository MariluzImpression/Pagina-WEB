# Acceso de la caja y reglas de Firestore

Estado: el acceso de la caja y sus reglas están publicados desde el 16 de diciembre de 2026. El bloque de turnos y artículos de caja (POS 4.0) requiere publicar esta versión de `firestore.rules` **antes** que la web.

## Cómo funciona

1. Cada computador de caja se vincula una sola vez en `pos.html` con el correo y la contraseña de la cuenta de la caja. La sesión queda guardada en ese navegador.
2. Cada cajero sigue entrando con su PIN. El PIN indica quién vende; lo que protege los datos es la sesión del equipo.
3. `firestore.rules` reconoce al administrador y a la caja por su UID de Firebase Authentication. Cualquier otra cuenta solo puede ver lo mismo que un visitante. Para autorizar otra, agrega su UID a `esAdmin()` o `esCaja()` y vuelve a publicar las reglas.

| | Visitante | Caja | Administrador |
|---|---|---|---|
| Productos, catálogo, servicios, promociones, galería, TV | Ver | Ver | Todo |
| Existencias | No | Solo descontar | Todo |
| PIN de cajeros | No | Consultar uno a la vez | Todo |
| Artículos de caja (`pos_articulos`) | No | Ver y descontar existencias | Todo |
| Turno de caja (`caja_estado`, `caja_turnos`) | No | Abrir, ver y cerrar el turno actual | Ver todos, abrir y cerrar |
| Entradas y salidas (`caja_movimientos`) | No | Registrar y ver las del turno abierto | Registrar y ver todas |
| Ventas | No | Registrar y ver las del turno abierto | Registrar, ver todas y anular |
| `config` (claves) | No | No | Todo |

## Turnos y ventas (POS 4.0)

- La caja funciona en cualquier equipo vinculado con la cuenta de la caja o la de administración, más el PIN. En el mostrador conviene la de la caja: la otra deja el panel accesible en ese navegador.
- `caja_estado/actual` guarda el id del turno abierto. Hay un solo turno a la vez para todas las cajas.
- Sin turno abierto las reglas rechazan ventas y movimientos. Al cerrarlo, la caja deja de ver sus ventas.
- Una venta no se edita ni se borra. El administrador la anula desde el panel y las existencias se devuelven.
- Sin internet, las ventas quedan en el navegador y se envían al volver la conexión. Abrir y cerrar la caja sí requiere internet.
- Para publicar: primero `firestore.rules` y enseguida la web. La caja 3.2 no puede vender con estas reglas.
- Para volver atrás: publica las reglas anteriores (`git show 63538ef:seguridad/firestore.rules`) y revierte el commit de la web. Las colecciones nuevas se conservan.

## Activación inicial, en este orden

Hazla con la caja cerrada. Si publicas las reglas antes de vincular la caja, dejará de funcionar.

1. Guarda una copia de las reglas actuales fuera del repositorio.
2. Crea en Authentication la cuenta de la caja con el UID `caja-mostrador`. La consola no permite elegir el UID; se hace con la API de administración.
3. Publica la versión web (`pos.html` y `pos.js` 3.2). Funciona con las reglas anteriores y con las nuevas.
4. En cada equipo abre `/pos`, vincúlalo y comprueba que un PIN entra.
5. Publica `firestore.rules`.
6. Comprueba una venta, el historial del panel, la edición de un producto y la TV.
7. Cambia todos los PIN desde el panel: los anteriores estuvieron expuestos.

## Si algo falla

- **Después del paso 5:** vuelve a publicar la copia de las reglas del paso 1. Los PIN quedarán expuestos otra vez hasta corregirlo.
- **La web:** `git revert` del commit de esta mejora. Restaura antes las reglas anteriores, porque la caja antigua no funciona con las nuevas.
- **Equipo perdido o robado:** quita `caja-mostrador` de `esCaja()` y publica las reglas para cortar el acceso. Afecta a todas las cajas, porque comparten la cuenta. Luego cambia la contraseña y vuelve a vincular los equipos.

## Límites conocidos

- La cuenta de la caja puede probar PIN de uno en uno. El bloqueo tras cinco intentos solo existe en la pantalla.
- El total y los precios de la venta los calcula el navegador de la caja; las reglas comprueban el formato, no el importe.
- El cobro por QR en la TV (rama `codex/piloto-cobros-gratis`) usa otro permiso, `tvCaja`. Al integrarlo hay que sumar su bloque `tv-caja.rules` a este archivo.
