<?php
// Esegue il core già presente senza caricare la configurazione o i dati di MainWP.
if (PHP_SAPI !== 'cli' || $argc !== 4) exit(1);
[$script, $core, $base, $user] = $argv;
$socket = $base . '/run/mariadb.sock';
if (!is_dir($base . '/contenuti') || filetype($socket) !== 'socket') exit(2);
define('ABSPATH', $core . '/');
define('WP_CONTENT_DIR', $base . '/contenuti');
$origin = getenv('PROVA_HSEO_ORIGINE') ?: 'https://rivista.test';
if ($origin !== 'https://rivista.test' && !preg_match('~^http://127\.0\.0\.1:[0-9]{1,5}$~D', $origin)) exit(2);
define('WP_CONTENT_URL', $origin . '/wp-content');
define('WP_HOME', $origin);
define('WP_SITEURL', WP_HOME);
define('WP_HTTP_BLOCK_EXTERNAL', true);
define('AUTOMATIC_UPDATER_DISABLED', true);
define('DISABLE_WP_CRON', true);
define('DISALLOW_FILE_MODS', true);
$stage = getenv('PROVA_HSEO_FASE');
if ($stage) {
    define('WP_DISABLE_FATAL_ERROR_HANDLER',true);
    define('WP_DEBUG',true);
    define('WP_DEBUG_DISPLAY',false);
    ini_set('log_errors','1');
    ini_set('error_log','php://stderr');
    $GLOBALS['wp_filter']['after_setup_theme'][10][] = [
        'accepted_args'=>0, 'function'=>static function() { add_theme_support('title-tag'); }
    ];
}
define('WP_INSTALLING', !$stage || $stage === 'prepara');
if ($stage && !in_array($stage,['prepara','pagina'],true)) define('WP_ADMIN', true);
define('DB_NAME', 'mainwp');
define('DB_USER', $user);
define('DB_PASSWORD', '');
define('DB_HOST', 'localhost:' . $socket);
define('DB_CHARSET', 'utf8mb4');
define('DB_COLLATE', '');
$table_prefix = 'seo_prova_';
$_SERVER['HTTP_HOST'] = parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '');
$_SERVER['SERVER_NAME'] = parse_url($origin, PHP_URL_HOST);
$_SERVER['HTTPS'] = str_starts_with($origin, 'https') ? 'on' : 'off';
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REQUEST_URI'] = $stage === 'pagina' ? '/manuale/' : '/';
if ($stage === 'pagina') define('WP_USE_THEMES',true);
$_SERVER['SERVER_PROTOCOL'] = 'HTTP/1.1';
$_SERVER['SERVER_PORT'] = (string) (parse_url($origin, PHP_URL_PORT) ?: '443');
require ABSPATH . 'wp-settings.php';
if ($stage && $stage !== 'prepara') {
    require __DIR__ . '/gestori.php';
    exit;
}
require ABSPATH . 'wp-admin/includes/schema.php';
foreach (explode(';', wp_get_db_schema('all')) as $query) {
    if (trim($query) !== '') $wpdb->query($query);
}
wp_installing(false);
add_filter('pre_http_request', static fn() => new WP_Error('prova_locale'));
update_option('siteurl',WP_SITEURL);
update_option('home',WP_HOME);
update_option('blogname', 'Rivista locale');
update_option('blog_public', '1');
update_option('blog_charset', 'UTF-8');
update_option('permalink_structure', '/%postname%/');
$wp_rewrite->set_permalink_structure('/%postname%/');
if ($stage === 'prepara') {
    require __DIR__ . '/gestori.php';
    exit;
}
foreach (['senza-link' => 'publish', 'bozza' => 'draft'] as $name => $status) {
    $id = wp_insert_post(['post_type' => 'page', 'post_status' => $status, 'post_name' => $name, 'post_title' => ucfirst($name)]);
    if (!$id) exit(3);
}
$request = new WP_REST_Request('GET', '/wp/v2/search');
$request->set_query_params(['type' => 'post', 'per_page' => 100, 'page' => 1, '_fields' => 'url']);
$response = rest_do_request($request);
if ($response->get_status() !== 200) exit(4);
ob_start();
rest_output_link_wp_head();
wp_generator();
$head = ob_get_clean();
function pagina_prova($titolo, $contenuto = '') {
    global $head;
    return '<!doctype html><html lang="it"><head><title>' . esc_html($titolo) . '</title>' . $head .
        '</head><body><h1>' . esc_html($titolo) . '</h1>' . $contenuto . '</body></html>';
}
if (getenv('PROVA_HSEO_ORIGINE')) {
    require __DIR__ . '/prova-plugin.php';
    exit;
}
echo wp_json_encode([
    'version' => $wp_version,
    'home' => pagina_prova('Rivista locale','<a href="/rimosso/">Un link da correggere</a>'),
    'article' => pagina_prova('Senza link'),
    'urls' => $response->get_data(),
    'total' => $response->get_headers()['X-WP-TotalPages'],
]);
