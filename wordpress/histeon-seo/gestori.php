<?php
namespace HisteonSeo;

defined('ABSPATH') || exit;

final class Gestori {
    public const NAMES = [
        'auto'=>'Automatico', 'histeon'=>'Histeon SEO', 'slim'=>'Slim SEO',
        'rank'=>'Rank Math', 'yoast'=>'Yoast SEO',
    ];
    private const PLUGINS = [
        'slim'=>'SLIM_SEO_VER', 'rank'=>'RANK_MATH_VERSION', 'yoast'=>'WPSEO_VERSION',
    ];
    private const KEYS = [
        'Rank Math'=>['title'=>'rank_math_title','description'=>'rank_math_description'],
        'Yoast SEO'=>['title'=>'_yoast_wpseo_title','description'=>'_yoast_wpseo_metadesc'],
        'Histeon SEO'=>['title'=>'_hseo_title','description'=>'_hseo_description'],
    ];

    public static function choice(): string {
        $mode = get_option('hseo_gestore','auto');
        return is_string($mode) && isset(self::NAMES[$mode]) ? $mode : '';
    }

    // Con più gestori la destinazione non è univoca. Nessun ripiego silenzioso.
    public static function detected(): string {
        if (defined('AIOSEO_VERSION') || defined('SEOPRESS_VERSION') || defined('THE_SEO_FRAMEWORK_VERSION')) return '';
        $active = array_keys(array_filter(self::PLUGINS,'defined'));
        return count($active) > 1 ? '' : ($active[0] ?? 'histeon');
    }

    public static function select($mode): void {
        if (!is_string($mode) || !isset(self::NAMES[$mode]) || ($mode !== 'auto' && $mode !== self::detected())) {
            throw new \DomainException('hseo_provider');
        }
        update_option('hseo_gestore',$mode,false);
        if (self::choice() !== $mode) throw new \DomainException('hseo_save');
    }

    public static function provider(): string {
        $mode = self::detected();
        if (!$mode || !in_array(self::choice(),['auto',$mode],true)) return '';
        return self::NAMES[$mode];
    }

    public static function info(): array {
        $provider = self::provider();
        $fields = $provider === '' ? [] : ['title','description'];
        // Durante la configurazione iniziale Rank Math può essere caricato senza
        // i filtri che pubblicano titolo e descrizione nella pagina.
        if ($provider === 'Rank Math' && is_callable([\RankMath\Helper::class,'is_invalid_registration']) &&
            \RankMath\Helper::is_invalid_registration()) $fields = [];
        if ($provider === 'Slim SEO') {
            $features = get_option('slim_seo',[])['features'] ?? null;
            if ($features !== null) {
                $fields = array_values(array_filter($fields,static fn($field) =>
                    is_array($features) && in_array('meta_'.$field,$features,true)));
            }
        }
        return ['provider'=>$provider,'fields'=>$fields];
    }

    public static function accepts(string $provider,string $field): bool {
        $info = self::info();
        return $provider === $info['provider'] && in_array($field,$info['fields'],true);
    }

    private static function slim(int $post): ?array {
        $rows = get_post_meta($post,'slim_seo',false);
        if (count($rows) > 1 || ($rows && !is_array($rows[0]))) throw new \DomainException('hseo_value');
        return $rows[0] ?? null;
    }

    public static function read(int $post,string $provider,string $field): array {
        if (!self::accepts($provider,$field)) throw new \DomainException('hseo_provider');
        if ($provider === 'Slim SEO') {
            $row = self::slim($post) ?? [];
            $values = array_key_exists($field,$row) ? [$row[$field]] : [];
        } else {
            $values = get_post_meta($post,self::KEYS[$provider][$field],false);
        }
        if (count($values) > 1 || ($values && !is_string($values[0]))) throw new \DomainException('hseo_value');
        return ['exists'=>!empty($values),'value'=>$values[0] ?? ''];
    }

    public static function slimWasEmpty(int $post): bool {
        return self::slim($post) === [];
    }

    public static function write(int $post,array $record,array $value,array $was): void {
        $provider = $record['provider'];
        $field = $record['field'];
        if (!self::accepts($provider,$field)) throw new \DomainException('hseo_provider');
        if ($provider === 'Slim SEO') {
            // Si rilegge l'array prima di ogni scrittura, anche al ripristino.
            // Le altre chiavi non entrano nella proposta né nella copia di sicurezza.
            $row = self::slim($post);
            $next = $row ?? [];
            if (array_key_exists($field,$next) !== $was['exists'] ||
                ($was['exists'] && $next[$field] !== $was['value'])) throw new \DomainException('hseo_stale');
            if ($value['exists']) $next[$field] = $value['value'];
            else unset($next[$field]);
            if ($row === null) {
                $saved = add_post_meta($post,'slim_seo',wp_slash($next),true);
            } elseif (!$next && empty($record['slimEmpty'])) {
                $saved = delete_post_meta($post,'slim_seo',wp_slash($row));
            } else {
                $saved = update_post_meta($post,'slim_seo',wp_slash($next),$row);
            }
        } else {
            $key = self::KEYS[$provider][$field];
            if (!$value['exists']) $saved = delete_post_meta($post,$key,wp_slash($was['value']));
            elseif (!$was['exists']) $saved = add_post_meta($post,$key,wp_slash($value['value']),true);
            else $saved = update_post_meta($post,$key,wp_slash($value['value']),$was['value']);
        }
        if (!$saved) throw new \DomainException('hseo_save');
    }
}
