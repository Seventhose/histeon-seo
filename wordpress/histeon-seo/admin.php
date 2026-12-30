<?php
namespace HisteonSeo;

defined('ABSPATH') || exit;

final class Admin {
    private const NOTICE = [
        'gestore'=>'Scelta del gestore salvata.',
        'pagina'=>'Confronto pronto. Controlla ogni proposta prima di applicarla.',
        'hseo_same'=>'Nessuna variazione da proporre oppure proposta già in attesa.',
        'hseo_value'=>'Controlla i valori. Usa solo testo semplice, senza codice, variabili o ritorni a capo.',
        'collega'=>'Computer collegato. Torna nella suite e verifica il collegamento.',
        'scollega'=>'Collegamento revocato. Il ripristino delle modifiche resta disponibile.',
        'applica'=>'Correzione applicata. Controlla la pagina pubblicata e ripeti la scansione.',
        'annulla'=>'Valore precedente ripristinato. Ripeti la scansione per verificarlo.',
        'scarta'=>'Proposta scartata. La pagina è invariata.',
        'verifica'=>'Stato aggiornato confrontando il valore salvato. Nessuna modifica alla pagina.',
        'hseo_auth'=>'Operazione non autorizzata. Verifica permessi, collegamento e validità della sessione.',
        'hseo_stale'=>'La pagina o la proposta è cambiata. Controlla i valori aggiornati prima di riprovare.',
        'hseo_provider'=>'Il gestore SEO è cambiato o non è supportato.',
        'hseo_busy'=>'È in corso un’altra modifica. Riprova tra poco.',
        'hseo_page'=>'Pagina non disponibile o indirizzo cambiato.',
        'hseo_link'=>'Il link non è modificabile in modo isolato. Controlla il contenuto o il modello.',
        'hseo_backup'=>'La copia di ripristino non è verificabile. Nessuna modifica applicata.',
        'hseo_save'=>'Il salvataggio non è confermato. Controlla la pagina e le revisioni prima di riprovare.',
    ];
    private const LABELS = ['link'=>'Collegamento','description'=>'Descrizione SEO','title'=>'Titolo SEO'];
    private const STATES = ['pending'=>'In attesa','applied'=>'Applicata','discarded'=>'Scartata','reverted'=>'Annullata',
        'applying'=>'Applicazione da verificare','reverting'=>'Ripristino da verificare'];

    public static function menu(): void {
        $screen = add_management_page('Histeon SEO','Histeon SEO','manage_options','histeon-seo',[self::class,'view']);
        add_action('admin_enqueue_scripts',static function($current) use ($screen) {
            if (!$screen || $screen !== $current) return;
            $last = [];
            foreach (['variabili','telaio','seo'] as $name) {
                $handle = 'histeon-seo-' . $name;
                wp_enqueue_style($handle,plugins_url('assets/telaio/' . $name . '.css',FILE),$last,VERSION);
                $last = [$handle];
            }
            wp_enqueue_style('histeon-seo',plugins_url('admin.css',FILE),$last,VERSION);
            wp_enqueue_script('histeon-seo',plugins_url('admin.js',FILE),[],VERSION,true);
        });
    }

    public static function execute(array $input): void {
        $step = $input['step'] ?? '';
        $id = $input['id'] ?? '';
        if (!current_user_can('manage_options') || !in_array($step,['gestore','pagina','collega','scollega','applica','annulla','scarta','verifica'],true) ||
            !is_string($id) || ($id !== '' && !wp_is_uuid($id,4)) || !is_string($input['_wpnonce'] ?? null) ||
            !wp_verify_nonce($input['_wpnonce'],'hseo/' . $step . '/' . $id)) {
            throw new \DomainException('hseo_auth');
        }
        Ponte::locked(static function() use ($input,$step,$id) {
            if ($step === 'gestore') {
                Gestori::select($input['manager'] ?? null);
            } elseif ($step === 'pagina') {
                Ponte::enqueue(Correzioni::proposals($input),true);
            } elseif ($step === 'scollega') {
                Ponte::revoke();
                if (get_option('hseo_chiave','') !== '') throw new \DomainException('hseo_save');
            } elseif ($step === 'collega') {
                $code = is_string($input['code'] ?? null) ? trim($input['code']) : '';
                if (($input['confrontato'] ?? '') !== 'si' || !Ponte::publicKey($code) || !function_exists('sodium_crypto_sign_verify_detached') ||
                    !Ponte::authorizedSite()) throw new \DomainException('hseo_auth');
                update_option('hseo_chiave',$code,false);
                if (get_option('hseo_chiave') !== $code) throw new \DomainException('hseo_save');
            } else {
                Correzioni::act($id,$step);
            }
        });
    }

