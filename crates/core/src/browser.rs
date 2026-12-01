//! Anti-Bot Stufe 3: Headless-Browser (obscura) hinter einem 1.1.1.1-Resolver-Proxy.
//!
//! obscura (h4ckf0r0day/obscura) rendert JavaScript und kommt dadurch an Seiten,
//! an denen die reqwest- (Stufe 1) und wreq-Impersonate-Pfade (Stufe 2) scheitern.
//! obscura nutzt aber System-DNS und hat keinen DNS-Flag — die Portale brauchen
//! jedoch 1.1.1.1. Deshalb startet vindex für den Aufruf einen lokalen HTTP-CONNECT-
//! Proxy (nur `127.0.0.1`, ephemerer Port, lebt nur für diesen einen Aufruf), der
//! jeden `CONNECT` über den gemeinsamen 1.1.1.1-Resolver auflöst und dabei denselben
//! SSRF-Filter ([`crate::http::is_forbidden_ip`]) anwendet wie der Rest von vindex.
//! obscura wird mit `--proxy http://127.0.0.1:<port>` gestartet.
//!
//! Opt-in über `VINDEX_OBSCURA` (Pfad zum obscura-Binary). Ohne das ist Stufe 3 aus.

use std::future::Future;
use std::net::{IpAddr, SocketAddr};
use std::pin::Pin;
use std::process::Stdio;
use std::sync::RwLock;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::Command;

use crate::error::{Error, Result};

/// Prozessweiter Pfad zum obscura-Binary (aus `VINDEX_OBSCURA`). `None`/leer ⇒ aus.
/// Zur Laufzeit änderbar (Desktop-Netzwerk-Einstellungen), daher `RwLock` statt `OnceLock`.
static OBSCURA_PATH: RwLock<Option<String>> = RwLock::new(None);

/// Setzt (oder löscht) den obscura-Pfad. Aus [`crate::config::Settings::load`] beim
/// Start und aus den Desktop-Einstellungen zur Laufzeit.
pub fn set_obscura_path(path: Option<String>) {
    let v = path.filter(|p| !p.trim().is_empty());
    if let Ok(mut g) = OBSCURA_PATH.write() {
        *g = v;
    }
}

fn obscura_path() -> Option<String> {
    OBSCURA_PATH.read().ok().and_then(|g| g.clone())
}

/// True, wenn Stufe 3 aktiv ist (obscura-Pfad gesetzt).
pub fn obscura_enabled() -> bool {
    OBSCURA_PATH.read().map(|g| g.is_some()).unwrap_or(false)
}

/// Was Stufe 3 liefern soll: die gerenderte Seite oder nur die finale URL.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage3Mode {
    /// Gerendertes HTML (`document.documentElement.outerHTML`) — wie `--dump html`.
    Html,
    /// Finale URL nach allen Redirects (`location.href`) — wie `--eval location.href`.
    FinalUrl,
}

type Stage3Future = Pin<Box<dyn Future<Output = Result<String>> + Send>>;
/// Prozessweiter Stufe-3-Provider. Alternative zu obscura für Plattformen ohne
/// externe Binaries (Android: der System-WebView rendert selbst). Gesetzt ⇒ hat
/// Vorrang vor obscura. Bekommt URL + Modus, liefert HTML bzw. finale URL.
type Stage3Provider = Box<dyn Fn(String, Stage3Mode) -> Stage3Future + Send + Sync>;
static STAGE3_PROVIDER: RwLock<Option<Stage3Provider>> = RwLock::new(None);

/// Setzt (oder löscht mit `None`) den Stufe-3-Provider. Auf Android bedient ihn die
/// App mit dem System-WebView; auf Desktop ungenutzt (dort macht obscura Stufe 3).
pub fn set_stage3_provider(provider: Option<Stage3Provider>) {
    if let Ok(mut g) = STAGE3_PROVIDER.write() {
        *g = provider;
    }
}

fn stage3_provider_present() -> bool {
    STAGE3_PROVIDER.read().map(|g| g.is_some()).unwrap_or(false)
}

/// True, wenn Stufe 3 irgendwie verfügbar ist — über einen Provider (WebView) **oder**
/// obscura. Portal-Code gated die Challenge-Eskalation darüber (statt nur obscura).
pub fn stage3_enabled() -> bool {
    stage3_provider_present() || obscura_enabled()
}

