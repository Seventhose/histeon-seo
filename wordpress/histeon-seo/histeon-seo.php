<?php
/**
 * Plugin Name: Histeon SEO
 * Description: Riceve le proposte di Histeon SEO e permette di verificarle, applicarle e annullarle dal pannello di WordPress.
 * Version: 0.2.0
 * Requires at least: 6.5
 * Requires PHP: 8.1
 * Author: Histeon
 * License: GPL-3.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-3.0.html
 * Text Domain: histeon-seo
 * Update URI: false
 */

namespace HisteonSeo;

defined('ABSPATH') || exit;

const FILE = __FILE__;
const VERSION = '0.2.0';
require_once __DIR__ . '/gestori.php';
require_once __DIR__ . '/ponte.php';
require_once __DIR__ . '/correzioni.php';
require_once __DIR__ . '/admin.php';

add_action('rest_api_init', [Ponte::class,'routes']);
add_action('admin_menu', [Admin::class,'menu']);
add_action('admin_post_hseo_azione', [Admin::class,'submit']);
add_filter('pre_get_document_title', [Correzioni::class,'title'], 60);
add_action('wp_head', [Correzioni::class,'description'], 2);
register_deactivation_hook(__FILE__, [Ponte::class,'revoke']);
