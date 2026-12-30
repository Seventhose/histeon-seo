<?php
// Esecuzione esclusivamente nella copia usa e getta del test CLI.
if (PHP_SAPI !== 'cli' || !defined('ABSPATH') || !getenv('PROVA_HSEO_FASE')) exit(1);
use HisteonSeo\Admin;
use HisteonSeo\Correzioni;
use HisteonSeo\Ponte;

$data = json_decode(getenv('PROVA_HSEO_DATI'),true,12,JSON_THROW_ON_ERROR);
$mode = $data['manager'];
$builder = $data['builder'] ?? '';
function esito(array $values = []): never {
    echo "\nHSEO_RESULT " . wp_json_encode($values, JSON_UNESCAPED_SLASHES) . "\n";
    exit;
}
function verifica($condition, string $test): void {
    if (!$condition) throw new RuntimeException($test);
}
function esegui(string $step, array $fields = []): void {
    $id = $fields['id'] ?? '';
    Admin::execute($fields + ['step'=>$step,'_wpnonce'=>wp_create_nonce('hseo/'.$step.'/'.$id)]);
}
function rifiuta(callable $fn, string $code): void {
    try { $fn(); } catch (DomainException $error) {
        verifica($error->getMessage() === $code,'Atteso '.$code.', ricevuto '.$error->getMessage());
        return;
    }
    throw new RuntimeException('Controllo mancante per '.$code);
}
function richiesta(array $body, int $status = 200): array {
    $request = new WP_REST_Request('POST','/histeon-seo/v1/ponte');
    $request->set_header('content-type','application/json');
    $request->set_body(wp_json_encode($body));
    $reply = rest_do_request($request);
    verifica($reply->get_status() === $status,'Stato REST diverso da '.$status.' '.($reply->get_data()['code'] ?? ''));
    return $reply->get_data();
}
function dati_slim(): array {
    return ['title'=>'Manuale precedente','canonical'=>'https://rivista.test/altra/','noindex'=>false,
        'facebook_title'=>'Una guida','extra'=>['citazione'=>'Città & arte','segno'=>'A\\B']];
}
if ($stage === 'prepara') {
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    populate_options();
    populate_roles();
    wp_roles()->for_site();
    $admin = wp_insert_user(['user_login'=>'prova_locale','user_pass'=>wp_generate_password(48),'role'=>'administrator']);
    verifica(!is_wp_error($admin),'Creazione amministratore');
    wp_set_current_user($admin);
    update_option('hseo_prova_admin',$admin);
    $block = $builder === 'etch' ? 'etch/element' : 'xb/element';
    $html = '<!-- wp:'.$block.' {"tag":"section"} --><section>Corso di stampa</section><!-- /wp:'.$block.' -->' .
        '<!-- wp:paragraph --><p><a href="/vecchio/">Guida</a></p><!-- /wp:paragraph -->';
    $id = wp_insert_post(['post_type'=>'page','post_status'=>'publish','post_name'=>'manuale',
        'post_title'=>'Manuale di stampa','post_author'=>$admin,'post_content'=>wp_slash($html)],true);
    verifica(!is_wp_error($id),'Creazione pagina');
    update_option('hseo_prova_pagina',$id);
    update_post_meta($id,'_xb_page_profile_id','valore di prova');
    update_post_meta($id,'_etch_prova','immagina una pagina');
    if ($mode === 'slim') update_post_meta($id,'slim_seo',wp_slash(dati_slim()));
    if ($mode === 'rank') {
        // Scelta «Salta» del wizard gratuito nel solo database temporaneo, senza account.
        add_option('rank_math_registration_skip',true);
        update_post_meta($id,'rank_math_title','Manuale precedente');
    }
    if ($mode === 'yoast') update_post_meta($id,'_yoast_wpseo_title','Manuale precedente');
    flush_rewrite_rules(false);
    if (getenv('PROVA_HSEO_TEMA')) {
        update_option('template','xb-blank');
        update_option('stylesheet','xb-blank');
    }
    update_option('active_plugins',$data['plugins']);
    esito();
}
foreach ($data['plugins'] as $entry) verifica(in_array(WP_PLUGIN_DIR.'/'.$entry,get_included_files(),true),'Plugin non caricato: '.$entry);
$id = (int)get_option('hseo_prova_pagina');
$url = get_permalink($id);
verifica($url === $data['url'],'Permalink corretto');
if ($stage === 'pagina') {
    wp_set_current_user(0);
    verifica(current_theme_supports('title-tag'),'Supporto WordPress al titolo');
    if (getenv('PROVA_HSEO_TEMA')) verifica(wp_get_theme()->exists() && get_stylesheet() === 'xb-blank','Tema Histeon Blank');
    $_SERVER['REQUEST_URI'] = '/manuale/';
    wp('page_id='.$id);
    verifica(is_singular() && get_queried_object_id() === $id,'Richiesta singola');
    ob_start();
    $level = ob_get_level();
    wp_head();
    // Etch filtra parte dell'HTML in un buffer proprio, chiuso a fine risposta.
    while (ob_get_level() > $level) verifica(ob_end_flush(),'Chiusura filtro HTML');
    $head = ob_get_clean();
    preg_match_all('~<title[^>]*>(.*?)</title>~is',$head,$titles);
    preg_match_all('~<meta\s+[^>]*name=["\']description["\'][^>]*>~i',$head,$descriptions);
    $desc = [];
    foreach ($descriptions[0] as $tag) {
        $reader = new WP_HTML_Tag_Processor($tag);
        verifica($reader->next_tag('META'),'Tag descrizione');
        $desc[] = $reader->get_attribute('content');
    }
    esito(['title'=>array_map(static fn($v)=>html_entity_decode(trim($v),ENT_HTML5|ENT_QUOTES,'UTF-8'),$titles[1]),
        'description'=>$desc,'content'=>get_post($id)->post_content,
        'builder'=>[get_post_meta($id,'_xb_page_profile_id',true),get_post_meta($id,'_etch_prova',true)]]);
}
wp_set_current_user((int)get_option('hseo_prova_admin'));
$version = match ($mode) {
    'rank'=>RANK_MATH_VERSION, 'slim'=>SLIM_SEO_VER, 'yoast'=>WPSEO_VERSION, default=>HisteonSeo\VERSION
};
if ($stage === 'applica') {
    esegui('collega',['confrontato'=>'si','code'=>$data['code']]);
    $info = richiesta($data['status']);
    verifica($info['provider'] === $data['provider'] && $info['fields'] === ['title','description'],'Riconoscimento automatico');
    rifiuta(fn()=>esegui('gestore',['manager'=>'errato']),'hseo_provider');
    rifiuta(fn()=>esegui('gestore',['manager'=>$mode,'_wpnonce'=>'']),'hseo_auth');
    rifiuta(fn()=>esegui('gestore',['manager'=>$mode === 'slim' ? 'histeon' : 'slim']),'hseo_provider');
    esegui('gestore',['manager'=>$mode]);
    verifica(get_option('hseo_gestore') === $mode,'Scelta gestore');
    verifica(richiesta($data['wrong'],409)['code'] === 'hseo_provider','Destinatario diverso dal previsto');
    foreach ($data['packets'] as $packet) {
        $reply = richiesta($packet);
        verifica($reply['state'] === 'pending' && $reply['provider'] === $data['provider'],'Proposta da approvare');
        esegui('applica',['id'=>$reply['id']]);
    }
    if ($mode !== 'histeon') verifica(!metadata_exists('post',$id,'_hseo_title'),'Nessun doppione autonomo');
    if ($mode === 'slim') {
        $other = array_replace(dati_slim(),['title'=>$data['title'],'description'=>$data['description']]);
        verifica(get_post_meta($id,'slim_seo',true) === $other,'Opzioni originali Slim SEO');
        $other['facebook_title'] = 'Modifica esterna';
        update_post_meta($id,'slim_seo',wp_slash($other));
    }
    esito(['wp'=>get_bloginfo('version'),'version'=>$version]);
}
if ($stage === 'ripristina') {
    foreach (Ponte::queue() as $key=>$record) esegui('annulla',['id'=>$key]);
    if ($mode === 'slim') {
        $expected = array_replace(dati_slim(),['facebook_title'=>'Modifica esterna']);
        verifica(get_post_meta($id,'slim_seo',true) === $expected,'Preservare le altre modifiche Slim SEO');
    }
    esito();
}
if ($stage !== 'limiti') exit(2);
if ($mode === 'rank') {
    delete_option('rank_math_registration_skip');
    verifica(richiesta($data['status'])['fields'] === [],'Wizard iniziale di Rank Math non completato');
    rifiuta(fn()=>Correzioni::prepare(['url'=>$url,'field'=>'title','after'=>'Non pubblicabile']),'hseo_provider');
    add_option('rank_math_registration_skip',true);
}
rifiuta(fn()=>Correzioni::prepare(['field'=>'link','url'=>$url,'old'=>home_url('/vecchio/'),'after'=>home_url('/')]),'hseo_link');
foreach (['{{ post.title }}','%%title%%','[shortcode]'] as $after) {
    rifiuta(fn()=>Correzioni::prepare(['field'=>'title','url'=>$url,'after'=>$after]),'hseo_value');
}
if ($mode === 'histeon') {
    esegui('scollega');
    $actions = apply_filters('page_row_actions',[],get_post($id));
    verifica(str_contains($actions['histeon_seo'] ?? '','pagina='.$id),'Azione per pagina');
    $_GET['pagina'] = (string)$id;
    ob_start();
    Admin::view();
    $form = ob_get_clean();
    verifica(str_contains($form,'name="title"') && str_contains($form,'name="description"'),'Modulo per pagina');
    verifica(preg_match('/name="snapshot" value="([a-f0-9]{64})"/',$form,$state),'Controllo del modulo per pagina');
    $local = ['page_id'=>(string)$id,'title'=>'Pagina di prova','description'=>'In autonomia','snapshot'=>$state[1]];
    rifiuta(fn()=>esegui('pagina',$local+['_wpnonce'=>'']),'hseo_auth');
    rifiuta(fn()=>esegui('pagina',array_replace($local,['snapshot'=>''])),'hseo_stale');
    update_post_meta($id,'_hseo_description','Nuova descrizione della redazione');
    rifiuta(fn()=>esegui('pagina',$local),'hseo_stale');
    delete_post_meta($id,'_hseo_description');
    rifiuta(fn()=>esegui('pagina',array_replace($local,['description'=>'<tag>'])),'hseo_value');
    verifica(count(Ponte::queue()) === 2,'Nessuna anteprima parziale');
    esegui('pagina',$local);
    $ids = array_slice(array_keys(Ponte::queue()),-2);
    verifica(count(Ponte::queue()) === 4 && !metadata_exists('post',$id,'_hseo_title'),'Solo anteprima');
    foreach ($ids as $key) esegui('applica',['id'=>$key]);
    verifica(get_post_meta($id,'_hseo_title',true) === $local['title'],'Titolo senza computer');
    verifica(get_post_meta($id,'_hseo_description',true) === $local['description'],'Descrizione senza computer');
    foreach ($ids as $key) esegui('annulla',['id'=>$key]);
    verifica(!metadata_exists('post',$id,'_hseo_title') && !metadata_exists('post',$id,'_hseo_description'),'Ripristino autonomo');
    $text = '<p><a href="/vecchio/">Guida</a></p>';
    $other = wp_insert_post(['post_type'=>'page','post_status'=>'publish','post_name'=>'altra',
        'post_title'=>'Altra pagina','post_content'=>wp_slash($text)]);
    $link = ['field'=>'link','url'=>get_permalink($other),'old'=>home_url('/vecchio/'),'after'=>home_url('/')];
    $proposal = wp_generate_uuid4();
    Ponte::enqueue([$proposal=>Correzioni::prepare($link)],true);
    ob_start();
    Admin::view();
    $filtered = ob_get_clean();
    verifica(!str_contains($filtered,'Altra pagina') && str_contains($filtered,'Tutte le correzioni'),'Solo la pagina selezionata');
    esegui('applica',['id'=>$proposal]);
    $published = get_post($other)->post_content;
    update_post_meta($other,'_xb_page_profile_id','Profilo collegato dopo il salvataggio');
    rifiuta(fn()=>esegui('annulla',['id'=>$proposal]),'hseo_link');
    verifica(get_post($other)->post_content === $published && Ponte::queue()[$proposal]['state'] === 'applied','Ripristino sospeso con builder');
    delete_post_meta($other,'_xb_page_profile_id');
    esegui('annulla',['id'=>$proposal]);
    verifica(get_post($other)->post_content === $text,'Ripristino dopo lo scollegamento del builder');
    esegui('pagina',['page_id'=>(string)$id,'title'=>'Non sovrascrivere','snapshot'=>$state[1]]);
    $pending = array_key_last(Ponte::queue());
    update_post_meta($id,'_hseo_title','Modifica in redazione');
    rifiuta(fn()=>esegui('applica',['id'=>$pending]),'hseo_stale');
    verifica(get_post_meta($id,'_hseo_title',true) === 'Modifica in redazione','Protezione del lavoro concorrente');
    define('WPSEO_VERSION','prova');
    rifiuta(fn()=>esegui('applica',['id'=>$pending]),'hseo_provider');
    verifica(richiesta_dopo_collegamento($data) === '','Gestore fissato non più disponibile');
    esegui('gestore',['manager'=>'auto']);
    verifica(richiesta($data['status'])['provider'] === 'Yoast SEO','Rilevamento dopo cambio');
    define('SLIM_SEO_VER','prova');
    verifica(richiesta($data['status'])['provider'] === '','Conflitto tra gestori');
}
if ($mode === 'slim') {
    $input = ['field'=>'title','url'=>$url,'after'=>'Titolo diverso'];
    update_option('slim_seo',['features'=>['meta_description']]);
    verifica(richiesta($data['status'])['fields'] === ['description'],'Titolo disabilitato');
    rifiuta(fn()=>Correzioni::prepare($input),'hseo_provider');
    update_option('slim_seo',['features'=>['meta_title','meta_description']]);
    update_post_meta($id,'slim_seo','inatteso');
    rifiuta(fn()=>Correzioni::prepare($input),'hseo_value');
    delete_post_meta($id,'slim_seo');
    foreach ([null,[]] as $original) {
        if (is_array($original)) add_post_meta($id,'slim_seo',[]);
        $record = Correzioni::prepare($input);
        $key = wp_generate_uuid4();
        Ponte::save([$key=>$record+['state'=>'pending','device'=>hash('sha256',$data['code']),'updated'=>time()]]);
        esegui('applica',['id'=>$key]);
        esegui('annulla',['id'=>$key]);
        verifica(get_post_meta($id,'slim_seo',false) === ($original === null ? [] : [[]]),'Struttura iniziale Slim SEO');
    }
    add_post_meta($id,'slim_seo',['title'=>'Altro valore']);
    rifiuta(fn()=>Correzioni::prepare($input),'hseo_value');
}
esito();

function richiesta_dopo_collegamento(array $data): string {
    esegui('collega',['confrontato'=>'si','code'=>$data['code']]);
    return richiesta($data['status'])['provider'];
}
