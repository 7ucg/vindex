//! Scraper für die SerienStream-Software.
//!
//! Die Selektoren der Episoden-/Staffel-Logik (`/anime/stream/<slug>/…`) treffen
//! aktuell **aniworld.to**. [`parse_provider_links`] bedient dagegen **beide**
//! Hoster-Markups: zuerst aniworlds `li[data-lang-key][data-link-target]` mit
//! `<h4>`-Hostername und `/redirect/N`, und falls das nichts liefert, das neue
//! serienstream.to-Markup (`button[data-provider-name][data-play-url]` mit
//! `data-language-id`/`-label`, Link `/r?t=<token>`). serienstream.to leidet
//! zusätzlich unter häufigen Cloudflare-Captchas; der Parser ist nur gegen ein
//! Fixture verifiziert. s.to ist stillgelegt (→ serienstream.to). Portiert aus
//! `pages/aniworld_to.py` und `models/aniworld_to/*`.

use regex::Regex;
use scraper::{Html, Selector};

use crate::error::{Error, Result};
use crate::model::{CatalogEntry, Episode, Hoster, Language, ProviderLinks};

/// Lädt den Serien-Katalog von `/serien?by=alpha` (alphabetisch, voller Katalog).
pub async fn fetch_catalog(client: &reqwest::Client, base: &str) -> Result<Vec<CatalogEntry>> {
    let url = format!("{base}/serien?by=alpha");
    fetch_listing(client, &url).await
}

/// Lädt eine beliebige Listenseite (Katalog, Genre `/genre/<slug>`, Jahr
/// `/jahr/<jahr>`) und parst die Titel — gleiches Item-Markup wie der Katalog.
pub async fn fetch_listing(client: &reqwest::Client, url: &str) -> Result<Vec<CatalogEntry>> {
    let body = super::fetch_text(client, url).await?;
    Ok(parse_catalog(&body))
}

