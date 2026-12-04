<?php
declare(strict_types=1);

session_name('RETROBOXSESSID');
session_set_cookie_params([
    'httponly' => true,
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'samesite' => 'Lax',
]);
session_start();

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Frame-Options: DENY');

$dataDirectory = __DIR__ . DIRECTORY_SEPARATOR . 'data';
$uploadDirectory = __DIR__ . DIRECTORY_SEPARATOR . 'uploads';
if (!is_dir($dataDirectory) && !mkdir($dataDirectory, 0750, true) && !is_dir($dataDirectory)) {
    http_response_code(500);
    exit('No se pudo crear el directorio de datos.');
}
if (!is_dir($uploadDirectory) && !mkdir($uploadDirectory, 0755, true) && !is_dir($uploadDirectory)) {
    http_response_code(500);
    exit('No se pudo crear el directorio de imágenes.');
}

$db = new PDO('sqlite:' . $dataDirectory . DIRECTORY_SEPARATOR . 'retrobox.sqlite', null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$db->exec('PRAGMA foreign_keys = ON');
$db->exec(
    'CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT \'admin\' CHECK(role IN (\'admin\', \'staff\')),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        price REAL NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        condition_label TEXT NOT NULL,
        image TEXT NOT NULL DEFAULT \'\',
        status TEXT NOT NULL DEFAULT \'active\' CHECK(status IN (\'active\', \'sold\', \'hidden\')),
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS product_images (
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        image TEXT NOT NULL,
        PRIMARY KEY(product_id, position)
    );
    CREATE TABLE IF NOT EXISTS sections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        product_id INTEGER,
        query_text TEXT NOT NULL DEFAULT \'\',
        section_name TEXT NOT NULL DEFAULT \'\',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS events_type_date ON events(event_type, created_at);
    CREATE INDEX IF NOT EXISTS events_product ON events(product_id);'
);

$adminColumns = array_column($db->query('PRAGMA table_info(admins)')->fetchAll(), 'name');
if (!in_array('role', $adminColumns, true)) {
    $db->exec('ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT \'admin\'');
}
if (!in_array('active', $adminColumns, true)) {
    $db->exec('ALTER TABLE admins ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
}

$productCount = (int)$db->query('SELECT COUNT(*) FROM products')->fetchColumn();
if ($productCount === 0) {
    $seed = $db->prepare(
        'INSERT INTO products (name, price, description, category, condition_label, image, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    $examples = [
        ['Consola portátil retro', 189.00, 'Una clásica consola portátil para volver a disfrutar de tus juegos favoritos. Pieza de colección, se entrega probada.', 'Videojuegos', 'Buen estado', 'assets/demo-console.svg'],
        ['Cámara analógica vintage', 145.00, 'Cámara compacta con ese encanto de la fotografía en película. Ideal para coleccionar o empezar a experimentar.', 'Vintage', 'Buen estado', 'assets/demo-camera.svg'],
        ['Auto clásico de colección', 79.00, 'Un pequeño clásico para la vitrina o para regalar. Revisa las fotos y consulta cualquier detalle por WhatsApp.', 'Juguetes', 'Muy buen estado', 'assets/demo-car.svg'],
        ['Figura de colección', 95.00, 'Figura decorativa de edición especial. Una pieza con personalidad para completar tu colección.', 'Coleccionables', 'Buen estado', 'assets/demo-figure.svg'],
        ['Radio portátil retro', 110.00, 'Diseño de inspiración clásica y sonido con mucho carácter. Una curiosidad especial para tu espacio.', 'Curiosidades', 'Buen estado', 'assets/demo-radio.svg'],
        ['Juguete con historia', 65.00, 'Pieza vintage para quienes disfrutan encontrar objetos únicos. Mira las fotografías y pregunta por su estado.', 'Juguetes', 'Detalles de uso', 'assets/demo-toy.svg'],
    ];
    foreach ($examples as $example) {
        $seed->execute($example);
    }
}

$sectionNames = $db->query(
    'SELECT DISTINCT TRIM(category) FROM products WHERE TRIM(category) != \'\''
)->fetchAll(PDO::FETCH_COLUMN);
$insertSection = $db->prepare('INSERT OR IGNORE INTO sections (name) VALUES (?)');
foreach ($sectionNames as $sectionName) {
    $insertSection->execute([$sectionName]);
}
$db->exec(
    'UPDATE products SET category = (
        SELECT name FROM sections WHERE name = TRIM(products.category) COLLATE NOCASE
     )
     WHERE EXISTS (
        SELECT 1 FROM sections WHERE name = TRIM(products.category) COLLATE NOCASE
     ) AND category != (
        SELECT name FROM sections WHERE name = TRIM(products.category) COLLATE NOCASE
     )'
);

$legacyImages = $db->query(
    'SELECT p.id, p.image FROM products p
     WHERE p.image != \'\' AND NOT EXISTS (
         SELECT 1 FROM product_images pi WHERE pi.product_id = p.id
     )'
)->fetchAll();
$migrateImage = $db->prepare('INSERT INTO product_images (product_id, position, image) VALUES (?, 0, ?)');
foreach ($legacyImages as $legacyImage) {
    $migrateImage->execute([(int)$legacyImage['id'], $legacyImage['image']]);
}

