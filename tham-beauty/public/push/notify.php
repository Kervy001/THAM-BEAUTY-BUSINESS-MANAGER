<?php
// Appelé par l'appli du livreur juste après sa confirmation. Le serveur relit la vente avec le jeton du livreur (règles Firestore),
// puis réveille les téléphones des administrateurs et de l'équipe du magasin concerné.
require __DIR__ . '/lib.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['error' => 'POST'], 405);
[$b, $uid, $tok] = require_user();
$saleId = preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($b['saleId'] ?? ''));
if ($saleId === '') out(['error' => 'saleId'], 400);
$s = fs_get('sales/' . $saleId, $tok);
$r = $s['deliveryResult'] ?? null;
if (!$s || !is_array($r) || ($r['byId'] ?? '') !== $uid) out(['error' => 'Livraison introuvable'], 404);
$status = $r['status'] ?? '';
if (!in_array($status, ['livre', 'echoue', 'verifier'])) out(['error' => 'statut'], 400);
$stamp = $saleId . '_' . $status . '_' . substr(hash('sha256', (string) ($r['at'] ?? '')), 0, 8);
$dup = false;
store_update('done', function ($d) use ($stamp, &$dup) { if (isset($d[$stamp])) { $dup = true; return $d; } $d[$stamp] = time(); foreach ($d as $k => $t) if ($t < time() - 7 * 86400) unset($d[$k]); return $d; });
if ($dup) out(['ok' => true, 'duplicate' => true]);
$label = ['livre' => 'Livraison réussie', 'echoue' => 'Livraison échouée', 'verifier' => 'Livraison à vérifier'][$status];
$who = $r['byName'] ?? 'livreur';
$text = trim(($s['number'] ?? '') . ' · ' . ($s['customerName'] ?? '') . ' · par ' . $who . ($status === 'echoue' && !empty($r['reasonLabel']) ? ' — ' . $r['reasonLabel'] : ''));
$msg = ['title' => 'THAM BEAUTY — ' . $label, 'body' => $text, 'url' => './#/ventes/' . $saleId, 'at' => time()];
$loc = $s['locationId'] ?? '';
$sent = 0; $dead = [];
foreach (store_read('subs') as $key => $sub) {
  if (($sub['uid'] ?? '') === $uid || empty($sub['sales'])) continue;
  if (empty($sub['all']) && !in_array($loc, $sub['locs'] ?? [])) continue;
  store_update('q_' . $key, function ($q) use ($msg) { $q[] = $msg; return array_slice($q, -5); });
  $code = send_push($sub['endpoint']);
  if ($code >= 200 && $code < 300) $sent++; elseif ($code === 404 || $code === 410) $dead[] = $key;
}
if ($dead) store_update('subs', function ($s2) use ($dead) { foreach ($dead as $k) unset($s2[$k]); return $s2; });
out(['ok' => true, 'sent' => $sent]);