/// Ruft den gesetzten Provider auf (Lock wird vor dem `await` wieder freigegeben,
/// damit das Future `'static`/Send ungestört laufen kann).
async fn call_stage3_provider(url: &str, mode: Stage3Mode) -> Result<String> {
    let fut = {
        let g = STAGE3_PROVIDER
            .read()
            .map_err(|_| Error::extract("stage3", "Provider-Lock vergiftet"))?;
        match g.as_ref() {
            Some(f) => f(url.to_string(), mode),
            None => return Err(Error::extract("stage3", "Stufe-3-Provider nicht gesetzt")),
        }
    };
    let out = fut.await?;
    // Gleiche Obergrenze wie beim obscura-Pfad: ein kompromittierter/fehlerhafter
    // Provider soll nicht beliebig viel Speicher liefern können.
    if out.len() > MAX_HTML_BYTES {
        return Err(Error::extract("stage3", "Provider-Antwort zu groß"));
    }
    Ok(out)
}

/// Obergrenze für die von obscura gelieferte Seite.
const MAX_HTML_BYTES: usize = 16 * 1024 * 1024;
/// Obergrenze für obscuras stderr (nur für die Fehlermeldung).
const MAX_STDERR_BYTES: u64 = 64 * 1024;
/// obscura-interner Navigations-Timeout (Sekunden).
const FETCH_TIMEOUT_SECS: &str = "45";
/// Harte Obergrenze für die Lebensdauer eines einzelnen Proxy-Tunnels.
const TUNNEL_TIMEOUT: Duration = Duration::from_secs(90);
/// Gesamt-Deckel für den obscura-Aufruf (> obscuras eigenem Timeout, mit Reserve).
const OVERALL_TIMEOUT: Duration = Duration::from_secs(75);

/// Erzeugt ein zufälliges Proxy-Auth-Token (32 Hex-Zeichen) über den CSPRNG.
/// Fail-closed: schlägt der RNG fehl, kommt ein Fehler (kein vorhersagbares Token).
fn random_token() -> Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::getrandom(&mut bytes)
        .map_err(|_| Error::extract("obscura", "CSPRNG nicht verfügbar"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Konstantzeit-Vergleich zweier Strings (für den Proxy-Auth-Abgleich).
fn ct_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b) {
        diff |= x ^ y;
    }
    diff == 0
}

/// True, wenn *url* eine absolute http(s)-URL ist.
fn is_http_url(url: &str) -> bool {
    reqwest::Url::parse(url)
        .map(|u| matches!(u.scheme(), "http" | "https"))
        .unwrap_or(false)
}

/// Vorab-Prüfung für jeden Stufe-3-Abruf — gilt **gleich** für obscura und den
/// WebView-Provider, damit der Provider-Pfad nicht fail-open die SSRF-Härtung
/// umgeht: http(s), kein IP-Literal auf eine gesperrte/interne Adresse, und kein
/// gesetzter Egress-Proxy (den Stufe 3 sonst umgehen würde).
fn validate_stage3_target(url: &str) -> Result<()> {
    if !is_http_url(url) {
        return Err(Error::extract("stage3", "URL ist nicht http/https"));
    }
    if crate::http::host_is_forbidden_ip_literal(url) {
        return Err(Error::extract("stage3", "Ziel-IP ist gesperrt"));
    }
    if crate::http::proxy_configured() {
        return Err(Error::extract(
            "stage3",
            "Stufe 3 mit gesetztem VINDEX_PROXY nicht unterstützt (würde den Egress-Proxy umgehen)",
        ));
    }
    Ok(())
}

/// Holt die gerenderte Seite über obscura (`--dump html`). DNS läuft über den
/// lokalen 1.1.1.1-Resolver-Proxy. `Err`, wenn Stufe 3 aus ist, die URL kein
/// http(s) ist, ein Egress-Proxy (`VINDEX_PROXY`) gesetzt ist (den Stufe 3 umgehen
/// würde) oder obscura scheitert.
pub async fn fetch_html(url: &str) -> Result<String> {
    validate_stage3_target(url)?;
    if stage3_provider_present() {
        return call_stage3_provider(url, Stage3Mode::Html).await;
    }
    run_obscura_fetch(url, &["--dump", "html"]).await
}

