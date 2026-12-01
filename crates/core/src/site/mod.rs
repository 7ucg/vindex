//! Seiten-Scraper.
//!
//! [`aniworld`] enthält das Census-Fundament; [`serienstream`] den generischen
//! Download-Scraper für aniworld.to **und** serienstream.to. [`aniworld`]/[`sto`] sind dünne
//! Wrapper, die die Basis-URL festlegen.

pub mod aniworld;
pub mod autocorrect;
pub mod filmo;
pub mod serienstream;
pub mod sto;

use crate::model::{BASE, BASE_STO};

/// Spiegel-Host für Transport-Ausfälle. s.to und serienstream.to liefern denselben
/// Katalog; fällt einer aus, wird der andere versucht.
fn mirror_host(host: &str) -> Option<&'static str> {
    match host {
        "s.to" | "www.s.to" => Some("serienstream.to"),
        "serienstream.to" | "www.serienstream.to" => Some("s.to"),
        _ => None,
    }
}

/// Ersetzt den Host einer URL durch ihren Spiegel, falls es einen gibt.
fn mirror_url(url: &str) -> Option<String> {
    let parsed = reqwest::Url::parse(url).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    let alt = mirror_host(&host)?;
    let mut m = parsed;
    m.set_host(Some(alt)).ok()?;
    Some(m.to_string())
}

/// `GET` mit Retry und Spiegel-Fallback: scheitert der primäre Host transient
/// (Transportfehler oder Down-Status), wird einmal gegen den Spiegel versucht.
pub async fn fetch(client: &reqwest::Client, url: &str) -> crate::error::Result<reqwest::Response> {
    let resp = crate::http::get_retry(client, url, None).await;
    let needs_mirror = match &resp {
        Err(_) => true,
        Ok(r) => matches!(r.status().as_u16(), 403 | 429 | 500 | 502 | 503 | 504),
    };
    if needs_mirror {
        if let Some(alt) = mirror_url(url) {
            return Ok(crate::http::get_retry(client, &alt, None).await?);
        }
    }
    Ok(resp?)
}

/// Wie [`fetch`], gibt aber direkt den Body-Text zurück.
///
/// Anti-Bot Stufe 2 (opt-in, `VINDEX_IMPERSONATE`): Sieht die Antwort nach einer
/// Cloudflare-Challenge aus, wird die Seite **einmalig** über den TLS-Impersonate-
/// Client (Chrome-Fingerprint) nachgeholt. Ist das Flag aus, Verhalten wie bisher.
pub async fn fetch_text(client: &reqwest::Client, url: &str) -> crate::error::Result<String> {
    let resp = fetch(client, url).await?;
    let status = resp.status().as_u16();
    let body = resp.text().await?;
    if crate::http::should_impersonate(crate::http::impersonate_enabled(), status, &body) {
        return crate::http::get_text_impersonate(url, None).await;
    }
    Ok(body)
}

/// Liest Open-Graph-Meta (`og:image`, `og:description`) einer Portalseite — für
/// Poster und Kurzbeschreibung in der Titel-Detailansicht. Fehlt etwas, `None`.
pub async fn og_meta(
    client: &reqwest::Client,
    url: &str,
) -> crate::error::Result<(Option<String>, Option<String>)> {
    let body = fetch_text(client, url).await?;
    let base = reqwest::Url::parse(url).ok();
    Ok(parse_og(&body, base.as_ref()))
}

/// Reiche Titel-Metadaten der Detailseite (aniworld/serienstream nutzen Schema.org-
/// Microdata). Felder, die fehlen, bleiben leer — nie ein Fehler deswegen.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TitleMeta {
    pub poster: Option<String>,
    pub description: Option<String>,
    /// Jahr oder Jahres-Spanne, z. B. „2006 – 2008".
    pub year: Option<String>,
    pub fsk: Option<u32>,
    pub country: Option<String>,
    pub imdb: Option<String>,
    pub genres: Vec<String>,
    pub directors: Vec<String>,
    pub actors: Vec<String>,
    pub producers: Vec<String>,
    /// Nutzerbewertung auf 0–10 normiert (aniworld: Schema.org ratingValue/bestRating×10).
    /// filmo setzt den Wert selbst (eigene „Bewertung"). serienstream liefert keinen.
    pub rating: Option<f32>,
    /// Anzahl der Stimmen (Beliebtheits-Proxy, aniworld: ratingCount).
    pub votes: Option<u32>,
}

