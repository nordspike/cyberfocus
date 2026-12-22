package team

import (
	"strconv"
	"strings"
)

// The staff notice (GDPR Art. 13), in English and in formal Estonian. It says what this build does: nothing is sent,
// and the firm sees only a report the person saves and sends. A firm may give its own words in org.json; a change to
// what the program records or sends is a change here, and a new notice version for every firm.

const noticeEN = `{firm} uses CYBERFOCUS on this computer. This notice says what it records, why, who sees it, how long it is kept and what your rights are. It is shown before anything is recorded.

Why. To help you keep time for focused work, to plan work and to see where working time goes. The legal basis is the legitimate interest of {firm} (GDPR Article 6(1)(f)), not your consent.

What is recorded on this computer while the record is on: the app in front; in a browser with the CYBERFOCUS extension, the site and the page's title; when the computer sits idle; pauses; your answers to the check-in question; your blocks (start, length, steps, breaks). The record runs whenever it is on, also outside working hours: pause it or switch it off for private use. Never recorded: the keys you press, what a page holds, private windows, the camera or the microphone.

Pictures of the screen are off when CYBERFOCUS is installed. If you switch them on for yourself, they stay on this computer for the days Settings names (14 unless you change it), are never in a report and are never sent.

Where it stays: in a folder on this computer. The program sends nothing anywhere.

Who sees it: you, under Week. {firm} sees only a report file that you save and send yourself. "What {firm} sees", under Week, shows that report field by field before you send it: four weeks of days, apps and sites with their time, your check-in answers, your blocks as numbers, your lines for the day, and the windows open when the report is made, with their titles.

How long: on this computer until you delete it (deleting a day's file deletes that day). {firm} keeps a report you send for {keep} at most, then deletes it.

Your rights: you may pause the record or switch it off under Week. You may ask {firm} for a copy of what it holds about you, ask for it to be corrected or deleted, and object to the processing. You may complain to the Estonian Data Protection Inspectorate (Andmekaitse Inspektsioon, www.aki.ee). Questions: {contact}.`

const noticeET = `{firm} kasutab selles arvutis rakendust CYBERFOCUS. See teade selgitab, mida rakendus salvestab, miks, kes andmeid näeb, kui kaua neid hoitakse ja millised on Teie õigused. Teade kuvatakse enne, kui midagi salvestatakse.

Eesmärk. Aidata Teil hoida aega keskendunud tööks, planeerida tööd ja näha, kuhu tööaeg kulub. Õiguslik alus on tööandja ({firm}) õigustatud huvi (isikuandmete kaitse üldmääruse artikli 6 lõike 1 punkt f), mitte Teie nõusolek.

Mida selles arvutis salvestatakse, kui salvestamine on sisse lülitatud: esiplaanil olev rakendus; CYBERFOCUSe laiendiga brauseris veebisait ja lehe pealkiri; millal arvutit ei kasutata; pausid; Teie vastused korduvale küsimusele „Mida Te tegite?“; Teie fookusplokid (algus, pikkus, sammud, pausid). Salvestamine toimub alati, kui see on sisse lülitatud, ka väljaspool tööaega: isiklikuks kasutuseks peatage see või lülitage see välja. Kunagi ei salvestata vajutatud klahve, veebilehe sisu, privaatseid aknaid, kaamerat ega mikrofoni.

Ekraanipildid on paigaldamisel välja lülitatud. Kui Te lülitate need enda jaoks sisse, jäävad need sellesse arvutisse seadetes määratud päevadeks (vaikimisi 14), ei satu kunagi aruandesse ja neid ei saadeta kuhugi.

Kus andmed asuvad: kaustas selles arvutis. Programm ei saada midagi kuhugi.

Kes andmeid näeb: Teie, vaates „Week“. Tööandja näeb ainult aruandefaili, mille Te ise salvestate ja saadate. Vaates „Week“ näitab nupp „What {firm} sees“ seda aruannet enne saatmist väli välja haaval: neli nädalat päevi, rakendused ja veebisaidid koos ajaga, Teie vastused, fookusplokid numbritena, päeva read ning aruande tegemise hetkel avatud aknad koos pealkirjadega.

Kui kaua: selles arvutis seni, kuni Te andmed kustutate (päeva faili kustutamine kustutab selle päeva). Tööandja hoiab Teie saadetud aruannet kuni {keepET} ja kustutab selle seejärel.

Teie õigused: Te võite salvestamise vaates „Week“ peatada või välja lülitada. Teil on õigus küsida tööandjalt koopiat Teie kohta hoitavatest andmetest, nõuda nende parandamist või kustutamist ning esitada töötlemisele vastuväide. Teil on õigus pöörduda Andmekaitse Inspektsiooni poole (www.aki.ee). Küsimused: {contact}.`

// Text is the notice in English and Estonian: the firm's own words, or the template filled in.
func Text(o Org) (en, et string) {
	if o.EN != "" {
		return o.EN, o.ET
	}
	n := strconv.Itoa(o.Keep)
	months, kuud := n+" months", n+" kuud"
	if o.Keep == 1 {
		months, kuud = "1 month", "1 kuu"
	}
	fill := strings.NewReplacer("{firm}", o.Name, "{contact}", o.Contact, "{keep}", months, "{keepET}", kuud)
	return fill.Replace(noticeEN), fill.Replace(noticeET)
}