function respond(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function inputData(): array
{
    $raw = file_get_contents('php://input');
    $data = json_decode($raw === false ? '' : $raw, true);
    return is_array($data) ? $data : $_POST;
}

function requireAdmin(): void
{
    if (empty($_SESSION['admin_id'])) {
        respond(['error' => 'Inicia sesión para continuar.'], 401);
    }
    global $db;
    $statement = $db->prepare('SELECT role, active FROM admins WHERE id = ?');
    $statement->execute([(int)$_SESSION['admin_id']]);
    $account = $statement->fetch();
    if (!$account || !(int)$account['active']) {
        $_SESSION = [];
        respond(['error' => 'Esta cuenta está desactivada.'], 401);
    }
    $_SESSION['role'] = $account['role'];
}

function requireOwner(): void
{
    requireAdmin();
    if (($_SESSION['role'] ?? '') !== 'admin') {
        respond(['error' => 'Solo el administrador principal puede gestionar usuarios.'], 403);
    }
}

function attachProductImages(PDO $db, array &$products): void
{
    $images = $db->prepare('SELECT image FROM product_images WHERE product_id = ? ORDER BY position');
    foreach ($products as &$product) {
        $images->execute([(int)$product['id']]);
        $product['images'] = array_column($images->fetchAll(), 'image');
        if ($product['images'] === [] && $product['image'] !== '') {
            $product['images'] = [$product['image']];
        }
    }
    unset($product);
}

function fetchSections(PDO $db): array
{
    $sections = $db->query(
        'SELECT s.id, s.name, COUNT(p.id) AS article_count,
                SUM(CASE WHEN p.status = \'active\' THEN 1 ELSE 0 END) AS active_count
         FROM sections s LEFT JOIN products p ON p.category = s.name
         GROUP BY s.id ORDER BY s.name COLLATE NOCASE'
    )->fetchAll();
    foreach ($sections as &$section) {
        $section['id'] = (int)$section['id'];
        $section['article_count'] = (int)$section['article_count'];
        $section['active_count'] = (int)$section['active_count'];
    }
    unset($section);
    return $sections;
}

function requireCsrf(): void
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($token) || empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $token)) {
        respond(['error' => 'La sesión venció. Actualiza la página e inténtalo de nuevo.'], 403);
    }
}

function cleanText(mixed $value, int $maxLength): string
{
    if (!is_string($value)) {
        return '';
    }
    return trim(mb_substr(strip_tags($value), 0, $maxLength));
}

function saveImage(array $file, string $uploadDirectory): string
{
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return '';
    }
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK || ($file['size'] ?? 0) > 5 * 1024 * 1024) {
        respond(['error' => 'La imagen no se pudo subir o supera el límite de 5 MB.'], 422);
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!isset($extensions[$mime]) || @getimagesize($file['tmp_name']) === false) {
        respond(['error' => 'Usa una imagen JPG, PNG o WebP válida.'], 422);
    }
    $filename = bin2hex(random_bytes(16)) . '.' . $extensions[$mime];
    if (!move_uploaded_file($file['tmp_name'], $uploadDirectory . DIRECTORY_SEPARATOR . $filename)) {
        respond(['error' => 'No se pudo guardar la imagen.'], 500);
    }
    return 'uploads/' . $filename;
}

