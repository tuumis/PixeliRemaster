"""PixeliRemaster – paikallinen HTTP-palvelin käyttöliittymälle.

Kuuntelee vain osoitteessa 127.0.0.1. Jokainen API-kutsu vaatii satunnaisen avaimen
(otsake X-Pixeli-Avain tai media-osoitteissa ?a=), ja Host-otsake tarkistetaan, joten
selaimessa auki olevat verkkosivut eivät voi käyttää palvelinta.
"""
import json
import mimetypes
import os
import secrets
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import asennus, tekstihaku
from . import kuvat
from . import lisamallit
from . import moottori as m
from . import levy
from . import paivitys
from . import soitin
from . import tyokalut

WEB = m.SOVELLUS / "web"
MIME = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
        ".ttf": "font/ttf", ".ico": "image/x-icon", ".mp4": "video/mp4", ".json": "application/json"}


def jarjestelman_kieli():
    try:
        if os.name == "nt":
            import ctypes
            lid = ctypes.windll.kernel32.GetUserDefaultUILanguage()
            return "fi" if (lid & 0x3FF) == 0x0B else "en"
        import locale
        k = (locale.getlocale()[0] or os.environ.get("LANG", "")).lower()
        return "fi" if k.startswith("fi") else "en"
    except Exception:  # noqa: BLE001
        return "en"


