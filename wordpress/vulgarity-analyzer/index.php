<?php
/**
 * Serves the analyzer page on its own (the "Open analyzer" link on the Plugins screen).
 * The work is done by va_render_app() in includes/render-app.php.
 */
require __DIR__ . '/includes/render-app.php';

$html = va_render_app();
if ( false === $html ) {
	http_response_code( 500 );
	exit( 'Missing app.html' );
}

// The page itself must always be re-checked; that is what keeps the versions fresh.
header( 'Content-Type: text/html; charset=utf-8' );
header( 'Cache-Control: no-cache, must-revalidate' );
echo $html;
