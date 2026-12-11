<?php
/**
 * render-app.php — builds the rating page's HTML.
 * Like the Analyzer's, every stylesheet and script address ends in ?v=<fingerprint of the file>, so a changed file is
 * downloaded fresh and an unchanged one is reused. An "import map" does the same for modules that other modules import.
 * It also covers the Analyzer's own JavaScript files, which this page reuses (see js/analyzer.js).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// The Analyzer plugin's folder name and main file (it has to be installed as wp-content/plugins/vulgarity-analyzer).
function vr_analyzer_dir() {
	return dirname( __DIR__, 2 ) . '/vulgarity-analyzer';
}
function vr_analyzer_main() {
	return vr_analyzer_dir() . '/vulgarity-analyzer.php';
}

// True when the Analyzer is installed AND switched on (its code has been loaded).
function vr_analyzer_ready() {
	return function_exists( 'va_render_app' ) && is_file( vr_analyzer_dir() . '/js/stats.js' );
}

function vr_missing_analyzer_notice() {
	$text = current_user_can( 'activate_plugins' )
		? 'Video Rating needs the Vulgarity Analyzer plugin. Install and activate it, then reload this page.'
		: 'This page is temporarily unavailable.';
	return '<p class="vr-notice" style="padding:1rem;border:1px solid #888;border-radius:8px">' . esc_html( $text ) . '</p>';
}

/**
 * Where the full Analyzer view lives, for the "Open full analysis" links: the first published page that has an
 * Analyzer shortcode (the full-page one is preferred), else the plugin's own page. Sites can override it with
 *   add_filter( 'vr_analyzer_url', fn() => 'https://example.com/analyzer/' );
 */
function vr_analyzer_page_url() {
	global $wpdb;
	$url = '';
	if ( isset( $wpdb ) ) {
		$id = $wpdb->get_var(
			"SELECT ID FROM {$wpdb->posts}
			 WHERE post_status = 'publish' AND post_password = '' AND post_type IN ('page','post')
			   AND ( post_content LIKE '%[vulgarity_analyzer%' OR post_content LIKE '%[vulgarity-analyzer%' )
			 ORDER BY ( post_content LIKE '%[vulgarity_analyzer_fullpage%' ) DESC, ID ASC LIMIT 1"
		);
		if ( $id ) $url = get_permalink( (int) $id );
	}
	if ( ! $url && vr_analyzer_ready() ) $url = plugins_url( 'index.php', vr_analyzer_main() );
	return (string) apply_filters( 'vr_analyzer_url', $url );
}

// Short fingerprint of a file's contents ("0" if the file is missing).
function vr_version( $path ) {
	return is_file( $path ) ? substr( md5_file( $path ), 0, 10 ) : '0';
}

// $site_home: if given, a "Site home" link is added at the top (the theme's menu isn't there).
function vr_render_app( $site_home = '' ) {
	$dir  = dirname( __DIR__ );
	$base = plugin_dir_url( $dir . '/vulgarity-rating.php' );
	$html = file_get_contents( $dir . '/app.html' );
	if ( false === $html ) return false;

	$html = str_replace(
		array( 'href="css/styles.css"', 'src="js/app.js"' ),
		array(
			'href="' . $base . 'css/styles.css?v=' . vr_version( $dir . '/css/styles.css' ) . '"',
			'src="' . $base . 'js/app.js?v=' . vr_version( $dir . '/js/app.js' ) . '"',
		),
		$html
	);

	// Import map: this plugin's modules and the Analyzer's, each at its versioned address.
	$imports = array();
	$folders = array( array( $dir, $base ) );
	if ( vr_analyzer_ready() ) $folders[] = array( vr_analyzer_dir(), plugin_dir_url( vr_analyzer_main() ) );
	foreach ( $folders as list( $path, $url ) ) {
		foreach ( glob( $path . '/js/*.js' ) as $file ) {
			$key = $url . 'js/' . basename( $file );
			$imports[ $key ] = $key . '?v=' . vr_version( $file );
		}
	}
	$flags = JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP;
	$head  = '<script type="importmap">' . wp_json_encode( array( 'imports' => $imports ), $flags ) . '</script>' . "\n"
	       . '<script type="application/json" id="vr-config">' . wp_json_encode( array( 'analyzerUrl' => vr_analyzer_page_url() ), $flags ) . '</script>' . "\n";
	$html = str_replace( '<!--config-->', $head, $html );

	$link = $site_home === '' ? '' : '<a class="site-link" href="' . esc_url( $site_home ) . '">&larr; Site home</a>';
	return str_replace( '<!--site-links-->', $link, $html );
}
