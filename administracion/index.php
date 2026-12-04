<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#f6f0e5">
    <title>Administración · RetroBox</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="../assets/style.css?v=1">
</head>
<body class="admin-page">
    <div class="admin-layout">
        <header class="admin-site-header">
            <a class="admin-brand" href="../" aria-label="RetroBox, volver a la tienda">
                <img src="../assets/retrobox-logo.png" alt="RetroBox">
            </a>
            <div class="admin-heading">
                <p class="eyebrow">ESPACIO PRIVADO</p>
                <h1>Administración</h1>
            </div>
            <a class="admin-store-link" href="../">↗ Ver tienda</a>
        </header>
        <main class="admin-main" id="admin-content" aria-live="polite">
            <p class="admin-intro">Cargando el panel seguro…</p>
        </main>
        <footer class="admin-footer">RetroBox Cajamarca · Administración privada</footer>
    </div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
    <script src="../assets/admin.js" defer></script>
</body>
</html>
