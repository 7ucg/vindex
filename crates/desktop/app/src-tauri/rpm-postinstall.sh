#!/bin/sh
# Importiert den öffentlichen Signierschlüssel in die rpmdb, damit künftige In-App-Updates
# (Tauri ruft `rpm -U` der signierten RPM) ohne manuellen Key-Import verifizieren.
#
# Absicherung gegen Key-Unterschieben:
#  - nur eine reguläre, root-eigene, nicht group-/world-writable Datei akzeptieren,
#  - erwarteten Fingerprint vor dem Import prüfen (falls gpg vorhanden),
#  - Import abgekoppelt + mit Retry, weil die rpmdb während %post gesperrt ist
#    (Tauri bietet kein %posttrans). Blockiert die Installation nie.
KEY=/etc/pki/rpm-gpg/RPM-GPG-KEY-vindex
FPR=47D7DCAD3AD9343D325C060AB49AA6F4DABDC923

# Reguläre Datei, kein Symlink.
[ -f "$KEY" ] && [ ! -L "$KEY" ] || exit 0
# root-owned.
[ "$(stat -c %u "$KEY" 2>/dev/null)" = 0 ] || exit 0
# nicht group-/world-writable (Datei und Elternverzeichnis).
[ -z "$(find "$KEY" -maxdepth 0 -perm /022 2>/dev/null)" ] || exit 0
[ -z "$(find /etc/pki/rpm-gpg -maxdepth 0 -perm /022 2>/dev/null)" ] || exit 0

# Fingerprint des mitgelieferten Keys gegen den erwarteten prüfen (best effort; rpm selbst
# braucht kein gpg-Binary, darum nur wenn vorhanden).
if command -v gpg >/dev/null 2>&1; then
  got=$(gpg --with-colons --import-options show-only --import "$KEY" 2>/dev/null \
        | awk -F: '/^fpr:/{print $10; exit}')
  [ "$got" = "$FPR" ] || exit 0
fi

# rpmdb ist während %post gesperrt → abgekoppelt mit Retry importieren.
setsid sh -c 'i=0; while [ $i -lt 15 ]; do rpm --import /etc/pki/rpm-gpg/RPM-GPG-KEY-vindex >/dev/null 2>&1 && exit 0; i=$((i+1)); sleep 2; done' </dev/null >/dev/null 2>&1 &
exit 0