/// Liest [`TitleMeta`] von einer Titel-Detailseite.
pub async fn title_meta(client: &reqwest::Client, url: &str) -> crate::error::Result<TitleMeta> {
    let body = fetch_text(client, url).await?;
    let base = reqwest::Url::parse(url).ok();
    Ok(parse_title_meta(&body, base.as_ref()))
}

/// Reine HTML→Metadaten-Logik (ohne Netz, testbar).
fn parse_title_meta(body: &str, base: Option<&reqwest::Url>) -> TitleMeta {
    use scraper::{Html, Selector};
    let (poster, description) = parse_og(body, base);
    let doc = Html::parse_document(body);

    // Personen-Listen aus Microdata (itemprop=director/actor/creator): bevorzugt der
    // innere `itemprop=name`, sonst der Elementtext. Dedupliziert und gedeckelt.
    let name_sel = Selector::parse(r#"[itemprop="name"]"#).ok();
    let people = |prop: &str| -> Vec<String> {
        let Ok(sel) = Selector::parse(&format!(r#"[itemprop="{prop}"]"#)) else {
            return Vec::new();
        };
        let mut out: Vec<String> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for el in doc.select(&sel) {
            let name = name_sel
                .as_ref()
                .and_then(|ns| el.select(ns).next().map(|n| n.text().collect::<String>()))
                .unwrap_or_else(|| el.text().collect::<String>());
            let name = name.trim().trim_end_matches(',').trim().to_string();
            if !name.is_empty() && name.len() <= 80 && seen.insert(name.clone()) {
                out.push(name);
                if out.len() >= 12 {
                    break;
                }
            }
        }
        out
    };

    // Genres: a[itemprop=genre]; Sprach-Tags (Ger/Sub/Dub) rausfiltern.
    let genres = Selector::parse(r#"[itemprop="genre"]"#)
        .map(|sel| {
            let mut seen = std::collections::HashSet::new();
            doc.select(&sel)
                .map(|el| el.text().collect::<String>().trim().to_string())
                .filter(|g| {
                    !g.is_empty()
                        && !matches!(
                            g.to_ascii_lowercase().as_str(),
                            "ger" | "gersub" | "gerdub" | "engsub" | "engdub" | "dub" | "sub"
                        )
                })
                .filter(|g| seen.insert(g.clone()))
                .take(12)
                .collect()
        })
        .unwrap_or_default();

    // Land: erster countryOfOrigin-Eintrag.
    let country = Selector::parse(r#"[itemprop="countryOfOrigin"]"#)
        .ok()
        .and_then(|sel| {
            doc.select(&sel)
                .next()
                .map(|el| {
                    el.text()
                        .collect::<String>()
                        .trim()
                        .trim_end_matches(',')
                        .trim()
                        .to_string()
                })
                .filter(|s| !s.is_empty())
        });

    // FSK aus data-fsk.
    let fsk = Selector::parse("[data-fsk]").ok().and_then(|sel| {
        doc.select(&sel)
            .next()
            .and_then(|el| el.value().attr("data-fsk"))
            .and_then(|v| v.trim().parse::<u32>().ok())
    });

    // IMDB-Link.
    let imdb = Selector::parse(r#"a[href*="imdb.com/title/"]"#)
        .ok()
        .and_then(|sel| {
            doc.select(&sel)
                .next()
                .and_then(|el| el.value().attr("href"))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });

    // Nutzerbewertung aus Schema.org-AggregateRating (aniworld). ratingValue auf die
    // 0–10-Skala normiert (bestRating, Standard 5); ratingCount = Stimmenzahl.
    let itemprop_num = |prop: &str| -> Option<f64> {
        Selector::parse(&format!(r#"[itemprop="{prop}"]"#))
            .ok()
            .and_then(|sel| {
                doc.select(&sel).next().and_then(|el| {
                    el.text()
                        .collect::<String>()
                        .trim()
                        .replace(',', ".")
                        .parse::<f64>()
                        .ok()
                })
            })
    };
    let rating = itemprop_num("ratingValue").map(|v| {
        let best = itemprop_num("bestRating")
            .filter(|b| *b > 0.0)
            .unwrap_or(5.0);
        ((v / best * 10.0) as f32).clamp(0.0, 10.0)
    });
    let votes = itemprop_num("ratingCount")
        .filter(|c| *c >= 0.0)
        .map(|c| c as u32);

    // Jahr(e) aus den „…/jahr/<jahr>"-Links: Min–Max-Spanne.
    let year = Selector::parse(r#"a[href*="/jahr/"]"#)
        .ok()
        .and_then(|sel| {
            let years: Vec<u32> = doc
                .select(&sel)
                .filter_map(|el| el.value().attr("href"))
                .filter_map(|h| h.rsplit("/jahr/").next())
                .filter_map(|s| s.split(['/', '?', '#']).next())
                .filter_map(|s| s.trim().parse::<u32>().ok())
                .filter(|y| (1900..=2100).contains(y))
                .collect();
            let min = years.iter().min()?;
            let max = years.iter().max()?;
            Some(if min == max {
                min.to_string()
            } else {
                format!("{min} – {max}")
            })
        });

    TitleMeta {
        poster,
        description,
        year,
        fsk,
        country,
        imdb,
        genres,
        directors: people("director"),
        actors: people("actor"),
        producers: people("creator"),
        rating,
        votes,
    }
}

/// Reine HTML→Meta-Logik von [`og_meta`] (ohne Netz, testbar): echtes Poster +
/// Kurzbeschreibung. Poster-Reihenfolge: `img[itemprop=image]` (aniworld-Cover) →
/// serienstream-„channel"-Bild → `og:image` (Fallback). Alles absolut aufgelöst
/// und auf `https` geprüft — sonst `None`.
fn parse_og(body: &str, base: Option<&reqwest::Url>) -> (Option<String>, Option<String>) {
    use scraper::{Html, Selector};
    let doc = Html::parse_document(body);

    let meta = |prop: &str| -> Option<String> {
        let sel = Selector::parse(&format!(r#"meta[property="{prop}"]"#)).ok()?;
        doc.select(&sel)
            .next()
            .and_then(|el| el.value().attr("content"))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    // `data-src` (lazy) bevorzugt, sonst `src`.
    let img_attr = |css: &str| -> Option<String> {
        let sel = Selector::parse(css).ok()?;
        doc.select(&sel).find_map(|el| {
            el.value()
                .attr("data-src")
                .or_else(|| el.value().attr("src"))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty() && !s.starts_with("data:"))
        })
    };

    let poster = img_attr(r#"img[itemprop="image"]"#)
        .or_else(|| img_attr(r#"img[data-src*="/media/images/channel/"]"#))
        .or_else(|| meta("og:image"))
        .and_then(|raw| validate_https_url(&raw, base));

    (poster, meta("og:description"))
}

/// Löst eine evtl. relative URL gegen `base` auf und akzeptiert nur `https`.
fn validate_https_url(raw: &str, base: Option<&reqwest::Url>) -> Option<String> {
    let abs = match reqwest::Url::parse(raw) {
        Ok(u) => u,
        Err(_) => base?.join(raw).ok()?,
    };
    if abs.scheme() != "https" {
        return None;
    }
    Some(abs.to_string())
}

/// Normalisierter Host einer URL (ohne Trailing-Dot, lowercase). `None`, wenn die
/// URL nicht parst oder keinen Host hat.
fn host_of(url: &str) -> Option<String> {
    reqwest::Url::parse(url).ok().and_then(|u| {
        u.host_str()
            .map(|h| h.trim_end_matches('.').to_ascii_lowercase())
    })
}

/// Wählt die passende Basis-URL anhand des geparsten Hosts einer Episoden-/Serien-URL.
///
/// Routing über den echten Host, nicht über Substring-Suche im Rohstring — sonst
/// würde z. B. `aniworld.to/x?q=serienstream.to` falsch einsortiert.
pub fn base_for_url(url: &str) -> &'static str {
    match host_of(url).as_deref() {
        Some("s.to" | "www.s.to" | "serienstream.to" | "www.serienstream.to") => BASE_STO,
        _ => BASE,
    }
}

/// True, wenn die URL auf filmo.to zeigt (eigener Resolver-Pfad).
pub fn is_filmo(url: &str) -> bool {
    matches!(host_of(url).as_deref(), Some("filmo.to" | "www.filmo.to"))
}

/// Erlaubte Quell-Hosts. Alles andere wird abgewiesen, damit die serverseitig
/// abgerufene URL nicht auf interne/beliebige Ziele zeigen kann (SSRF-Schutz).
pub const ALLOWED_HOSTS: &[&str] = &[
    "aniworld.to",
    "www.aniworld.to",
    "s.to",
    "www.s.to",
    "serienstream.to",
    "www.serienstream.to",
    "filmo.to",
    "www.filmo.to",
];

/// Validiert eine vom Aufrufer gelieferte Quell-URL vor jedem serverseitigen
/// Abruf: nur `https` und nur ein Host aus [`ALLOWED_HOSTS`].
///
/// Schützt gegen SSRF, wenn die URL aus einer nicht vertrauenswürdigen Quelle
/// stammt (API-Request). Die anschließende Hoster-Auflösung folgt bewusst
/// Redirects zu den Hoster-Domains — diese Ziele stammen aus der geparsten Seite,
/// nicht aus Nutzereingaben.
pub fn validate_source_url(url: &str) -> Result<(), String> {
    let parsed = reqwest::Url::parse(url).map_err(|e| format!("ungültige URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("nur https erlaubt".to_string());
    }
    let host = parsed
        .host_str()
        .map(|h| h.trim_end_matches('.').to_ascii_lowercase())
        .ok_or_else(|| "URL ohne Host".to_string())?;
    if !ALLOWED_HOSTS.contains(&host.as_str()) {
        return Err(format!("Host nicht erlaubt: {host}"));
    }
    Ok(())
}

/// Extrahiert den Serien-Slug aus einer aniworld-/serienstream.to-URL
/// (`…/anime/stream/<slug>/…` bzw. `…/serie/stream/<slug>/…`).
pub fn slug_from_url(url: &str) -> Option<String> {
    // Reihenfolge wichtig: die spezifischeren `…/stream/`-Marker zuerst, damit ein
    // `/serie/stream/<slug>` nicht fälschlich den Slug „stream" ergibt. aniworld nutzt seit
    // dem 2026-12-Umbau `/anime/<slug>` (vorher `/anime/stream/<slug>`, bleibt als Alias
    // gültig); serienstream.to `/serie/<slug>`.
    for marker in ["/anime/stream/", "/serie/stream/", "/anime/", "/serie/"] {
        if let Some(rest) = url.split(marker).nth(1) {
            let slug = rest.split('/').next().unwrap_or("").trim();
            if !slug.is_empty() {
                return Some(slug.to_string());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_meta_aus_microdata() {
        let html = r#"
            <html><body>
            <meta property="og:description" content="Eine Beschreibung.">
            <img itemprop="image" src="https://cdn.example/poster.jpg">
            <a href="/animes/jahr/2006">2006</a>
            <a href="/animes/jahr/2008">2008</a>
            <div class="fsk" data-fsk="16"></div>
            <a href="https://www.imdb.com/title/tt0388629">IMDB</a>
            <span itemprop="genre">Actiondrama</span>
            <span itemprop="genre">Action</span>
            <span itemprop="genre">Ger</span>
            <span itemprop="genre">GerSub</span>
            <li itemprop="director"><span itemprop="name">Gorō Taniguchi</span></li>
            <li itemprop="actor"><span itemprop="name">Jun Fukuyama</span></li>
            <li itemprop="actor"><span itemprop="name">Yukana</span></li>
            <li itemprop="creator"><span itemprop="name">SUNRISE</span></li>
            <span itemprop="countryOfOrigin">Japan</span>
            </body></html>
        "#;
        let m = parse_title_meta(html, None);
        assert_eq!(m.year.as_deref(), Some("2006 – 2008"));
        assert_eq!(m.fsk, Some(16));
        assert_eq!(m.country.as_deref(), Some("Japan"));
        assert_eq!(
            m.imdb.as_deref(),
            Some("https://www.imdb.com/title/tt0388629")
        );
        assert_eq!(m.genres, vec!["Actiondrama", "Action"]); // Ger/GerSub gefiltert
        assert_eq!(m.directors, vec!["Gorō Taniguchi"]);
        assert_eq!(m.actors, vec!["Jun Fukuyama", "Yukana"]);
        assert_eq!(m.producers, vec!["SUNRISE"]);
        assert!(m.description.as_deref() == Some("Eine Beschreibung."));
    }

    #[test]
    fn title_meta_liest_aggregate_rating() {
        // Echter aniworld-Block: ratingValue 4 von bestRating 5 -> auf 0–10 normiert = 8.0.
        let html = r#"<html><body>
            <div class="starRatingResult" itemtype="http://schema.org/AggregateRating"
                 itemscope itemprop="aggregateRating">
              <div class="hidden"><span itemprop="worstRating">0</span></div>
              <strong> <span itemprop="ratingValue">4</span> </strong>
              <span class="mellow"> / <span itemprop="bestRating">5</span> </span>
              von <span itemprop="ratingCount">3775</span> Bewertungen
            </div>
            </body></html>"#;
        let m = parse_title_meta(html, None);
        assert_eq!(m.rating, Some(8.0));
        assert_eq!(m.votes, Some(3775));
    }

    #[test]
    fn title_meta_ohne_rating_bleibt_leer() {
        let m = parse_title_meta("<html><body>kein rating</body></html>", None);
        assert_eq!(m.rating, None);
        assert_eq!(m.votes, None);
    }

    #[test]
    fn og_meta_liest_image_und_description() {
        let base = reqwest::Url::parse("https://aniworld.to/anime/stream/x").unwrap();
        let html = r#"<html><head>
            <meta property="og:title" content="X">
            <meta property="og:image" content="https://cdn.example/poster.jpg">
            <meta property="og:description" content="  Eine Beschreibung.  ">
            </head><body></body></html>"#;
        let (img, desc) = parse_og(html, Some(&base));
        assert_eq!(img.as_deref(), Some("https://cdn.example/poster.jpg"));
        assert_eq!(desc.as_deref(), Some("Eine Beschreibung."));
    }

    #[test]
    fn og_image_relativ_wird_absolut_https() {
        let base = reqwest::Url::parse("https://aniworld.to/anime/stream/x").unwrap();
        let html = r#"<meta property="og:image" content="/img/cover.jpg">"#;
        let (img, _) = parse_og(html, Some(&base));
        assert_eq!(img.as_deref(), Some("https://aniworld.to/img/cover.jpg"));
    }

    #[test]
    fn poster_bevorzugt_itemprop_cover_vor_og_image() {
        let base = reqwest::Url::parse("https://aniworld.to/anime/stream/x").unwrap();
        let html = r#"<html><head>
            <meta property="og:image" content="https://aniworld.to/public/img/facebook.jpg">
            </head><body>
            <img itemprop="image" data-src="/public/img/cover/x-stream-cover-ABC_220x330.jpg">
            </body></html>"#;
        let (img, _) = parse_og(html, Some(&base));
        assert_eq!(
            img.as_deref(),
            Some("https://aniworld.to/public/img/cover/x-stream-cover-ABC_220x330.jpg")
        );
    }

    #[test]
    fn og_image_nicht_https_ist_none() {
        let base = reqwest::Url::parse("https://aniworld.to/x").unwrap();
        let html = r#"<meta property="og:image" content="http://evil.example/x.jpg">"#;
        let (img, _) = parse_og(html, Some(&base));
        assert!(img.is_none());
    }

    #[test]
    fn og_meta_fehlend_ist_none() {
        let (img, desc) = parse_og("<html><head></head><body>x</body></html>", None);
        assert!(img.is_none());
        assert!(desc.is_none());
    }

    #[test]
    fn slug_aus_allen_url_formen() {
        // aniworld ALT: /anime/stream/<slug> (Alias, bleibt gültig)
        assert_eq!(
            slug_from_url("https://aniworld.to/anime/stream/one-piece/staffel-1/episode-1")
                .as_deref(),
            Some("one-piece")
        );
        // aniworld NEU (2026-12): /anime/<slug> ohne /stream/
        assert_eq!(
            slug_from_url("https://aniworld.to/anime/one-piece/staffel-1/episode-1").as_deref(),
            Some("one-piece")
        );
        assert_eq!(
            slug_from_url("https://aniworld.to/anime/boruto-naruto-next-generations").as_deref(),
            Some("boruto-naruto-next-generations")
        );
        // serienstream REAL: /serie/<slug> (ohne /stream/)
        assert_eq!(
            slug_from_url("https://serienstream.to/serie/black-clover/staffel-2/episode-8")
                .as_deref(),
            Some("black-clover")
        );
        // altes /serie/stream/<slug> ergibt weiter den echten Slug (nicht „stream")
        assert_eq!(
            slug_from_url("https://serienstream.to/serie/stream/dark/staffel-1").as_deref(),
            Some("dark")
        );
        // Serien-Übersicht ohne Pfad-Tiefe
        assert_eq!(
            slug_from_url("https://serienstream.to/serie/arrow").as_deref(),
            Some("arrow")
        );
        assert_eq!(slug_from_url("https://serienstream.to/"), None);
    }

    #[test]
    fn allows_supported_hosts() {
        assert!(
            validate_source_url("https://aniworld.to/anime/stream/x/staffel-1/episode-1").is_ok()
        );
        assert!(validate_source_url("https://serienstream.to/serie/stream/y").is_ok());
        assert!(validate_source_url("https://s.to/serie/stream/y").is_ok());
    }

    #[test]
    fn rejects_ssrf_targets() {
        assert!(validate_source_url("http://aniworld.to/x").is_err()); // kein https
        assert!(validate_source_url("https://169.254.169.254/latest/meta-data").is_err());
        assert!(validate_source_url("https://localhost/admin").is_err());
        assert!(validate_source_url("https://evil.example/aniworld.to").is_err());
        assert!(validate_source_url("https://aniworld.to.evil.example/x").is_err());
        assert!(validate_source_url("file:///etc/passwd").is_err());
        assert!(validate_source_url("not a url").is_err());
    }

    #[test]
    fn routing_uses_host_not_substring() {
        assert_eq!(
            base_for_url("https://serienstream.to/serie/stream/x"),
            BASE_STO
        );
        assert_eq!(base_for_url("https://s.to/serie/stream/x"), BASE_STO);
        assert_eq!(base_for_url("https://aniworld.to/anime/stream/x"), BASE);
        // Query/Pfad mit fremdem Portalnamen darf die Basis nicht umlenken.
        assert_eq!(
            base_for_url("https://aniworld.to/anime/stream/x?ref=serienstream.to"),
            BASE
        );
        assert!(is_filmo("https://filmo.to/movies/x"));
        assert!(!is_filmo("https://aniworld.to/anime/stream/x?q=filmo.to"));
    }
}
