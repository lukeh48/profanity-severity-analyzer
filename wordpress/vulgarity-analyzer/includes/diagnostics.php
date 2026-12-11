<?php
/**
 * diagnostics.php — a page under Tools > Analyzer link check (administrators only).
 * It reports what this server allows, so the team can decide whether YouTube-style links
 * are possible. It only READS information; it changes nothing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action( 'admin_menu', function () {
	add_management_page( 'Analyzer link check', 'Analyzer link check', 'manage_options', 'va-link-check', 'va_render_diagnostics' );
} );

function va_program_path( $name ) {
	$disabled = array_map( 'trim', explode( ',', (string) ini_get( 'disable_functions' ) ) );
	if ( ! function_exists( 'shell_exec' ) || in_array( 'shell_exec', $disabled, true ) ) return null;
	$out = trim( (string) @shell_exec( 'command -v ' . escapeshellarg( $name ) . ' 2>/dev/null' ) );
	return $out !== '' ? $out : '';
}

function va_render_diagnostics() {
	if ( ! current_user_can( 'manage_options' ) ) return;

	$rows = array();
	$ffmpeg = va_program_path( 'ffmpeg' );
	$ytdlp  = va_program_path( 'yt-dlp' );
	$rows[] = array( 'PHP can run programs (needed for yt-dlp)', $ffmpeg === null ? 'No (shell_exec is disabled)' : 'Yes', $ffmpeg !== null );
	$rows[] = array( 'ffmpeg installed', $ffmpeg ? $ffmpeg : ( $ffmpeg === null ? 'Unknown' : 'Not found' ), (bool) $ffmpeg );
	$rows[] = array( 'yt-dlp installed (needed for YouTube-style links)', $ytdlp ? $ytdlp : ( $ytdlp === null ? 'Unknown' : 'Not found' ), (bool) $ytdlp );

	$out = wp_remote_head( 'https://example.com/', array( 'timeout' => 10 ) );
	$rows[] = array( 'Server can reach the public internet', is_wp_error( $out ) ? 'No: ' . $out->get_error_message() : 'Yes (HTTP ' . wp_remote_retrieve_response_code( $out ) . ')', ! is_wp_error( $out ) );

	$loop = wp_remote_get( rest_url( 'rater/v1/jobs/' . str_repeat( '0', 32 ) ), array( 'timeout' => 10 ) );
	$loop_ok = ! is_wp_error( $loop ) && wp_remote_retrieve_response_code( $loop ) === 404;
	$rows[] = array( 'Server can call its own Video Rater endpoints (needed for link import)', is_wp_error( $loop ) ? 'No: ' . $loop->get_error_message() : 'HTTP ' . wp_remote_retrieve_response_code( $loop ) . ( $loop_ok ? ' (expected 404)' : ' (expected 404)' ), $loop_ok );

	$mem = ini_get( 'memory_limit' );
	$rows[] = array( 'PHP memory limit (link import uses about 4 MB x 3 per step)', $mem, true );
	$rows[] = array( 'PHP max execution time', ini_get( 'max_execution_time' ) . ' s', true );
	$rows[] = array( 'Link import endpoint registered', rest_url( 'vulgarity/v1/import' ), true );

	echo '<div class="wrap"><h1>Analyzer link check</h1>';
	echo '<p>Direct video links (…/clip.mp4) need the rows marked <b>OK</b> for the internet and the Video Rater. YouTube-style links additionally need yt-dlp and ffmpeg and the ability to run programs.</p>';
	echo '<table class="widefat striped" style="max-width:900px"><thead><tr><th>Check</th><th>Result</th><th>Status</th></tr></thead><tbody>';
	foreach ( $rows as $r ) {
		printf( '<tr><td>%s</td><td><code>%s</code></td><td>%s</td></tr>', esc_html( $r[0] ), esc_html( $r[1] ), $r[2] ? '<b>OK</b>' : '<b>Not available</b>' );
	}
	echo '</tbody></table>';
	va_ytdlp_render_section();
	va_limits_render_section();
	echo '</div>';
}
