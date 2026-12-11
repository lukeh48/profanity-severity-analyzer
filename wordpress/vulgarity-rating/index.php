<?php
/**
 * Serves the rating page on its own (the "Open rating page" link on the Plugins screen).
 * It is opened directly (not through WordPress's page system), so it loads WordPress first, to know
 * whether the Analyzer plugin is active and where the Analyzer's page lives.
 */
$root = dirname( __DIR__, 3 ) . '/wp-load.php';       // wp-content/plugins/vulgarity-rating -> the site root
if ( ! is_file( $root ) ) {
	http_response_code( 500 );
	exit( 'WordPress was not found.' );
}
require_once $root;

header( 'Content-Type: text/html; charset=utf-8' );
header( 'Cache-Control: no-cache, must-revalidate' );
if ( ! vr_analyzer_ready() ) {
	http_response_code( 503 );
	echo '<!DOCTYPE html><meta charset="utf-8"><title>Video Rating</title><body style="font-family:system-ui;background:#1A212B;color:#EEF1F4;padding:2rem"><p>Video Rating needs the Vulgarity Analyzer plugin to be installed and active.</p>';
	exit;
}
$html = vr_render_app();
if ( false === $html ) {
	http_response_code( 500 );
	exit( 'Missing app.html' );
}
echo $html;
