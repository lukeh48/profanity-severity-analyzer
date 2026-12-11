<?php
/**
 * link-import.php — lets the analyzer page analyze a video from a direct link (…/clip.mp4).
 *
 * The browser can't download other websites' videos itself (browsers block that), so the
 * SERVER does it, a few MB at a time, and hands each piece to the Video Rater's normal upload
 * endpoint. Doing it in small steps keeps every request short (a long download in one request
 * would time out). The browser drives the steps and shows progress:
 *
 *   POST /wp-json/vulgarity/v1/import              {url}  -> {key, size, filename}
 *   POST /wp-json/vulgarity/v1/import/{key}/step          -> {received, size, done}
 *
 * Safeguards: link-guard.php blocks private/internal addresses; only standard ports;
 * only video file types; 10 GB limit; at most 10 imports per hour per visitor; each step only
 * works for a job this import created.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

require_once __DIR__ . '/link-guard.php';

define( 'VA_STEP_BYTES', 4 * 1024 * 1024 );          // 4 MB per step: small enough for PHP's memory limit
define( 'VA_MAX_BYTES', 10 * 1024 * 1024 * 1024 );   // same 10 GB limit as the Video Rater
define( 'VA_IMPORTS_PER_HOUR', 10 );                // the default; an administrator can change it on the Tools page (see rate-limit.php)

add_action( 'rest_api_init', function () {
	register_rest_route( 'vulgarity/v1', '/import', array(
		'methods'             => 'POST',
		'callback'            => 'va_rest_import_start',
		'permission_callback' => '__return_true',   // public, like the Video Rater upload; limited by the safeguards above
	) );
	register_rest_route( 'vulgarity/v1', '/import/status/(?P<ticket>[0-9a-f]{32})', array(
		'methods'             => 'GET',
		'callback'            => 'va_rest_youtube_status',
		'permission_callback' => '__return_true',
	) );
	register_rest_route( 'vulgarity/v1', '/import/(?P<key>[0-9a-f]{32})/step', array(
		'methods'             => 'POST',
		'callback'            => 'va_rest_import_step',
		'permission_callback' => '__return_true',
	) );
} );

function va_error( $code, $message, $status ) {
	return new WP_Error( $code, $message, array( 'status' => $status ) );
}

/** Downloads part of a remote file. Follows up to 3 redirects by hand so EVERY hop is safety-checked. */
function va_fetch_range( $url, $start, $end ) {
	for ( $hop = 0; $hop <= 3; $hop++ ) {
		$check = va_check_link( $url, null, $hop === 0 );
		if ( ! $check['ok'] ) return new WP_Error( 'va_blocked', $check['error'] );
		$response = wp_safe_remote_get( $url, array(
			'timeout'             => 60,
			'redirection'         => 0,
			'limit_response_size' => ( $end - $start + 1 ) + 1024,
			'headers'             => array( 'Range' => "bytes=$start-$end", 'User-Agent' => 'VulgarityAnalyzer/0.4' ),
		) );
		if ( is_wp_error( $response ) ) return $response;
		$code = wp_remote_retrieve_response_code( $response );
		if ( in_array( $code, array( 301, 302, 303, 307, 308 ), true ) ) {
			$location = wp_remote_retrieve_header( $response, 'location' );
			if ( ! $location ) break;
			$url = WP_Http::make_absolute_url( $location, $url );
			continue;
		}
		return $response;
	}
	return new WP_Error( 'va_redirects', 'Too many redirects.' );
}