class Sovellus:
    """Kokoaa jonon, ympäristön ja ikkunan yhteen. Ikkunakerros asettaa `ikkuna`-olion."""

    def __init__(self, jono, ymparisto):
        self.jono = jono
        self.ymp = ymparisto
        self.avain = secrets.token_urlsafe(24)
        self.ikkuna = None          # olio: tila ("pywebview"/"selain"), valitse(kansio), nayta()
        self.kieli_jarjestelma = jarjestelman_kieli()
        self.omat_kielet = m.omat_kielet()      # DVD-tekstitykset, jotka muunnetaan oletuksena tekstiksi
        self.portti = None

    def tila(self):
        def esi(kuva):
            tulos = {}
            for n, a in m.ASETUKSET.items():
                if kuva and n not in m.KUVA_ASETUKSET:
                    continue
                a = dict(a, **(kuvat.KUVA_MUUTOKSET if kuva else {}))
                tulos[str(n)] = {"ai": a.get("ai", 1.0) if a.get("malli") else None, "rae": a.get("rae", 0.0),
                                 "halo": a.get("halo", 0.0), "kohina": a.get("kohina", 0.0), "malli": a.get("malli")}
            return tulos
        return {"versio": m.VERSIO, "ymparisto": self.ymp.nayta(), "jono": self.jono.tila(),
                "esiasetukset": esi(False), "esiasetukset_kuva": esi(True), "mallit": lisamallit.tila(),
                "kieli_jarjestelma": self.kieli_jarjestelma,
                "ikkuna": self.ikkuna.tila if self.ikkuna else "selain",
                "datakansio": str(m.DATA), "paivitys": paivitys.tila(), "soitin": soitin.tila(), "tyokalut": dict(tyokalut.TILA),
                "makemkv": bool(levy.makemkvcon()), "aika_korjaus": m.aika_korjaus(),
                "os_sisainen": bool(tekstihaku.sovellusavain({})), "omat_kielet": self.omat_kielet, "aika": time.time()}

    # ------------------------------------------------------------ API
    def api(self, polku, d):
        j = self.jono
        if polku == "tila":
            return self.tila()
        if polku == "asenna":
            self.ymp.aloita_asennus()
            return {}
        if polku == "tarkista":
            threading.Thread(target=self.ymp._tarkista, daemon=True).start()
            return {}
        if polku == "lisaa":
            return j.lisaa(d.get("polut") or [])
        if polku == "valinta_kaikkiin":
            return {"n": j.valinta_kaikkiin(d["id"])}
        if polku == "valitse" and d.get("laji") == "teksti":
            polut = self.ikkuna.valitse(False, tekstit=True) if self.ikkuna and hasattr(self.ikkuna, "valitse") else []
            return {"polut": polut}
        if polku == "valitse":
            kansio = d.get("laji") in ("kansio", "lisaa_kansio")
            if self.ikkuna and hasattr(self.ikkuna, "valitse"):
                polut = self.ikkuna.valitse(kansio)
            else:
                polut = asennus.tiedostovalinta_powershell(kansio)
            if d.get("laji") == "lisaa_kansio":
                return j.lisaa(polut[:1]) if polut else {"lisatyt": [], "ohitetut": []}
            if kansio:
                return {"kansio": polut[0] if polut else None}
            return j.lisaa(polut) if polut else {"lisatyt": [], "ohitetut": []}
        if polku == "poista":
            j.poista(d["id"])
            return {}
        if polku == "tyhjenna_valmiit":
            j.tyhjenna_valmiit()
            return {}
        if polku == "siirra":
            j.siirra(d["id"], int(d.get("suunta", 1)))
            return {}
        if polku == "valinta":
            j.aseta_valinta(d["id"], {k: d[k] for k in ("asetus", "saato", "dar", "skaala", "kierto", "muoto", "laatu",
                                                        "aanet", "tekstit", "ulkoiset", "naarmut", "vari", "puhe", "ocr") if k in d})
            return {}
        if polku == "esikatsele":
            j.esikatsele(d["id"])
            return {}
        if polku == "kohta":
            j.kohta(d["id"], d["k"], d["aika"])
            return {}
        if polku == "alue":
            j.alue(d["id"], d.get("k", 1), d["x"], d["y"])
            return {}
        if polku == "saatokuva":
            return {"url": j.saatokuva(d["id"], d["asetus"], d.get("saato"), d.get("k", 2))}
        if polku == "liike":
            j.liike(d["id"], int(d["asetus"]), d.get("saato"))
            return {}
        if polku == "aloita":
            j.aloita(d.get("id"))
            return {}
        if polku == "keskeyta":
            j.keskeyta(d.get("id"))
            return {}
        if polku == "asetukset":
            j.tallenna_asetukset(d)
            return {}
        if polku == "sammutus":
            j.aseta_sammutus(d.get("paalla"))
            return {}
        if polku == "peru_sammutus":
            j.peru_sammutus()
            return {}
        if polku == "avaa":
            if d.get("mita") == "loki":
                asennus.avaa_kansio(m.LOKI if m.LOKI.exists() else m.DATA)
            elif d.get("mita") == "data":
                asennus.avaa_kansio(m.DATA)
            elif d.get("mita") in ("jalki", "jalki_kansio"):
                t = j._tyo(d["id"])
                p_ = ((t.get("jalki") or {}).get(d.get("laji")) or {}).get("polku")
                if not p_ or not Path(p_).is_file():
                    raise KeyError("tiedostoa_ei_loydy")
                (asennus.avaa_tiedosto if d["mita"] == "jalki" else asennus.avaa_kansio)(p_)
            elif d.get("mita") == "tiedosto":
                t = j._tyo(d["id"])
                ulos = (t.get("tulos") or {}).get("ulos")
                if not ulos or not Path(ulos).is_file():
                    raise KeyError("tiedostoa_ei_loydy")
                asennus.avaa_tiedosto(ulos)
            else:
                t = j._tyo(d["id"])
                kohde = (t.get("tulos") or {}).get("ulos") or t["polku"]
                asennus.avaa_kansio(kohde)
            return {}
        if polku == "jalkityo":
            return j.jalkityo(d["id"], d.get("laji"))
        if polku == "tekstihaku_ehdotus":
            return j.tekstihaku_ehdotus(d["id"])
        if polku == "tekstihaku_oma":
            try:
                return j.lisaa_oma_teksti(d["id"], d.get("polku") or "", d.get("kieli"))
            except tekstihaku.TekstiVirhe as e:
                return {"virhe": e.avain, "tieto": e.tieto}
        if polku == "tekstihaku_selain":
            kieli = j.asetukset.get("kieli") if j.asetukset.get("kieli") in ("fi", "en") else self.kieli_jarjestelma
            asennus.avaa_tiedosto(tekstihaku.hakusivu(d.get("kysely") or "", d.get("kieli") or "fi", kieli))
            return {}
        if polku in ("tekstihaku", "tekstihaku_lisaa"):
            try:
                if polku == "tekstihaku":
                    return {"tulokset": j.hae_tekstit(d["id"], str(d.get("kysely") or "").strip(),
                                                      d.get("kieli") or "fi", d.get("vuosi") or None)}
                return j.lisaa_nettiteksti(d["id"], d.get("tulos") or {}, d.get("kieli") or "fi")
            except tekstihaku.TekstiVirhe as e:
                return {"virhe": e.avain, "tieto": e.tieto}
        if polku == "tekstihaku_poista":
            j.poista_nettiteksti(d["id"], d.get("file_id"))
            return {}
        if polku == "lopeta_ohjelma":
            ik = getattr(self, "ikkuna", None)
            if ik is not None and hasattr(ik, "lopeta"):
                threading.Thread(target=ik.lopeta, daemon=True).start()
            return {}
        if polku == "linkki_leikepoyta":       # vain linkki palautetaan, ei muuta leikepöydän sisältöä
            from . import lataus
            return {"url": lataus.linkki_tekstista(lataus.leikepoydan_teksti())}
        if polku == "linkki_tiedot":
            from . import lataus
            try:
                tiedot = lataus.tiedot(d.get("url") or "")
            except lataus.LatausVirhe as e:
                return {"virhe": e.avain, "tieto": (e.tieto or "")[-300:]}
            except Exception as e:  # noqa: BLE001
                m.loki(f"Linkin tietoja ei saatu: {e}")
                return {"virhe": "lataus", "tieto": str(e)[-300:]}
            return tiedot | {"suositus": lataus.suositus(tiedot["korkeus"]), "kansio": j.levykansio_tiedot()}
        if polku == "linkki_lisaa":
            return j.lisaa_linkista(d.get("url") or "", d.get("tiedot") or {}, heti=bool(d.get("heti", True)),
                                    tekstit=bool(d.get("tekstit", True)), kansio=d.get("kansio") or None)
        if polku == "levy_asemat":
            return levy.kaikki_asemat() | {"kansio": j.levykansio_tiedot()}
        if polku == "levy_nimikkeet":
            return levy.nimikkeet_asemalta(d.get("asema") or "", d.get("laji"))
        if polku == "levy_katso":
            if j._ripattava:
                raise RuntimeError("asema_kaytossa")
            k = j.asetukset.get("kieli") or "auto"
            kieli = self.kieli_jarjestelma if k == "auto" else k
            return soitin.katso_levylta(d.get("asema") or "", d.get("kesto") or 0, bool(d.get("bluray")),
                                        j.kohde()[1], levy.turvallinen_nimi(d.get("levy") or ""), kieli,
                                        j.asetukset.get("katselu") or "oma",
                                        nimike=d.get("nimike") if d.get("tapa") == "oma" else None)
        if polku == "levy_lisaa":
            if soitin.SUORA["tila"] in ("avataan", "toistetaan"):
                raise RuntimeError("asema_kaytossa")
            return j.lisaa_levylta(d.get("indeksi"), int(d["nimike"]), d.get("levy") or "", d.get("kesto") or 0,
                                   bool(d.get("kasittele", True)), bool(d.get("sailyta", True)),
                                   asema=d.get("asema") or "", tapa=d.get("tapa") or "makemkv", koko=d.get("koko") or 0,
                                   kansio=d.get("kansio") or None)
        if polku == "tyokalut":
            return tyokalut.tiedot()
        if polku == "tyokalut_paivita":
            return tyokalut.paivita(j)
        if polku == "toista":
            return self.toista(d["id"], d.get("tapa") or "tulos")
        if polku == "paivita":
            return paivitys.paivita(self)
        if polku == "tarkista_paivitys":
            if paivitys.asennettu():
                threading.Thread(target=paivitys.tarkista, daemon=True).start()
            return {}
        if polku == "nayta":
            if self.ikkuna and hasattr(self.ikkuna, "nayta"):
                self.ikkuna.nayta()
            return {}
        raise KeyError("tuntematon")

    def toista(self, tid, tapa):
        j = self.jono
        with j.lukko:
            t = dict(j._tyo(tid))
            wd = j._wd(j._tyo(tid))
        k = j.asetukset.get("kieli") or "auto"
        kieli = self.kieli_jarjestelma if k == "auto" else k
        if tapa == "kesken":
            tila = m.katselutiedot(Path(t["polku"]), t["analyysi"], wd)
            if not tila:
                raise KeyError("ei_osia")
            nimi = Path(t["polku"]).stem
            return soitin.varmista_ja_kaynnista(lambda: soitin.komento_kesken(tila, nimi, kieli))
        an, geo = t.get("analyysi"), t.get("geo")
        tulos = (t.get("tulos") or {}).get("ulos")
        nimi = Path(t.get("polku") or t.get("nimi") or "").stem
        if tapa in ("tulos", "vertaa") and (not tulos or not Path(tulos).is_file()):
            raise KeyError("tiedostoa_ei_loydy")
        if not t.get("polku") or not Path(t["polku"]).is_file():
            if tapa != "tulos":
                raise KeyError("tiedostoa_ei_loydy")
        if tapa == "tulos":
            tee = lambda: soitin.komento_toista(tulos, nimi)  # noqa: E731
        elif tapa == "vertaa":
            tee = lambda: soitin.komento_vertaa(tulos, t["polku"], an, geo, nimi)  # noqa: E731
        else:
            korkeus = j.kohde()[1]
            if (j.asetukset.get("katselu") or "oma") == "rtx":
                tee = lambda: soitin.komento_reaaliaika(t["polku"], an or {}, korkeus, nimi, kieli)  # noqa: E731
            else:
                piirretty = "piirretty" in ((an or {}).get("huomiot") or []) or (an or {}).get("suositus") == 5
                tee = lambda: soitin.komento_oma(t["polku"], an or {}, nimi, kieli, piirretty=piirretty)  # noqa: E731
        return soitin.varmista_ja_kaynnista(tee)

    def media(self, tid, suhteellinen):
        """Tiedosto elokuvan työkansiosta (koekuvat, liikepätkät, pikkukuva)."""
        wd = self.jono.wd(tid).resolve()
        p = (wd / suhteellinen).resolve()
        if wd not in p.parents or p.suffix.lower() not in (".png", ".mp4") or not p.is_file():
            raise FileNotFoundError(suhteellinen)
        return p