/// Reine HTML→Katalog-Logik: `<a href="/serie/<slug>">Titel`, dedupliziert,
/// nur Basis-Links (keine `/serie/<slug>/staffel-…`).
fn parse_catalog(body: &str) -> Vec<CatalogEntry> {
    let doc = Html::parse_document(body);
    let sel = Selector::parse(r#"a[href^="/serie/"]"#).unwrap();
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for el in doc.select(&sel) {
        let href = el.value().attr("href").unwrap_or("");
        let slug = href.trim_start_matches("/serie/");
        if slug.is_empty() || slug.contains('/') {
            continue;
        }
        if !seen.insert(slug.to_string()) {
            continue;
        }
        let title = el.text().collect::<String>().trim().to_string();
        if title.is_empty() {
            continue;
        }
        out.push(CatalogEntry {
            title,
            slug: slug.to_string(),
        });
    }
    out
}

/// true für das serienstream.to/s.to-Markup (anders als aniworld: `/serie/<slug>`,
/// Staffel-/Folgen-Links statt `hosterSiteDirectNav`).
fn is_sto_base(base: &str) -> bool {
    base.contains("serienstream") || base.contains("//s.to") || base.contains(".s.to")
}

/// Ein Slug darf nur `[a-z0-9-]` sein — nie roh in URLs oder CSS-Selektoren.
fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Liefert die Staffel-Nummern eines Titels (`0` = Filme-Tab).
pub async fn list_seasons(client: &reqwest::Client, base: &str, slug: &str) -> Result<Vec<u32>> {
    if is_sto_base(base) {
        if !valid_slug(slug) {
            return Ok(Vec::new());
        }
        let url = format!("{base}/serie/{slug}");
        let body = super::fetch_text(client, &url).await?;
        return Ok(parse_sto_seasons(&body, slug));
    }
    // Neue Canonical-URL `/anime/<slug>` (die alte `/anime/stream/<slug>` ist nur ein
    // Redirect-Alias und liefert dem plain-Client eine leere Hülle ohne Hoster-Buttons).
    let url = format!("{base}/anime/{slug}");
    let body = super::fetch_text(client, &url).await?;
    Ok(parse_season_nav(&body))
}

/// serienstream-Staffeln: alle `N` aus `/serie/<slug>/staffel-N[/…]`-Links.
/// Statischer Selektor, Filterung in Rust (kein Slug im Selektor).
fn parse_sto_seasons(body: &str, slug: &str) -> Vec<u32> {
    let doc = Html::parse_document(body);
    let sel = Selector::parse("a[href]").unwrap();
    let prefix = format!("/serie/{slug}/staffel-");
    let mut out = std::collections::BTreeSet::new();
    for el in doc.select(&sel) {
        let href = el.value().attr("href").unwrap_or("");
        if let Some(rest) = href.strip_prefix(&prefix) {
            let num: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Ok(n) = num.parse::<u32>() {
                out.insert(n);
            }
        }
    }
    out.into_iter().collect()
}

/// serienstream-Folgen einer Staffel: `/serie/<slug>/staffel-N/episode-M`-Links.
/// Statischer Selektor; die Ziel-URL wird aus validierten Teilen gebaut, nie aus
/// dem rohen href. Der Linktext ist nur die Nummer, daher „Folge M" als Titel.
fn parse_sto_episodes(body: &str, base: &str, slug: &str, season: u32) -> Vec<Episode> {
    let doc = Html::parse_document(body);
    let sel = Selector::parse("a[href]").unwrap();
    let prefix = format!("/serie/{slug}/staffel-{season}/episode-");
    let mut seen = std::collections::BTreeSet::new();
    let mut out = Vec::new();
    for el in doc.select(&sel) {
        let href = el.value().attr("href").unwrap_or("");
        let Some(rest) = href.strip_prefix(&prefix) else {
            continue;
        };
        let num: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        let Ok(m) = num.parse::<u32>() else { continue };
        if !seen.insert(m) {
            continue;
        }
        let text = el.text().collect::<String>().trim().to_string();
        let title = if text.is_empty() || text == m.to_string() {
            format!("Folge {m}")
        } else {
            text
        };
        out.push(Episode {
            // Aus validierten Teilen gebaut, nicht aus dem rohen href.
            url: format!("{base}/serie/{slug}/staffel-{season}/episode-{m}"),
            title,
            season,
            index_in_season: m,
            explicit_number: Some(m),
        });
    }
    out.sort_by_key(|e| e.index_in_season);
    out
}

/// Reine HTML→Staffel-Logik von [`list_seasons`]. Liest die Staffel-Navigation
/// (`div.hosterSiteDirectNav`): numerische Einträge sind Staffeln, „Filme" ist
/// Staffel 0. Episoden-Links (`data-episode-id`) werden ausgelassen. Sortiert &
/// dedupliziert.
pub(crate) fn parse_season_nav(body: &str) -> Vec<u32> {
    let doc = Html::parse_document(body);
    let mut out = std::collections::BTreeSet::new();
    // Neue aniworld-Struktur (2026-12): Staffel-Pills <a … data-season-pill="N"> (0 = Filme).
    let pill_sel = Selector::parse("[data-season-pill]").unwrap();
    for el in doc.select(&pill_sel) {
        if let Some(n) = el
            .value()
            .attr("data-season-pill")
            .and_then(|s| s.trim().parse::<u32>().ok())
        {
            out.insert(n);
        }
    }
    // Fallback: Staffel-Nummern aus `…/staffel-N`-Links (exakt, keine Episoden-Unterlinks).
    if out.is_empty() {
        let a_sel = Selector::parse("a[href]").unwrap();
        for el in doc.select(&a_sel) {
            if let Some(n) = season_from_href(el.value().attr("href").unwrap_or("")) {
                out.insert(n);
            }
        }
    }
    out.into_iter().collect()
}

/// Zählt die distinct Episoden-Pills einer (Staffel-)Seite. Für den Census/Crawl, der die
/// Folgenzahl pro Staffel braucht. Dedupliziert über die volle Episoden-URL (der Hero-
/// „Abspielen"-Button verlinkt zusätzlich Episode 1).
pub(crate) fn count_episode_links(body: &str) -> usize {
    let doc = Html::parse_document(body);
    let a_sel = Selector::parse("a[href]").unwrap();
    let mut seen = std::collections::BTreeSet::new();
    for el in doc.select(&a_sel) {
        let href = el.value().attr("href").unwrap_or("");
        if episode_from_href(href, None).is_some() {
            seen.insert(href.to_string());
        }
    }
    seen.len()
}

/// Staffel-Nummer aus einem reinen `…/staffel-N`-Link (nichts danach). `None` bei
/// Episoden-Unterlinks (`…/staffel-N/episode-M`) oder Nicht-Staffel-Links.
fn season_from_href(href: &str) -> Option<u32> {
    let rest = href.rsplit_once("/staffel-")?.1;
    if rest.is_empty() || !rest.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    rest.parse().ok()
}

/// Episodennummer aus einem `…/staffel-N/episode-M`-Link (nichts nach M). Optional auf
/// eine bestimmte Staffel eingeschränkt. `None`, wenn das Muster nicht passt.
fn episode_from_href(href: &str, season: Option<u32>) -> Option<u32> {
    let (pre, m) = href.rsplit_once("/episode-")?;
    if m.is_empty() || !m.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let s = season_from_href(pre)?;
    if let Some(want) = season {
        if s != want {
            return None;
        }
    }
    m.parse().ok()
}

/// Liefert die Episoden einer Staffel (`season = 0` ⇒ Filme-Tab).
pub async fn list_episodes(
    client: &reqwest::Client,
    base: &str,
    slug: &str,
    season: u32,
) -> Result<Vec<Episode>> {
    if is_sto_base(base) {
        if !valid_slug(slug) {
            return Ok(Vec::new());
        }
        let url = format!("{base}/serie/{slug}/staffel-{season}");
        let body = super::fetch_text(client, &url).await?;
        return Ok(parse_sto_episodes(&body, base, slug, season));
    }
    // Canonical `/anime/<slug>/staffel-N`; Filme sind jetzt `staffel-0` (kein `/filme`-Tab).
    let url = format!("{base}/anime/{slug}/staffel-{season}");
    let body = super::fetch_text(client, &url).await?;

    Ok(parse_episodes(&body, base, season))
}

/// Löst die Hoster-Links einer Episodenseite auf, gruppiert nach Sprache.
///
/// Jeder Hoster-Button ist ein `<li data-lang-key="…" data-link-target="…">` mit
/// einem `<h4>`, das den Hoster-Namen trägt. `data-link-target` zeigt auf
/// `…/redirect/N`.
pub async fn provider_links(
    client: &reqwest::Client,
    base: &str,
    episode_url: &str,
) -> Result<ProviderLinks> {
    // aniworld-Umbau 2026-12: die alte `/anime/stream/…`-Episodenseite ist eine leere Hülle
    // OHNE Hoster-Buttons; nur das Canonical `/anime/…` liefert sie. Index-, Resume- und
    // Alt-URLs können noch `/anime/stream/` enthalten → hier zentral normalisieren. Für
    // serienstream.to (`/serie/…`) ist das ein No-op.
    let episode_url = &episode_url.replacen("/anime/stream/", "/anime/", 1);
    let mut used_stage3 = false;
    let mut body = match super::fetch(client, episode_url).await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let mut body = resp.text().await?;
            if crate::http::looks_like_challenge(&body, status) {
                // Anti-Bot Stufe 2 (opt-in): bei Cloudflare-Verdacht einmalig über den
                // TLS-Impersonate-Client (Chrome-Fingerprint) wiederholen.
                if crate::http::impersonate_enabled() {
                    body = crate::http::get_text_impersonate(episode_url, None).await?;
                }
                // Anti-Bot Stufe 3 (opt-in): kommt die Seite weiter nicht durch (oder ist
                // Impersonate aus), einen echten Browser versuchen — obscura (Desktop) oder
                // den System-WebView (Android, über den Provider). Rendert JS und löst JS-/
                // Cloudflare-Interstitials, DNS erzwungen über 1.1.1.1.
                if crate::http::looks_like_challenge(&body, status)
                    && crate::browser::stage3_enabled()
                {
                    body = crate::browser::fetch_html(episode_url).await?;
                    used_stage3 = true;
                }
                if crate::http::looks_like_challenge(&body, status) {
                    return Err(Error::Challenge(episode_url.to_string()));
                }
            }
            body
        }
        // Netzwerkfehler des plain-Clients (CF setzt die Verbindung per TLS-Fingerprint
        // zurück = „error sending request") → NICHT sofort scheitern: erst Stufe 2
        // (Browser-TLS via wreq), dann Stufe 3 (echter Browser). Schlägt alles fehl, der
        // Originalfehler.
        Err(e) => {
            let via_impersonate = if crate::http::impersonate_enabled() {
                crate::http::get_text_impersonate(episode_url, None)
                    .await
                    .ok()
            } else {
                None
            };
            if let Some(b) = via_impersonate {
                b
            } else if crate::browser::stage3_enabled() {
                used_stage3 = true;
                crate::browser::fetch_html(episode_url)
                    .await
                    .map_err(|_| e)?
            } else {
                return Err(e);
            }
        }
    };

    let mut links = parse_provider_links(&body, base);

    // Leere Server-HTML trotz 200 (z. B. JS-gerenderte Buttons) → einmalig Stufe 3 nachziehen.
    if links.is_empty() && !used_stage3 && crate::browser::stage3_enabled() {
        if let Ok(b) = crate::browser::fetch_html(episode_url).await {
            body = b;
            links = parse_provider_links(&body, base);
        }
    }

    if links.is_empty() {
        return Err(Error::extract(
            "SerienStream",
            "keine Hoster-Links auf der Episodenseite gefunden",
        ));
    }
    Ok(links)
}

