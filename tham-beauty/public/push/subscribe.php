<?php
// Enregistre / retire l'abonnement push d'un appareil. Le profil (rôle, magasins) est lu avec le jeton de l'utilisateur lui-même.
require __DIR__ . '/lib.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['error' => 'POST'], 405);
[$b, $uid, $tok] = require_user();
$sub = $b['subscription'] ?? null;
$endpoint = is_array($sub) ? ($sub['endpoint'] ?? '') : ($b['endpoint'] ?? '');
if (!preg_match('#^https://#', $endpoint)) out(['error' => 'Abonnement invalide'], 400);
$key = sub_key($endpoint);
if (($b['action'] ?? '') === 'unsubscribe') { store_update('subs', function ($s) use ($key) { unset($s[$key]); return $s; }); out(['ok' => true]); }
$u = fs_get('users/' . $uid, $tok);
if (!$u || ($u['active'] ?? false) !== true) out(['error' => 'Compte non autorisé'], 403);
$perms = is_array($u['perms'] ?? null) ? $u['perms'] : [];
$role = $u['role'] ?? '';
$locs = is_array($u['locationIds'] ?? null) ? $u['locationIds'] : [];
$rec = ['uid' => $uid, 'name' => $u['name'] ?? '', 'role' => $role, 'sales' => $role === 'admin' || in_array('sales.write', $perms) || in_array('sales.pay', $perms), 'all' => $role === 'admin' || in_array('locations.all', $perms) || count($locs) === 0, 'locs' => $locs, 'endpoint' => $endpoint, 'at' => time()];
if ($role === 'livreur') out(['ok' => true, 'skipped' => 'livreur']); // un livreur n'a pas besoin de recevoir ces alertes
store_update('subs', function ($s) use ($key, $rec) { $s[$key] = $rec; return $s; });
out(['ok' => true, 'key' => $key]);
