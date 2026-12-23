"""Käyttöliittymän ulkoasutesti: ajaa oikean käyttöliittymän (app/web) Chromessa keksityillä tiedoilla
ja mittaa jokaisessa tilassa, ikkunakoossa ja kielessä:

  - meneekö jokin ikkunan tai oman alueensa yli (vaakavieritys, leikkautunut painike tai teksti)
  - onko katkaistulle tekstille katkaisumerkki (…) ja vihjeteksti
  - mahtuvatko valintaikkunat ruudulle niin, että niiden painikkeet näkyvät ilman vieritystä
  - toimiiko käyttö taustapäivitysten aikana (vierityskohta, säätimen veto, välilehdet, kuvien lataus)

Ajo:  python installer/ulkoasutesti.py [kuvakansio] [--kuvat]
"""
import io
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

JUURI = Path(__file__).resolve().parent.parent
WEB = JUURI / "app" / "web"
PITKA = "Erittain.pitka.tiedostonimi.jossa.ei.ole.valilyonteja.1987.internal.dvdrip.xvid-ryhma [Remaster 2].avi"


def _kuva(w, h, heikko, siemen=0):
    """Keksitty maisema (oma piirros): heikko = alkuperäinen, muuten remasteroitu."""
    from PIL import Image, ImageDraw, ImageFilter
    s = 2
    im = Image.new("RGB", (w * s, h * s))
    d = ImageDraw.Draw(im)
    W, H = w * s, h * s
    for y in range(H):
        f = y / H
        d.line([(0, y), (W, y)], fill=(int(58 + 150 * f), int(84 + 84 * f), int(120 + 8 * f)))
    cx = W * (0.62 + 0.09 * siemen)
    d.ellipse([cx - H * .11, H * .3, cx + H * .11, H * .52], fill=(250, 214, 160))
    for k, (taso, vari) in enumerate((((.55), (92, 104, 112)), ((.66), (62, 80, 82)), ((.8), (34, 50, 48)))):
        import math
        pts = [(x, H * (taso + .05 * math.sin(x / W * 9 + k * 2 + siemen) + .02 * math.sin(x / W * 31 + k))) for x in range(0, W + 9, 8)]
        d.polygon(pts + [(W, H), (0, H)], fill=vari)
    hx, hy = W * .2, H * .62
    d.rectangle([hx, hy, hx + W * .16, hy + H * .17], fill=(126, 58, 46))
    d.polygon([(hx - W * .015, hy), (hx + W * .08, hy - H * .11), (hx + W * .175, hy)], fill=(48, 38, 38))
    for i in range(3):
        a = hx + W * (.018 + .048 * i)
        d.rectangle([a, hy + H * .05, a + W * .03, hy + H * .1], fill=(252, 224, 150))
    im = im.resize((w, h), Image.LANCZOS)
    if heikko:
        im = im.resize((w // 4, h // 4), Image.BILINEAR).resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.6))
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def tyo(tid, nimi, tila="odottaa", **k):
    t = {"id": tid, "nimi": nimi, "polku": "E:\\Video\\Sarjat ja elokuvat\\" + nimi, "tila": tila, "laji": "video", "lisatty": 1.0,
         "valinta": {}, "liike": {"tila": "ei"},
         "analyysi": {"leveys": 720, "korkeus": 576, "koodekki": "mpeg2video", "kesto": 6078.2, "fps": "25/1", "R": "25/1",
                      "lomitus": "progressiivinen", "tyyppi": "dvd", "suositus": 2, "tekstityksia": 3, "huomiot": [],
                      "rajaus": [0, 8, 720, 560], "dar_levy": "16/9", "harmaa": False,
                      "aaniraidat": [{"i": 0, "kieli": "eng", "koodekki": "ac3", "kanavat": 6, "nimi": ""},
                                     {"i": 1, "kieli": "fin", "koodekki": "ac3", "kanavat": 2, "nimi": "Ohjaajan kommenttiraita ja haastattelut"}],
                      "tekstiraidat": [{"i": i, "kieli": c, "koodekki": "dvd_subtitle", "nimi": ""} for i, c in
                                       enumerate(("fin", "swe", "eng", "ger", "fre", "dan", "nor"))]},
         "geo": {"ow": 2560, "oh": 1406, "suhde": 1.82, "rajaus": [0, 8, 720, 560]},
         "koe": {"tila": "valmis", "tunniste": "t1", "versio": 0, "alkuperainen": True, "vaihtelee": True, "puuttuvat": [],
                 "kuvaus": {"kohina": "kohtalainen", "lohkot": "vahvat", "teravyys": "kohtalainen"},
                 "filmi": {"w": 131, "h": 72, "ajat": [6078.2 * (.04 + .92 * i / 15) for i in range(16)]},
                 "nopeus": {"1": 169.0, "2": 17.7, "3": 16.6, "4": 1.5, "5": 18.4, "6": 0.31},
                 "oletukset": {str(n): {"ai": .8, "rae": .15, "halo": .3, "kohina": .2} for n in range(1, 7)},
                 "kohdat": [{"t": 900, "laji": "tasainen"}, {"t": 3100, "laji": "vaikein"}, {"t": 3180, "laji": "oma"}]}}
    for a, b in k.items():
        t[a] = {**t[a], **b} if isinstance(b, dict) and isinstance(t.get(a), dict) else b
    return t


def kuvatyo(tid, nimi, **k):
    t = {"id": tid, "nimi": nimi, "polku": "E:\\Kuvat\\" + nimi, "tila": "odottaa", "laji": "kuva", "lisatty": 1.0, "valinta": {},
         "analyysi": {"leveys": 1200, "korkeus": 900, "muoto": "jpeg", "laatu": 62, "alfa": False, "tyyppi": "valokuva", "suositus": 2,
                      "huomiot": [], "harmaa": True},
         "geo": {"ow": 2400, "oh": 1800, "suhde": 1.33, "rajaus": [0, 0, 1200, 900], "skaala": "2",
                 "vaihtoehdot": {"1": {"ow": 1200, "oh": 900, "ok": True}, "2": {"ow": 2400, "oh": 1800, "ok": True},
                                 "4": {"ow": 4800, "oh": 3600, "ok": False}, "naytto": {"ow": 1920, "oh": 1440, "ok": True}}},
         "koe": {"tila": "valmis", "tunniste": "k1", "versio": 0, "puuttuvat": [], "aika": {"1": 1, "2": 3, "3": 3, "4": 14, "5": 3},
                 "kuvaus": {"kohina": "vahva", "lohkot": "selvat", "teravyys": "pehmea"},
                 "alueet": [[100, 100, 500, 375], [500, 300, 500, 375], [600, 480, 500, 375]],
                 "oletukset": {str(n): {"ai": 1, "rae": 0, "halo": 0, "kohina": .4} for n in range(1, 6)}}}
    t.update(k)
    return t


def pohja(tyot, **k):
    esi = {str(n): {"ai": .8 if n > 1 else None, "rae": .3, "halo": .2, "kohina": 0, "malli": "x"} for n in range(1, 7)}
    s = {"versio": "9.9.9", "kieli_jarjestelma": "fi", "ikkuna": "pywebview", "datakansio": "C:\\Users\\kayttaja\\AppData\\Local\\PixeliRemaster",
         "ymparisto": {"tarkistettu": True, "valmis": True, "kaynnistyy": False, "gpu": {"nimi": "NVIDIA GeForce RTX 4060 Laptop GPU", "ajuri": "591.44", "ajuri_ok": True},
                       "torch": "ok", "ffmpeg": True, "asennus": {"kaynnissa": False, "vaihe": None, "edistys": None, "virhe": None, "tieto": None},
                       "itsetesti": {"ok": True, "nopeus": {"2": 17.7}}},
         "jono": {"tyot": tyot, "asetukset": {"kohde": "auto", "ulos_kansio": "E:\\Video\\Remasteroidut elokuvat ja sarjat\\2026", "kieli": "auto",
                                              "teho": "hiljainen", "katselu": "oma", "sulje": "ilmaisin", "puhelin_korkeus": 720, "opensubtitles_avain": ""},
                  "kohde": [2560, 1440], "sammuta_valmiina": False, "sammutus_ajastettu": False, "jono_jaljella_s": None, "kasiteltava": None,
                  "kasiteltava_kuva": None, "ajastus": {"paalla": False, "alku": "23:00", "loppu": "07:00", "odottaa": False}},
         "esiasetukset": esi, "esiasetukset_kuva": esi, "mallit": {}, "paivitys": {"tila": "ajan_tasalla"},
         "soitin": {"tila": "valmis", "suora": {"tila": "ei"}}, "tyokalut": {"tila": "ei"}, "makemkv": True,
         "aika_korjaus": {"suhde": {"2": .76}, "loppu_s_min": 3.7}, "os_sisainen": False, "omat_kielet": ["eng", "fin", "swe"], "aika": 1.0}
    for a, b in k.items():
        s[a] = {**s[a], **b} if isinstance(b, dict) and isinstance(s.get(a), dict) else b
    return s


def tilat():
    muut = [tyo("b", PITKA, "keskeytetty", edistys={"tehty": 30, "kaikki": 100}, valinta={"asetus": 6}), tyo("c", "Kesäloma 1994.mpg", "valmis"),
            tyo("d", "S01E04.mkv", "jonossa"), tyo("e", "Vanha.mkv", "virhe", virhe={"avain": "kasittely"}), kuvatyo("f", "Mummola 1962.jpg")]
    netti = [{"file_id": 1, "otsikko": "Suomi (OpenSubtitles)", "nimi": "x", "kieli": "fin"}]
    t = {}
    t["odottaa"] = pohja([tyo("a", "Lomamatka.mkv")] + muut)
    t["raskain"] = pohja([tyo("a", PITKA, valinta={"asetus": 6, "nettitekstit": netti, "aanipuhdistus": "voimakas", "vertailu": True, "puhelin": True},
                              analyysi={"huomiot": ["oletettu_43", "rajaus_epavarma", "piirretty"], "lomitus": "ivtc", "fps": "30000/1001", "R": "24000/1001"})] + muut,
                         paivitys={"tila": "saatavilla", "versio": "10.10.10", "muutokset": {"fi": [{"versio": "10.10.10", "teksti": "Uutta. " * 60}], "en": [{"versio": "10.10.10", "teksti": "New. " * 60}]}})
    t["monta"] = pohja([tyo(f"m{i}", f"Sarja – S01E{i:02d} – jakson nimi voi olla pitkäkin.mkv") for i in range(24)])
    t["esikatselu"] = pohja([tyo("a", "Lomamatka.mkv", koe={"tila": "kaynnissa", "edistys": .4})] + muut)
    t["esikatselu_virhe"] = pohja([tyo("a", "Lomamatka.mkv", koe={"tila": "virhe", "virhe": "lahde_puuttuu", "kohdat": None})] + muut)
    t["analysoidaan"] = pohja([dict(tyo("a", "Lomamatka.mkv", "analysoidaan"), analyysi=None, koe={"tila": "ei"}, geo=None)] + muut)
    t["kasitellaan"] = pohja([tyo("a", "Lomamatka.mkv", "kasitellaan", edistys={"tehty": 41200, "kaikki": 151950, "nopeus": 7.1, "jaljella_s": 15600})] + muut,
                             jono={"kasiteltava": "a", "jono_jaljella_s": 311000, "sammuta_valmiina": True})
    ulos = "E:\\Video\\Remasteroidut elokuvat ja sarjat\\2026\\" + PITKA
    tulos = {"ulos": ulos, "aika_s": 64000, "puhe": True, "puhdistus": True, "tekstiksi": 7, "huomio": "tekstit_srt",
             "ulkoiset_tekstitykset": ["Lomamatka.fi.srt"], "nettitekstit": netti}
    t["valmis"] = pohja([tyo("a", "Lomamatka.mkv", "valmis", tulos=tulos, valmistui=1.0)] + muut)
    t["valmis_jalki"] = pohja([tyo("a", PITKA, "valmis", tulos=tulos, valmistui=1.0,
                                   jalki={"vertailu": {"tila": "valmis", "polku": "x"}, "puhelin": {"tila": "tehdaan", "edistys": .37}})] + muut)
    t["virhe"] = pohja([tyo("a", "Lomamatka.mkv", "virhe", virhe={"avain": "tiedostoa_ei_loydy"})] + muut)
    t["hd"] = pohja([tyo("a", "Lomamatka.mkv", "hd", koe={"tila": "ei"}, analyysi={"tyyppi": "hd", "leveys": 1920, "korkeus": 1080})] + muut)
    t["ripataan"] = pohja([dict(tyo("a", "Lomamatka.mkv", "ripataan"), analyysi=None, koe={"tila": "ei"}, geo=None,
                                levy={"nimi": "ELOKUVA_DISC_1", "edistys": .42, "tapa": "oma", "kasittele": True, "kansio": ulos, "kansio_vaihtui": ulos})] + muut)
    t["ladataan"] = pohja([dict(tyo("a", "Lomamatka.mkv", "ladataan"), analyysi=None, koe={"tila": "ei"}, geo=None,
                                lataus={"nimi": PITKA, "edistys": .42, "kasittele": False, "kansio": ulos})] + muut)
    t["kuva"] = pohja([kuvatyo("a", "Mummola 1962.jpg")] + muut)
    t["kuva_valmis"] = pohja([kuvatyo("a", "Mummola 1962.jpg", tila="valmis", tulos={"ulos": ulos, "aika_s": 4, "koko": [2400, 1800]})] + muut)
    t["ajastettu"] = pohja([tyo("a", "Lomamatka.mkv", "jonossa")] + muut,
                           jono={"ajastus": {"paalla": True, "alku": "23:00", "loppu": "07:00", "odottaa": True}, "sammutus_ajastettu": True, "jono_jaljella_s": 311000})
    t["tyhja"] = pohja([])
    t["asennus"] = pohja([], ymparisto={"valmis": False, "torch": "puuttuu", "itsetesti": None,
                                        "asennus": {"kaynnissa": True, "vaihe": "torch", "edistys": .34, "virhe": None, "tieto": {"tehty": 9.4e8, "koko": 2.9e9}}})
    return t


DIALOGIT = ("asetukset", "levy", "levy_bluray", "linkki", "linkki_hd", "ajastus", "tekstihaku", "tekstihaku_api", "paivitys")
IKKUNAT = ((984, 621), (1273, 789), (1707, 960), (2560, 1400))
PIENI = (860, 540)

VASTAUKSET = {
    "levy_asemat": {"makemkv": True, "asemat": [{"asema": "D:", "levy": "ELOKUVA_DISC_1", "levy_sisalla": True, "laji": "dvd"},
                                                {"asema": "F:", "levy": "TOINEN", "levy_sisalla": True, "laji": "bluray"}],
                    "kansio": {"asetettu": "E:\\Video\\Remasteroidut elokuvat ja sarjat\\2026", "saatavilla": False, "kansio": "C:\\Users\\kayttaja\\Videos\\PixeliRemaster"}},
    "levy_nimikkeet": {"levy": "ELOKUVA_DISC_1", "tapa": "oma", "bluray": False, "nimikkeet":
                       [{"id": i, "kesto": 6300 - i * 700, "luvut": 24 - i, "koko_teksti": "~5.1 GB", "lahde": f"title {i + 1}", "paaelokuva": i == 0} for i in range(8)]},
    "linkki_tiedot": {"nimi": PITKA + " " + PITKA, "kanava": "Kanavan nimi", "kesto": 245, "korkeus": 480, "leveys": 854, "fps": 30, "sivu": "Youtube", "koko": 24_000_000,
                      "osat": [], "tekstit": ["en", "fi"], "url": "https://example.com", "suositus": "hyva",
                      "kansio": {"asetettu": "E:\\Video", "saatavilla": False, "kansio": "C:\\Users\\kayttaja\\Videos\\PixeliRemaster"}},
    "tekstihaku_ehdotus": {"kysely": "Lomamatka", "vuosi": 1994},
    "tekstihaku": {"tulokset": [{"file_id": i, "nimi": PITKA, "elokuva": "Lomamatka", "vuosi": 1994, "lataukset": 1200, "fps": 23.976, "hash_osuma": i == 0,
                                 "luotettu": True, "kone": i == 2, "kuulovammaisille": True} for i in range(12)]},
    "tyokalut": {"mpv": "2026-11-11 (bcde6b93cc)", "ffmpeg": "N-129349-g67240ca40f-20261128", "ytdlp": "2026.12.12", "paivitys": {"tila": "ei"}},
}

# Mittaus selaimessa: palauttaa listan ongelmista
MITTAUS = r"""() => {
  const pois = [], W = innerWidth, H = innerHeight;
  const nimi = e => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).join(".") : "") + ` "${(e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  const nakyy = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.opacity !== "0"; };
  const dlg = document.querySelector("dialog[open]");
  const juuri = dlg || document.body;
  for (const e of [document.scrollingElement, document.body]) {
    if (e.scrollWidth > W + 1 || e.scrollHeight > H + 1) pois.push(`sivu vierii: ${e.tagName} ${e.scrollWidth}x${e.scrollHeight} > ${W}x${H}`);
  }
  if (dlg) { const r = dlg.getBoundingClientRect(); if (r.left < 0 || r.top < 0 || r.right > W + .5 || r.bottom > H + .5) pois.push("valintaikkuna ei mahdu ruudulle"); }
  for (const e of juuri.querySelectorAll("*")) {
    if (e.closest("svg") || e.closest(".nayttamo") || e.closest("option") || !nakyy(e)) continue;
    if (!dlg && e.closest("dialog")) continue;
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    const xV = e.scrollWidth - e.clientWidth;
    if (e.clientWidth && xV > 1) {
      if (/auto|scroll/.test(s.overflowX)) pois.push(`vaakavieritys (${xV}px): ${nimi(e)}`);
      else if (s.overflowX === "hidden" && s.textOverflow !== "ellipsis" && !e.matches(".edistys, .pikku, .aj-filmi, .edistys *")) pois.push(`leikkautuu sivulta (${xV}px): ${nimi(e)}`);
      else if (s.overflowX === "hidden" && s.textOverflow === "ellipsis" && !(e.title || e.closest("[title]"))) pois.push(`katkaistu ilman vihjetta: ${nimi(e)}`);
      else if (s.overflowX === "visible" && xV > 12 && !e.matches("input, .aj-palkki, .aj-merkki, .aj-osoitin") && s.display !== "inline") pois.push(`sisalto yli (${xV}px): ${nimi(e)}`);
    }
    if (e.clientHeight && e.scrollHeight - e.clientHeight > 2 && s.overflowY === "hidden" && !e.matches(".edistys, .pikku, .vertailu, .aj-filmi, body, html, .paa")) pois.push(`leikkautuu alhaalta (${e.scrollHeight - e.clientHeight}px): ${nimi(e)}`);
    if (e.matches("button, select, input, a, summary, h1, h2, h3")) {
      let v = e.parentElement, vierii = false;
      while (v && v !== juuri.parentElement) {
        const vs = getComputedStyle(v), vr = v.getBoundingClientRect();
        if (/auto|scroll/.test(vs.overflowY)) vierii = true;
        if (vs.overflowX !== "visible" && (r.right > vr.right + 1 || r.left < vr.left - 1)) { pois.push(`jaa piiloon (${Math.round(r.right - vr.right)}px): ${nimi(e)}`); break; }
        v = v.parentElement;
      }
      if (r.right > W + 1 || r.left < -1 || (!vierii && (r.bottom > H + 1 || r.top < -1))) pois.push(`ikkunan ulkopuolella: ${nimi(e)}`);
      if (e.matches("button") && !e.disabled && e.textContent.trim() && !e.matches(".aj-merkki, .navi-alue")) {
        const rivi = parseFloat(s.lineHeight) || 1.2 * parseFloat(s.fontSize);
        if (e.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) > 1.7 * rivi && !e.querySelector("svg, small, span")) pois.push(`painikkeen teksti kahdella rivilla: ${nimi(e)}`);
      }
    }
  }
  // paallekkaiset saatimet
  const s_ = [...juuri.querySelectorAll("button, select, input[type=checkbox], input[type=radio]")].filter(e => nakyy(e) && !e.matches(".aj-merkki, .navi-alue") && (dlg || !e.closest("dialog")));
  for (let i = 0; i < s_.length; i++) for (let k = i + 1; k < s_.length; k++) {
    const a = s_[i].getBoundingClientRect(), b = s_[k].getBoundingClientRect();
    if (s_[i].contains(s_[k]) || s_[k].contains(s_[i])) continue;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) {
      const va = s_[i].closest(".vierii, .paneeli, .jono-lista, .dialogi-runko"), vb = s_[k].closest(".vierii, .paneeli, .jono-lista, .dialogi-runko");
      if (va === vb) pois.push(`paallekkain: ${nimi(s_[i])} / ${nimi(s_[k])}`);
    }
  }
  return [...new Set(pois)];
}"""


def main():
    argit = [a for a in sys.argv[1:] if not a.startswith("--")]
    ulos = Path(argit[0]) if argit else None
    kuvat = "--kuvat" in sys.argv
    if ulos:
        ulos.mkdir(parents=True, exist_ok=True)
    try:
        import PIL  # noqa: F401
        from PIL import Image
        kuva = {(h, s): _kuva(1280, 703, h, s) for h in (True, False) for s in range(3)}
        nauha, b = Image.new("RGB", (131 * 16, 72)), io.BytesIO()
        for i in range(16):
            nauha.paste(Image.open(io.BytesIO(kuva[(False, i * 7 % 3)])).resize((131, 72)), (131 * i, 0))
        nauha.save(b, "PNG")
        kuva["filmi"] = b.getvalue()
    except ImportError:
        kuva = None
    html = (WEB / "index.html").read_text(encoding="utf-8").replace("__AVAIN__", "testi")
    nyt = {"tila": None, "vastaukset": {}}
    konsoli = []

    def reititys(route):
        polku = route.request.url.split("//", 1)[1].split("/", 1)[1].split("?")[0]
        if polku == "":
            return route.fulfill(body=html, content_type="text/html; charset=utf-8")
        if polku == "api/tila":
            return route.fulfill(json=nyt["tila"])
        if polku.startswith("api/"):
            v = nyt["vastaukset"].get(polku[4:], VASTAUKSET.get(polku[4:], {}))
            return route.fulfill(json=v)
        if polku.startswith("web/"):
            t = {"css": "text/css", "js": "text/javascript", "svg": "image/svg+xml", "png": "image/png", "ttf": "font/ttf"}
            p = WEB / polku[4:]
            return route.fulfill(body=p.read_bytes(), content_type=t.get(p.suffix[1:], "application/octet-stream") + ("; charset=utf-8" if p.suffix in (".css", ".js") else ""))
        if polku.startswith("media/") and kuva:
            k = int((re.search(r"_k(\d)", polku) or [0, 1])[1]) - 1
            if "filmi" in polku:
                return route.fulfill(body=kuva["filmi"], content_type="image/png")
            return route.fulfill(body=kuva[("a_k" in polku or "v1_" in polku, k % 3)], content_type="image/png")
        return route.fulfill(status=404, body="")

    ongelmia = 0
    nimet = re.findall(r"^(?:async )?function (\w+)", (WEB / "app.js").read_text(encoding="utf-8"), re.M)
    for n in sorted({n for n in nimet if nimet.count(n) > 1}):     # myöhempi korvaisi aiemman huomaamatta
        print(f"  app.js: funktio {n} on määritelty kahdesti")
        ongelmia += 1
    with sync_playwright() as p:
        selain = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
        sivu = selain.new_page()
        sivu.on("pageerror", lambda e: konsoli.append(str(e)))
        sivu.route("http://pixeli.test/**", reititys)

        def avaa(tila, kieli, koko):
            nyt["tila"] = json.loads(json.dumps(tila))
            nyt["tila"]["kieli_jarjestelma"] = kieli
            nyt["vastaukset"] = {}
            sivu.set_viewport_size({"width": koko[0], "height": koko[1]})
            sivu.goto("http://pixeli.test/")
            sivu.wait_for_function("typeof TILA !== 'undefined' && TILA")
            sivu.evaluate("document.fonts.ready")
            sivu.wait_for_timeout(60)

        def tarkista(nimi):
            nonlocal ongelmia
            v = sivu.evaluate(MITTAUS)
            for x in v:
                print(f"  {nimi}: {x}")
            ongelmia += len(v)
            if ulos and (kuvat or v):
                sivu.screenshot(path=str(ulos / (re.sub(r"[^\w-]", "_", nimi) + ".png")))

        for kieli in ("fi", "en"):
            for koko in IKKUNAT + (PIENI,):
                for n, tila in tilat().items():
                    avaa(tila, kieli, koko)
                    tarkista(f"{n}-{kieli}-{koko[0]}")
                    valilehdet = sivu.locator("[data-valilehti]")
                    for i in range(valilehdet.count()):
                        valilehdet.nth(i).click()
                        tarkista(f"{n}-valilehti{i}-{kieli}-{koko[0]}")
                for dn in DIALOGIT:
                    t_ = tilat()["raskain"]
                    if dn == "tekstihaku_api":
                        t_["os_sisainen"] = True
                    avaa(t_, kieli, koko)
                    if dn == "levy_bluray":
                        nyt["vastaukset"] = {"levy_nimikkeet": {"nimikkeet": [], "virhe": "bluray_makemkv"}}
                    if dn == "linkki_hd":
                        nyt["vastaukset"] = {"linkki_tiedot": {**VASTAUKSET["linkki_tiedot"], "suositus": "hd", "korkeus": 1080}}
                    sivu.evaluate({"asetukset": "avaaAsetukset()", "levy": "avaaLevy()", "levy_bluray": "avaaLevy()", "ajastus": "avaaAjastus()",
                                   "tekstihaku": "avaaTekstihaku('a')", "tekstihaku_api": "avaaTekstihaku('a')", "paivitys": "avaaPaivitys()"}
                                  .get(dn, "avaaLinkki(); document.querySelector('#linkki-osoite').value = 'https://example.com/v'; haeLinkki()"))
                    sivu.wait_for_timeout(120)
                    tarkista(f"dialogi-{dn}-{kieli}-{koko[0]}")
                    sivut = sivu.locator("dialog[open] [data-asetussivu]")
                    for i in range(sivut.count()):
                        sivut.nth(i).click()
                        tarkista(f"dialogi-{dn}-sivu{i}-{kieli}-{koko[0]}")

        def vaadi(ehto, viesti):
            nonlocal ongelmia
            if not ehto:
                print("  toiminta:", viesti)
                ongelmia += 1

        erot = sivu.evaluate("""() => { const f = Object.keys(KAANNOKSET.fi), e = Object.keys(KAANNOKSET.en);
          return [...f.filter(k => !(k in KAANNOKSET.en)), ...e.filter(k => !(k in KAANNOKSET.fi))]; }""")
        vaadi(not erot, f"käännös puuttuu toisesta kielestä: {erot}")

        # vierityskohta ja kohdistus säilyvät, kun valinta muuttuu ja paneeli piirretään uudelleen
        avaa(tilat()["raskain"], "fi", (984, 621))
        n = sivu.evaluate("""() => {
          const r = () => document.querySelector('.paneeli-runko');
          document.querySelector('#palauta').focus({preventScroll: true}); r().scrollTop = 120;
          TILA.jono.tyot[0].valinta.asetus = 3; piirraTyo();
          return [r().scrollTop, document.activeElement.id]; }""")
        vaadi(n == [120, "palauta"], f"paneelin vierityskohta tai kohdistus katoaa uudelleenpiirrossa: {n}")

        # säätimen veto: taustapäivitykset eivät palauta arvoa eivätkä vaihda säädintä alta
        avaa(tilat()["odottaa"], "fi", (1273, 789))
        r = sivu.locator("#s-ai").bounding_box()
        sivu.mouse.move(r["x"] + r["width"] * .8, r["y"] + r["height"] / 2)
        sivu.mouse.down()
        sivu.mouse.move(r["x"] + r["width"] * .3, r["y"] + r["height"] / 2, steps=4)
        sivu.evaluate("() => { document.querySelector('#s-ai').dataset.sama = '1'; return hae_kerran(); }")
        sivu.mouse.move(r["x"] + r["width"] * .25, r["y"] + r["height"] / 2, steps=2)
        v = sivu.evaluate("() => { const s = document.querySelector('#s-ai'); return [s.dataset.sama, Number(s.value), document.querySelector('#o-ai').textContent]; }")
        sivu.mouse.up()
        vaadi(v[0] == "1" and .2 <= v[1] <= .3, f"säätimen veto katkeaa taustapäivitykseen: {v}")

        # kuvia ei ladata uudelleen, kun mikään ei muutu
        avaa(tilat()["odottaa"], "fi", (1273, 789))
        sivu.wait_for_timeout(300)
        lataukset = []
        sivu.on("request", lambda q: lataukset.append(q.url) if "/media/" in q.url else None)
        for _ in range(3):
            sivu.evaluate("hae_kerran()")
        sivu.wait_for_timeout(200)
        vaadi(not lataukset, f"kuvia ladataan turhaan uudelleen: {lataukset[:3]}")

        # välilehti pysyy valittuna tiedostoa vaihdettaessa, ja filminauhan napsautus siirtää kohdan
        sivu.click('[data-valilehti="aani"]')
        sivu.click('.kohta[data-id="b"]')
        sivu.click('.kohta[data-id="a"]')
        vaadi(sivu.get_attribute('[data-valilehti="aani"]', "aria-selected") == "true", "välilehti vaihtuu itsestään")
        kutsut = []
        sivu.on("request", lambda q: kutsut.append(q.post_data_json) if q.url.endswith("/api/kohta") else None)
        r = sivu.locator("#aj-palkki").bounding_box()
        sivu.mouse.click(r["x"] + r["width"] * .5, r["y"] + 20)
        sivu.wait_for_timeout(100)
        vaadi(kutsut and abs(kutsut[0]["aika"] - 3039) < 40, f"filminauhan napsautus: {kutsut}")

        # Liitä-nappi täyttää linkin ja hakee tiedot; ilman linkkiä kerrotaan, mitä tehdä
        avaa(tilat()["odottaa"], "fi", (1273, 789))
        nyt["vastaukset"] = {"linkki_leikepoyta": {"url": "https://example.com/v"}}
        sivu.click("#lisaa-linkki")
        sivu.click("#linkki-liita")
        sivu.wait_for_timeout(150)
        vaadi(sivu.input_value("#linkki-osoite") == "https://example.com/v" and sivu.locator(".linkki-nimi").count() == 1
              and sivu.locator("#linkki-heti").is_enabled(), "Liitä-nappi ei hae linkin tietoja")
        nyt["vastaukset"] = {"linkki_leikepoyta": {"url": ""}}
        sivu.click("#linkki-liita")
        sivu.wait_for_timeout(100)
        vaadi("Leikepöydällä" in sivu.inner_text("#ilmoitus"), "tyhjästä leikepöydästä ei kerrota")
        sivu.evaluate("document.querySelector('#linkki').close()")

        # ilmoitus näkyy myös avoimen valintaikkunan päällä (taso luetaan kuvasta: ikkunan alle jäävä ei muuta sitä)
        sivu.evaluate("avaaAsetukset()")
        sivu.wait_for_timeout(100)
        alue = {"x": 560, "y": 650, "width": 160, "height": 76}
        ennen = sivu.screenshot(clip=alue)
        sivu.evaluate("ilmoita('Testi-ilmoitus, joka on riittävän pitkä')")
        vaadi(sivu.screenshot(clip=alue) != ennen, "ilmoitus jää valintaikkunan alle")
        if ulos:
            sivu.screenshot(path=str(ulos / "ilmoitus.png"))
        selain.close()
    for v in sorted(set(konsoli)):
        print("  JavaScript-virhe:", v)
        ongelmia += 1
    print(f"ulkoasutesti: {ongelmia} ongelmaa")
    return ongelmia


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
