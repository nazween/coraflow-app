<?php
/**
 * Builds a throw-away LOCAL copy of the portal's database and seeds made-up people for the Wave A contract run
 * (src/__tests__/wave-a/contract.local.test.ts). Never production: it refuses to run on anything but a sqlite FILE
 * that you name, with APP_ENV=testing, and it writes only to that file, to the scratch folder you name and to the
 * credentials file you name.
 *
 *   php seed-local-portal.php <portal repo> <sqlite file> <scratch folder> <credentials.json>
 *
 * The portal's migrations were written for MySQL and about twenty of the older ones cannot run on sqlite. As the
 * portal's own V1TestCase does, this runs the migration files one by one, skips the old ones that cannot run, and
 * stops on any migration dated 2026_11_23 or later (CoraFlow's own). That is the schema the portal's v1 tests run on.
 *
 * Seeded: one account per role of the app's fixtures (TEST0001 style ids; `sysadmin` and `security` are the portal's
 * generic shared accounts), the portal's own WiFi approver account (its id is read from the portal's code at run time
 * and is written only to the credentials file), twelve feed posts and twenty-eight notifications (one more page than the app
 * reads at a time, so a run can read a second page through the cursor), WiFi rows and Freedom Menu articles.
 * The password is random and goes only to the credentials file (keep it out of any repository).
 */
declare(strict_types=1);

if ($argc !== 5) {
    fwrite(STDERR, "usage: php seed-local-portal.php <portal repo> <sqlite file> <scratch folder> <credentials.json>\n");
    exit(2);
}

[, $portal, $sqliteFile, $scratch, $credentialsFile] = $argv;
$portal = rtrim(str_replace('\\', '/', $portal), '/');
$scratch = rtrim(str_replace('\\', '/', $scratch), '/');
$sqliteFile = str_replace('\\', '/', $sqliteFile);

if ($sqliteFile === ':memory:' || $sqliteFile === '' || substr($sqliteFile, -7) !== '.sqlite') {
    fwrite(STDERR, "refusing: the database must be a file whose name ends in .sqlite\n");
    exit(2);
}

foreach (['framework/cache/data', 'framework/views', 'framework/sessions', 'logs', 'app'] as $dir) {
    if (! is_dir("$scratch/storage/$dir") && ! mkdir("$scratch/storage/$dir", 0777, true) && ! is_dir("$scratch/storage/$dir")) {
        fwrite(STDERR, "cannot create $scratch/storage/$dir\n");
        exit(1);
    }
}
if (file_exists($sqliteFile)) {
    unlink($sqliteFile);
}
touch($sqliteFile);

// A real environment variable wins over the portal's own .env (which says sqlite :memory:).
foreach (['DB_CONNECTION' => 'sqlite', 'DB_DATABASE' => $sqliteFile, 'APP_ENV' => 'testing', 'CACHE_DRIVER' => 'file', 'QUEUE_CONNECTION' => 'sync', 'MAIL_MAILER' => 'array', 'BCRYPT_ROUNDS' => '4', 'DB_FOREIGN_KEYS' => 'false'] as $key => $value) {
    putenv("$key=$value");
    $_ENV[$key] = $value;
    $_SERVER[$key] = $value;
}

require $portal . '/vendor/autoload.php';
$app = require $portal . '/bootstrap/app.php';
$app->useStoragePath("$scratch/storage");
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

if (config('database.default') !== 'sqlite' || realpath((string) config('database.connections.sqlite.database')) !== realpath($sqliteFile)) {
    fwrite(STDERR, "refusing: the portal is not pointed at the sqlite file\n");
    exit(1);
}

use App\Models\AppNotification;
use App\Models\FeedPost;
use App\Models\FreedomMenuItem;
use App\Models\User;
use App\Models\WifiAccessCode;
use App\Models\WifiDeviceRequest;
use App\Models\WifiSession;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;

// ---------------------------------------------------------------------------------------------------- schema
$migrator = $app['migrator'];
$repository = $migrator->getRepository();
if (! $repository->repositoryExists()) {
    $repository->createRepository();
}
$files = glob($portal . '/database/migrations/*.php') ?: [];
sort($files, SORT_STRING);
$skipped = 0;
$skippedNames = [];
foreach ($files as $file) {
    try {
        $migrator->run([$file]);
    } catch (Throwable $e) {
        if (strcmp(basename($file), '2026_11_23') >= 0) {
            fwrite(STDERR, 'a CoraFlow migration failed on sqlite: ' . basename($file) . ': ' . $e->getMessage() . "\n");
            exit(1);
        }
        $skipped++;
        $skippedNames[] = basename($file);
    }
}
if (! Schema::hasColumn('users', 'first_login')) {
    Schema::table('users', function ($table) {
        $table->integer('first_login')->default(0);
    });
}
fwrite(STDERR, 'schema built, ' . $skipped . " old migrations skipped (MySQL only)\n");

