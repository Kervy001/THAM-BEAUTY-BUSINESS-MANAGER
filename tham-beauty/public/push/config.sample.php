<?php
// Copiez ce fichier en config.php sur Hostinger (File Manager → public_html/push/) et remplissez-le.
// NE METTEZ JAMAIS config.php dans GitHub.
define('PROJECT_ID', 'tham-beauty');
define('VAPID_SUBJECT', 'mailto:votre-email@exemple.com');
define('VAPID_PUBLIC', 'COLLER_LA_CLE_PUBLIQUE');
define('VAPID_PRIVATE_PEM', <<<'PEM'
COLLER_LA_CLE_PRIVEE_PEM
PEM);
