<?php
namespace HisteonSeo;

defined('ABSPATH') || exit;

final class Correzioni {
    private static function native(string $field): string {
        if (is_admin() || !is_singular() || Gestori::provider() !== 'Histeon SEO') return '';
        $post = get_post(get_queried_object_id());
        if (!$post || $post->post_status !== 'publish' || $post->post_password !== '') return '';
        try { return Gestori::read($post->ID,'Histeon SEO',$field)['value']; }
        catch (\DomainException $error) { return ''; }
    }

    public static function title($current) {
        $value = self::native('title');
        return $value !== '' ? esc_html($value) : $current;
    }

    public static function description(): void {
        $value = self::native('description');
        if ($value !== '') echo '<meta name="description" content="' . esc_attr($value) . '">' . "\n";
    }

    private static function internal($url): string {
        if (!is_string($url) || strlen($url) > 2048 || !str_starts_with($url,home_url('/')) ||
            preg_match('/[\s\x00-\x1f\x7f<>"\\\\#]/', $url) || esc_url_raw($url, ['http','https']) !== $url) {
            throw new \DomainException('hseo_value');
        }
        $parts = wp_parse_url($url);
        $path = rawurldecode($parts['path'] ?? '');
        if (!$parts || isset($parts['user']) || isset($parts['pass']) ||
            preg_match('~(?:^|/)(?:\.\.?|wp-admin|wp-login\.php|wp-json|wp-cron\.php|xmlrpc\.php|logout|cart|checkout)(?:/|$)~i',$path) ||
            preg_match('/[\x00-\x1f\\\\]/',$path)) throw new \DomainException('hseo_value');
        if (isset($parts['query'])) {
            foreach (explode('&',$parts['query']) as $pair) {
                if (!preg_match('/^(?:(?:p|page_id|cat|page|paged|author|pagenum|product-page|attachment_id)=\d{1,10}|lang=[a-z]{2}(?:[-_][a-z]{2})?)$/iD',$pair)) {
                    throw new \DomainException('hseo_value');
                }
            }
        }
        return $url;
    }

    private static function post(string $url): \WP_Post {
        $id = url_to_postid($url);
        if (!$id && $url === home_url('/') && get_option('show_on_front') === 'page') {
            $id = (int)get_option('page_on_front');
        }
        $post = $id ? get_post($id) : null;
        if (!$post || $post->post_status !== 'publish' || $post->post_password !== '' ||
            !is_post_publicly_viewable($post) || !in_array($post->post_type,['post','page','product'],true) ||
            untrailingslashit((string)get_permalink($post)) !== untrailingslashit($url)) {
            throw new \DomainException('hseo_page');
        }
        return $post;
    }

    // Nessuna sostituzione sul testo libero, sugli attributi JSON o nei dati dei builder.
    private static function editableLinks(\WP_Post $post): void {
        $content = $post->post_content;
        if (strlen($content) > 1024*1024 || preg_match('~<!--\s*wp:(?:etch|xb|histeon|bricks|elementor)/|\[et_pb_~i',$content)) {
            throw new \DomainException('hseo_link');
        }
        foreach (['_xb_page_profile_id','_xb_page_profile_ref','_xb_page_profile_template_ref','_elementor_data','_bricks_page_content_2','_et_pb_use_builder','_fl_builder_data'] as $name) {
            if (get_post_meta($post->ID,$name,true)) throw new \DomainException('hseo_link');
        }
    }

    private static function links(\WP_Post $post,string $old,string $after): array {
        self::editableLinks($post);
        $content = $post->post_content;
        // Per i blocchi dinamici o con href serializzato negli attributi serve l'editor di origine.
        $path = wp_make_link_relative($old);
        $blocks = parse_blocks($content);
        while ($blocks) {
            $block = array_pop($blocks);
            $inner = (string)($block['innerHTML'] ?? '');
            if (str_contains($inner,$path) && !in_array($block['blockName'] ?? null,
                    [null,'core/freeform','core/paragraph','core/heading','core/list','core/list-item','core/quote','core/html','core/table'],true)) {
                throw new \DomainException('hseo_link');
            }
            foreach ($block['innerBlocks'] ?? [] as $child) $blocks[] = $child;
        }
        $processor = new \WP_HTML_Tag_Processor($content);
        $count = 0;
        while ($processor->next_tag('A')) {
            $href = $processor->get_attribute('href');
            if ($href !== $old && $href !== $path) continue;
            $processor->set_attribute('href',$after);
            $count++;
        }
        if (!$count || $processor->paused_at_incomplete_token()) throw new \DomainException('hseo_link');
        return [$processor->get_updated_html(),$count];
    }

