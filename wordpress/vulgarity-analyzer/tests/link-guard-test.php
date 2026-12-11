<?php
// Run: php tests/link-guard-test.php
define( 'ABSPATH', __DIR__ );
require __DIR__ . '/../includes/link-guard.php';
$pass = 0; $fail = 0;
function t( $name, $cond ) { global $pass, $fail; if ( $cond ) { $pass++; echo "ok - $name\n"; } else { $fail++; echo "FAIL - $name\n"; } }
$pub  = function () { return array( '93.184.216.34' ); };
$priv = function () { return array( '10.1.2.3' ); };
$mixed = function () { return array( '93.184.216.34', '127.0.0.1' ); };
$none = function () { return array(); };

t( 'public mp4 ok', va_check_link( 'https://example.com/a/clip.mp4', $pub )['ok'] );
t( 'filename taken from link', va_check_link( 'https://example.com/a/My%20clip.MP4?x=1', $pub )['filename'] === 'My clip.MP4' );
t( 'webm over http ok', va_check_link( 'http://example.com/v.webm', $pub )['ok'] );
foreach ( array( '127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '100.104.49.87', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1' ) as $ip ) {
	t( "blocks $ip", ! va_ip_is_public( $ip ) );
}
foreach ( array( '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111' ) as $ip ) t( "allows $ip", va_ip_is_public( $ip ) );
t( 'blocks http://127.0.0.1/a.mp4', ! va_check_link( 'http://127.0.0.1/a.mp4' )['ok'] );
t( 'blocks tailnet ip literal', ! va_check_link( 'http://100.104.49.87/a.mp4' )['ok'] );
t( 'blocks localhost', ! va_check_link( 'http://localhost/a.mp4', $pub )['ok'] );
t( 'blocks host resolving to private', ! va_check_link( 'http://evil.example/a.mp4', $priv )['ok'] );
t( 'blocks host with ANY private address', ! va_check_link( 'http://evil.example/a.mp4', $mixed )['ok'] );
t( 'unknown host', ! va_check_link( 'http://nope.example/a.mp4', $none )['ok'] );
t( 'blocks ftp', ! va_check_link( 'ftp://example.com/a.mp4', $pub )['ok'] );
t( 'blocks file://', ! va_check_link( 'file:///etc/passwd', $pub )['ok'] );
t( 'blocks credentials', ! va_check_link( 'http://user:pw@example.com/a.mp4', $pub )['ok'] );
t( 'blocks odd port', ! va_check_link( 'http://example.com:8080/a.mp4', $pub )['ok'] );
t( 'allows port 443', va_check_link( 'https://example.com:443/a.mp4', $pub )['ok'] );
t( 'youtube page rejected', ! va_check_link( 'https://www.youtube.com/watch?v=abc', $pub )['ok'] );
t( 'message names the site', strpos( va_check_link( 'https://www.history.com/videos/x', $pub )['error'], 'Links from history.com aren\'t supported' ) !== false );
t( 'message strips odd characters from the host', strpos( va_check_link( 'https://we!rd.example/a', $pub )['error'], 'Links from werd.example' ) !== false );
t( 'wrong extension rejected', ! va_check_link( 'https://example.com/a.exe', $pub )['ok'] );
t( 'empty rejected', ! va_check_link( '', $pub )['ok'] );
t( 'garbage rejected', ! va_check_link( 'not a url', $pub )['ok'] );
echo "\n$pass passed, $fail failed\n"; exit( $fail ? 1 : 0 );
