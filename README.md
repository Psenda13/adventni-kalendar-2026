# Vánoční kalendář 2026

Responzivní interaktivní kalendář od 24. do 31. prosince 2026. Aplikace je
hostovaná zdarma na GitHub Pages; e-mailové účty a sdílený obsah zajišťuje
bezplatná úroveň Supabase.

## Jednorázové nastavení

1. Založte bezplatný projekt na [Supabase](https://supabase.com/).
2. V SQL Editoru spusťte celý soubor [`supabase/setup.sql`](supabase/setup.sql).
   Před spuštěním nahraďte `SPRAVCE@EMAIL.CZ` svou e-mailovou adresou správce.
3. V Supabase otevřete **Project Settings → API** a vložte Project URL,
   `anon`/publishable klíč a e-mail správce do [`supabase-config.js`](supabase-config.js).
4. V **Authentication → URL Configuration** nastavte Site URL a přidejte
   adresu GitHub Pages webu mezi Redirect URLs. Ponechte zapnuté potvrzení
   e-mailu.
5. Nahrajte změny do tohoto repozitáře. GitHub Actions web automaticky nasadí
   na `https://psenda13.github.io/adventni-kalendar-2026/`.

Návštěvníci se registrují e-mailem a heslem a potvrzují e-mail. Jen účet
odpovídající adrese správce z SQL nastavení uvidí správu kalendáře. Změny
obsahu se ukládají do Supabase a jsou sdílené s přihlášenými návštěvníky.

## Použití

- Správce upravuje nadpisy, barvy, pozadí, počet a obsah okének.
- Okénka jsou dostupná podle data v časovém pásmu Europe/Prague; správce je
  může otevřít kdykoli pro náhled.
- Do okének lze vložit text, obrázek, YouTube video, odkaz, překvapení, úkol
  a kvíz s bodováním.
- Tlačítko **Nainstalovat aplikaci** nabídne instalaci PWA na Androidu;
  na iPhonu zobrazí postup Sdílet → Přidat na plochu.

Hesla ani tajný service-role klíč se do webu nevkládají. Veřejný anon klíč
je určený pro klientskou aplikaci a přístup k datům chrání Row Level Security.
