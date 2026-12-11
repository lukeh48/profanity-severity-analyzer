<?php
// Run: php tests/ytdlp-test.php
define( 'ABSPATH', __DIR__ );
function add_action() {}
$GLOBALS['opt'] = array();
function get_option( $k, $d = false ) { return isset( $GLOBALS['opt'][ $k ] ) ? $GLOBALS['opt'][ $k ] : $d; }   // stand-in: the real one only exists inside WordPress
require __DIR__ . '/../includes/ytdlp.php';
$pass = 0; $fail = 0;
function t( $n, $c ) { global $pass, $fail; if ( $c ) { $pass++; echo "ok - $n\n"; } else { $fail++; echo "FAIL - $n\n"; } }
$h1 = str_repeat( 'a', 64 ); $h2 = str_repeat( 'b', 64 );
$sums = "$h1  yt-dlp\n$h2  yt-dlp_linux\n" . str_repeat( 'c', 64 ) . "  yt-dlp_linux_aarch64\n";
t( 'finds exact file name', va_parse_sha_line( $sums, 'yt-dlp_linux' ) === $h2 );
t( 'does not match prefix names', va_parse_sha_line( $sums, 'yt-dlp_linux_arm' ) === '' );
t( 'empty when absent', va_parse_sha_line( 'garbage', 'yt-dlp_linux' ) === '' );
t( 'handles *name and CRLF', va_parse_sha_line( "$h1 *yt-dlp_linux\r\n", 'yt-dlp_linux' ) === $h1 );

