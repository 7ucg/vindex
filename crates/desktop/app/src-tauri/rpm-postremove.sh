#!/bin/sh
# Entfernt beim vollständigen Deinstallieren (nicht beim Upgrade) den importierten
# Signierkey wieder aus der rpmdb, damit kein Rest-Vertrauen zurückbleibt.
# $1 = Anzahl verbleibender Instanzen des Pakets; 0 = komplett entfernt.
[ "${1:-1}" = 0 ] || exit 0
key=$(rpm -q gpg-pubkey 2>/dev/null | grep -i dabdc923 | head -1)
[ -n "$key" ] || exit 0
# rpmdb während %postun gesperrt → abgekoppelt löschen.
setsid sh -c 'i=0; while [ $i -lt 15 ]; do rpm -e '"$key"' >/dev/null 2>&1 && exit 0; i=$((i+1)); sleep 2; done' </dev/null >/dev/null 2>&1 &
exit 0
