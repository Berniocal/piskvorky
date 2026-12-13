# Piškvorky na dvou telefonech

Samostatná zkušební verze vedle stávajících online piškvorek. Původní hra i žebříček zůstávají beze změny.

## Tichá hra přes Wi-Fi

1. Oba telefony připojte ke stejné Wi-Fi nebo k hotspotu jednoho z nich.
2. První hráč zvolí **Založit přes Wi-Fi** a ukáže pozvánku. Druhý zvolí **Připojit přes Wi-Fi** a pozvánku naskenuje.
3. Hostitel vybere **Načíst odpověď**, naskenuje QR z druhého telefonu a spustí hru.

Tahy se přenášejí přímo mezi telefony. Po načtení aplikace není potřeba internet; hra nepoužívá mikrofon ani reproduktor. Kamera je jen na místní čtení QR kódů. Verze 4 používá velké černobílé kódy s kratšími daty; na obou telefonech otevři stejnou verzi. Místo kamery jde zkopírovat a vložit oba připojovací kódy. Jestli síť blokuje spojení mezi jednotlivými telefony, zkuste jinou Wi-Fi nebo hotspot.

## Zvuková záloha a hra na jednom telefonu

Pod volbou **Hrát přes zvuk** zůstává párování pětimístným kódem a přenos v pásmu 1,05–2,97 kHz. Aplikace zvuk neukládá ani nikam neposílá. Při ztrátě tahu ho automaticky zkusí odeslat znovu a po vyčerpání pokusů nabídne **Poslat tah znovu**. Zvuková záloha nepotřebuje společnou síť.

Testy: `node testy/prenos.mjs` prověří pravidla a zvukové zprávy, `node testy/lan-kod.mjs` místní připojovací kódy a odmítnutí nepodporovaných adres. Offline mezipaměť má rozsah jen této zkušební složky.