/// Folgt *url* im echten Browser (HTTP-/JS-/Meta-Redirects, Cloudflare-Interstitial)
/// und gibt die **finale URL** zurück — `location.href` nach `networkidle0`. Für
/// Portal-Redirects (`/r?t=…`, `/redirect/N`), die der reqwest- und der Impersonate-
/// Pfad an der Challenge verlieren. `Err` wie bei [`fetch_html`], zusätzlich wenn das
/// Eval keine http(s)-URL liefert.
pub async fn final_url(url: &str) -> Result<String> {
    validate_stage3_target(url)?;
    if stage3_provider_present() {
        let out = call_stage3_provider(url, Stage3Mode::FinalUrl).await?;
        let u = out.trim().trim_matches('"').trim();
        if !is_http_url(u) {
            return Err(Error::extract(
                "stage3",
                "Provider lieferte keine http(s)-URL",
            ));
        }
        return Ok(u.to_string());
    }
    let out = run_obscura_fetch(
        url,
        &["--eval", "location.href", "--wait-until", "networkidle0"],
    )
    .await?;
    // obscura gibt das Eval-Ergebnis auf stdout aus — evtl. mit Rest-Banner/Logzeilen
    // trotz --quiet. Die letzte nicht-leere Zeile nehmen, Quotes abstreifen, dann als
    // http(s)-URL verifizieren (der Aufrufer prüft zusätzlich https + Host).
    let line = out
        .lines()
        .rev()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let u = line.trim_matches('"').trim();
    if !is_http_url(u) {
        return Err(Error::extract("obscura", "Eval lieferte keine http(s)-URL"));
    }
    Ok(u.to_string())
}

/// Gemeinsame obscura-Aufruf-Maschinerie: startet den lokalen 1.1.1.1-CONNECT-Proxy,
/// ruft `obscura fetch <url> <extra…> --quiet --stealth --timeout <secs>` hinter dem
/// Proxy auf und liefert obscuras stdout. *extra* sind die modus-spezifischen Flags
/// (`--dump html` bzw. `--eval …`). `Err`, wenn Stufe 3 aus ist, die URL kein http(s)
/// ist, ein Egress-Proxy (`VINDEX_PROXY`) gesetzt ist oder obscura scheitert.
async fn run_obscura_fetch(url: &str, extra: &[&str]) -> Result<String> {
    let bin = obscura_path().ok_or_else(|| Error::extract("obscura", "Stufe 3 nicht aktiv"))?;
    if !is_http_url(url) {
        return Err(Error::extract("obscura", "URL ist nicht http/https"));
    }
    // Defense-in-Depth: kein IP-Literal auf eine gesperrte/interne Adresse (falls der
    // Proxy doch umgangen würde). obscura blockt private Netze zusätzlich selbst.
    if crate::http::host_is_forbidden_ip_literal(url) {
        return Err(Error::extract("obscura", "Ziel-IP ist gesperrt"));
    }
    // Fail-closed: ein konfigurierter Egress-Proxy darf nicht umgangen werden. Der
    // lokale 1.1.1.1-Proxy verbindet direkt zum Ziel; mit VINDEX_PROXY wäre das ein
    // Policy-Bypass, also Stufe 3 in dem Fall ablehnen.
    if crate::http::proxy_configured() {
        return Err(Error::extract(
            "obscura",
            "Stufe 3 mit gesetztem VINDEX_PROXY nicht unterstützt (würde den Egress-Proxy umgehen)",
        ));
    }

    // Zufälliges Token pro Aufruf (fail-closed), damit kein anderer lokaler Prozess
    // den Proxy mitnutzt. Erst danach den Listener binden.
    let token = random_token()?;
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(Error::Io)?;
    let addr = listener.local_addr().map_err(Error::Io)?;
    let expected = format!("Basic {}", STANDARD.encode(format!("vindex:{token}")));
    let proxy = tokio::spawn(proxy_loop(listener, expected));

    // Proxy (inkl. Token) NICHT über argv — das `cmdline` ist oft world-readable —,
    // sondern über die Child-Env (`environ` ist nur für den Besitzer lesbar). obscura
    // honoriert `HTTPS_PROXY`/`HTTP_PROXY`. Alle Proxy-Env-Formen auf den eigenen Proxy
    // setzen und `NO_PROXY` leeren, damit ein geerbtes `NO_PROXY`/`ALL_PROXY` den Proxy
    // nicht umgehen kann (Fail-closed gegen Egress-Bypass).
    let proxy_url = format!("http://vindex:{token}@{addr}");
    let spawned = Command::new(bin)
        .env("HTTPS_PROXY", &proxy_url)
        .env("HTTP_PROXY", &proxy_url)
        .env("https_proxy", &proxy_url)
        .env("http_proxy", &proxy_url)
        .env("ALL_PROXY", &proxy_url)
        .env("all_proxy", &proxy_url)
        .env("NO_PROXY", "")
        .env("no_proxy", "")
        .arg("fetch")
        .arg(url)
        .args(extra)
        .arg("--quiet")
        .arg("--stealth")
        .arg("--timeout")
        .arg(FETCH_TIMEOUT_SECS)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn();

    // Token zum Redigieren an run_obscura geben (obscura könnte den Proxy-URL in
    // stderr echoen).
    let result = run_obscura(spawned, &token).await;
    proxy.abort();
    result
}