    private static function read(\WP_Post $post,array $record): array {
        if ($record['field'] === 'link') return ['exists'=>true,'value'=>$post->post_content];
        return Gestori::read($post->ID,$record['provider'],$record['field']);
    }

    private static function digest(array $value): string {
        return hash('sha256',($value['exists'] ? '1' : '0') . "\n" . $value['value']);
    }

    public static function prepare(array $change): array {
        $field = $change['field'] ?? '';
        if (!in_array($field,['title','description','link'],true)) throw new \DomainException('hseo_value');
        $url = self::internal($change['url'] ?? '');
        $post = self::post($url);
        $after = $change['after'] ?? '';
        $observed = $change['observed'] ?? '';
        if (!is_string($observed) || strlen($observed) > 3200 || !is_string($after) || $after === '') {
            throw new \DomainException('hseo_value');
        }
        $record = ['field'=>$field,'post'=>$post->ID,'url'=>$url,'after'=>$after,
            'provider'=>$field === 'link' ? 'WordPress' : Gestori::provider(),'observed'=>sanitize_text_field($observed)];
        if ($field !== 'link' && array_key_exists('provider',$change) && $change['provider'] !== $record['provider']) {
            throw new \DomainException('hseo_provider');
        }
        $before = self::read($post,$record);
        if ($record['provider'] === 'Slim SEO' && Gestori::slimWasEmpty($post->ID)) $record['slimEmpty'] = true;
        if ($field === 'link') {
            $old = self::internal($change['old'] ?? '');
            if (self::internal($after) === $old) throw new \DomainException('hseo_same');
            [, $record['count']] = self::links($post,$old,$after);
            $record['old'] = $old;
        } else {
            if (strlen($after) > 2000 || sanitize_text_field($after) !== $after || preg_match('/[<>\p{Cc}\p{Cf}]|%[a-z0-9_:-]+%|\[[^\]]+\]|\{\{|\}\}/iu',$after) ||
                preg_match_all('/./us',$after) > ($field === 'title' ? 200 : 500)) throw new \DomainException('hseo_value');
            if ($before['value'] === $after) throw new \DomainException('hseo_same');
            if (strlen($before['value']) > 4000) throw new \DomainException('hseo_value');
            if ($field === 'description' && $record['provider'] === 'Histeon SEO' && !$before['exists'] && $observed !== '') {
                throw new \DomainException('hseo_provider');
            }
            $record['old'] = $before['value'];
        }
        $record['before'] = self::digest($before);
        return $record;
    }


    public static function page(int $id): array {
        if (!$id || !current_user_can('edit_post',$id)) throw new \DomainException('hseo_auth');
        $url = self::internal(get_permalink($id));
        $post = self::post($url);
        if ($post->ID !== $id) throw new \DomainException('hseo_page');
        $info = Gestori::info();
        if (!$info['fields']) throw new \DomainException('hseo_provider');
        $values = [];
        $version = [$id,$url,$info['provider']];
        foreach ($info['fields'] as $field) {
            $current = Gestori::read($id,$info['provider'],$field);
            $version[$field] = self::digest($current);
            $values[$field] = $current['value'];
        }
        return ['url'=>$url,'provider'=>$info['provider'],'values'=>$values,
            'snapshot'=>hash('sha256',wp_json_encode($version))];
    }

    // Il modulo locale rende visibili entrambe le proposte insieme o nessuna.
    public static function proposals(array $input): array {
        $raw = $input['page_id'] ?? '';
        if (!is_string($raw) || !preg_match('/^[1-9]\d{0,17}$/D',$raw)) throw new \DomainException('hseo_page');
        $page = self::page((int)$raw);
        if (!is_string($input['snapshot'] ?? null) || !hash_equals($page['snapshot'],$input['snapshot'])) {
            throw new \DomainException('hseo_stale');
        }
        $records = [];
        foreach (['title','description'] as $field) {
            if (!array_key_exists($field,$input)) continue;
            if (!is_string($input[$field])) throw new \DomainException('hseo_value');
            $after = trim($input[$field]);
            if ($after === '' || $after === ($page['values'][$field] ?? '')) continue;
            $records[wp_generate_uuid4()] = self::prepare(['url'=>$page['url'],'field'=>$field,'after'=>$after,
                'provider'=>$input['provider'] ?? $page['provider']]);
        }
        if (!$records) throw new \DomainException('hseo_same');
        return $records;
    }

