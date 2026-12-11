<?php
// Run: php tests/rate-limit-test.php
define( 'ABSPATH', __DIR__ );
define( 'VA_IMPORTS_PER_HOUR', 10 );
function add_action() {}
$GLOBALS['opt'] = array();
function get_option( $k, $d = false ) { return isset( $GLOBALS['opt'][ $k ] ) ? $GLOBALS['opt'][ $k ] : $d; }   // stand-in for WordPress
require __DIR__ . '/../includes/rate-limit.php';
$pass = 0; $fail = 0;
function t( $n, $c ) { global $pass, $fail; if ( $c ) { $pass++; echo "ok - $n\n"; } else { $fail++; echo "FAIL - $n\n"; } }
t( 'default is 10', va_imports_per_hour() === 10 );
$GLOBALS['opt']['va_imports_per_hour'] = '25'; t( 'saved value is used', va_imports_per_hour() === 25 );
t( 'text becomes the default', va_clamp_import_limit( 'abc', 10 ) === 10 );
t( 'empty becomes the default', va_clamp_import_limit( '', 10 ) === 10 );
t( 'zero is raised to 1', va_clamp_import_limit( 0 ) === 1 );
t( 'negative is raised to 1', va_clamp_import_limit( -5 ) === 1 );
t( 'huge is capped at 1000', va_clamp_import_limit( 999999 ) === 1000 );
t( 'decimals are cut', va_clamp_import_limit( '7.9' ) === 7 );
echo "\n$pass passed, $fail failed\n"; exit( $fail ? 1 : 0 );