/// Startet obscura, leert stderr nebenläufig (gegen Pipe-Deadlock), liest stdout
/// gedeckelt und erzwingt einen Gesamt-Timeout (tötet das Kind bei Ablauf/Überlauf).
async fn run_obscura(
    spawned: std::io::Result<tokio::process::Child>,
    redact: &str,
) -> Result<String> {
    let mut child = spawned.map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => {
            Error::extract("obscura", "Binary nicht gefunden (VINDEX_OBSCURA prüfen)")
        }
        _ => Error::Io(e),
    })?;

    let mut stdout = child.stdout.take().expect("stdout piped");
    let mut stderr = child.stderr.take().expect("stderr piped");

    // stderr nebenläufig **bis EOF** leeren (sonst Pipe-Deadlock), dabei nur die ersten
    // MAX_STDERR_BYTES behalten — der Rest wird verworfen, aber weiter gelesen.
    let stderr_task = tokio::spawn(async move {
        let mut kept: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 8192];
        let cap = MAX_STDERR_BYTES as usize;
        loop {
            match stderr.read(&mut chunk).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if kept.len() < cap {
                        let room = cap - kept.len();
                        kept.extend_from_slice(&chunk[..n.min(room)]);
                    }
                }
            }
        }
        kept
    });

    // stdout lesen + auf Exit warten, alles unter einem Gesamt-Timeout.
    let read = async {
        let mut html = Vec::new();
        let mut chunk = [0u8; 64 * 1024];
        loop {
            let n = stdout.read(&mut chunk).await.map_err(Error::Io)?;
            if n == 0 {
                break;
            }
            if html.len() + n > MAX_HTML_BYTES {
                return Err(Error::extract(
                    "obscura",
                    "Antwort überschreitet Größenlimit",
                ));
            }
            html.extend_from_slice(&chunk[..n]);
        }
        let status = child.wait().await.map_err(Error::Io)?;
        Ok::<(Vec<u8>, std::process::ExitStatus), Error>((html, status))
    };

    let (html, status) = match tokio::time::timeout(OVERALL_TIMEOUT, read).await {
        Err(_) => {
            let _ = child.start_kill();
            return Err(Error::extract("obscura", "Zeitüberschreitung"));
        }
        Ok(Err(e)) => {
            let _ = child.start_kill();
            return Err(e);
        }
        Ok(Ok(v)) => v,
    };

    if !status.success() {
        // stderr-Task kurz gedeckelt abwarten (das Kind ist beendet → Pipe sollte EOF
        // liefern; der Timeout schützt gegen einen hängenden Reader).
        let err = tokio::time::timeout(Duration::from_secs(2), stderr_task)
            .await
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or_default();
        // Proxy-Token aus der Fehlermeldung redigieren (obscura könnte den Proxy-URL
        // in stderr echoen).
        let msg = String::from_utf8_lossy(&err).replace(redact, "***");
        return Err(Error::extract(
            "obscura",
            format!("Aufruf fehlgeschlagen: {}", msg.trim()),
        ));
    }
    Ok(String::from_utf8_lossy(&html).into_owned())
}

/// Nimmt Verbindungen des CONNECT-Proxys an, bis die Task abgebrochen wird. Die
/// Tunnel laufen in einem [`tokio::task::JoinSet`]: wird diese Task abgebrochen (nach
/// dem obscura-Aufruf), bricht das Fallenlassen des Sets alle offenen Tunnel ab. Jeder
/// Tunnel muss sich mit *expected* (`Proxy-Authorization`) ausweisen und hat einen
/// harten Lebenszeit-Deckel.
async fn proxy_loop(listener: TcpListener, expected: String) {
    let mut tunnels = tokio::task::JoinSet::new();
    while let Ok((sock, _)) = listener.accept().await {
        let exp = expected.clone();
        tunnels.spawn(async move {
            let _ = tokio::time::timeout(TUNNEL_TIMEOUT, handle_connect(sock, &exp)).await;
        });
        // Fertige Tunnel abräumen, damit das Set nicht unbegrenzt wächst.
        while tunnels.try_join_next().is_some() {}
    }
}

