<?php
/**
 * Plugin Name: Profanity Severity Analyzer
 * Description: Hosts the Profanity Severity Analyzer results page (open it from the "Open analyzer" link on the Plugins screen) and lets it import videos from direct links. It does not change the Video Rater; it only calls its public upload endpoints.
 * Version: 1.0.4
 * Author: Profanity Severity Analyzer Team
 */

// Stop if this file is opened directly instead of through WordPress.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Adds an "Open analyzer" link next to Activate/Deactivate on the Plugins screen.
// The page is served by index.php in this folder, which adds version numbers to the
// stylesheet and scripts so browsers pick up new versions automatically.
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), function ( $links ) {
	$url = plugins_url( 'index.php', __FILE__ );
	array_unshift( $links, '<a href="' . esc_url( $url ) . '">Open analyzer</a>' );
	return $links;
} );

// Link import (direct video links) and the admin diagnostics page (Tools > Analyzer link check).
require_once __DIR__ . '/includes/render-app.php';
require_once __DIR__ . '/includes/link-guard.php';
require_once __DIR__ . '/includes/ytdlp.php';
require_once __DIR__ . '/includes/link-import.php';
require_once __DIR__ . '/includes/rate-limit.php';
require_once __DIR__ . '/includes/diagnostics.php';
require_once __DIR__ . '/includes/site-skin.php';

/**
 * Shortcode: put [vulgarity_analyzer] (or [vulgarity-analyzer]) on any WordPress page to show the analyzer there.
 *
 * It embeds the analyzer (index.php in this folder) in an <iframe>, so the theme's CSS can't
 * disturb it. The analyzer reports its own height (js/embed.js), and the little script below
 * resizes the frame to match, so the page scrolls normally. It also passes ?job=... through
 * both ways, so the page's address can be shared. The frame is made wider than the theme's
 * narrow text column (the script measures the window, so there is no sideways scrolling).
 */
$va_shortcode = function () {
	$src = plugins_url( 'index.php', __FILE__ );
	if ( isset( $_GET['job'] ) && preg_match( '/^([0-9a-f]{32}|demo)$/i', wp_unslash( $_GET['job'] ) ) ) {
		$src = add_query_arg( 'job', strtolower( wp_unslash( $_GET['job'] ) ), $src );
	}
	$id = 'va-frame-' . wp_rand();
	ob_start();
	?>
	<div id="<?php echo esc_attr( $id ); ?>-wrap">
		<iframe id="<?php echo esc_attr( $id ); ?>" src="<?php echo esc_url( $src ); ?>" title="Profanity Severity Analyzer"
			style="display:block;width:100%;height:900px;border:0;border-radius:12px;background:#1A212B;"
			allow="fullscreen" allowfullscreen></iframe>
	</div>
	<script>
	(function () {
		var frame = document.getElementById(<?php echo wp_json_encode( $id ); ?>);
		var wrap = document.getElementById(<?php echo wp_json_encode( $id . '-wrap' ); ?>);
		// Make the frame wider than the theme's narrow text column, centred on it. Measured in script
		// (not with 100vw) because 100vw counts the page's scrollbar and would cause sideways scrolling.
		function fit() {
			var column = wrap.parentElement.getBoundingClientRect().width;
			var wanted = Math.min(1280, document.documentElement.clientWidth - 32);
			wrap.style.width = Math.max(column, wanted) + 'px';
			wrap.style.marginLeft = ((column - Math.max(column, wanted)) / 2) + 'px';
		}
		fit();
		window.addEventListener('resize', fit);
		window.addEventListener('message', function (e) {
			if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data) return;
			if (e.data.type === 'va-height' && e.data.height > 200) frame.style.height = Math.ceil(e.data.height) + 'px';
			if (e.data.type === 'va-job' && /^([0-9a-f]{32}|demo)$/i.test(e.data.key)) {
				var u = new URL(location.href); u.searchParams.set('job', e.data.key); history.replaceState(null, '', u);
			}
		});
	})();
	</script>
	<?php
	return ob_get_clean();
};
add_shortcode( 'vulgarity_analyzer', $va_shortcode );
add_shortcode( 'vulgarity-analyzer', $va_shortcode );   // the hyphen spelling is easy to type by mistake, so it works too

/**
 * Full-page mode: put [vulgarity_analyzer_fullpage] on a WordPress page and that page is shown as the
 * analyzer ALONE: no theme header or footer, no frame, and the analyzer's own dark style over the
 * whole window. The page's address (for example /analyzer/?job=KEY) is the analyzer's address, so
 * links can be shared. A "Site home" link goes back to the rest of the site.
 * (The shortcode itself falls back to the framed version, e.g. if the page is previewed elsewhere.)
 */
add_shortcode( 'vulgarity_analyzer_fullpage', $va_shortcode );
add_action( 'template_redirect', function () {
	if ( ! is_singular() ) return;
	$post = get_post();
	if ( ! $post || ! has_shortcode( $post->post_content, 'vulgarity_analyzer_fullpage' ) ) return;
	if ( post_password_required( $post ) ) return;              // password-protected pages keep the theme's password form

	$html = va_render_app( plugin_dir_url( __FILE__ ), home_url( '/' ) );
	if ( false === $html ) return;
	status_header( 200 );
	nocache_headers();
	header( 'Content-Type: text/html; charset=utf-8' );
	echo $html;
	exit;
} );