/// Reine HTML→Episoden-Logik von [`list_episodes`].
fn parse_episodes(body: &str, base: &str, season: u32) -> Vec<Episode> {
    let doc = Html::parse_document(body);
    // Neue aniworld-Struktur (2026-12): Episoden-Pills
    // `<li><a href="…/staffel-{season}/episode-{n}" class="alphabet-link nav-link">{n}</a></li>`.
    // Keine Titel mehr in der Liste; die Nummer kommt aus der URL. Dedupliziert (der Hero-
    // „Abspielen"-Button verlinkt zusätzlich Episode 1), nach Nummer sortiert.
    let a_sel = Selector::parse("a[href]").unwrap();
    let mut by_num: std::collections::BTreeMap<u32, String> = std::collections::BTreeMap::new();
    for el in doc.select(&a_sel) {
        let href = el.value().attr("href").unwrap_or("");
        if let Some(n) = episode_from_href(href, Some(season)) {
            by_num.entry(n).or_insert_with(|| href.to_string());
        }
    }
    by_num
        .into_iter()
        .map(|(n, href)| Episode {
            // Auf das Canonical `/anime/<slug>/…` normalisieren: die alte `/anime/stream/…`-
            // Episodenseite ist eine leere Hülle OHNE Hoster-Buttons (je nach Rendering liefert
            // die Seite noch solche Pill-Links). Nur das `/anime/…`-Format löst sich auf.
            url: format!("{base}{}", href.replacen("/anime/stream/", "/anime/", 1)),
            title: String::new(),
            season,
            index_in_season: n,
            explicit_number: Some(n),
        })
        .collect()
}

// ─────────────── serienstream.to-spezifisches Listing (href-basiert) ───────────────
//
// serienstream.to nutzt `/serie/<slug>/staffel-N/episode-M` als schlichte `<a href>`
// (kein `hosterSiteDirectNav`/`tbody#seasonN` wie aniworld). Staffel-/Episodenliste
// werden daher direkt aus den Hrefs gezogen. Gegen die echte Seite verifiziert.