def tee_kasittelija(sov):
    class Kasittelija(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "PixeliRemaster"

        def log_message(self, *a):
            pass

        def _host_ok(self):
            h = (self.headers.get("Host") or "").lower()
            return h in (f"127.0.0.1:{sov.portti}", f"localhost:{sov.portti}")

        def _laheta(self, koodi, data, tyyppi="application/json", lisa=None):
            if isinstance(data, (dict, list)):
                data = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(koodi)
            self.send_header("Content-Type", tyyppi)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (lisa or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)

        def _tiedosto(self, p):
            koko = p.stat().st_size
            tyyppi = MIME.get(p.suffix.lower()) or mimetypes.guess_type(p.name)[0] or "application/octet-stream"
            alue = self.headers.get("Range")
            alku, loppu = 0, koko - 1
            koodi = 200
            if alue and alue.startswith("bytes="):
                try:
                    a, b = alue[6:].split(",")[0].split("-")
                    if a:
                        alku = int(a)
                        loppu = int(b) if b else koko - 1
                    else:
                        alku = max(0, koko - int(b))
                    loppu = min(loppu, koko - 1)
                    if alku > loppu:
                        raise ValueError
                    koodi = 206
                except ValueError:
                    self._laheta(416, b"", "text/plain", {"Content-Range": f"bytes */{koko}"})
                    return
            self.send_response(koodi)
            self.send_header("Content-Type", tyyppi)
            self.send_header("Content-Length", str(loppu - alku + 1))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "no-cache")
            if koodi == 206:
                self.send_header("Content-Range", f"bytes {alku}-{loppu}/{koko}")
            self.end_headers()
            if self.command == "HEAD":
                return
            with open(p, "rb") as f:
                f.seek(alku)
                jaljella = loppu - alku + 1
                while jaljella > 0:
                    b = f.read(min(1 << 20, jaljella))
                    if not b:
                        break
                    try:
                        self.wfile.write(b)
                    except (BrokenPipeError, ConnectionResetError):
                        return
                    jaljella -= len(b)

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            if not self._host_ok():
                return self._laheta(403, b"", "text/plain")
            u = urlparse(self.path)
            q = parse_qs(u.query)
            try:
                if u.path in ("/", "/index.html"):
                    html = (WEB / "index.html").read_text(encoding="utf-8")
                    html = html.replace("__AVAIN__", sov.avain)
                    return self._laheta(200, html.encode("utf-8"), MIME[".html"])
                if u.path.startswith("/web/"):
                    p = (WEB / unquote(u.path[5:])).resolve()
                    if WEB.resolve() not in p.parents or not p.is_file():
                        return self._laheta(404, b"", "text/plain")
                    return self._tiedosto(p)
                if u.path.startswith("/media/"):
                    if (q.get("a") or [""])[0] != sov.avain:
                        return self._laheta(403, b"", "text/plain")
                    _, _, tid, loput = u.path.split("/", 3)
                    return self._tiedosto(sov.media(tid, unquote(loput)))
                if u.path == "/api/tila":
                    if self.headers.get("X-Pixeli-Avain") != sov.avain:
                        return self._laheta(403, {"virhe": "avain"})
                    return self._laheta(200, sov.tila())
                return self._laheta(404, b"", "text/plain")
            except (FileNotFoundError, KeyError):
                return self._laheta(404, b"", "text/plain")
            except Exception:  # noqa: BLE001
                m.loki(f"GET {u.path}: {traceback.format_exc()}")
                return self._laheta(500, b"", "text/plain")

        def do_POST(self):
            if not self._host_ok() or self.headers.get("X-Pixeli-Avain") != sov.avain:
                return self._laheta(403, {"virhe": "avain"})
            u = urlparse(self.path)
            if not u.path.startswith("/api/"):
                return self._laheta(404, {"virhe": "polku"})
            try:
                pituus = int(self.headers.get("Content-Length") or 0)
                d = json.loads(self.rfile.read(pituus) or b"{}") if pituus else {}
                tulos = sov.api(u.path[5:], d)
                return self._laheta(200, tulos if tulos is not None else {})
            except KeyError as e:
                return self._laheta(404, {"virhe": str(e).strip("'")})
            except RuntimeError as e:
                return self._laheta(409, {"virhe": str(e)})
            except Exception as e:  # noqa: BLE001
                m.loki(f"POST {u.path}: {traceback.format_exc()}")
                return self._laheta(500, {"virhe": "palvelin", "tieto": str(e)[-300:]})

    return Kasittelija


def kaynnista(sov, portti=0):
    palvelin = ThreadingHTTPServer(("127.0.0.1", portti), tee_kasittelija(sov))
    palvelin.daemon_threads = True
    sov.portti = palvelin.server_address[1]
    threading.Thread(target=palvelin.serve_forever, name="http", daemon=True).start()
    return palvelin
