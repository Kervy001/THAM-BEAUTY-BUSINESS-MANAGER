<?php
// Vérification de santé du serveur push (aucun secret affiché). Appelé par le bouton « Vérifier le serveur » dans Sécurité.
require __DIR__ . '/lib.php';
const APP_PUBLIC_KEY = 'BPzkywvCEAfgSUW_UCGQLPGd0k3kOdGWgkGzU2Zj2mi_dyL4F2kYU5iz7M9WlxDkN368Bpu-f7wzZuFRh6jH3Ig'; // même valeur que VAPID_PUBLIC dans src/lib/push.js (clé publique, pas un secret)
$pk = @openssl_pkey_get_private(VAPID_PRIVATE_PEM);
$derivedOk = false;
if ($pk) {
  $d = openssl_pkey_get_details($pk);
  if (isset($d['ec']['x'], $d['ec']['y'])) $derivedOk = b64u("\x04" . str_pad($d['ec']['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['ec']['y'], 32, "\0", STR_PAD_LEFT)) === VAPID_PUBLIC;
}
$subs = store_read('subs'); $roles = [];
foreach ($subs as $s) { $r = $s['role'] ?? '?'; $roles[$r] = ($roles[$r] ?? 0) + 1; }
out([
  'php' => PHP_VERSION,
  'curl' => function_exists('curl_init'),
  'openssl' => function_exists('openssl_sign'),
  'data_writable' => is_dir(DATA) && is_writable(DATA),
  'project_id' => PROJECT_ID,
  'subject_ok' => (bool) preg_match('#^(mailto:[^@\s]+@[^@\s]+\.[^@\s]+|https://\S+)$#', VAPID_SUBJECT),
  'private_key_ok' => (bool) $pk,
  'public_matches_private' => $derivedOk,
  'public_matches_app' => VAPID_PUBLIC === APP_PUBLIC_KEY,
  'devices' => count($subs),
  'devices_by_role' => $roles,
]);
