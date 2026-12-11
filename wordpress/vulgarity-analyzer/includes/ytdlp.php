<?php
/**
 * ytdlp.php — helpers for the YouTube FEASIBILITY TEST (Tools > Analyzer link check).
 * Nothing here is used by the analyzer page yet. It only lets an administrator find out
 * whether this server can install yt-dlp and download a short clip.
 * The pure helpers (no WordPress needed) are tested in tests/ytdlp-test.php.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'VA_YTDLP_FILE', 'yt-dlp_linux' );
define( 'VA_YTDLP_BASE', 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/' );

/** Finds the hash for $file in the text of a SHA2-256SUMS file ("<64 hex>  <name>"). Returns '' if absent. */
function va_parse_sha_line( $sums, $file ) {
	foreach ( preg_split( '/\r?\n/', (string) $sums ) as $line ) {
		if ( preg_match( '/^([0-9a-f]{64})\s+\*?(\S+)$/i', trim( $line ), $m ) && $m[2] === $file ) {
			return strtolower( $m[1] );
		}
	}
	return '';
}

/** The shell command that downloads the first few seconds of one video, with all output captured. */
function va_ytdlp_test_command( $binary, $url, $outdir, $seconds = 5, $timeout = 50, $extra = '' ) {
	return sprintf(
		'timeout %d %s --no-playlist --no-warnings %s --max-filesize 100M -f %s --download-sections %s -o %s %s 2>&1',
		(int) $timeout,
		escapeshellarg( $binary ),
		$extra,
		escapeshellarg( 'wv*[ext=mp4]+wa/wv*+wa/w/b' ),
		escapeshellarg( '*0-' . (int) $seconds ),
		escapeshellarg( rtrim( $outdir, '/' ) . '/test-%(id)s.%(ext)s' ),
		escapeshellarg( $url )
	);
}

/** The flags that tell yt-dlp which JavaScript runtime to use ('' if there is none). $found maps names to paths. */
function va_js_runtime_flags( $found ) {
	foreach ( array( 'deno', 'node', 'bun' ) as $name ) {
		if ( ! empty( $found[ $name ] ) ) {
			// --remote-components lets yt-dlp fetch its small YouTube solver script from GitHub.
			return '--js-runtimes ' . escapeshellarg( $name . ':' . $found[ $name ] ) . ' --remote-components ejs:github';
		}
	}
	return '';
}

/** Looks for each JavaScript runtime: our own copy first, then the server's. Returns name => path. */
function va_find_js_runtimes() {
	$found = array();
	$own   = va_ytdlp_dir() . '/deno';
	if ( is_executable( $own ) ) $found['deno'] = $own;
	foreach ( array( 'deno', 'node', 'bun' ) as $name ) {
		if ( isset( $found[ $name ] ) ) continue;
		$path = trim( (string) @shell_exec( 'command -v ' . escapeshellarg( $name ) . ' 2>/dev/null' ) );
		if ( $path !== '' ) $found[ $name ] = $path;
	}
	return $found;
}

/**
 * Turns any YouTube address into ONE canonical watch link, or '' if it isn't a single YouTube video.
 * Only these hosts are accepted, and the link we hand to yt-dlp is rebuilt from the 11-character video id,
 * so nothing else from the pasted text (playlists, other sites, odd options) ever reaches the program.
 */
function va_parse_youtube( $url ) {
	$p = parse_url( trim( (string) $url ) );
	if ( ! $p || empty( $p['host'] ) || empty( $p['scheme'] ) || ! in_array( strtolower( $p['scheme'] ), array( 'http', 'https' ), true ) ) return '';
	if ( isset( $p['user'] ) || isset( $p['pass'] ) ) return '';
	$host = strtolower( $p['host'] );
	$path = isset( $p['path'] ) ? $p['path'] : '';
	$id   = '';
	if ( $host === 'youtu.be' ) {
		if ( preg_match( '#^/([A-Za-z0-9_-]{11})/?$#', $path, $m ) ) $id = $m[1];
	} elseif ( in_array( $host, array( 'youtube.com', 'www.youtube.com', 'm.youtube.com' ), true ) ) {
		if ( $path === '/watch' ) {
			parse_str( isset( $p['query'] ) ? $p['query'] : '', $q );
			if ( isset( $q['v'] ) && is_string( $q['v'] ) && preg_match( '/^[A-Za-z0-9_-]{11}$/', $q['v'] ) ) $id = $q['v'];
		} elseif ( preg_match( '#^/(?:shorts|embed|live)/([A-Za-z0-9_-]{11})/?$#', $path, $m ) ) {
			$id = $m[1];
		}
	}
	return $id === '' ? '' : 'https://www.youtube.com/watch?v=' . $id;
}

