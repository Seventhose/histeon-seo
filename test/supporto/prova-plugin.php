<?php
// Solo CLI, database isolato. Nessuna rotta HTTP esegue questi comandi di verifica.
if (PHP_SAPI !== 'cli' || !defined('ABSPATH') || !getenv('PROVA_HSEO_ORIGINE')) exit(1);
require getenv('PROVA_HSEO_PLUGIN') . '/histeon-seo.php';
\HisteonSeo\Ponte::routes();
populate_roles();
wp_roles()->for_site();
$admin = wp_insert_user(['user_login' => 'prova_admin', 'user_pass' => wp_generate_password(48), 'role' => 'administrator']);
$editor = wp_insert_user(['user_login' => 'prova_editor', 'user_pass' => wp_generate_password(48), 'role' => 'editor']);
if (is_wp_error($admin) || is_wp_error($editor)) exit(8);
wp_set_current_user($admin);
$html = '<!-- wp:paragraph --><p><a class="libro" href="/rimosso/">Testo del link</a> e <a href="/altro/">altro</a></p><!-- /wp:paragraph -->';
$post_id = wp_insert_post(['post_type' => 'page', 'post_status' => 'publish', 'post_name' => 'guida', 'post_author' => $admin,
    'post_title' => 'La guida', 'post_content' => wp_slash($html)], true);
if (is_wp_error($post_id)) exit(9);
flush_rewrite_rules(false);
$url = get_permalink($post_id);

function prova_ponte($data) {
    global $admin, $editor, $post_id, $url, $html;
    wp_set_current_user(0);
    $op = $data['op'];
    if ($op === 'inizio') return ['url' => $url, 'testo' => $html, 'versione' => get_bloginfo('version')];
    if ($op === 'occupato') {
        global $wpdb;
        $name = 'hseo_' . substr(hash('sha256',DB_NAME . '/' . $wpdb->options),0,40);
        $other = new wpdb(DB_USER,DB_PASSWORD,DB_NAME,DB_HOST);
        if (!(int)$other->get_var($other->prepare('SELECT GET_LOCK(%s, 0)',$name))) throw new DomainException('Blocco non acquisito');
        try { return prova_ponte(['op'=>'rest','body'=>$data['body']]); }
        finally { $other->close(); }
    }
    if ($op === 'rest') {
        $call = new WP_REST_Request('POST','/histeon-seo/v1/ponte');
        $call->set_header('content-type','application/json; charset=utf-8');
        $call->set_body(wp_json_encode($data['body']));
        $reply = rest_do_request($call);
        return ['status' => $reply->get_status(), 'body' => $reply->get_data()];
    }
    wp_set_current_user(!empty($data['editor']) ? $editor : $admin);
    if ($op === 'form') {
        if (($data['form']['action'] ?? '') !== 'hseo_azione') throw new DomainException('Modulo errato.');
        \HisteonSeo\Admin::execute($data['form']);
        return ['ok' => true];
    }
    if ($op === 'admin') {
        $id = $data['id'] ?? '';
        $step = $data['step'];
        $input = ['step' => $step, 'id' => $id, 'code' => $data['code'] ?? '', 'confrontato' => $data['confrontato'] ?? 'si',
            '_wpnonce' => empty($data['senza']) ? wp_create_nonce('hseo/' . $step . '/' . $id) : ''];
        $stop = static function($next,$previous) use ($id) {
            return in_array($next[$id]['state'] ?? '',['applied','reverted'],true) ? $previous : $next;
        };
        if (!empty($data['interruzione'])) add_filter('pre_update_option_hseo_coda',$stop,10,2);
        try { \HisteonSeo\Admin::execute($input); }
        finally { remove_filter('pre_update_option_hseo_coda',$stop,10); }
        return ['ok' => true];
    }
    if ($op === 'pannello') {
        $_GET = !empty($data['pagina']) ? ['pagina'=>(string)$post_id] : [];
        ob_start();
        \HisteonSeo\Admin::view();
        $_GET = [];
        return ['html' => ob_get_clean()];
    }
    if ($op === 'dati') {
        $record = get_post($post_id);
        $GLOBALS['wp_query']->is_singular = true;
        $GLOBALS['wp_query']->queried_object = $record;
        $GLOBALS['wp_query']->queried_object_id = $post_id;
        ob_start();
        \HisteonSeo\Correzioni::description();
        $head = ob_get_clean();
        return ['testo' => $record->post_content, 'titolo' => $record->post_title, 'meta' => get_post_meta($post_id,'_hseo_title',true),
            'titoloSEO' => apply_filters('pre_get_document_title',''), 'head' => $head, 'rank' => get_post_meta($post_id,'rank_math_description',true),
            'codici' => array_keys(get_option('hseo_coda',[])),
            'stati' => array_column(get_option('hseo_coda',[]),'state')];
    }
    if ($op === 'cambia') {
        wp_update_post(['ID' => $post_id, 'post_content' => wp_slash($html . '<p>Altra modifica</p>')]);
        return ['ok' => true];
    }
    if ($op === 'campi-yoast') {
        define('WPSEO_VERSION','prova');
        update_post_meta($post_id,'_yoast_wpseo_title','Titolo di partenza');
        return ['ok' => true];
    }
    if ($op === 'valori-yoast') {
        return ['titolo' => get_post_meta($post_id,'_yoast_wpseo_title',true),
            'descrizione' => get_post_meta($post_id,'_yoast_wpseo_metadesc',true)];
    }
    if ($op === 'rank') {
        add_option('rank_math_registration_skip',true);
        if (getenv('PROVA_HSEO_RANK')) require getenv('PROVA_HSEO_RANK') . '/rank-math.php';
        else define('RANK_MATH_VERSION','prova');
        update_post_meta($post_id,'rank_math_description','Descrizione di partenza');
        return ['ok' => true, 'versione' => RANK_MATH_VERSION];
    }
    if ($op === 'lettura-rank' && getenv('PROVA_HSEO_RANK')) {
        $paper = new \RankMath\Paper\Singular();
        $paper->set_object(get_post($post_id));
        return ['titolo' => $paper->title(), 'descrizione' => $paper->description()];
    }
    throw new DomainException('Comando di prova sconosciuto.');
}

while (($line = fgets(STDIN)) !== false) {
    $request = json_decode($line,true,16,JSON_THROW_ON_ERROR);
    try { $out = prova_ponte($request); }
    catch (DomainException $error) { $out = ['ok' => false, 'error' => $error->getMessage()]; }
    fwrite(STDOUT, wp_json_encode($out, JSON_UNESCAPED_SLASHES) . "\n");
    fflush(STDOUT);
}
