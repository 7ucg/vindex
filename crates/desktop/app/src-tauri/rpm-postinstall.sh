#!/bin/sh
# Importiert den öffentlichen Signierschlüssel in die rpmdb, damit künftige In-App-Updates
# (Tauri ruft `rpm -U` der signierten RPM) ohne manuellen Key-Import verifizieren.
#
# Vertrauensanker ist die von rpm installierte Datei selbst: sie kommt aus dem GPG-signierten
# Paket und liegt root-eigen in /etc/pki/rpm-gpg. Darum KEIN Umweg über Temp-Dateien/gpg
# (das wäre nur zusätzliche Angriffsfläche über TOCTOU-Fenster): die Originaldatei prüfen und
# direkt importieren. Abgekoppelt + Retry, weil die rpmdb während %post gesperrt ist
# (Tauri bietet kein %posttrans). Blockiert die Installation nie.
KEY=/etc/pki/rpm-gpg/RPM-GPG-KEY-vindex

# Reguläre Datei, kein Symlink, root-owned, nicht group-/world-writable — Datei und Ordner.
[ -f "$KEY" ] && [ ! -L "$KEY" ] || exit 0
[ "$(stat -c %u "$KEY" 2>/dev/null)" = 0 ] || exit 0
[ -z "$(find "$KEY" -maxdepth 0 -perm /022 2>/dev/null)" ] || exit 0
[ "$(stat -c %u /etc/pki/rpm-gpg 2>/dev/null)" = 0 ] || exit 0
[ -z "$(find /etc/pki/rpm-gpg -maxdepth 0 -perm /022 2>/dev/null)" ] || exit 0

setsid sh -c 'i=0; while [ $i -lt 15 ]; do rpm --import /etc/pki/rpm-gpg/RPM-GPG-KEY-vindex >/dev/null 2>&1 && break; i=$((i+1)); sleep 2; done' </dev/null >/dev/null 2>&1 &
exit 0