function va_rest_import_start( WP_REST_Request $request ) {
	// Rate limit per visitor address.
	$ip    = isset( $_SERVER['REMOTE_ADDR'] ) ? $_SERVER['REMOTE_ADDR'] : 'unknown';
	$rl    = 'va_rl_' . md5( $ip );
	$count = (int) get_transient( $rl );
	if ( $count >= va_imports_per_hour() ) return va_error( 'va_rate', 'Too many link imports. Try again in an hour.', 429 );

	$url = (string) $request->get_param( 'url' );

	// YouTube video pages are handled by yt-dlp (see ytdlp.php); everything else must be a direct file link.
	$youtube = va_parse_youtube( $url );
	if ( $youtube !== '' ) {
		set_transient( $rl, $count + 1, HOUR_IN_SECONDS );
		return va_youtube_start( $youtube, 'youtube-' . substr( $youtube, -11 ), '' );
	}

	// A page on one of the other allowed sites (see VA_SITE_HOSTS). Only the site's own extractor may run.
	$site = va_parse_site_link( $url );
	if ( $site !== '' ) {
		$check = va_check_link( $site, null, false );
		if ( ! $check['ok'] ) return va_error( 'va_bad_link', $check['error'], 400 );
		set_transient( $rl, $count + 1, HOUR_IN_SECONDS );
		return va_youtube_start( $site, 'video-' . substr( md5( $site ), 0, 8 ), '--use-extractors ' . escapeshellarg( 'default,-generic' ) );
	}

	$check = va_check_link( $url );
	if ( ! $check['ok'] ) return va_error( 'va_bad_link', $check['error'], 400 );
	set_transient( $rl, $count + 1, HOUR_IN_SECONDS );

	// Ask for just the first byte: this tells us the total size and whether partial downloads work.
	$probe = va_fetch_range( $url, 0, 0 );
	if ( is_wp_error( $probe ) ) return va_error( 'va_unreachable', 'Couldn\'t download from that link: ' . $probe->get_error_message(), 502 );
	if ( wp_remote_retrieve_response_code( $probe ) !== 206 ) {
		return va_error( 'va_no_range', 'That website doesn\'t allow downloading in parts, so this link can\'t be imported. Download the video and upload the file instead.', 400 );
	}
	$range = wp_remote_retrieve_header( $probe, 'content-range' );   // e.g. "bytes 0-0/12345"
	if ( ! preg_match( '#/(\d+)$#', (string) $range, $m ) ) return va_error( 'va_no_size', 'Couldn\'t tell how big that video is.', 400 );
	$size = (int) $m[1];
	if ( $size <= 0 ) return va_error( 'va_empty', 'That file is empty.', 400 );
	if ( $size > VA_MAX_BYTES ) return va_error( 'va_too_big', 'That video is over the 10 GB limit.', 413 );

	// Create the job with the Video Rater's own endpoint (the same call its upload page makes).
	$created = wp_remote_post( rest_url( 'rater/v1/jobs' ), array(
		'timeout' => 30,
		'headers' => array( 'Content-Type' => 'application/json' ),
		'body'    => wp_json_encode( array( 'filename' => $check['filename'], 'size' => $size ) ),
	) );
	if ( is_wp_error( $created ) ) return va_error( 'va_rater', 'Couldn\'t reach the Video Rater: ' . $created->get_error_message(), 502 );
	$job = json_decode( wp_remote_retrieve_body( $created ), true );
	if ( wp_remote_retrieve_response_code( $created ) !== 200 || empty( $job['key'] ) ) {
		$msg = isset( $job['message'] ) ? $job['message'] : 'The Video Rater refused the job.';
		return va_error( 'va_rater', $msg, 502 );
	}

	set_transient( 'va_import_' . $job['key'], array( 'url' => $url, 'size' => $size, 'offset' => 0 ), DAY_IN_SECONDS );
	return array( 'key' => $job['key'], 'size' => $size, 'filename' => $check['filename'] );
}

/** Reads one piece of the video: from the downloaded file (YouTube) or from the remote link (direct links). */
function va_read_piece( $state, $offset, $end ) {
	if ( isset( $state['file'] ) ) {
		$h = @fopen( $state['file'], 'rb' );
		if ( ! $h ) return new WP_Error( 'va_file', 'The downloaded video is missing. Start again.' );
		fseek( $h, $offset );
		$body = fread( $h, $end - $offset + 1 );
		fclose( $h );
		return $body;
	}
	$part = va_fetch_range( $state['url'], $offset, $end );
	if ( is_wp_error( $part ) ) return new WP_Error( 'va_download', 'Download failed: ' . $part->get_error_message() );
	if ( wp_remote_retrieve_response_code( $part ) !== 206 ) return new WP_Error( 'va_download', 'The other website sent something unexpected. Try again, or upload the file instead.' );
	return wp_remote_retrieve_body( $part );
}