/// Staffelnummern aus einer serienstream.to-Seite (`/serie/<slug>/staffel-N`).
/// `staffel-0` = Filme. Sortiert, dedupliziert. Rein/testbar.
pub(crate) fn parse_seasons_sto(html: &str, slug: &str) -> Vec<u32> {
    let re = Regex::new(&format!(r"/serie/{}/staffel-(\d+)", regex::escape(slug))).unwrap();
    let mut set = std::collections::BTreeSet::new();
    for c in re.captures_iter(html) {
        if let Ok(n) = c[1].parse::<u32>() {
            set.insert(n);
        }
    }
    set.into_iter().collect()
}

/// Episoden einer serienstream.to-Staffel (`/serie/<slug>/staffel-N/episode-M`).
/// Sortiert nach Episodennummer, dedupliziert. Rein/testbar.
pub(crate) fn parse_episodes_sto(html: &str, base: &str, slug: &str, season: u32) -> Vec<Episode> {
    let re = Regex::new(&format!(
        r"/serie/{}/staffel-{}/episode-(\d+)",
        regex::escape(slug),
        season
    ))
    .unwrap();
    let mut nums = std::collections::BTreeSet::new();
    for c in re.captures_iter(html) {
        if let Ok(n) = c[1].parse::<u32>() {
            nums.insert(n);
        }
    }
    nums.into_iter()
        .enumerate()
        .map(|(i, n)| Episode {
            url: format!("{base}/serie/{slug}/staffel-{season}/episode-{n}"),
            title: String::new(),
            season,
            index_in_season: (i + 1) as u32,
            explicit_number: Some(n),
        })
        .collect()
}

/// Reine HTML→Hoster-Links-Logik von [`provider_links`].
///
/// Bedient beide Markups: zuerst das aniworld-Markup; liefert das keine Links,
/// wird auf das neue serienstream.to-Markup zurückgefallen.
fn parse_provider_links(body: &str, base: &str) -> ProviderLinks {
    let doc = Html::parse_document(body);
    let links = parse_provider_links_aniworld(&doc, base);
    if !links.is_empty() {
        return links;
    }
    parse_provider_links_serienstream(&doc, base)
}

/// aniworld.to-Markup: `<li data-lang-key="…" data-link-target="…">` mit `<h4>`
/// als Hostername und `…/redirect/N` als Ziel.
fn parse_provider_links_aniworld(doc: &Html, base: &str) -> ProviderLinks {
    let mut links = ProviderLinks::default();
    let li_sel = Selector::parse("li[data-lang-key][data-link-target]").unwrap();
    let h4_sel = Selector::parse("h4").unwrap();
    for li in doc.select(&li_sel) {
        let Some(key) = li.value().attr("data-lang-key") else {
            continue;
        };
        let Some(lang) = Language::from_aniworld_key(key) else {
            continue;
        };
        let Some(target) = li.value().attr("data-link-target") else {
            continue;
        };
        let Some(name) = li.select(&h4_sel).next() else {
            continue;
        };
        let hoster_name = name.text().collect::<String>();
        let Some(hoster) = Hoster::from_site_name(hoster_name.trim()) else {
            continue;
        };
        links
            .by_language
            .entry(lang)
            .or_default()
            .insert(hoster, format!("{base}{target}"));
    }
    links
}

/// Neues serienstream.to-Markup: Jeder Hoster ist ein `<button>` mit
/// `data-provider-name` (Hostername), `data-play-url="/r?t=<token>"` (serverseitiger
/// Weiterleitungs-Link, analog aniworlds `/redirect/N`) und der Sprache direkt am
/// Button über `data-language-id`/`data-language-label`. Das `<token>` ist ein
/// Laravel-Crypt-Payload und wird **nicht** entschlüsselt, sondern unverändert in
/// die absolute URL übernommen.
fn parse_provider_links_serienstream(doc: &Html, base: &str) -> ProviderLinks {
    let mut links = ProviderLinks::default();
    let btn_sel = Selector::parse("button[data-provider-name][data-play-url]").unwrap();
    for btn in doc.select(&btn_sel) {
        let el = btn.value();
        let lang =
            language_from_serienstream(el.attr("data-language-id"), el.attr("data-language-label"));
        let Some(lang) = lang else {
            continue;
        };
        let Some(play_url) = el.attr("data-play-url") else {
            continue;
        };
        let Some(hoster) = el
            .attr("data-provider-name")
            .and_then(|n| Hoster::from_site_name(n.trim()))
        else {
            continue;
        };
        links
            .by_language
            .entry(lang)
            .or_default()
            .insert(hoster, format!("{base}{play_url}"));
    }
    links
}

/// Mappt die serienstream.to-Sprachkennung auf [`Language`].
///
/// Gegen die Live-Seite verifiziert: `data-language-id="1"` („Deutsch") → deutsche
/// Synchro [`Language::GermanDub`], `="2"` („Englisch") → [`Language::EnglishDub`],
/// `="3"` („Ger-Sub") → deutscher Untertitel [`Language::GermanSub`].
/// `data-language-id` hat Vorrang; fehlt sie, entscheidet das `data-language-label`.
fn language_from_serienstream(id: Option<&str>, label: Option<&str>) -> Option<Language> {
    // Das Label ist site-übergreifend eindeutig (serienstream „Ger-Sub", aniworld seit dem
    // 2026-12-Umbau „Deutsch · Untertitel") — darum ZUERST. Die numerische id ist mehrdeutig:
    // aniworld nutzt 2=GerSub/3=EngSub, serienstream 2=EngDub/3=GerSub. Sie bleibt nur Fallback.
    if let Some(lang) = label.and_then(language_from_provider_label) {
        return Some(lang);
    }
    match id.map(str::trim) {
        Some("1") => Some(Language::GermanDub),
        Some("2") => Some(Language::EnglishDub),
        Some("3") => Some(Language::GermanSub),
        _ => None,
    }
}

