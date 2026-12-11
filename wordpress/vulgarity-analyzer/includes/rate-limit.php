<?php
/**
 * rate-limit.php — the "link imports per hour" limit, and the Tools-page controls for it.
 *
 * Every link import makes the server download a video, so each visitor address may only start a few
 * per hour (see va_rest_import_start in link-import.php). While you are TESTING you can hit that limit
 * quickly. This file lets an administrator (1) change the number and (2) reset everybody's counters.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Keep a typed-in limit sensible: a whole number from 1 to 1000. Anything else becomes the default. */
function va_clamp_import_limit( $value, $default = 10 ) {
	if ( ! is_numeric( $value ) ) return (int) $default;
	return max( 1, min( 1000, (int) $value ) );
}

/** How many link imports one visitor may start per hour (Tools page setting; VA_IMPORTS_PER_HOUR is the default). */
function va_imports_per_hour() {
	return va_clamp_import_limit( get_option( 'va_imports_per_hour', VA_IMPORTS_PER_HOUR ), VA_IMPORTS_PER_HOUR );
}

/** Forget every visitor's import count. Returns how many counters were cleared. */
function va_reset_import_counters() {
	global $wpdb;
	$like  = $wpdb->esc_like( '_transient_va_rl_' ) . '%';
	$count = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->options} WHERE option_name LIKE %s", $like ) );
	$wpdb->query( $wpdb->prepare(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
		$like, $wpdb->esc_like( '_transient_timeout_va_rl_' ) . '%'
	) );
	// The administrator's own counter too (this also covers sites that keep transients in an object cache).
	$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? $_SERVER['REMOTE_ADDR'] : 'unknown';
	delete_transient( 'va_rl_' . md5( $ip ) );
	return $count;
}

// ----- buttons on the Tools page (administrators only, protected by a nonce) -----
add_action( 'admin_post_va_limit_save', function () {
	if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Not allowed.' );
	check_admin_referer( 'va_limits' );
	$n = va_clamp_import_limit( isset( $_POST['va_limit'] ) ? wp_unslash( $_POST['va_limit'] ) : '', VA_IMPORTS_PER_HOUR );
	update_option( 'va_imports_per_hour', $n, false );
	va_limits_done( "Link imports are now limited to $n per visitor per hour." );
} );
add_action( 'admin_post_va_limit_reset', function () {
	if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Not allowed.' );
	check_admin_referer( 'va_limits' );
	$cleared = va_reset_import_counters();
	va_limits_done( $cleared > 0 ? "Reset the import counters ($cleared visitor" . ( $cleared === 1 ? '' : 's' ) . ')' . '.' : 'Reset done. No counters were stored.' );
} );

function va_limits_done( $message ) {
	set_transient( 'va_limits_msg_' . get_current_user_id(), $message, MINUTE_IN_SECONDS );
	wp_safe_redirect( admin_url( 'tools.php?page=va-link-check' ) );
	exit;
}

/** The "Link import limit" section, shown on the Tools page. */
function va_limits_render_section() {
	$msg = get_transient( 'va_limits_msg_' . get_current_user_id() );
	delete_transient( 'va_limits_msg_' . get_current_user_id() );
	$action = esc_url( admin_url( 'admin-post.php' ) );

	echo '<h2 style="margin-top:2rem">Link import limit</h2>';
	echo '<p>Each visitor address may start this many link imports per hour. The limit protects the server, because every link import downloads a video. '
		. 'Raise it while you are testing, then set it back to ' . (int) VA_IMPORTS_PER_HOUR . ' before the site is public. Uploading a file is not limited.</p>';
	if ( $msg ) printf( '<div class="notice notice-success inline"><p><b>%s</b></p></div>', esc_html( $msg ) );

	echo '<form method="post" action="' . $action . '" style="margin:1rem 0">';
	echo '<input type="hidden" name="action" value="va_limit_save">';
	wp_nonce_field( 'va_limits', '_wpnonce', false );
	printf( '<label for="va_limit">Imports per visitor per hour: </label><input type="number" id="va_limit" name="va_limit" min="1" max="1000" value="%d" style="width:6em"> ', va_imports_per_hour() );
	echo '<button class="button button-primary" type="submit">Save limit</button></form>';

	echo '<form method="post" action="' . $action . '">';
	echo '<input type="hidden" name="action" value="va_limit_reset">';
	wp_nonce_field( 'va_limits', '_wpnonce', false );
	echo '<button class="button" type="submit">Reset import counters</button> ';
	echo '<span class="description">Clears everyone\'s count right now, so the next import is allowed.</span></form>';
}
