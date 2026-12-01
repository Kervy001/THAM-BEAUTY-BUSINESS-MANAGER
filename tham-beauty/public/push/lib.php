<?php
// THAM BEAUTY — notifications push (Web Push, sans bibliothèque externe).
// Dépend de config.php (à déposer UNIQUEMENT sur Hostinger, jamais dans GitHub).
if (!file_exists(__DIR__ . '/config.php')) { http_response_code(503); header('Content-Type: application/json'); echo '{"error":"config.php manquant"}'; exit; }
require __DIR__ . '/config.php'; // définit PROJECT_ID, VAPID_PUBLIC, VAPID_PRIVATE_PEM, VAPID_SUBJECT
const DATA = __DIR__ . '/data';
if (!is_dir(DATA)) { @mkdir(DATA, 0700, true); }
if (!file_exists(DATA . '/.htaccess')) { @file_put_contents(DATA . '/.htaccess', "Require all denied\nDeny from all\n"); }

function out($arr, $code = 200) { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store'); echo json_encode($arr); exit; }
function body_json() { $j = json_decode(file_get_contents('php://input'), true); return is_array($j) ? $j : []; }
function b64u($s) { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function b64u_dec($s) { return base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4)); }

function http($method, $url, $headers = [], $body = null) {
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 12, CURLOPT_HEADER => true]);
  if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
  $res = curl_exec($ch);
  $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $hs = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
  curl_close($ch);
  return [$code, $res === false ? '' : substr($res, $hs), $res === false ? '' : substr($res, 0, $hs)];
}

// ---- Petit magasin JSON verrouillé ----
function store_update($name, $fn) {
  $f = DATA . '/' . $name . '.json';
  $h = fopen($f, 'c+'); flock($h, LOCK_EX);
  $cur = json_decode(stream_get_contents($h), true); if (!is_array($cur)) $cur = [];
  $new = $fn($cur);
  ftruncate($h, 0); rewind($h); fwrite($h, json_encode($new)); fflush($h); flock($h, LOCK_UN); fclose($h);
  return $new;
}
function store_read($name) { $f = DATA . '/' . $name . '.json'; $j = file_exists($f) ? json_decode(file_get_contents($f), true) : []; return is_array($j) ? $j : []; }

// ---- Vérification du jeton Firebase (ID token) ----
function google_certs() {
  $f = DATA . '/certs.json';
  if (file_exists($f)) { $c = json_decode(file_get_contents($f), true); if (is_array($c) && ($c['exp'] ?? 0) > time()) return $c['keys']; }
  [$code, $b, $h] = http('GET', 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  $keys = json_decode($b, true);
  if ($code !== 200 || !is_array($keys)) return [];
  $ttl = 3600; if (preg_match('/max-age=(\d+)/i', $h, $m)) $ttl = (int) $m[1];
  file_put_contents($f, json_encode(['exp' => time() + $ttl, 'keys' => $keys]));
  return $keys;
}
function verify_id_token($jwt, $certs = null) {
  $p = explode('.', (string) $jwt); if (count($p) !== 3) return null;
  $head = json_decode(b64u_dec($p[0]), true); $pay = json_decode(b64u_dec($p[1]), true);
  if (!is_array($head) || !is_array($pay) || ($head['alg'] ?? '') !== 'RS256') return null;
  $certs = $certs ?? google_certs();
  $cert = $certs[$head['kid'] ?? ''] ?? null; if (!$cert) return null;
  if (openssl_verify($p[0] . '.' . $p[1], b64u_dec($p[2]), $cert, OPENSSL_ALGO_SHA256) !== 1) return null;
  if (($pay['aud'] ?? '') !== PROJECT_ID || ($pay['iss'] ?? '') !== 'https://securetoken.google.com/' . PROJECT_ID) return null;
  if (($pay['exp'] ?? 0) < time() || empty($pay['sub'])) return null;
  return $pay; // $pay['sub'] = uid
}
function require_user() {
  $b = body_json(); $tok = $b['idToken'] ?? '';
  $pay = verify_id_token($tok); if (!$pay) out(['error' => 'Jeton invalide'], 401);
  return [$b, $pay['sub'], $tok];
}

// ---- Lecture Firestore (REST) avec le jeton de l'utilisateur : les règles de sécurité s'appliquent à lui ----
function fv($v) {
  if (isset($v['stringValue'])) return $v['stringValue'];
  if (isset($v['integerValue'])) return (int) $v['integerValue'];
  if (isset($v['doubleValue'])) return (float) $v['doubleValue'];
  if (isset($v['booleanValue'])) return (bool) $v['booleanValue'];
  if (isset($v['timestampValue'])) return $v['timestampValue'];
  if (array_key_exists('nullValue', $v)) return null;
  if (isset($v['mapValue'])) { $o = []; foreach (($v['mapValue']['fields'] ?? []) as $k => $x) $o[$k] = fv($x); return $o; }
  if (isset($v['arrayValue'])) { $o = []; foreach (($v['arrayValue']['values'] ?? []) as $x) $o[] = fv($x); return $o; }
  return null;
}
function fs_get($path, $idToken) {
  [$code, $b] = http('GET', 'https://firestore.googleapis.com/v1/projects/' . PROJECT_ID . '/databases/(default)/documents/' . $path, ['Authorization: Bearer ' . $idToken]);
  if ($code !== 200) return null;
  $d = json_decode($b, true); if (!is_array($d)) return null;
  $o = []; foreach (($d['fields'] ?? []) as $k => $x) $o[$k] = fv($x); return $o;
}

// ---- Web Push : signature VAPID (ES256) ----
function der_to_raw($der) {
  $o = 2; if (ord($der[1]) & 0x80) $o += ord($der[1]) & 0x7f;
  $rl = ord($der[$o + 1]); $r = substr($der, $o + 2, $rl); $o += 2 + $rl;
  $sl = ord($der[$o + 1]); $s = substr($der, $o + 2, $sl);
  $r = ltrim($r, "\0"); $s = ltrim($s, "\0");
  return str_pad($r, 32, "\0", STR_PAD_LEFT) . str_pad($s, 32, "\0", STR_PAD_LEFT);
}
function vapid_jwt($endpoint) {
  $u = parse_url($endpoint);
  $aud = $u['scheme'] . '://' . $u['host'] . (isset($u['port']) ? ':' . $u['port'] : '');
  $in = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.' . b64u(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => VAPID_SUBJECT]));
  openssl_sign($in, $der, VAPID_PRIVATE_PEM, OPENSSL_ALGO_SHA256);
  return $in . '.' . b64u(der_to_raw($der));
}
// Notification « vide » : le service worker va lire le texte dans latest.php (aucun chiffrement de contenu nécessaire)
function send_push($endpoint) {
  [$code] = http('POST', $endpoint, ['Authorization: vapid t=' . vapid_jwt($endpoint) . ', k=' . VAPID_PUBLIC, 'TTL: 86400', 'Urgency: high', 'Content-Length: 0'], '');
  return $code;
}
function sub_key($endpoint) { return hash('sha256', $endpoint); }