    private static function write(\WP_Post $post,array $record,array $value,array $was): void {
        if ($record['field'] === 'link') {
            self::editableLinks($post);
            if (function_exists('wp_check_post_lock') && wp_check_post_lock($post->ID)) throw new \DomainException('hseo_busy');
            $result = wp_update_post(wp_slash(['ID'=>$post->ID,'post_content'=>$value['value']]),true);
            if (!$result || is_wp_error($result)) throw new \DomainException('hseo_save');
        } else {
            Gestori::write($post->ID,$record,$value,$was);
        }
        clean_post_cache($post->ID);
        if (self::read(get_post($post->ID),$record) !== $value) throw new \DomainException('hseo_save');
    }

    // Dopo un'interruzione si riconcilia soltanto lo stato della coda. Nessuna seconda scrittura.
    private static function recover(array $record): string {
        if (!in_array($record['state'],['applying','reverting'],true)) throw new \DomainException('hseo_stale');
        $post = self::post(self::internal($record['url']));
        if ($post->ID !== $record['post']) throw new \DomainException('hseo_stale');
        $digest = self::digest(self::read($post,$record));
        if (hash_equals($record['written'],$digest)) return 'applied';
        if (hash_equals($record['before'],$digest)) return $record['state'] === 'applying' ? 'pending' : 'reverted';
        throw new \DomainException('hseo_stale');
    }

    public static function act(string $id,string $step): void {
        $queue = Ponte::queue();
        if (!isset($queue[$id])) throw new \DomainException('hseo_stale');
        $record = $queue[$id];
        $postId = (int)$record['post'];
        if (!current_user_can('edit_post',$postId)) throw new \DomainException('hseo_auth');
        $undo = $step === 'annulla';
        if ($step === 'verifica') {
            $record['state'] = self::recover($record);
        } elseif ($record['state'] !== ($undo ? 'applied' : 'pending')) {
            throw new \DomainException('hseo_stale');
        } elseif ($step === 'scarta') {
            $record['state'] = 'discarded';
        } elseif ($step === 'applica' || $undo) {
            if (!$undo && !Ponte::canApply($record)) {
                throw new \DomainException('hseo_auth');
            }
            $post = self::post(self::internal($record['url']));
            if ($post->ID !== $postId) throw new \DomainException('hseo_stale');
            if ($undo && $record['field'] === 'link') self::editableLinks($post);
            $current = self::read($post,$record);
            $expected = $undo ? $record['written'] : $record['before'];
            if (!hash_equals($expected,self::digest($current))) throw new \DomainException('hseo_stale');
            $backupKey = '_hseo_ripristino_' . $id;
            if ($undo) {
                $value = get_post_meta($postId,$backupKey,true);
                if (!is_array($value) || !is_string($value['value'] ?? null) || !is_bool($value['exists'] ?? null) ||
                    !hash_equals($record['before'],self::digest($value))) throw new \DomainException('hseo_backup');
            } else {
                $text = $record['after'];
                if ($record['field'] === 'link') [$text] = self::links($post,$record['old'],$record['after']);
                $value = ['exists'=>true,'value'=>$text];
                if (!metadata_exists('post',$postId,$backupKey)) add_post_meta($postId,$backupKey,wp_slash($current),true);
                if (get_post_meta($postId,$backupKey,true) !== $current) throw new \DomainException('hseo_backup');
                $record['written'] = self::digest($value);
            }
            // Conserva l'intenzione prima di cambiare il contenuto. Se la conferma non
            // arriva, l'amministratore può distinguere i due esiti confrontando i valori.
            $record['state'] = $undo ? 'reverting' : 'applying';
            $record['updated'] = time();
            $record['user'] = get_current_user_id();
            $queue[$id] = $record;
            Ponte::save($queue);
            clean_post_cache($postId);
            $post = self::post($record['url']);
            if ($post->ID !== $postId || self::read($post,$record) !== $current) throw new \DomainException('hseo_stale');
            self::write($post,$record,$value,$current);
            $record['state'] = $undo ? 'reverted' : 'applied';
        } else throw new \DomainException('hseo_auth');
        $record['updated'] = time();
        $record['user'] = get_current_user_id();
        $queue[$id] = $record;
        Ponte::save($queue);
    }
}
