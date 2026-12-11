<?php
/**
 * site-skin.php — loads the site-wide dark skin (skin/skin.css and skin/skin.js) on every page of the
 * public site, and adds the on/off setting under Settings > Analyzer site skin.
 * It only ADDS a stylesheet and a script; no page content or other plugin is changed.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function va_skin_enabled() {
	if ( isset( $_GET['skin'] ) && 'off' === $_GET['skin'] ) return false;   // ?skin=off: compare without it (this visit only)
	return '0' !== get_option( 'va_skin', '1' );
}

add_action( 'wp_enqueue_scripts', function () {
	if ( ! va_skin_enabled() ) return;
	$main = dirname( __DIR__ ) . '/vulgarity-analyzer.php';
	$dir  = dirname( __DIR__ ) . '/skin/';
	// filemtime as the version, so a changed file is always downloaded fresh.
	wp_enqueue_style( 'va-skin', plugins_url( 'skin/skin.css', $main ), array(), (string) filemtime( $dir . 'skin.css' ) );
	wp_enqueue_script( 'va-skin', plugins_url( 'skin/skin.js', $main ), array(), (string) filemtime( $dir . 'skin.js' ), array( 'in_footer' => true, 'strategy' => 'defer' ) );
}, 20 );

// ----- the setting -----
add_action( 'admin_init', function () {
	register_setting( 'va_skin_group', 'va_skin', array(
		'type'              => 'string',
		'default'           => '1',
		'sanitize_callback' => function ( $v ) { return '1' === $v ? '1' : '0'; },
	) );
} );
add_action( 'admin_menu', function () {
	add_options_page( 'Analyzer site skin', 'Analyzer site skin', 'manage_options', 'va-skin', function () {
		if ( ! current_user_can( 'manage_options' ) ) return;
		echo '<div class="wrap"><h1>Analyzer site skin</h1>';
		echo '<form method="post" action="options.php">';
		settings_fields( 'va_skin_group' );
		echo '<input type="hidden" name="va_skin" value="0">';
		echo '<label><input type="checkbox" name="va_skin" value="1" ' . checked( va_skin_enabled_option(), true, false ) . '> Use the dark skin on the whole public site</label>';
		echo '<p class="description">Adds a dark look (the same colors as the Analyzer) and small animations to every page. Switch it off if a page looks wrong. '
			. 'To compare a single page, add <code>?skin=off</code> to its address.</p>';
		submit_button();
		echo '</form></div>';
	} );
} );
function va_skin_enabled_option() { return '0' !== get_option( 'va_skin', '1' ); }
