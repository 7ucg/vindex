#!/bin/sh
# Importiert den öffentlichen Signierschlüssel in die rpmdb, damit künftige In-App-Updates
# (Tauri ruft `rpm -U` der signierten RPM) ohne manuellen Key-Import verifizieren.
#
# Absicherung:
#  - nur eine reguläre, root-eigene, nicht group-/world-writable Datei akzeptieren,
#  - OHNE Verifizierer (gpg) NICHT importieren (fail closed),
#  - ausschliesslich den exakt gepinnten Fingerprint importieren: die Datei in ein
#    temporäres Keyring laden und nur FPR wieder exportieren — ein zweiter Key in der
#    Datei kann sich so nicht einschmuggeln,
#  - Import abgekoppelt + mit Retry, weil die rpmdb während %post gesperrt ist
#    (Tauri bietet kein %posttrans). Blockiert die Installation nie.
KEY=/etc/pki/rpm-gpg/RPM-GPG-KEY-vindex
FPR=47D7DCAD3AD9343D325C060AB49AA6F4DABDC923

[ -f "$KEY" ] && [ ! -L "$KEY" ] || exit 0
[ "$(stat -c %u "$KEY" 2>/dev/null)" = 0 ] || exit 0
[ -z "$(find "$KEY" -maxdepth 0 -perm /022 2>/dev/null)" ] || exit 0
[ -z "$(find /etc/pki/rpm-gpg -maxdepth 0 -perm /022 2>/dev/null)" ] || exit 0

# gpg ist der Verifizierer — fehlt er, lieber gar nicht importieren (fail closed).
command -v gpg >/dev/null 2>&1 || exit 0

GH=$(mktemp -d) || exit 0
OUT=$(mktemp) || { rm -rf "$GH"; exit 0; }
chmod 700 "$GH"
# Datei in ein temporäres Keyring laden, dann NUR den gepinnten Fingerprint exportieren.
# Enthielte die Datei einen weiteren Key, bliebe er aussen vor (--export FPR holt nur ihn).
if GNUPGHOME="$GH" gpg --batch --import "$KEY" >/dev/null 2>&1 \
   && GNUPGHOME="$GH" gpg --batch --yes -o "$OUT" --export "$FPR" >/dev/null 2>&1 \
   && [ -s "$OUT" ]; then
  # rpmdb ist während %post gesperrt → abgekoppelt importieren, danach Temp aufräumen.
  setsid sh -c 'i=0; while [ $i -lt 15 ]; do rpm --import "$1" >/dev/null 2>&1 && break; i=$((i+1)); sleep 2; done; rm -f "$1"; rm -rf "$2"' vindex-import "$OUT" "$GH" </dev/null >/dev/null 2>&1 &
else
  rm -f "$OUT"; rm -rf "$GH"
fi
exit 0