    public static function submit(): void {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !current_user_can('manage_options')) {
            wp_die('Operazione non autorizzata.','Histeon SEO',['response'=>403]);
        }
        try {
            $input = wp_unslash($_POST);
            self::execute($input);
            $result = $input['step'];
        } catch (\DomainException $error) {
            $result = array_key_exists($error->getMessage(),self::NOTICE) ? $error->getMessage() : 'hseo_save';
        }
        $target = ['page'=>'histeon-seo','esito'=>$result];
        if (($input['step'] ?? '') === 'gestore') $target['scheda'] = 'gestore';
        if (is_string($input['page_id'] ?? null) && preg_match('/^[1-9]\d{0,17}$/D',$input['page_id'])) {
            $target['pagina'] = absint($input['page_id']);
        }
        $anchor = $result === 'pagina' ? '#hseo-confronti' : '';
        wp_safe_redirect(add_query_arg($target,admin_url('tools.php')) . $anchor,303);
        exit;
    }

    private static function fields(string $step,string $id = ''): void {
        echo '<input type="hidden" name="action" value="hseo_azione">';
        echo '<input type="hidden" name="step" value="' . esc_attr($step) . '">';
        echo '<input type="hidden" name="id" value="' . esc_attr($id) . '">';
        wp_nonce_field('hseo/' . $step . '/' . $id,'_wpnonce',false);
        if ($id && is_string($_GET['pagina'] ?? null) && absint($_GET['pagina'])) {
            echo '<input type="hidden" name="page_id" value="' . esc_attr((string)absint($_GET['pagina'])) . '">';
        }
    }

    private static function button(string $step,string $label,string $id = ''): void {
        $style = in_array($step,['applica','verifica'],true) ? 'xb-btn xb-btn--filo' : 'xb-btn';
        if ($step === 'scollega') $style .= ' xb-btn--small';
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
        self::fields($step,$id);
        echo '<button class="' . esc_attr($style) . '" type="submit">' . esc_html($label) . '</button></form>';
    }

    public static function row(array $actions,\WP_Post $post): array {
        if ($post->post_status !== 'publish' || $post->post_password !== '' ||
            !in_array($post->post_type,['page','post','product'],true) || !is_post_publicly_viewable($post) ||
            !current_user_can('manage_options') || !current_user_can('edit_post',$post->ID)) return $actions;
        $url = add_query_arg(['page'=>'histeon-seo','pagina'=>$post->ID],admin_url('tools.php'));
        $actions['histeon_seo'] = '<a href="' . esc_url($url) . '" aria-label="' .
            esc_attr('Histeon SEO · ' . get_the_title($post)) . '">Histeon SEO</a>';
        return $actions;
    }

    private static function settings(array $info): void {
        $mode = Gestori::choice();
        $available = Gestori::detected();
        $fields = array_intersect_key(self::LABELS,array_flip($info['fields']));
        ?>
        <section id="hseo-impostazioni" class="hseo__gestore" aria-label="Gestore SEO del sito">
          <div class="xb-card">
            <h2>Chi gestisce titolo e descrizione</h2>
            <?php if (!$available): ?>
              <p>Risultano più gestori SEO o un plugin non supportato. Lascia attivo un solo gestore compatibile per riprendere le correzioni.</p>
            <?php elseif (!$info['provider']): ?>
              <p>Il gestore scelto non è disponibile. Le proposte sui metadati restano sospese finché non confermi una scelta compatibile.</p>
            <?php elseif ($available === 'rank' && !$fields): ?>
              <p>Rank Math non sta pubblicando i metadati. Completa la configurazione iniziale di Rank Math, anche senza account, poi verifica di nuovo il collegamento.</p>
            <?php elseif ($available === 'histeon'): ?>
              <p>Histeon SEO salva i metadati della singola pagina. Il titolo di WordPress, i blocchi di Etch e i modelli di Histeon restano invariati.</p>
            <?php else: ?>
              <p>Le correzioni approvate aggiornano i campi di <strong><?php echo esc_html($info['provider']); ?></strong>. Il plugin continua a pubblicare i metadati.</p>
            <?php endif; ?>
            <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
              <?php self::fields('gestore'); ?>
              <label for="hseo-gestore">Gestore del sito</label>
              <div class="hseo__scelta">
                <select id="hseo-gestore" name="manager" aria-describedby="hseo-rilevato">
                <?php foreach (Gestori::NAMES as $value=>$label):
                    $enabled = $value === 'auto' || $value === $available;
                    $name = $value === 'histeon' ? 'Histeon SEO autonomo' : $label; ?>
                  <option value="<?php echo esc_attr($value); ?>" <?php selected($mode,$value); disabled(!$enabled); ?>><?php
                    echo esc_html($name . ($enabled ? '' : ' · non disponibile')); ?></option>
                <?php endforeach; ?>
                </select>
                <button class="xb-btn xb-btn--filo" type="submit">Salva scelta</button>
              </div>
              <p id="hseo-rilevato"><?php
                echo esc_html($available === 'histeon' ? 'Nessun altro gestore rilevato.' :
                    ($available ? 'Plugin rilevato · ' . Gestori::NAMES[$available] : 'Controlla i plugin attivi.'));
                ?> In automatico si usa il plugin rilevato. Con una scelta fissa, i campi si bloccano se il gestore cambia.</p>
              <?php if ($info['provider'] === 'Slim SEO' && count($fields) < 2): ?>
                <p><?php echo esc_html($fields ? 'Campo disponibile · ' . reset($fields) : 'Titolo e descrizione sono disattivati.'); ?> Controlla le funzioni attive in Slim SEO.</p>
              <?php endif; ?>
            </form>
          </div>
          <div class="xb-card">
            <h2>Lavora su una pagina</h2>
            <p>Apri <a href="<?php echo esc_url(admin_url('edit.php?post_type=page')); ?>">Pagine</a> o <a href="<?php echo esc_url(admin_url('edit.php')); ?>">Articoli</a>
              e scegli «Histeon SEO» sotto il titolo. Puoi preparare le proposte anche senza collegare la suite.</p>
            <p>Per correggere i link dei blocchi Etch e Histeon, apri la pagina nel builder.</p>
          </div>
        </section>
        <?php
    }

    private static function editor(int $id): void {
        $back = add_query_arg('page','histeon-seo',admin_url('tools.php'));
        echo '<p><a href="' . esc_url($back) . '">Tutte le correzioni</a></p>';
        try {
            $page = Correzioni::page($id);
        } catch (\DomainException $error) {
            echo '<p class="notice notice-error inline">' . esc_html(self::NOTICE[$error->getMessage()] ?? self::NOTICE['hseo_page']) . '</p>';
            return;
        }
        ?>
        <section class="hseo__pagina xb-card" aria-label="Metadati della pagina">
          <h2><?php echo esc_html(get_the_title($id)); ?></h2>
          <p><?php echo esc_html($page['provider']); ?> · <a target="_blank" rel="noopener noreferrer" href="<?php echo esc_url($page['url']); ?>">Vedi pagina</a></p>
          <form action="<?php echo esc_url(admin_url('admin-post.php')); ?>" method="post">
            <?php self::fields('pagina'); ?>
            <input type="hidden" name="page_id" value="<?php echo esc_attr((string)$id); ?>">
            <input type="hidden" name="provider" value="<?php echo esc_attr($page['provider']); ?>">
            <input type="hidden" name="snapshot" value="<?php echo esc_attr($page['snapshot']); ?>">
            <?php foreach ($page['values'] as $name=>$value): ?>
              <label for="hseo-<?php echo esc_attr($name); ?>"><?php echo esc_html(self::LABELS[$name]); ?></label>
              <?php if ($name === 'title'): ?>
                <input type="text" name="title" id="hseo-title" maxlength="200" value="<?php echo esc_attr($value); ?>">
              <?php else: ?>
                <textarea rows="3" name="description" id="hseo-description" maxlength="500"><?php echo esc_textarea($value); ?></textarea>
              <?php endif; ?>
            <?php endforeach; ?>
            <p>Solo testo semplice. Lascia vuoti i campi che vuoi ignorare. Potrai controllare e approvare ogni modifica separatamente.</p>
            <button type="submit" class="xb-btn xb-btn--filo">Prepara confronto</button>
          </form>
        </section>
        <?php
    }

    public static function view(): void {
        if (!current_user_can('manage_options')) return;
        $code = (string)get_option('hseo_chiave','');
        $pageId = is_string($_GET['pagina'] ?? null) ? absint($_GET['pagina']) : 0;
        $rows = array_filter(array_reverse(Ponte::queue(),true),static fn($r) =>
            (!$pageId || $pageId === (int)$r['post']) && current_user_can('edit_post',$r['post']));
        $counts = array_count_values(array_column($rows,'state'));
        $waiting = ($counts['pending'] ?? 0) + ($counts['applying'] ?? 0) + ($counts['reverting'] ?? 0);
        $done = $counts['applied'] ?? 0;
        $buckets = ['tutte'=>['Tutte',count($rows)],'attesa'=>['In attesa',$waiting],
            'applicate'=>['Applicate',$done],'archivio'=>['Archivio',count($rows)-$waiting-$done]];
        $ready = function_exists('sodium_crypto_sign_verify_detached') && Ponte::authorizedSite();
        $info = Gestori::info();
        $result = isset($_GET['esito']) && is_string($_GET['esito']) ? sanitize_key($_GET['esito']) : '';
        $view = ($_GET['scheda'] ?? '') === 'gestore' ? 'hseo-impostazioni' :
            ((!$code && !$pageId && !$rows && !isset(self::NOTICE[$result])) ? 'hseo-connessione' : 'hseo-correzioni');
        ?>
        <div class="wrap xb-telaio hseo" data-xb-filo="seo" data-vista="<?php echo esc_attr($view); ?>">
          <div class="hseo__barra">
            <span class="hseo__marchio">Histeon SEO</span>
            <nav class="hseo__schede" aria-label="Histeon SEO" hidden>
              <button type="button" class="hseo__scheda" aria-controls="hseo-correzioni">Correzioni<?php if ($waiting): ?>
                <span class="hseo__numero"><?php echo esc_html((string)$waiting); ?></span><?php endif; ?></button>
              <button type="button" class="hseo__scheda" aria-controls="hseo-impostazioni">Gestore SEO</button>
              <button type="button" class="hseo__scheda" aria-controls="hseo-connessione">Collegamento</button>
            </nav>
          </div>
          <div class="hseo__corpo">
          <?php if (isset(self::NOTICE[$result])): ?>
            <div class="notice inline <?php echo str_starts_with($result,'hseo_') ? 'notice-error' : 'notice-success'; ?>"><p><?php echo esc_html(self::NOTICE[$result]); ?></p></div>
          <?php endif; ?>
          <div class="hseo__testata">
            <div>
              <p class="hseo__sito"><?php echo esc_html(wp_parse_url(home_url('/'),PHP_URL_HOST)); ?></p>
              <h1><?php echo $code ? 'Correzioni' : 'Collega la suite'; ?></h1>
              <p><?php if ($code): ?>Computer collegato · <span class="hseo__impronta"><?php echo esc_html(Ponte::fingerprint($code)); ?></span><?php else: ?>Nessun computer collegato<?php endif; ?></p>
              <p class="hseo__destinatario"><?php echo esc_html($info['fields'] ?
                'Gestore SEO · ' . $info['provider'] . ($info['provider'] === 'Histeon SEO' ? ' autonomo' : '') :
                'Campi SEO sospesi · Controlla il gestore'); ?></p>
            </div>
            <?php if ($code) self::button('scollega','Scollega'); ?>
          </div>
          <?php self::settings($info); ?>
          <section id="hseo-connessione" class="hseo__collega xb-card" aria-label="Collegamento del computer" data-collegato="<?php echo $code ? 'si' : 'no'; ?>">
          <?php if (!$ready): ?>
            <p>Per ricevere proposte servono HTTPS e la verifica delle firme con Sodium.</p>
          <?php else: ?>
              <h2><?php echo $code ? 'Collega un altro computer' : 'Verifica il computer'; ?></h2>
              <form action="<?php echo esc_url(admin_url('admin-post.php')); ?>" method="post">
                <?php self::fields('collega'); ?>
                <p>Apri il rapporto nella suite e scegli WordPress. Puoi anche incollare il codice pubblico qui sotto.</p>
                <label for="hseo-code">Codice pubblico del computer</label>
                <input type="text" id="hseo-code" name="code" maxlength="49" pattern="HSEO1\.[a-zA-Z0-9_\-]{43}" required autocomplete="off" spellcheck="false">
                <p class="hseo__verifica" id="hseo-impronta" aria-live="polite"></p>
                <label class="hseo__check"><input type="checkbox" name="confrontato" value="si" required> Ho confrontato il codice con quello mostrato nella mia suite.</label>
                <p>Il computer può inviare proposte. Le modifiche richiedono la tua conferma in questo pannello.</p>
                <button type="submit" class="xb-btn xb-btn--filo"><?php echo $code ? 'Sostituisci collegamento' : 'Collega'; ?></button>
              </form>
          <?php endif; ?>
          </section>
          <div id="hseo-correzioni" class="hseo__elenco">
          <?php if ($pageId) self::editor($pageId); ?>
          <?php if (!$rows && !$pageId): ?>
            <div class="hseo__vuoto xb-card"><h2>Nessuna proposta ricevuta</h2><p>Apri un intervento nella suite e scegli «Correggi in WordPress».</p></div>
          <?php elseif ($rows): ?>
            <div id="hseo-confronti" class="hseo__filtri" role="group" aria-label="Stato della correzione" hidden>
              <?php foreach ($buckets as $key => [$name,$total]): if (!$total) continue; ?>
                <button type="button" data-filtro="<?php echo esc_attr($key); ?>" aria-pressed="<?php echo $key === 'tutte' ? 'true' : 'false'; ?>">
                  <?php echo esc_html($name); ?> <span class="hseo__numero"><?php echo esc_html((string)$total); ?></span>
                </button>
              <?php endforeach; ?>
            </div>
          <?php endif; ?>
          <?php foreach (['applying','reverting','pending','applied','reverted','discarded'] as $state):
            foreach ($rows as $id => $row):
              if ($row['state'] !== $state) continue;
              $bucket = match ($state) { 'applied'=>'applicate','discarded','reverted'=>'archivio',default=>'attesa' };
              $tag = match ($state) { 'applied'=>'is-live','pending'=>'is-dev','applying','reverting'=>'is-warn',default=>'' };
              $canApply = Ponte::canApply($row);
              $available = $row['field'] === 'link' || ($row['provider'] === $info['provider'] &&
                  in_array($row['field'],$info['fields'],true));
              $old = $row['old'] !== '' ? $row['old'] : 'Nessun valore personalizzato';
              ?>
              <section class="hseo__proposta xb-card" data-gruppo="<?php echo esc_attr($bucket); ?>">
                <div class="hseo__riga">
                  <h2><?php echo esc_html(self::LABELS[$row['field']] . ' · ' . get_the_title($row['post'])); ?></h2>
                  <span class="xb-pill <?php echo esc_attr($tag); ?>"><?php echo esc_html(self::STATES[$state]); ?></span>
                </div>
                <p class="hseo__stato"><?php echo esc_html($row['provider'] . (($row['origin'] ?? '') === 'local' ? ' · Da WordPress' : ' · Dalla suite') . ' · ' . wp_date('d/m/Y H:i',$row['updated'])); ?></p>
                <p><a href="<?php echo esc_url($row['url']); ?>" target="_blank" rel="noopener noreferrer"><?php echo esc_html($row['url']); ?></a></p>
                <?php if ($row['field'] === 'link'): ?>
                  <p><?php echo esc_html('Occorrenze del link nel contenuto · ' . $row['count']); ?></p>
                <?php elseif ($row['observed'] !== '' && $row['observed'] !== $row['old']): ?>
                  <p>Letto nella scansione · <?php echo esc_html($row['observed']); ?></p>
                <?php endif; ?>
                <dl class="hseo__differenze">
                  <div><dt>Prima</dt><dd><?php echo esc_html($old); ?></dd></div>
                  <div><dt>Proposta</dt><dd><?php echo esc_html($row['after']); ?></dd></div>
                </dl>
                <div class="hseo__azioni">
                  <?php if ($state === 'pending'):
                      if (!$available) echo '<p>Il gestore o il campo della proposta non è più attivo. Controlla la scheda Gestore SEO.</p>';
                      elseif ($canApply) self::button('applica','Applica correzione',$id);
                      else echo '<p>La proposta proviene da un computer scollegato.</p>';
                      self::button('scarta','Scarta',$id);
                  elseif ($state === 'applied'):
                      if ($available) self::button('annulla','Annulla modifica',$id);
                      else echo '<p>Riattiva il gestore e il campo originali per ripristinare il valore precedente.</p>';
                  elseif ($state === 'applying' || $state === 'reverting'):
                      echo '<p>La conferma del salvataggio non è arrivata. Puoi controllare il valore attuale senza scrivere sulla pagina.</p>';
                      self::button('verifica','Verifica esito',$id);
                  endif; ?>
                </div>
              </section>
          <?php endforeach; endforeach; ?>
            <button type="button" class="hseo__altre xb-btn" hidden>Mostra altre correzioni</button>
          </div>
          </div>
        </div>
        <?php
    }
}

add_filter('page_row_actions',[Admin::class,'row'],10,2);
add_filter('post_row_actions',[Admin::class,'row'],10,2);