/**
 * Other sites we've tested and allow, beyond YouTube. Add a site here ONLY after it passes the
 * test on the Tools page. These links are passed to yt-dlp as pasted (minus the #fragment), but
 * with its generic "scrape any page" mode switched off, so only the site's own code runs.
 */
if ( ! defined( 'VA_SITE_HOSTS' ) ) {
	define( 'VA_SITE_HOSTS', 'espn.com,www.espn.com' );
}

/** Every allowed non-YouTube host: the built-in list plus any that passed the Tools-page test. */
function va_allowed_site_hosts() {
	$hosts = explode( ',', VA_SITE_HOSTS );
	if ( function_exists( 'get_option' ) ) {
		$saved = get_option( 'va_site_hosts', array() );
		if ( is_array( $saved ) ) $hosts = array_merge( $hosts, $saved );
	}
	return array_values( array_unique( array_map( 'strtolower', $hosts ) ) );
}

/** True if $host looks like an ordinary domain name (not an IP address, not odd characters). */
function va_is_plain_domain( $host ) {
	return (bool) preg_match( '/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i', (string) $host );
}

/** Returns the cleaned link if it is on an allowed site, else ''. */
function va_parse_site_link( $url ) {
	$url = trim( (string) $url );
	if ( $url === '' || strlen( $url ) > 500 ) return '';
	$p = parse_url( $url );
	if ( ! $p || empty( $p['host'] ) || empty( $p['scheme'] ) || ! in_array( strtolower( $p['scheme'] ), array( 'http', 'https' ), true ) ) return '';
	if ( isset( $p['user'] ) || isset( $p['pass'] ) ) return '';
	if ( isset( $p['port'] ) && ! in_array( (int) $p['port'], array( 80, 443 ), true ) ) return '';
	if ( ! in_array( strtolower( $p['host'] ), va_allowed_site_hosts(), true ) ) return '';
	return preg_replace( '/#.*$/', '', $url );
}

/** The newest "NN.N%" figure in yt-dlp's progress output, or null. */
function va_progress_from_log( $log ) {
	if ( preg_match_all( '/\[download\]\s+([0-9]+(?:\.[0-9]+)?)%/', (string) $log, $m ) && $m[1] ) {
		return (float) end( $m[1] );
	}
	return null;
}

/** The last "ERROR:" line of yt-dlp's output (shortened), for telling the person why it failed. */
function va_last_error_line( $log ) {
	$found = '';
	foreach ( preg_split( '/\r?\n/', (string) $log ) as $line ) {
		if ( strpos( $line, 'ERROR:' ) === 0 ) $found = $line;
	}
	return substr( preg_replace( '/^ERROR:\s*(\[[^\]]*\]\s*)?/', '', $found ), 0, 200 );
}

/**
 * The command that runs in the background: downloads one video (480p at most, 60 minutes at most,
 * 1 GB at most), writes progress to DIR/log, and writes yt-dlp's exit code to DIR/exit when finished.
 */
function va_youtube_download_command( $binary, $ffmpeg, $flags, $url, $dir, $extra = '' ) {
	$dir    = rtrim( $dir, '/' );
	$format = 'bv*[height<=480][ext=mp4]+ba[ext=m4a]/b[height<=480][ext=mp4]/bv*[height<=480]+ba/b[height<=480]/b';
	return sprintf(
		'timeout 1800 %s --no-playlist --no-warnings --no-colors --newline %s %s %s --max-filesize 1G --match-filter %s -f %s --merge-output-format mp4 -o %s %s > %s 2>&1; echo $? > %s',
		escapeshellarg( $binary ),
		$flags,
		$ffmpeg ? '--ffmpeg-location ' . escapeshellarg( $ffmpeg ) : '',
		$extra,
		escapeshellarg( 'duration<=3600' ),
		escapeshellarg( $format ),
		escapeshellarg( $dir . '/video.%(ext)s' ),
		escapeshellarg( $url ),
		escapeshellarg( $dir . '/log' ),
		escapeshellarg( $dir . '/exit' )
	);
}

/** The finished video file in a job folder (not logs or half-downloaded parts), or ''. */
function va_find_video( $dir ) {
	foreach ( (array) glob( rtrim( $dir, '/' ) . '/video.*' ) as $f ) {
		if ( is_file( $f ) && ! preg_match( '/\.(part|ytdl|temp|tmp)$/i', $f ) && ! preg_match( '/\.f\d+\./', $f ) && filesize( $f ) > 0 ) return $f;
	}
	return '';
}

