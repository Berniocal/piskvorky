# Piškvorky na dvou telefonech

Samostatná zkušební verze vedle stávajících online piškvorek. Původní hra i žebříček zůstávají beze změny.

## Pětimístný kód, když je k dispozici internet

Oba mobily připoj ke stejné Wi-Fi. Na prvním vyber **Založit s kódem** (kód si můžeš zvolit nebo nechat vylosovat), na druhém zadej stejných pět číslic a vyber **Připojit kódem**. Párování používá veřejný server PeerJS pouze k předání spojovacích údajů. Po navázání přímého spojení se server odpojí, tahy se posílají mezi mobily a internet už není potřeba. Není potřeba účet, kamera ani mikrofon. Pokud síť nebo služba párování není dostupná, použij QR.

## Tichá hra přes Wi-Fi s QR

1. Oba telefony připojte ke stejné Wi-Fi nebo k hotspotu jednoho z nich.
2. První hráč zvolí **Založit přes QR** a ukáže pozvánku. Druhý zvolí **Připojit přes QR** a pozvánku naskenuje.
3. Hostitel vybere **Načíst odpověď**, naskenuje QR z druhého telefonu a spustí hru.

Tahy se přenášejí přímo mezi telefony. Po načtení aplikace není potřeba internet; hra nepoužívá mikrofon ani reproduktor. Kamera je jen na místní čtení QR kódů. QR režim používá velké černobílé kódy s kratšími daty; na obou telefonech otevři stejnou verzi. Místo kamery jde zkopírovat a vložit oba připojovací kódy. Jestli síť blokuje spojení mezi jednotlivými telefony, zkuste jinou Wi-Fi nebo hotspot.

## Zvuková záloha a hra na jednom telefonu

Pod volbou **Hrát přes zvuk** zůstává párování pětimístným kódem a přenos v pásmu 1,05–2,97 kHz. Aplikace zvuk neukládá ani nikam neposílá. Při ztrátě tahu ho automaticky zkusí odeslat znovu a po vyčerpání pokusů nabídne **Poslat tah znovu**. Zvuková záloha nepotřebuje společnou síť.

Testy: `node testy/prenos.mjs` prověří pravidla a zvukové zprávy, `node testy/lan-kod.mjs` místní připojovací kódy a odmítnutí nepodporovaných adres. Offline mezipaměť má rozsah jen této zkušební složky.
