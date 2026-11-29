#!/bin/sh
# Importiert den öffentlichen Signierschlüssel in die rpmdb, damit künftige In-App-Updates
# (der Tauri-Updater ruft `rpm -U` der signierten RPM) ohne manuellen Key-Import verifizieren.
#
# Während dieses %post läuft, hält die rpm-Transaktion die rpmdb-Sperre — ein direktes
# `rpm --import` würde daran scheitern. Darum den Import abkoppeln (setsid) und mit Retry
# ausführen, bis die Transaktion die Sperre freigibt. Blockiert die Installation nie.
KEY=/usr/lib/vindex/RPM-GPG-KEY-vindex
[ -f "$KEY" ] || exit 0
setsid sh -c 'i=0; while [ $i -lt 15 ]; do rpm --import /usr/lib/vindex/RPM-GPG-KEY-vindex >/dev/null 2>&1 && exit 0; i=$((i+1)); sleep 2; done' </dev/null >/dev/null 2>&1 &
exit 0
