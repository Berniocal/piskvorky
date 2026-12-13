# Piškvorky přes zvuk, testovací režim

Samostatný prototyp vedle původních online piškvorek. Nepotřebuje herní server ani Bluetooth. Po prvním načtení a uložení do offline mezipaměti nepotřebuje ani internet. Mikrofon a reproduktor zařízení se používají pouze při spojování a hře; aplikace zvuk neukládá ani nikam neposílá.

Na telefonu hostitele zvol **Založit hru**. Na druhém telefonu zadej stejný pětimístný kód, zvol **Připojit se** a přijmi pozvánku. Hostitel pak spustí hru. Ztracený tah se zkusí odeslat znovu a po vyčerpání pokusů lze použít tlačítko **Poslat tah znovu**. Opakované zprávy nevytvářejí duplicitní tahy.

Přenos používá sérii krátkých tónů v pásmu 1,05–2,97 kHz, úvodní rytmus pro synchronizaci, kontrolu zprávy a potvrzení pořadového čísla tahu. Offline mezipaměť má rozsah jen této složky. Stávající online hra se nemění.

Test základních pravidel a zvukové simulace: `node testy/prenos.mjs` z adresáře této zkušební verze. První verze se při praktické zkoušce nechytala. Tato verze ukazuje skutečnou úroveň mikrofonu i stav dekódování; přenos upravené verze je ještě třeba ověřit na dvou fyzických telefonech.
