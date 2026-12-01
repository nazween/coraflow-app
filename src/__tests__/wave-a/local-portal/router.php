<?php
/**
 * The router script that lets PHP's built-in web server answer the portal's /api/v1 for the Wave A contract run, on the
 * sqlite file that seed-local-portal.php built. It is the portal's own public/index.php with three changes: the storage
 * folder is a scratch folder (nothing is written into the portal repository), the WiFi pilot list is emptied (the website
 * limits WiFi to a pilot list of real accounts, and the seeded people are made up), and the database is the sqlite file.
 *
 *   CORAFLOW_PORTAL=<portal repo> CORAFLOW_SCRATCH=<scratch folder> DB_DATABASE=<the .sqlite file> \
 *     php -S 127.0.0.1:8099 router.php
 *
 * Never point it at a database that is not the throw-away file: it refuses anything but an existing .sqlite file, and after the
 * portal boots it refuses again unless the portal's own config names that same sqlite file (a cached config would not).
 */
declare(strict_types=1);

$portal = rtrim(str_replace('\\', '/', (string) getenv('CORAFLOW_PORTAL')), '/');
$scratch = rtrim(str_replace('\\', '/', (string) getenv('CORAFLOW_SCRATCH')), '/');
$database = str_replace('\\', '/', (string) getenv('DB_DATABASE'));

if ($portal === '' || $scratch === '' || substr($database, -7) !== '.sqlite' || ! is_file($database)) {
    http_response_code(500);
    echo 'router.php: CORAFLOW_PORTAL, CORAFLOW_SCRATCH and DB_DATABASE (an existing .sqlite file) are required';
    return true;
}

foreach (['DB_CONNECTION' => 'sqlite', 'APP_ENV' => 'testing', 'CACHE_DRIVER' => 'file', 'QUEUE_CONNECTION' => 'sync', 'MAIL_MAILER' => 'array', 'BCRYPT_ROUNDS' => '4', 'DB_FOREIGN_KEYS' => 'false'] as $key => $value) {
    putenv("$key=$value");
    $_ENV[$key] = $value;
    $_SERVER[$key] = $value;
}

define('LARAVEL_START', microtime(true));

require $portal . '/vendor/autoload.php';
$app = require $portal . '/bootstrap/app.php';
$app->useStoragePath("$scratch/storage");

App\Services\Access\Modules\WifiCapabilities::usePilotIds([]);

$kernel = $app->make(Illuminate\Contracts\Http\Kernel::class);

// The environment above is only a request: a cached config (bootstrap/cache/config.php) ignores it. So boot the portal and
// check the database it really uses, the same check the seeder makes, before any request reaches it. The request is bound first,
// as the kernel's own handle() does before it boots, so the service providers boot the way they always do.
$request = Illuminate\Http\Request::capture();
$app->instance('request', $request);
$kernel->bootstrap();
if (config('database.default') !== 'sqlite' || realpath((string) config('database.connections.sqlite.database')) !== realpath($database)) {
    http_response_code(500);
    echo 'router.php: refusing, the booted portal is not pointed at the sqlite file DB_DATABASE names';
    return true;
}

$response = $kernel->handle($request);
$response->send();
$kernel->terminate($request, $response);
return true;