function va_rest_import_step( WP_REST_Request $request ) {
	$key   = $request['key'];
	$state = get_transient( 'va_import_' . $key );
	if ( ! $state ) return va_error( 'va_unknown', 'No import in progress for that job.', 404 );

	// One step at a time per job (a second tab or a retry must not overlap).
	if ( get_transient( 'va_lock_' . $key ) ) return va_error( 'va_busy', 'Still working on the previous step.', 429 );
	set_transient( 'va_lock_' . $key, 1, 120 );

	try {
		$offset = (int) $state['offset'];
		$size   = (int) $state['size'];
		$end    = min( $offset + VA_STEP_BYTES, $size ) - 1;

		$body = va_read_piece( $state, $offset, $end );
		if ( is_wp_error( $body ) ) return va_error( 'va_download', $body->get_error_message(), 502 );
		if ( strlen( $body ) !== $end - $offset + 1 ) {
			return va_error( 'va_download', 'The other website sent something unexpected. Try again, or upload the file instead.', 502 );
		}

		$put = wp_remote_request( rest_url( "rater/v1/jobs/$key/video" ) . ( strpos( rest_url(), '?' ) === false ? '?' : '&' ) . 'offset=' . $offset, array(
			'method'  => 'PUT',
			'timeout' => 120,
			'headers' => array( 'Content-Type' => 'application/octet-stream' ),
			'body'    => $body,
		) );
		unset( $body );
		if ( is_wp_error( $put ) ) return va_error( 'va_rater', 'Couldn\'t reach the Video Rater: ' . $put->get_error_message(), 502 );

		$reply = json_decode( wp_remote_retrieve_body( $put ), true );
		$code  = wp_remote_retrieve_response_code( $put );
		if ( $code === 409 && isset( $reply['data']['received'] ) ) {
			$received = (int) $reply['data']['received'];            // the Video Rater says where it really is: continue from there
		} elseif ( $code === 200 && isset( $reply['received'] ) ) {
			$received = (int) $reply['received'];
		} else {
			return va_error( 'va_rater', isset( $reply['message'] ) ? $reply['message'] : 'The Video Rater refused a piece of the video.', 502 );
		}

		$done = $received >= $size;
		if ( $done ) {
			delete_transient( 'va_import_' . $key );
			if ( isset( $state['dir'] ) ) va_remove_job_dir( $state['dir'] );     // the Video Rater has its own copy now
		}
		else set_transient( 'va_import_' . $key, array_merge( $state, array( 'offset' => $received ) ), DAY_IN_SECONDS );
		return array( 'received' => $received, 'size' => $size, 'done' => $done );
	} finally {
		delete_transient( 'va_lock_' . $key );
	}
}


// ---------- YouTube links ----------