// Columns the live MySQL database has and that only the skipped (MySQL-only) migrations add. Without them a few legacy queries
// fail on sqlite for a reason that has nothing to do with the contract (Home's employee count, the Inbox's task counter).
foreach ([['users', 'executive_office', fn ($t) => $t->boolean('executive_office')->default(false)], ['tasks', 'priority', fn ($t) => $t->string('priority')->default('normal')]] as [$table, $column, $add]) {
    if (Schema::hasTable($table) && ! Schema::hasColumn($table, $column)) {
        Schema::table($table, $add);
        fwrite(STDERR, "added the legacy column $table.$column\n");
    }
}

// ----------------------------------------------------------------------------------------------------- people
$password = 'Lp-' . bin2hex(random_bytes(9));
$hash = Hash::make($password);
$n = 0;
$make = function (string $staffId, string $name, string $role, string $department) use (&$n, $hash): User {
    $n++;
    $user = new User();
    $user->forceFill([
        'name' => $name,
        'user_id' => $staffId,
        'email' => 'local' . $n . '@example.test',
        'join_date' => '2016-01-0' . min($n, 9),
        'status' => 'Active',
        'role_name' => $role,
        'department' => $department,
        'position' => 'Test Position',
        'password' => $hash,
        'first_login' => 0,
    ])->save();
    // The model upper-cases staff ids; the portal's shared accounts are stored as typed.
    if ($user->user_id !== $staffId) {
        DB::table('users')->where('id', $user->id)->update(['user_id' => $staffId]);
        $user->refresh();
    }

    return $user;
};

$people = [
    'admin' => $make('TEST0001', 'Test Admin', 'Admin', 'Administration'),
    'hod' => $make('TEST0002', 'Test Hod', 'HOD', 'Front Office'),
    'hrHod' => $make('TEST0003', 'Test Hr Hod', 'HOD', 'Human Resources'),
    'employee' => $make('TEST0004', 'Test Employee', 'Employee', 'Front Office'),
    'security' => $make('TEST0005', 'Test Gate', 'Security', 'Security'),
    'sysadmin' => $make('sysadmin', 'System Administrator', 'Admin', 'Administration'),
];
// The portal's own WiFi approver (the account that holds `wifi.admin`). Its id is read from the portal's code here and goes
// only into the credentials file, never into this script or any repository.
$approverId = (string) (new ReflectionClassConstant(App\Http\Controllers\WifiAccessController::class, 'APPROVER_STAFF_ID'))->getValue();
$people['wifiApprover'] = DB::table('users')->whereRaw('lower(user_id) = ?', [strtolower($approverId)])->exists()
    ? User::whereRaw('lower(user_id) = ?', [strtolower($approverId)])->firstOrFail()
    : $make($approverId, 'Test Wifi Approver', 'Admin', 'Information Technology');

// A permission flag for the Feed author tests (the employee may post), as the Admin Permissions screen would set it.
if (Schema::hasColumn('users', 'can_post_feed')) {
    DB::table('users')->where('id', $people['employee']->id)->update(['can_post_feed' => 1]);
}

// The sign-in switches that gate the passkey, Apple and "Connect Google" calls of the security screen are off by default on a
// portal (and on production until each is verified). The local copy turns them on so the contract run reads their answers.
foreach (['coraflow.signin.passkey', 'coraflow.signin.apple', 'coraflow.signin.google', 'coraflow.signin.google_connect'] as $switch) {
    App\Services\SystemSettings::set($switch, '1', 'bool');
}

// ------------------------------------------------------------------------------------------------------ data
foreach ([['Beverage', '1055', 'Cola 330 ml', 'can', '3.00'], ['Beverage', '1060', 'Iced Coffee', 'cup', '4.75'], ['Food', '2001', 'Chicken Sandwich', 'plate', '12.50'], ['Snacks', '3001', 'Candy Bar', 'piece', '1.00']] as [$category, $article, $itemName, $unit, $price]) {
    (new FreedomMenuItem())->forceFill(['category' => $category, 'article_no' => $article, 'name' => $itemName, 'unit' => $unit, 'price' => $price, 'is_active' => true])->save();
}