/** Deletes a job folder (only plain files inside it). */
function va_remove_job_dir( $dir ) {
	if ( strpos( $dir, '/jobs/' ) === false ) return;     // never delete anything that isn't a job folder
	foreach ( (array) glob( rtrim( $dir, '/' ) . '/*' ) as $f ) if ( is_file( $f ) ) @unlink( $f );
	@rmdir( $dir );
}

/** Folder for the program: inside uploads (survives plugin updates), closed to web access. */
function va_ytdlp_dir() {
	$u = wp_upload_dir();
	return trailingslashit( $u['basedir'] ) . 'vulgarity-analyzer-bin';
}
function va_ytdlp_path() { return va_ytdlp_dir() . '/' . VA_YTDLP_FILE; }

/** Downloads yt-dlp and checks it against the official checksum file. Returns [ok, message]. */
function va_ytdlp_install() {
	$dir = va_ytdlp_dir();
	if ( ! wp_mkdir_p( $dir ) ) return array( false, 'Couldn\'t create ' . $dir );
	file_put_contents( $dir . '/.htaccess', "Require all denied\nDeny from all\n" );
	file_put_contents( $dir . '/index.html', '' );

	$sums = wp_remote_get( VA_YTDLP_BASE . 'SHA2-256SUMS', array( 'timeout' => 30 ) );
	if ( is_wp_error( $sums ) || wp_remote_retrieve_response_code( $sums ) !== 200 ) return array( false, 'Couldn\'t download the checksum file.' );
	$expected = va_parse_sha_line( wp_remote_retrieve_body( $sums ), VA_YTDLP_FILE );
	if ( $expected === '' ) return array( false, 'The checksum file has no entry for ' . VA_YTDLP_FILE . '.' );

	$tmp = $dir . '/download.tmp';
	$r   = wp_remote_get( VA_YTDLP_BASE . VA_YTDLP_FILE, array( 'timeout' => 120, 'stream' => true, 'filename' => $tmp ) );
	if ( is_wp_error( $r ) || wp_remote_retrieve_response_code( $r ) !== 200 ) { @unlink( $tmp ); return array( false, 'Download failed.' ); }
	if ( ! hash_equals( $expected, hash_file( 'sha256', $tmp ) ) ) { @unlink( $tmp ); return array( false, 'The download did not match the official checksum, so it was thrown away.' ); }

	if ( ! rename( $tmp, va_ytdlp_path() ) ) return array( false, 'Couldn\'t save the program.' );
	chmod( va_ytdlp_path(), 0755 );
	$version = trim( (string) shell_exec( escapeshellarg( va_ytdlp_path() ) . ' --version 2>&1' ) );
	return array( $version !== '' && strlen( $version ) < 40, 'Installed. yt-dlp version: ' . $version );
}

/** Downloads deno (a JavaScript runtime) next to yt-dlp, verified against its published checksum. */
function va_deno_install() {
	if ( ! class_exists( 'ZipArchive' ) ) return array( false, 'This server\'s PHP has no zip support, so deno can\'t be unpacked.' );
	$dir = va_ytdlp_dir();
	if ( ! wp_mkdir_p( $dir ) ) return array( false, 'Couldn\'t create ' . $dir );
	$asset = 'deno-x86_64-unknown-linux-gnu.zip';
	$base  = 'https://github.com/denoland/deno/releases/latest/download/';

	$sum = wp_remote_get( $base . $asset . '.sha256sum', array( 'timeout' => 30 ) );
	if ( is_wp_error( $sum ) || wp_remote_retrieve_response_code( $sum ) !== 200 || ! preg_match( '/\b([0-9a-f]{64})\b/i', wp_remote_retrieve_body( $sum ), $m ) ) {
		return array( false, 'Couldn\'t get deno\'s checksum, so I didn\'t install it.' );
	}
	$tmp = $dir . '/deno.zip.tmp';
	$r   = wp_remote_get( $base . $asset, array( 'timeout' => 180, 'stream' => true, 'filename' => $tmp ) );
	if ( is_wp_error( $r ) || wp_remote_retrieve_response_code( $r ) !== 200 ) { @unlink( $tmp ); return array( false, 'Download failed.' ); }
	if ( ! hash_equals( strtolower( $m[1] ), hash_file( 'sha256', $tmp ) ) ) { @unlink( $tmp ); return array( false, 'The download did not match the official checksum, so it was thrown away.' ); }

	$zip = new ZipArchive();
	if ( $zip->open( $tmp ) !== true ) { @unlink( $tmp ); return array( false, 'Couldn\'t open the downloaded file.' ); }
	$bytes = $zip->getFromName( 'deno' );            // only the one file we expect, never arbitrary paths
	$zip->close();
	@unlink( $tmp );
	if ( $bytes === false || $bytes === '' ) return array( false, 'The download did not contain deno.' );
	file_put_contents( $dir . '/deno', $bytes );
	chmod( $dir . '/deno', 0755 );
	$version = trim( (string) shell_exec( escapeshellarg( $dir . '/deno' ) . ' --version 2>&1' ) );
	return array( strpos( $version, 'deno' ) === 0, 'Installed. ' . strtok( $version, "\n" ) );
}