/** Starts a background download (YouTube, or an allowed site). Returns a "ticket" the page follows with the status endpoint. */
function va_youtube_start( $canonical_url, $label, $extra_flags ) {
	if ( ! is_executable( va_ytdlp_path() ) || ! function_exists( 'shell_exec' ) ) {
		return va_error( 'va_yt_off', 'YouTube links aren\'t enabled on this server yet. Download the video and upload the file instead.', 501 );
	}
	if ( get_transient( 'va_yt_active' ) ) {
		return va_error( 'va_yt_busy', 'Another YouTube video is being downloaded right now. Try again in a minute.', 429 );
	}
	va_cleanup_old_job_dirs();

	$ticket = bin2hex( random_bytes( 16 ) );
	$dir    = va_ytdlp_dir() . '/jobs/' . $ticket;
	if ( ! wp_mkdir_p( $dir ) ) return va_error( 'va_yt_dir', 'Couldn\'t prepare a folder for the download.', 500 );

	$ffmpeg  = va_program_path( 'ffmpeg' );
	$command = va_youtube_download_command( va_ytdlp_path(), $ffmpeg ? $ffmpeg : '', va_js_runtime_flags( va_find_js_runtimes() ), $canonical_url, $dir, $extra_flags );
	shell_exec( 'nohup sh -c ' . escapeshellarg( $command ) . ' > /dev/null 2>&1 &' );

	set_transient( 'va_yt_' . $ticket, array( 'dir' => $dir, 'url' => $canonical_url, 'label' => $label, 'started' => time() ), DAY_IN_SECONDS );
	set_transient( 'va_yt_active', $ticket, 35 * MINUTE_IN_SECONDS );
	return array( 'ticket' => $ticket, 'phase' => 'downloading', 'percent' => 0 );
}

/** Removes job folders more than 2 days old (failed or abandoned downloads). */
function va_cleanup_old_job_dirs() {
	foreach ( (array) glob( va_ytdlp_dir() . '/jobs/*', GLOB_ONLYDIR ) as $d ) {
		if ( filemtime( $d ) < time() - 2 * DAY_IN_SECONDS ) va_remove_job_dir( $d );
	}
}

/** The page asks this every couple of seconds: still downloading, failed, or ready (with the new job's key). */
function va_rest_youtube_status( WP_REST_Request $request ) {
	$ticket = $request['ticket'];
	$state  = get_transient( 'va_yt_' . $ticket );
	if ( ! $state ) return va_error( 'va_unknown', 'No download in progress for that ticket.', 404 );
	$dir  = $state['dir'];
	$exit = @file_get_contents( $dir . '/exit' );
	$log  = (string) @file_get_contents( $dir . '/log' );

	$finish = function () use ( $ticket, $state ) {
		if ( get_transient( 'va_yt_active' ) === $ticket ) delete_transient( 'va_yt_active' );
		delete_transient( 'va_yt_' . $ticket );
	};

	if ( $exit === false ) {
		if ( time() - $state['started'] > 35 * MINUTE_IN_SECONDS ) {
			$finish(); va_remove_job_dir( $dir );
			return va_error( 'va_yt_timeout', 'The download took too long and was stopped.', 504 );
		}
		$pct = va_progress_from_log( $log );
		return array( 'phase' => 'downloading', 'percent' => $pct === null ? 0 : $pct );
	}

	$finish();
	$file = va_find_video( $dir );
	if ( trim( $exit ) !== '0' || $file === '' ) {
		$why = va_last_error_line( $log );
		va_remove_job_dir( $dir );
		return va_error( 'va_yt_failed', 'The video couldn\'t be downloaded' . ( $why !== '' ? ': ' . $why : '. It may be private, over 60 minutes or 1 GB, or blocked.' ), 502 );
	}

	$size = filesize( $file );
	$name = $state['label'] . '.' . strtolower( pathinfo( $file, PATHINFO_EXTENSION ) );
	$created = wp_remote_post( rest_url( 'rater/v1/jobs' ), array(
		'timeout' => 30,
		'headers' => array( 'Content-Type' => 'application/json' ),
		'body'    => wp_json_encode( array( 'filename' => $name, 'size' => $size ) ),
	) );
	$job = is_wp_error( $created ) ? array() : json_decode( wp_remote_retrieve_body( $created ), true );
	if ( empty( $job['key'] ) ) {
		va_remove_job_dir( $dir );
		return va_error( 'va_rater', isset( $job['message'] ) ? $job['message'] : 'The Video Rater refused the downloaded video.', 502 );
	}
	set_transient( 'va_import_' . $job['key'], array( 'file' => $file, 'dir' => $dir, 'size' => $size, 'offset' => 0 ), DAY_IN_SECONDS );
	return array( 'phase' => 'ready', 'key' => $job['key'], 'size' => $size, 'filename' => $name );
}
