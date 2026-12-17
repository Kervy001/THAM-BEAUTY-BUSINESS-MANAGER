<?php
// Appelé par l'appli (livreur après confirmation, vendeur après une vente). Le serveur relit la vente avec le jeton du livreur (règles Firestore),
// puis réveille les téléphones des administrateurs et de l'équipe du magasin concerné.
require __DIR__ . '/lib.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['error' => 'POST'], 405);
[$b, $uid, $tok] = require_user();
function money_txt($n, $cur) { return number_format((float) $n, $cur === 'HTG' ? 0 : 2, '.', ',') . ' ' . $cur; }
function clean_txt($v, $n = 60) { return mb_substr(trim(preg_replace('/\s+/', ' ', strip_tags((string) $v))), 0, $n); }
if (($b['kind'] ?? '') === 'test') { // test : on réveille les appareils de l'utilisateur lui-même et on dit ce qui s'est passé
  $mine = 0; $codes = [];
  foreach (store_read('subs') as $key => $sub) {
    if (($sub['uid'] ?? '') !== $uid) continue;
    $mine++;
    $m = ['kind' => 'test', 'tag' => 'tb-test', 'title' => 'Test THAM BEAUTY', 'body' => 'Les notifications fonctionnent sur cet appareil.', 'url' => './', 'at' => time()];
    store_update('q_' . $key, function ($q) use ($m) { $q[] = $m; return array_slice($q, -8); });
    $codes[] = send_push($sub['endpoint']);
  }
  out(['ok' => true, 'devices' => $mine, 'codes' => $codes]);
}
if (($b['kind'] ?? '') === 'wa') { // commande ou question reçue par l'assistant WhatsApp : relue avec le jeton du compte « assistant » (règles Firestore), puis les administrateurs sont réveillés
  $oid = preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($b['orderId'] ?? ''));
  if ($oid === '') out(['error' => 'orderId'], 400);
  $o = fs_get('whatsappOrders/' . $oid, $tok);
  if (!$o) out(['error' => 'Commande introuvable'], 404);
  $created = strtotime((string) ($o['createdAt'] ?? '')) ?: 0;
  if ($created < time() - 600) out(['error' => 'Commande trop ancienne'], 400);
  $isQ = ($o['kind'] ?? '') === 'question';
  $who = clean_txt($o['customerName'] ?? '', 30) ?: clean_txt($o['phone'] ?? '', 20);
  $n = is_array($o['lines'] ?? null) ? count($o['lines']) : 0;
  $m = ['kind' => 'wa', 'tag' => 'tb-wa', 'title' => $isQ ? 'Question d’un client WhatsApp' : 'Nouvelle commande WhatsApp',
    'body' => $isQ ? $who . "\n" . clean_txt($o['note'] ?? '', 90) : $who . "\n" . $n . ' article' . ($n > 1 ? 's' : '') . ' · ' . money_txt($o['totalHTG'] ?? 0, 'HTG'),
    'url' => './#/commandes-whatsapp', 'at' => time()];
  $dup = false;
  store_update('done', function ($d) use ($oid, &$dup) { $k = $oid . '_wa'; if (isset($d[$k])) { $dup = true; return $d; } $d[$k] = time(); return $d; });
  if ($dup) out(['ok' => true, 'duplicate' => true]);
  $sent = 0; $dead = [];
  foreach (store_read('subs') as $key => $sub) {
    if (($sub['role'] ?? '') !== 'admin') continue;
    store_update('q_' . $key, function ($q) use ($m) { $q[] = $m; return array_slice($q, -8); });
    $code = send_push($sub['endpoint']);
    if ($code >= 200 && $code < 300) $sent++; elseif ($code === 404 || $code === 410) $dead[] = $key;
  }
  if ($dead) store_update('subs', function ($s2) use ($dead) { foreach ($dead as $k) unset($s2[$k]); return $s2; });
  out(['ok' => true, 'sent' => $sent]);
}
$saleId = preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($b['saleId'] ?? ''));
if ($saleId === '') out(['error' => 'saleId'], 400);
$kind = in_array($b['kind'] ?? 'delivery', ['sale', 'assign']) ? $b['kind'] : 'delivery';
$s = fs_get('sales/' . $saleId, $tok);
if (!$s) out(['error' => 'Vente introuvable'], 404);
$loc = $s['locationId'] ?? '';
$locName = clean_txt($b['locationName'] ?? '', 40);
$customer = clean_txt($s['customerName'] ?? '', 40);
if ($kind === 'assign') {
  // Nouvelle livraison attribuée : seul le vendeur qui a créé la vente (moins de 10 min) peut réveiller le téléphone du livreur concerné
  if (($s['sellerId'] ?? '') !== $uid) out(['error' => 'Vente introuvable'], 404);
  $created = strtotime((string) ($s['createdAtIso'] ?? '')) ?: 0;
  if ($created < time() - 600) out(['error' => 'Vente trop ancienne'], 400);
  $courierId = (string) (($s['deliveryFee']['courierId'] ?? ''));
  if ($courierId === '') out(['error' => 'Pas de livreur'], 400);
  $stamp = $saleId . '_assign';
  $msg = ['kind' => 'assign', 'tag' => 'tb-assign', 'title' => 'Nouvelle livraison · ' . ($s['number'] ?? ''),
    'body' => $customer . ($s['customerAddress'] ?? '' ? ' · ' . clean_txt($s['customerAddress'], 60) : ''), 'url' => './#/livraison', 'at' => time()];
} elseif ($kind === 'sale') {
  // Nouvelle vente : seul le vendeur qui l'a créée (vente de moins de 10 min) peut déclencher l'alerte ; les administrateurs la reçoivent
  if (($s['sellerId'] ?? '') !== $uid) out(['error' => 'Vente introuvable'], 404);
  $created = strtotime((string) ($s['createdAtIso'] ?? '')) ?: 0;
  if ($created < time() - 600) out(['error' => 'Vente trop ancienne'], 400);
  $stamp = $saleId . '_sale';
  $cur = in_array($s['currency'] ?? '', ['USD', 'HTG']) ? $s['currency'] : 'HTG';
  $total = max(0, (float) ($b['total'] ?? 0));
  $items = 0; foreach (($s['lines'] ?? []) as $l) $items += (float) ($l['qty'] ?? 0);
  $items = (int) round($items);
  $msg = ['kind' => 'sale', 'tag' => 'tb-sale', 'total' => $total, 'currency' => $cur, 'title' => 'Nouvelle vente · ' . money_txt($total, $cur),
    'body' => ($s['number'] ?? '') . ' · ' . $customer . "\n" . clean_txt($s['sellerName'] ?? '', 30) . ($locName ? ' · ' . $locName : '') . ' · ' . $items . ' article' . ($items > 1 ? 's' : ''),
    'url' => './#/ventes/' . $saleId, 'at' => time()];
} else {
  $r = $s['deliveryResult'] ?? null;
  if (!is_array($r) || ($r['byId'] ?? '') !== $uid) out(['error' => 'Livraison introuvable'], 404);
  $status = $r['status'] ?? '';
  if (!in_array($status, ['livre', 'echoue', 'verifier'])) out(['error' => 'statut'], 400);
  $stamp = $saleId . '_' . $status . '_' . substr(hash('sha256', (string) ($r['at'] ?? '')), 0, 8);
  $num = $s['number'] ?? '';
  $who = clean_txt($r['byName'] ?? 'livreur', 30);
  if ($status === 'livre') { $title = 'Livraison réussie · ' . $num; $body = $customer . "\n" . $who . ($locName ? ' · ' . $locName : ''); }
  elseif ($status === 'echoue') { $title = 'Livraison échouée · ' . $num; $body = $customer . ' · ' . clean_txt($r['reasonLabel'] ?? 'échec', 50) . "\n" . $who; }
  else {
    $c = $r['collected'] ?? []; $e = $r['expected'] ?? [];
    $title = 'Livraison à vérifier · ' . $num;
    $body = $who . ' a remis ' . money_txt($c['amount'] ?? 0, ($c['currency'] ?? 'HTG') === 'USD' ? 'USD' : 'HTG') . ' sur ' . money_txt($e['amount'] ?? 0, ($e['currency'] ?? 'HTG') === 'USD' ? 'USD' : 'HTG') . ' · ' . $customer;
  }
  $msg = ['kind' => 'delivery', 'tag' => 'tb-delivery', 'title' => $title, 'body' => $body, 'url' => './#/ventes/' . $saleId, 'at' => time()];
}
$dup = false;
store_update('done', function ($d) use ($stamp, &$dup) { if (isset($d[$stamp])) { $dup = true; return $d; } $d[$stamp] = time(); foreach ($d as $k => $t) if ($t < time() - 7 * 86400) unset($d[$k]); return $d; });
if ($dup) out(['ok' => true, 'duplicate' => true]);
$sent = 0; $dead = [];
foreach (store_read('subs') as $key => $sub) {
  if (($sub['uid'] ?? '') === $uid) continue;
  if ($kind === 'assign') { if (($sub['role'] ?? '') !== 'livreur' || ($sub['courierId'] ?? '') !== $courierId) continue; }
  elseif ($kind === 'sale') { if (($sub['role'] ?? '') !== 'admin') continue; }
  else { if (empty($sub['sales'])) continue; if (empty($sub['all']) && !in_array($loc, $sub['locs'] ?? [])) continue; }
  store_update('q_' . $key, function ($q) use ($msg) { $q[] = $msg; return array_slice($q, -8); });
  $code = send_push($sub['endpoint']);
  if ($code >= 200 && $code < 300) $sent++; elseif ($code === 404 || $code === 410) $dead[] = $key;
}
if ($dead) store_update('subs', function ($s2) use ($dead) { foreach ($dead as $k) unset($s2[$k]); return $s2; });
out(['ok' => true, 'sent' => $sent]);
