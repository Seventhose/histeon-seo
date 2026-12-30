<?php
namespace HisteonSeo;

defined('ABSPATH') || exit;

final class Admin {
    private const NOTICE = [
        'collega'=>'Computer collegato. Torna nella suite e verifica il collegamento.',
        'scollega'=>'Collegamento revocato. Il ripristino delle modifiche resta disponibile.',
        'applica'=>'Correzione applicata. Controlla la pagina pubblicata e ripeti la scansione.',
        'annulla'=>'Valore precedente ripristinato. Ripeti la scansione per verificarlo.',
        'scarta'=>'Proposta scartata. La pagina è invariata.',
        'verifica'=>'Stato aggiornato confrontando il valore salvato. Nessuna modifica alla pagina.',
        'hseo_auth'=>'Operazione non autorizzata. Verifica permessi, collegamento e validità della sessione.',
        'hseo_stale'=>'La pagina o la proposta è cambiata. Ripeti la scansione per ricontrollarla.',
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
                wp_enqueue_style($handle,plugins_url('assets/telaio/' . $name . '.css',FILE),$last,'0.1.0');
                $last = [$handle];
            }
            wp_enqueue_style('histeon-seo',plugins_url('admin.css',FILE),$last,'0.1.0');
            wp_enqueue_script('histeon-seo',plugins_url('admin.js',FILE),[],'0.1.0',true);
        });
    }

    public static function execute(array $input): void {
        $step = $input['step'] ?? '';
        $id = $input['id'] ?? '';
        if (!current_user_can('manage_options') || !in_array($step,['collega','scollega','applica','annulla','scarta','verifica'],true) ||
            !is_string($id) || ($id !== '' && !wp_is_uuid($id,4)) || !is_string($input['_wpnonce'] ?? null) ||
            !wp_verify_nonce($input['_wpnonce'],'hseo/' . $step . '/' . $id)) {
            throw new \DomainException('hseo_auth');
        }
        Ponte::locked(static function() use ($input,$step,$id) {
            if ($step === 'scollega') {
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
        wp_safe_redirect(add_query_arg(['page'=>'histeon-seo','esito'=>$result],admin_url('tools.php')),303);
        exit;
    }

    private static function fields(string $step,string $id = ''): void {
        echo '<input type="hidden" name="action" value="hseo_azione">';
        echo '<input type="hidden" name="step" value="' . esc_attr($step) . '">';
        echo '<input type="hidden" name="id" value="' . esc_attr($id) . '">';
        wp_nonce_field('hseo/' . $step . '/' . $id,'_wpnonce',false);
    }

    private static function button(string $step,string $label,string $id = ''): void {
        $style = in_array($step,['applica','verifica'],true) ? 'xb-btn xb-btn--filo' : 'xb-btn';
        if ($step === 'scollega') $style .= ' xb-btn--small';
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
        self::fields($step,$id);
        echo '<button class="' . esc_attr($style) . '" type="submit">' . esc_html($label) . '</button></form>';
    }

    public static function view(): void {
        if (!current_user_can('manage_options')) return;
        $code = (string)get_option('hseo_chiave','');
        $rows = array_filter(array_reverse(Ponte::queue(),true),static fn($r) => current_user_can('edit_post',$r['post']));
        $counts = array_count_values(array_column($rows,'state'));
        $waiting = ($counts['pending'] ?? 0) + ($counts['applying'] ?? 0) + ($counts['reverting'] ?? 0);
        $done = $counts['applied'] ?? 0;
        $buckets = ['tutte'=>['Tutte',count($rows)],'attesa'=>['In attesa',$waiting],
            'applicate'=>['Applicate',$done],'archivio'=>['Archivio',count($rows)-$waiting-$done]];
        $ready = function_exists('sodium_crypto_sign_verify_detached') && Ponte::authorizedSite();
        $result = isset($_GET['esito']) && is_string($_GET['esito']) ? sanitize_key($_GET['esito']) : '';
        ?>
        <div class="wrap xb-telaio hseo" data-xb-filo="seo">
          <div class="hseo__barra">
            <span class="hseo__marchio">Histeon SEO</span>
            <nav class="hseo__schede" aria-label="Histeon SEO" hidden>
              <button type="button" class="hseo__scheda" aria-controls="hseo-correzioni">Correzioni<?php if ($waiting): ?>
                <span class="hseo__numero"><?php echo esc_html((string)$waiting); ?></span><?php endif; ?></button>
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
            </div>
            <?php if ($code) self::button('scollega','Scollega'); ?>
          </div>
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
          <?php if (!$rows): ?>
            <div class="hseo__vuoto xb-card"><h2>Nessuna proposta ricevuta</h2><p>Apri un intervento nella suite e scegli «Correggi in WordPress».</p></div>
          <?php else: ?>
            <div class="hseo__filtri" role="group" aria-label="Stato della correzione" hidden>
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
              $canApply = $code !== '' && hash_equals($row['device'],hash('sha256',$code));
              $old = $row['old'] !== '' ? $row['old'] : 'Nessun valore personalizzato';
              ?>
              <section class="hseo__proposta xb-card" data-gruppo="<?php echo esc_attr($bucket); ?>">
                <div class="hseo__riga">
                  <h2><?php echo esc_html(self::LABELS[$row['field']] . ' · ' . get_the_title($row['post'])); ?></h2>
                  <span class="xb-pill <?php echo esc_attr($tag); ?>"><?php echo esc_html(self::STATES[$state]); ?></span>
                </div>
                <p class="hseo__stato"><?php echo esc_html($row['provider'] . ' · ' . wp_date('d/m/Y H:i',$row['updated'])); ?></p>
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
                      if ($canApply) self::button('applica','Applica correzione',$id);
                      else echo '<p>La proposta proviene da un computer scollegato.</p>';
                      self::button('scarta','Scarta',$id);
                  elseif ($state === 'applied'):
                      self::button('annulla','Annulla modifica',$id);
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