/// Sprache aus dem Provider-Label. Versteht die kurzen serienstream-Formen
/// („Deutsch", „Englisch", „Ger-Sub") UND die neuen aniworld-Formen
/// („Deutsch · Synchron", „Deutsch · Untertitel", „Englisch · Untertitel").
/// Synchron = Dub, Untertitel/Sub = Sub.
fn language_from_provider_label(label: &str) -> Option<Language> {
    let l = label.trim().to_ascii_lowercase();
    if l.is_empty() {
        return None;
    }
    let sub = l.contains("untertitel") || l.contains("sub");
    if l.contains("deutsch") || l.contains("german") || l.starts_with("ger") {
        return Some(if sub {
            Language::GermanSub
        } else {
            Language::GermanDub
        });
    }
    if l.contains("englisch") || l.contains("english") || l.starts_with("eng") {
        return Some(if sub {
            Language::EnglishSub
        } else {
            Language::EnglishDub
        });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE_T: &str = "https://example.test";

    #[test]
    fn sto_staffeln_aus_serie_links() {
        let html = r#"
            <a href="/serie/breaking-bad/staffel-0">Filme</a>
            <a href="/serie/breaking-bad/staffel-1">1</a>
            <a href="/serie/breaking-bad/staffel-2">2</a>
            <a href="/serie/breaking-bad/staffel-1/episode-1">1</a>
        "#;
        assert_eq!(parse_sto_seasons(html, "breaking-bad"), vec![0, 1, 2]);
    }

    #[test]
    fn sto_folgen_aus_episode_links() {
        let html = r#"
            <li><a href="/serie/breaking-bad/staffel-1/episode-1" class="nav-link">1</a></li>
            <li><a href="/serie/breaking-bad/staffel-1/episode-2" class="nav-link">2</a></li>
            <a href="/serie/breaking-bad/staffel-2/episode-1">1</a>
        "#;
        let eps = parse_sto_episodes(html, "https://serienstream.to", "breaking-bad", 1);
        assert_eq!(eps.len(), 2);
        assert_eq!(eps[0].index_in_season, 1);
        assert_eq!(eps[0].title, "Folge 1");
        assert_eq!(
            eps[0].url,
            "https://serienstream.to/serie/breaking-bad/staffel-1/episode-1"
        );
    }

    #[test]
    fn katalog_parst_serie_links_dedupliziert() {
        let html = r#"
            <a href="/serie/breaking-bad">Breaking Bad</a>
            <a href="/serie/breaking-bad/staffel-1">S1</a>
            <a href="/serie/breaking-bad">Breaking Bad</a>
            <a href="/serie/dark">Dark</a>
            <a href="/anleitung">Hilfe</a>
        "#;
        let cat = parse_catalog(html);
        assert_eq!(cat.len(), 2);
        assert_eq!(cat[0].slug, "breaking-bad");
        assert_eq!(cat[0].title, "Breaking Bad");
        assert_eq!(cat[1].slug, "dark");
    }

    #[test]
    fn hoster_links_nach_sprache_gruppiert() {
        let html = r#"<ul>
            <li data-lang-key="1" data-link-target="/redirect/11"><h4>VOE</h4></li>
            <li data-lang-key="1" data-link-target="/redirect/12"><h4> Vidoza </h4></li>
            <li data-lang-key="3" data-link-target="/redirect/13"><h4>Filemoon</h4></li>
        </ul>"#;
        let links = parse_provider_links(html, BASE_T);
        assert_eq!(
            links.link(Language::GermanDub, Hoster::Voe),
            Some("https://example.test/redirect/11")
        );
        assert_eq!(
            links.link(Language::GermanDub, Hoster::Vidoza),
            Some("https://example.test/redirect/12")
        );
        assert_eq!(
            links.link(Language::GermanSub, Hoster::Filemoon),
            Some("https://example.test/redirect/13")
        );
    }

    #[test]
    fn hoster_links_ueberspringt_unbekannte_eintraege() {
        let html = r#"<ul>
            <li data-lang-key="9" data-link-target="/redirect/1"><h4>VOE</h4></li>
            <li data-lang-key="1" data-link-target="/redirect/2"><h4>Unbekannt</h4></li>
            <li data-lang-key="1" data-link-target="/redirect/3"></li>
            <li data-lang-key="1"><h4>VOE</h4></li>
            <li data-link-target="/redirect/4"><h4>VOE</h4></li>
        </ul>"#;
        assert!(parse_provider_links(html, BASE_T).is_empty());
    }

    #[test]
    fn hoster_links_leeres_html_ist_leer() {
        assert!(parse_provider_links("", BASE_T).is_empty());
    }

    #[test]
    fn hoster_links_letzter_eintrag_pro_hoster_gewinnt() {
        let html = r#"
            <li data-lang-key="2" data-link-target="/redirect/1"><h4>VOE</h4></li>
            <li data-lang-key="2" data-link-target="/redirect/2"><h4>VOE</h4></li>"#;
        let links = parse_provider_links(html, BASE_T);
        assert_eq!(
            links.link(Language::EnglishSub, Hoster::Voe),
            Some("https://example.test/redirect/2")
        );
    }

    // Synthetisches serienstream.to-Markup: echte Struktur, aber frei erfundene
    // Tokens/Ids/Titel (kein echter Laravel-Crypt-Payload, kein Copyright-Inhalt).
    const SERIENSTREAM_HTML: &str = r#"
    <div id="episode-links" class="row">
        <div class="col-12"><h5 class="h6 text-muted">Deutsch</h5></div>
        <div class="col-12 col-sm-6">
            <div class="link-wrapper">
                <button type="button" class="link-box btn btn-dark"
                        data-link-id="1000001"
                        data-play-url="/r?t=SYNTH-DE-VOE-TOKEN"
                        data-auto-embed="1"
                        data-provider-name="VOE"
                        data-language-label="Deutsch"
                        data-language-id="1">
                    <span class="text-white">VOE</span>
                </button>
            </div>
        </div>
        <div class="col-12 col-sm-6">
            <div class="link-wrapper">
                <button type="button" class="link-box btn btn-dark"
                        data-link-id="1000002"
                        data-play-url="/r?t=SYNTH-DE-VIDOZA-TOKEN"
                        data-auto-embed="1"
                        data-provider-name=" Vidoza "
                        data-language-label="Deutsch"
                        data-language-id="1">
                    <span class="text-white">Vidoza</span>
                </button>
            </div>
        </div>
        <div class="col-12"><h5 class="h6 text-muted">Englisch</h5></div>
        <div class="col-12 col-sm-6">
            <div class="link-wrapper">
                <button type="button" class="link-box btn btn-dark"
                        data-link-id="1000003"
                        data-play-url="/r?t=SYNTH-EN-VOE-TOKEN"
                        data-auto-embed="1"
                        data-provider-name="VOE"
                        data-language-label="Englisch"
                        data-language-id="2">
                    <span class="text-white">VOE</span>
                </button>
            </div>
        </div>
        <div class="col-12 col-sm-6">
            <div class="link-wrapper">
                <button type="button" class="link-box btn btn-dark"
                        data-link-id="1000004"
                        data-play-url="/r?t=SYNTH-EN-UNKNOWN-TOKEN"
                        data-auto-embed="1"
                        data-provider-name="UnbekannterHoster"
                        data-language-label="Englisch"
                        data-language-id="2">
                    <span class="text-white">UnbekannterHoster</span>
                </button>
            </div>
        </div>
    </div>"#;

    #[test]
    fn serienstream_sprache_id_und_label() {
        // Gegen die Live-Seite verifiziert (black-clover s2e8): 1=Deutsch, 2=Englisch, 3=Ger-Sub.
        assert_eq!(
            language_from_serienstream(Some("1"), Some("Deutsch")),
            Some(Language::GermanDub)
        );
        assert_eq!(
            language_from_serienstream(Some("2"), Some("Englisch")),
            Some(Language::EnglishDub)
        );
        assert_eq!(
            language_from_serienstream(Some("3"), Some("Ger-Sub")),
            Some(Language::GermanSub)
        );
        // Ohne id entscheidet das Label.
        assert_eq!(
            language_from_serienstream(None, Some("Ger-Sub")),
            Some(Language::GermanSub)
        );
        assert_eq!(language_from_serienstream(Some("9"), Some("Klingon")), None);
    }

    #[test]
    fn serienstream_hoster_links_nach_sprache_gruppiert() {
        let links = parse_provider_links(SERIENSTREAM_HTML, BASE_T);
        assert_eq!(
            links.link(Language::GermanDub, Hoster::Voe),
            Some("https://example.test/r?t=SYNTH-DE-VOE-TOKEN")
        );
        assert_eq!(
            links.link(Language::GermanDub, Hoster::Vidoza),
            Some("https://example.test/r?t=SYNTH-DE-VIDOZA-TOKEN")
        );
        assert_eq!(
            links.link(Language::EnglishDub, Hoster::Voe),
            Some("https://example.test/r?t=SYNTH-EN-VOE-TOKEN")
        );
        // Unbekannter Hoster wird übersprungen; sonst nichts zusätzlich.
        assert!(links.link(Language::EnglishDub, Hoster::Vidoza).is_none());
        assert_eq!(
            links.hosters_for(Language::GermanDub).map(|m| m.len()),
            Some(2)
        );
        assert_eq!(
            links.hosters_for(Language::EnglishDub).map(|m| m.len()),
            Some(1)
        );
    }

    // Neue aniworld-Struktur (2026-12): Episoden-Pills, nur Nummern. Der Hero-„Abspielen"-
    // Button verlinkt Episode 1 zusätzlich (muss dedupliziert werden).
    fn episoden_html() -> &'static str {
        r#"
        <a href="/anime/x/staffel-1/episode-1" class="btn btn-primary series-play-btn">Abspielen</a>
        <ul class="episodes">
          <li class="nav-item"><a href="/anime/x/staffel-1/episode-1" class="alphabet-link nav-link">1</a></li>
          <li class="nav-item"><a href="/anime/x/staffel-1/episode-3" class="alphabet-link nav-link">3</a></li>
          <li class="nav-item"><a href="/anime/x/staffel-2/episode-1" class="alphabet-link nav-link">1</a></li>
        </ul>"#
    }

    #[test]
    fn episoden_nur_der_gewuenschten_staffel() {
        let eps = parse_episodes(episoden_html(), BASE_T, 2);
        assert_eq!(eps.len(), 1);
        assert_eq!(eps[0].season, 2);
        assert_eq!(eps[0].title, ""); // keine Titel mehr in der Liste
        assert_eq!(
            eps[0].url,
            "https://example.test/anime/x/staffel-2/episode-1"
        );
    }

    #[test]
    fn episoden_nummer_aus_url() {
        let eps = parse_episodes(episoden_html(), BASE_T, 1);
        assert_eq!(eps[0].explicit_number, Some(1));
        assert_eq!(eps[0].index_in_season, 1);
    }

    #[test]
    fn episoden_hero_dupe_wird_entfernt_und_sortiert() {
        // Staffel 1: Episode 1 (Pill + Hero) + Episode 3 → dedupliziert = 2, nach Nummer sortiert.
        let eps = parse_episodes(episoden_html(), BASE_T, 1);
        assert_eq!(eps.len(), 2);
        assert_eq!(eps[1].index_in_season, 3);
        assert_eq!(eps[1].explicit_number, Some(3));
    }

    #[test]
    fn episoden_unbekannte_staffel_ist_leer() {
        assert!(parse_episodes(episoden_html(), BASE_T, 7).is_empty());
    }

    #[test]
    fn aniworld_neue_hoster_struktur_label_sprache() {
        // Neue aniworld-Episodenseite: Button-Schema wie serienstream, aber Labels
        // „Deutsch · Untertitel" usw. Die id=2 wäre nach serienstream-Semantik EnglishDub —
        // das Label muss gewinnen (GermanSub). „Anbieter" ist kein echter Hoster.
        let html = r#"
        <button data-link-id="1" data-play-url="/r?t=TOK-GERDUB-VOE" data-provider-name="VOE"
                data-language-label="Deutsch · Synchron" data-language-id="1">VOE</button>
        <button data-link-id="2" data-play-url="/r?t=TOK-GERSUB-VOE" data-provider-name="VOE"
                data-language-label="Deutsch · Untertitel" data-language-id="2">VOE</button>
        <button data-link-id="3" data-play-url="/r?t=TOK-ENGSUB-FM" data-provider-name="Filemoon"
                data-language-label="Englisch · Untertitel" data-language-id="3">Filemoon</button>
        <button data-link-id="4" data-play-url="/r?t=TOK-LABEL" data-provider-name="Anbieter"
                data-language-label="Deutsch · Synchron" data-language-id="1">Anbieter</button>"#;
        let links = parse_provider_links(html, BASE_T);
        assert_eq!(
            links.link(Language::GermanDub, Hoster::Voe),
            Some("https://example.test/r?t=TOK-GERDUB-VOE")
        );
        assert_eq!(
            links.link(Language::GermanSub, Hoster::Voe),
            Some("https://example.test/r?t=TOK-GERSUB-VOE")
        );
        assert_eq!(
            links.link(Language::EnglishSub, Hoster::Filemoon),
            Some("https://example.test/r?t=TOK-ENGSUB-FM")
        );
        // „Anbieter" ist kein echter Hoster → GermanDub hat nur VOE.
        assert_eq!(
            links.hosters_for(Language::GermanDub).map(|m| m.len()),
            Some(1)
        );
    }

    #[test]
    fn provider_label_versteht_beide_formate() {
        assert_eq!(
            language_from_provider_label("Deutsch · Synchron"),
            Some(Language::GermanDub)
        );
        assert_eq!(
            language_from_provider_label("Deutsch · Untertitel"),
            Some(Language::GermanSub)
        );
        assert_eq!(
            language_from_provider_label("Englisch · Untertitel"),
            Some(Language::EnglishSub)
        );
        assert_eq!(
            language_from_provider_label("Deutsch"),
            Some(Language::GermanDub)
        );
        assert_eq!(
            language_from_provider_label("Ger-Sub"),
            Some(Language::GermanSub)
        );
        assert_eq!(language_from_provider_label("Klingon"), None);
    }

    // Synthetisches serienstream.to-Listing (href-basiert), echte Struktur.
    const STO_LISTING: &str = r#"
    <div class="hosterSiteDirectNav">
      <a href="/serie/black-clover/staffel-0">Filme</a>
      <a href="/serie/black-clover/staffel-1">1</a>
      <a href="/serie/black-clover/staffel-2">2</a>
      <a href="/serie/black-clover/staffel-3">3</a>
    </div>
    <table>
      <a href="/serie/black-clover/staffel-2/episode-1">E1</a>
      <a href="/serie/black-clover/staffel-2/episode-2">E2</a>
      <a href="/serie/black-clover/staffel-2/episode-10">E10</a>
      <a href="/serie/black-clover/staffel-1/episode-5">S1E5</a>
    </table>"#;

    #[test]
    fn sto_staffeln_aus_hrefs() {
        // Filme→0, Staffeln numerisch, sortiert/dedupliziert.
        assert_eq!(
            parse_seasons_sto(STO_LISTING, "black-clover"),
            vec![0, 1, 2, 3]
        );
        // Fremder Slug → nichts.
        assert!(parse_seasons_sto(STO_LISTING, "naruto").is_empty());
    }

    #[test]
    fn sto_episoden_aus_hrefs() {
        let eps = parse_episodes_sto(STO_LISTING, "https://serienstream.to", "black-clover", 2);
        // Nur Staffel 2, nach Episodennummer sortiert (1,2,10).
        assert_eq!(eps.len(), 3);
        assert_eq!(eps[0].explicit_number, Some(1));
        assert_eq!(eps[1].explicit_number, Some(2));
        assert_eq!(eps[2].explicit_number, Some(10));
        assert_eq!(eps[2].index_in_season, 3);
        assert_eq!(
            eps[0].url,
            "https://serienstream.to/serie/black-clover/staffel-2/episode-1"
        );
        assert_eq!(eps[0].season, 2);
    }

    #[test]
    fn episoden_filme_tab_ist_staffel_null() {
        // Filme sind jetzt staffel-0 (kein eigener /filme-Tab mehr), als Episoden-Pills.
        let html = r#"
        <ul><li><a href="/anime/x/staffel-0/episode-1" class="alphabet-link">1</a></li>
            <li><a href="/anime/x/staffel-0/episode-2" class="alphabet-link">2</a></li></ul>"#;
        let eps = parse_episodes(html, BASE_T, 0);
        assert_eq!(eps.len(), 2);
        assert_eq!(eps[0].season, 0);
        assert_eq!(eps[0].index_in_season, 1);
        assert_eq!(
            eps[1].url,
            "https://example.test/anime/x/staffel-0/episode-2"
        );
        assert_eq!(eps[1].index_in_season, 2);
    }

    // Neue Staffel-Navigation (2026-12): Staffel-Pills mit data-season-pill (0 = Filme).
    const NAV_HTML: &str = r#"
    <ul>
      <li class="nav-item"><a href="/anime/x/staffel-0" data-season-pill="0">Filme</a></li>
      <li class="nav-item"><a href="/anime/x/staffel-1" data-season-pill="1">1</a></li>
      <li class="nav-item"><a href="/anime/x/staffel-2" data-season-pill="2">2</a></li>
      <li class="nav-item"><a href="/anime/x/staffel-3" data-season-pill="3">3</a></li>
      <li class="nav-item"><a href="/anime/x/staffel-1/episode-1" class="alphabet-link">1</a></li>
    </ul>"#;

    #[test]
    fn staffel_nav_filme_und_staffeln() {
        // Filme → 0, Staffeln numerisch; Episoden-Pills (ohne data-season-pill) ignoriert.
        assert_eq!(parse_season_nav(NAV_HTML), vec![0, 1, 2, 3]);
    }

    #[test]
    fn staffel_nav_sortiert_und_dedupliziert() {
        let html = r##"
        <a data-season-pill="3">3</a><a data-season-pill="1">1</a>
        <a data-season-pill="3">3</a><a data-season-pill="2">2</a>"##;
        assert_eq!(parse_season_nav(html), vec![1, 2, 3]);
    }

    #[test]
    fn staffel_nav_fallback_aus_hrefs() {
        // Ohne data-season-pill: Staffel-Nummern aus reinen …/staffel-N-Links (Episoden-
        // Unterlinks ignoriert).
        let html = r#"
        <a href="/anime/x/staffel-1">1</a>
        <a href="/anime/x/staffel-2">2</a>
        <a href="/anime/x/staffel-2/episode-5">5</a>"#;
        assert_eq!(parse_season_nav(html), vec![1, 2]);
    }

    #[test]
    fn staffel_nav_ohne_filme_tab() {
        // Nur echte Staffeln, kein Filme-Pill (0).
        let html = r##"
        <a data-season-pill="1">1</a>
        <a data-season-pill="2">2</a>"##;
        assert_eq!(parse_season_nav(html), vec![1, 2]);
    }

    #[test]
    fn staffel_nav_leer_oder_fremd_ist_leer() {
        assert!(parse_season_nav("").is_empty());
        // Nav fehlt → nichts; nicht-numerische Labels werden ignoriert.
        assert!(parse_season_nav(
            r##"<div class="hosterSiteDirectNav"><ul><li><a href="#">Staffel A</a></li></ul></div>"##
        )
        .is_empty());
    }
}

