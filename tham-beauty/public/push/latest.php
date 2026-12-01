<?php
// Lu par le service worker quand un push arrive : renvoie (et vide) les messages en attente pour cet appareil.
require __DIR__ . '/lib.php';
$e = preg_replace('/[^a-f0-9]/', '', (string) ($_GET['e'] ?? ''));
if (strlen($e) !== 64) out(['title' => 'THAM BEAUTY', 'body' => 'Nouvelle alerte. Ouvrez l’application.', 'url' => './']);
$q = store_read('q_' . $e);
if (is_file(DATA . '/q_' . $e . '.json')) @unlink(DATA . '/q_' . $e . '.json');
if (!$q) out(['title' => 'THAM BEAUTY', 'body' => 'Nouvelle alerte. Ouvrez l’application.', 'url' => './']);
$last = end($q);
if (count($q) > 1) { $last['title'] = 'THAM BEAUTY — ' . count($q) . ' alertes'; $last['body'] = implode("\n", array_map(function ($m) { return $m['body']; }, array_slice($q, -3))); }
out($last);