/** Tries a short download. Returns [ok, report text]. The clip is deleted afterwards. */
function va_ytdlp_test( $url ) {
	if ( ! is_executable( va_ytdlp_path() ) ) return array( false, 'yt-dlp isn\'t installed yet.' );
	$check = va_check_link( $url, null, false );
	if ( ! $check['ok'] ) return array( false, $check['error'] );

	@set_time_limit( 120 );
	$dir = va_ytdlp_dir() . '/test';
	wp_mkdir_p( $dir );
	foreach ( (array) glob( $dir . '/*' ) as $old ) @unlink( $old );

	// Test exactly what a real import would do: non-YouTube links may only use the site's own extractor.
	$is_youtube = va_parse_youtube( $url ) !== '';
	$url        = $is_youtube ? va_parse_youtube( $url ) : preg_replace( '/#.*$/', '', $url );
	$host       = strtolower( (string) parse_url( $url, PHP_URL_HOST ) );

	$runtimes = va_find_js_runtimes();
	$flags    = va_js_runtime_flags( $runtimes );
	if ( ! $is_youtube ) $flags .= ' --use-extractors ' . escapeshellarg( 'default,-generic' );

	$started = microtime( true );
	$output  = (string) shell_exec( va_ytdlp_test_command( va_ytdlp_path(), $url, $dir, 5, 50, $flags ) );
	$seconds = round( microtime( true ) - $started, 1 );

	$files = array_values( array_filter( (array) glob( $dir . '/test-*' ), 'is_file' ) );
	$ok    = count( $files ) > 0 && filesize( $files[0] ) > 0;
	$size  = $ok ? size_format( filesize( $files[0] ) ) : '';
	foreach ( $files as $f ) @unlink( $f );

	$lines  = array_slice( array_filter( preg_split( '/\r?\n/', trim( $output ) ) ), -8 );
	$report = ( $ok ? "SUCCESS: downloaded a clip ($size) in $seconds s.\n" : "FAILED after $seconds s.\n" )
		. 'JavaScript runtime used: ' . ( $flags === '' ? 'NONE FOUND' : implode( ', ', array_keys( array_intersect_key( $runtimes, array_flip( array( 'deno', 'node', 'bun' ) ) ) ) ) ) . "\n"
		. implode( "\n", $lines );
	if ( $ok && ! $is_youtube ) {
		if ( ! va_is_plain_domain( $host ) ) {
			$report .= "\n\nNOT added to the allowed sites: '$host' isn't an ordinary domain name.";
		} elseif ( in_array( $host, va_allowed_site_hosts(), true ) ) {
			$report .= "\n\n$host is already allowed.";
		} else {
			$saved   = (array) get_option( 'va_site_hosts', array() );
			$saved[] = $host;
			update_option( 'va_site_hosts', array_values( array_unique( $saved ) ), false );
			$report .= "\n\nAdded $host to the allowed sites: links from it now work on the analyzer page.";
		}
	}
	if ( ! $ok ) {
		// Show which formats yt-dlp can see at all; this tells us whether it is a blocking problem or a missing-runtime problem.
		$list = (string) shell_exec( sprintf( 'timeout 40 %s --no-playlist --no-warnings %s --list-formats %s 2>&1', escapeshellarg( va_ytdlp_path() ), $flags, escapeshellarg( $url ) ) );
		$report .= "\n\n--- formats yt-dlp can see ---\n" . implode( "\n", array_slice( array_filter( preg_split( '/\r?\n/', trim( $list ) ) ), -14 ) );
	}
	return array( $ok, $report );
}

