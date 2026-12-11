# BUILDORA AI

**DESCRIBE IT • BUILD IT • DEPLOY IT**

BUILDORA AI se yon pwojè endepandan. Li pa melanje ak MYSTRO TV, MYSTRO Shop, FINEDU GLOBAL oswa lòt aplikasyon.

## Sa ki deja nan depo a
- Dashboard adaptatif ak koòdone an Français, English, Kreyòl ak Español.
- Paj enskripsyon/koneksyon prepare pou Supabase Auth.
- PWA shell ak sèvis worker.
- Pwojè kapab rete kòm bouyon lokal; apre koneksyon Supabase, dashboard la kapab kreye epi chaje pwojè cloud yo.
- Schema baz done pou kont, pwojè, vèsyon, fichye, travay, kredi, peman ak abònman pa aplikasyon.
- Edge Functions pou kreye/list pwojè, li rezime kont, mete travay nan keu ak rezèvasyon kredi bò sèvè, epi bay katalòg pri piblik ki sèlman montre opsyon admin aktive yo.
- Migrasyon SQL 007 pou kontwòl pri admin-only, ak plan abònman chak mwa apa pou chak app kliyan.
- Pipeline GitHub Actions ki deja konstwi yon APK debug kòm artifact tès.

## Sa ki poko fonksyone an pwodiksyon
- Pwojè Supabase BUILDORA a poko konekte; migrations ak Edge Functions poko deplwaye.
- Motè AI ak worker ki egzekite jenerasyon, modifye, tès ak reparasyon kòd poko konstwi.
- PayPal order capture/webhook verification ak otomatikman ajoute kredi poko aktive.
- Abònman chak mwa pou chak app ak sispansyon hosting poko aktive.
- Hosting/deployment kliyan ak depo cloud pa aktive.
- APK ki sòti nan pipeline la se **debug APK**, pa yon APK release ki siyen pou distribisyon piblik.

## Règ pwodwi
- Kliyan pa bezwen GitHub pou kreye oswa jere aplikasyon yo.
- GitHub kapab sèvi kòm backup opsyonèl pou sous kòd.
- Kredi konstriksyon yo separe ak abònman administrasyon chak aplikasyon.
- PayPal se metòd peman ki prevwa pou toude.
- Lè abònman yon app fini, kòd ak done yo dwe rete konsève epi ekspòtabil.
- Admin kontwole pri, pake kredi, pri pa operasyon, frè administrasyon chak app, limit ak konfigirasyon PayPal.
- Pa pwomèt hosting san limit oswa APK/AAB release jiskaske sèvis yo konekte e teste.

## Backend
Swiv `docs/CONNECT_BACKEND.md` pou kreye epi konekte yon pwojè Supabase apa pou BUILDORA. Pa janm sèvi ak baz done yon lòt app.
