# Asistan WhatsApp — Pakè (a)

## Sa pakè sa a fè
- App la pibliye yon katalòg (non, pri, stòk disponib) nan Firestore `assistantCatalog/main` — **sèlman lè admin aktive l**, pa gen kous achte, founisè, kliyan.
- Nouvo paj **Commandes WhatsApp** (admin sèlman) : aktive/dezaktive asistan an, wè kòmand yo (an atant / traitées / annulées), bouton WhatsApp pou kontakte kliyan.
- Nouvo règ Firestore `firestore-44.rules` : yon kont teknik `assistant@thambeautyht.com` ka sèlman li katalòg la epi kreye kòmand "an atant". Li pa ka touche anyen lòt.

## Etap yo
1. GitHub → Add file → Upload files : mete fichye yo (menm kote yo ye a) → Commit. Tann Actions vèt.
2. Firebase Console → Firestore → Règ : kole tout kontni `firestore-44.rules` → **Publier**.
3. Firebase Console → Authentication → Users → **Add user** :
   - Imèl : `assistant@thambeautyht.com`
   - Modpas : yon modpas long (20+ karaktè). **Pa voye l nan chat.** Kenbe l pou pita (Secrets Cloudflare).
   - Pa kreye pwofil pou kont sa a nan app la.
4. Louvri app la (admin) → menu **Commandes WhatsApp** → **Activer**. Apre ~10 segonn, ou dwe wè "Catalogue publié : N articles".
5. Verifye nan Firebase Console → Firestore → `assistantCatalog` → `main` : gen `items`.

## Nòt sekirite
- Pa janm efase kont `assistant@…` san w pa chanje règ la (yon moun ta ka anrejistre imèl sa a).
- Katalòg la mete ajou sèlman lè yon admin gen app la louvri.