// ----- buttons on the Tools page (administrators only, protected by a nonce) -----
add_action( 'admin_post_va_ytdlp_install', function () {
	if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Not allowed.' );
	check_admin_referer( 'va_ytdlp' );
	va_ytdlp_remember( va_ytdlp_install() );
} );
add_action( 'admin_post_va_deno_install', function () {
	if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Not allowed.' );
	check_admin_referer( 'va_ytdlp' );
	va_ytdlp_remember( va_deno_install() );
} );
add_action( 'admin_post_va_site_remove', function () {
	if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Not allowed.' );
	check_admin_referer( 'va_ytdlp' );
	$host  = isset( $_POST['va_host'] ) ? strtolower( sanitize_text_field( wp_unslash( $_POST['va_host'] ) ) ) : '';
	$saved = array_values( array_diff( (array) get_option( 'va_site_hosts', array() ), array( $host ) ) );
	update_option( 'va_site_hosts', $saved, false );
	va_ytdlp_remember( array( true, "Removed $host from the allowed sites." ) );
} );
add_action( 'admin_post_va_ytdlp_test', function () {
	if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Not allowed.' );
	check_admin_referer( 'va_ytdlp' );
	$url = isset( $_POST['va_url'] ) ? esc_url_raw( wp_unslash( $_POST['va_url'] ) ) : '';
	va_ytdlp_remember( va_ytdlp_test( $url ) );
} );

function va_ytdlp_remember( $result ) {
	set_transient( 'va_ytdlp_result_' . get_current_user_id(), $result, 10 * MINUTE_IN_SECONDS );
	wp_safe_redirect( admin_url( 'tools.php?page=va-link-check' ) );
	exit;
}

/** The "YouTube feasibility test" section, shown at the bottom of the Tools page. */
function va_ytdlp_render_section() {
	$result = get_transient( 'va_ytdlp_result_' . get_current_user_id() );
	delete_transient( 'va_ytdlp_result_' . get_current_user_id() );
	$installed = is_executable( va_ytdlp_path() );

	echo '<h2 style="margin-top:2rem">YouTube feasibility test</h2>';
	echo '<p>An experiment only: nothing on the analyzer page uses this yet. Check with your instructor before using it, because downloading from YouTube is against its terms of service. '
		. 'Step 1 downloads the official yt-dlp program (checked against its published checksum) into a private folder. Step 2 tries to download the first 5 seconds of one video and then deletes it.</p>';

	if ( $result ) {
		printf( '<div class="notice notice-%s inline"><p><b>%s</b></p><pre style="white-space:pre-wrap">%s</pre></div>',
			$result[0] ? 'success' : 'error', $result[0] ? 'Worked' : 'Did not work', esc_html( $result[1] ) );
	}

	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin-bottom:1rem">';
	wp_nonce_field( 'va_ytdlp' );
	echo '<input type="hidden" name="action" value="va_ytdlp_install">';
	echo '<button class="button button-primary">' . ( $installed ? 'Reinstall / update yt-dlp' : '1. Install yt-dlp' ) . '</button> ';
	echo $installed ? '<b>Installed</b>' : 'Not installed yet';
	echo '</form>';

	$runtimes = va_find_js_runtimes();
	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin-bottom:1rem">';
	wp_nonce_field( 'va_ytdlp' );
	echo '<input type="hidden" name="action" value="va_deno_install">';
	echo '<button class="button">Install JavaScript runtime (deno)</button> ';
	echo $runtimes ? 'Found: <b>' . esc_html( implode( ', ', array_keys( $runtimes ) ) ) . '</b>' : 'None found. YouTube usually needs one.';
	echo '</form>';

	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
	wp_nonce_field( 'va_ytdlp' );
	echo '<input type="hidden" name="action" value="va_ytdlp_test">';
	echo '<label for="va_url"><b>2. Test video link</b></label><br>';
	echo '<input id="va_url" name="va_url" type="url" class="regular-text" style="width:480px" placeholder="https://www.youtube.com/watch?v=..." ' . ( $installed ? '' : 'disabled' ) . '> ';
	echo '<button class="button" ' . ( $installed ? '' : 'disabled' ) . '>Try a 5-second download</button>';
	echo '<p class="description">It can take up to a minute. Wait for the page to reload. If a site other than YouTube works, its address is added to the allowed sites below automatically.</p>';
	echo '</form>';

	echo '<h3>Allowed sites (besides YouTube)</h3><ul>';
	$built_in = explode( ',', VA_SITE_HOSTS );
	foreach ( va_allowed_site_hosts() as $h ) {
		echo '<li><code>' . esc_html( $h ) . '</code> ';
		if ( in_array( $h, $built_in, true ) ) {
			echo '(built in)';
		} else {
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline">';
			wp_nonce_field( 'va_ytdlp' );
			echo '<input type="hidden" name="action" value="va_site_remove"><input type="hidden" name="va_host" value="' . esc_attr( $h ) . '">';
			echo '<button class="button-link" style="color:#b32d2e">Remove</button></form>';
		}
		echo '</li>';
	}
	echo '</ul>';
}