// Run the real command against a FAKE yt-dlp that just records its arguments.
$dir = sys_get_temp_dir() . '/vatest' . getmypid(); mkdir( $dir );
file_put_contents( "$dir/fake", "#!/bin/sh\necho \"ARGS: \$@\"\ntouch \"$dir/test-abc.mp4\"; echo data > \"$dir/test-abc.mp4\"\n" ); chmod( "$dir/fake", 0755 );
$evil = "https://x.com/a'; touch $dir/pwned; echo '";
$cmd  = va_ytdlp_test_command( "$dir/fake", $evil, $dir );
$out  = shell_exec( $cmd );
t( 'command runs', strpos( $out, 'ARGS:' ) !== false );
t( 'section and format passed', strpos( $out, '*0-5' ) !== false && strpos( $out, 'wv*[ext=mp4]+wa/wv*+wa/w/b' ) !== false );
t( 'shell injection in the URL is neutralised', ! file_exists( "$dir/pwned" ) );
t( 'creates the clip', file_exists( "$dir/test-abc.mp4" ) );
t( 'no runtime -> no flags', va_js_runtime_flags( array() ) === '' );
t( 'prefers deno over node', strpos( va_js_runtime_flags( array( 'node' => '/usr/bin/node', 'deno' => '/x/deno' ) ), 'deno:/x/deno' ) !== false );
t( 'falls back to node', strpos( va_js_runtime_flags( array( 'node' => '/usr/bin/node' ) ), 'node:/usr/bin/node' ) !== false );
$out2 = shell_exec( va_ytdlp_test_command( "$dir/fake", 'https://x.com/a', $dir, 5, 50, va_js_runtime_flags( array( 'node' => '/usr/bin/node' ) ) ) );
t( 'extra flags reach the program', strpos( $out2, '--js-runtimes node:/usr/bin/node' ) !== false && strpos( $out2, 'ejs:github' ) !== false );
$canon = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
foreach ( array(
	'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'http://youtube.com/watch?v=dQw4w9WgXcQ&list=PL1&t=9s', 'https://m.youtube.com/watch?feature=x&v=dQw4w9WgXcQ',
	'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ/',
) as $u ) t( "youtube ok: $u", va_parse_youtube( $u ) === $canon );
foreach ( array(
	'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', 'https://evil.test/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/playlist?list=PLabc', 'https://www.youtube.com/watch?v=short',
	'https://www.youtube.com/watch?v[]=dQw4w9WgXcQ', 'https://user@www.youtube.com/watch?v=dQw4w9WgXcQ', 'ftp://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ%3B',
	'https://vimeo.com/12345', 'javascript:alert(1)', '', 'https://youtu.be/dQw4w9WgXcQ/extra',
) as $u ) t( "not youtube: $u", va_parse_youtube( $u ) === '' );
t( 'progress takes the newest percent', va_progress_from_log( "[download]   5.0% of 9MiB\n[download]  45.5% of 9MiB\n" ) === 45.5 );
t( 'progress handles 100%', va_progress_from_log( "[download] 100% of 9MiB" ) === 100.0 );
t( 'progress null when none', va_progress_from_log( "nothing" ) === null );
t( 'last error shortened and cleaned', va_last_error_line( "x\nERROR: [youtube] abc: Video unavailable\n" ) === 'abc: Video unavailable' );
t( 'download command ends with exit-code file', strpos( va_youtube_download_command( '/b/yt', '/usr/bin/ffmpeg', '', $canon, '/d/jobs/x' ), "echo \$? > '/d/jobs/x/exit'" ) !== false );
t( 'download command caps duration/size/height', (bool) preg_match( '/duration<=3600.*height<=480/s', va_youtube_download_command( '/b/yt', '', '', $canon, '/d/jobs/x' ) ) && strpos( va_youtube_download_command( '/b/yt', '', '', $canon, '/d/jobs/x' ), '--max-filesize 1G' ) !== false );
$jd = sys_get_temp_dir() . '/jobs/va' . getmypid(); mkdir( $jd, 0755, true );
file_put_contents( "$jd/video.f137.mp4", 'x' ); file_put_contents( "$jd/video.mp4.part", 'x' ); file_put_contents( "$jd/log", 'x' );
t( 'find_video ignores parts and logs', va_find_video( $jd ) === '' );
file_put_contents( "$jd/video.mp4", 'data' );
t( 'find_video finds the finished file', va_find_video( $jd ) === "$jd/video.mp4" );
va_remove_job_dir( $jd ); t( 'remove_job_dir deletes the folder', ! is_dir( $jd ) );
t( 'remove_job_dir refuses other folders', ( function () { $d = sys_get_temp_dir() . '/keepme' . getmypid(); mkdir( $d ); file_put_contents( "$d/f", 'x' ); va_remove_job_dir( $d ); $kept = file_exists( "$d/f" ); unlink( "$d/f" ); rmdir( $d ); return $kept; } )() );
foreach ( array( 'https://www.espn.com/video/clip/_/id/12345678', 'http://espn.com/video/clip?id=9#frag', 'https://www.espn.com:443/video/clip/_/id/1' ) as $u ) t( "site ok: $u", va_parse_site_link( $u ) !== '' );
t( 'site link drops the #fragment', va_parse_site_link( 'https://www.espn.com/video/clip/_/id/1#:~:text=hi' ) === 'https://www.espn.com/video/clip/_/id/1' );
foreach ( array( 'https://espn.com.evil.test/video/1', 'https://notespn.com/video/1', 'https://history.com/videos/x', 'ftp://www.espn.com/a', 'https://u@www.espn.com/a', 'https://www.espn.com:8080/a', '', 'https://sub.www.espn.com/a' ) as $u ) t( "site rejected: $u", va_parse_site_link( $u ) === '' );
$c = va_youtube_download_command( '/b/yt', '', '', 'https://www.espn.com/video/clip/_/id/1', '/d/jobs/x', '--use-extractors ' . escapeshellarg( 'default,-generic' ) );
t( 'site command turns off the generic extractor', strpos( $c, "--use-extractors 'default,-generic'" ) !== false );
t( 'youtube command has no extractor restriction', strpos( va_youtube_download_command( '/b/yt', '', '', $canon, '/d/jobs/x' ), 'use-extractors' ) === false );
foreach ( array( 'vimeo.com', 'www.vimeo.com', 'clips.twitch.tv', 'v.redd.it', 'dai.ly' ) as $h ) t( "plain domain: $h", va_is_plain_domain( $h ) );
foreach ( array( '127.0.0.1', '10.0.0.5', 'localhost', 'a b.com', 'x.com;rm', '-evil.com', 'evil', '[::1]', '' ) as $h ) t( "not a plain domain: $h", ! va_is_plain_domain( $h ) );
t( 'vimeo not allowed at first', va_parse_site_link( 'https://vimeo.com/123' ) === '' );
$GLOBALS['opt']['va_site_hosts'] = array( 'vimeo.com' );
t( 'saved host becomes allowed', va_parse_site_link( 'https://vimeo.com/123' ) === 'https://vimeo.com/123' );
t( 'other hosts still blocked', va_parse_site_link( 'https://www.vimeo.com/123' ) === '' );
t( 'built-in host still allowed', va_parse_site_link( 'https://www.espn.com/video/clip/_/id/1' ) !== '' );
t( 'saved host list is exact, not a suffix match', va_parse_site_link( 'https://evilvimeo.com/1' ) === '' && va_parse_site_link( 'https://vimeo.com.evil.test/1' ) === '' );
$GLOBALS['opt']['va_site_hosts'] = 'not-an-array';
t( 'a corrupted option is ignored', va_allowed_site_hosts() === array( 'espn.com', 'www.espn.com' ) );
$GLOBALS['opt'] = array();
array_map( 'unlink', glob( "$dir/*" ) ); rmdir( $dir );
echo "\n$pass passed, $fail failed\n"; exit( $fail ? 1 : 0 );
