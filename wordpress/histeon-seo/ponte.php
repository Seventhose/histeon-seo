<?php
namespace HisteonSeo;

defined('ABSPATH') || exit;

final class Ponte {
    public static function routes(): void {
        register_rest_route('histeon-seo/v1', '/ponte', [
            'methods' => 'POST',
            'callback' => [self::class,'receive'],
            'permission_callback' => [self::class,'allowed'],
        ]);
    }

    private static function binary(string $value): string {
        if (!preg_match('/^[a-zA-Z0-9_-]+$/D', $value)) return '';
        $decoded = base64_decode(strtr($value,'-_','+/'), true);
        return is_string($decoded) ? $decoded : '';
    }

    public static function publicKey(string $code): string {
        if (!preg_match('/^HSEO1\.[a-zA-Z0-9_-]{43}$/D', $code)) return '';
        $key = self::binary(substr($code,6));
        return strlen($key) === 32 ? $key : '';
    }

    public static function fingerprint(string $code): string {
        $digest = substr(hash('sha256', self::publicKey($code)),0,20);
        return implode(' ', str_split(strtoupper($digest),4));
    }

    public static function revoke(): void {
        delete_option('hseo_chiave');
    }

    public static function authorizedSite(): bool {
        $site = wp_parse_url(home_url('/'));
        return isset($site['host']) && (($site['scheme'] ?? '') === 'https' ||
            in_array($site['host'], ['127.0.0.1','localhost','[::1]'], true));
    }

    private static function decode(\WP_REST_Request $request): ?array {
        if (!function_exists('sodium_crypto_sign_verify_detached') || !self::authorizedSite() ||
            !$request->is_json_content_type() || strlen($request->get_body()) > 18000) return null;
        $key = self::publicKey((string)get_option('hseo_chiave',''));
        if ($key === '') return null;
        $raw = $request->get_json_params();
        if (!is_array($raw) || !is_string($raw['signature'] ?? null) || !is_string($raw['packet'] ?? null)) return null;
        $signature = self::binary($raw['signature']);
        if (strlen($signature) !== 64 || !sodium_crypto_sign_verify_detached($signature,'HSEO1.' . $raw['packet'],$key)) return null;
        try {
            $data = json_decode(self::binary($raw['packet']),true,8,JSON_THROW_ON_ERROR);
        } catch (\JsonException $error) { return null; }
        if (!is_array($data) || ($data['v'] ?? null) !== 1 || ($data['site'] ?? '') !== home_url('/') ||
            !is_int($data['time'] ?? null) || abs(time() - $data['time']) > 180 ||
            !is_string($data['id'] ?? null) || !wp_is_uuid($data['id'],4) ||
            !in_array($data['action'] ?? '', ['stato','proponi'], true)) return null;
        return $data;
    }

    public static function allowed(\WP_REST_Request $request) {
        return self::decode($request) !== null ? true :
            new \WP_Error('hseo_auth','Collegamento non autorizzato.',['status'=>403]);
    }

    public static function queue(): array {
        $rows = get_option('hseo_coda',[]);
        return is_array($rows) ? $rows : [];
    }

    public static function save(array $queue): void {
        if (!update_option('hseo_coda',$queue,false) && self::queue() !== $queue) {
            throw new \DomainException('hseo_save');
        }
    }

    public static function locked(callable $work) {
        // Il vincolo termina anche se la connessione SQL cade prima del rilascio.
        // add_option può aggiornare il valore in caso di due INSERT simultanei.
        global $wpdb;
        $name = 'hseo_' . substr(hash('sha256',DB_NAME . '/' . $wpdb->options),0,40);
        if ((int)$wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 0)',$name)) !== 1) {
            throw new \DomainException('hseo_busy');
        }
        try {
            wp_cache_delete('hseo_coda','options');
            wp_cache_delete('hseo_chiave','options');
            wp_cache_delete('hseo_gestore','options');
            return $work();
        } finally {
            $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)',$name));
        }
    }

    public static function canApply(array $record): bool {
        if (($record['origin'] ?? '') === 'local') return current_user_can('manage_options');
        $code = (string)get_option('hseo_chiave','');
        return $code !== '' && hash_equals($record['device'],hash('sha256',$code));
    }

    // Il chiamante ha già ottenuto il blocco e verificato la firma o il modulo.
    public static function enqueue(array $records,bool $local = false): void {
        $queue = self::queue();
        $active = 0;
        foreach ($queue as $key=>$row) {
            if ($row['state'] === 'pending') $active++;
            if (in_array($row['state'],['reverted','discarded'],true) && $row['updated'] < time()-30*DAY_IN_SECONDS) unset($queue[$key]);
        }
        if ($active+count($records) > 50 || count($queue)+count($records) > 500) throw new \DomainException('hseo_busy');
        foreach ($records as $id=>$record) {
            if (isset($queue[$id])) throw new \DomainException('hseo_same');
            foreach ($queue as $existing) {
                if ($existing['state'] === 'pending' && $existing['post'] === $record['post'] &&
                    $existing['field'] === $record['field'] && $existing['provider'] === $record['provider'] &&
                    $existing['old'] === $record['old'] && $existing['after'] === $record['after']) throw new \DomainException('hseo_same');
            }
            $queue[$id] = ['state'=>'pending','created'=>time(),'updated'=>time(),
                'origin'=>$local ? 'local' : 'device',
                'device'=>$local ? '' : hash('sha256',(string)get_option('hseo_chiave'))] + $record;
        }
        self::save($queue);
    }

    public static function receive(\WP_REST_Request $request) {
        try {
            $data = self::decode($request);
            if (!$data) throw new \DomainException('hseo_auth');
            $info = [];
            if ($data['action'] === 'proponi') {
                $info = self::locked(static function() use ($request) {
                    $data = self::decode($request);
                    if (!$data) throw new \DomainException('hseo_auth');
                    $id = $data['id'];
                    $queue = self::queue();
                    if (isset($queue[$id])) {
                        return ['id'=>$id, 'state'=>$queue[$id]['state']];
                    }
                    if (!is_array($data['change'] ?? null)) throw new \DomainException('hseo_value');
                    self::enqueue([$id=>Correzioni::prepare($data['change'])]);
                    return ['id'=>$id,'state'=>'pending'];
                });
            }
            $counts = array_count_values(array_column(self::queue(),'state'));
            $out = new \WP_REST_Response($info + Gestori::info() + [
                'v'=>1,'connected'=>true,'site'=>home_url('/'),
                'pending'=>$counts['pending'] ?? 0,'applied'=>$counts['applied'] ?? 0,
            ]);
            $out->header('Cache-Control','private, no-store');
            return $out;
        } catch (\DomainException $error) {
            $code = $error->getMessage();
            return new \WP_Error($code, 'Proposta non accettata.', ['status'=>$code === 'hseo_auth' ? 403 : 409]);
        }
    }
}
