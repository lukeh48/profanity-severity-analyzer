<?php
/**
 * render-app.php — builds the analyzer page's HTML, with a "version" on every stylesheet and script link.
 *
 * Why versions: browsers keep copies of CSS and JavaScript. When the files change but their
 * addresses don't, people keep seeing the old version until they hard-refresh. Here each address
 * ends in ?v=<short fingerprint of the file's contents>, so a changed file gets a new address
 * (the browser downloads it) and an unchanged file keeps its old one (the browser reuses its copy).
 *
 * $base_url = ''  : the page is served from this plugin folder, so relative addresses work (index.php).
 * $base_url = 'https://site/wp-content/plugins/vulgarity-analyzer/' : the page is served from
 *             another address (a WordPress page), so every address must be spelled out in full.
 * $site_home      : if given, a "Site home" link is added at the top (the theme's menu isn't there).
 */

// Short fingerprint of a file's contents ("0" if the file is missing).
function va_version( $path ) {
	return is_file( $path ) ? substr( md5_file( $path ), 0, 10 ) : '0';
}

// json_encode without escaping slashes, so the addresses stay readable.
function va_json( $data ) {
	return json_encode( $data, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT );
}

function va_render_app( $base_url = '', $site_home = '' ) {
	$dir  = dirname( __DIR__ );
	$html = file_get_contents( $dir . '/app.html' );
	if ( false === $html ) return false;
	$rel = $base_url === '' ? '' : $base_url;       // prefix for every address

	// 1) The stylesheet and the main script.
	$html = str_replace(
		array( 'href="css/styles.css"', 'src="js/app.js"' ),
		array(
			'href="' . $rel . 'css/styles.css?v=' . va_version( $dir . '/css/styles.css' ) . '"',
			'src="' . $rel . 'js/app.js?v=' . va_version( $dir . '/js/app.js' ) . '"',
		),
		$html
	);

	// 2) Every other module. app.js loads them with `import ... from "./jobApi.js"`, and a ?v= on
	//    app.js does NOT carry over to those. An "import map" tells the browser which versioned
	//    address to use for each module, wherever it is imported from.
	$imports = array();
	foreach ( glob( $dir . '/js/*.js' ) as $file ) {
		$name = 'js/' . basename( $file );
		$key  = ( $base_url === '' ? './' : $base_url ) . $name;
		$imports[ $key ] = $key . '?v=' . va_version( $file );
	}
	$map  = '<script type="importmap">' . va_json( array( 'imports' => $imports ) ) . '</script>' . "\n";
	$html = str_replace( '</head>', $map . '</head>', $html );

	// 3) Optional link back to the rest of the site.
	$link = $site_home === '' ? '' : '<a class="site-link" href="' . htmlspecialchars( $site_home, ENT_QUOTES ) . '">&larr; Site home</a>';
	return str_replace( '<!--site-links-->', $link, $html );
}
