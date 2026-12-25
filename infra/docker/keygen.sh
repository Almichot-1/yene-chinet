#!/bin/sh
# Generates a local RS256 key pair for access tokens into the shared /keys volume
# (only if missing). Production keys come from Vault / Sealed Secrets (design 10.2).
set -e
if [ ! -f /keys/jwt-private.pem ]; then
  apk add --no-cache openssl >/dev/null
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /keys/jwt-private.pem
  openssl rsa -in /keys/jwt-private.pem -pubout -out /keys/jwt-public.pem
  echo "Generated dev JWT key pair"
fi
chmod 644 /keys/jwt-public.pem /keys/jwt-private.pem
