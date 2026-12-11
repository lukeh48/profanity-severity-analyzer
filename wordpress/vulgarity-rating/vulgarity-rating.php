<?php
/**
 * Plugin Name: Profanity Severity Rating
 * Description: A simple page that gives a video's audience rating (Kids, Teens, Workplace or Adults), a ring chart of its flagged moments, and a "Recent videos" list kept in each visitor's own browser. Needs the Profanity Severity Analyzer plugin, which supplies the audience rules, the upload and the link import.
 * Version: 1.0.0
 * Requires Plugins: vulgarity-analyzer
 * Author: Profanity Severity Analyzer Team
 */

// Stop if this file is opened directly instead of through WordPress.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

require_once __DIR__ . '/includes/render-app.php';

// "Open rating page" next to Activate/Deactivate on the Plugins screen.
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), function ( $links ) {
	array_unshift( $links, '<a href="' . esc_url( plugins_url( 'index.php', __FILE__ ) ) . '">Open rating page</a>' );
	return $links;
} );

// This plugin cannot work without the Analyzer, so tell the admins when it is missing or switched off.
add_action( 'admin_notices', function () {
	if ( vr_analyzer_ready() || ! current_user_can( 'activate_plugins' ) ) return;
	echo '<div class="notice notice-error"><p><strong>Vulgarity Rating</strong> needs the <strong>Vulgarity Analyzer</strong> plugin to be installed and active. Until then the rating page shows a notice instead.</p></div>';
} );

/**
 * Shortcode: put [vulgarity_rating] on any page to show the rating tool there.
 * It sits in an <iframe> (like the Analyzer's), so the theme's CSS can't disturb it. The page inside reports its
 * own height (the Analyzer's embed.js does that) and the little script below resizes the frame to match.
 * The frame is made wider than the theme's narrow text column. ?job=KEY in the page's address is passed through,
 * so a rating can be shared by link.
 */
$vr_shortcode = function () {
	if ( ! vr_analyzer_ready() ) return vr_missing_analyzer_notice();
	$src = plugins_url( 'index.php', __FILE__ );
	if ( isset( $_GET['job'] ) && preg_match( '/^[0-9a-f]{32}$/i', wp_unslash( $_GET['job'] ) ) ) {
		$src = add_query_arg( 'job', strtolower( wp_unslash( $_GET['job'] ) ), $src );
	}
	$id = 'vr-frame-' . wp_rand();
	ob_start();
	?>
	<div id="<?php echo esc_attr( $id ); ?>-wrap">
		<iframe id="<?php echo esc_attr( $id ); ?>" src="<?php echo esc_url( $src ); ?>" title="Video Rating"
			style="display:block;width:100%;height:700px;border:0;border-radius:12px;background:#1A212B;"
			allow="fullscreen"></iframe>
	</div>
	<script>
	(function () {
		var frame = document.getElementById(<?php echo wp_json_encode( $id ); ?>);
		var wrap = document.getElementById(<?php echo wp_json_encode( $id . '-wrap' ); ?>);
		function fit() {
			var column = wrap.parentElement.getBoundingClientRect().width;
			var wanted = Math.min(980, document.documentElement.clientWidth - 32);
			wrap.style.width = Math.max(column, wanted) + 'px';
			wrap.style.marginLeft = ((column - Math.max(column, wanted)) / 2) + 'px';
		}
		fit();
		window.addEventListener('resize', fit);
		window.addEventListener('message', function (e) {
			if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data) return;
			if (e.data.type === 'va-height' && e.data.height > 200) frame.style.height = Math.ceil(e.data.height) + 'px';
			if (e.data.type === 'va-job' && /^[0-9a-f]{32}$/i.test(e.data.key)) {
				var u = new URL(location.href); u.searchParams.set('job', e.data.key); history.replaceState(null, '', u);
			}
		});
	})();
	</script>
	<?php
	return ob_get_clean();
};
add_shortcode( 'vulgarity_rating', $vr_shortcode );
add_shortcode( 'vulgarity-rating', $vr_shortcode );

/**
 * Full-page mode: [vulgarity_rating_fullpage] shows the rating tool ALONE (no theme header or footer, no frame),
 * on the page's own address, with a "Site home" link. Falls back to the framed version if the Analyzer is missing
 * (then the notice is shown inside the theme).
 */
add_shortcode( 'vulgarity_rating_fullpage', $vr_shortcode );
add_action( 'template_redirect', function () {
	if ( ! is_singular() || ! vr_analyzer_ready() ) return;
	$post = get_post();
	if ( ! $post || ! has_shortcode( $post->post_content, 'vulgarity_rating_fullpage' ) ) return;
	if ( post_password_required( $post ) ) return;

	$html = vr_render_app( home_url( '/' ) );
	if ( false === $html ) return;
	status_header( 200 );
	nocache_headers();
	header( 'Content-Type: text/html; charset=utf-8' );
	echo $html;
	exit;
} );