// More posts than the app reads at a time (10), so the contract run really reads a second page through the cursor the first
// one gave. Each is a minute older than the one before, so the page boundary falls between two different times and not only
// between two rows of the same second. The first is pinned, as the website would pin an announcement.
$posts = [];
$postTexts = ['Welcome to the made-up test feed.', 'A second made-up post for the contract run.'];
for ($n = count($postTexts) + 1; $n <= 12; $n++) {
    $postTexts[] = "Made-up post number $n for the contract run.";
}
foreach ($postTexts as $i => $text) {
    $post = new FeedPost();
    $post->forceFill([
        'type' => 'post',
        'user_id' => $people['admin']->id,
        'body' => $text,
        'is_pinned' => $i === 0,
        'is_active' => true,
        'created_at' => now()->subMinutes(count($postTexts) - 1 - $i),
    ])->save();
    $posts[] = $post->id;
}

// More notifications than the app reads at a time (25), for the employee only, each two minutes older than the one before.
$notificationTypes = ['general', 'feed_post', 'wifi_code_ready'];
for ($i = 0; $i < 28; $i++) {
    (new AppNotification())->forceFill([
        'user_id' => $people['employee']->user_id,
        'type' => $notificationTypes[$i % count($notificationTypes)],
        'title' => 'Test notification ' . ($i + 1),
        'message' => 'Made-up message ' . ($i + 1) . ' of the contract run.',
        'data' => ['url' => '/notifications'],
        'created_at' => now()->subMinutes(2 * $i),
    ])->save();
}

$code = new WifiAccessCode();
$code->forceFill([
    'user_id' => $people['employee']->id,
    'ig4_account' => strtolower((string) $people['employee']->user_id),
    'device_limit' => 1,
    'dev_restrict' => 'off',
    'current_code' => WifiAccessCode::encryptCode('coralmoon47'),
    'status' => 'active',
    'attempts' => 0,
    'last_rotated_at' => '2026-11-20 09:30:00',
])->save();
(new WifiSession())->forceFill(['ig4_account' => $code->ig4_account, 'mac' => 'AA:BB:CC:DD:EE:01', 'ip' => '10.0.0.5', 'device_name' => 'Test Phone', 'session_started_at' => '2026-11-23 08:15:00', 'synced_at' => '2026-11-23 09:00:00'])->save();
(new WifiDeviceRequest())->forceFill(['user_id' => $people['hod']->id, 'current_limit' => 1, 'requested_limit' => 2, 'reason' => 'I have a second phone for work.', 'status' => 'pending'])->save();
$hodCode = new WifiAccessCode();
$hodCode->forceFill(['user_id' => $people['hod']->id, 'ig4_account' => strtolower((string) $people['hod']->user_id), 'device_limit' => 1, 'dev_restrict' => 'off', 'current_code' => WifiAccessCode::encryptCode('reefshell61'), 'status' => 'active', 'attempts' => 0, 'last_rotated_at' => '2026-11-20 09:30:00'])->save();

$extraCodes = [];
foreach (['hrHod' => 'palmreef19', 'security' => 'sunsetpalm23'] as $role => $plain) {
    $extra = new WifiAccessCode();
    $extra->forceFill(['user_id' => $people[$role]->id, 'ig4_account' => strtolower((string) $people[$role]->user_id), 'device_limit' => 1, 'dev_restrict' => 'off', 'current_code' => WifiAccessCode::encryptCode($plain), 'status' => 'active', 'attempts' => 0, 'last_rotated_at' => '2026-11-20 09:30:00'])->save();
    $extraCodes[$role] = $extra->id;
}

// -------------------------------------------------------------------------------------------------- credentials
$out = ['password' => $password, 'users' => [], 'feed_post_ids' => $posts, 'wifi_code_ids' => ['employee' => $code->id, 'hod' => $hodCode->id] + $extraCodes, 'wifi_device_request_id' => (int) DB::table('wifi_device_requests')->value('id')];
foreach ($people as $role => $user) {
    $out['users'][$role] = ['staff_id' => (string) $user->user_id, 'id' => (int) $user->id, 'role' => (string) $user->role_name];
}
file_put_contents($credentialsFile, json_encode($out, JSON_PRETTY_PRINT));
fwrite(STDERR, 'seeded ' . count($people) . " people; credentials written to the file you named\n");
