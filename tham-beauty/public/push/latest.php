<?php
// Lu par le service worker quand un push arrive : renvoie (et vide) les messages en attente pour cet appareil.
require __DIR__ . '/lib.php';
$def = ['title' => 'THAM BEAUTY', 'body' => 'Nouvelle alerte. Ouvrez l’application.', 'url' => './', 'tag' => 'tb-sale'];
$e = preg_replace('/[^a-f0-9]/', '', (string) ($_GET['e'] ?? ''));
if (strlen($e) !== 64) out($def);
$q = store_read('q_' . $e);
if (is_file(DATA . '/q_' . $e . '.json')) @unlink(DATA . '/q_' . $e . '.json');
if (!$q) out($def);
$last = end($q);
if (count($q) > 1) {
  $sales = array_values(array_filter($q, function ($m) { return ($m['kind'] ?? '') === 'sale'; }));
  if (count($sales) === count($q)) { // plusieurs ventes à la suite : un seul message groupé
    $tot = []; foreach ($sales as $m) { $c = $m['currency'] ?? 'HTG'; $tot[$c] = ($tot[$c] ?? 0) + (float) ($m['total'] ?? 0); }
    $parts = []; foreach ($tot as $c => $v) $parts[] = number_format($v, $c === 'HTG' ? 0 : 2, '.', ',') . ' ' . $c;
    $last['title'] = '💰 ' . count($sales) . ' nouvelles ventes · ' . implode(' + ', $parts);
    $last['body'] = implode("\n", array_map(function ($m) { return strtok($m['body'], "\n"); }, array_slice($sales, -4)));
  } else {
    $last['title'] = '🔔 ' . count($q) . ' nouvelles alertes THAM BEAUTY';
    $last['body'] = implode("\n", array_map(function ($m) { return $m['title']; }, array_slice($q, -4)));
    $last['tag'] = 'tb-group';
  }
}
unset($last['kind'], $last['total'], $last['currency']);
out($last);