/// Behandelt eine einzelne `CONNECT host:port`-Anfrage: Proxy-Auth prüfen, Host über
/// 1.1.1.1 auflösen (SSRF-gefiltert), verbinden, dann bidirektional durchreichen
/// (TLS bleibt Ende-zu-Ende zwischen obscura und Ziel).
async fn handle_connect(mut client: TcpStream, expected_auth: &str) {
    // CONNECT-Kopf bis zum Leerzeilen-Ende lesen (begrenzt).
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    loop {
        match client.read(&mut tmp).await {
            Ok(0) => return,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 8192 {
                    break;
                }
            }
            Err(_) => return,
        }
    }

    let head = String::from_utf8_lossy(&buf);
    // Proxy-Auth erzwingen: ohne gültiges Token kein Tunnel (kein offener Local-Proxy).
    if !proxy_auth_ok(&head, expected_auth) {
        let _ = client
            .write_all(
                b"HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\n\r\n",
            )
            .await;
        return;
    }
    let Some((host, port)) = parse_connect_target(&head) else {
        let _ = client.write_all(b"HTTP/1.1 400 Bad Request\r\n\r\n").await;
        return;
    };

    let Some(ip) = resolve_safe(&host).await else {
        let _ = client.write_all(b"HTTP/1.1 502 Bad Gateway\r\n\r\n").await;
        return;
    };

    let mut upstream = match TcpStream::connect((ip, port)).await {
        Ok(s) => s,
        Err(_) => {
            let _ = client.write_all(b"HTTP/1.1 502 Bad Gateway\r\n\r\n").await;
            return;
        }
    };

    if client
        .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        .await
        .is_err()
    {
        return;
    }
    let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
}

/// Startet (prozessweit genau einmal) einen lokalen CONNECT-Proxy auf `127.0.0.1`,
/// der jeden `CONNECT host:443|80` über 1.1.1.1 auflöst ([`resolve_safe`], also mit
/// [`crate::http::is_forbidden_ip`]-Filter gegen interne Ziele) und durchtunnelt.
///
/// Für den Android-System-WebView (Stufe 3): der nutzt sonst den System-DNS und
/// scheitert an den ISP-DNS-Sperren der Portale. Anders als der obscura-Proxy
/// **ohne** Proxy-Auth, weil der WebView keinen `Proxy-Authorization`-Header senden
/// kann — abgesichert stattdessen durch die reine `127.0.0.1`-Bindung, den Ziel-Port-
/// Whitelist (80/443) und den `is_forbidden_ip`-Filter (kein Tunnel zu internen IPs).
/// Läuft in einem eigenen Thread mit eigener Runtime; gibt die gebundene Adresse zurück.
pub fn start_stage3_proxy() -> std::io::Result<SocketAddr> {
    use std::sync::mpsc;
    use std::sync::OnceLock;
    static ADDR: OnceLock<SocketAddr> = OnceLock::new();
    if let Some(a) = ADDR.get() {
        return Ok(*a);
    }
    let (tx, rx) = mpsc::channel::<std::io::Result<SocketAddr>>();
    std::thread::Builder::new()
        .name("vindex-stage3-proxy".into())
        .spawn(move || {
            let rt = match tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            {
                Ok(rt) => rt,
                Err(e) => {
                    let _ = tx.send(Err(e));
                    return;
                }
            };
            rt.block_on(async move {
                let listener = match TcpListener::bind("127.0.0.1:0").await {
                    Ok(l) => l,
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        return;
                    }
                };
                match listener.local_addr() {
                    Ok(a) => {
                        let _ = tx.send(Ok(a));
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        return;
                    }
                }
                loop {
                    if let Ok((sock, _)) = listener.accept().await {
                        tokio::spawn(async move {
                            let _ =
                                tokio::time::timeout(TUNNEL_TIMEOUT, handle_connect_noauth(sock))
                                    .await;
                        });
                    }
                }
            });
        })?;
    let addr = rx
        .recv()
        .map_err(|_| std::io::Error::other("Stufe-3-Proxy-Thread beendete sich"))??;
    let _ = ADDR.set(addr);
    Ok(addr)
}

