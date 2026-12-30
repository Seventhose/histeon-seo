<?php
namespace HisteonSeo;

defined('ABSPATH') || exit;

final class Correzioni {
    private const FIELDS = [
        'Rank Math' => ['title'=>'rank_math_title', 'description'=>'rank_math_description'],
        'Yoast SEO' => ['title'=>'_yoast_wpseo_title', 'description'=>'_yoast_wpseo_metadesc'],
        'Histeon SEO' => ['title'=>'_hseo_title', 'description'=>'_hseo_description'],
    ];

    private static function provider(): string {
        $rank = defined('RANK_MATH_VERSION');
        $yoast = defined('WPSEO_VERSION');
        if (($rank && $yoast) || defined('AIOSEO_VERSION') || defined('SEOPRESS_VERSION') || defined('THE_SEO_FRAMEWORK_VERSION')) return '';
        if ($rank) return 'Rank Math';
        if ($yoast) return 'Yoast SEO';
        return 'Histeon SEO';
    }

    private static function native(string $field): string {
        if (is_admin() || !is_singular() || self::provider() !== 'Histeon SEO') return '';
        $post = get_post(get_queried_object_id());
        if (!$post || $post->post_status !== 'publish' || $post->post_password !== '') return '';
        $value = get_post_meta($post->ID,self::FIELDS['Histeon SEO'][$field],true);
        return is_string($value) ? $value : '';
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
    private static function links(\WP_Post $post,string $old,string $after): array {
        $content = $post->post_content;
        if (strlen($content) > 1024*1024 || preg_match('~<!--\s*wp:(?:etch|bricks|elementor)/|\[et_pb_~i',$content)) {
            throw new \DomainException('hseo_link');
        }
        foreach (['_elementor_data','_bricks_page_content_2','_et_pb_use_builder','_fl_builder_data'] as $name) {
            if (get_post_meta($post->ID,$name,true)) throw new \DomainException('hseo_link');
        }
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
        if ($record['provider'] === '' || self::provider() !== $record['provider']) throw new \DomainException('hseo_provider');
        $name = self::FIELDS[$record['provider']][$record['field']];
        $values = get_post_meta($post->ID,$name,false);
        if (count($values) > 1 || ($values && !is_string($values[0]))) throw new \DomainException('hseo_value');
        return ['exists'=>!empty($values),'value'=>$values[0] ?? ''];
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
            'provider'=>$field === 'link' ? 'WordPress' : self::provider(),'observed'=>sanitize_text_field($observed)];
        $before = self::read($post,$record);
        if ($field === 'link') {
            $old = self::internal($change['old'] ?? '');
            if (self::internal($after) === $old) throw new \DomainException('hseo_same');
            [, $record['count']] = self::links($post,$old,$after);
            $record['old'] = $old;
        } else {
            if (strlen($after) > 2000 || sanitize_text_field($after) !== $after || preg_match('/[<>\p{Cc}\p{Cf}]|%[a-z_]+%|\[[^\]]+\]/iu',$after) ||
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


    private static function write(\WP_Post $post,array $record,array $value,array $was): void {
        if ($record['field'] === 'link') {
            if (function_exists('wp_check_post_lock') && wp_check_post_lock($post->ID)) throw new \DomainException('hseo_busy');
            $result = wp_update_post(wp_slash(['ID'=>$post->ID,'post_content'=>$value['value']]),true);
            if (!$result || is_wp_error($result)) throw new \DomainException('hseo_save');
        } else {
            $name = self::FIELDS[$record['provider']][$record['field']];
            if (!$value['exists']) {
                $saved = delete_post_meta($post->ID,$name,$was['value']);
            } elseif (!$was['exists']) {
                $saved = add_post_meta($post->ID,$name,wp_slash($value['value']),true);
            } else {
                $saved = update_post_meta($post->ID,$name,wp_slash($value['value']),$was['value']);
            }
            if (!$saved) throw new \DomainException('hseo_save');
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
            if (!$undo && !hash_equals($record['device'],hash('sha256',(string)get_option('hseo_chiave','')))) {
                throw new \DomainException('hseo_auth');
            }
            $post = self::post(self::internal($record['url']));
            if ($post->ID !== $postId) throw new \DomainException('hseo_stale');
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
