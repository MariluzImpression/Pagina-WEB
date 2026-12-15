# Acceso de la caja y reglas de Firestore

Estado: **preparado, sin publicar**.

## Cómo funciona

1. Cada computador de caja se vincula una sola vez en `pos.html` con el correo y la contraseña de la cuenta de la caja. La sesión queda guardada en ese navegador.
2. Cada cajero sigue entrando con su PIN. El PIN indica quién vende; lo que protege los datos es la sesión del equipo.
3. `firestore.rules` consulta el documento `roles/{uid}` de cada cuenta. Una cuenta sin rol solo puede ver lo mismo que un visitante.

| | Visitante | Caja | Administrador |
|---|---|---|---|
| Productos, catálogo, servicios, promociones, galería, TV | Ver | Ver | Todo |
| Existencias | No | Solo descontar | Todo |
| PIN de cajeros | No | Consultar uno a la vez | Todo |
| Ventas | No | Registrar | Ver |
| `config` (claves) | No | No | Todo |
| `roles` | No | No | No (solo desde la consola) |

## Activación, en este orden

Hazla con la caja cerrada. Si publicas las reglas antes de terminar los pasos 1 a 5, el panel o la caja dejarán de funcionar.

1. En la consola de Firebase, abre Firestore > Reglas y guarda una copia de las reglas actuales fuera del repositorio. Si mencionan colecciones que no están en `firestore.rules`, agrégalas antes de seguir.
2. En Authentication > Users, crea una cuenta para la caja con una contraseña larga y exclusiva. No uses la del administrador.
3. Copia el UID de cada cuenta. En Firestore crea la colección `roles`, con un documento por cuenta cuyo ID sea ese UID y un campo de texto `rol`:
   - `admin` para cada cuenta que usa el panel;
   - `caja` para la cuenta de la caja.
4. Publica la versión web (`pos.html` y `pos.js` 3.2).
5. En cada equipo abre `/pos`, vincúlalo y comprueba que un PIN entra.
6. Publica el contenido de `firestore.rules` en Firestore > Reglas.
7. Comprueba una venta, el historial del panel, la edición de un producto y la TV.
8. Cambia todos los PIN desde el panel: los anteriores estuvieron expuestos.

## Si algo falla

- **Después del paso 6:** vuelve a publicar la copia de las reglas del paso 1. Los PIN quedarán expuestos otra vez hasta corregirlo.
- **La web:** `git revert` del commit de esta mejora. Restaura antes las reglas anteriores, porque la caja antigua no funciona con las nuevas.
- **Equipo perdido o robado:** borra su documento en `roles`; pierde el acceso de inmediato. Como la cuenta es compartida, afecta a todas las cajas que la usan. Para cortar un solo equipo, crea una cuenta por equipo.

## Límites conocidos

- La cuenta de la caja puede probar PIN de uno en uno. El bloqueo tras cinco intentos solo existe en la pantalla.
- El total y los precios de la venta los calcula el navegador de la caja; las reglas comprueban el formato, no el importe.
- El cobro por QR en la TV (rama `codex/piloto-cobros-gratis`) usa otro permiso, `tvCaja`. Al integrarlo hay que sumar su bloque `tv-caja.rules` a este archivo.
