# RetroBox

Tienda en PHP y SQLite para ejecutar en XAMPP. Copia esta carpeta dentro de `htdocs` y abre `http://localhost/retrobox/`. El panel privado está en `http://localhost/retrobox/administracion/`. PHP necesita PDO SQLite, Fileinfo y permisos de escritura en `data/` y `uploads/`.

En la ruta de administración, crea la primera cuenta con un usuario y una contraseña propia de al menos 10 caracteres; esa cuenta será el administrador principal. No existe una contraseña administrativa predeterminada. Desde la sección **Usuarios**, el administrador puede crear o desactivar cuentas colaboradoras, que tienen acceso a publicaciones y métricas, pero no a la gestión de usuarios.

La administración permite publicar y editar artículos con hasta cuatro fotos JPG/PNG/WebP (máximo 5 MB por foto). La previsualización permite cambiar el orden de las fotos; la primera es la portada. Administra las secciones desde la pestaña **Secciones**: puedes crearlas y renombrarlas, y ver cuántos artículos tienen; las secciones con artículos no se pueden eliminar. Las secciones existentes se migran automáticamente desde las categorías actuales. También permite marcar artículos como vendidos o retirarlos. El panel registra vistas, clics, búsquedas, visitas a secciones, artículos añadidos a la caja y consultas de compra. Las métricas se conservan en `data/retrobox.sqlite`; mantén ese directorio protegido y haz copias de seguridad.
# retrobox
