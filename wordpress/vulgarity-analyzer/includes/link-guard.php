<?php
/**
 * link-guard.php — decides whether a pasted link is safe and sensible to download.
 * Pure PHP, no WordPress needed, so it can be tested on its own (see tests/link-guard-test.php).
 *
 * Why this matters: "download this URL" runs on OUR SERVER. Without checks, someone could
 * paste an address like http://127.0.0.1/... or a private address on the school network
 * and use the server to poke at things they can't reach themselves.
 */

if ( ! defined( 'VA_ALLOWED_EXTENSIONS' ) ) {
	// Same list the Video Rater accepts.
	define( 'VA_ALLOWED_EXTENSIONS', 'mp4,mov,m4v,webm,mkv,avi,mpg,mpeg,wmv,flv,3gp,ts' );
}

/** True only for addresses on the public internet. */
function va_ip_is_public( $ip ) {
	// An IPv4 address written inside IPv6 (::ffff:10.0.0.1) is judged as the IPv4 address.
	if ( preg_match( '/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i', $ip, $m ) ) {
		$ip = $m[1];
	}
	if ( filter_var( $ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE ) === false ) {
		return false;
	}
	if ( filter_var( $ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 ) !== false ) {
		$n = ip2long( $ip );
		// 100.64.0.0/10 is Tailscale's range, and 169.254.0.0/16 is "link-local" (cloud metadata etc.).
		if ( ( $n & 0xFFC00000 ) === ip2long( '100.64.0.0' ) ) return false;
		if ( ( $n & 0xFFFF0000 ) === ip2long( '169.254.0.0' ) ) return false;
	}
	return true;
}

/** The file name from the end of the link's path, or '' if there isn't a usable one. */
function va_filename_from_url( $url ) {
	$path = parse_url( $url, PHP_URL_PATH );
	if ( ! is_string( $path ) ) return '';
	$name = rawurldecode( basename( $path ) );
	// keep letters, digits, space and . _ - only (so the name is safe to store and show)
	$name = preg_replace( '/[^\p{L}\p{N} ._-]+/u', '', $name );
	return trim( $name );
}

/**
 * Checks a link. Returns ['ok' => true, 'filename' => 'clip.mp4']
 * or ['ok' => false, 'error' => 'what to tell the person'].
 * $resolver turns a host name into a list of IP addresses (replaceable for tests).
 * $require_ext = false is used for redirect targets, which often have no file name.
 */
function va_check_link( $url, $resolver = null, $require_ext = true ) {
	$url = trim( (string) $url );
	if ( $url === '' || strlen( $url ) > 2000 ) return array( 'ok' => false, 'error' => 'That link is empty or too long.' );

	$p = parse_url( $url );
	if ( ! $p || empty( $p['host'] ) || empty( $p['scheme'] ) ) return array( 'ok' => false, 'error' => 'That doesn\'t look like a web link.' );
	if ( ! in_array( strtolower( $p['scheme'] ), array( 'http', 'https' ), true ) ) return array( 'ok' => false, 'error' => 'Only http and https links work.' );
	if ( isset( $p['user'] ) || isset( $p['pass'] ) ) return array( 'ok' => false, 'error' => 'Links with a user name or password in them aren\'t allowed.' );
	if ( isset( $p['port'] ) && ! in_array( (int) $p['port'], array( 80, 443 ), true ) ) return array( 'ok' => false, 'error' => 'Only the standard web ports (80 and 443) are allowed.' );

	$host = trim( $p['host'], '[]' );
	if ( strtolower( $host ) === 'localhost' || substr( strtolower( $host ), -6 ) === '.local' ) return array( 'ok' => false, 'error' => 'That address isn\'t reachable from the public internet.' );

	if ( filter_var( $host, FILTER_VALIDATE_IP ) !== false ) {
		$ips = array( $host );
	} else {
		$ips = $resolver ? call_user_func( $resolver, $host ) : va_resolve_host( $host );
	}
	if ( empty( $ips ) ) return array( 'ok' => false, 'error' => 'Couldn\'t find that website.' );
	foreach ( $ips as $ip ) {
		if ( ! va_ip_is_public( $ip ) ) return array( 'ok' => false, 'error' => 'That address isn\'t reachable from the public internet.' );
	}

	$filename = va_filename_from_url( $url );
	if ( ! $require_ext ) return array( 'ok' => true, 'filename' => $filename );
	$ext      = strtolower( pathinfo( $filename, PATHINFO_EXTENSION ) );
	if ( ! in_array( $ext, explode( ',', VA_ALLOWED_EXTENSIONS ), true ) ) {
		// Not a direct video file and not an allowed site: name the site so the message makes sense.
		$shown = substr( preg_replace( '/[^a-z0-9.-]/i', '', preg_replace( '/^www\./i', '', $host ) ), 0, 60 );
		return array( 'ok' => false, 'error' => 'Links from ' . ( $shown !== '' ? $shown : 'that site' ) . ' aren\'t supported. Download the video and upload the file instead.' );
	}
	return array( 'ok' => true, 'filename' => $filename );
}

function va_resolve_host( $host ) {
	$v4 = @gethostbynamel( $host );
	$ips = $v4 ? $v4 : array();
	if ( function_exists( 'dns_get_record' ) ) {
		$v6 = @dns_get_record( $host, DNS_AAAA );
		if ( $v6 ) foreach ( $v6 as $r ) if ( ! empty( $r['ipv6'] ) ) $ips[] = $r['ipv6'];
	}
	return $ips;
}