/// Wie [`handle_connect`], aber ohne Proxy-Auth (für den WebView) und mit Ziel-Port-
/// Whitelist (80/443). Host wird über 1.1.1.1 aufgelöst und gegen [`crate::http::is_forbidden_ip`]
/// geprüft; interne/loopback/link-local Ziele werden abgelehnt.
async fn handle_connect_noauth(mut client: TcpStream) {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    loop {
        match client.read(&mut tmp).await {
            Ok(0) => return,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 8192 {
                    break;
                }
            }
            Err(_) => return,
        }
    }
    let head = String::from_utf8_lossy(&buf);
    let Some((host, port)) = parse_connect_target(&head) else {
        let _ = client.write_all(b"HTTP/1.1 400 Bad Request\r\n\r\n").await;
        return;
    };
    // Nur die üblichen Web-Ports — kein Tunnel zu beliebigen Diensten.
    if port != 443 && port != 80 {
        let _ = client.write_all(b"HTTP/1.1 403 Forbidden\r\n\r\n").await;
        return;
    }
    let Some(ip) = resolve_safe(&host).await else {
        let _ = client.write_all(b"HTTP/1.1 502 Bad Gateway\r\n\r\n").await;
        return;
    };
    let mut upstream = match TcpStream::connect((ip, port)).await {
        Ok(s) => s,
        Err(_) => {
            let _ = client.write_all(b"HTTP/1.1 502 Bad Gateway\r\n\r\n").await;
            return;
        }
    };
    if client
        .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        .await
        .is_err()
    {
        return;
    }
    let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
}

/// Prüft, ob der CONNECT-Kopf einen passenden `Proxy-Authorization`-Header trägt.
fn proxy_auth_ok(head: &str, expected: &str) -> bool {
    head.lines()
        .filter_map(|l| l.split_once(':'))
        .any(|(k, v)| {
            k.trim().eq_ignore_ascii_case("proxy-authorization") && ct_eq(v.trim(), expected)
        })
}

/// Parst die `CONNECT host:port HTTP/1.1`-Startzeile zu `(host, port)`.
fn parse_connect_target(head: &str) -> Option<(String, u16)> {
    let line = head.lines().next()?;
    let mut parts = line.split_whitespace();
    if parts.next()? != "CONNECT" {
        return None;
    }
    let hostport = parts.next()?;
    match hostport.rsplit_once(':') {
        Some((h, p)) => Some((h.to_string(), p.parse().ok()?)),
        None => Some((hostport.to_string(), 443)),
    }
}