function countSelectedImages(array $files): int
{
    if (!isset($files['name']) || !is_array($files['name'])) {
        return 0;
    }
    return count(array_filter(
        $files['name'],
        static fn($name, $index) => ($files['error'][$index] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE,
        ARRAY_FILTER_USE_BOTH
    ));
}

function saveImages(array $files, string $uploadDirectory): array
{
    if (!isset($files['name']) || !is_array($files['name'])) {
        return [];
    }
    $selected = [];
    foreach ($files['name'] as $index => $name) {
        if (($files['error'][$index] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            $selected[] = $index;
        }
    }
    if (count($selected) > 4) {
        respond(['error' => 'Puedes subir un máximo de 4 fotos por artículo.'], 422);
    }
    $images = [];
    foreach ($selected as $index) {
        $image = saveImage([
            'name' => $files['name'][$index],
            'type' => $files['type'][$index] ?? '',
            'tmp_name' => $files['tmp_name'][$index] ?? '',
            'error' => $files['error'][$index] ?? UPLOAD_ERR_NO_FILE,
            'size' => $files['size'][$index] ?? 0,
        ], $uploadDirectory);
        $images[] = $image;
    }
    return $images;
}

if (isset($_GET['api'])) {
    $action = (string)$_GET['api'];
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($action === 'bootstrap' && $method === 'GET') {
        $products = $db->query(
            'SELECT id, name, price, description, category, condition_label, image, status, is_demo
             FROM products WHERE status = \'active\' ORDER BY created_at DESC, id DESC'
        )->fetchAll();
        attachProductImages($db, $products);
        foreach ($products as &$product) {
            $product['id'] = (int)$product['id'];
            $product['price'] = (float)$product['price'];
            $product['is_demo'] = (bool)$product['is_demo'];
        }
        unset($product);
        $account = null;
        if (!empty($_SESSION['admin_id'])) {
            $currentAccount = $db->prepare('SELECT username, role, active FROM admins WHERE id = ?');
            $currentAccount->execute([(int)$_SESSION['admin_id']]);
            $account = $currentAccount->fetch() ?: null;
        }
        $authenticated = $account !== null && (int)$account['active'] === 1;
        if (!$authenticated) {
            unset($_SESSION['admin_id'], $_SESSION['role'], $_SESSION['username']);
        }
        respond([
            'products' => $products,
            'sections' => fetchSections($db),
            'configured' => (int)$db->query('SELECT COUNT(*) FROM admins')->fetchColumn() > 0,
            'authenticated' => $authenticated,
            'user' => $authenticated ? [
                'id' => (int)$_SESSION['admin_id'],
                'username' => $account['username'],
                'role' => $account['role'],
            ] : null,
            'csrf' => $_SESSION['csrf'] ??= bin2hex(random_bytes(32)),
        ]);
    }

    if ($action === 'event' && $method === 'POST') {
        $data = inputData();
        $allowed = ['page_view', 'product_view', 'product_click', 'search', 'section_view', 'share', 'add_cart', 'checkout'];
        $type = cleanText($data['type'] ?? '', 32);
        if (!in_array($type, $allowed, true)) {
            respond(['error' => 'Evento no válido.'], 422);
        }
        $query = cleanText($data['query'] ?? '', 120);
        $section = cleanText($data['section'] ?? '', 80);
        $productId = filter_var($data['productId'] ?? null, FILTER_VALIDATE_INT);
        $statement = $db->prepare(
            'INSERT INTO events (event_type, product_id, query_text, section_name) VALUES (?, ?, ?, ?)'
        );
        $statement->execute([$type, $productId ?: null, $query, $section]);
        respond(['ok' => true]);
    }

    if ($action === 'admin-sections' && $method === 'GET') {
        requireAdmin();
        respond(['sections' => fetchSections($db)]);
    }

    if ($action === 'setup' && $method === 'POST') {
        requireCsrf();
        $db->exec('BEGIN IMMEDIATE');
        if ((int)$db->query('SELECT COUNT(*) FROM admins')->fetchColumn() > 0) {
            $db->exec('ROLLBACK');
            respond(['error' => 'La cuenta inicial ya fue creada. Inicia sesión.'], 409);
        }
        $data = inputData();
        $username = cleanText($data['username'] ?? '', 40);
        $password = is_string($data['password'] ?? null) ? $data['password'] : '';
        if (!preg_match('/^[a-zA-Z0-9._-]{3,40}$/', $username) || strlen($password) < 10) {
            $db->exec('ROLLBACK');
            respond(['error' => 'Usa un usuario de 3 a 40 caracteres y una contraseña de al menos 10 caracteres.'], 422);
        }
        $statement = $db->prepare('INSERT INTO admins (username, password_hash, role) VALUES (?, ?, \'admin\')');
        try {
            $statement->execute([$username, password_hash($password, PASSWORD_DEFAULT)]);
            $db->exec('COMMIT');
        } catch (PDOException $exception) {
            $db->exec('ROLLBACK');
            if (str_contains($exception->getMessage(), 'UNIQUE')) {
                respond(['error' => 'Ese usuario ya existe.'], 409);
            }
            throw $exception;
        }
        session_regenerate_id(true);
        $_SESSION['admin_id'] = (int)$db->lastInsertId();
        $_SESSION['username'] = $username;
        $_SESSION['role'] = 'admin';
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        respond([
            'ok' => true,
            'csrf' => $_SESSION['csrf'],
            'id' => (int)$_SESSION['admin_id'],
            'username' => $username,
            'role' => 'admin',
        ]);
    }

    if ($action === 'login' && $method === 'POST') {
        requireCsrf();
        $data = inputData();
        $username = cleanText($data['username'] ?? '', 40);
        $statement = $db->prepare('SELECT id, username, password_hash, role FROM admins WHERE username = ? AND active = 1');
        $statement->execute([$username]);
        $admin = $statement->fetch();
        if (!$admin || !password_verify((string)($data['password'] ?? ''), $admin['password_hash'])) {
            respond(['error' => 'Usuario o contraseña incorrectos.'], 401);
        }
        session_regenerate_id(true);
        $_SESSION['admin_id'] = (int)$admin['id'];
        $_SESSION['username'] = $admin['username'];
        $_SESSION['role'] = $admin['role'];
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        respond([
            'ok' => true,
            'csrf' => $_SESSION['csrf'],
            'id' => (int)$admin['id'],
            'username' => $admin['username'],
            'role' => $admin['role'],
        ]);
    }

    if ($action === 'logout' && $method === 'POST') {
        requireAdmin();
        requireCsrf();
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        respond(['ok' => true, 'csrf' => $_SESSION['csrf']]);
    }

    if ($action === 'admin-products' && $method === 'GET') {
        requireAdmin();
        $products = $db->query('SELECT * FROM products ORDER BY created_at DESC, id DESC')->fetchAll();
        attachProductImages($db, $products);
        foreach ($products as &$product) {
            $product['id'] = (int)$product['id'];
            $product['price'] = (float)$product['price'];
            $product['is_demo'] = (bool)$product['is_demo'];
        }
        unset($product);
        respond(['products' => $products]);
    }

    if ($action === 'metrics' && $method === 'GET') {
        requireAdmin();
        $totals = $db->query(
            'SELECT
                COUNT(*) AS all_events,
                SUM(CASE WHEN event_type IN (\'page_view\', \'product_view\') THEN 1 ELSE 0 END) AS views,
                SUM(CASE WHEN event_type = \'product_click\' THEN 1 ELSE 0 END) AS clicks,
                SUM(CASE WHEN event_type = \'search\' THEN 1 ELSE 0 END) AS searches,
                SUM(CASE WHEN event_type = \'checkout\' THEN 1 ELSE 0 END) AS checkouts
             FROM events WHERE created_at >= datetime(\'now\', \'-30 days\')'
        )->fetch();
        $popularSearches = $db->query(
            'SELECT query_text AS term, COUNT(*) AS total FROM events
             WHERE event_type = \'search\' AND query_text != \'\' AND created_at >= datetime(\'now\', \'-30 days\')
             GROUP BY query_text ORDER BY total DESC'
        )->fetchAll();
        $popularProducts = $db->query(
            'SELECT p.id, p.name, COUNT(*) AS total FROM events e
             JOIN products p ON p.id = e.product_id
             WHERE e.event_type IN (\'product_view\', \'product_click\')
               AND e.created_at >= datetime(\'now\', \'-30 days\')
             GROUP BY p.id ORDER BY total DESC'
        )->fetchAll();
        respond([
            'totals' => array_map(static fn($value) => (int)($value ?? 0), $totals),
            'popularSearches' => $popularSearches,
            'popularProducts' => $popularProducts,
        ]);
    }

    if ($action === 'users' && $method === 'GET') {
        requireOwner();
        $users = $db->query(
            'SELECT id, username, role, active, created_at FROM admins ORDER BY role, username'
        )->fetchAll();
        foreach ($users as &$user) {
            $user['id'] = (int)$user['id'];
            $user['active'] = (bool)$user['active'];
        }
        unset($user);
        respond(['users' => $users]);
    }

    if ($action === 'users' && $method === 'POST') {
        requireOwner();
        requireCsrf();
        $data = inputData();
        $username = cleanText($data['username'] ?? '', 40);
        $password = is_string($data['password'] ?? null) ? $data['password'] : '';
        if (!preg_match('/^[a-zA-Z0-9._-]{3,40}$/', $username) || strlen($password) < 10) {
            respond(['error' => 'Usa un usuario de 3 a 40 caracteres y una contraseña de al menos 10 caracteres.'], 422);
        }
        $statement = $db->prepare('INSERT INTO admins (username, password_hash, role) VALUES (?, ?, \'staff\')');
        try {
            $statement->execute([$username, password_hash($password, PASSWORD_DEFAULT)]);
        } catch (PDOException $exception) {
            if (str_contains($exception->getMessage(), 'UNIQUE')) {
                respond(['error' => 'Ese usuario ya existe.'], 409);
            }
            throw $exception;
        }
        respond(['ok' => true]);
    }

    if ($action === 'user-status' && $method === 'POST') {
        requireOwner();
        requireCsrf();
        $data = inputData();
        $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT);
        $active = filter_var($data['active'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if (!$id || $active === null) {
            respond(['error' => 'Indica un usuario y un estado válido.'], 422);
        }
        $statement = $db->prepare('UPDATE admins SET active = ? WHERE id = ? AND role = \'staff\'');
        $statement->execute([$active ? 1 : 0, $id]);
        if ($statement->rowCount() === 0) {
            respond(['error' => 'No se encontró un colaborador con ese identificador.'], 404);
        }
        respond(['ok' => true]);
    }

    if ($action === 'section' && in_array($method, ['POST', 'DELETE'], true)) {
        requireOwner();
        requireCsrf();
        if ($method === 'DELETE') {
            $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
            if (!$id) {
                respond(['error' => 'Sección no válida.'], 422);
            }
            $db->exec('BEGIN IMMEDIATE');
            $lookup = $db->prepare('SELECT name FROM sections WHERE id = ?');
            $lookup->execute([$id]);
            $existing = $lookup->fetch();
            if (!$existing) {
                $db->exec('ROLLBACK');
                respond(['error' => 'No se encontró la sección.'], 404);
            }
            $count = $db->prepare('SELECT COUNT(*) FROM products WHERE category = ?');
            $count->execute([$existing['name']]);
            if ((int)$count->fetchColumn() > 0) {
                $db->exec('ROLLBACK');
                respond(['error' => 'No puedes eliminar una sección que todavía tiene artículos.'], 409);
            }
            $delete = $db->prepare('DELETE FROM sections WHERE id = ?');
            $delete->execute([$id]);
            $db->exec('COMMIT');
            respond(['ok' => true]);
        }

        $data = inputData();
        $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT);
        $name = preg_replace('/\s+/u', ' ', cleanText($data['name'] ?? '', 60)) ?? '';
        if ($name === '') {
            respond(['error' => 'Escribe un nombre de sección.'], 422);
        }
        try {
            if ($id) {
                $lookup = $db->prepare('SELECT name FROM sections WHERE id = ?');
                $lookup->execute([$id]);
                $existing = $lookup->fetch();
                if (!$existing) {
                    respond(['error' => 'No se encontró la sección.'], 404);
                }
                $db->exec('BEGIN IMMEDIATE');
                $update = $db->prepare('UPDATE sections SET name = ? WHERE id = ?');
                $update->execute([$name, $id]);
                if ($existing['name'] !== $name) {
                    $moveProducts = $db->prepare('UPDATE products SET category = ? WHERE category = ?');
                    $moveProducts->execute([$name, $existing['name']]);
                }
                $db->exec('COMMIT');
            } else {
                $insert = $db->prepare('INSERT INTO sections (name) VALUES (?)');
                $insert->execute([$name]);
            }
        } catch (PDOException $exception) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            if (str_contains($exception->getMessage(), 'UNIQUE')) {
                respond(['error' => 'Ya existe una sección con ese nombre.'], 409);
            }
            throw $exception;
        }
        respond(['ok' => true]);
    }

    if ($action === 'product' && in_array($method, ['POST', 'DELETE'], true)) {
        requireAdmin();
        requireCsrf();
        if ($method === 'DELETE') {
            $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
            if (!$id) {
                respond(['error' => 'Artículo no válido.'], 422);
            }
            $statement = $db->prepare('UPDATE products SET status = \'hidden\', updated_at = CURRENT_TIMESTAMP WHERE id = ?');
            $statement->execute([$id]);
            respond(['ok' => true]);
        }

        $data = $_POST;
        $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT);
        $name = cleanText($data['name'] ?? '', 100);
        $description = cleanText($data['description'] ?? '', 1200);
        $category = cleanText($data['category'] ?? '', 60);
        $condition = cleanText($data['condition'] ?? '', 40);
        $price = filter_var($data['price'] ?? null, FILTER_VALIDATE_FLOAT);
        $status = cleanText($data['status'] ?? 'active', 12);
        if ($name === '' || $description === '' || $category === '' || $condition === '' ||
            $price === false || $price <= 0 || !in_array($status, ['active', 'sold', 'hidden'], true)) {
            respond(['error' => 'Completa todos los campos y usa un precio mayor a cero.'], 422);
        }
        $sectionLookup = $db->prepare('SELECT name FROM sections WHERE name = ? COLLATE NOCASE');
        $sectionLookup->execute([$category]);
        $sectionName = $sectionLookup->fetchColumn();
        if (!is_string($sectionName)) {
            respond(['error' => 'Selecciona una sección existente.'], 422);
        }
        $category = $sectionName;

        $existing = null;
        $existingImages = [];
        if ($id) {
            $lookup = $db->prepare('SELECT image FROM products WHERE id = ?');
            $lookup->execute([$id]);
            $existing = $lookup->fetch();
            if (!$existing) {
                respond(['error' => 'No se encontró el artículo.'], 404);
            }
            $lookupImages = $db->prepare('SELECT image FROM product_images WHERE product_id = ? ORDER BY position');
            $lookupImages->execute([$id]);
            $existingImages = array_column($lookupImages->fetchAll(), 'image');
            if ($existingImages === [] && $existing['image'] !== '') {
                $existingImages = [$existing['image']];
            }
        }

        $uploadedFiles = $_FILES['images'] ?? [];
        $uploadCount = countSelectedImages($uploadedFiles);
        $imageOrder = null;
        if (array_key_exists('image_order', $data)) {
            $imageOrder = json_decode((string)$data['image_order'], true);
            if (!is_array($imageOrder) || count($imageOrder) > 4) {
                respond(['error' => 'El orden de las fotos no es válido.'], 422);
            }
            $usedExisting = [];
            $usedUploads = [];
            foreach ($imageOrder as $item) {
                if (!is_array($item) || count($item) !== 1) {
                    respond(['error' => 'El orden de las fotos no es válido.'], 422);
                }
                if (isset($item['existing']) && is_string($item['existing'])) {
                    if (!in_array($item['existing'], $existingImages, true) ||
                        in_array($item['existing'], $usedExisting, true)) {
                        respond(['error' => 'Una de las fotos guardadas ya no está disponible.'], 422);
                    }
                    $usedExisting[] = $item['existing'];
                } elseif (isset($item['new']) && filter_var($item['new'], FILTER_VALIDATE_INT) !== false) {
                    $uploadIndex = (int)$item['new'];
                    if ($uploadIndex < 0 || $uploadIndex >= $uploadCount || in_array($uploadIndex, $usedUploads, true)) {
                        respond(['error' => 'Una de las fotos nuevas no es válida.'], 422);
                    }
                    $usedUploads[] = $uploadIndex;
                } else {
                    respond(['error' => 'El orden de las fotos no es válido.'], 422);
                }
            }
            if (count($usedUploads) !== $uploadCount) {
                respond(['error' => 'No se pudo asociar una de las fotos seleccionadas.'], 422);
            }
        }

        $uploadedImages = saveImages($uploadedFiles, $uploadDirectory);
        if ($imageOrder === null) {
            $orderedImages = $uploadedImages !== [] ? $uploadedImages : $existingImages;
        } else {
            $orderedImages = [];
            foreach ($imageOrder as $item) {
                $orderedImages[] = isset($item['existing'])
                    ? $item['existing']
                    : $uploadedImages[(int)$item['new']];
            }
        }
        if ($orderedImages === []) {
            respond(['error' => 'Añade al menos una foto del artículo.'], 422);
        }

        $image = $orderedImages[0];
        $db->beginTransaction();
        try {
            $currentSection = $db->prepare('SELECT 1 FROM sections WHERE name = ? COLLATE NOCASE');
            $currentSection->execute([$category]);
            if (!$currentSection->fetchColumn()) {
                $db->rollBack();
                respond(['error' => 'La sección ya no existe. Actualiza el formulario y vuelve a elegir una sección.'], 409);
            }
            if ($id) {
                $statement = $db->prepare(
                    'UPDATE products SET name = ?, price = ?, description = ?, category = ?,
                     condition_label = ?, image = ?, status = ?, is_demo = 0, updated_at = CURRENT_TIMESTAMP
                     WHERE id = ?'
                );
                $statement->execute([$name, $price, $description, $category, $condition, $image, $status, $id]);
                $removeImages = $db->prepare('DELETE FROM product_images WHERE product_id = ?');
                $removeImages->execute([$id]);
            } else {
                $statement = $db->prepare(
                    'INSERT INTO products (name, price, description, category, condition_label, image, status)
                     VALUES (?, ?, ?, ?, ?, ?, ?)'
                );
                $statement->execute([$name, $price, $description, $category, $condition, $image, $status]);
                $id = (int)$db->lastInsertId();
            }
            $addImage = $db->prepare('INSERT INTO product_images (product_id, position, image) VALUES (?, ?, ?)');
            foreach ($orderedImages as $position => $imagePath) {
                $addImage->execute([$id, $position, $imagePath]);
            }
            $db->commit();
        } catch (Throwable $exception) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $exception;
        }
        respond(['ok' => true]);
    }

    respond(['error' => 'Ruta no encontrada.'], 404);
}
?>
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#f6f0e5">
    <meta name="description" content="RetroBox Cajamarca: juguetes, coleccionables y objetos vintage con historia.">
    <title>RetroBox — Objetos con historia</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="assets/style.css?v=1">
</head>
<body>
<div class="announcement">Objetos con historia, esperando su siguiente hogar <span>✦</span> Envíos y recojo en Cajamarca</div>
<header class="site-header">
    <a class="brand" href="./" aria-label="RetroBox, inicio"><img src="assets/retrobox-header-logo.png" alt="RetroBox — Objetos con historia"></a>
    <form class="header-search" id="search-form" role="search">
        <span aria-hidden="true">⌕</span>
        <input id="search-input" type="search" placeholder="Busca juguetes, consolas, curiosidades..." autocomplete="off" aria-label="Buscar artículos">
        <kbd>Buscar</kbd>
    </form>
    <div class="header-actions">
        <button class="icon-button" id="share-shop" aria-label="Compartir tienda" title="Compartir tienda">↗</button>
        <button class="cart-button" id="open-cart"><span aria-hidden="true">▱</span><span>Mi caja</span><b id="cart-count">0</b></button>
    </div>
</header>
<nav class="main-nav" aria-label="Navegación principal">
    <a href="#catalogo">Tienda</a><a href="#categorias">Secciones</a><a href="#nosotros">Nuestra historia</a>
</nav>
<main>
    <section class="hero">
        <div class="hero-copy">
            <p class="eyebrow"><span>✦</span> TESOROS CON HISTORIA · CAJAMARCA</p>
            <h1>Lo bueno de antes,<br><em>para siempre.</em></h1>
            <p class="hero-text">Juguetes, coleccionables y hallazgos vintage que merecen una nueva historia. Encuentra esa pieza que te devuelve a un gran recuerdo.</p>
            <div class="hero-links"><a class="button button-dark" href="#catalogo">Explorar la tienda <span>↘</span></a><span class="hero-note">Piezas únicas · Atención cercana</span></div>
        </div>
        <div class="hero-image">
            <img src="assets/retrobox-logo.png" alt="Logo ilustrado de RetroBox con juguetes y objetos coleccionables">
            <div class="hero-caption"><span>✳</span> Un hallazgo especial te espera</div>
        </div>
        <div class="hero-bottom-line"><span>COLECCIONAR ES VOLVER A SENTIR</span><span>6°37' S · CAJAMARCA, PERÚ</span></div>
    </section>

    <section class="category-section" id="categorias">
        <div class="section-heading"><div><p class="eyebrow">BUSCA POR SECCIÓN</p><h2>¿Qué te trae nostalgia?</h2></div><a href="#catalogo" class="text-link">Ver todos los hallazgos ↗</a></div>
        <div class="category-list" id="category-list"></div>
    </section>

    <section class="catalog-section" id="catalogo">
        <div class="section-heading catalog-heading">
            <div><p class="eyebrow">PIEZAS CON SEGUNDA HISTORIA</p><h2>Nuestros hallazgos <span id="result-count"></span></h2></div>
            <div class="filter-controls">
                <label class="sr-only" for="condition-filter">Filtrar por estado</label>
                <select id="condition-filter"><option value="">Cualquier estado</option><option>Como nuevo</option><option>Muy buen estado</option><option>Buen estado</option><option>Detalles de uso</option></select>
                <label class="sr-only" for="sort-filter">Ordenar productos</label>
                <select id="sort-filter"><option value="recent">Más recientes</option><option value="price-low">Precio: menor a mayor</option><option value="price-high">Precio: mayor a menor</option></select>
            </div>
        </div>
        <div class="active-filters" id="active-filters"></div>
        <div class="product-grid" id="product-grid" aria-live="polite"></div>
        <div class="catalog-load-more" id="catalog-load-more"></div>
    </section>
    <section class="promise-strip"><div><span>✳</span><p><strong>Piezas únicas</strong><br>Un hallazgo, una historia.</p></div><div><span>♡</span><p><strong>Compra conversada</strong><br>Te atendemos por WhatsApp.</p></div><div><span>⌂</span><p><strong>Estamos en Cajamarca</strong><br>Recojo y atención cercana.</p></div></section>
    <section class="about-section" id="nosotros">
        <div class="about-mark"><img src="assets/retrobox-logo.png" alt=""></div>
        <div class="about-copy"><p class="eyebrow">UN POQUITO SOBRE NOSOTROS</p><h2>Algunas cosas<br>merecen <em>otra vuelta.</em></h2><p>En RetroBox creemos que los objetos guardan recuerdos. Rescatamos juguetes, coleccionables y curiosidades para que encuentren a alguien que los aprecie tanto como nosotros.</p><a class="text-link" href="https://wa.me/51947629917" target="_blank" rel="noopener">Conversemos por WhatsApp ↗</a></div>
        <div class="about-quote">“El próximo capítulo<br>de tu colección<br><em>empieza aquí.</em></div>
    </section>
</main>
<footer class="site-footer">
    <div class="footer-brand"><img src="assets/retrobox-logo.png" alt="RetroBox"><p>Objetos con historia.<br>Personas que los vuelven a querer.</p></div>
    <div><p class="footer-title">ENCUÉNTRANOS</p><p>Jr. Los Geranios 345<br>Cajamarca, Perú</p><a href="tel:+51947629917">Llamadas: 947 629 917</a><br><a href="https://wa.me/51947629917" target="_blank" rel="noopener">WhatsApp: 947 629 917 ↗</a></div>
    <div><p class="footer-title">HORARIO</p><p>Todos los días<br>9:00 a. m. – 1:00 p. m.<br>3:00 p. m. – 8:00 p. m.</p><span class="open-status"><i></i> Abiertos todos los días</span></div>
    <div class="footer-bottom"><span>© <span id="year"></span> RetroBox Cajamarca · Hecho para quienes coleccionan recuerdos.</span><button id="share-footer">Compartir tienda ↗</button></div>
</footer>

<div class="overlay" id="overlay" hidden></div>
<aside class="cart-drawer" id="cart-drawer" aria-label="Tu caja" aria-hidden="true">
    <div class="drawer-header"><div><p class="eyebrow">TU SELECCIÓN</p><h2>Mi caja <span id="drawer-count">0</span></h2></div><button class="close-button" data-close aria-label="Cerrar carrito">×</button></div>
    <div class="cart-items" id="cart-items"></div>
    <div class="cart-footer"><div class="cart-total"><span>Total estimado</span><strong id="cart-total">S/ 0.00</strong></div><p>Confirmaremos disponibilidad y entrega contigo por WhatsApp.</p><button class="button button-dark checkout-button" id="checkout-button">Finalizar por WhatsApp <span>↗</span></button><button class="clear-cart" id="clear-cart">Vaciar mi caja</button></div>
</aside>
<dialog class="product-dialog" id="product-dialog"><button class="close-button dialog-close" data-close aria-label="Cerrar detalle">×</button><div id="product-detail"></div></dialog>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script src="assets/app.js?v=2" defer></script>
</body>
</html>