#[cfg(test)]
mod sto_live {
    use crate::model::{Hoster, Language};
    #[tokio::test]
    #[ignore = "Netz"]
    async fn sto_providers_live() {
        let client = crate::http::browser_client().unwrap();
        let url = "https://serienstream.to/serie/black-clover/staffel-2/episode-8";
        match super::provider_links(&client, "https://serienstream.to", url).await {
            Ok(links) => {
                for lang in [
                    Language::GermanDub,
                    Language::EnglishDub,
                    Language::GermanSub,
                ] {
                    if let Some(m) = links.hosters_for(lang) {
                        println!("{:?}: {:?}", lang, m.keys().collect::<Vec<_>>());
                    }
                }
                // ersten VOE/German-Embed holen und auflösen
                if let Some(embed) = links.link(Language::GermanDub, Hoster::Voe) {
                    println!("EMBED: {embed}");
                    match crate::hoster::resolve(&client, Hoster::Voe, embed).await {
                        Ok(r) => println!(
                            "VOE OK: is_hls={} {}",
                            r.is_hls,
                            &r.url[..r.url.len().min(90)]
                        ),
                        Err(e) => println!("VOE FEHLER: {e}"),
                    }
                }
            }
            Err(e) => println!("PROVIDER FEHLER: {e}"),
        }
    }
}