/// Löst *host* über 1.1.1.1 auf und gibt die erste **öffentliche** IP zurück
/// (gesperrte/interne IPs werden gefiltert — derselbe SSRF-Schutz wie sonst).
async fn resolve_safe(host: &str) -> Option<IpAddr> {
    if let Ok(ip) = host.parse::<IpAddr>() {
        return (!crate::http::is_forbidden_ip(ip)).then_some(ip);
    }
    // DoH mit IPv4-Präferenz (vgl. `http::resolve_ips`) — so bekommt auch die Stufe-3-WebView
    // auf Netzen mit kaputtem IPv6 eine erreichbare IP, statt am IPv6-Connect zu hängen.
    crate::http::resolve_ips(host)
        .await
        .into_iter()
        .find(|ip| !crate::http::is_forbidden_ip(*ip))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connect_target_parsing() {
        assert_eq!(
            parse_connect_target("CONNECT serienstream.to:443 HTTP/1.1\r\nHost: x\r\n\r\n"),
            Some(("serienstream.to".to_string(), 443))
        );
        assert_eq!(
            parse_connect_target("CONNECT example.com HTTP/1.1\r\n\r\n"),
            Some(("example.com".to_string(), 443))
        );
        assert_eq!(
            parse_connect_target("CONNECT host:8080 HTTP/1.1\r\n"),
            Some(("host".to_string(), 8080))
        );
        // Kein CONNECT → None.
        assert_eq!(parse_connect_target("GET / HTTP/1.1\r\n"), None);
        assert_eq!(parse_connect_target(""), None);
    }

    #[test]
    fn proxy_auth_pruefung() {
        let exp = "Basic dmluZGV4OnRva2Vu";
        let head = format!("CONNECT x:443 HTTP/1.1\r\nProxy-Authorization: {exp}\r\n\r\n");
        assert!(proxy_auth_ok(&head, exp));
        // Fehlender Header → abgelehnt.
        assert!(!proxy_auth_ok("CONNECT x:443 HTTP/1.1\r\n\r\n", exp));
        // Falsches Token → abgelehnt.
        assert!(!proxy_auth_ok(
            "CONNECT x:443 HTTP/1.1\r\nProxy-Authorization: Basic falsch\r\n\r\n",
            exp
        ));
    }

    #[test]
    fn token_ist_zufaellig_und_hex() {
        let a = random_token().unwrap();
        let b = random_token().unwrap();
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    #[test]
    fn ct_eq_vergleich() {
        assert!(ct_eq("gleich", "gleich"));
        assert!(!ct_eq("kurz", "länger"));
        assert!(!ct_eq("aaaa", "aaab"));
    }

    #[test]
    fn final_url_eval_parsing() {
        // So, wie final_url das obscura-stdout aufbereitet: letzte nicht-leere Zeile,
        // Quotes abstreifen, dann als http(s)-URL verifizieren.
        let clean = |s: &str| {
            let line = s
                .lines()
                .rev()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("");
            let u = line.trim_matches('"').trim();
            is_http_url(u).then(|| u.to_string())
        };
        assert_eq!(
            clean("https://voe.sx/e/abc123\n"),
            Some("https://voe.sx/e/abc123".to_string())
        );
        assert_eq!(
            clean("\"https://vidmoly.to/embed-x.html\""),
            Some("https://vidmoly.to/embed-x.html".to_string())
        );
        // Rest-Logzeile vor der URL (trotz --quiet) → letzte Zeile zählt.
        assert_eq!(
            clean("[obscura] rendering...\nhttps://voe.sx/e/zz\n"),
            Some("https://voe.sx/e/zz".to_string())
        );
        // Challenge blieb auf dem Portal → weiterhin eine URL, aber die prüft der
        // Aufrufer via check_embed_url; hier zählt nur: keine URL ⇒ None.
        assert_eq!(clean("undefined"), None);
        assert_eq!(clean(""), None);
    }

    #[test]
    fn is_http_url_guard() {
        assert!(is_http_url(
            "https://serienstream.to/serie/x/staffel-1/episode-1"
        ));
        assert!(is_http_url("http://aniworld.to/"));
        assert!(!is_http_url("file:///etc/passwd"));
        assert!(!is_http_url("ftp://x"));
        assert!(!is_http_url("nonsense"));
    }

    #[tokio::test]
    #[ignore = "braucht obscura-Binary + Netz; VINDEX_OBSCURA=<pfad> cargo test -p vindex-core browser_e2e -- --ignored --nocapture"]
    async fn browser_e2e_durch_rust_proxy() {
        let bin = std::env::var("VINDEX_OBSCURA").expect("VINDEX_OBSCURA setzen");
        set_obscura_path(Some(bin));
        // example.com (direkt erreichbar) über den 1.1.1.1-Rust-Proxy.
        let html = fetch_html("https://example.com")
            .await
            .expect("example.com");
        assert!(html.contains("Example Domain"), "example.com HTML erwartet");
        // serienstream.to (nur über 1.1.1.1 erreichbar, hinter Cloudflare).
        let s = fetch_html("https://serienstream.to/")
            .await
            .expect("serienstream.to");
        assert!(
            s.to_ascii_lowercase().contains("serienstream"),
            "serienstream-Inhalt erwartet, nicht Challenge"
        );
    }

    #[test]
    fn obscura_set_und_leer() {
        // Laufzeit-Setter: leere/whitespace-Angabe lässt Stufe 3 aus, ein echter
        // Pfad schaltet sie an; danach wieder zurücksetzen (globaler Zustand).
        set_obscura_path(Some("   ".to_string()));
        assert!(!obscura_enabled());
        set_obscura_path(Some("/usr/bin/obscura".to_string()));
        assert!(obscura_enabled());
        set_obscura_path(None);
        assert!(!obscura_enabled());
        // Filter-Logik direkt:
        assert!(Some(String::new())
            .filter(|p| !p.trim().is_empty())
            .is_none());
        assert_eq!(
            Some("/usr/bin/obscura".to_string()).filter(|p| !p.trim().is_empty()),
            Some("/usr/bin/obscura".to_string())
        );
    }
}
